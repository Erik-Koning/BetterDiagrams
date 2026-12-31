/**
 * bridge.ts — a page in a chat, talking to the client that shows it: JSON-RPC
 * over `postMessage` (MCP Apps, specification 2026-01-26). Written out, as
 * agent/mcp.ts is: what a page of tools needs of it is this file.
 */

type Json = Record<string, unknown>;

export interface Bridge {
  /** Ask the client; rejects with its error, or when it hasn't answered within `ms`. */
  request(method: string, params?: Json, ms?: number): Promise<Json>;
  notify(method: string, params?: Json): void;
  /** Hear a notification, or answer a request with what `handler` returns. */
  on(method: string, handler: (params: Json) => unknown): void;
  /** Listen again, after `document.open()` took the listeners away. */
  listen(): void;
}

const METHOD_NOT_FOUND = -32601;
/** A client may ask the person first. */
const PATIENCE_MS = 60_000;

const isObject = (value: unknown): value is Json => !!value && typeof value === "object" && !Array.isArray(value);

export function createBridge(win: Window): Bridge {
  const waiting = new Map<number, { done(result: Json): void; failed(error: Error): void }>();
  const handlers = new Map<string, (params: Json) => unknown>();
  let last = 0;
  // Any origin: the page isn't told whose frame it is in, and says nothing the client hasn't given it.
  const send = (message: Json) => win.parent.postMessage({ jsonrpc: "2.0", ...message }, "*");

  const hear = (event: MessageEvent) => {
    // Only the frame around this one is the client; what a picture's link opened isn't.
    if (event.source !== win.parent || !isObject(event.data) || event.data.jsonrpc !== "2.0") return;
    const { id, method, params, result, error } = event.data;
    if (typeof method !== "string") {
      const asked = waiting.get(id as number);
      if (!asked) return;
      waiting.delete(id as number);
      if (isObject(error)) asked.failed(new Error(String(error.message ?? "The client refused")));
      else asked.done(isObject(result) ? result : {});
      return;
    }
    const handler = handlers.get(method);
    const answer = handler?.(isObject(params) ? params : {});
    if (id === undefined) return;
    if (handler) send({ id, result: isObject(answer) ? answer : {} });
    else send({ id, error: { code: METHOD_NOT_FOUND, message: `Method not found: ${method}` } });
  };

  return {
    request(method, params = {}, ms = PATIENCE_MS) {
      const id = ++last;
      return new Promise((done, failed) => {
        const late = setTimeout(() => {
          waiting.delete(id);
          failed(new Error("No answer"));
        }, ms);
        const settle = <T,>(then: (value: T) => void) => (value: T) => {
          clearTimeout(late);
          then(value);
        };
        waiting.set(id, { done: settle(done), failed: settle(failed) });
        send({ id, method, params });
      });
    },
    notify: (method, params = {}) => send({ method, params }),
    on: (method, handler) => void handlers.set(method, handler),
    listen() {
      win.removeEventListener("message", hear);
      win.addEventListener("message", hear);
    },
  };
}
