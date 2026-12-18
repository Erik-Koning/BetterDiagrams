/**
 * svg-icon.ts — an icon of the host's own, given as a whole SVG picture.
 *
 * The built-in icons are stroke paths on a 24×24 grid, drawn in the node's
 * colour. A host adds its own the same way, or — when the icon is a logo, a
 * product mark, anything with its own colours and fills — hands over the SVG
 * itself:
 *
 *   registry={{ icons: { payroll: '<svg viewBox="0 0 24 24">…</svg>' } }}
 *
 * An SVG is a document, and a host's settings are data rather than code, so
 * it is checked before it is used, in two layers:
 *
 *   1. It is only ever shown as a PICTURE — an `<img>` on the canvas, an
 *      `<image>` in an exported SVG, `drawImage` on a canvas — where a browser
 *      runs nothing and loads nothing from it. This is the guarantee. Never
 *      put the markup itself into a page.
 *   2. It is parsed and rebuilt from what a picture is made of: shapes, text,
 *      gradients, filters, and references to itself. Everything else is left
 *      out — scripts, event handlers, foreign content, animation, links, and
 *      anything that names another file. So the first layer has nothing to
 *      hold back.
 *
 * What comes out is a `data:` URL. The parsing is this file's own, and
 * strict — markup that is not well-formed is refused, not repaired — so an
 * icon is taken or refused the same way in a browser, in a test and on a
 * server.
 *
 * A picture keeps its own colours: unlike a path icon it does not take the
 * node's accent or follow the theme.
 */

/** The largest SVG taken as an icon. An icon is small; a megabyte of paths is a drawing. */
export const MAX_SVG_ICON_BYTES = 64 * 1024;

