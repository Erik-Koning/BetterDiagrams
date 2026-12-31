/**
 * exchange.ts — diagrams from other formats and to them, in VS Code: Import
 * Diagram… and Export Diagram…, from the palette or on a file in the Explorer,
 * and the same two for an agent. The reading and the writing are the
 * library's (its src/agent/exchange.ts), as `better-diagrams import` and
 * `export` have them.
 */
import * as vscode from "vscode";
import {
  DIAGRAM_FORMATS,
  EXPORT_FORMATS,
  IMPORT_FORMATS,
  PICTURE_LOOKS,
  PICTURE_THEMES,
  checkDiagram,
  diagramFormatOf,
  exportDiagram,
  fileNameFor,
  fileNumbers,
  formatFor,
  formatsOf,
  importDiagrams,
  importReport,
  importSource,
  isNumberTable,
  notForExport,
  planImport,
  type ExportFormat,
  type ImportArgs,
  type ImportedFile,
} from "./agent";
import { allowed, answer, askToReadOutside, exists, fixedUri, isHidden, leavesWorkspace, resolveFile, textOf, writeText } from "./agent-tools";
import { VIEW_TYPE, readView } from "./editor";
import { createDiagramFile, diagramText, fileName, folderNear } from "./files";

export const IMPORT_TOOL = "import_better_diagram";
export const EXPORT_TOOL = "export_better_diagram";

const write = async (uri: vscode.Uri, data: string | Uint8Array) => {
  await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(uri, ".."));
  await vscode.workspace.fs.writeFile(uri, typeof data === "string" ? new TextEncoder().encode(data) : data);
};

const nameOf = (uri: vscode.Uri) => vscode.workspace.asRelativePath(uri);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What couldn't be brought, in the extension's output, where it can be read beside the diagram. */
function sayNotes(log: vscode.LogOutputChannel, message: string, notes: readonly string[]): void {
  if (!notes.length) {
    void vscode.window.showInformationMessage(message);
    return;
  }
  log.info([message, ...notes.map((n) => `  ${n}`)].join("\n"));
  const show = `Show ${plural(notes.length, "Note")}`;
  void vscode.window.showInformationMessage(`${message} ${notes.length === 1 ? "One thing came" : `${notes.length} things came`} another way, or not at all.`, show).then((picked) => {
    if (picked === show) log.show(true);
  });
}

/** The file to read: the one the command was invoked on, the text in front when it is in one of the formats, or one picked. */
async function sourceFor(uri: unknown): Promise<vscode.Uri | undefined> {
  if (uri instanceof vscode.Uri) return uri;
  const document = vscode.window.activeTextEditor?.document;
  if (document && document.uri.scheme !== "output" && (diagramFormatOf(document.getText(), fileName(document.uri)) || isNumberTable(document.getText()))) return document.uri;
  const [picked] =
    (await vscode.window.showOpenDialog({
      defaultUri: folderNear(document?.uri),
      canSelectMany: false,
      filters: { "Diagrams in other formats": [...DIAGRAM_FORMATS.flatMap((f) => f.extensions as readonly string[]), "json", "txt"], "All files": ["*"] },
      openLabel: "Import",
      title: `Import Diagram: ${IMPORT_FORMATS}`,
    })) ?? [];
  return picked;
}

/** A table of numbers goes onto the boxes of a diagram that is there: one that is open, or one picked. */
async function numbersCommand(log: vscode.LogOutputChannel, source: vscode.Uri, table: string): Promise<vscode.Uri[]> {
  const name = fileName(source);
  const open = vscode.window.tabGroups.all.flatMap((group) => group.tabs.flatMap(({ input }) => (input instanceof vscode.TabInputCustom && input.viewType === VIEW_TYPE ? [input.uri] : [])));
  const other = "Another diagram…";
  const choices = [...new Map(open.map((uri) => [uri.toString(), { label: fileName(uri), description: nameOf(uri), uri }])).values()];
  const picked: { label: string; uri?: vscode.Uri } | undefined = choices.length
    ? await vscode.window.showQuickPick([...choices, { label: other }], { title: `${name} is a table of numbers`, placeHolder: "Which diagram's boxes are they about?" })
    : { label: other };
  if (!picked) return [];
  const into =
    picked.uri ??
    (await vscode.window.showOpenDialog({ defaultUri: folderNear(source), canSelectMany: false, filters: { Diagrams: ["json"] }, openLabel: "Put Numbers On", title: `${name}: the diagram its numbers are about` }))?.[0];
  if (!into) return [];
  const put = async (partial: boolean) => fileNumbers(nameOf(into), await textOf(into), table, { source: name, partial, howPartial: "" }, (doc) => diagramText(into, doc));
  let result = await put(false);
  if (!result.done) {
    const rest = "Bring In the Rest";
    const [headline, ...detail] = result.report.split("\n");
    if ((await vscode.window.showWarningMessage(headline!, { modal: true, detail: detail.join("\n") }, ...(result.some ? [rest] : []))) !== rest) return [];
    result = await put(true);
  }
  if (result.text !== undefined) await writeText(into, result.text);
  await vscode.commands.executeCommand("vscode.openWith", into, VIEW_TYPE);
  const [said, ...lines] = result.report.split("\n");
  // What went where, in a line, with the rest of it in the extension's output.
  log.info([said, ...lines.map((line) => `  ${line}`)].join("\n"));
  void vscode.window.showInformationMessage(`${said!.replace(/:$/, "")}: ${plural(result.columns ?? 0, "column")}. Hotspots ranks the boxes by them.`, "Show Details").then((picked) => {
    if (picked) log.show(true);
  });
  return [into];
}

