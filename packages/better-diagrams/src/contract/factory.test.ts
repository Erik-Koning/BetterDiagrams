/**
 * The software-factory primitives in the contract: gates, the run history,
 * the agent update path (on a document and on file text), badge templates,
 * stalled runs, links and approvals.
 */
import { describe, expect, it } from "vitest";
import { validateTemplate, type DiagramTemplate } from "./schema";
import { blockedTasks, workDone } from "./tasks";
import { gatedWork, validateGates } from "./gates";
import { stateAt, stateEvents, validateEvents } from "./events";
import { applyStatePatch, applyStatePatchToText } from "./state-patch";
import { badgeText, styleRuleMatches } from "./style-rules";
import { parseDuration, readCondition, holds } from "./conditions";
import { metricText } from "./metric";
import { titleWidthBound } from "./text";
import { polishLayout } from "./arrange";
import { GATE_BUBBLE_ROOM, hangAbove } from "./schema";

const task = (id: string, extra: Record<string, unknown> = {}) => ({ id, label: id, kind: "task", x: 0, y: 0, ...extra });
const doc = (nodes: unknown[], more: Record<string, unknown> = {}): DiagramTemplate =>
  validateTemplate({ version: 1, nodes, edges: [], settings: { nodeLabels: "truncate" }, ...more });
const at = (d: { nodes: ReadonlyArray<{ id?: unknown }> }, id: string) => d.nodes.find((n) => n.id === id) as Record<string, any>;
const NOW = Date.parse("2026-12-09T15:00:00Z");

describe("the clock in conditions", () => {
  it("reads durations, and compares date-times by the moment they name", () => {
    expect(parseDuration("15m")).toBe(9e5);
    expect(parseDuration("2h")).toBe(72e5);
    expect(parseDuration("soon")).toBeNull();
    const clock = { today: "2026-12-09", now: NOW };
    const quiet = readCondition({ field: "data.updatedAt", lt: "$now-30m" })!;
    expect(holds(quiet, () => "2026-12-09T14:00:00Z", clock)).toBe(true);
    expect(holds(quiet, () => "2026-12-09T14:45:00.000Z", clock)).toBe(false);
    // Written two ways, one moment.
    expect(holds(readCondition({ field: "x", equals: "2026-12-09T14:00:00Z" })!, () => "2026-12-09T14:00:00Z", clock)).toBe(true);
    expect(holds(readCondition({ field: "x", gte: "2026-12-09T14:00:00Z" })!, () => "2026-12-09T14:00:00.000Z", clock)).toBe(true);
  });
});

describe("gates", () => {
  it("are read leniently but never dropped in a way that unblocks", () => {
    expect(validateGates(["Security sign-off", { label: "Creds", until: { field: "data.creds", equals: true } }, { label: "Bad", until: "x == 1" }])).toEqual([
      { id: "security-sign-off", label: "Security sign-off" },
      { id: "creds", label: "Creds", until: { field: "data.creds", equals: true } },
      // An unreadable condition leaves a gate to tick by hand, not no gate.
      { id: "bad", label: "Bad" },
    ]);
  });

  it("block a task until met — by a tick or by their condition — and hold a milestone back", () => {
    const d = doc(
      [
        task("a", { done: true }),
        task("b", { gates: [{ id: "signoff", label: "Security sign-off" }, { id: "creds", label: "Creds", until: { field: "data.creds", equals: true } }] }),
        { id: "m", label: "Release", kind: "milestone", x: 0, y: 0, gates: ["Legal sign-off"] },
      ],
      { edges: [{ id: "am", source: "a", target: "m" }] },
    );
    expect(blockedTasks(d).get("b")).toEqual([]);
    expect(gatedWork(d).get("b")!.map((g) => g.id)).toEqual(["signoff", "creds"]);
    expect(workDone(d).get("m")).toBe(false);

    const met = validateTemplate({
      ...d,
      nodes: d.nodes.map((n) =>
        n.id === "b" ? { ...n, gates: n.gates!.map((g) => (g.id === "signoff" ? { ...g, met: true } : g)), data: { creds: true } } : n.id === "m" ? { ...n, gates: [{ ...n.gates![0]!, met: true }] } : n,
      ),
    });
    expect(blockedTasks(met).has("b")).toBe(false);
    expect(workDone(met).get("m")).toBe(true);
  });
});