const SVG_NS = "http://www.w3.org/2000/svg";
const PREAMBLE = /^(?:\s|<\?xml[\s\S]*?\?>|<!DOCTYPE[^>[]*>|<!--[\s\S]*?-->)+/i;
/** A bitmap the picture carries inside itself. */
const EMBEDDED_BITMAP = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]*$/i;
/** `url(#id)`: a reference to something in the same picture. */
const LOCAL_URL = /url\(\s*(['"]?)#[\w:.-]{1,200}\1\s*\)/gi;
/** What is left of a style once its local references are set aside must not reach for anything. */
const REACHES_OUT = /url\s*\(|image-set\s*\(|image\s*\(|src\s*\(|@\s*import|@\s*font-face|@\s*namespace|expression\s*\(|\\/i;

/** What a picture is made of. An element that isn't here is left out, with all it holds. */
const ELEMENTS: ReadonlySet<string> = new Set([
  "svg", "g", "defs", "symbol", "use", "title", "desc", "switch", "style",
  "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan", "image",
  "linearGradient", "radialGradient", "stop", "clipPath", "mask", "pattern", "marker", "filter",
  "feBlend", "feColorMatrix", "feComponentTransfer", "feComposite", "feConvolveMatrix", "feDiffuseLighting",
  "feDisplacementMap", "feDistantLight", "feDropShadow", "feFlood", "feFuncA", "feFuncB", "feFuncG", "feFuncR",
  "feGaussianBlur", "feMerge", "feMergeNode", "feMorphology", "feOffset", "fePointLight", "feSpecularLighting",
  "feSpotLight", "feTile", "feTurbulence",
]);

/** CSS that draws only with what the picture itself holds. */
function staysInside(css: string): boolean {
  return !REACHES_OUT.test(css.replace(LOCAL_URL, ""));
}

/** One element as read: its name, its attributes in order, and what it holds. */
interface SvgNode {
  name: string;
  attrs: Array<[string, string]>;
  children: Array<SvgNode | string>;
}

const NAME = /[A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?/y;
const ATTRIBUTE = /\s+([A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
const REFERENCE = /&(#\d{1,7}|#x[0-9a-f]{1,6}|amp|lt|gt|quot|apos);|&/gi;
/** Deeper than a picture is ever nested. */
const MAX_DEPTH = 64;

/** Text with its character references read; `null` when one is not XML's to read. */
function decode(text: string): string | null {
  if (!text.includes("&")) return text;
  let ok = true;
  const out = text.replace(REFERENCE, (_whole, body?: string) => {
    const name = body?.toLowerCase();
    if (name === "amp") return "&";
    if (name === "lt") return "<";
    if (name === "gt") return ">";
    if (name === "quot") return '"';
    if (name === "apos") return "'";
    const code = name ? Number.parseInt(name.slice(name[1] === "x" ? 2 : 1), name[1] === "x" ? 16 : 10) : Number.NaN;
    const valid =
      code === 9 || code === 10 || code === 13 || (code >= 0x20 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff));
    if (!valid) ok = false;
    return valid ? String.fromCodePoint(code) : "";
  });
  return ok ? out : null;
}

/**
 * Read markup into a tree, or `null` when it is not well-formed: a tag left
 * open, an attribute without a quoted value, an entity of its own. Comments
 * and processing instructions are passed over.
 */
function parseSvg(text: string): SvgNode | null {
  const top: SvgNode = { name: "", attrs: [], children: [] };
  const open: SvgNode[] = [top];
  const skipSpace = (from: number) => {
    let at = from;
    while (at < text.length && /\s/.test(text[at]!)) at += 1;
    return at;
  };
  let pos = 0;
  while (pos < text.length) {
    const parent = open[open.length - 1]!;
    if (text[pos] !== "<") {
      const end = text.indexOf("<", pos);
      const value = decode(text.slice(pos, end === -1 ? text.length : end));
      if (value === null) return null;
      if (value) parent.children.push(value);
      pos = end === -1 ? text.length : end;
    } else if (text.startsWith("<!--", pos)) {
      const end = text.indexOf("-->", pos + 4);
      if (end === -1) return null;
      pos = end + 3;
    } else if (text.startsWith("<![CDATA[", pos)) {
      const end = text.indexOf("]]>", pos + 9);
      if (end === -1) return null;
      parent.children.push(text.slice(pos + 9, end));
      pos = end + 3;
    } else if (text.startsWith("<?", pos)) {
      const end = text.indexOf("?>", pos + 2);
      if (end === -1) return null;
      pos = end + 2;
    } else if (text.startsWith("</", pos)) {
      NAME.lastIndex = pos + 2;
      const name = NAME.exec(text);
      if (!name || open.length < 2 || name[0] !== parent.name) return null;
      pos = skipSpace(NAME.lastIndex);
      if (text[pos] !== ">") return null;
      pos += 1;
      open.pop();
    } else {
      NAME.lastIndex = pos + 1;
      const name = NAME.exec(text);
      if (!name) return null;
      const node: SvgNode = { name: name[0], attrs: [], children: [] };
      const seen = new Set<string>();
      pos = NAME.lastIndex;
      for (;;) {
        ATTRIBUTE.lastIndex = pos;
        const attr = ATTRIBUTE.exec(text);
        if (!attr) break;
        const value = decode(attr[2] ?? attr[3] ?? "");
        if (value === null || seen.has(attr[1]!)) return null;
        seen.add(attr[1]!);
        node.attrs.push([attr[1]!, value]);
        pos = ATTRIBUTE.lastIndex;
      }
      pos = skipSpace(pos);
      parent.children.push(node);
      if (text.startsWith("/>", pos)) {
        pos += 2;
      } else if (text[pos] === ">" && open.length <= MAX_DEPTH) {
        pos += 1;
        open.push(node);
      } else {
        return null;
      }
    }
  }
  if (open.length !== 1) return null;
  const elements = top.children.filter((child): child is SvgNode => typeof child !== "string");
  if (elements.length !== 1 || top.children.some((child) => typeof child === "string" && child.trim())) return null;
  return elements[0]!;
}

/** What `children` come to once each is cleaned: a link gives way to what it wraps. */
function cleanChildren(children: ReadonlyArray<SvgNode | string>): Array<SvgNode | string> {
  const out: Array<SvgNode | string> = [];
  for (const child of children) {
    if (typeof child === "string") {
      out.push(child);
    } else if (child.name === "a") {
      // A link is not part of a picture, but what it wraps is.
      out.push(...cleanChildren(child.children));
    } else {
      const kept = cleanNode(child);
      if (kept) out.push(kept);
    }
  }
  return out;
}

/** One element with only what a picture needs, or `null` when the element itself has to go. */
function cleanNode(node: SvgNode): SvgNode | null {
  // A prefixed name is another vocabulary's, whatever its prefix claims to be.
  if (node.name.includes(":") || !ELEMENTS.has(node.name)) return null;
  // By the name each is written out as: `xlink:href` and `href` are one
  // attribute here, as are `XML:space` and `xml:space`, and an element
  // carrying an attribute twice isn't XML at all.
  const attrs = new Map<string, string>();
  let refers = false;
  for (const [fullName, rawValue] of node.attrs) {
    const colon = fullName.indexOf(":");
    const prefix = colon === -1 ? "" : fullName.slice(0, colon).toLowerCase();
    const local = colon === -1 ? fullName : fullName.slice(colon + 1);
    const lower = local.toLowerCase();
    const value = rawValue.trim();
    if (fullName === "xmlns") {
      // Declaring another namespace makes it, and all it holds, something else.
      if (value !== SVG_NS) return null;
    } else if (prefix === "xmlns") {
      // No prefix is written back out, so none needs declaring.
    } else if (lower === "href") {
      // Whatever prefix it wears. A reference stays when it points inside the
      // picture, or — on an <image> — carries a bitmap of its own.
      // With both, the plain `href` is the one that counts, as SVG 2 says.
      if (value.startsWith("#") || (node.name === "image" && EMBEDDED_BITMAP.test(value))) {
        if (!prefix || !attrs.has("href")) attrs.set("href", value);
        refers = true;
      }
    } else if (prefix === "xml") {
      if ((lower === "space" || lower === "lang") && !attrs.has(`xml:${lower}`)) attrs.set(`xml:${lower}`, rawValue);
    } else if (prefix || lower.startsWith("on") || lower === "src" || lower === "action" || lower === "formaction") {
      // An editor's own notes, an event handler, or a way to name another file.
    } else if ((value.includes("(") || lower === "style") && !staysInside(value)) {
      // Paint or style that reaches for something outside the picture.
    } else if (!attrs.has(local)) {
      attrs.set(local, rawValue);
    }
  }
  // An <image> with nothing left to show, or a <use> pointing nowhere, is noise.
  if ((node.name === "image" || node.name === "use") && !refers) return null;
  const children = cleanChildren(node.children);
  if (node.name === "style" && !staysInside(children.filter((child) => typeof child === "string").join(""))) return null;
  return { name: node.name, attrs: [...attrs], children };
}

/**
 * The most elements a picture may come to once each <use> is drawn as what it
 * points at. A few hundred bytes of <use> nested in <use> come to millions,
 * which freezes the canvas, every export and every reader of the HTML page;
 * a real icon or logo comes to a few hundred at most.
 */
const MAX_EXPANDED = 5000;

/** How many elements `root` comes to with every <use> expanded — past the cap, or round a loop, more than the cap. */
function expandedSize(root: SvgNode): number {
  const byId = new Map<string, SvgNode>();
  const index = (n: SvgNode) => {
    const id = n.attrs.find(([key]) => key === "id")?.[1]?.trim();
    if (id && !byId.has(id)) byId.set(id, n);
    for (const child of n.children) if (typeof child !== "string") index(child);
  };
  const memo = new Map<SvgNode, number>();
  const open = new Set<SvgNode>();
  const size = (n: SvgNode): number => {
    const known = memo.get(n);
    if (known !== undefined) return known;
    // A <use> that leads back round to itself: no picture, however drawn.
    if (open.has(n)) return Infinity;
    open.add(n);
    let total = 1;
    for (const child of n.children) {
      if (typeof child !== "string") total += size(child);
      if (total > MAX_EXPANDED) break;
    }
    if (n.name === "use" && total <= MAX_EXPANDED) {
      const href = n.attrs.find(([key]) => key === "href")?.[1] ?? "";
      const target = href.startsWith("#") ? byId.get(href.slice(1)) : undefined;
      if (target) total += size(target);
    }
    open.delete(n);
    memo.set(n, total);
    return total;
  };
  try {
    index(root);
    return size(root);
  } catch {
    // Nested past what the stack holds: not a picture this draws.
    return Infinity;
  }
}

const escapeText = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function write(node: SvgNode): string {
  const attrs = node.attrs.map(([name, value]) => ` ${name}="${escapeText(value).replace(/"/g, "&quot;")}"`).join("");
  if (!node.children.length) return `<${node.name}${attrs}/>`;
  const inside = node.children.map((child) => (typeof child === "string" ? escapeText(child) : write(child))).join("");
  return `<${node.name}${attrs}>${inside}</${node.name}>`;
}

function buildDataUrl(svg: string): string | null {
  const text = svg.replace(PREAMBLE, "").trim();
  if (!/^<svg[\s>]/.test(text) || !/<\/svg\s*>$/.test(text)) return null;
  const parsed = parseSvg(text);
  const root = parsed?.name === "svg" ? cleanNode(parsed) : null;
  if (!root || expandedSize(root) > MAX_EXPANDED) return null;
  const has = (name: string) => root.attrs.some(([key]) => key === name);
  // A canvas in some browsers won't draw an SVG that has no size of its own.
  if (!has("width") && !has("height")) {
    const box = (root.attrs.find(([key]) => key === "viewBox")?.[1] ?? "").trim().split(/[\s,]+/).map(Number);
    if (box.length === 4 && box.every(Number.isFinite) && box[2]! > 0 && box[3]! > 0) {
      root.attrs.push(["width", String(box[2])], ["height", String(box[3])]);
    }
  }
  // A picture is read as an SVG only when it says it is one.
  root.attrs.unshift(["xmlns", SVG_NS]);
  try {
    // Throws on half of a character pair, which a truncated string can end in.
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(write(root))}`;
  } catch {
    return null;
  }
}

/** Checked once per SVG: a registry is resolved again whenever a host's props change. */
const checked = new Map<string, string | null>();
const MAX_CHECKED = 64;

/**
 * An SVG, checked and made into a `data:` URL a picture can show — or `null`
 * when it isn't one this takes: not well-formed SVG, or too large. See the
 * file comment for what is kept of it.
 */
export function svgIconDataUrl(svg: unknown): string | null {
  if (typeof svg !== "string" || svg.length > MAX_SVG_ICON_BYTES) return null;
  const known = checked.get(svg);
  if (known !== undefined) return known;
  const url = buildDataUrl(svg);
  if (checked.size >= MAX_CHECKED) checked.clear();
  checked.set(svg, url);
  return url;
}

// ─── For a canvas ────────────────────────────────────────────────────────────
//
// An exported SVG carries a picture icon as an <image>, and a browser shows
// it. A canvas (PNG, PDF) can only draw a picture that has finished loading,
// and loading is asynchronous while drawing is not — so pictures are loaded
// ahead, and drawing uses the ones that are ready.

const loaded = new Map<string, HTMLImageElement>();
const loading = new Map<string, Promise<HTMLImageElement | null>>();

/** How long a picture icon may take to load before a canvas is drawn without it. */
const LOAD_TIMEOUT_MS = 5000;

/** Load one picture icon for canvas drawing. Resolves `null` where there is no `Image` (a server), it fails, or it takes too long. */
export function loadIconImage(url: string): Promise<HTMLImageElement | null> {
  const ready = loaded.get(url);
  if (ready) return Promise.resolve(ready);
  const pending = loading.get(url);
  if (pending) return pending;
  if (typeof Image === "undefined") return Promise.resolve(null);
  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    // An export waits on this: one that never loads is left out, never waited on for ever.
    const late = setTimeout(() => resolve(null), LOAD_TIMEOUT_MS);
    image.onload = () => {
      clearTimeout(late);
      loaded.set(url, image);
      resolve(image);
    };
    image.onerror = () => {
      clearTimeout(late);
      resolve(null);
    };
    image.src = url;
  }).finally(() => loading.delete(url));
  loading.set(url, promise);
  return promise;
}

/** A picture icon that has finished loading, for a canvas to draw now. */
export function loadedIconImage(url: string): HTMLImageElement | undefined {
  return loaded.get(url);
}

/**
 * Load every picture icon a registry holds. The built-in PNG and PDF
 * exporters wait for this themselves; a host drawing to a canvas on its own
 * (`renderTemplateToCanvas`) awaits it first, or picture icons are left out.
 */
export async function loadIconImages(registry: { iconImages: Readonly<Record<string, string>> }): Promise<void> {
  await Promise.all(Object.values(registry.iconImages).map(loadIconImage));
}
