/**
 * import/prisma.ts — a Prisma schema, as a data model.
 *
 * A model's scalar fields are its columns. A field whose type is another model
 * is no column: it is the relation, and the side that says which `fields` hold
 * the key is where the line starts. Two lists that point at each other, with
 * no key on either, are a table Prisma keeps for itself: one line, many at
 * both ends.
 */
import { buildTableModel, type ColumnSpec, type EnumSpec, type SchemaImport, type SchemaImportWarning, type TableModelOptions, type TableSpec } from "./table-model";
import { lookup } from "../lookup";

const DELETES: Readonly<Record<string, string>> = { cascade: "cascade", restrict: "restrict", noaction: "no action", setnull: "set null", setdefault: "set default" };

interface Field {
  name: string;
  type: string;
  list: boolean;
  optional: boolean;
  attrs: string;
  note: string;
  line: number;
}

/** The arguments of an attribute, brackets and quotes let be: `fields: [a, b], onDelete: Cascade`. */
function argsOf(attrs: string, name: string): string | undefined {
  const at = new RegExp(`(?:^|\\s)@{1,2}${name.replace(".", "\\.")}(?![\\w.])\\s*(\\()?`).exec(attrs);
  if (!at) return undefined;
  if (!at[1]) return "";
  let depth = 1;
  const from = at.index + at[0].length;
  for (let i = from; i < attrs.length; i++) {
    if (attrs[i] === '"') while (++i < attrs.length && attrs[i] !== '"') if (attrs[i] === "\\") i++;
    if (attrs[i] === "(") depth++;
    else if (attrs[i] === ")" && --depth === 0) return attrs.slice(from, i);
  }
  return attrs.slice(from);
}
const listed = (args: string | undefined, key?: string): string[] | undefined => {
  const m = (key ? new RegExp(`${key}\\s*:\\s*\\[([^\\]]*)\\]`) : /^\s*(?:fields\s*:\s*)?\[([^\]]*)\]/).exec(args ?? "");
  // "[email(sort: Desc)]" sorts by it: the column is its name.
  return m?.[1]!.replace(/\([^)]*\)/g, "").split(",").map((s) => s.trim()).filter(Boolean);
};
const worded = (args: string | undefined) => /^\s*(?:name\s*:\s*)?"([^"]*)"/.exec(args ?? "")?.[1];

