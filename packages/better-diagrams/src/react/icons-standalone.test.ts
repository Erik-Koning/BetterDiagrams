/**
 * icons-standalone.test.ts — what stands on a diagram without being a box:
 * the icon shape, the side its name stands on, the default set of icons,
 * and a host's own icon given as a whole SVG.
 */
import { describe, expect, it, vi } from "vitest";
import { captionSides } from "../contract/captions";
import { ICON_SHAPE_FILL, isGlyphShape, isIconShape } from "../contract/shapes";
import { ICON_NAMES, captionReach, hangAbove, hangBelow, isGlyphKind, scaleZoneMembers, validateTemplate } from "../contract/schema";
import { autoPlace } from "../contract/arrange";
import { captionSize } from "../contract/shapes";
import { validateTemplateReport } from "../contract/validation-report";
import { diagramJsonSchema } from "../contract/json-schema";
import { BUILTIN_ICON_PATHS } from "./icons";
import { ICON_KEYWORDS, suggestIcons } from "./icon-suggest";
import { createRegistry } from "./create-registry";
import { documentOptions, iconArt, iconPaths, kindDef, registryValidateOptions } from "./registry-types";
import { renderTemplateToSvg, renderTemplateToC4Puml } from "./exporters";
import { scopedView } from "../contract/scope";
import { silhouettePath } from "./shapes";
import { MAX_SVG_ICON_BYTES, loadIconImage, loadIconImages, loadedIconImage, svgIconDataUrl } from "./svg-icon";
import { drawToCanvas, drawToSvg } from "./draw";

const LOGO = '<svg viewBox="0 0 24 24"><rect width="24" height="24" rx="5" fill="#0f766e"/></svg>';

describe("the icon shape", () => {
  it("is a glyph: a mark with its name beside it, and no outline of its own", () => {
    expect(isIconShape("icon")).toBe(true);
    expect(isGlyphShape("icon")).toBe(true);
    expect(isIconShape("circle")).toBe(false);
    expect(isGlyphKind("actor")).toBe(true);
    expect(isGlyphKind("icon")).toBe(true);
    const outline = silhouettePath("icon", 0, 0, 48, 48);
    expect(outline.bare).toBe(true);
    // Still a box to ring when it is selected.
    expect(outline.body).toMatch(/^M /);
    expect(silhouettePath("circle", 0, 0, 48, 48).bare).toBeUndefined();
    expect(ICON_SHAPE_FILL).toBeGreaterThan(0.8);
  });

  it("is what an actor and an icon draw as, each with an icon to wear", () => {
    const registry = createRegistry();
    expect(kindDef(registry, "actor")).toMatchObject({ label: "Actor", shape: "icon", icon: "user" });
    expect(kindDef(registry, "icon")).toMatchObject({ label: "Icon", shape: "icon" });
    expect(iconPaths(registry, kindDef(registry, "icon").icon)).toBeDefined();
    expect(registry.kindOrder.indexOf("actor")).toBeLessThan(registry.kindOrder.indexOf("table"));
  });
});

describe("captionSide", () => {
  const doc = (captionSide?: unknown) =>
    validateTemplate({
      version: 1,
      nodes: [
        { id: "user", label: "Patient", kind: "actor", x: 0, y: 0, ...(captionSide ? { captionSide } : {}) },
        { id: "api", label: "API", kind: "service", x: 0, y: 300 },
      ],
      // Straight down: the line leaves the actor by its bottom.
      edges: [{ id: "e", source: "user", target: "api" }],
    });

  it("is kept when it is a side and dropped, with a note, when it isn't", () => {
    expect(doc("right").nodes[0].captionSide).toBe("right");
    expect(doc().nodes[0].captionSide).toBeUndefined();
    const { template, issues } = validateTemplateReport({
      version: 1,
      nodes: [{ id: "user", label: "Patient", kind: "actor", x: 0, y: 0, captionSide: "inside" }],
      edges: [],
    });
    expect(template.nodes[0].captionSide).toBeUndefined();
    expect(issues.some((i) => i.path === "/nodes/0/captionSide")).toBe(true);
    expect(JSON.stringify(diagramJsonSchema())).toContain('"captionSide"');
  });

  it("wins over the side the lines leave free", () => {
    // Left alone, the name moves off the bottom, where the line is.
    expect(captionSides(doc()).get("user")).toBe("top");
    expect(captionSides(doc("left")).get("user")).toBe("left");
    // Stated as the bottom, it stays there, line or no line.
    expect(captionSides(doc("bottom")).has("user")).toBe(false);
  });
});

