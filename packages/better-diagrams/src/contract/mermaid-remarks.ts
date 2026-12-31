/**
 * mermaid-remarks.ts — what a diagram says and Mermaid has no words for,
 * written as comments under it.
 *
 * Mermaid passes over a comment, a person can read one, and the reader here
 * takes them back, so a diagram that goes out as Mermaid comes in again as the
 * same one:
 *
 *     %% kind of orders, stock: database
 *     %% relation of ask -> start: bpmn-message
 *     %% date of w3: 2026-11-30
 *     %% row 2 of orders: name=total; type=decimal(10, 2); required
 *     %% box selling: Selling
 *     %% group of orders, lines: selling
 *     %% data of load: status=running; attempts=2
 *     %% setting taskStates: ["todo","build","shipped"]
 *     %% inside Billing: Invoices, Reminders
 *
 * A sequence diagram's are of somebody in it, or of a message by its place:
 *
 *     %% team of api, worker: Payments
 *     %% date of message 4: 2027-01-02
 *
 * A box goes by the id it has in the diagram, a line by its two ends, with a
 * number after them when there are several (`a -> b #2`). "-" is nothing.
 * What is inside a box is only named: it is a diagram of its own.
 *
 * Both halves are here. What to say is `export/mermaid-facts.ts`'s to find.
 */
type Row = Record<string, unknown>;
export interface RemarkedNode extends Row {
  id: string;
  parentId?: string | null;
}
export interface RemarkedEdge extends Row {
  source: string;
  target: string;
}

/** How a fact is written: words, a number, a flag, a list of words, a few named values, or as JSON. */
type Form = "words" | "number" | "flag" | "list" | "values" | "json";

/** What is said of a box beside its place and its looks, in the order it is said. `group` is what it is in. */
export const NODE_FACTS: Readonly<Record<string, Form>> = {
  kind: "words", label: "words", description: "words", icon: "words", status: "words", tags: "list", axes: "json", at: "values", attached: "values", markers: "list", date: "words", startDate: "words", done: "flag", stage: "words", priority: "words", progress: "number", storyPoints: "number", capacity: "number", team: "words", assignees: "list", states: "list", gates: "json", threats: "json", baseline: "values", providers: "list", url: "words", links: "json", outside: "words", trustBoundary: "flag", data: "values",
};
export const EDGE_FACTS: Readonly<Record<string, Form>> = {
  relation: "words", label: "words", direction: "words", style: "words", startHead: "words", endHead: "words", startLabel: "words", endLabel: "words", startField: "words", endField: "words", seq: "number", tech: "words", dependency: "words", lag: "number", threats: "json", date: "words", secondary: "flag", providers: "list", data: "values",
};
/** What is said of the whole diagram: how a plan is counted and how it is laid out. Its colours, its rules for them and its legend are left out, as a box's are. */
export const DIAGRAM_SETTINGS = ["arrange", "layout", "directed", "contextMap", "roadmap", "notation", "taskStates", "capacity", "baseline", "dataFields", "inferBoundary"] as const;
/** What a sequence diagram's own lines don't say, of somebody in it. */
export const PARTICIPANT_FACTS: Readonly<Record<string, Form>> = { description: "words", team: "words", status: "words", date: "words" };
/** And of a message. */
export const MESSAGE_FACTS: Readonly<Record<string, Form>> = { date: "words" };
/** What is said of a row. */
export const ROW_FACTS: Readonly<Record<string, Form>> = { name: "words", type: "words", key: "words", required: "flag", unique: "flag", derived: "flag", tags: "list", description: "words" };

