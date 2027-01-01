/**
 * shell.ts — the agent tools' words for an agent that has a shell: a report
 * that ends in "arrange_better_diagram with …" ends in the command that does it.
 */
import { BUILD_DESCRIPTION, BUILD_FIELDS } from "./tools";

/** What each tool is as a command, the longer wordings first. `<file>` is the diagram. */
const COMMAND_FOR: ReadonlyArray<readonly [string, string]> = [
  ["validate_better_diagram with fix: true", "`bd-state fix <file>`"],
  ['arrange_better_diagram with scope "polish"', "`bd-layout fix <file> --write`"],
  ['arrange_better_diagram with scope "new" and the ids of the boxes you added', "`bd-layout add <file> --write`"],
  ['arrange_better_diagram with scope "all"', "`bd-layout best <file> --write`"],
  ["arrange_better_diagram", "`bd-layout`"],
  ["compare_better_diagram_layouts", "`better-diagrams compare`"],
  ["validate_better_diagram", "`better-diagrams check <file>`"],
  ["get_better_diagrams_schema", "`better-diagrams prompt`"],
  ["render_better_diagram", "`better-diagrams render <file>`"],
  ["build_better_diagram", "`better-diagrams build`"],
  ["update_better_diagram_state", "`bd-state set <file>`"],
  ["import_better_diagram", "`better-diagrams import`"],
  ["export_better_diagram", "`better-diagrams export <file>`"],
];

/** `said`, a tool's answer about `file`, with the commands in place of the tools it names. */
export const inShell = (said: string, file = "<file>"): string => COMMAND_FOR.reduce((text, [tool, command]) => text.replaceAll(tool, command.replace("<file>", file)), said);

/** What `better-diagrams build --help` says under its usage: each operation, and what it takes. */
export function buildHelp(): string {
  const fields = Object.entries(BUILD_FIELDS).flatMap(([name, field]) => (name === "op" || !("description" in field) ? [] : [`  ${name}: ${field.description}${"enum" in field ? ` One of ${field.enum.join(", ")}.` : ""}`]));
  return inShell(
    [
      'The steps are a JSON list, in a file or on stdin (-): [{ "op": "insert_on_line", "from": "web", "to": "api", "label": "Cache" }, …]',
      "",
      BUILD_DESCRIPTION,
      "",
      "What a step takes beside its op:",
      ...fields,
    ].join("\n"),
  );
}
