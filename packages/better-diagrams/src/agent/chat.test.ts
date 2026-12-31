import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CHAT_PAGE_URI, PAGE_TOOLS, SHOWN_KEY, type ShownDiagram } from "../chat/shown";
import { DOCUMENTS } from "./host.fixture";
import type { McpAnswer } from "./mcp";
import { folderServer } from "./serve";
import { folderTools } from "./tools";
import { chatTools, type ChatOptions } from "./chat";

let base: string;
let root: string;
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "bd-chat-")));
  root = join(base, "docs");
  mkdirSync(root);
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const box = (id: string, more: Record<string, unknown> = {}) => ({ id, label: id.toUpperCase(), kind: "service", ...more });
const SHOP = {
  version: 1,
  meta: { title: "Shop" },
  nodes: [box("web"), box("core", { kind: "group" }), box("api", { parentId: "core" }), box("store", { kind: "database", parentId: "core" })],
  edges: [{ id: "a", source: "web", target: "api" }],
};
const put = (name: string, doc: unknown) => writeFileSync(join(root, name), typeof doc === "string" ? doc : JSON.stringify(doc));

/** The tools as a client with pages has them, and what they asked the machine for. */
function session(chat: Partial<ChatOptions> = {}) {
  const asked: string[] = [];
  const tools = folderTools({
    root,
    home: join(base, "home"),
    documents: DOCUMENTS,
    chat: {
      page: async () => "",
      edit: async (path) => (asked.push(`edit ${path}`), "http://127.0.0.1:5199/?open=x"),
      browse: async (url) => (asked.push(`browse ${url}`), true),
      ...chat,
    },
  });
  const call = async (name: string, args: Record<string, unknown>) => (await tools.find((tool) => tool.name === name)!.run(args)) as McpAnswer;
  return { tools, call, asked };
}
const text = (answer: McpAnswer) => answer.content.map((part) => (part.type === "text" ? part.text : "")).join("");
const shown = (answer: McpAnswer) => answer._meta?.[SHOWN_KEY] as ShownDiagram;

describe("showing a diagram in the chat", () => {
  it("hands the page the document, placed, and tells the model only that it is there", async () => {
    put("shop.json", SHOP);
    const answer = await session().call("show_better_diagram", { file: "shop.json" });
    expect(text(answer)).toMatch(/^The person now has "Shop" \(shop\.json, 4 boxes and 1 line\) in front of them/);
    expect(text(answer)).not.toContain('"nodes"');
    const { file, revision, diagram, level } = shown(answer);
    expect({ file, level }).toEqual({ file: "shop.json", level: undefined });
    expect(revision).toMatch(/^[0-9a-f]{16}$/);
    // Nothing in the file has a position: the page can't be left to find one.
    expect((diagram as typeof SHOP).nodes.every((n) => typeof (n as { x?: unknown }).x === "number")).toBe(true);
    expect(JSON.parse(readFileSync(join(root, "shop.json"), "utf8"))).toEqual(SHOP);
  });

  it("opens on the inside of a box or a group, and says which there are for another", async () => {
    put("shop.json", SHOP);
    const { call } = session();
    expect(shown(await call("show_better_diagram", { file: "shop.json", level: "core" })).level).toBe("core");
    await expect(call("show_better_diagram", { file: "shop.json", level: "nope" })).rejects.toThrow("The ones with an inside to draw: core.");
  });

  it("shows a sequence diagram, which has no levels", async () => {
    put("seq.json", { version: 1, meta: { title: "Order" }, participants: [{ id: "a", label: "A", kind: "actor" }, { id: "b", label: "B", kind: "service" }], messages: [{ id: "m", from: "a", to: "b", label: "asks" }] });
    const { call } = session();
    expect(text(await call("show_better_diagram", { file: "seq.json" }))).toContain("a sequence diagram of 2 participants and 1 message");
    await expect(call("show_better_diagram", { file: "seq.json", level: "a" })).rejects.toThrow("it has no levels");
  });

  it("leaves out a document that is more than a client takes, and says what the person sees", async () => {
    put("big.json", { ...SHOP, nodes: SHOP.nodes.map((n) => ({ ...n, description: "long ".repeat(60_000) })) });
    const answer = await session().call("show_better_diagram", { file: "big.json" });
    expect(shown(answer).diagram).toBeUndefined();
    expect(text(answer)).toContain("too large to show here");
  });

  it("says what is wrong with a file that isn't a diagram, or isn't in the folder", async () => {
    put("bad.json", "{");
    const { call } = session();
    await expect(call("show_better_diagram", { file: "bad.json" })).rejects.toThrow("isn't valid JSON");
    await expect(call("show_better_diagram", { file: "../x.json" })).rejects.toThrow();
  });
});

