/**
 * Processes: the kinds a flow chart, a process model and a state machine are
 * drawn with, the swimlanes a process is set out in, and the two things an
 * arrangement does for one — reads it the way it is followed, and brings a
 * way back round to where the flow arrives.
 */
import { describe, expect, it } from "vitest";
import { autoLayout } from "./layout";
import { arrangeBest, autoPlace, hasPlacement, polishLayout } from "./arrange";
import { directedLayout } from "./directed";
import { settleLines } from "./route-lines";
import { captionSides } from "./captions";
import { ALL_METHOD_KIND_IDS } from "./methods";
import { hasLanes, laneLayout, lanesRun } from "./lanes";
import { lintLayout } from "./layout-lint";
import {
  CONTAINER_KINDS,
  KIND_DEFAULT_SIZE,
  KIND_SHAPES,
  LANE_KINDS,
  NODE_KINDS,
  PROCESS_KINDS,
  buildSystemPrompt,
  defaultTextAlign,
  hangBelow,
  isGlyphKind,
  processReads,
  validateTemplate,
  type DiagramEdge,
  type DiagramNode,
  type DiagramTemplate,
} from "./schema";
import { CAPTION_WIDTH, LANE_BAND, captionLines, captionSize, isGlyphShape, isPointedShape, laneBandRect, laneRuns } from "./shapes";

type Row = [id: string, label: string, kind: string, parentId?: string | null, more?: Partial<DiagramNode>];
const doc = (nodes: Row[], edges: Array<[string, string, string?]>, more: Partial<DiagramTemplate> = {}): DiagramTemplate =>
  validateTemplate({
    version: 1,
    ...more,
    nodes: nodes.map(([id, label, kind, parentId = null, extra = {}]) => ({ id, label, kind, parentId, ...extra })),
    edges: edges.map(([source, target, label = ""], i) => ({ id: `e${i + 1}`, source, target, label })),
  } as unknown as DiagramTemplate);

const node = (t: DiagramTemplate, id: string) => t.nodes.find((n) => n.id === id)!;
const edge = (t: DiagramTemplate, source: string, target: string) => t.edges.find((e) => e.source === source && e.target === target)!;
/** A box on the canvas, whatever it is inside. */
const placed = (t: DiagramTemplate, id: string) => {
  let n = node(t, id);
  const box = { x: n.x, y: n.y, w: n.w, h: n.h };
  while (n.parentId) {
    n = node(t, n.parentId);
    box.x += n.x;
    box.y += n.y;
  }
  return box;
};
const centre = (t: DiagramTemplate, id: string) => {
  const b = placed(t, id);
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
};

describe("the kinds a process is drawn with", () => {
  it("are node kinds, each with its shape and a size to start at", () => {
    for (const kind of [...PROCESS_KINDS, ...LANE_KINDS]) {
      expect([...NODE_KINDS, ...ALL_METHOD_KIND_IDS], kind).toContain(kind);
      expect(KIND_DEFAULT_SIZE[kind], kind).toBeDefined();
    }
    expect(KIND_SHAPES.subprocess).toBe("subroutine");
    expect(KIND_SHAPES.document).toBe("document");
    expect(KIND_SHAPES.state).toBe("rounded");
    expect(KIND_SHAPES.start).toBe("circle");
    expect(KIND_SHAPES.end).toBe("circle-bold");
    expect(KIND_SHAPES.event).toBe("circle-double");
    expect(KIND_SHAPES.exclusive).toBe("diamond-cross");
    expect(KIND_SHAPES.parallel).toBe("diamond-plus");
    expect(KIND_SHAPES.inclusive).toBe("diamond-ring");
    // A plain step is a card: the kind says what it is, not an outline.
    expect(KIND_SHAPES.process).toBeUndefined();
    expect(CONTAINER_KINDS).toContain("lane");
  });

  it("validates one of each, a glyph at its mark's size and with no name if it has none", () => {
    const t = doc(
      [
        ["s", "", "start"],
        ["x", "Mode of delivery", "exclusive"],
        ["p", "Check stock", "process"],
        ["e", "Done", "end"],
      ],
      [["s", "x"], ["x", "p"], ["p", "e"]],
    );
    expect(node(t, "s")).toMatchObject({ kind: "start", label: "", w: 36, h: 36 });
    expect(node(t, "x")).toMatchObject({ kind: "exclusive", w: 52, h: 52 });
    expect(node(t, "p")).toMatchObject({ kind: "process", w: 170, h: 64 });
  });

  it("sets a step's words in the middle, as every such chart does", () => {
    for (const kind of ["process", "subprocess", "document", "state", "terminator", "io", "decision"]) {
      expect(defaultTextAlign(kind), kind).toBe("center");
    }
    expect(defaultTextAlign("service")).toBe("left");
  });

  it("knows a glyph from a box, and a shape whose lines meet it only at its points", () => {
    for (const kind of ["start", "end", "event", "exclusive", "parallel", "inclusive"]) expect(isGlyphKind(kind), kind).toBe(true);
    for (const kind of ["process", "decision", "state", "service", "lane"]) expect(isGlyphKind(kind), kind).toBe(false);
    expect(isGlyphShape("diamond")).toBe(false);
    for (const shape of ["diamond", "diamond-cross", "circle", "circle-bold"] as const) expect(isPointedShape(shape), shape).toBe(true);
    expect(isPointedShape("rounded")).toBe(false);
    expect(isPointedShape(undefined)).toBe(false);
  });
});

