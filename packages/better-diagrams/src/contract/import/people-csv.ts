/**
 * import/people-csv.ts — a list of people as an organisation chart, and a
 * chart as one.
 *
 * Every HR system and most teams' own spreadsheets have the same table: a row
 * per person, their job, and who they report to, by name, number or email.
 * Its columns are told by what they are called, whoever wrote it. What a
 * chart doesn't draw (an email, a number) is kept with the person, so the
 * list can be written out again.
 */
import { csvText } from "../csv";
import { readPerson, spokenName, vacant as nobody } from "../people";
import { foldToLevel } from "../tree-edit";
import { CONTAINER_KINDS, validateTemplate, type DiagramNode, type DiagramTemplate } from "../schema";
import { PERSON_KIND, TREE_STYLES, topicsOf, treesOf } from "../trees";
import { counted, Ids, Notes, slug, UnreadableDiagram, type ImportedDiagram } from "./imported";
import { parseCsv } from "./task-csv";

const COLUMNS = {
  id: /^((employee|worker|person|staff|personnel|emp|user|member|position)[ -]?)?(id|no\.?|number|#)$/,
  name: /^((employee|worker|person|staff|member|full|display|preferred|legal|known as)[ -]?)*name$|^(name|employee|person|worker|who|staff member|team member|colleague)$/,
  given: /^(first|given|fore)[ -]?name$/,
  family: /^(last|family|sur)[ -]?name$/,
  job: /^((job|position|business|work)[ -]?)?title$|^(job|role|job role|job name|position|designation|post|occupation|job profile)$/,
  team: /^(department|dept\.?|team|division|function|unit|business unit|org(anis|aniz)ation(al)?( unit)?|cost cent(er|re)( name)?|group|squad|area)( name)?$/,
  managerId: /^((line |direct )?manager|supervisor|reports[ -]to|boss|lead)('?s)?[ -]?(employee |worker |person |staff )?(id|no\.?|number|#)$/,
  managerEmail: /^((line |direct )?manager|supervisor|reports[ -]to|boss|lead)('?s)?[ -]?(work )?e-?mail( address)?$/,
  manager: /^((line|direct|reporting|people|current|primary) ?)?(manager|supervisor|boss|superior)('?s)?( (full |display )?name)?$|^(reports|reporting|report)[ -]to( name)?$/,
  dotted: /^((dotted[ -]line|matrix|secondary|functional|second)( manager| supervisor)?|also reports to)( name)?$/,
  email: /^((work|business|company|employee|primary) )?e-?mail( address)?$/,
  status: /^(status|position status|vacant\??)$/,
  filled: /^((position|role|seat|post) )?filled\??$/,
} as const satisfies Record<string, RegExp>;
type Column = keyof typeof COLUMNS;

const norm = (h: string) => h.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_+/g, " ").trim().toLowerCase().replace(/\s+/g, " ");

function columnsOf(header: readonly string[]): Map<Column, number> {
  const out = new Map<Column, number>();
  header.forEach((h, i) => {
    const said = norm(h);
    const is = (Object.keys(COLUMNS) as Column[]).find((c) => !out.has(c) && COLUMNS[c].test(said));
    if (is) out.set(is, i);
  });
  return out;
}

const manages = (columns: ReadonlyMap<Column, number>) => columns.has("manager") || columns.has("managerId") || columns.has("managerEmail");
const names = (columns: ReadonlyMap<Column, number>) => columns.has("name") || columns.has("given") || columns.has("family");

/** Whether a text is a table of people: a column of names, and one of who each reports to. */
export function looksLikePeopleCsv(text: string): boolean {
  const trimmed = text.replace(/^\uFEFF/, "").trimStart();
  if (!trimmed || trimmed.startsWith("{") || trimmed.startsWith("[")) return false;
  const rows = parseCsv(trimmed.slice(0, 20_000));
  if (rows.length < 2 || rows[0]!.length < 2) return false;
  const columns = columnsOf(rows[0]!);
  return names(columns) && manages(columns);
}

/** A name as two files may each write it: "Ruiz, Ana" is "ana ruiz". */
const nameKey = (name: string) => spokenName(name).replace(/,/g, " ").toLowerCase().replace(/\s+/g, " ").trim();
const NONE = /^(-+|–|—|n\/?a|none|null|no one|nobody|self|top|0)$/i;
const VACANT = /^(vacant|vacancy|open|unfilled|planned|to hire|hiring|yes|true)$/i;
/** Under "Filled", where "yes" says the opposite. */
const UNFILLED = /^(no|n|false|0|not yet|vacant|vacancy|open|unfilled|planned|to hire|hiring)$/i;

/** More people than one picture shows at a size anybody can read. */
const SHOWN = 90;

/** Read a table of people as an organisation chart. */
export function importPeopleCsv(text: string, { title }: { title?: string } = {}): ImportedDiagram & { kind: "architecture" } {
  const rows = parseCsv(text);
  const header = rows[0] ?? [];
  const columns = columnsOf(header);
  if (!names(columns)) throw new UnreadableDiagram("it has no column of names", 1);
  if (!manages(columns)) throw new UnreadableDiagram("it has no column that says who each person reports to, such as Manager or Reports to", 1);
  const notes = new Notes();
  const ids = new Ids();
  const cell = (row: readonly string[], column: Column) => {
    const at = columns.get(column);
    return at === undefined ? "" : (row[at] ?? "").replace(/\s+/g, " ").trim();
  };

  interface Row {
    id: string;
    line: number;
    label: string;
    row: readonly string[];
  }
  const people: Row[] = [];
  const nodes: Array<Record<string, unknown>> = [];
  /** Everybody a cell could mean, by what it may say. */
  const called = { id: new Map<string, string[]>(), email: new Map<string, string[]>(), name: new Map<string, string[]>() };
  const know = (by: keyof typeof called, key: string, id: string) => key && called[by].set(key, [...(called[by].get(key) ?? []), id]);

  rows.slice(1).forEach((row, i) => {
    const line = i + 2;
    const written = cell(row, "name") || [cell(row, "given"), cell(row, "family")].filter(Boolean).join(" ");
    const job = cell(row, "job");
    if (!written && !job) {
      if (row.some((c) => c.trim())) notes.add("a row with no name and no job was left out", line);
      return;
    }
    // Where the job has a column of its own, all of this one is the name: "Ruiz, Ana", "Ana (Annie) Ruiz".
    const name = spokenName(written);
    const said = !columns.has("job") ? readPerson(written || "Vacant") : !name || nobody(name) ? readPerson("Vacant") : { label: name, description: "", status: undefined };
    const vacant = said.status === "planned" || VACANT.test(cell(row, "status")) || UNFILLED.test(cell(row, "filled"));
    const number = cell(row, "id");
    const email = cell(row, "email").toLowerCase();
    const id = ids.take(slug(vacant && said.label === "Vacant" ? `vacant ${job}` : said.label));
    const keep = { ...(number ? { id: number } : {}), ...(email ? { email } : {}) };
    people.push({ id, line, label: said.label, row });
    know("id", number.toLowerCase(), id);
    know("email", email, id);
    if (written) know("name", nameKey(written), id);
    if (nameKey(said.label) !== nameKey(written)) know("name", nameKey(said.label), id);
    nodes.push({
      id,
      label: said.label,
      kind: PERSON_KIND,
      description: job || said.description || "",
      ...(cell(row, "team") ? { team: cell(row, "team") } : {}),
      ...(vacant ? { status: "planned" } : {}),
      ...(Object.keys(keep).length ? { data: keep } : {}),
      x: 0,
      y: 0,
    });
  });
  if (!people.length) throw new UnreadableDiagram("there is nobody in it");

  /** Who a cell means: undefined when it says nobody, null when it names somebody who isn't here. */
  const whom = (said: string, by: ReadonlyArray<keyof typeof called>, line: number): string | null | undefined => {
    if (!said || NONE.test(said)) return undefined;
    // "Ana Ruiz (1042)" and "Ana Ruiz <ana@…>": either half says who.
    const inside = /^(.*?)\s*[(<[]([^)>\]]+)[)>\]]$/.exec(said);
    for (const words of [said, ...(inside ? [inside[2]!, inside[1]!] : [])]) {
      for (const way of by) {
        const found = called[way].get(way === "name" ? nameKey(words) : words.toLowerCase().trim());
        if (!found) continue;
        if (found.length > 1) notes.add(`${found.length} people are called "${words}": the first of them was taken for the manager`, line);
        return found[0];
      }
    }
    return null;
  };

  const over = new Map<string, string>();
  const edges: Array<Record<string, unknown>> = [];
  const outside = new Map<string, number[]>();
  const link = (relation: string, source: string, target: string) => edges.push({ id: `${source}--${target}${relation === TREE_STYLES.org.link ? "-also" : ""}`, source, target, relation });
  for (const { id, line, row } of people) {
    let boss: string | null | undefined;
    let said = "";
    for (const [column, by] of [["managerId", ["id", "email", "name"]], ["managerEmail", ["email", "id", "name"]], ["manager", ["name", "email", "id"]]] as const) {
      const written = cell(row, column);
      const found = whom(written, by, line);
      if (found === undefined) continue;
      said ||= written;
      boss = found;
      if (found) break;
    }
    if (boss === null) outside.set(said, [...(outside.get(said) ?? []), line]);
    if (boss && boss !== id) over.set(id, boss);
  }
  // Two people who each report to the other are a slip in the list: the first of them on it stands at the top.
  const checked = new Set<string>();
  for (const { id, line, label } of people) {
    const path = new Set<string>();
    let at: string | undefined = id;
    while (at !== undefined && !checked.has(at) && !path.has(at)) {
      path.add(at);
      at = over.get(at);
    }
    if (at !== undefined && path.has(at) && !checked.has(at)) {
      const ring = [...path].slice([...path].indexOf(at));
      const first = people.find((p) => ring.includes(p.id))!;
      over.delete(first.id);
      notes.add(`${ring.map((r) => people.find((p) => p.id === r)!.label).join(", ")} report to each other in a ring: ${first.label} was put at the top of it`, ring.includes(id) ? line : people.find((p) => p.label === label)!.line);
    }
    path.forEach((p) => checked.add(p));
  }
  for (const [who, lines] of outside) notes.add(`"${who}" isn't in the list, so ${lines.length === 1 ? "who reports to them stands" : `the ${lines.length} who report to them stand`} at the top`, lines[0]);
  for (const { id } of people) if (over.has(id)) link(TREE_STYLES.org.branch, over.get(id)!, id);
  for (const { id, line, row } of people) {
    for (const said of cell(row, "dotted").split(/[;|]/)) {
      const other = whom(said.trim(), ["name", "email", "id"], line);
      if (other === null) notes.add(`"${said.trim()}" isn't in the list, so nothing shows who else reports to them`, line);
      else if (other && other !== id && over.get(id) !== other && !edges.some((e) => e.source === other && e.target === id)) link(TREE_STYLES.org.link, other, id);
    }
  }
  const left = header.filter((h, i) => h.trim() && ![...columns.values()].includes(i) && rows.slice(1).some((row) => row[i]?.trim()));
  if (left.length) notes.add(`${left.length === 1 ? "a column" : `${left.length} columns`} a chart has no place for: ${left.slice(0, 8).join(", ")}${left.length > 8 ? ", …" : ""}`);

  let doc = validateTemplate({ version: 1, meta: { title: title ?? "Organisation chart" }, nodes, edges });
  const trees = treesOf(doc.nodes, doc.edges).filter((t) => t.children.get(t.root)?.length);
  // Of hundreds, the levels that can be read are open, and the rest a click away.
  const levels = levelsShown(doc);
  if (levels) {
    for (const tree of trees) doc = foldToLevel(doc, tree.root, levels, { containerKinds: CONTAINER_KINDS });
    notes.add(`all ${people.length} people are too many to read at once, so it opens at ${levels === 1 ? "the first level" : `${levels} levels`} under the top: unfold anybody to see who reports to them`);
  }
  const managers = new Set(over.values()).size;
  return { kind: "architecture", doc, what: "people list", said: counted(["person", people.length, "people"], ["manager", managers]), notes: notes.list };
}

/** How many levels under the top of a chart can be read at once, or undefined when all of it can. */
function levelsShown(doc: DiagramTemplate): number | undefined {
  if (doc.nodes.length <= SHOWN) return undefined;
  const at: number[] = [];
  for (const tree of treesOf(doc.nodes, doc.edges)) {
    const depth = new Map<string, number>();
    for (const id of topicsOf(tree)) {
      depth.set(id, id === tree.root ? 0 : depth.get(tree.parent.get(id)!)! + 1);
      at[depth.get(id)!] = (at[depth.get(id)!] ?? 0) + 1;
    }
  }
  let sum = 0;
  const past = at.findIndex((n) => (sum += n) > SHOWN);
  return Math.max(1, past - 1);
}

/** Whether a diagram has people in it to list. */
export const hasPeople = (template: DiagramTemplate): boolean => template.nodes.some((n) => n.kind === PERSON_KIND);

/** Everybody in a diagram's organisation charts as a table, each under who they report to, as `importPeopleCsv` reads one. */
export function peopleCsv(template: DiagramTemplate): string {
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const kept = (n: DiagramNode | undefined, key: string) => (typeof n?.data?.[key] === "string" || typeof n?.data?.[key] === "number" ? String(n!.data![key]) : "");
  const idOf = (n: DiagramNode | undefined) => (n ? kept(n, "id") || n.id : "");
  const trees = treesOf(template.nodes, template.edges).filter((t) => t.style === "org");
  const rows = trees.flatMap((tree) =>
    topicsOf(tree).map((id) => {
      const n = byId.get(id)!;
      const boss = byId.get(tree.parent.get(id) ?? "");
      const also = template.edges.filter((e) => e.relation === TREE_STYLES.org.link && e.target === id).flatMap((e) => (byId.get(e.source) ? [idOf(byId.get(e.source))] : []));
      return [idOf(n), n.label, n.description ?? "", n.team ?? "", boss?.label ?? "", idOf(boss), also.join("; "), kept(n, "email"), n.status === "planned" ? "Vacant" : ""];
    }),
  );
  return csvText(["ID", "Name", "Job title", "Team", "Manager", "Manager ID", "Also reports to", "Email", "Status"], rows);
}
