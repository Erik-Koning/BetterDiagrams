/**
 * exchange.ts — diagrams in from other formats and out to them: a Mermaid or
 * BPMN file, a database's schema, the diagrams of a README, an indented list;
 * and a diagram as any of those, as a deck or as a page.
 *
 * Pure: a host's import and export commands wrap it, and write the files.
 */
import { NO_BOUNDARY_MAPS } from "../contract/boundary-table";
import { beginsAsJson } from "../contract/import/format-of";
import { DIAGRAM_FORMATS, diagramFormatOf, noteText, readDiagrams, titleFrom } from "../contract/import/read";
import { UnreadableDiagram } from "../contract/import/imported";
import { placeImported } from "../contract/import/place";
import { isNumberTable } from "../contract/import/numbers-csv";
import { OUTLINE_STYLES, readList, type OutlineStyle } from "../contract/import/list";
import { type DiagramTemplate } from "../contract/schema";
import { levelView } from "../contract/scope";
import type { SequenceTemplate } from "../contract/sequence";
import { boundarySheet } from "../react/exporters";
import { resolveRegistry } from "../react/registry";
import { SEQUENCE_TEXT_FORMATS, TEXT_FORMATS, type SequenceTextFormatId, type TextFormat, type TextFormatId } from "../react/text-formats";
import { modeLayoutOptions } from "../react/theme";
import { isDiagram } from "../disk/store";
import { count, listed, type AgentHost } from "./host";
import { dressOf, levelsOf, noLevel, openDiagram, type PictureRequest } from "./render";

export { OUTLINE_STYLES, type OutlineStyle };

export interface ImportRequest {
  /** What to draw an indented list as. A file in one of the formats says itself what it is. */
  as?: OutlineStyle;
  /** What the middle of a map says, a fishbone's problem, or who is at the head of a chart. Default: the list's one top line, else the file's name. */
  label?: string;
}

/** What was made of a list, or why nothing was. */
export type ImportResult = { doc: DiagramTemplate; said: string } | { report: string };

/** An indented list, or Markdown headings and bullets, as a diagram. `name` is the file it came from. */
export function importOutline(host: AgentHost, name: string, text: string, request: ImportRequest = {}): ImportResult {
  const title = titleFrom(name);
  const { containerKinds } = resolveRegistry(host.registry);
  const read = readList(text, { ...request, containerKinds, ...(title ? { title } : {}) });
  if (!read) return { report: `${name || "The text"} has no list in it: one line per item, indented under the one it belongs to.` };
  return { doc: host.validateDoc("architecture", read.doc) as DiagramTemplate, said: request.as === "boxes" ? read.said : `${/^[aeiou]/.test(read.what) ? "an" : "a"} ${read.what} of ${read.said}` };
}

/** One diagram read from a file. */
export interface ImportedFile {
  /** What to call it: its title, or the heading it was under. */
  name: string;
  kind: "architecture" | "sequence";
  doc: DiagramTemplate | SequenceTemplate;
  /** "Mermaid flow chart: 7 boxes and 9 lines". */
  said: string;
  /** What couldn't be brought, or came another way. */
  notes: string[];
}

/** Every format an import reads, in words. */
export const IMPORT_FORMATS = `${DIAGRAM_FORMATS.map((f) => f.label).join(", ")}, and an indented list`;

/**
 * Everything the file `name` has to draw, each placed and checked as the
 * editor would open it: several from Markdown, or from a model with several views. `notes` are the parts of
 * it that couldn't be read at all.
 */
