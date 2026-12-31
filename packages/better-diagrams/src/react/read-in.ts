/**
 * read-in.ts — text in another format, on its way into an editor.
 *
 * A file opened or dropped, a block pasted on the canvas or into the start
 * screen: each door asks here what a text is, and gets back documents that are
 * placed and ready to show, with what to say of them. The readers themselves
 * are fetched the first time there is something for them.
 */
import { isNumberTable } from "../contract/import/numbers-csv";
import type { ArrangeOptions } from "../contract/arrange";
import { DIAGRAM_FORMATS, diagramFormatOf, kindOfText, type DiagramFormat } from "../contract/import/format-of";
import { validateTemplate, type DiagramTemplate, type ValidateOptions } from "../contract/schema";
import type { SequenceTemplate } from "../contract/sequence";

/** One diagram out of a text, ready for an editor. */
export type ReadIn = {
  /** What to call it: its title, the heading it stood under, or its file. */
  name: string;
  /** "Mermaid flow chart". */
  what: string;
  /** "7 boxes · 9 lines". */
  said: string;
  /** What couldn't be brought, a line each. */
  notes: string[];
} & ({ kind: "architecture"; doc: DiagramTemplate } | { kind: "sequence"; doc: SequenceTemplate });

export interface TextRead {
  diagrams: ReadIn[];
  /** Blocks of a page that couldn't be read. */
  unread: string[];
}

export interface OtherFormat {
  id: DiagramFormat;
  label: string;
  /** Which editor it is for; null when a page has some for each. */
  kind: "architecture" | "sequence" | null;
}

/** What a file dialog lets through, beside this package's own .json. */
export const OPENS = [".json", "application/json", ...DIAGRAM_FORMATS.flatMap((f) => f.extensions.map((e) => `.${e}`)), "text/csv", "application/sql", "text/markdown", ".txt", "text/plain"].join(",");
/** The same in words, for a menu's hint. */
export const OPENS_SAID = "a diagram .json, Mermaid, PlantUML, BPMN, an ArchiMate model, DBML, Prisma, SQL, dbt, a CSV of tasks, of people or of numbers for the boxes here, or a Markdown page";

/** The other format a text is in, or null: it is a document of this editor's own, or something else altogether. */
export function otherFormat(text: string, file = ""): OtherFormat | null {
  // An assistant's answer: the document it was asked for, whatever else is in it.
  if (/```json/i.test(text) && /"(?:nodes|participants)"\s*:/.test(text)) return null;
  const id = diagramFormatOf(text, file);
  return id ? { id, label: DIAGRAM_FORMATS.find((f) => f.id === id)!.label, kind: kindOfText(text, id) } : null;
}

export interface ReadInOptions {
  arrange?: ArrangeOptions;
  validate?: ValidateOptions;
  /** Puts everything in its place, as `placeImported` does; for a caller that doesn't do it on the page's own thread. */
  place?: (doc: DiagramTemplate, options: ArrangeOptions, own: boolean) => Promise<DiagramTemplate>;
  /** What is read goes into a file of its own, as each of several does; said to `place`. */
  own?: boolean;
}

/** Read everything a text has to draw. Rejects, with why, when nothing could be. */
export async function readIn(text: string, file: string, { arrange, validate, place, own: beside = false }: ReadInOptions = {}): Promise<TextRead> {
  const [{ readDiagrams, noteText, titleFrom }, { placeImported }, { readList }] = await Promise.all([import("../contract/import/read"), import("../contract/import/place"), import("../contract/import/list")]);
  if (!otherFormat(text, file) && isNumberTable(text)) throw new Error("it is a table of numbers, not a diagram. Open the diagram they are about, then choose Hotspots → From a CSV…");
  // A file in none of the formats may still be a list, or a page of headings: a mind map, as `better-diagrams import` has it.
  const title = titleFrom(file);
  const list = file && !otherFormat(text, file) ? readList(text, { ...(title ? { title } : {}), ...(validate?.containerKinds ? { containerKinds: validate.containerKinds } : {}) }) : null;
  const read = list && list.items > 1 ? { diagrams: [list], unread: [] } : readDiagrams(text, { name: file });
  const several = read.diagrams.length > 1;
  const diagrams: ReadIn[] = [];
  for (const d of read.diagrams) {
    const own = typeof d.doc.meta?.title === "string" ? d.doc.meta.title.trim() : "";
    // Of several, each goes by the heading it is under, numbered where that has two: a file and its title are one name.
    const called = several && d.name ? d.name : own;
    if (called !== own) d.doc.meta = { ...d.doc.meta, title: called };
    const about = {
      name: called || d.name || d.what.replace(/^./, (c) => c.toUpperCase()),
      what: d.what,
      said: d.said.replace(/, | and /g, " · "),
      notes: d.notes.map(noteText),
    };
    if (d.kind === "sequence") {
      diagrams.push({ ...about, kind: d.kind, doc: d.doc });
      continue;
    }
    const doc = validateTemplate(d.doc, validate);
    // One at a time: each may be a wait of its own.
    diagrams.push({ ...about, kind: d.kind, doc: place ? await place(doc, arrange ?? {}, beside || several) : placeImported(doc, arrange) });
  }
  return { diagrams, unread: read.unread.map((n) => `Not read, ${noteText(n)}`) };
}

/** What to say once one has landed. */
export const saidOf = ({ said, notes }: ReadIn, source: string): string => `Imported ${said}${source ? ` from ${source}` : ""}${notes.length ? ` · ${notes.length} note${notes.length === 1 ? "" : "s"}` : ""}`;
