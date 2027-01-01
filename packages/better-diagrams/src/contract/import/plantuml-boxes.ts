/**
 * import/plantuml-boxes.ts — PlantUML's diagrams of boxes: classes, tables,
 * states, a mind map, a work breakdown, and the ones drawn with keywords (use
 * cases, components, a deployment).
 *
 * The first five are put in Mermaid's words, line for line, and read by the
 * reader for those: the two languages say the same things of them, and one
 * reader for both is one to get right. The last has no like in Mermaid and is
 * read here.
 */
import { METHOD_RELATION_KINDS } from "../methods";
import { frameKindOf } from "../open-frames";
import { relationDressing } from "../relations";
import { Ids, counted, type ImportedDiagram, type Notes } from "./imported";
import { readClasses, readEntities } from "./mermaid-records";
import { readStates } from "./mermaid-state";
import { madeOf, mermaidWords, unslashed, type MermaidText } from "./mermaid-text";
import { readTree } from "./mermaid-tree";
import { lookup } from "../lookup";

export interface UmlRow {
  text: string;
  line: number;
  /** How far in it starts, in characters. */
  indent: number;
}
export interface UmlText {
  rows: readonly UmlRow[];
  comments: ReadonlyArray<{ text: string; line: number }>;
  notes: Notes;
}

const words = (raw: string) => mermaidWords(unslashed(raw).replace(/<&[\w-]+>\s*/g, "").replace(/\*\*(.+?)\*\*|\/\/(.+?)\/\/|__(.+?)__/g, (_, b?: string, i?: string, u?: string) => b ?? i ?? u ?? ""));
/** Words in quotes, as Mermaid reads them. */
const quoted = (text: string) => `"${text.replace(/"/g, "'").replace(/;/g, "#59;").replace(/\n/g, "<br/>")}"`;
const bare = (raw: string) => raw.trim().replace(/^"(.*)"$/s, "$1").trim();

/** What a diagram is dressed in, which this editor does its own way. */
const DRESS = /^(?:!|skinparam\b|scale\b|hide\b|show\b|remove\b|restore\b|set\s|allow_?mixing\b|header\b|footer\b|caption\b|mainframe\b|page\b|rotate\b|autonumber\b|left side$|right side$)/i;

interface Gathered {
  title?: string;
  across: boolean;
  rows: UmlRow[];
  /** `note … end note`, and what a box's own brace holds. */
  remarks: Array<{ about?: string; words: string; line: number }>;
}

