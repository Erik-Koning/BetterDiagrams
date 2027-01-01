/**
 * mcp.ts — a Model Context Protocol server that offers tools, and to a client
 * that shows them, pages (MCP Apps, specification 2026-01-26), over stdio:
 * one JSON-RPC message a line.
 *
 * Written out rather than taken from the SDK, whose HTTP server, schemas and
 * auth would come along into every app that embeds the editor. What is left
 * for a server of tools is this file.
 *
 * It answers clients of both eras (specification 2026-07-28, Versioning). A
 * modern request says its protocol version in `_meta` and is answered on its
 * own; an older client opens with `initialize`, and is answered as the
 * version agreed there says.
 */
import type { Readable, Writable } from "node:stream";

export type McpContent = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

/** More than content: `_meta` and `structuredContent` are for a tool's page, and a client that shows pages keeps them from the model. */
export interface McpAnswer {
  content: McpContent[];
  structuredContent?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
}

export interface McpTool {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: readonly string[]; additionalProperties?: boolean };
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
  /**
   * The page its answers are shown in, and who may call it: a tool with this
   * is listed only for a client that shows pages. `"app"` alone is a tool of
   * the page's own, which the model never sees.
   */
  ui?: { resourceUri: string; visibility?: ReadonlyArray<"model" | "app"> };
  /** What it answers. Throwing answers the call with the error's message, for the model to act on. */
  run(args: Record<string, unknown>): Promise<McpContent[] | McpAnswer>;
}

/** A page a tool's answers are shown in: a whole HTML document that loads nothing. */
export interface McpPage {
  /** `ui://…`, as tools name it. */
  uri: string;
  name: string;
  title: string;
  description: string;
  /** What the page asks of the frame it is shown in (`_meta.ui`). */
  ui?: { prefersBorder?: boolean; permissions?: Record<string, Record<string, never>> };
  read(): Promise<string>;
}

export interface McpServerOptions {
  name: string;
  title: string;
  version: string;
  /** What a model should know before it calls anything. */
  instructions: string;
  tools: readonly McpTool[];
  /** Offered to a client that shows them, and no other hears of them. */
  pages?: readonly McpPage[];
  /** What a model whose client shows pages should know besides. */
  pageInstructions?: string;
}

/** The versions whose requests each stand alone. */
const MODERN = ["2026-07-28"];
/** The versions that open with `initialize`, the newest first. */
const LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

const META = "io.modelcontextprotocol/";
/** MCP Apps: the extension by which a client says that it shows pages, and of which type. */
const UI = `${META}ui`;
const PAGE_TYPE = "text/html;profile=mcp-app";
/** How long a client may keep the tool list: it doesn't change while the server runs. */
const TTL_MS = 3_600_000;

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
/** As versions with a handshake had it; since then it is INVALID_PARAMS. */
const NO_SUCH_RESOURCE = -32002;
const UNSUPPORTED_VERSION = -32022;

type Id = string | number | null;
type Json = Record<string, unknown>;

/** A request that can't be answered: a JSON-RPC error. (A tool that fails is an answer, not one of these.) */
class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: Json,
  ) {
    super(message);
  }
}

const isObject = (value: unknown): value is Json => !!value && typeof value === "object" && !Array.isArray(value);

export interface McpServer {
  /** The answer to one message as it was parsed; undefined for a notification, which has none. */
  handle(message: unknown): Promise<unknown>;
}

/** Whether a client's capabilities say that it shows pages like these. */
const showsPages = (capabilities: unknown): boolean => {
  const extensions = isObject(capabilities) ? capabilities.extensions : undefined;
  const ui = isObject(extensions) ? extensions[UI] : undefined;
  return isObject(ui) && Array.isArray(ui.mimeTypes) && ui.mimeTypes.includes(PAGE_TYPE);
};

