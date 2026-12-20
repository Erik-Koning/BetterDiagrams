import { describe, expect, it } from "vitest";
import { EMPTY_TEMPLATE, buildSequencePrompt, templatePromptContext } from "@mosphere/better-diagrams";
import { registry } from "@app/documents.js";
import {
  INSTRUCTIONS_MARK,
  arrangeDiagram,
  arrangePlan,
  checkDiagram,
  standingOf,
  unplacedIds,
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
    expect(unplacedIds(withCache)).toEqual(["cache"]);
    expect(unplacedIds({ nodes: [{ id: "a", x: 1 }, { id: "b", x: 0, y: 0 }] })).toEqual(["a"]);
    expect(unplacedIds({ participants: [] })).toEqual([]);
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
