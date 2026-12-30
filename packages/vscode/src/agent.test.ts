import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EMPTY_TEMPLATE, buildSequencePrompt, templatePromptContext, validateTemplate } from "@mosphere/better-diagrams";
import { registry } from "@app/documents.js";
import {
  INSTRUCTIONS_MARK,
  arrangeDiagram,
  arrangePlan,
  buildDiagram,
  checkDiagram,
  standingOf,
  unplacedIds,
  fixDiagram,
  METHODS,
  instructionsMarkdown,
  pointedAt,
  refreshedInstructions,
  promptKindOf,
  schemaAnswer,
  schemaPrompt,
  updateDiagramState,
  withPointer,
} from "./agent";

const unplacedIn = (raw: unknown) => unplacedIds(validateTemplate(raw), raw);
const json = (doc: unknown) => `${JSON.stringify(doc, null, 2)}\n`;
const shop = {
  version: 1,
  nodes: [
    { id: "web", label: "Storefront", kind: "service", x: 0, y: 0 },
    { id: "api", label: "Orders API", kind: "service", x: 320, y: 0 },
  ],
  edges: [{ id: "e1", source: "web", target: "api" }],
};

describe("schemaPrompt", () => {
  it("is the web app's copied prompt, with its registry's kinds", () => {
    const copied = templatePromptContext(EMPTY_TEMPLATE, registry).systemPrompt;
    expect(schemaPrompt()).toBe(copied);
    // The data-model kinds and the app's own demo kinds come with the shared registry.
    expect(schemaPrompt()).toContain("entity");
    expect(schemaPrompt()).toContain("vault");
  });

  it("is tailored to an existing diagram: its kind, and the clouds it uses", () => {
    const onAws = { ...shop, nodes: [...shop.nodes, { id: "fn", label: "Fn", kind: "aws-lambda", x: 0, y: 200 }] };
    expect(schemaPrompt({ existing: onAws })).toBe(templatePromptContext(EMPTY_TEMPLATE, registry).promptForClouds(["aws"]));
    expect(schemaPrompt({ existing: { version: 1, participants: [], messages: [] } })).toBe(buildSequencePrompt());
  });

  it("takes a kind, clouds and the content form", () => {
    const context = templatePromptContext(EMPTY_TEMPLATE, registry);
    expect(schemaPrompt({ kind: "tasks" })).toBe(context.promptForClouds([], { focus: "tasks" }));
    expect(schemaPrompt({ clouds: ["gcp", "nope"] })).toBe(context.promptForClouds(["gcp"]));
    expect(schemaPrompt({ geometry: false })).toBe(context.promptForClouds([], { geometry: false }));
    expect(schemaPrompt({ kind: "sequence" })).toBe(buildSequencePrompt());
  });

  it("tells an agent to write the JSON to the file", () => {
    expect(schemaAnswer()).toMatch(/^This is the prompt Better Diagrams gives its own AI\. Where it says to respond with JSON, write that JSON to the diagram's \.json file/);
  });
});

describe("promptKindOf", () => {
  it("is the kind asked for, else the existing diagram's, else architecture", () => {
    const sequence = { version: 1, participants: [], messages: [] };
    expect(promptKindOf()).toBe("architecture");
    expect(promptKindOf({ existing: sequence })).toBe("sequence");
    expect(promptKindOf({ existing: shop })).toBe("architecture");
    expect(promptKindOf({ kind: "tasks", existing: sequence })).toBe("tasks");
    // JSON that isn't a diagram tailors nothing.
    expect(promptKindOf({ existing: { participants: "x" } })).toBe("architecture");
  });
});

describe("checkDiagram", () => {
  it("says a clean diagram opens as written", () => {
    expect(checkDiagram("docs/shop.json", json(shop))).toBe(
      [
        "docs/shop.json: an architecture diagram, 2 nodes, 1 edge.",
        "",
        "The editor reads it exactly as written: nothing is repaired or dropped.",
        "",
        "Checks: none.",
        "",
        "Layout: score 100/100 (diagrams arranged by hand score 90 and up).",
      ].join("\n"),
    );
  });

  it("lists what the editor would repair or drop, and the checks", () => {
    const odd = {
      ...shop,
      nodes: [...shop.nodes.map((n, i) => (i === 0 ? { ...n, colour: "red" } : n)), { id: "lonely", label: "Lonely", kind: "service", x: 0, y: 300 }],
      edges: [...shop.edges, { id: "e2", source: "api", target: "nowhere" }],
    };
    const report = checkDiagram("odd.json", json(odd));
    expect(report).toContain("The editor would repair or drop 2 things as it opens it.");
    expect(report).toContain("colour");
    expect(report).toContain("nowhere");
    expect(report).toMatch(/- warning \S+: .*Lonely.* \(lonely\)/);
  });

  it("reads a sequence", () => {
    const seq = { version: 1, participants: [{ id: "a", label: "A" }, { id: "b", label: "B" }], messages: [{ id: "m1", from: "a", to: "b", label: "hi" }] };
    expect(checkDiagram("flow.json", json(seq))).toMatch(/^flow\.json: a sequence diagram, 2 participants and 1 message\.\n\nThe editor reads it exactly as written/);
  });

  it("explains what isn't one", () => {
    expect(checkDiagram("x.json", '{ "nodes": [')).toMatch(/^x\.json isn't valid JSON: .+ The editor won't open it until it parses\.$/);
    expect(checkDiagram("package.json", json({ name: "pkg" }))).toContain('one has a "nodes" array');
    expect(checkDiagram("rf.json", json({ nodes: [{ id: "a", position: { x: 0, y: 0 } }], edges: [] }))).toContain("React Flow export");
    expect(checkDiagram("new.json", "")).toContain("is empty");
  });
});

describe("instructionsMarkdown", () => {
  it("carries the architecture prompt, the task brief and the sequence prompt", () => {
    const text = instructionsMarkdown("0.9.0", ["aws"]);
    expect(text.startsWith(INSTRUCTIONS_MARK)).toBe(true);
    expect(text).toContain(schemaPrompt({ clouds: ["aws"] }));
    expect(text).toContain(buildSequencePrompt());
    // The brief, and only the brief: the architecture prompt isn't repeated.
    expect(text).toMatch(/## Task flows\n\nA task flow is an architecture document whose nodes are tasks\. On top of the above:\n\nTASK FLOW: this diagram is a work plan[^\n]*\n\n## Sequence diagrams/);
    expect(text.split("You convert software requirements").length).toBe(2);
    expect(text).toContain("#betterDiagramsValidate");
  });

  it("carries the diagramming methods asked for, and says so; none by itself", () => {
    const text = instructionsMarkdown("0.9.0", ["aws", "idef0"], ["aws", "idef0"]);
    expect(text).toContain(schemaPrompt({ clouds: ["aws"], methods: ["idef0"] }));
    expect(text).toContain("It carries the aws component packs and the elements and lines of IDEF0.");
    expect(instructionsMarkdown("0.9.0")).not.toContain("idef0-function");
  });

  it("offers the same methods as the tools' own descriptions do", () => {
    const { contributes } = JSON.parse(readFileSync(join(__dirname, "../package.json"), "utf8"));
    const lists = contributes.languageModelTools.flatMap((tool: any) => tool.inputSchema?.properties?.methods?.items?.enum ? [tool.inputSchema.properties.methods.items.enum] : []);
    expect(lists).toHaveLength(2);
    for (const list of lists) expect(list).toEqual(METHODS.map((method) => method.id));
  });
});

describe("refreshedInstructions", () => {
  const written = instructionsMarkdown("0.9.0", ["aws", "gcp"]);
  /** The same file as a version whose format was different would have written it. */
  const stale = (version: string) => written.replace(/Version \S+, contents \w+/, `Version ${version}, contents 00000000`);

  it("leaves a file that is up to date, whatever wrote it over since", () => {
    expect(refreshedInstructions(written, "0.9.0")).toBeUndefined();
    // A release that changed nothing here, a checkout with other line endings, a formatter, a person.
    expect(refreshedInstructions(written, "1.0.0")).toBeUndefined();
    expect(refreshedInstructions(written.replace(/\n/g, "\r\n"), "0.9.0")).toBeUndefined();
    expect(refreshedInstructions(written.replace(/^- /gm, "* ").replace(/_/g, "\\_"), "0.9.0")).toBeUndefined();
    expect(refreshedInstructions(`${written}\nOur own note.\n`, "0.9.0")).toBeUndefined();
  });

  it("writes an older one again, for the clouds it had", () => {
    expect(refreshedInstructions(stale("0.8.0"), "0.9.0")).toBe(written);
    expect(refreshedInstructions(stale("0.10.0"), "0.11.0")).toBe(instructionsMarkdown("0.11.0", ["aws", "gcp"]));
    expect(refreshedInstructions(stale("0.8.0").replace("It carries the aws, gcp component", "It\r\ncarries the aws, gcp\r\ncomponent"), "0.9.0")).toBe(written);
    expect(refreshedInstructions(instructionsMarkdown("0.8.0").replace(/contents \w+/, "contents 00000000"), "0.9.0")).toBe(instructionsMarkdown("0.9.0"));
  });

  it("keeps the diagramming methods it had, each of them, with clouds or without", () => {
    const old = (text: string) => text.replace(/Version \S+, contents \w+/, "Version 0.8.0, contents 00000000");
    const ids = METHODS.map((method) => method.id);
    for (const [clouds, methods] of [[["aws"], ["idef0"]], [[], ["fault-tree", "ddd"]], [["aws", "azure", "gcp"], ids], ...ids.map((id) => [[], [id]])] as [string[], string[]][]) {
      const file = instructionsMarkdown("0.9.0", clouds, methods);
      expect(refreshedInstructions(old(file), "0.9.0")).toBe(file);
      expect(refreshedInstructions(old(file).replace(/ Version 0\.8\.0, contents \w+\./, "").replace("elements and lines of ", "elements and\nlines of\n"), "0.9.0")).toBe(file);
    }
  });

  it("leaves one that carries something this version hasn't got, rather than lose it", () => {
    const file = instructionsMarkdown("0.8.0", ["aws"], ["idef0"]).replace(/contents \w+/, "contents 00000000");
    expect(refreshedInstructions(file.replace("lines of IDEF0.", "lines of IDEF0, Petri nets."), "0.9.0")).toBeUndefined();
    expect(refreshedInstructions(file.replace("the aws component", "the aws, oracle component"), "0.9.0")).toBeUndefined();
  });

  it("writes one from before versions were recorded again", () => {
    const before = written.replace(/ Version \S+, contents \w+\./, "");
    expect(before).toMatch(/^<!-- Written by Better Diagrams for VS Code \(Better Diagrams: Add Agent Instructions\)\. Run it again to refresh; edits here are replaced\. -->\n/);
    expect(refreshedInstructions(before, "0.9.0")).toBe(written);
  });

  it("leaves one a newer version wrote, and one that isn't ours", () => {
    expect(refreshedInstructions(stale("0.10.0"), "0.9.0")).toBeUndefined();
    expect(refreshedInstructions(stale("1.0.0"), "0.9.9")).toBeUndefined();
    expect(refreshedInstructions("# Our own notes\n", "0.9.0")).toBeUndefined();
    expect(refreshedInstructions("", "0.9.0")).toBeUndefined();
  });
});

describe("withPointer", () => {
  it("adds a pointer at the end, and replaces its own on a second run", () => {
    const original = "# Agents\n\nRun the tests.\n";
    const once = withPointer(original, "docs/better-diagrams.md");
    expect(once.startsWith("# Agents\n\nRun the tests.\n\n<!-- better-diagrams -->")).toBe(true);
    expect(once).toContain("[docs/better-diagrams.md](docs/better-diagrams.md)");
    const twice = withPointer(once, "../docs/better-diagrams.md");
    expect(twice.match(/<!-- better-diagrams -->/g)).toHaveLength(1);
    expect(twice).toContain("../docs/better-diagrams.md");
    expect(twice.startsWith(original.trimEnd())).toBe(true);
    expect(withPointer(once, "docs/better-diagrams.md")).toBe(once);
  });

  it("can be followed back to the file", () => {
    expect(pointedAt(withPointer("# Agents\n", "docs/better-diagrams.md"))).toBe("docs/better-diagrams.md");
    expect(pointedAt(withPointer("", "../docs/for agents (v2).md"))).toBe("../docs/for agents (v2).md");
    expect(pointedAt("# Agents\n\nSee [docs](docs/x.md) for the format.\n")).toBeUndefined();
  });

  it("starts an empty file with just the pointer", () => {
    expect(withPointer("", "docs/better-diagrams.md")).toMatch(/^<!-- better-diagrams -->\n[\s\S]*<!-- \/better-diagrams -->\n$/);
  });
});

describe("updateDiagramState", () => {
  const work = {
    version: 1,
    nodes: [
      { id: "build", label: "Build", kind: "task", x: 0, y: 0, data: { status: "queued" } },
      { id: "ship", label: "Ship", kind: "milestone", x: 320, y: 0, gates: [{ id: "rm", label: "Release manager", setBy: "person" }] },
    ],
    edges: [{ id: "e1", source: "build", target: "ship" }],
    settings: { dataFields: [{ key: "humanValidated", label: "Approved", type: "approval" }] },
  };
  const at = Date.parse("2026-12-09T10:00:00Z");

  it("changes only the named node and records the change in the history", () => {
    const text = json(work);
    const { text: next, report } = updateDiagramState("work.json", text, { by: "agent:coder", nodes: { build: { data: { status: "running" } } } }, at);
    expect(report).toContain("Updated build in work.json");
    const doc = JSON.parse(next!);
    expect(doc.nodes[0].data).toEqual({ status: "running", updatedAt: "2026-12-09T10:00:00.000Z" });
    expect(doc.nodes[1]).toEqual(work.nodes[1]);
    expect(doc.events).toEqual([
      { at: "2026-12-09T10:00:00.000Z", node: "build", by: "agent:coder", set: { "data.status": "running" }, was: { "data.status": "queued" } },
    ]);
    // The untouched node's text is byte for byte what it was.
    const shipText = JSON.stringify(work.nodes[1], null, 2).split("\n").map((l, i) => (i ? `    ${l}` : l)).join("\n");
    expect(next).toContain(shipText);
  });

  it("refuses what only a person sets, and leaves the file alone", () => {
    const text = json(work);
    const approval = updateDiagramState("work.json", text, { nodes: { build: { data: { humanValidated: { by: "bot", at: "2026-12-09T10:00:00Z" } } } } }, at);
    expect(approval.text).toBeUndefined();
    expect(approval.report).toContain("build:");
    expect(approval.report).toContain("set by a person");
    const gate = updateDiagramState("work.json", text, { nodes: { ship: { gates: { rm: true } } } }, at);
    expect(gate.text).toBeUndefined();
    expect(gate.report).toMatch(/ship: .*person/);
  });

  it("says why a patch that isn't one was not applied", () => {
    expect(updateDiagramState("work.json", json(work), "not a patch", at).report).toMatch(/^work\.json wasn't changed: /);
    expect(updateDiagramState("work.json", "{ nope", { nodes: {} }, at).report).toMatch(/^work\.json wasn't changed: /);
  });
});

describe("fixDiagram", () => {
  it("heals damaged JSON and writes it as the editor saves it", async () => {
    const damaged = "```json\n" + json(shop).replace('"version": 1,', '"version": 1,,').replace(/\}\s*$/, ",}") + "\n```";
    const { text, report } = await fixDiagram("shop.json", damaged);
    expect(report).toContain("its JSON was damaged and was healed first");
    const doc = JSON.parse(text!);
    expect(doc.nodes.map((n: { id: string }) => n.id)).toEqual(["web", "api"]);
  });

  it("leaves a sound file alone", async () => {
    const sound = (await fixDiagram("shop.json", json(shop))).text!;
    expect(await fixDiagram("shop.json", sound)).toEqual({ report: "shop.json needed no repair: the editor reads it exactly as written." });
  });

  it("says what it dropped", async () => {
    const withBadEdge = { ...shop, edges: [...shop.edges, { id: "e2", source: "web", target: "nowhere" }] };
    const { text, report } = await fixDiagram("shop.json", json(withBadEdge));
    expect(JSON.parse(text!).edges).toHaveLength(1);
    expect(report).toContain("What was repaired or dropped:");
  });

  it("says what it dropped from a file it healed first, and keeps the app's own kinds", async () => {
    const damaged = '{"version":1,"nodes":[{"id":"keys","label":"Keys","kind":"vault","colour":"red","x":0,"y":0,}],"edges":[]}';
    const { text, report } = await fixDiagram("keys.json", damaged);
    expect(JSON.parse(text!).nodes[0].kind).toBe("vault");
    expect(report).toContain("its JSON was damaged and was healed first");
    expect(report).toContain('"colour" isn\'t a node property');
  });

  it("reads the app's own frames and icons as the editor does", async () => {
    const text = json({ version: 1, nodes: [{ id: "r", label: "R", kind: "region", collapsed: true, outline: "solid", x: 0, y: 0 }, { id: "v", label: "V", kind: "vault", icon: "vault", x: 300, y: 0 }], edges: [] });
    expect(checkDiagram("a.json", text)).toContain("The editor reads it exactly as written");
    const { text: fixed = text } = await fixDiagram("a.json", text, (doc) => json(doc));
    expect(JSON.parse(fixed).nodes).toMatchObject([{ collapsed: true, outline: "solid" }, { icon: "vault" }]);
  });

  it("keeps a kind and an icon of another app's own, so the tools that write the file don't go round in circles", async () => {
    const theirs = {
      ...shop,
      nodes: [
        { ...shop.nodes[0], kind: "hsm", icon: "hsm-mark" },
        { ...shop.nodes[1], x: 40, y: 10 },
        { id: "zone", label: "Zone", kind: "enclave", collapsed: true, x: 900, y: 0 },
      ],
    };
    const has = (text: string) => JSON.parse(text).nodes.map((n: { kind: string; icon?: string; collapsed?: boolean }) => [n.kind, n.icon, n.collapsed]);
    const { text, report } = await fixDiagram("shop.json", json(theirs));
    expect(has(text!)).toEqual([["hsm", "hsm-mark", undefined], ["service", "none", undefined], ["enclave", "none", true]]);
    expect(report).toContain('The kind "hsm" isn\'t known here: it is kept as written');
    expect(report).not.toContain("became a");
    const again = await fixDiagram("shop.json", text!);
    expect(again.text).toBeUndefined();
    expect(again.report).toMatch(/needed no repair\.\n.*The kind "hsm" isn't known here: it is kept/);

    const checked = checkDiagram("shop.json", text!);
    expect(checked).toContain('The kind "enclave" isn\'t known here: it is kept as written, and drawn as a plain frame.');
    expect(checked).not.toContain("Fix them in the file");
    expect(checked).not.toContain("exactly as written");

    const arranged = await arrangeDiagram("shop.json", text!, { scope: "all" });
    expect(arranged.report).not.toContain("wasn't arranged");
    expect(has(arranged.text!)).toEqual(has(text!));
    const built = await buildDiagram("shop.json", text!, { ops: [{ op: "add_below", id: "api", label: "Ledger" }] });
    expect(built.report).not.toContain("Nothing was built");
    expect(has(built.text!).slice(0, 3)).toEqual(has(text!));
  });

  it("says when a file it healed had been cut off", async () => {
    const whole = json(shop);
    const { text, report } = await fixDiagram("shop.json", whole.slice(0, whole.lastIndexOf('"api"')));
    expect(JSON.parse(text!).nodes.length).toBeLessThanOrEqual(shop.nodes.length);
    expect(report).toContain("The file ended before the diagram did");
    expect((await fixDiagram("shop.json", whole.replace(/\}\s*$/, ",}"))).report).not.toContain("ended before");
  });

  it("leaves a box an agent added unplaced, so arranging places it and moves nothing else", async () => {
    const history = { committedAt: "2026-12-01T00:00:00Z" };
    const added = {
      ...shop,
      nodes: [...shop.nodes, { id: "cache", label: "A cache whose name is longer than the card it would be given", kind: "service", colour: "red" }],
      edges: [...shop.edges, { id: "e2", source: "api", target: "cache" }],
    };
    for (const written of [json(added), json(added).replace(/\}\s*$/, ",}")]) {
      const { text } = await fixDiagram("shop.json", written);
      expect(unplacedIn(JSON.parse(text!))).toEqual(["cache"]);
      const arranged = await arrangeDiagram("shop.json", text!, { history });
      expect(arranged.scope).toBe("new");
      const at = (id: string) => JSON.parse(arranged.text!).nodes.find((n: { id: string }) => n.id === id);
      expect([at("web").x, at("web").y, at("api").x, at("api").y]).toEqual([0, 0, 320, 0]);
      expect(at("cache").x).toBeGreaterThan(320);
    }
  });
});

// Three boxes piled on one another: what a model's guessed coordinates can come to.
const piled = {
  version: 1,
  nodes: [
    { id: "web", label: "Storefront", kind: "service", x: 0, y: 0 },
    { id: "api", label: "Orders API", kind: "service", x: 40, y: 10 },
    { id: "db", label: "Orders DB", kind: "database", x: 80, y: 20 },
  ],
  edges: [
    { id: "e1", source: "web", target: "api" },
    { id: "e2", source: "api", target: "db" },
  ],
};
// The shop with a cache an agent added and gave no position.
const withCache = {
  ...shop,
  nodes: [...shop.nodes, { id: "cache", label: "Cache", kind: "service" }],
  edges: [...shop.edges, { id: "e2", source: "api", target: "cache" }],
};
const unplaced = {
  version: 1,
  nodes: [
    { id: "a", label: "A", kind: "service" },
    { id: "b", label: "B", kind: "service" },
  ],
  edges: [{ id: "e1", source: "a", target: "b" }],
};
const person = { personEditedAt: "2026-12-01T10:00:00.000Z" };
const committed = { committedAt: "2026-11-20T09:00:00+01:00" };
const arranged = { arrangedAt: "2026-12-02T10:00:00.000Z" };

describe("standingOf", () => {
  it("is established once a person has edited or committed it, arranged once the tool laid it out, else new", () => {
    expect(standingOf()).toBe("new");
    expect(standingOf(arranged)).toBe("arranged");
    expect(standingOf({ ...arranged, ...person })).toBe("established");
    expect(standingOf(committed)).toBe("established");
  });
});

describe("unplacedIds", () => {
  it("is the boxes the file gives no x or no y", () => {
    expect(unplacedIn(withCache)).toEqual(["cache"]);
    expect(unplacedIn({ version: 1, nodes: [{ id: "a", x: 1 }, { id: "b", x: 0, y: 0 }], edges: [] })).toEqual(["a"]);
    expect(unplacedIn(shop)).toEqual([]);
  });

  it("isn't one whose position is written as text, which the editor reads: arranging leaves it where it is", async () => {
    const far = { id: "far", label: "Far", kind: "service", x: "700", y: "400" };
    const raw = { ...shop, nodes: [...shop.nodes, far], edges: [...shop.edges, { id: "e2", source: "api", target: "far" }] };
    expect(unplacedIn(raw)).toEqual([]);
    expect(checkDiagram("shop.json", json(raw), committed)).not.toContain("without a position");
    expect(arrangePlan(json(raw), { history: committed })).toEqual({ scope: "polish" });
    const { text } = await arrangeDiagram("shop.json", json(raw), { history: committed });
    const { x, y } = text ? JSON.parse(text).nodes[2] : { x: 700, y: 400 };
    expect([x, y]).toEqual([700, 400]);
  });
});

// A source standing outside the shop's API: only the API's own level draws it, and works out where.
const withSource = {
  ...shop,
  nodes: [...shop.nodes, { id: "crm", label: "CRM", kind: "service", parentId: "api", outside: "left" }],
};

describe("a box standing outside its parent", () => {
  it("isn't one still to be placed: there is nothing to arrange, and arranging changes nothing", async () => {
    const report = checkDiagram("shop.json", json(withSource), arranged);
    expect(report).not.toContain("without a position");
    expect(report).toContain("Nothing to arrange.");
    expect(arrangePlan(json(withSource), { history: arranged })).toEqual({ scope: "polish" });
    expect((await arrangeDiagram("shop.json", json(withSource), { history: arranged })).text).toBeUndefined();
  });

  it("is said to be placed by its parent's level when it is asked for, not to be locked", async () => {
    const { text, report } = await arrangeDiagram("shop.json", json(withSource), { history: arranged, ids: ["crm"] });
    expect(text).toBeUndefined();
    expect(report).toContain("Left crm as it is: a box standing outside its parent is placed by its parent's own level.");
    expect(report).not.toContain("locked");
  });

  it("doesn't make a diagram with nothing placed look partly placed, or one box at the origin look like none", () => {
    const beside = { id: "src", label: "Src", kind: "service", parentId: "a", outside: "left", x: 0, y: 0 };
    expect(arrangePlan(json({ ...unplaced, nodes: [...unplaced.nodes, beside] }), { history: person })).toEqual({ scope: "all" });
    const one = { version: 1, nodes: [{ id: "a", label: "A", kind: "service", x: 0, y: 0 }, beside], edges: [] };
    expect(checkDiagram("one.json", json(one), arranged)).not.toContain("nothing in it has a position yet");
  });
});

describe("checkDiagram's layout", () => {
  it("measures a messy new diagram and says to arrange all of it if the agent made it", () => {
    const report = checkDiagram("piled.json", json(piled), {});
    expect(report).toMatch(/Layout: score \d+\/100 \(diagrams arranged by hand score 90 and up\); errors: boxes overlap ×\d/);
    expect(report).toContain("How new: new.");
    expect(report).toContain('if you created this diagram for this request, arrange it: arrange_better_diagram with scope "all"');
    expect(report).toContain('If it was there before this request, keep its arrangement');
  });

  it("keeps a person's arrangement: place what was added, rearrange it all only on request", () => {
    const report = checkDiagram("piled.json", json(piled), { ...person, ...committed });
    expect(report).toContain(
      "How new: established: a person changed it in the diagram editor on 2026-12-01, and it was committed to git on 2026-11-20.",
    );
    expect(report).toContain('scope "new" and the ids of the boxes you added');
    expect(report).toContain("Arrange all of it only if the person asks; VS Code asks them to confirm.");
  });

  it("reads a diagram the tool arranged as a follow-up", () => {
    const report = checkDiagram("piled.json", json(piled), arranged);
    expect(report).toContain("How new: arranged by the arrange tool on 2026-12-02.");
    expect(report).toContain("it has been arranged once already, so keep that arrangement");
  });

  it("names the boxes without a position", () => {
    expect(checkDiagram("shop.json", json(withCache), person)).toContain("1 box without a position (cache): it opens at the top left, over whatever is there.");
  });

  it("says to lay out a diagram with nothing placed, however settled it is", () => {
    const report = checkDiagram("new.json", json(unplaced), person);
    expect(report).toContain("Layout: nothing in it has a position yet.");
    expect(report).toContain('Next: arrange it. arrange_better_diagram with scope "all" lays out the whole diagram.');
  });

  it("measures JSON text, which has no history to go by", () => {
    const report = checkDiagram("The JSON", json(piled));
    expect(report).toContain("Layout: score");
    expect(report).not.toContain("How new");
  });
});

describe("arrangePlan", () => {
  it("lays out all of a new diagram, and asks no one", () => {
    expect(arrangePlan(json(piled))).toEqual({ scope: "all" });
  });

  it("places what was added to a settled diagram, else polishes it", () => {
    expect(arrangePlan(json(withCache), { history: person })).toEqual({ scope: "new" });
    expect(arrangePlan(json(piled), { history: arranged, ids: ["db"] })).toEqual({ scope: "new" });
    expect(arrangePlan(json(piled), { history: arranged })).toEqual({ scope: "polish" });
    expect(arrangePlan(json(piled), { history: arranged, mode: "flow" })).toEqual({ scope: "all" });
    // "auto" is what leaving them out means: a model filling in every field doesn't widen a follow-up.
    expect(arrangePlan(json(withCache), { history: arranged, mode: "auto", direction: "auto" })).toEqual({ scope: "new" });
    expect(arrangePlan(json(piled), { history: person, mode: "auto" })).toEqual({ scope: "polish" });
  });

  it("asks the person before all of an established diagram is laid out again", () => {
    expect(arrangePlan(json(piled), { history: arranged, scope: "all" })).toEqual({ scope: "all" });
    expect(arrangePlan(json(piled), { history: { ...person, ...committed }, scope: "all" })).toEqual({
      scope: "all",
      ask: "A person changed it in the diagram editor on 2026-12-01, and it's committed to git (2026-11-20). Arranging all of it may move every box in it.",
    });
    // Nothing placed is nothing to lose.
    expect(arrangePlan(json(unplaced), { history: person, scope: "new" })).toEqual({ scope: "all" });
  });

  it("has nothing to plan for what can't be arranged", () => {
    expect(arrangePlan("{")).toBeUndefined();
    expect(arrangePlan(json({ version: 1, participants: [], messages: [] }))).toBeUndefined();
  });
});

describe("arrangeDiagram", () => {
  const at = (text: string, id: string) => {
    const n = JSON.parse(text).nodes.find((m: { id: string }) => m.id === id);
    return [n.x, n.y];
  };

  it("lays out all of a new diagram, and says how the layout measures before and after", async () => {
    const { text, report, scope } = await arrangeDiagram("piled.json", json(piled));
    expect(scope).toBe("all");
    // Best fit: the boxes' own arrangement, polished, when that measures about as well as placing them afresh.
    expect(report).toMatch(/^(Arranged all of piled\.json: placed from the graph \(Best fit\)|Kept piled\.json's arrangement, which measures about as well as Best fit's, and polished it)\. Layout score (\d+) → (\d+) \(boxes overlap 3 → 0, line runs through a box 2 → 0\)\./);
    const [, before, after] = report.match(/Layout score (\d+) → (\d+)/)!;
    expect(Number(after)).toBeGreaterThan(Number(before));
    expect(report).toContain("The person can take it back with Undo.");
    expect(checkDiagram("piled.json", text!, {})).toContain("Nothing to arrange.");
  });

  it("uses the arrangement asked for, and records it for the editor's next Tidy", async () => {
    const { text, report } = await arrangeDiagram("piled.json", json(piled), { mode: "flow" });
    expect(JSON.parse(text!).settings.arrange).toBe("flow");
    expect(report).toMatch(/^Arranged all of piled\.json: placed left to right \(Flow\), and set it to arrange that way at its next Tidy\./);
  });

  it("places only what was added, beside what it's wired to, and moves nothing else", async () => {
    const { text, report, scope } = await arrangeDiagram("shop.json", json(withCache), { history: person });
    expect(scope).toBe("new");
    expect(report).toMatch(/^Placed cache in shop\.json beside what it's wired to\. Nothing else moved\. Layout score/);
    expect(at(text!, "web")).toEqual([0, 0]);
    expect(at(text!, "api")).toEqual([320, 0]);
    expect(at(text!, "cache")[0]).toBeGreaterThan(320);
  });

  it("says when there's nothing to place, or no such box", async () => {
    expect((await arrangeDiagram("shop.json", json(shop), { history: person, scope: "new" })).report).toBe(
      "Nothing to place in shop.json: give the ids of the boxes you added as ids.",
    );
    const { report } = await arrangeDiagram("shop.json", json(withCache), { history: person, ids: ["ghost"] });
    expect(report).toMatch(/^Placed cache in shop\.json beside what it's wired to\. Nothing else moved\. No box has the id ghost\. Layout score/);
  });

  it("takes \"auto\" for what leaving mode and direction out means, unless the diagram is set otherwise", async () => {
    // A follow-up with every field filled in places what was added, and moves nothing else.
    const filled = await arrangeDiagram("shop.json", json(withCache), { history: arranged, mode: "auto", direction: "auto" });
    expect(filled.report).toMatch(/^Placed cache in shop\.json beside what it's wired to\. Nothing else moved\./);
    // Best fit, which keeps an arrangement that measures well, as with no mode at all.
    const best = await arrangeDiagram("shop.json", json(shop), { scope: "all", mode: "auto", direction: "auto" });
    expect(best.text).toBeUndefined();
    expect(best.report).toMatch(/^Kept shop\.json's arrangement/);
    // A diagram set to Flow, and to read downward, is set back to Best fit and no set direction.
    const set = { ...piled, settings: { arrange: "flow", layout: { direction: "down" } } };
    const back = await arrangeDiagram("piled.json", json(set), { scope: "all", mode: "auto", direction: "auto" });
    expect(JSON.parse(back.text!).settings).toEqual({ arrange: "auto" });
    expect(back.report).toMatch(/^Arranged all of piled\.json: placed from the graph \(Best fit\), and set it to arrange that way/);
  });

  it("places a box with no position before it polishes", async () => {
    const { text, report } = await arrangeDiagram("shop.json", json(withCache), { history: person, scope: "polish" });
    expect(report).toMatch(/^Placed cache, which had no position, then polished shop\.json/);
    expect(at(text!, "cache")[0]).toBeGreaterThan(320);
  });

  it("keeps mode and direction to laying out the whole diagram", async () => {
    expect((await arrangeDiagram("shop.json", json(withCache), { scope: "new", mode: "flow" })).report).toBe(
      'mode and direction lay out the whole diagram: they go with scope "all", not "new".',
    );
    expect((await arrangeDiagram("shop.json", json(shop), { mode: "sideways" as never })).report).toMatch(/^mode is one of auto, flow/);
  });

  it("leaves a diagram a polish can't improve as it was", async () => {
    const result = await arrangeDiagram("shop.json", json(shop), { scope: "polish" });
    expect(result.text).toBeUndefined();
    expect(result.report).toBe("Left shop.json as it was: a polish wouldn't improve its arrangement. Layout score 100 → 100.");
  });

  it("won't write a diagram that reading would change, nor arrange what has no layout", async () => {
    const odd = { ...piled, nodes: [{ ...piled.nodes[0], colour: "red" }, ...piled.nodes.slice(1)] };
    const refused = await arrangeDiagram("odd.json", json(odd));
    expect(refused.text).toBeUndefined();
    expect(refused.report).toMatch(/^odd\.json wasn't arranged: the editor would repair or drop 1 thing as it reads it/);
    expect((await arrangeDiagram("seq.json", json({ version: 1, participants: [], messages: [] }))).report).toMatch(/is a sequence diagram/);
    expect((await arrangeDiagram("bad.json", "{")).report).toMatch(/^bad\.json isn't valid JSON .* validate_better_diagram with fix: true\.$/);
  });
});
