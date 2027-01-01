/**
 * agent-tools.ts — agent.ts in VS Code. Language model tools, which
 * Copilot's agent mode (and any extension calling vscode.lm.invokeTool) uses
 * when it needs them, or when a person names them with #: the format, the
 * same prompt handed to the person to copy, a check of a file, progress
 * reported on one, and its layout arranged as far as the arrangement is the
 * agent's (history.ts says whose it is). And the Add Agent Instructions command, for agents that
 * read files instead of calling tools (Claude Code, Codex, Cursor): the
 * format written into the repo, with a pointer to it from the files those
 * agents read first.
 */
import { isAbsolute, posix } from "node:path";
import * as vscode from "vscode";
import type { ArrangeMode, LayoutDirection } from "@mosphere/better-diagrams";
import {
  CLOUDS,
  DIAGRAM_KINDS,
  INSTRUCTIONS_MARK,
  METHODS,
  NoRaster,
  PICTURE_LOOKS,
  PICTURE_THEMES,
  arrangeDiagram,
  arrangePlan,
  buildDiagram,
  checkDiagram,
  committedAt,
  compareLayouts,
  drawDiagram,
  fittedScale,
  instructionsMarkdown,
  instructionsPrint,
  optionLines,
  pointedAt,
  promptKindOf,
  refreshedInstructions,
  schemaAnswer,
  schemaPrompt,
  svgToPng,
  withPointer,
  type ArrangeRequest,
  type ArrangeScope,
  type DiagramHistory,
  type DiagramKind,
  type LayoutOption,
  type PictureRequest,
  type SchemaRequest,
  updateDiagramState,
  fixDiagram,
} from "./agent";
import { readView } from "./editor";
import { diagramText } from "./files";
import type { FileRecords } from "./history";

export const SCHEMA_TOOL = "get_better_diagrams_schema";
export const PROMPT_TOOL = "show_better_diagrams_prompt";
export const VALIDATE_TOOL = "validate_better_diagram";
export const STATE_TOOL = "update_better_diagram_state";
export const ARRANGE_TOOL = "arrange_better_diagram";
export const BUILD_TOOL = "build_better_diagram";
export const RENDER_TOOL = "render_better_diagram";
export const COMPARE_TOOL = "compare_better_diagram_layouts";

/** The files agents read on their own, where the command can leave a pointer. */
const AGENT_FILES = ["AGENTS.md", "CLAUDE.md", ".github/copilot-instructions.md"];

/** Where the command offers to write the instructions, in the folder. */
const INSTRUCTIONS_PATH = "docs/better-diagrams.md";

const CLOUD_LABELS: Record<(typeof CLOUDS)[number], string> = { aws: "AWS", azure: "Azure", gcp: "Google Cloud" };

interface SchemaInput {
  kind?: DiagramKind;
  clouds?: string[];
  methods?: string[];
  geometry?: boolean;
  file?: string;
}

interface ValidateInput {
  file?: string;
  json?: string;
  /** Write the repaired file back, in the editor's formatting. */
  fix?: boolean;
}

interface ArrangeInput {
  file?: string;
  scope?: ArrangeScope;
  /** The boxes to place, for scope "new": an array, or their ids in a string, comma-separated. */
  ids?: unknown;
  mode?: ArrangeMode;
  direction?: LayoutDirection;
  /** Who stands beside whom, a row a line: text, or a list of lines. */
  rows?: unknown;
  /** With rows: the boxes side by side in the order that crosses fewest lines. */
  untangle?: boolean;
}

interface RenderInput extends Pick<PictureRequest, "level" | "theme" | "look"> {
  file?: string;
}

interface CompareInput extends Pick<PictureRequest, "theme"> {
  file?: string;
  rows?: unknown;
}

interface BuildInput {
  file?: string;
  /** The operations, in order (see the library's src/agent/build.ts): an array, or its JSON text. */
  ops?: unknown;
}

interface StateInput {
  file?: string;
  /** The state patch (see state-patch.ts), as an object or its JSON text. */
  patch?: unknown;
}

/**
 * Replace a file's text as one edit — one step of VS Code's undo — and save
 * it if it had no unsaved changes of its own, so other tools read what was written.
 */
