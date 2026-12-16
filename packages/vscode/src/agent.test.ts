import { describe, expect, it } from "vitest";
import { EMPTY_TEMPLATE, buildSequencePrompt, templatePromptContext } from "@mosphere/better-diagrams";
import { registry } from "@app/documents.js";
import {
  INSTRUCTIONS_MARK,
  checkDiagram,
  fixDiagram,
  instructionsMarkdown,
  promptKindOf,
  schemaAnswer,
  schemaPrompt,
  updateDiagramState,
  withPointer,
} from "./agent";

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
    const text = instructionsMarkdown(["aws"]);
    expect(text.startsWith(INSTRUCTIONS_MARK)).toBe(true);
    expect(text).toContain(schemaPrompt({ clouds: ["aws"] }));
    expect(text).toContain(buildSequencePrompt());
    // The brief, and only the brief: the architecture prompt isn't repeated.
    expect(text).toMatch(/## Task flows\n\nA task flow is an architecture document whose nodes are tasks\. On top of the above:\n\nTASK FLOW: this diagram is a work plan[^\n]*\n\n## Sequence diagrams/);
    expect(text.split("You convert software requirements").length).toBe(2);
    expect(text).toContain("#betterDiagramsValidate");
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
});
