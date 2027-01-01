/**
 * kit.ts — the shape writers every kind of slide is built with.
 *
 * A slide is drawn from a picture: commands in the picture's pixels, placed
 * on the slide by a `SlideFit`. The kit is that placement and everything that
 * turns one command into DrawingML — a paint into a fill, a stroke into a
 * line, a run of text into a text box, any path into a preset or custom
 * geometry — plus the slide's shape ids and its relationships, which every
 * shape that links to another slide adds to. The diagram's slides, the
 * hierarchy's, the sequence's and the title slide all write their shapes
 * through it, so a card, a cell and a participant are the same DrawingML.
 */
import { approxTextWidth, titleWidthBound } from "../contract/text";
import type { DrawCmd, Gradient } from "../react/draw";
import type { ConnectorGeometry } from "./connector";
import { mapSegs, parsePath, primitiveOf, segsBounds, transformSegs, drawingPath, type Pt, type Rect, type Seg } from "./path";
import { primitivePreset, prstGeomXml } from "./presets";
import { REL_TYPE, type Relationship } from "./package";
import { txBody, type Para, type Run } from "./text";
import { angle, emu, EMU_PER_PT, esc, over, parseColor, solidFill, srgb, type Rgba } from "./xml";

export type PathCmd = Extract<DrawCmd, { op: "path" }>;
export type TextCmd = Extract<DrawCmd, { op: "text" }>;
export type CircleCmd = Extract<DrawCmd, { op: "circle" }>;

/**
 * Where the first baseline of a line of text sits below the top of its
 * line, and how tall the line is, as multiples of the font size — PowerPoint
 * sets single-spaced Arial at about 1.2 em with the baseline a little under
 * one em down. The picture places text by its baseline; these turn that into
 * the top of a text frame.
 */
export const ASCENT = 0.93;
export const LINE = 1.22;

/** PowerPoint's own 16:9 slide width: what the deck's margins and title sizes are given at. */
export const BASE_CX = 12192000;

/** Picture px → slide EMU: `X = ox + (x − px0)·k`. */
export interface SlideFit {
  k: number;
  ox: number;
  oy: number;
  px0: number;
  py0: number;
}

/** A jump to another slide (1-based), shown as the link's tooltip. */
export interface SlideLink {
  slide: number;
  tooltip: string;
}

/** A finished piece of the shape tree and the box it covers, EMU. */
export interface El {
  xml: string;
  box: Rect | null;
}

/** The colours the kit itself reads: the page, for a gradient's fallback and the slide's background. */
export interface KitPalette {
  bg: string;
  surface: string;
}

/** The middle of each side, in the order a rectangle numbers its own (`presetSites`): top, left, bottom, right. */
const SIDE_SITES =
  '<a:cxnLst><a:cxn ang="3cd4"><a:pos x="hc" y="t"/></a:cxn><a:cxn ang="cd2"><a:pos x="l" y="vc"/></a:cxn>' +
  '<a:cxn ang="cd4"><a:pos x="hc" y="b"/></a:cxn><a:cxn ang="0"><a:pos x="r" y="vc"/></a:cxn></a:cxnLst>';

/**
 * How wide a text box must be for a line PowerPoint sets unwrapped. The
 * picture's estimate is a mean glyph, and capitals (an eyebrow, a chip's
 * caps) run far wider than the mean — so they are counted apart, and the
 * whole is rounded up: a box is anchored where the picture anchored its
 * text, so too wide costs nothing and too narrow wraps or spills.
 */
export function boxWidth(text: string, size: number, font: "mono" | "sans", bold: boolean): number {
  if (font === "mono") return approxTextWidth(text, size, "mono") * 1.12;
  const caps = (text.match(/[A-Z0-9]/g) ?? []).length;
  const em = caps * 0.7 + (text.length - caps) * 0.53;
  return em * size * (bold ? 1.12 : 1.04);
}

/** Whether the picture cut a text short to draw this. */
export const isCut = (drawn: string, whole: string) => drawn !== whole && drawn.endsWith("…");

