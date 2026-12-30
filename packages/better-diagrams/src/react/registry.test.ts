import { OPENING_KINDS, frameKindOf } from "../contract/open-frames";
import { describe, expect, it } from "vitest";
import { createRegistry as resolveRegistry } from "./create-registry";
import { kindDef, iconPaths, providerDef, registryValidateOptions, zoneFill, zoneInk } from "./registry-types";
import { silhouettePath } from "./shapes";
import { LIGHT_THEME, themeToStyle } from "./theme";
import {
  emitTemplate,
  renderTemplateToC4Puml,
  renderTemplateToMermaid,
  renderTemplateToSvg,
  DARK_EXPORT_PALETTE,
  LIGHT_EXPORT_PALETTE,
} from "./exporters";
import {
  EXAMPLE_TEMPLATE,
  EXAMPLE_ZONED_TEMPLATE,
  ICON_NAMES,
  KIND_SHAPES,
  validateTemplate,
  type DiagramTemplate,
} from "../contract/schema";
import { BUILTIN_ICON_PATHS } from "./icons";

/**
 * The icon set lives in two halves that must agree: the GLYPHS in
 * `react/icons.tsx` (what the picker offers and what the exporters stroke)
 * and the NAMES in `contract/schema.ts` (what validation, the schema lint and
 * the LLM prompt accept). A glyph missing from the enum lints as an unknown
 * icon on a document that renders perfectly; a name with no glyph is a
 * picker entry that draws nothing. Neither is caught by the compiler, since
 * one side is a string record and the other a const tuple.
 */
describe("the icon set", () => {
  it("has exactly one glyph per name, and one name per glyph", () => {
    const glyphs = Object.keys(BUILTIN_ICON_PATHS).sort();
    // "none" is a name with no glyph on purpose — it is how a node opts out.
    const named = ICON_NAMES.filter((n) => n !== "none").sort();
    expect(glyphs).toEqual(named);
    expect(ICON_NAMES[0]).toBe("none");
  });

  it("draws every glyph as non-empty 24x24 path data", () => {
    for (const [name, paths] of Object.entries(BUILTIN_ICON_PATHS)) {
      expect(paths.length, `${name} has no paths`).toBeGreaterThan(0);
      for (const d of paths) {
        // A leading ABSOLUTE move is what makes a subpath independent —
        // without it a path continues wherever the previous one ended and the
        // glyph grows a stray connecting line.
        const start = /^M\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/.exec(d);
        expect(start, `${name}: "${d}" does not start with an absolute move`).toBeTruthy();
        // That first point inside the box the viewBox declares. Later numbers
        // are deltas on relative commands (`c`, `a`, `h`…) and are legitimately
        // negative, so only the anchor is worth pinning — a glyph anchored
        // outside the box looks fine on screen (SVG does not clip) and is
        // cropped in the Canvas2D export, which sizes its icon box exactly.
        for (const n of start!.slice(1)) {
          expect(Number(n), `${name}: anchor ${n} outside 0..24`).toBeGreaterThanOrEqual(0);
          expect(Number(n), `${name}: anchor ${n} outside 0..24`).toBeLessThanOrEqual(24);
        }
      }
    }
  });

  it("offers every name in the picker's list", () => {
    expect(resolveRegistry().iconNames.sort()).toEqual([...ICON_NAMES].sort());
  });
});

describe("cloud component icons", () => {
  const iconOf = (id: string) => kindDef(resolveRegistry(), id).icon;

  it("tells the three shapes of GCP compute apart", () => {
    // The whole point of the per-service layer: a VM, a function, a
    // serverless container and a cluster used to be one bolt and one gear.
    const compute = ["gcp-compute", "gcp-functions", "gcp-cloud-run", "gcp-gke"].map(iconOf);
    expect(new Set(compute).size).toBe(compute.length);
    expect(iconOf("gcp-compute")).toBe("server");
    expect(iconOf("gcp-functions")).toBe("bolt");
    expect(iconOf("gcp-cloud-run")).toBe("box");
    expect(iconOf("gcp-gke")).toBe("grid");
  });

  it("gives the same thing the same glyph across clouds", () => {
    for (const group of [
      ["aws-ec2", "azure-vm", "gcp-compute"],
      ["aws-eks", "azure-aks", "gcp-gke"],
      ["aws-lambda", "azure-functions", "gcp-functions"],
      ["aws-s3", "azure-blob", "gcp-storage"],
      // Cloud Run and Container Apps are the same product idea filed under
      // different roles; the icon is what makes them read alike.
      ["gcp-cloud-run", "azure-container-apps"],
    ]) {
      expect(new Set(group.map(iconOf)).size, group.join(" / ")).toBe(1);
    }
  });

  it("does not confuse a load balancer with an API front door", () => {
    expect(iconOf("gcp-load-balancing")).not.toBe(iconOf("gcp-api-gateway"));
  });

  it("still resolves every cloud kind to a glyph that exists", () => {
    const r = resolveRegistry();
    for (const id of r.kindOrder) {
      const icon = kindDef(r, id).icon;
      expect(r.iconNames, `${id} uses an unregistered icon "${icon}"`).toContain(icon);
    }
  });
});