/** Better Diagrams: Import Diagram… — a file in another format as a diagram, or several from a page that has several. */
async function importCommand(log: vscode.LogOutputChannel, given?: unknown): Promise<vscode.Uri[]> {
  const source = await sourceFor(given);
  if (!source) return [];
  const name = fileName(source);
  const text = await textOf(source);
  if (isNumberTable(text) && !diagramFormatOf(text, name)) return numbersCommand(log, source, text);
  const read = importDiagrams(name, text);
  if ("report" in read) {
    void vscode.window.showErrorMessage(read.report);
    return [];
  }
  let { diagrams } = read;
  if (diagrams.length > 1) {
    const picked = await vscode.window.showQuickPick(
      diagrams.map((d) => ({ label: d.name, description: d.said, picked: true, diagram: d })),
      { title: `Diagrams in ${name}`, placeHolder: "Which of them? Each becomes a file of its own.", canPickMany: true },
    );
    if (!picked?.length) return [];
    diagrams = picked.map((p) => p.diagram);
  }
  const notesOf = (list: readonly ImportedFile[]) => [...list.flatMap((d) => d.notes.map((n) => (list.length > 1 ? `${d.name}: ${n}` : n))), ...read.notes.map((n) => `Not read, ${n}`)];
  if (diagrams.length === 1) {
    const [one] = diagrams;
    const made = await createDiagramFile(source, one!.doc, one!.name);
    if (made) sayNotes(log, `Imported ${name}. ${one!.said}.`, notesOf(diagrams));
    return made ? [made] : [];
  }
  const folder = folderNear(source);
  if (!folder) {
    void vscode.window.showErrorMessage("Save the file or open a folder first: each diagram becomes a file beside it.");
    return [];
  }
  const written: vscode.Uri[] = [];
  for (const d of diagrams) {
    // Never over a file: one that is there already keeps its name.
    let to = vscode.Uri.joinPath(folder, fileNameFor(name.replace(/\.[^.]*$/, ""), d.name, true));
    for (let n = 2; await exists(to); n++) to = vscode.Uri.joinPath(folder, fileNameFor(name.replace(/\.[^.]*$/, ""), `${d.name} ${n}`, true));
    await write(to, await diagramText(to, d.doc));
    written.push(to);
  }
  for (const [i, to] of written.entries()) await vscode.commands.executeCommand("vscode.openWith", to, VIEW_TYPE, { preview: false, preserveFocus: i > 0 });
  sayNotes(log, `Imported ${plural(written.length, "diagram")} from ${name}, each into a file beside it.`, notesOf(diagrams));
  return written;
}

/** The diagram a command is about: the file it was invoked on, else the one in front, as text or as a picture. */
function diagramFor(uri: unknown): vscode.Uri | undefined {
  if (uri instanceof vscode.Uri) return uri;
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  return input instanceof vscode.TabInputCustom || input instanceof vscode.TabInputText ? input.uri : undefined;
}

/** Light or dark, as the diagram is showing. */
function themeNow(): "light" | "dark" {
  const { theme } = readView();
  if (theme !== "auto") return theme;
  const { kind } = vscode.window.activeColorTheme;
  return kind === vscode.ColorThemeKind.Light || kind === vscode.ColorThemeKind.HighContrastLight ? "light" : "dark";
}

