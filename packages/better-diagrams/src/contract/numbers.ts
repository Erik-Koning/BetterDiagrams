/**
 * numbers.ts — what number an element has: its own, or its parts' together.
 *
 * Numbers are found where the work is, on the innermost boxes, and asked about
 * at the top. So a box nobody gave a number to has its parts': their total,
 * or their average where adding up would say something untrue (62% and 80%
 * aren't 142%). One it was given always wins, for it and for whatever is
 * above it. What ranks a level (`hotspots.ts`) and what shades a picture
 * (`shade.ts`) read numbers through here, so they never disagree.
 *
 * Zero dependencies, like every contract module.
 */
import { metricText } from "./metric";
import { ANNOTATION_KINDS, CONTAINER_KINDS, type DiagramNode, type DiagramTemplate, type PartsTogether } from "./schema";
import { dataFieldLabel } from "./style-rules";
import { isWorkItem, workDone } from "./tasks";

export interface ElementNumber {
  value: number;
  /** How many parts' numbers it is made of. Absent for the element's own. */
  parts?: number;
}

/** How a number of the document is kept, by its id. */
const DATA = "data.";
const METRIC = "metric:";
export const dataNumberId = (key: string): string => `${DATA}${key}`;
export const metricNumberId = (name: string): string => `${METRIC}${name}`;
/** The `data` key a number is kept under, for the ones that are. */
export const numberKey = (id: string): string | undefined => (id.startsWith(DATA) ? id.slice(DATA.length) : undefined);

/** What a number is called: a host's name for the field, the document's, or its key in words. */
export function numberLabel(doc: Pick<DiagramTemplate, "settings">, id: string, labelOf?: (key: string) => string | undefined): string {
  const key = numberKey(id);
  if (key !== undefined) return labelOf?.(key) ?? doc.settings?.dataFields?.find((f) => f.key === key)?.label ?? dataFieldLabel(key);
  return id === "storyPoints" ? "Story points" : id.startsWith(METRIC) ? id.slice(METRIC.length) : id;
}

/** A label that says what it is measured in, taken apart: "Test coverage %", "Cost ($)". */
export function unitInLabel(label: string): { name: string; unit?: string } {
  const m = /^(.+?)\s*(?:(%)|\(([^()]{1,12})\))$/.exec(label.trim());
  const unit = m?.[2] ?? m?.[3]?.trim();
  return m && unit ? { name: m[1]!, unit } : { name: label };
}

/** Numbers where more is better, told by name, so the default order isn't upside down. */
const MORE_IS_BETTER = /confidence|coverage|health|uptime|availab|quality|maturity|readiness|satisfaction|\bslo\b/i;
/** Numbers whose sum means nothing: shares, ages, scores, and what is an average already. */
const AVERAGED = /%|percent|\bpct\b|\bshare\b|ratio|\brate\b|\bages?\b|average|\bavg\b|\bmean\b|median|\bscore\b|rating|likelihood|probability|utili[sz]ation|temperature|\bp\d\d\d?\b/i;

/** Whether a small number is the bad one, by what it is called. */
export const lowIsWorseFor = (id: string, label: string): boolean => MORE_IS_BETTER.test(`${numberKey(id) ?? ""} ${label}`);
/** How parts' numbers are put together, by what the number is called and measured in. */
export const togetherFor = (id: string, label: string, unit?: string): PartsTogether =>
  AVERAGED.test(`${unit ?? ""} ${numberKey(id) ?? ""} ${label}`) || lowIsWorseFor(id, label) ? "average" : "total";

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const metricName = (n: DiagramNode) => n.label.trim();

/** A sum as a person would write it: 0.1 and 0.2 are 0.3. */
const tidy = (n: number) => Number(n.toPrecision(12));
/** An average, no more exact than it is: 54.7, and 1213 rather than 1213.33. */
const rounded = (n: number) => (Math.abs(n) >= 100 ? Math.round(n) : Number(n.toPrecision(3)));

/** What numbers are read from: any `DiagramTemplate` fits. */
export type NumberDocument = Pick<DiagramTemplate, "nodes" | "edges" | "settings">;

export interface NumberKinds {
  containerKinds?: readonly string[];
  annotationKinds?: readonly string[];
}

