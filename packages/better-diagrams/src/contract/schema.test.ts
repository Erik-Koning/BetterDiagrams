import { describe, expect, it } from "vitest";
import {
  EDGE_KEYS,
  EXAMPLE_TEMPLATE,
  NODE_KEYS,
  buildSystemPrompt,
  fromReactFlow,
  ownVocabulary,
  parseLlmTemplate,
  scaleZoneMembers,
  templateBounds,
  toReactFlow,
  validateTemplate,
  type DiagramTemplate,
} from "./schema";
import { validateTemplateReport } from "./validation-report";
import { buildSequencePrompt, validateSequence } from "./sequence";

const node = (over: Record<string, unknown> = {}) => ({
  id: "n",
  label: "N",
  kind: "service",
  icon: "box",
  description: "",
  parentId: null,
  x: 0,
  y: 0,
  w: 170,
  h: 76,
  ...over,
});

describe("validateTemplate", () => {
  it("throws only when there is no nodes array", () => {
    expect(() => validateTemplate({})).toThrow(/nodes/);
    expect(() => validateTemplate(null)).toThrow(/nodes/);
    expect(validateTemplate({ nodes: [] })).toEqual({ version: 1, nodes: [], edges: [] });
  });

  it("repairs unknown kinds and icons instead of failing", () => {
    const t = validateTemplate({ nodes: [node({ kind: "wormhole", icon: "banana" })] });
    expect(t.nodes[0].kind).toBe("service");
    expect(t.nodes[0].icon).toBe("none");
  });

  it("keeps unknown kinds and icons where the caller writes the document back", () => {
    const raw = { nodes: [node({ kind: "wormhole", icon: "banana" })] };
    expect(validateTemplate(raw, { keepUnknown: true }).nodes[0]).toMatchObject({ kind: "wormhole", icon: "banana" });
    const told: string[] = [];
    validateTemplate(raw, { keepUnknown: (own) => told.push(...own.notes) });
    expect(told).toEqual([
      'The kind "wormhole" isn\'t known here: it is kept as written, and drawn as a plain card.',
      'The icon "banana" isn\'t known here: it is kept as written, and draws nothing.',
    ]);
    expect(ownVocabulary({ nodes: [node({ kind: "databse" })] }).notes[0]).toContain('(did you mean "database"?)');
    // The report doesn't call kept what is kept.
    expect(validateTemplateReport(raw, { keepUnknown: true }).issues).toEqual([]);
    expect(validateTemplateReport(raw).issues).toHaveLength(2);
  });

  it("accepts kinds and icons contributed by a registry", () => {
    const t = validateTemplate(
      { nodes: [node({ kind: "lambda", icon: "sparkle" })] },
      { knownKinds: ["lambda"], knownIcons: ["sparkle"] },
    );
    expect(t.nodes[0].kind).toBe("lambda");
    expect(t.nodes[0].icon).toBe("sparkle");
  });

  it("suffixes duplicate ids rather than dropping nodes", () => {
    const t = validateTemplate({ nodes: [node({ id: "a" }), node({ id: "a" }), node({ id: "a" })] });
    expect(t.nodes.map((n) => n.id)).toEqual(["a", "a_2", "a_3"]);
  });

  it("nulls a parentId that points at a missing node", () => {
    const t = validateTemplate({ nodes: [node({ id: "a", parentId: "ghost" })] });
    expect(t.nodes[0].parentId).toBeNull();
  });

  // Inverted from the original rule: any node may parent. A child of a
  // non-container kind is that node's drill-in detail (its next C4 level).
  it("keeps a parentId that points at a non-container", () => {
    const t = validateTemplate({
      nodes: [node({ id: "svc", kind: "service" }), node({ id: "b", parentId: "svc" })],
    });
    expect(t.nodes.find((n) => n.id === "b")!.parentId).toBe("svc");
  });

  it("nulls a self-parent", () => {
    const t = validateTemplate({ nodes: [node({ id: "g", kind: "group", parentId: "g" })] });
    expect(t.nodes[0].parentId).toBeNull();
  });

  // The original implementation only guarded traversal with a depth counter,
  // which stopped the hang but left an unrenderable document behind.
  it("breaks a two-node parent cycle and leaves a valid forest", () => {
    const t = validateTemplate({
      nodes: [
        node({ id: "a", kind: "group", parentId: "b" }),
        node({ id: "b", kind: "group", parentId: "a" }),
      ],
    });
    const roots = t.nodes.filter((n) => n.parentId === null);
    expect(roots).toHaveLength(1);
    expect(hasCycle(t)).toBe(false);
  });

  it("breaks a three-node parent cycle", () => {
    const t = validateTemplate({
      nodes: [
        node({ id: "a", kind: "group", parentId: "b" }),
        node({ id: "b", kind: "group", parentId: "c" }),
        node({ id: "c", kind: "group", parentId: "b" }),
      ],
    });
    expect(hasCycle(t)).toBe(false);
  });

  it("keeps a legitimate deep nesting intact", () => {
    const t = validateTemplate({
      nodes: [
        node({ id: "outer", kind: "group" }),
        node({ id: "inner", kind: "group", parentId: "outer" }),
        node({ id: "leaf", parentId: "inner" }),
      ],
    });
    expect(t.nodes.find((n) => n.id === "inner")!.parentId).toBe("outer");
    expect(t.nodes.find((n) => n.id === "leaf")!.parentId).toBe("inner");
  });

  it("drops edges that reference missing nodes, but keeps self-loops", () => {
    const t = validateTemplate({
      nodes: [node({ id: "a" }), node({ id: "b" })],
      edges: [
        { id: "ok", source: "a", target: "b" },
        { id: "ghost", source: "a", target: "nope" },
        // A retry arrow: source === target is legal flow-chart vocabulary.
        { id: "self", source: "a", target: "a" },
      ],
    });
    expect(t.edges.map((e) => e.id)).toEqual(["ok", "self"]);
  });

  it("clamps labelT and defaults bad edge styles", () => {
    const t = validateTemplate({
      nodes: [node({ id: "a" }), node({ id: "b" })],
      edges: [{ id: "e", source: "a", target: "b", labelT: 99, style: "zigzag", color: "puce" }],
    });
    expect(t.edges[0].labelT).toBe(0.85);
    expect(t.edges[0].style).toBe("solid");
    expect(t.edges[0].color).toBe("slate");
  });

  it("substitutes defaults for NaN and missing geometry", () => {
    const t = validateTemplate({
      nodes: [{ id: "a", kind: "group", x: "abc", y: undefined, w: null, h: NaN }],
    });
    expect(t.nodes[0]).toMatchObject({ x: 0, y: 0, w: 320, h: 240 });
  });

  it("round-trips meta untouched", () => {
    const t = validateTemplate({ nodes: [], meta: { title: "X", ownerId: 7 } });
    expect(t.meta).toEqual({ title: "X", ownerId: 7 });
  });
});