export async function writeText(uri: vscode.Uri, text: string): Promise<void> {
  const document = await vscode.workspace.openTextDocument(uri);
  const wasDirty = document.isDirty;
  const edit = new vscode.WorkspaceEdit();
  edit.replace(uri, document.validateRange(new vscode.Range(0, 0, document.lineCount, 0)), text);
  if (!(await vscode.workspace.applyEdit(edit))) throw new Error(`VS Code wouldn't write ${vscode.workspace.asRelativePath(uri)}.`);
  if (!wasDirty) await document.save();
}

export const answer = (text: string) => new vscode.LanguageModelToolResult([new vscode.LanguageModelTextPart(text)]);

/** A URI or an absolute path as one; undefined for a path relative to the workspace. */
export const fixedUri = (path: string) => {
  const uri = /^[a-z][a-z0-9+.-]+:\/\//i.test(path) ? vscode.Uri.parse(path) : isAbsolute(path) ? vscode.Uri.file(path) : undefined;
  // "/work/../elsewhere" isn't in /work, and only reads as if it were.
  return uri && uri.with({ path: posix.normalize(uri.path) });
};

/** Every place an agent's path could mean: itself, or a path in each of the workspace's folders. */
const candidatesFor = (path: string): vscode.Uri[] => {
  const fixed = fixedUri(path);
  return fixed ? [fixed] : (vscode.workspace.workspaceFolders ?? []).map((folder) => vscode.Uri.joinPath(folder.uri, path));
};

/** Whether an agent's path leaves the workspace: an absolute one, or one that climbs out of a folder with `..`. */
export const leavesWorkspace = (path: string | undefined): boolean => !!path && candidatesFor(path).some((uri) => !vscode.workspace.getWorkspaceFolder(uri));

/** Whether an agent's path is of a hidden file in the workspace, or one in a hidden folder: `.vscode/settings.json`, `.mcp.json`. */
export const isHidden = (path: string | undefined): boolean =>
  !!path &&
  candidatesFor(path).some((uri) => {
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    return !!folder && uri.path.slice(folder.uri.path.length).split("/").some((part) => part.startsWith("."));
  });

/**
 * Before a tool reads a file outside the workspace's folders, the person is
 * asked: inside them it reads what the agent could read anyway.
 */
export function askToReadOutside(path: string | undefined) {
  if (!leavesWorkspace(path)) return {};
  return {
    confirmationMessages: {
      title: "Read a file outside the workspace?",
      message: new vscode.MarkdownString(`Better Diagrams will read \`${path}\` for the agent.`),
    },
  };
}

/** A file an agent named: a URI, an absolute path, or a path in one of the workspace's folders. */
export async function resolveFile(path: string): Promise<vscode.Uri> {
  for (const uri of candidatesFor(path)) {
    if (vscode.workspace.textDocuments.some((document) => document.uri.toString() === uri.toString())) return uri;
    try {
      await vscode.workspace.fs.stat(uri);
      return uri;
    } catch {
      // Not in this folder.
    }
  }
  throw new Error(`There's no file at ${path}. Give a path in the workspace, or an absolute one.`);
}

/** A file's text as VS Code has it: an open document's, unsaved edits included, else what's on disk. */
export async function textOf(uri: vscode.Uri): Promise<string> {
  const open = vscode.workspace.textDocuments.find((document) => document.uri.toString() === uri.toString());
  if (open) return open.getText();
  return new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
}

/** What a kind of prompt is called, for a person. */
const kindName = (kind: DiagramKind | undefined) => (kind === "sequence" ? "sequence diagram" : kind === "tasks" ? "task flow" : "diagram");

/** The prompt an agent asked for, from the schema tools' input: the file it names read and parsed. */
async function schemaRequest({ kind, clouds, methods, geometry, file }: SchemaInput): Promise<SchemaRequest> {
  if (kind !== undefined && !DIAGRAM_KINDS.includes(kind)) {
    throw new Error(`kind is one of ${DIAGRAM_KINDS.join(", ")}, not ${kind}.`);
  }
  let existing: unknown;
  if (file) {
    const text = await textOf(await resolveFile(file));
    try {
      existing = JSON.parse(text);
    } catch {
      // Not JSON (yet): the format, untailored, is still the answer.
    }
  }
  return { kind, clouds, methods, geometry, existing };
}

