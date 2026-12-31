/**
 * style-rules.ts — a document's own look, written as data.
 *
 * `settings.styleRules` lets a document (or the model writing it) say how its
 * elements look depending on what they hold: "a task whose `data.agentValidated`
 * is true gets a green ring and a Validated badge", "an edge whose source is
 * unvalidated is dashed", "a service tagged pii wears a lock". Each rule is a
 * condition (`when`) and a style, and the style is a fixed vocabulary of
 * properties with checked values, never CSS:
 *
 *  - colours are `#rgb`/`#rrggbb`/`#rrggbbaa` or a name from `STYLE_COLOR_NAMES`,
 *    so no `url(…)`, no `expression(…)`, nothing that fetches or runs;
 *  - numbers are clamped, words come from short lists, and text (a badge, a
 *    legend label) is capped and drawn as text;
 *  - a rule styles the elements it matches and nothing else: there are no
 *    selectors, so a hostile file cannot restyle the editor around the
 *    diagram, cover the page, or hide a warning.
 *
 * Conditions are data too: `{ field, equals | in | gt | … }`, combined with
 * `all`, `any` and `not`, and bounded in depth and count. There are no
 * regular expressions, so a condition cannot be made to run for ever.
 *
 * `settings.dataFields` is the other half: a document names the custom
 * fields its nodes carry in `data` ("agentValidated", a checkbox; "agent", a
 * select), and the node inspector offers an input for each — so a model can
 * invent a field, style by it, and hand a person a checkbox to change it,
 * without the host writing any code.
 *
 * Zero runtime dependencies beyond the other contract modules; schema.ts
 * imports the validators from here.
 */
import { blockedTasks, overdueWork, readyTasks, todayIso, workDone, MILESTONE_KIND, TASK_KIND, type TaskDocument, type WorkBaseline } from "./tasks";
import { criticalPath, dateSlip, planSchedule, type PlanSchedule } from "./schedule";
import { taskStateOfNode, type TaskStateDocument } from "./task-states";
import { gatedWork, type GatedNode } from "./gates";
import {
  FORBIDDEN_SEGMENTS,
  GEOMETRY_FIELDS,
  MAX_CONDITION_TESTS,
  TEST_OPS,
  MAX_CONDITION_DEPTH,
  dateTimeMs,
  parseDuration,
  holds,
  isRecord,
  validateCondition,
  walk,
  type Clock,
  type StyleCondition,
} from "./conditions";

// The condition language lives in conditions.ts; its vocabulary and types are
// part of this module's own surface too.
export {
  MAX_CONDITION_DEPTH,
  MAX_CONDITION_TESTS,
  MAX_CONDITION_VALUES,
  NOW_TOKEN,
  TODAY_TOKEN,
  type Clock,
  type StyleCondition,
  type StyleTest,
  type StyleValue,
} from "./conditions";

// ─── Vocabulary ──────────────────────────────────────────────────────────────

/** What a rule styles. Absent means "node". */
export const STYLE_RULE_TARGETS = ["node", "edge"] as const;
/** One of `STYLE_RULE_TARGETS`: whether a rule styles nodes or lines. */
export type StyleRuleTarget = (typeof STYLE_RULE_TARGETS)[number];

/** A node's outline under a rule. "none" drops it. */
export const STYLE_BORDER_STYLES = ["solid", "dashed", "dotted", "none"] as const;
/** One of `STYLE_BORDER_STYLES`. */
export type StyleBorderStyle = (typeof STYLE_BORDER_STYLES)[number];

/** A line's stroke under a rule — the same words an edge's own `style` uses. */
export const STYLE_LINE_STYLES = ["solid", "dashed", "dotted"] as const;
/** One of `STYLE_LINE_STYLES`. */
export type StyleLineStyle = (typeof STYLE_LINE_STYLES)[number];

/**
 * Colour names a rule may use instead of a hex: one mid shade each, chosen to
 * read on both the dark and the light canvas. Anything else must be a hex.
 */
export const STYLE_COLOR_NAMES: Readonly<Record<string, string>> = {
  slate: "#64748b",
  gray: "#6b7280",
  grey: "#6b7280",
  red: "#dc2626",
  orange: "#ea580c",
  amber: "#d97706",
  yellow: "#ca8a04",
  lime: "#65a30d",
  green: "#16a34a",
  emerald: "#059669",
  teal: "#0d9488",
  cyan: "#0891b2",
  sky: "#0284c7",
  blue: "#2563eb",
  indigo: "#4f46e5",
  violet: "#7c3aed",
  purple: "#9333ea",
  fuchsia: "#c026d3",
  pink: "#db2777",
  rose: "#e11d48",
  black: "#0f172a",
  white: "#f8fafc",
};

/** How many rules a document may hold; the rest are dropped. */
export const MAX_STYLE_RULES = 64;
/** How many custom fields `settings.dataFields` may declare. */
export const MAX_DATA_FIELDS = 32;
/** How many badges one card wears; later rules' badges past this are left off. */
export const MAX_RULE_BADGES = 3;

const MAX_BADGE_LENGTH = 24;
const MAX_LABEL_LENGTH = 48;
const MAX_DESCRIPTION_LENGTH = 200;
const MAX_OPTIONS = 32;

/** The default strength of a rule's `fill` when it doesn't give `fillOpacity`: a tint that reads in either theme. */
export const DEFAULT_RULE_FILL_OPACITY = 0.18;

