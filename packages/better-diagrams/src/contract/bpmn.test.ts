/**
 * BPMN's own parts: the marks along a step's foot, the events on its edge, and
 * what an arrangement does with both, and with a process's notes and data.
 */
import { describe, expect, it } from "vitest";
import { attachedPoint, nearestEdge } from "./attached";
import { captionSides } from "./captions";
import { copyFragment, pasteFragment } from "./clipboard";
import { directedLayout } from "./directed";
import { removeElements, renameNode, updateNode } from "./edit";
import { autoLayout, hasOverlaps } from "./layout";
import { lintLayout } from "./layout-lint";
import { polishLayout } from "./arrange";
import { markerPaths, markersShown } from "./markers";
import { mainMethod, methodRelationFor, methodsNamedIn } from "./methods";
import { placeAdded } from "./place-added";
import { captionShift, fromReactFlow, processReads, toReactFlow, validateTemplate, visibleElements, type DiagramNode, type DiagramTemplate } from "./schema";
import { rerouteAfterMove, settleLines } from "./route-lines";
import { sketchLayout } from "./sketch";
import { validateTemplateReport } from "./validation-report";

const PROCESS = {
  version: 1,
  nodes: [
    { id: "start", label: "Claim received", kind: "bpmn-start", icon: "mail" },
    { id: "check", label: "Check the photos", kind: "bpmn-task", icon: "user" },
    { id: "late", label: "2 days", kind: "bpmn-catch", icon: "clock", attached: { to: "check" }, markers: ["non-interrupting"] },
    { id: "chase", label: "Remind the agent", kind: "bpmn-task" },
    { id: "ok", label: "Damaged?", kind: "exclusive" },
    { id: "pay", label: "Pay back", kind: "bpmn-subprocess" },
    { id: "no", label: "Turned down", kind: "bpmn-end" },
    { id: "rules", label: "Refund policy", kind: "bpmn-store" },
    { id: "note", label: "Photos taken within a week count", kind: "bpmn-annotation" },
  ],
  edges: [
    { id: "e1", source: "start", target: "check" },
    { id: "e2", source: "check", target: "ok" },
    { id: "e3", source: "ok", target: "pay", label: "yes" },
    { id: "e4", source: "ok", target: "no", label: "no", relation: "bpmn-default" },
    { id: "e5", source: "late", target: "chase" },
    { id: "d1", source: "rules", target: "check", relation: "bpmn-data-flow" },
    { id: "a1", source: "note", target: "check", relation: "bpmn-association" },
  ],
};
const LANES = {
  ...PROCESS,
  nodes: [
    { id: "shop", label: "Shop", kind: "group" },
    { id: "desk", label: "Service desk", kind: "lane", parentId: "shop" },
    { id: "money", label: "Finance", kind: "lane", parentId: "shop" },
    ...PROCESS.nodes.map((n) => ({ ...n, parentId: n.id === "pay" ? "money" : "desk" })),
  ],
};
const doc = (raw: unknown = PROCESS) => validateTemplate(raw);
const at = (t: DiagramTemplate, id: string) => t.nodes.find((n) => n.id === id)!;
const midX = (n: DiagramNode) => n.x + n.w / 2;
const midY = (n: DiagramNode) => n.y + n.h / 2;
/** The event's middle is on its task's edge, in its task's frame. */
const onEdge = (t: DiagramTemplate, mark = "late", host = "check") => {
  const [m, h] = [at(t, mark), at(t, host)];
  expect(m.parentId ?? null).toBe(h.parentId ?? null);
  const { distance } = nearestEdge(h, { x: midX(m), y: midY(m) });
  expect(distance).toBeLessThanOrEqual(1);
};

describe("marks along a step's foot", () => {
  it("keeps the ones it knows, once each and in BPMN's order", () => {
    const t = doc({ version: 1, nodes: [{ id: "a", label: "A", kind: "bpmn-task", markers: ["parallel", "loop", "loop", "sideways"] }], edges: [] });
    expect(at(t, "a").markers).toEqual(["loop", "parallel"]);
    expect(at(doc({ version: 1, nodes: [{ id: "a", kind: "bpmn-task", markers: ["sideways"] }], edges: [] }), "a").markers).toBeUndefined();
  });

  it("draws a subprocess's plus whether or not the document says so, and never a mark for non-interrupting", () => {
    expect(markersShown({ kind: "bpmn-subprocess", markers: ["sequential"] })).toEqual(["sequential", "inside"]);
    expect(markersShown({ kind: "bpmn-catch", markers: ["non-interrupting"] })).toEqual([]);
    const row = markerPaths({ kind: "bpmn-subprocess", markers: ["loop"] }, { x: 0, y: 0, w: 100, h: 60 });
    expect(row.map((m) => m.marker)).toEqual(["loop", "inside"]);
  });

  it("makes room for them under a wrapped name", () => {
    const label = "Go through every line of the claim and compare it with the order it came from";
    const [plain, marked] = [undefined, ["loop"]].map((markers) => at(doc({ version: 1, nodes: [{ id: "a", label, kind: "bpmn-task", wrap: true, w: 180, h: 60, ...(markers ? { markers } : {}) }], edges: [] }), "a"));
    expect(marked!.h - plain!.h).toBeGreaterThanOrEqual(12);
  });
});

