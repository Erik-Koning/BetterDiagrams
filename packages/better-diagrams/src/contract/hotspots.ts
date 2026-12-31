/**
 * hotspots.ts — what to work on first: a number each element has, beside how
 * much relies on it.
 *
 * A list of numbers (incidents, complexity, cost, points) says which element
 * has the most, and not whether anything would notice. The diagram says what
 * goes through what, and not how much. What to fix, test or harden first
 * needs both, so this puts them side by side for the elements of one level:
 * the number, and everything that relies on the element, near or far. An
 * element is a hotspot when both are large:
 *
 *     amount × (1 + how many rely on it)
 *
 * — an incident in it is felt by itself and by each of those. The product is
 * only ever used to ORDER the rows; what is shown is the two numbers it was
 * made from, so nobody has to trust a score.
 *
 * Nothing is authored for it. The numbers are whatever the document already
 * carries (a number in `data`, `storyPoints`, a `metric` node inside the
 * element), those of its parts for an element that has none (`numbers.ts`),
 * or what can be counted (its lines, its parts), and who relies on whom is
 * read from the lines, from the parts inside each element too.
 *
 * Which way a line runs depends on what is drawn. "Orders → Database" says
 * Orders relies on the database; "Design → Build" in a plan says Build relies
 * on Design. Each line is read by its relationship and the kinds it joins,
 * and `arrows` says it for every line where that reading is wrong.
 *
 * Zero dependencies, like every contract module.
 */
import { FORBIDDEN_SEGMENTS } from "./conditions";
import { csvText } from "./csv";
import { updateNode } from "./edit";
import { documentNumbers, lowIsWorseFor, numberKey, numberLabel, numberText, togetherFor, unitInLabel } from "./numbers";
import { ANNOTATION_KINDS, CONTAINER_KINDS, POINT_KINDS, PROCESS_KINDS, type DiagramEdge, type DiagramNode, type DiagramTemplate, type PartsTogether } from "./schema";
import { MAX_DATA_FIELDS, dataFieldLabel } from "./style-rules";
import { blockedTasks, isWorkItem, workDone } from "./tasks";

/** What an arrow points at: what its box uses, or what comes after it. */
export type HotspotArrows = "uses" | "feeds";
/** What the rows are ordered by: the number and the reach together, or one of them. */
export type HotspotOrder = "both" | "number" | "reach";

/** A number the elements can be compared by. */
export interface HotspotNumber {
  /** `data.<key>`, `storyPoints`, `metric:<name>`, `lines` or `parts`. */
  id: string;
  label: string;
  unit?: string;
  /** How many of the level's elements have it. */
  count: number;
  /** Counted from the diagram itself, so there is nothing to type. */
  counted?: true;
  /** The `data` key it is kept under, for the ones that are. */
  key?: string;
}

export interface HotspotRow {
  id: string;
  label: string;
  kind: string;
  /** Its number, or its parts' together. Absent when nobody has given it one, which is not zero. */
  value?: number;
  /** How many parts' numbers `value` is made of. Absent for its own. */
  of?: number;
  /** What relies on it with nothing in between. */
  direct: string[];
  /** Everything that relies on it, nearest first; `direct` is the start of it. */
  reach: string[];
  /** How many elements are inside it. */
  parts: number;
  /** A task that can't be started yet: the unfinished work it waits on, or an empty list when only a gate holds it. */
  waitsOn?: string[];
  /** Its place by the number and the reach together, from 1; what can't be started yet comes after what can. Absent without a number. */
  rank?: number;
}

export interface HotspotView {
  /** Every number there is to choose from: the document's own, then what can be counted. */
  numbers: HotspotNumber[];
  /** The one the rows are compared by. */
  number: HotspotNumber;
  lowIsWorse: boolean;
  /** How the numbers of an element's parts make one for an element that has none. */
  together: PartsTogether;
  order: HotspotOrder;
  rows: HotspotRow[];
  /** Who relies on whom with nothing in between, between two rows. */
  links: Array<{ from: string; to: string }>;
  /** What each id in `reach` is called, elements outside this level included. */
  names: Record<string, string>;
  /** How the lines were read, `mixed` when some one way and some the other. Null with none to read. */
  arrows: HotspotArrows | "mixed" | null;
  /** How many elements could rely on one of these: everything counted, less itself. */
  others: number;
  maxValue: number;
  maxReach: number;
  /** Finished tasks, which are left out: nothing waits on them any more. */
  finished: number;
}