export function importDiagrams(host: AgentHost, name: string, text: string, request: ImportRequest = {}): { diagrams: ImportedFile[]; notes: string[] } | { report: string } {
  const list = (): ReturnType<typeof importDiagrams> => {
    const made = importOutline(host, name, text, request);
    if ("report" in made) return made;
    const title = titleFrom(name) ?? "Diagram";
    return { diagrams: [{ name: title, kind: "architecture", doc: made.doc, said: `Indented list: ${made.said}`, notes: [] }], notes: [] };
  };
  if (request.as) return list();
  const called = name || "The text";
  const format = diagramFormatOf(text, name);
  if (!format) {
    if (/^\s*[{[]/.test(text)) {
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        // Not JSON after all: a list of [links](…), perhaps.
        return beginsAsJson(text) ? { report: `${called} is JSON that breaks off or has a slip in it, so nothing can be read from it.` } : list();
      }
      return { report: isDiagram(raw) ? `${called} is a diagram already: it needs no importing.` : `${called} is JSON, and neither a diagram nor a dbt manifest.` };
    }
    if (isNumberTable(text)) return { report: `${called} is a table of numbers, not a diagram. ${host.says.into ?? "Say which diagram they are for, as into"}.` };
    if (/^\s*</.test(text)) return { report: `${called} isn't in a format this reads: ${IMPORT_FORMATS}.` };
    return list();
  }
  try {
    const { diagrams, unread } = readDiagrams(text, { name });
    const { containerKinds } = resolveRegistry(host.registry);
    return {
      diagrams: diagrams.map((d, i) => {
        const title = typeof d.doc.meta?.title === "string" && d.doc.meta.title.trim();
        return {
          name: d.name ?? (title || `Diagram ${i + 1}`),
          kind: d.kind,
          doc: d.kind === "sequence" ? host.validateDoc("sequence", d.doc) : placeImported(host.validateDoc("architecture", d.doc), { containerKinds, ...modeLayoutOptions("marketing") }),
          said: `${d.what}: ${d.said}`,
          notes: d.notes.map(noteText),
        };
      }),
      notes: unread.map(noteText),
    };
  } catch (error) {
    if (!(error instanceof UnreadableDiagram)) throw error;
    return { report: `${called} couldn't be read: ${error.message}` };
  }
}

/** A name as part of a file's: "Login flow (new)" as "login-flow-new". */
const slugOf = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .slice(0, 61)
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "diagram";

/** A file's name for one of several diagrams: "docs/notes-login-flow.json". */
export const fileNameFor = (stem: string, name: string, several: boolean): string => (several ? `${stem}-${slugOf(name)}.json` : `${stem}.json`);

/**
 * A file for each of the diagrams `names`, no two the same: "C" and "C++", or
 * two long headings that begin alike, make one name between them, and the
 * second would be written over the first.
 */
export function fileNamesFor(stem: string, names: readonly string[], several: boolean): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    let file = fileNameFor(stem, name, several);
    for (let n = 2; taken.has(file); n += 1) file = `${stem}-${slugOf(name)}-${n}.json`;
    taken.add(file);
    return file;
  });
}

/** What an agent says to the import tool, whoever hands it over: see `importDiagrams` for `as` and `label`. */
export interface ImportArgs {
  file?: unknown;
  text?: unknown;
  to?: unknown;
  pick?: unknown;
  as?: unknown;
  label?: unknown;
  /** For a table of numbers: the diagram they go into, and whether to go ahead without what matches nothing. */
  into?: unknown;
  partial?: unknown;
}

export interface PlannedImport extends ImportedFile {
  /** The .json to write it to. */
  to: string;
}

/** The source an import tool was given: a file, or the text itself with the place to write it. Throws what to tell the agent. */
export function importSource({ file, text, to, pick, as, label, into }: ImportArgs): { file: string } | { text: string } {
  const given = typeof text === "string" && text.trim() ? text : undefined;
  if ((file === undefined) === (given === undefined)) throw new Error("Give either file, a path in the folder, or text, the source itself.");
  if (into !== undefined && [to, pick, as, label].some((one) => one !== undefined)) throw new Error("into puts numbers on the boxes of a diagram that is there: leave out to, pick, as and label.");
  if (given === undefined) return { file: String(file) };
  if (into !== undefined) return { text: given };
  if (to === undefined) throw new Error("Say where to write it, as to: docs/flow.json.");
  return { text: given };
}