const NONE = "-";
/** One line, with no brace: Mermaid reads one in a comment as the start of something. */
const encode = (text: string): string => text.trim().replace(/#(?=\w+;)/g, "#35;").replace(/\{/g, "#123;").replace(/\}/g, "#125;").replace(/\s*\n\s*/g, "<br/>").replace(/\s+/g, " ");
const decode = (text: string): string => text.trim().replace(/<br\/>/g, "\n").replace(/#(123|125|35|44|59);/g, (_, code: string) => String.fromCharCode(Number(code)));

const parsed = (json: string): unknown => {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
};
/** The values of a box's own data that are one word or number each. What a program keeps there in lists and trees is the program's. */
export const plainValues = (row: Row): Row => Object.fromEntries(Object.entries(row).filter(([k, v]) => /^[\w$.-]+$/.test(k) && (typeof v === "string" || typeof v === "number" || typeof v === "boolean")));

const writeOne = (value: unknown, form: Form): string => {
  if (value === undefined || value === null || value === "" || value === false) return NONE;
  if (form === "json") return encode(JSON.stringify(value));
  if (form === "list") return (value as unknown[]).map((v) => encode(String(v)).replace(/,/g, "#44;")).join(", ") || NONE;
  if (form === "values") {
    const pairs = Object.entries(plainValues(value as Row)).map(([k, v]) => {
      // "5" in quotes is the word, and 5 the number.
      const words = typeof v === "string" && (/^(?:true|false|)$|^"/.test(v) || Number.isFinite(Number(v))) ? JSON.stringify(v) : String(v);
      return `${k}=${encode(words).replace(/;(?=\s|$)/g, "#59;")}`;
    });
    return pairs.join("; ") || NONE;
  }
  const said = encode(String(value));
  return said === NONE ? "#45;" : said;
};
const readOne = (text: string, form: Form): unknown => {
  const said = text.trim();
  if (said === NONE || !said) return undefined;
  if (said === "#45;") return NONE;
  if (form === "number") return Number(said);
  if (form === "flag") return true;
  if (form === "list") return said.split(/,\s*/).map(decode);
  if (form === "json") return parsed(decode(said));
  if (form === "values") return Object.fromEntries(said.split(/;\s+/).map((pair) => {
    const at = pair.indexOf("=");
    const value = decode(pair.slice(at + 1));
    if (/^".*"$/s.test(value)) return [pair.slice(0, at), parsed(value) ?? value];
    return [pair.slice(0, at), value === "true" || value === "false" ? value === "true" : value !== "" && Number.isFinite(Number(value)) ? Number(value) : value];
  }));
  return decode(said);
};

/** `kind of a, b: database`, one line for all that share a value. */
export function sayFacts(facts: ReadonlyArray<{ of: string; fact: string; value: unknown; form: Form }>): string[] {
  const lines = new Map<string, { fact: string; value: string; of: string[] }>();
  for (const { of, fact, value, form } of facts) {
    const said = writeOne(value, form);
    const key = `${fact}\0${said}`;
    const had = lines.get(key);
    if (had) had.of.push(of);
    else lines.set(key, { fact, value: said, of: [of] });
  }
  return [...lines.values()].map(({ fact, value, of }) => `%% ${fact} of ${of.join(", ")}: ${value}`);
}
export const sayRow = (of: string, n: number, row: Row): string =>
  `%% row ${n} of ${of}: ${Object.entries(ROW_FACTS)
    .flatMap(([fact, form]) => {
      const said = writeOne(row[fact], form);
      return said === NONE ? [] : [form === "flag" ? fact : `${fact}=${said.replace(/;(?=\s|$)/g, "#59;")}`];
    })
    .join("; ")}`;
export const saySetting = (key: string, value: unknown): string => `%% setting ${key}: ${writeOne(value, "json")}`;
/** The settings said in a diagram's comments. */
export function readSettings(comments: ReadonlyArray<{ text: string }>): Row {
  const said: Row = {};
  for (const { text } of comments) {
    const m = /^setting (\w+): (.*)$/.exec(text);
    if (m && (DIAGRAM_SETTINGS as readonly string[]).includes(m[1]!)) said[m[1]!] = readOne(m[2]!, "json");
  }
  return said;
}
/** What a diagram says of itself, for a form with no place for it. */
export const DIAGRAM_WORDS = ["title", "description"] as const;
export const sayOfDiagram = (key: (typeof DIAGRAM_WORDS)[number], value: string): string => `%% ${key}: ${encode(value) || NONE}`;
/** The title and the description said in a diagram's comments. */
export function readOfDiagram(comments: ReadonlyArray<{ text: string }>): { title?: string; description?: string } {
  const said: { title?: string; description?: string } = {};
  for (const { text } of comments) {
    const m = /^(title|description): (.*)$/.exec(text);
    const value = m && readOne(m[2]!, "words");
    if (typeof value === "string") said[m![1] as (typeof DIAGRAM_WORDS)[number]] = value;
  }
  return said;
}
export const sayRows = (of: string, n: number): string => `%% rows of ${of}: ${n}`;
export const sayBox = (id: string, label: string): string => `%% box ${id}: ${encode(label) || NONE}`;
export const sayLine = (ends: string, label: string): string => `%% line ${ends}: ${encode(label) || NONE}`;
export const sayNo = (what: "box" | "line", of: readonly string[]): string[] => (of.length ? [`%% no ${what} ${of.join(", ")}`] : []);
export const sayInside = (label: string, names: readonly string[]): string => `%% inside ${encode(label)}: ${names.map((n) => encode(n).replace(/,/g, "")).join(", ")}`;

/** A line by its ends: "a -> b", and "a -> b #2" for the second of several. */
export function endsOf(edges: readonly RemarkedEdge[]): (edge: RemarkedEdge) => string {
  const nth = new Map<RemarkedEdge, string>();
  const count = new Map<string, number>();
  for (const e of edges) {
    const ends = `${e.source} -> ${e.target}`;
    const n = (count.get(ends) ?? 0) + 1;
    count.set(ends, n);
    nth.set(e, n > 1 ? `${ends} #${n}` : ends);
  }
  return (edge) => nth.get(edge)!;
}

/** Facts of a sequence diagram's participants by id, and of its messages by their place. */
export function readSequenceFacts(comments: ReadonlyArray<{ text: string }>): Array<{ of: string | number; fact: string; value: string }> {
  return comments.flatMap(({ text }) => {
    const m = /^(\w+) of (.+?): (.*)$/.exec(text);
    if (!m) return [];
    return m[2]!.split(/,\s*/).flatMap((name) => {
      const nth = /^message (\d+)$/.exec(name);
      const form = (nth ? MESSAGE_FACTS : PARTICIPANT_FACTS)[m[1]!];
      const value = form && readOne(m[3]!, form);
      return typeof value === "string" ? [{ of: nth ? Number(nth[1]) - 1 : name.trim(), fact: m[1]!, value }] : [];
    });
  });
}

/**
 * The remarks in a diagram's comments, laid on what the reader made of the
 * rest: the lists are changed as they stand, in the order things were said.
 * Answers what is inside the boxes, which only a person can act on.
 */
export function applyRemarks(comments: ReadonlyArray<{ text: string; line: number }>, nodes: RemarkedNode[], edges: RemarkedEdge[], dress: (relation: string) => Row): Array<{ label: string; names: string; line: number }> {
  const inside: Array<{ label: string; names: string; line: number }> = [];
  const node = (id: string) => nodes.find((n) => n.id === id);
  /** Lines go by the ends they had when the first remark was read: taking one away doesn't rename the rest. */
  let named: Map<string, RemarkedEdge> | undefined;
  const line = (ends: string) => {
    if (!named) {
      const say = endsOf(edges);
      named = new Map(edges.map((e) => [say(e), e]));
    }
    return named.get(ends);
  };
  const each = (list: string) => list.split(/,\s*/).map((s) => s.trim()).filter(Boolean);
  for (const { text, line: at } of comments) {
    let m = /^box (\S+): (.*)$/.exec(text);
    if (m) {
      if (!node(m[1]!)) nodes.push({ id: m[1]!, label: (readOne(m[2]!, "words") as string | undefined) ?? "", kind: "group", parentId: null });
      continue;
    }
    m = /^line (.+? -> \S+(?: #\d+)?): (.*)$/.exec(text);
    if (m) {
      if (line(m[1]!)) continue;
      const [source, target] = m[1]!.replace(/ #\d+$/, "").split(" -> ") as [string, string];
      if (!node(source) || !node(target)) continue;
      const edge = { id: `r${edges.length + 1}-${source}-${target}`, source, target, label: (readOne(m[2]!, "words") as string | undefined) ?? "" };
      edges.push(edge);
      named!.set(m[1]!, edge);
      continue;
    }
    m = /^no (box|line) (.+)$/.exec(text);
    if (m) {
      for (const name of each(m[2]!)) {
        if (m[1] === "box") {
          const n = nodes.findIndex((x) => x.id === name);
          if (n < 0) continue;
          for (const child of nodes) if (child.parentId === name) child.parentId = nodes[n]!.parentId ?? null;
          nodes.splice(n, 1);
          line("");
          for (let i = edges.length - 1; i >= 0; i--) if (edges[i]!.source === name || edges[i]!.target === name) edges.splice(i, 1);
        } else {
          const e = line(name);
          if (e && edges.includes(e)) edges.splice(edges.indexOf(e), 1);
        }
      }
      continue;
    }
    m = /^row (\d+) of (\S+): (.+)$/.exec(text);
    if (m) {
      const of = node(m[2]!);
      if (!of) continue;
      const row: Row = {};
      for (const part of m[3]!.split(/;\s+/)) {
        const cut = part.indexOf("=");
        const fact = cut < 0 ? part.trim() : part.slice(0, cut);
        if (ROW_FACTS[fact]) row[fact] = cut < 0 ? true : readOne(part.slice(cut + 1), ROW_FACTS[fact]!);
      }
      const rows = ((of.fields as Row[] | undefined) ?? []).slice();
      rows[Math.min(rows.length, Number(m[1]) - 1)] = { id: String(row.name ?? ""), ...row };
      of.fields = rows;
      continue;
    }
    m = /^rows of (\S+): (\d+)$/.exec(text);
    if (m) {
      const of = node(m[1]!);
      if (of) of.fields = ((of.fields as Row[] | undefined) ?? []).slice(0, Number(m[2]));
      continue;
    }
    m = /^inside (.+?): (.+)$/.exec(text);
    if (m) {
      inside.push({ label: decode(m[1]!), names: decode(m[2]!), line: at });
      continue;
    }
    m = /^(\w+) of (.+?): (.*)$/.exec(text);
    if (!m) continue;
    const [, fact, of, value] = m as unknown as [string, string, string, string];
    for (const name of each(of)) {
      if (name.includes(" -> ")) {
        const e = line(name);
        if (!e || !EDGE_FACTS[fact]) continue;
        const said = readOne(value, EDGE_FACTS[fact]!);
        if (fact === "relation" && typeof said === "string") Object.assign(e, dress(said));
        if (fact === "data") e.data = { ...(e.data as Row | undefined), ...(said as Row | undefined) };
        else if (said === undefined) delete e[fact];
        else e[fact] = said;
        continue;
      }
      const n = node(name);
      if (!n) continue;
      if (fact === "group") n.parentId = (readOne(value, "words") as string | undefined) ?? null;
      else if (NODE_FACTS[fact]) {
        const said = readOne(value, NODE_FACTS[fact]!);
        // A program's lists and trees there, if the reader made any, stay.
        if (fact === "data") n.data = { ...(n.data as Row | undefined), ...(said as Row | undefined) };
        else if (said !== undefined) n[fact] = said;
        else if (fact === "label" || fact === "description") n[fact] = "";
        else delete n[fact];
      }
    }
  }
  return inside;
}