export interface HotspotOptions {
  /** The level: the inside of this element. Absent, the top one. */
  focusId?: string | null;
  /** A `HotspotNumber` id. Absent or not one of this level's, the one the document is shaded by, else the one most elements have. */
  number?: string | undefined;
  /** A small number is the bad one (coverage, confidence). Absent, told from its name. */
  lowIsWorse?: boolean | undefined;
  /** How parts' numbers are put together. Absent, told from the number's name: shares and ages are averaged. */
  together?: PartsTogether | undefined;
  /** How to read every line. Absent, each by its kind. */
  arrows?: HotspotArrows | undefined;
  order?: HotspotOrder | undefined;
  /** What a `data` key is called, for a host that names its own fields. */
  labelOf?: (key: string) => string;
  containerKinds?: readonly string[];
  annotationKinds?: readonly string[];
  pointKinds?: readonly string[];
  /** Kinds that are people: counted among what relies on an element, and not ranked, being nothing to work on. Defaults to `["actor"]`. */
  actorKinds?: readonly string[];
}

/** Kinds and relationships whose arrow goes from what comes first to what needs it. */
const FEEDS_KIND = /^(idef0|dfd|es|cl)-/;
const FEEDS_RELATION =
  /^(idef0-|cl-|ddd-(customer-supplier|conformist|acl|open-host)$|tt-(x-as-a-service|facilitating)$|ai-(hands-off|escalates)$|archimate-(serving|triggering|flow|assignment|realization|influence)$)/;
/** Two that lean on each other, whatever the line's ends look like. */
const BOTH_RELATION = /^(ddd-(partnership|shared-kernel)|tt-collaboration)$/;
/** Lines that say nothing about one needing the other. */
const NEITHER_RELATION = /^(ddd-separate-ways|wardley-evolves|uml-anchor)$/;

type Reading = HotspotArrows | "both" | null;

function readingOf(edge: DiagramEdge, kinds: readonly [string, string], said: HotspotArrows | undefined): Reading {
  const relation = edge.relation ?? "";
  if (NEITHER_RELATION.test(relation)) return null;
  if (BOTH_RELATION.test(relation) || edge.direction === "both" || (edge.direction === "none" && !relation)) return "both";
  if (said) return said;
  if (FEEDS_RELATION.test(relation)) return "feeds";
  if (kinds.every((kind) => isWorkItem({ kind }))) return "feeds";
  return kinds.some((kind) => PROCESS_KINDS.includes(kind) || FEEDS_KIND.test(kind)) ? "feeds" : "uses";
}

