/**
 * export/tables.ts — a data model as the tables, keys and lists of values it
 * says there are: what the SQL and the DBML writers both start from, and the
 * other way round of `import/table-model.ts`.
 */
import { storesFields } from "../coverage";
import type { DiagramNode, DiagramTemplate, NodeField } from "../schema";
import { lookup } from "../lookup";

export interface OutTable {
  id: string;
  name: string;
  schema?: string;
  description: string;
  fields: readonly NodeField[];
}
export interface OutKey {
  from: OutTable;
  to: OutTable;
  columns: string[];
  refColumns: string[];
  name?: string;
  onDelete?: string;
  /** Each row of the one is held by at most one of the other. */
  oneToOne: boolean;
}
export interface OutModel {
  tables: OutTable[];
  enums: Array<{ name: string; description: string; values: Array<{ name: string; description?: string }> }>;
  keys: OutKey[];
  /** Two tables with many of each other and no table between them. */
  manyToMany: Array<{ from: OutTable; to: OutTable; name?: string }>;
  groups: Array<{ name: string; tables: OutTable[] }>;
  /** What the drawing says and no key does. */
  left: string[];
}

const MANY = /[*nm]|\bmany\b/i;
const model = (of: { data?: Record<string, unknown> }): Record<string, unknown> => (of.data?.model && typeof of.data.model === "object" ? (of.data.model as Record<string, unknown>) : {});
const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value.trim() : undefined);

/** Whether a box is a table to write: it has rows, and they are columns. */
const isTable = (n: DiagramNode) => n.kind !== "enum" && !!n.fields?.length && storesFields(n);

export const hasTables = (template: DiagramTemplate): boolean => template.nodes.some(isTable);

export function tablesOf(template: DiagramTemplate): OutModel {
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const tables = template.nodes.filter(isTable).map((n): OutTable => {
    const said = text(model(n).name)?.split(".");
    const schema = text(model(n).namespace);
    // The name is what the box says: renamed there, it is renamed here.
    const name = n.label.trim() || said?.at(-1) || n.id;
    return { id: n.id, name, ...(schema ? { schema } : {}), description: n.description.trim(), fields: n.fields! };
  });
  const table = new Map(tables.map((t) => [t.id, t]));
  const enums = template.nodes.filter((n) => n.kind === "enum" && n.fields?.length).map((n) => ({ name: n.label.trim() || n.id, description: n.description.trim(), values: n.fields!.map((f) => ({ name: f.name, ...(f.description ? { description: f.description } : {}) })) }));

  const keys: OutKey[] = [];
  const manyToMany: OutModel["manyToMany"] = [];
  const left: string[] = [];
  const primary = (t: OutTable) => t.fields.filter((f) => f.key === "pk" || f.key === "pfk").map((f) => f.name);
  const field = (t: OutTable, id: string | undefined) => (id === undefined ? undefined : t.fields.find((f) => f.id === id || f.name === id)?.name);
  /** The column a line without rows of its own is held by: the one foreign key named after what it goes to. */
  const holds = (t: OutTable, other: OutTable): string | undefined => {
    const stem = other.name.toLowerCase().replace(/s$/, "");
    const named = t.fields.filter((f) => (f.key === "fk" || f.key === "pfk") && new RegExp(`^${stem.replace(/[^\p{L}\p{N}]/gu, ".")}s?_?\\w{0,6}$`, "iu").test(f.name));
    return named.length === 1 ? named[0]!.name : undefined;
  };
  for (const e of template.edges) {
    const [a, b] = [table.get(e.source), table.get(e.target)];
    if (!a || !b) continue;
    const [manyA, manyB] = [MANY.test(e.startLabel ?? ""), MANY.test(e.endLabel ?? "")];
    if (manyA && manyB) {
      manyToMany.push({ from: a, to: b, ...(e.label.trim() ? { name: e.label.trim() } : {}) });
      continue;
    }
    // A key is held by the side there are many of; a line that doesn't say is drawn from it.
    const [from, to, own, theirs] = manyB && !manyA ? [b, a, e.endField, e.startField] : [a, b, e.startField, e.endField];
    const said = model(e);
    const several = Array.isArray(said.columns) && from === a ? (said.columns as unknown[]).map(String) : undefined;
    const columns = several?.every((c) => from.fields.some((f) => f.name === c)) ? several : [field(from, own) ?? holds(from, to)].filter((c): c is string => !!c);
    if (!columns.length) {
      left.push(`${a.name} -> ${b.name}${e.label.trim() ? `: ${e.label.trim()}` : ""}`);
      continue;
    }
    const wanted = several && Array.isArray(said.targetColumns) ? (said.targetColumns as unknown[]).map(String) : [field(to, theirs) ?? primary(to)[0]].filter((c): c is string => !!c);
    const [name, onDelete] = [text(said.constraintName), text(said.deleteConstraint)];
    const single = from.fields.find((f) => f.name === columns[0]);
    const alone = columns.length === 1 && (single?.unique || (primary(from).length === 1 && primary(from)[0] === columns[0]));
    keys.push({ from, to, columns, refColumns: wanted, oneToOne: !!alone, ...(name ? { name } : {}), ...(onDelete ? { onDelete } : {}) });
  }

  const groups = template.nodes.filter((n) => n.kind === "group").flatMap((g) => {
    const inside = tables.filter((t) => byId.get(t.id)?.parentId === g.id);
    // A group that is only its tables' schema is said by their names.
    return inside.length && !inside.every((t) => t.schema && t.schema === g.label.trim()) ? [{ name: g.label.trim() || g.id, tables: inside }] : [];
  });
  return { tables, enums, keys, manyToMany, groups, left };
}

