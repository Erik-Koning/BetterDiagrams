/**
 * Style rules: a document's own look as data. Validation (what survives a
 * hostile or sloppy file), matching (what each condition means), and the
 * legend and custom fields built on them.
 */
import { describe, expect, it } from "vitest";
import { validateTemplate, type DiagramTemplate } from "./schema";
import {
  MAX_CONDITION_DEPTH,
  MAX_CONDITION_TESTS,
  MAX_RULE_BADGES,
  MAX_STYLE_RULES,
  dataFieldLabel,
  dataFieldsFor,
  nodeMatches,
  ruleColor,
  ruleHex,
  styleLegend,
  styleRuleIssues,
  styleRuleMatches,
  validateDataFields,
  validateStyleRules,
  type StyleRule,
} from "./style-rules";

const doc = (partial: Record<string, unknown>): DiagramTemplate =>
  validateTemplate({ version: 1, nodes: [], edges: [], ...partial });

const task = (id: string, extra: Record<string, unknown> = {}) => ({ id, label: id, kind: "task", ...extra });
const svc = (id: string, extra: Record<string, unknown> = {}) => ({ id, label: id, kind: "service", ...extra });

/** The one rule a single-rule list validates to. */
const one = (raw: Record<string, unknown>): StyleRule | undefined => validateStyleRules([raw])?.[0];

describe("ruleColor: only colours survive", () => {
  it("keeps hex in every length and the named palette", () => {
    expect(ruleColor("#0F0")).toBe("#0f0");
    expect(ruleColor(" #16A34A ")).toBe("#16a34a");
    expect(ruleColor("#16a34a80")).toBe("#16a34a80");
    expect(ruleColor("Green")).toBe("green");
  });

  it.each([
    "url(https://evil.example/x.png)",
    "red; background: url(https://evil.example/)",
    "expression(alert(1))",
    "rgb(255, 0, 0)",
    "var(--as-accent)",
    "#12",
    "#ggg",
    "javascript:alert(1)",
    "</style><script>alert(1)</script>",
    "constructor",
    "__proto__",
    "toString",
  ])("drops %s", (raw) => {
    expect(ruleColor(raw)).toBeNull();
  });

  it("resolves to #rrggbb for drawing", () => {
    expect(ruleHex("#0f0")).toBe("#00ff00");
    expect(ruleHex("#16a34a80")).toBe("#16a34a");
    expect(ruleHex("green")).toBe("#16a34a");
  });
});