describe("resolveRegistry", () => {
  it("returns the built-ins when given nothing", () => {
    const r = resolveRegistry();
    expect(r.kindOrder).toContain("service");
    expect(r.containerKinds).toEqual(["group", "lane", "chart", ...OPENING_KINDS.map((kind) => frameKindOf(kind)!)].sort((a, b) => r.kindOrder.indexOf(a) - r.kindOrder.indexOf(b)));
    expect(r.annotationKinds).toEqual(["text"]);
    expect(r.exporterOrder).toContain("png");
  });

  it("adds a new kind with only the fields that differ from the fallback", () => {
    const r = resolveRegistry({ nodeKinds: { lambda: { accent: "#f59e0b", icon: "bolt" } } });
    const def = kindDef(r, "lambda");
    expect(def.accent).toBe("#f59e0b");
    expect(def.icon).toBe("bolt");
    // Label is derived from the key when not supplied.
    expect(def.label).toBe("Lambda");
    expect(r.kindOrder).toContain("lambda");
  });

  it("partially overrides a built-in without erasing its other fields", () => {
    const r = resolveRegistry({ nodeKinds: { service: { accent: "#ff0000" } } });
    const def = kindDef(r, "service");
    expect(def.accent).toBe("#ff0000");
    expect(def.label).toBe("Service");
    expect(def.icon).toBe("box");
  });

  it("removes a built-in when given null", () => {
    const r = resolveRegistry({ nodeKinds: { queue: null }, exporters: { pdf: null } });
    expect(r.kindOrder).not.toContain("queue");
    expect(r.exporterOrder).not.toContain("pdf");
    expect(r.exporters.pdf).toBeUndefined();
  });

  it("orders kinds: built-ins, then cloud packs, then extensions", () => {
    const r = resolveRegistry({ nodeKinds: { zeta: {}, alpha: {} } });
    const builtins = [
      "service",
      "database",
      "queue",
      "gateway",
      "client",
      "external",
      "actor",
      "icon",
      "system",
      "table",
      "enum",
      "group",
      "text",
      "decision",
      "terminator",
      "io",
      "process",
      "subprocess",
      "document",
      "state",
      "state-frame",
      "start",
      "end",
      "event",
      "exclusive",
      "parallel",
      "inclusive",
      "lane",
      "chart",
      "task",
      "milestone",
      "metric",
      "point",
      "lm-small",
      "lm-medium",
      "llm",
    ];
    expect(r.kindOrder.slice(0, builtins.length)).toEqual(builtins);
    // The cloud pack kinds sit between built-ins and extensions.
    expect(r.kindOrder[builtins.length]).toBe("aws-lambda");
    expect(r.kindOrder.slice(-2)).toEqual(["zeta", "alpha"]);
  });

  it("registers a container extension so nesting works for it", () => {
    const r = resolveRegistry({ nodeKinds: { region: { container: true } } });
    expect(r.containerKinds).toContain("region");
  });

  it("checks C4 levels with its own frames: a box in one is on the same canvas", () => {
    const r = resolveRegistry({ nodeKinds: { region: { container: true } } });
    const doc = validateTemplate(
      {
        version: 1,
        meta: { level: "context" },
        nodes: [
          { id: "r", label: "EU", kind: "region", x: 0, y: 0, w: 400, h: 200 },
          { id: "db", label: "Orders", kind: "database", parentId: "r", x: 24, y: 48 },
        ],
        edges: [],
      },
      registryValidateOptions(r),
    );
    expect(r.lintRules["c4-level"]!.check(doc).map((i) => i.nodeIds)).toEqual([["db"]]);
  });

  it("adds and removes icons", () => {
    const r = resolveRegistry({ icons: { spark: ["M0 0 L10 10"], gear: null } });
    expect(iconPaths(r, "spark")).toEqual(["M0 0 L10 10"]);
    expect(iconPaths(r, "gear")).toBeUndefined();
    expect(r.iconNames).toContain("spark");
    expect(r.iconNames).not.toContain("gear");
  });

  it("always resolves 'none' to no glyph", () => {
    expect(iconPaths(resolveRegistry(), "none")).toBeUndefined();
  });

  it("falls back to a neutral definition for an unregistered kind", () => {
    expect(kindDef(resolveRegistry(), "never-registered").label).toBe("never-registered");
  });

  it("registers a custom exporter and lists it after the built-ins", () => {
    const r = resolveRegistry({
      exporters: {
        terraform: {
          label: "Terraform",
          run: () => ({ blob: new Blob(["x"]), filename: "main.tf" }),
        },
      },
    });
    expect(r.exporterOrder.at(-1)).toBe("terraform");
    expect(r.exporters.terraform.label).toBe("Terraform");
  });

  it("registers a custom lint rule and removes a built-in", () => {
    const r = resolveRegistry({
      lintRules: {
        "min-nodes": { label: "Minimum size", severity: "info", check: () => [] },
        "no-orphans": null,
      },
    });
    expect(r.lintRules["min-nodes"].label).toBe("Minimum size");
    expect(r.lintRules["no-orphans"]).toBeUndefined();
    expect(r.lintRules["no-cycles"]).toBeDefined();
  });

  it("registers the cloud packs as provider-tagged built-ins", () => {
    const r = resolveRegistry();
    expect(r.nodeKinds["aws-lambda"]).toMatchObject({ label: "Lambda", provider: "aws" });
    expect(r.nodeKinds["azure-cosmos"]).toMatchObject({ provider: "azure", shape: "cylinder" });
    expect(r.nodeKinds["gcp-pubsub"]).toMatchObject({ provider: "gcp", shape: "pipe" });
    // Generic kinds carry no provider tag — that's what the UI filters on.
    expect(r.nodeKinds.service.provider).toBeUndefined();
  });

  it("lets an extension override or remove a cloud kind like any builtin", () => {
    const r = resolveRegistry({
      nodeKinds: { "aws-lambda": { label: "λ" }, "gcp-cdn": null },
    });
    expect(r.nodeKinds["aws-lambda"]).toMatchObject({ label: "λ", provider: "aws" });
    expect(r.kindOrder).not.toContain("gcp-cdn");
    expect("gcp-cdn" in r.nodeKinds).toBe(false);
  });

  it("does not mutate the built-in tables across calls", () => {
    resolveRegistry({ nodeKinds: { service: { accent: "#000" }, temp: {} } });
    const clean = resolveRegistry();
    expect(kindDef(clean, "service").accent).toBe("#38bdf8");
    expect(clean.kindOrder).not.toContain("temp");
  });
});

