/**
 * Elements that can be drawn open: the kinds, opening and closing one in
 * place, putting boxes inside, and the ports that stand on its edge.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { arrangeBest } from "./arrange";
import { ALL_CLOUD_KIND_IDS } from "./cloud";
import { lintLayout } from "./layout-lint";
import { lintTemplate } from "./lint";
import { hasOverlaps } from "./layout";
import { symbolKey } from "./legend";
import { ALL_METHOD_KIND_IDS, METHOD_KIND_SHAPES, buildMethodPromptSections, methodOfKind } from "./methods";
import { closeToCard, openInPlace, putInside } from "./nesting";
import { OPENING_KINDS, cardKindOf, frameKindOf } from "./open-frames";
import { heldSideTo } from "./relations";
import { CONTAINER_KINDS, canSitOn, validateTemplate, type DiagramTemplate } from "./schema";

const box = (id: string, kind: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({ id, label: id, kind, x, y, w: 180, h: 80, ...extra });
const doc = (nodes: unknown[], edges: unknown[] = []): DiagramTemplate => validateTemplate({ version: 1, nodes, edges } as never);
const at = (t: DiagramTemplate, id: string) => t.nodes.find((n) => n.id === id)!;
const spot = (t: DiagramTemplate, id: string) => {
  const { x, y, w, h } = at(t, id);
  return { x, y, w, h };
};
/** A web server beside a database server that holds two artifacts, with a cache under it. */
const servers = () =>
  doc(
    [
      box("web", "uml-node", 0, 0),
      box("db", "uml-node", 420, 0),
      box("cache", "uml-node", 420, 200),
      box("worker", "uml-artifact", 30, 40, { parentId: "db" }),
      box("orders", "uml-artifact", 30, 160, { parentId: "db" }),
    ],
    [
      { id: "e1", source: "web", target: "db" },
      { id: "e2", source: "web", target: "orders" },
    ],
  );

describe("the kinds that open", () => {
  it("each have a frame of their own, of the same method, in the same outline", () => {
    for (const kind of OPENING_KINDS) {
      const frame = frameKindOf(kind)!;
      expect(cardKindOf(frame)).toBe(kind);
      expect(CONTAINER_KINDS).toContain(frame);
      // A state is a built-in, and so is its frame; a network or a cluster is a cloud's; the rest are a method's.
      const cloud = ALL_CLOUD_KIND_IDS.includes(kind);
      expect(ALL_CLOUD_KIND_IDS.includes(frame)).toBe(cloud);
      expect(ALL_METHOD_KIND_IDS.includes(kind)).toBe(kind !== "state" && !cloud);
      expect(ALL_METHOD_KIND_IDS.includes(frame)).toBe(kind !== "state" && !cloud);
      expect(methodOfKind(frame)?.id).toBe(methodOfKind(kind)?.id);
    }
    expect(METHOD_KIND_SHAPES["uml-node-frame"]).toBe("cube");
    expect(METHOD_KIND_SHAPES["uml-package-frame"]).toBe("folder");
    expect(frameKindOf("service")).toBeUndefined();
    expect(frameKindOf("uml-class")).toBeUndefined();
    expect(cardKindOf("group")).toBeUndefined();
  });

  it("are told to an agent, by the names it writes", () => {
    const said = buildMethodPromptSections(["uml"]);
    expect(said).toContain('"uml-component-frame"');
    expect(said).toMatch(/So can: component, package, node\./);
    // A pack with none says nothing of it.
    expect(buildMethodPromptSections(["wardley"])).not.toContain("DRAWN OPEN");
  });

  it("are solid unless told otherwise, wear their own icon when the file names none, and are kept either way", () => {
    const t = doc([
      box("a", "archimate-business-process-frame", 0, 0, { w: 300, h: 200, outline: "solid" }),
      box("b", "archimate-business-process-frame", 0, 300, { w: 300, h: 200, outline: "dashed", icon: "none" }),
      box("c", "group", 0, 600, { w: 300, h: 200, outline: "dashed" }),
    ]);
    expect(at(t, "a").outline).toBeUndefined();
    expect(at(t, "a").icon).not.toBe("none");
    expect(at(t, "b").outline).toBe("dashed");
    expect(at(t, "b").icon).toBe("none");
    expect(at(t, "c").outline).toBeUndefined();
    expect(validateTemplate(structuredClone(t))).toEqual(t);
  });

  it("count as the element they are in the key", () => {
    const key = symbolKey({ nodes: [{ kind: "uml-node" }, { kind: "uml-node-frame" }], edges: [] }, undefined);
    expect(key.kinds).toEqual([{ kind: "uml-node", count: 2 }]);
  });
});