describe("validateStyleRules", () => {
  it("keeps a well-formed node rule as written", () => {
    const rule = {
      id: "validated",
      label: "Validated",
      description: "A person checked the agent's work",
      kinds: ["task"],
      when: { field: "data.agentValidated", equals: true },
      style: { ring: "#16a34a", fill: "green", fillOpacity: 0.2, badge: "Validated", borderStyle: "solid", borderWidth: 2 },
    };
    expect(validateStyleRules([rule])).toEqual([rule]);
  });

  it("keeps an edge rule and drops node-only style from it", () => {
    expect(
      one({ target: "edge", when: { field: "data.protocol", equals: "grpc" }, style: { color: "violet", style: "dashed", width: 3, ring: "#fff", animated: true } }),
    ).toEqual({ id: "rule-1", target: "edge", when: { field: "data.protocol", equals: "grpc" }, style: { color: "violet", style: "dashed", width: 3, animated: true } });
  });

  it("drops anything that isn't the vocabulary — no CSS gets through", () => {
    const rule = one({
      when: { field: "data.x", equals: 1 },
      style: {
        fill: "url(https://evil.example/beacon)",
        border: "red; position: fixed; inset: 0",
        ring: "#16a34a",
        css: "body { display: none }",
        className: "evil",
        position: "fixed",
        "background-image": "url(x)",
        borderStyle: "groove",
        icon: "../../etc/passwd",
      },
    });
    expect(rule?.style).toEqual({ ring: "#16a34a" });
  });

  it("clamps numbers and caps text", () => {
    const rule = one({ style: { borderWidth: 99, opacity: 0, fillOpacity: -1, badge: "x".repeat(200), fill: "#000" } });
    expect(rule?.style).toMatchObject({ borderWidth: 6, opacity: 0.15, fillOpacity: 0.05 });
    expect((rule?.style as { badge: string }).badge).toHaveLength(24);
  });

  it("drops a rule with no style left, and one whose condition can't be read", () => {
    expect(validateStyleRules([{ when: { field: "data.x", equals: 1 }, style: { fill: "url(x)" } }])).toBeUndefined();
    // A condition was written but means nothing: NOT "match everything".
    expect(validateStyleRules([{ when: { field: "data.__proto__.x", equals: 1 }, style: { fill: "#000" } }])).toBeUndefined();
    expect(validateStyleRules([{ when: { field: "data.x" }, style: { fill: "#000" } }])).toBeUndefined();
    expect(validateStyleRules([{ when: "data.x == 1", style: { fill: "#000" } }])).toBeUndefined();
  });

  it("a rule with no condition matches everything its target and kinds allow", () => {
    expect(one({ kinds: ["task"], style: { accent: "#0ea5e9" } })).toEqual({ id: "rule-1", kinds: ["task"], style: { accent: "#0ea5e9" } });
  });

  it("repairs the shorthands a model reaches for", () => {
    expect(one({ when: { "data.agentValidated": true }, style: { ring: "green" } })?.when).toEqual({ field: "data.agentValidated", equals: true });
    expect(one({ when: { "data.score": { lt: 0.5 }, kind: "task" }, style: { ring: "red" } })?.when).toEqual({
      all: [{ field: "data.score", lt: 0.5 }, { field: "kind", equals: "task" }],
    });
    expect(one({ when: [{ field: "a", equals: 1 }, { field: "b", equals: 2 }], style: { ring: "red" } })?.when).toEqual({
      all: [{ field: "a", equals: 1 }, { field: "b", equals: 2 }],
    });
    // The style written straight on the rule.
    expect(one({ when: { field: "a", exists: true }, ring: "red", badge: "A" })?.style).toEqual({ ring: "red", badge: "A" });
    // Plural targets.
    expect(one({ target: "edges", style: { color: "red" } })?.target).toBe("edge");
  });

  it("bounds how deep and how big a condition gets", () => {
    let deep: Record<string, unknown> = { field: "a", equals: 1 };
    for (let i = 0; i < MAX_CONDITION_DEPTH + 3; i++) deep = { not: deep };
    expect(one({ when: deep, style: { ring: "red" } })).toBeUndefined();

    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ field: `data.f${i}`, equals: i }));
    expect((one({ when: { any: many(MAX_CONDITION_TESTS) }, style: { ring: "red" } })?.when as { any: unknown[] }).any).toHaveLength(
      MAX_CONDITION_TESTS,
    );
    // One test too many is a condition too big to read — not one cut short.
    expect(one({ when: { any: many(MAX_CONDITION_TESTS + 1) }, style: { ring: "red" } })).toBeUndefined();
    expect(one({ when: { field: "tags", in: Array.from({ length: 65 }, (_, i) => `t${i}`) }, style: { ring: "red" } })).toBeUndefined();
  });

  // Leaving out a part it couldn't read would WIDEN the rule: `all` of the
  // rest matches more than `all` of everything the author wrote.
  it.each([
    ["a misspelt operator beside a good one", { field: "data.agentValidated", equals: true, eq: false }],
    ["a misspelt operator inside all", { all: [{ field: "data.status", equals: "passed" }, { field: "data.agentValidated", eq: true }] }],
    ["a bad path inside all", { all: [{ field: "data.status", equals: "passed" }, { field: "data.__proto__.x", equals: 1 }] }],
    ["a stray key beside all", { all: [{ field: "data.status", equals: "passed" }], "data.agentValidated": true }],
    ["a stray key beside not", { not: { field: "data.agentValidated", equals: true }, kind: "task" }],
    ["an operator of the wrong shape", { field: "data.score", gt: true }],
    ["an empty in", { field: "data.agent", in: [] }],
    ["a list item that isn't a value", { field: "data.agent", in: ["coder", { x: 1 }] }],
    ["an empty startsWith", { field: "label", startsWith: "" }],
    ["a keyed shorthand with one bad key", { "data.agentValidated": true, "data.__proto__": 1 }],
    ["a keyed shorthand with one bad value", { "data.agentValidated": true, "data.agent": { like: "cod%" } }],
    ["an empty all", { all: [] }],
  ])("drops a rule when any part of its condition can't be read: %s", (_, when) => {
    expect(one({ when, style: { ring: "red" } })).toBeUndefined();
    expect(styleRuleIssues([{ when, style: { ring: "red" } }]).map((i) => [i.path, i.code])).toEqual([["/0/when", "dropped"]]);
  });

  it("gives every rule a unique slug id", () => {
    const rules = validateStyleRules([
      { label: "Needs review!", style: { ring: "red" } },
      { label: "Needs review!", style: { ring: "red" } },
      { id: "Custom ID", style: { ring: "red" } },
      { style: { ring: "red" } },
    ]);
    expect(rules?.map((r) => r.id)).toEqual(["needs-review", "needs-review-2", "custom-id", "rule-4"]);
  });

  it(`keeps at most ${MAX_STYLE_RULES} rules`, () => {
    const rules = validateStyleRules(Array.from({ length: 500 }, () => ({ style: { ring: "red" } })));
    expect(rules).toHaveLength(MAX_STYLE_RULES);
  });

  it("survives validateTemplate and round-trips byte-identical", () => {
    const raw = {
      version: 1,
      nodes: [task("a", { data: { agentValidated: true } })],
      edges: [],
      settings: {
        styleRules: [{ id: "ok", label: "Validated", when: { field: "data.agentValidated", equals: true }, style: { ring: "#16a34a", badge: "OK" } }],
        dataFields: [{ key: "agentValidated", type: "checkbox" }],
      },
    };
    const once = validateTemplate(raw);
    expect(once.settings?.styleRules).toHaveLength(1);
    expect(once.settings?.dataFields).toEqual([{ key: "agentValidated", type: "checkbox" }]);
    expect(JSON.stringify(validateTemplate(JSON.parse(JSON.stringify(once))))).toBe(JSON.stringify(once));
  });
});

