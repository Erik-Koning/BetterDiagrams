import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { createMcpServer, serveStdio, type McpTool } from "./mcp";

const echo: McpTool = {
  name: "echo",
  title: "Echo",
  description: "Says it back.",
  inputSchema: { type: "object", properties: { said: { type: "string" } } },
  annotations: { readOnlyHint: true },
  async run({ said }) {
    if (said === "no") throw new Error("It won't.");
    return [{ type: "text", text: String(said) }];
  },
};
const server = () => createMcpServer({ name: "test", title: "Test", version: "1.2.3", instructions: "Echo things.", tools: [echo] });
const META = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} };
const ask = (method: string, params: Record<string, unknown> = {}, id: unknown = 1) => server().handle({ jsonrpc: "2.0", id, method, params }) as Promise<any>;

describe("a client that opens with initialize", () => {
  it("is answered in its own version, or offered the newest of the old ones", async () => {
    const { result } = await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "c", version: "1" } });
    expect(result).toEqual({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "test", title: "Test", version: "1.2.3" }, instructions: "Echo things." });
    expect((await ask("initialize", { protocolVersion: "1999-01-01" })).result.protocolVersion).toBe("2025-11-25");
  });

  it("pings, lists the tools and calls one, with nothing a later version added", async () => {
    expect((await ask("ping")).result).toEqual({});
    const { result } = await ask("tools/list");
    expect(result).toEqual({ tools: [{ name: "echo", title: "Echo", description: "Says it back.", inputSchema: echo.inputSchema, annotations: { readOnlyHint: true } }] });
    expect((await ask("tools/call", { name: "echo", arguments: { said: "hi" } })).result).toEqual({ content: [{ type: "text", text: "hi" }], isError: false });
  });

  it("may send a batch, as versions to 2025-03-26 could", async () => {
    const answers = (await server().handle([
      { jsonrpc: "2.0", id: 1, method: "ping" },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
    ])) as any[];
    expect(answers.map((answer) => answer.id)).toEqual([1, 2]);
  });
});

describe("a client that says its version in each request", () => {
  it("discovers the server, and is told what it may keep", async () => {
    const { result } = await ask("server/discover", { _meta: META });
    expect(result).toMatchObject({ resultType: "complete", supportedVersions: ["2026-07-28"], capabilities: { tools: {} }, instructions: "Echo things.", cacheScope: "public" });
    expect(result.ttlMs).toBeGreaterThan(0);
    expect(result._meta["io.modelcontextprotocol/serverInfo"]).toMatchObject({ name: "test", version: "1.2.3" });
  });

  it("lists and calls with no handshake, each result saying it is complete", async () => {
    expect((await ask("tools/list", { _meta: META })).result).toMatchObject({ resultType: "complete", cacheScope: "public", tools: [{ name: "echo" }] });
    expect((await ask("tools/call", { _meta: META, name: "echo", arguments: { said: "hi" } })).result).toMatchObject({ resultType: "complete", content: [{ text: "hi" }], isError: false });
  });

  it("hears which versions there are when it asks for another, and what its request lacks", async () => {
    const wrong = await ask("tools/list", { _meta: { ...META, "io.modelcontextprotocol/protocolVersion": "1900-01-01" } });
    expect(wrong.error).toMatchObject({ code: -32022, data: { requested: "1900-01-01" } });
    expect(wrong.error.data.supported).toContain("2026-07-28");
    expect((await ask("tools/list", { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } })).error.code).toBe(-32602);
    // A probe with no version at all is how a client learns this isn't a modern request.
    expect((await ask("server/discover")).error.code).toBe(-32602);
    // ping went with the handshake.
    expect((await ask("ping", { _meta: META })).error.code).toBe(-32601);
  });
});

describe("what can't be answered", () => {
  it("is an error of the call when the tool fails, and of the protocol when there's no such tool or method", async () => {
    expect((await ask("tools/call", { name: "echo", arguments: { said: "no" } })).result).toEqual({ content: [{ type: "text", text: "It won't." }], isError: true });
    expect((await ask("tools/call", { name: "nope" })).error).toEqual({ code: -32602, message: "Unknown tool: nope" });
    expect((await ask("tools/call", { name: "echo", arguments: ["hi"] })).error.code).toBe(-32602);
    expect((await ask("resources/list")).error.code).toBe(-32601);
    expect(((await server().handle({ hello: 1 })) as any).error.code).toBe(-32600);
  });

  it("is let go when it is a notification", async () => {
    expect(await server().handle({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } })).toBeUndefined();
  });
});

describe("serveStdio", () => {
  const talk = async (chunks: Array<string | Buffer>) => {
    const input = new PassThrough();
    const output = new PassThrough();
    let said = "";
    output.setEncoding("utf8").on("data", (chunk) => (said += chunk));
    const served = serveStdio(server(), input, output);
    for (const chunk of chunks) input.write(chunk);
    input.end();
    await served;
    return said.split("\n").filter(Boolean).map((line) => JSON.parse(line));
  };
  const call = (said: string, id = 1) => `${JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "echo", arguments: { said } } })}\n`;

  it("answers all it was asked before it ends, one message a line", async () => {
    const answers = await talk([call("one", 1) + call("two\nlines", 2), "\r\n", call("three", 3)]);
    expect(answers.map((a) => [a.id, a.result.content[0].text])).toEqual([[1, "one"], [2, "two\nlines"], [3, "three"]]);
  });

  it("puts together a message cut anywhere, a character of several bytes included", async () => {
    const bytes = Buffer.from(call("naïve → ok"));
    const [answer] = await talk([...bytes].map((byte) => Buffer.from([byte])));
    expect(answer.result.content[0].text).toBe("naïve → ok");
  });

  it("doesn't take a line separator inside a string for the end of a line", async () => {
    const [answer] = await talk([call("a\u2028b")]);
    expect(answer.result.content[0].text).toBe("a\u2028b");
  });

  it("says so when a line isn't JSON, and goes on", async () => {
    const answers = await talk(["{oops\n", call("still here", 7)]);
    expect(answers.find((a) => a.id === null).error.code).toBe(-32700);
    expect(answers.find((a) => a.id === 7).result.isError).toBe(false);
  });
});