describe("the icons that come with it", () => {
  const STANDALONE = ICON_NAMES.slice(ICON_NAMES.indexOf("actor"), ICON_NAMES.indexOf("error"));

  it("include a set for what is not a box: people, places, devices, vehicles, the network, things", () => {
    expect(STANDALONE.length).toBeGreaterThanOrEqual(40);
    expect(STANDALONE.length).toBeLessThanOrEqual(50);
    for (const name of ["actor", "admin", "developer", "building", "hospital", "laptop", "printer", "truck", "wifi", "firewall", "phone", "briefcase"]) {
      expect(STANDALONE).toContain(name);
    }
  });

  it("have a drawing and search words for every name, and a name for every drawing", () => {
    for (const name of ICON_NAMES) {
      if (name === "none") continue;
      expect(BUILTIN_ICON_PATHS[name]?.length, name).toBeGreaterThan(0);
      expect(ICON_KEYWORDS[name]?.length, name).toBeGreaterThan(0);
    }
    expect(Object.keys(BUILTIN_ICON_PATHS).sort()).toEqual(ICON_NAMES.filter((n) => n !== "none").sort());
  });

  it("are drawn on the 24×24 grid, as stroke paths that start with a move", () => {
    for (const name of STANDALONE) {
      for (const d of BUILTIN_ICON_PATHS[name]) {
        expect(d, name).toMatch(/^M-?[\d.]+ -?[\d.]+/);
        // No number written with a trailing zero or a stray digit run.
        expect(d, name).not.toMatch(/\.\d*0(?![\d.])/);
      }
    }
  });

  it("are found by what a box is called", () => {
    const names = [...ICON_NAMES];
    expect(suggestIcons("Delivery fleet", names)).toContain("truck");
    expect(suggestIcons("Regional warehouse", names)).toContain("warehouse");
    expect(suggestIcons("Support helpdesk", names)).toContain("headset");
  });
});

