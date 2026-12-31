/**
 * export/dbml.ts — a data model as DBML (dbml.org), which dbdiagram.io and the
 * tools round it read.
 */
import type { DiagramTemplate } from "../schema";
import { tablesOf, typesOf, type OutTable } from "./tables";

/** In quotes, which hold no quote and no new line. */
const quoted = (raw: string) => `"${raw.replace(/"/g, "'").replace(/\s+/g, " ")}"`;
const name = (raw: string) => (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(raw) ? raw : quoted(raw));
const words = (raw: string) => (/\n/.test(raw) ? `'''${raw.replace(/'''/g, "\\'''")}'''` : `'${raw.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`);
const type = (raw: string) => (/^[\w.]+(?:\([\w ,]*\))?(?:\[\])*$/.test(raw) ? raw : quoted(raw));

/** A data model as DBML. */
export function renderTemplateToDbml(template: DiagramTemplate): string {
  const model = tablesOf(template);
  const { tables, enums, keys, manyToMany, groups, left } = model;
  const typeOf = typesOf(model);
  const called = (t: OutTable) => (t.schema ? `${name(t.schema)}.${name(t.name)}` : name(t.name));
  const title = typeof template.meta?.title === "string" ? template.meta.title.trim() : "";
  const out: string[] = [];
  if (title) out.push(`Project ${name(title)} {`, ...(typeof template.meta?.description === "string" && template.meta.description.trim() ? [`  Note: ${words(template.meta.description.trim())}`] : []), "}", "");
  for (const t of tables) {
    const primary = t.fields.filter((f) => f.key === "pk" || f.key === "pfk");
    out.push(`Table ${called(t)} {`);
    for (const f of t.fields) {
      const { type: is, guessed, listed, list } = typeOf(t, f);
      const set = [
        ...(primary.length === 1 && primary[0] === f ? ["pk"] : []),
        ...(f.required && !primary.includes(f) ? ["not null"] : []),
        ...(f.unique ? ["unique"] : []),
        ...(f.description ? [`note: ${words(f.description)}`] : []),
      ];
      const remark = [guessed && f.type ? `the drawing says ${f.type.replace(/\s+/g, " ")}` : "", f.derived ? "worked out from other columns" : ""].filter(Boolean).join("; ");
      out.push(`  ${name(f.name)} ${listed ? `${name(is)}${list ? "[]" : ""}` : type(is)}${set.length ? ` [${set.join(", ")}]` : ""}${remark ? ` // ${remark}` : ""}`);
    }
    if (primary.length > 1) out.push("", "  indexes {", `    (${primary.map((f) => name(f.name)).join(", ")}) [pk]`, "  }");
    if (t.description) out.push("", `  Note: ${words(t.description)}`);
    out.push("}", "");
  }
  for (const e of enums) out.push(`Enum ${name(e.name)} {`, ...e.values.map((v) => `  ${name(v.name)}${v.description ? ` [note: ${words(v.description)}]` : ""}`), "}", "");
  const column = (t: OutTable, columns: readonly string[]) => `${called(t)}.${columns.length === 1 ? name(columns[0]!) : `(${columns.map(name).join(", ")})`}`;
  for (const k of keys) out.push(`Ref${k.name ? ` ${name(k.name)}` : ""}: ${column(k.from, k.columns)} ${k.oneToOne ? "-" : ">"} ${column(k.to, k.refColumns.length ? k.refColumns : ["id"])}${k.onDelete ? ` [delete: ${k.onDelete.toLowerCase()}]` : ""}`);
  for (const m of manyToMany) {
    const [a, b] = [m.from, m.to].map((t) => t.fields.find((f) => f.key === "pk" || f.key === "pfk")?.name ?? t.fields[0]!.name);
    out.push(`Ref${m.name ? ` ${name(m.name)}` : ""}: ${column(m.from, [a!])} <> ${column(m.to, [b!])}`);
  }
  if (keys.length || manyToMany.length) out.push("");
  for (const g of groups) out.push(`TableGroup ${name(g.name)} {`, ...g.tables.map((t) => `  ${called(t)}`), "}", "");
  for (const l of left) out.push(`// No column says how this is held: ${l.replace(/\s+/g, " ")}`);
  return `${out.join("\n").trimEnd()}\n`;
}
