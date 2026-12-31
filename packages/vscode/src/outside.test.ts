/**
 * When the person is asked before an agent's tool reads or writes: whenever the
 * path, once `..` is worked out, is in none of the workspace's folders.
 */
import { posix } from "node:path";
import { describe, expect, it, vi } from "vitest";

const { api, tools } = vi.hoisted(() => {
  const tools = new Map<string, any>();
  const anything: any = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => "" : anything), apply: () => anything, construct: () => ({}) });
  return { tools, api: { anything } as any };
});

vi.mock("vscode", () => {
  class Uri {
    constructor(readonly path: string) {}
    static file = (path: string) => new Uri(path);
    static parse = (uri: string) => new Uri(uri.replace(/^[a-z]+:\/\//, ""));
    static joinPath = (uri: Uri, ...parts: string[]) => new Uri(posix.join(uri.path, ...parts));
    with = ({ path }: { path: string }) => new Uri(path);
    toString = () => `file://${this.path}`;
  }
  const folders = [{ uri: new Uri("/work/shop"), name: "shop", index: 0 }];
  const missing = async () => {
    throw new Error("no such file");
  };
  const { anything } = api;
  const module: Record<string, unknown> = {
    Uri,
    MarkdownString: class {
      constructor(readonly value: string) {}
    },
    Disposable: { from: () => ({ dispose() {} }) },
    commands: { registerCommand: () => ({ dispose() {} }) },
    lm: { registerTool: (name: string, tool: unknown) => (tools.set(name, tool), { dispose() {} }) },
    workspace: {
      workspaceFolders: folders,
      textDocuments: [],
      fs: { stat: missing, readFile: missing },
      getWorkspaceFolder: (uri: Uri) => folders.find((folder) => uri.path.startsWith(`${folder.uri.path}/`)),
      asRelativePath: (path: string | Uri) => String((path as Uri).path ?? path).replace("/work/shop/", ""),
      getConfiguration: () => ({ get: () => undefined }),
    },
  };
  return new Proxy(module, { get: (all, key) => (key === "then" ? undefined : key in all ? all[key as string] : anything), has: () => true });
});

const { registerExchange } = await import("./exchange");
const { leavesWorkspace } = await import("./agent-tools");
registerExchange({} as never);

/** What the person is asked before a tool runs: the question's title, or nothing. */
const asked = async (tool: string, input: object): Promise<string | undefined> => (await tools.get(tool).prepareInvocation({ input })).confirmationMessages?.title;

describe("a path outside the workspace", () => {
  it("is one that climbs out, as well as one that says so from the root", () => {
    expect(["docs/a.json", "./a.json", "docs/../a.json", "/work/shop/a.json", undefined].map(leavesWorkspace)).toEqual([false, false, false, false, false]);
    expect(["../a.json", "docs/../../a.json", "/tmp/a.json", "/work/shop/../a.json", "file:///work/shop/../a.json"].map(leavesWorkspace)).toEqual([true, true, true, true, true]);
  });

  it("is asked about before it is written", async () => {
    const write = "Write a file outside the workspace?";
    expect(await asked("export_better_diagram", { file: "a.json", to: "../a.md" })).toBe(write);
    expect(await asked("export_better_diagram", { file: "a.json", to: "/tmp/a.md" })).toBe(write);
    expect(await asked("import_better_diagram", { file: "a.mmd", to: "../a.json" })).toBe(write);
    // Without `to` it is written beside the file it is read from.
    expect(await asked("import_better_diagram", { file: "/tmp/a.mmd" })).toBe(write);
  });

  it("is no more asked about than a hidden file inside it, which is a program's settings", async () => {
    for (const to of [".mcp.json", ".vscode/settings.json", "docs/../.claude/settings.json", "/work/shop/.mcp.json"]) {
      expect(await asked("import_better_diagram", { file: "a.mmd", to }), to).toBe("Write a hidden file?");
      expect(await asked("export_better_diagram", { file: "a.json", to }), to).toBe("Write a hidden file?");
    }
    expect(await asked("import_better_diagram", { file: "/tmp/a.mmd", to: ".mcp.json" })).toBe("Write a hidden file?");
    expect(await asked("import_better_diagram", { file: "a.mmd", to: "./docs/v1.2/a.json" })).toBeUndefined();
  });

  it("is asked about before it is read, and one inside isn't", async () => {
    expect(await asked("export_better_diagram", { file: "../a.json", as: "mermaid" })).toBe("Read a file outside the workspace?");
    expect(await asked("import_better_diagram", { file: "/tmp/a.mmd", to: "a.json" })).toBe("Read a file outside the workspace?");
    expect(await asked("import_better_diagram", { file: "a.mmd" })).toBeUndefined();
    expect(await asked("export_better_diagram", { file: "a.json", to: "docs/a.md" })).toBeUndefined();
  });
});