export function createMcpServer({ name, title, version, instructions, tools, pages = [], pageInstructions }: McpServerOptions): McpServer {
  const serverInfo = { name, title, version };
  /** What the server has for a client, with pages or without. */
  const offer = (paged: boolean) => ({
    capabilities: paged ? { tools: {}, resources: {}, extensions: { [UI]: {} } } : { tools: {} },
    instructions: paged && pageInstructions ? `${instructions}\n\n${pageInstructions}` : instructions,
  });
  const listed = (paged: boolean) =>
    tools.flatMap(({ run: _run, ui, ...tool }) => (!ui ? [tool] : paged ? [{ ...tool, _meta: { ui } }] : []));
  /** A client that opens with `initialize` says it once, for all that follows. */
  let pagedClient = false;

  /** What a client with pages may ask besides; undefined for any other method. */
  const ofPages = async (method: string, params: Json, notFound: number): Promise<Json | undefined> => {
    const about = ({ read: _read, ui, ...page }: McpPage) => ({ ...page, mimeType: PAGE_TYPE, ...(ui ? { _meta: { ui } } : {}) });
    if (method === "resources/list") return { resources: pages.map(about) };
    if (method === "resources/templates/list") return { resourceTemplates: [] };
    if (method !== "resources/read") return undefined;
    const page = pages.find((p) => p.uri === params.uri);
    if (!page) throw new RpcError(notFound, `Unknown resource: ${String(params.uri)}`, { uri: params.uri });
    return { contents: [{ uri: page.uri, mimeType: PAGE_TYPE, text: await page.read(), ...(page.ui ? { _meta: { ui: page.ui } } : {}) }] };
  };

  const call = async (params: Json) => {
    const tool = tools.find((t) => t.name === params.name);
    if (!tool) throw new RpcError(INVALID_PARAMS, `Unknown tool: ${String(params.name)}`);
    if (params.arguments !== undefined && !isObject(params.arguments)) throw new RpcError(INVALID_PARAMS, "arguments is an object");
    try {
      const said = await tool.run(params.arguments ?? {});
      return { ...(Array.isArray(said) ? { content: said } : said), isError: false };
    } catch (error) {
      return { content: [{ type: "text", text: (error as Error)?.message ?? String(error) }], isError: true };
    }
  };

  /** A request that says its version in `_meta`. */
  const modern = async (method: string, params: Json, meta: Json): Promise<Json> => {
    const asked = meta[`${META}protocolVersion`];
    if (typeof asked !== "string") throw new RpcError(INVALID_PARAMS, `_meta wants ${META}protocolVersion`);
    if (!MODERN.includes(asked)) throw new RpcError(UNSUPPORTED_VERSION, "Unsupported protocol version", { supported: [...MODERN, ...LEGACY], requested: asked });
    if (!isObject(meta[`${META}clientCapabilities`])) throw new RpcError(INVALID_PARAMS, `_meta wants ${META}clientCapabilities`);
    const paged = showsPages(meta[`${META}clientCapabilities`]);
    // What a client with pages is told isn't what the next one is.
    const cached = { ttlMs: TTL_MS, cacheScope: paged ? "private" : "public" };
    const said = { [`${META}serverInfo`]: serverInfo };
    switch (method) {
      case "server/discover":
        return { resultType: "complete", supportedVersions: MODERN, ...offer(paged), ...cached, _meta: said };
      case "tools/list":
        return { resultType: "complete", tools: listed(paged), ...cached, _meta: said };
      case "tools/call": {
        const answer: Json = await call(params);
        return { resultType: "complete", ...answer, _meta: { ...(answer._meta as Json | undefined), ...said } };
      }
      default: {
        const answer = paged ? await ofPages(method, params, INVALID_PARAMS) : undefined;
        if (answer) return { resultType: "complete", ...answer, ...cached, _meta: said };
        throw new RpcError(METHOD_NOT_FOUND, `Method not found: ${method}`);
      }
    }
  };

  /** A request from a client that opened with `initialize`. */
  const legacy = async (method: string, params: Json): Promise<Json> => {
    switch (method) {
      case "initialize": {
        const asked = params.protocolVersion;
        pagedClient = showsPages(params.capabilities);
        return { protocolVersion: LEGACY.includes(asked as string) ? asked : LEGACY[0], ...offer(pagedClient), serverInfo };
      }
      case "ping":
        return {};
      case "tools/list":
        return { tools: listed(pagedClient) };
      case "tools/call":
        return call(params);
      case "server/discover":
        // Only a modern client asks, and it says its version.
        throw new RpcError(INVALID_PARAMS, `_meta wants ${META}protocolVersion`);
      default: {
        const answer = pagedClient ? await ofPages(method, params, NO_SUCH_RESOURCE) : undefined;
        if (answer) return answer;
        throw new RpcError(METHOD_NOT_FOUND, `Method not found: ${method}`);
      }
    }
  };

  const one = async (message: unknown): Promise<unknown> => {
    if (!isObject(message) || message.jsonrpc !== "2.0") return { jsonrpc: "2.0", id: null, error: { code: INVALID_REQUEST, message: "Not a JSON-RPC 2.0 message" } };
    // An answer to something this server never asked, or a notification: nothing to say.
    if (typeof message.method !== "string" || message.id === undefined) return undefined;
    const id = message.id as Id;
    try {
      const params = isObject(message.params) ? message.params : {};
      const meta = isObject(params._meta) ? params._meta : {};
      const result = await (`${META}protocolVersion` in meta ? modern(message.method, params, meta) : legacy(message.method, params));
      return { jsonrpc: "2.0", id, result };
    } catch (error) {
      const { code, message: said, data } = error instanceof RpcError ? error : new RpcError(-32603, (error as Error)?.message ?? String(error));
      return { jsonrpc: "2.0", id, error: { code, message: said, ...(data ? { data } : {}) } };
    }
  };

  return {
    async handle(message) {
      if (!Array.isArray(message)) return one(message);
      // A batch: 2025-03-26 and before had them.
      const answers = (await Promise.all(message.map(one))).filter((answer) => answer !== undefined);
      return answers.length ? answers : undefined;
    },
  };
}

/**
 * Serve `server` until `input` ends and what was asked by then is answered.
 * Lines are split here, not by readline, which also breaks one at a U+2028
 * that JSON leaves as it is inside a string.
 */
export function serveStdio(server: McpServer, input: Readable, output: Writable): Promise<void> {
  const answering = new Set<Promise<void>>();
  const answer = async (line: string) => {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch (error) {
      output.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: PARSE_ERROR, message: `Not JSON: ${(error as Error).message}` } })}\n`);
      return;
    }
    const said = await server.handle(message);
    if (said !== undefined) output.write(`${JSON.stringify(said)}\n`);
  };
  return new Promise((done) => {
    let held = "";
    input.setEncoding("utf8");
    input.on("data", (chunk: string) => {
      held += chunk;
      const lines = held.split("\n");
      held = lines.pop()!;
      for (const line of lines) {
        if (!line.trim()) continue;
        const job = answer(line).finally(() => answering.delete(job));
        answering.add(job);
      }
    });
    input.once("end", () => void Promise.all(answering).then(() => done()));
    // The client has gone without a word: nobody is left to answer.
    output.once("error", () => done());
  });
}
