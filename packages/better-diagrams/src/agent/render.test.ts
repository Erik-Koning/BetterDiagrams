import { describe, expect, it } from "vitest";
import { HOST } from "./host.fixture";
import { fittedScale, namedFonts, svgToPng } from "./raster";
import { drawDiagram, type Picture, type PictureRequest } from "./render";

const box = (id: string, rest: Record<string, unknown> = {}) => ({ id, label: `Box ${id}`, kind: "service", ...rest });
const doc = (nodes: unknown[], edges: unknown[] = [], rest = {}) => JSON.stringify({ version: 1, nodes, edges, ...rest });
const draw = (text: string, request?: PictureRequest) => {
  const picture = drawDiagram(HOST, "a.json", text, request);
  if ("report" in picture) throw new Error(picture.report);
  return picture;
};
/** Where a box's name is drawn. */
const nameAt = ({ svg }: Picture, name: string) => {
  const [, x, y] = new RegExp(`<text x="([-\\d.]+)" y="([-\\d.]+)"[^>]*>${name}</text>`).exec(svg)!;
  return [Number(x), Number(y)];
};

describe("drawDiagram", () => {
  it("draws the file where its boxes stand, as an SVG of the size it says", () => {
    const picture = draw(doc([box("a", { x: 0, y: 0 }), box("b", { x: 500, y: 300 })]));
    expect(picture.svg).toContain(`width="${picture.width}" height="${picture.height}"`);
    const [ax, ay] = nameAt(picture, "Box a");
    const [bx, by] = nameAt(picture, "Box b");
    expect([bx - ax, by - ay]).toEqual([500, 300]);
    expect(picture.notes).toEqual([]);
  });

  it("says who a crowded side of a level stands for", () => {
    const sources = Array.from({ length: 26 }, (_, i) => box(`s${i}`, { x: 0, y: i * 100 }));
    const text = doc([box("a", { x: 500, y: 0 }), box("in", { parentId: "a" }), ...sources], sources.map((s, i) => ({ id: `e${i}`, source: s.id, target: "in" })), { settings: { boundaryView: "focus" } });
    const { notes } = draw(text, { level: "a" });
    expect(notes.join("\n")).toContain('"and 3 more" on the left stands for Box s23, Box s24, Box s25.');
  });

  it("says when there is more than one picture can hold, and what folding would leave", () => {
    const nodes = Array.from({ length: 5 }, (_, g) => [box(`g${g}`, { kind: "group", x: g * 1100, y: 0, w: 960, h: 760 }), ...Array.from({ length: 6 }, (_, i) => box(`g${g}n${i}`, { parentId: `g${g}`, x: 40 + (i % 3) * 300, y: 60 + Math.floor(i / 3) * 300 }))]).flat();
    const edges = Array.from({ length: 5 }, (_, g) => [1, 2].flatMap((k) => Array.from({ length: 6 }, (_, i) => ({ id: `e${g}-${i}-${k}`, source: `g${g}n${i}`, target: `g${g}n${(i + k) % 6}` })))).flat();
    const { notes } = draw(doc(nodes, edges));
    expect(notes.join("\n")).toContain('30 boxes and 60 lines are more than can be read in one picture. Folding g0 ("Box g0") leaves 25 and 48: ask the person first.');
    // Folded, it says nothing.
    expect(draw(doc(nodes.map((n) => (n.id === "g0" || n.id === "g1" || n.id === "g2" ? { ...n, collapsed: true } : n)), edges)).notes.join("\n")).not.toContain("more than can be read");
  });

  it("lays out a file with no positions first, and says so", () => {
    const picture = draw(doc([box("a"), box("b")], [{ id: "e", source: "a", target: "b" }]));
    expect(nameAt(picture, "Box a")).not.toEqual(nameAt(picture, "Box b"));
    expect(picture.notes.join()).toContain("Nothing in the file has a position");
    expect(draw(doc([box("a", { x: 40, y: 40 }), box("b")])).notes.join()).toContain("b has no position in the file");
  });

  it("draws one box's inside, and says which boxes have one", () => {
    const text = doc([box("a", { x: 0, y: 0 }), box("in", { x: 0, y: 0, parentId: "a" }), box("g", { kind: "group", x: 400, y: 0, w: 300, h: 200 }), box("m", { x: 20, y: 60, parentId: "g" })]);
    const top = draw(text);
    expect(top.svg).not.toContain("Box in<");
    expect(top.svg).toContain("Box m<");
    // A group's inside is in the picture already.
    expect(top.notes.join()).toMatch(/giving its id as level: a\.$/);
    expect(draw(text, { level: "a" }).svg).toContain("Box in<");
    expect(() => draw(text, { level: "nope" })).toThrow("No box in a.json has the id nope. The ones with an inside to draw: a.");
  });

  it("dresses it as asked", () => {
    const text = doc([box("a", { x: 0, y: 0 })]);
    const [light, dark, technical] = [draw(text), draw(text, { theme: "dark" }), draw(text, { look: "technical" })];
    expect(new Set([light.svg, dark.svg, technical.svg]).size).toBe(3);
    expect(technical.svg).toContain(">SERVICE<");
    expect(light.svg).not.toContain(">SERVICE<");
  });

  it("draws a sequence, which has no levels", () => {
    const text = JSON.stringify({ version: 1, participants: [{ id: "u", label: "User" }, { id: "s", label: "Site" }], messages: [{ id: "m", from: "u", to: "s", label: "opens" }] });
    expect(draw(text).svg).toMatch(/opens<\/text>/);
    expect(() => draw(text, { level: "u" })).toThrow("no levels");
  });

  it("keeps the words of a file words", () => {
    const { svg } = draw(doc([box("a", { x: 0, y: 0, w: 600, label: '<script>alert("x")</script>' })]));
    expect(svg).not.toContain("<script");
    expect(svg).toContain("&lt;script");
  });

  it("says why it can't, for what isn't a diagram", () => {
    expect(() => draw("{oops")).toThrow("isn't valid JSON");
    expect(() => draw('{"name":"x"}')).toThrow("not a Better Diagrams diagram");
  });
});

describe("svgToPng", () => {
  it("makes a PNG of the size asked for", async () => {
    const picture = draw(doc([box("a", { x: 0, y: 0 })]));
    const png = Buffer.from(await svgToPng(picture.svg, { width: picture.width, height: picture.height, scale: 0.5 }));
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(Math.abs(png.readUInt32BE(16) - picture.width / 2)).toBeLessThanOrEqual(1);
  });

  it("names real fonts ahead of the generic one, and leaves a label that quotes one alone", () => {
    const { svg } = draw(doc([box("a", { x: 0, y: 0, w: 700, label: 'set font-family="sans-serif" here' })]));
    const named = namedFonts(svg);
    expect(named).toContain("Arial, Liberation Sans, DejaVu Sans, Noto Sans, sans-serif\"");
    expect(named).toContain("font-family=&quot;sans-serif&quot; here");
  });
});

describe("fittedScale", () => {
  it("is what was asked for, or the most that fits", () => {
    expect(fittedScale({ width: 400, height: 300 }, 2, 2000)).toBe(2);
    expect(fittedScale({ width: 4000, height: 300 }, 2, 2000)).toBe(0.5);
  });
});