describe("a glyph's name", () => {
  it("takes the room under the mark that its lines need, and none when there is no name", () => {
    expect(captionSize("")).toEqual({ w: 0, h: 0 });
    const one = captionSize("Start");
    const long = captionSize("Goods available for pick at the loading dock");
    expect(captionLines("Start")).toEqual(["Start"]);
    expect(one.h).toBeGreaterThan(0);
    expect(long.h).toBeGreaterThan(one.h);
    expect(long.w).toBeLessThanOrEqual(CAPTION_WIDTH);
    // What a layout spaces by: the box and what hangs under it.
    expect(hangBelow({ kind: "start", label: "Start" })).toBe(one.h);
    expect(hangBelow({ kind: "process", label: "Start" })).toBe(0);
    expect(hangBelow({ kind: "start", label: "" })).toBe(0);
  });

  it("stands under the mark, and moves to the first side no line uses", () => {
    const at = (x: number, y: number) => ({ x, y });
    const nodes: Row[] = [
      ["g", "Mode of delivery", "exclusive", null, at(200, 200)],
      ["left", "Before", "process", null, at(0, 194)],
      ["right", "After", "process", null, at(400, 194)],
      ["below", "Other", "process", null, at(141, 420)],
      ["above", "Third", "process", null, at(141, 0)],
    ];
    // Lines by the sides only: the name is under the mark, which is the default and is not listed.
    expect(captionSides(doc(nodes, [["left", "g"], ["g", "right"]])).size).toBe(0);
    // A branch that turns down takes the bottom: the name goes above.
    const down = doc(nodes, [["left", "g"], ["g", "right"], ["g", "below"]]);
    expect(captionSides(down).get("g")).toBe("top");
    // Above as well: there is only the left and the right, and both are taken, so under it is.
    const both = doc(nodes, [["left", "g"], ["g", "right"], ["g", "below"], ["g", "above"]]);
    expect(captionSides(both).has("g")).toBe(false);
    // Down a page the line leaves by the bottom and arrives by the top: beside the mark.
    const column = doc(nodes, [["above", "g"], ["g", "below"]]);
    expect(captionSides(column).get("g")).toBe("right");
    // A side a line is pinned to counts as that side, wherever the other box is.
    const pinned = doc(nodes, [["left", "g"]]);
    pinned.edges[0]!.end = { side: "bottom" };
    expect(captionSides(pinned).get("g")).toBe("top");
    // Nothing to place for a mark with no name, or for a box.
    const bare = doc([["g", "", "exclusive", null, at(200, 200)], ["below", "Other", "process", null, at(141, 420)]], [["g", "below"]]);
    expect(captionSides(bare).size).toBe(0);
  });
});

