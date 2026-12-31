/**
 * threats.ts — what can go wrong at a box or on a line, and what was done about it.
 *
 * A threat model is a list as much as a drawing: each threat is found
 * somewhere, is of a kind (STRIDE's six, or a word of the author's), and is
 * open until somebody says how it is dealt with. The list is on the element it
 * was found at, `threats`, so it moves, is copied and is deleted with it. A
 * document that only tagged an element with STRIDE's names ("tampering") says
 * the same, less exactly: those are read as open threats, and left as they are.
 *
 * Zero dependencies, like everything in the contract.
 */
import type { ResolvedNodeStyle, StyleLegendEntry, StyleRuleMatches } from "./style-rules";

/** STRIDE's six kinds of threat, by the word each is stored as. */
export const STRIDE_THREATS = {
  spoofing: "Spoofing",
  tampering: "Tampering",
  repudiation: "Repudiation",
  "information-disclosure": "Information disclosure",
  "denial-of-service": "Denial of service",
  "elevation-of-privilege": "Elevation of privilege",
} as const;

/** How bad it would be, the least first. */
export const THREAT_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export type ThreatSeverity = (typeof THREAT_SEVERITIES)[number];

/** What was decided about one that isn't open: something was done against it, or it is lived with. */
export const THREAT_STATUSES = ["mitigated", "accepted"] as const;
export type ThreatStatus = (typeof THREAT_STATUSES)[number];

export interface Threat {
  /** Its kind: one of STRIDE's, or a word of the author's ("linkability"). */
  type: string;
  /** What could happen, in a sentence. */
  text?: string;
  /** How bad it would be. */
  severity?: ThreatSeverity;
  /** What was decided about it. Absent: it is open. */
  status?: ThreatStatus;
  /** What was done against it, or why it is accepted. */
  answer?: string;
}

const THREAT_KEY_MAP: Record<keyof Threat, true> = { type: true, text: true, severity: true, status: true, answer: true };
/** What a threat may say, for whoever reports a key that nothing reads. */
export const THREAT_KEYS: readonly string[] = Object.keys(THREAT_KEY_MAP);

/** How many threats one element keeps, and how long each of its words runs. */
export const MAX_THREATS = 40;
export const MAX_THREAT_TEXT = 500;
const MAX_TYPE = 60;

/** What carries threats: a box or a line. Only a box has tags. */
export interface ThreatBearer {
  threats?: readonly Threat[];
  tags?: readonly string[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const flat = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max).trim() : "");

/** The other names STRIDE's threats go by, a single letter among them. */
const ALIASES: Readonly<Record<string, string>> = {
  s: "spoofing", t: "tampering", r: "repudiation", i: "information-disclosure", d: "denial-of-service", e: "elevation-of-privilege",
  dos: "denial-of-service", "info-disclosure": "information-disclosure", "information-leak": "information-disclosure", "privilege-escalation": "elevation-of-privilege", "escalation-of-privilege": "elevation-of-privilege",
};
/** The words others keep for what became of a threat. */
const STATUS_WORDS: Readonly<Record<string, ThreatStatus>> = {
  mitigated: "mitigated", accepted: "accepted", closed: "mitigated", done: "mitigated", fixed: "mitigated", resolved: "mitigated", eliminated: "mitigated", transferred: "accepted", "not-applicable": "accepted", "n/a": "accepted",
};

const slug = (word: string) => word.toLowerCase().replace(/[\s_]+/g, "-");

/** A kind of threat as it is stored: STRIDE's by its own word, another as it was written. */
export function threatType(raw: unknown): string {
  const word = flat(raw, MAX_TYPE);
  const key = slug(word);
  return Object.hasOwn(STRIDE_THREATS, key) ? key : Object.hasOwn(ALIASES, key) ? ALIASES[key]! : word;
}

/** What a kind of threat is called. */
export const threatName = (type: string): string => (Object.hasOwn(STRIDE_THREATS, type) ? STRIDE_THREATS[type as keyof typeof STRIDE_THREATS] : type.charAt(0).toUpperCase() + type.slice(1));