/**
 * Values a node rule can ask about that the document doesn't store but the
 * editor works out: a task's state and whether it is blocked, ready or
 * overdue, a milestone reached, whether it decides when the plan ends, how
 * far it can slip and has, and how connected a node is.
 */
export const COMPUTED_NODE_FIELDS = [
  "$state",
  "$blocked",
  "$ready",
  "$overdue",
  "$reached",
  "$children",
  "$in",
  "$out",
  "$degree",
  "$gated",
  "$critical",
  "$slack",
  "$slip",
  "$stale",
  "$sinceUpdate",
  "$quietFor",
] as const;


// ─── Types ───────────────────────────────────────────────────────────────────

/** How a node looks under a rule. Every property is optional; later rules win property by property. */
export interface NodeRuleStyle {
  /** The node's colour — its icon, eyebrow and wash, as its own `color` would set. */
  accent?: string;
  /** The card's background, as a tint of this colour. */
  fill?: string;
  /** How strong `fill` is, 0.05–1. Default `DEFAULT_RULE_FILL_OPACITY`. */
  fillOpacity?: number;
  /** The outline's colour. */
  border?: string;
  /** The outline's style; "none" drops it. */
  borderStyle?: StyleBorderStyle;
  /** The outline's width in px, 1–6. */
  borderWidth?: number;
  /** A halo just outside the card. */
  ring?: string;
  /** The title's colour. */
  text?: string;
  /** 0.15–1: how far the card steps back. */
  opacity?: number;
  /** Strike the title through. */
  strike?: boolean;
  /** Draw this icon instead of the node's own (a built-in or registry icon name). */
  icon?: string;
  /** A short chip on the card's top edge. Several rules' badges sit side by side. */
  badge?: string;
  /** The badge's colour. Default: `ring`, else `border`, else the editor's accent. */
  badgeColor?: string;
  /** The ring breathes, on the canvas only — for work in flight. Off under reduced motion. */
  pulse?: boolean;
}

/** How a line looks under a rule. */
export interface EdgeRuleStyle {
  /** The line's colour, its arrowheads' too. */
  color?: string;
  /** The line's stroke, as an edge's own `style` says it. */
  style?: StyleLineStyle;
  /** Stroke width in px, 1–6. */
  width?: number;
  /** 0.15–1. */
  opacity?: number;
  /** Dashes flow along the line, on the canvas only. Off under reduced motion. */
  animated?: boolean;
}

/** One style rule: when its condition holds for an element, the element wears its style. */
export interface StyleRule {
  /** A stable slug, unique among the rules. Given one when absent. */
  id: string;
  /** The legend's name for what the rule marks. Absent keeps it out of the legend. */
  label?: string;
  /** One line for the legend's tooltip. */
  description?: string;
  /** Absent means "node". */
  target?: StyleRuleTarget;
  /** Node rules only: the kinds it applies to. Absent means every kind. */
  kinds?: string[];
  /** Absent means every element the target and kinds allow. */
  when?: StyleCondition;
  /** A `NodeRuleStyle` on a node rule, an `EdgeRuleStyle` on an edge rule. */
  style: NodeRuleStyle | EdgeRuleStyle;
}

/** A rule as a host or a model may write it: the id is optional, and is given one. */
export type StyleRuleInput = Omit<StyleRule, "id"> & { id?: string };

/** A custom field a document's nodes carry in `data`, offered in the node inspector. */
export interface DocumentDataField {
  /** The key in the node's `data` bag. */
  key: string;
  /** What the inspector calls it. Absent: the key, in words. */
  label?: string;
  /**
   * Absent means "text". "approval" is a person's sign-off: the inspector's
   * Approve button stores who and when (`{ by, at }`), and only a person in
   * the editor may set it — it is always `setBy: "person"`.
   */
  type?: "text" | "number" | "checkbox" | "select" | "approval";
  /**
   * Only a person in the editor may set it: an agent's update is refused, and
   * a change that arrives from outside the editor (a file an agent edited) is
   * put back. Implied by `type: "approval"`.
   */
  setBy?: "person";
  /** A select's choices: the stored value, or the value and what to call it. */
  options?: Array<string | { value: string; label: string }>;
  /** Show it only on these node kinds. Absent means every kind. */
  kinds?: string[];
  /** Shown in the input while it is empty. */
  placeholder?: string;
}

/** The inputs a data field can be. */
export const DATA_FIELD_TYPES = ["text", "number", "checkbox", "select", "approval"] as const;

/** A badge one rule hangs on a card. */
export interface RuleBadge {
  /** The badge's words, drawn as text. */
  text: string;
  /** Resolved hex, or absent for the editor's accent. */
  color?: string;
  /** The rule that hung it. */
  rule: string;
}

/**
 * What the matching rules add up to for one node: every colour already a
 * `#rrggbb`, and the ids of the rules that matched, in order.
 */
export interface ResolvedNodeStyle extends Omit<NodeRuleStyle, "badge" | "badgeColor"> {
  /** Every matching rule's badge, in rule order, at most `MAX_RULE_BADGES`. */
  badges: RuleBadge[];
  /** The ids of the rules that matched, in order. */
  rules: string[];
}

/** What the matching rules add up to for one line. */
export interface ResolvedEdgeStyle extends EdgeRuleStyle {
  /** The ids of the rules that matched, in order. */
  rules: string[];
}