describe("an event on a task's edge", () => {
  it("stands where the task says, whatever the document says of its place", () => {
    const t = doc({ version: 1, nodes: [{ id: "a", kind: "bpmn-task", x: 100, y: 100, w: 200, h: 80 }, { id: "e", kind: "bpmn-catch", x: 900, y: 900, attached: { to: "a", side: "right", at: 0.5 } }], edges: [] });
    expect(at(t, "e").attached).toEqual({ to: "a", side: "right", at: 0.5 });
    expect({ x: at(t, "e").x, y: at(t, "e").y }).toEqual(attachedPoint(at(t, "a"), at(t, "e"), "right", 0.5));
    onEdge(t, "e", "a");
  });

  it("takes the task's id alone, and shares a side out among those that say no place", () => {
    const t = doc({ version: 1, nodes: [{ id: "a", kind: "bpmn-task", x: 0, y: 0, w: 240, h: 80 }, { id: "e", kind: "bpmn-catch", attached: "a" }, { id: "f", kind: "bpmn-catch", attached: { to: "a", side: "bottom" } }], edges: [] });
    expect(at(t, "e").attached).toEqual({ to: "a" });
    expect(at(t, "f").attached).toEqual({ to: "a" });
    expect(midX(at(t, "e"))).toBe(80);
    expect(midX(at(t, "f"))).toBe(160);
  });

  it("is in the task's frame however the document nests it", () => {
    const t = doc({ version: 1, nodes: [{ id: "g", kind: "group", x: 50, y: 50, w: 500, h: 300 }, { id: "a", kind: "bpmn-task", parentId: "g", x: 40, y: 60 }, { id: "e", kind: "bpmn-catch", attached: { to: "a" } }], edges: [] });
    expect(at(t, "e").parentId).toBe("g");
    onEdge(t, "e", "a");
  });

  it("comes off when the box isn't there, isn't a box, or is itself on an edge, and says so", () => {
    const raw = {
      version: 1,
      nodes: [
        { id: "a", kind: "bpmn-task" },
        { id: "gone", kind: "bpmn-catch", attached: { to: "nowhere" } },
        { id: "self", kind: "bpmn-catch", attached: { to: "self" } },
        { id: "box", kind: "bpmn-task", attached: { to: "a" } },
        { id: "ok", kind: "bpmn-catch", attached: { to: "a", side: "under", extra: 1 } },
        { id: "chain", kind: "bpmn-catch", attached: { to: "ok" } },
      ],
      edges: [],
    };
    const { template, issues } = validateTemplateReport(raw);
    expect(template.nodes.filter((n) => n.attached).map((n) => n.id)).toEqual(["ok"]);
    const said = issues.map((i) => i.path).join(" ");
    for (const i of [1, 2, 3, 4, 5]) expect(said).toContain(`/nodes/${i}/attached`);
  });

  it("goes with its task when that moves, is renamed, copied or deleted", () => {
    const t = autoLayout(doc());
    const moved = updateNode(t, "check", { x: at(t, "check").x + 300, w: 260 });
    onEdge(moved);
    expect(midX(at(moved, "late"))).toBeGreaterThan(midX(at(t, "late")) + 250);

    const renamed = validateTemplate(renameNode(t, "check", "look"));
    expect(at(renamed, "late").attached!.to).toBe("look");

    const fragment = copyFragment(t, ["check"]);
    expect(fragment.nodes.map((n) => n.id).sort()).toEqual(["check", "late"]);
    const { template: pasted, idMap } = pasteFragment(t, fragment, { makeId: (p) => `${p}_2` });
    onEdge(pasted, idMap.late, idMap.check);
    expect(at(pasted, idMap.late!).attached!.to).toBe(idMap.check);

    const gone = removeElements(t, { nodes: ["check"] });
    expect(gone.nodes.some((n) => n.id === "late")).toBe(false);
    expect(gone.edges.some((e) => e.id === "e5")).toBe(false);
  });

  it("is hidden with its task", () => {
    const t = doc({
      version: 1,
      zones: [{ id: "z", label: "Cloud", x: 0, y: 0, w: 600, h: 400, provider: "aws", providers: ["aws", "gcp"] }],
      nodes: [{ id: "a", kind: "bpmn-task", zoneId: "z", x: 100, y: 100, providers: ["gcp"] }, { id: "e", kind: "bpmn-catch", attached: { to: "a" } }],
      edges: [],
    });
    expect([...visibleElements(t).nodes]).toEqual([]);
  });

  it("survives the canvas and back, drawn over its task", () => {
    const t = autoLayout(doc());
    const flow = toReactFlow(t);
    const z = (id: string) => flow.nodes.find((n) => n.id === id)!.zIndex ?? 0;
    expect(z("late")).toBeGreaterThan(z("check"));
    const back = fromReactFlow(flow.nodes, flow.edges, { base: t });
    expect(back.nodes.find((n) => n.id === "late")).toEqual(at(t, "late"));
  });

  it("puts its name clear of the task", () => {
    const t = autoLayout(doc());
    const side = captionSides(t).get("late")!;
    expect(["left", "right"]).toContain(side);
    expect(captionShift(at(t, "late"), side).dy).toBeGreaterThan(0);
    expect(captionShift(at(t, "late"), "bottom")).toEqual({ dx: 0, dy: 0 });
    expect(captionShift(at(t, "start"), "left")).toEqual({ dx: 0, dy: 0 });
  });
});

