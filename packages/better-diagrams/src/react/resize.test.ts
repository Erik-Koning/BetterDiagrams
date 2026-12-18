/**
 * Resizing one node of a multi-selection resizes them all — the change
 * fan-out behind it, as a pure function over React Flow's change list.
 */
import { describe, expect, it } from "vitest";
import type { Node, NodeChange } from "@xyflow/react";
import { createRegistry } from "./create-registry";
import { fanOutResize, nodeSizeFloor } from "./resize";
import { titleFitWidth } from "../contract/fit-labels";
import { NODE_MIN_SIZE, fieldsBoxHeight, toZoneNodeId, wrappedNodeHeight } from "../contract/schema";

const registry = createRegistry();

const node = (id: string, over: Partial<Node> & { data?: Record<string, unknown> } = {}): Node => ({
  id,
  type: "shape",
  position: { x: 0, y: 0 },
  width: 170,
  height: 76,
  selected: true,
  ...over,
  data: { label: id, kind: "service", icon: "box", description: "", ...(over.data ?? {}) },
});

/** What the resizer emits mid-drag for `id`. */
const resize = (id: string, width: number, height: number, resizing = true): NodeChange => ({
  id,
  type: "dimensions",
  resizing,
  setAttributes: true,
  dimensions: { width, height },
});

const dims = (changes: NodeChange[]) =>
  changes
    .filter((c): c is Extract<NodeChange, { type: "dimensions" }> => c.type === "dimensions")
    .map((c) => [c.id, c.dimensions!.width, c.dimensions!.height, c.resizing]);