export function hotspotView(template: DiagramTemplate, opts: HotspotOptions = {}): HotspotView {
  const containers = new Set(opts.containerKinds ?? CONTAINER_KINDS);
  const quiet = new Set([...(opts.annotationKinds ?? ANNOTATION_KINDS), "metric"]);
  const points = new Set(opts.pointKinds ?? POINT_KINDS);
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const focusId = opts.focusId && byId.has(opts.focusId) ? opts.focusId : null;
  const planned = template.nodes.some(isWorkItem);
  const done = planned ? workDone(template) : new Map<string, boolean>();
  const blocked = planned ? blockedTasks(template) : new Map<string, string[]>();

  /** Root first, itself last. */
  const chainOf = (id: string): DiagramNode[] => {
    const chain: DiagramNode[] = [];
    const seen = new Set<string>();
    for (let at = byId.get(id); at && !seen.has(at.id); at = at.parentId ? byId.get(at.parentId) : undefined) {
      seen.add(at.id);
      chain.unshift(at);
    }
    return chain;
  };
  const above = new Set(focusId ? chainOf(focusId).map((n) => n.id) : []);

  // ── What each element of the document counts as here: the box on this level
  //    it is, or is inside of; past the level, the outermost box it is in. ──
  const unitOf = new Map<string, DiagramNode>();
  const groupsOf = new Map<string, string[]>();
  for (const n of template.nodes) {
    const chain = chainOf(n.id);
    const unit = chain.find((at) => !above.has(at.id) && !containers.has(at.kind));
    if (!unit) continue;
    unitOf.set(n.id, unit);
    if (unit.id === n.id) {
      groupsOf.set(n.id, chain.slice(0, -1).filter((at) => containers.has(at.kind) && !above.has(at.id)).map((at) => at.id));
    }
  }
  const counts = (n: DiagramNode) => !quiet.has(n.kind) && !points.has(n.kind) && !done.get(n.id);
  const units = [...groupsOf.keys()].map((id) => byId.get(id)!).filter(counts);
  const inside = (n: DiagramNode) => !focusId || chainOf(n.id).some((at) => at.id === focusId);
  const people = new Set(opts.actorKinds ?? ["actor"]);
  const level = units.filter((n) => inside(n) && !people.has(n.kind));

  // ── Who relies on whom. Boxes, and between them what only passes it on:
  //    bare points, and groups, whose lines speak for everything in them. ──
  const index = new Map<string, number>(units.map((n, i) => [n.id, i]));
  /** By element, who leans on it directly. */
  const leaning: number[][] = units.map(() => []);
  const passing = (key: string): number => {
    const has = index.get(key);
    if (has !== undefined) return has;
    index.set(key, leaning.length);
    leaning.push([]);
    return leaning.length - 1;
  };
  const relies = (who: number, onWhat: number) => {
    if (who !== onWhat) leaning[onWhat]!.push(who);
  };
  const membersOf = new Map<string, string[]>();
  for (const n of units) for (const g of groupsOf.get(n.id)!) membersOf.set(g, [...(membersOf.get(g) ?? []), n.id]);
  /** A group is relied on through one door and relies on things through another, or its members would lean on each other. */
  const groupDoor = (id: string, side: "in" | "out"): number => {
    const key = `${side}\u0000${id}`;
    const known = index.has(key);
    const at = passing(key);
    if (!known) for (const m of membersOf.get(id) ?? []) side === "in" ? relies(at, index.get(m)!) : relies(index.get(m)!, at);
    return at;
  };
  /** An end of a line: a box, a point, or a group it speaks for. */
  const endOf = (id: string, side: "in" | "out"): number | undefined => {
    const n = byId.get(id);
    if (!n || above.has(id)) return undefined;
    const unit = unitOf.get(id);
    if (!unit) return containers.has(n.kind) ? groupDoor(id, side) : undefined;
    if (points.has(unit.kind)) return passing(unit.id);
    return index.get(unit.id);
  };

  const read = { uses: 0, feeds: 0 };
  const lineCount = new Map<string, number>();
  for (const e of template.edges) {
    const from = e.sourcePart && byId.has(e.sourcePart) ? e.sourcePart : e.source;
    const to = e.targetPart && byId.has(e.targetPart) ? e.targetPart : e.target;
    if (!byId.has(from) || !byId.has(to)) continue;
    const [a, b] = [unitOf.get(from), unitOf.get(to)];
    if (a && a === b) continue;
    // A line between a group and something in it is the frame itself.
    if (chainOf(from).some((n) => n.id === to) || chainOf(to).some((n) => n.id === from)) continue;
    for (const unit of [a, b]) if (unit) lineCount.set(unit.id, (lineCount.get(unit.id) ?? 0) + 1);
    const way = readingOf(e, [byId.get(from)!.kind, byId.get(to)!.kind], opts.arrows);
    if (!way) continue;
    if (way !== "both") read[way]++;
    const lean = (who: string, onWhat: string) => {
      const [x, y] = [endOf(who, "out"), endOf(onWhat, "in")];
      if (x !== undefined && y !== undefined) relies(x, y);
    };
    if (way !== "feeds") lean(from, to);
    if (way !== "uses") lean(to, from);
  }

  // ── How far each is felt: one walk per box, stamped rather than cleared. ──
  const stamp = new Int32Array(leaning.length).fill(-1);
  const walk = (start: number, near: boolean): string[] => {
    const found: string[] = [];
    const queue = [start];
    stamp[start] = start;
    for (let head = 0; head < queue.length; head++) {
      for (const next of leaning[queue[head]!]!) {
        if (stamp[next] === start) continue;
        stamp[next] = start;
        const box = next < units.length;
        if (box) found.push(units[next]!.id);
        if (!box || !near) queue.push(next);
      }
    }
    return found;
  };
  const partsIn = new Map<string, number>();
  for (const n of template.nodes) {
    const unit = unitOf.get(n.id);
    if (unit && unit.id !== n.id && !containers.has(n.kind) && !quiet.has(n.kind) && !points.has(n.kind)) partsIn.set(unit.id, (partsIn.get(unit.id) ?? 0) + 1);
  }

  // ── The numbers there are. ──
  const levelIds = new Set(level.map((n) => n.id));
  const written = documentNumbers(template, opts);
  const declared = new Set((template.settings?.dataFields ?? []).map((f) => `data.${f.key}`));
  const shade = template.settings?.shade;
  const numbers = new Map<string, HotspotNumber>();
  for (const id of written.ids) {
    const count = level.filter((n) => written.of(id, n.id, "total")).length;
    if (!count && !declared.has(id)) continue;
    const label = numberLabel(template, id, opts.labelOf);
    const [key, unit] = [numberKey(id), written.unitOf(id) ?? unitInLabel(label).unit];
    numbers.set(id, { id, label, ...(unit ? { unit } : {}), count, ...(key !== undefined ? { key } : {}) });
  }
  const asked = opts.number ?? shade?.by;
  let number = asked ? numbers.get(asked) : undefined;
  if (!number) for (const n of numbers.values()) if (n.count > (number?.count ?? 0)) number = n;
  numbers.set("lines", { id: "lines", label: "Lines", counted: true, count: level.length });
  if (level.some((n) => partsIn.get(n.id))) numbers.set("parts", { id: "parts", label: "Parts inside", counted: true, count: level.length });
  number = (opts.number ? numbers.get(opts.number) : undefined) ?? number ?? numbers.get("lines")!;

  // ── The rows, in order. ──
  const said = shade?.by === number.id ? shade : undefined;
  const lowIsWorse = opts.lowIsWorse ?? (said?.worse ? said.worse === "low" : lowIsWorseFor(number.id, number.label));
  const together = opts.together ?? said?.parts ?? togetherFor(number.id, number.label, number.unit);
  const mine = new Map<string, { value: number; parts?: number }>();
  for (const n of level) {
    const has = number.counted ? { value: (number.id === "parts" ? partsIn : lineCount).get(n.id) ?? 0 } : written.of(number.id, n.id, together);
    if (has) mine.set(n.id, has);
  }
  const maxValue = Math.max(0, ...[...mine.values()].map((has) => has.value));
  const amount = (value: number) => Math.max(0, lowIsWorse ? maxValue - value : value);
  const rows = level.map((n): HotspotRow & { score: number } => {
    const at = index.get(n.id)!;
    const direct = walk(at, true);
    stamp.fill(-1);
    const near = new Set(direct);
    const reach = [...direct, ...walk(at, false).filter((id) => !near.has(id))];
    const { value, parts } = mine.get(n.id) ?? {};
    return {
      id: n.id,
      label: n.label || n.id,
      kind: n.kind,
      ...(value !== undefined ? { value } : {}),
      ...(parts !== undefined ? { of: parts } : {}),
      direct,
      reach,
      parts: partsIn.get(n.id) ?? 0,
      ...(blocked.has(n.id) ? { waitsOn: blocked.get(n.id)! } : {}),
      score: value === undefined ? -1 : amount(value) * (1 + reach.length),
    };
  });
  const order = opts.order ?? "both";
  const by = {
    both: (r: (typeof rows)[number]) => r.score,
    number: (r: (typeof rows)[number]) => (r.value === undefined ? -1 : amount(r.value)),
    reach: (r: (typeof rows)[number]) => r.reach.length,
  };
  const sorted = (first: HotspotOrder) => {
    const then: HotspotOrder[] = [first, "both", "number", "reach"];
    // Where to start is somewhere that can be started; one with no number has no place either way.
    const can = (r: (typeof rows)[number]) => (r.value === undefined ? 0 : r.waitsOn ? 1 : 2);
    return [...rows].sort((a, b) => (first === "both" ? can(b) - can(a) : 0) || then.reduce((d, key) => d || by[key](b) - by[key](a), 0));
  };
  let place = 0;
  for (const row of sorted("both")) if (row.value !== undefined) row.rank = ++place;

  const names: Record<string, string> = {};
  for (const n of units) names[n.id] = n.label || n.id;
  for (const row of rows) for (const id of row.waitsOn ?? []) names[id] ??= byId.get(id)?.label || id;
  return {
    numbers: [...numbers.values()],
    number,
    lowIsWorse,
    together,
    order,
    rows: sorted(order).map(({ score: _score, ...row }) => row),
    links: rows.flatMap((r) => r.direct.filter((id) => levelIds.has(id)).map((from) => ({ from, to: r.id }))),
    names,
    arrows: read.uses && read.feeds ? "mixed" : read.uses ? "uses" : read.feeds ? "feeds" : null,
    others: Math.max(0, units.length - 1),
    maxValue,
    maxReach: Math.max(0, ...rows.map((r) => r.reach.length)),
    finished: template.nodes.filter((n) => done.get(n.id) && unitOf.get(n.id)?.id === n.id && inside(n)).length,
  };
}