/** The numbers of a document, each element's own and what its parts have, read once and asked many times. */
export interface DocumentNumbers {
  /** Every number somebody wrote down, by id: those declared, then those in use, in the document's order. */
  ids: string[];
  /** What a number is measured in, for one that says. */
  unitOf(id: string): string | undefined;
  /** Its own, else its parts' together. */
  of(id: string, nodeId: string, together: PartsTogether): ElementNumber | undefined;
}

export function documentNumbers(template: NumberDocument, kinds: NumberKinds = {}): DocumentNumbers {
  const containers = new Set(kinds.containerKinds ?? CONTAINER_KINDS);
  const quiet = new Set([...(kinds.annotationKinds ?? ANNOTATION_KINDS), "metric"]);
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const partsOf = new Map<string, DiagramNode[]>();
  for (const n of template.nodes) if (n.parentId) partsOf.set(n.parentId, [...(partsOf.get(n.parentId) ?? []), n]);
  const done = template.nodes.some(isWorkItem) ? workDone(template) : new Map<string, boolean>();

  const own = new Map<string, Map<string, number>>();
  const units = new Map<string, string>();
  const has = (id: string) => own.get(id) ?? own.set(id, new Map()).get(id)!;
  // One declared and not filled in yet is there to be filled in.
  for (const f of template.settings?.dataFields ?? []) if (f.type === "number") has(dataNumberId(f.key));
  for (const n of template.nodes) if (!quiet.has(n.kind)) for (const [key, v] of Object.entries(n.data ?? {})) if (finite(v)) has(dataNumberId(key)).set(n.id, v);
  for (const n of template.nodes) if (finite(n.storyPoints)) has("storyPoints").set(n.id, n.storyPoints);
  for (const n of template.nodes) {
    if (n.kind !== "metric" || !finite(n.data?.value) || !metricName(n)) continue;
    // A metric is the number of the box it stands in, through whatever groups are between.
    const seen = new Set<string>();
    let at = n.parentId ? byId.get(n.parentId) : undefined;
    while (at && containers.has(at.kind) && !seen.has(at.id)) {
      seen.add(at.id);
      at = at.parentId ? byId.get(at.parentId) : undefined;
    }
    if (!at || containers.has(at.kind)) continue;
    const id = metricNumberId(metricName(n));
    const unit = typeof n.data.unit === "string" ? n.data.unit.trim() : "";
    if (unit && !units.has(id)) units.set(id, unit);
    const held = has(id);
    if (!held.has(at.id)) held.set(at.id, n.data.value);
  }

  /** What an element's parts have, finished work left out: nothing is left to do about it. */
  const sums = new Map<string, Map<string, { sum: number; count: number }>>();
  const within = (id: string, nodeId: string): { sum: number; count: number } => {
    const known = sums.get(id) ?? sums.set(id, new Map()).get(id)!;
    const found = known.get(nodeId);
    if (found) return found;
    const total = { sum: 0, count: 0 };
    known.set(nodeId, total); // before the parts are asked, so a loop ends
    const mine = own.get(id);
    for (const part of partsOf.get(nodeId) ?? []) {
      if (quiet.has(part.kind) || done.get(part.id)) continue;
      const value = mine?.get(part.id);
      const add = value !== undefined ? { sum: value, count: 1 } : within(id, part.id);
      total.sum += add.sum;
      total.count += add.count;
    }
    return total;
  };
  return {
    ids: [...own.keys()],
    unitOf: (id) => units.get(id),
    of: (id, nodeId, together) => {
      const value = own.get(id)?.get(nodeId);
      if (value !== undefined) return { value };
      if (!own.get(id)?.size) return undefined;
      const { sum, count } = within(id, nodeId);
      return count ? { value: together === "average" ? rounded(sum / count) : tidy(sum), parts: count } : undefined;
    },
  };
}

/** A value as it is written, with what it is measured in: "9", "$12.4", "18.2k". */
export const numberText = (value: number, unit?: string): string => metricText({ value, ...(unit ? { unit } : {}) })?.value ?? String(value);

/** What a value made of parts says of itself, beside it: "total", "average". */
export const togetherWord = (together: PartsTogether): string => (together === "average" ? "average" : "total");

/** Whether anything in the document has been given a number to compare it by. */
export const hasNumbers = (template: NumberDocument): boolean =>
  template.nodes.some((n) => (isWorkItem(n) && typeof n.storyPoints === "number") || Object.values(n.data ?? {}).some((v) => typeof v === "number") || n.kind === "metric");