describe("opening in place", () => {
  it("draws the element round its parts, and moves its neighbours out of the way", () => {
    const before = servers();
    const { template: open, moved } = openInPlace(before, "db")!;
    expect(at(open, "db").kind).toBe("uml-node-frame");
    expect(open.nodes.filter((n) => n.parentId === "db").map((n) => n.id)).toEqual(["worker", "orders"]);
    for (const id of ["worker", "orders"]) {
      const [part, frame] = [spot(open, id), spot(open, "db")];
      expect(part.x).toBeGreaterThan(0);
      expect(part.y).toBeGreaterThan(40);
      expect(part.x + part.w).toBeLessThan(frame.w);
      expect(part.y + part.h).toBeLessThan(frame.h);
    }
    // Both keep the distance they had from it.
    expect(moved).toEqual(["web", "cache"]);
    expect(hasOverlaps(open)).toBe(false);
    // The lines are the same lines: one to the element, one to the part.
    expect(open.edges.map((e) => [e.source, e.target])).toEqual([["web", "db"], ["web", "orders"]]);
    expect(lintLayout(open).findings.filter((i) => i.severity === "error")).toEqual([]);
  });

  it("opens an element with nothing in it, and no other box", () => {
    expect(at(openInPlace(servers(), "web")!.template, "web").kind).toBe("uml-node-frame");
    const plain = doc([box("a", "service", 0, 0), box("b", "service", 300, 0), box("c", "service", 20, 20, { parentId: "b" })]);
    expect(openInPlace(plain, "a")).toBeNull();
    expect(at(openInPlace(plain, "b")!.template, "b").kind).toBe("group");
    expect(openInPlace(openInPlace(plain, "b")!.template, "b")).toBeNull();
  });

  it("closes to the same element, and gives back the room", () => {
    const before = servers();
    const closed = closeToCard(openInPlace(before, "db")!.template, "db")!.template;
    expect(at(closed, "db").kind).toBe("uml-node");
    expect(closed.nodes.map((n) => [n.id, n.parentId])).toEqual(before.nodes.map((n) => [n.id, n.parentId]));
    const [was, is] = [spot(before, "cache"), spot(closed, "cache")];
    expect(Math.abs(is.y - was.y)).toBeLessThanOrEqual(10);
    expect(hasOverlaps(closed)).toBe(false);
  });

  it("needs telling what a plain group becomes", () => {
    const t = doc([box("g", "group", 0, 0, { w: 300, h: 200 }), box("a", "service", 40, 60, { parentId: "g" })]);
    expect(closeToCard(t, "g")).toBeNull();
    expect(at(closeToCard(t, "g", { kind: "system" })!.template, "g").kind).toBe("system");
  });

  it("grows the frame it stands in, and takes it in again", () => {
    const t = doc([
      box("site", "uml-node-frame", 0, 0, { w: 280, h: 200 }),
      box("srv", "uml-node", 40, 70, { parentId: "site" }),
      box("a", "uml-artifact", 0, 0, { parentId: "srv" }),
      box("b", "uml-artifact", 0, 120, { parentId: "srv" }),
      box("next", "uml-node", 360, 40),
    ]);
    const open = openInPlace(t, "srv")!.template;
    expect(at(open, "site").h).toBeGreaterThan(at(t, "site").h);
    expect(hasOverlaps(open)).toBe(false);
    const closed = closeToCard(open, "srv")!.template;
    expect(at(closed, "site").h).toBeLessThan(at(open, "site").h);
  });
});