/** A value as the view writes it: "9", "$12.4", "18.2k". */
export function hotspotValue(number: HotspotNumber, value: number): string {
  return numberText(value, number.unit);
}

/** A label inside a sentence: "Incidents" → "incidents", and "SLO misses" as it is. */
const midSentence = (label: string) => (/^[A-Z][a-z]/.test(label) ? label[0]!.toLowerCase() + label.slice(1) : label);
const relyOnIt = (n: number, others: number) => (n === 0 ? "nothing relies on it" : n === others && n > 1 ? `all ${n} others rely on it` : `${n} of the ${others} others ${n === 1 ? "relies" : "rely"} on it`);

/**
 * The answer in words: where to start, and the one a plain list would have
 * said instead. "Start with Token service: incidents 9, and 5 of the 11
 * others rely on it. Search has the most (12), but nothing relies on it."
 * Null when there is nothing to tell apart. It claims no more than it was
 * given: a count of lines says what most rides on, not what is wrong with it,
 * and a number only some elements have ranks only those.
 */
export function hotspotHeadline(view: HotspotView): string | null {
  const ranked = view.rows.filter((r) => r.rank !== undefined).sort((a, b) => a.rank! - b.rank!);
  const first = ranked[0];
  const bad = (r: HotspotRow) => (view.lowIsWorse ? view.maxValue - r.value! : r.value!);
  if (!first || first.waitsOn || ranked.length < 2 || bad(first) <= 0) return null;
  const top = ranked.reduce((a, b) => (bad(b) > bad(a) ? b : a));
  const start = view.number.counted ? "Most rides on" : ranked.length * 2 < view.rows.length ? `Of the ${ranked.length} with a number, start with` : "Start with";
  const across = first.of === undefined ? "" : view.together === "average" ? " on average across its parts" : " across its parts";
  const said = `${start} ${first.label}: ${midSentence(unitInLabel(view.number.label).name)} ${hotspotValue(view.number, first.value!)}${across}, and ${relyOnIt(first.reach.length, view.others)}.`;
  if (bad(top) <= bad(first)) return said;
  const most = `${said} ${top.label} has the ${view.lowIsWorse ? "lowest" : "most"} (${hotspotValue(view.number, top.value!)}), but`;
  if (top.waitsOn) return `${most} is waiting${top.waitsOn.length ? ` on ${view.names[top.waitsOn[0]!]}${top.waitsOn.length > 1 ? ` and ${top.waitsOn.length - 1} more` : ""}` : ""}.`;
  const less = top.reach.length === 0 ? "nothing relies on it" : `only ${top.reach.length} ${top.reach.length === 1 ? "relies" : "rely"} on it`;
  return `${most} ${less}.`;
}