describe("the run history", () => {
  it("keeps events with a date-time and a node the document has, oldest first, the newest 500", () => {
    const events = validateEvents(
      [
        { at: "2026-12-09T14:05:00Z", node: "a", set: { "data.status": "passed" } },
        { at: "2026-12-09T14:00:00Z", node: "a", set: { "data.status": "running" }, by: "agent:coder" },
        { at: "yesterday", node: "a", set: { stage: "x" } },
        { at: "2026-12-09T14:00:00Z", node: "gone", set: { stage: "x" } },
        { at: "2026-12-09T14:00:00Z", node: "a", set: { x: 4, "data.__proto__": 1 } },
      ],
      new Set(["a"]),
    );
    expect(events!.map((e) => e.set)).toEqual([{ "data.status": "running" }, { "data.status": "passed" }]);
    const many = Array.from({ length: 600 }, (_, i) => ({ at: new Date(NOW + i * 1000).toISOString(), node: "a", set: { "data.n": i } }));
    const kept = validateEvents(many, new Set(["a"]))!;
    expect(kept).toHaveLength(500);
    expect(kept[0]!.set["data.n"]).toBe(100);
  });

  it("names what a person's edit changed, and rebuilds any moment from it", () => {
    const before = doc([task("a", { data: { status: "queued" } })]);
    const after = validateTemplate({ ...before, nodes: [{ ...before.nodes[0]!, stage: "doing", data: { status: "running" } }], settings: { ...before.settings, taskStates: ["todo", "doing", "done"] } });
    const events = stateEvents(before, after, { at: "2026-12-09T14:00:00Z", by: "person:Ana" });
    expect(events).toEqual([{ at: "2026-12-09T14:00:00Z", node: "a", by: "person:Ana", set: { stage: "doing", "data.status": "running" }, was: { "data.status": "queued" } }]);
    const withHistory = { ...after, events };
    expect(at(stateAt(withHistory, "2026-12-09T13:59:00Z"), "a")).toMatchObject({ data: { status: "queued" } });
    expect(at(stateAt(withHistory, "2026-12-09T13:59:00Z"), "a").stage).toBeUndefined();
    expect(at(stateAt(withHistory, "2026-12-09T14:00:00Z"), "a")).toMatchObject({ stage: "doing", data: { status: "running" } });
  });

  it("isn't written by a layout edit", () => {
    const before = doc([task("a")]);
    const moved = { ...before, nodes: [{ ...before.nodes[0]!, x: 500 }] };
    expect(stateEvents(before, moved, { at: "2026-12-09T14:00:00Z" })).toEqual([]);
  });
});

