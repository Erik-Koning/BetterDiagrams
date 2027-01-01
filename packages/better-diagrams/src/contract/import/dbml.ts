/**
 * import/dbml.ts — a schema written in DBML, as a data model.
 *
 * DBML (dbml.org) is what dbdiagram.io reads. Its tables, columns, keys,
 * enumerations, groups and notes all have a place here; an index that isn't
 * unique, a check and a colour have none, and are counted.
 */
import { buildTableModel, type ColumnSpec, type EnumSpec, type SchemaImport, type SchemaImportWarning, type TableModelOptions, type TableSpec } from "./table-model";

/** `from` and `to` are where it stands in the file, for what has to be kept as it is written. */
type Token = { is: "word" | "text" | "code" | "sign" | "end"; said: string; line: number; from: number; to: number };

function tokens(source: string): Token[] {
  const out: Token[] = [];
  let line = 1;
  const re = /(\r?\n)|[ \t\r\f\v]+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|'''([\s\S]*?)'''|'((?:[^'\\\n]|\\.)*)'|"([^"\n]*)"|`([^`]*)`|([\p{L}\p{N}_][\p{L}\p{N}_]*(?:\.\d+)?)|(<>|[\s\S])/gu;
  for (const m of source.matchAll(re)) {
    const [all, eol, long, short, quoted, code, word, sign] = m;
    const place = { line, from: m.index, to: m.index + all.length };
    if (eol) out.push({ is: "end", said: "\n", ...place });
    else if (long !== undefined) {
      const lines = long.replace(/^\n/, "").split("\n");
      const pad = Math.min(...lines.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)![0].length), 99);
      out.push({ is: "text", said: lines.map((l) => l.slice(pad)).join("\n").trim().replace(/\\'/g, "'"), ...place });
    } else if (short !== undefined) out.push({ is: "text", said: short.replace(/\\(.)/g, "$1"), ...place });
    else if (quoted !== undefined) out.push({ is: "word", said: quoted, ...place });
    else if (code !== undefined) out.push({ is: "code", said: code, ...place });
    else if (word !== undefined) out.push({ is: "word", said: word, ...place });
    else if (sign !== undefined) out.push({ is: "sign", said: sign, ...place });
    line += all.split("\n").length - 1;
  }
  return out;
}

interface End {
  table: string;
  columns: string[];
}
interface Ref {
  from: End;
  op: string;
  to: End;
  name?: string;
  onDelete?: string;
  line: number;
}

