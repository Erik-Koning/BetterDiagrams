/**
 * shade.ts — the boxes of a picture shaded by a number they have: the worse,
 * the darker, with the number on each and a key to what the shades stand for.
 *
 * Off until a document asks (`settings.shade`). Then the canvas, a picture, a
 * deck and a page all say where the trouble is without a table beside them.
 * One hue in up to five steps: more can't be told apart on a card, and the
 * number written on the box says the rest, for whoever can't see the hue too.
 *
 * Zero dependencies, like every contract module.
 */
import { documentNumbers, lowIsWorseFor, numberLabel, numberText, togetherFor, togetherWord, unitInLabel, type NumberDocument, type NumberKinds } from "./numbers";
import type { ShadeSettings } from "./schema";
import type { ResolvedNodeStyle, StyleLegendEntry, StyleRuleMatches } from "./style-rules";

export const SHADE_COLOR = "#ea580c";
/** The lightest step and the darkest: past this a card's own words get hard to read, in either theme. */
const LIGHTEST = 0.08;
const DARKEST = 0.6;
/** More steps than this look alike on a card. */
const MAX_STEPS = 5;

export interface ShadeStep {
  /** The legend row's id. */
  id: string;
  /** "7–9", "$10–20", "12". */
  label: string;
  /** How strong the shade is, 0–1. */
  opacity: number;
  nodes: string[];
}

export interface ShadeMark {
  value: number;
  /** What is written on the box: "9", "14 total", "62% average". */
  text: string;
  opacity: number;
  /** How many parts' numbers it is made of. Absent for its own. */
  parts?: number;
}

export interface ShadeMarks {
  /** What the number is called; empty when nothing is shaded. */
  label: string;
  nodes: Map<string, ShadeMark>;
  /** The key, the worst first; only steps something here is in. */
  steps: ShadeStep[];
}

const NOTHING: ShadeMarks = { label: "", nodes: new Map(), steps: [] };

/** The smallest step a person would pick that takes no more than `MAX_STEPS` to get across. */
function stepFor(span: number, whole: boolean): number {
  let power = 10 ** Math.floor(Math.log10(span / MAX_STEPS));
  if (whole) power = Math.max(1, power);
  for (;; power *= 10) {
    for (const nice of whole ? [1, 2, 3, 5] : [1, 2, 2.5, 5]) {
      const step = nice * power;
      if ((whole ? Math.floor(span / step) + 1 : Math.ceil(span / step - 1e-9)) <= MAX_STEPS) return step;
    }
  }
}

/** The steps a set of values falls into: from nothing where they reach down near it, else from the least of them. */
function stepsOf(values: readonly number[]): { from: number; step: number; count: number; whole: boolean } {
  const [min, max] = [Math.min(...values), Math.max(...values)];
  const whole = values.every(Number.isInteger);
  if (min === max) return { from: min, step: 0, count: 1, whole };
  const low = min >= 0 && min < max / 2 ? 0 : min;
  const step = stepFor(max - low, whole);
  const from = Math.floor(low / step + 1e-9) * step;
  const count = whole ? Math.floor((max - from) / step) + 1 : Math.ceil((max - from) / step - 1e-9);
  return { from, step, count, whole };
}

/**
 * How a picture that draws these boxes shades them. A box that is open round
 * its parts isn't shaded: they are, and it would say the same twice. One that
 * is closed up has its parts' numbers together, marked as such.
 */
