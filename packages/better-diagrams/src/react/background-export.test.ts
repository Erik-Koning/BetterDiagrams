/**
 * A node's own background in the picture: `fillColor` at `opacity`, drawn
 * the same way on a card, a note and a group's frame, as the canvas draws it.
 */
import { describe, expect, it } from "vitest";
import { createRegistry } from "./create-registry";
import { DARK_EXPORT_PALETTE, FILL_INK, LIGHT_EXPORT_PALETTE, emitTemplate, fillInk, type DrawCmd } from "./draw";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";

const registry = createRegistry();
const doc = (partial: Record<string, unknown>) =>
  validateTemplate({ version: 1, edges: [], ...partial } as unknown as DiagramTemplate) as DiagramTemplate;

type PathCmd = Extract<DrawCmd, { op: "path" }>;
const fills = (d: DiagramTemplate, mode?: "marketing") =>
  emitTemplate(d, registry, {}, mode ? { mode } : {})
    .cmds.filter((c): c is PathCmd => c.op === "path" && !!c.fill)
    .map((c) => [c.fill, c.fillAlpha ?? 1]);

describe("a background in the export", () => {
  it("paints a card's own colour at its opacity, solid when it has none, in either mode", () => {
    const solid = doc({ nodes: [{ id: "a", label: "API", kind: "service", fillColor: "#fde68a", x: 0, y: 0 }] });
    expect(fills(solid)).toContainEqual(["#fde68a", 1]);
    expect(fills(solid, "marketing")).toContainEqual(["#fde68a", 1]);
    const faint = doc({ nodes: [{ id: "a", label: "API", kind: "service", fillColor: "#fde68a", opacity: 0.4, x: 0, y: 0 }] });
    expect(fills(faint)).toContainEqual(["#fde68a", 0.4]);
  });

  it("leaves a card without one exactly as it was", () => {
    const plain = doc({ nodes: [{ id: "a", label: "API", kind: "service", x: 0, y: 0 }] });
    expect(fills(plain).some(([fill]) => fill === "#fde68a")).toBe(false);
  });

  it("fills a group's frame with its own colour instead of the tint from its ink", () => {
    const framed = doc({
      nodes: [
        { id: "g", label: "VPC", kind: "group", color: "#8b5cf6", fillColor: "#bae6fd", opacity: 0.3, x: 0, y: 0, w: 400, h: 300 },
      ],
    });
    expect(fills(framed)).toContainEqual(["#bae6fd", 0.3]);
    expect(fills(framed).some(([fill]) => fill === "#8b5cf6")).toBe(false);
  });

  it("gives a note, boxed or plain, the same background", () => {
    for (const plain of [false, true]) {
      const note = doc({
        nodes: [{ id: "n", label: "Remember", kind: "text", plain, fillColor: "#fde68a", opacity: 0.5, x: 0, y: 0 }],
      });
      expect(note.nodes[0]!.kind).toBe("text");
      expect(fills(note), `plain: ${plain}`).toContainEqual(["#fde68a", 0.5]);
    }
  });
});

describe("the words on a background", () => {
  type TextCmd = Extract<DrawCmd, { op: "text" }>;
  const titleInk = (fillColor: string, opacity: number | undefined, light: boolean) => {
    const d = doc({ nodes: [{ id: "a", label: "Payments API", kind: "service", fillColor, ...(opacity !== undefined ? { opacity } : {}), x: 0, y: 0 }] });
    const cmds = emitTemplate(d, registry, light ? LIGHT_EXPORT_PALETTE : {}).cmds;
    return cmds.find((c): c is TextCmd => c.op === "text" && c.text === "Payments API")!.color;
  };

  it("writes dark on a light colour and light on a dark one, whatever the theme", () => {
    expect(titleInk("#fde68a", undefined, false)).toBe(FILL_INK.dark);
    expect(titleInk("#fde68a", undefined, true)).toBe(FILL_INK.dark);
    expect(titleInk("#1e3a8a", undefined, true)).toBe(FILL_INK.light);
    expect(titleInk("#1e3a8a", undefined, false)).toBe(FILL_INK.light);
  });

  it("judges a faint colour on the surface it lands on", () => {
    // A quarter of a light colour on a dark card is still a dark card.
    expect(titleInk("#fde68a", 0.25, false)).toBe(FILL_INK.light);
    expect(titleInk("#fde68a", 0.25, true)).toBe(FILL_INK.dark);
  });

  it("keeps the theme's words on a card without one", () => {
    const d = doc({ nodes: [{ id: "a", label: "Payments API", kind: "service", x: 0, y: 0 }] });
    const title = emitTemplate(d, registry).cmds.find((c): c is TextCmd => c.op === "text" && c.text === "Payments API")!;
    expect(title.color).toBe(DARK_EXPORT_PALETTE.text);
  });

  it("judges a solid colour alone, and leaves the theme's ink where a faint one can't be mixed", () => {
    expect(fillInk("#fde68a", 1, "hsl(0 0% 10%)")?.text).toBe(FILL_INK.dark);
    expect(fillInk("#fde68a", 0.4, "hsl(0 0% 10%)")).toBeNull();
  });
});
