/**
 * import/numbers-csv.ts — a spreadsheet's numbers onto the boxes they are about.
 *
 * Incidents, cost, coverage and complexity are kept somewhere else, a row per
 * service or module with its name in one column. This finds that column by
 * looking for the diagram's own ids and names in the table, whatever it is
 * called, and reads every column of numbers beside it. What matches nothing
 * is handed back in words before anything is written: a misspelt row that was
 * quietly dropped would read as a box with no trouble.
 *
 * Zero dependencies, like every contract module.
 */
import { NUMBER_FROM, addHotspotNumber, setHotspotValues } from "../hotspots";
import { dataNumberId, numberKey, numberLabel } from "../numbers";
import { ANNOTATION_KINDS, POINT_KINDS, type DiagramNode, type DiagramTemplate } from "../schema";
import { dataFieldLabel } from "../style-rules";
import { parseCsv } from "./task-csv";

export interface NumbersColumn {
  /** What the number will be called: the column's heading, with what it is measured in where only the cells said. */
  label: string;
  /** The number of the document it goes to, when there is one called that. */
  id?: string;
  /** Box id → its number. */
  values: Map<string, number>;
  /** How many of those differ from what the box has now. */
  changes: number;
  /** What was written where a number was expected. */
  unread: string[];
}

export interface NumbersRead {
  columns: NumbersColumn[];
  /** Rows that name something. */
  rows: number;
  /** Rows that name a box here. */
  matched: number;
  /** What the other rows name: nothing here is called that. */
  unknown: string[];
  /** Names several boxes share, so a row can't be told from another's. */
  shared: string[];
  /** Boxes named more than once: the last row counts. */
  repeated: string[];
}

export interface NumbersKinds {
  annotationKinds?: readonly string[];
  pointKinds?: readonly string[];
}

const plain = (name: string) =>
  name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Headings of columns that number the rows, or place them, rather than say something about them. */
