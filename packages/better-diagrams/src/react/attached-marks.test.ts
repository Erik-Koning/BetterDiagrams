import type { Node, NodeChange } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import { edgeUnder, slidAlong, strayMarks, withAttachedMarks } from "./attached-marks";

const node = (id: string, kind: string, x: number, y: number, w: number, h: number, more: Partial<Node> & { attached?: unknown } = {}): Node => {
  const { attached, ...rest } = more;
  return { id, position: { x, y }, width: w, height: h, data: { label: id, kind, ...(attached ? { attached } : {}) }, ...rest };
};
const TASK = node("task", "bpmn-task", 100, 100, 200, 80);
const TIMER = node("timer", "bpmn-catch", 230, 160, 40, 40, { attached: { to: "task" } });
const drag = (id: string, x: number, y: number): NodeChange => ({ id, type: "position", position: { x, y }, dragging: true });
const placeIn = (changes: NodeChange[], id: string) => {
  const change = changes.find((c) => c.type === "position" && c.id === id);
  return change?.type === "position" ? change.position : undefined;
};

describe("events on tasks' edges, on the canvas", () => {
  it("moves with the task it is on, in the same change", () => {
    expect(placeIn(withAttachedMarks([drag("task", 150, 300)], [TASK, TIMER]), "timer")).toEqual({ x: 280, y: 360 });
  });

  it("keeps its place along the edge as the task is resized", () => {
    const out = withAttachedMarks([{ id: "task", type: "dimensions", dimensions: { width: 400, height: 120 }, resizing: true }], [TASK, TIMER]);
    expect(placeIn(out, "timer")).toEqual({ x: 380, y: 200 });
  });

  it("clings to an edge it is dragged near, and lets go when it is pulled clear", () => {
    expect(placeIn(withAttachedMarks([drag("timer", 140, 168)], [TASK, TIMER]), "timer")).toEqual({ x: 140, y: 160 });
    expect(placeIn(withAttachedMarks([drag("timer", 140, 230)], [TASK, TIMER]), "timer")).toEqual({ x: 140, y: 230 });
  });

  it("clings only where it can sit: an event on a step, not on a gateway, a note or a state", () => {
    const at = (kind: string, host: string) => edgeUnder({ id: "m", kind, x: 180, y: 162, w: 40, h: 40 }, [{ ...TASK, data: { ...TASK.data, kind: host } }]);
    expect(at("bpmn-catch", "bpmn-task")?.attached).toEqual({ to: "task", at: 0.5 });
    expect(at("event", "process")).not.toBeNull();
    for (const [kind, host] of [["bpmn-task", "bpmn-task"], ["exclusive", "bpmn-task"], ["bpmn-catch", "exclusive"], ["bpmn-catch", "text"], ["bpmn-catch", "state"]] as const) expect(at(kind, host)).toBeNull();
  });

  it("finds a task in a lane from outside it", () => {
    const lane = node("lane", "lane", 1000, 500, 900, 200);
    const inLane = { ...TASK, parentId: "lane" };
    const found = edgeUnder({ id: "m", kind: "bpmn-catch", x: 1180, y: 758 - 98, w: 40, h: 40 }, [lane, inLane]);
    expect(found?.attached.to).toBe("task");
    expect(found?.attached.side).toBeUndefined();
  });

  it("puts back what another edit left behind, frame and all, and nothing that is being dragged", () => {
    const host = { ...TASK, parentId: "lane", position: { x: 40, y: 60 } };
    const lane = node("lane", "lane", 0, 0, 900, 200);
    expect(strayMarks([lane, host, TIMER]).get("timer")).toEqual({ position: { x: 170, y: 120 }, parentId: "lane" });
    expect(strayMarks([lane, host, { ...TIMER, dragging: true }]).size).toBe(0);
    expect(strayMarks([TASK, TIMER]).size).toBe(0);
  });

  it("slides along its edge by the arrow keys and stops at the corner", () => {
    expect(slidAlong(TIMER, [TASK, TIMER], 10, 0)).toEqual({ to: "task", at: 0.8 });
    expect(slidAlong(TIMER, [TASK, TIMER], 500, 0)).toEqual({ to: "task", at: 1 });
    // Pressed again before the canvas has moved it, it goes on from where it said it was going.
    expect(slidAlong({ ...TIMER, data: { ...TIMER.data, attached: { to: "task", at: 0.8 } } }, [TASK, TIMER], 10, 0)).toEqual({ to: "task", at: 0.85 });
  });
});
