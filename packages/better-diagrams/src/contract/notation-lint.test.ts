import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { archimateAllows } from "./archimate-lint";
import { flowLintRules } from "./flow-lint";
import { BUILTIN_LINT_RULES, lintTemplate, type LintFinding } from "./lint";
import { applyLintFix, applyLintFixes } from "./lint-fix";
import { validateTemplate, type DiagramTemplate } from "./schema";
import { validateSequence } from "./sequence";
import { SEQUENCE_LINT_RULES, applySequenceFix, applySequenceFixes, ignoreSequenceFinding, lintSequence } from "./sequence-lint";

type Box = Record<string, unknown> & { id: string };
/** "a -> b: words" a line; { relation } and the rest as a third. */
type Line = string | [string, Record<string, unknown>];

function doc(boxes: Box[], lines: Line[] = [], more: Record<string, unknown> = {}): DiagramTemplate {
  return validateTemplate({
    version: 1,
    ...more,
    nodes: boxes.map((b, i) => ({ label: b.id, x: (i % 5) * 260, y: Math.floor(i / 5) * 200, w: 160, h: 80, ...b })),
    edges: lines.map((line, i) => {
      const [text, extra] = typeof line === "string" ? [line, {}] : line;
      const [, source, target, label] = /^(\S+) -> ([^:\s]+)(?::\s*(.*))?$/.exec(text)!;
      return { id: `e${i + 1}`, source, target, label: label ?? "", ...extra };
    }),
  });
}
const steps = (words: string, kind = "process"): Box[] => words.split(" ").map((id) => ({ id, kind }));
const only = (t: DiagramTemplate, rule: string): LintFinding[] => lintTemplate(t).filter((f) => f.rule === rule);

interface Broken {
  what: string;
  rule: string;
  broken: DiagramTemplate;
  /** The boxes and the lines it is about, and a word of what it says. */
  about: string[];
  says: RegExp;
  fix?: string;
  /** The same drawn as it should be. */
  right?: DiagramTemplate;
}

const flow = (lines: Line[], boxes: Box[] = []) => doc([{ id: "go", kind: "start" }, ...boxes, ...steps("a b c").filter((s) => !boxes.some((b) => b.id === s.id)), { id: "stop", kind: "end" }], lines);
const pools = (boxes: Box[], lines: Line[]) =>
  doc(
    [
      { id: "shop", kind: "group", w: 900, h: 300, x: 0, y: 0 },
      { id: "bank", kind: "group", w: 900, h: 300, x: 0, y: 400 },
      ...boxes.map((b, i) => ({ x: 40 + (i % 4) * 200, y: 80, w: 140, h: 70, ...b })),
    ],
    lines,
  );
const classes = (boxes: Record<string, string>, lines: Line[]) => doc(Object.entries(boxes).map(([id, kind]) => ({ id, kind })), lines);
const plan = (boxes: Box[], lines: Line[]) => doc(boxes.map((b) => ({ kind: "task", ...b })), lines);