/** Everything `styleRuleMatches` worked out for one document. */
export interface StyleRuleMatches {
  /** Each matched node's resolved look, by node id. */
  nodes: Map<string, ResolvedNodeStyle>;
  /** Each matched line's resolved look, by edge id. */
  edges: Map<string, ResolvedEdgeStyle>;
  /** Elements each rule matched, by rule id — every rule, matched or not. */
  counts: Map<string, number>;
  /** Which elements each rule matched, by rule id. */
  members: Map<string, Set<string>>;
  /** The rules that were applied, in order: the document's, then any passed in. */
  rules: StyleRule[];
}

/** One row of the legend: a labelled rule, what it looks like, and how many it marks. */
export interface StyleLegendEntry {
  /** The rule's id. */
  id: string;
  /** The rule's label: the row's name. */
  label: string;
  /** The rule's description: the row's tooltip. */
  description?: string;
  /** Whether it styles nodes or lines — a card swatch or a line sample. */
  target: StyleRuleTarget;
  /** How many elements it matches now. */
  count: number;
  /** Resolved colours for the swatch. */
  swatch: {
    fill?: string;
    /** How strong the fill is, for a row whose shade is what it says. */
    fillOpacity?: number;
    border?: string;
    borderStyle?: StyleBorderStyle | StyleLineStyle;
    ring?: string;
    badge?: string;
    badgeColor?: string;
    opacity?: number;
    strike?: boolean;
  };
}

/** The shape of document the matcher reads — any `DiagramTemplate` fits. */
export interface StyleRuleDocument {
  nodes: ReadonlyArray<StyleRuleNode>;
  edges: ReadonlyArray<StyleRuleEdge>;
  settings?: {
    styleRules?: readonly StyleRule[];
    taskStates?: readonly string[];
    capacity?: Readonly<Record<string, number>>;
    heartbeat?: { after?: string; when?: StyleCondition };
  };
}

/** What the matcher needs of a node by name; a rule may read any other field it has. */
export interface StyleRuleNode {
  id: string;
  kind?: string;
  parentId?: string | null;
  done?: boolean;
  stage?: string;
  data?: Record<string, unknown>;
}

/** What the matcher needs of an edge by name; a rule may read any other field it has. */
export interface StyleRuleEdge {
  id: string;
  source: string;
  target: string;
  data?: Record<string, unknown>;
}

// ─── Validation ──────────────────────────────────────────────────────────────


/**
 * A colour as a rule may store it: a hex, lowercased (`#rgb` and `#rrggbb`
 * kept as written, `#rrggbbaa` kept with its alpha), or one of
 * `STYLE_COLOR_NAMES`. Anything else — `rgb(…)`, `url(…)`, `red;
 * background:…` — is null, and the property is dropped.
 */
export function ruleColor(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim().toLowerCase();
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(text)) return text;
  return Object.prototype.hasOwnProperty.call(STYLE_COLOR_NAMES, text) ? text : null;
}

/**
 * A stored rule colour as `#rrggbb` — a name looked up, `#rgb` expanded, an
 * alpha dropped (a rule's strength is `fillOpacity` / `opacity`, in one place).
 */
export function ruleHex(color: string): string {
  const named = Object.prototype.hasOwnProperty.call(STYLE_COLOR_NAMES, color) ? STYLE_COLOR_NAMES[color]! : color;
  if (/^#[0-9a-f]{3}$/.test(named)) return `#${[...named.slice(1)].map((c) => c + c).join("")}`;
  return named.slice(0, 7);
}

const clampNumber = (raw: unknown, lo: number, hi: number, digits = 2): number | null => {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return null;
  const f = 10 ** digits;
  return Math.round(Math.min(hi, Math.max(lo, n)) * f) / f;
};

/** Text for a badge or a label: one line, trimmed, capped. Empty is null. */
function shortText(raw: unknown, max: number): string | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const text = String(raw).replace(/\s+/g, " ").trim();
  if (!text) return null;
  return [...text].slice(0, max).join("");
}

/** A slug from free text: what a rule's id is made of. */
function slug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

function validateNodeStyle(raw: Record<string, unknown>): NodeRuleStyle {
  const out: NodeRuleStyle = {};
  for (const key of ["accent", "fill", "border", "ring", "text", "badgeColor"] as const) {
    const c = ruleColor(raw[key]);
    if (c) out[key] = c;
  }
  const fillOpacity = clampNumber(raw.fillOpacity, 0.05, 1);
  if (fillOpacity !== null) out.fillOpacity = fillOpacity;
  if (STYLE_BORDER_STYLES.includes(raw.borderStyle as StyleBorderStyle)) out.borderStyle = raw.borderStyle as StyleBorderStyle;
  const borderWidth = clampNumber(raw.borderWidth, 1, 6, 1);
  if (borderWidth !== null) out.borderWidth = borderWidth;
  const opacity = clampNumber(raw.opacity, 0.15, 1);
  if (opacity !== null) out.opacity = opacity;
  if (typeof raw.strike === "boolean") out.strike = raw.strike;
  if (typeof raw.pulse === "boolean") out.pulse = raw.pulse;
  if (typeof raw.icon === "string" && /^[a-z0-9][a-z0-9-]{0,47}$/i.test(raw.icon.trim())) out.icon = raw.icon.trim();
  // A template ("Attempt {data.attempts}") is capped once filled in (badgeText), so it may run longer here.
  const badge = shortText(raw.badge, typeof raw.badge === "string" && raw.badge.includes("{") ? 80 : MAX_BADGE_LENGTH);
  if (badge) out.badge = badge;
  return out;
}

