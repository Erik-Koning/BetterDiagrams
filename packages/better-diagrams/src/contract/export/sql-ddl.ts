/**
 * export/sql-ddl.ts — a data model as a script that makes it, in PostgreSQL's
 * SQL. A column's type is the one the drawing gives it; only the words that no
 * database has ("string", "→ recipe") are changed for one that it has.
 *
 * Keys between tables come last, on their own: tables that point at each
 * other can be made in any order.
 */
import type { DiagramTemplate } from "../schema";
import { tablesOf, typesOf, type OutTable } from "./tables";
import { lookup } from "../lookup";

const PLAIN = /^[a-z_][a-z0-9_$]*$/;
const WORDS: ReadonlySet<string> = new Set("all analyse analyze and any array as asc asymmetric authorization binary both case cast check collate column constraint create cross current_date current_time current_user default deferrable desc distinct do else end except false fetch for foreign freeze from full grant group having in initially inner intersect into is isnull join lateral leading left like limit localtime natural not notnull null offset on only or order outer overlaps placing primary references returning right select session_user similar some symmetric table then to trailing true union unique user using variadic verbose when where window with".split(" "));
const name = (raw: string) => (PLAIN.test(raw) && !WORDS.has(raw) ? raw : `"${raw.replace(/"/g, '""')}"`);
const text = (raw: string) => `'${raw.replace(/'/g, "''")}'`;
/** A remark ends with its line: a name with a new line in it would go on as SQL. */
const oneLine = (raw: string) => raw.replace(/\s+/g, " ");
const RULES: Readonly<Record<string, string>> = { cascade: "CASCADE", restrict: "RESTRICT", "set null": "SET NULL", "set default": "SET DEFAULT", "no action": "NO ACTION" };

/** A data model as SQL. */
export function renderTemplateToSql(template: DiagramTemplate): string {
  const model = tablesOf(template);
  const { tables, enums, keys, manyToMany, left } = model;
  const typeOf = typesOf(model);
  const called = (t: OutTable) => (t.schema ? `${name(t.schema)}.${name(t.name)}` : name(t.name));
  const out: string[] = [];
  const title = typeof template.meta?.title === "string" ? template.meta.title.trim() : "";
  if (title) out.push(oneLine(`-- ${title}`), "");

  const schemas = [...new Set(tables.flatMap((t) => (t.schema && t.schema !== "public" ? [t.schema] : [])))];
  for (const s of schemas) out.push(`CREATE SCHEMA IF NOT EXISTS ${name(s)};`);
  if (schemas.length) out.push("");
  for (const e of enums) out.push(`CREATE TYPE ${name(e.name)} AS ENUM (${e.values.map((v) => text(v.name)).join(", ")});`);
  if (enums.length) out.push("");

  for (const t of tables) {
    const primary = t.fields.filter((f) => f.key === "pk" || f.key === "pfk");
    const rows = t.fields.map((f) => {
      const { type, guessed, listed, list } = typeOf(t, f);
      const rule = [
        name(f.name),
        listed ? `${name(type)}${list ? "[]" : ""}` : type,
        primary.length === 1 && primary[0] === f ? "PRIMARY KEY" : f.required && !primary.includes(f) ? "NOT NULL" : "",
        f.unique && !(primary.length === 1 && primary[0] === f) ? "UNIQUE" : "",
      ].filter(Boolean).join(" ");
      const remark = [guessed && f.type ? `the drawing says ${f.type.replace(/\s+/g, " ")}` : "", f.derived ? "worked out from other columns" : ""].filter(Boolean).join("; ");
      return { rule, remark };
    });
    if (primary.length > 1) rows.push({ rule: `PRIMARY KEY (${primary.map((f) => name(f.name)).join(", ")})`, remark: "" });
    out.push(`CREATE TABLE ${called(t)} (`, ...rows.map(({ rule, remark }, i) => `  ${rule}${i < rows.length - 1 ? "," : ""}${remark ? ` -- ${remark}` : ""}`), ");", "");
  }

  for (const k of keys) {
    const rule = lookup(RULES, k.onDelete?.toLowerCase());
    out.push(`ALTER TABLE ${called(k.from)} ADD ${k.name ? `CONSTRAINT ${name(k.name)} ` : ""}FOREIGN KEY (${k.columns.map(name).join(", ")}) REFERENCES ${called(k.to)}${k.refColumns.length ? ` (${k.refColumns.map(name).join(", ")})` : ""}${rule ? ` ON DELETE ${rule}` : ""};`);
  }
  if (keys.length) out.push("");

  const comments = [
    ...enums.flatMap((e) => (e.description ? [`COMMENT ON TYPE ${name(e.name)} IS ${text(e.description)};`] : [])),
    ...tables.flatMap((t) => [
    ...(t.description ? [`COMMENT ON TABLE ${called(t)} IS ${text(t.description)};`] : []),
    ...t.fields.flatMap((f) => (f.description ? [`COMMENT ON COLUMN ${called(t)}.${name(f.name)} IS ${text(f.description)};`] : [])),
    ]),
  ];
  if (comments.length) out.push(...comments, "");
  for (const m of manyToMany) out.push(oneLine(`-- ${m.from.name} and ${m.to.name} have many of each other${m.name ? ` (${m.name})` : ""}: that takes a table between them.`));
  for (const l of left) out.push(oneLine(`-- No column says how this is held: ${l}`));
  return `${out.join("\n").trimEnd()}\n`;
}
