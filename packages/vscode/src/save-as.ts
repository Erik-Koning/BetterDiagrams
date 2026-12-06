/**
 * save-as.ts — a diagram saved as a new file stays a diagram.
 *
 * VS Code's own Save As writes the copy, then reopens it with the default
 * editor for its name. This editor is an option for a .json and never the
 * default, so the copy would come back as JSON text, and the person who was
 * drawing would be looking at braces. Two things keep the diagram in front:
 *
 *   - Save Diagram As… (⇧⌘S with a diagram in front, and the palette) asks
 *     where, writes the copy and opens it in the diagram editor, in the place
 *     of the one it was saved from.
 *   - File › Save As…, which is VS Code's and can't be replaced, is followed:
 *     when its text editor takes a diagram editor's place on a copy of what
 *     that editor held, the diagram editor is put back.
 *
 * Either way it is VS Code's Save As in what it leaves behind: the copy holds
 * the text as it was on screen, unsaved edits included, and the file saved
 * from keeps what it had on disk.
 */
import * as vscode from "vscode";
import { fileName } from "./files";
import { VIEW_TYPE } from "./protocol";
import { SNIFF_LIMIT, sameDocument } from "./sync";

const SAVE_AS = "Save Diagram As";

/** How long after a copy is saved VS Code's swap to its text editor is waited for. */
const FOLLOW_MS = 5_000;

const same = (a: vscode.Uri, b: vscode.Uri) => a.toString() === b.toString();

type DiagramTab = vscode.Tab & { input: vscode.TabInputCustom };

const isDiagramTab = (tab: vscode.Tab | undefined, uri?: vscode.Uri): tab is DiagramTab =>
  !!tab && tab.input instanceof vscode.TabInputCustom && tab.input.viewType === VIEW_TYPE && (!uri || same(tab.input.uri, uri));

const isTextTab = (tab: vscode.Tab, uri: vscode.Uri) => tab.input instanceof vscode.TabInputText && same(tab.input.uri, uri);

const groupAt = (column: vscode.ViewColumn) => vscode.window.tabGroups.all.find((group) => group.viewColumn === column);

/** The diagram editor a command is about: the one in front, else the first one showing `uri`. */
function diagramTab(uri?: vscode.Uri): DiagramTab | undefined {
  const { activeTabGroup, all } = vscode.window.tabGroups;
  if (isDiagramTab(activeTabGroup.activeTab, uri)) return activeTabGroup.activeTab;
  if (!uri) return undefined;
  for (const group of [activeTabGroup, ...all]) {
    const tab = group.tabs.find((candidate) => isDiagramTab(candidate, uri));
    if (isDiagramTab(tab)) return tab;
  }
  return undefined;
}

/** The diagram editor on `target` in `column`, in the place of the tabs `leaving` picks there. */
async function showInPlace(target: vscode.Uri, column: vscode.ViewColumn, leaving: (tab: vscode.Tab) => boolean): Promise<void> {
  // Opened first, beside the one that goes: the group is never left showing something else in between.
  await vscode.commands.executeCommand("vscode.openWith", target, VIEW_TYPE, column);
  const old = groupAt(column)?.tabs.filter(leaving) ?? [];
  if (old.length) await vscode.window.tabGroups.close(old);
}

/** Make `target` hold `text`: through its document when VS Code has one open, so no editor is left showing what was there. */
async function write(target: vscode.Uri, text: string): Promise<void> {
  const open = vscode.workspace.textDocuments.find((document) => same(document.uri, target));
  if (!open) {
    await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(text));
    return;
  }
  const edit = new vscode.WorkspaceEdit();
  edit.replace(target, new vscode.Range(open.positionAt(0), open.positionAt(open.getText().length)), text);
  if (!(await vscode.workspace.applyEdit(edit)) || !(await open.save())) throw new Error("VS Code refused the write.");
}

/**
 * Save Diagram As…. `settled` resolves once every edit the diagram editors on
 * a file have sent is in its text, so the copy is of what is on screen.
 *
 * The command takes the file to save (default: the diagram in front) and
 * where to (default: asked), for a keybinding's `args` and for tests.
 */
export function saveAsCommand(settled: (uri: vscode.Uri) => Promise<void>): (from?: unknown, to?: unknown) => Promise<vscode.Uri | undefined> {
  // One dialog at a time: a key held down, or pressed again, doesn't stack a second behind it.
  let asking = false;
  return async (from, to) => {
    const tab = diagramTab(from instanceof vscode.Uri ? from : undefined);
    if (!tab) {
      void vscode.window.showInformationMessage("Open a diagram first: Save Diagram As… saves the one in front.");
      return undefined;
    }
    if (asking) return undefined;
    asking = true;
    try {
      return await saveTabAs(tab, to instanceof vscode.Uri ? to : undefined, settled);
    } catch (error) {
      void vscode.window.showErrorMessage(`Couldn't save ${fileName(tab.input.uri)} as a new file: ${(error as Error)?.message ?? error}`);
      return undefined;
    } finally {
      asking = false;
    }
  };
}