function validateEdgeStyle(raw: Record<string, unknown>): EdgeRuleStyle {
  const out: EdgeRuleStyle = {};
  const color = ruleColor(raw.color);
  if (color) out.color = color;
  if (STYLE_LINE_STYLES.includes(raw.style as StyleLineStyle)) out.style = raw.style as StyleLineStyle;
  const width = clampNumber(raw.width, 1, 6, 1);
  if (width !== null) out.width = width;
  const opacity = clampNumber(raw.opacity, 0.15, 1);
  if (opacity !== null) out.opacity = opacity;
  if (typeof raw.animated === "boolean") out.animated = raw.animated;
  return out;
}

/**
 * Coerce `settings.styleRules`. Repairs rather than rejects, like the rest of
 * the schema: an unknown style property or a colour that isn't one is
 * dropped, a number is clamped, a condition's shorthand is written out, and
 * a rule left with no style at all is dropped. At most `MAX_STYLE_RULES`.
 * Undefined when nothing survives.
 */
export function validateStyleRules(raw: unknown): StyleRule[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: StyleRule[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (out.length >= MAX_STYLE_RULES) break;
    if (!isRecord(entry)) continue;
    const target: StyleRuleTarget =
      entry.target === "edge" || entry.target === "edges" ? "edge" : "node";
    // The style may sit under `style`, or — the way a model sometimes writes
    // it — directly on the rule.
    const styleRaw = isRecord(entry.style) ? entry.style : entry;
    const style = target === "edge" ? validateEdgeStyle(styleRaw) : validateNodeStyle(styleRaw);
    if (!Object.keys(style).length) continue;

    const label = shortText(entry.label, MAX_LABEL_LENGTH) ?? undefined;
    const description = shortText(entry.description, MAX_DESCRIPTION_LENGTH) ?? undefined;
    const kinds =
      target === "node" && Array.isArray(entry.kinds)
        ? [...new Set(entry.kinds.filter((k): k is string => typeof k === "string" && !!k.trim()).map((k) => k.trim()))]
        : [];
    const hasWhen = entry.when !== undefined && entry.when !== null;
    const when = hasWhen ? validateCondition(entry.when, 1, { tests: MAX_CONDITION_TESTS }) : null;
    // A condition that was written but could not be read (in full) is NOT
    // "always": a rule meant for validated nodes must not paint every node green.
    if (hasWhen && !when) continue;

    const base =
      (typeof entry.id === "string" && slug(entry.id)) || (label && slug(label)) || `rule-${out.length + 1}`;
    let id = base;
    let bump = 2;
    while (seen.has(id)) id = `${base}-${bump++}`;
    seen.add(id);

    // Keys in one order, so a document round-trips byte-identical.
    out.push({
      id,
      ...(label ? { label } : {}),
      ...(description ? { description } : {}),
      ...(target === "edge" ? { target } : {}),
      ...(kinds.length ? { kinds } : {}),
      ...(when ? { when } : {}),
      style,
    });
  }
  return out.length ? out : undefined;
}

/** A data key, in words: "agentValidated" → "Is validated", "risk_score" → "Risk score". */
/** The title of the legend's section for looks: that of the one thing in it, else "Styles". */
export const looksTitle = (parts: ReadonlyArray<readonly [there: boolean, title: string]>): string => {
  const there = parts.filter(([has]) => has);
  return there.length === 1 ? there[0]![1] : "Styles";
};

export function dataFieldLabel(key: string): string {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return words ? words[0]!.toUpperCase() + words.slice(1) : key;
}

/**
 * Coerce `settings.dataFields`: a key per field (unique, no prototype keys),
 * a known input type, a select's options. Undefined when nothing survives.
 */
export function validateDataFields(raw: unknown): DocumentDataField[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: DocumentDataField[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (out.length >= MAX_DATA_FIELDS) break;
    const r = typeof entry === "string" ? { key: entry } : isRecord(entry) ? entry : null;
    if (!r || typeof r.key !== "string") continue;
    const key = r.key.trim().slice(0, 64);
    if (!key || FORBIDDEN_SEGMENTS.has(key) || seen.has(key)) continue;
    seen.add(key);
    const field: DocumentDataField = { key };
    const label = shortText(r.label, MAX_LABEL_LENGTH);
    if (label) field.label = label;
    const options = (Array.isArray(r.options) ? r.options : [])
      .map((o): string | { value: string; label: string } | null => {
        if (typeof o === "string" || typeof o === "number") return String(o).slice(0, MAX_LABEL_LENGTH) || null;
        if (isRecord(o) && (typeof o.value === "string" || typeof o.value === "number")) {
          const value = String(o.value).slice(0, MAX_LABEL_LENGTH);
          const name = shortText(o.label, MAX_LABEL_LENGTH);
          return value ? (name ? { value, label: name } : value) : null;
        }
        return null;
      })
      .filter((o): o is string | { value: string; label: string } => o !== null)
      .slice(0, MAX_OPTIONS);
    let type = DATA_FIELD_TYPES.includes(r.type as DocumentDataField["type"] & string)
      ? (r.type as DocumentDataField["type"])
      : r.type === "boolean"
        ? "checkbox"
        : r.type === "enum"
          ? "select"
          : undefined;
    // A select with nothing to choose from is a text box.
    if (type === "select" && !options.length) type = undefined;
    if (type && type !== "text") field.type = type;
    if (field.type === "select") field.options = options;
    if (Array.isArray(r.kinds)) {
      const kinds = [...new Set(r.kinds.filter((k): k is string => typeof k === "string" && !!k.trim()).map((k) => k.trim()))];
      if (kinds.length) field.kinds = kinds;
    }
    const placeholder = shortText(r.placeholder, MAX_LABEL_LENGTH);
    if (placeholder) field.placeholder = placeholder;
    if (r.setBy === "person" && field.type !== "approval") field.setBy = "person";
    out.push(field);
  }
  return out.length ? out : undefined;
}