describe("a line from an event on an edge", () => {
  const orthogonal = () => autoLayout(doc({ ...PROCESS, meta: { routing: "orthogonal" } }));
  const e5 = (t: DiagramTemplate) => t.edges.find((e) => e.id === "e5")!;

  it("goes out from the task, also when the event or the task has been moved", () => {
    const t = orthogonal();
    expect(e5(t).start?.side).toBe("bottom");
    const slid = rerouteAfterMove(updateNode(t, "late", { attached: { to: "check", at: 0.2 } }), ["late"]);
    expect(e5(slid).start?.side).toBe("bottom");
    const moved = rerouteAfterMove(updateNode(t, "check", { y: at(t, "check").y - 80 }), ["check"]);
    expect(e5(moved).start?.side).toBe("bottom");
    // Down from the middle of the ring, where it now is: one pixel beside it is a kink.
    const [corner] = e5(moved).points ?? [];
    if (corner) expect(corner[0]).toBe(midX(at(moved, "late")));
    const above = rerouteAfterMove(updateNode(t, "late", { attached: { to: "check", side: "top" } }), ["late"]);
    expect(e5(above).start?.side).toBe("top");
  });

  it("is routed, though its task is all but in its way", () => {
    const t = autoLayout(doc({ ...LANES, meta: { routing: "orthogonal" } }));
    const lane = at(t, "desk");
    expect(e5(t).points).toEqual([[lane.x + at(t, "shop").x + midX(at(t, "late")), lane.y + at(t, "shop").y + midY(at(t, "chase"))]]);
  });

  it("is given the side in a document that says none, and keeps one a person chose", () => {
    expect(e5(doc()).start).toEqual({ side: "bottom", auto: true });
    const pinned = doc({ ...PROCESS, edges: PROCESS.edges.map((e) => (e.id === "e5" ? { ...e, start: { side: "right" } } : e)) });
    expect(e5(pinned).start?.side).toBe("right");
  });
});