class SchemaTool implements vscode.LanguageModelTool<SchemaInput> {
  prepareInvocation(options: vscode.LanguageModelToolInvocationPrepareOptions<SchemaInput>) {
    return { invocationMessage: `Reading the Better Diagrams ${kindName(options.input.kind)} format`, ...askToReadOutside(options.input.file) };
  }

  async invoke(options: vscode.LanguageModelToolInvocationOptions<SchemaInput>) {
    return answer(schemaAnswer(await schemaRequest(options.input)));
  }
}

/**
 * The scheme of the read-only tabs the prompt tool opens. A tab of its own,
 * not an untitled file: it closes without asking to be saved, and can't be
 * typed into by mistake.
 */
const PROMPT_SCHEME = "better-diagrams-prompt";

/** The prompts the prompt tool has shown, by their tab's URI, while their tab is open. */
class PromptTabs implements vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly texts = new Map<string, string>();
  private count = 0;
  private readonly subscriptions = [
    vscode.workspace.onDidCloseTextDocument((document) => this.texts.delete(document.uri.toString())),
  ];

  provideTextDocumentContent(uri: vscode.Uri): string {
    // A tab VS Code restored after a restart: its prompt went with the window.
    return this.texts.get(uri.toString()) ?? "This prompt was shown before VS Code restarted. Ask for it again with #betterDiagramsPrompt in the chat.\n";
  }

  /**
   * `text` in a tab of its own in the editor area, with the focus left
   * where it was (in the chat). Each prompt gets a new URI, so what the
   * tab shows is never the one before; as a preview tab it takes that one's
   * place.
   */
  async open(title: string, text: string): Promise<void> {
    const uri = vscode.Uri.from({ scheme: PROMPT_SCHEME, path: `/${title}`, query: String(++this.count) });
    this.texts.set(uri.toString(), text);
    await vscode.window.showTextDocument(uri, { preview: true, preserveFocus: true });
  }

  dispose() {
    for (const subscription of this.subscriptions) subscription.dispose();
  }
}

/**
 * The prompt handed to the person instead of the agent, for them to paste
 * into another AI: in a read-only tab, and on their clipboard. VS Code's chat
 * shows an extension tool's call as one line and never its answer, so
 * the schema tool's answer reaches the agent only; asking the agent to repeat
 * a prompt this long is no way to get it whole. The agent hears only that it
 * was handed over.
 */
class PromptTool implements vscode.LanguageModelTool<SchemaInput> {
  constructor(private readonly tabs: PromptTabs) {}

  prepareInvocation(options: vscode.LanguageModelToolInvocationPrepareOptions<SchemaInput>) {
    return { invocationMessage: `Opening the Better Diagrams ${kindName(options.input.kind)} prompt for you to copy`, ...askToReadOutside(options.input.file) };
  }

  async invoke(options: vscode.LanguageModelToolInvocationOptions<SchemaInput>) {
    const request = await schemaRequest(options.input);
    const text = schemaPrompt(request);
    const what = kindName(promptKindOf(request));
    // Exactly the copy button's prompt: written for an AI that answers with JSON.
    await this.tabs.open(`Better Diagrams ${what} prompt.txt`, text);
    await vscode.env.clipboard.writeText(text);
    return answer(
      `The Better Diagrams ${what} prompt is open in an editor tab and on the person's clipboard, ` +
        "ready to paste into another AI. Tell them so in a sentence; don't repeat the prompt here.",
    );
  }
}

/** What's known of what has happened to the diagram at `uri`: a person's edits and arrangements this VS Code saw, and git's last commit. */
async function historyOf(records: FileRecords, uri: vscode.Uri): Promise<DiagramHistory> {
  const committed = uri.scheme === "file" ? await committedAt(uri.fsPath) : undefined;
  return { ...records.of(uri.toString()), ...(committed ? { committedAt: committed } : {}) };
}

class ValidateTool implements vscode.LanguageModelTool<ValidateInput> {
  constructor(private readonly records: FileRecords) {}