/** The style properties a node rule takes, in the order the docs give them. */
export const NODE_STYLE_KEYS = [
  "accent",
  "fill",
  "fillOpacity",
  "border",
  "borderStyle",
  "borderWidth",
  "ring",
  "text",
  "opacity",
  "strike",
  "icon",
  "badge",
  "badgeColor",
  "pulse",
] as const;
/** The style properties an edge rule takes. */
export const EDGE_STYLE_KEYS = ["color", "style", "width", "opacity", "animated"] as const;
const RULE_KEYS: ReadonlySet<string> = new Set(["id", "label", "description", "target", "kinds", "when", "style"]);
const COLOR_KEYS: ReadonlySet<string> = new Set(["accent", "fill", "border", "ring", "text", "badgeColor", "color"]);

/** One thing `validateStyleRules` dropped, with a JSON Pointer relative to the rules list. */
export interface StyleRuleIssue {
  /** JSON Pointer into the rules list as given, e.g. `/2/style/fill`. */
  path: string;
  /** The same codes `validateTemplateReport` uses. */
  code: "dropped" | "unknown-key" | "unknown-value";
  /** One sentence: what was wrong, and what validation did about it. */
  message: string;
}

const shown = (value: unknown): string => {
  const text = JSON.stringify(value) ?? String(value);
  return text.length > 40 ? `${text.slice(0, 39)}…` : text;
};

/**
 * What validating these rules lost, and why — a property that isn't one, a
 * colour that isn't one, a condition that can't be read, a rule left with
 * nothing to say. The JSON editor and a model's repair loop read it; nothing
 * here changes what `validateStyleRules` keeps.
 */
export function styleRuleIssues(raw: unknown): StyleRuleIssue[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    return [{ path: "", code: "unknown-value", message: "styleRules is a list of rules, so this was dropped." }];
  }
  const out: StyleRuleIssue[] = [];
  raw.forEach((entry, i) => {
    const at = `/${i}`;
    if (i >= MAX_STYLE_RULES) {
      if (i === MAX_STYLE_RULES) {
        out.push({ path: at, code: "dropped", message: `A document keeps ${MAX_STYLE_RULES} style rules; the ${raw.length - MAX_STYLE_RULES} after them were dropped.` });
      }
      return;
    }
    if (!isRecord(entry)) {
      out.push({ path: at, code: "dropped", message: "A style rule is an object, so this was dropped." });
      return;
    }
    const target: StyleRuleTarget = entry.target === "edge" || entry.target === "edges" ? "edge" : "node";
    const inline = !isRecord(entry.style);
    const styleRaw = (inline ? entry : entry.style) as Record<string, unknown>;
    const stylePath = inline ? at : `${at}/style`;
    const allowed: readonly string[] = target === "edge" ? EDGE_STYLE_KEYS : NODE_STYLE_KEYS;
    const kept = (target === "edge" ? validateEdgeStyle(styleRaw) : validateNodeStyle(styleRaw)) as Record<string, unknown>;
    if (!inline) {
      for (const key of Object.keys(entry)) {
        if (!RULE_KEYS.has(key)) {
          out.push({ path: `${at}/${key}`, code: "unknown-key", message: `"${key}" isn't part of a style rule, so it was dropped.` });
        }
      }
    }
    for (const [key, value] of Object.entries(styleRaw)) {
      if (inline && RULE_KEYS.has(key)) continue;
      if (!allowed.includes(key)) {
        out.push({
          path: `${stylePath}/${key}`,
          code: "unknown-key",
          message: `"${key}" isn't a ${target} style property, so it was dropped. A ${target} rule takes ${allowed.join(", ")}.`,
        });
      } else if (!(key in kept)) {
        out.push({
          path: `${stylePath}/${key}`,
          code: "unknown-value",
          message: COLOR_KEYS.has(key)
            ? `${shown(value)} isn't a colour a rule can use (a hex, or a name such as green or amber), so it was dropped.`
            : `${shown(value)} isn't a value "${key}" takes, so it was dropped.`,
        });
      }
    }
    if (target === "edge" && Array.isArray(entry.kinds)) {
      out.push({ path: `${at}/kinds`, code: "unknown-key", message: `"kinds" is for node rules; an edge rule asks with "when", so it was dropped.` });
    }
    if (entry.when !== undefined && entry.when !== null && !validateCondition(entry.when, 1, { tests: MAX_CONDITION_TESTS })) {
      out.push({
        path: `${at}/when`,
        code: "dropped",
        message: `The condition couldn't be read in full — a test is {"field": "data.key", "equals": value} with only the operators ${[...TEST_OPS].join(", ")}; at most ${MAX_CONDITION_DEPTH} levels deep and ${MAX_CONDITION_TESTS} tests in all — so the rule was dropped rather than applied to more than it says.`,
      });
    } else if (!Object.keys(kept).length) {
      out.push({ path: at, code: "dropped", message: "The rule had no style property left, so it was dropped." });
    }
  });
  return out;
}

// ─── Matching ────────────────────────────────────────────────────────────────