const TYPES: Readonly<Record<string, string>> = { string: "text", str: "text", number: "numeric", long: "bigint", bigint: "bigint", float: "double precision", double: "double precision", decimal: "numeric", bool: "boolean", boolean: "boolean", datetime: "timestamp", json: "jsonb", bytes: "bytea", binary: "bytea", guid: "uuid", id: "integer", enum: "text", email: "text", url: "text", money: "numeric(12, 2)", object: "jsonb", array: "jsonb" };
const SQL_TYPE = /^[a-z][\w ]*(?:\(\s*[\w ,']+\s*\))?(?:\s+(?:with|without)\s+time\s+zone)?(?:\[\])*$/i;

/** `listed` for one of the model's own lists of values, whose name each language quotes in its own way. */
export interface ColumnType {
  type: string;
  guessed: boolean;
  listed?: boolean;
  list?: boolean;
}

/** A column's type as a database says it, and whether that is a guess: "→ recipe" is a drawing's way to say one. */
export function columnType(raw: string | undefined, enums: ReadonlyMap<string, string>): ColumnType {
  const said = raw?.trim() ?? "";
  // Prisma's own: "String (VarChar(80))" is the database's type in brackets.
  const native = /^\w+(?:\[\])?\s+\((\w+(?:\([^)]*\))?)\)$/.exec(said)?.[1];
  const plain = native ?? said;
  if (!plain) return { type: "text", guessed: true };
  const list = plain.endsWith("[]");
  const listed = enums.get(plain.replace(/\[\]$/, "").split(".").at(-1)!.toLowerCase());
  if (listed !== undefined) return { type: listed, list, listed: true, guessed: false };
  const known = lookup(TYPES, plain.replace(/\[\]$/, "").toLowerCase());
  if (known) return { type: `${known}${list ? "[]" : ""}`, guessed: false };
  return SQL_TYPE.test(plain) ? { type: plain, guessed: false } : { type: "text", guessed: true };
}

/** What a foreign key's column is when it doesn't say: the type of what it points at. */
export function typesOf({ enums, keys }: Pick<OutModel, "enums" | "keys">): (table: OutTable, field: NodeField) => ColumnType {
  const names = new Map(enums.map((e) => [e.name.toLowerCase(), e.name]));
  return (t, f) => {
    const own = columnType(f.type, names);
    if (!own.guessed) return own;
    const key = keys.find((k) => k.from === t && k.columns.includes(f.name));
    const other = key?.to.fields.find((x) => x.name === key.refColumns[key.columns.indexOf(f.name)]);
    const theirs = other && columnType(other.type, names);
    return theirs && !theirs.guessed ? theirs : own;
  };
}