describe("text exporters", () => {
  it("produces mermaid with subgraphs for containers", () => {
    const out = renderTemplateToMermaid(EXAMPLE_TEMPLATE);
    expect(out).toMatch(/^flowchart LR/);
    expect(out).toContain("subgraph vpc");
    expect(out).toContain("end");
    // Async edges use the dotted arrow form.
    expect(out).toContain("-.->");
    // Annotations are not flowchart nodes.
    expect(out).not.toContain("note[");
  });

  it("exports flow-chart kinds by their shapes, self-loops included", () => {
    const doc = {
      version: 1 as const,
      nodes: [
        { id: "start", label: "Start", kind: "terminator", icon: "none", description: "", parentId: null, x: 0, y: 0, w: 160, h: 56 },
        { id: "ask", label: "Approved?", kind: "decision", icon: "none", description: "", parentId: null, x: 0, y: 150, w: 170, h: 100 },
        { id: "form", label: "Read form", kind: "io", icon: "none", description: "", parentId: null, x: 300, y: 150, w: 180, h: 70 },
      ],
      edges: [
        { id: "e1", source: "start", target: "ask", label: "", style: "solid" as const, color: "slate" as const },
        { id: "e2", source: "ask", target: "ask", label: "retry", style: "solid" as const, color: "slate" as const },
      ],
    };
    const mermaid = renderTemplateToMermaid(doc);
    expect(mermaid).toContain('start(["Start"])');
    expect(mermaid).toContain('ask{"Approved?"}');
    expect(mermaid).toContain('form[/"Read form"/]');
    // The retry loop survives as a self-edge. Edge text is quoted: an
    // unquoted label breaks on any punctuation Mermaid uses itself.
    expect(mermaid).toContain('ask -->|"retry"| ask');
  });

  it("cuts flow-chart silhouettes the canvas and exports share", () => {
    expect(silhouettePath("diamond", 0, 0, 100, 60).body).toBe("M 50 0 L 100 30 L 50 60 L 0 30 Z");
    expect(silhouettePath("parallelogram", 0, 0, 100, 60).body).toBe("M 16 0 H 100 L 84 60 H 0 Z");
  });

  it("rounds a pipe's ends into half-circles, and a tall pipe's into corners", () => {
    // An ordinary pipe is a stadium: its straight sides have no length.
    expect(silhouettePath("pipe", 0, 0, 170, 60).body).toContain("V 30 A 30 30");
    // A tall one keeps its corners at 40px and runs straight between them.
    const tall = silhouettePath("pipe", 0, 0, 170, 200).body;
    expect(tall).toContain("A 40 40");
    expect(tall).toContain("V 160");
  });

  it("validates with the shape every kind draws as, which the contract knows for the built-ins", () => {
    // Validation runs without a registry, so the contract keeps its own list;
    // the two must agree or a wrapped card is sized for the wrong outline.
    expect(registryValidateOptions(resolveRegistry()).kindShapes).toEqual(KIND_SHAPES);
    const custom = resolveRegistry({ nodeKinds: { gate: { label: "Gate", fill: "#000", accent: "#fff", text: "#fff", icon: "none", shape: "diamond" } } });
    expect(registryValidateOptions(custom).kindShapes?.gate).toBe("diamond");
  });

  it("exports a dangling arrow as a dot in mermaid, and not at all in C4", () => {
    const doc = {
      version: 1 as const,
      nodes: [
        { id: "api", label: "API", kind: "service", icon: "box", description: "", parentId: null, x: 0, y: 0, w: 170, h: 76 },
        { id: "db", label: "DB", kind: "database", icon: "database", description: "", parentId: null, x: 300, y: 0, w: 170, h: 76 },
        { id: "pt", label: "", kind: "point", icon: "none", description: "", parentId: null, x: 400, y: 200, w: 12, h: 12 },
      ],
      edges: [
        { id: "e1", source: "api", target: "db", label: "reads", style: "solid" as const, color: "slate" as const },
        { id: "e2", source: "api", target: "pt", label: "future", style: "dashed" as const, color: "slate" as const },
      ],
    };
    const mermaid = renderTemplateToMermaid(doc);
    // The dot is mermaid's smallest circle; the arrow to it survives.
    expect(mermaid).toContain('pt((" "))');
    expect(mermaid).toContain('api -.->|"future"| pt');

    // C4 is a strict semantic model: no dot, no dangling Rel — but the rest
    // of the diagram is untouched.
    const puml = renderTemplateToC4Puml(doc);
    expect(puml).not.toContain("pt");
    expect(puml).toContain('Rel(api, db, "reads")');
  });

  it("exports cloud kinds by their silhouette — DynamoDB is a cylinder, SQS a pipe", () => {
    const doc = {
      version: 1 as const,
      nodes: [
        { id: "t", label: "Orders", kind: "aws-dynamodb", icon: "database", description: "", parentId: null, x: 0, y: 0, w: 170, h: 76 },
        { id: "q", label: "Jobs", kind: "aws-sqs", icon: "layers", description: "", parentId: null, x: 200, y: 0, w: 170, h: 76 },
        { id: "fn", label: "Worker", kind: "aws-lambda", icon: "bolt", description: "", parentId: null, x: 400, y: 0, w: 170, h: 76 },
      ],
      edges: [],
    };
    const mermaid = renderTemplateToMermaid(doc);
    expect(mermaid).toContain('t[("Orders")]');
    expect(mermaid).toContain('q[["Jobs"]]');
    expect(mermaid).toContain('fn["Worker"]');

    const puml = renderTemplateToC4Puml(doc);
    expect(puml).toContain('ContainerDb(t, "Orders")');
    expect(puml).toContain('ContainerQueue(q, "Jobs")');
    expect(puml).toContain('Container(fn, "Worker")');
  });

  it("escapes quotes in labels so the mermaid stays parseable", () => {
    const out = renderTemplateToMermaid({
      version: 1,
      nodes: [
        { id: "a", label: 'The "Main" API', kind: "service", icon: "box", description: "", parentId: null, x: 0, y: 0, w: 170, h: 76 },
      ],
      edges: [],
    });
    expect(out).not.toMatch(/"The "Main" API"/);
    expect(out).toContain("'Main'");
  });

  it("produces SVG with escaped markup in labels", () => {
    const svg = renderTemplateToSvg(
      {
        version: 1,
        nodes: [
          { id: "a", label: "<script>x</script>", kind: "service", icon: "box", description: "", parentId: null, x: 0, y: 0, w: 170, h: 76 },
        ],
        edges: [],
      },
      resolveRegistry(),
    );
    expect(svg).toContain("&lt;script&gt;");
    expect(svg).not.toContain("<script>");
  });

  it("maps the example diagram to C4-PlantUML", () => {
    const out = renderTemplateToC4Puml(EXAMPLE_ZONED_TEMPLATE);
    expect(out).toMatch(/^@startuml/);
    expect(out.trimEnd()).toMatch(/@enduml$/);
    // Zones emit Deployment_Node, which the container library does not define
    // — the deployment one does, and includes the container one itself.
    expect(out).toContain("C4_Deployment.puml");
    expect(out).not.toContain("C4_Container.puml");
    expect(out).toContain('title Multi-cloud deployment');
    // Kinds map to C4 macros; zones become deployment nodes.
    expect(out).toContain('ContainerDb(sql_az, "Azure SQL"');
    expect(out).toContain('Deployment_Node(region, "Cloud Region", "azure")');
    // The active provider filters: only the Azure DB exports.
    expect(out).not.toContain("sql_aws");
    // Relations carry labels; edge lines reference sanitised aliases.
    expect(out).toContain('Rel(cdn, api, "HTTPS")');
  });

  it("emits BiRel, tech, and seq in C4-PlantUML relations", () => {
    const out = renderTemplateToC4Puml({
      version: 1,
      nodes: [
        { id: "a", label: "A", kind: "service", icon: "box", description: "", parentId: null, x: 0, y: 0, w: 170, h: 76 },
        { id: "b", label: "B", kind: "service", icon: "box", description: "", parentId: null, x: 300, y: 0, w: 170, h: 76 },
      ],
      edges: [
        { id: "e", source: "a", target: "b", label: "sync", style: "solid", color: "slate", tech: "gRPC", direction: "both", seq: 2 },
      ],
    });
    expect(out).toContain('BiRel(a, b, "2. sync", "gRPC")');
  });

  it("palette changes recolor the export without changing its structure", () => {
    // The IR guarantee: light vs dark differ ONLY in colours — identical
    // command stream shape, so the layouts can never diverge.
    const registry = resolveRegistry();
    const dark = emitTemplate(EXAMPLE_ZONED_TEMPLATE, registry);
    const light = emitTemplate(EXAMPLE_ZONED_TEMPLATE, registry, LIGHT_EXPORT_PALETTE);
    expect(light.cmds.length).toBe(dark.cmds.length);
    expect(light.cmds.map((c) => c.op)).toEqual(dark.cmds.map((c) => c.op));
    expect(light.width).toBe(dark.width);

    const svg = renderTemplateToSvg(EXAMPLE_ZONED_TEMPLATE, registry, LIGHT_EXPORT_PALETTE);
    // Light page background, no dark surfaces left. (Careful: `#0f172a` still
    // appears legitimately — it is the light palette's TEXT colour.)
    expect(svg).toContain('fill="#f8fafc"');
    expect(svg).not.toContain('fill="#0b1220"');
    expect(svg).not.toContain('fill="#1e293b"');
  });

  it("renders owning-team pills into image exports", () => {
    const svg = renderTemplateToSvg(EXAMPLE_ZONED_TEMPLATE, resolveRegistry());
    // The REST API node's team from the example document.
    expect(svg).toContain(">Platform</text>");
  });

  it("stamps the version tag and status conventions into image exports", () => {
    const svg = renderTemplateToSvg(EXAMPLE_ZONED_TEMPLATE, resolveRegistry());
    expect(svg).toContain(">v2.1</text>");
    // Redis is deprecated in the example — the eyebrow spells the stage out.
    // The eyebrow is now two segments — the kind in the accent, the status
    // token in salmon — so the two halves assert separately.
    expect(svg).toContain("DATABASE");
    expect(svg).toContain("· DEPRECATED");
  });

  it("centres and wraps a node's label in image exports, matching the canvas", () => {
    const label = "A deliberately long component label that will not fit on one line";
    const doc = validateTemplate({
      nodes: [
        { id: "n", label, kind: "service", icon: "box", description: "", parentId: null, x: 0, y: 0, w: 170, h: 76, textAlign: "center", wrap: true },
      ],
      edges: [],
    }) as DiagramTemplate;
    const svg = renderTemplateToSvg(doc, resolveRegistry());

    // Centred text is emitted with an anchor rather than a shifted x, so the
    // canvas and the export cannot drift apart as the label changes.
    expect(svg).toContain('text-anchor="middle"');
    // Wrapped, so the label arrives as several <text> runs rather than one
    // ellipsised line — and nothing is elided.
    expect(svg).not.toContain("…");
    expect(svg).toContain("deliberately");
    expect(svg).toContain("line</text>");
  });

  it("right-aligns with an end anchor", () => {
    const doc = validateTemplate({
      nodes: [
        { id: "n", label: "Ledger", kind: "service", icon: "box", description: "", parentId: null, x: 0, y: 0, w: 170, h: 76, textAlign: "right" },
      ],
      edges: [],
    }) as DiagramTemplate;
    expect(renderTemplateToSvg(doc, resolveRegistry())).toContain('text-anchor="end"');
  });

  it("omits a transparent group's frame entirely from image exports", () => {
    const group = (over: Record<string, unknown>): DiagramTemplate =>
      validateTemplate({
        nodes: [
          { id: "g", label: "Payments", kind: "group", icon: "none", description: "", parentId: null, x: 0, y: 0, w: 320, h: 240, ...over },
        ],
        edges: [],
      }) as DiagramTemplate;
    const registry = resolveRegistry();

    // The default frame draws both layers.
    const normal = renderTemplateToSvg(group({}), registry);
    expect(normal).toContain("stroke-dasharray");

    // An abstract grouping box must not reappear in the PNG — no border, no
    // wash, just the label chip that makes it selectable.
    const invisible = renderTemplateToSvg(group({ fill: false, outline: "none" }), registry);
    expect(invisible).not.toContain("stroke-dasharray");
    expect(invisible).toContain(">Payments</text>");
  });

  it("draws a container frame in its own colour when one is set", () => {
    const doc = validateTemplate({
      nodes: [
        { id: "g", label: "Payments", kind: "group", icon: "none", description: "", parentId: null, x: 0, y: 0, w: 320, h: 240, color: "#8b5cf6", outline: "dotted" },
      ],
      edges: [],
    }) as DiagramTemplate;
    const svg = renderTemplateToSvg(doc, resolveRegistry());
    expect(svg).toContain("#8b5cf6");
  });

  it("draws a box behind a text note unless it opts out with `plain`", () => {
    const doc = (plain: boolean): DiagramTemplate => ({
      version: 1,
      nodes: [
        { id: "n", label: "A note", kind: "text", icon: "none", description: "", parentId: null, ...(plain ? { plain: true } : {}), x: 0, y: 0, w: 200, h: 60, fontSize: 13 },
      ],
      edges: [],
    });
    const registry = resolveRegistry();
    const boxed = emitTemplate(doc(false), registry);
    const bare = emitTemplate(doc(true), registry);
    // Exactly one extra command: the note's card.
    expect(boxed.cmds.length).toBe(bare.cmds.length + 1);
    expect(renderTemplateToSvg(doc(false), registry)).toContain("A note");
  });

  it("draws a note's description under its sentence, in the dim text colour", () => {
    const doc: DiagramTemplate = {
      version: 1,
      nodes: [
        { id: "n", label: "A note", kind: "text", icon: "none", description: "Reviewed 2026-Q1", parentId: null, x: 0, y: 0, w: 200, h: 60, fontSize: 13 },
      ],
      edges: [],
    };
    const registry = resolveRegistry();
    const { cmds } = emitTemplate(doc, registry);
    const texts = cmds.filter((c) => c.op === "text") as Extract<
      (typeof cmds)[number],
      { op: "text" }
    >[];
    const label = texts.find((c) => c.text === "A note")!;
    const desc = texts.find((c) => c.text === "Reviewed 2026-Q1")!;
    expect(desc).toBeTruthy();
    // Under the sentence, smaller, and the palette's dim text — the export
    // half of `.as-annotation__desc`.
    expect(desc.y).toBeGreaterThan(label.y);
    expect(desc.size).toBeLessThan(label.size!);
    expect(desc.color).toBe(DARK_EXPORT_PALETTE.textDim);
  });

  it("draws the client kind as a plain card — no actor head", () => {
    const doc: DiagramTemplate = {
      version: 1,
      nodes: [
        { id: "c", label: "Browser", kind: "client", icon: "user", description: "", parentId: null, x: 0, y: 0, w: 170, h: 76 },
      ],
      edges: [],
    };
    const registry = resolveRegistry();
    expect(kindDef(registry, "client").shape).toBeUndefined();
    // The person silhouette's head is a separate circular subpath: a card is
    // one rounded rectangle, so the body path has a single `M`.
    const body = (emitTemplate(doc, registry).cmds.find((c) => c.op === "path") as { d: string }).d;
    expect(body.match(/M /g)).toHaveLength(1);
    // The silhouette itself stays available for a registry that wants it.
    expect(silhouettePath("person", 0, 0, 170, 76).body.match(/M /g)).toHaveLength(2);
  });

  it("paints a stacked node — and its wiring — after the card it sits on", () => {
    // The export half of the canvas z policy: same order, one pass.
    const doc = validateTemplate({
      version: 1,
      nodes: [
        { id: "big", label: "Big", kind: "service", x: 0, y: 0, w: 400, h: 300 },
        { id: "small", label: "Small", kind: "service", x: 40, y: 40, w: 170, h: 76 },
        { id: "far", label: "Far", kind: "service", x: 700, y: 0, w: 170, h: 76 },
      ],
      edges: [
        { id: "in-out", source: "small", target: "far" },
        { id: "out-out", source: "big", target: "far" },
      ],
    }) as DiagramTemplate;
    const { cmds } = emitTemplate(doc, resolveRegistry());
    const first = (id: string) => cmds.findIndex((c) => c.tag?.id === id);
    const last = (id: string) => cmds.map((c) => c.tag?.id).lastIndexOf(id);

    // Unstacked: edges under every card, exactly as before.
    expect(last("edge:out-out")).toBeLessThan(first("node:big"));
    expect(last("edge:out-out")).toBeLessThan(first("node:far"));
    // Stacked: the nested card and its line both clear the card underneath.
    expect(first("edge:in-out")).toBeGreaterThan(last("node:big"));
    expect(first("node:small")).toBeGreaterThan(last("edge:in-out"));
  });

  it("keeps each node's commands contiguous when a band is raised", () => {
    // The SVG backend groups CONSECUTIVE same-tag commands — a raised band
    // that interleaved two elements would split one of them into two groups.
    const doc = validateTemplate({
      version: 1,
      nodes: [
        { id: "big", label: "Big", kind: "service", x: 0, y: 0, w: 400, h: 300 },
        { id: "small", label: "Small", kind: "service", description: "inside", x: 40, y: 40, w: 170, h: 76 },
      ],
      edges: [],
    }) as DiagramTemplate;
    const { cmds } = emitTemplate(doc, resolveRegistry());
    const runs = cmds
      .map((c) => c.tag?.id)
      .filter((id, i, all) => id !== undefined && id !== all[i - 1]);
    expect(new Set(runs).size).toBe(runs.length);
  });

  it("paints every edge label above the nodes, in its own final pass", () => {
    // A line passes under a card by design; its NAME never does.
    const doc = validateTemplate({
      version: 1,
      nodes: [
        { id: "a", label: "A", kind: "service", x: 0, y: 0, w: 170, h: 76 },
        { id: "b", label: "B", kind: "service", x: 600, y: 0, w: 170, h: 76 },
        // Sitting on the line between them, where the label lands.
        { id: "mid", label: "Mid", kind: "service", x: 280, y: 0, w: 170, h: 76 },
      ],
      edges: [{ id: "e", source: "a", target: "b", label: "calls", startLabel: "1", endLabel: "0..*" }],
    }) as DiagramTemplate;
    const { cmds } = emitTemplate(doc, resolveRegistry());
    const at = (text: string) => cmds.findIndex((c) => c.op === "text" && (c as { text: string }).text === text);
    const lastOf = (id: string) => cmds.map((c) => c.tag?.id).lastIndexOf(id);

    // The line is still under the card it crosses…
    expect(cmds.findIndex((c) => c.tag?.id === "edge:e")).toBeLessThan(lastOf("node:mid"));
    // …while every word it carries paints after every node.
    for (const text of ["calls", "1", "0..*"]) {
      expect(at(text)).toBeGreaterThan(lastOf("node:mid"));
      expect(at(text)).toBeGreaterThan(lastOf("node:b"));
    }
    // The edge contributes exactly two runs: its line, then its text.
    const runs = cmds
      .map((c) => c.tag?.id)
      .filter((id, i, all) => id !== undefined && id !== all[i - 1]);
    expect(runs.filter((id) => id === "edge:e")).toHaveLength(2);
  });

  it("keeps top-aligned text inside the box, whatever the node's height", () => {
    // The bug: the shift was measured from the middle, so `top` pushed the
    // block half the slack ABOVE the card — off the top of a tall one.
    const card = (over: Record<string, unknown>, h: number): DiagramTemplate =>
      validateTemplate({
        version: 1,
        nodes: [{ id: "c", label: "Browser", kind: "client", icon: "user", x: 0, y: 0, w: 200, h, ...over }],
        edges: [],
      }) as DiagramTemplate;
    const registry = resolveRegistry();
    const ys = (t: DiagramTemplate) =>
      (emitTemplate(t, registry).cmds.filter((c) => c.op === "text" && c.tag?.id === "node:c") as Array<{ y: number }>).map((c) => c.y);

    for (const h of [76, 160, 300]) {
      const top = ys(card({ textVAlign: "top" }, h));
      expect(Math.min(...top)).toBeGreaterThan(0);
      expect(Math.max(...top)).toBeLessThan(h);
      // Pinned to the top: the same offsets whatever the height.
      expect(top).toEqual(ys(card({ textVAlign: "top" }, 76)));

      const bottom = ys(card({ textVAlign: "bottom" }, h));
      expect(Math.max(...bottom)).toBeLessThan(h);
      const middle = ys(card({}, h));
      expect(Math.min(...middle)).toBeGreaterThan(Math.min(...top));
      expect(Math.min(...middle)).toBeLessThan(Math.min(...bottom));
    }
  });

  it("centres a default node's text in its box, like the canvas does", () => {
    // `.as-node` is one flex line with `align-items: center` — the block
    // travels with the box's height rather than sitting at a fixed offset.
    const tall = validateTemplate({
      version: 1,
      nodes: [{ id: "c", label: "Browser", kind: "client", icon: "user", x: 0, y: 0, w: 200, h: 200 }],
      edges: [],
    }) as DiagramTemplate;
    const cmds = emitTemplate(tall, resolveRegistry()).cmds;
    const texts = cmds.filter((c) => c.op === "text" && c.tag?.id === "node:c") as Array<{ y: number }>;
    const blockMid = (Math.min(...texts.map((t) => t.y)) + Math.max(...texts.map((t) => t.y))) / 2;
    expect(Math.abs(blockMid - 100)).toBeLessThan(12);
  });

  it("the label chip traces the exact corner of the container it sits on", () => {
    // Two curves at the one corner a reader looks at first: they have to be
    // the same curve, on canvas and in the export.
    const doc = validateTemplate({
      version: 1,
      zones: [{ id: "z", label: "West", shape: "rounded", x: 0, y: 0, w: 600, h: 400, providers: ["aws"], provider: "aws" }],
      nodes: [{ id: "g", label: "Tier", kind: "group", x: 40, y: 40, w: 400, h: 200 }],
      edges: [],
    }) as DiagramTemplate;
    const paths = emitTemplate(doc, resolveRegistry()).cmds.filter(
      (c) => c.op === "path",
    ) as Array<{ d: string; tag?: { id: string } }>;
    const of = (id: string) => paths.filter((c) => c.tag?.id === id).map((c) => c.d);

    // The frame OPENS with its top-left arc; the chip CLOSES on it.
    const [zoneFrame, zoneChip] = of("zone:z");
    expect(zoneChip.endsWith("A 18 18 0 0 1 18 0 Z")).toBe(true);
    expect(zoneFrame).toContain("A 18 18 0 0 1 18 0");

    const [groupFrame, groupChip] = of("node:g");
    expect(groupChip.endsWith("A 10 10 0 0 1 50 40 Z")).toBe(true);
    expect(groupFrame).toContain("A 10 10 0 0 1 50 40");
  });

  it("a rect zone's chip squares off with it", () => {
    const doc = validateTemplate({
      version: 1,
      zones: [{ id: "z", label: "West", shape: "rect", x: 0, y: 0, w: 600, h: 400, providers: ["aws"], provider: "aws" }],
      nodes: [],
      edges: [],
    }) as DiagramTemplate;
    const paths = emitTemplate(doc, resolveRegistry()).cmds.filter(
      (c) => c.op === "path" && c.tag?.id === "zone:z",
    ) as Array<{ d: string }>;
    expect(paths[1].d.endsWith("A 2 2 0 0 1 2 0 Z")).toBe(true);
  });

  it("haloes edge text instead of boxing it — labels now paint over cards", () => {
    // A page-coloured knockout RECT was fine while labels painted under the
    // nodes; over one it reads as a hole punched in the card. The canvas has
    // always used `paint-order: stroke`, and now the export does too.
    const doc = validateTemplate({
      version: 1,
      nodes: [
        { id: "a", label: "A", kind: "service", x: 0, y: 0, w: 170, h: 76 },
        { id: "b", label: "B", kind: "service", x: 600, y: 0, w: 170, h: 76 },
      ],
      edges: [{ id: "e", source: "a", target: "b", label: "calls" }],
    }) as DiagramTemplate;
    const svg = renderTemplateToSvg(doc, resolveRegistry());
    // Two elements: a stroke-only copy underneath, then the glyphs.
    expect(svg).toMatch(
      new RegExp(
        `<text[^>]*fill="none"[^>]*stroke="${DARK_EXPORT_PALETTE.bg}"[^>]*>calls</text>\\s*` +
          `<text[^>]*>calls</text>`,
      ),
    );
    // And no page-coloured rectangle standing in for one.
    const upTo = svg.slice(0, svg.indexOf(">calls<"));
    expect(upTo.slice(-300)).not.toContain(`<rect`);
  });

  it("re-routes edge text exactly as the canvas does", () => {
    // Two derivations, one rule: a PNG must not say less than the screen it
    // was exported from (see `onlyEdgeBetween`).
    const doc = (fan: 1 | 2): DiagramTemplate =>
      validateTemplate({
        version: 1,
        nodes: [
          { id: "out", label: "Out", kind: "service", x: 0, y: 0, w: 170, h: 76 },
          { id: "g", label: "G", kind: "group", collapsed: true, x: 400, y: 0, w: 400, h: 300 },
          { id: "a", label: "A", kind: "service", parentId: "g", x: 24, y: 48, w: 170, h: 76 },
          { id: "b", label: "B", kind: "service", parentId: "g", x: 24, y: 160, w: 170, h: 76 },
        ],
        edges: [
          { id: "e1", source: "out", target: "a", label: "reads" },
          ...(fan === 2 ? [{ id: "e2", source: "out", target: "b", label: "writes" }] : []),
        ],
      }) as DiagramTemplate;

    expect(renderTemplateToSvg(doc(1), resolveRegistry())).toContain(">reads</text>");
    expect(renderTemplateToSvg(doc(2), resolveRegistry())).not.toContain(">reads</text>");
  });

  it("renders the whole example diagram to SVG", () => {
    const svg = renderTemplateToSvg(EXAMPLE_TEMPLATE, resolveRegistry());
    expect(svg).toMatch(/^<svg /);
    expect(svg.trimEnd()).toMatch(/<\/svg>$/);
    // One arrowhead per edge: a filled path whose apex sits at the target's
    // attachment (heads draw BACKWARD from the tip so nodes can't cover them).
    const heads = svg.match(/<path d="M [^"]+ Z" fill="#(?!0)[0-9a-f]{6}"\/>/g) ?? [];
    expect(heads.length).toBeGreaterThanOrEqual(EXAMPLE_TEMPLATE.edges.length);
  });
});