describe("parseLlmTemplate", () => {
  it("strips markdown fences", () => {
    const reply = '```json\n{"version":1,"nodes":[{"id":"a","kind":"service"}],"edges":[]}\n```';
    expect(parseLlmTemplate(reply).nodes[0].id).toBe("a");
  });

  it("ignores prose around the JSON object", () => {
    const reply = 'Sure! Here you go:\n{"version":1,"nodes":[{"id":"a"}],"edges":[]}\nHope that helps.';
    expect(parseLlmTemplate(reply).nodes).toHaveLength(1);
  });

  it("heals lightly damaged JSON instead of rejecting it", () => {
    expect(parseLlmTemplate('{"nodes": [}').nodes).toHaveLength(0);
  });

  it("salvages a reply cut off by max_tokens", () => {
    // A truncated reply parses to whatever survived — visibly incomplete on
    // the canvas, which beats an error the user can't act on.
    expect(parseLlmTemplate('{"version":1,"nodes":[{"id":"a"').nodes[0].id).toBe("a");
  });

  it("reports unhealable damage with position and cause", () => {
    expect(() => parseLlmTemplate('{"kind":"client","icon":y React 18+ app"}')).toThrow(
      /Unreadable JSON at line 1.*re-copy/s,
    );
  });

  it("reports a reply with no JSON at all", () => {
    expect(() => parseLlmTemplate("I cannot help with that.")).toThrow(/No JSON object/);
  });
});

