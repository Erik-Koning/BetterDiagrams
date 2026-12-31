/**
 * flow-lint.ts — what a flow chart, a state machine and a BPMN process must
 * have, as checks: the question with one answer, the step nothing leads to,
 * the order of work that crosses from one organisation into another.
 *
 * They say nothing about a document that draws no process. One that is only
 * begun isn't told off for being unfinished either: a step nothing leads to is
 * a fault once the chart says where it starts, and one that ends nowhere once
 * it says where it ends.
 */
import type { LintIssue, LintRuleDef } from "./lint";
import { lintIgnored } from "./lint-ignore";
import { asRelation, boxOf, framesOf, nameOf, nodesById } from "./lint-parts";
import { CONTAINER_KINDS, LANE_KINDS, PROCESS_KINDS, type DiagramEdge, type DiagramNode, type DiagramTemplate } from "./schema";

const STARTS: ReadonlySet<string> = new Set(["start", "bpmn-start"]);
const ENDS: ReadonlySet<string> = new Set(["end", "bpmn-end", "bpmn-terminate"]);
/** What asks something, so that each way out has an answer. */
const QUESTIONS: ReadonlySet<string> = new Set(["decision", "exclusive", "inclusive", "bpmn-complex"]);
const GATEWAYS: ReadonlySet<string> = new Set(["exclusive", "parallel", "inclusive", "bpmn-complex", "bpmn-event-gateway"]);
/** Beside the flow, not in it: information, a remark. */
const BESIDE: ReadonlySet<string> = new Set(["document", "bpmn-data", "bpmn-store", "bpmn-annotation"]);
/** What is waited for: by an event-based gateway, or on a step's edge. */
const EVENTS: ReadonlySet<string> = new Set(["event", "bpmn-catch"]);

const PROCESS: ReadonlySet<string> = new Set(PROCESS_KINDS);
const isStep = (n: DiagramNode | undefined): n is DiagramNode => !!n && PROCESS.has(n.kind as string) && !BESIDE.has(n.kind as string);
/** The order of work: a plain line, or one BPMN says more about. */
const isFlow = (e: DiagramEdge) => (e.direction ?? "forward") !== "none" && (!e.relation || e.relation === "bpmn-conditional" || e.relation === "bpmn-default");
/** A state machine's history: back to where it was last, so nothing need lead on from it. */
const isHistory = (n: DiagramNode) => n.kind === "state" && /^H\*?$/.test(n.label.trim());
/** Any way work gets to a step: in order, by a message, or as what puts another right. */
const leads = (e: DiagramEdge) => isFlow(e) || e.relation === "bpmn-message" || e.relation === "bpmn-association";
const said = (e: DiagramEdge) => !!(e.label?.trim() || e.startLabel?.trim() || e.endLabel?.trim() || e.tech?.trim());
const isBpmn = (t: DiagramTemplate) => t.nodes.some((n) => (n.kind as string).startsWith("bpmn-")) || t.edges.some((e) => e.relation?.startsWith("bpmn-"));

interface Flow {
  byId: Map<string, DiagramNode>;
  /** The lines of the order of work out of, and into, each box. */
  out: Map<string, DiagramEdge[]>;
  into: Map<string, DiagramEdge[]>;
}

function flowOf(t: DiagramTemplate, counts: (e: DiagramEdge) => boolean = isFlow): Flow {
  const byId = nodesById(t);
  const out = new Map<string, DiagramEdge[]>();
  const into = new Map<string, DiagramEdge[]>();
  const add = (map: Map<string, DiagramEdge[]>, id: string, e: DiagramEdge) => map.set(id, [...(map.get(id) ?? []), e]);
  for (const e of t.edges) {
    if (!counts(e)) continue;
    const [from, to] = [e.sourcePart ?? e.source, e.targetPart ?? e.target];
    // A step that does itself again is still where it was.
    if (from === to) continue;
    add(out, from, e);
    add(into, to, e);
    if (e.direction === "both") {
      add(out, to, e);
      add(into, from, e);
    }
  }
  return { byId, out, into };
}

const drawsProcess = (t: DiagramTemplate) => t.nodes.some((n) => PROCESS.has(n.kind as string));

/** An event and the condition it is taken on, from what a transition says: "coin [paid] / unlock". */
function trigger(label: string): string {
  const [when] = label.split("/");
  return when!.trim().toLowerCase().replace(/\s+/g, " ");
}

