/** What an agent in a chat can do, an agent with a shell can: the tools, the commands and the skill, held against each other. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BUILD_OPS, buildDiagram } from "./build";
import { updateDiagramState } from "./check";
import { DOCUMENTS } from "./host.fixture";
import { buildHelp, inShell } from "./shell";
import { BUILD_FIELDS, folderTools } from "./tools";

const at = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const COMMANDS = at("../../bin/agent-commands.mjs");
const SKILL = at("../../../../plugins/better-diagrams/skills/better-diagrams/SKILL.md");
const tools = folderTools({ root: process.cwd(), home: process.cwd(), documents: DOCUMENTS }).map((tool) => tool.name);
const host = { ...DOCUMENTS, says: { confirm: "", undo: false } };
const doc = (more: object = {}) => JSON.stringify({ version: 1, nodes: [{ id: "a", label: "A", kind: "service", x: 0, y: 0 }, { id: "b", label: "B", kind: "service", x: 300, y: 0 }], edges: [{ id: "x", source: "a", target: "b" }], ...more });

/** Each tool as the skill has an agent do it. Reading and writing a file is what an agent with a shell has of its own. */
const IN_SHELL: Record<string, string | null> = {
  get_better_diagrams_schema: "bd prompt",
  read_better_diagram: null,
  write_better_diagram: null,
  validate_better_diagram: "bd check",
  render_better_diagram: "bd render",
  arrange_better_diagram: "bd-layout best",
  compare_better_diagram_layouts: "bd compare",
  build_better_diagram: "bd build",
  update_better_diagram_state: "bd-state set",
  import_better_diagram: "bd import",
  export_better_diagram: "bd export",
};

describe("an agent with a shell", () => {
  it("has a command for each tool, and the skill tells of it", () => {
    expect(Object.keys(IN_SHELL).sort()).toEqual([...tools].sort());
    for (const command of Object.values(IN_SHELL)) {
      if (!command) continue;
      expect(SKILL, command).toContain(`${command} `);
      if (command.startsWith("bd ")) expect(COMMANDS, command).toContain(`"better-diagrams ${command.slice(3)} `);
    }
    // What the tools take in one more way: a table of numbers.
    expect(SKILL).toContain("--into ");
  });

  it("is told of every step and what each takes", () => {
    const help = buildHelp();
    for (const op of BUILD_OPS) expect(help, op).toContain(op);
    for (const field of Object.keys(BUILD_FIELDS)) if (field !== "op") expect(help, field).toContain(`\n  ${field}: `);
    expect(help).not.toMatch(/_better_diagram/);
  });

  it("is never sent to a tool it hasn't got", async () => {
    for (const [name, command] of Object.entries(IN_SHELL)) if (command) expect(inShell(`Try ${name} next.`), name).toMatch(/^Try `(better-diagrams|bd-layout|bd-state)\b[^`]*` next\.$/);
    const answers = [
      await buildDiagram(host, "a.json", "{ broken", { ops: [{ op: "add_below", id: "a", label: "N" }] }),
      await buildDiagram(host, "a.json", doc({ mystery: 1 }), { ops: [{ op: "add_below", id: "a", label: "N" }] }),
      await buildDiagram(host, "a.json", doc(), { ops: [{ op: "add_below", id: "a", label: "N", kind: "nonesuch" }] }),
      await buildDiagram(host, "a.json", doc(), { ops: [{ op: "fix_checks", rule: "nonesuch" }] }),
    ];
    for (const { done, text, report } of answers) {
      expect([done, text]).toEqual([false, undefined]);
      expect(report).toMatch(/better_diagram/);
      expect(inShell(report, "a.json")).not.toMatch(/_better_diagram|<file>/);
    }
  });

  it("can do what the skill shows, as it is written there", async () => {
    const [steps, patch, ...more] = [...SKILL.matchAll(/```json\n([^]*?)\n```/g)].map((match) => match[1]!);
    expect(more).toEqual([]);
    const shop = { version: 1, nodes: [{ id: "web", label: "Web", kind: "service", x: 0, y: 0 }, { id: "api", label: "API", kind: "service", x: 300, y: 0 }, { id: "design", label: "Design", kind: "task", x: 0, y: 300 }, { id: "build", label: "Build", kind: "task", x: 300, y: 300 }], edges: [{ id: "x", source: "web", target: "api" }] };
    const built = await buildDiagram(host, "a.json", JSON.stringify(shop), { ops: steps });
    expect(built.created, built.report).toHaveLength(2);
    const told = updateDiagramState("a.json", JSON.stringify(shop), JSON.parse(patch!));
    expect(told.report).not.toContain("Left as they were");
    const after = Object.fromEntries(JSON.parse(told.text!).nodes.map((node: { id: string }) => [node.id, node]));
    expect([after.build.progress, after.api.data.status]).toEqual([60, "passed"]);
  });

  it("hears whether its steps went in, also when they came to nothing new", async () => {
    const twice = await buildDiagram(host, "a.json", doc(), { ops: [{ op: "reorder", ids: ["a", "b"] }] });
    expect(twice.done).toBe(true);
    const refused = await buildDiagram(host, "a.json", doc(), { ops: [{ op: "add_below", id: "nobody", label: "N" }] });
    expect(refused).toMatchObject({ done: false, refused: [{ index: 1 }] });
  });
});