describe("React Flow round-trip", () => {
  it("preserves the document through toReactFlow → fromReactFlow", () => {
    // What the editor holds: the example as validation leaves it, boxes grown to their names.
    const doc = validateTemplate(EXAMPLE_TEMPLATE);
    const { nodes, edges } = toReactFlow(doc);
    const back = fromReactFlow(nodes, edges, { meta: doc.meta });

    expect(back.nodes).toHaveLength(doc.nodes.length);
    expect(back.edges).toHaveLength(doc.edges.length);
    expect(back.meta).toEqual(doc.meta);

    for (const original of doc.nodes) {
      const result = back.nodes.find((n) => n.id === original.id)!;
      expect(result).toMatchObject({
        label: original.label,
        kind: original.kind,
        icon: original.icon,
        description: original.description,
        parentId: original.parentId,
        x: original.x,
        y: original.y,
        w: original.w,
        h: original.h,
      });
    }
    for (const original of EXAMPLE_TEMPLATE.edges) {
      expect(back.edges.find((e) => e.id === original.id)).toMatchObject({
        source: original.source,
        target: original.target,
        label: original.label,
        style: original.style,
        color: original.color,
      });
    }
  });

  it("emits parents before children so sub-flows lay out", () => {
    const { nodes } = toReactFlow(EXAMPLE_TEMPLATE);
    const seen = new Set<string>();
    for (const n of nodes) {
      if (n.parentId) expect(seen.has(n.parentId)).toBe(true);
      seen.add(n.id);
    }
  });

  it("does not pin children inside their parent", () => {
    // `extent: "parent"` would make it impossible to drag a node out of a group.
    const { nodes } = toReactFlow(EXAMPLE_TEMPLATE);
    const child = nodes.find((n) => n.id === "api")!;
    expect(child.parentId).toBe("vpc");
    expect("extent" in child).toBe(false);
  });

  it("maps container and annotation kinds to the right renderers", () => {
    const { nodes } = toReactFlow(EXAMPLE_TEMPLATE);
    expect(nodes.find((n) => n.id === "vpc")!.type).toBe("group");
    expect(nodes.find((n) => n.id === "note")!.type).toBe("annotation");
    expect(nodes.find((n) => n.id === "api")!.type).toBe("shape");
  });

  it("reads dimensions from measured state when width/height are absent", () => {
    // This is what live React Flow state looks like after the DOM is measured.
    const back = fromReactFlow(
      [
        {
          id: "a",
          type: "shape",
          position: { x: 5, y: 6 },
          measured: { width: 201, height: 88 },
          data: { label: "A", kind: "service", icon: "box", description: "" },
        },
      ],
      [],
    );
    expect(back.nodes[0]).toMatchObject({ w: 201, h: 88, x: 5, y: 6 });
  });

  it("prefers an explicit width over a stale measured value", () => {
    const back = fromReactFlow(
      [
        {
          id: "a",
          type: "shape",
          position: { x: 0, y: 0 },
          width: 300,
          measured: { width: 170, height: 76 },
          data: { label: "A", kind: "service", icon: "box", description: "" },
        },
      ],
      [],
    );
    expect(back.nodes[0].w).toBe(300);
  });
});

describe("templateBounds", () => {
  it("resolves child coordinates through the parent chain", () => {
    const t = validateTemplate({
      nodes: [
        node({ id: "g", kind: "group", x: 100, y: 100, w: 400, h: 400 }),
        node({ id: "c", parentId: "g", x: 50, y: 50, w: 100, h: 100 }),
      ],
    });
    const b = templateBounds(t);
    expect(b).toEqual({ minX: 100, minY: 100, maxX: 500, maxY: 500 });
  });

  it("returns a zero box for an empty diagram", () => {
    expect(templateBounds({ version: 1, nodes: [], edges: [] })).toEqual({
      minX: 0,
      minY: 0,
      maxX: 0,
      maxY: 0,
    });
  });
});

