import { expect, test as base } from "@playwright/test";
import { ARCHITECTURE, SEQUENCE, Webview, json } from "./webview";
import { VIEW_DEFAULTS } from "../src/protocol";

const test = base.extend<{ webview: Webview }>({
  webview: async ({ page }, use) => {
    const webview = new Webview(page);
    await use(webview);
    // Nothing refused by the content security policy, nothing thrown.
    expect(webview.errors).toEqual([]);
  },
});

test.describe("the VS Code webview", () => {
  test("shows a diagram in the studio, styled as in the browser", async ({ webview, page }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await expect(webview.nodeTitled("Storefront")).toBeVisible();
    await expect(webview.nodeTitled("Orders DB")).toBeVisible();
    // VS Code's default webview stylesheet is gone: no padding round the editor.
    await expect(page.locator("#_defaultStyles")).toHaveCount(0);
    expect(await page.evaluate(() => getComputedStyle(document.body).paddingLeft)).toBe("0px");
    expect(await webview.posted("loss")).toEqual([{ type: "loss", lines: [] }]);
  });

  test("opening a file never changes it, even one with no positions", async ({ webview, page }) => {
    await webview.open();
    const unplaced = { ...ARCHITECTURE, nodes: ARCHITECTURE.nodes.map(({ x: _x, y: _y, ...node }) => node) };
    await webview.init(json(unplaced));
    await expect(webview.nodeTitled("Orders API")).toBeVisible();
    await page.waitForTimeout(500);
    expect(await webview.posted("edit")).toEqual([]);
  });

  test("a name too long for its box shows whole without opening the file for an edit; the View menu's name settings are edits", async ({ webview, page }) => {
    await webview.open();
    const plan = {
      version: 1,
      nodes: [
        { id: "a", label: "Reconcile payments against the ledger", kind: "task", icon: "none", x: 0, y: 0, w: 160, h: 84, assignees: ["Ana"] },
        { id: "b", label: "Ship", kind: "milestone", icon: "none", x: 300, y: 0, w: 80, h: 80 },
      ],
      edges: [{ id: "ab", source: "a", target: "b" }],
    };
    await webview.init(json(plan));
    const title = webview.nodeTitled("Ship");
    await expect(title).toBeVisible();
    // Whole on the canvas, and the file untouched until someone edits.
    expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.waitForTimeout(500);
    expect(await webview.posted("edit")).toEqual([]);

    await webview.root.getByRole("button", { name: /^View/ }).click();
    const menu = webview.root.getByRole("menu");
    await expect(menu.getByLabel("Fit boxes to names")).toBeChecked();
    await menu.getByLabel("Show assignees").uncheck();
    await expect(page.locator(".as-node__assignees")).toHaveCount(0);
    await expect.poll(async () => ((await webview.posted("edit")).at(-1)?.doc as { settings?: unknown } | undefined)?.settings).toEqual({ assignees: "hide" });
  });

  test("a group moves by its label bar, which shows it can, and the move reaches VS Code as an edit", async ({ webview, page }) => {
    await webview.open();
    const doc = {
      version: 1,
      nodes: [
        { id: "g", label: "Build", kind: "group", x: 100, y: 100, w: 420, h: 260 },
        { id: "a", label: "Payments API", kind: "service", parentId: "g", x: 30, y: 60, w: 170, h: 76 },
      ],
      edges: [],
    };
    await webview.init(json(doc));
    const group = page.locator('.react-flow__node[data-id="g"]');
    const bar = group.locator(".as-group__label");
    await expect(bar).toBeVisible();
    await expect(bar).toHaveCSS("cursor", "grab");
    await expect(bar).toHaveAttribute("title", /drag here to move the group/);

    // Inside the frame is room to drag-select what it holds: the frame stays.
    const frame = (await group.boundingBox())!;
    await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height - 30);
    await page.mouse.down();
    await page.mouse.move(frame.x + frame.width / 2 + 120, frame.y + frame.height + 30, { steps: 8 });
    await page.mouse.up();
    expect((await group.boundingBox())!.x).toBeCloseTo(frame.x, 0);

    // By its name, on the bar (the ▾ at its start is a button of its own).
    const at = (await bar.locator(".as-group__name").boundingBox())!;
    const from = { x: at.x + at.width / 2, y: at.y + at.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y + 30, { steps: 6 });
    await page.mouse.move(from.x + 120, from.y + 60, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await group.boundingBox())!.x).toBeGreaterThan(frame.x + 60);
    await expect
      .poll(async () => ((await webview.posted("edit")).at(-1)?.doc as typeof doc | undefined)?.nodes.find((n) => n.id === "g")?.x ?? 100)
      .toBeGreaterThan(150);
  });

  test("a person's edit goes to the extension as the whole document", async ({ webview }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await webview.fromMenu("Insert", /^Node /);
    await expect(webview.nodeTitled("New Service")).toBeVisible();
    await expect.poll(async () => (await webview.posted("edit")).length).toBeGreaterThan(0);
    const edits = await webview.posted("edit");
    const doc = edits.at(-1)!.doc as typeof ARCHITECTURE;
    expect(doc.nodes.map((node) => node.label)).toEqual(["Storefront", "Orders API", "Orders DB", "New Service"]);
    expect(doc.edges).toHaveLength(2);
  });

  test("follows the text when it changes in VS Code, without writing it back", async ({ webview }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await expect(webview.nodeTitled("Orders API")).toBeVisible();
    const renamed = { ...ARCHITECTURE, nodes: ARCHITECTURE.nodes.map((n) => (n.id === "api" ? { ...n, label: "Checkout API" } : n)) };
    await webview.send({ type: "text", text: json(renamed), read: { state: "diagram" } });
    await expect(webview.nodeTitled("Checkout API")).toBeVisible();
    await expect(webview.nodeTitled("Orders API")).toHaveCount(0);
    expect(await webview.posted("edit")).toEqual([]);
  });

  test("half-typed JSON keeps the last picture, read-only, under the reason", async ({ webview, page }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await expect(webview.nodeTitled("Storefront")).toBeVisible();
    await webview.send({ type: "text", text: '{ "nodes": [', read: { state: "invalid", reason: "It isn't valid JSON (Unexpected end)." } });
    const problem = page.getByRole("status").filter({ hasText: "This file isn't a diagram right now." });
    await expect(problem).toContainText("It isn't valid JSON");
    await expect(webview.nodeTitled("Storefront")).toBeVisible();
    await webview.send({ type: "text", text: json(ARCHITECTURE), read: { state: "diagram" } });
    await expect(problem).toHaveCount(0);
  });

  test("JSON that isn't a diagram says so, and shows nothing to edit", async ({ webview, page }) => {
    await webview.open();
    await webview.init(json({ name: "my-package" }), { read: { state: "invalid", reason: "It's JSON, but not a diagram." } });
    await expect(page.getByRole("status")).toContainText("It's JSON, but not a diagram.");
    await expect(page.locator(".bd-vscode__nothing")).toBeVisible();
    await expect(webview.root).toHaveCount(0);
  });

  test("an empty file starts a new diagram", async ({ webview }) => {
    await webview.open();
    await webview.init("", { read: { state: "empty" } });
    await expect(webview.root).toBeVisible();
  });

  test("a sequence opens in the sequence editor", async ({ webview }) => {
    await webview.open();
    await webview.init(json(SEQUENCE));
    await expect(webview.participant("Customer")).toBeVisible();
    await expect(webview.participant("Order API")).toBeVisible();
  });

  test("tells the extension what editing would drop", async ({ webview }) => {
    await webview.open();
    const odd = { ...ARCHITECTURE, nodes: ARCHITECTURE.nodes.map((n, i) => (i === 0 ? { ...n, colour: "red" } : n)) };
    await webview.init(json(odd));
    await expect(webview.nodeTitled("Storefront")).toBeVisible();
    const [loss] = await webview.posted("loss");
    expect(loss.lines.length).toBeGreaterThan(0);
    expect(loss.lines.join(" ")).toContain("colour");
  });

  test("⌘Z is VS Code's: the studio takes no step back of its own", async ({ webview, page }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await webview.fromMenu("Insert", /^Node /);
    await expect(webview.nodeTitled("New Service")).toBeVisible();
    await expect.poll(async () => (await webview.posted("edit")).length).toBeGreaterThan(0);
    const before = (await webview.posted("edit")).length;
    await webview.page.locator(".react-flow__pane").click({ position: { x: 40, y: 400 } });
    await page.keyboard.press("ControlOrMeta+z");
    await page.waitForTimeout(300);
    await expect(webview.nodeTitled("New Service")).toBeVisible();
    expect((await webview.posted("edit")).length).toBe(before);
  });

  test("the toolbar's Undo and Redo are VS Code's too", async ({ webview, page }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await expect(webview.nodeTitled("Storefront")).toBeVisible();
    // Enabled with nothing done here yet: only VS Code knows its history.
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await page.getByRole("button", { name: "Redo", exact: true }).click();
    expect(await webview.posted("undo")).toEqual([{ type: "undo" }]);
    expect(await webview.posted("redo")).toEqual([{ type: "redo" }]);
    expect(await webview.posted("edit")).toEqual([]);
  });

  test("⌘Z in a text field undoes the typing, not the diagram, and VS Code never hears it", async ({ webview, page }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await webview.fromMenu("Insert", /^Node /);
    const label = webview.root.locator(".as-inspector").getByLabel("Node label", { exact: true });
    await expect(label).toHaveValue("New Service");
    await label.click();
    await label.press("End");
    await page.keyboard.type(" Payments");
    await expect(label).toHaveValue("New Service Payments");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(label).toHaveValue("New Service");
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(label).toHaveValue("New Service Payments");
    await expect(webview.nodeTitled("New Service Payments")).toBeVisible();
    expect(await webview.forwardedChords()).toEqual([]);
    // On the canvas, ⌘Z is VS Code's again.
    await page.locator(".react-flow__pane").click({ position: { x: 40, y: 400 } });
    await page.keyboard.press("ControlOrMeta+z");
    expect(await webview.forwardedChords()).toEqual(["z"]);
  });

  test("⌘Z in the Edit JSON editor is the editor's own", async ({ webview, page }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    const menu = await webview.settings();
    await menu.getByRole("menuitem", { name: /Edit JSON/ }).click();
    const editor = page.locator(".cm-content");
    await editor.click();
    await page.keyboard.type("xyz");
    await expect(editor).toContainText("xyz");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(editor).not.toContainText("xyz");
    expect(await webview.forwardedChords()).toEqual([]);
    expect(await webview.posted("edit")).toEqual([]);
  });

  test("⌘A in a text field selects its text; on the canvas it selects the diagram", async ({ webview, page }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await webview.fromMenu("Insert", /^Node /);
    const label = webview.root.locator(".as-inspector").getByLabel("Node label", { exact: true });
    await label.click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("Payments");
    await expect(label).toHaveValue("Payments");
    expect(await webview.forwardedChords()).toEqual([]);
    await page.locator(".react-flow__pane").click({ position: { x: 40, y: 400 } });
    await page.keyboard.press("ControlOrMeta+a");
    await expect(page.locator(".react-flow__node.selected")).toHaveCount(4);
    expect(await webview.forwardedChords()).toEqual(["a"]);
  });

  test("typing in a field reaches VS Code as one edit per pause", async ({ webview, page }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await webview.fromMenu("Insert", /^Node /);
    await expect.poll(async () => (await webview.posted("edit")).length).toBeGreaterThan(0);
    const label = webview.root.locator(".as-inspector").getByLabel("Node label", { exact: true });
    await label.click();
    await label.press("End");
    const before = (await webview.posted("edit")).length;
    await page.keyboard.type(" Payments");
    // Held while the typing goes on…
    expect((await webview.posted("edit")).length).toBe(before);
    // …and sent once, when it rests.
    await expect.poll(async () => (await webview.posted("edit")).length).toBe(before + 1);
    const edits = await webview.posted("edit");
    expect((edits.at(-1)!.doc as typeof ARCHITECTURE).nodes.map((node) => node.label)).toContain("New Service Payments");
    await page.waitForTimeout(600);
    expect(await webview.posted("edit")).toHaveLength(before + 1);
  });

  test("⌘S straight after typing takes the typing with it, before VS Code hears the key", async ({ webview, page }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await webview.fromMenu("Insert", /^Node /);
    await expect.poll(async () => (await webview.posted("edit")).length).toBeGreaterThan(0);
    const label = webview.root.locator(".as-inspector").getByLabel("Node label", { exact: true });
    await label.click();
    await label.press("End");
    const before = (await webview.posted("edit")).length;
    await page.keyboard.type(" Payments");
    expect((await webview.posted("edit")).length).toBe(before);
    await page.keyboard.press("ControlOrMeta+s");
    // At once, not after the pause: the save that key starts is of the text with the typing in.
    const edits = await webview.posted("edit");
    expect(edits).toHaveLength(before + 1);
    expect((edits.at(-1)!.doc as typeof ARCHITECTURE).nodes.map((node) => node.label)).toContain("New Service Payments");
    const forwarded = await page.evaluate(() => (window as unknown as { __forwarded: Array<{ key: string; mod: boolean }> }).__forwarded);
    expect(forwarded.some((k) => k.key === "s" && k.mod)).toBe(true);
  });

  test("⌘S in a name being typed on the canvas keeps the name, then asks for the save behind it", async ({ webview, page }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await webview.fromMenu("Insert", /^Node /);
    await expect.poll(async () => (await webview.posted("edit")).length).toBeGreaterThan(0);
    await page.keyboard.press("F2");
    const field = webview.root.locator("input.as-inline-name");
    await expect(field).toBeFocused();
    await page.keyboard.type("Refunds");
    await page.keyboard.press("ControlOrMeta+s");
    await expect.poll(async () => (await webview.posted("save")).length).toBe(1);
    const order = await page.evaluate(() => (window as unknown as { __posted: Array<{ type: string }> }).__posted.map((message) => message.type));
    expect(order.lastIndexOf("edit")).toBeLessThan(order.lastIndexOf("save"));
    const edits = await webview.posted("edit");
    expect((edits.at(-1)!.doc as typeof ARCHITECTURE).nodes.map((node) => node.label)).toContain("Refunds");
    await expect(field).toHaveCount(0);
  });

  test("typing waiting to be sent goes first: when focus leaves, and before an undo", async ({ webview, page }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await webview.fromMenu("Insert", /^Node /);
    const label = webview.root.locator(".as-inspector").getByLabel("Node label", { exact: true });
    await label.click();
    await label.press("End");
    await page.keyboard.type(" A");
    const sentOnLeaving = await label.evaluate((input: HTMLInputElement) => {
      const posted = (window as unknown as { __posted: Array<{ type: string }> }).__posted;
      const from = posted.length;
      input.blur();
      return posted.slice(from).map((message) => message.type);
    });
    expect(sentOnLeaving).toEqual(["edit"]);

    await label.click();
    await page.keyboard.type("B");
    // The toolbar's Undo, pressed without focus leaving the field first.
    const sentForUndo = await page.getByRole("button", { name: "Undo", exact: true }).evaluate((button: HTMLButtonElement) => {
      const posted = (window as unknown as { __posted: Array<{ type: string }> }).__posted;
      const from = posted.length;
      button.click();
      return posted.slice(from).map((message) => message.type);
    });
    expect(sentForUndo).toEqual(["edit", "undo"]);

    await label.click();
    await page.keyboard.type("C");
    // ⌘Z aimed at the canvas while typing still waits (a rename just
    // committed): the typing, then the undo, both through the extension.
    const sentForKey = await page.evaluate(() => {
      const posted = (window as unknown as { __posted: Array<{ type: string }> }).__posted;
      const from = posted.length;
      const mac = /Mac/.test(navigator.platform);
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", metaKey: mac, ctrlKey: !mac, bubbles: true, cancelable: true }));
      return posted.slice(from).map((message) => message.type);
    });
    expect(sentForKey).toEqual(["edit", "undo"]);
    expect(await webview.forwardedChords()).toEqual([]);
  });

  test("typing waiting to be sent gives way to a change made in VS Code", async ({ webview, page }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await webview.fromMenu("Insert", /^Node /);
    await expect.poll(async () => (await webview.posted("edit")).length).toBeGreaterThan(0);
    const label = webview.root.locator(".as-inspector").getByLabel("Node label", { exact: true });
    await label.click();
    await label.press("End");
    const before = (await webview.posted("edit")).length;
    await page.keyboard.type(" Payments");
    const renamed = { ...ARCHITECTURE, nodes: ARCHITECTURE.nodes.map((n) => (n.id === "api" ? { ...n, label: "Checkout API" } : n)) };
    await webview.send({ type: "text", text: json(renamed), read: { state: "diagram" } });
    await expect(webview.nodeTitled("Checkout API")).toBeVisible();
    await page.waitForTimeout(600);
    expect(await webview.posted("edit")).toHaveLength(before);
  });

  test("an export reaches the extension instead of downloading", async ({ webview, page }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await expect(webview.nodeTitled("Storefront")).toBeVisible();
    await webview.fromMenu("Export", /^Template \(\.json\)/);
    await expect.poll(async () => (await webview.posted("export")).length).toBe(1);
    const exported = await page.evaluate(() => {
      const message = (window as unknown as { __posted: Array<{ type: string; filename: string; data: Uint8Array }> }).__posted.find(
        (m) => m.type === "export",
      )!;
      return { filename: message.filename, text: new TextDecoder().decode(message.data) };
    });
    expect(exported.filename).toBe("shop.template.json");
    expect(JSON.parse(exported.text).nodes).toHaveLength(3);
  });

  test("a picture export reaches the extension too", async ({ webview, page }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await expect(webview.nodeTitled("Storefront")).toBeVisible();
    await webview.fromMenu("Export", /^PNG image/);
    await expect.poll(async () => (await webview.posted("export")).length).toBe(1);
    const png = await page.evaluate(() => {
      const message = (window as unknown as { __posted: Array<{ type: string; filename: string; data: Uint8Array }> }).__posted.find(
        (m) => m.type === "export",
      )!;
      return { filename: message.filename, signature: [...message.data.slice(1, 4)].map((c) => String.fromCharCode(c)).join("") };
    });
    expect(png).toEqual({ filename: "shop.png", signature: "PNG" });
  });

  test("a node's ↗ goes to the extension to open, as a file: one goes to navigate", async ({ webview, page }) => {
    await webview.open();
    const linked = {
      ...ARCHITECTURE,
      nodes: ARCHITECTURE.nodes.map((n) =>
        n.id === "api" ? { ...n, url: "https://example.com/orders-api" } : n.id === "db" ? { ...n, url: "file:Schema" } : n,
      ),
    };
    await webview.init(json(linked));
    await expect(webview.nodeTitled("Orders API")).toBeVisible();
    // The page itself opens nothing: no tab, no navigation away from the studio.
    const popups: string[] = [];
    page.on("popup", (p) => popups.push(p.url()));
    await page.getByRole("link", { name: "Open https://example.com/orders-api" }).click();
    await expect.poll(() => webview.posted("open")).toEqual([{ type: "open", url: "https://example.com/orders-api" }]);
    // As in the browser, following it leaves the card it sits on unselected.
    await expect(page.locator(".react-flow__node.selected")).toHaveCount(0);
    await page.getByRole("button", { name: "Open linked file Schema" }).click();
    await expect.poll(() => webview.posted("navigate")).toEqual([{ type: "navigate", ref: "Schema" }]);
    expect(popups).toEqual([]);
    expect(page.url()).toMatch(/\/index\.html$/);
  });

  for (const bodyClass of ["vscode-light", "vscode-dark"]) {
    test(`cards keep their fills and icons (${bodyClass})`, async ({ webview, page }) => {
      // The studio's light-dark() colours are compiled to read a literal
      // color-scheme, which its root declares (this page declares none):
      // without one they're invalid, and paint nothing.
      await webview.open({ bodyClass });
      await webview.init(json(ARCHITECTURE));
      const card = page.locator('.react-flow__node[data-id="web"] .as-node');
      await expect(card).toBeVisible();
      const paint = await card.evaluate((node) => ({
        fill: getComputedStyle(node).backgroundColor,
        stroke: getComputedStyle(node.querySelector(".as-node__iconbox svg")!).stroke,
      }));
      expect(paint.fill).not.toBe("rgba(0, 0, 0, 0)");
      expect(paint.stroke).not.toBe("none");
    });
  }

  test("light or dark follows VS Code's theme, unless the setting pins one", async ({ webview, page }) => {
    await webview.open({ bodyClass: "vscode-light" });
    await webview.init(json(ARCHITECTURE));
    const shell = page.locator(".bd-vscode");
    await expect(shell).toHaveAttribute("data-theme", "light");
    await page.evaluate(() => document.body.classList.replace("vscode-light", "vscode-dark"));
    await expect(shell).toHaveAttribute("data-theme", "dark");
    await webview.send({ type: "view", view: { ...VIEW_DEFAULTS, theme: "light" } });
    await expect(shell).toHaveAttribute("data-theme", "light");
  });

  test("wears VS Code's own colours while it follows them, and keeps a picture plain", async ({ webview, page }) => {
    await webview.open({ bodyClass: "vscode-light" });
    await webview.init(json(ARCHITECTURE));
    const wear = (colours: Record<string, string>, bodyClass: string) =>
      page.evaluate(([vars, name]) => {
        document.documentElement.setAttribute("style", Object.entries(vars).map(([k, v]) => `--vscode-${k}: ${v}`).join("; "));
        document.body.className = name;
      }, [colours, bodyClass] as const);
    const token = (name: string) => webview.root.evaluate((el, n) => getComputedStyle(el).getPropertyValue(n).trim(), name);
    await wear({ "editor-background": "#fdf6e3", "editorWidget-background": "#eee8d5", "editor-foreground": "#354044", "button-background": "#605831" }, "vscode-light");
    await expect.poll(() => token("--as-bg")).toBe("#fdf6e3");
    expect(await token("--as-surface")).toBe("#eee8d5");
    await expect(page.locator(".as-toolbar").first()).toHaveCSS("background-color", "rgb(238, 232, 213)");
    // Another theme, while the diagram is open.
    await wear({ "editor-background": "#272822", "editorWidget-background": "#1e1f1c", "editor-foreground": "#f8f8f2" }, "vscode-dark");
    await expect.poll(() => token("--as-bg")).toBe("#272822");
    expect(await token("--as-text")).toBe("#f8f8f2");
    await expect(page.locator(".bd-vscode")).toHaveAttribute("data-theme", "dark");
    // Pinned, it is the editor's own light.
    await webview.send({ type: "view", view: { ...VIEW_DEFAULTS, theme: "light" } });
    await expect.poll(() => token("--as-surface")).toBe("#ffffff");
    // An accent of the reader's own goes over the theme's.
    await webview.send({ type: "view", view: { ...VIEW_DEFAULTS, accent: "#ff5500" } });
    await expect.poll(() => token("--as-accent")).toBe("#ff5500");
    expect(await token("--as-bg")).toBe("#272822");
  });

  test("the Settings menu switches light and dark, here at once and in VS Code's settings", async ({ webview, page }) => {
    await webview.open({ bodyClass: "vscode-light" });
    await webview.init(json(ARCHITECTURE));
    const shell = page.locator(".bd-vscode");
    const menu = await webview.settings();
    await expect(menu.getByText("Follow VS Code (light)")).toBeVisible();
    await menu.getByRole("radio", { name: "Dark" }).check();
    await expect(shell).toHaveAttribute("data-theme", "dark");
    expect(await webview.posted("setView")).toEqual([{ type: "setView", view: { theme: "dark" } }]);
  });

  test("the view switches reach the studio: technical, and the minimap", async ({ webview, page }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await expect(webview.root).toHaveClass(/as-root--marketing/);
    const menu = await webview.settings();
    await menu.getByRole("checkbox", { name: "Marketing" }).uncheck();
    await expect(webview.root).not.toHaveClass(/as-root--marketing/);
    await menu.getByRole("checkbox", { name: "Minimap" }).check();
    await expect(page.locator(".react-flow__minimap")).toBeVisible();
    expect(await webview.posted("setView")).toEqual([
      { type: "setView", view: { presentation: "technical" } },
      { type: "setView", view: { minimap: true } },
    ]);
    // A change in VS Code's Settings UI arrives the same way.
    await webview.send({ type: "view", view: { ...VIEW_DEFAULTS, presentation: "technical", minimap: false } });
    await expect(page.locator(".react-flow__minimap")).toHaveCount(0);
  });

  test("Hotspots opens in the panel, and a number typed into it reaches VS Code as one edit", async ({ webview, page }, testInfo) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await expect(webview.nodeTitled("Storefront")).toBeVisible();
    await webview.root.getByRole("button", { name: "Hotspots", exact: true }).click();
    const view = page.getByRole("region", { name: "Hotspots" });
    await expect(view.getByRole("status")).toBeVisible();
    expect(await webview.posted("edit")).toEqual([]);

    await view.getByRole("button", { name: "New number" }).click();
    await page.keyboard.type("Incidents");
    await page.keyboard.press("Enter");
    const before = (await webview.posted("edit")).length;
    await view.getByRole("textbox", { name: "Incidents of Storefront" }).fill("7");
    await view.getByRole("textbox", { name: "Incidents of Storefront" }).blur();
    type Doc = { nodes: Array<{ label: string; data?: Record<string, unknown> }> };
    await expect
      .poll(async () => ((await webview.posted("edit")).at(-1)?.doc as Doc | undefined)?.nodes.find((n) => n.label === "Storefront")?.data?.incidents)
      .toBe(7);
    await page.waitForTimeout(500);
    expect((await webview.posted("edit")).length - before).toBe(1);
    await expect(view.getByRole("status")).toContainText("2 of 3 have no number yet");
    await page.screenshot({ path: testInfo.outputPath("hotspots.png") });
  });

  test("read-only from the menu holds for this editor and writes no setting", async ({ webview }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    const menu = await webview.settings();
    await menu.getByRole("checkbox", { name: "Read-only" }).check();
    await expect(webview.root.getByRole("button", { name: "Insert", exact: true })).toHaveCount(0);
    expect(await webview.posted("setView")).toEqual([]);
  });

  test("the AI panel is there when VS Code has a model, and its answers come back through the extension", async ({ webview }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await expect(webview.root.getByRole("button", { name: "AI", exact: true })).toHaveCount(0);
    await webview.send({ type: "ai", label: "Test Model" });
    await webview.root.getByRole("button", { name: "AI", exact: true }).click();
    await webview.root.getByRole("textbox", { name: "Message" }).fill("add a cache");
    await webview.root.getByRole("textbox", { name: "Message" }).press("Enter");
    await expect.poll(() => webview.posted("generate")).toHaveLength(1);
    const [asked] = await webview.posted("generate");
    expect((asked.request as { input: string }).input).toContain("add a cache");
    const answer = {
      ...ARCHITECTURE,
      nodes: [...ARCHITECTURE.nodes, { id: "cache", label: "Order cache", kind: "cache", x: 320, y: 200 }],
    };
    await webview.send({ type: "generated", id: asked.id, text: `Added a cache.\n${JSON.stringify(answer)}` });
    await expect(webview.nodeTitled("Order cache")).toBeVisible();
    await expect.poll(async () => JSON.stringify((await webview.posted("edit")).at(-1)?.doc ?? null)).toContain("Order cache");
  });

  test("the panel's picker chooses among VS Code's models and tells the extension", async ({ webview }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await webview.send({
      type: "ai",
      label: "Model One",
      model: "one",
      models: [
        { id: "one", label: "Model One", group: "copilot" },
        { id: "two", label: "Model Two", group: "copilot" },
      ],
    });
    await webview.root.getByRole("button", { name: "AI", exact: true }).click();
    const picker = webview.root.getByRole("combobox", { name: "Model" });
    await expect(picker).toHaveValue("one");
    await picker.selectOption("two");
    await expect.poll(() => webview.posted("setAiModel")).toEqual([{ type: "setAiModel", id: "two" }]);
    await expect(picker).toHaveValue("two");
    await webview.root.getByRole("textbox", { name: "Message" }).fill("add a cache");
    await webview.root.getByRole("textbox", { name: "Message" }).press("Enter");
    await expect.poll(() => webview.posted("generate")).toHaveLength(1);
    const [asked] = await webview.posted("generate");
    expect((asked.request as { model: string }).model).toBe("two");
  });

  test("Derive sequence asks the extension for a new file holding the sequence", async ({ webview }) => {
    await webview.open();
    await webview.init(json({ ...ARCHITECTURE, edges: ARCHITECTURE.edges.map((e, i) => ({ ...e, seq: i + 1 })) }));
    const menu = await webview.settings();
    await menu.getByRole("menuitem", { name: /Derive sequence/ }).click();
    const [created] = await webview.posted("create");
    expect(created.name).toBe("Shop — sequence");
    expect((created.doc as { messages: unknown[] }).messages).toHaveLength(2);
  });

  test("Copy schema on a sequence copies through VS Code's clipboard", async ({ webview }) => {
    await webview.open();
    await webview.init(json(SEQUENCE));
    const menu = await webview.settings();
    await menu.getByRole("menuitem", { name: /Copy schema/ }).click();
    const [copied] = await webview.posted("copy");
    expect(copied.text).toContain("participants");
  });

  test("an example replaces the diagram as one edit", async ({ webview }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    const menu = await webview.settings();
    await menu.getByRole("menuitem", { name: /Multi-cloud/ }).click();
    await expect.poll(async () => ((await webview.posted("edit")).at(-1)?.doc as { zones?: unknown[] } | undefined)?.zones?.length ?? 0).toBeGreaterThan(0);
  });

  test("the use-case examples are offered under their use, and replace the diagram as one edit", async ({ webview }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    const menu = await webview.settings();
    await expect(menu.getByText("Examples · Software factory")).toBeVisible();
    await menu.getByRole("menuitem", { name: /Agent pipeline: checkout feature/ }).click();
    await expect
      .poll(async () => ((await webview.posted("edit")).at(-1)?.doc as { nodes?: { id: string }[] } | undefined)?.nodes?.some((n) => n.id === "build-cost"))
      .toBe(true);
  });

  test("an approval is the person's, by the name VS Code knows them by; the history says so", async ({ webview }) => {
    await webview.open();
    const doc = {
      version: 1,
      nodes: [{ id: "client", label: "Regenerate API client", kind: "task", icon: "none", x: 0, y: 0, w: 240, h: 84, data: { agentValidated: true } }],
      edges: [],
      settings: { dataFields: [{ key: "humanValidated", label: "Approved", type: "approval", kinds: ["task"] }] },
    };
    await webview.init(json(doc), { user: "Ana Lima" });
    await webview.nodeTitled("Regenerate API client").click();
    await webview.root.getByRole("button", { name: /Approve/ }).click();
    await expect
      .poll(async () => {
        const last = (await webview.posted("edit")).at(-1)?.doc as
          | { nodes: { data?: { humanValidated?: { by?: string } } }[]; events?: { by?: string }[] }
          | undefined;
        return [last?.nodes[0]?.data?.humanValidated?.by, last?.events?.at(-1)?.by];
      })
      .toEqual(["Ana Lima", "person:Ana Lima"]);
  });

  test("a file VS Code can't write is shown, never edited", async ({ webview }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE), { readOnly: true });
    await expect(webview.nodeTitled("Storefront")).toBeVisible();
    await expect(webview.root.getByRole("button", { name: "Insert", exact: true })).toHaveCount(0);
  });
});

