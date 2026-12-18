/**
 * hierarchy-picture.test.ts — a level's hierarchy drawn as commands, for a
 * page with no React in it: every element tagged as the diagram tags it, the
 * names wrapped as the canvas wraps them, in the palette it is given.
 */
import { describe, expect, it } from "vitest";
import { hierarchyView } from "../contract/hierarchy";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";
import { createRegistry } from "./create-registry";
import { LIGHT_EXPORT_PALETTE, type DrawCmd } from "./draw";
import { actorKindsOf, emitHierarchy } from "./hierarchy-picture";
import shipmentJson from "../../../../templates/examples/bpmn-shipment.json";
import migrationJson from "../../../../templates/examples/architecture/platform-migration.json";

const registry = createRegistry();
const kinds = {
  containerKinds: registry.containerKinds,
  annotationKinds: registry.annotationKinds,
  pointKinds: registry.pointKinds,
  actorKinds: actorKindsOf(registry),
};
const shipment = validateTemplate(shipmentJson);
const migration = validateTemplate(migrationJson);

const tags = (cmds: DrawCmd[]) => [...new Set(cmds.flatMap((c) => (c.tag ? [c.tag.id] : [])))];
const textsOf = (cmds: DrawCmd[], id: string) =>
  cmds.flatMap((c) => (c.tag?.id === id && c.op === "text" ? [c.text] : []));

describe("emitHierarchy", () => {
  it("tags every cell, frame and line as the diagram tags it", () => {
    const view = hierarchyView(shipment, kinds);
    const drawn = tags(emitHierarchy(view, registry).cmds);
    for (const cell of view.cells) expect(drawn, cell.id).toContain(`node:${cell.id}`);
    for (const link of view.links.filter((l) => l.edgeIds.length === 1)) expect(drawn).toContain(`edge:${link.edgeIds[0]}`);
    // A line that stands for several edges has a tag of its own, which no edge's lookup finds.
    for (const link of view.links.filter((l) => l.edgeIds.length > 1)) expect(drawn).toContain(`hlink:${link.id}`);
  });

  it("names a drilled level's frame and what is outside it as the diagram's boundary and ghosts", () => {
    const view = hierarchyView(migration, { ...kinds, focusId: "orders" });
    const drawn = tags(emitHierarchy(view, registry).cmds);
    expect(drawn).toContain("node:boundary:orders");
    const outside = view.cells.filter((c) => c.role === "context");
    expect(outside.length).toBeGreaterThan(0);
    for (const cell of outside) expect(drawn).toContain(`node:ghost:${cell.id}`);
    expect(drawn.some((id) => id.startsWith("edge:ghost:"))).toBe(true);
  });

  it("wraps a name too long for its cell onto the lines it has room for", () => {
    const view = hierarchyView(shipment, kinds);
    const cmds = emitHierarchy(view, registry).cmds;
    const insurance = shipment.nodes.find((n) => n.label === "Check if extra insurance is necessary")!;
    expect(textsOf(cmds, `node:${insurance.id}`).join(" ")).toBe("Check if extra insurance is necessary");
    expect(textsOf(cmds, `node:${insurance.id}`).length).toBe(2);
  });

  it("dates each element as the timeline does: a line no earlier than its ends", () => {
    const dated: DiagramTemplate = validateTemplate({
      version: 1,
      nodes: [
        { id: "a", label: "A", kind: "service", x: 0, y: 0, date: "2026-01-01" },
        { id: "b", label: "B", kind: "service", x: 300, y: 0, date: "2026-03-01" },
      ],
      edges: [{ id: "ab", source: "a", target: "b" }],
    });
    const cmds = emitHierarchy(hierarchyView(dated, kinds), registry, {}, { document: dated }).cmds;
    const day = (id: string) => cmds.find((c) => c.tag?.id === id)?.tag?.day;
    expect(day("node:a")).toBeLessThan(day("node:b")!);
    expect(day("edge:ab")).toBe(day("node:b"));
  });

  it("paints in the palette it is given, round a picture that holds the whole view", () => {
    const view = hierarchyView(shipment, kinds);
    const emitted = emitHierarchy(view, registry, LIGHT_EXPORT_PALETTE);
    expect(emitted.cmds[0]).toMatchObject({ op: "path", fill: LIGHT_EXPORT_PALETTE.bg });
    expect(emitted.width).toBeGreaterThanOrEqual(view.width);
    expect(emitted.height).toBeGreaterThanOrEqual(view.height);
  });
});
