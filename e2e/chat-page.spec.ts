/**
 * The page a diagram is shown in, in a chat (example/src/chat.js): inside a
 * client written to the MCP Apps specification (2026-01-26), with the sandbox
 * and the content security policy it gives a page that asks for nothing. The
 * server's side of it is unit-tested (src/agent/chat.test.ts).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const CSP = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' data:; connect-src 'none'";
const example = (name: string) => JSON.parse(readFileSync(join(__dirname, "../templates/examples", `${name}.json`), "utf8"));
const EVERYTHING = { openLinks: {}, serverTools: {}, downloadFile: {}, updateModelContext: { text: {} } };

let html: Promise<string>;
test.beforeAll(() => {
  html = import("../example/build-chat.mjs").then(({ chatPage }) => chatPage());
  return html;
});

interface Client {
  diagram: unknown;
  level?: string;
  can?: Record<string, unknown>;
  theme?: string;
  width?: number;
  /** What the server answers the page's own calls with, by tool. */
  answers?: Record<string, unknown>;
  /** Methods the client says no to. */
  refuses?: string[];
  /** The tool's answer, in place of the diagram's. */
  result?: unknown;
}

/** Open a chat with one diagram in it. What the page sends is kept on `window.sent`. */
async function openChat(page: Page, { diagram, level, can = EVERYTHING, theme = "light", width = 720, answers = {}, refuses = [], result }: Client) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  await page.route("**/chat-test/**", async (route) =>
    route.request().url().endsWith("/view")
      ? route.fulfill({ contentType: "text/html", headers: { "content-security-policy": CSP }, body: await html })
      : route.fulfill({ contentType: "text/html", body: `<!DOCTYPE html><body style="margin:20px"><iframe id="view" sandbox="allow-scripts" style="width:${width}px;height:60px;border:0"></iframe>` }),
  );
  await page.goto("/chat-test/chat");
  await page.evaluate(
    ({ can, theme, width, answers, refuses, result }) => {
      const w = window as any;
      const frame = document.getElementById("view") as HTMLIFrameElement;
      const context = { theme, displayMode: "inline", availableDisplayModes: ["inline", "fullscreen"], containerDimensions: { width, maxHeight: 2000 } };
      w.sent = [];
      w.answers = answers;
      w.say = (message: object) => frame.contentWindow!.postMessage({ jsonrpc: "2.0", ...message }, "*");
      window.addEventListener("message", ({ source, data }) => {
        if (source !== frame.contentWindow || !data?.method) return;
        const { id, method, params } = data;
        w.sent.push({ method, params });
        const answer = (of: object) => id !== undefined && w.say({ id, ...of });
        if (refuses.includes(method)) return answer({ error: { code: -32000, message: "Policy violation" } });
        if (method === "ui/initialize") return answer({ result: { protocolVersion: "2026-01-26", hostInfo: { name: "Test chat", version: "1" }, hostCapabilities: can, hostContext: context } });
        if (method === "ui/notifications/initialized") {
          w.say({ method: "ui/notifications/tool-input", params: { arguments: { file: "docs/a.json" } } });
          return w.say({ method: "ui/notifications/tool-result", params: result });
        }
        if (method === "ui/notifications/size-changed") frame.style.height = `${params.height}px`;
        if (method === "ui/request-display-mode") return answer({ result: { mode: params.mode } });
        if (method === "tools/call") return answer({ result: { content: [], structuredContent: w.answers[params.name] ?? {} } });
        answer({ result: {} });
      });
      frame.src = "/chat-test/view";
    },
    { can, theme, width, answers, refuses, result: result ?? { content: [{ type: "text", text: "Shown." }], _meta: { "better-diagrams/diagram": { file: "docs/a.json", revision: "1", diagram, level } } } } as any,
  );
  const view = page.frameLocator("#view");
  const sent = (method: string) => page.evaluate((m) => (window as any).sent.filter((x: any) => x.method === m).map((x: any) => x.params), method);
  return { view, sent, errors, picture: view.locator("#bd-stage svg:visible").first() };
}