/** What one evaluation pass knows about the document, worked out only when a rule asks. */
class MatchContext {
  readonly nodeById = new Map<string, StyleRuleNode>();
  private readonly paths = new Map<string, readonly string[]>();
  private blockedSet?: Set<string>;
  private readySet?: Set<string>;
  private gatedSet?: Set<string>;
  private overdueSet?: Set<string>;
  private criticalSet?: Set<string>;
  private planned?: PlanSchedule | null;
  private doneMap?: Map<string, boolean>;
  private degree?: { in: Map<string, number>; out: Map<string, number>; children: Map<string, number> };

  constructor(
    readonly doc: StyleRuleDocument,
    readonly clock: Clock,
  ) {
    for (const n of doc.nodes) this.nodeById.set(n.id, n);
  }

  /** A field path's segments, split once per pass rather than once per element. */
  segments(path: string): readonly string[] {
    let out = this.paths.get(path);
    if (!out) this.paths.set(path, (out = path.split(".")));
    return out;
  }

  private get taskDoc(): TaskDocument {
    return this.doc as unknown as TaskDocument;
  }

  blocked(id: string): boolean {
    this.blockedSet ??= new Set(blockedTasks(this.taskDoc).keys());
    return this.blockedSet.has(id);
  }

  ready(id: string): boolean {
    this.readySet ??= readyTasks(this.taskDoc);
    return this.readySet.has(id);
  }

  overdue(id: string): boolean {
    this.overdueSet ??= overdueWork(this.taskDoc, this.clock.today);
    return this.overdueSet.has(id);
  }

  gated(id: string): boolean {
    this.gatedSet ??= new Set(gatedWork(this.doc as unknown as { nodes: readonly GatedNode[] }, this.clock).keys());
    return this.gatedSet.has(id);
  }

  /**
   * A running element that hasn't reported within the heartbeat window: in
   * an active state (`settings.heartbeat.when`, default `data.status` is
   * "running") with a `data.updatedAt` older than `after` (default 15m). One
   * that never reported has no heartbeat to miss, so is never stale.
   */
  stale(node: StyleRuleNode): boolean {
    const beat = this.doc.settings?.heartbeat;
    const at = dateTimeMs(node.data?.updatedAt);
    if (!Number.isFinite(at)) return false;
    const running = beat?.when
      ? holds(beat.when, (path) => nodeFieldValue(this, node, this.segments(path), true), this.clock)
      : node.data?.status === "running";
    const after = parseDuration(beat?.after ?? "15m") ?? 9e5;
    return running && this.clock.now - at > after;
  }

  reached(id: string): boolean {
    this.doneMap ??= workDone(this.taskDoc);
    return !!this.doneMap.get(id);
  }

  /** The plan by its dates; null for one without them. */
  private plan(): PlanSchedule | null {
    if (this.planned === undefined) this.planned = planSchedule(this.taskDoc, { today: this.clock.today });
    return this.planned;
  }

  /** On the chain that decides when the plan ends, by its dates or, without them, its points. */
  critical(id: string): boolean {
    this.criticalSet ??= new Set(criticalPath(this.taskDoc, { today: this.clock.today })?.nodes);
    return this.criticalSet.has(id);
  }

  slack(id: string): number | undefined {
    const w = this.plan()?.work.get(id);
    return w && !w.done ? w.slack : undefined;
  }

  counts() {
    if (!this.degree) {
      const d = { in: new Map<string, number>(), out: new Map<string, number>(), children: new Map<string, number>() };
      for (const e of this.doc.edges) {
        d.out.set(e.source, (d.out.get(e.source) ?? 0) + 1);
        d.in.set(e.target, (d.in.get(e.target) ?? 0) + 1);
      }
      for (const n of this.doc.nodes) if (n.parentId) d.children.set(n.parentId, (d.children.get(n.parentId) ?? 0) + 1);
      this.degree = d;
    }
    return this.degree;
  }

  state(node: StyleRuleNode): string | undefined {
    return taskStateOfNode(this.doc as unknown as TaskStateDocument, node);
  }
}

function computedNodeValue(ctx: MatchContext, node: StyleRuleNode, name: string): unknown {
  switch (name) {
    case "$state":
      return ctx.state(node);
    case "$blocked":
      return node.kind === TASK_KIND ? ctx.blocked(node.id) : undefined;
    case "$ready":
      return node.kind === TASK_KIND ? ctx.ready(node.id) : undefined;
    case "$overdue":
      return node.kind === TASK_KIND || node.kind === MILESTONE_KIND ? ctx.overdue(node.id) : undefined;
    case "$reached":
      return node.kind === MILESTONE_KIND ? ctx.reached(node.id) : undefined;
    case "$children":
      return ctx.counts().children.get(node.id) ?? 0;
    case "$in":
      return ctx.counts().in.get(node.id) ?? 0;
    case "$out":
      return ctx.counts().out.get(node.id) ?? 0;
    case "$degree":
      return (ctx.counts().in.get(node.id) ?? 0) + (ctx.counts().out.get(node.id) ?? 0);
    case "$gated":
      return node.kind === TASK_KIND || node.kind === MILESTONE_KIND ? ctx.gated(node.id) : undefined;
    case "$critical":
      return node.kind === TASK_KIND || node.kind === MILESTONE_KIND ? ctx.critical(node.id) : undefined;
    case "$slack":
      // Weekdays it can finish later without moving the end; none once it is done.
      return node.kind === TASK_KIND || node.kind === MILESTONE_KIND ? ctx.slack(node.id) : undefined;
    case "$slip":
      return dateSlip(node as { date?: string; baseline?: WorkBaseline });
    case "$sinceUpdate": {
      const at = dateTimeMs(node.data?.updatedAt);
      return Number.isFinite(at) ? Math.max(0, Math.floor((ctx.clock.now - at) / 6e4)) : undefined;
    }
    case "$quietFor": {
      // The same silence, in words a badge can carry: 45m, 3h, 2d.
      const at = dateTimeMs(node.data?.updatedAt);
      if (!Number.isFinite(at)) return undefined;
      const m = Math.max(0, Math.floor((ctx.clock.now - at) / 6e4));
      return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
    }
    case "$stale":
      return ctx.stale(node);
    default:
      return undefined;
  }
}