/** A Prisma schema as an editable, unplaced document. */
export function importPrisma(source: string, opts: TableModelOptions = {}): SchemaImport {
  const warnings: SchemaImportWarning[] = [];
  const models = new Map<string, { name: string; fields: Field[]; attrs: string[]; note: string; kind: string }>();
  const enums: EnumSpec[] = [];
  let skipped = 0;
  let open: { block: string; name: string; fields: Field[]; attrs: string[]; note: string; values: EnumSpec["values"] } | undefined;
  let note: string[] = [];
  source.replace(/\r\n?/g, "\n").split("\n").forEach((raw, i) => {
    const line = i + 1;
    const doc = /^\s*\/\/\/\s?(.*)$/.exec(raw);
    if (doc) {
      note.push(doc[1]!.trim());
      return;
    }
    // A remark after a field: "// …" outside quotes; "/// …" is what the field is for.
    const cut = /^((?:"(?:[^"\\]|\\.)*"|[^"/]|\/(?!\/))*)(\/\/\/?)?(.*)$/.exec(raw)!;
    const text = cut[1]!.trim();
    const after = cut[2] === "///" ? cut[3]!.trim() : "";
    const about = [note.join(" "), after].filter(Boolean).join(" ");
    if (!text) return;
    note = [];
    if (!open) {
      const m = /^(model|view|type|enum|datasource|generator)\s+(\w+)\s*\{\s*(\})?$/.exec(text);
      if (!m) {
        warnings.push({ line, message: `Couldn't read "${text.slice(0, 60)}"` });
        return;
      }
      if (!m[3]) open = { block: m[1]!, name: m[2]!, fields: [], attrs: [], note: about, values: [] };
      return;
    }
    if (text === "}") {
      const { block, name, fields, attrs, values, note: said } = open;
      if (block === "enum") enums.push({ name, values, ...(said ? { description: said } : {}) });
      else if (block !== "datasource" && block !== "generator") models.set(name, { name, fields, attrs, note: said, kind: block });
      open = undefined;
      return;
    }
    if (open.block === "datasource" || open.block === "generator") return;
    if (text.startsWith("@@")) {
      open.attrs.push(text);
      return;
    }
    if (open.block === "enum") {
      open.values.push({ name: /^\w+/.exec(text)?.[0] ?? text, ...(about ? { description: about } : {}) });
      return;
    }
    const m = /^(\w+)\s+(Unsupported\("[^"]*"\)|\w+)(\[\])?(\?)?\s*(.*)$/.exec(text);
    if (!m) warnings.push({ line, message: `Couldn't read "${text.slice(0, 60)}" in ${open.name}` });
    else open.fields.push({ name: m[1]!, type: m[2]!, list: !!m[3], optional: !!m[4], attrs: m[5]!, note: about, line });
  });

  const tableName = (model: string) => worded(models.get(model)!.attrs.map((a) => argsOf(a, "map")).find((a) => a !== undefined)) ?? model;
  const isTable = (type: string) => models.has(type) && models.get(type)!.kind !== "type";
  const columnName = (model: string, field: string) => {
    const f = models.get(model)?.fields.find((x) => x.name === field);
    return worded(argsOf(f?.attrs ?? "", "map")) ?? field;
  };
  const tables: TableSpec[] = [];
  const manyToMany: Array<{ a: string; b: string; name?: string }> = [];
  const joined = new Set<string>();
  for (const { name, fields, attrs, note: said, kind } of models.values()) {
    if (kind === "type") {
      skipped++;
      continue;
    }
    const at = (list: string[] | undefined) => list?.map((f) => columnName(name, f));
    const block = (what: string) => attrs.map((a) => argsOf(a, what)).filter((a): a is string => a !== undefined);
    const columns: ColumnSpec[] = [];
    const table: TableSpec = { name: tableName(name), columns };
    const schema = worded(block("schema")[0]);
    if (schema) table.schema = schema;
    if (said) table.description = said;
    if (kind === "view") table.tags = ["view"];
    const pk = at(listed(block("id")[0])) ?? [];
    const uniques = block("unique").flatMap((a) => (listed(a) ? [at(listed(a))!] : []));
    skipped += block("index").length;
    for (const f of fields) {
      if (isTable(f.type)) {
        const relation = argsOf(f.attrs, "relation");
        const holds = at(listed(relation, "fields"));
        const words = worded(relation);
        if (holds) {
          const refs = listed(relation, "references")?.map((r) => columnName(f.type, r));
          const rule = /onDelete\s*:\s*(\w+)/.exec(relation!)?.[1]?.toLowerCase();
          (table.foreignKeys ??= []).push({ columns: holds, table: tableName(f.type), ...(refs ? { refColumns: refs } : {}), ...(words ? { name: words } : {}), ...(lookup(DELETES, rule) ? { onDelete: lookup(DELETES, rule)! } : {}) });
        } else if (f.list) {
          // A list on both sides and a key on neither: the table between them is Prisma's own.
          const back = models.get(f.type)!.fields.filter((b) => b !== f && b.type === name && worded(argsOf(b.attrs, "relation")) === words);
          const pair = [name, f.type].sort().join("|") + (words ?? "");
          if (back.length && back.every((b) => b.list) && !joined.has(pair)) {
            joined.add(pair);
            manyToMany.push({ a: tableName(name), b: tableName(f.type), ...(words ? { name: words } : {}) });
          }
        }
        continue;
      }
      const column = columnName(name, f.name);
      const native = /@db\.(\w+(?:\([^)]*\))?)/.exec(f.attrs)?.[1];
      const start = argsOf(f.attrs, "default");
      columns.push({
        name: column,
        type: `${f.type.replace(/^Unsupported\("([^"]*)"\)$/, "$1")}${f.list ? "[]" : ""}${native ? ` (${native})` : ""}`,
        nullable: f.optional,
        ...(argsOf(f.attrs, "unique") !== undefined ? { unique: true } : {}),
        ...(start ? { default: start } : {}),
        ...(f.note ? { description: f.note } : {}),
      });
      if (argsOf(f.attrs, "id") !== undefined) pk.push(column);
    }
    if (pk.length) table.primaryKey = pk;
    if (uniques.length) table.uniques = uniques;
    tables.push(table);
  }
  const made = buildTableModel(tables, { ...opts, enums, manyToMany });
  return { ...made, warnings: [...warnings, ...made.warnings], stats: { ...made.stats, skipped } };
}