test.describe("arranging a large diagram", () => {
  const nodes = Array.from({ length: 48 }, (_, i) => ({ id: `n${i}`, label: `Part ${i}`, kind: "service", x: (i * 137) % 900, y: (i * 89) % 500 }));
  const edges = Array.from({ length: 60 }, (_, i) => ({ id: `e${i}`, source: `n${(i * 7) % 48}`, target: `n${(i * 11 + 5) % 48}` })).filter((e) => e.source !== e.target);
  const large = { version: 1, meta: { title: "Large" }, nodes, edges };
  const tidy = async (webview: Webview) => {
    await webview.root.locator(".as-toolbar").getByRole("button", { name: "Arrange", exact: true }).click();
    await webview.root.getByRole("menuitem", { name: /^Tidy/ }).click();
  };

  test("is done by a worker the page's policy lets start, and is one edit to the file", async ({ webview, page }, info) => {
    const started = page.waitForEvent("worker");
    await webview.open();
    await webview.init(json(large));
    await expect(webview.nodeTitled("Part 1")).toBeVisible();
    await tidy(webview);
    await expect(webview.page.getByText(`Arranging 48 boxes and ${edges.length} lines…`)).toBeVisible();
    expect((await started).url()).toMatch(/^blob:/);
    await info.attach("arranging", { body: await page.screenshot(), contentType: "image/png" });
    await expect.poll(async () => (await webview.posted("edit")).length, { timeout: 25_000 }).toBe(1);
    const [edit] = await webview.posted("edit");
    const placed = (edit!.doc as typeof large).nodes;
    expect(placed.map((n) => [n.x, n.y])).not.toEqual(nodes.map((n) => [n.x, n.y]));
  });
});

base("a page whose policy lets no worker start arranges a large diagram itself", async ({ page }) => {
  const webview = new Webview(page);
  await webview.open({ policy: (csp) => csp.replace(/worker-src blob:;?\s*/, "") });
  await webview.init(
    json({
      version: 1,
      nodes: Array.from({ length: 30 }, (_, i) => ({ id: `n${i}`, label: `Part ${i}`, kind: "service", x: (i * 137) % 900, y: (i * 89) % 500 })),
      edges: Array.from({ length: 29 }, (_, i) => ({ id: `e${i}`, source: `n${Math.floor(i / 3)}`, target: `n${i + 1}` })),
    }),
  );
  await expect(webview.nodeTitled("Part 1")).toBeVisible();
  await webview.root.locator(".as-toolbar").getByRole("button", { name: "Arrange", exact: true }).click();
  await webview.root.getByRole("menuitem", { name: /^Tidy/ }).click();
  await expect.poll(async () => (await webview.posted("edit")).length, { timeout: 25_000 }).toBe(1);
  expect(page.workers()).toHaveLength(0);
  expect(webview.errors.join()).toMatch(/worker/i);
});