function nodeFieldValue(ctx: MatchContext, node: StyleRuleNode, segments: readonly string[], hop: boolean): unknown {
  const [head, ...rest] = segments;
  if (head === undefined) return undefined;
  if (head.startsWith("$")) return rest.length ? undefined : computedNodeValue(ctx, node, head);
  if (head === "parent" && hop) {
    const parent = typeof node.parentId === "string" ? ctx.nodeById.get(node.parentId) : undefined;
    return parent && rest.length ? nodeFieldValue(ctx, parent, rest, false) : undefined;
  }
  if (GEOMETRY_FIELDS.has(head)) return undefined;
  return walk(node, segments);
}

function edgeFieldValue(ctx: MatchContext, edge: StyleRuleEdge, segments: readonly string[]): unknown {
  const [head, ...rest] = segments;
  if ((head === "source" || head === "target") && rest.length) {
    const end = ctx.nodeById.get(edge[head]);
    return end ? nodeFieldValue(ctx, end, rest, false) : undefined;
  }
  if (head === undefined || GEOMETRY_FIELDS.has(head)) return undefined;
  return walk(edge, segments);
}

function addBadge(badges: RuleBadge[], text: string, color: string | undefined, rule: string): void {
  if (badges.length >= MAX_RULE_BADGES || badges.some((b) => b.text === text)) return;
  badges.push(color ? { text, color, rule } : { text, rule });
}

/**
 * A badge's words with each `{path}` filled in from the element — the same
 * paths conditions read: "Attempt {data.attempts}" → "Attempt 3". Null when a
 * placeholder has no value, so the badge is left off rather than reading
 * "Attempt ". The result is text, capped like any badge.
 */
export function badgeText(template: string, read: (path: string) => unknown): string | null {
  if (!template.includes("{")) return template;
  let missing = false;
  const text = template.replace(/\{([^{}]{1,120})\}/g, (_, path: string) => {
    const value = read(path.trim());
    if (value === undefined || value === null || value === "" || typeof value === "object") {
      missing = true;
      return "";
    }
    return typeof value === "number" ? String(Math.round(value * 100) / 100) : String(value);
  });
  if (missing) return null;
  const flat = text.replace(/\s+/g, " ").trim();
  return flat ? [...flat].slice(0, MAX_BADGE_LENGTH).join("") : null;
}

/** A badge template as the legend shows it: each placeholder a "…". */
export const badgeSample = (template: string): string => template.replace(/\{[^{}]{1,120}\}/g, "…");

function applyNodeStyle(into: ResolvedNodeStyle, style: NodeRuleStyle, rule: string, read?: (path: string) => unknown): void {
  for (const key of ["accent", "fill", "border", "ring", "text"] as const) {
    if (style[key]) into[key] = ruleHex(style[key]!);
  }
  for (const key of ["fillOpacity", "borderStyle", "borderWidth", "opacity", "strike", "pulse", "icon"] as const) {
    if (style[key] !== undefined) (into as unknown as Record<string, unknown>)[key] = style[key];
  }
  const text = style.badge ? (read ? badgeText(style.badge, read) : style.badge) : null;
  if (text) {
    const color = style.badgeColor ?? style.ring ?? style.border ?? style.accent;
    addBadge(into.badges, text, color ? ruleHex(color) : undefined, rule);
  }
}

function applyEdgeStyle(into: ResolvedEdgeStyle, style: EdgeRuleStyle): void {
  if (style.color) into.color = ruleHex(style.color);
  for (const key of ["style", "width", "opacity", "animated"] as const) {
    if (style[key] !== undefined) (into as unknown as Record<string, unknown>)[key] = style[key];
  }
}

/** What `styleRuleMatches` may be told besides the document. */
export interface StyleRuleOptions {
  /** Rules applied after the document's own — a host's, which win where both say something. */
  extraRules?: readonly StyleRule[];
  /** `YYYY-MM-DD` for `$today` and `$overdue`. Default: today, local time. */
  today?: string;
  /** This moment, in ms, for `$now`, `$stale` and `$sinceUpdate`. Default: `Date.now()`. */
  now?: number;
}

/**
 * Apply the document's style rules (and any extra ones) to every node and
 * edge. Rules apply in order and later ones win property by property, the
 * way stylesheet rules do; badges add up, to `MAX_RULE_BADGES`. An element
 * no rule matches is absent from the maps.
 */
