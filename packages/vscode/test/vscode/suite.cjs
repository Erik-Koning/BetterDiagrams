/**
 * The extension in VS Code itself (run by test/vscode/run.mjs): it activates,
 * a diagram opens in the custom editor, the webview starts under VS Code's
 * own content security policy and reads the file, and an edit from the
 * webview lands in the text as one formatted, undoable edit.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vscode = require("vscode");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(what, check, ms = 20_000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await sleep(100);
  }
}

/** What the editor's webview for `uri` has said, after saying `message` for it. */
const webview = (uri, message) => vscode.commands.executeCommand("betterDiagrams.test.webview", uri.toString(), message);

const tests = {
  async "opens a diagram in the custom editor, and the webview reads it"(folder) {
    const shop = vscode.Uri.joinPath(folder, "shop.json");
    await vscode.commands.executeCommand("vscode.openWith", shop, "betterDiagrams.editor");
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    assert.ok(tab.input instanceof vscode.TabInputCustom, "the active tab is a custom editor");
    assert.equal(tab.input.viewType, "betterDiagrams.editor");
    await until("the webview to start", async () => (await webview(shop)).some((m) => m.type === "ready"));
    const loss = await until("the webview to read the file", async () => (await webview(shop)).find((m) => m.type === "loss"));
    assert.deepEqual(loss.lines, []);
  },

  async "writes an edit as one formatted, undoable edit of the text"(folder) {
    const shop = vscode.Uri.joinPath(folder, "shop.json");
    await vscode.commands.executeCommand("vscode.openWith", shop, "betterDiagrams.editor");
    await until("the webview to start", async () => (await webview(shop)).some((m) => m.type === "ready"));
    const document = await vscode.workspace.openTextDocument(shop);
    const before = document.getText();
    const doc = JSON.parse(before);
    doc.nodes.push({ id: "cache", label: "Cache", kind: "service", x: 0, y: 240 });
    await webview(shop, { type: "edit", doc });
    await until("the edit to land", () => document.getText().includes('"Cache"'));
    // Dirty, not saved behind VS Code's back. (VS Code tells extensions the
    // dirty state apart from the text, so it can arrive a moment later.)
    await until("the file to be dirty", () => document.isDirty);
    // The workspace's .prettierrc asks for tabs, and its Prettier wrote them.
    assert.match(document.getText(), /^\{\n\t"version": 1,/);
    // As ⌘Z in the diagram: VS Code undoes the text, the history every view of it shares.
    await vscode.commands.executeCommand("workbench.action.focusActiveEditorGroup");
    await vscode.commands.executeCommand("undo");
    await until("undo to put the text back", () => document.getText() === before);
  },

  async "the studio's Undo and Redo buttons step VS Code's history of the text"(folder) {
    const shop = vscode.Uri.joinPath(folder, "shop.json");
    await vscode.commands.executeCommand("vscode.openWith", shop, "betterDiagrams.editor");
    await until("the webview to start", async () => (await webview(shop)).some((m) => m.type === "ready"));
    await vscode.commands.executeCommand("workbench.action.focusActiveEditorGroup");
    const document = await vscode.workspace.openTextDocument(shop);
    const before = document.getText();
    const doc = JSON.parse(before);
    doc.nodes.push({ id: "queue", label: "Queue", kind: "service", x: 320, y: 240 });
    await webview(shop, { type: "edit", doc });
    await until("the edit to land", () => document.getText().includes('"Queue"'));
    const edited = document.getText();
    await webview(shop, { type: "undo" });
    await until("Undo to put the text back", () => document.getText() === before);
    await webview(shop, { type: "redo" });
    await until("Redo to bring the edit back", () => document.getText() === edited);
    await webview(shop, { type: "undo" });
    await until("the text to be as it was", () => document.getText() === before);
  },

  async "follows a file: link to the diagram it names"(folder) {
    const shop = vscode.Uri.joinPath(folder, "shop.json");
    await vscode.commands.executeCommand("vscode.openWith", shop, "betterDiagrams.editor");
    await until("the webview to start", async () => (await webview(shop)).some((m) => m.type === "ready"));
    const opened = (file) => {
      const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      return input instanceof vscode.TabInputCustom && input.viewType === "betterDiagrams.editor" && input.uri.path.endsWith(`/${file}`);
    };
    // The name the web app saves "Order flow" under: order-flow.json.
    await webview(shop, { type: "navigate", ref: "Order flow" });
    await until("order-flow.json to open", () => opened("order-flow.json"));
    // No file by that name, but a diagram beside it with that title.
    await webview(shop, { type: "navigate", ref: "Card payments" });
    await until("billing.json to open", () => opened("billing.json"));
  },

  async "opens a diagram from a pasted path, wherever the file is"(folder) {
    // Outside the workspace, where no explorer row opens it, and in a folder with a space in its name.
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "bd outside-"));
    const file = path.join(outside, "approvals.json");
    const lone = { version: 1, meta: { title: "Approvals" }, nodes: [{ id: "clerk", label: "Clerk", kind: "service", x: 0, y: 0 }], edges: [] };
    fs.writeFileSync(file, `${JSON.stringify(lone, null, 2)}\n`);
    const before = fs.readFileSync(file, "utf8");
    const inFront = () => {
      const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      return input instanceof vscode.TabInputCustom && input.viewType === "betterDiagrams.editor" ? input.uri.toString() : undefined;
    };
    const open = (pasted) => vscode.commands.executeCommand("betterDiagrams.openFromFile", pasted);
    try {
      // As it is copied: plain, quoted by a shell, with its spaces escaped, or as a file: URI.
      for (const pasted of [file, `"${file}"`, file.replace(/ /g, "\\ "), vscode.Uri.file(file).toString()]) {
        const uri = await open(pasted);
        assert.equal(uri?.fsPath, file, `opened from ${pasted}`);
        await until(`the diagram editor on ${pasted}`, () => inFront() === uri.toString());
        await vscode.commands.executeCommand("workbench.action.closeAllEditors");
      }
      // The webview reads it where it is, and opening it writes nothing.
      const uri = await open(file);
      const loss = await until("the webview to read the file", async () => (await webview(uri)).find((m) => m.type === "loss"));
      assert.deepEqual(loss.lines, []);
      assert.equal(fs.readFileSync(file, "utf8"), before);
      assert.deepEqual(fs.readdirSync(outside), ["approvals.json"], "nothing is copied beside it");
      // A path that isn't absolute is one in the workspace.
      const inside = await open("order-flow.json");
      assert.equal(inside?.toString(), vscode.Uri.joinPath(folder, "order-flow.json").toString());
      await until("order-flow.json to open", () => inFront() === inside.toString());
      // Nothing there, or not JSON: says so, and opens nothing.
      await vscode.commands.executeCommand("workbench.action.closeAllEditors");
      assert.equal(await open(path.join(outside, "missing.json")), undefined);
      assert.equal(await open(".prettierrc"), undefined);
      assert.equal(inFront(), undefined);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  },

  async "Save Diagram As… writes a copy, keeps the diagram editor on it, and leaves the file it was saved from as it was"(folder) {
    const shop = vscode.Uri.joinPath(folder, "shop.json");
    const copy = vscode.Uri.joinPath(folder, "shop copy.json");
    const onDisk = fs.readFileSync(shop.fsPath, "utf8");
    const diagramTabs = () =>
      vscode.window.tabGroups.all
        .flatMap((group) => group.tabs)
        .filter((tab) => tab.input instanceof vscode.TabInputCustom && tab.input.viewType === "betterDiagrams.editor")
        .map((tab) => tab.input.uri.toString());
    try {
      await vscode.commands.executeCommand("vscode.openWith", shop, "betterDiagrams.editor");
      await until("the webview to start", async () => (await webview(shop)).some((m) => m.type === "ready"));
      const document = await vscode.workspace.openTextDocument(shop);
      // An edit that isn't saved: Save As takes what is on screen.
      const doc = JSON.parse(document.getText());
      doc.nodes.push({ id: "cache", label: "Cache", kind: "service", x: 0, y: 240 });
      await webview(shop, { type: "edit", doc });
      // Asked for in the same breath as the edit: it waits for the edit to be in the text.
      const saved = await vscode.commands.executeCommand("betterDiagrams.saveAs", shop, copy);
      assert.equal(saved?.toString(), copy.toString());
      const text = fs.readFileSync(copy.fsPath, "utf8");
      assert.ok(text.includes('"Cache"'), "the copy holds the unsaved edit");
      assert.match(text, /^\{\n\t"version": 1,/, "as the editor formatted it");
      // The file saved from keeps what it had on disk, and is no longer dirty: the edit went with the copy.
      assert.equal(fs.readFileSync(shop.fsPath, "utf8"), onDisk);
      await until("the file saved from to be reverted", () => !document.isDirty && document.getText() === onDisk);
      // The copy is in front in the diagram editor, in the place of the one it was saved from.
      await until("the diagram editor on the copy", () => {
        const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
        return tab?.input instanceof vscode.TabInputCustom && tab.input.uri.toString() === copy.toString();
      });
      await until("the first editor to go", () => !diagramTabs().includes(shop.toString()));
      assert.deepEqual(diagramTabs(), [copy.toString()]);
      const loss = await until("the copy's webview to read it", async () => (await webview(copy)).find((m) => m.type === "loss"));
      assert.deepEqual(loss.lines, []);
      // From here on it is the copy that is edited.
      const next = JSON.parse(text);
      next.nodes.push({ id: "queue", label: "Queue", kind: "service", x: 320, y: 240 });
      await webview(copy, { type: "edit", doc: next });
      const copied = await vscode.workspace.openTextDocument(copy);
      await until("the edit to land in the copy", () => copied.getText().includes('"Queue"'));
      assert.ok(!document.getText().includes('"Queue"'));
      // A name that isn't .json is refused: the diagram editor couldn't open it.
      const before = fs.readdirSync(folder.fsPath).sort();
      assert.equal(await vscode.commands.executeCommand("betterDiagrams.saveAs", copy, vscode.Uri.joinPath(folder, "shop.txt")), undefined);
      assert.deepEqual(fs.readdirSync(folder.fsPath).sort(), before);
    } finally {
      await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor").then(undefined, () => {});
      fs.rmSync(copy.fsPath, { force: true });
    }
  },

  async "puts the diagram editor back after VS Code's own Save As, and leaves any other .json as text"(folder) {
    const flow = vscode.Uri.joinPath(folder, "order-flow.json");
    const copy = vscode.Uri.joinPath(folder, "order-flow copy.json");
    const other = vscode.Uri.joinPath(folder, "billing copy.json");
    const inGroup = (uri) =>
      vscode.window.tabGroups.activeTabGroup.tabs
        .filter((tab) => tab.input?.uri?.toString() === uri.toString())
        .map((tab) => (tab.input instanceof vscode.TabInputCustom ? "diagram" : tab.input instanceof vscode.TabInputText ? "text" : "other"));
    const diagramTab = (uri) =>
      vscode.window.tabGroups.activeTabGroup.tabs.find((tab) => tab.input instanceof vscode.TabInputCustom && tab.input.uri.toString() === uri.toString());
    /** What VS Code's Save As does, as an extension sees it: `to` is saved holding `text`, then takes the diagram editor's place as text. */
    const saveAsVsCodeDoes = async (from, to, text) => {
      fs.writeFileSync(to.fsPath, "");
      const document = await vscode.workspace.openTextDocument(to);
      const edit = new vscode.WorkspaceEdit();
      edit.insert(to, new vscode.Position(0, 0), text);
      assert.ok(await vscode.workspace.applyEdit(edit));
      assert.ok(await document.save());
      await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.Active, preview: false });
      await vscode.window.tabGroups.close(diagramTab(from));
    };
    try {
      await vscode.commands.executeCommand("vscode.openWith", flow, "betterDiagrams.editor");
      await until("the webview to start", async () => (await webview(flow)).some((m) => m.type === "ready"));
      // A copy of the diagram, as a formatter that runs on save would leave it: the diagram editor comes back.
      const held = JSON.parse(fs.readFileSync(flow.fsPath, "utf8"));
      await saveAsVsCodeDoes(flow, copy, `${JSON.stringify(held, null, 4)}\n`);
      await until("the diagram editor on the copy", () => inGroup(copy).join() === "diagram");
      assert.deepEqual(inGroup(flow), []);
      await until("the copy's webview to start", async () => (await webview(copy)).some((m) => m.type === "ready"));
      // Another diagram saved and opened as text where a diagram editor was: not a Save As of it, so it stays text.
      await saveAsVsCodeDoes(copy, other, fs.readFileSync(vscode.Uri.joinPath(folder, "billing.json").fsPath, "utf8"));
      await sleep(1500);
      assert.deepEqual(inGroup(other), ["text"]);
    } finally {
      await vscode.commands.executeCommand("workbench.action.closeAllEditors");
      fs.rmSync(copy.fsPath, { force: true });
      fs.rmSync(other.fsPath, { force: true });
    }
  },

  async "never writes over JSON that isn't a diagram"(folder) {
    const settings = vscode.Uri.joinPath(folder, "settings.json");
    await vscode.commands.executeCommand("vscode.openWith", settings, "betterDiagrams.editor");
    await until("the webview to start", async () => (await webview(settings)).some((m) => m.type === "ready"));
    const document = await vscode.workspace.openTextDocument(settings);
    const before = document.getText();
    await webview(settings, { type: "edit", doc: { version: 1, nodes: [], edges: [] } });
    await sleep(500);
    assert.equal(document.getText(), before);
    assert.ok(!document.isDirty);
  },

  async "gives agents the format and a check, as language model tools"(folder) {
    const names = vscode.lm.tools.map((tool) => tool.name);
    assert.ok(names.includes("get_better_diagrams_schema"), "the schema tool is registered");
    assert.ok(names.includes("validate_better_diagram"), "the validate tool is registered");
    const text = (result) => result.content.map((part) => part.value).join("");
    const schema = text(await vscode.lm.invokeTool("get_better_diagrams_schema", { input: {}, toolInvocationToken: undefined }));
    assert.match(schema, /^This is the prompt Better Diagrams gives its own AI/);
    assert.match(schema, /You convert software requirements/);
    const sequence = text(await vscode.lm.invokeTool("get_better_diagrams_schema", { input: { kind: "sequence" }, toolInvocationToken: undefined }));
    assert.match(sequence, /SEQUENCE DIAGRAM/);
    const checked = text(await vscode.lm.invokeTool("validate_better_diagram", { input: { file: "shop.json" }, toolInvocationToken: undefined }));
    assert.match(checked, /^shop\.json: an architecture diagram, 2 nodes, 1 edge\.\n\nThe editor reads it exactly as written/);
    const notOne = text(await vscode.lm.invokeTool("validate_better_diagram", { input: { file: vscode.Uri.joinPath(folder, "settings.json").fsPath }, toolInvocationToken: undefined }));
    assert.match(notOne, /JSON, but not a Better Diagrams diagram/);
    await assert.rejects(
      vscode.lm.invokeTool("validate_better_diagram", { input: { file: "missing.json" }, toolInvocationToken: undefined }),
      /There's no file at missing\.json/,
    );
  },

  async "hands the person the prompt from the chat: in a read-only tab, and on the clipboard"() {
    assert.ok(vscode.lm.tools.some((tool) => tool.name === "show_better_diagrams_prompt"), "the prompt tool is registered");
    const text = (result) => result.content.map((part) => part.value).join("");
    await vscode.env.clipboard.writeText("before");
    const told = text(await vscode.lm.invokeTool("show_better_diagrams_prompt", { input: { file: "shop.json" }, toolInvocationToken: undefined }));
    // The agent hears that it was handed over, and never gets the prompt to repeat.
    assert.match(told, /^The Better Diagrams diagram prompt is open in an editor tab and on the person's clipboard/);
    assert.doesNotMatch(told, /You convert software requirements/);
    const copied = await until("the prompt on the clipboard", async () => {
      const clip = await vscode.env.clipboard.readText();
      return clip !== "before" && clip;
    });
    // The copy button's prompt, as written for an AI that answers with JSON: not the agent's version.
    assert.match(copied, /You convert software requirements/);
    assert.doesNotMatch(copied, /^This is the prompt Better Diagrams gives its own AI/);
    const shown = await until("the prompt's tab", () => vscode.window.visibleTextEditors.find((e) => e.document.uri.scheme === "better-diagrams-prompt"));
    assert.equal(shown.document.getText(), copied);
    assert.equal(path.posix.basename(shown.document.uri.path), "Better Diagrams diagram prompt.txt");
    // Not an untitled file, so closing it asks nothing; and typing into it changes nothing.
    assert.equal(shown.document.isUntitled, false);
    await vscode.window.showTextDocument(shown.document, { preview: true });
    await vscode.commands.executeCommand("type", { text: "x" }).then(undefined, () => {});
    await sleep(200);
    assert.equal(shown.document.getText(), copied);
    assert.equal(shown.document.isDirty, false);
    // Asked again for another kind: the tab shows that one, never the last.
    await vscode.lm.invokeTool("show_better_diagrams_prompt", { input: { kind: "sequence" }, toolInvocationToken: undefined });
    await until("the sequence prompt on the clipboard", async () => /SEQUENCE DIAGRAM/.test(await vscode.env.clipboard.readText()));
    const sequence = await until("the sequence prompt's tab", () =>
      vscode.window.visibleTextEditors.find((e) => e.document.uri.path.endsWith("sequence diagram prompt.txt")),
    );
    assert.equal(sequence.document.getText(), await vscode.env.clipboard.readText());
  },

  async "lets agents report progress by element, and repair a damaged file"(folder) {
    assert.ok(vscode.lm.tools.some((tool) => tool.name === "update_better_diagram_state"), "the state tool is registered");
    const text = (result) => result.content.map((part) => part.value).join("");
    const read = async (uri) => new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
    const work = vscode.Uri.joinPath(folder, "work.json");
    const doc = {
      version: 1,
      nodes: [
        { id: "build", label: "Build", kind: "task", x: 0, y: 0, data: { status: "queued" } },
        { id: "ship", label: "Ship", kind: "milestone", x: 320, y: 0, gates: [{ id: "rm", label: "Release manager", setBy: "person" }] },
      ],
      edges: [{ id: "e1", source: "build", target: "ship" }],
    };
    await vscode.workspace.fs.writeFile(work, new TextEncoder().encode(JSON.stringify(doc, null, 2) + "\n"));
    const patch = { by: "agent:coder", nodes: { build: { data: { status: "running" } }, ship: { gates: { rm: true } } } };
    const answer = text(await vscode.lm.invokeTool("update_better_diagram_state", { input: { file: "work.json", patch }, toolInvocationToken: undefined }));
    assert.match(answer, /Updated build in work\.json/);
    assert.match(answer, /ship: .*person/);
    const saved = JSON.parse(await read(work));
    assert.equal(saved.nodes[0].data.status, "running");
    assert.equal(saved.nodes[1].gates[0].met, undefined);
    assert.equal(saved.events.at(-1).by, "agent:coder");

    const broken = vscode.Uri.joinPath(folder, "broken.json");
    await vscode.workspace.fs.writeFile(broken, new TextEncoder().encode("```json\n" + JSON.stringify(doc).replace(/\}$/, ",}") + "\n```"));
    const fixed = text(await vscode.lm.invokeTool("validate_better_diagram", { input: { file: "broken.json", fix: true }, toolInvocationToken: undefined }));
    assert.match(fixed, /healed first/);
    assert.equal(JSON.parse(await read(broken)).nodes.length, 2);
  },

  async "arranges what an agent made, and places only what it added to a person's diagram"(folder) {
    assert.ok(vscode.lm.tools.some((tool) => tool.name === "arrange_better_diagram"), "the arrange tool is registered");
    const text = (result) => result.content.map((part) => part.value).join("");
    const invoke = async (name, input) => text(await vscode.lm.invokeTool(name, { input, toolInvocationToken: undefined }));
    const write = (uri, doc) => vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(JSON.stringify(doc, null, 2) + "\n"));
    const service = (id, x, y) => ({ id, label: id, kind: "service", x, y });

    // A diagram an agent just wrote, its boxes piled up: validate says to arrange it all, and arranging does.
    const piled = vscode.Uri.joinPath(folder, "piled.json");
    await write(piled, {
      version: 1,
      nodes: [service("web", 0, 0), service("api", 40, 10), service("db", 80, 20)],
      edges: [{ id: "e1", source: "web", target: "api" }, { id: "e2", source: "api", target: "db" }],
    });
    const checked = await invoke("validate_better_diagram", { file: "piled.json" });
    assert.match(checked, /errors: boxes overlap ×3/);
    assert.match(checked, /How new: new\./);
    const arranged = await invoke("arrange_better_diagram", { file: "piled.json", scope: "all" });
    assert.match(arranged, /Layout score \d+ → \d+ \(boxes overlap 3 → 0/);
    assert.match(await invoke("validate_better_diagram", { file: "piled.json" }), /How new: arranged by the arrange tool on \d{4}-\d{2}-\d{2}\./);

    // A person edits a diagram in the editor: its arrangement is theirs now.
    const kept = vscode.Uri.joinPath(folder, "kept.json");
    const doc = { version: 1, nodes: [service("web", 0, 0), service("api", 320, 0)], edges: [{ id: "e1", source: "web", target: "api" }] };
    await write(kept, doc);
    try {
      await vscode.commands.executeCommand("vscode.openWith", kept, "betterDiagrams.editor");
      await until("the webview to start", async () => (await webview(kept)).some((m) => m.type === "ready"));
      const document = await vscode.workspace.openTextDocument(kept);
      await webview(kept, { type: "edit", doc: { ...doc, nodes: [doc.nodes[0], { ...doc.nodes[1], label: "Orders" }] } });
      await until("the person's edit to land", () => document.getText().includes('"Orders"'));
      assert.match(await invoke("validate_better_diagram", { file: "kept.json" }), /How new: established: a person changed it in the diagram editor on/);

      // An agent adds a cache and gives it no position: it's placed beside the API, and nothing else moves.
      const added = JSON.parse(document.getText());
      added.nodes.push({ id: "cache", label: "Cache", kind: "service" });
      added.edges.push({ id: "e2", source: "api", target: "cache" });
      const edit = new vscode.WorkspaceEdit();
      edit.replace(kept, new vscode.Range(0, 0, document.lineCount, 0), JSON.stringify(added, null, 2));
      await vscode.workspace.applyEdit(edit);
      const placed = await invoke("arrange_better_diagram", { file: "kept.json" });
      assert.match(placed, /^Placed cache in kept\.json beside what it's wired to\. Nothing else moved\./);
      const now = JSON.parse(document.getText());
      assert.deepEqual(now.nodes.slice(0, 2).map((n) => [n.x, n.y]), [[0, 0], [320, 0]]);
      assert.ok(now.nodes[2].x > 320, "the cache is out past the API");
    } finally {
      await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor").then(undefined, () => {});
      await vscode.commands.executeCommand("workbench.action.closeAllEditors");
    }
  },

  async "shows an agent a diagram, and its arrangements side by side, and arranges it in rows"(folder) {
    const invoke = async (name, input) => (await vscode.lm.invokeTool(name, { input, toolInvocationToken: undefined })).content;
    const words = (content) => content.filter((part) => typeof part.value === "string").map((part) => part.value).join("");
    const service = (id, x) => ({ id, label: id, kind: "service", x, y: 0 });
    const file = vscode.Uri.joinPath(folder, "rows.json");
    const before = JSON.stringify({ version: 1, nodes: [service("web", 0), service("api", 30), service("db", 60)], edges: [{ id: "e1", source: "web", target: "api" }, { id: "e2", source: "api", target: "db" }] });
    await vscode.workspace.fs.writeFile(file, new TextEncoder().encode(before));

    // A picture; or, with no browser on the machine to make one, what to go by instead.
    const seen = await invoke("render_better_diagram", { file: "rows.json" });
    const pictures = seen.filter((part) => part.data);
    if (!pictures.length) assert.match(words(seen), /go by validate_better_diagram's layout score/);
    for (const picture of pictures) {
      assert.equal(picture.mimeType, "image/png");
      assert.equal(Buffer.from(picture.data).subarray(1, 4).toString(), "PNG");
    }
    const compared = await invoke("compare_better_diagram_layouts", { file: "rows.json", rows: "web\napi\ndb" });
    assert.match(words(compared), /A\. Your rows: /);
    assert.equal(compared.filter((part) => part.data).length, pictures.length);
    const document = await vscode.workspace.openTextDocument(file);
    assert.equal(document.getText(), before, "looking changes nothing");

    assert.match(words(await invoke("arrange_better_diagram", { file: "rows.json", rows: "web\napi\ndb" })), /in the rows you gave/);
    const [web, api, db] = JSON.parse(document.getText()).nodes;
    assert.ok(web.y + 76 <= api.y && api.y + 76 <= db.y, "one above the other");
    assert.match(words(await invoke("arrange_better_diagram", { file: "rows.json", rows: "web cache" })), /There's no box cache/);
  },

  async "opens the diagram a link names, and nothing that isn't one"(folder) {
    const shop = vscode.Uri.joinPath(folder, "shop.json");
    const link = (path) => vscode.Uri.from({ scheme: vscode.env.uriScheme, authority: "mosphere.better-diagrams-vscode", path: "/open", query: `path=${encodeURIComponent(path)}` });
    const open = () => vscode.window.tabGroups.all.flatMap((group) => group.tabs).filter((tab) => tab.input?.viewType === "betterDiagrams.editor").map((tab) => tab.input.uri.fsPath);
    await vscode.commands.executeCommand("workbench.action.closeAllEditors");
    await vscode.commands.executeCommand("betterDiagrams.test.link", link(shop.fsPath));
    await until("the diagram to open", () => open().includes(shop.fsPath));
    await vscode.commands.executeCommand("workbench.action.closeAllEditors");
    for (const path of ["shop.json", vscode.Uri.joinPath(folder, "AGENTS.md").fsPath]) await vscode.commands.executeCommand("betterDiagrams.test.link", link(path));
    await sleep(300);
    assert.deepEqual(open(), []);
  },

  async "writes agent instructions, and points agents' own files at them"(folder) {
    const read = async (uri) => new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
    const write = (uri, text) => vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(text));
    const agents = vscode.Uri.joinPath(folder, "AGENTS.md");
    await write(agents, "# Agents\n\nRun the tests.\n");
    const target = vscode.Uri.joinPath(folder, "docs", "better-diagrams.md");
    const choices = { folder, clouds: ["aws"], target, pointers: ["AGENTS.md", "CLAUDE.md"] };
    const written = await vscode.commands.executeCommand("betterDiagrams.addAgentInstructions", choices);
    assert.equal(written?.toString(), target.toString());
    const instructions = await read(target);
    assert.match(instructions, /^<!-- Written by Better Diagrams for VS Code/);
    assert.match(instructions, /aws-lambda/);
    const pointed = await read(agents);
    assert.ok(pointed.startsWith("# Agents\n\nRun the tests.\n\n<!-- better-diagrams -->"), pointed);
    assert.match(pointed, /\[docs\/better-diagrams\.md\]\(docs\/better-diagrams\.md\)/);
    assert.match(await read(vscode.Uri.joinPath(folder, "CLAUDE.md")), /^<!-- better-diagrams -->/);
    // Run again: the same files, not a second pointer.
    await vscode.commands.executeCommand("betterDiagrams.addAgentInstructions", choices);
    assert.equal(await read(agents), pointed);
    // A file of someone else's is never written over.
    const notes = vscode.Uri.joinPath(folder, "notes.md");
    await write(notes, "# My notes\n");
    const refused = await vscode.commands.executeCommand("betterDiagrams.addAgentInstructions", { ...choices, target: notes, pointers: [] });
    assert.equal(refused, undefined);
    assert.equal(await read(notes), "# My notes\n");
  },

  async "offers to refresh agent instructions an earlier version wrote, once"(folder) {
    const read = async (uri) => new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
    const write = (uri, text) => vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(text));
    const target = vscode.Uri.joinPath(folder, "team", "diagrams.md");
    await vscode.commands.executeCommand("betterDiagrams.addAgentInstructions", { folder, clouds: ["gcp"], methods: ["idef0"], target, pointers: ["CLAUDE.md"] });
    const written = await read(target);
    assert.match(written, /It carries the gcp component packs and the elements and lines of IDEF0\./);
    const offer = (answer) => vscode.commands.executeCommand("betterDiagrams.test.instructions", answer);
    assert.deepEqual(await offer(true), [], "nothing to say about a file just written");

    // As 0.8.0 wrote it, found by the pointer in CLAUDE.md.
    const old = written.replace(/ Version \S+, contents \w+\./, "").replace("## Task flows", "## Tasks");
    await write(target, old);
    const asked = await offer(false);
    assert.equal(asked.length, 1);
    assert.match(asked[0], /^team\/diagrams\.md teaches agents an older version/);
    assert.equal(await read(target), old, "turned down, it is left as it was");
    assert.deepEqual(await offer(true), [], "and isn't asked about again");

    // Another file, at the usual place, with the same history: refreshed when told to.
    const usual = vscode.Uri.joinPath(folder, "docs", "better-diagrams.md");
    await write(usual, old);
    assert.equal((await offer(true)).length, 1);
    await until("the file to be written again", async () => (await read(usual)) === written);
    assert.deepEqual(await offer(true), []);
  },

  async "the editor's Settings menu writes VS Code's settings, and Toggle Light/Dark flips the theme"(folder) {
    const shop = vscode.Uri.joinPath(folder, "shop.json");
    await vscode.commands.executeCommand("vscode.openWith", shop, "betterDiagrams.editor");
    await until("the webview to start", async () => (await webview(shop)).some((m) => m.type === "ready"));
    const config = () => vscode.workspace.getConfiguration("betterDiagrams");
    await webview(shop, { type: "setView", view: { theme: "dark", minimap: true, files: "/etc/passwd" } });
    await until("the settings to be written", () => config().get("theme") === "dark" && config().get("minimap") === true);
    assert.equal(config().inspect("theme").globalValue, "dark", "the person's own setting, not the workspace's");
    await vscode.commands.executeCommand("betterDiagrams.toggleTheme");
    await until("Toggle Light/Dark to flip it", () => config().get("theme") === "light");
    // Back to the defaults: gone from settings.json, not written as defaults.
    await webview(shop, { type: "setView", view: { theme: "auto", minimap: false } });
    await until("the defaults to be back", () => config().inspect("theme").globalValue === undefined && config().inspect("minimap").globalValue === undefined);
  },

  async "copies to VS Code's clipboard for the webview"(folder) {
    const shop = vscode.Uri.joinPath(folder, "shop.json");
    await vscode.commands.executeCommand("vscode.openWith", shop, "betterDiagrams.editor");
    await until("the webview to start", async () => (await webview(shop)).some((m) => m.type === "ready"));
    await webview(shop, { type: "copy", text: "the schema", note: "Copied." });
    await until("the text on the clipboard", async () => (await vscode.env.clipboard.readText()) === "the schema");
    await vscode.commands.executeCommand("betterDiagrams.copySchema", shop);
    await until("Copy Schema to copy the prompt", async () => /You convert software requirements/.test(await vscode.env.clipboard.readText()));
  },

  async "contributes its commands"() {
    const commands = await vscode.commands.getCommands(true);
    for (const command of [
      "betterDiagrams.open",
      "betterDiagrams.openToSide",
      "betterDiagrams.openFromFile",
      "betterDiagrams.showJson",
      "betterDiagrams.saveAs",
      "betterDiagrams.new",
      "betterDiagrams.newFromExample",
      "betterDiagrams.deriveSequence",
      "betterDiagrams.copySchema",
      "betterDiagrams.toggleTheme",
      "betterDiagrams.canvasKey",
      "betterDiagrams.addAgentInstructions",
    ]) {
      assert.ok(commands.includes(command), `${command} is registered`);
    }
  },
};

exports.run = async function run() {
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
  assert.ok(folder, "a workspace folder is open");
  const extension = vscode.extensions.all.find((e) => e.packageJSON.name === "better-diagrams-vscode");
  assert.ok(extension, "the extension is installed");
  await extension.activate();
  const failures = [];
  for (const [name, test] of Object.entries(tests)) {
    try {
      await test(folder);
      console.log(`  ✓ ${name}`);
    } catch (error) {
      failures.push(name);
      console.log(`  ✘ ${name}\n    ${error?.stack ?? error}`);
    }
    await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor").then(undefined, () => {});
    await vscode.commands.executeCommand("workbench.action.closeAllEditors");
  }
  if (failures.length) throw new Error(`${failures.length} failed: ${failures.join(", ")}`);
};