async function saveTabAs(tab: DiagramTab, to: vscode.Uri | undefined, settled: (uri: vscode.Uri) => Promise<void>): Promise<vscode.Uri | undefined> {
  const source = tab.input.uri;
  const column = tab.group.viewColumn;
  const target =
    to ??
    (await vscode.window.showSaveDialog({
      // Beside the file it is, under its name, as VS Code's own Save As starts.
      defaultUri: source.scheme === "untitled" ? undefined : source,
      filters: { "Diagram JSON": ["json"] },
      title: SAVE_AS,
    }));
  if (!target) return undefined;
  const document = await vscode.workspace.openTextDocument(source);
  await settled(source);
  if (same(target, source)) {
    await document.save();
    return target;
  }
  // The diagram editor opens .json files: a copy under another name couldn't come back in it.
  if (!/\.json$/i.test(target.path)) {
    void vscode.window.showErrorMessage(`${fileName(target)} isn't a .json file, so the diagram wasn't saved there.`);
    return undefined;
  }
  await write(target, document.getText());
  if (document.isDirty) {
    // The edits went with the copy. Revert is the editor in front's, so this one is, first.
    await vscode.commands.executeCommand("vscode.openWith", source, VIEW_TYPE, column);
    await vscode.commands.executeCommand("workbench.action.files.revert");
  }
  await showInPlace(target, column, (old) => isDiagramTab(old, source));
  return target;
}

/**
 * Follow VS Code's own Save As. What an extension can see of one: the copy is
 * saved (it holds what the diagram editor's document holds, give or take a
 * formatter that runs on save), then the diagram editor's tab goes and a text
 * tab on the copy stands in its group. That, and nothing less, puts the
 * diagram editor on the copy: a .json saved for any other reason, or opened
 * as text by a person, is left as it is.
 */
export function followSaveAs(log: vscode.LogOutputChannel): vscode.Disposable {
  interface Expected {
    target: vscode.Uri;
    /** The diagram editors the copy may have been saved from. */
    from: { source: vscode.Uri; column: vscode.ViewColumn }[];
    until: number;
  }
  const expected = new Map<string, Expected>();

  const settle = () => {
    for (const [key, want] of expected) {
      if (Date.now() > want.until) {
        expected.delete(key);
        continue;
      }
      for (const { source, column } of want.from) {
        const tabs = groupAt(column)?.tabs ?? [];
        // Swapped once the diagram editor is gone and the copy's text stands there.
        if (tabs.some((tab) => isDiagramTab(tab, source)) || !tabs.some((tab) => isTextTab(tab, want.target))) continue;
        expected.delete(key);
        if (tabs.some((tab) => isDiagramTab(tab, want.target))) break;
        showInPlace(want.target, column, (tab) => isTextTab(tab, want.target)).catch((error: unknown) =>
          log.warn(`Couldn't put the diagram editor back on ${fileName(want.target)} after Save As: ${(error as Error)?.message ?? error}`),
        );
        break;
      }
    }
  };

  const subscriptions = [
    vscode.workspace.onDidSaveTextDocument((saved) => {
      if (!/\.json$/i.test(saved.uri.path)) return;
      const text = saved.getText();
      if (text.length > SNIFF_LIMIT) return;
      const from: Expected["from"] = [];
      for (const group of vscode.window.tabGroups.all) {
        // Open as text in this group already: a person chose text for it there.
        if (group.tabs.some((tab) => isTextTab(tab, saved.uri))) continue;
        for (const tab of group.tabs) {
          if (!isDiagramTab(tab) || same(tab.input.uri, saved.uri)) continue;
          const held = vscode.workspace.textDocuments.find((document) => same(document.uri, tab.input.uri));
          if (held && sameDocument(held.getText(), text)) from.push({ source: tab.input.uri, column: group.viewColumn });
        }
      }
      if (!from.length) return;
      expected.set(saved.uri.toString(), { target: saved.uri, from, until: Date.now() + FOLLOW_MS });
      settle();
    }),
    vscode.window.tabGroups.onDidChangeTabs(() => {
      if (expected.size) settle();
    }),
  ];
  return new vscode.Disposable(() => {
    for (const subscription of subscriptions) subscription.dispose();
  });
}
