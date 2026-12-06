/**
 * paths.ts — a file's path as a person pastes one: out of a terminal, quoted
 * or with its spaces escaped; an agent's answer; Finder's Copy as Pathname; a
 * file: URI; `~` for home; or a path inside the workspace. Independent of
 * VS Code's API (extension.ts turns the answer into URIs), so the reading is
 * tested on its own.
 */
import { isAbsolute, join, win32 } from "node:path";

/**
 * Where a pasted path may point, the likeliest first: a URI as written,
 * paths on this machine, or paths to look for in each folder that is open.
 * null for nothing typed.
 */
export type PastedPath = { kind: "uri"; uri: string } | { kind: "absolute"; paths: string[] } | { kind: "relative"; paths: string[] } | null;

export interface PathContext {
  /** What `~` stands for. */
  home: string;
  /** Windows, where a backslash separates folders and never escapes a space. Default: this machine's. */
  windows?: boolean;
}

/** `a\ b\(1\).json` → `a b(1).json`: what a shell would have made of it. */
const unescaped = (path: string) => path.replace(/\\(.)/g, "$1");

export function readPastedPath(text: string, { home, windows = process.platform === "win32" }: PathContext): PastedPath {
  let path = text.trim();
  // One pair of quotes, as a shell needs round a path with a space in it.
  const quoted = /^(["'`])(.*)\1$/.exec(path);
  if (quoted) path = quoted[2]!.trim();
  if (!path) return null;
  if (/^[a-z][a-z0-9+.-]+:\/\//i.test(path)) return { kind: "uri", uri: path };
  // The path as written first: a file's name may hold a backslash of its own.
  const both = (written: string) => (!quoted && !windows && /\\./.test(written) ? [written, unescaped(written)] : [written]);
  if (path === "~" || /^~[\\/]/.test(path)) return { kind: "absolute", paths: both(join(home, path.slice(1))) };
  if (isAbsolute(path) || win32.isAbsolute(path)) return { kind: "absolute", paths: both(path) };
  return { kind: "relative", paths: both(path) };
}