/** The column that says a number is not the element's own, which reading the table back in goes by. */
export const NUMBER_FROM = "Number from";

/** The rows as a spreadsheet, in the order shown. */
export function hotspotCsv(view: HotspotView): string {
  return csvText(
    ["Rank", "Element", view.number.label, "Rely on it", "Directly", "What relies on it", "Waits on", NUMBER_FROM, "Id"],
    view.rows.map((r) => [
      r.rank === undefined ? "" : String(r.rank),
      r.label,
      r.value === undefined ? "" : String(r.value),
      String(r.reach.length),
      String(r.direct.length),
      r.reach.map((id) => view.names[id] ?? id).join("; "),
      (r.waitsOn ?? []).map((id) => view.names[id] ?? id).join("; "),
      r.of === undefined ? "" : `${view.together} of ${r.of} ${r.of === 1 ? "part" : "parts"}`,
      r.id,
    ]),
  );
}

/** Whether a number is one a person can type, rather than one counted or measured elsewhere. */
export const isHotspotNumberEditable = (number: HotspotNumber): boolean => number.key !== undefined || number.id === "storyPoints";

/** Give an element its number, or take it away. The same document for a number that isn't typed, or an element that isn't there. */
export function setHotspotValue(template: DiagramTemplate, nodeId: string, number: HotspotNumber, value: number | undefined): DiagramTemplate {
  if (!isHotspotNumberEditable(number) || !template.nodes.some((n) => n.id === nodeId)) return template;
  return updateNode(template, nodeId, (n) => withValue(n, number, value));
}