/**
 * What an agent asked to import, read and given its files' names: `from` is
 * the source file, absent for a text; `to` the .json asked for. Throws what to
 * tell the agent when there is nothing to write.
 */
export function planImport(host: AgentHost, { pick, as, label }: ImportArgs, text: string, { from, to }: { from?: string; to?: string }): { planned: PlannedImport[]; notes: string[]; source: string } {
  if (as !== undefined && !(OUTLINE_STYLES as readonly unknown[]).includes(as)) throw new Error(`as is one of ${OUTLINE_STYLES.join(", ")}, not ${String(as)}.`);
  const read = importDiagrams(host, from ?? "", text, { ...(as ? { as: as as OutlineStyle } : {}), ...(typeof label === "string" && label.trim() ? { label } : {}) });
  if ("report" in read) throw new Error(`Nothing was written. ${read.report}`);
  let { diagrams } = read;
  if (pick !== undefined) {
    const one = diagrams[Number(pick) - 1];
    if (!one) throw new Error(`pick is a number up to ${diagrams.length}:\n${diagrams.map((d, i) => `${i + 1}. ${d.name} (${d.said})`).join("\n")}`);
    diagrams = [one];
  }
  const stem = to === undefined ? from!.replace(/\.[^./]*$/, "") + (from!.endsWith(".json") ? "-diagram" : "") : to.replace(/\.json$/i, "");
  const several = diagrams.length > 1 || (pick !== undefined && to === undefined);
  const files = fileNamesFor(stem, diagrams.map((d) => d.name), several);
  return { planned: diagrams.map((d, i) => ({ ...d, to: files[i]! })), notes: read.notes, source: from ?? "the text" };
}

/** What to tell the agent once they are written. */
export function importReport({ planned, notes, source }: ReturnType<typeof planImport>): string[] {
  return [
    ...planned.flatMap((d) => [`Wrote ${d.to}, a new file, from ${source}. ${d.said}.`, ...(d.notes.length ? ["Not brought as it was:", ...d.notes.map((n) => `- ${n}`)] : [])]),
    ...(notes.length ? ["Not read at all:", ...notes.map((n) => `- ${n}`)] : []),
  ];
}

/** The formats that aren't text a writer in text-formats.ts makes. */
const DECKS_AND_PAGES = {
  "boundary-xlsx": { label: "Boundary maps (.xlsx)", ending: "-boundary-maps.xlsx", hint: "An Excel sheet: a section per box or group, its sources, APIs and technology as rows" },
  pptx: { label: "PowerPoint (.pptx)", ending: ".pptx", hint: "A slide per level: native shapes, connectors and groups" },
  html: { label: "Interactive HTML (.html)", ending: ".html", hint: "One page: search, trace relationships, open the levels, scrub the timeline" },
} as const;