describe("fanOutResize", () => {
  it("repeats a selected node's resize for every other selected node", () => {
    const nodes = [node("a"), node("b"), node("c", { selected: false })];
    const out = fanOutResize([resize("a", 240, 120)], nodes, registry);
    expect(dims(out)).toEqual([
      ["a", 240, 120, true],
      ["b", 240, 120, true],
    ]);
  });

  it("passes the resize END along too, so followers leave the resizing state", () => {
    const out = fanOutResize([resize("a", 240, 120, false)], [node("a"), node("b")], registry);
    expect(dims(out)).toEqual([
      ["a", 240, 120, false],
      ["b", 240, 120, false],
    ]);
  });

  it("leaves React Flow's own measurements alone — they carry no resizing flag", () => {
    // What the ResizeObserver reports on mount, for every node. Fanning
    // that out would stamp one box's DOM size onto its neighbours.
    const measured: NodeChange = { id: "a", type: "dimensions", dimensions: { width: 170, height: 76 } };
    const out = fanOutResize([measured], [node("a"), node("b")], registry);
    expect(out).toEqual([measured]);
  });

  it("does nothing for a single selection or an unselected node", () => {
    expect(dims(fanOutResize([resize("a", 240, 120)], [node("a"), node("b", { selected: false })], registry)))
      .toEqual([["a", 240, 120, true]]);
    const unselected = [node("a", { selected: false }), node("b"), node("c")];
    expect(dims(fanOutResize([resize("a", 240, 120)], unselected, registry))).toEqual([["a", 240, 120, true]]);
  });

  it("skips zones, ghosts, boundary frames, points, and locked nodes", () => {
    const nodes = [
      node("a"),
      node(toZoneNodeId("region"), { type: "zone", data: { zone: { id: "region" } } as never }),
      node("ghost:x", { data: { kind: "service" } }),
      node("boundary:x", { type: "group", data: { kind: "group" } }),
      node("dot", { type: "point", width: 12, height: 12, data: { kind: "point" } }),
      node("pinned", { data: { locked: true } }),
      node("b"),
    ];
    expect(dims(fanOutResize([resize("a", 240, 120)], nodes, registry)).map(([id]) => id)).toEqual(["a", "b"]);
  });

  it("reaches peers of the same size class only — cards follow cards, frames frames, notes notes", () => {
    const nodes = [
      node("card"),
      node("card2", { data: { kind: "database" } }),
      node("frame", { type: "group", data: { kind: "group" }, width: 400, height: 300 }),
      node("frame2", { type: "group", data: { kind: "group" }, width: 300, height: 200 }),
      node("note", { type: "annotation", data: { kind: "text" } }),
      node("note2", { type: "annotation", data: { kind: "text" } }),
    ];
    const ids = (id: string, w: number, h: number) =>
      dims(fanOutResize([resize(id, w, h)], nodes, registry)).map(([i]) => i);
    expect(ids("card", 240, 120)).toEqual(["card", "card2"]);
    expect(ids("frame", 500, 350)).toEqual(["frame", "frame2"]);
    expect(ids("note", 200, 60)).toEqual(["note", "note2"]);
  });

  it("never drags the resized node's own container or contents along", () => {
    // A band across a group selects the frame and its contents together.
    const nodes = [
      node("outer", { type: "group", data: { kind: "group" }, width: 600, height: 400 }),
      node("group", { type: "group", parentId: "outer", data: { kind: "group" }, width: 400, height: 300 }),
      node("inner", { parentId: "group", position: { x: 24, y: 48 } }),
      node("deep", { parentId: "group", position: { x: 24, y: 140 } }),
      node("peer"),
      node("peerFrame", { type: "group", data: { kind: "group" }, width: 300, height: 200 }),
    ];
    // Resizing the frame reaches the other frame, not the cards inside it
    // nor the frame around it…
    expect(dims(fanOutResize([resize("group", 500, 350)], nodes, registry)).map(([id]) => id)).toEqual([
      "group",
      "peerFrame",
    ]);
    // …and resizing a card inside reaches its sibling and the card outside,
    // never the frames it sits in.
    expect(dims(fanOutResize([resize("inner", 200, 90)], nodes, registry)).map(([id]) => id)).toEqual([
      "inner",
      "deep",
      "peer",
    ]);
  });

  it("holds each follower to its own floor", () => {
    const rows = [
      { id: "id", name: "id", type: "uuid", key: "pk" as const, required: true },
      { id: "n", name: "name", type: "text" },
      { id: "e", name: "email", type: "text" },
    ];
    const nodes = [
      node("a"),
      node("table", { data: { kind: "table", fields: rows } }),
      node("group", { type: "group", data: { kind: "group" }, width: 400, height: 300 }),
      node("child", { parentId: "group", selected: false, position: { x: 200, y: 100 } }),
      node("note", { type: "annotation", data: { kind: "text" } }),
    ];
    // Dragged down to the smallest card React Flow's floor allows.
    const out = fanOutResize([resize("a", NODE_MIN_SIZE.shape.w, NODE_MIN_SIZE.shape.h)], nodes, registry);
    const byId = Object.fromEntries(dims(out).map(([id, w, h]) => [id, [w, h]]));
    // The table keeps room for its rows.
    expect(byId.table).toEqual([NODE_MIN_SIZE.shape.w, fieldsBoxHeight(rows.length, false)]);
    // A frame's floor is its children (200 + 170 + pad, 100 + 76 + pad); a
    // note's is its own, smaller, minimum.
    expect(nodeSizeFloor(nodes[2]!, registry, nodes, 100)).toEqual({
      w: Math.max(NODE_MIN_SIZE.group.w, 200 + 170 + 12),
      h: Math.max(NODE_MIN_SIZE.group.h, 100 + 76 + 12),
    });
    expect(nodeSizeFloor(nodes[4]!, registry, nodes, 80)).toEqual({ ...NODE_MIN_SIZE.annotation });
  });

  it("while names fit, stops a follower where its name would be cut off — never under a lock, a wrap or truncate", () => {
    const named = node("named", { data: { label: "Payment reconciliation" } });
    const nodes = [node("a"), named];
    const out = fanOutResize([resize("a", NODE_MIN_SIZE.shape.w, NODE_MIN_SIZE.shape.h)], nodes, registry, true);
    const width = dims(out).find(([id]) => id === "named")![1] as number;
    expect(width).toBe(titleFitWidth({ ...named.data, h: 76 } as never, "card", false));
    expect(width).toBeGreaterThan(NODE_MIN_SIZE.shape.w);
    // A document that keeps its sizes lets the box go to the renderer's own floor.
    expect(nodeSizeFloor(named, registry, nodes, 80).w).toBe(NODE_MIN_SIZE.shape.w);
    expect(nodeSizeFloor(node("w", { data: { label: "Payment reconciliation", wrap: true } }), registry, [], 80, true).w).toBe(NODE_MIN_SIZE.shape.w);
    expect(nodeSizeFloor(node("l", { data: { label: "Payment reconciliation", locked: true } }), registry, [], 80, true).w).toBe(NODE_MIN_SIZE.shape.w);
  });

  it("holds a wrapped card to every line of its description, at the width it is given", () => {
    const description = "Given a returning customer\nWhen they tap Reorder\nThen the basket is full\nAnd a toast says so";
    const wrapped = node("story", { data: { kind: "task", icon: "none", description, wrap: true } });
    const floor = nodeSizeFloor(wrapped, registry, [wrapped], 200);
    expect(floor.h).toBe(wrappedNodeHeight({ label: "story", kind: "task", description }, 200, false));
    expect(floor.h).toBeGreaterThan(nodeSizeFloor(node("bare", { data: { kind: "task", icon: "none", wrap: true } }), registry, [], 200).h);
    // Unwrapped, the description stops at two lines and asks for nothing.
    const clamped = node("clamped", { data: { kind: "task", icon: "none", description } });
    expect(nodeSizeFloor(clamped, registry, [clamped], 200).h).toBe(NODE_MIN_SIZE.shape.h);
  });

  it("holds a wrapped decision to the diamond its text fits inside", () => {
    const description = "One preparing or purchasing checkout per operator and item.";
    const wrapped = node("ask", { data: { kind: "decision", label: "Same item already in flight?", icon: "none", description, wrap: true } });
    const floor = nodeSizeFloor(wrapped, registry, [wrapped], 250);
    expect(floor.h).toBe(
      wrappedNodeHeight({ label: "Same item already in flight?", kind: "decision", description }, 250, false, "diamond"),
    );
    expect(floor.h).toBeGreaterThan(wrappedNodeHeight({ label: "Same item already in flight?", kind: "decision", description }, 250, false));
  });
});

describe("a mark resized with others", () => {
  const actor = (id: string, over: Partial<Node> = {}) => node(id, { width: 48, height: 48, ...over, data: { kind: "actor", icon: "user" } });

  it("takes the others with it at their own proportions: a square stays square, a wide one wide", () => {
    const out = fanOutResize([resize("a", 72, 72)], [actor("a"), actor("b"), actor("wide", { width: 64, height: 32 })], registry);
    expect(dims(out)).toEqual([
      ["a", 72, 72, true],
      ["b", 72, 72, true],
      ["wide", 72, 36, true],
    ]);
  });

  it("is not a card's peer, in either direction", () => {
    // A card dragged wide leaves the icon selected with it alone…
    expect(dims(fanOutResize([resize("card", 220, 90)], [node("card"), actor("a")], registry))).toEqual([["card", 220, 90, true]]);
    // …and an icon dragged large leaves the card alone.
    expect(dims(fanOutResize([resize("a", 96, 96)], [actor("a"), node("card")], registry))).toEqual([["a", 96, 96, true]]);
  });

  it("has a mark's own floor, not a card's", () => {
    expect(nodeSizeFloor(actor("a"), registry, [actor("a")], 24)).toEqual({ ...NODE_MIN_SIZE.glyph });
  });
});