describe("zone styling", () => {
  const registry = resolveRegistry();
  const styledDoc = (over: Record<string, unknown>) =>
    validateTemplate({
      version: 1,
      zones: [
        {
          id: "z",
          label: "Z",
          shape: "rounded",
          x: 0,
          y: 0,
          w: 400,
          h: 300,
          providers: ["azure"],
          provider: "azure",
          ...over,
        },
      ],
      nodes: [],
      edges: [],
    });

  it("zoneInk: the override wins, else the provider, else a colour of the id's own", () => {
    expect(zoneInk(registry, { provider: "azure" })).toBe("#0078d4");
    expect(zoneInk(registry, { provider: "azure", color: "#22c55e" })).toBe("#22c55e");
    // An unregistered provider — what every one typed into the zone
    // inspector starts as — gets a stable colour derived from its id rather
    // than the one shared grey that made all of them look alike.
    const render = zoneInk(registry, { provider: "render" });
    expect(render).toMatch(/^#[0-9a-f]{6}$/);
    expect(render).not.toBe("#64748b");
    expect(zoneInk(registry, { provider: "render" })).toBe(render);
    expect(zoneInk(registry, { provider: "vercel" })).not.toBe(render);
    // No provider at all still falls all the way back.
    expect(zoneInk(registry, { provider: "" })).toBe("#64748b");
  });

  it("names an unregistered provider instead of printing its id", () => {
    expect(providerDef(registry, "render").label).toBe("Render");
    expect(providerDef(registry, "my-cloud").label).toBe("My Cloud");
    // A registered one is untouched.
    expect(providerDef(registry, "azure").label).toBe("Azure");
  });

  it("zoneFill derives the dull tint from the ink", () => {
    expect(zoneFill(registry, { provider: "azure", opacity: 0.2 })).toBe("rgba(0, 120, 212, 0.2)");
    expect(zoneFill(registry, { provider: "azure", color: "#22c55e", opacity: 0.5 })).toBe(
      "rgba(34, 197, 94, 0.5)",
    );
    // Default opacity when unset, transparent when the fill is off.
    expect(zoneFill(registry, { provider: "azure" })).toBe("rgba(0, 120, 212, 0.14)");
    expect(zoneFill(registry, { provider: "azure", fill: false })).toBe("transparent");
  });

  it("a colour override reaches the SVG export", () => {
    const svg = renderTemplateToSvg(styledDoc({ color: "#22c55e" }), registry);
    // The body strokes and fills with the ink…
    expect(svg).toContain('stroke="#22c55e"');
    expect(svg).toContain('fill="#22c55e"');
    // …while the LEGEND stays the provider's colour — it is an infra key, and
    // a recoloured zone is still hosted where it is hosted.
    expect(svg).toContain("#0078d4");
    expect(svg).not.toContain('stroke="#0078d4" stroke-opacity="0.75"');
  });

  it("outline styles export as the same dash tables the canvas uses", () => {
    expect(renderTemplateToSvg(styledDoc({ outline: "dashed" }), registry)).toContain(
      'stroke-dasharray="8 5"',
    );
    expect(renderTemplateToSvg(styledDoc({ outline: "dotted" }), registry)).toContain(
      'stroke-dasharray="2 4"',
    );
  });

  it("outline none exports no stroke; fill false no fill", () => {
    // The body is identifiable by its exact alpha signature — the header chip
    // also fills with the ink but at its own 0.22.
    const noOutline = renderTemplateToSvg(styledDoc({ outline: "none", color: "#22c55e" }), registry);
    expect(noOutline).not.toContain('stroke="#22c55e" stroke-opacity="0.75"');
    expect(noOutline).toContain('fill-opacity="0.14"'); // the fill stays

    const noFill = renderTemplateToSvg(styledDoc({ fill: false, color: "#22c55e" }), registry);
    expect(noFill).not.toContain('fill-opacity="0.14"'); // the body fill is gone
    expect(noFill).toContain('stroke="#22c55e" stroke-opacity="0.75"'); // the outline stays
  });

  it("outline none + fill false emits no body path at all", () => {
    const svg = renderTemplateToSvg(
      styledDoc({ outline: "none", fill: false, color: "#22c55e" }),
      registry,
    );
    const withBody = renderTemplateToSvg(styledDoc({ color: "#22c55e" }), registry);
    expect((svg.match(/<path/g) ?? []).length).toBeLessThan(
      (withBody.match(/<path/g) ?? []).length,
    );
    // The header chip still shows where (and what) the region is.
    expect(svg).toContain("#22c55e");
  });
});

describe("lifecycle stage rendering in exports", () => {
  const registry = resolveRegistry();
  const statusDoc = (status: string) =>
    validateTemplate({
      version: 1,
      nodes: [
        { id: "n", label: "N", kind: "service", icon: "box", description: "", parentId: null, status, x: 0, y: 0, w: 170, h: 76 },
      ],
      edges: [],
    });

  it("stubbed draws the heavy construction dash", () => {
    expect(renderTemplateToSvg(statusDoc("stubbed"), registry)).toContain('stroke-dasharray="10 4"');
  });

  it("dark draws the black/white hazard ring", () => {
    const svg = renderTemplateToSvg(statusDoc("dark"), registry);
    expect(svg).toContain('stroke="#020617"');
    expect(svg).toMatch(/stroke="#f8fafc"[^/]*stroke-dasharray="6 6"/);
  });

  it("deprecated's status token exports in salmon", () => {
    const svg = renderTemplateToSvg(statusDoc("deprecated"), registry);
    expect(svg).toContain('fill="#fa8072"');
    expect(svg).toContain("DEPRECATED");
    // Only deprecated wears it — the other stages keep the accent.
    expect(renderTemplateToSvg(statusDoc("retired"), registry)).not.toContain("#fa8072");
  });

  it("an active node draws neither", () => {
    const svg = renderTemplateToSvg(statusDoc("active"), registry);
    expect(svg).not.toContain("#020617");
    expect(svg).not.toContain('stroke-dasharray="10 4"');
  });
});

describe("colour theming", () => {
  const registry = resolveRegistry();

  it("themeToStyle fans the record tokens out to per-entry variables", () => {
    const style = themeToStyle(LIGHT_THEME) as Record<string, string>;
    // The hexes moved one step darker when the light palette was measured
    // against WCAG AA — see theme-fixes.test.ts. What is pinned here is the
    // mapping: one custom property per record entry, named after its key.
    expect(style["--as-edge-sky"]).toBe("#0369a1");
    expect(style["--as-seq-database"]).toBe("#b45309");
    expect(style["--as-node-service"]).toBe("#0369a1");
    expect(style["--as-warn"]).toBe("#c2410c");
    expect(style["--as-diff-removed"]).toBe("#be123c");
  });

  it("light exports darken the edge palette", () => {
    const doc = validateTemplate({
      version: 1,
      nodes: [
        { id: "a", label: "A", kind: "service", icon: "box", description: "", parentId: null, x: 0, y: 0, w: 170, h: 76 },
        { id: "b", label: "B", kind: "service", icon: "box", description: "", parentId: null, x: 400, y: 0, w: 170, h: 76 },
      ],
      edges: [{ id: "e", source: "a", target: "b", label: "", style: "solid", color: "sky" }],
    });
    // Edge strokes are the only 1.8-wide strokes — a clean discriminator.
    expect(renderTemplateToSvg(doc, registry)).toContain('stroke="#38bdf8" stroke-width="1.8"');
    // sky-700, matching LIGHT_THEME — the dark sky is ~2.2:1 on a light page.
    expect(renderTemplateToSvg(doc, registry, LIGHT_EXPORT_PALETTE)).toContain(
      'stroke="#0369a1" stroke-width="1.8"',
    );
  });

  it("overdue date chips export amber on pre-active elements only", () => {
    const doc = (status?: string) =>
      validateTemplate({
        version: 1,
        nodes: [
          { id: "n", label: "N", kind: "service", icon: "box", description: "", parentId: null, ...(status ? { status } : {}), date: "2020-01-01", x: 0, y: 0, w: 170, h: 76 },
        ],
        edges: [],
      });
    // A 2020 date is permanently past, so this stays deterministic.
    expect(renderTemplateToSvg(doc("planned"), registry)).toContain('fill="#f59e0b"');
    // Active with a past date just means "landed" — quiet grey chip.
    expect(renderTemplateToSvg(doc(), registry)).not.toContain("#f59e0b");
  });
});

describe("edge route export parity", () => {
  const registry = resolveRegistry();
  const routed = validateTemplate({
    version: 1,
    nodes: [
      { id: "a", label: "A", kind: "service", icon: "box", description: "", parentId: null, x: 0, y: 0, w: 100, h: 50 },
      { id: "b", label: "B", kind: "service", icon: "box", description: "", parentId: null, x: 400, y: 0, w: 100, h: 50 },
    ],
    edges: [
      {
        id: "e1", source: "a", target: "b", label: "", style: "solid", color: "slate",
        start: { side: "bottom" }, points: [[250, 300]],
      },
    ],
  });

  it("draws the anchored, waypointed path in SVG exactly as the canvas would", () => {
    const svg = renderTemplateToSvg(routed, registry);
    // Leaves the bottom of A (its centre-bottom is 50,50) — the M of the edge path.
    expect(svg).toContain("M 50 50");
    // And the curve passes through the waypoint's x territory: the spline is
    // emitted as chained cubics, one knot exactly at the waypoint.
    expect(svg).toMatch(/C [^"]*250 300/);
  });

  it("strips the route from collapse-rerouted edges in exports too", () => {
    const collapsed = validateTemplate({
      version: 1,
      nodes: [
        { id: "g", label: "G", kind: "group", icon: "none", description: "", parentId: null, collapsed: true, x: 0, y: 0, w: 400, h: 300 },
        { id: "inner", label: "I", kind: "service", icon: "box", description: "", parentId: "g", x: 30, y: 60, w: 170, h: 76 },
        { id: "out", label: "O", kind: "service", icon: "box", description: "", parentId: null, x: 600, y: 400, w: 170, h: 76 },
      ],
      edges: [
        {
          id: "e1", source: "inner", target: "out", label: "", style: "solid", color: "slate",
          start: { side: "top" }, points: [[900, -500]],
        },
      ],
    });
    const { cmds } = emitTemplate(collapsed, registry);
    const edgePath = cmds.find((c) => c.op === "path" && c.stroke && !c.fill);
    // The waypoint (and the anchor on the hidden box) must not leak into the
    // chip-rerouted line — no command reaches toward the stale route.
    expect(JSON.stringify(edgePath)).not.toContain("-500");
  });
});