describe("language model kinds", () => {
  it("are first-class vocabulary the validator accepts as authored", () => {
    const t = validateTemplate({
      version: 1,
      nodes: [
        { id: "r", label: "Intent router", kind: "lm-small", description: "Phi-3 mini" },
        { id: "s", label: "Summariser", kind: "lm-medium", description: "Llama 3 8B" },
        { id: "a", label: "Planning agent", kind: "llm", description: "Claude Opus 5" },
      ],
      edges: [],
    });
    // Not coerced to `service` — the weight class is the point.
    expect(t.nodes.map((n) => n.kind)).toEqual(["lm-small", "lm-medium", "llm"]);
  });

  it("are offered to the model, without naming a cloud to do it", () => {
    const prompt = buildSystemPrompt();
    expect(prompt).toContain("lm-small|lm-medium|llm");
    expect(prompt).toContain("LANGUAGE MODELS:");
    // The base prompt stays provider-neutral: the cross-reference to a cloud's
    // own model service must not name kinds this prompt hasn't offered.
    expect(prompt).not.toContain("azure-openai");
    expect(prompt).not.toContain("aws-bedrock");
    expect(prompt).not.toContain("gcp-vertex-ai");
  });
});

describe("buildSystemPrompt", () => {
  it("advertises exactly the vocabulary the validator accepts", () => {
    const prompt = buildSystemPrompt();
    for (const kind of ["service", "database", "group", "text"]) {
      expect(prompt).toContain(kind);
    }
  });

  it("includes registry-contributed kinds so extensions are LLM-authorable", () => {
    const prompt = buildSystemPrompt({ kinds: ["lambda", "s3"] });
    expect(prompt).toContain("lambda");
    expect(prompt).toContain("s3");
  });

  it("appends domain rules verbatim", () => {
    expect(buildSystemPrompt({ extraRules: "- Always put the CDN first." })).toContain(
      "- Always put the CDN first.",
    );
  });

  // The unscoped prompt is what a user gets before they have said which cloud
  // they are on. It must not answer that question for them: a concrete
  // provider in the zone skeleton reads as "start here", and the model does.
  it("names no cloud when the prompt is unscoped", () => {
    const prompt = buildSystemPrompt();
    expect(prompt).not.toContain('"provider":"azure"');
    expect(prompt).not.toContain('"providers":["azure"]');
    expect(prompt).not.toContain('providers:["aws"]');
    // The zone skeleton shows the enum instead, like every other field.
    expect(prompt).toContain('"providers":["azure|aws|gcp|onprem|k8s|saas"]');
  });

  it("points the examples at the clouds it was scoped to", () => {
    const prompt = buildSystemPrompt({ exampleProviders: ["gcp", "aws"] });
    expect(prompt).toContain('"providers":["gcp"],"provider":"gcp"');
    expect(prompt).toContain('providers:["gcp"]');
    expect(prompt).toContain('providers:["aws"]');
    expect(prompt).not.toContain('"provider":"azure"');
  });

  it("a single scoped cloud gets the skeleton but no cross-cloud example", () => {
    const prompt = buildSystemPrompt({ exampleProviders: ["azure"] });
    expect(prompt).toContain('"providers":["azure"],"provider":"azure"');
    expect(prompt).toContain("one node per provider's equivalent service");
  });
});

