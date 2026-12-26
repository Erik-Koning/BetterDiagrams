/**
 * http.ts — the diagram route mounted on a server: node:http (and anything
 * built on it — Express, Connect, Vite's dev server) or the Fetch API
 * (Next.js route handlers, Hono, Bun, Deno).
 *
 *   GET  /api/ai       → which model answers, for the AI panel to say so
 *   POST /api/diagram  → a GenerateRequest in (as application/json; anything
 *                        else is 415), the model's reply out
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { createDiagramRoute, processEnv, RouteError, type AiRouteResult, type DiagramRoute } from "./ai-route";

/** Far larger than any diagram prompt; anything bigger is refused unread. */
const BODY_LIMIT = 2_000_000;

/**
 * Who may use the route, asked before the body is read: only `true` lets the
 * request through, and anything else is answered 401. Throw a `RouteError` to
 * answer otherwise — `new RouteError(429, "Try again in a minute.")` for
 * someone over their limit. Any other failure refuses the request too.
 *
 * Go by the headers and cookies; the body is the route's to read.
 */
export type Authorize<R> = (request: R) => boolean | Promise<boolean>;

export interface ServeOptions {
  /**
   * Who may use the route. Without one it answers anyone who can reach it, on
   * the key this server holds, and says so in the log in production. `false`
   * says something in front of it already checks.
   */
  authorize?: Authorize<IncomingMessage> | false;
  /** Where the status answers. Default `/api/ai`. */
  statusPath?: string;
  /** Where generation answers. Default `/api/diagram`. */
  generatePath?: string;
  /** The largest request body read, in bytes. Default 2 MB. */
  bodyLimit?: number;
}

export interface FetchHandlerOptions extends Pick<ServeOptions, "bodyLimit"> {
  /** Who may use the route, as in `ServeOptions`. */
  authorize?: Authorize<Request> | false;
}

/** The answer to a request `authorize` turns away, or null for one it lets through. */
async function refusalOf<R>(authorize: Authorize<R>, request: R): Promise<AiRouteResult | null> {
  try {
    // Exactly true: a check that hands back a "sign in" Response, or a promise of nothing, has not said yes.
    if ((await authorize(request)) === true) return null;
    return { status: 401, payload: { error: "Sign in to use AI." } };
  } catch (err) {
    if (err instanceof RouteError) return { status: err.status, payload: { error: err.message } };
    console.error("[ai] authorize failed, so the request was refused:", err);
    return { status: 500, payload: { error: "Couldn't check who is asking." } };
  }
}

/**
 * Says once, for each route, that nobody is checking who calls it. When it
 * first answers rather than when it is made: a build imports the module too.
 */
const warned = new WeakSet<DiagramRoute>();
function warnIfOpen(route: DiagramRoute, authorize: unknown): void {
  if (authorize || authorize === false || warned.has(route) || processEnv().NODE_ENV !== "production") return;
  warned.add(route);
  console.warn(
    "[ai] The AI route answers anyone who can reach it, on this server's key. Pass `authorize` to check who is asking, " +
      "or `authorize: false` if something in front of it already does.",
  );
}

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooBig = false;
    req.on("data", (chunk: Buffer) => {
      // Past the limit the rest is read and dropped, never kept. Destroying
      // the request instead would close the socket under the 413, and the
      // client would see a reset connection rather than the answer.
      if (tooBig) return;
      size += chunk.length;
      if (size > limit) {
        tooBig = true;
        chunks.length = 0;
        reject(new RouteError(413, "Request body too large."));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!tooBig) resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", reject);
  });
}

/**
 * A Fetch request's body as text, or null once it passes `limit` bytes. Read
 * a chunk at a time, so a body that never says its length (or lies about it)
 * is cut off at the limit rather than held in memory whole.
 */
async function readLimited(request: Request, limit: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(payload));
}

/**
 * Is the body declared as JSON? Required of every generate request, not
 * just tolerated: a page on any site can POST `text/plain` (or a form, or no
 * type at all) to this route with no CORS preflight, and a body that parsed
 * anyway would run a model call on the prompt it chose, with the key this
 * server holds. `application/json` forces the preflight, which the route
 * never answers for another origin — and the editor's own client
 * (`createProxyGenerator`) sends it.
 */