function withValue(n: DiagramNode, number: Pick<HotspotNumber, "key">, value: number | undefined): DiagramNode {
  if (number.key === undefined) return { ...n, storyPoints: value };
  const { [number.key]: _old, ...data } = n.data ?? {};
  return { ...n, data: value === undefined ? data : { ...data, [number.key]: value } };
}

/** Give many elements their numbers at once. */
export function setHotspotValues(template: DiagramTemplate, number: Pick<HotspotNumber, "id" | "key">, values: ReadonlyMap<string, number>): DiagramTemplate {
  if (number.key === undefined && number.id !== "storyPoints") return template;
  return { ...template, nodes: template.nodes.map((n) => (values.has(n.id) ? withValue(n, number, values.get(n.id)) : n)) };
}

/**
 * A new number to compare by: a field the document declares
 * (`settings.dataFields`), so the inspector asks for it too. One already
 * called that is used as it is. Null for a name with nothing in it, or a
 * document that can hold no more.
 */
export function addHotspotNumber(template: DiagramTemplate, name: string): { template: DiagramTemplate; id: string } | null {
  const label = name.trim();
  const words = label.toLowerCase().match(/[\p{L}\p{N}]+/gu);
  if (!words) return null;
  const key = words.map((w, i) => (i ? w[0]!.toUpperCase() + w.slice(1) : w)).join("");
  const fields = template.settings?.dataFields ?? [];
  const known = fields.find((f) => (f.label ?? dataFieldLabel(f.key)).toLowerCase() === label.toLowerCase() || f.key === key);
  if (known) return known.type === "number" ? { template, id: `data.${known.key}` } : null;
  if (fields.length >= MAX_DATA_FIELDS || FORBIDDEN_SEGMENTS.has(key)) return null;
  return {
    template: { ...template, settings: { ...template.settings, dataFields: [...fields, { key, label, type: "number" }] } },
    id: `data.${key}`,
  };
}