/** The rows that say something, with the title and the notes taken out of them. */
function gather(uml: UmlText): Gathered {
  const out: Gathered = { across: false, rows: [], remarks: [] };
  const named = new Map<string, number>();
  let skip: RegExp | undefined;
  let open: { about?: string; alias?: string; words: string[]; line: number } | undefined;
  let last: string | undefined;
  const keep = (about: string | undefined, said: string, line: number, alias?: string) => {
    if (alias) named.set(alias, out.remarks.length);
    // "A::member" is about the class the member is of.
    out.remarks.push({ ...(about ? { about: bare(about.replace(/::.*$/, "")) } : {}), words: words(said), line });
  };
  for (const row of uml.rows) {
    const { text, line } = row;
    if (open) {
      if (/^end\s*note$/i.test(text)) {
        keep(open.about, open.words.join("\n"), open.line, open.alias);
        open = undefined;
      } else open.words.push(text);
      continue;
    }
    if (skip) {
      if (skip.test(text)) skip = undefined;
      continue;
    }
    if (/^skinparam\b.*\{$/i.test(text)) {
      skip = /^\}$/;
      continue;
    }
    if (/^<style>/i.test(text) || /^legend\b/i.test(text)) {
      if (/^legend/i.test(text)) uml.notes.add("A legend's words aren't brought in: this editor makes its own", line);
      skip = /^<style>/i.test(text) ? /<\/style>$/i : /^end\s*legend$/i;
      continue;
    }
    let m = /^title\s+(.+)$/i.exec(text);
    if (m) {
      out.title = words(bare(m[1]!)).replace(/\s*\n\s*/g, " ");
      continue;
    }
    if (/^left to right direction$/i.test(text)) out.across = true;
    if (/^(?:left to right|top to bottom) direction$/i.test(text) || DRESS.test(text)) continue;
    m = /^note\s+"([^"]*)"\s+as\s+(\S+)/i.exec(text);
    if (m) {
      keep(undefined, m[1]!, line, m[2]);
      continue;
    }
    m = /^note\s+as\s+(\S+)$/i.exec(text);
    if (m) {
      open = { alias: m[1]!, words: [], line };
      continue;
    }
    m = /^note\s+(?:left|right|top|bottom)\b\s*(?:of\s+("[^"]*"|\([^)]*\)|\[[^\]]*\]|[^\s:#]+(?:::[^\s:#]+)?))?\s*(?:#\w+)?\s*(?::\s*(.*))?$/i.exec(text);
    if (m) {
      const about = m[1] ?? last;
      if (m[2] === undefined) open = { ...(about ? { about } : {}), words: [], line };
      else keep(about, m[2], line);
      continue;
    }
    if (/^note\s+on\s+link\b/i.test(text)) {
      uml.notes.add("A note on a line isn't brought in", line);
      if (!text.includes(":")) skip = /^end\s*note$/i;
      continue;
    }
    // A note with a name of its own is tied to what it is about by a line.
    m = /^(\S+)\s+[.-]+(?:\[[^\]]*\])?(?:left|right|up|down)?[.-]*\s+(\S+)$/i.exec(text);
    const tied = m && (named.has(m[1]!) ? [m[1]!, m[2]!] : named.has(m[2]!) ? [m[2]!, m[1]!] : undefined);
    if (tied) {
      out.remarks[named.get(tied[0]!)!]!.about ??= bare(tied[1]!);
      continue;
    }
    last = /^(?:(?:abstract\s+)?(?:class|interface|enum|annotation|abstract|object|entity|state|usecase|actor|component|node|database|artifact|rectangle|package)\s+)(?:"[^"]*"\s+as\s+)?("[^"]*"|[^\s{<#(]+)/i.exec(text)?.[1] ?? last;
    out.rows.push(row);
  }
  if (open) keep(open.about, open.words.join("\n"), open.line, open.alias);
  return out;
}

/** The rows with what stands in a brace on one line given lines of its own. */
const unfolded = (rows: readonly UmlRow[]): UmlRow[] =>
  rows.flatMap((row) => {
    const m = /^([^{}]*\{)\s*([^{}]*\S)\s*\}$/.exec(row.text);
    return m && !/^\{(?:static|abstract|field|method|classifier)\}/i.test(row.text) && /^(?:class|abstract|interface|enum|entity|object|state|package|namespace|rectangle|component|node)\b/i.test(row.text)
      ? [m[1]!, ...(/^enum\b/i.test(row.text) ? m[2]!.split(/[\s,;]+/) : [m[2]!]), "}"].map((text) => ({ ...row, text }))
      : [row];
  });

/** `[#red,dashed]`, `left` and any number of dashes say how a line is drawn: what is left is what it means. */
function lineOf(raw: string): { left: string; stroke: "--" | ".."; right: string } | undefined {
  const m = /^([<|*o+#x}{^()]*?)([-.=~](?:[-.=~]|\[[^\]]*\]|left|right|up|down|le|ri|do|(?<=-)[lrud](?=-))*)([>|*o+#x}{^()]*)$/i.exec(raw);
  return m ? { left: m[1]!, stroke: m[2]!.includes(".") || /\bdashed|dotted/i.test(m[2]!) ? ".." : "--", right: m[3]! } : undefined;
}
const NAMED = '"[^"]*"|[^\\s:"]+';
const JOINED = /* @__PURE__ */ new RegExp(`^(\\([^)]*\\)|\\[[^\\]]*\\]|:[^:]+:|${NAMED})\\s*("[^"]*")?\\s+([<|*o+#x}{^()]*[-.=~]\\S*?)\\s+("[^"]*")?\\s*(\\([^)]*\\)|\\[[^\\]]*\\]|:[^:]+:|${NAMED})\\s*(?::\\s*(.*))?$`);
/** The same with no space round the arrow: "A-->B". */
const TIGHT = /^(\([^)]*\)|\[[^\]]*\]|:[^:]+:|[\w.@]+)([<|*#x}{^]*[-.]{1,}(?:\[[^\]]*\]|left|right|up|down)?[-.]*[>|*#x}{^]*)(\([^)]*\)|\[[^\]]*\]|:[^:]+:|[\w.@]+)\s*(?::\s*(.*))?$/;

interface Joined {
  from: string;
  to: string;
  fromEnd?: string;
  toEnd?: string;
  left: string;
  stroke: "--" | "..";
  right: string;
  said: string;
}
function joinedBy(text: string): Joined | undefined {
  const m = JOINED.exec(text);
  const tight = m ? null : TIGHT.exec(text);
  const line = lineOf(m?.[3] ?? tight?.[2] ?? "");
  if (!line) return undefined;
  const said = (m ? m[6] : tight![4]) ?? "";
  // "drives >" says which way to read it, which the line's own end does here.
  const label = said.replace(/^[<>]\s+|\s+[<>]$/g, "");
  return m
    ? { from: m[1]!, to: m[5]!, ...(m[2] ? { fromEnd: bare(m[2]) } : {}), ...(m[4] ? { toEnd: bare(m[4]) } : {}), ...line, said: label }
    : { from: tight![1]!, to: tight![3]!, ...line, said: label };
}

const textOf = (uml: UmlText, { title, rows }: { title?: string | undefined; rows: Array<{ text: string; line: number; indent?: number }> }, type: string): MermaidText => ({
  type,
  head: "",
  line: 1,
  body: "",
  rows: rows.map((r) => ({ ...r, indent: r.indent ?? 0 })),
  comments: [...uml.comments],
  notes: uml.notes,
  ...(title ? { title } : {}),
});

// ─── Classes ─────────────────────────────────────────────────────────────────

const STEREOTYPE = /<<\s*(?:\([^)]*\)\s*)?([^<>]*?)\s*>>/g;
const CLASS = /^(abstract\s+class|abstract|class|interface|enum|annotation|object|struct|exception|record|protocol|metaclass|dataclass|stereotype)\s+(?:"([^"]*)"(?:\s+as\s+([^\s{<#]+))?|([^\s{<#"]+)(?:\s+as\s+"([^"]*)")?)\s*(<[^<>{}]*(?:<[^<>]*>[^<>]*)*>)?\s*((?:<<[^>]*>>\s*)*)(?:#[\w#;:.\/|-]+)?\s*((?:extends|implements)\s+[^{]+)?\s*(\{)?$/i;
/** A class by a name the reader takes whole. */
const ticked = (id: string) => (/^\w+$/.test(id) ? id : `\`${id.replace(/`/g, "")}\``);