describe("styleRuleMatches", () => {
  it("styles what the agent factory validated, and nothing else", () => {
    const d = doc({
      nodes: [task("parse", { data: { agentValidated: true } }), task("lex", { data: { agentValidated: false } }), task("emit")],
      settings: {
        styleRules: [
          { id: "pending", kinds: ["task"], when: { field: "data.agentValidated", notEquals: true }, style: { borderStyle: "dashed", opacity: 0.7, badge: "Unverified" } },
          { id: "ok", kinds: ["task"], when: { field: "data.agentValidated", equals: true }, style: { ring: "green", fill: "#16a34a", badge: "Validated" } },
        ],
      },
    });
    const m = styleRuleMatches(d);
    expect(m.nodes.get("parse")).toEqual({ ring: "#16a34a", fill: "#16a34a", badges: [{ text: "Validated", color: "#16a34a", rule: "ok" }], rules: ["ok"] });
    expect(m.nodes.get("lex")?.rules).toEqual(["pending"]);
    // Missing counts as "not true" — the AI's new node starts unverified.
    expect(m.nodes.get("emit")?.rules).toEqual(["pending"]);
    expect(m.counts).toEqual(new Map([["pending", 2], ["ok", 1]]));
  });

  it("later rules win property by property; badges add up to a cap", () => {
    const d = doc({
      nodes: [svc("api", { tags: ["pii", "pci"] })],
      settings: {
        styleRules: [
          { style: { border: "red", borderWidth: 2, badge: "One" } },
          { style: { border: "blue", badge: "Two" } },
          { style: { badge: "Three" } },
          { style: { badge: "Four" } },
          { style: { badge: "Two" } },
        ],
      },
    });
    const s = styleRuleMatches(d).nodes.get("api")!;
    expect(s.border).toBe("#2563eb");
    expect(s.borderWidth).toBe(2);
    expect(s.badges.map((b) => b.text)).toEqual(["One", "Two", "Three"]);
    expect(s.badges).toHaveLength(MAX_RULE_BADGES);
  });

  it("host rules apply after the document's", () => {
    const d = doc({ nodes: [svc("a")], settings: { styleRules: [{ style: { ring: "red" } }] } });
    const host = validateStyleRules([{ id: "host", style: { ring: "blue" } }])!;
    const s = styleRuleMatches(d, { extraRules: host }).nodes.get("a")!;
    expect(s.ring).toBe("#2563eb");
    expect(s.rules).toEqual(["rule-1", "host"]);
  });

  it("a host rule sharing the document's id is its own rule — counted, listed and focused apart", () => {
    const d = doc({
      nodes: [task("a", { data: { agentValidated: true } }), task("b")],
      settings: { styleRules: [{ id: "validated", label: "Validated", when: { field: "data.agentValidated", equals: true }, style: { ring: "green" } }] },
    });
    const host = validateStyleRules([{ id: "validated", label: "Host's own", style: { badge: "Seen" } }])!;
    const m = styleRuleMatches(d, { extraRules: host });
    expect(m.rules.map((r) => r.id)).toEqual(["validated", "validated-2"]);
    expect(m.counts).toEqual(new Map([["validated", 1], ["validated-2", 2]]));
    expect(styleLegend(m).map((r) => [r.id, r.label, r.count])).toEqual([
      ["validated", "Validated", 1],
      ["validated-2", "Host's own", 2],
    ]);
    // The host's list itself is left as it was.
    expect(host[0]!.id).toBe("validated");
  });

  describe("conditions", () => {
    const d = doc({
      nodes: [
        svc("api", { tags: ["pii", "Edge"], team: "Payments", status: "deprecated", date: "2020-01-01", data: { score: "0.42", owner: { name: "ana" }, retries: 3, list: [1, 2] } }),
        svc("db", { tags: [], data: { score: 0.9, flag: "true" } }),
        { id: "grp", label: "Phase 1", kind: "group" },
        svc("child", { parentId: "grp", data: { flag: false } }),
      ],
      edges: [{ id: "e1", source: "api", target: "db", label: "reads", relation: "reference", data: { protocol: "grpc" } }],
    });
    const m = (id: string, when: unknown) => {
      const rule = one({ when, style: { ring: "red" } });
      if (!rule) throw new Error("rule did not validate");
      return nodeMatches(d, id, rule.when!, "2026-06-01");
    };

    it("equals is loose between kinds and exact in text", () => {
      expect(m("api", { field: "data.score", equals: 0.42 })).toBe(true);
      expect(m("db", { field: "data.flag", equals: true })).toBe(true);
      expect(m("child", { field: "data.flag", equals: "false" })).toBe(true);
      expect(m("api", { field: "team", equals: "payments" })).toBe(false);
      expect(m("api", { field: "data.missing", equals: null })).toBe(true);
    });

    it("lists match when any item does", () => {
      expect(m("api", { field: "tags", equals: "pii" })).toBe(true);
      expect(m("api", { field: "tags", in: ["gdpr", "pci", "pii"] })).toBe(true);
      expect(m("api", { field: "tags", contains: "edge" })).toBe(true);
      expect(m("api", { field: "tags", notIn: ["pii"] })).toBe(false);
      expect(m("api", { field: "data.list", contains: 2 })).toBe(true);
    });

    it("exists means a value is there", () => {
      expect(m("db", { field: "tags", exists: true })).toBe(false);
      expect(m("child", { field: "data.flag", exists: true })).toBe(true);
      expect(m("db", { field: "team", exists: false })).toBe(true);
    });

    it("comparisons: numbers as numbers, dates as dates, $today", () => {
      expect(m("api", { field: "data.score", gte: 0.4, lt: 0.5 })).toBe(true);
      expect(m("api", { field: "data.retries", gt: 2 })).toBe(true);
      expect(m("api", { field: "date", lt: "$today" })).toBe(true);
      expect(m("api", { field: "date", gte: "2021-01-01" })).toBe(false);
      // Text against a number can't be ordered: no match rather than a guess.
      expect(m("api", { field: "team", gt: 3 })).toBe(false);
    });

    it("text: contains and startsWith ignore case", () => {
      expect(m("api", { field: "team", contains: "PAY" })).toBe(true);
      expect(m("api", { field: "label", startsWith: "AP" })).toBe(true);
    });

    it("nested data, all/any/not", () => {
      expect(m("api", { field: "data.owner.name", equals: "ana" })).toBe(true);
      expect(m("api", { all: [{ field: "status", equals: "deprecated" }, { not: { field: "tags", contains: "gdpr" } }] })).toBe(true);
      expect(m("db", { any: [{ field: "status", equals: "deprecated" }, { field: "data.score", gt: 0.8 }] })).toBe(true);
    });

    it("a node can ask about its parent; an edge about either end", () => {
      expect(m("child", { field: "parent.label", equals: "Phase 1" })).toBe(true);
      const edgeRule = one({ target: "edge", when: { all: [{ field: "source.tags", contains: "pii" }, { field: "target.data.score", gt: 0.5 }, { field: "data.protocol", equals: "grpc" }] }, style: { color: "red" } })!;
      const matched = styleRuleMatches({ ...d, settings: { styleRules: [edgeRule] } });
      expect(matched.edges.get("e1")).toEqual({ color: "#dc2626", rules: [edgeRule.id] });
    });

    it("never reads through a prototype", () => {
      // Validation refuses the path; a condition built by hand reads nothing.
      expect(nodeMatches(d, "api", { field: "data.constructor", exists: true })).toBe(false);
      expect(nodeMatches(d, "api", { field: "toString", exists: true })).toBe(false);
      expect(nodeMatches(d, "api", { field: "data.owner.__proto__", exists: true })).toBe(false);
    });
  });

  describe("computed fields", () => {
    const plan = doc({
      nodes: [
        task("design", { done: true }),
        task("build", { stage: "in-progress" }),
        task("test", { date: "2026-01-01" }),
        task("docs"),
        { id: "ship", label: "Ship", kind: "milestone" },
      ],
      edges: [
        { id: "a", source: "design", target: "build" },
        { id: "b", source: "build", target: "test" },
        { id: "c", source: "test", target: "ship" },
      ],
    });
    const ids = (when: unknown) => {
      const rule = one({ when, style: { ring: "red" } })!;
      return [...styleRuleMatches({ ...plan, settings: { styleRules: [rule] } }, { today: "2026-06-01" }).nodes.keys()];
    };

    it("$critical, $slack, $slip", () => {
      const dated = doc({
        nodes: [
          task("a", { startDate: "2027-01-04", date: "2027-01-08", baseline: { date: "2027-01-06" } }),
          task("b", { startDate: "2027-01-11", date: "2027-01-15" }),
          task("side", { startDate: "2027-01-04", date: "2027-01-12" }),
        ],
        edges: [{ id: "1", source: "a", target: "b" }],
      });
      const which = (when: unknown) => {
        const rule = one({ when, style: { ring: "red" } })!;
        return [...styleRuleMatches({ ...dated, settings: { styleRules: [rule] } }, { today: "2027-01-01" }).nodes.keys()];
      };
      expect(which({ field: "$critical", equals: true })).toEqual(["a", "b"]);
      expect(which({ field: "$slack", gt: 0, lte: 3 })).toEqual(["side"]);
      expect(which({ field: "$slip", gt: 0 })).toEqual(["a"]);
    });

    it("$blocked, $ready, $overdue, $reached", () => {
      expect(ids({ field: "$blocked", equals: true })).toEqual(["test"]);
      expect(ids({ field: "$ready", equals: true })).toEqual(["docs"]);
      expect(ids({ field: "$overdue", equals: true })).toEqual(["test"]);
      expect(ids({ field: "$reached", equals: false })).toEqual(["ship"]);
    });

    it("$state reads the task's state in its own words", () => {
      expect(ids({ field: "$state", equals: "done" })).toEqual(["design"]);
      const custom = doc({
        nodes: [task("a", { stage: "review" }), task("b")],
        settings: { taskStates: ["todo", "review", "shipped"], styleRules: [{ when: { field: "$state", equals: "review" }, style: { ring: "amber" } }] },
      });
      expect([...styleRuleMatches(custom).nodes.keys()]).toEqual(["a"]);
    });

    it("$in, $out, $degree, $children", () => {
      expect(ids({ field: "$out", equals: 0 })).toEqual(["docs", "ship"]);
      expect(ids({ field: "$degree", gte: 2 })).toEqual(["build", "test"]);
      expect(ids({ field: "$children", gt: 0 })).toEqual([]);
    });
  });
});