describe("reading a document as a process", () => {
  it("reads a flow chart down, a process model across, and leaves a system alone", () => {
    const flowchart = doc([["a", "Start", "terminator"], ["b", "Valid?", "decision"], ["c", "Save", "process"]], [["a", "b"], ["b", "c"]]);
    expect(processReads(flowchart)).toBe("down");
    const model = doc([["a", "Received", "start"], ["b", "Check", "process"], ["c", "Done", "end"]], [["a", "b"], ["b", "c"]]);
    expect(processReads(model)).toBe("right");
    const states = doc([["a", "Open", "state"], ["b", "Closed", "state"]], [["a", "b"], ["b", "a"]]);
    expect(processReads(states)).toBe("auto");
    const system = doc([["a", "API", "service"], ["b", "DB", "database"], ["c", "Valid?", "decision"]], [["a", "b"]]);
    expect(processReads(system)).toBeUndefined();
    // Frames and notes count neither way.
    const framed = doc([["g", "Checkout", "group"], ["n", "A note", "text"], ["a", "Start", "terminator", "g"], ["b", "Pay", "process", "g"]], [["a", "b"]]);
    expect(processReads(framed)).toBe("down");
  });

  it("Best fit lays a flow chart down the page with the test above both of its ways back", () => {
    const euclid = doc(
      [
        ["entry", "Start", "terminator"],
        ["input", "Input A, B", "io"],
        ["zero", "B = 0?", "decision"],
        ["greater", "A > B?", "decision"],
        ["a-less", "A ← A − B", "process"],
        ["b-less", "B ← B − A", "process"],
        ["print", "Print A", "io"],
        ["end", "End", "terminator"],
      ],
      [
        ["entry", "input"], ["input", "zero"], ["zero", "greater", "no"], ["zero", "print", "yes"],
        ["greater", "a-less", "yes"], ["greater", "b-less", "no"], ["a-less", "zero"], ["b-less", "zero"], ["print", "end"],
      ],
    );
    const laid = autoLayout(euclid, { frames: "all" });
    const y = (id: string) => centre(laid, id).y;
    expect(y("entry")).toBeLessThan(y("input"));
    expect(y("input")).toBeLessThan(y("zero"));
    // The test stands above what it leads to, though two lines come back to it.
    for (const id of ["greater", "print", "a-less", "b-less", "end"]) expect(y("zero"), id).toBeLessThan(y(id));

    // A way back never arrives by a point an answer leaves from: it comes round to the top, where the flow arrives.
    const answers = new Set(laid.edges.filter((e) => e.source === "zero").map((e) => e.start?.side));
    for (const from of ["a-less", "b-less"]) {
      const back = edge(laid, from, "zero");
      expect(back.end?.side, from).toBe("top");
      expect(answers.has(back.end?.side), from).toBe(false);
    }
    expect(answers.has("top")).toBe(false);
    // And it stays Best fit's: the document says nothing new about how it is arranged.
    expect(laid.settings).toEqual(euclid.settings);
  });

  it("Best fit lays a process model across the page", () => {
    const poller = doc(
      [
        ["start", "Start", "start"],
        ["submit", "Submit job", "process"],
        ["wait", "Wait X seconds", "event", null, { icon: "clock" }],
        ["status", "Get job status", "process"],
        ["complete", "Job complete?", "decision"],
        ["final", "Get final job status", "process"],
        ["failed", "Job failed", "end"],
        ["done", "End", "end"],
      ],
      [
        ["start", "submit"], ["submit", "wait"], ["wait", "status"], ["status", "complete"],
        ["complete", "final", "SUCCEEDED"], ["complete", "failed", "FAILED"], ["complete", "wait", "still running"], ["final", "done"],
      ],
    );
    const laid = autoLayout(poller, { frames: "all" });
    const x = (id: string) => centre(laid, id).x;
    const order = ["start", "submit", "wait", "status", "complete", "final", "done"];
    for (let i = 0; i + 1 < order.length; i++) expect(x(order[i]!), order[i]).toBeLessThan(x(order[i + 1]!));
    // The loop through two steps is a line back, and moves neither of them.
    expect(x("wait")).toBeLessThan(x("complete"));
    expect(lintLayout(laid).counts["box-overlap"] ?? 0).toBe(0);
  });
});