export function flowLintRules(): Record<string, LintRuleDef> {
  /** Every process: the steps on one canvas, and in one pool where there are pools. */
  const processes = (t: DiagramTemplate, byId: ReadonlyMap<string, DiagramNode>) => {
    const poolOf = poolsOf(t, byId);
    const out = new Map<string, DiagramNode[]>();
    for (const n of t.nodes) {
      if (!isStep(n)) continue;
      const box = `${boxOf(n, byId)}\u0000${poolOf(n.id) ?? ""}`;
      out.set(box, [...(out.get(box) ?? []), n]);
    }
    return out;
  };
  const isStart = (n: DiagramNode, all: Flow) => STARTS.has(n.kind as string) || (n.kind === "terminator" && !all.into.has(n.id) && all.out.has(n.id));
  const isEnd = (n: DiagramNode, all: Flow) => ENDS.has(n.kind as string) || (n.kind === "terminator" && !all.out.has(n.id) && all.into.has(n.id));

  /** The pool a box is in: the group its lanes are in, the outer one of a lane in a lane, or, in BPMN, the outermost group. */
  const poolsOf = (t: DiagramTemplate, byId: ReadonlyMap<string, DiagramNode>) => {
    const laned = new Set(t.nodes.filter((n) => LANE_KINDS.includes(n.kind as string)).map((n) => n.parentId ?? ""));
    const bpmn = isBpmn(t);
    return (id: string): string | undefined => {
      const own = byId.get(id);
      const frames = [...(own && CONTAINER_KINDS.includes(own.kind as string) ? [id] : []), ...framesOf(id, byId)];
      const lane = frames.filter((f) => LANE_KINDS.includes(byId.get(f)?.kind as string)).at(-1);
      if (lane) return byId.get(lane)!.parentId ?? "";
      return frames.find((f) => laned.has(f)) ?? (bpmn ? frames.at(-1) : undefined);
    };
  };

  return {
    "flow-decision": {
      label: "Decision with an answer missing",
      description: "Flow charts and BPMN: a question has two answers or more, and each way out says which it is. BPMN's default flow is its own answer.",
      severity: "warning",
      check(t) {
        if (!t.nodes.some((n) => QUESTIONS.has(n.kind as string))) return [];
        const { out, into } = flowOf(t);
        return t.nodes.flatMap((n): LintIssue[] => {
          if (!QUESTIONS.has(n.kind as string) || lintIgnored(n, "flow-decision")) return [];
          const ways = out.get(n.id) ?? [];
          // One way out of a gateway is where paths meet; of a decision, only if several come in.
          if (ways.length === 1 && n.kind === "decision" && (into.get(n.id) ?? []).length < 2) return [{ message: `${nameOf(n)} has one way out: there is nothing to decide`, nodeIds: [n.id] }];
          if (ways.length < 2) return [];
          const mute = ways.filter((e) => e.relation !== "bpmn-default" && !said(e));
          if (!mute.length) return [];
          return [{ message: `${nameOf(n)} has ${ways.length} ways out, and ${mute.length === ways.length ? "none says" : mute.length === 1 ? "one doesn't say" : `${mute.length} don't say`} when it is taken`, nodeIds: [n.id], edgeIds: mute.map((e) => e.id) }];
        });
      },
    },

    "flow-unreached": {
      label: "Step nothing leads to",
      description: "Flow charts, state machines and BPMN: once a chart says where it starts, every step is on a way from there.",
      severity: "warning",
      check(t) {
        if (!drawsProcess(t)) return [];
        const all = flowOf(t, leads);
        const { byId, out, into } = all;
        const issues: LintIssue[] = [];
        for (const steps of processes(t, byId).values()) {
          const starts = steps.filter((n) => isStart(n, all));
          if (!starts.length) continue;
          // What waits on a step's edge begins when the step does; an event nothing leads to is one the process waits for.
          const riders = new Map<string, string[]>();
          for (const n of steps) if (n.attached) riders.set(n.attached.to, [...(riders.get(n.attached.to) ?? []), n.id]);
          const queue = steps.filter((n) => isStart(n, all) || (EVENTS.has(n.kind as string) && !n.attached && !into.has(n.id))).map((n) => n.id);
          const reached = new Set(queue);
          const reach = (id: string) => {
            if (reached.has(id)) return;
            reached.add(id);
            queue.push(id);
          };
          // Work that arrives from another process, or from a box that is no step, comes from somewhere.
          const here = new Set(steps.map((n) => n.id));
          for (const n of steps) if ((into.get(n.id) ?? []).some((e) => !here.has(e.sourcePart ?? e.source) || e.relation === "bpmn-message")) reach(n.id);
          for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
            for (const e of out.get(id) ?? []) reach(e.target === id || e.targetPart === id ? (e.sourcePart ?? e.source) : (e.targetPart ?? e.target));
            for (const rider of riders.get(id) ?? []) reach(rider);
          }
          const lost = steps.filter((n) => !reached.has(n.id) && (into.has(n.id) || out.has(n.id)));
          // Where each lost stretch begins; a circle with no way in is told of once.
          const heads = lost.filter((n) => !into.has(n.id));
          for (const n of heads.length ? heads : lost.slice(0, 1)) {
            if (lintIgnored(n, "flow-unreached")) continue;
            issues.push({ message: heads.length ? `Nothing leads to ${nameOf(n)}` : `${lost.map(nameOf).slice(0, 4).join(", ")} lead only to each other: nothing gets there from the start`, nodeIds: heads.length ? [n.id] : lost.map((l) => l.id) });
          }
        }
        return issues;
      },
    },

    "flow-dead-end": {
      label: "Step that ends nowhere",
      description: "Flow charts, state machines and BPMN: once a chart says where it ends, every way through it gets to an end.",
      severity: "warning",
      check(t) {
        if (!drawsProcess(t)) return [];
        const all = flowOf(t);
        const { byId, out, into } = all;
        return [...processes(t, byId).values()].flatMap((steps) => {
          if (!steps.some((n) => isEnd(n, all))) return [];
          return steps
            .filter((n) => into.has(n.id) && !out.has(n.id) && !isEnd(n, all) && n.icon !== "link" && !isHistory(n) && !lintIgnored(n, "flow-dead-end"))
            .map((n) => ({ message: n.kind === "state" ? `There is no way out of ${nameOf(n)}, and it isn't an end` : `${nameOf(n)} leads nowhere: not on, and not to an end`, nodeIds: [n.id] }));
        });
      },
    },

    "state-ambiguous": {
      label: "Two ways out on one event",
      description: "State machines: an event takes a state to one other. Two transitions on the same event need a condition each: \"timeout [first time]\".",
      severity: "warning",
      check(t) {
        if (!t.nodes.some((n) => n.kind === "state")) return [];
        const byId = nodesById(t);
        const ways = new Map<string, DiagramEdge[]>();
        for (const e of t.edges) if (isFlow(e) && byId.get(e.source)?.kind === "state") ways.set(e.source, [...(ways.get(e.source) ?? []), e]);
        return [...ways].flatMap(([id, list]) => {
          const state = byId.get(id)!;
          if (lintIgnored(state, "state-ambiguous")) return [];
          const on = new Map<string, DiagramEdge[]>();
          for (const e of list) on.set(trigger(e.label ?? ""), [...(on.get(trigger(e.label ?? "")) ?? []), e]);
          return [...on].flatMap(([event, same]) => {
            const targets = new Set(same.map((e) => e.target));
            if (targets.size < 2) return [];
            return [{ message: event ? `${nameOf(state)} goes ${targets.size} ways on "${same[0]!.label.split("/")[0]!.trim()}"` : `${nameOf(state)} has ${targets.size} transitions that don't say what sets them off`, nodeIds: [id], edgeIds: same.map((e) => e.id) }];
          });
        });
      },
    },

    "bpmn-ends": {
      label: "Work before the start, or after the end",
      description: "BPMN and state machines: nothing goes into a start, and nothing comes out of an end.",
      severity: "warning",
      check(t) {
        if (!t.nodes.some((n) => STARTS.has(n.kind as string) || ENDS.has(n.kind as string))) return [];
        const byId = nodesById(t);
        const poolOf = isBpmn(t) ? poolsOf(t, byId) : () => undefined;
        return t.edges.flatMap((e) => {
          if (!isFlow(e)) return [];
          const [from, to] = [byId.get(e.source), byId.get(e.target)];
          // From another pool it is a message drawn wrong, which `bpmn-pools` says, and puts right.
          if (!from || !to || poolOf(from.id) !== poolOf(to.id) || lintIgnored(from, "bpmn-ends") || lintIgnored(to, "bpmn-ends")) return [];
          if (ENDS.has(from.kind as string)) return [{ message: `${nameOf(from)} is an end, and goes on to ${nameOf(to)}`, nodeIds: [from.id, to.id], edgeIds: [e.id] }];
          if (STARTS.has(to.kind as string)) return [{ message: `${nameOf(to)} is a start, and ${nameOf(from)} goes back into it`, nodeIds: [from.id, to.id], edgeIds: [e.id] }];
          return [];
        });
      },
    },

    "bpmn-pools": {
      label: "Flow in the wrong place",
      description: "BPMN: the order of work stays inside one pool, and what passes between two is a message. Neither does the other's work.",
      severity: "warning",
      check(t) {
        if (!isBpmn(t)) return [];
        const byId = nodesById(t);
        const poolOf = poolsOf(t, byId);
        return t.edges.flatMap((e): LintIssue[] => {
          const message = e.relation === "bpmn-message";
          if (!message && !isFlow(e)) return [];
          const [from, to] = [byId.get(e.source), byId.get(e.target)];
          if (!from || !to || lintIgnored(from, "bpmn-pools") || lintIgnored(to, "bpmn-pools")) return [];
          const [a, b] = [poolOf(from.id), poolOf(to.id)];
          if (a === undefined || b === undefined) return [];
          const at = { nodeIds: [from.id, to.id], edgeIds: [e.id] };
          if (message && a === b) return [{ message: `${nameOf(from)} → ${nameOf(to)} is a message, and both are in ${a ? nameOf(byId.get(a)!) : "one pool"}`, ...at, fix: asRelation(e, "", "Make it part of the order of work") }];
          if (!message && a !== b) return [{ message: `${nameOf(from)} → ${nameOf(to)} is the order of work, and goes from ${a ? nameOf(byId.get(a)!) : "one pool"} to ${b ? nameOf(byId.get(b)!) : "another"}`, ...at, fix: asRelation(e, "bpmn-message", "Make it a message") }];
          return [];
        });
      },
    },

    "lane-missing": {
      label: "Step in no lane",
      description: "Swimlanes: in a pool with lanes, every step is somebody's.",
      severity: "warning",
      check(t) {
        const pools = new Set(t.nodes.filter((n) => LANE_KINDS.includes(n.kind as string) && n.parentId).map((n) => n.parentId!));
        if (!pools.size) return [];
        const byId = nodesById(t);
        return t.nodes
          .filter((n) => n.parentId && pools.has(n.parentId) && isStep(n) && !n.attached && !lintIgnored(n, "lane-missing"))
          .map((n) => ({ message: `${nameOf(n)} is in ${nameOf(byId.get(n.parentId!)!)} and in none of its lanes`, nodeIds: [n.id] }));
      },
    },

    "bpmn-gateway": {
      label: "Gateway with nothing to do",
      description: "BPMN: a gateway parts the work into several paths, or brings several together. One that waits for an event goes only to events.",
      severity: "warning",
      check(t) {
        if (!t.nodes.some((n) => GATEWAYS.has(n.kind as string))) return [];
        const { byId, out, into } = flowOf(t);
        return t.nodes.flatMap((n): LintIssue[] => {
          if (!GATEWAYS.has(n.kind as string) || lintIgnored(n, "bpmn-gateway")) return [];
          const [ins, outs] = [into.get(n.id) ?? [], out.get(n.id) ?? []];
          if (ins.length + outs.length === 0) return [];
          if (ins.length < 2 && outs.length < 2) return [{ message: `${nameOf(n)} neither parts the work nor brings it together`, nodeIds: [n.id] }];
          if (n.kind !== "bpmn-event-gateway") return [];
          // A task that receives a message waits for one, as an event does.
          const wrong = outs.map((e) => byId.get(e.target)!).filter((to) => !EVENTS.has(to.kind as string) && to.icon !== "mail");
          return wrong.length ? [{ message: `${nameOf(n)} waits for whichever event comes first, and goes to ${wrong.map(nameOf).join(" and ")}, not an event`, nodeIds: [n.id, ...wrong.map((w) => w.id)] }] : [];
        });
      },
    },

    "bpmn-boundary": {
      label: "Event on an edge that catches nothing",
      description: "BPMN: an event on a step's edge says what happens when it comes up, so work goes out of it, and none goes in.",
      severity: "warning",
      check(t) {
        const events = t.nodes.filter((n) => n.attached && EVENTS.has(n.kind as string) && !lintIgnored(n, "bpmn-boundary"));
        if (!events.length) return [];
        const { byId, out, into } = flowOf(t, leads);
        return events.flatMap((n) => {
          const host = byId.get(n.attached!.to);
          const on = host ? ` on ${nameOf(host)}` : "";
          if (!out.has(n.id)) return [{ message: `${nameOf(n)}${on} leads nowhere: it doesn't say what happens then`, nodeIds: [n.id] }];
          const wrong = (into.get(n.id) ?? []).filter(isFlow);
          return wrong.length ? [{ message: `Work goes into ${nameOf(n)}${on}: an event on an edge happens by itself`, nodeIds: [n.id], edgeIds: wrong.map((e) => e.id) }] : [];
        });
      },
    },
  };
}