describe("styleLegend", () => {
  it("lists labelled rules with their swatch and count", () => {
    const d = doc({
      nodes: [task("a", { data: { ok: true } }), task("b")],
      edges: [{ id: "e", source: "a", target: "b" }],
      settings: {
        styleRules: [
          { label: "Validated", description: "Checked", when: { field: "data.ok", equals: true }, style: { fill: "green", ring: "#16a34a", badge: "OK" } },
          { when: { field: "data.ok", exists: false }, style: { opacity: 0.6 } },
          { label: "Handoff", target: "edge", style: { color: "violet", style: "dashed" } },
        ],
      },
    });
    expect(styleLegend(styleRuleMatches(d))).toEqual([
      {
        id: "validated",
        label: "Validated",
        description: "Checked",
        target: "node",
        count: 1,
        swatch: { fill: "#16a34a", ring: "#16a34a", badge: "OK", badgeColor: "#16a34a" },
      },
      { id: "handoff", label: "Handoff", target: "edge", count: 1, swatch: { border: "#7c3aed", borderStyle: "dashed" } },
    ]);
  });
});

describe("dataFields", () => {
  it("validates keys, types and options", () => {
    expect(
      validateDataFields([
        { key: "agentValidated", type: "checkbox", label: "Validated" },
        { key: "agent", type: "select", options: ["planner", { value: "coder", label: "Coder" }, { nope: 1 }] },
        { key: "confidence", type: "number", kinds: ["task", ""] },
        "notes",
        { key: "agentValidated" },
        { key: "__proto__" },
        { key: "mode", type: "select" },
        { key: "flag", type: "boolean" },
        { key: "x", type: "javascript" },
      ]),
    ).toEqual([
      { key: "agentValidated", label: "Validated", type: "checkbox" },
      { key: "agent", type: "select", options: ["planner", { value: "coder", label: "Coder" }] },
      { key: "confidence", type: "number", kinds: ["task"] },
      { key: "notes" },
      { key: "mode" },
      { key: "flag", type: "checkbox" },
      { key: "x" },
    ]);
  });

  it("names a key in words", () => {
    expect(dataFieldLabel("agentValidated")).toBe("Agent validated");
    expect(dataFieldLabel("risk_score")).toBe("Risk score");
  });

  it("merges the host's fields first; the host owns a key it defines", () => {
    type F = { key: string; label?: string; kinds?: string[] };
    const host: F[] = [{ key: "ticket", label: "Ticket" }, { key: "tier", label: "Tier", kinds: ["service"] }];
    const own: F[] = [{ key: "agentValidated", label: "OK" }, { key: "tier", label: "Doc tier" }, { key: "sprint", kinds: ["task"] }];
    expect(dataFieldsFor("task", host, own).map((f) => f.key)).toEqual(["ticket", "agentValidated", "sprint"]);
    expect(dataFieldsFor("service", host, own).map((f) => f.label ?? f.key)).toEqual(["Ticket", "Tier", "OK"]);
  });
});