  prepareInvocation(options: vscode.LanguageModelToolInvocationPrepareOptions<ValidateInput>) {
    const name = options.input.file ? vscode.workspace.asRelativePath(options.input.file) : "the diagram";
    return { invocationMessage: `Checking ${name} as Better Diagrams reads it`, ...askToReadOutside(options.input.file) };
  }

  async invoke(options: vscode.LanguageModelToolInvocationOptions<ValidateInput>) {
    const { file, json, fix } = options.input;
    if (json !== undefined) return answer(checkDiagram("The JSON", json));
    if (!file) throw new Error("Give the diagram's path as file, or its JSON text as json.");
    const uri = await resolveFile(file);
    const name = vscode.workspace.asRelativePath(uri);
    const text = await textOf(uri);
    const history = await historyOf(this.records, uri);
    if (!fix) return answer(checkDiagram(name, text, history));
    // Repair it, as the editor would read it, and say what changed.
    const repaired = await fixDiagram(name, text, (doc) => diagramText(uri, doc));
    if (repaired.text !== undefined) await writeText(uri, repaired.text);
    return answer(`${repaired.report}\n\n${checkDiagram(name, repaired.text ?? text, history)}`);
  }
}

/** The ids an agent gave: an array, or a comma-separated string. */
const idsOf = (ids: unknown): string[] | undefined =>
  Array.isArray(ids)
    ? ids.filter((id): id is string => typeof id === "string")
    : typeof ids === "string"
      ? ids.split(",").map((id) => id.trim()).filter(Boolean)
      : undefined;

/** The rows an agent gave: text, or a list of lines. */
const rowsOf = (rows: unknown): string | undefined => {
  if (rows === undefined || rows === null || rows === "") return undefined;
  const text = Array.isArray(rows) ? rows.join("\n") : rows;
  if (typeof text !== "string") throw new Error("rows is text: box ids, a row a line.");
  return text;
};

/**
 * A picture as a part of a tool's answer. VS Code 1.95, the oldest this runs
 * in, has no such part, and its types here are 1.95's.
 */
const pictures = (vscode as unknown as { LanguageModelDataPart?: { image(data: Uint8Array, mime: string): unknown } }).LanguageModelDataPart;

/** The longer side of a picture handed to a model, in pixels, as the MCP server has it. */
const PICTURE_SIDE = 2000;

/** `picture` and `lines` as a tool's answer; the lines alone, and why, where there can be no picture. */
async function pictured(picture: { svg: string; width: number; height: number }, lines: string[]): Promise<vscode.LanguageModelToolResult> {
  if (!pictures) return answer([...lines, "This version of VS Code can't hand an agent a picture: go by validate_better_diagram's layout score and what it lists as wrong."].join("\n"));
  try {
    const png = await svgToPng(picture.svg, { width: picture.width, height: picture.height, scale: fittedScale(picture, 2, PICTURE_SIDE) });
    return new vscode.LanguageModelToolResult([pictures.image(png, "image/png"), ...(lines.length ? [new vscode.LanguageModelTextPart(lines.join("\n"))] : [])] as vscode.LanguageModelTextPart[]);
  } catch (error) {
    if (!(error instanceof NoRaster)) throw error;
    return answer([...lines, error.message, "Without a picture, go by validate_better_diagram's layout score and what it lists as wrong."].join("\n"));
  }
}

export function allowed<T extends string>(value: T | undefined, list: readonly T[], name: string): T | undefined {
  if (value !== undefined && !list.includes(value)) throw new Error(`${name} is one of ${list.join(", ")}, not ${value}.`);
  return value;
}

/** The picture of a diagram, for an agent to look at what it made. */
class RenderTool implements vscode.LanguageModelTool<RenderInput> {
  prepareInvocation(options: vscode.LanguageModelToolInvocationPrepareOptions<RenderInput>) {
    const { file } = options.input;
    return { invocationMessage: `Looking at ${file ? vscode.workspace.asRelativePath(file) : "the diagram"}`, ...askToReadOutside(file) };
  }

