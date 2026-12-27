/**
 * history.ts — how settled a diagram's arrangement is, from what has happened
 * to its file: what a person did to it, and whether git has it.
 */
import { execFile } from "node:child_process";
import { basename, dirname } from "node:path";

/**
 * What has happened to a diagram file: what decides how much of it an agent
 * may arrange (each host gathers it its own way).
 */
export interface DiagramHistory {
  /** When a person last changed it in the diagram editor, as far as this computer knows. */
  personEditedAt?: string;
  /** When it was last committed to git. */
  committedAt?: string;
  /** When the arrange tool last laid it out. */
  arrangedAt?: string;
}

/**
 * How settled a diagram's arrangement is. `new`: nobody has arranged it, so an
 * agent that made it may lay it all out. `arranged`: the arrange tool laid it
 * out and nobody has touched it since, so a change now is most likely a
 * follow-up. `established`: a person has edited or committed it, and the
 * arrangement is theirs.
 */
export type DiagramStanding = "new" | "arranged" | "established";

export function standingOf(history: DiagramHistory = {}): DiagramStanding {
  if (history.personEditedAt || history.committedAt) return "established";
  return history.arrangedAt ? "arranged" : "new";
}

/**
 * When the file at `path` was last committed to git: undefined when it never
 * was, it isn't in a repository, or git isn't there to ask.
 */
export async function committedAt(path: string, timeout = 5_000): Promise<string | undefined> {
  const git = (...args: string[]) =>
    new Promise<string | undefined>((resolve) => {
      execFile("git", args, { cwd: dirname(path), timeout }, (error, stdout) => resolve(error ? undefined : stdout.trim() || undefined));
    });
  // A file git doesn't track was never committed as it stands. Asked first, and
  // at once: git log looks through all of history before it finds nothing.
  if (!(await git("ls-files", "--", basename(path)))) return undefined;
  return git("log", "-1", "--format=%cI", "--", basename(path));
}

/** The day of an ISO time, for a sentence. */
export const day = (iso: string) => iso.slice(0, 10);