test("draws the diagram in the frame it is given, and asks for the height that takes", async ({ page }) => {
  const { view, sent, errors, picture } = await openChat(page, { diagram: example("multi-cloud-deployment") });
  await expect(picture).toBeVisible();
  await expect(view.locator(".bd-title")).toHaveText("Multi-cloud deployment");
  // One row of tools, and none that a chat has no use for.
  await expect(view.locator("#bd-edit")).toBeVisible();
  await expect(view.locator(".bd-sub").first()).toBeHidden();
  const bar = await view.locator(".bd-bar").first().boundingBox();
  expect(bar!.height).toBeLessThan(48);
  const height = (await sent("ui/notifications/size-changed")).at(-1).height;
  expect(height).toBeGreaterThan(280);
  expect(height).toBeLessThanOrEqual(640);
  expect(errors).toEqual([]);
});

test("follows the chat between light and dark, on the level that is open", async ({ page }) => {
  const { view, picture } = await openChat(page, { diagram: example("inside-a-box"), theme: "dark" });
  await expect(picture).toBeVisible();
  const ground = () => view.locator("body").evaluate((body) => getComputedStyle(body).backgroundColor);
  const dark = await ground();
  await view.locator("#bd-stage a.bd-link[href^='#/']:visible").first().click();
  const crumbs = view.locator("#bd-crumbbar");
  await expect(crumbs).toContainText("›");
  const at = await crumbs.innerText();
  await page.evaluate(() => (window as any).say({ method: "ui/notifications/host-context-changed", params: { theme: "light" } }));
  await expect.poll(ground).not.toBe(dark);
  await expect.poll(() => crumbs.innerText()).toBe(at);
});

test("tells the agent which level is open and what is picked there", async ({ page }) => {
  const { view, sent, picture } = await openChat(page, { diagram: example("multi-cloud-deployment") });
  await expect(picture).toBeVisible();
  await view.locator("#bd-search").fill("worker");
  await view.locator("#bd-search").press("Enter");
  await expect.poll(async () => (await sent("ui/update-model-context")).at(-1)?.content[0].text).toMatch(/^The person is looking at docs\/a\.json\. Picked there: \w+\.$/);
});

test("passes links and files to the chat, and shows the way when it won't take them", async ({ page }) => {
  const link = { diagram: example("multi-cloud-deployment") };
  const taken = await openChat(page, link);
  await expect(taken.picture).toBeVisible();
  await taken.view.locator("a.bd-link[href^='https:']:visible").first().click();
  await expect.poll(() => taken.sent("ui/open-link")).toEqual([{ url: "https://github.com/example/api" }]);
  await page.unrouteAll();

  const model = await openChat(page, { diagram: example("bakery-data-model"), refuses: ["ui/open-link", "ui/download-file"] });
  await expect(model.picture).toBeVisible();
  await model.view.locator("#bd-menu").click();
  await model.view.locator("#bd-dictbtn").click();
  await expect(model.view.locator("#bd-chatnote")).toContainText("couldn't be saved from here");
  const [{ contents }] = await model.sent("ui/download-file");
  expect(contents[0].resource).toMatchObject({ uri: expect.stringMatching(/\.csv$/), mimeType: expect.stringContaining("text/csv") });
});

test("opens the editor, and shows what was changed there when the person comes back", async ({ page }) => {
  const diagram = example("multi-cloud-deployment");
  const changed = structuredClone(diagram);
  changed.nodes.find((node: { label: string }) => node.label === "Worker").label = "Night worker";
  const { view, sent, picture } = await openChat(page, {
    diagram,
    answers: { open_better_diagram_editor: { url: "http://127.0.0.1:5199/?open=x", opened: false }, better_diagram_for_page: { file: "docs/a.json", revision: "2", diagram: changed } },
  });
  await expect(picture).toBeVisible();
  await view.locator("#bd-edit").click();
  await expect.poll(() => sent("ui/open-link")).toEqual([{ url: "http://127.0.0.1:5199/?open=x" }]);
  expect((await sent("tools/call"))[0]).toEqual({ name: "open_better_diagram_editor", arguments: { file: "docs/a.json", app: "Test chat" } });
  await expect(async () => {
    await page.mouse.move(5, 5);
    await page.waitForTimeout(1300);
    await page.mouse.move(300, 300, { steps: 3 });
    await expect(view.locator("#bd-stage")).toContainText("Night worker", { timeout: 800 });
  }).toPass({ timeout: 15_000 });
  await expect(view.locator("#bd-chatnote")).toHaveCount(0);
});