  async invoke(options: vscode.LanguageModelToolInvocationOptions<RenderInput>) {
    const { file, level, theme, look } = options.input;
    if (!file) throw new Error("Give the diagram's path as file.");
    const uri = await resolveFile(file);
    const picture = drawDiagram(vscode.workspace.asRelativePath(uri), await textOf(uri), {
      ...(level ? { level } : {}),
      theme: allowed(theme, PICTURE_THEMES, "theme"),
      look: allowed(look, PICTURE_LOOKS, "look"),
    });
    if ("report" in picture) throw new Error(picture.report);
    return pictured(picture, picture.notes);
  }
}

/** What to ask the arrange tool for to get an option. */
const askFor = ({ pick }: LayoutOption) =>
  !pick ? "Leave it as it is." : pick.rows ? `${ARRANGE_TOOL} with these rows${pick.untangle ? " and untangle: true" : ""}.` : `${ARRANGE_TOOL} with ${Object.entries(pick).map(([key, value]) => `${key} "${value}"`).join(", ")}.`;

/** One diagram arranged several ways, side by side, for an agent to choose between by looking. */
class CompareTool implements vscode.LanguageModelTool<CompareInput> {
  prepareInvocation(options: vscode.LanguageModelToolInvocationPrepareOptions<CompareInput>) {
    const { file } = options.input;
    return { invocationMessage: `Comparing arrangements of ${file ? vscode.workspace.asRelativePath(file) : "the diagram"}`, ...askToReadOutside(file) };
  }

  async invoke(options: vscode.LanguageModelToolInvocationOptions<CompareInput>) {
    const { file, theme } = options.input;
    if (!file) throw new Error("Give the diagram's path as file.");
    const uri = await resolveFile(file);
    const rows = rowsOf(options.input.rows);
    // In the presentation the person has the editor in: the arrange tool lays out for that one.
    const look = readView().presentation;
    const sheet = await compareLayouts(vscode.workspace.asRelativePath(uri), await textOf(uri), { ...(rows ? { rows } : {}), theme: allowed(theme, PICTURE_THEMES, "theme"), look });
    if ("report" in sheet) throw new Error(sheet.report);
    return pictured(sheet, optionLines(sheet.options, askFor));
  }
}

/**
 * Lay out a diagram with the editor's own arrangements, written back as one
 * edit (one Undo): all of it, only the boxes an agent added, or a polish.
 * How much an agent should arrange depends on how settled the diagram is;
 * before all of one a person has edited or committed is laid out again, the
 * person is asked.
 */
class ArrangeTool implements vscode.LanguageModelTool<ArrangeInput> {
  constructor(private readonly records: FileRecords) {}

  private async request(uri: vscode.Uri, input: ArrangeInput): Promise<ArrangeRequest> {
    const { scope, mode, direction } = input;
    const ids = idsOf(input.ids);
    const rows = rowsOf(input.rows);
    return {
      ...(scope ? { scope } : {}),
      ...(mode ? { mode } : {}),
      ...(direction ? { direction } : {}),
      ...(ids ? { ids } : {}),
      ...(rows ? { rows } : {}),
      ...(input.untangle === true ? { untangle: true } : {}),
      history: await historyOf(this.records, uri),
      presentation: readView().presentation,
    };
  }

  async prepareInvocation(options: vscode.LanguageModelToolInvocationPrepareOptions<ArrangeInput>) {
    const path = options.input.file;
    const name = path ? vscode.workspace.asRelativePath(path) : "the diagram";
    let plan: ReturnType<typeof arrangePlan>;
    try {
      const uri = await resolveFile(path ?? "");
      plan = arrangePlan(await textOf(uri), await this.request(uri, options.input));
    } catch {
      // No such file, or one that can't be read: invoking says so.
    }
    const invocationMessage =
      plan?.scope === "new" ? `Placing what was added to ${name}` : plan?.scope === "polish" ? `Polishing the layout of ${name}` : `Arranging ${name}`;
    const outside = leavesWorkspace(path);
    if (!plan?.ask && !outside) return { invocationMessage };
    const said = [
      outside ? `Better Diagrams will change \`${path}\`, outside the workspace, for the agent.` : "",
      plan?.ask ? `The agent wants to lay out all of \`${name}\` again. ${plan.ask} Undo takes it back.` : "",
    ].filter(Boolean);
    return {
      invocationMessage,
      confirmationMessages: {
        title: plan?.ask ? "Rearrange the whole diagram?" : "Change a file outside the workspace?",
        message: new vscode.MarkdownString(said.join("\n\n")),
      },
    };
  }