export function shadeMarks(doc: NumberDocument, drawn: ReadonlySet<string>, kinds: NumberKinds & { shade?: ShadeSettings | null; labelOf?: (key: string) => string | undefined } = {}): ShadeMarks {
  const shade = kinds.shade === undefined ? doc.settings?.shade : kinds.shade;
  if (!shade) return NOTHING;
  const numbers = documentNumbers(doc, kinds);
  const called = unitInLabel(numberLabel(doc, shade.by, kinds.labelOf));
  const label = called.name;
  const unit = numbers.unitOf(shade.by) ?? called.unit;
  const together = shade.parts ?? togetherFor(shade.by, label, unit);
  const open = new Set<string>();
  for (const n of doc.nodes) if (n.parentId && drawn.has(n.id)) open.add(n.parentId);
  const found = doc.nodes.flatMap((n) => {
    const has = drawn.has(n.id) && !open.has(n.id) ? numbers.of(shade.by, n.id, together) : undefined;
    return has ? [{ id: n.id, ...has }] : [];
  });
  if (!found.length) return NOTHING;

  const { from, step, count, whole } = stepsOf(found.map((f) => f.value));
  const lowIsWorse = shade.worse ? shade.worse === "low" : lowIsWorseFor(shade.by, label);
  const strength = (at: number) => {
    const bad = count === 1 ? 0.5 : (lowIsWorse ? count - 1 - at : at) / (count - 1);
    return Math.round((LIGHTEST + (DARKEST - LIGHTEST) * bad) * 100) / 100;
  };
  const max = Math.max(...found.map((f) => f.value));
  const tidy = (n: number) => Number(n.toPrecision(12));
  const range = (at: number) => {
    const low = tidy(from + at * step);
    const high = tidy(whole ? Math.min(low + step - 1, max) : low + step);
    return high <= low ? numberText(low, unit) : `${numberText(low, unit)}–${numberText(high, unit)}`;
  };
  const steps = Array.from({ length: count }, (_, at): ShadeStep => ({ id: `shade:${at}`, label: range(at), opacity: strength(at), nodes: [] }));
  const nodes = new Map<string, ShadeMark>();
  for (const { id, value, parts } of found) {
    const at = step ? Math.min(count - 1, Math.max(0, Math.floor((value - from) / step + 1e-9))) : 0;
    steps[at]!.nodes.push(id);
    nodes.set(id, { value, text: `${numberText(value, unit)}${parts === undefined ? "" : ` ${togetherWord(together)}`}`, opacity: steps[at]!.opacity, ...(parts === undefined ? {} : { parts }) });
  }
  return { label, nodes, steps: (lowIsWorse ? steps : steps.reverse()).filter((s) => s.nodes.length) };
}

/** The key's rows. Beside other rows each says what the number is; alone, the section's title does. */
export function shadeLegend({ label, steps, nodes }: ShadeMarks, alone = false): StyleLegendEntry[] {
  const some = [...nodes.values()].some((mark) => mark.parts !== undefined);
  return steps.map((step) => ({
    id: step.id,
    label: alone ? step.label : `${label} ${step.label}`,
    description: `${label}: ${step.label}${some ? ". A box with none of its own has its parts' together" : ""}`,
    target: "node",
    count: step.nodes.length,
    swatch: { fill: SHADE_COLOR, fillOpacity: step.opacity },
  }));
}

/** The boxes a row of the key is about; null for a row that isn't one of these. */
export const shadeRowMembers = ({ steps }: ShadeMarks, row: string): ReadonlySet<string> | null => {
  const step = steps.find((s) => s.id === row);
  return step ? new Set(step.nodes) : null;
};

/** The shades in place of any fill a rule gives a box, its number first among the badges; the rest of what its rules say stays. */
export function withShade(ruled: StyleRuleMatches, marks: ShadeMarks): StyleRuleMatches {
  if (!marks.nodes.size) return ruled;
  const nodes = new Map<string, ResolvedNodeStyle>(ruled.nodes);
  for (const [id, mark] of marks.nodes) {
    const own = nodes.get(id);
    nodes.set(id, { ...own, fill: SHADE_COLOR, fillOpacity: mark.opacity, badges: [{ text: mark.text, color: SHADE_COLOR, rule: "shade" }, ...(own?.badges ?? [])], rules: own?.rules ?? [] });
  }
  return { ...ruled, nodes };
}