const CASES: Broken[] = [
  { what: "a question with one unnamed answer", rule: "flow-decision", broken: flow(["go -> a", "a -> b: yes", "a -> c", "b -> stop", "c -> stop"], [{ id: "a", kind: "decision" }]), about: ["a", "e3"], says: /2 ways out, and one doesn't say/, right: flow(["go -> a", "a -> b: yes", "a -> c: no", "b -> stop", "c -> stop"], [{ id: "a", kind: "decision" }]) },
  { what: "a question with one way out", rule: "flow-decision", broken: flow(["go -> a", "a -> b: yes", "b -> c", "c -> stop"], [{ id: "a", kind: "decision" }]), about: ["a"], says: /nothing to decide/ },
  { what: "a step nothing leads to", rule: "flow-unreached", broken: flow(["go -> a", "a -> stop", "b -> stop", "c -> b"]), about: ["c"], says: /Nothing leads to "c"/, right: flow(["go -> a", "a -> c", "c -> b", "b -> stop"]) },
  { what: "steps that lead only to each other", rule: "flow-unreached", broken: flow(["go -> a", "a -> stop", "b -> c", "c -> b"]), about: ["b", "c"], says: /only to each other/ },
  { what: "a step that leads nowhere", rule: "flow-dead-end", broken: flow(["go -> a", "a -> b", "a -> c", "c -> stop"]), about: ["b"], says: /leads nowhere/ },
  { what: "a state with no way out", rule: "flow-dead-end", broken: doc([{ id: "go", kind: "start" }, ...steps("a b", "state"), { id: "stop", kind: "end" }], ["go -> a", "a -> b: fail", "a -> stop: done"]), about: ["b"], says: /no way out of "b"/, right: doc([{ id: "go", kind: "start" }, { id: "a", kind: "state" }, { id: "h", kind: "state", label: "H" }, { id: "stop", kind: "end" }], ["go -> a", "a -> h: resume", "a -> stop: done"]) },
  { what: "a state that goes two ways on one event", rule: "state-ambiguous", broken: doc(steps("a b c", "state"), ["a -> b: Timeout / retry", "a -> c: timeout"]), about: ["a", "e1", "e2"], says: /2 ways on "Timeout"/, right: doc(steps("a b c", "state"), ["a -> b: timeout [first time]", "a -> c: timeout [again]"]) },
  { what: "work after an end", rule: "bpmn-ends", broken: flow(["go -> a", "a -> stop", "stop -> b", "b -> c", "c -> stop"]), about: ["stop", "b", "e3"], says: /is an end, and goes on/ },
  { what: "work back into a start", rule: "bpmn-ends", broken: flow(["go -> a", "a -> go", "a -> stop"]), about: ["a", "go", "e2"], says: /is a start/ },
  {
    what: "the order of work from one pool into another",
    rule: "bpmn-pools",
    broken: pools([{ id: "s", kind: "bpmn-start", parentId: "shop" }, { id: "a", kind: "process", parentId: "shop" }, { id: "b", kind: "process", parentId: "bank" }], ["s -> a", "a -> b"]),
    about: ["a", "b", "e2"],
    says: /order of work, and goes from "shop" to "bank"/,
    fix: "Make it a message",
  },
  {
    what: "a message inside one pool",
    rule: "bpmn-pools",
    broken: pools([{ id: "s", kind: "bpmn-start", parentId: "shop" }, { id: "a", kind: "process", parentId: "shop" }], [["s -> a", { relation: "bpmn-message" }]]),
    about: ["s", "a", "e1"],
    says: /is a message, and both are in "shop"/,
    fix: "Make it part of the order of work",
  },
  {
    what: "a step in no lane",
    rule: "lane-missing",
    broken: doc([{ id: "pool", kind: "group", w: 900, h: 600, x: 0, y: 0 }, { id: "l1", kind: "lane", parentId: "pool", x: 0, y: 40, w: 900, h: 200 }, { id: "a", kind: "process", parentId: "l1" }, { id: "b", kind: "process", parentId: "pool", x: 40, y: 400 }], ["a -> b"]),
    about: ["b"],
    says: /none of its lanes/,
  },
  { what: "a gateway with one way in and one out", rule: "bpmn-gateway", broken: flow(["go -> a", "a -> b", "b -> stop"], [{ id: "a", kind: "parallel" }]), about: ["a"], says: /neither parts the work/ },
  { what: "a gateway that waits for a step", rule: "bpmn-gateway", broken: flow(["go -> a", "a -> b", "a -> c", "b -> stop", "c -> stop"], [{ id: "a", kind: "bpmn-event-gateway" }, { id: "b", kind: "bpmn-catch" }]), about: ["a", "c"], says: /goes to "c", not an event/ },
  { what: "an event on an edge with nothing after it", rule: "bpmn-boundary", broken: flow(["go -> a", "a -> stop"], [{ id: "late", kind: "bpmn-catch", attached: { to: "a" } }]), about: ["late"], says: /leads nowhere: it doesn't say what happens/ },
  { what: "work into an event on an edge", rule: "bpmn-boundary", broken: flow(["go -> a", "a -> b", "b -> late", "late -> c", "c -> stop"], [{ id: "late", kind: "bpmn-catch", attached: { to: "a" } }]), about: ["late", "e3"], says: /happens by itself/ },
  {
    what: "an object that does something",
    rule: "archimate-relation",
    broken: classes({ order: "archimate-business-object", handle: "archimate-business-process" }, [["order -> handle", { relation: "archimate-access" }]]),
    about: ["order", "handle", "e1"],
    says: /no access from a business object to a business process, only the other way round/,
    fix: "Turn it round",
  },
  { what: "a goal that realizes a service", rule: "archimate-relation", broken: classes({ goal: "archimate-goal", svc: "archimate-business-service" }, [["goal -> svc", { relation: "archimate-triggering" }]]), about: ["goal", "svc", "e1"], says: /it has association/ },
  { what: "a kind of itself", rule: "uml-circle", broken: classes({ a: "uml-class", b: "uml-class", c: "uml-class" }, [["a -> b", { relation: "uml-generalization" }], ["b -> c", { relation: "uml-generalization" }], ["c -> a", { relation: "uml-generalization" }]]), about: ["a", "b", "c", "e1", "e2", "e3"], says: /is a kind of/ },
  { what: "a count that ends before it starts", rule: "uml-count", broken: classes({ a: "uml-class", b: "uml-class" }, [["a -> b", { relation: "uml-association", endLabel: "5..2" }]]), about: ["a", "b", "e1"], says: /"5\.\.2" ends before it starts/, fix: "Make it 2..5" },
  { what: "a count that starts at many", rule: "uml-count", broken: classes({ a: "uml-class", b: "uml-class" }, [["a -> b", { startLabel: "*..1" }]]), about: ["a", "b", "e1"], says: /starts at many/, fix: "Make it 1..*" },
  { what: "a count of none", rule: "uml-count", broken: classes({ a: "uml-class", b: "uml-class" }, [["a -> b", { startLabel: "0..0" }]]), about: ["a", "b", "e1"], says: /none at all/ },
  { what: "a class that extends an interface", rule: "uml-interface", broken: classes({ a: "uml-class", i: "uml-interface" }, [["a -> i", { relation: "uml-generalization" }]]), about: ["a", "i", "e1"], says: /a class realizes one/, fix: "Make it a realization" },
  { what: "an interface that realizes one", rule: "uml-interface", broken: classes({ i: "uml-interface", j: "uml-interface" }, [["i -> j", { relation: "uml-realization" }]]), about: ["i", "j", "e1"], says: /one interface extends another/, fix: "Make it a generalization" },
  { what: "an interface that extends a class", rule: "uml-interface", broken: classes({ i: "uml-interface", a: "uml-class" }, [["i -> a", { relation: "uml-generalization" }]]), about: ["i", "a", "e1"], says: /it is the class that realizes/, fix: "Turn it round, as a realization" },
  { what: "a requirement nothing answers", rule: "sysml-open", broken: classes({ r1: "sysml-requirement", r2: "sysml-requirement", b: "sysml-block" }, [["b -> r1", { relation: "sysml-satisfy" }]]), about: ["r2"], says: /Nothing satisfies or verifies "r2"/ },
  { what: "two requirements with one id", rule: "same-id", broken: doc([{ id: "a", kind: "sysml-requirement", label: "R1 Stops in time" }, { id: "b", kind: "sysml-requirement", label: "R1 Is quiet" }]), about: ["a", "b"], says: /both go by R1/ },
  {
    what: "a flow the inside doesn't take",
    rule: "dfd-levels",
    broken: doc(
      [{ id: "who", kind: "dfd-external" }, { id: "p", kind: "dfd-process" }, { id: "in1", kind: "dfd-process", parentId: "p" }, { id: "in2", kind: "dfd-process", parentId: "p" }],
      [["who -> p: order", { targetPart: "in1" }], "who -> p: payment", "in1 -> in2: checked order"],
    ),
    about: ["p", "e2"],
    says: /Inside "p", nothing takes "payment"/,
  },
  { what: "a topic on no branch", rule: "map-loose", broken: doc([{ id: "m", kind: "mind-topic" }, ...steps("a b", "mind-topic")], [["m -> a", { relation: "mind-branch" }]]), about: ["b"], says: /on no branch/ },
  {
    what: "work planned before it can start",
    rule: "task-starts-early",
    broken: plan([{ id: "a", startDate: "2027-03-01", date: "2027-03-10" }, { id: "b", startDate: "2027-03-05", date: "2027-03-12" }], ["a -> b"]),
    about: ["b"],
    says: /starts 2027-03-05, before what it waits on allows: 2027-03-11/,
    fix: "Move it along",
  },
  { what: "a task done and not ticked", rule: "task-progress", broken: plan([{ id: "a", progress: 100 }], []), about: ["a"], says: /100% done and isn't ticked/, fix: "Tick it" },
  { what: "work under way too soon", rule: "task-progress", broken: plan([{ id: "a" }, { id: "b", progress: 40 }], ["a -> b"]), about: ["b", "a"], says: /still waits on "a"/ },
];

describe("checks that know the notation", () => {
  for (const { what, rule, broken, about, says, fix, right } of CASES) {
    it(`${rule}: ${what}`, () => {
      const found = only(broken, rule);
      expect(found.map((f) => f.message)).toHaveLength(1);
      const [finding] = found;
      expect(finding!.severity).not.toBe("error");
      expect(finding!.message).toMatch(says);
      expect([...(finding!.nodeIds ?? []), ...(finding!.edgeIds ?? [])]).toEqual(about);
      expect(finding!.fix?.label).toBe(fix);
      if (finding!.fix) {
        const fixed = applyLintFix(broken, finding!.fix);
        expect(only(fixed, rule)).toEqual([]);
        // What a fix writes is what the editor reads back.
        expect(validateTemplate(fixed)).toEqual(fixed);
      }
      if (right) expect(lintTemplate(right).filter((f) => f.rule in flowLintRules())).toEqual([]);
      // Switched off as every other check is: a tag on a box it names.
      const quiet = { ...broken, nodes: broken.nodes.map((n) => (about.includes(n.id) ? { ...n, tags: [`lint-ignore:${rule}`] } : n)) };
      expect(only(quiet, rule)).toEqual([]);
    });
  }

  it("has a broken document for every rule it is about", () => {
    const own = ["uml-circle", "uml-count", "uml-interface", "sysml-open", "same-id", "dfd-levels", "map-loose", "archimate-relation", "task-starts-early", "task-progress", ...Object.keys(flowLintRules())];
    for (const rule of own) expect(BUILTIN_LINT_RULES[rule], rule).toBeDefined();
    expect(new Set(CASES.map((c) => c.rule))).toEqual(new Set(own));
  });

  it("is written up in the README, every rule", () => {
    const readme = readFileSync(resolve(process.cwd(), "../../README.md"), "utf8");
    for (const rule of [...CASES.map((c) => c.rule).filter((r) => !r.startsWith("task-")), ...Object.keys(SEQUENCE_LINT_RULES)]) expect(readme, rule).toContain(`| \`${rule}\` |`);
  });

  it("finds nothing amiss in the examples that ship", () => {
    const rules = new Set(CASES.map((c) => c.rule));
    const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : name.endsWith(".json") ? [join(dir, name)] : []));
    const found: string[] = [];
    let sequences = 0;
    for (const file of files(resolve(process.cwd(), "../../templates"))) {
      const raw = JSON.parse(readFileSync(file, "utf8"));
      if (Array.isArray(raw.participants)) {
        sequences++;
        found.push(...lintSequence(validateSequence(raw)).map((f) => `${file}: ${f.rule}: ${f.message}`));
      } else if (Array.isArray(raw.nodes)) {
        found.push(...lintTemplate(validateTemplate(raw)).filter((f) => rules.has(f.rule) && !(f.rule === "task-starts-early" && file.endsWith("opening-night.json"))).map((f) => `${file}: ${f.rule}: ${f.message}`));
      }
    }
    expect(sequences).toBeGreaterThan(0);
    expect(found).toEqual([]);
  });

  it("says nothing of a flow only begun, or of a diagram that is no flow", () => {
    expect(lintTemplate(doc(steps("a b c"), ["a -> b", "c -> b"])).filter((f) => f.rule.startsWith("flow-"))).toEqual([]);
    expect(lintTemplate(doc([{ id: "s", kind: "service" }, { id: "d", kind: "database" }], ["s -> d"]))).toEqual([]);
  });

  it("takes each pool for a process of its own, and a message for a way in", () => {
    const t = pools(
      [
        { id: "s", kind: "bpmn-start", parentId: "shop" },
        { id: "a", kind: "process", parentId: "shop" },
        { id: "x", kind: "bpmn-end", parentId: "shop" },
        { id: "b", kind: "process", parentId: "bank" },
        { id: "y", kind: "process", parentId: "bank" },
      ],
      ["s -> a", "a -> x", ["a -> b", { relation: "bpmn-message" }], "b -> y"],
    );
    expect(lintTemplate(t).filter((f) => f.rule in flowLintRules())).toEqual([]);
  });

  it("takes a lane in a lane for its pool's: work between two of them is the order of work", () => {
    const laned = (lines: Line[]) =>
      pools(
        [
          { id: "sales", kind: "lane", parentId: "shop" },
          { id: "rep", kind: "lane", parentId: "sales" },
          { id: "boss", kind: "lane", parentId: "sales" },
          { id: "stock", kind: "lane", parentId: "shop" },
          { id: "s", kind: "bpmn-start", parentId: "rep" },
          { id: "a", kind: "process", parentId: "boss" },
          { id: "b", kind: "process", parentId: "stock" },
          { id: "x", kind: "bpmn-end", parentId: "stock" },
        ],
        lines,
      );
    const said = (t: DiagramTemplate) => lintTemplate(t).filter((f) => f.rule === "bpmn-pools");
    expect(said(laned(["s -> a", "a -> b", "b -> x"]))).toEqual([]);
    expect(said(laned(["s -> a", ["a -> b", { relation: "bpmn-message" }], "b -> x"]))[0]!.message).toMatch(/is a message, and both are in "shop"/);
  });

  it("knows what the ArchiMate table allows either way, and what it doesn't", () => {
    const allows = (relation: string, from: string, to: string) => archimateAllows(`archimate-${relation}`, `archimate-${from}`, `archimate-${to}`);
    expect(allows("serving", "application-service", "business-process")).toBe(true);
    expect(allows("realization", "artifact", "application-component")).toBe(true);
    expect(allows("assignment", "business-role", "business-process")).toBe(true);
    expect(allows("access", "business-process", "business-object")).toBe(true);
    expect(allows("association", "goal", "node")).toBe(true);
    expect(allows("assignment", "business-process", "business-role")).toBe(false);
    expect(allows("composition", "business-role", "business-object")).toBe(false);
    expect(allows("influence", "goal", "node")).toBe(false);
    // What it offers instead is what the standard is known to have, not all that passes.
    const wrong = classes({ ship: "archimate-business-process", clerk: "archimate-business-role" }, [["ship -> clerk", { relation: "archimate-assignment" }]]);
    expect(only(wrong, "archimate-relation")[0]!.message).toMatch(/From one to the other it has serving, triggering, flow, association$/);
  });

  it("makes every fix at once, and leaves the rest", () => {
    const t = classes({ a: "uml-class", b: "uml-class", i: "uml-interface" }, [["a -> i", { relation: "uml-generalization" }], ["a -> b", { endLabel: "5..2" }], ["b -> a", { startLabel: "0..0" }]]);
    const { doc: fixed, made } = applyLintFixes(t, (d) => lintTemplate(d));
    expect(made.map((f) => f.rule).sort()).toEqual(["uml-count", "uml-interface"]);
    expect(fixed.edges.map((e) => [e.relation, e.endLabel])).toEqual([["uml-realization", undefined], [undefined, "2..5"], [undefined, undefined]]);
    expect(lintTemplate(fixed).map((f) => f.rule)).toEqual(["uml-count"]);
    expect(applyLintFixes(fixed, (d) => lintTemplate(d))).toEqual({ doc: fixed, made: [] });
  });

  it("leaves the document be when what a fix was about is gone", () => {
    const { broken } = CASES.find((c) => c.fix === "Make it 2..5")!;
    const [finding] = only(broken, "uml-count");
    const gone = { ...broken, edges: [] };
    expect(applyLintFix(gone, finding!.fix!)).toBe(gone);
  });
});

const talk = (messages: string[], more: Record<string, unknown> = {}) =>
  validateSequence({
    version: 1,
    participants: [
      { id: "ann", label: "Ann", kind: "actor" },
      { id: "web", label: "Web" },
      { id: "api", label: "API" },
      { id: "q", label: "Jobs", kind: "queue" },
    ],
    messages: messages.map((line, i) => {
      const [, from, arrow, to, label] = /^(\w+) (->|=>|<-|~>) (\w+)(?:: (.*))?$/.exec(line)!;
      return { id: `m${i + 1}`, from, to, label: label ?? `m${i + 1}`, style: arrow === "->" ? "sync" : arrow === "~>" ? "async" : "reply" };
    }),
    ...more,
  });

describe("checks for a sequence", () => {
  const all = ["ann -> web", "web -> api", "api => web", "web => ann", "web ~> q"];

  it("finds nothing amiss in one that is whole", () => {
    expect(lintSequence(talk(all))).toEqual([]);
  });

  it("points at the call nobody answers, where the others are answered", () => {
    const t = talk(["web -> api: ask", "api => web", "web -> api: ask again", "ann -> web", "web => ann", "web ~> q"]);
    expect(lintSequence(t).map((f) => [f.rule, f.edgeIds, f.message])).toEqual([["seq-unanswered", ["m3"], 'Nothing answers "ask again" (Web → API): add the reply, or make it asynchronous']]);
    // Nested calls are answered innermost first.
    expect(lintSequence(talk(["web -> api", "web -> api", "api => web", "api => web", "ann -> web", "web => ann", "web ~> q"]))).toEqual([]);
    // One that draws no answers at all is a style of drawing, not a mistake.
    expect(lintSequence(talk(["ann -> web", "web -> api", "web ~> q"]))).toEqual([]);
  });

  it("points at the reply to nothing", () => {
    expect(lintSequence(talk(["ann -> web", "api => web", "web ~> q", "web => ann"])).map((f) => [f.rule, f.edgeIds])).toEqual([["seq-reply", ["m2"]]]);
  });

  it("ends a bar at the last its participant does", () => {
    const t = talk(all, { activations: [{ id: "a1", participant: "api", from: "m2" }, { id: "a2", participant: "web", from: "m1" }] });
    const [finding, ...rest] = lintSequence(t);
    expect(rest).toEqual([]);
    expect([finding!.rule, finding!.nodeIds, finding!.edgeIds, finding!.fix!.label]).toEqual(["seq-bar", ["api"], ["m3"], "End its bar there"]);
    const fixed = applySequenceFix(t, finding!.fix!);
    expect(fixed.activations!.find((a) => a.id === "a1")!.to).toBe("m3");
    expect(lintSequence(fixed)).toEqual([]);
    expect(validateSequence(fixed)).toEqual(fixed);
  });

  it("tells frames that cut through each other from one inside another", () => {
    const frames = (a: [string, string], b: [string, string]) => talk(all, { fragments: [{ id: "f1", kind: "loop", label: "each", from: a[0], to: a[1] }, { id: "f2", kind: "opt", label: "", from: b[0], to: b[1] }] });
    expect(lintSequence(frames(["m1", "m3"], ["m2", "m4"])).map((f) => [f.rule, f.message, f.edgeIds])).toEqual([["seq-frames", 'The opt begins inside the loop "each" and ends after it', ["m2", "m3"]]]);
    expect(lintSequence(frames(["m1", "m4"], ["m2", "m3"]))).toEqual([]);
    expect(lintSequence(frames(["m1", "m2"], ["m3", "m4"]))).toEqual([]);
    expect(lintSequence(frames(["m1", "m4"], ["m3", "m4"]))).toEqual([]);
  });

  it("makes a choice with one branch an opt", () => {
    const t = talk(all, { fragments: [{ id: "f1", kind: "alt", label: "found", from: "m2", to: "m3" }] });
    const { doc: fixed, made } = applySequenceFixes(t);
    expect(made.map((f) => f.rule)).toEqual(["seq-one-branch"]);
    expect(fixed.fragments![0]!.kind).toBe("opt");
  });

  it("points at who takes no part, and at nobody while nothing is said", () => {
    expect(lintSequence(talk(["ann -> web", "web => ann", "web -> api", "api => web"])).map((f) => [f.rule, f.nodeIds])).toEqual([["seq-silent", ["q"]]]);
    expect(lintSequence(talk([]))).toEqual([]);
  });

  it("is switched off for one thing or for all, and that survives a save", () => {
    const t = talk(["ann -> web", "web -> api", "web -> api", "api => web", "web ~> q", "web => ann", "web -> api"]);
    const found = lintSequence(t);
    expect(found.map((f) => f.about)).toEqual(["m2", "m7"]);
    const one = validateSequence(JSON.parse(JSON.stringify(ignoreSequenceFinding(t, found[0]!))));
    expect(one.meta!.lintIgnore).toEqual(["seq-unanswered:m2"]);
    expect(lintSequence(one).map((f) => f.about)).toEqual(["m7"]);
    expect(lintSequence(ignoreSequenceFinding(one, found[0]!, true))).toEqual([]);
    expect(ignoreSequenceFinding(one, found[0]!)).toBe(one);
  });

  it("has every rule named and described", () => {
    for (const [id, rule] of Object.entries(SEQUENCE_LINT_RULES)) expect([id, !!rule.label, !!rule.description]).toEqual([id, true, true]);
  });
});