const NOT_A_NUMBER = /^(id|key|#|no\.?|nr\.?|row|index|rank|code|number|x|y|w|h|width|height)$/i;
/** Those whose cells may be ids, though they are all digits. */
const NAMES_A_ROW = /^(id|key|#|no\.?|nr\.?|code|number|(node|box|element|service|component)[ _-]?(id|key|code))$/i;
const BLANK = /^(-+|–|—|n\/?a|null|none|nan|\?|tbd)?$/i;
const SCALE: Readonly<Record<string, number>> = { k: 1e3, m: 1e6, b: 1e9 };

/** A cell as a number, with what it is measured in: "1,204", "$12.40", "82%", "3,5", "1.2k". Null when it isn't one. */
function numberIn(cell: string): { value: number; unit: string } | null {
  const m = /^([$€£¥₹])?\s*([-+−]?[\d.,'\s\u00a0\u202f]*\d)\s*([kKmMbB])?\s*(%|[$€£¥₹])?$/.exec(cell.trim());
  if (!m) return null;
  let digits = m[2]!.replace("−", "-").replace(/['\s\u00a0\u202f]/g, "");
  if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(digits)) digits = digits.replace(/,/g, "");
  else if (/^[-+]?(\d{1,3}(\.\d{3})+|\d+),\d+$/.test(digits)) digits = digits.replace(/\./g, "").replace(",", ".");
  const value = Number(digits) * (SCALE[m[3]?.toLowerCase() ?? ""] ?? 1);
  return Number.isFinite(value) ? { value, unit: m[1] ?? m[4] ?? "" } : null;
}

/** Who a table's cells may mean. */
function finderFor(doc: DiagramTemplate, kinds: NumbersKinds) {
  const skip = new Set([...(kinds.annotationKinds ?? ANNOTATION_KINDS), ...(kinds.pointKinds ?? POINT_KINDS), "metric"]);
  const boxes = doc.nodes.filter((n) => !skip.has(n.kind));
  const byId = new Map(boxes.map((n) => [n.id, n]));
  const byLowerId = new Map(boxes.map((n) => [n.id.toLowerCase(), n]));
  const byName = new Map<string, DiagramNode[]>();
  for (const n of boxes) {
    const name = plain(n.label);
    if (name) byName.set(name, [...(byName.get(name) ?? []), n]);
  }
  const id = (cell: string) => byId.get(cell) ?? byLowerId.get(cell.toLowerCase());
  const name = (cell: string) => byName.get(plain(cell)) ?? [];
  return { id, name, any: (cell: string) => !!cell && (!!id(cell) || name(cell).length > 0) };
}

/** The document's own number a heading means, by its name or its key. */
function knownNumber(doc: DiagramTemplate, label: string): string | undefined {
  const said = plain(label);
  if (/^(story points?|sp)$/.test(said) && doc.nodes.some((n) => n.kind === "task")) return "storyPoints";
  const keys = new Set([...(doc.settings?.dataFields ?? []).filter((f) => f.type === "number").map((f) => f.key), ...doc.nodes.flatMap((n) => Object.entries(n.data ?? {}).flatMap(([key, v]) => (typeof v === "number" ? [key] : [])))]);
  const key = [...keys].find((k) => plain(numberLabel(doc, dataNumberId(k))) === said || plain(dataFieldLabel(k)) === said || k.toLowerCase() === label.trim().toLowerCase());
  return key === undefined ? undefined : dataNumberId(key);
}

/**
 * Read a table of numbers for this diagram: null when it isn't one, having no
 * column of names or none of numbers.
 */
export function readNumbers(text: string, doc: DiagramTemplate, kinds: NumbersKinds = {}): NumbersRead | null {
  const body = text.replace(/^\uFEFF/, "").trimStart();
  if (!body || /^[{[<]/.test(body)) return null;
  const table = parseCsv(body);
  const header = (table[0] ?? []).map((h) => h.replace(/\s+/g, " ").trim());
  const rows = table.slice(1).map((row) => header.map((_, i) => (row[i] ?? "").replace(/\s+/g, " ").trim()));
  // A line of headings, and rows of as many cells: prose with commas in it is neither.
  if (!rows.length || header.length < 2 || header.some((h) => numberIn(h)) || rows.filter((_, i) => table[i + 1]!.length === header.length).length * 2 < rows.length) return null;

  const find = finderFor(doc, kinds);
  const numeric = header.map((_, i) => {
    const cells = rows.map((row) => row[i]!).filter((cell) => !BLANK.test(cell));
    return cells.length > 0 && cells.filter((cell) => numberIn(cell)).length >= cells.length * 0.6;
  });
  // The columns that name boxes, the one that names most of them first; with none that does, the first that is words.
  const naming = header
    .map((h, i) => ({ i, found: numeric[i] && !NAMES_A_ROW.test(h) ? 0 : rows.filter((row) => find.any(row[i]!)).length }))
    .filter(({ found }) => found > 0)
    .sort((a, b) => b.found - a.found)
    .map(({ i }) => i);
  const called = naming[0] ?? header.findIndex((_, i) => !numeric[i]);
  // Our own ranking, brought back: its other numbers are counted from the diagram, and a total is its parts'.
  const madeOf = header.indexOf(NUMBER_FROM);
  const counted = madeOf >= 0 ? new Set(["Rely on it", "Directly", "Lines", "Parts inside"]) : new Set<string>();
  const wanted = header.flatMap((h, i) => (numeric[i] && h && !naming.includes(i) && !NOT_A_NUMBER.test(h) && !counted.has(h) ? [i] : []));
  if (called < 0 || !wanted.length) return null;

  const out: NumbersRead = { columns: [], rows: 0, matched: 0, unknown: [], shared: [], repeated: [] };
  const once = (list: string[], name: string) => void (list.includes(name) || list.push(name));
  const of = new Map<number, string>();
  const seen = new Set<string>();
  rows.forEach((row, at) => {
    const name = row[called]!;
    if (!name && !naming.some((i) => row[i])) return;
    out.rows++;
    let node = naming.map((i) => row[i] && find.id(row[i]!)).find(Boolean) as DiagramNode | undefined;
    if (!node) {
      const same = naming.map((i) => (row[i] ? find.name(row[i]!) : [])).filter((found) => found.length);
      node = same.find((found) => found.length === 1)?.[0];
      if (!node) return once(same.length ? out.shared : out.unknown, name || row[naming[0]!]!);
    }
    out.matched++;
    if (seen.has(node.id)) once(out.repeated, node.label || node.id);
    seen.add(node.id);
    if (madeOf < 0 || !row[madeOf]) of.set(at, node.id);
  });
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  for (const i of wanted) {
    const values = new Map<string, number>();
    const unread: string[] = [];
    const units = new Set<string>();
    rows.forEach((row, at) => {
      const id = of.get(at);
      if (id === undefined || BLANK.test(row[i]!)) return;
      const said = numberIn(row[i]!);
      if (!said) return once(unread, row[i]!);
      units.add(said.unit);
      values.set(id, said.value);
    });
    const [unit] = units;
    const bare = header[i]!;
    const label = (units.size === 1 && unit && !bare.includes(unit) && !(unit === "%" && /percent|pct/i.test(bare)) ? `${bare} ${unit === "%" ? unit : `(${unit})`}` : bare).slice(0, 48);
    const id = knownNumber(doc, label) ?? knownNumber(doc, bare);
    const now = (nodeId: string) => (id === "storyPoints" ? byId.get(nodeId)?.storyPoints : id && byId.get(nodeId)?.data?.[numberKey(id)!]);
    out.columns.push({ label, ...(id ? { id } : {}), values, changes: [...values].filter(([nodeId, value]) => now(nodeId) !== value).length, unread });
  }
  return out;
}

const EMPTY: DiagramTemplate = { version: 1, nodes: [], edges: [] };

/** Whether a text is a table of numbers about something, by its headings and its columns: nothing to draw a diagram from. */
export const isNumberTable = (text: string): boolean => readNumbers(text, EMPTY) !== null;

/** The diagram with the picked columns' numbers on its boxes, and the ids those numbers have; `left` names a column it can't hold. */
export function applyNumbers(doc: DiagramTemplate, read: NumbersRead, pick: (column: NumbersColumn) => boolean = () => true): { template: DiagramTemplate; ids: string[]; left: string[] } {
  let template = doc;
  const ids: string[] = [];
  const left: string[] = [];
  for (const column of read.columns) {
    if (!pick(column) || !column.values.size) continue;
    // One in use and never declared stays as it is; a new one is declared, so the inspector asks for it too.
    const made = column.id ? { template, id: column.id } : addHotspotNumber(template, column.label);
    if (!made) {
      left.push(column.label);
      continue;
    }
    template = made.template;
    ids.push(made.id);
    const key = numberKey(made.id);
    template = setHotspotValues(template, { id: made.id, ...(key !== undefined ? { key } : {}) }, column.values);
  }
  return { template, ids, left };
}

const MOST_NAMED = 12;
const named = (names: readonly string[]) => `${names.slice(0, MOST_NAMED).map((n) => `"${n}"`).join(", ")}${names.length > MOST_NAMED ? ` and ${names.length - MOST_NAMED} more` : ""}`;

/** Whether every row found its box and every cell could be read. */
export const numbersAllRead = (read: NumbersRead): boolean => !read.unknown.length && !read.shared.length && read.columns.every((c) => !c.unread.length);

/** What didn't come through, a line for each kind of it; empty when all did. */
export function numbersNotes(read: NumbersRead): string[] {
  return [
    ...(read.unknown.length ? [`No box here is called ${named(read.unknown)}.`] : []),
    ...(read.shared.length ? [`More than one box is called ${named(read.shared)}: give the row the box's id.`] : []),
    ...(read.repeated.length ? [`${named(read.repeated)} ${read.repeated.length === 1 ? "has" : "have"} more than one row: the last one counts.`] : []),
    ...read.columns.flatMap((c) => (c.unread.length ? [`Not a number, under ${c.label}: ${named(c.unread)}.`] : [])),
  ];
}