export function readUmlClasses(uml: UmlText): ImportedDiagram {
  const { title, across, rows, remarks } = gather(uml);
  const out: Array<{ text: string; line: number }> = [];
  /** What a "}" closes: a class's own, a frame, or something of no use here. */
  const open: Array<"class" | "frame" | "none"> = [];
  const later: Array<{ text: string; line: number }> = [];
  for (const { text, line } of unfolded(rows)) {
    const say = (row: string) => out.push({ text: row, line });
    if (text === "}") {
      if (open.pop() !== "none") say("}");
      continue;
    }
    if (open[open.length - 1] === "class") {
      if (/^(?:--|==|__|\.\.)/.test(text)) continue;
      const marks = `${/\{abstract\}/i.test(text) ? "*" : ""}${/\{(?:static|classifier)\}/i.test(text) ? "$" : ""}`;
      say(`${text.replace(/\{(?:abstract|static|classifier|field|method)\}\s*/gi, "").replace(/;$/, "").replace(/[{}]/g, "")}${marks}`);
      continue;
    }
    let m = CLASS.exec(text);
    if (m) {
      const [, what, l1, a1, id2, l2, made, over, above, brace] = m;
      const id = a1 ?? id2 ?? l1!;
      const label = l1 ?? l2 ?? id.replace(/^.*[.:](?=[^.:])/, "");
      const kind = /^abstract/i.test(what!) ? "abstract" : /^class$/i.test(what!) ? "" : /^enum$/i.test(what!) ? "enumeration" : what!.toLowerCase();
      say(`class ${ticked(id)}[${quoted(`${words(label)}${made && !label.includes("<") ? made : ""}`)}] {`);
      if (kind) say(`<<${kind}>>`);
      for (const [, name] of (over ?? "").matchAll(STEREOTYPE)) if (name) say(`<<${name}>>`);
      if (brace) open.push("class");
      else say("}");
      for (const [, how, names] of (above ?? "").matchAll(/(extends|implements)\s+(.+?)(?=\s+(?:extends|implements)\s|$)/gi)) {
        for (const name of names!.split(",")) later.push({ text: `${ticked(id)} ${/^extends$/i.test(how!) ? "--|>" : "..|>"} ${ticked(bare(name.replace(/<.*$/, "")))}`, line });
      }
      continue;
    }
    m = /^(?:package|namespace|folder|frame|rectangle|node|cloud|database|together)\b\s*(?:"([^"]*)"(?:\s+as\s+(\S+))?|([^\s{<#"]+)(?:\s+as\s+"([^"]*)")?)?[^{]*\{$/i.exec(text);
    if (m) {
      if (/^together\b/i.test(text)) open.push("none");
      else {
        open.push("frame");
        const id = m[2] ?? m[3] ?? m[1]!;
        say(`namespace ${quoted(id)}${m[1] ?? m[4] ? `[${quoted(words((m[1] ?? m[4])!))}]` : ""} {`);
      }
      continue;
    }
    const joined = joinedBy(text);
    if (joined) {
      const head = (raw: string, right: boolean) => {
        if (/[}{+#x]/.test(raw)) uml.notes.add("An end that isn't one of UML's own is drawn plain", line);
        const sign = raw.replace(/\^/g, right ? "|>" : "<|").replace(/[}{+#x]/g, "");
        return ["<|", "|>", "*", "o", "<", ">", "()"].includes(sign) ? sign : "";
      };
      const name = (raw: string) => ticked(bare(raw.replace(/::.*$/, "").replace(/(\w)<.*>$/, "$1")));
      if (/^\(/.test(joined.from) || /^\(/.test(joined.to)) {
        uml.notes.add("A class that belongs to a line isn't joined to it", line);
        continue;
      }
      say(`${name(joined.from)}${joined.fromEnd ? ` ${quoted(joined.fromEnd)}` : ""} ${head(joined.left, false)}${joined.stroke}${head(joined.right, true)}${joined.toEnd ? ` ${quoted(joined.toEnd)}` : ""} ${name(joined.to)}${joined.said ? ` : ${joined.said.replace(/;/g, "#59;")}` : ""}`);
      continue;
    }
    m = /^("[^"]*"|[^\s:"]+)\s*:\s*(.+)$/.exec(text);
    if (m) {
      say(`${ticked(bare(m[1]!))} : ${m[2]!}`);
      continue;
    }
    uml.notes.add(`Couldn't read "${text.slice(0, 60)}"`, line);
  }
  out.push(...later);
  for (const r of remarks) out.push({ text: `note ${r.about ? `for ${ticked(r.about)} ` : ""}${quoted(r.words)}`, line: r.line });
  return { ...readClasses(textOf(uml, { title, rows: [{ text: `direction ${across ? "LR" : "TB"}`, line: 1 }, ...out] }, "classDiagram")), what: "PlantUML class diagram" };
}

// ─── Tables ──────────────────────────────────────────────────────────────────

/** A space inside a type or a name, which Mermaid ends one at. */
const GAP = "\uE000";
const gapped = (text: string) => text.trim().replace(/\s*,\s*/g, ",").replace(/\s+/g, GAP);

export function readUmlTables(uml: UmlText): ImportedDiagram {
  const { title, across, rows, remarks } = gather(uml);
  const out: Array<{ text: string; line: number }> = [];
  let inside: { id: string; rows: Array<{ keys: string[]; must: boolean; name: string; type: string; line: number }>; keyed: number } | undefined;
  let framed = 0;
  const name = (raw: string) => quoted(bare(raw));
  /** What Mermaid can't leave unsaid, and was here: a key that isn't said to be required, an end with no count on it. */
  const loose = new Set<string>();
  let lines = 0;
  for (const { text, line } of unfolded(rows)) {
    if (inside) {
      if (text === "}") {
        const said = inside.rows.some((r) => r.keys.includes("PK"));
        inside.rows.forEach((r, i) => {
          // Above the first rule is what the table is known by.
          if (!said && i < inside!.keyed) r.keys.unshift("PK");
          if (!r.must) loose.add(`${inside!.id}/${i}`);
          out.push({ text: `${gapped(r.type) || GAP} ${gapped(r.name)}${r.keys.length ? ` ${r.keys.join(", ")}` : ""}${r.must ? ' "required"' : ""}`, line: r.line });
        });
        out.push({ text: "}", line });
        inside = undefined;
      } else if (/^(?:--|==|__|\.\.)/.test(text)) inside.keyed ||= inside.rows.length;
      else {
        const keys = [...text.matchAll(STEREOTYPE)].flatMap(([, s]) => (/^(?:pk|fk|uk)$/i.test(s!) ? [s!.toUpperCase()] : /^unique$/i.test(s!) ? ["UK"] : []));
        const m = /^([*#+-]?)\s*([^:]+?)\s*(?::\s*(.+))?$/.exec(text.replace(STEREOTYPE, "").trim());
        if (m) inside.rows.push({ keys, must: m[1] === "*", name: m[2]!, type: m[3] ?? "", line });
      }
      continue;
    }
    let m = /^(?:entity|class|table)\s+(?:"([^"]*)"(?:\s+as\s+([^\s{<#]+))?|([^\s{<#"]+)(?:\s+as\s+"([^"]*)")?)\s*(?:<<[^>]*>>\s*)*(?:#\S+)?\s*(\{)?$/i.exec(text);
    if (m) {
      const id = m[2] ?? m[3] ?? m[1]!;
      out.push({ text: `${quoted(id)}[${quoted(words(m[1] ?? m[4] ?? id))}]${m[5] ? " {" : ""}`, line });
      if (m[5]) inside = { id, rows: [], keyed: 0 };
      continue;
    }
    m = /^(?:package|namespace|folder|frame|rectangle|database)\s+(?:"([^"]*)"(?:\s+as\s+(\S+))?|([^\s{<#"]+))[^{]*\{$/i.exec(text);
    if (m) {
      framed += 1;
      out.push({ text: `subgraph ${quoted(m[2] ?? m[3] ?? m[1]!)}[${quoted(words(m[1] ?? m[3]!))}]`, line });
      continue;
    }
    if (text === "}" && framed) {
      framed -= 1;
      out.push({ text: "end", line });
      continue;
    }
    const joined = joinedBy(text);
    if (joined) {
      const end = (raw: string, right: boolean) => {
        const [many, none, one] = [/[{}]/.test(raw), raw.includes("o"), raw.includes("|")];
        const sign = many ? (none || !one ? "}o" : "}|") : none ? "|o" : "||";
        return right ? { "}o": "o{", "}|": "|{", "|o": "o|", "||": "||" }[sign]! : sign;
      };
      if (!joined.left) loose.add(`${lines}<`);
      if (!joined.right) loose.add(`${lines}>`);
      lines += 1;
      out.push({ text: `${name(joined.from)} ${end(joined.left, false)}${joined.stroke}${end(joined.right, true)} ${name(joined.to)} : ${quoted(joined.said || "relates")}`, line });
      continue;
    }
    uml.notes.add(`Couldn't read "${text.slice(0, 60)}"`, line);
  }
  if (remarks.length) uml.notes.add("A note on a table isn't brought in", remarks[0]!.line);
  const read = readEntities(textOf(uml, { title, rows: [...(across ? [{ text: "direction LR", line: 1 }] : []), ...out] }, "erDiagram"));
  if (read.kind !== "architecture") return read;
  const plain = (said: string | undefined) => said?.replace(/\uE000/g, " ").trim();
  const nodes = read.doc.nodes.map((n) => {
    if (!n.fields) return n;
    const fields = n.fields.map(({ type, required, ...f }, i) => ({ ...f, name: plain(f.name)!, ...(plain(type) ? { type: plain(type)! } : {}), ...(required && !loose.has(`${n.id}/${i}`) ? { required } : {}) }));
    return { ...n, fields };
  });
  const edges = read.doc.edges.map((e, i) => {
    const { startLabel, endLabel, ...rest } = e;
    return { ...rest, ...(startLabel && !loose.has(`${i}<`) ? { startLabel } : {}), ...(endLabel && !loose.has(`${i}>`) ? { endLabel } : {}) };
  });
  return { ...read, doc: { ...read.doc, nodes, edges }, what: "PlantUML entity diagram" };
}