export function styleRuleMatches(doc: StyleRuleDocument, opts: StyleRuleOptions = {}): StyleRuleMatches {
  // Ids are unique within each list, not across them: a host's "validated"
  // beside the document's own gets a suffix, so counts, the legend and its
  // focus each keep their own rule.
  const seen = new Set<string>();
  const rules = [...(doc.settings?.styleRules ?? []), ...(opts.extraRules ?? [])].map((rule) => {
    let id = rule.id;
    for (let bump = 2; seen.has(id); bump++) id = `${rule.id}-${bump}`;
    seen.add(id);
    return id === rule.id ? rule : { ...rule, id };
  });
  const out: StyleRuleMatches = { nodes: new Map(), edges: new Map(), counts: new Map(), members: new Map(), rules };
  if (!rules.length) return out;
  const clock: Clock = { today: opts.today ?? todayIso(), now: opts.now ?? Date.now() };
  const ctx = new MatchContext(doc, clock);

  for (const rule of rules) {
    const members = new Set<string>();
    out.members.set(rule.id, members);
    if (rule.target === "edge") {
      for (const edge of doc.edges) {
        const read = (path: string) => edgeFieldValue(ctx, edge, ctx.segments(path));
        if (rule.when && !holds(rule.when, read, clock)) continue;
        members.add(edge.id);
        let into = out.edges.get(edge.id);
        if (!into) out.edges.set(edge.id, (into = { rules: [] }));
        into.rules.push(rule.id);
        applyEdgeStyle(into, rule.style as EdgeRuleStyle);
      }
    } else {
      const kinds = rule.kinds?.length ? new Set(rule.kinds) : null;
      for (const node of doc.nodes) {
        if (kinds && !kinds.has(node.kind ?? "")) continue;
        const read = (path: string) => nodeFieldValue(ctx, node, ctx.segments(path), true);
        if (rule.when && !holds(rule.when, read, clock)) continue;
        members.add(node.id);
        let into = out.nodes.get(node.id);
        if (!into) out.nodes.set(node.id, (into = { badges: [], rules: [] }));
        into.rules.push(rule.id);
        applyNodeStyle(into, rule.style as NodeRuleStyle, rule.id, read);
      }
    }
    out.counts.set(rule.id, members.size);
  }
  return out;
}

/**
 * Whether one condition holds for one node of a document — what the matcher
 * asks of every node, for a caller that wants to ask it of one.
 */
export function nodeMatches(doc: StyleRuleDocument, nodeId: string, condition: StyleCondition, today = todayIso(), now = Date.now()): boolean {
  const clock: Clock = { today, now };
  const ctx = new MatchContext(doc, clock);
  const node = ctx.nodeById.get(nodeId);
  if (!node) return false;
  return holds(condition, (path) => nodeFieldValue(ctx, node, ctx.segments(path), true), clock);
}

/**
 * The legend: one row per rule with a `label`, in order, with what it looks
 * like and how many elements it marks right now.
 */
export function styleLegend(matches: StyleRuleMatches): StyleLegendEntry[] {
  const out: StyleLegendEntry[] = [];
  for (const rule of matches.rules) {
    if (!rule.label) continue;
    const target: StyleRuleTarget = rule.target === "edge" ? "edge" : "node";
    const swatch: StyleLegendEntry["swatch"] = {};
    if (target === "edge") {
      const s = rule.style as EdgeRuleStyle;
      if (s.color) swatch.border = ruleHex(s.color);
      if (s.style) swatch.borderStyle = s.style;
      if (s.opacity !== undefined) swatch.opacity = s.opacity;
    } else {
      const s = rule.style as NodeRuleStyle;
      const fill = s.fill ?? s.accent;
      if (fill) swatch.fill = ruleHex(fill);
      const border = s.border ?? s.accent;
      if (border) swatch.border = ruleHex(border);
      if (s.borderStyle) swatch.borderStyle = s.borderStyle;
      if (s.ring) swatch.ring = ruleHex(s.ring);
      if (s.badge) swatch.badge = badgeSample(s.badge);
      const badgeColor = s.badgeColor ?? s.ring ?? s.border ?? s.accent;
      if (s.badge && badgeColor) swatch.badgeColor = ruleHex(badgeColor);
      if (s.opacity !== undefined) swatch.opacity = s.opacity;
      if (s.strike) swatch.strike = true;
    }
    out.push({
      id: rule.id,
      label: rule.label,
      ...(rule.description ? { description: rule.description } : {}),
      target,
      count: matches.counts.get(rule.id) ?? 0,
      swatch,
    });
  }
  return out;
}

/**
 * The custom fields the inspector offers for a node: the host's first, then
 * the document's own, each key once, each limited to its kinds.
 */
export function dataFieldsFor<F extends { key: string; kinds?: readonly string[] }>(
  kind: string,
  host: readonly F[] | undefined,
  documentFields: readonly F[] | undefined,
): F[] {
  const out: F[] = [];
  // A key the host defines is the host's, on every kind: its `kinds` keep the
  // field off a node, and a document field of the same name doesn't put it back.
  const hostKeys = new Set((host ?? []).map((f) => f.key));
  const seen = new Set<string>();
  for (const f of [...(host ?? []), ...(documentFields ?? []).filter((f) => !hostKeys.has(f.key))]) {
    if (seen.has(f.key)) continue;
    seen.add(f.key);
    if (f.kinds?.length && !f.kinds.includes(kind)) continue;
    out.push(f);
  }
  return out;
}

/**
 * The `data` keys only a person in the editor may set: approvals, and any
 * field marked `setBy: "person"`.
 */
export function personOnlyKeys(fields: readonly DocumentDataField[] | undefined): Set<string> {
  return new Set((fields ?? []).filter((f) => f.type === "approval" || f.setBy === "person").map((f) => f.key));
}
