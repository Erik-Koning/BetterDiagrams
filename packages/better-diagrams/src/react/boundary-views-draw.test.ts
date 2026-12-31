/**
 * The pictures of a boundary map: what its other two views draw, and what they
 * say of the lines they keep back.
 */
import { describe, expect, it } from "vitest";
import { createRegistry } from "./create-registry";
import { drawToSvg, emitTemplate } from "./draw";
import { scopedView } from "../contract/scope";
import { validateTemplate, type BoundaryView } from "../contract/schema";

const registry = createRegistry();
const box = (id: string, label: string, x: number, more = {}) => ({ id, label, kind: "service", x, y: 0, w: 170, h: 76, ...more });
const level = (boundaryView: BoundaryView) =>
  scopedView(
    validateTemplate({
      version: 1,
      meta: { title: "Shop" },
      nodes: [
        box("crm", "Customer records", 0),
        box("orders", "Orders", 400),
        box("bank", "Bank", 800),
        box("search", "Order Search", 0, { parentId: "orders" }),
      ],
      edges: [
        { id: "in", source: "crm", target: "search", label: "customers", endBadge: { text: "ACL" } },
        { id: "out", source: "search", target: "bank", label: "charges" },
      ],
    }),
    "orders",
    { boundaryView },
  );
const svg = (view: BoundaryView, viewerHooks = false) => drawToSvg(emitTemplate(level(view), registry, {}, { viewerHooks }).cmds);
const times = (text: string, what: string) => text.split(what).length - 1;

describe("the picture of a boundary map", () => {
  it("says the same of the document in every view", () => {
    for (const view of ["map", "focus", "summary"] as const) expect(svg(view)).toContain("4 elements · 2 connections");
  });

  it("counts one as one", () => {
    const pair = validateTemplate({ version: 1, meta: { title: "Pair" }, nodes: [{ id: "a", label: "A" }, { id: "b", label: "B", x: 300 }], edges: [{ id: "e", source: "a", target: "b" }] });
    expect(drawToSvg(emitTemplate(pair, registry, {}).cmds)).toContain("2 elements · 1 connection<");
    expect(drawToSvg(emitTemplate({ ...pair, nodes: pair.nodes.slice(0, 1), edges: [] }, registry, {}).cmds)).toContain("1 element · 0 connections");
  });

  it("puts what a line says under the name, once", () => {
    expect(times(svg("focus"), ">customers<")).toBe(1);
    expect(svg("focus")).toContain(">ACL<");
  });

  it("lists each side on a card, and leaves out the lines behind it", () => {
    const out = svg("summary");
    for (const word of ["Sources", "APIs", "Customer records", "Bank"]) expect(out).toContain(`>${word}<`);
    expect(out).not.toContain("edge:ghost:in");
    expect(out).not.toContain(">ACL<");
    expect(out).toContain("edge:ghost::left");
  });

  it("counts what a crowded side folds, draws none of it, and names it where a page is pointed at", () => {
    const nodes = [box("orders", "Orders", 400), box("search", "Order Search", 0, { parentId: "orders" }), ...Array.from({ length: 30 }, (_, i) => box(`s${i}`, `Source ${i}`, 0))];
    const edges = Array.from({ length: 30 }, (_, i) => ({ id: `e${i}`, source: `s${i}`, target: "search", label: "feeds" }));
    const crowd = scopedView(validateTemplate({ version: 1, meta: { title: "Crowd" }, nodes, edges }), "orders", { boundaryView: "focus" });
    const out = drawToSvg(emitTemplate(crowd, registry, {}).cmds);
    expect(out).toContain(">and 7 more<");
    // The box, what is in it, and all thirty.
    expect(out).toContain("32 elements · 30 connections");
    expect(out).not.toContain(">Source 29<");
    expect(out).toContain("<title>Source 23, Source 24, Source 25, Source 26, Source 27, Source 28, Source 29</title>");
  });

  it("gives the web page those lines to show when somebody points", () => {
    const out = svg("summary", true);
    expect(out).toMatch(/data-el="edge:ghost:in"[^>]*data-hush=""/);
    expect(out).toContain(">ACL<");
  });
});