  async invoke(options: vscode.LanguageModelToolInvocationOptions<ArrangeInput>) {
    const { file } = options.input;
    if (!file) throw new Error("Give the diagram's path as file.");
    const uri = await resolveFile(file);
    const name = vscode.workspace.asRelativePath(uri);
    const result = await arrangeDiagram(name, await textOf(uri), await this.request(uri, options.input), (doc) => diagramText(uri, doc));
    if (result.text !== undefined) {
      await writeText(uri, result.text);
      await this.records.arranged(uri.toString());
    }
    return answer(result.report);
  }
}

/**
 * Report progress on a diagram's elements without rewriting the file: a
 * state patch (see the schema tool's FACTORY section) changes only the nodes
 * it names — values in data, a task's stage or check, a gate's tick, links —
 * and adds what it changed to the diagram's history. What an agent may not
 * set (a person's approval, a person-only gate) is refused, with why.
 */
class StateTool implements vscode.LanguageModelTool<StateInput> {
  prepareInvocation(options: vscode.LanguageModelToolInvocationPrepareOptions<StateInput>) {
    const path = options.input.file;
    const name = path ? vscode.workspace.asRelativePath(path) : "the diagram";
    return {
      invocationMessage: `Updating the state of ${name}`,
      ...(leavesWorkspace(path)
        ? {
            confirmationMessages: {
              title: "Change a file outside the workspace?",
              message: new vscode.MarkdownString(`Better Diagrams will update \`${path}\` for the agent.`),
            },
          }
        : {}),
    };
  }

  async invoke(options: vscode.LanguageModelToolInvocationOptions<StateInput>) {
    const { file, patch } = options.input;
    if (!file) throw new Error("Give the diagram's path as file.");
    if (patch === undefined) throw new Error('Give the change as patch: { "nodes": { "<id>": { "data": { … } } } }.');
    let parsed = patch;
    if (typeof patch === "string") {
      try {
        parsed = JSON.parse(patch);
      } catch (error) {
        throw new Error(`patch isn't valid JSON: ${(error as Error).message}`);
      }
    }
    const uri = await resolveFile(file);
    const result = updateDiagramState(vscode.workspace.asRelativePath(uri), await textOf(uri), parsed);
    if (result.text !== undefined) await writeText(uri, result.text);
    return answer(result.report);
  }
}

/**
 * Build a diagram up by box id, the way a person does in the hierarchy view:
 * a box beside or below another, a box hung under another, siblings in order,
 * a line, a group, an indented outline — each given a place on the canvas
 * beside what it hangs from. All of them go in as one edit (one Undo), or,
 * when one can't, none, with why.
 */
class BuildTool implements vscode.LanguageModelTool<BuildInput> {
  prepareInvocation(options: vscode.LanguageModelToolInvocationPrepareOptions<BuildInput>) {
    const path = options.input.file;
    const name = path ? vscode.workspace.asRelativePath(path) : "the diagram";
    return {
      invocationMessage: `Building ${name}`,
      ...(leavesWorkspace(path)
        ? {
            confirmationMessages: {
              title: "Change a file outside the workspace?",
              message: new vscode.MarkdownString(`Better Diagrams will change \`${path}\` for the agent.`),
            },
          }
        : {}),
    };
  }

  async invoke(options: vscode.LanguageModelToolInvocationOptions<BuildInput>) {
    const { file, ops } = options.input;
    if (!file) throw new Error("Give the diagram's path as file.");
    if (ops === undefined) throw new Error('Give the operations as ops: [{ "op": "add_below", "id": "<box>", "label": "<name>" }, …].');
    const uri = await resolveFile(file);
    const name = vscode.workspace.asRelativePath(uri);
    const result = await buildDiagram(name, await textOf(uri), { ops, presentation: readView().presentation }, (doc) => diagramText(uri, doc));
    if (result.text !== undefined) await writeText(uri, result.text);
    return answer(result.report);
  }
}

export async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