describe("arranging a process", () => {
  const ways: Array<[string, (t: DiagramTemplate) => DiagramTemplate]> = [
    ["Tidy", (t) => autoLayout(t)],
    ["Flow", (t) => directedLayout(t)],
    ["Tiers", (t) => autoLayout(t, { mode: "flow" })],
    ["Untangle", (t) => autoLayout(t, { mode: "untangle" })],
  ];
  for (const [name, arrange] of ways) {
    for (const [shape, raw] of [["on a canvas", PROCESS], ["in lanes", LANES]] as const) {
      it(`${name}, ${shape}: the event stays on its task and nothing overlaps`, () => {
        const t = validateTemplate(arrange(doc(raw)));
        onEdge(t);
        expect(hasOverlaps(t)).toBe(false);
        expect(lintLayout(t).counts["box-overlap"] ?? 0).toBe(0);
        expect(t.edges.map((e) => [e.id, e.source, e.target])).toEqual(doc(raw).edges.map((e) => [e.id, e.source, e.target]));
        expect(t.edges.some((e) => e.secondary)).toBe(false);
      });
    }
  }

  it("runs the way on level, what happens on the event below it, and the notes over their task", () => {
    const t = autoLayout(doc(LANES));
    expect(midY(at(t, "check"))).toBe(midY(at(t, "start")));
    expect(midY(at(t, "ok"))).toBe(midY(at(t, "check")));
    expect(at(t, "chase").y).toBeGreaterThan(at(t, "check").y + at(t, "check").h);
    for (const id of ["rules", "note"]) expect(at(t, id).y + at(t, id).h).toBeLessThan(at(t, "check").y);
    expect(t.edges.find((e) => e.id === "e5")!.start?.side).toBe("bottom");
  });

  it("leaves no trace of the room it kept", () => {
    const t = autoLayout(doc(LANES));
    expect(t.nodes.flatMap((n) => Object.getOwnPropertySymbols(n))).toEqual([]);
    expect(validateTemplate(JSON.parse(JSON.stringify(t)))).toEqual(validateTemplate(t));
  });

  it("only tidies up: a note stays where it was put", () => {
    const t = autoLayout(doc());
    const put = { ...t, nodes: t.nodes.map((n) => (n.id === "note" ? { ...n, x: n.x - 400, y: n.y + 320 } : n)) };
    const polished = polishLayout(put);
    onEdge(polished);
    expect(Math.abs(at(polished, "note").x - at(put, "note").x)).toBeLessThan(40);
  });

  it("arranges by rows without the event being named, and lets a note be placed", () => {
    const { template: t, left } = sketchLayout(doc(), { "": [["start", "check", "ok", "pay"], [null, "chase", "late", "no"], ["note", null, null, null]] });
    onEdge(t);
    expect(left).toEqual([]);
    expect(at(t, "note").y).toBeGreaterThan(at(t, "chase").y);
    expect(at(t, "rules").y + at(t, "rules").h).toBeLessThan(at(t, "check").y);
  });

  it("places a new task beside its neighbours and its event with it", () => {
    const t = autoLayout(doc());
    const more = validateTemplate({
      ...t,
      nodes: [...t.nodes, { id: "file", label: "File it", kind: "bpmn-task" }, { id: "stop", label: "Lost", kind: "bpmn-catch", attached: { to: "file" } }],
      edges: [...t.edges, { id: "n", source: "pay", target: "file" }],
    });
    onEdge(placeAdded(more, ["file", "stop"]).template, "stop", "file");
  });
});

describe("the BPMN pack", () => {
  it("is named in words, and leads a document drawn with it and the plain process kinds", () => {
    expect(methodsNamedIn("a BPMN diagram of our refunds")).toContain("bpmn");
    expect(mainMethod(doc())?.id).toBe("bpmn");
    expect(processReads(doc())).toBe("right");
    // The plain process kinds alone are nobody's.
    expect(mainMethod({ nodes: [{ kind: "start" }, { kind: "process" }, { kind: "end" }] })).toBeUndefined();
  });

  it("dresses a line by what it joins", () => {
    expect(methodRelationFor("bpmn-annotation", "bpmn-task")).toBe("bpmn-association");
    expect(methodRelationFor("bpmn-task", "bpmn-data")).toBe("bpmn-data-flow");
    expect(methodRelationFor("bpmn-task", "bpmn-end")).toBeUndefined();
  });
});

describe("a line's words and the names beside events", () => {
  it("are found on each other, and put apart", () => {
    // The line runs down past the event, its words exactly where the event's name hangs.
    const t = validateTemplate({
      version: 1,
      nodes: [
        { id: "a", label: "Top", kind: "bpmn-task", x: 0, y: 0, w: 160, h: 60 },
        { id: "b", label: "Foot", kind: "bpmn-task", x: 0, y: 400, w: 160, h: 60 },
        { id: "e", label: "Everything returned", kind: "bpmn-end", x: 90, y: 175, w: 40, h: 40 },
      ],
      edges: [{ id: "l", source: "a", target: "b", label: "goes on" }],
    });
    const collide = (doc: DiagramTemplate) => lintLayout(doc).findings.filter((f) => f.rule === "words-collision");
    expect(collide(t)).toMatchObject([{ edgeIds: ["l"], nodeIds: ["e"] }]);
    expect(collide(settleLines(t))).toEqual([]);
  });
});