// ─── States ──────────────────────────────────────────────────────────────────

export function readUmlStates(uml: UmlText): ImportedDiagram {
  const { title, across, rows, remarks } = gather(uml);
  const out: Array<{ text: string; line: number }> = [{ text: `direction ${across ? "LR" : "TB"}`, line: 1 }];
  const named = new Set<string>();
  /** `Playing[H]`, which is one of Playing's own. */
  const histories = new Map<string, string>();
  for (const { text: raw, line } of unfolded(rows)) {
    const say = (text: string) => out.push({ text, line });
    // A history is a state called that: the machine goes back to where it was. In a line's words it is a word.
    const text = raw.replace(/^[^:]*/, (ends) => ends.replace(/(?<!\w)(\w*)\[H(\*?)\]/g, (_, of = "", deep: string) => {
      const id = `${of}${of ? "_" : ""}history${deep ? "_deep" : ""}`;
      if (!named.has(id)) say(`state "${deep ? "H*" : "H"}" as ${id}`);
      named.add(id);
      if (of) histories.set(id, of);
      return id;
    }));
    if (/^(?:--|\|\|)$/.test(text)) {
      say("--");
      continue;
    }
    let m = /^state\s+(?:"([^"]*)"\s+as\s+([^\s{<#:]+)|([^\s{<#:"]+)(?:\s+as\s+"([^"]*)")?|"([^"]*)")\s*(?:<<\s*(\w+)\s*>>)?\s*(?:#[^\s{]+|##\S+)?\s*(?::\s*(.*?))?\s*(\{)?$/.exec(text);
    if (m) {
      const id = m[2] ?? m[3] ?? m[5]!.replace(/\W+/g, "_");
      const label = m[1] ?? m[4] ?? m[5] ?? (named.has(id) ? undefined : id);
      const what = /^(?:choice|fork|join)$/i.test(m[6] ?? "") ? ` <<${m[6]!.toLowerCase()}>>` : "";
      if (m[6] && !what) uml.notes.add(`A state marked <<${m[6]}>> is a plain state here`, line);
      say(`state ${label === undefined || what ? "" : `${quoted(words(label))} as `}${id}${what}${m[8] ? " {" : ""}`);
      named.add(id);
      if (m[7]) say(`${id} : ${m[7]}`);
      continue;
    }
    m = /^(\[\*\]|[^\s:<>-]+)\s*(-+(?:\[[^\]]*\])?(?:left|right|up|down|le|ri|do|[lrud])?-*>|<-+)\s*(\[\*\]|[^\s:]+)\s*(?::\s*(.*))?$/.exec(text);
    if (m) {
      const [from, to] = m[2]!.startsWith("<") ? [m[3]!, m[1]!] : [m[1]!, m[3]!];
      for (const id of [from, to]) if (id !== "[*]") named.add(id);
      say(`${from} --> ${to}${m[4] ? ` : ${m[4]}` : ""}`);
      continue;
    }
    m = /^([^\s:]+)\s*:\s*(.+)$/.exec(text);
    if (m) {
      // The first thing Mermaid's reader hears of a state is its name; here it already has one.
      if (!named.has(m[1]!) || !out.some((r) => r.text.includes(`" as ${m![1]}`))) say(`state ${quoted(m[1]!)} as ${m[1]}`);
      named.add(m[1]!);
      say(`${m[1]} : ${m[2]}`);
      continue;
    }
    if (text === "}") say(text);
    else uml.notes.add(`Couldn't read "${text.slice(0, 60)}"`, line);
  }
  for (const r of remarks) out.push({ text: r.about ? `note right of ${r.about} : ${r.words.replace(/;/g, "#59;").replace(/\n/g, "<br/>")}` : `note ${quoted(r.words)}`, line: r.line });
  const read = readStates(textOf(uml, { title, rows: out }, "stateDiagram-v2"));
  if (read.kind !== "architecture") return read;
  const all = read.doc.nodes;
  const home = (of: string | undefined) => {
    const frame = all.find((n) => n.id === of && n.kind === "state-frame");
    return frame && (all.find((n) => n.parentId === frame.id && n.kind === "group") ?? frame).id;
  };
  const nodes = all.map((n) => (home(histories.get(n.id)) ? { ...n, parentId: home(histories.get(n.id))! } : n));
  return { ...read, doc: { ...read.doc, nodes }, what: "PlantUML state diagram" };
}