test("says so when somebody else has changed the file, and waits to be asked", async ({ page }) => {
  const diagram = example("multi-cloud-deployment");
  const changed = structuredClone(diagram);
  changed.meta.title = "Two clouds";
  const { view, picture } = await openChat(page, { diagram, answers: { better_diagram_for_page: { file: "docs/a.json", revision: "2", diagram: changed } } });
  await expect(picture).toBeVisible();
  await expect(async () => {
    await page.mouse.move(5, 5);
    await page.waitForTimeout(1300);
    await page.mouse.move(300, 300, { steps: 3 });
    await expect(view.locator("#bd-chatnote")).toContainText("has changed since", { timeout: 800 });
  }).toPass({ timeout: 15_000 });
  await expect(view.locator(".bd-title")).toHaveText("Multi-cloud deployment");
  await view.locator("#bd-chatnote button").click();
  await expect(view.locator(".bd-title")).toHaveText("Two clouds");
});

test("gives the address when the editor can't be opened from the chat", async ({ page }) => {
  const { view, sent, picture } = await openChat(page, {
    diagram: example("order-flow"),
    refuses: ["ui/open-link"],
    answers: { open_better_diagram_editor: { url: "http://127.0.0.1:5199/?open=x", opened: false } },
  });
  await expect(picture).toBeVisible();
  await view.locator("#bd-edit").click();
  await expect(view.locator("#bd-chatnote")).toHaveText("The editor is at http://127.0.0.1:5199/?open=x");
  expect((await sent("tools/call")).at(-1).arguments).toEqual({ file: "docs/a.json", here: true });
});

test("has nothing to press that a client can't do, and fits a side panel", async ({ page }) => {
  const { view, errors, picture } = await openChat(page, { diagram: example("task-flow"), can: {}, width: 230 });
  await expect(picture).toBeVisible();
  await expect(view.locator("#bd-edit")).toHaveCount(0);
  await expect(view.locator("#bd-task-save")).toHaveCount(0);
  await expect(view.locator("#bd-hier")).toBeHidden();
  expect((await view.locator(".bd-bar").first().boundingBox())!.height).toBeLessThan(44);
  expect(errors).toEqual([]);
});

test("draws a sequence diagram, and says what is wrong when there is none to draw", async ({ page }) => {
  const seq = await openChat(page, { diagram: example("methods/uml-sequence") });
  await expect(seq.picture).toBeVisible();
  expect(seq.errors).toEqual([]);
  await page.unrouteAll();
  const bad = await openChat(page, { diagram: null, result: { isError: true, content: [{ type: "text", text: "a.json isn't valid JSON." }] } });
  await expect(bad.view.locator("#bd-wait")).toHaveText("a.json isn't valid JSON.");
  await page.unrouteAll();
  // A client that keeps what isn't for the model to itself: the page asks for the file.
  const kept = await openChat(page, { diagram: null, result: { content: [] }, answers: { better_diagram_for_page: { file: "docs/a.json", revision: "1", diagram: example("order-flow") } } });
  await expect(kept.picture).toBeVisible();
});

test("offers the editor once for a diagram too large to show, whatever the chat changes", async ({ page }) => {
  const { view } = await openChat(page, { diagram: undefined });
  const open = view.getByRole("button", { name: "Open it in the editor" });
  await expect(open).toHaveCount(1);
  for (const theme of ["dark", "light"]) await page.evaluate((theme) => (window as any).say({ method: "ui/notifications/host-context-changed", params: { theme } }), theme);
  await expect(view.locator("body")).toContainText("too large to show here");
  await page.waitForTimeout(300);
  await expect(open).toHaveCount(1);
});
