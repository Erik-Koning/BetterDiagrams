/**
 * legend.ts — the key to a diagram's own notation.
 *
 * The legend has always explained what a document ADDS to the picture: its
 * infrastructure providers, its relationship kinds, its lit paths, its
 * people. This is the part that explains the picture itself — which shape
 * and colour is which kind of element, and what a dashed or an amber line
 * means — for a reader who was never told.
 *
 * It is opt-in (`settings.legend.symbols: "show"`), because a team that
 * draws these every day doesn't need it and a picture is better without a
 * box it doesn't need. It is derived, never written: the rows are whatever
 * the canvas in front of the reader draws, counted. The one thing a person
 * (or a model) writes is what a line style, a line colour or the word in a
 * badge MEANS here (`lineStyles`, `lineColors`, `badges`), because that is a
 * fact about the document, not about the notation.
 */
import {
  ANNOTATION_KINDS,
  EDGE_COLORS,
  EDGE_STYLES,
  POINT_KINDS,
  type DiagramSettings,
  type DiagramTemplate,
  type EdgeStyle,
  type LegendSettings,
} from "./schema";
import { MAX_END_BADGE_TEXT, type EndBadge } from "./line-ends";
import { cardKindOf } from "./open-frames";

/**
 * What each line style means when the document doesn't say: the convention
 * the system prompt gives a model, so a generated diagram's key is right
 * without anyone writing it.
 */
export const DEFAULT_LINE_STYLE_MEANINGS: Readonly<Record<EdgeStyle, string>> = {
  solid: "Synchronous",
  dashed: "Asynchronous",
  dotted: "Optional",
};

/** The longest meaning kept: a legend row is a few words, not a sentence. */
export const MAX_LEGEND_MEANING = 60;

export interface SymbolKeyKind {
  kind: string;
  count: number;
}

export interface SymbolKeyStyle {
  style: EdgeStyle;
  count: number;
  /** What it means: the document's own words, else the default. */
  label: string;
  /** Whether the document said so itself. */
  stated: boolean;
}

export interface SymbolKeyColor {
  color: string;
  count: number;
  /** What the colour means here; "" for one in use that nobody has named. */
  label: string;
}

/** A badge the lines' ends wear, listed once by its word. */
export interface SymbolKeyBadge {
  text: string;
  /** How it is drawn, and in which line colour, where it is first seen. */
  badge: EndBadge;
  color: string;
  count: number;
  /** What the word stands for; "" for one nobody has explained. */
  label: string;
}

/** The key's rows: kinds of element, then what the lines' styles, colours and badges mean. */
export interface SymbolKey {
  kinds: SymbolKeyKind[];
  styles: SymbolKeyStyle[];
  colors: SymbolKeyColor[];
  badges: SymbolKeyBadge[];
}

export interface SymbolKeyOptions {
  /** The order kinds are listed in — a registry's `kindOrder`. Others follow, as first drawn. */
  kindOrder?: readonly string[];
  /** Kinds that are notes, not elements. Defaults to ANNOTATION_KINDS. */
  annotationKinds?: readonly string[];
  /** Kinds that are a bare arrow end. Defaults to POINT_KINDS. */
  pointKinds?: readonly string[];
  /**
   * Also list the colours and badges in use that have no meaning yet, with
   * an empty label — for an editor, where the row is where the meaning is
   * typed. A picture lists only what it can explain.
   */
  unnamedColors?: boolean;
}

/** Whether the document asks for the key to its notation. */
export function symbolsShown(settings: DiagramSettings | undefined): boolean {
  return settings?.legend?.symbols === "show";
}

/**
 * The key for what is DRAWN: the nodes and lines of the canvas in front of
 * the reader (a drilled level, a folded group's chip — never the whole
 * document), so the key says what the eye can check.
 *
 * - Every kind of element drawn, with how many; notes and bare arrow ends
 *   are not elements.
 * - The line styles in use, once they tell lines apart: two or more in use,
 *   or one the document gives a meaning. A line that states a relationship
 *   kind is the Relationships section's to explain, and isn't counted here.
 * - The line colours the document gives a meaning (and, for an editor, the
 *   others in use; see `unnamedColors`). The neutral grey says nothing
 *   unless it is named.
 * - The badges at the lines' ends the document explains (for an editor, the
 *   others too), one row a word, whichever kind of line wears it.
 */