// ─── Mind maps and work breakdowns ───────────────────────────────────────────

/** What this package calls a tree that PlantUML has no form of its own for, in a comment at its top. */
export const TREE_REMARKS: Readonly<Record<string, string>> = { "a fishbone": "ishikawa", "an organisation chart": "orgchart" };

export function readUmlTree(uml: UmlText, breakdown: boolean): ImportedDiagram {
  const rows: Array<{ text: string; line: number; indent: number }> = [];
  const comments = [...uml.comments];
  const alias = new Map<string, string>();
  const across: Array<{ from: string; to: string; line: number }> = [];
  let title: string | undefined;
  let open: { at: number; words: string[]; line: number } | undefined;
  let skip: RegExp | undefined;
  const add = (at: number, said: string, line: number) => {
    const named = /^([\s\S]*?)\s+as\s+(\w+)$/.exec(said);
    const label = words((named ? named[1]! : said).replace(/\s*<<[^>]*>>\s*$/, ""));
    if (named) alias.set(named[2]!, label);
    rows.push({ text: `t${rows.length}[${quoted(label)}]`, line, indent: at });
    return label;
  };
  for (const { text, line, indent } of uml.rows) {
    if (skip) {
      if (skip.test(text)) skip = undefined;
      continue;
    }
    if (open) {
      const closed = /;\s*(?:<<[^>]*>>)?$/.test(text);
      open.words.push(closed ? text.replace(/;\s*(?:<<[^>]*>>)?$/, "") : text);
      if (closed) {
        add(open.at, open.words.join("\\n"), open.line);
        open = undefined;
      }
      continue;
    }
    if (/^<style>/i.test(text)) {
      skip = /<\/style>$/i;
      continue;
    }
    let m = /^title\s+(.+)$/i.exec(text);
    if (m) {
      title = words(m[1]!);
      continue;
    }
    if (DRESS.test(text)) continue;
    m = /^([*+\-#]+)(?:\[#?[^\]]*\])?(?:\((\w+)\))?_?[<>]?\s*(:)?\s*(.*)$/.exec(text);
    const link = /^(\w+)\s+[-.]+(?:\[[^\]]*\])?(?:left|right|up|down)?[-.]*>?>?\s+(\w+)/.exec(text);
    if (m && !link) {
      // The marks say how deep it is; where there is one of them, how far in it stands does.
      const at = m[1]!.length * 100 + indent;
      if (m[3] && !/;\s*(?:<<[^>]*>>)?$/.test(m[4]!)) open = { at, words: [m[4]!], line };
      else {
        const label = add(at, m[3] ? m[4]!.replace(/;\s*(?:<<[^>]*>>)?$/, "") : m[4]!, line);
        if (m[2]) alias.set(m[2], label);
      }
      continue;
    }
    if (link) across.push({ from: link[1]!, to: link[2]!, line });
    else uml.notes.add(`Couldn't read "${text.slice(0, 60)}"`, line);
  }
  for (const { from, to, line } of across) {
    if (alias.has(from) && alias.has(to)) comments.push({ text: `${alias.get(from)} -> ${alias.get(to)}`, line });
    else uml.notes.add("A line between two parts isn't brought in", line);
  }
  const kind = comments.flatMap((c) => lookup(TREE_REMARKS, c.text) ?? [])[0] ?? "mindmap";
  return { ...readTree(textOf({ ...uml, comments }, { title, rows }, kind)), what: breakdown ? "PlantUML work breakdown" : "PlantUML mind map" };
}

// ─── Use cases, components, a deployment ─────────────────────────────────────

/** What each keyword's box is here, and what it is with other boxes in it. */
const KEYWORDS: Readonly<Record<string, readonly [box: string, frame: string]>> = {
  actor: ["actor", "group"],
  person: ["actor", "group"],
  usecase: ["uml-usecase", "group"],
  component: ["uml-component", "uml-component"],
  interface: ["uml-interface", "group"],
  circle: ["uml-interface", "group"],
  node: ["uml-node", "uml-node"],
  artifact: ["uml-artifact", "group"],
  file: ["uml-artifact", "group"],
  package: ["uml-package", "uml-package"],
  folder: ["uml-package", "uml-package"],
  database: ["database", "group"],
  storage: ["database", "group"],
  queue: ["queue", "group"],
  cloud: ["external", "group"],
  rectangle: ["service", "group"],
  card: ["service", "group"],
  frame: ["service", "group"],
  agent: ["service", "group"],
  boundary: ["service", "group"],
  control: ["service", "group"],
  entity: ["database", "group"],
  collections: ["database", "group"],
  hexagon: ["service", "group"],
  stack: ["service", "group"],
  label: ["text", "group"],
};
const DECLARED = /* @__PURE__ */ new RegExp(`^(${Object.keys(KEYWORDS).join("|")})\\/?\\s+(?:"([^"]*)"(?:\\s+as\\s+([^\\s{<#]+))?|(\\([^)]*\\)|\\[[^\\]]*\\]|:[^:]+:|[^\\s{<#"]+)(?:\\s+as\\s+("[^"]*"|\\([^)]*\\)|\\[[^\\]]*\\]|[^\\s{<#]+))?)\\s*((?:<<[^>]*>>\\s*)*)(?:#[^\\s{]+)?\\s*(\\{)?$`, "i");
/** "(Buy a ticket)", "[Web shop]", ":Customer:" and "() Payments", each on its own or `as` a name. */
const SHAPED = /^(\([^)]+\)\/?|\[[^\]]+\]|:[^:]+:\/?|\(\)\s*(?:"[^"]*"|[^\s"]+))\s*(?:as\s+(\([^)]*\)|"[^"]*"|\S+))?\s*((?:<<[^>]*>>\s*)*)(?:#\S+)?$/;