/** `uri`'s text replaced, as an edit a person can undo. Saved unless they had unsaved changes there. */
async function replaceText(uri: vscode.Uri, change: (text: string) => string): Promise<"saved" | "unsaved"> {
  const document = await vscode.workspace.openTextDocument(uri);
  const dirty = document.isDirty;
  const edit = new vscode.WorkspaceEdit();
  edit.replace(uri, document.validateRange(new vscode.Range(0, 0, document.lineCount, 0)), change(document.getText()));
  await vscode.workspace.applyEdit(edit);
  if (dirty) return "unsaved";
  await document.save();
  return "saved";
}

/** A pointer to `target` in `uri`, everything else in it as it was. */
async function addPointer(uri: vscode.Uri, target: vscode.Uri): Promise<"saved" | "unsaved"> {
  const path = posix.relative(posix.dirname(uri.path), target.path);
  if (!(await exists(uri))) {
    await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(withPointer("", path)));
    return "saved";
  }
  return replaceText(uri, (text) => withPointer(text, path));
}

/** What Add Agent Instructions would otherwise ask, given up front (from a script, an agent or a test). */
export interface InstructionsChoices {
  /** The workspace folder whose agents these are. */
  folder?: vscode.Uri;
  clouds?: string[];
  /** Diagramming methods to teach: "idef0", "archimate"… */
  methods?: string[];
  /** The instructions file. */
  target?: vscode.Uri;
  /** Files to point at it, relative to the folder: from AGENTS.md, CLAUDE.md, .github/copilot-instructions.md. */
  pointers?: string[];
}

/**
 * Better Diagrams: Add Agent Instructions… — the format, written into the
 * repo (docs/better-diagrams.md to begin with) for agents that read files,
 * and a pointer to it from the files they read on their own. Resolves with
 * the instructions file, or undefined when nothing was written.
 */
async function addAgentInstructions(version: string, choices: InstructionsChoices = {}): Promise<vscode.Uri | undefined> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const folder = choices.folder
    ? { uri: choices.folder }
    : folders.length > 1
      ? await vscode.window.showWorkspaceFolderPick({ placeHolder: "Which folder's agents?" })
      : folders[0];
  if (!folder) {
    if (!folders.length) void vscode.window.showInformationMessage("Open the repo's folder first: the instructions go in it.");
    return undefined;
  }
  let { clouds, methods } = choices;
  if (!clouds && !methods) {
    const picked = await vscode.window.showQuickPick(
      [
        { label: "Clouds", kind: vscode.QuickPickItemKind.Separator, id: "" },
        ...CLOUDS.map((id) => ({ label: CLOUD_LABELS[id], id: id as string })),
        { label: "Diagram methods", kind: vscode.QuickPickItemKind.Separator, id: "" },
        ...METHODS,
      ],
      {
        canPickMany: true,
        title: "Which clouds and diagram methods do the diagrams here use?",
        placeHolder: "What each is drawn with joins the instructions. None is fine.",
      },
    );
    if (!picked) return undefined;
    clouds = methods = picked.map((item) => item.id);
  }
  const target =
    choices.target ??
    (await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.joinPath(folder.uri, INSTRUCTIONS_PATH),
      filters: { Markdown: ["md"] },
      saveLabel: "Write Instructions",
      title: "Agent Instructions for Better Diagrams",
    }));
  if (!target) return undefined;
  const name = vscode.workspace.asRelativePath(target);
  if ((await exists(target)) && !(await textOf(target)).startsWith(INSTRUCTIONS_MARK)) {
    void vscode.window.showErrorMessage(`${name} is there already and wasn't written by Better Diagrams, so it wasn't written over.`);
    return undefined;
  }
  await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(instructionsMarkdown(version, clouds, methods)));

  let pointers = choices.pointers?.filter((path) => AGENT_FILES.includes(path));
  if (!pointers) {
    const present = await Promise.all(AGENT_FILES.map((path) => exists(vscode.Uri.joinPath(folder.uri, path))));
    const picked = await vscode.window.showQuickPick(
      AGENT_FILES.map((path, i) => ({
        label: path,
        description: present[i] ? "add a pointer" : "create it, with a pointer",
        // The ones the repo has; AGENTS.md when it has none.
        picked: present[i] || (path === "AGENTS.md" && !present.some(Boolean)),
      })),
      {
        canPickMany: true,
        title: `Point agents at ${name}?`,
        placeHolder: "Each gets a short pointer, and nothing else in it changes",
      },
    );
    pointers = picked?.map((item) => item.label) ?? [];
  }
  const unsaved: string[] = [];
  for (const path of pointers) {
    if ((await addPointer(vscode.Uri.joinPath(folder.uri, path), target)) === "unsaved") unsaved.push(path);
  }
  const pointed = pointers.length ? ` and pointed ${pointers.join(", ")} at it` : "";
  const pending = unsaved.length ? ` ${unsaved.join(", ")} had unsaved changes, so the pointer is there unsaved too.` : "";
  void vscode.window.showInformationMessage(`Wrote ${name}${pointed}.${pending}`, "Open").then((choice) => {
    if (choice === "Open") void vscode.window.showTextDocument(target);
  });
  return target;
}