/** One threat as stored, or null when nothing says what it is. A bare word is one of that kind. */
function threatOf(raw: unknown): Threat | null {
  if (typeof raw === "string") return threatType(raw) ? { type: threatType(raw) } : null;
  if (!isRecord(raw)) return null;
  const type = threatType(raw.type);
  const text = flat(raw.text, MAX_THREAT_TEXT);
  if (!type && !text) return null;
  const severity = THREAT_SEVERITIES.find((s) => s === flat(raw.severity, 20).toLowerCase());
  const said = slug(flat(raw.status, 40));
  const status = Object.hasOwn(STATUS_WORDS, said) ? STATUS_WORDS[said] : undefined;
  const answer = flat(raw.answer, MAX_THREAT_TEXT);
  return { type: type || "Other", ...(text ? { text } : {}), ...(severity ? { severity } : {}), ...(status ? { status } : {}), ...(answer ? { answer } : {}) };
}

/** Coerce an element's `threats`. Two that say the same are one. */
export function validateThreats(raw: unknown): Threat[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Threat[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (out.length >= MAX_THREATS) break;
    const threat = threatOf(item);
    const key = threat && `${threat.type}\n${threat.text ?? ""}`;
    if (!threat || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(threat);
  }
  return out.length ? out : undefined;
}

/** The tags of an element that name one of STRIDE's threats, which its list doesn't speak of. */
export function threatTags(el: ThreatBearer): string[] {
  const listed = new Set(el.threats?.map((t) => t.type));
  return (el.tags ?? []).filter((tag) => Object.hasOwn(STRIDE_THREATS, tag) && !listed.has(tag));
}

/** Everything that threatens an element: its list, then what it is only tagged with. */
export function threatsOf(el: ThreatBearer): Threat[] {
  const tagged = el.tags?.length ? threatTags(el) : [];
  if (!tagged.length) return el.threats ? [...el.threats] : [];
  return [...(el.threats ?? []), ...tagged.map((type) => ({ type }))];
}

/** Which of STRIDE's threats an element is usually asked about, by what it is in a data flow diagram. */
export function usualThreats(kind: string | undefined): Array<keyof typeof STRIDE_THREATS> {
  // Something outside can be somebody else, and can deny what it did. Data at
  // rest and on its way can be read, changed or kept from whoever needs it.
  if (kind === "dfd-entity" || kind === "actor" || kind === "external") return ["spoofing", "repudiation"];
  if (kind === "dfd-store" || kind === "database" || kind === "storage" || kind === "table") return ["tampering", "repudiation", "information-disclosure", "denial-of-service"];
  if (kind === "line") return ["tampering", "information-disclosure", "denial-of-service"];
  return Object.keys(STRIDE_THREATS) as Array<keyof typeof STRIDE_THREATS>;
}

/** The colours of the two marks: some are open, and all are dealt with. */
export const THREAT_OPEN_COLOR = "#e11d48";
export const THREAT_SETTLED_COLOR = "#16a34a";

export interface ThreatMark {
  open: number;
  total: number;
  /** "2 threats open", "1 of 3 threats open", "3 threats settled". */
  text: string;
  color: string;
}

/** What an element's mark says, or nothing where nothing threatens it. */
export function threatMark(el: ThreatBearer): ThreatMark | undefined {
  const all = threatsOf(el);
  if (!all.length) return undefined;
  const open = all.filter((t) => !t.status).length;
  const many = (n: number) => `${n} threat${n === 1 ? "" : "s"}`;
  const text = !open ? `${many(all.length)} settled` : open === all.length ? `${many(open)} open` : `${open} of ${many(all.length)} open`;
  return { open, total: all.length, text, color: open ? THREAT_OPEN_COLOR : THREAT_SETTLED_COLOR };
}

/**
 * Whether what is drawn and handed over says what threatens it: the marks, and
 * the list in a deck, a page and a Markdown file. "show" is the default and
 * never stored; "hide" keeps the threats in the document alone, where the
 * editor's panel, the checks and a CSV asked for still have them.
 */
export const THREAT_DISPLAYS = ["show", "hide"] as const;
export type ThreatDisplay = (typeof THREAT_DISPLAYS)[number];

/** What `listThreats` and `threatMarks` read: any `DiagramTemplate` fits. */
export interface ThreatDocument {
  settings?: { threats?: string };
  nodes: ReadonlyArray<ThreatBearer & { id: string; label?: string; kind?: string; parentId?: string | null }>;
  edges: ReadonlyArray<ThreatBearer & { id: string; source: string; target: string; label?: string }>;
}

const markOf = (all: readonly Threat[]) => threatMark({ threats: all });

/** What threatens a line as it is drawn: its own, and those of the lines it is drawn for. */
export const lineThreats = (line: { threats?: readonly Threat[]; threatsInside?: readonly Threat[]; under?: ReadonlyArray<{ threats?: readonly Threat[] }> }): Threat[] => [
  ...(line.threats ?? []),
  ...(line.threatsInside ?? []),
  ...(line.under ?? []).flatMap((e) => e.threats ?? []),
];

/** What each box and line of a picture says threatens it. */
export interface ThreatMarks {
  nodes: Map<string, ThreatMark>;
  edges: Map<string, ThreatMark>;
}

/**
 * The marks of a picture that draws only some of a document's boxes. One that
 * is closed up speaks for what is inside it, so folding a group never hides
 * that something in there is open. What another level or provider has, and
 * nothing here stands for, is left out.
 */
export function threatMarks(doc: ThreatDocument, drawn: ReadonlySet<string>, shown = doc.settings?.threats !== "hide"): ThreatMarks {
  const out: ThreatMarks = { nodes: new Map(), edges: new Map() };
  if (!shown || !hasThreats(doc)) return out;
  const parentOf = new Map(doc.nodes.map((n) => [n.id, n.parentId]));
  const open = new Set([...drawn].map((id) => parentOf.get(id)));
  /** The box that shows for one: itself, or the closed one it is in. */
  const shownBy = (id: string): string | undefined => {
    const guard = new Set<string>();
    for (let at: string | null | undefined = id; at && !guard.has(at); at = parentOf.get(at)) {
      if (drawn.has(at)) return at === id || !open.has(at) ? at : undefined;
      guard.add(at);
    }
    return undefined;
  };
  const carried = new Map<string, Threat[]>();
  const carry = (id: string, threats: readonly Threat[]) => carried.set(id, [...(carried.get(id) ?? []), ...threats]);
  for (const n of doc.nodes) {
    const threats = threatsOf(n);
    const at = threats.length ? shownBy(n.id) : undefined;
    if (at) carry(at, threats);
  }
  for (const e of doc.edges) {
    if (!e.threats?.length) continue;
    const from = shownBy(e.source);
    const to = shownBy(e.target);
    if (!from || !to) continue;
    if (from === to && e.source !== e.target) carry(from, e.threats);
    else out.edges.set(e.id, markOf(e.threats)!);
  }
  for (const n of doc.nodes) if (carried.has(n.id)) out.nodes.set(n.id, markOf(carried.get(n.id)!)!);
  return out;
}

/** The legend rows the marks are explained by, which picking keeps bright. */
export const THREAT_ROWS = { open: "threats:open", settled: "threats:settled" } as const;

/** How many of a picture's threats are open and how many are settled, a legend row for each there are. */
export function threatLegend({ nodes, edges }: ThreatMarks): StyleLegendEntry[] {
  let open = 0;
  let total = 0;
  for (const mark of [...nodes.values(), ...edges.values()]) {
    open += mark.open;
    total += mark.total;
  }
  const row = (id: string, label: string, description: string, count: number, badgeColor: string): StyleLegendEntry[] =>
    count ? [{ id, label, description, target: "node", count, swatch: { badgeColor } }] : [];
  return [
    ...row(THREAT_ROWS.open, "Open threats", "Nothing has been decided about these yet", open, THREAT_OPEN_COLOR),
    ...row(THREAT_ROWS.settled, "Settled threats", "Mitigated, or accepted", total - open, THREAT_SETTLED_COLOR),
  ];
}

/** Which boxes and lines a legend row's marks are on; null for a row that isn't one of these. */
export function threatRowMembers({ nodes, edges }: ThreatMarks, row: string): { nodes: Set<string>; edges: Set<string> } | null {
  if (row !== THREAT_ROWS.open && row !== THREAT_ROWS.settled) return null;
  const has = (mark: ThreatMark) => (row === THREAT_ROWS.open ? mark.open > 0 : mark.open < mark.total);
  const of = (marks: Map<string, ThreatMark>) => new Set([...marks].filter(([, mark]) => has(mark)).map(([id]) => id));
  return { nodes: of(nodes), edges: of(edges) };
}

/** The boxes' marks hung beside whatever badges the document's rules give them. */
export function withThreatBadges(ruled: StyleRuleMatches, marks: ThreatMarks): StyleRuleMatches {
  if (!marks.nodes.size) return ruled;
  const nodes = new Map<string, ResolvedNodeStyle>(ruled.nodes);
  for (const [id, mark] of marks.nodes) {
    const own = nodes.get(id);
    nodes.set(id, { ...own, badges: [...(own?.badges ?? []), { text: mark.text, color: mark.color, rule: "threats" }], rules: own?.rules ?? [] });
  }
  return { ...ruled, nodes };
}

/** One threat, and where it was found. */
export interface ThreatEntry extends Threat {
  /** The box it is at, or the line. */
  on: "node" | "edge";
  id: string;
  /** What that is called: a box's name, "Card details (Buyer → Take payment)". */
  where: string;
  /** Its place in the element's own list, or -1 for one that is only a tag. */
  index: number;
}

/** Whether anything in a document has a threat to its name. */
export const hasThreats = (doc: ThreatDocument): boolean => doc.nodes.some((n) => threatsOf(n).length > 0) || doc.edges.some((e) => !!e.threats?.length);

/**
 * A document's threats as one list: the open ones first, the worst of them at
 * the top, and those alike in the order the document has them.
 */
export function listThreats(doc: ThreatDocument): ThreatEntry[] {
  const names = new Map(doc.nodes.map((n) => [n.id, n.label?.trim() || n.id]));
  const out: ThreatEntry[] = [];
  const add = (on: "node" | "edge", id: string, where: string, el: ThreatBearer) =>
    threatsOf(el).forEach((threat, i) => out.push({ ...threat, on, id, where, index: i < (el.threats?.length ?? 0) ? i : -1 }));
  for (const n of doc.nodes) add("node", n.id, names.get(n.id)!, n);
  for (const e of doc.edges) {
    const between = `${names.get(e.source) ?? e.source} → ${names.get(e.target) ?? e.target}`;
    add("edge", e.id, e.label?.trim() ? `${e.label.replace(/\s+/g, " ").trim()} (${between})` : between, e);
  }
  const rank = (t: ThreatEntry) => (t.status ? 10 : 0) + (t.severity ? THREAT_SEVERITIES.length - 1 - THREAT_SEVERITIES.indexOf(t.severity) : THREAT_SEVERITIES.length);
  return out.map((entry, i) => ({ entry, i })).sort((a, b) => rank(a.entry) - rank(b.entry) || a.i - b.i).map(({ entry }) => entry);
}

/** What became of a threat, in a word: "Open", "Mitigated", "Accepted". */
export const threatState = (t: Pick<Threat, "status">): string => (t.status === "mitigated" ? "Mitigated" : t.status === "accepted" ? "Accepted" : "Open");

const CSV_HEAD = ["Where", "Threat", "What could happen", "Severity", "Status", "Answer", "Id"];
const cell = (value: string) => {
  // A spreadsheet reads a cell that starts like this as a formula.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

const SAID = (t: ThreatEntry) => [t.where, threatName(t.type), t.text ?? "", t.severity ?? "", threatState(t), t.answer ?? ""];
/** One cell of a Markdown table, with nothing in it that ends the cell or reads as formatting. */
const mdCell = (value: string) => value.replace(/([\\`*_[\]<>|])/g, "\\$1");

/** A document's threats as a Markdown table, the open ones first; empty when there are none. */
export function threatsMarkdown(doc: ThreatDocument): string {
  const rows = listThreats(doc).map(SAID);
  if (!rows.length) return "";
  const line = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;
  const head = CSV_HEAD.slice(0, -1);
  return [line(head), line(head.map(() => "---")), ...rows.map((row) => line(row.map(mdCell)))].join("\n");
}

/** A document's threats as a table, one row each. */
export function threatsCsv(doc: ThreatDocument): string {
  const rows = listThreats(doc).map((t) => [...SAID(t), t.id]);
  return `${[CSV_HEAD, ...rows].map((row) => row.map(cell).join(",")).join("\n")}\n`;
}