/** What a diagram can be written as, as `--as` and the export tool say it. */
export const EXPORT_FORMATS = ["mermaid", "markdown", "plantuml", "bpmn", "archimate", "sql", "dbml", "tasks-csv", "tasks-md", "people-csv", "threats-csv", "hotspots-csv", "dictionary-md", "dictionary-csv", "boundary-xlsx", "pptx", "html"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/** The format a file's name asks for, or undefined: ".md" is the diagram, and not one of the reports. */
export const formatFor = (file: string): ExportFormat | undefined => {
  const ending = endingOf(file);
  return ending ? BY_ENDING[ending] : undefined;
};

const BY_ENDING: Readonly<Record<string, ExportFormat>> = { ".mmd": "mermaid", ".mermaid": "mermaid", ".md": "markdown", ".puml": "plantuml", ".plantuml": "plantuml", ".bpmn": "bpmn", ".xml": "archimate", ".sql": "sql", ".dbml": "dbml", ".csv": "tasks-csv", ".xlsx": "boundary-xlsx", ".pptx": "pptx", ".html": "html", ".htm": "html" };
const endingOf = (file: string): string | undefined => /\.[^./\\]+$/.exec(file)?.[0].toLowerCase();

/**
 * Why an agent's export isn't written to `file`, or undefined when it may be:
 * it goes to a file an export could be, so that no diagram, script or setting
 * is ever one of its names, and a deck or a sheet is only ever that.
 */
export function notForExport(file: string, as: ExportFormat): string | undefined {
  const ending = endingOf(file);
  if (ending === ".json") return `${file} is a .json: no format here is one.`;
  const own = as === "pptx" ? ".pptx" : as === "boundary-xlsx" ? ".xlsx" : undefined;
  if (own) return ending === own ? undefined : `${file} isn't a name for ${as}: end it in ${own}.`;
  const endings = [...Object.keys(BY_ENDING).filter((e) => e !== ".pptx" && e !== ".xlsx"), ".txt"];
  return ending !== undefined && endings.includes(ending) ? undefined : `${file} isn't a name for ${as}: end it in one of ${endings.join(", ")}.`;
}

export interface ExportRequest extends Pick<PictureRequest, "theme" | "look"> {
  as: ExportFormat;
  /** The id of a box to write the inside of, for the formats that show one level. */
  level?: string;
}

export interface Exported {
  /** "Mermaid (.mmd)". */
  label: string;
  /** What to put after the diagram's own name: ".mmd". */
  ending: string;
  data: string | Uint8Array;
  notes: string[];
}

/**
 * The formats this diagram has something to write in, for a person to choose
 * from; none for a text that is no diagram. The boundary maps are always one
 * of them: having none is worth being told, and `exportDiagram` says it.
 */
export function formatsOf(host: AgentHost, name: string, text: string): Array<{ as: ExportFormat; label: string; hint: string; ending: string }> {
  const opened = openDiagram(host, name, text, "marketing");
  if ("report" in opened) return [];
  return EXPORT_FORMATS.flatMap((as) => {
    const said: TextFormat | { label: string; ending: string; hint: string } | undefined =
      as === "boundary-xlsx" ? (opened.kind === "sequence" ? undefined : DECKS_AND_PAGES[as]) : as === "pptx" || as === "html" ? DECKS_AND_PAGES[as] : opened.kind === "sequence" ? SEQUENCE_TEXT_FORMATS[as as SequenceTextFormatId] : TEXT_FORMATS[as === "plantuml" ? "c4puml" : (as as TextFormatId)];
    if (!said || ("needs" in said && said.needs && opened.kind !== "sequence" && !said.needs.has(opened.doc))) return [];
    return [{ as, label: said.label, hint: said.hint, ending: said.ending }];
  });
}

/** The diagram in `text`, the file `name`, in another format; a report when it has nothing for that one to say. */
export async function exportDiagram(host: AgentHost, name: string, text: string, request: ExportRequest): Promise<Exported | { report: string }> {
  const { as, level } = request;
  const { dress, palette } = dressOf(request);
  const opened = openDiagram(host, name, text, dress.mode);
  if ("report" in opened) return opened;
  const filename = name.replace(/^.*[\\/]/, "").replace(/\.json$/i, "");
  const bytes = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

  if (opened.kind === "sequence") {
    if (level) return { report: `${name} is a sequence diagram: it has no levels.` };
    if (as === "pptx") {
      const { renderSequenceToPptx } = await import("../pptx");
      return { ...DECKS_AND_PAGES.pptx, data: renderSequenceToPptx(opened.doc, palette, dress), notes: [] };
    }
    if (as === "html") {
      const { BUILTIN_SEQUENCE_EXPORTERS } = await import("../react/sequence-exporters");
      const page = await BUILTIN_SEQUENCE_EXPORTERS.html!.run({ template: opened.doc, registry: resolveRegistry(host.registry), filename, palette: palette as Record<string, string>, ...dress });
      return { ...DECKS_AND_PAGES.html, data: await (page as { blob: Blob }).blob.text(), notes: [] };
    }
    const format = SEQUENCE_TEXT_FORMATS[as as SequenceTextFormatId] as TextFormat | undefined;
    if (!format) return { report: `${name} is a sequence diagram: it can be written as ${[...Object.keys(SEQUENCE_TEXT_FORMATS), "pptx", "html"].join(", ")}.` };
    const { writeSequenceText } = await import("../react/text-exports");
    return { label: format.label, ending: format.ending, data: writeSequenceText(as as SequenceTextFormatId, opened.doc, filename), notes: [] };
  }

  const { doc: whole, registry, kinds, notes } = opened;
  if (as === "pptx") {
    const { renderTemplateToPptx } = await import("../pptx");
    return { ...DECKS_AND_PAGES.pptx, data: renderTemplateToPptx(whole, registry, palette, dress), notes };
  }
  if (as === "html") {
    const { exportHtmlPage } = await import("../react/html-pipeline");
    const { blob } = exportHtmlPage({ template: whole, registry, filename, palette: palette as Record<string, string>, ...dress });
    return { ...DECKS_AND_PAGES.html, data: await bytes(blob), notes };
  }
  if (as === "boundary-xlsx") {
    if (level !== undefined) return { report: `${DECKS_AND_PAGES[as].label} is written of the whole diagram: leave the level out.` };
    const sheet = await boundarySheet(whole, registry, filename);
    return sheet ? { ...DECKS_AND_PAGES[as], data: sheet, notes: [] } : { report: `${name}: ${NO_BOUNDARY_MAPS}` };
  }
  // A .csv is of tasks, or of people, threats or numbers where those are what there is.
  const list = as === "tasks-csv" ? (["tasks-csv", "people-csv", "threats-csv", "hotspots-csv"] as const).find((f) => TEXT_FORMATS[f].needs.has(whole)) : undefined;
  const id: TextFormatId = list ?? (as === "plantuml" ? "c4puml" : as);
  const format: TextFormat = TEXT_FORMATS[id];
  if (format.needs && !format.needs.has(whole)) return { report: `${name} has nothing to write as ${format.label}: that takes ${format.needs.what}.` };
  const open = levelsOf(whole, kinds);
  if (level !== undefined) {
    if (!whole.nodes.some((n) => n.id === level)) return { report: noLevel(name, level, open) };
    if (format.whole && id !== "hotspots-csv") return { report: `${format.label} is written of the whole diagram: leave the level out.` };
  }
  const { writeText } = await import("../react/text-exports");
  // A model has more to say of itself than its text.
  const model = id === "archimate" ? (await import("../contract/export/archimate-xml")).writeArchimate(whole, { containerKinds: kinds }) : undefined;
  const data = model?.xml ?? writeText(id, level === undefined || format.whole ? whole : levelView(whole, level, kinds), filename, kinds, level);
  // A format that shows one level names what is inside a box, and that is all it can do.
  const deep = open.filter((n) => whole.nodes.some((c) => c.parentId === n));
  const left = level === undefined && (!format.whole || id === "hotspots-csv") && deep.length;
  return {
    label: format.label,
    ending: format.ending,
    data,
    notes: [
      // Where things stand is only in a format that draws them.
      ...(as === "bpmn" || as === "archimate" ? notes : []),
      ...(model?.notes ?? []),
      ...(list && list !== "tasks-csv" ? [`There are no tasks in it: this is a list of its ${{ "people-csv": "people", "threats-csv": "threats", "hotspots-csv": "boxes, by their numbers" }[list]}.`] : []),
      ...(left ? [`This is the top level. ${count(deep.length, "box has an inside", "boxes have an inside")} of ${deep.length === 1 ? "its" : "their"} own (${listed(deep, 24)}): give one's id as level${id === "hotspots-csv" ? "" : ", or write markdown, which has them all"}.`] : []),
    ],
  };
}