describe("the agent update path", () => {
  const base = () =>
    doc(
      [
        task("api", { data: { status: "running", attempts: 1 }, gates: [{ id: "creds", label: "Creds" }, { id: "signoff", label: "Sign-off", setBy: "person" }] }),
        task("ui", { stage: "build" }),
        { id: "svc", label: "svc", kind: "service", x: 0, y: 0 },
      ],
      {
        settings: {
          nodeLabels: "truncate",
          taskStates: ["todo", "build", "review", "shipped"],
          dataFields: [{ key: "humanValidated", type: "approval" }, { key: "agentValidated", type: "checkbox" }],
        },
      },
    );

  it("sets state, counts attempts, ticks a gate, adds a link, stamps the heartbeat and writes history", () => {
    const r = applyStatePatch(
      base(),
      {
        by: "agent:coder",
        nodes: {
          api: {
            stage: "review",
            data: { status: "passed", agentValidated: true },
            increment: { attempts: 1 },
            gates: { creds: { met: true } },
            links: { add: [{ url: "https://github.com/acme/shop/pull/412", label: "PR #412" }] },
          },
        },
      },
      { now: NOW },
    );
    expect(r.applied).toEqual(["api"]);
    expect(r.refused).toEqual([]);
    const api = at(validateTemplate(r.doc), "api");
    expect(api.stage).toBe("review");
    expect(api.data).toEqual({ status: "passed", attempts: 2, agentValidated: true, updatedAt: "2026-12-09T15:00:00.000Z" });
    expect(api.gates[0]).toEqual({ id: "creds", label: "Creds", met: true });
    expect(api.links).toEqual([{ url: "https://github.com/acme/shop/pull/412", label: "PR #412" }]);
    expect(r.events).toHaveLength(1);
    expect(r.events[0]).toMatchObject({ node: "api", by: "agent:coder", was: { "data.status": "running", "data.attempts": 1 } });
    expect(validateTemplate(r.doc).events).toHaveLength(1);
  });

  it("refuses, node by node, what an update may not do", () => {
    const r = applyStatePatch(
      base(),
      {
        nodes: {
          api: { data: { humanValidated: { by: "me", at: "now" } } },
          ui: { expect: { stage: "review" }, stage: "shipped" },
          svc: { stage: "build" },
          nope: { data: { a: 1 } },
          x2: { x: 400 },
        },
      },
      { now: NOW },
    );
    expect(r.applied).toEqual([]);
    expect(Object.fromEntries(r.refused.map((x) => [x.node, x.reason]))).toMatchObject({
      api: expect.stringMatching(/set by a person/),
      ui: expect.stringMatching(/Expected stage to be "review", but it is "build"/),
      svc: expect.stringMatching(/only a task has a stage/),
      nope: expect.stringMatching(/no node/),
    });
    expect(applyStatePatch(base(), { nodes: { api: { gates: { signoff: { met: true } } } } }).refused[0]!.reason).toMatch(/ticked by a person/);
    expect(applyStatePatch(base(), { nodes: { api: { x: 1 } } }).refused[0]!.reason).toMatch(/isn't state/);
    expect(applyStatePatch(base(), { nodes: { ui: { stage: "deploying" } } }).refused[0]!.reason).toMatch(/isn't one of ui's states/);
    // A person applying it may.
    expect(applyStatePatch(base(), { nodes: { api: { gates: { signoff: { met: true } } } } }, { actor: "person" }).applied).toEqual(["api"]);
    expect(() => applyStatePatch(base(), { nodez: {} })).toThrow(/isn't part of a state patch/);
  });

  it("finishes a task through its last state, and a heartbeat changes nothing but the stamp", () => {
    const r = applyStatePatch(base(), { nodes: { ui: { stage: "shipped" } }, heartbeat: ["api"] }, { now: NOW });
    expect(at(r.doc, "ui")).toMatchObject({ done: true });
    expect(at(r.doc, "ui").stage).toBeUndefined();
    expect(at(r.doc, "api").data.updatedAt).toBe("2026-12-09T15:00:00.000Z");
    expect(r.events.map((e) => e.node)).toEqual(["ui"]);
  });

  it("rewrites only the patched node and the event log in the file's text", () => {
    const text = `{
  "version": 1,
  "nodes": [
    { "id": "api", "label": "API", "kind": "task", "x": 0, "y": 0, "data": { "status": "running" } },
    {
      "id": "ui",
      "label": "UI",
      "kind": "task",
      "x": 300,
      "y": 0
    }
  ],
  "edges": []
}
`;
    const r = applyStatePatchToText(text, { by: "agent:coder", nodes: { ui: { done: true } } }, { now: NOW });
    const before = text.split("\n");
    const after = r.doc.split("\n");
    // The untouched node's line is byte for byte the same; the touched one keeps its indentation.
    expect(after).toContain(before[3]);
    expect(after).toContain('      "done": true,');
    expect(JSON.parse(r.doc).events).toHaveLength(1);
    expect(r.doc.endsWith("}\n")).toBe(true);
    // The patched file is still a diagram that says what was set.
    expect(validateTemplate(JSON.parse(r.doc)).nodes.find((n) => n.id === "ui")!.done).toBe(true);
    expect(() => applyStatePatchToText("{ nope", {})).toThrow(/isn't valid JSON/);
  });
});

describe("badges that read a field, and stalled runs", () => {
  it("fills a badge from the element, and leaves it off when the value is missing", () => {
    const read = (p: string) => ({ "data.attempts": 3, "data.cost": 12.456 } as Record<string, unknown>)[p];
    expect(badgeText("Attempt {data.attempts}", read)).toBe("Attempt 3");
    expect(badgeText("${data.cost}", read)).toBe("$12.46");
    expect(badgeText("Attempt {data.missing}", read)).toBeNull();
    expect(badgeText("<b>{data.attempts}</b>", read)).toBe("<b>3</b>");
  });

  it("marks a running step stale after its window, and says how long it has been quiet", () => {
    const d = doc(
      [
        task("quiet", { data: { status: "running", updatedAt: "2026-12-09T14:20:00Z" } }),
        task("busy", { data: { status: "running", updatedAt: "2026-12-09T14:55:00Z" } }),
        task("queued", { data: { status: "queued", updatedAt: "2026-12-09T10:00:00Z" } }),
      ],
      {
        settings: {
          nodeLabels: "truncate",
          styleRules: [{ id: "stalled", when: { field: "$stale", equals: true }, style: { badge: "Stalled {$sinceUpdate}m", borderStyle: "dashed" } }],
        },
      },
    );
    const m = styleRuleMatches(d, { now: NOW });
    expect(m.nodes.get("quiet")?.badges[0]?.text).toBe("Stalled 40m");
    expect(m.nodes.has("busy")).toBe(false);
    expect(m.nodes.has("queued")).toBe(false);
    // A document's own window and active states.
    const strict = { ...d, settings: { ...d.settings!, heartbeat: { after: "2m", when: { field: "data.status", in: ["running", "queued"] } } } };
    const n = styleRuleMatches(validateTemplate(strict), { now: NOW });
    expect([...n.nodes.keys()].sort()).toEqual(["busy", "queued", "quiet"]);
  });
});

describe("links and approvals in the schema", () => {
  it("keeps safe links, each once, and drops a script", () => {
    const d = doc([{ id: "a", label: "A", kind: "service", x: 0, y: 0, links: ["https://a.test/1", { url: "javascript:alert(1)" }, { url: "https://a.test/1" }, { url: "/docs/spec.md", label: "Spec", kind: "doc" }] }]);
    expect(d.nodes[0]!.links).toEqual([{ url: "https://a.test/1" }, { url: "/docs/spec.md", label: "Spec", kind: "doc" }]);
  });

  it("knows an approval field, and a field only a person sets", () => {
    const d = doc([], { settings: { dataFields: [{ key: "humanValidated", type: "approval", setBy: "agent" }, { key: "budget", type: "number", setBy: "person" }] } });
    expect(d.settings!.dataFields).toEqual([{ key: "humanValidated", type: "approval" }, { key: "budget", type: "number", setBy: "person" }]);
  });
});

describe("metrics", () => {
  it("read as one line, the unit on the target too", () => {
    expect(metricText({ value: 12.4, unit: "$", target: 20 })).toEqual({ value: "$12.4", target: "$20" });
    expect(metricText({ value: 42, unit: "min", target: 60 })).toEqual({ value: "42 min", target: "60 min" });
    expect(metricText({ value: 78, unit: "%", target: 85 })).toEqual({ value: "78%", target: "85%" });
    expect(metricText({ value: 48200, unit: "tokens" })).toEqual({ value: "48.2k tokens" });
    expect(metricText({})).toBeNull();
  });

  it("grow until their value line fits, not just their name", () => {
    const doc = validateTemplate({
      version: 1,
      nodes: [{ id: "m", label: "Cost", kind: "metric", x: 0, y: 0, w: 120, h: 84, icon: "chart", data: { value: 12.4, unit: "$", target: 20 } }],
      edges: [],
    });
    const m = doc.nodes[0]!;
    const line = titleWidthBound("$12.4", 22) * 1.06 + 8 + titleWidthBound("target $20", 11);
    // Both modes' insets and the icon's room come off the box.
    expect(m.w - 2 * 14 - 48).toBeGreaterThanOrEqual(line);
    // A name alone that short would have kept the box as it was.
    expect(validateTemplate({ version: 1, nodes: [{ ...m, data: {}, w: 120 }], edges: [] }).nodes[0]!.w).toBe(120);
  });
});

describe("layouts keep room for a gate's bubble", () => {
  const gated = (y: number) =>
    validateTemplate({
      version: 1,
      nodes: [
        { id: "above", label: "Write the postmortem", kind: "task", x: 0, y: 0, w: 260, h: 96 },
        { id: "below", label: "Post status update", kind: "task", x: 0, y, w: 260, h: 96, gates: [{ id: "comms", label: "Comms lead approval" }] },
      ],
      edges: [],
    });
  const clear = (doc: DiagramTemplate) => {
    const a = doc.nodes.find((n) => n.id === "above")!;
    const b = doc.nodes.find((n) => n.id === "below")!;
    return b.y - GATE_BUBBLE_ROOM - (a.y + a.h);
  };

  it("counts only a gate that is open", () => {
    expect(hangAbove({ gates: [{ met: true }] })).toBe(0);
    expect(hangAbove({ gates: [{ met: true }, {}] })).toBe(GATE_BUBBLE_ROOM);
    expect(hangAbove({})).toBe(0);
  });

  it("polish pushes a box off the bubble under it", () => {
    // 20px apart: the bubble would sit on the card above.
    const doc = gated(116);
    expect(clear(doc)).toBeLessThan(0);
    expect(clear(polishLayout(doc))).toBeGreaterThan(0);
  });
});

describe("a task's progress", () => {
  const plan = { version: 1, nodes: [{ id: "a", label: "A", kind: "task", x: 0, y: 0 }, { id: "s", label: "S", kind: "service", x: 0, y: 0 }], edges: [] };
  const patch = (progress: unknown, id = "a") => applyStatePatch(plan as never, { by: "agent:x", nodes: { [id]: { progress } } } as never, { now: 0 });

  it("is state an agent reports, and joins the history", () => {
    const { doc, events, refused } = patch(62.4);
    expect(refused).toEqual([]);
    expect((doc as unknown as typeof plan).nodes[0]).toMatchObject({ progress: 62 });
    expect(events[0]).toMatchObject({ node: "a", set: { progress: 62 } });
  });

  it("goes with a stage every plan knows, whether or not it names states of its own", () => {
    const { doc, refused } = applyStatePatch(plan as never, { nodes: { a: { stage: "in-progress", progress: 35 } } } as never, { now: 0 });
    expect(refused).toEqual([]);
    expect((doc as unknown as typeof plan).nodes[0]).toMatchObject({ stage: "in-progress", progress: 35 });
    expect(applyStatePatch(plan as never, { nodes: { a: { stage: "nearly" } } } as never, { now: 0 }).refused[0]!.reason).toContain("isn't one of a's states");
  });

  it("is refused off the scale, and on a box that isn't a task", () => {
    expect(patch(140).refused[0]!.reason).toContain("a number from 0 to 100");
    expect(patch(40, "s").refused[0]!.reason).toContain("only a task");
  });
});
