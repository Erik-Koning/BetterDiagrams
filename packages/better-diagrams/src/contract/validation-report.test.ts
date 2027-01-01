import { describe, expect, it } from "vitest";
import { keepUnplaced, parseLlmTemplateReport, validateTemplateReport } from "./validation-report";
import { EXAMPLE_TEMPLATE, EXAMPLE_ZONED_TEMPLATE, buildSystemPrompt, ownVocabulary, parseLlmTemplate, validateTemplate } from "./schema";

const codes = (raw: unknown, opts?: Parameters<typeof validateTemplateReport>[1]) =>
  validateTemplateReport(raw, opts).issues.map((i) => `${i.code} ${i.path}`);

describe("validateTemplateReport", () => {
  it("returns exactly what validateTemplate does, and no issues for a clean document", () => {
    for (const doc of [EXAMPLE_TEMPLATE, EXAMPLE_ZONED_TEMPLATE]) {
      const report = validateTemplateReport(doc);
      expect(report.template).toEqual(validateTemplate(doc));
      expect(report.issues).toEqual([]);
      // A validated document reports nothing either: repairs are idempotent.
      expect(validateTemplateReport(report.template).issues).toEqual([]);
    }
  });

  it("doesn't count defaults filled in or stripped as issues", () => {
    expect(codes({ nodes: [{ id: "a", status: "active", textAlign: "left", done: false }], edges: [] })).toEqual([]);
  });

  it("names the alignment an unreadable one falls back to: the kind's own", () => {
    const message = (kind: string) =>
      validateTemplateReport({ nodes: [{ id: "a", kind, textAlign: "diagonal" }], edges: [] }).issues[0]!.message;
    expect(message("service")).toMatch(/left-aligned\.$/);
    expect(message("milestone")).toMatch(/centred\.$/);
  });

  it("lists what the silent repairs did, pointing into the input", () => {
    const report = validateTemplateReport({
      nodes: [
        { id: "api", label: "API", kind: "my-kind", colour: "#f00" },
        { id: "api", label: "Duplicate" },
        { label: "No id" },
        { id: "w", kind: "service", parentId: "nowhere", zoneId: "gcp", date: "someday", collapsed: true },
        { id: "a", kind: "group", parentId: "b" },
        { id: "b", kind: "group", parentId: "a", outline: "wavy" },
      ],
      edges: [
        { id: "e1", source: "api", target: "paymnts" },
        { id: "e2", source: "api", target: "w", style: "zigzag", endField: "missing" },
        { id: "e2", source: "w", target: "api" },
      ],
      settings: { arrange: "spiral", theme: "dark" },
    });
    const byPath = Object.fromEntries(report.issues.map((i) => [`${i.code} ${i.path}`, i.message]));
    expect(Object.keys(byPath)).toEqual([
      "unknown-key /nodes/0/colour",
      "unknown-value /nodes/0/kind",
      "duplicate-id /nodes/1/id",
      "dropped /nodes/2",
      "invalid-date /nodes/3/date",
      "not-applicable /nodes/3/collapsed",
      "missing-reference /nodes/3/parentId",
      "missing-reference /nodes/3/zoneId",
      "parent-cycle /nodes/4/parentId",
      "unknown-value /nodes/5/outline",
      "missing-reference /edges/0",
      "unknown-value /edges/1/style",
      "missing-reference /edges/1/endField",
      "duplicate-id /edges/2/id",
      "unknown-key /settings/theme",
      "unknown-value /settings/arrange",
    ]);
    expect(byPath["unknown-value /nodes/0/kind"]).toContain("became a \"service\"");
    expect(byPath["duplicate-id /nodes/1/id"]).toBe('Node id "api" was already used, so this one became "api_2".');
    expect(byPath["missing-reference /edges/0"]).toBe('The edge\'s target "paymnts" names no node, so the edge was left out.');
  });

  it("says when a background's opacity has no colour to set, or a fillColor isn't one", () => {
    const report = validateTemplateReport({
      nodes: [
        { id: "a", kind: "service", opacity: 0.4 },
        { id: "b", kind: "service", fillColor: "#fde68a", opacity: 0.4 },
        { id: "g", kind: "group", opacity: 0.4 },
        { id: "c", kind: "service", fillColor: "yellowish" },
      ],
      edges: [],
    });
    const byPath = Object.fromEntries(report.issues.map((i) => [`${i.code} ${i.path}`, i.message]));
    expect(Object.keys(byPath)).toEqual(["not-applicable /nodes/0/opacity", "unknown-value /nodes/3/fillColor"]);
    expect(byPath["not-applicable /nodes/0/opacity"]).toContain('"fillColor"');
    expect(byPath["unknown-value /nodes/3/fillColor"]).toContain("#rrggbb");
  });

  it("knows a registry's kinds when they are passed, as validation does", () => {
    const doc = { nodes: [{ id: "v", kind: "vault" }], edges: [] };
    expect(codes(doc)).toEqual(["unknown-value /nodes/0/kind"]);
    expect(codes(doc, { knownKinds: ["vault"] })).toEqual([]);
  });

  it("reports dropped fields, numbers that aren't, and paths that lost steps", () => {
    expect(
      codes({
        nodes: [
          { id: "t", kind: "table", w: -5, x: "left", fields: [{ name: "id", key: "primary" }, { type: "int" }, { name: "id" }] },
          { id: "u", kind: "table" },
        ],
        edges: [],
        paths: [
          { id: "p", title: "P", steps: ["t", "ghost", "u"] },
          { id: "q", title: "Q", steps: ["ghost"] },
        ],
      }),
    ).toEqual([
      "unknown-value /nodes/0/x",
      "unknown-value /nodes/0/w",
      "unknown-value /nodes/0/fields/0/key",
      "dropped /nodes/0/fields/1",
      "missing-reference /paths/0/steps",
      "dropped /paths",
    ]);
  });

  it("reports zones, saved analyses, lineage links and meta", () => {
    const report = validateTemplateReport({
      zones: [
        { id: "z", label: "Cloud", shape: "blob", outline: "wiggly", tint: 3, date: "soon" },
        { id: "z", label: "Again" },
        { label: "No id" },
      ],
      nodes: [{ id: "api" }, { id: "db" }],
      edges: [],
      analyses: [
        { id: "a1", title: "Kept", kind: "neighbourhood", from: ["api"], depth: 1, direction: "out", keysOnly: false },
        { id: "a2", title: "Gone", kind: "neighbourhood", from: ["ghost"], depth: 1, direction: "out", keysOnly: false },
        "nonsense",
      ],
      lineage: [
        { id: "l1", from: { nodeId: "api", fieldId: "x" }, to: { nodeId: "db", fieldId: "y" } },
        { id: "l2", from: { nodeId: "api", fieldId: "x" }, to: { nodeId: "nowhere", fieldId: "y" } },
      ],
      meta: { title: "T", versionTagPosition: "middle" },
    });
    const byPath = Object.fromEntries(report.issues.map((i) => [`${i.code} ${i.path}`, i.message]));
    expect(Object.keys(byPath)).toEqual([
      "unknown-key /zones/0/tint",
      "unknown-value /zones/0/shape",
      "unknown-value /zones/0/outline",
      "invalid-date /zones/0/date",
      "duplicate-id /zones/1/id",
      "dropped /zones/2",
      "dropped /analyses",
      "dropped /lineage",
      "unknown-value /meta/versionTagPosition",
    ]);
    expect(report.template.zones?.map((z) => z.id)).toEqual(["z", "z_2"]);
    expect(byPath["unknown-value /zones/0/outline"]).toMatch(/^"wiggly" isn't an outline value/);
    expect(byPath["dropped /analyses"]).toMatch(/^2 saved analyses couldn't be read/);
    expect(byPath["dropped /lineage"]).toMatch(/^1 lineage link couldn't be read .*, so it was left out\.$/);
  });

  it("reports a start date it can't read, one off a task, and an axis it can't use", () => {
    expect(
      codes({
        nodes: [
          { id: "t", kind: "task", date: "2026-05-01", startDate: "2026-04-01" },
          { id: "u", kind: "task", startDate: "next week" },
          { id: "m", kind: "milestone", date: "2026-05-01", startDate: "2026-04-01" },
        ],
        edges: [],
        settings: { arrange: "roadmap", roadmap: { from: "2026-03-01", dayWidth: "wide" } },
      }),
    ).toEqual(["invalid-date /nodes/1/startDate", "not-applicable /nodes/2/startDate", "unknown-value /settings/roadmap"]);
  });

  it("keeps the HTML lines setting it knows, and says what an unknown one falls back to", () => {
    const doc = (htmlLines: unknown) => ({ nodes: [], edges: [], settings: { htmlLines } });
    expect(validateTemplate(doc("all")).settings).toEqual({ htmlLines: "all" });
    expect(validateTemplate(doc("hover")).settings).toEqual({ htmlLines: "hover" });
    expect(validateTemplate(doc("none")).settings).toBeUndefined();
    const [issue] = validateTemplateReport(doc("none")).issues;
    expect(`${issue!.code} ${issue!.path}`).toBe("unknown-value /settings/htmlLines");
    expect(issue!.message).toBe(`"none" isn't a htmlLines value (all, hover, structure), so the HTML page shows every line.`);
  });

  it("keeps the HTML page's other settings it knows, and says what each unknown one falls back to", () => {
    const settings = { htmlTimeline: "hide", htmlTimelineDate: "last", htmlLater: "hide", htmlLegend: "hide" };
    expect(validateTemplate({ nodes: [], edges: [], settings }).settings).toEqual(settings);
    const report = validateTemplateReport({
      nodes: [],
      edges: [],
      settings: { htmlTimeline: "off", htmlTimelineDate: "tomorrow", htmlLater: "fade", htmlLegend: "maybe" },
    });
    expect(report.template.settings).toBeUndefined();
    expect(report.issues.map((i) => `${i.code} ${i.path}: ${i.message}`)).toEqual([
      `unknown-value /settings/htmlTimeline: "off" isn't a htmlTimeline value (show, hide), so the HTML page opens with its timeline bar.`,
      `unknown-value /settings/htmlTimelineDate: "tomorrow" isn't a htmlTimelineDate value (today, first, last), so the HTML page's timeline opens on today.`,
      `unknown-value /settings/htmlLater: "fade" isn't a htmlLater value (ghost, hide), so the HTML page ghosts what is dated later.`,
      `unknown-value /settings/htmlLegend: "maybe" isn't a htmlLegend value (show, hide), so the HTML page opens with its legend.`,
    ]);
  });

  it("escapes JSON Pointer segments", () => {
    expect(codes({ nodes: [{ id: "a", "x/y~z": 1 }], edges: [] })).toEqual(["unknown-key /nodes/0/x~1y~0z"]);
  });

  it("throws where validation throws", () => {
    expect(() => validateTemplateReport({ edges: [] })).toThrow("missing a `nodes` array");
  });
});

describe("parseLlmTemplateReport", () => {
  const reply = JSON.stringify({
    version: 1,
    nodes: [{ id: "keys", label: "Keys", kind: "vault", colour: "red" }],
    edges: [{ source: "keys", target: "nowhere" }],
  });

  it("says what validation dropped or changed in the reply", () => {
    const report = parseLlmTemplateReport(reply);
    expect(report.issues.map((i) => `${i.code} ${i.path}`)).toEqual([
      "unknown-key /nodes/0/colour",
      "unknown-value /nodes/0/kind",
      "missing-reference /edges/0",
    ]);
    expect(report.repairs).toEqual([]);
    expect(report.truncated).toBe(false);
    expect(report.template).toEqual(parseLlmTemplate(reply));
  });

  it("keeps a kind the prompt was given, once it is given the same one", () => {
    const kinds = ["vault"];
    expect(buildSystemPrompt({ kinds })).toContain("vault");
    const report = parseLlmTemplateReport(reply, { knownKinds: kinds });
    expect(report.template.nodes[0]!.kind).toBe("vault");
    expect(report.issues.map((i) => i.code)).not.toContain("unknown-value");
  });

  it("lists what it healed and what it dropped apart", () => {
    const report = parseLlmTemplateReport('```json\n{"version":1,"nodes":[{"id":"a","colour":"red",}],"edges":[]}\n```');
    expect(report.repairs.length).toBeGreaterThan(0);
    expect(report.issues.map((i) => i.path)).toEqual(["/nodes/0/colour"]);
  });
});

describe("keepUnplaced", () => {
  const kept = (raw: unknown) => keepUnplaced(validateTemplate(raw), raw).nodes.map((n) => [n.id, n.x, n.y]);

  it("leaves a box the file gives no position without one, and the rest where they are", () => {
    const raw = { nodes: [{ id: "a", x: 0, y: 0 }, { id: "b", x: 300, y: "40" }, { id: "new" }, { id: "half", x: 5 }, { id: "odd", x: "left", y: null }], edges: [] };
    expect(kept(raw)).toEqual([["a", 0, 0], ["b", 300, 40], ["new", undefined, undefined], ["half", 5, undefined], ["odd", undefined, undefined]]);
    // Without one, not with an undefined one.
    expect(Object.keys(keepUnplaced(validateTemplate(raw), raw).nodes[2]!)).not.toContain("x");
  });

  it("goes by the boxes validation kept, whatever it dropped or renamed", () => {
    const raw = { nodes: [null, { label: "no id" }, { id: "a", x: 10, y: 10 }, { id: "a" }, { id: 7, x: 1, y: 2 }], edges: [] };
    expect(kept(raw)).toEqual([["a", 10, 10], ["a_2", undefined, undefined], ["7", 1, 2]]);
  });

  it("changes nothing in a document that places every box", () => {
    const doc = validateTemplate(EXAMPLE_ZONED_TEMPLATE);
    expect(JSON.stringify(keepUnplaced(doc, EXAMPLE_ZONED_TEMPLATE))).toBe(JSON.stringify(doc));
  });
});

describe("ownVocabulary", () => {
  const box = (id: string, more: object = {}) => ({ id, label: id, kind: "service", x: 0, y: 0, ...more });
  const read = (nodes: unknown[], edges: unknown[] = []) => {
    const raw = { version: 1, nodes, edges };
    const own = ownVocabulary(raw);
    return { own, raw, report: validateTemplateReport(raw, own.options) };
  };

  it("finds nothing in a document of built-in words, and changes no reading of it", () => {
    const { own, raw, report } = read([box("a"), box("b", { kind: "aws-lambda", icon: "lock" }), box("c", { kind: "group", collapsed: true })]);
    expect(own).toEqual({ kinds: [], icons: [], notes: [], options: {} });
    expect(report).toEqual(validateTemplateReport(raw));
  });

  it("keeps kinds and icons of the document's own, and still repairs the rest", () => {
    const { own, report } = read([box("a", { kind: "hsm", icon: "hsm-mark" }), box("b", { kind: "hsm", colour: "red" })], [{ id: "e", source: "a", target: "gone" }]);
    expect(own.kinds).toEqual(["hsm"]);
    expect(own.icons).toEqual(["hsm-mark"]);
    expect(own.notes).toHaveLength(2);
    expect(report.template.nodes.map((n) => [n.kind, n.icon])).toEqual([["hsm", "hsm-mark"], ["hsm", "none"]]);
    expect(report.issues.map((i) => i.code)).toEqual(["unknown-key", "missing-reference"]);
  });

  it("keeps what only a frame or a note can say, on a kind of the document's own that says it", () => {
    const { report } = read([
      box("a", { kind: "enclave", collapsed: true, outline: "solid", fill: false }),
      box("b", { kind: "sticky", plain: true }),
      box("c", { kind: "service", collapsed: true }),
    ]);
    expect(report.template.nodes[0]).toMatchObject({ kind: "enclave", collapsed: true, outline: "solid", fill: false });
    expect(report.template.nodes[1]).toMatchObject({ kind: "sticky", plain: true });
    // A built-in card is still no frame.
    expect(report.issues.map((i) => i.path)).toEqual(["/nodes/2/collapsed"]);
  });

  it("adds to a registry's words rather than replacing them", () => {
    const own = ownVocabulary({ nodes: [box("a", { kind: "vault" }), box("b", { kind: "hsm", collapsed: true })] }, { knownKinds: ["vault"], containerKinds: ["group", "region"] });
    expect(own.kinds).toEqual(["hsm"]);
    expect(own.options).toEqual({ knownKinds: ["vault", "hsm"], containerKinds: ["group", "region", "hsm"] });
  });

  it("takes a kind it is given for a frame too, unless it is told which are", () => {
    const raw = { version: 1, nodes: [box("a", { kind: "region", collapsed: true })], edges: [] };
    const given = ownVocabulary(raw, { knownKinds: ["region"] });
    expect(given.kinds).toEqual([]);
    expect(validateTemplateReport(raw, given.options).issues).toEqual([]);
    const told = ownVocabulary(raw, { knownKinds: ["region"], containerKinds: ["group"] });
    expect(validateTemplateReport(raw, told.options).issues.map((i) => i.path)).toEqual(["/nodes/0/collapsed"]);
  });

  it("leaves a kind that isn't a word to validation, and reads a document with no nodes", () => {
    const { own, report } = read([box("a", { kind: 7 }), box("b", { kind: "" }), null, { kind: "ghost" }]);
    expect(own.kinds).toEqual([]);
    expect(report.template.nodes.map((n) => n.kind)).toEqual(["service", "service"]);
    for (const raw of [null, undefined, {}, { nodes: "no" }]) expect(ownVocabulary(raw).kinds).toEqual([]);
  });
});

describe("what reading puts right in a chart and a map", () => {
  it("says which of two columns of one name was renamed, and which value was missing", () => {
    const { issues, template } = validateTemplateReport({
      version: 1,
      nodes: [
        { id: "c", label: "Plan", kind: "chart", x: 0, y: 0, w: 700, h: 500, axes: { x: { bands: ["Now", "Next", "now"] }, y: { label: "Value" } } },
        { id: "a", label: "A", kind: "chart-point", parentId: "c", at: { y: 0.5 } },
        { id: "b", label: "B", kind: "chart-point", parentId: "c", at: { x: "Next", y: 0.5 } },
      ],
      edges: [],
    });
    expect(issues.map((i) => [i.path, i.message])).toEqual([
      ["/nodes/0/axes/x/bands/2", 'There is a column called "now" already, and a box says by name which it is in, so this one became "now 2".'],
      ["/nodes/1/at", 'It doesn\'t say its x, so it was put at "Now".'],
    ]);
    // What it wrote is right, so the next reading has nothing to say.
    expect(validateTemplateReport(template).issues).toEqual([]);
  });

  it("says that a topic's second branch became a link", () => {
    const topic = (id: string) => ({ id, label: id, kind: "mind-topic" });
    const branch = (id: string, source: string, target: string) => ({ id, source, target, label: "", relation: "mind-branch" });
    const { issues, template } = validateTemplateReport({
      version: 1,
      nodes: [...["m", "a", "b", "c"].map(topic), { id: "s", label: "S", kind: "service" }],
      edges: [branch("1", "m", "a"), branch("2", "m", "b"), branch("3", "a", "c"), branch("4", "b", "c"), branch("5", "c", "s")],
    });
    expect(issues.map((i) => [i.path, i.message])).toEqual([
      ["/edges/3/relation", '"c" is under "a" already, and a topic is in one place, so this line became a link.'],
      ["/edges/4/relation", "A branch joins two topics of one map, so this became a plain line."],
    ]);
    expect(template.edges.map((e) => e.relation)).toEqual(["mind-branch", "mind-branch", "mind-branch", "mind-link", undefined]);
    expect(validateTemplateReport(template).issues).toEqual([]);
  });
});