export function symbolKey(
  drawn: {
    nodes: ReadonlyArray<{ kind: string }>;
    edges: ReadonlyArray<{ style?: string; color?: string; relation?: string; startBadge?: EndBadge; endBadge?: EndBadge }>;
  },
  settings: DiagramSettings | undefined,
  opts: SymbolKeyOptions = {},
): SymbolKey {
  const skip = new Set<string>([...(opts.annotationKinds ?? ANNOTATION_KINDS), ...(opts.pointKinds ?? POINT_KINDS)]);
  const kindCounts = new Map<string, number>();
  for (const node of drawn.nodes) {
    if (skip.has(node.kind)) continue;
    // Drawn open or closed, it is the same element.
    const kind = cardKindOf(node.kind) ?? node.kind;
    kindCounts.set(kind, (kindCounts.get(kind) ?? 0) + 1);
  }
  const order = opts.kindOrder ?? [];
  const kinds = [
    ...order.filter((kind) => kindCounts.has(kind)),
    ...[...kindCounts.keys()].filter((kind) => !order.includes(kind)),
  ].map((kind) => ({ kind, count: kindCounts.get(kind)! }));

  const styleCounts = new Map<EdgeStyle, number>();
  const colorCounts = new Map<string, number>();
  for (const edge of drawn.edges) {
    if (edge.relation) continue;
    const style = (EDGE_STYLES as readonly string[]).includes(edge.style ?? "") ? (edge.style as EdgeStyle) : "solid";
    styleCounts.set(style, (styleCounts.get(style) ?? 0) + 1);
    const color = edge.color || "slate";
    colorCounts.set(color, (colorCounts.get(color) ?? 0) + 1);
  }
  const meanings = settings?.legend;
  const inUse = EDGE_STYLES.filter((style) => styleCounts.has(style));
  const styles =
    inUse.length > 1 || inUse.some((style) => meanings?.lineStyles?.[style])
      ? inUse.map((style) => ({
          style,
          count: styleCounts.get(style)!,
          label: meanings?.lineStyles?.[style] ?? DEFAULT_LINE_STYLE_MEANINGS[style],
          stated: !!meanings?.lineStyles?.[style],
        }))
      : [];

  const colorOrder = [...EDGE_COLORS, ...[...colorCounts.keys()].filter((c) => !(EDGE_COLORS as readonly string[]).includes(c))];
  const colors = colorOrder
    .filter((color) => colorCounts.has(color))
    .map((color) => ({
      color,
      count: colorCounts.get(color)!,
      label: (meanings?.lineColors as Record<string, string> | undefined)?.[color] ?? "",
    }))
    .filter((row) => row.label || (opts.unnamedColors && row.color !== "slate"));

  const badgeRows = new Map<string, SymbolKeyBadge>();
  for (const edge of drawn.edges) {
    for (const badge of [edge.startBadge, edge.endBadge]) {
      if (!badge?.text) continue;
      const row = badgeRows.get(badge.text);
      if (row) row.count += 1;
      else {
        const label = meanings?.badges && Object.hasOwn(meanings.badges, badge.text) ? meanings.badges[badge.text]! : "";
        badgeRows.set(badge.text, { text: badge.text, badge, color: edge.color || "slate", count: 1, label });
      }
    }
  }
  const badges = [...badgeRows.values()].filter((row) => row.label || opts.unnamedColors);

  return { kinds, styles, colors, badges };
}

/** How many rows a key has, across its sections. */
export function symbolKeySize(key: SymbolKey): number {
  return key.kinds.length + key.styles.length + key.colors.length + key.badges.length;
}

/** `settings` with its `legend` replaced, and dropped when it says nothing. */
function withLegend(template: DiagramTemplate, legend: LegendSettings): DiagramTemplate {
  const kept: LegendSettings = {
    ...(legend.symbols === "show" ? { symbols: "show" } : {}),
    ...(legend.lineStyles && Object.keys(legend.lineStyles).length ? { lineStyles: legend.lineStyles } : {}),
    ...(legend.lineColors && Object.keys(legend.lineColors).length ? { lineColors: legend.lineColors } : {}),
    ...(legend.badges && Object.keys(legend.badges).length ? { badges: legend.badges } : {}),
  };
  const { legend: _old, ...rest } = template.settings ?? {};
  const settings = Object.keys(kept).length ? { ...rest, legend: kept } : rest;
  if (Object.keys(settings).length) return { ...template, settings };
  const { settings: _dropped, ...bare } = template;
  return bare as DiagramTemplate;
}

/** Show the key to the notation, or stop showing it. What its lines mean is kept either way. */
export function setLegendSymbols(template: DiagramTemplate, show: boolean): DiagramTemplate {
  if (symbolsShown(template.settings) === show) return template;
  return withLegend(template, { ...template.settings?.legend, symbols: show ? "show" : "hide" });
}

/**
 * Say what a line style, a line colour or a badge's word means in this
 * document; an empty meaning takes the document's own word back (a style then
 * reads its default again). The same document comes back when nothing changes,
 * or when `key` is not a line style (`EDGE_STYLES`), a colour (`EDGE_COLORS`)
 * or a word a badge can hold, which a document could not keep.
 */
export function setLegendMeaning(
  template: DiagramTemplate,
  what: "style" | "color" | "badge",
  key: string,
  meaning: string,
): DiagramTemplate {
  const field = what === "style" ? "lineStyles" : what === "color" ? "lineColors" : "badges";
  if (what === "badge") {
    if (!key.trim() || [...key].length > MAX_END_BADGE_TEXT || key === "__proto__") return template;
  } else if (!(what === "style" ? (EDGE_STYLES as readonly string[]) : (EDGE_COLORS as readonly string[])).includes(key)) return template;
  const current = (template.settings?.legend?.[field] ?? {}) as Record<string, string>;
  // Cut by characters, never in half of one (an emoji is two code units).
  const text = [...meaning.replace(/\s+/g, " ").trim()].slice(0, MAX_LEGEND_MEANING).join("");
  if ((current[key] ?? "") === text) return template;
  const { [key]: _old, ...rest } = current;
  return withLegend(template, { ...template.settings?.legend, [field]: text ? { ...rest, [key]: text } : rest });
}