describe("svgIconDataUrl", () => {
  it("takes an SVG and hands back a data URL an <img> can show", () => {
    const url = svgIconDataUrl(LOGO)!;
    expect(url.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
    const svg = decodeURIComponent(url.slice(url.indexOf(",") + 1));
    // An <img> needs the namespace; it is added when the SVG left it out.
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('fill="#0f766e"');
    // An XML declaration and a comment ahead of the root are fine.
    expect(svgIconDataUrl(`<?xml version="1.0"?>\n<!-- logo -->\n${LOGO}`)).toBe(url);
  });

  it("refuses what is not an SVG, or is too large to be an icon", () => {
    for (const bad of ["", "M12 2l9 5", "<div>no</div>", "<svg>unclosed", 12, null, undefined, ["M0 0"]]) {
      expect(svgIconDataUrl(bad)).toBeNull();
    }
    expect(svgIconDataUrl(`<svg>${" ".repeat(MAX_SVG_ICON_BYTES)}</svg>`)).toBeNull();
  });

  it("takes out anything that could run or fetch", () => {
    const dirty =
      '<svg viewBox="0 0 24 24" onload="alert(1)"><script>alert(2)</script>' +
      '<foreignObject><iframe src="https://example.test"/></foreignObject>' +
      '<a href="https://example.test/x"><circle cx="12" cy="12" r="5" onclick="alert(3)" fill="url(https://example.test/p.svg#g)"/></a>' +
      '<use href="#own"/><image href="data:image/png;base64,AAAA"/><rect fill="url(#grad)"/></svg>';
    const svg = decodeURIComponent(svgIconDataUrl(dirty)!.split(",")[1]);
    expect(svg).not.toMatch(/script|foreignObject|iframe|onload|onclick|alert|example\.test/);
    // A link goes; the shape it wrapped stays, without the fill that named another file.
    expect(svg).toMatch(/<circle cx="12" cy="12" r="5"\s*\/>/);
    // What points inside the picture, or carries a bitmap of its own, stays.
    expect(svg).toContain('href="#own"');
    expect(svg).toContain('href="data:image/png;base64,AAAA"');
    expect(svg).toContain('fill="url(#grad)"');
  });

  it("refuses markup that is not well-formed, rather than guess at it", () => {
    expect(svgIconDataUrl('<svg><a href=javascript:alert(1)><circle r="5"/></a></svg>')).toBeNull();
    expect(svgIconDataUrl('<svg viewBox="0 0 24 24"><g><rect width="4" height="4"></svg>')).toBeNull();
    // An attribute spliced out of two halves is not XML either.
    expect(svgIconDataUrl('<svg><rect o href="x"nload="alert(1)"/></svg>')).toBeNull();
    // Entities of its own would be expanded before anything was checked.
    expect(svgIconDataUrl('<!DOCTYPE svg [<!ENTITY x "y">]><svg><text>&x;</text></svg>')).toBeNull();
  });

  it("keeps only what a picture is made of, however the rest is dressed", () => {
    const cleaned = (svg: string) => decodeURIComponent(svgIconDataUrl(svg)!.split(",")[1]);
    const each = [
      '<s:script xmlns:s="http://www.w3.org/2000/svg">alert(1)</s:script>',
      '<img xmlns="http://www.w3.org/1999/xhtml" src="https://example.test/p.png"/>',
      '<h:iframe xmlns:h="http://www.w3.org/1999/xhtml" src="https://example.test/"/>',
      '<use xmlns:x="http://www.w3.org/1999/xlink" x:href="https://example.test/a.svg#b"/>',
      '<image xmlns:x="http://www.w3.org/1999/xlink" x:href="https://example.test/a.png"/>',
      '<filter id="f"><feImage href="https://example.test/a.png"/></filter>',
      '<rect width="4" height="4"><set attributeName="href" to="https://example.test/"/></rect>',
      '<rect width="4" height="4"><animate attributeName="fill" values="java&#115;cript:alert(1)"/></rect>',
      '<rect width="4" height="4" style="fill:u&#114;l(https://example.test/p.svg#g)"/>',
      '<rect width="4" height="4" style="fill:\\75rl(https://example.test/p.svg#g)"/>',
      '<rect width="4" height="4" style="background:image-set(&quot;https://example.test/a.png&quot; 1x)"/>',
      '<style>@&#105;mport "https://example.test/a.css";</style>',
      '<style>@\\69mport "https://example.test/a.css";</style>',
      '<style>rect { fill: url("https://example.test/a\'b.svg#g") }</style>',
      "<!-- <script>alert(1)</script> --><?php echo 1 ?>",
    ];
    for (const inside of each) {
      const svg = cleaned(`<svg viewBox="0 0 24 24">${inside}<circle cx="12" cy="12" r="5"/></svg>`);
      expect(svg, inside).not.toMatch(/example\.test|script|alert|iframe|<img|import|feImage|animate|<set|php/i);
      expect(svg, inside).toContain("<circle");
    }
    // A stylesheet that draws with the picture's own parts is kept.
    expect(cleaned('<svg viewBox="0 0 24 24"><style>.a{fill:url(#g);stroke:#0f766e}</style><rect class="a"/></svg>')).toContain(
      ".a{fill:url(#g);stroke:#0f766e}",
    );
  });

  it("writes an attribute once when the picture carried it under two names", () => {
    const cleaned = decodeURIComponent(
      svgIconDataUrl(
        '<svg xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 24 24" XML:space="preserve" xml:space="default">' +
          '<defs><circle id="a" r="5"/><circle id="b" r="3"/></defs>' +
          '<use xlink:href="#b" href="#a"/><use href="#a" xlink:href="#b"/></svg>',
      )!.split(",")[1],
    );
    for (const element of cleaned.match(/<[a-z]+[^>]*>/gi)!) {
      const names = [...element.matchAll(/\s([\w:-]+)=/g)].map((m) => m[1]);
      expect(new Set(names).size, element).toBe(names.length);
    }
    // The plain href is the one that counts, whichever came first.
    expect(cleaned.match(/<use [^>]*>/g)).toEqual(['<use href="#a"/>', '<use href="#a"/>']);
    // What comes out is itself a picture the check takes.
    expect(svgIconDataUrl(cleaned)).not.toBeNull();
  });

  it("gives a picture with only a viewBox a size, which a canvas needs to draw it", () => {
    const svg = decodeURIComponent(svgIconDataUrl('<svg viewBox="0 0 48 32"><rect width="48" height="32"/></svg>')!.split(",")[1]);
    expect(svg).toMatch(/<svg[^>]* width="48"[^>]* height="32"/);
    const sized = decodeURIComponent(svgIconDataUrl('<svg viewBox="0 0 48 32" width="1em"><rect/></svg>')!.split(",")[1]);
    expect(sized).not.toContain("height=");
  });

  it("never throws or stalls on a string built to break it", () => {
    // Half of a character pair, as a truncated string ends in.
    expect(svgIconDataUrl('<svg viewBox="0 0 24 24"><title>Team \uD83D</title><rect/></svg>')).toBeNull();
    const started = Date.now();
    const hostile = `<svg viewBox="0 0 24 24"><rect style="${"url(".repeat(12000)}"/></svg>`;
    expect(hostile.length).toBeLessThan(MAX_SVG_ICON_BYTES);
    const out = svgIconDataUrl(hostile);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(decodeURIComponent(out!.split(",")[1])).not.toContain("url(");
  });
});

describe("what a host's icons can't carry into a picture", () => {
  const onNode = (icon: string) =>
    validateTemplate({ version: 1, nodes: [{ id: "a", label: "A", kind: "service", icon, x: 0, y: 0 }], edges: [] }, { knownIcons: [icon] });

  it("refuses stroke paths with markup in them, and escapes whatever reaches an attribute", () => {
    const evil = 'M0 0"/><script>window.__pwned=1</script><path d="M0 0';
    const registry = createRegistry({ icons: { evil: [evil], fine: ["M4 4 L20 20", "m1.5-2e1 h3 v4 z"] } });
    expect(iconArt(registry, "evil")).toBeUndefined();
    expect(iconPaths(registry, "fine")).toEqual(["M4 4 L20 20", "m1.5-2e1 h3 v4 z"]);
    expect(renderTemplateToSvg(onNode("evil"), registry)).not.toContain("<script");
    // And the writer itself: a colour or path data that would close its attribute can't.
    const svg = drawToSvg([{ op: "path", d: 'M0 0"/><script>x()</script>', fill: '"><script>y()</script>', stroke: "#fff" }]);
    expect(svg).not.toContain("<script");
  });

  it("refuses a picture whose <use> nesting comes to more than a picture draws", () => {
    // Six levels of ten: a million elements from a kilobyte.
    let defs = '<rect id="a0" width="1" height="1"/>';
    for (let level = 1; level <= 6; level++) {
      defs += `<g id="a${level}">${Array.from({ length: 10 }, () => `<use href="#a${level - 1}"/>`).join("")}</g>`;
    }
    expect(svgIconDataUrl(`<svg viewBox="0 0 24 24"><defs>${defs}</defs><use href="#a6"/></svg>`)).toBeNull();
    // A loop of references is no picture either.
    expect(svgIconDataUrl('<svg viewBox="0 0 24 24"><g id="p"><use href="#q"/></g><g id="q"><use href="#p"/></g></svg>')).toBeNull();
    // A picture that reuses a shape a few times is a picture.
    expect(svgIconDataUrl('<svg viewBox="0 0 24 24"><defs><circle id="d" r="2"/></defs><use href="#d" x="4"/><use href="#d" x="12"/></svg>')).toMatch(/^data:image\/svg\+xml/);
  });

  it("takes no inherited name for an icon: toString and constructor are no icons", () => {
    const registry = createRegistry();
    for (const name of ["toString", "constructor", "valueOf", "__proto__"]) {
      expect(iconArt(registry, name)).toBeUndefined();
      expect(iconPaths(registry, name)).toBeUndefined();
    }
  });

  it("draws a picture into a canvas in its own proportions, centred in its box", async () => {
    // jsdom never loads an image: this one loads, 48 by 24, as a browser's would.
    class LoadingImage {
      naturalWidth = 48;
      naturalHeight = 24;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_url: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal("Image", LoadingImage);
    try {
      const url = svgIconDataUrl('<svg viewBox="0 0 48 24"><rect width="48" height="24" fill="#e11d48"/></svg>')!;
      expect(await loadIconImage(url)).toBeInstanceOf(LoadingImage);
      const calls: number[][] = [];
      const ctx = { save() {}, restore() {}, drawImage: (_picture: unknown, ...box: number[]) => void calls.push(box) };
      drawToCanvas(ctx as unknown as CanvasRenderingContext2D, [{ op: "image", href: url, x: 0, y: 0, w: 88, h: 88 }]);
      // 88 wide and 44 tall, a band through the middle of the 88 by 88 box — not stretched to fill it.
      expect(calls).toEqual([[0, 22, 88, 44]]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("a host's own icons", () => {
  const registry = createRegistry({
    icons: {
      crest: LOGO,
      bolt2: ["M13 2L4 14h6l-1 8 9-12h-6z"],
      broken: "<div>not an svg</div>",
      // A picture replaces a built-in of the same name; null removes one.
      globe: LOGO,
      flask: null,
    },
  });

  it("are stroke paths, or a whole SVG shown as a picture", () => {
    expect(iconArt(registry, "bolt2")).toEqual({ paths: ["M13 2L4 14h6l-1 8 9-12h-6z"] });
    expect(iconArt(registry, "crest")?.image).toMatch(/^data:image\/svg\+xml/);
    expect(iconArt(registry, "crest")?.paths).toBeUndefined();
    expect(iconPaths(registry, "crest")).toBeUndefined();
    expect(iconArt(registry, "globe")?.image).toBeDefined();
    expect(iconArt(registry, "flask")).toBeUndefined();
    expect(iconArt(registry, "none")).toBeUndefined();
    expect(iconArt(registry, undefined)).toBeUndefined();
  });

  it("are names a document may use, unless the SVG was refused", () => {
    expect(registry.iconNames).toContain("crest");
    expect(registry.iconNames).not.toContain("broken");
    expect(registry.iconNames).not.toContain("flask");
    expect(registry.iconNames.filter((n) => n === "globe")).toHaveLength(1);
    const raw = { version: 1, nodes: [{ id: "a", label: "A", kind: "service", icon: "crest", x: 0, y: 0 }, { id: "b", label: "B", kind: "service", icon: "broken", x: 300, y: 0 }], edges: [] };
    expect(validateTemplate(raw, registryValidateOptions(registry)).nodes.map((n) => n.icon)).toEqual(["crest", "none"]);
    // In an open document a refused one is a word like any other the editor lacks: kept, and drawn as nothing.
    expect(validateTemplate(raw, documentOptions(registry)).nodes.map((n) => n.icon)).toEqual(["crest", "broken"]);
    expect(iconArt(registry, "broken")).toBeUndefined();
  });

  it("are drawn in a picture export: in a card, and as an icon on its own at the node's size", () => {
    const doc = validateTemplate(
      {
        version: 1,
        nodes: [
          { id: "card", label: "Card", kind: "service", icon: "crest", x: 0, y: 0 },
          { id: "own", label: "On its own", kind: "icon", icon: "crest", x: 300, y: 0, w: 96, h: 96 },
          { id: "user", label: "Patient", kind: "actor", x: 500, y: 0 },
        ],
        edges: [],
      },
      registryValidateOptions(registry),
    );
    const svg = renderTemplateToSvg(doc, registry);
    const images = [...svg.matchAll(/<image href="(data:image\/svg\+xml[^"]*)" x="[\d.]+" y="[\d.]+" width="([\d.]+)"/g)];
    expect(images).toHaveLength(2);
    expect(images.map((m) => Number(m[2]))).toContain(Math.round(96 * ICON_SHAPE_FILL));
    // The actor has no icon of its own, so it wears its kind's — as a stroke path.
    expect(svg).toContain(BUILTIN_ICON_PATHS.user[0]);
    // Names stand beside the icons.
    expect(svg).toContain("On its own");
    expect(svg).toContain("Patient");
  });

  it("load nothing where there is no Image, as on a server: a canvas draw leaves the picture out", async () => {
    await expect(loadIconImages(registry)).resolves.toBeUndefined();
    expect(loadedIconImage(iconArt(registry, "crest")!.image!)).toBeUndefined();
  });

  it("load for a canvas where there is an Image, once each, and leave out one that fails", async () => {
    const made: string[] = [];
    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(url: string) {
        made.push(url);
        queueMicrotask(() => (url.includes("broken") ? this.onerror?.() : this.onload?.()));
      }
    }
    vi.stubGlobal("Image", FakeImage);
    try {
      const crest = iconArt(registry, "crest")!.image!;
      await loadIconImages(registry);
      expect(loadedIconImage(crest)).toBeInstanceOf(FakeImage);
      // Loaded once: the next export draws the same picture without asking again.
      await loadIconImages(registry);
      expect(made.filter((url) => url === crest)).toHaveLength(1);
      await expect(loadIconImage("data:image/svg+xml,broken")).resolves.toBeNull();
      expect(loadedIconImage("data:image/svg+xml,broken")).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("the C4-PlantUML export", () => {
  const nodes = [
    { id: "user", label: "Patient", kind: "actor", x: 0, y: 0 },
    { id: "shop", label: "Booking", kind: "system", x: 200, y: 0 },
    { id: "api", label: "API", kind: "service", x: 400, y: 0 },
    { id: "db", label: "DB", kind: "database", x: 600, y: 0 },
    { id: "tier", label: "Tier", kind: "group", x: 0, y: 200, w: 300, h: 200 },
  ];

  it("writes an actor as a Person and a system as a System, in the container vocabulary by default", () => {
    const puml = renderTemplateToC4Puml(validateTemplate({ version: 1, nodes, edges: [] }));
    expect(puml).toContain("C4_Container.puml");
    expect(puml).toContain('Person(user, "Patient")');
    expect(puml).toContain('System(shop, "Booking")');
    expect(puml).toContain('Container(api, "API")');
    expect(puml).toContain('ContainerDb(db, "DB")');
    expect(puml).toContain("Container_Boundary(tier");
  });

  it("follows a stated level: systems on a context, components on a component level", () => {
    const context = renderTemplateToC4Puml(validateTemplate({ version: 1, meta: { level: "context" }, nodes, edges: [] }));
    expect(context).toContain("C4_Context.puml");
    expect(context).toContain('System(api, "API")');
    expect(context).toContain('SystemDb(db, "DB")');
    expect(context).toContain("Boundary(tier");
    expect(context).not.toContain("Container_Boundary");
    const component = renderTemplateToC4Puml(validateTemplate({ version: 1, meta: { level: "component" }, nodes, edges: [] }));
    expect(component).toContain("C4_Component.puml");
    expect(component).toContain('Component(api, "API")');
    expect(component).toContain('ComponentDb(db, "DB")');
  });

  it("writes the level drilled into as that level, not as the top canvas's", () => {
    const model = validateTemplate({
      version: 1,
      meta: { level: "context" },
      nodes: [
        { id: "shop", label: "Booking", kind: "system", x: 0, y: 0 },
        { id: "api", label: "API", kind: "service", parentId: "shop", x: 0, y: 0 },
        { id: "db", label: "DB", kind: "database", parentId: "shop", x: 200, y: 0 },
        { id: "ctl", label: "Controller", kind: "service", parentId: "api", x: 0, y: 0 },
      ],
      edges: [{ id: "e", source: "api", target: "db" }],
    });
    // Inside the system: its containers.
    const containers = renderTemplateToC4Puml(scopedView(model, "shop"));
    expect(containers).toContain("C4_Container.puml");
    expect(containers).toContain('Container(api, "API")');
    expect(containers).toContain('ContainerDb(db, "DB")');
    expect(containers).not.toContain("SystemDb");
    // Inside a container: its components.
    const components = renderTemplateToC4Puml(scopedView(model, "api"));
    expect(components).toContain("C4_Component.puml");
    expect(components).toContain('Component(ctl, "Controller")');
  });

  it("writes a client as an application once the document has people of its own", () => {
    const web = { id: "web", label: "Web app", kind: "client", x: 0, y: 0 };
    // A document from before there were actors: its client box was the user.
    expect(renderTemplateToC4Puml(validateTemplate({ version: 1, nodes: [web], edges: [] }))).toContain('Person(web, "Web app")');
    const withActor = validateTemplate({ version: 1, nodes: [web, { id: "user", label: "Patient", kind: "actor", x: 200, y: 0 }], edges: [] });
    expect(renderTemplateToC4Puml(withActor)).toContain('Container(web, "Web app")');
    expect(renderTemplateToC4Puml(withActor)).toContain('Person(user, "Patient")');
    const stated = validateTemplate({ version: 1, meta: { level: "container" }, nodes: [web], edges: [] });
    expect(renderTemplateToC4Puml(stated)).toContain('Container(web, "Web app")');
  });

  it("writes a thing that is not software as a plain box, which a relation still reaches", () => {
    const puml = renderTemplateToC4Puml(
      validateTemplate({
        version: 1,
        nodes: [
          { id: "truck", label: "Delivery truck", kind: "icon", icon: "truck", x: 0, y: 0 },
          { id: "api", label: "API", kind: "service", x: 200, y: 0 },
        ],
        edges: [{ id: "e", source: "truck", target: "api", label: "reports position" }],
      }),
    );
    expect(puml).toContain('rectangle "Delivery truck" as truck');
    expect(puml).not.toMatch(/Container\(truck/);
    expect(puml).toMatch(/Rel\(truck, api, "reports position"/);
  });
});

describe("the key to the notation in a picture export", () => {
  const doc = (settings?: Record<string, unknown>) =>
    validateTemplate({
      version: 1,
      ...(settings ? { settings } : {}),
      nodes: [
        { id: "user", label: "Patient", kind: "actor", x: 0, y: 0 },
        { id: "api", label: "API", kind: "service", x: 200, y: 0 },
        { id: "db", label: "DB", kind: "database", x: 500, y: 0 },
      ],
      edges: [
        { id: "e1", source: "user", target: "api" },
        { id: "e2", source: "api", target: "db", style: "dashed", color: "amber" },
      ],
    });
  const registry = createRegistry();
  const size = (svg: string) => [Number(/width="(\d+)"/.exec(svg)?.[1]), Number(/height="(\d+)"/.exec(svg)?.[1])];

  it("is drawn only when the document asks for it", () => {
    const without = renderTemplateToSvg(doc(), registry);
    expect(without).not.toContain(">ELEMENTS<");
    const withKey = renderTemplateToSvg(doc({ legend: { symbols: "show", lineColors: { amber: "Data" } } }), registry);
    for (const text of [">ELEMENTS<", ">LINES<", ">Actor<", ">Service<", ">Database<", ">Synchronous<", ">Asynchronous<", ">Data<"]) {
      expect(withKey, text).toContain(text);
    }
  });

  it("sits in its own gutter beside the picture, without a band of empty page above it", () => {
    const [w0, h0] = size(renderTemplateToSvg(doc(), registry));
    const [w1, h1] = size(renderTemplateToSvg(doc({ legend: { symbols: "show" } }), registry));
    expect(w1).toBeGreaterThan(w0 + 100);
    // As tall as the key needs, and no taller than that: not the key's height again on top.
    expect(h1).toBeLessThan(h0 + 90);
  });
});

describe("an icon among other things", () => {
  it("keeps its size and its place when the zone it is in is resized", () => {
    const doc = validateTemplate({
      version: 1,
      zones: [{ id: "site", label: "Site", shape: "rounded", x: 0, y: 0, w: 600, h: 400 }],
      nodes: [
        { id: "driver", label: "Driver", kind: "actor", zoneId: "site", x: 276, y: 176 },
        { id: "api", label: "API", kind: "service", zoneId: "site", x: 60, y: 60, w: 170, h: 76 },
      ],
      edges: [],
    });
    const before = { x: 0, y: 0, w: 600, h: 400 };
    const grown = scaleZoneMembers(doc, "site", before, { x: 0, y: 0, w: 660, h: 440 });
    const driver = grown.nodes.find((n) => n.id === "driver")!;
    expect([driver.w, driver.h]).toEqual([48, 48]);
    // Its middle is where it was, as a fraction of the zone: dead centre.
    expect(driver.x + driver.w / 2).toBeCloseTo(330);
    expect(driver.y + driver.h / 2).toBeCloseTo(220);
    // A card is room, and still scales with the zone.
    expect(grown.nodes.find((n) => n.id === "api")!.w).toBeCloseTo(187);
    const shrunk = scaleZoneMembers(doc, "site", before, { x: 0, y: 0, w: 300, h: 200 });
    expect([shrunk.nodes.find((n) => n.id === "driver")!.w, shrunk.nodes.find((n) => n.id === "driver")!.h]).toEqual([48, 48]);
  });

  it("is laid out with room for its name on both sides", () => {
    const people = ["Clinic reception staff", "Visiting district nurse", "Practice manager", "Locum pharmacist", "Patient"];
    const doc = validateTemplate({
      version: 1,
      nodes: [
        ...people.map((label, i) => ({ id: `p${i}`, label, kind: "actor" })),
        { id: "sys", label: "Booking", kind: "system" },
      ],
      edges: people.map((_, i) => ({ id: `e${i}`, source: `p${i}`, target: "sys" })),
    });
    expect(captionReach(doc.nodes[0]).left).toBeGreaterThan(20);
    const placed = autoPlace(doc, { direction: "down" });
    // Each name's own span, centred under its icon.
    const spans = placed.nodes
      .filter((n) => n.kind === "actor")
      .map((n) => {
        const half = captionSize(n.label).w / 2;
        return { y: n.y, from: n.x + n.w / 2 - half, to: n.x + n.w / 2 + half };
      })
      .sort((a, b) => a.from - b.from);
    for (let i = 1; i < spans.length; i += 1) {
      if (spans[i].y === spans[i - 1].y) expect(spans[i].from, `name ${i}`).toBeGreaterThanOrEqual(spans[i - 1].to);
    }
  });

  it("keeps its size when set to wrap: its name is beside the mark, not in its box", () => {
    const doc = validateTemplate({
      version: 1,
      nodes: [
        { id: "a", label: "Clinic reception staff", kind: "actor", wrap: true, description: "Books every appointment" },
        { id: "s", label: "Start", kind: "start", wrap: true },
      ],
      edges: [],
    });
    expect(doc.nodes.map((n) => [n.w, n.h])).toEqual([
      [48, 48],
      [36, 36],
    ]);
  });

  it("is spaced by its name on the side it is stated: beside, over or under the mark", () => {
    const label = "Clinic reception staff";
    const at = (captionSide?: string) =>
      validateTemplate({ version: 1, nodes: [{ id: "a", label, kind: "actor", ...(captionSide ? { captionSide } : {}) }], edges: [] }).nodes[0];
    const wide = Math.ceil(captionSize(label).w);
    const right = captionReach(at("right"));
    expect(right.left).toBe(0);
    expect(right.right).toBeGreaterThanOrEqual(wide);
    expect(captionReach(at("left")).right).toBe(0);
    expect(captionReach(at("left")).left).toBeGreaterThanOrEqual(wide);
    // Over the mark, nothing hangs under it; under it (as when no side is stated), nothing over it.
    expect([hangAbove(at("top")), hangBelow(at("top"))]).toEqual([captionSize(label).h, 0]);
    expect([hangAbove(at()), hangBelow(at())]).toEqual([0, captionSize(label).h]);
    expect(hangBelow(at("right"))).toBe(0);
  });

  it("lays out a row of names stated on the right without one running into the next", () => {
    const people = ["Clinic reception staff", "Visiting district nurse", "Practice manager"];
    const doc = validateTemplate({
      version: 1,
      nodes: [
        ...people.map((label, i) => ({ id: `p${i}`, label, kind: "actor", captionSide: "right" })),
        { id: "sys", label: "Booking", kind: "system" },
      ],
      edges: people.map((_, i) => ({ id: `e${i}`, source: `p${i}`, target: "sys" })),
    });
    const placed = autoPlace(doc, { direction: "down" });
    // Each actor's drawing: its mark, then its name to the right.
    const spans = placed.nodes
      .filter((n) => n.kind === "actor")
      .map((n) => ({ y: n.y, from: n.x, to: n.x + n.w + 7 + captionSize(n.label).w }))
      .sort((a, b) => a.from - b.from);
    expect(spans.length).toBe(3);
    for (let i = 1; i < spans.length; i += 1) {
      if (spans[i].y === spans[i - 1].y) expect(spans[i].from, `actor ${i}`).toBeGreaterThanOrEqual(spans[i - 1].to);
    }
  });

  it("has its name inside the picture, on whichever side it stands", () => {
    for (const captionSide of ["left", "right", "top", "bottom"]) {
      const svg = renderTemplateToSvg(
        validateTemplate({
          version: 1,
          nodes: [{ id: "clinic", label: "Riverside clinic reception", kind: "icon", icon: "hospital", captionSide, x: 0, y: 0 }],
          edges: [],
        }),
        createRegistry(),
      );
      // The page is the viewBox, and the drawing sits in it moved by its margin.
      const [, , width, height] = /viewBox="([^"]+)"/.exec(svg)![1].split(/\s+/).map(Number);
      const [minX, minY] = /<g transform="translate\(([-\d.]+) ([-\d.]+)\)">/.exec(svg)!.slice(1).map((n) => -Number(n));
      const attr = (tag: string, name: string) => new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1];
      const texts = [...svg.matchAll(/(<text[^>]*>)([^<]*)</g)].map(
        ([, tag, words]) => [attr(tag, "x"), attr(tag, "y"), attr(tag, "text-anchor") ?? "start", words] as const,
      );
      expect(texts.length, captionSide).toBeGreaterThan(0);
      for (const [x, y, anchor, words] of texts) {
        // 6.6px a character is more than this type ever runs to.
        const wide = words.length * 6.6;
        const left = anchor === "start" ? Number(x) : anchor === "end" ? Number(x) - wide : Number(x) - wide / 2;
        expect(left, `${captionSide}: left of “${words}”`).toBeGreaterThanOrEqual(minX);
        expect(left + wide, `${captionSide}: right of “${words}”`).toBeLessThanOrEqual(minX + width);
        expect(Number(y) - 12, `${captionSide}: top of “${words}”`).toBeGreaterThanOrEqual(minY);
        expect(Number(y), `${captionSide}: foot of “${words}”`).toBeLessThanOrEqual(minY + height);
      }
    }
  });

  it("has a box in a picture for an interactive page to ring, painted with nothing", () => {
    const svg = renderTemplateToSvg(
      validateTemplate({ version: 1, nodes: [{ id: "user", label: "Patient", kind: "actor", x: 0, y: 0 }], edges: [] }),
      createRegistry(),
    );
    const group = /<g[^>]*data-el="node:user"[^>]*>([\s\S]*?)<\/g>/.exec(svg)?.[1] ?? "";
    expect(group).toMatch(/^\s*<path[^>]*fill="transparent"/);
  });
});