describe("swimlanes", () => {
  const SHIPMENT: Row[] = [
    ["pool", "Hardware Retailer", "group"],
    ["manager", "Logistics Manager", "lane", "pool"],
    ["clerk", "Clerk", "lane", "pool"],
    ["worker", "Warehouse Worker", "lane", "pool"],
    ["start", "Goods to ship", "start", "clerk"],
    ["split", "", "parallel", "clerk"],
    ["decide", "Decide the mode of delivery", "process", "clerk"],
    ["mode", "Mode of delivery", "exclusive", "clerk"],
    ["check", "Check insurance", "process", "clerk"],
    ["quotes", "Request quotes", "process", "clerk"],
    ["insure", "Take out insurance", "process", "manager"],
    ["merge", "", "exclusive", "clerk"],
    ["package", "Package goods", "process", "worker"],
    ["join", "", "parallel", "worker"],
    ["end", "Goods available", "end", "worker"],
  ];
  const SHIPMENT_EDGES: Array<[string, string, string?]> = [
    ["start", "split"], ["split", "decide"], ["split", "package"], ["decide", "mode"],
    ["mode", "check", "Normal post"], ["mode", "quotes", "Special carrier"],
    ["check", "insure"], ["insure", "merge"], ["quotes", "merge"], ["merge", "join"], ["package", "join"], ["join", "end"],
  ];
  const LANES = ["manager", "clerk", "worker"];

  it("knows a document with lanes, and which way they lie", () => {
    const t = doc(SHIPMENT, SHIPMENT_EDGES);
    expect(hasLanes(t)).toBe(true);
    expect(hasLanes(doc([["a", "A", "process"]], []))).toBe(false);
    // A lane starts as a row; a direction asked for decides; and a lane says which way it lies by its own box.
    expect(lanesRun(t)).toBe("across");
    expect(lanesRun(t, "down")).toBe("down");
    expect(lanesRun({ ...t, settings: { layout: { direction: "down" } } })).toBe("down");
    expect(laneRuns({ w: 900, h: 170 })).toBe("across");
    expect(laneRuns({ w: 220, h: 900 })).toBe("down");
    expect(laneBandRect({ x: 10, y: 20, w: 900, h: 170 })).toEqual({ x: 10, y: 20, w: LANE_BAND, h: 170 });
    expect(laneBandRect({ x: 10, y: 20, w: 220, h: 900 })).toEqual({ x: 10, y: 20, w: 220, h: LANE_BAND });
  });

  it("lays rows as long as the process, against each other, in the order given", () => {
    const laid = laneLayout(doc(SHIPMENT, SHIPMENT_EDGES));
    const lanes = LANES.map((id) => node(laid, id));
    for (const lane of lanes) {
      expect(lane.w, lane.id).toBe(lanes[0]!.w);
      expect(lane.x, lane.id).toBe(lanes[0]!.x);
      expect(laneRuns(lane), lane.id).toBe("across");
    }
    expect(lanes[1]!.y).toBe(lanes[0]!.y + lanes[0]!.h);
    expect(lanes[2]!.y).toBe(lanes[1]!.y + lanes[1]!.h);
    // The pool is fitted round them.
    const pool = node(laid, "pool");
    expect(pool.w).toBeGreaterThanOrEqual(lanes[0]!.w);
    expect(pool.h).toBeGreaterThanOrEqual(lanes[2]!.y + lanes[2]!.h);
    // Every step is inside its lane, and clear of the band its name runs along.
    for (const n of laid.nodes) {
      if (!n.parentId || !LANES.includes(n.parentId)) continue;
      const lane = node(laid, n.parentId);
      expect(n.x, n.id).toBeGreaterThanOrEqual(LANE_BAND);
      expect(n.x + n.w, n.id).toBeLessThanOrEqual(lane.w);
      expect(n.y, n.id).toBeGreaterThanOrEqual(0);
      expect(n.y + n.h + hangBelow(n), n.id).toBeLessThanOrEqual(lane.h);
    }
    expect(lintLayout(laid).counts["box-overlap"] ?? 0).toBe(0);
  });

  it("places a step along the lane by the whole process, whichever lane it is in", () => {
    const laid = laneLayout(doc(SHIPMENT, SHIPMENT_EDGES));
    const x = (id: string) => centre(laid, id).x;
    for (const [from, to] of SHIPMENT_EDGES) expect(x(from), `${from} → ${to}`).toBeLessThan(x(to));
    // A hand-off to another lane moves on one rank: the insurance is taken out after the check, in the lane above.
    expect(centre(laid, "insure").y).toBeLessThan(centre(laid, "check").y);
    // One role's work reads along one line (to the pixel a box of odd height allows).
    const line = centre(laid, "start").y;
    for (const id of ["split", "decide", "mode", "check"]) expect(Math.abs(centre(laid, id).y - line), id).toBeLessThanOrEqual(0.5);
    // Two steps in one lane at one rank stand one under the other, not on top of each other.
    expect(x("check")).toBe(x("quotes"));
    expect(centre(laid, "quotes").y).toBeGreaterThan(centre(laid, "check").y);
    // And a step stays on the line of the step before it in its own lane: the merge follows the quotes.
    expect(Math.abs(centre(laid, "merge").y - centre(laid, "quotes").y)).toBeLessThanOrEqual(0.5);
  });

  it("takes a gateway's branches out by the point that faces where each is going", () => {
    const laid = laneLayout(doc(SHIPMENT, SHIPMENT_EDGES, { meta: { routing: "orthogonal" } }));
    // Straight on leaves by the point ahead; the branch to the line below leaves by the bottom.
    expect(edge(laid, "mode", "check").start?.side).toBe("right");
    expect(edge(laid, "mode", "quotes").start?.side).toBe("bottom");
    // The split's second way goes down to the lane below.
    expect(edge(laid, "split", "package").start?.side).toBe("bottom");
    // What joins a gateway along its own line arrives by the point behind it, and what comes down from the
    // lane above by the one on top: no two lines share a point.
    expect(edge(laid, "quotes", "merge").end?.side).toBe("left");
    expect(edge(laid, "insure", "merge").end?.side).toBe("top");
    expect(edge(laid, "merge", "join").start?.side).toBe("right");
    // So the name under "Mode of delivery" steps out of its branch's way.
    expect(captionSides(laid).get("mode")).toBe("top");
  });

  it("lays columns when the process reads down, and keeps the lane's own line clear", () => {
    const approvals = doc(
      [
        ["sales", "Sales", "lane"],
        ["contracts", "Contracts", "lane"],
        ["legal", "Legal", "lane"],
        ["log", "Rep logs order", "process", "sales"],
        ["standard", "Standard terms?", "decision", "contracts"],
        ["request", "Agent requests approval", "process", "contracts"],
        ["acceptable", "Changes acceptable?", "decision", "legal"],
        ["approve", "Agent approves order", "process", "contracts"],
      ],
      [["log", "standard"], ["standard", "approve", "Yes"], ["standard", "request", "No"], ["request", "acceptable"], ["acceptable", "approve", "Yes"]],
      { settings: { layout: { direction: "down" } } },
    );
    const laid = autoLayout(approvals);
    const lanes = ["sales", "contracts", "legal"].map((id) => node(laid, id));
    for (const lane of lanes) {
      expect(lane.h, lane.id).toBe(lanes[0]!.h);
      expect(lane.y, lane.id).toBe(lanes[0]!.y);
      expect(laneRuns(lane), lane.id).toBe("down");
    }
    expect(lanes[1]!.x).toBe(lanes[0]!.x + lanes[0]!.w);
    expect(lanes[2]!.x).toBe(lanes[1]!.x + lanes[1]!.w);
    const y = (id: string) => centre(laid, id).y;
    expect(y("log")).toBeLessThan(y("standard"));
    expect(y("standard")).toBeLessThan(y("request"));
    expect(y("acceptable")).toBeLessThan(y("approve"));
    // "Yes" runs straight down the lane to the approval, past the step that asks for one, which stands beside it.
    expect(centre(laid, "approve").x).toBe(centre(laid, "standard").x);
    expect(centre(laid, "request").x).not.toBe(centre(laid, "standard").x);
    // The document asked for a direction and still holds it: the next Tidy lays columns again.
    expect(laid.settings?.layout?.direction).toBe("down");
  });

  it("draws a way back as a line, and moves nothing for it", () => {
    const rework: Row[] = [
      ["author", "Author", "lane"],
      ["reviewer", "Reviewer", "lane"],
      ["write", "Write draft", "process", "author"],
      ["review", "Review draft", "process", "reviewer"],
      ["ok", "Approved?", "decision", "reviewer"],
      ["revise", "Revise", "process", "author"],
      ["publish", "Publish", "process", "author"],
    ];
    const edges: Array<[string, string, string?]> = [["write", "review"], ["review", "ok"], ["ok", "publish", "yes"], ["ok", "revise", "no"], ["revise", "review", "resubmit"]];
    const laid = laneLayout(doc(rework, edges));
    const x = (id: string) => centre(laid, id).x;
    // The loop through "Revise" comes back to a step that stays before it.
    expect(x("write")).toBeLessThan(x("review"));
    expect(x("review")).toBeLessThan(x("ok"));
    expect(x("ok")).toBeLessThan(x("revise"));
    expect(x("review")).toBeLessThan(x("revise"));
    // It leaves and arrives by the sides that face each other across the lanes.
    const back = edge(laid, "revise", "review");
    expect(back.start?.side).toBe("bottom");
    expect(back.end?.side).toBe("top");
  });

  it("is how a document with lanes is arranged, whichever way of arranging it asks for", () => {
    const t = doc(SHIPMENT, SHIPMENT_EDGES);
    const boxes = (laid: DiagramTemplate) => laid.nodes.map((n) => [n.id, n.x, n.y, n.w, n.h]);
    const lanes = boxes(laneLayout(t));
    for (const mode of ["auto", "flow", "untangle", "directed"] as const) expect(boxes(autoLayout(t, { mode })), mode).toEqual(lanes);
    // The same again: nothing about it depends on what was there before.
    expect(boxes(autoLayout(autoLayout(t)))).toEqual(lanes);
  });

  // Where a model puts things when it places them itself: lanes one under the next, steps in a line.
  const drawn = (rows: Row[]): Row[] => {
    let lane = 0;
    let step = 0;
    return rows.map(([id, label, kind, parentId, more]): Row => {
      if (kind === "group") return [id, label, kind, parentId, { ...more, x: 40, y: 40, w: 1700, h: 640 }];
      if (kind === "lane") return [id, label, kind, parentId, { ...more, x: 24, y: 48 + 190 * lane++, w: 1650, h: 180 }];
      return [id, label, kind, parentId, { ...more, x: 60 + 140 * step++, y: 54 }];
    });
  };
  const uneven = (t: DiagramTemplate) => lintLayout(t).findings.filter((f) => f.rule === "uneven-lanes");

  it("is how a document that just arrived is arranged, whether or not its author placed it", () => {
    const boxes = (laid: DiagramTemplate) => laid.nodes.map((n) => [n.id, n.x, n.y, n.w, n.h]);
    const bare = doc(SHIPMENT, SHIPMENT_EDGES);
    const placedByAuthor = doc(drawn(SHIPMENT), SHIPMENT_EDGES);
    expect(hasPlacement(placedByAuthor)).toBe(true);
    for (const t of [bare, placedByAuthor]) {
      const best = arrangeBest(t, { frames: "all" });
      expect(best.source).toBe("placed");
      expect(boxes(best.template)).toEqual(boxes(autoLayout(t, { frames: "all" })));
      expect(best.report.counts["uneven-lanes"] ?? 0).toBe(0);
    }
    // Neither of the two it chooses between elsewhere keeps lanes: placing from
    // the graph stands them apart, and that is what it used to return.
    expect(uneven(autoPlace(bare)).length).toBeGreaterThan(0);
    // Columns when the document says the process reads down, and nothing was placed.
    const down = arrangeBest({ ...bare, settings: { layout: { direction: "down" } } }).template;
    const lanes = LANES.map((id) => node(down, id));
    for (const lane of lanes) {
      expect(lane.h, lane.id).toBe(lanes[0]!.h);
      expect(lane.y, lane.id).toBe(lanes[0]!.y);
    }
    expect(lanes[1]!.x).toBe(lanes[0]!.x + lanes[0]!.w);
    expect(lanes[2]!.x).toBe(lanes[1]!.x + lanes[1]!.w);
    expect(uneven(down)).toEqual([]);
  });

  it("is told when its lanes stop being one chart", () => {
    const laid = laneLayout(doc(SHIPMENT, SHIPMENT_EDGES));
    expect(uneven(laid)).toEqual([]);
    expect(uneven(autoLayout(doc(SHIPMENT, SHIPMENT_EDGES, { settings: { layout: { direction: "down" } } })))).toEqual([]);
    const change = (id: string, to: (n: DiagramNode) => Partial<DiagramNode>) => ({
      ...laid,
      nodes: laid.nodes.map((n) => (n.id === id ? { ...n, ...to(n) } : n)),
    });
    // A lane cut short of the others, and one moved off the lane it lay against.
    const short = uneven(change("clerk", (n) => ({ w: n.w - 120 })));
    expect(short.map((f) => f.message)).toEqual(['"Clerk" is not as long as the lanes beside it']);
    expect(short[0]).toMatchObject({ severity: "error", nodeIds: ["clerk"] });
    const apart = uneven(change("worker", (n) => ({ y: n.y + 60 })));
    expect(apart.map((f) => f.message)).toEqual(['"Clerk" and "Warehouse Worker" stand apart']);
    // A few pixels are nothing; one lane alone has nothing to line up with.
    expect(uneven(change("clerk", (n) => ({ w: n.w - 3 })))).toEqual([]);
    expect(uneven(doc([["only", "Only", "lane", null, { x: 0, y: 0, w: 600, h: 160 }], ["a", "A", "process", "only"]], []))).toEqual([]);
    // Polishing fits a frame round what it holds, which would shorten every lane to its own steps: it leaves lanes be.
    expect(uneven(polishLayout(change("decide", (n) => ({ y: n.y + 9 }))))).toEqual([]);
  });

  it("tells a model how to ask for columns, and to leave the placing to the lane layout", () => {
    const full = buildSystemPrompt();
    const content = buildSystemPrompt({ geometry: false });
    for (const prompt of [full, content]) {
      // Which way the lanes lie is the document's to say, in either form of the prompt.
      expect(prompt).toContain('when the user asks for columns, set settings.layout {"direction":"down"}');
      // A step in a lane is drawn in it, like one in a group: not a level to drill into.
      expect(prompt).toContain('A child of a "group" or a "lane" renders inside its frame.');
    }
    // Only a prompt that offers placement has to say whose it is here.
    expect(full).toContain("Leave x/y/w/h off the lanes and everything in them");
    expect(content).not.toContain("Leave x/y/w/h off the lanes");
  });

  it("keeps a line somebody gave a side to, and a loop on one box", () => {
    const t = doc(SHIPMENT, [...SHIPMENT_EDGES, ["check", "check", "retry"]]);
    const pinned: DiagramEdge = { ...edge(t, "decide", "mode"), start: { side: "top" }, end: { side: "top" } };
    const withPin = { ...t, edges: t.edges.map((e) => (e.id === pinned.id ? pinned : e)) };
    const laid = laneLayout(withPin);
    expect(edge(laid, "decide", "mode")).toMatchObject({ start: { side: "top" }, end: { side: "top" } });
    expect(edge(laid, "check", "check").points).toBeUndefined();
  });

  it("puts a note with the step it is joined to", () => {
    const t = doc([...SHIPMENT, ["note", "Insurance is included in carrier service", "text", "clerk"]], [...SHIPMENT_EDGES, ["note", "quotes"]]);
    const laid = laneLayout(t);
    expect(centre(laid, "note").x).toBe(centre(laid, "quotes").x);
    // It is not a step of the process: nothing comes after it, and it takes no place in the order.
    const ranks = (of: DiagramTemplate) => new Set(of.nodes.filter((n) => n.parentId && LANES.includes(n.parentId)).map((n) => centre(of, n.id).x)).size;
    expect(ranks(laid)).toBe(ranks(laneLayout(doc(SHIPMENT, SHIPMENT_EDGES))));
    expect(lintLayout(laid).counts["box-overlap"] ?? 0).toBe(0);
  });
});

