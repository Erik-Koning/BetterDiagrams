/**
 * notes.ts — what has happened to a diagram file on this computer, for an
 * agent deciding how much of it to arrange.
 *
 * A file says nothing about who put its boxes where. So the editor that
 * `better-diagrams` serves leaves a note when a person's change is saved to a
 * file, and `better-diagrams mcp` one when it lays a file out, both under
 * `~/.better-diagrams`. (VS Code keeps its own, per workspace.) Git says the
 * rest: see committedAt in src/agent/history.ts.
 *
 * A note is a small file named after the diagram's path: its own time
 * is the time it records. So several editors and servers can leave notes at
 * once with nothing to lock or to merge.
 */
import { createHash } from "node:crypto";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { realOrResolved } from "./files";

/** `edited`: a person changed it in the editor. `arranged`: the arrange tool laid it out. */
export type NoteKind = "edited" | "arranged";

const noteFile = (home: string, kind: NoteKind, path: string) =>
  join(home, "notes", `${createHash("sha1").update(realOrResolved(path)).digest("hex")}.${kind}`);

/** Note that it happened to the diagram at `path`, now. A note that can't be written is no reason to fail a save. */
export function leaveNote(home: string, kind: NoteKind, path: string): void {
  try {
    const file = noteFile(home, kind, path);
    mkdirSync(join(home, "notes"), { recursive: true });
    writeFileSync(file, `${realOrResolved(path)}\n`);
  } catch {
    // A home that can't be written to: an agent goes by git alone.
  }
}

/** When it last happened to the diagram at `path`, as an ISO time; undefined when it isn't known to have. */
export function notedAt(home: string, kind: NoteKind, path: string): string | undefined {
  try {
    return statSync(noteFile(home, kind, path)).mtime.toISOString();
  } catch {
    return undefined;
  }
}