/** Detect any remaining parent cycle — the invariant every consumer relies on. */
function hasCycle(t: DiagramTemplate): boolean {
  const byId = new Map(t.nodes.map((n) => [n.id, n]));
  for (const start of t.nodes) {
    const seen = new Set<string>([start.id]);
    let cursor = start.parentId ? byId.get(start.parentId) : undefined;
    while (cursor) {
      if (seen.has(cursor.id)) return true;
      seen.add(cursor.id);
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
  }
  return false;
}

describe("lifecycle stages: stubbed and dark", () => {
  const node = (status: string) => ({
    id: "n",
    label: "N",
    kind: "service",
    icon: "box",
    description: "",
    parentId: null,
    status,
    x: 0,
    y: 0,
    w: 170,
    h: 76,
  });

  it("persists every stage that is written, active too", () => {
    for (const status of ["stubbed", "dark", "active"]) {
      const t = validateTemplate({ version: 1, nodes: [node(status)], edges: [] });
      expect(t.nodes[0].status).toBe(status);
    }
  });

  it("advertises the full vocabulary in both generated prompts", () => {
    const expected = "proposed|planned|stubbed|dark|active|deprecated|retired";
    expect(buildSystemPrompt()).toContain(expected);
    expect(buildSequencePrompt()).toContain(expected);
    // And the participant skeleton actually carries the field — the validator
    // accepted status all along, but the model was never told.
    expect(buildSequencePrompt()).toContain('"status"');
  });

  it("round-trips a stubbed participant through sequence validation", () => {
    const seq = validateSequence({
      version: 1,
      participants: [{ id: "p", label: "P", kind: "service", status: "dark" }],
      messages: [],
    });
    expect(seq.participants[0].status).toBe("dark");
  });
});

describe("scaleZoneMembers", () => {
  const zone = (over: Record<string, unknown> = {}) => ({
    id: "z",
    label: "Zone",
    shape: "rounded" as const,
    x: 100,
    y: 100,
    w: 400,
    h: 300,
    providers: ["aws"],
    provider: "aws",
    ...over,
  });
  const base = (): DiagramTemplate =>
    ({
      version: 1,
      zones: [zone()],
      nodes: [
        node({ id: "a", zoneId: "z", x: 150, y: 150, w: 170, h: 76 }),
        node({ id: "out", zoneId: null, x: 800, y: 800 }),
      ],
      edges: [{ id: "e1", source: "a", target: "out", label: "", style: "solid", color: "sky" }],
    }) as DiagramTemplate;
  const before = { x: 100, y: 100, w: 400, h: 300 };

  it("scales member positions and sizes per axis", () => {
    // Width doubles, height halves.
    const after = { x: 100, y: 100, w: 800, h: 150 };
    const out = scaleZoneMembers(base(), "z", before, after);
    const a = out.nodes.find((n) => n.id === "a")!;
    expect(a.x).toBe(100 + (150 - 100) * 2);
    expect(a.y).toBe(100 + (150 - 100) * 0.5);
    expect(a.w).toBe(340);
    expect(a.h).toBe(52); // 38 clamped up to the shape minimum
    expect(out.zones![0]).toMatchObject(after);
  });

  it("anchors on the new origin when the box moved (left-handle resize)", () => {
    const after = { x: 0, y: 100, w: 500, h: 300 };
    const out = scaleZoneMembers(base(), "z", before, after);
    const a = out.nodes.find((n) => n.id === "a")!;
    expect(a.x).toBe(0 + (150 - 100) * 1.25);
    expect(a.y).toBe(150); // y axis untouched
  });

  it("clamps sizes per kind class, honoring custom kind options", () => {
    const doc: DiagramTemplate = {
      ...base(),
      nodes: [
        node({ id: "g", kind: "group", zoneId: "z", x: 120, y: 120, w: 320, h: 240 }),
        node({ id: "t", kind: "text", zoneId: "z", x: 130, y: 130, w: 300, h: 60 }),
        node({ id: "pod", kind: "pod", zoneId: "z", x: 140, y: 140, w: 200, h: 150 }),
      ],
    };
    const after = { x: 100, y: 100, w: 40, h: 30 }; // 0.1x both axes
    const out = scaleZoneMembers(doc, "z", before, after, { containerKinds: ["group", "pod"] });
    const byId = new Map(out.nodes.map((n) => [n.id, n]));
    expect(byId.get("g")).toMatchObject({ w: 160, h: 120 });
    expect(byId.get("t")).toMatchObject({ w: 80, h: 28 });
    expect(byId.get("pod")).toMatchObject({ w: 160, h: 120 }); // custom container kind
  });

  it("scales descendants' relative offsets without double-shifting", () => {
    const doc: DiagramTemplate = {
      ...base(),
      nodes: [
        node({ id: "g", kind: "group", zoneId: "z", x: 150, y: 150, w: 320, h: 240 }),
        node({ id: "child", parentId: "g", x: 40, y: 30, w: 170, h: 76 }),
        node({ id: "grand", parentId: "child", x: 10, y: 8, w: 170, h: 76 }),
      ],
    };
    const after = { x: 100, y: 100, w: 800, h: 600 }; // 2x both
    const out = scaleZoneMembers(doc, "z", before, after);
    const byId = new Map(out.nodes.map((n) => [n.id, n]));
    expect(byId.get("g")).toMatchObject({ x: 200, y: 200, w: 640, h: 480 });
    // Children keep parent-relative coords, scaled — not shifted by the zone.
    expect(byId.get("child")).toMatchObject({ x: 80, y: 60, w: 340, h: 152 });
    expect(byId.get("grand")).toMatchObject({ x: 20, y: 16 });
  });

  it("leaves non-members, other zones, and edges untouched; locked members scale", () => {
    const doc: DiagramTemplate = {
      ...base(),
      zones: [zone(), zone({ id: "other", x: 900, y: 900 })],
      nodes: [
        node({ id: "a", zoneId: "z", locked: true, x: 150, y: 150 }),
        node({ id: "out", zoneId: null, x: 800, y: 800 }),
      ],
    };
    const after = { x: 100, y: 100, w: 800, h: 600 };
    const out = scaleZoneMembers(doc, "z", before, after);
    expect(out.nodes.find((n) => n.id === "out")).toEqual(doc.nodes[1]);
    expect(out.zones![1]).toEqual(doc.zones![1]);
    expect(out.edges).toBe(doc.edges);
    expect(out.nodes.find((n) => n.id === "a")!.x).toBe(200); // locked scales too
  });

  it("an explicit memberIds list overrides stale zoneId membership", () => {
    const doc = base();
    // Pretend the derive already stripped a's zoneId mid-drag.
    doc.nodes = doc.nodes.map((n) => (n.id === "a" ? { ...n, zoneId: null } : n));
    const after = { x: 100, y: 100, w: 800, h: 300 };
    const out = scaleZoneMembers(doc, "z", before, after, { memberIds: ["a"] });
    expect(out.nodes.find((n) => n.id === "a")!.x).toBe(200);
  });

  it("passes a degenerate axis through instead of producing NaN", () => {
    const out = scaleZoneMembers(base(), "z", { ...before, w: 0 }, { x: 100, y: 100, w: 800, h: 600 });
    const a = out.nodes.find((n) => n.id === "a")!;
    expect(a.x).toBe(150); // x axis untouched
    expect(a.y).toBe(200); // y axis still scales
    expect(Number.isFinite(a.w)).toBe(true);
  });

  it("returns the same reference when there is nothing to do", () => {
    const doc = base();
    expect(scaleZoneMembers(doc, "nope", before, before)).toBe(doc);
    const memberless: DiagramTemplate = { ...doc, nodes: [doc.nodes[1]] };
    expect(scaleZoneMembers(memberless, "z", before, before)).toBe(memberless);
  });

  it("writes the zone box and keeps polygon points byte-identical", () => {
    const points: [number, number][] = [
      [0, 0.25],
      [0.5, 0],
      [1, 0.25],
      [1, 1],
      [0, 1],
    ];
    const doc: DiagramTemplate = { ...base(), zones: [zone({ shape: "polygon", points })] };
    const after = { x: 50, y: 50, w: 800, h: 600 };
    const out = scaleZoneMembers(doc, "z", before, after);
    expect(out.zones![0]).toMatchObject(after);
    expect(out.zones![0].points).toBe(points);
  });
});

describe("the `data` bag", () => {
  const node = (id: string, over: Record<string, unknown> = {}) => ({
    id, label: id, kind: "service", icon: "box", description: "", parentId: null, x: 0, y: 0, w: 170, h: 76, ...over,
  });

  it("is a known key on both nodes and edges", () => {
    expect(NODE_KEYS).toContain("data");
    expect(EDGE_KEYS).toContain("data");
  });

  it("round-trips a plain object untouched and drops anything else", () => {
    const doc = validateTemplate({
      version: 1,
      nodes: [
        node("a", { data: { sfObject: "Account", custom: false, fields: { Name: { type: "string" } } } }),
        node("b", { data: [] }),
        node("c", { data: "nope" }),
        node("d", { data: {} }),
        node("e", { data: { keep: 1, gone: undefined } }),
      ],
      edges: [
        { id: "ab", source: "a", target: "b", label: "", style: "solid", color: "slate", data: { cascadeDelete: true, relationshipName: "Contacts" } },
        { id: "bc", source: "b", target: "c", label: "", style: "solid", color: "slate", data: null },
      ],
    });
    expect(doc.nodes[0].data).toEqual({ sfObject: "Account", custom: false, fields: { Name: { type: "string" } } });
    expect("data" in doc.nodes[1]).toBe(false);
    expect("data" in doc.nodes[2]).toBe(false);
    expect("data" in doc.nodes[3]).toBe(false);
    expect(doc.nodes[4].data).toEqual({ keep: 1 });
    expect(doc.edges[0].data).toEqual({ cascadeDelete: true, relationshipName: "Contacts" });
    expect("data" in doc.edges[1]).toBe(false);
  });

  it("is a copy, so a later edit never reaches the caller's object", () => {
    const bag = { x: 1 };
    const doc = validateTemplate({ version: 1, nodes: [node("a", { data: bag })], edges: [] });
    expect(doc.nodes[0].data).not.toBe(bag);
    expect(doc.nodes[0].data).toEqual(bag);
  });

  it("survives the React Flow round trip", () => {
    const doc = validateTemplate({
      version: 1,
      nodes: [node("a", { data: { k: "v" } }), node("b")],
      edges: [{ id: "ab", source: "a", target: "b", label: "", style: "solid", color: "slate", data: { rule: "restrict" } }],
    });
    const rf = toReactFlow(doc);
    expect(rf.nodes.find((n) => n.id === "a")!.data.data).toEqual({ k: "v" });
    expect(rf.edges[0].data.data).toEqual({ rule: "restrict" });
    const back = fromReactFlow(rf.nodes, rf.edges, { base: doc });
    expect(back.nodes[0].data).toEqual({ k: "v" });
    expect(back.edges[0].data).toEqual({ rule: "restrict" });
    expect(back).toEqual(doc);
  });
});

describe("task fields", () => {
  const base = { id: "t", label: "Build login", kind: "task", x: 0, y: 0 };

  it("keeps a task's people, estimate and done flag, normalised", () => {
    const t = validateTemplate({
      version: 1,
      nodes: [{ ...base, assignees: [" Ana ", "Ravi", "Ana", ""], storyPoints: "3", done: true }],
      edges: [],
    });
    expect(t.nodes[0]).toMatchObject({ kind: "task", assignees: ["Ana", "Ravi"], storyPoints: 3, done: true });
    expect(NODE_KEYS).toEqual(expect.arrayContaining(["assignees", "storyPoints", "done"]));
  });

  it("stores none of them at their defaults, so an old document round-trips byte-identical", () => {
    const t = validateTemplate({
      version: 1,
      nodes: [{ ...base, assignees: [], storyPoints: -2, done: false }, { ...base, id: "u", storyPoints: "lots" }],
      edges: [],
    });
    for (const n of t.nodes) {
      expect(n).not.toHaveProperty("assignees");
      expect(n).not.toHaveProperty("storyPoints");
      expect(n).not.toHaveProperty("done");
    }
  });

  it("accepts a lone name for assignees and zero points", () => {
    const t = validateTemplate({ version: 1, nodes: [{ ...base, assignees: "Ana", storyPoints: 0 }], edges: [] });
    expect(t.nodes[0]).toMatchObject({ assignees: ["Ana"], storyPoints: 0 });
  });

  it("survives the trip through React Flow", () => {
    const t = validateTemplate({
      version: 1,
      nodes: [{ ...base, assignees: ["Ana"], storyPoints: 5, done: true }],
      edges: [],
    });
    const rf = toReactFlow(t);
    expect(fromReactFlow(rf.nodes, rf.edges, { base: t })).toEqual(t);
  });

  it("keeps a start date on a task, normalised, and nowhere else", () => {
    const t = validateTemplate({
      version: 1,
      nodes: [
        { ...base, date: "2026-05-01", startDate: "2026-4-6" },
        { ...base, id: "m", kind: "milestone", date: "2026-05-01", startDate: "2026-04-06" },
        { ...base, id: "u", startDate: "soon" },
      ],
      edges: [],
    });
    expect(t.nodes.map((n) => n.startDate)).toEqual(["2026-04-06", undefined, undefined]);
    expect(t.nodes[1]).not.toHaveProperty("startDate");
    const rf = toReactFlow(t);
    expect(fromReactFlow(rf.nodes, rf.edges, { base: t })).toEqual(t);
  });

  it("is described to the model, and the Task flow focus steers toward a plan", () => {
    expect(buildSystemPrompt()).toContain('TASKS: "task" = a unit of work');
    expect(buildSystemPrompt()).not.toContain("TASK FLOW:");
    expect(buildSystemPrompt({ focus: "tasks" })).toContain("TASK FLOW:");
    expect(buildSystemPrompt({ focus: "tasks" })).toContain('"startDate"');
    expect(buildSystemPrompt({ focus: "tasks" })).toContain('"arrange":"roadmap"');
  });
});

describe("a node's background (fillColor + opacity)", () => {
  const one = (over: Record<string, unknown>) =>
    validateTemplate({ nodes: [node(over)], edges: [] }).nodes[0]!;
  const frame = (over: Record<string, unknown>) => one({ kind: "group", w: 400, h: 300, ...over });

  it("reads the same colour forms on a box and on a frame, with any alpha kept apart as opacity", () => {
    for (const make of [one, frame]) {
      expect(make({ fillColor: "#FDE68A" })).toMatchObject({ fillColor: "#fde68a" });
      expect(make({ fillColor: "#fde68a" }).opacity).toBeUndefined();
      expect(make({ fillColor: "#fd8" })).toMatchObject({ fillColor: "#ffdd88" });
      expect(make({ fillColor: "#fde68a/40" })).toMatchObject({ fillColor: "#fde68a", opacity: 0.4 });
      expect(make({ fillColor: "#fde68a80" }).opacity).toBeCloseTo(128 / 255);
      // An explicit opacity beats an alpha carried on the colour.
      expect(make({ fillColor: "#fde68a/40", opacity: 0.7 })).toMatchObject({ opacity: 0.7 });
      // Solid is the default, so never stored.
      expect(make({ fillColor: "#fde68a", opacity: 1 }).opacity).toBeUndefined();
      expect(make({ fillColor: "not a colour" }).fillColor).toBeUndefined();
    }
  });

  it("drops a card's opacity when it has no background for it to set", () => {
    expect(one({ opacity: 0.4 }).opacity).toBeUndefined();
    expect(one({ fillColor: "#fde68a", opacity: 0.4 }).opacity).toBe(0.4);
  });

  it("keeps a frame's tint from its colour exactly as before when it has no fillColor", () => {
    expect(frame({ color: "#8b5cf6", opacity: 0.4 })).toMatchObject({ color: "#8b5cf6", opacity: 0.4 });
    expect(frame({ color: "#8b5cf6/40" })).toMatchObject({ color: "#8b5cf6", opacity: 0.4 });
    // With a fill of its own, the frame colour's alpha is not the fill's.
    expect(frame({ color: "#8b5cf6/40", fillColor: "#fde68a" }).opacity).toBeUndefined();
  });

  it("survives the canvas round-trip", () => {
    const doc = validateTemplate({
      nodes: [node({ fillColor: "#fde68a", opacity: 0.5 }), node({ id: "g", kind: "group", w: 400, h: 300, fillColor: "#bae6fd" })],
      edges: [],
    });
    const { nodes, edges } = toReactFlow(doc);
    const back = validateTemplate(fromReactFlow(nodes, edges));
    expect(back.nodes.find((n) => n.id === "n")).toMatchObject({ fillColor: "#fde68a", opacity: 0.5 });
    expect(back.nodes.find((n) => n.id === "g")).toMatchObject({ fillColor: "#bae6fd" });
  });

  it("is a known node key, and the prompt teaches it", () => {
    expect(NODE_KEYS).toContain("fillColor");
    expect(buildSystemPrompt()).toContain('"fillColor"');
  });
});
