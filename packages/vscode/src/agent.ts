/**
 * agent.ts — the agent tools (packages/better-diagrams/src/agent, which
 * `better-diagrams mcp` offers too) as this extension hands them over: with
 * the web app's reading of a document, and VS Code's own confirmation and
 * Undo. And the instructions file Add Agent Instructions writes, for agents
 * that read files instead of calling tools.
 *
 * Pure. The language model tools and the command (agent-tools.ts) wrap it.
 */
import { buildSequencePrompt } from "@mosphere/better-diagrams";
import * as tools from "@mosphere/better-diagrams/agent";
import { VALIDATE, kindOf, lossOf, registry, validateDoc } from "@app/documents.js";

export {
  ARRANGE_SCOPES,
  BUILD_OPS,
  CLOUDS,
  DIAGRAM_FORMATS,
  NoRaster,
  PICTURE_LOOKS,
  PICTURE_THEMES,
  DIAGRAM_KINDS,
  EXPORT_FORMATS,
  IMPORT_FORMATS,
  committedAt,
  diagramFormatOf,
  fileNameFor,
  fittedScale,
  formatFor,
  importReport,
  importSource,
  notForExport,
  isNumberTable,
  optionLines,
  standingOf,
  svgToPng,
  unplacedIds,
  updateDiagramState,
  type ArrangePlan,
  type ArrangeRequest,
  type ArrangeScope,
  type BuildRequest,
  type BuildResult,
  type DiagramHistory,
  type DiagramKind,
  type DiagramStanding,
  type ExportFormat,
  type ImportArgs,
  type ImportedFile,
  type LayoutOption,
  type PictureRequest,
  type SchemaRequest,
} from "@mosphere/better-diagrams/agent";

const HOST: tools.AgentHost = {
  registry,
  VALIDATE,
  kindOf,
  validateDoc,
  lossOf,
  says: { confirm: "VS Code asks them to confirm", undo: true },
};

/** A tool as VS Code hands it over. */
const here =
  <Given extends unknown[], Answer>(tool: (host: tools.AgentHost, ...given: Given) => Answer) =>
  (...given: Given): Answer =>
    tool(HOST, ...given);

/** The diagramming methods whose packs a prompt can carry, as a list to choose from. */
export const METHODS = tools.methodsOf(HOST);
export const promptKindOf = here(tools.promptKindOf);
export const schemaPrompt = here(tools.schemaPrompt);
export const schemaAnswer = here(tools.schemaAnswer);
export const checkDiagram = here(tools.checkDiagram);
export const fixDiagram = here(tools.fixDiagram);
export const arrangePlan = here(tools.arrangePlan);
export const arrangeDiagram = here(tools.arrangeDiagram);
export const buildDiagram = here(tools.buildDiagram);
export const drawDiagram = here(tools.drawDiagram);
export const compareLayouts = here(tools.compareLayouts);
export const importDiagrams = here(tools.importDiagrams);
export const planImport = here(tools.planImport);
export const fileNumbers = here(tools.fileNumbers);
export const formatsOf = here(tools.formatsOf);
export const exportDiagram = here(tools.exportDiagram);

/**
 * The one stretch of text `longer` adds to `base`: the task-flow prompt is
 * the architecture prompt with its brief inserted (before any extra rules).
 * All of `longer`, should it ever differ some other way.
 */
function inserted(base: string, longer: string): string {
  let start = 0;
  while (start < base.length && base[start] === longer[start]) start++;
  let end = 0;
  while (end < base.length - start && base[base.length - 1 - end] === longer[longer.length - 1 - end]) end++;
  return start + end === base.length ? longer.slice(start, longer.length - end).trim() : longer;
}

/** The instructions file's first line: how a later run knows the file is its own to rewrite. */
export const INSTRUCTIONS_MARK = "<!-- Written by Better Diagrams for VS Code";

/**
 * A short fingerprint of `text` (32-bit FNV-1a). The file records the one it
 * was written with, so whether it is out of date is asked of what was written,
 * not of what a formatter or a checkout's line endings have made of it since.
 */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, "0");
}

const STAMP = /^<!--[^>]*? Version (\d+)\.(\d+)\.(\d+)\S*, contents ([0-9a-f]{8})\. -->/;

/** The fingerprint an instructions file was written with; undefined for one from before they were recorded. */
export const instructionsPrint = (text: string): string | undefined => STAMP.exec(text)?.[4];

/** The clouds and methods an instructions file says it carries, by the names it gives them. */
function carried(text: string): { clouds: string[]; methods: string[] } {
  const said = /It\s+carries\s+(?:the\s+([\w,\s]+?)\s+component\s+packs)?(?:\s+and\s+)?(?:the\s+elements\s+and\s+lines\s+of\s+([^.]+))?\./.exec(text);
  const names = (list = "") => list.split(",").map((name) => name.trim().replace(/\s+/g, " ")).filter(Boolean);
  return { clouds: names(said?.[1]), methods: names(said?.[2]) };
}

/**
 * What an instructions file written earlier would say if `version` wrote it
 * now, for the same clouds and methods; undefined when it is up to date, or
 * isn't ours, or carries something this version can't give it. A file a newer
 * version wrote is up to date: two people on different versions would
 * otherwise each be asked to undo the other's.
 */