/** Better Diagrams: Export Diagram… — the diagram in a format it has something to say in, where the person wants it. */
async function exportCommand(given?: unknown, format?: ExportFormat): Promise<vscode.Uri | undefined> {
  const source = diagramFor(given);
  if (!source) {
    void vscode.window.showInformationMessage("Open a diagram's .json file first.");
    return undefined;
  }
  const [name, text] = [fileName(source), await textOf(source)];
  const formats = formatsOf(name, text);
  if (!formats.length) {
    void vscode.window.showInformationMessage(`${name} isn't a diagram.`);
    return undefined;
  }
  const picked =
    formats.find((f) => f.as === format) ??
    (await vscode.window.showQuickPick(
      formats.map((f) => ({ ...f, detail: f.hint })),
      { title: `Export ${name}`, placeHolder: "Which format? Pictures are in the diagram's own Export menu.", matchOnDetail: true },
    ));
  if (!picked) return undefined;
  const made = await exportDiagram(name, text, { as: picked.as, theme: themeNow(), look: readView().presentation });
  if ("report" in made) {
    void vscode.window.showInformationMessage(made.report);
    return undefined;
  }
  const folder = folderNear(source);
  const ending = made.ending.replace(/^.*\./, "");
  const target = await vscode.window.showSaveDialog({
    defaultUri: folder ? vscode.Uri.joinPath(folder, `${name.replace(/\.json$/i, "")}${made.ending}`) : undefined,
    filters: { [made.label.replace(/ \(.*$/, "")]: [ending] },
    saveLabel: "Export",
    title: `Export ${name} as ${made.label}`,
  });
  if (!target) return undefined;
  if (/\.json$/i.test(target.path)) {
    void vscode.window.showErrorMessage(`${fileName(target)} is a .json: no format here is one, so nothing was written.`);
    return undefined;
  }
  await write(target, made.data);
  if (typeof made.data === "string" && picked.as !== "html") {
    await vscode.window.showTextDocument(target, { preview: false });
    return target;
  }
  const [open, show] = ["Open", process.platform === "darwin" ? "Reveal in Finder" : "Show in Folder"];
  void vscode.window.showInformationMessage(`Exported ${fileName(target)}.`, open, show).then((answered) => {
    if (answered === open) void vscode.env.openExternal(target);
    if (answered === show) void vscode.commands.executeCommand("revealFileInOS", target);
  });
  return target;
}

/** A path an agent wants written: absolute, or in the folder its source is in. */
function placeFor(path: string, near?: vscode.Uri): vscode.Uri {
  const fixed = fixedUri(path);
  if (fixed) return fixed;
  const folder = (near && vscode.workspace.getWorkspaceFolder(near)) ?? vscode.workspace.workspaceFolders?.[0];
  if (!folder) throw new Error(`There's no folder open to write ${path} in. Give an absolute path.`);
  return vscode.Uri.joinPath(folder.uri, path);
}

/** Outside the workspace's folders the person is asked, whether a file is read there or written, and of a hidden one, which mostly is a program's settings. `beside`: written next to the one read, unless `written` says where. */
function askOutside(read: unknown, written: unknown, beside = false) {
  const from = typeof read === "string" ? read : undefined;
  const to = typeof written === "string" ? written : undefined;
  const message = leavesWorkspace(to)
    ? `Better Diagrams will write \`${to}\` for the agent.`
    : beside && to === undefined && leavesWorkspace(from)
      ? `Better Diagrams will read \`${from}\` for the agent, and write what it makes of it beside it.`
      : undefined;
  if (!message && isHidden(to)) {
    const read = leavesWorkspace(from) ? `, from \`${from}\`, which is outside the workspace` : "";
    return { confirmationMessages: { title: "Write a hidden file?", message: new vscode.MarkdownString(`Better Diagrams will write \`${to}\` for the agent${read}. Files like it mostly hold a program's settings.`) } };
  }
  if (!message) return askToReadOutside(from);
  return { confirmationMessages: { title: "Write a file outside the workspace?", message: new vscode.MarkdownString(message) } };
}

class ImportTool implements vscode.LanguageModelTool<ImportArgs> {
  prepareInvocation({ input }: vscode.LanguageModelToolInvocationPrepareOptions<ImportArgs>) {
    const from = typeof input.file === "string" ? vscode.workspace.asRelativePath(input.file) : "a diagram";
    return { invocationMessage: `Importing ${from}`, ...askOutside(input.file, input.into ?? input.to, true) };
  }

  async invoke({ input }: vscode.LanguageModelToolInvocationOptions<ImportArgs>) {
    const given = importSource(input);
    const from = "file" in given ? await resolveFile(given.file) : undefined;
    if (input.into !== undefined) {
      const into = await resolveFile(String(input.into));
      const table = from ? await textOf(from) : (given as { text: string }).text;
      const result = await fileNumbers(nameOf(into), await textOf(into), table, { ...(from ? { source: vscode.workspace.asRelativePath(from) } : {}), partial: input.partial === true }, (doc) => diagramText(into, doc));
      if (result.text !== undefined) await writeText(into, result.text);
      return answer(result.report);
    }
    if (input.to !== undefined && !/\.json$/i.test(String(input.to))) throw new Error(`${String(input.to)} isn't a .json file: a diagram is one.`);
    const plan = planImport(input, from ? await textOf(from) : (given as { text: string }).text, {
      ...(from ? { from: vscode.workspace.asRelativePath(from, false) } : {}),
      ...(input.to === undefined ? {} : { to: String(input.to) }),
    });
    const outs = plan.planned.map((d) => placeFor(d.to, from));
    const there: string[] = [];
    for (const out of outs) if (await exists(out)) there.push(nameOf(out));
    if (there.length) throw new Error(`Nothing was written: ${there.join(", ")} ${there.length === 1 ? "is" : "are"} there already. Name another place as to.`);
    let last = "";
    for (const [i, out] of outs.entries()) {
      last = await diagramText(out, plan.planned[i]!.doc);
      await write(out, last);
    }
    const said = importReport(plan);
    if (outs.length === 1) said.push("", checkDiagram(nameOf(outs[0]!), last));
    return answer(said.join("\n"));
  }
}

interface ExportInput {
  file?: string;
  as?: ExportFormat;
  to?: string;
  replace?: boolean;
  level?: string;
  theme?: "light" | "dark";
  look?: "marketing" | "technical";
}

class ExportTool implements vscode.LanguageModelTool<ExportInput> {
  async prepareInvocation({ input }: vscode.LanguageModelToolInvocationPrepareOptions<ExportInput>) {
    const message = { invocationMessage: `Exporting ${input.file ? vscode.workspace.asRelativePath(input.file) : "the diagram"}` };
    const outside = askOutside(input.file, input.to);
    if (outside.confirmationMessages || !input.to || !input.replace) return { ...message, ...outside };
    // What is there goes: the person says so.
    let target: vscode.Uri | undefined;
    try {
      target = placeFor(input.to, input.file ? await resolveFile(input.file) : undefined);
    } catch {
      // `invoke` says what is wrong with the paths.
    }
    if (!target || !(await exists(target))) return message;
    return { ...message, confirmationMessages: { title: "Write over a file?", message: new vscode.MarkdownString(`Better Diagrams will write over \`${nameOf(target)}\` for the agent.`) } };
  }

  async invoke({ input }: vscode.LanguageModelToolInvocationOptions<ExportInput>) {
    if (!input.file) throw new Error("Give the diagram's path as file.");
    const uri = await resolveFile(input.file);
    const to = input.to ? placeFor(input.to, uri) : undefined;
    const as = allowed(input.as, EXPORT_FORMATS, "as") ?? (to && formatFor(to.path));
    if (!as) throw new Error(`Say the format, as one of ${EXPORT_FORMATS.join(", ")}.`);
    const refused = to && notForExport(nameOf(to), as);
    if (refused) throw new Error(refused);
    const made = await exportDiagram(nameOf(uri), await textOf(uri), {
      as,
      ...(input.level ? { level: input.level } : {}),
      theme: allowed(input.theme, PICTURE_THEMES, "theme"),
      look: allowed(input.look, PICTURE_LOOKS, "look"),
    });
    if ("report" in made) throw new Error(made.report);
    if (!to) {
      if (as === "html" || typeof made.data !== "string") throw new Error(`${made.label} isn't for reading here: give a file to write, as to.`);
      return answer([made.data, ...made.notes].join("\n"));
    }
    if (!input.replace && (await exists(to))) throw new Error(`${nameOf(to)} is there already, so it wasn't written over. Name another, or give replace: true if it is yours to replace.`);
    await write(to, made.data);
    return answer([`Wrote ${nameOf(to)}: ${nameOf(uri)} as ${made.label}.`, ...made.notes].join("\n"));
  }
}

export function registerExchange(log: vscode.LogOutputChannel): vscode.Disposable {
  return vscode.Disposable.from(
    vscode.commands.registerCommand("betterDiagrams.import", (uri?: vscode.Uri) => importCommand(log, uri)),
    vscode.commands.registerCommand("betterDiagrams.export", (uri?: vscode.Uri, format?: ExportFormat) => exportCommand(uri, format)),
    vscode.lm.registerTool(IMPORT_TOOL, new ImportTool()),
    vscode.lm.registerTool(EXPORT_TOOL, new ExportTool()),
  );
}