describe("putting boxes inside", () => {
  it("goes in the frame of an open one, and a level down in a closed one", () => {
    const open = openInPlace(servers(), "web")!.template;
    const inFrame = putInside(open, ["cache"], "web")!;
    expect(inFrame.put).toEqual(["cache"]);
    expect(at(inFrame.template, "cache").parentId).toBe("web");
    const [part, frame] = [spot(inFrame.template, "cache"), spot(inFrame.template, "web")];
    expect(part.x + part.w).toBeLessThanOrEqual(frame.w);
    expect(part.y + part.h).toBeLessThanOrEqual(frame.h);

    const closed = putInside(servers(), ["cache"], "db")!.template;
    expect(at(closed, "cache").parentId).toBe("db");
    expect(hasOverlaps(closed)).toBe(false);
    // And out again.
    expect(at(putInside(closed, ["cache"], null)!.template, "cache").parentId).toBeNull();
  });

  it("refuses what can't go: a box into its own inside, one that is there, a locked one, a note as holder", () => {
    const t = servers();
    expect(putInside(t, ["db"], "worker")).toBeNull();
    expect(putInside(t, ["worker"], "db")).toBeNull();
    const locked = { ...t, nodes: t.nodes.map((n) => (n.id === "cache" ? { ...n, locked: true } : n)) };
    expect(putInside(locked, ["cache"], "db")).toBeNull();
    const noted = doc([box("n", "text", 0, 0), box("a", "service", 300, 0)]);
    expect(putInside(noted, ["a"], "n")).toBeNull();
    expect(() => putInside(t, ["cache"], "nowhere")).toThrow('unknown node id "nowhere"');
  });

  it("takes along what sits on its edge, and keeps every parent before its parts", () => {
    const t = doc([
      box("blk", "sysml-block", 0, 0),
      box("p", "sysml-port", 0, 0, { w: 20, h: 20, attached: { to: "blk", side: "right" } }),
      box("whole", "sysml-block-frame", 400, 0, { w: 300, h: 240 }),
    ]);
    const put = putInside(t, ["blk"], "whole")!.template;
    expect(at(put, "p").parentId).toBe("whole");
    const order = put.nodes.map((n) => n.id);
    expect(order.indexOf("whole")).toBeLessThan(order.indexOf("blk"));
    expect(at(put, "p").x).toBe(at(put, "blk").x + at(put, "blk").w - 10);
  });
});

describe("ports", () => {
  const block = () =>
    doc(
      [
        box("drive", "sysml-block-frame", 300, 0, { w: 500, h: 260 }),
        box("motor", "sysml-block", 60, 100, { parentId: "drive" }),
        box("in", "sysml-port", 0, 0, { w: 20, h: 20, attached: { to: "drive", side: "left" } }),
        box("out", "sysml-port", 0, 0, { w: 20, h: 20, attached: { to: "drive", side: "right" } }),
        box("supply", "sysml-block", 0, 90),
        box("wheel", "sysml-block", 900, 90),
      ],
      [
        { id: "a", source: "supply", target: "in", relation: "sysml-connector" },
        { id: "b", source: "in", target: "motor", relation: "sysml-connector" },
        { id: "c", source: "motor", target: "out", relation: "sysml-connector" },
        { id: "d", source: "out", target: "wheel", relation: "sysml-connector" },
      ],
    );

  it("stand on a box, open or closed, and on no lane, note or mark", () => {
    for (const kind of ["sysml-block", "sysml-block-frame", "uml-component", "group"]) expect(canSitOn("sysml-port", kind), kind).toBe(true);
    for (const kind of ["lane", "text", "start"]) expect(canSitOn("sysml-port", kind), kind).toBe(false);
    // An event goes on a step, however it is drawn.
    expect(canSitOn("bpmn-catch", "bpmn-subprocess-frame")).toBe(true);
    expect(canSitOn("bpmn-catch", "uml-node-frame")).toBe(false);
  });

  it("send their lines out to what is outside, and in to what is inside", () => {
    const t = block();
    const side = (id: string, which: "start" | "end") => heldSideTo(t.edges.find((e) => e.id === id)!, which, (n) => t.nodes.find((x) => x.id === n));
    expect(side("a", "end")).toBe("left");
    expect(side("b", "start")).toBe("right");
    expect(side("c", "end")).toBe("left");
    expect(side("d", "start")).toBe("right");
  });

  it("have their neighbours placed on their own side, and are no intruder in the block they are on", () => {
    const laid = arrangeBest(block()).template;
    const { x, w } = spot(laid, "drive");
    expect(at(laid, "supply").x).toBeLessThan(x);
    expect(at(laid, "wheel").x).toBeGreaterThan(x + w - 1);
    expect(lintLayout(laid).findings.map((i) => i.rule)).not.toContain("intruder");
    expect(lintLayout(laid).findings.filter((i) => i.severity === "error")).toEqual([]);
  });
});

describe("the examples", () => {
  it.each(["uml-deployment", "archimate-nested", "sysml-internal-block"])("%s is clean, and says nothing is unconnected in an open element", (name) => {
    const raw = JSON.parse(readFileSync(new URL(`../../../../templates/examples/methods/${name}.json`, import.meta.url), "utf8"));
    const t = validateTemplate(raw);
    const issues = lintLayout(t).findings;
    expect(issues.filter((i) => i.severity !== "info")).toEqual([]);
    expect(lintTemplate(t).filter((i) => i.rule === "no-orphans")).toEqual([]);
  });
});