/** The words' own font, as its widths are judged: names are bold. */
export type WordsFont = "mono" | "sans" | "sans-bold";
/** How wide the deck's own font may set a text: `titleWidthBound` is of a wider one, which Arial stays inside of by 6% in bold and 12% in regular. */
export const widthOf = (text: string, size: number, font: WordsFont) => (font === "mono" ? approxTextWidth(text, size, "mono") : titleWidthBound(text, size) * (font === "sans" ? 0.9 : 0.95));

/** How many lines PowerPoint sets a text in: by words, and one that is too long for a line by its characters. */
export function linesIn(text: string, size: number, width: number, font: WordsFont): number {
  let lines = 0;
  for (const paragraph of text.split("\n")) {
    let line = "";
    lines += 1;
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (widthOf(next, size, font) <= width) {
        line = next;
        continue;
      }
      if (line) lines += 1;
      const over = widthOf(word, size, font) / width;
      if (over > 1) lines += Math.ceil(over) - 1;
      line = over > 1 ? word.slice(-Math.max(1, Math.floor(word.length / Math.ceil(over)))) : word;
    }
  }
  return lines;
}

/**
 * A text for a place that holds so many lines of it: whole if it fits, else
 * cut short, as the picture's is. PowerPoint wraps what doesn't fit, over
 * whatever stands beneath.
 */
export function onLines(text: string, lines: number, size: number, width: number, font: WordsFont = "sans-bold"): string {
  const fits = (t: string) => linesIn(t, size, width, font) <= lines;
  if (fits(text)) return text;
  // By characters, never through half of one.
  const all = [...text.replace(/…$/, "")];
  const cut = (n: number) => `${all.slice(0, n).join("").trimEnd()}…`;
  let [least, most] = [1, all.length];
  while (least < most) {
    const half = Math.ceil((least + most) / 2);
    if (fits(cut(half))) least = half;
    else most = half - 1;
  }
  return cut(least);
}

/** What a shape says of itself to whoever asks: its description, after its name where the slide has that cut short. */
export const aboutCut = (said: string, name: string, descr: string | undefined): string | undefined =>
  !isCut(said, name) ? descr : descr ? `${name}. ${descr}` : name;

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
/** Is this drawn line a piece of `whole` — a wrapped line, or one cut short with an ellipsis? */
export const pieceOf = (line: string, whole: string) => {
  const t = norm(line).replace(/…$/, "").trim();
  return t.length > 0 && norm(whole).includes(t);
};