describe("the vocabulary, wherever it is told", () => {
  it("the model's prompt teaches it from the validator's own lists", async () => {
    const { buildSystemPrompt } = await import("./schema");
    const prompt = buildSystemPrompt();
    expect(prompt).toContain("settings.styleRules");
    expect(prompt).toContain("settings.dataFields");
    expect(prompt).toContain("$blocked");
    expect(prompt).toContain("solid|dashed|dotted|none");
    expect(prompt).toContain("never write CSS");
  });

  it("the prompt keeps them for state that changes, and has agents report it through data alone", async () => {
    const { buildSystemPrompt } = await import("./schema");
    const prompt = buildSystemPrompt();
    expect(prompt).toContain("for STATE THAT CHANGES, and only then");
    expect(prompt).toContain("Never to decorate a diagram whose look doesn't change");
    // The built-in task fields come first…
    expect(prompt).toMatch(/built-in fields \(done, stage, priority, assignees, settings\.taskStates\) — use those first/);
    // …and progress afterwards touches values, not rules.
    expect(prompt).toContain('an agent changes only the values in "data"');
  });

  it("the JSON Schema accepts validated rules and refuses CSS", async () => {
    const { default: Ajv2020 } = await import("ajv/dist/2020");
    const { diagramJsonSchema } = await import("./json-schema");
    const validate = new Ajv2020({ strict: true, allowUnionTypes: true }).compile(diagramJsonSchema());
    const good = doc({
      nodes: [task("a")],
      settings: {
        styleRules: [
          { label: "OK", kinds: ["task"], when: { all: [{ field: "data.ok", equals: true }, { not: { field: "$blocked", equals: true } }] }, style: { fill: "green", badge: "OK" } },
          { target: "edge", when: { field: "source.data.ok", exists: false }, style: { color: "#d97706", style: "dashed" } },
        ],
        dataFields: [{ key: "ok", type: "checkbox" }],
      },
    });
    expect(validate(good)).toBe(true);
    const css = JSON.parse(JSON.stringify(good));
    css.settings.styleRules[0].style.background = "url(https://evil.example)";
    expect(validate(css)).toBe(false);
    const badColour = JSON.parse(JSON.stringify(good));
    badColour.settings.styleRules[0].style.fill = "rgb(0,0,0)";
    expect(validate(badColour)).toBe(false);
  });
});