describe("pools beside a laned one", () => {
  const ORDERING = (more: Row[] = []) =>
    doc(
      [
        ["customer", "Customer", "group"], ["place", "Place order", "process", "customer"], ["receive", "Receive goods", "process", "customer"],
        ["shop", "Shop", "group"], ["sales", "Sales", "lane", "shop"], ["stock", "Stock", "lane", "shop"],
        ["take", "Take order", "process", "sales"], ["ship", "Pick and ship", "process", "stock"],
        ["bank", "Bank", "group"],
        ...more,
      ],
      [["place", "take"], ["take", "ship"], ["ship", "receive"], ["place", "receive"], ["take", "bank"]],
    );
  const under = (t: DiagramTemplate, above: string, below: string) => expect(placed(t, below).y, `${below} under ${above}`).toBeGreaterThanOrEqual(placed(t, above).y + placed(t, above).h);

  it("stand in a stack with it, steps inside them, an empty one as long as the rest", () => {
    const laid = laneLayout(ORDERING());
    under(laid, "customer", "shop");
    under(laid, "shop", "bank");
    for (const [id, pool] of [["place", "customer"], ["receive", "customer"], ["take", "shop"], ["ship", "shop"]] as const) {
      const [b, p] = [placed(laid, id), placed(laid, pool)];
      expect(b.x >= p.x && b.y >= p.y && b.x + b.w <= p.x + p.w && b.y + b.h <= p.y + p.h, id).toBe(true);
    }
    expect(placed(laid, "bank").w).toBe(Math.max(placed(laid, "customer").w, placed(laid, "shop").w));
    expect(centre(laid, "place").x).toBeLessThan(centre(laid, "receive").x);
    expect(lintLayout(laid).counts["box-overlap"] ?? 0).toBe(0);
    // Said again it is said the same.
    expect(laneLayout(laid).nodes.map((n) => [n.id, n.x, n.y, n.w, n.h])).toEqual(laid.nodes.map((n) => [n.id, n.x, n.y, n.w, n.h]));
  });

  it("move a loose box only when something would stand on it", () => {
    const covered = laneLayout(ORDERING([["note", "Prepaid only", "text", null, { x: 40, y: 40 }]]));
    under(covered, "bank", "note");
    expect(lintLayout(covered).counts["box-overlap"] ?? 0).toBe(0);
    const clear = laneLayout(ORDERING([["note", "Prepaid only", "text", null, { x: 5000, y: 40 }]]));
    expect(node(clear, "note")).toMatchObject({ x: 5000, y: 40 });
  });

  it("stand their lanes in the order asked for, and the rest as the document has them", () => {
    under(laneLayout(ORDERING()), "sales", "stock");
    under(laneLayout(ORDERING(), { order: ["stock"] }), "stock", "sales");
  });
});