export function union(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

export type Stroke = { stroke?: string; strokeAlpha?: number; strokeWidth?: number; dash?: number[]; round?: boolean };

export interface ShapeSpec {
  id?: number;
  name: string;
  descr?: string;
  link?: SlideLink;
  txBox?: boolean;
  box: Rect;
  rot?: number;
  flipH?: boolean;
  flipV?: boolean;
  geom: string;
  fill: string;
  line: string;
  effect?: string;
  text?: string;
}

export type Kit = ReturnType<typeof createKit>;

/** The shape writers for one slide, placed by `fit`. */
export function createKit(fit: SlideFit, palette: KitPalette) {
  let nextId = 2;
  const newId = () => nextId++;
  const rels: Relationship[] = [{ id: "rId1", type: REL_TYPE.slideLayout, target: "../slideLayouts/slideLayout1.xml" }];
  const relBySlide = new Map<number, string>();
  const relFor = (slide: number) => {
    let rid = relBySlide.get(slide);
    if (!rid) {
      rid = `rId${rels.length + 1}`;
      relBySlide.set(slide, rid);
      rels.push({ id: rid, type: REL_TYPE.slide, target: `slide${slide}.xml` });
    }
    return rid;
  };
  const linkXml = (link: SlideLink | undefined) =>
    link ? `<a:hlinkClick r:id="${relFor(link.slide)}" action="ppaction://hlinksldjump" tooltip="${esc(link.tooltip)}"/>` : "";

  // ── Units ──
  const X = (x: number) => fit.ox + (x - fit.px0) * fit.k;
  const Y = (y: number) => fit.oy + (y - fit.py0) * fit.k;
  const P = (p: Pt): Pt => ({ x: X(p.x), y: Y(p.y) });
  const len = (px: number) => px * fit.k;
  /** A drawn size in px, raised to the 8pt floor at this slide's scale. */
  const floorPx = (8 * EMU_PER_PT) / fit.k;
  const textPx = (px: number) => Math.max(px, floorPx);
  const pt = (px: number) => (textPx(px) * fit.k) / EMU_PER_PT;
  const rectOf = (b: { x: number; y: number; width: number; height: number }): Rect => ({
    x: X(b.x),
    y: Y(b.y),
    w: len(b.width),
    h: len(b.height),
  });

  const bg = parseColor(palette.bg) ?? { hex: "0f172a", alpha: 1 };
  const surface = parseColor(palette.surface) ?? bg;

  // ── Paint ──
  const gradFill = (g: Gradient, box: Rect, alpha: number, under: Rgba | null): string => {
    const from = parseColor(g.from) ?? surface;
    const to = parseColor(g.to) ?? surface;
    const dx = X(g.x2) - X(g.x1);
    const dy = Y(g.y2) - Y(g.y1);
    if (!dx && !dy) return solidFill(under ? over(from, under, alpha) : from, under ? 1 : alpha);
    // A linear gradient spans the shape's box along its angle, from the
    // first corner the direction meets to the last (`scaled="0"`). The
    // picture's endpoints are placed on that span, and the colour is flat
    // past them — what an SVG gradient pads to.
    const th = Math.atan2(dy, dx);
    const [cos, sin] = [Math.cos(th), Math.sin(th)];
    const proj = (x: number, y: number) => x * cos + y * sin;
    const corners = [proj(box.x, box.y), proj(box.x + box.w, box.y), proj(box.x, box.y + box.h), proj(box.x + box.w, box.y + box.h)];
    const lo = Math.min(...corners);
    const span = Math.max(...corners) - lo || 1;
    const p1 = (proj(X(g.x1), Y(g.y1)) - lo) / span;
    const p2 = (proj(X(g.x2), Y(g.y2)) - lo) / span;
    const colorAt = (t: number) => over(to, from, Math.min(1, Math.max(0, (t - p1) / (p2 - p1 || 1))));
    const stops = [...new Set([0, p1, p2, 1].filter((s) => s >= 0 && s <= 1).map((s) => Math.round(s * 100000)))].sort((a, b) => a - b);
    const gs = stops
      .map((s) => {
        const c = colorAt(s / 100000);
        return `<a:gs pos="${s}">${under ? srgb(over(c, under, alpha)) : srgb(c, alpha)}</a:gs>`;
      })
      .join("");
    return `<a:gradFill flip="none" rotWithShape="1"><a:gsLst>${gs}</a:gsLst><a:lin ang="${angle((th * 180) / Math.PI)}" scaled="0"/></a:gradFill>`;
  };
  /** A path command's fill — composited over `under` when it lies on an opaque coat. */
  const fillOf = (cmd: PathCmd | undefined, box: Rect, under: Rgba | null = null): string => {
    if (!cmd) return under ? solidFill(under) : "<a:noFill/>";
    if (cmd.gradient) return gradFill(cmd.gradient, box, cmd.fillAlpha ?? 1, under);
    const c = parseColor(cmd.fill);
    if (!c) return under ? solidFill(under) : "<a:noFill/>";
    if (under) return solidFill(over(c, under, c.alpha * (cmd.fillAlpha ?? 1)));
    return solidFill(c, cmd.fillAlpha ?? 1);
  };
  const lineOf = (cmd: Stroke | undefined, scale = 1, ends = ""): string => {
    const c = parseColor(cmd?.stroke);
    const widthPx = (cmd?.strokeWidth ?? 1) * scale;
    if (!cmd || !c || !(widthPx > 0)) return "<a:ln><a:noFill/></a:ln>";
    const dash = cmd.dash?.filter((n) => n > 0) ?? [];
    const pairs = dash.length % 2 ? [...dash, ...dash] : dash;
    // Dash lengths are hundred-thousandths of the line's own width.
    const ds = (n: number) => Math.max(1, Math.round((n / widthPx) * 100000));
    const custDash = pairs.length
      ? `<a:custDash>${pairs.reduce<string>((out, n, i) => (i % 2 ? out : `${out}<a:ds d="${ds(n)}" sp="${ds(pairs[i + 1]!)}"/>`), "")}</a:custDash>`
      : "";
    return (
      `<a:ln w="${Math.max(1, emu(len(widthPx)))}" cap="${cmd.round ? "rnd" : "flat"}">` +
      solidFill(c, cmd.strokeAlpha ?? 1) +
      custDash +
      (cmd.round ? "<a:round/>" : '<a:miter lim="800000"/>') +
      ends +
      "</a:ln>"
    );
  };
  const shadowOf = (cmd: PathCmd | undefined): string => {
    const sh = cmd?.shadow;
    const c = parseColor(sh?.color);
    if (!sh || !c) return "";
    return `<a:effectLst><a:outerShdw blurRad="${emu(len(sh.blur))}" dist="${emu(len(sh.dy))}" dir="5400000" algn="t" rotWithShape="0">${srgb(c, sh.alpha)}</a:outerShdw></a:effectLst>`;
  };

  // ── Shapes ──
  const sp = (o: ShapeSpec): El => {
    const id = o.id ?? newId();
    const xfrmAttrs = `${o.rot ? ` rot="${angle(o.rot)}"` : ""}${o.flipH ? ' flipH="1"' : ""}${o.flipV ? ' flipV="1"' : ""}`;
    const xml =
      `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${esc(o.name)}"${o.descr ? ` descr="${esc(o.descr)}"` : ""}>${linkXml(o.link)}</p:cNvPr>` +
      `<p:cNvSpPr${o.txBox ? ' txBox="1"' : ""}/><p:nvPr/></p:nvSpPr>` +
      `<p:spPr><a:xfrm${xfrmAttrs}><a:off x="${emu(o.box.x)}" y="${emu(o.box.y)}"/><a:ext cx="${Math.max(0, emu(o.box.w))}" cy="${Math.max(0, emu(o.box.h))}"/></a:xfrm>` +
      `${o.geom}${o.fill}${o.line}${o.effect ?? ""}</p:spPr>${o.text ?? ""}</p:sp>`;
    return { xml, box: o.box };
  };
  const group = (name: string, children: Array<El | null>): El | null => {
    const kids = children.filter((c): c is El => !!c && !!c.xml);
    if (!kids.length) return null;
    if (kids.length === 1) return kids[0]!;
    const box = kids.reduce<Rect | null>((acc, k) => union(acc, k.box), null) ?? { x: 0, y: 0, w: 0, h: 0 };
    const xf = `<a:off x="${emu(box.x)}" y="${emu(box.y)}"/><a:ext cx="${emu(box.w)}" cy="${emu(box.h)}"/>`;
    return {
      xml:
        `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${newId()}" name="${esc(name)}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
        `<p:grpSpPr><a:xfrm>${xf}${xf.replace("<a:off", "<a:chOff").replace("<a:ext", "<a:chExt")}</a:xfrm></p:grpSpPr>` +
        kids.map((k) => k.xml).join("") +
        "</p:grpSp>",
      box,
    };
  };
  /** `sites` gives it a rectangle's connection sites, in a rectangle's order: something to glue a line to. */
  const custGeom = (paths: Array<{ segs: Seg[]; fill: boolean }>, box: Rect, sites = false) =>
    `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/>${sites ? SIDE_SITES : "<a:cxnLst/>"}<a:rect l="l" t="t" r="r" b="b"/><a:pathLst>` +
    paths.map((p) => drawingPath(p.segs, { x: box.x, y: box.y }, box, { fill: p.fill })).join("") +
    "</a:pathLst></a:custGeom>";

  /**
   * A line along the route `g` draws: a connector glued to its shapes where one
   * of PowerPoint's own draws it, else the same outline as a plain shape.
   * PowerPoint takes no other geometry on a connector: it calls the file
   * damaged and opens the slide blank.
   */
  const lineXml = (o: { id: number; name: string; descr?: string; glue?: string; g: ConnectorGeometry; line: string }): string => {
    const { g } = o;
    const own = g.prst === null;
    const [tag, nv, cNv] = own ? ["p:sp", "p:nvSpPr", "<p:cNvSpPr/>"] : ["p:cxnSp", "p:nvCxnSpPr", o.glue ? `<p:cNvCxnSpPr>${o.glue}</p:cNvCxnSpPr>` : "<p:cNvCxnSpPr/>"];
    const geom = g.prst === null ? custGeom([{ segs: g.custom!, fill: false }], { x: g.x, y: g.y, w: g.w, h: g.h }) : prstGeomXml({ prst: g.prst, ...(g.adj ? { adj: g.adj } : {}) });
    return (
      `<${tag}><${nv}><p:cNvPr id="${o.id}" name="${esc(o.name)}"${o.descr ? ` descr="${esc(o.descr)}"` : ""}/>${cNv}<p:nvPr/></${nv}>` +
      `<p:spPr><a:xfrm${g.rot ? ` rot="${angle(g.rot)}"` : ""}${g.flipH ? ' flipH="1"' : ""}${g.flipV ? ' flipV="1"' : ""}>` +
      `<a:off x="${g.x}" y="${g.y}"/><a:ext cx="${Math.max(0, g.w)}" cy="${Math.max(0, g.h)}"/></a:xfrm>` +
      `${geom}${own ? "<a:noFill/>" : ""}${o.line}</p:spPr></${tag}>`
    );
  };

  // ── Text ──
  const runOf = (c: TextCmd, text = c.text): Run => ({
    text,
    size: pt(c.size),
    bold: (c.weight ?? 400) >= 600,
    color: parseColor(c.color),
    ...(c.alpha !== undefined && c.alpha < 1 ? { alpha: c.alpha } : {}),
    font: c.font,
  });
  const alignOf = (c: TextCmd) => (c.anchor === "middle" ? "ctr" : c.anchor === "end" ? "r" : "l") as Para["align"];
  /**
   * Lines of text the picture set at fixed baselines, as one text box that
   * puts them there: one paragraph per drawn line, unwrapped, the box hung
   * from its anchor. `halo` paints the page colour behind the words, as the
   * picture's halo knocks the line out under a label.
   */
  /** `over` a line: its last line of words keeps its place, where PowerPoint's wider pitch would sink it onto that line. */
  const textBox = (lines: TextCmd[], name: string, link?: SlideLink, over = false): El | null => {
    const first = lines[0];
    if (!first) return null;
    const s = textPx(first.size);
    // Generous: the estimate is a model of a font, and a box too narrow for
    // PowerPoint's own glyphs would wrap or spill — wider costs nothing, the
    // text is anchored where the picture anchored it.
    const widest = Math.max(...lines.map((l) => boxWidth(l.text, textPx(l.size), l.font, (l.weight ?? 400) >= 600)));
    const padX = first.halo || first.knockout ? 3 : 0;
    const w = widest + 2 * padX + 4;
    const pitch = lines.length > 1 ? (lines[lines.length - 1]!.y - first.y) / (lines.length - 1) : s * LINE;
    const h = (lines.length - 1) * pitch + s * LINE;
    const left = first.anchor === "middle" ? first.x - w / 2 : first.anchor === "end" ? first.x - w + padX : first.x - padX;
    const top = first.y - s * ASCENT - (over ? (lines.length - 1) * Math.max(0, s * LINE - pitch) : 0);
    let box: Rect = { x: X(left), y: Y(top), w: len(w), h: len(h) };
    let rot = 0;
    if (first.rotateDeg) {
      // The picture turns text about its own anchor point; a shape turns
      // about its centre — so the centre is carried round the anchor first.
      const r = (first.rotateDeg * Math.PI) / 180;
      const cx = left + w / 2 - first.x;
      const cy = top + h / 2 - first.y;
      const mx = first.x + cx * Math.cos(r) - cy * Math.sin(r);
      const my = first.y + cx * Math.sin(r) + cy * Math.cos(r);
      box = { x: X(mx - w / 2), y: Y(my - h / 2), w: len(w), h: len(h) };
      rot = first.rotateDeg;
    }
    const back = parseColor(first.halo?.color ?? first.knockout?.color);
    const paras: Para[] = lines.map((l) => ({ runs: [runOf(l)], align: alignOf(l) }));
    // Extra pitch past PowerPoint's single spacing, as space before each line.
    const extra = Math.max(0, pitch - s * LINE);
    if (extra > 0) for (const p of paras.slice(1)) p.spaceBefore = len(extra) / EMU_PER_PT;
    return sp({
      name,
      txBox: true,
      box,
      rot,
      link,
      geom: prstGeomXml({ prst: "rect" }),
      fill: back ? solidFill(back) : "<a:noFill/>",
      line: "<a:ln><a:noFill/></a:ln>",
      text: txBody(paras, { wrap: false, inset: { l: len(padX), t: 0, r: len(padX), b: 0 }, anchor: "t", autofit: "none" }),
    });
  };

  // ── Furniture: any one command, converted as it is ──
  const ellipse = (c: CircleCmd, name: string, link?: SlideLink, id?: number): El => {
    const box = { x: X(c.cx - c.r), y: Y(c.cy - c.r), w: len(c.r * 2), h: len(c.r * 2) };
    return sp({
      id,
      name,
      link,
      box,
      geom: prstGeomXml({ prst: "ellipse" }),
      fill: solidFill(parseColor(c.fill)),
      line: c.stroke ? lineOf({ stroke: c.stroke, strokeWidth: c.strokeWidth ?? 1 }) : "<a:ln><a:noFill/></a:ln>",
    });
  };
  const decor = (cmd: DrawCmd, name: string, link?: SlideLink): El | null => {
    switch (cmd.op) {
      case "path": {
        const hasFill = !!cmd.gradient || !!parseColor(cmd.fill);
        const hasStroke = !!parseColor(cmd.stroke) && (cmd.strokeWidth ?? 1) > 0;
        if (!hasFill && !hasStroke) return null;
        const prim = cmd.transform ? null : primitiveOf(cmd.d);
        const preset = prim ? primitivePreset(prim) : null;
        if (prim && preset) {
          const world =
            prim.kind === "line"
              ? { x: Math.min(prim.x1, prim.x2), y: Math.min(prim.y1, prim.y2), w: Math.abs(prim.x2 - prim.x1), h: Math.abs(prim.y2 - prim.y1) }
              : prim;
          const box = { x: X(world.x), y: Y(world.y), w: len(world.w), h: len(world.h) };
          return sp({
            name,
            link,
            box,
            flipH: prim.kind === "line" ? prim.x2 < prim.x1 : preset.flipH,
            flipV: prim.kind === "line" ? prim.y2 < prim.y1 : preset.flipV,
            geom: prstGeomXml(preset),
            fill: hasFill && prim.kind !== "line" ? fillOf(cmd, box) : "<a:noFill/>",
            line: hasStroke ? lineOf(cmd) : "<a:ln><a:noFill/></a:ln>",
            effect: shadowOf(cmd),
          });
        }
        let segs = parsePath(cmd.d);
        if (cmd.transform) segs = transformSegs(segs, cmd.transform);
        const world = segsBounds(segs);
        if (!world) return null;
        const box = { x: X(world.x), y: Y(world.y), w: len(world.w), h: len(world.h) };
        return sp({
          name,
          link,
          box,
          geom: custGeom([{ segs: mapSegs(segs, P), fill: hasFill }], box),
          fill: hasFill ? fillOf(cmd, box) : "<a:noFill/>",
          line: hasStroke ? lineOf(cmd, cmd.transform?.scale ?? 1) : "<a:ln><a:noFill/></a:ln>",
          effect: shadowOf(cmd),
        });
      }
      case "circle":
        return ellipse(cmd, name, link);
      case "poly": {
        const pts = String(cmd.points)
          .trim()
          .split(/[\s]+/)
          .map((pair) => pair.split(",").map(Number))
          .filter((p) => p.length === 2 && p.every(Number.isFinite))
          .map(([px, py]) => {
            const r = (cmd.rotateDeg * Math.PI) / 180;
            return { x: cmd.tx + px! * Math.cos(r) - py! * Math.sin(r), y: cmd.ty + px! * Math.sin(r) + py! * Math.cos(r) };
          });
        if (pts.length < 2) return null;
        const segs: Seg[] = [{ op: "M", p: pts[0]! }, ...pts.slice(1).map((p): Seg => ({ op: "L", p })), { op: "Z" }];
        const world = segsBounds(segs)!;
        const box = { x: X(world.x), y: Y(world.y), w: len(world.w), h: len(world.h) };
        return sp({ name, link, box, geom: custGeom([{ segs: mapSegs(segs, P), fill: true }], box), fill: solidFill(parseColor(cmd.fill)), line: "<a:ln><a:noFill/></a:ln>" });
      }
      case "text":
        return textBox([cmd], name, link);
      default:
        // The dot grid, a picture icon's image, an interactive page's targets.
        return null;
    }
  };

  /** An icon's strokes as one shape of custom geometry, framed on the icon's own 24-unit grid. */
  const iconEl = (strokes: PathCmd[], name: string, link?: SlideLink): El | null => {
    const first = strokes[0];
    if (!first?.transform) return null;
    const t = first.transform;
    const box = { x: X(t.tx), y: Y(t.ty), w: len(24 * t.scale), h: len(24 * t.scale) };
    // An icon that is filled in (a sending event's) keeps its colour inside its lines.
    const filled = !!first.fill && first.fill !== "none";
    const paths = strokes.map((s) => ({ segs: mapSegs(transformSegs(parsePath(s.d), s.transform ?? t), P), fill: filled }));
    return sp({ name, link, box, geom: custGeom(paths, box), fill: filled ? solidFill(parseColor(first.fill!)) : "<a:noFill/>", line: lineOf({ ...first, round: true }, t.scale) });
  };

  return {
    fit,
    bg,
    rels,
    newId,
    relFor,
    linkXml,
    X,
    Y,
    P,
    len,
    textPx,
    pt,
    rectOf,
    fillOf,
    lineOf,
    shadowOf,
    sp,
    group,
    custGeom,
    lineXml,
    runOf,
    alignOf,
    textBox,
    decor,
    ellipse,
    iconEl,
  };
}

/** The small title naming a level: the path down to it, then itself — leading back up when it can. */
export interface LevelTitle {
  crumbs: string[];
  current: string;
  back?: SlideLink;
}

export function titleEl(kit: Kit, t: LevelTitle, size: { cx: number }, palette: { text: string; textDim: string }): El {
  const u = size.cx / BASE_CX;
  const pts = 12 * u;
  const dim = parseColor(palette.textDim);
  const ink = parseColor(palette.text);
  const runs: Run[] = [
    ...t.crumbs.map((c): Run => ({ text: `${c}  ›  `, size: pts, color: dim })),
    { text: t.current, size: pts, bold: true, color: ink },
  ];
  const margin = 0.2 * 914400 * u;
  return kit.sp({
    name: "Level title",
    txBox: true,
    link: t.back,
    box: { x: margin, y: margin * 0.6, w: size.cx - 2 * margin, h: pts * EMU_PER_PT * 1.5 },
    geom: prstGeomXml({ prst: "rect" }),
    fill: "<a:noFill/>",
    line: "<a:ln><a:noFill/></a:ln>",
    text: txBody([{ runs }], { wrap: true, inset: { l: 0, t: 0, r: 0, b: 0 }, anchor: "t", autofit: "norm" }),
  });
}

/** A whole slide part: its name, its background and its shapes, front last. */
export function slideXml(name: string, bg: Rgba, shapes: Array<El | null>): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
    `<p:cSld name="${esc(name)}"><p:bg><p:bgPr>${solidFill(bg)}<a:effectLst/></p:bgPr></p:bg><p:spTree>` +
    '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
    shapes
      .filter((e): e is El => !!e)
      .map((e) => e.xml)
      .join("") +
    "</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>"
  );
}