const isJsonType = (type: string | null | undefined): boolean => /^application\/json\s*(;|$)/i.test(type ?? "");

const NOT_JSON = "Send the GenerateRequest as application/json.";

/**
 * Serve one node:http request if it is for the route; resolves false when it
 * is not, so the caller can pass it on (`next()` in a middleware). A browser
 * that goes away mid-request — the panel's Stop, a closed tab — aborts the
 * model call with it.
 */
export async function serveAiRequest(
  route: DiagramRoute,
  req: IncomingMessage,
  res: ServerResponse,
  { statusPath = "/api/ai", generatePath = "/api/diagram", bodyLimit = BODY_LIMIT, authorize }: ServeOptions = {},
): Promise<boolean> {
  const path = (req.url ?? "").split("?")[0];
  if (path === statusPath) {
    if (req.method !== "GET") {
      sendJson(res, 405, { error: "GET only." });
      return true;
    }
    const refused = authorize ? await refusalOf(authorize, req) : null;
    if (refused) sendJson(res, refused.status, refused.payload);
    else sendJson(res, 200, route.status());
    return true;
  }
  if (path !== generatePath) return false;
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "POST a GenerateRequest." });
    return true;
  }
  // Refused unread; node:http drains what is left of the body.
  if (!isJsonType(req.headers["content-type"])) {
    sendJson(res, 415, { error: NOT_JSON });
    return true;
  }
  // Listening from here on: a browser that leaves while `authorize` looks it up must not cost a model call.
  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });
  const refused = authorize ? await refusalOf(authorize, req) : null;
  if (controller.signal.aborted) return true;
  if (refused) {
    sendJson(res, refused.status, refused.payload);
    return true;
  }
  warnIfOpen(route, authorize);
  let body: unknown;
  try {
    body = JSON.parse(await readBody(req, bodyLimit));
  } catch (err) {
    sendJson(res, err instanceof RouteError ? err.status : 400, {
      error: err instanceof RouteError ? err.message : "The body is not JSON.",
    });
    return true;
  }
  const { status, payload } = await route.handle(body, controller.signal);
  if (!res.writableEnded && !controller.signal.aborted) sendJson(res, status, payload);
  return true;
}

/**
 * The route as a Fetch API handler: GET answers the status, POST generates.
 * Mount it on the one path the editor's generator posts to —
 *
 *   // app/api/diagram/route.ts (Next.js)
 *   import { createDiagramRoute, createFetchHandler } from "@mosphere/better-diagrams/server";
 *   const handler = createFetchHandler(createDiagramRoute(), { authorize: isSignedIn });
 *   export { handler as GET, handler as POST };
 *
 * The request's own signal aborts the model call when the browser goes away.
 */
export function createFetchHandler(
  route: DiagramRoute = createDiagramRoute(),
  { bodyLimit = BODY_LIMIT, authorize }: FetchHandlerOptions = {},
): (request: Request) => Promise<Response> {
  const json = (payload: unknown, status = 200) =>
    new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json" } });
  return async (request) => {
    const refuse = async () => {
      const refused = authorize ? await refusalOf(authorize, request) : null;
      return refused && json(refused.payload, refused.status);
    };
    if (request.method === "GET") return (await refuse()) ?? json(route.status());
    if (request.method !== "POST") return json({ error: "POST a GenerateRequest." }, 405);
    if (!isJsonType(request.headers.get("content-type"))) return json({ error: NOT_JSON }, 415);
    const refusal = await refuse();
    if (refusal) return refusal;
    warnIfOpen(route, authorize);
    const tooLarge = () => json({ error: "Request body too large." }, 413);
    if (Number(request.headers.get("content-length") ?? 0) > bodyLimit) return tooLarge();
    let text: string | null;
    try {
      text = await readLimited(request, bodyLimit);
    } catch {
      return json({ error: "The body could not be read." }, 400);
    }
    if (text === null) return tooLarge();
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return json({ error: "The body is not JSON." }, 400);
    }
    const { status, payload } = await route.handle(body, request.signal);
    return json(payload, status);
  };
}