describe("styleRuleIssues: what validation lost, said plainly", () => {
  it("names each dropped property, colour, condition and rule", async () => {
    const { validateTemplateReport } = await import("./validation-report");
    const { issues } = validateTemplateReport({
      version: 1,
      nodes: [],
      edges: [],
      settings: {
        styleRules: [
          { when: { field: "data.ok", equals: true }, style: { fill: "url(https://evil.example)", background: "red", ring: "green" }, color: "x" },
          { target: "edge", kinds: ["task"], style: { color: "rgb(0,0,0)", width: 2 } },
          { when: "data.ok == true", style: { ring: "red" } },
          { style: { css: "body{}" } },
          "nope",
        ],
        dataFields: [{ key: "a" }, { key: "a" }, { label: "no key" }],
      },
    });
    const at = (path: string) => issues.filter((i) => i.path === path).map((i) => i.code);
    expect(at("/settings/styleRules/0/style/fill")).toEqual(["unknown-value"]);
    expect(at("/settings/styleRules/0/style/background")).toEqual(["unknown-key"]);
    expect(at("/settings/styleRules/0/color")).toEqual(["unknown-key"]);
    expect(at("/settings/styleRules/0/style/ring")).toEqual([]);
    expect(at("/settings/styleRules/1/style/color")).toEqual(["unknown-value"]);
    expect(at("/settings/styleRules/1/kinds")).toEqual(["unknown-key"]);
    expect(at("/settings/styleRules/2/when")).toEqual(["dropped"]);
    expect(at("/settings/styleRules/3")).toEqual(["dropped"]);
    expect(at("/settings/styleRules/3/style/css")).toEqual(["unknown-key"]);
    expect(at("/settings/styleRules/4")).toEqual(["dropped"]);
    expect(at("/settings/dataFields")).toEqual(["dropped"]);
    expect(issues.find((i) => i.path === "/settings/styleRules/0/style/background")?.message).toContain("accent, fill");
  });

  it("says nothing about a clean document", () => {
    expect(styleRuleIssues([{ label: "OK", when: { field: "data.ok", equals: true }, style: { ring: "green", badge: "OK" } }])).toEqual([]);
    expect(styleRuleIssues(undefined)).toEqual([]);
  });
});