describe("what the page asks for itself", () => {
  it("is the file as it is now, or only that it is the same", async () => {
    put("shop.json", SHOP);
    const { call } = session();
    const { revision } = shown(await call("show_better_diagram", { file: "shop.json" }));
    expect((await call(PAGE_TOOLS.latest, { file: "shop.json", revision })).structuredContent).toEqual({ file: "shop.json", revision, same: true });
    put("shop.json", { ...SHOP, meta: { title: "Shop, again" } });
    const now = (await call(PAGE_TOOLS.latest, { file: "shop.json", revision })).structuredContent as unknown as ShownDiagram;
    expect(now.revision).not.toBe(revision);
    expect((now.diagram as typeof SHOP).meta.title).toBe("Shop, again");
  });

  it("is the editor's address, opened on this machine only when it asks for that", async () => {
    put("shop.json", SHOP);
    const { call, asked } = session();
    expect((await call(PAGE_TOOLS.edit, { file: "shop.json", app: "Claude" })).structuredContent).toEqual({ url: "http://127.0.0.1:5199/?open=x", opened: false });
    expect(asked).toEqual([`edit ${join(root, "shop.json")}`]);
    expect((await call(PAGE_TOOLS.edit, { file: "shop.json", here: true })).structuredContent).toMatchObject({ opened: true });
    expect(asked.at(-1)).toBe("browse http://127.0.0.1:5199/?open=x");
  });

  it("is a tab beside the chat where the chat's own program has the extension", async () => {
    put("shop.json", SHOP);
    const tab = (app: string, path: string) => (app === "Visual Studio Code" ? `vscode://x?path=${path}` : undefined);
    const { call, asked } = session({ tab });
    expect((await call(PAGE_TOOLS.edit, { file: "shop.json", app: "Visual Studio Code" })).structuredContent).toMatchObject({ opened: true, url: `vscode://x?path=${join(root, "shop.json")}` });
    expect(asked.some((a) => a.startsWith("edit"))).toBe(false);
    // The link wasn't taken: the browser, then.
    const refused = session({ tab, browse: async () => false });
    expect((await refused.call(PAGE_TOOLS.edit, { file: "shop.json", app: "Visual Studio Code" })).structuredContent).toMatchObject({ opened: false, url: "http://127.0.0.1:5199/?open=x" });
  });

  it("can't reach past the folder", async () => {
    const { call, asked } = session();
    await expect(call(PAGE_TOOLS.latest, { file: "/etc/hosts" })).rejects.toThrow();
    await expect(call(PAGE_TOOLS.edit, { file: "../../x.json", here: true })).rejects.toThrow();
    expect(asked).toEqual([]);
  });
});

describe("the server of a folder", () => {
  const app = (...files: string[]) => {
    const dir = join(base, "app");
    mkdirSync(dir);
    for (const file of files) writeFileSync(join(dir, file), `<!DOCTYPE html><title>${file}</title>`);
    return folderServer({ root, home: join(base, "home"), documents: DOCUMENTS, version: "1.0.0", appDir: dir, browse: async () => false });
  };
  const PAGES = { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } } };
  const rpc = async (server: ReturnType<typeof folderServer>, method: string, params: unknown = {}) => ((await server.handle({ jsonrpc: "2.0", id: 1, method, params })) as { result: any }).result;

  it("has the page it was built with", async () => {
    const server = app("chat.html");
    expect((await rpc(server, "initialize", { protocolVersion: "2025-06-18", capabilities: PAGES })).instructions).toContain("show_better_diagram");
    const { tools } = await rpc(server, "tools/list");
    const uris = new Set(tools.map((tool: any) => tool._meta?.ui?.resourceUri).filter(Boolean));
    expect([...uris]).toEqual([CHAT_PAGE_URI]);
    expect((await rpc(server, "resources/read", { uri: CHAT_PAGE_URI })).contents[0].text).toContain("chat.html");
  });

  it("is one of tools alone where there is none", async () => {
    const server = app();
    expect((await rpc(server, "initialize", { protocolVersion: "2025-06-18", capabilities: PAGES })).instructions).not.toContain("show_better_diagram");
    expect((await rpc(server, "tools/list")).tools.some((tool: any) => tool.name === "show_better_diagram")).toBe(false);
  });

  it("lists the page's own tools as the page's own", () => {
    const host = { ...DOCUMENTS, says: { confirm: "", undo: false } } as unknown as Parameters<typeof chatTools>[1];
    const tools = chatTools({ locate: () => ({ path: "", name: "" }), read: () => "" }, host, { page: async () => "", edit: async () => "", browse: async () => false });
    expect(tools.map((tool) => [tool.name, tool.ui?.visibility])).toEqual([["show_better_diagram", undefined], [PAGE_TOOLS.latest, ["app"]], [PAGE_TOOLS.edit, ["app"]]]);
  });
});