/** The instructions files in the open folders: where the command puts one, and where an agent file's pointer leads. */
async function instructionsFiles(): Promise<vscode.Uri[]> {
  const found = new Map<string, vscode.Uri>();
  for (const { uri: folder } of vscode.workspace.workspaceFolders ?? []) {
    const pointers = await Promise.all(
      AGENT_FILES.map(async (path) => {
        const file = vscode.Uri.joinPath(folder, path);
        const target = (await exists(file)) ? pointedAt(await textOf(file)) : undefined;
        return target && vscode.Uri.joinPath(file, "..", target);
      }),
    );
    for (const uri of [vscode.Uri.joinPath(folder, INSTRUCTIONS_PATH), ...pointers]) {
      if (uri && !found.has(uri.toString()) && (await exists(uri))) found.set(uri.toString(), uri);
    }
  }
  return [...found.values()];
}

const DECLINED = "agentInstructions.declined";

/**
 * Instructions written by an earlier version teach agents an earlier format.
 * Offers to write such a file again, once for each new text: turned down, it
 * isn't offered until there is a newer one. `ask` puts the question, and
 * answers whether to go ahead.
 */
export async function offerFreshInstructions(
  state: vscode.Memento,
  version: string,
  ask: (question: string) => Thenable<boolean> = async (question) =>
    (await vscode.window.showInformationMessage(question, "Refresh", "Not Now")) === "Refresh",
): Promise<void> {
  for (const uri of await instructionsFiles()) {
    const fresh = refreshedInstructions(await textOf(uri), version);
    const declined = state.get<Record<string, string>>(DECLINED, {});
    if (!fresh || declined[uri.toString()] === instructionsPrint(fresh)) continue;
    const name = vscode.workspace.asRelativePath(uri);
    if (!(await ask(`${name} teaches agents an older version of the diagram format. Refresh it? Anything added to it by hand is replaced.`))) {
      await state.update(DECLINED, { ...state.get(DECLINED, {}), [uri.toString()]: instructionsPrint(fresh) });
      continue;
    }
    // Read again: the question can stand for hours, over a checkout or another window's refresh.
    const now = (await exists(uri)) ? refreshedInstructions(await textOf(uri), version) : undefined;
    if (now) await replaceText(uri, () => now);
  }
}

export function registerAgentTools(records: FileRecords, version: string): vscode.Disposable {
  const tabs = new PromptTabs();
  return vscode.Disposable.from(
    tabs,
    vscode.workspace.registerTextDocumentContentProvider(PROMPT_SCHEME, tabs),
    vscode.lm.registerTool(SCHEMA_TOOL, new SchemaTool()),
    vscode.lm.registerTool(PROMPT_TOOL, new PromptTool(tabs)),
    vscode.lm.registerTool(VALIDATE_TOOL, new ValidateTool(records)),
    vscode.lm.registerTool(STATE_TOOL, new StateTool()),
    vscode.lm.registerTool(ARRANGE_TOOL, new ArrangeTool(records)),
    vscode.lm.registerTool(BUILD_TOOL, new BuildTool()),
    vscode.lm.registerTool(RENDER_TOOL, new RenderTool()),
    vscode.lm.registerTool(COMPARE_TOOL, new CompareTool()),
    vscode.commands.registerCommand("betterDiagrams.addAgentInstructions", (choices?: InstructionsChoices) => addAgentInstructions(version, choices)),
  );
}