export function readUmlBoxes(uml: UmlText): ImportedDiagram {
  const { title, across, rows, remarks } = gather(uml);
  interface Box {
    id: string;
    label: string;
    kind: string;
    parentId: string | null;
    description?: string;
    tags?: string[];
  }
  const boxes = new Map<string, Box>();
  const edges: Array<Record<string, unknown>> = [];
  const open: Array<string | null> = [];
  const within = () => [...open].reverse().find((id) => id !== null) ?? null;
  const ids = new Ids();
  /** What a box was written as, and the name it has here. */
  const known = new Map<string, string>();
  const unshaped = (raw: string): { name: string; kind?: string } => {
    const said = raw.trim();
    const m = /^\(\)\s*([\s\S]+)$/.exec(said);
    if (m) return { name: bare(m[1]!), kind: "uml-interface" };
    if (/^\(.*\)\/?$/s.test(said)) return { name: said.replace(/^\(|\)\/?$/g, "").trim(), kind: "uml-usecase" };
    if (/^\[.*\]$/s.test(said)) return { name: said.slice(1, -1).trim(), kind: "uml-component" };
    if (/^:.*:\/?$/s.test(said)) return { name: said.replace(/^:|:\/?$/g, "").trim(), kind: "actor" };
    return { name: bare(said) };
  };
  const declare = (key: string, raw: string, kind: string, over = ""): Box => {
    // What it says under its name is in smaller letters: `react/plantuml.ts` writes it so, as many people do.
    const small = /^([\s\S]*?)\s*(?:\\n|\n)\s*<size:\d+>\s*([\s\S]*?)\s*(?:<\/size>)?$/.exec(raw);
    const label = words(small ? small[1]! : raw);
    const had = boxes.get(known.get(key) ?? "");
    const tags = [...over.matchAll(STEREOTYPE)].flatMap(([, s]) => (s ? [words(s)] : []));
    if (had) return Object.assign(had, { label, kind, parentId: within(), ...(tags.length ? { tags } : {}) });
    const id = ids.take(key.replace(/[^\p{L}\p{N}_.-]+/gu, "-").replace(/^-+|-+$/g, "") || "box");
    known.set(key, id);
    // Its other name says it too: "(Buy a ticket)" of one declared `as buy`.
    if (!known.has(label)) known.set(label, id);
    const box = { id, label, kind, parentId: within(), ...(small ? { description: words(small[2]!).replace(/\s*\n\s*/g, " ") } : {}), ...(tags.length ? { tags } : {}) };
    boxes.set(id, box);
    return box;
  };
  const end = (raw: string): string => {
    const { name, kind } = unshaped(raw);
    return known.get(name) ?? declare(name, name, kind ?? "service").id;
  };
  for (const { text: raw, line } of unfolded(rows)) {
    // "[Orders] <<Java>> as orders" and "[Orders] as orders <<Java>>" are both written.
    const text = raw.replace(/^(\[[^\]]+\]|\([^)]+\)|:[^:]+:)\s*(<<[^>]*>>)\s*(as\s+\S+)$/, "$1 $3 $2");
    if (text === "}") {
      open.pop();
      continue;
    }
    if (/^together\b.*\{$/i.test(text) || /^skinparam\b/i.test(text)) {
      open.push(null);
      continue;
    }
    let m = DECLARED.exec(text);
    if (m) {
      const [, word, l1, a1, first, second, over, brace] = m;
      const [box, frame] = KEYWORDS[word!.toLowerCase()]!;
      const [one, two] = [first === undefined ? undefined : unshaped(first), second === undefined ? undefined : unshaped(second)];
      // `usecase (Buy a ticket) as buy` and `usecase buy as "Buy a ticket"`: the quoted or the shaped one is its name.
      const named = l1 !== undefined ? { key: a1 ?? l1, label: l1 } : two ? (/^["([]/.test(second!) && !one!.kind ? { key: one!.name, label: two.name } : { key: two.name, label: one!.name }) : { key: one!.name, label: one!.name };
      const kind = brace ? (frame === "group" ? "group" : (frameKindOf(frame) ?? "group")) : box;
      const made = declare(named.key, named.label, kind, over);
      if (brace) open.push(made.id);
      continue;
    }
    m = SHAPED.exec(text);
    if (m) {
      const { name, kind } = unshaped(m[1]!);
      declare(m[2] ? unshaped(m[2]).name : name, name, kind!, m[3]);
      continue;
    }
    const joined = joinedBy(text);
    if (joined) {
      const [a, b] = [end(joined.from), end(joined.to)];
      const over = [...joined.said.matchAll(STEREOTYPE)].map(([, s]) => s!.toLowerCase());
      const label = words(joined.said.replace(STEREOTYPE, ""));
      const plain = over.length ? label : label.toLowerCase();
      const [left, right] = [joined.left, joined.right];
      const back = !!left && !right;
      const relation =
        over.includes("include") || over.includes("includes") || (joined.stroke === ".." && /^includes?$/.test(plain)) ? "uml-include"
        : over.includes("extend") || over.includes("extends") || (joined.stroke === ".." && /^extends?$/.test(plain)) ? "uml-extend"
        : over.includes("deploy") ? "uml-deploy"
        : /\||\^/.test(left + right) ? (joined.stroke === ".." ? "uml-realization" : "uml-generalization")
        : /\*/.test(left + right) ? "uml-composition"
        : /o/.test(left + right) ? "uml-aggregation"
        : joined.stroke === ".." && !!left !== !!right ? "uml-dependency"
        : undefined;
      // The whole is where the diamond is, and the line runs from it; a triangle is where the line runs to.
      const whole = relation === "uml-composition" || relation === "uml-aggregation";
      const flip = whole ? !left : back;
      const { startLabel: _s, endLabel: _e, ...dress } = relation ? relationDressing(METHOD_RELATION_KINDS[relation]!) : { style: joined.stroke === ".." ? ("dashed" as const) : ("solid" as const) };
      const [near, far] = flip ? [joined.toEnd, joined.fromEnd] : [joined.fromEnd, joined.toEnd];
      edges.push({
        id: `r${edges.length + 1}`,
        source: flip ? b : a,
        target: flip ? a : b,
        ...dress,
        label: relation === "uml-include" || relation === "uml-extend" ? (over.length ? label : "") || `«${relation.slice(4)}»` : label,
        ...(relation ? { relation } : { direction: left && right ? "both" : left || right ? "forward" : "none" }),
        ...(near ? { startLabel: words(near) } : {}),
        ...(far ? { endLabel: words(far) } : {}),
      });
      continue;
    }
    uml.notes.add(`Couldn't read "${text.slice(0, 60)}"`, line);
  }
  const nodes: unknown[] = [...boxes.values()];
  const count = { boxes: [...boxes.values()].filter((b) => b.kind !== "group" && !b.kind.endsWith("-frame")).length };
  for (const { about, words: said } of remarks) {
    const id = ids.take("note");
    const on = about ? (known.get(unshaped(about).name) ?? null) : null;
    nodes.push({ id, label: said, kind: "uml-note", parentId: on ? boxes.get(on)!.parentId : null });
    if (on) edges.push({ id: `r${edges.length + 1}`, source: id, target: on, label: "", relation: "uml-anchor", style: "dotted", direction: "none" });
  }
  const useCases = [...boxes.values()].some((b) => b.kind === "uml-usecase");
  const doc = madeOf({ comments: [...uml.comments], notes: uml.notes, ...(title ? { title } : {}) }, { nodes, edges, ...(across && !useCases ? { settings: { layout: { direction: "right" } } } : {}) });
  const lines = edges.filter((e) => e.relation !== "uml-anchor").length;
  return {
    kind: "architecture",
    doc,
    what: useCases ? "PlantUML use case diagram" : "PlantUML component diagram",
    said: counted(["box", count.boxes], ["frame", boxes.size - count.boxes], ["line", lines], ["note", remarks.length]),
    notes: uml.notes.list,
  };
}
