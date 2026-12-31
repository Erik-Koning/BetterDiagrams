/**
 * import/imported.ts — what every importer hands back.
 *
 * A diagram written somewhere else comes in as one of the two documents this
 * package has, with a list of what couldn't be brought: nothing is left out
 * without a word. Zero dependencies beyond the two schemas.
 */
import type { SequenceTemplate } from "../sequence";
import type { DiagramTemplate } from "../schema";

/** Something in the source that the diagram doesn't have, or has another way. */
export interface ImportNote {
  message: string;
  /** 1-based line in the source, when it has lines. */
  line?: number;
}

interface ImportedAs {
  /** What it was, in a word or two: "Mermaid flow chart", "Prisma schema". */
  what: string;
  /** What it became, counted: "7 boxes and 9 lines". */
  said: string;
  notes: ImportNote[];
  /** What to call it when the document has no title: a heading over the block it was in. */
  name?: string;
}

/** One diagram read from a file. */
export type ImportedDiagram = ImportedAs & ({ kind: "architecture"; doc: DiagramTemplate } | { kind: "sequence"; doc: SequenceTemplate });

/** A text that names a format and doesn't hold together as one. */
export class UnreadableDiagram extends Error {
  readonly line: number | undefined;
  constructor(message: string, line?: number) {
    super(line ? `line ${line}: ${message}` : message);
    this.name = "UnreadableDiagram";
    this.line = line;
  }
}

/** Boxes in boxes past which arranging them runs out of room. Nobody draws a tenth of it. */
export const DEEPEST = 300;
export const TOO_DEEP = `it has boxes more than ${DEEPEST} deep in one another`;

/** "7 boxes and 9 lines", from ["box", 7] and ["line", 9]. What there is none of isn't said. */
export function counted(...things: ReadonlyArray<readonly [one: string, n: number, many?: string]>): string {
  const said = things.flatMap(([one, n, many]) => (n ? [`${n} ${n === 1 ? one : (many ?? (/(?:x|s|ch|sh)$/.test(one) ? `${one}es` : `${one}s`))}`] : []));
  return said.length > 1 ? `${said.slice(0, -1).join(", ")} and ${said[said.length - 1]}` : (said[0] ?? "nothing");
}

/** Notes gathered as a file is read: the same thing said of forty lines is said once, with the first of them. */
export class Notes {
  readonly #all = new Map<string, { note: ImportNote; times: number }>();
  add(message: string, line?: number): void {
    const had = this.#all.get(message);
    if (had) had.times += 1;
    else this.#all.set(message, { note: { message, ...(line ? { line } : {}) }, times: 1 });
  }
  get list(): ImportNote[] {
    return [...this.#all.values()].map(({ note, times }) => (times > 1 ? { ...note, message: `${note.message} (and ${times - 1} more like it)` } : note));
  }
}

/** Ids that are each used once: the one asked for, or that with a number after it. */
export class Ids {
  readonly #taken = new Set<string>();
  take(wanted: string): string {
    const base = wanted || "item";
    let id = base;
    for (let n = 2; this.#taken.has(id); n++) id = `${base}-${n}`;
    this.#taken.add(id);
    return id;
  }
  has(id: string): boolean {
    return this.#taken.has(id);
  }
}

/** An id made of what a thing is called. */
export const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "item";
