/**
 * history.ts — what has happened to a diagram file, for an agent deciding how
 * much of it to arrange.
 *
 * A file says nothing about who put its boxes where: its run history records
 * state, not placement. So this VS Code keeps its own note, per workspace, of
 * when a person last changed each diagram in the diagram editor and when the
 * arrange tool last laid it out; and git says when it was last committed. A
 * person's edit made on another machine shows up only once it's committed.
 *
 * Independent of VS Code's API (a Memento is all it needs), so it's tested on
 * its own.
 */
import { execFile } from "node:child_process";
import { basename, dirname } from "node:path";
import type { DiagramHistory } from "./agent";

/** The part of VS Code's Memento this needs. */
export interface Store {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): Thenable<void>;
}

interface Entry {
  /** When a person last changed it in the diagram editor. */
  person?: string;
  /** When the arrange tool last laid it out. */
  arranged?: string;
}

const KEY = "betterDiagrams.fileHistory";
/** Files remembered, the most recently touched kept. */
const LIMIT = 500;
/** A person's edits closer together than this are one: the note isn't rewritten on every keystroke. */
const SAME_EDIT_MS = 60_000;

/** Whether the file `uri` is `at`, or inside the folder `at`. */
const within = (uri: string, at: string) => uri === at || uri.startsWith(`${at.replace(/\/$/, "")}/`);

const latest = (entry: Entry) => Math.max(Date.parse(entry.person ?? "") || 0, Date.parse(entry.arranged ?? "") || 0);

/** The notes, by file URI. */
export class FileRecords {
  constructor(
    private readonly store: Store,
    private readonly now: () => Date = () => new Date(),
    /** How many files are remembered. */
    private readonly limit = LIMIT,
  ) {}

  private all(): Record<string, Entry> {
    return this.store.get<Record<string, Entry>>(KEY) ?? {};
  }

  private write(all: Record<string, Entry>): Thenable<void> {
    const kept = Object.entries(all)
      .sort(([, a], [, b]) => latest(b) - latest(a))
      .slice(0, this.limit);
    return this.store.update(KEY, Object.fromEntries(kept));
  }

  /** What this VS Code has seen happen to the file at `uri`. */
  of(uri: string): Pick<DiagramHistory, "personEditedAt" | "arrangedAt"> {
    const entry = this.all()[uri];
    return {
      ...(entry?.person ? { personEditedAt: entry.person } : {}),
      ...(entry?.arranged ? { arrangedAt: entry.arranged } : {}),
    };
  }

  /** A person changed the file in the diagram editor. */
  async personEdited(uri: string): Promise<void> {
    const all = this.all();
    const now = this.now();
    const last = Date.parse(all[uri]?.person ?? "");
    if (now.getTime() - last < SAME_EDIT_MS) return;
    await this.write({ ...all, [uri]: { ...all[uri], person: now.toISOString() } });
  }

  /** The arrange tool laid the file out. */
  async arranged(uri: string): Promise<void> {
    const all = this.all();
    await this.write({ ...all, [uri]: { ...all[uri], arranged: this.now().toISOString() } });
  }

  /** A file or folder moved: the notes of what it holds go with it. */
  async moved(from: string, to: string): Promise<void> {
    const all = this.all();
    if (!Object.keys(all).some((uri) => within(uri, from))) return;
    const next: Record<string, Entry> = {};
    for (const [uri, entry] of Object.entries(all)) next[within(uri, from) ? to + uri.slice(from.length) : uri] = entry;
    await this.write(next);
  }

  /** A file or folder was deleted: a diagram made again in its place starts out new. */
  async deleted(at: string): Promise<void> {
    const all = this.all();
    if (!Object.keys(all).some((uri) => within(uri, at))) return;
    await this.write(Object.fromEntries(Object.entries(all).filter(([uri]) => !within(uri, at))));
  }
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