describe("what the arrangers were given for it", () => {
  it("Directed flow has a method that only reads: every line forward but the one that closes a loop", () => {
    // Told to count crossings and length alone, a search is free to turn the
    // chart inside out; read as it is followed, only the way back runs back.
    const loop = doc(
      [["a", "Receive", "process"], ["b", "Check", "process"], ["c", "Valid?", "decision"], ["d", "Fix", "process"], ["e", "File", "process"]],
      [["a", "b"], ["b", "c"], ["c", "d", "no"], ["d", "b", "again"], ["c", "e", "yes"]],
    );
    const laid = directedLayout(loop, { method: "reading", direction: "right" });
    const x = (id: string) => centre(laid, id).x;
    for (const [from, to] of [["a", "b"], ["b", "c"], ["c", "d"], ["c", "e"]] as const) expect(x(from), `${from} → ${to}`).toBeLessThan(x(to));
    expect(x("d")).toBeGreaterThan(x("b"));
    // It is a method like the others: asking for it by the document's own settings does the same.
    const asked = directedLayout({ ...loop, settings: { directed: { method: "reading" }, layout: { direction: "right" } } });
    expect(asked.nodes.map((n) => [n.id, n.x, n.y])).toEqual(laid.nodes.map((n) => [n.id, n.x, n.y]));
  });

  it("a right-angle line keeps a side it was given, when the arrangement says its sides are its picture", () => {
    const at = (x: number, y: number) => ({ x, y });
    const two = doc(
      [["g", "", "exclusive", null, at(0, 60)], ["b", "Lower", "process", null, at(220, 200)]],
      [["g", "b"]],
      { meta: { routing: "orthogonal" } },
    );
    const hinted = { ...two, edges: [{ ...two.edges[0]!, start: { side: "bottom" as const, auto: true } }] };
    // Left to itself the router takes the way it likes; told to keep the side, it leaves by the one it was given.
    const kept = settleLines(hinted, { keepSides: true });
    expect(kept.edges[0]!.start?.side).toBe("bottom");
    expect(kept.edges[0]!.end?.side).toBe("left");
    // And a side nobody gave is still the router's to choose.
    const free = settleLines(two, { keepSides: true });
    expect(free.edges[0]!.start?.side).toBeDefined();
  });
});