/** What a DBML file says, as tables. */
export function parseDbml(source: string): { tables: TableSpec[]; enums: EnumSpec[]; groups: Array<{ name: string; tables: string[]; description?: string }>; refs: Ref[]; warnings: SchemaImportWarning[]; title?: string; about?: string; skipped: number } {
  const all = tokens(source);
  let at = 0;
  const warnings: SchemaImportWarning[] = [];
  const tables: TableSpec[] = [];
  const enums: EnumSpec[] = [];
  const groups: Array<{ name: string; tables: string[]; description?: string }> = [];
  const refs: Ref[] = [];
  const partials = new Map<string, TableSpec>();
  const aliases = new Map<string, string>();
  let title: string | undefined;
  let about: string | undefined;
  let skipped = 0;

  const END: Token = { is: "end", said: "", line: all[all.length - 1]?.line ?? 1, from: source.length, to: source.length };
  const peek = (n = 0): Token => all[at + n] ?? END;
  const next = (): Token => all[at++] ?? END;
  const sign = (s: string) => peek().is === "sign" && peek().said === s;
  const eat = (s: string) => sign(s) && !!next();
  const lines = () => {
    while (at < all.length && peek().is === "end") at++;
  };
  /** Past a pair of brackets, whatever is in it. */
  const pass = (open: string, close: string) => {
    let depth = 0;
    while (at < all.length) {
      const t = next();
      if (t.is !== "sign") continue;
      if (t.said === open) depth++;
      else if (t.said === close && --depth === 0) return;
    }
  };
  const path = (): string[] => {
    const out = [next().said];
    while (sign(".") && peek(1).is === "word") {
      next();
      out.push(next().said);
    }
    return out;
  };
  /** `[pk, note: 'x', ref: > a.b]` as pairs; a value is the tokens to the next comma. */
  const settings = (): Array<{ key: string; value: Token[] }> => {
    const out: Array<{ key: string; value: Token[] }> = [];
    if (!eat("[")) return out;
    let key: string[] = [];
    let value: Token[] | undefined;
    let depth = 0;
    const close = () => {
      if (key.length) out.push({ key: key.join(" ").toLowerCase(), value: value ?? [] });
      [key, value] = [[], undefined];
    };
    while (at < all.length) {
      const t = next();
      if (t.is === "end") continue;
      if (t.is === "sign" && !depth && t.said === "]") break;
      if (t.is === "sign" && !depth && t.said === ",") {
        close();
        continue;
      }
      if (t.is === "sign" && t.said === "(") depth++;
      if (t.is === "sign" && t.said === ")") depth--;
      if (t.is === "sign" && t.said === ":" && !value) value = [];
      else if (value) value.push(t);
      else key.push(t.said);
    }
    close();
    return out;
  };
  const said = (value: Token[]) => value.map((t) => t.said).join(value.some((t) => t.is === "sign") ? "" : " ");
  /** The end of a reference: `users.id`, `core.users.(a, b)`. */
  const endOf = (list: Token[]): End | undefined => {
    const parts: string[] = [];
    let columns: string[] | undefined;
    for (let i = 0; i < list.length; i++) {
      const t = list[i]!;
      if (t.is === "word") parts.push(t.said);
      else if (t.said === "(") {
        columns = [];
        for (i++; i < list.length && list[i]!.said !== ")"; i++) if (list[i]!.is === "word") columns.push(list[i]!.said);
      } else if (t.said !== ".") return undefined;
    }
    if (!columns) columns = parts.length > 1 ? [parts.pop()!] : undefined;
    return columns && parts.length ? { table: parts.join("."), columns } : undefined;
  };
  const OPS: ReadonlySet<string> = new Set(["<", ">", "-", "<>"]);
  const reference = (list: Token[], line: number, name?: string, set: Array<{ key: string; value: Token[] }> = []) => {
    const i = list.findIndex((t) => t.is === "sign" && OPS.has(t.said));
    const [from, to] = i < 0 ? [] : [endOf(list.slice(0, i)), endOf(list.slice(i + 1))];
    if (!from || !to) {
      warnings.push({ line, message: "Couldn't read this reference" });
      return;
    }
    const onDelete = set.find((s) => s.key === "delete");
    refs.push({ from, op: list[i]!.said, to, line, ...(name ? { name } : {}), ...(onDelete ? { onDelete: said(onDelete.value) } : {}) });
  };
  /** The tokens to the end of the line, or to a bracket that opens settings. */
  const row = () => {
    const out: Token[] = [];
    while (at < all.length && peek().is !== "end" && !sign("[") && !sign("}")) out.push(next());
    return out;
  };
  const note = (): string | undefined => {
    // Note: 'x', or Note { 'x' }
    next();
    if (eat(":")) {
      lines();
      return next().said;
    }
    if (!eat("{")) return undefined;
    lines();
    const text = next().said;
    lines();
    eat("}");
    return text;
  };

  const body = (table: TableSpec) => {
    lines();
    if (!eat("{")) return;
    for (lines(); at < all.length && !eat("}"); lines()) {
      const line = peek().line;
      const word = peek().said.toLowerCase();
      if (word === "note" && (peek(1).said === ":" || peek(1).said === "{")) {
        const text = note();
        if (text) table.description = text;
        continue;
      }
      if (word === "indexes" && peek(1).said === "{") {
        next();
        next();
        for (lines(); at < all.length && !eat("}"); lines()) {
          const list = row();
          const set = settings();
          const columns = list.filter((t) => t.is === "word").map((t) => t.said);
          const flags = new Set(set.map((s) => s.key));
          if (list.some((t) => t.is === "code") || !columns.length) skipped++;
          else if (flags.has("pk")) table.primaryKey = columns;
          else if (flags.has("unique")) (table.uniques ??= []).push(columns);
          else skipped++;
        }
        continue;
      }
      if (word === "checks" && peek(1).said === "{") {
        next();
        pass("{", "}");
        skipped++;
        continue;
      }
      if (eat("~")) {
        const partial = partials.get(next().said);
        if (partial) {
          table.columns.push(...partial.columns.filter((c) => !table.columns.some((had) => had.name === c.name)).map((c) => ({ ...c })));
          if (partial.primaryKey && !table.primaryKey) table.primaryKey = [...partial.primaryKey];
        } else warnings.push({ line, message: "A part of a table is used before it is defined" });
        row();
        continue;
      }
      if (peek().is !== "word") {
        warnings.push({ line, message: `Couldn't read "${peek().said}" in ${table.name}` });
        while (at < all.length && peek().is !== "end") next();
        continue;
      }
      const column: ColumnSpec = { name: next().said };
      const type = row();
      // A pair of brackets with nothing in it is a list of the type, not settings.
      while (type.length && sign("[") && peek(1).said === "]") type.push(next(), next());
      if (type.length === 1) column.type = type[0]!.said;
      else if (type.length) column.type = source.slice(type[0]!.from, type.at(-1)!.to).replace(/"/g, "");
      for (const { key, value } of settings()) {
        if (key === "pk" || key === "primary key") (table.primaryKey ??= []).push(column.name);
        else if (key === "not null") column.nullable = false;
        else if (key === "null") column.nullable = true;
        else if (key === "unique") column.unique = true;
        else if (key === "note") column.description = said(value);
        else if (key === "default") column.default = said(value);
        else if (key === "ref") {
          const to = endOf(value.slice(1));
          if (value[0] && OPS.has(value[0].said) && to) refs.push({ from: { table: table.schema ? `${table.schema}.${table.name}` : table.name, columns: [column.name] }, op: value[0].said, to, line });
          else warnings.push({ line, message: "Couldn't read this reference" });
        }
      }
      table.columns.push(column);
    }
  };
  const named = (parts: string[]): { schema?: string; name: string } => ({ name: parts[parts.length - 1]!, ...(parts.length > 1 ? { schema: parts[parts.length - 2]! } : {}) });

  for (lines(); at < all.length; lines()) {
    const { said: raw, line, is } = peek();
    const word = is === "word" ? raw.toLowerCase() : "";
    if (word === "table" || word === "tablepartial") {
      next();
      const table: TableSpec = { ...named(path()), columns: [] };
      if (peek().said.toLowerCase() === "as") {
        next();
        aliases.set(next().said.toLowerCase(), table.schema ? `${table.schema}.${table.name}` : table.name);
      }
      const text = settings().find((s) => s.key === "note");
      if (text) table.description = said(text.value);
      body(table);
      if (word === "table") tables.push(table);
      else partials.set(table.name, table);
    } else if (word === "enum") {
      next();
      const spec: EnumSpec = { ...named(path()), values: [] };
      lines();
      eat("{");
      for (lines(); at < all.length && !eat("}"); lines()) {
        if (peek().said.toLowerCase() === "note" && peek(1).said === ":") {
          spec.description = note() ?? "";
          continue;
        }
        const name = next().said;
        const text = settings().find((s) => s.key === "note");
        spec.values.push({ name, ...(text ? { description: said(text.value) } : {}) });
        row();
      }
      enums.push(spec);
    } else if (word === "ref") {
      next();
      const name = peek().is === "word" ? next().said : undefined;
      if (eat(":")) {
        const list = row();
        reference(list, line, name, settings());
      } else {
        lines();
        eat("{");
        for (lines(); at < all.length && !eat("}"); lines()) {
          const list = row();
          reference(list, list[0]?.line ?? line, name, settings());
        }
      }
    } else if (word === "tablegroup") {
      next();
      const group: { name: string; tables: string[]; description?: string } = { name: path().join("."), tables: [] };
      settings();
      lines();
      eat("{");
      for (lines(); at < all.length && !eat("}"); lines()) {
        if (peek().said.toLowerCase() === "note" && /[:{]/.test(peek(1).said)) group.description = note() ?? "";
        else group.tables.push(path().join("."));
      }
      groups.push(group);
    } else if (word === "project") {
      next();
      if (peek().is === "word") title = next().said;
      lines();
      eat("{");
      for (lines(); at < all.length && !eat("}"); lines()) {
        if (peek().said.toLowerCase() === "note" && /[:{]/.test(peek(1).said)) about = note();
        else if (!row().length) next();
      }
    } else if (word === "note" || word === "records" || word === "diagramview") {
      while (at < all.length && !sign("{") && peek().is !== "end") next();
      if (sign("{")) pass("{", "}");
      skipped++;
    } else {
      warnings.push({ line, message: `Couldn't read "${raw}"` });
      while (at < all.length && peek().is !== "end") next();
    }
  }
  for (const ref of refs) for (const end of [ref.from, ref.to]) end.table = aliases.get(end.table.toLowerCase()) ?? end.table;
  for (const group of groups) group.tables = group.tables.map((t) => aliases.get(t.toLowerCase()) ?? t);
  return { tables, enums, groups, refs, warnings, skipped, ...(title ? { title } : {}), ...(about ? { about } : {}) };
}

/** A DBML file as an editable, unplaced document. */
export function importDbml(source: string, opts: TableModelOptions = {}): SchemaImport {
  const { tables, enums, groups, refs, warnings, title, about, skipped } = parseDbml(source);
  const find = (name: string) => {
    const [table, schema] = name.split(".").reverse();
    return (
      tables.find((t) => t.name.toLowerCase() === table!.toLowerCase() && (schema === undefined || (t.schema ?? "public").toLowerCase() === schema.toLowerCase())) ??
      // "raw.orders" in quotes is one name.
      tables.find((t) => t.name.toLowerCase() === name.toLowerCase())
    );
  };
  const manyToMany: NonNullable<TableModelOptions["manyToMany"]>[number][] = [];
  for (const { from, op, to, name, onDelete, line } of refs) {
    if (op === "<>") {
      manyToMany.push({ a: from.table, b: to.table, aColumn: from.columns[0]!, bColumn: to.columns[0]!, ...(name ? { name } : {}) });
      continue;
    }
    // ">" is many to one, from the key to what it names; "<" is the same read the other way.
    const [holder, target] = op === "<" ? [to, from] : [from, to];
    const table = find(holder.table);
    if (!table) {
      warnings.push({ line, message: `This reference is from ${holder.table}, which the file doesn't define` });
      continue;
    }
    // One to one: each value once.
    if (op === "-" && holder.columns.length === 1) (table.uniques ??= []).push(holder.columns);
    (table.foreignKeys ??= []).push({ columns: holder.columns, table: target.table, refColumns: target.columns, ...(name ? { name } : {}), ...(onDelete ? { onDelete } : {}) });
  }
  const made = buildTableModel(tables, { ...opts, title: title ?? opts.title ?? "Data model", enums, groups, manyToMany });
  const template = about ? { ...made.template, meta: { ...made.template.meta, description: about } } : made.template;
  return { ...made, template, warnings: [...warnings, ...made.warnings], stats: { ...made.stats, skipped } };
}