export function refreshedInstructions(text: string, version: string): string | undefined {
  if (!text.startsWith(INSTRUCTIONS_MARK)) return undefined;
  const { clouds, methods } = carried(text);
  const known = METHODS.filter((method) => methods.includes(method.label));
  if (known.length < methods.length || clouds.some((cloud) => !(tools.CLOUDS as readonly string[]).includes(cloud))) return undefined;
  const fresh = instructionsMarkdown(version, clouds, known.map((method) => method.id));
  const written = STAMP.exec(text);
  if (!written) return fresh;
  const mine = version.split(/[.-]/).map(Number);
  const ahead = [0, 1, 2].map((i) => Number(written[i + 1]) - (mine[i] || 0)).find((difference) => difference !== 0) ?? 0;
  return ahead > 0 || written[4] === instructionsPrint(fresh) ? undefined : fresh;
}

/**
 * The repo's instructions for agents that read files rather than call
 * tools: what a diagram is here, how to keep one intact, and the format
 * itself (architecture, the task-flow addition, sequence). `version` is the
 * extension's own, recorded with the text's fingerprint in the first line.
 */
export function instructionsMarkdown(version: string, requested: readonly string[] = [], asked: readonly string[] = []): string {
  const clouds = requested.filter((cloud) => (tools.CLOUDS as readonly string[]).includes(cloud));
  const methods = METHODS.filter((method) => asked.includes(method.id));
  const architecture = schemaPrompt({ kind: "architecture", clouds, methods: methods.map((method) => method.id) });
  const taskBrief = inserted(architecture, schemaPrompt({ kind: "tasks", clouds }));
  const packs = [
    ...(clouds.length ? [`the ${clouds.join(", ")} component packs`] : []),
    ...(methods.length ? [`the elements and lines of ${methods.map((method) => method.label).join(", ")}`] : []),
  ];
  const scope = packs.length ? ` It carries ${packs.join(" and ")}.` : "";
  const body = `# Better Diagrams

Diagrams in this repo are Better Diagrams documents: JSON files with a \`"nodes"\` array (an
architecture diagram or a task flow) or a \`"participants"\` array (a sequence diagram). People
open them in the Better Diagrams editor, in VS Code (Open With… → Better Diagrams) or in a
browser (\`npx @mosphere/better-diagrams path/to/diagram.json\`), and edits save back to the file.

When you write or edit one:

- Follow the format below. Where it says to respond with JSON, write that JSON to the file.
- Keep every id that stays: other elements, and people's links, refer to them.
- A key the format doesn't have, or a value outside its vocabulary, is dropped the next time
  someone edits the file in the editor.
- In VS Code, the \`#betterDiagramsValidate\` tool says what the editor would repair or drop in a
  file, and lists the diagram's checks. Run it on each file you write and fix what it reports.
  Elsewhere, \`npx @mosphere/better-diagrams check <file>\` says what it would repair or drop.
- Look at what you made: \`npx @mosphere/better-diagrams render <file> --out <picture.png>\` draws it
  as the editor does.
- Arrange a diagram only as far as its arrangement is yours. One you created for this request
  may be laid out whole. In one that was there before, above all one a person has edited or
  committed, place only the boxes you added and leave the rest where it is: people find their
  way round a diagram by where things are. A new diagram can leave out positions and sizes; the
  editor lays it out as it opens it.
- In VS Code, \`#betterDiagramsArrange\` does both with the editor's own arrangements: scope
  \`"all"\` lays out the whole diagram, scope \`"new"\` places just the boxes you name beside what
  they're wired to. \`#betterDiagramsValidate\` measures the layout and says how new the file is.
  \`#betterDiagramsBuild\` adds to an existing diagram's hierarchy by box id (and an indented
  outline as boxes), placing what it adds without moving the rest, and draws a box open with
  what is inside it, or closed again.
  Elsewhere, \`npx -p @mosphere/better-diagrams bd-layout best <file> --write\` lays out a new
  diagram (keeping its placement if that already measures well), \`bd-layout add <file> --write\`
  places just the boxes that have no position, and \`bd-layout lint <file>\` measures one.

## Architecture diagrams

The prompt the editor gives its own AI.${scope}

${architecture}

## Task flows

A task flow is an architecture document whose nodes are tasks. On top of the above:

${taskBrief}

## Sequence diagrams

${buildSequencePrompt()}
`;
  return `${INSTRUCTIONS_MARK} (Better Diagrams: Add Agent Instructions). Run it again to refresh; edits here are replaced. Version ${version}, contents ${fingerprint(body)}. -->
${body}`;
}

/** Where a pointer to the instructions starts and ends in AGENTS.md, CLAUDE.md and the like. */
const POINTER_START = "<!-- better-diagrams -->";
const POINTER_END = "<!-- /better-diagrams -->";

/**
 * `existing` (a repo's AGENTS.md, say) with a pointer to the instructions
 * at `path`, relative to it: added at the end, or replacing the pointer an
 * earlier run added. Everything else in the file is left as it was.
 */
export function withPointer(existing: string, path: string): string {
  const pointer = `${POINTER_START}
Diagrams here are Better Diagrams JSON files. Before writing or editing one, read
[${path}](${path}) for the format and how to keep a diagram intact.
${POINTER_END}`;
  const start = existing.indexOf(POINTER_START);
  const end = existing.indexOf(POINTER_END, start);
  if (start !== -1 && end !== -1) return existing.slice(0, start) + pointer + existing.slice(end + POINTER_END.length);
  if (!existing.trim()) return `${pointer}\n`;
  return `${existing.replace(/\s*$/, "")}\n\n${pointer}\n`;
}

/** The path a pointer in `existing` leads to, relative to that file; undefined when it has none. */
export function pointedAt(existing: string): string | undefined {
  const start = existing.indexOf(POINTER_START);
  const end = existing.indexOf(POINTER_END, start);
  if (start === -1 || end === -1) return undefined;
  return /\]\((.+?)\)\s+for\s+the\s+format/.exec(existing.slice(start, end))?.[1];
}
