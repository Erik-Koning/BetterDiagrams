/**
 * draw.ts — the export renderer as ONE emitter and two thin backends.
 *
 * Previously the canvas and SVG exporters were hand-kept mirrors: every visual
 * change had to be made twice, and they drifted (three different seq-badge
 * offset formulas at one point). Now a single `emitTemplate` walks the diagram
 * once and produces draw commands; `drawToCanvas` and `drawToSvg` translate
 * them mechanically. A backend cannot drift from the other because neither
 * contains any layout or styling decisions.
 *
 * Text measurement is deliberately APPROXIMATE (fixed per-font width factors)
 * so the emitter needs no canvas context — identical wrapping everywhere
 * matters more than typographically exact wrapping somewhere.
 *
 * The emitter takes an `ExportPalette`, which is what makes light-mode exports
 * a parameter instead of a second renderer.
 */
import {
  absolutePosition,
  depthOf,
  closedContainers,
  hiddenByCollapse,
  levelOnlyEdges,
  templateBounds,
  visibleAnchor,
  visibleElements,
  COLLAPSED_SIZE,
  DEFAULT_CONTAINER_OPACITY,
  OPEN_FRAME_OPACITY,
  LANE_KINDS,
  STEP_KINDS,
  isProcessKind,
  DEFAULT_ZONE_OPACITY,
  EDGE_COLOR_HEX,
  EDGE_DASH,
  DEFAULT_FONT_SIZE,
  DESC_FONT_SIZE,
  DESC_LINE_H,
  FIELD_ROW_H,
  fieldRowT,
  FIELD_TAG_HIDDEN,
  fieldTagBadge,
  fieldAnchors,
  descriptionOverRows,
  fieldListTop,
  fieldsBoxHeight,
  nodeTextWidth,
  resolveRouting,
  type DiagramEdge,
  rollUpLines,
  stackLevels,
  drawnFrames,
  lineEndSlots,
  withEndSlots,
  wrappedDescWidth,
  wrappedTextBox,
  defaultTextAlign,
  safeUrl,
  FILE_LINK_PREFIX,
  isBoundaryNodeId,
  ghostSourceId,
  isGhostNodeId,
  saidStatus,
  type DiagramNode,
  type DiagramSettings,
  type DiagramTemplate,
  type ViewEdge,
  type ViewNode,
  captionShift,
  markerRoom,
} from "../contract/schema";
import { operationsFrom } from "../contract/operations";
import { FOLD_CHIP, PERSON_KIND, isBranch, isTopicKind, teamKey, topicStyle, treeLooks, wordsOnly } from "../contract/trees";
import { isNonInterrupting, markerPaths } from "../contract/markers";
import { zoneChipRadius, zoneCornerRadius, zoneOutline, type DiagramZone } from "../contract/zones";
import { dateToDay, effectiveNodeDates, formatDiagramDate, isOverdue, laterDate, type DiagramDate } from "../contract/timeline";
import {
  crowsFootPath,
  dashedStroke,
  edgeGeometryFor,
  edgeHeadPath,
  endGlyphInset,
  type Box,
  type EdgeGeometry,
} from "../contract/geometry";
import {
  endTextPlace,
  END_TEXT_FONT,
  endBadgeSwatch,
  endInset,
  glyphPlace,
  lineEndMarks,
  placeEndBadge,
  pointIsMarked,
  type EndBadge,
  type PlacedBadge,
} from "../contract/line-ends";
import { boundsOf, edgeWordsRect, sampleGeometry } from "../contract/layout-lint";
import {
  assigneeSwatch,
  assigneeSwatches,
  edgeLabelLayout,
  fitChips,
  footBarPath,
  formatPoints,
  silhouettePath,
  teamColor,
} from "./shapes";
import {
  ASSIGNEE_FONT,
  ASSIGNEE_GAP,
  ASSIGNEE_INSET,
  ASSIGNEE_STRIP_HEIGHT,
  MILESTONE_KIND,
  TASK_KIND,
  assigneeChipWidth,
  blockedTasks,
  hasAssigneeStrip,
  isWorkItem,
  lineNote,
  nameTagsReach,
  overdueWork,
  planProgress,
  readyTasks,
  rollupFraction,
  rollupLabel,
  slipText,
  taskAssignees,
  taskRollups,
  taskWorkload,
  todayIso,
  workDone,
  type TaskRollup,
} from "../contract/tasks";
import { BASELINE_BAR, baselineMarks, dayX, isRoadmap, roadmapAxisOf, roadmapTicks, baselineDiamond, unscheduledEdge, type RoadmapAxis } from "../contract/roadmap";
import { dateSlip, planStatus, planStatusRows } from "../contract/schedule";
import { everyRelation, kindDef, iconArt, providerDef, registryFor, relationDef, zoneInk, type ResolvedRegistry } from "./registry-types";
import { loadedIconImage } from "./svg-icon";
import { resolveStudioMode, type StudioMode } from "./theme";
import { symbolKey, symbolsShown } from "../contract/legend";
import type { LegendSection } from "./legend-sections";
import { TASK_DONE_INK, taskStateInk, taskStateLabel, taskStatePill, taskStatesOf } from "../contract/task-states";
import {
  DEFAULT_RULE_FILL_OPACITY,
  looksTitle,
  styleLegend,
  styleRuleMatches,
  type ResolvedNodeStyle,
  type StyleLegendEntry,
  type StyleRule,
  type StyleRuleDocument,
} from "../contract/style-rules";
import { linesLeftOut } from "../contract/left-out";
import { documentNodeId, representatives } from "./path-view";
import { drawnLineage, LINEAGE_COLOR, LINEAGE_DASH, LINEAGE_WIDTH, lineageCurve, lineageLegend, MAX_LINEAGE_DRAWN, type LineageCurve, type LineagePoint } from "../contract/lineage-lines";
import type { FieldRef } from "../contract/fields";
import { shadeLegend, shadeMarks, withShade } from "../contract/shade";
import { lineThreats, threatLegend, threatMark, threatMarks, withThreatBadges } from "../contract/threats";

export const PAD = 48;

/** The container frame's corner, and therefore its name chip's outer corner. */
const GROUP_RADIUS = 10;
/** The icon in the corner of an element drawn open. */
const FRAME_ICON = 16;

export const GRID = 24;

/**
 * The legend box's size, and the height of the title block above the content.
 * They are constants because the page's reserved margins are computed from
 * them BEFORE anything is drawn — the chrome has to get real space, not paint
 * over the diagram in the padding.
 */
const LEGEND_W = 150;
const LEGEND_ROW_H = 18;
/**
 * The legend's own padding, the height its title row occupies, and how far the
 * whole box sits in from the page corner.
 *
 * They are named because they were not: the box was built from an 8 here and a
 * 26 there, which left 7px above "INFRASTRUCTURE" and 1px under the last row —
 * the bottom row's descenders sat ON the border — and pinned the box 8px from
 * a page edge everything else clears by 48. They also have to agree with
 * `legendH`, which is computed from them before anything is drawn.
 */
export const LEGEND_PAD = 12;
const LEGEND_TITLE_H = 18;
const LEGEND_INSET = 16;
/** Between the infra key and the relationships key when the box shows both. */
const LEGEND_SECTION_GAP = 8;
const TITLE_BLOCK_H = 46;
/**
 * A roadmap's ruler — the strip naming its weeks, months or quarters — and
 * the clear space between it and the drawing. Reserved below the title and
 * legend's headroom, so it never shares a row with either.
 */
const RULER_H = 26;
const RULER_GAP = 10;

/**
 * A note's line pitch, as a factor of its own font size: 1.4 is what
 * `.as-annotation` inherits from the editor root, 1.3 what its description
 * line sets. The export used a flat `size + 5`, which agreed with the canvas
 * at the default 13px and drifted badly at the large sizes notes are often set
 * in — a 26px note lost four points of leading per line.
 */
const ANNOTATION_LINE_HEIGHT = 1.4;
const ANNOTATION_DESC_LINE_HEIGHT = 1.3;

// ─── Palette ─────────────────────────────────────────────────────────────────

export interface ExportPalette {
  /** Page background. */
  bg: string;
  /** Node/chip body base. */
  surface: string;
  /** Chip/label surfaces one step off the base. */
  surface2: string;
  /** Primary text. */
  text: string;
  /** Secondary text. */
  textDim: string;
  /** Tertiary text (counts, eyebrows). */
  textFaint: string;
  /** Hairlines. */
  border: string;
  /** Grid dots. */
  gridDot: string;
  /** Ink on accent-coloured chips (the seq badge number). */
  accentInk: string;
  /** Deprecated status text (salmon family). */
  warn?: string;
  /** Past-due date chips on not-yet-active elements (amber family). */
  overdue?: string;
  /**
   * Per-edge-colour overrides. An object, or a JSON string of one —
   * `paletteFromTheme` has to squeeze through a string map, so the emitters
   * accept either.
   */
  edgeColors?: Record<string, string> | string;
  /** Per-participant-kind accents for the sequence emitter. Same encoding. */
  seqAccents?: Record<string, string> | string;
  /**
   * Per-node-kind accents. Same encoding, and the same reason the other two
   * exist: the registry's hues were picked for the dark canvas and sit around
   * 2:1 on a white card, so a light export drew its kind eyebrows and icons in
   * colours the screen had already replaced.
   */
  nodeAccents?: Record<string, string> | string;
  /**
   * The highlighter one route is singled out in — the theme's `routeColor`.
   * Only the interactive HTML export draws routes; absent, it takes the
   * built-in dark or light theme's, by the page's background.
   */
  routeColor?: string;
}

/** Normalize the record-or-JSON palette fields. */
export function paletteRecord(
  value: Record<string, string> | string | undefined,
): Record<string, string> | undefined {
  if (!value) return undefined;
  if (typeof value !== "string") return value;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export const DARK_EXPORT_PALETTE: ExportPalette = {
  bg: "#0f172a",
  surface: "#0b1220",
  surface2: "#1e293b",
  text: "#e2e8f0",
  textDim: "#94a3b8",
  textFaint: "#64748b",
  border: "#334155",
  gridDot: "#1e293b",
  accentInk: "#04121f",
  warn: "#fa8072",
  overdue: "#f59e0b",
};

/** The light node-kind accents, mirroring LIGHT_THEME.nodeAccents. */
const LIGHT_NODE_ACCENTS: Record<string, string> = {
  service: "#0369a1",
  database: "#b45309",
  queue: "#6d28d9",
  gateway: "#047857",
  client: "#0e7490",
  external: "#334155",
  actor: "#c2410c",
  icon: "#475569",
  system: "#1d4ed8",
  table: "#0f766e",
  group: "#475569",
  text: "#475569",
  point: "#475569",
  decision: "#a16207",
  terminator: "#15803d",
  io: "#0369a1",
  process: "#0e7490",
  subprocess: "#0e7490",
  document: "#475569",
  state: "#7e22ce",
  start: "#15803d",
  end: "#be123c",
  event: "#b45309",
  exclusive: "#c2410c",
  parallel: "#c2410c",
  inclusive: "#c2410c",
  lane: "#475569",
  chart: "#0369a1",
  "lm-small": "#a21caf",
  "lm-medium": "#9333ea",
  llm: "#7e22ce",
};

export const LIGHT_EXPORT_PALETTE: ExportPalette = {
  bg: "#f8fafc",
  surface: "#ffffff",
  surface2: "#f1f5f9",
  text: "#0f172a",
  textDim: "#475569",
  textFaint: "#94a3b8",
  border: "#e2e8f0",
  gridDot: "#e2e8f0",
  accentInk: "#ffffff",
  // Kept in step with LIGHT_THEME by hand, because they are the same decision
  // made twice: a host passing `theme={LIGHT_THEME}` gets those values through
  // `paletteFromTheme`, and a host that exports without a theme gets these.
  // Drifting apart means two light exports of the same diagram with different
  // colours. Every hue below clears 4.5:1 on this background.
  warn: "#c2410c",
  overdue: "#b45309",
  edgeColors: { slate: "#475569", sky: "#0369a1", emerald: "#047857", amber: "#b45309", rose: "#be123c", violet: "#6d28d9" },
  seqAccents: { actor: "#475569", service: "#0369a1", database: "#b45309", queue: "#6d28d9", external: "#334155" },
  nodeAccents: LIGHT_NODE_ACCENTS,
};

// ─── Presentation mode ───────────────────────────────────────────────────────

/**
 * `color-mix(in srgb, a t%, b)`, by hand.
 *
 * The stylesheet builds every marketing paint out of that one operation, and
 * the export has no CSS engine to run it — so it runs here instead, against
 * the same numbers, which is what keeps a PNG the same picture as the screen.
 *
 * Only `#rrggbb` can be mixed. A host palette holding an `hsl()` or a named
 * colour comes back untouched rather than black: a flat card in the host's own
 * colour is a small loss, a black one is a broken export.
 */
export function mix(a: string, b: string, t: number): string {
  const hex = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i;
  const ma = hex.exec(a.trim());
  const mb = hex.exec(b.trim());
  if (!ma || !mb) return a;
  const ch = (i: number) =>
    Math.round(Number.parseInt(ma[i], 16) * t + Number.parseInt(mb[i], 16) * (1 - t))
      .toString(16)
      .padStart(2, "0");
  return `#${ch(1)}${ch(2)}${ch(3)}`;
}

/** The dark and the light ink a card with a background of its own writes in. */
export const FILL_INK = { dark: "#0f172a", light: "#f1f5f9" } as const;

/** OKLab lightness (0..1) of `#rrggbb`; null for anything else. */
function oklabLightness(hex: string): number | null {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex.trim());
  if (!m) return null;
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => {
    const c = Number.parseInt(h!, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const mm = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return 0.2104542553 * l + 0.793617785 * mm - 0.0040720468 * s;
}

/**
 * The words on a card with a background of its own (`fillColor` at
 * `opacity`): judged on the colour as it lands on the card's surface, a dark
 * ink on a light one and a light ink on a dark one, with the quieter tiers
 * mixed toward that background. The canvas makes the same choice from the
 * same mix, at the same lightness (`--as-node-fill-ink`), so a yellow card
 * reads in a dark export as it does on a dark screen. Null when it can't be
 * judged — a faint colour on a host surface in `hsl()`, or a colour that
 * isn't `#rrggbb` — which keeps the theme's text.
 */
export function fillInk(
  fill: string,
  alpha: number,
  surface: string,
): { text: string; textDim: string; textFaint: string } | null {
  const strength = Math.min(1, Math.max(0, alpha));
  // A solid colour is all there is to judge; a faint one needs its surface.
  if (strength < 1 && oklabLightness(surface) === null) return null;
  const lands = strength < 1 ? mix(fill, surface, strength) : fill;
  const lightness = oklabLightness(lands);
  if (lightness === null) return null;
  const text = lightness < 0.6 ? FILL_INK.light : FILL_INK.dark;
  return { text, textDim: mix(text, lands, 0.72), textFaint: mix(text, lands, 0.55) };
}

/** Is this palette a LIGHT one? Relative luminance of the page, nothing more. */
function isLightPalette(palette: ExportPalette): boolean {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(palette.bg.trim());
  if (!m) return false;
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => Number.parseInt(h, 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5;
}

/** A linear fade from `from` to `to`, its endpoints in the drawing's user space. */
export interface Gradient {
  from: string;
  to: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * What a mode dresses the drawing in — the export's half of the stylesheet's
 * "Marketing mode" section, with the same numbers in the same order.
 *
 * It exists as one resolved object rather than `mode === "marketing" ? … : …`
 * scattered down the emitter for the reason the CSS keeps its restyle in one
 * block: the two modes must differ in exactly the ways listed here and in no
 * others, and that is only checkable if the list is in one place.
 *
 * The light/dark split is read off the PALETTE, not passed in, because that is
 * the only thing an export actually knows — a host rendering a light PNG from
 * a headless script never mentions a theme.
 */
export interface Skin {
  marketing: boolean;
  /** Card corners, and the collapsed chip's and the boxed note's. */
  radius: number;
  /** Container frame corners. */
  groupRadius: number;
  /** Title size for a node that carries no `fontSize` of its own. */
  titleSize: number;
  /** Description size, its line pitch, and its ink. */
  descSize: number;
  descLineH: number;
  descColor: string;
  /** Does the kind eyebrow print its KIND, or only a lifecycle status? */
  kindEyebrow: boolean;
  /** The icon chip's box and corner. */
  iconBox: number;
  iconRadius: number;
  /** Edge stroke width, and whether its `[tech]` sub-label prints. */
  edgeWidth: number;
  edgeTech: boolean;
  /** Edge labels, cardinalities and end dates. */
  labelFont: "mono" | "sans";
  labelSize: number;
  labelColor: string;
  /** Record rows: the name's face and size, and whether types/marks print. */
  fieldFont: "mono" | "sans";
  fieldSize: number;
  fieldTypes: boolean;
  /** Chip furniture — dates, team pills, group names, zone headers. */
  chipFont: "mono" | "sans";
  /**
   * The card's own paints, for one accent over one box. Marketing names one
   * of `gradient` or `fill` (the flat coat `gradients: false` paints
   * instead); technical names neither, and each caller draws the accent wash
   * it always drew — see `cardFill`.
   *
   * A RECORD's gradient runs top-down over the header band instead of corner
   * to corner: its content is a column of rows, and a band that fades below
   * the title is what makes the header read as a header
   * (`.as-root--marketing .as-node--record`).
   */
  card(accent: string, box: Box, record?: boolean): {
    gradient?: Gradient;
    fill?: string;
    stroke: string;
    strokeWidth: number;
    shadow?: { color: string; alpha: number; blur: number; dy: number };
  };
  /** The icon chip's fill, and the ink its glyph is stroked in. */
  iconChip(accent: string, x: number, y: number, size: number): {
    gradient?: Gradient;
    fill?: string;
    fillAlpha?: number;
    stroke?: string;
    strokeAlpha?: number;
  };
  iconInk(accent: string): string;
}

/**
 * The fill a card paint asks for, dimmed to `dim` for a lifecycle status.
 * Technical's `card()` names no paint of its own: that branch is the per-site
 * wash of the accent (`wash` × dim) every caller drew before the skin existed.
 */
export function cardFill(
  paint: { gradient?: Gradient; fill?: string },
  accent: string,
  wash: number,
  dim = 1,
): Pick<Extract<DrawCmd, { op: "path" }>, "gradient" | "fill" | "fillAlpha"> {
  if (paint.gradient) return { gradient: paint.gradient, ...(dim < 1 ? { fillAlpha: dim } : {}) };
  if (paint.fill) return { fill: paint.fill, ...(dim < 1 ? { fillAlpha: dim } : {}) };
  return { fill: accent, fillAlpha: wash * dim };
}

/**
 * @param gradients Marketing's one setting: `false` paints every fade the
 *   mode draws as a flat coat at the fade's midpoint (the stylesheet's
 *   `--as-mk-flat`, the same 50/50 `color-mix()` of the same two ends), so a
 *   flat card carries the same weight of its kind's hue as the gradient did
 *   on average. Nothing else in the skin changes, and technical ignores it.
 */
export function makeSkin(mode: StudioMode, palette: ExportPalette, gradients = true): Skin {
  if (mode !== "marketing") {
    return {
      marketing: false,
      radius: 8,
      groupRadius: GROUP_RADIUS,
      titleSize: 13,
      descSize: DESC_FONT_SIZE,
      descLineH: DESC_LINE_H,
      descColor: palette.textDim,
      kindEyebrow: true,
      iconBox: 28,
      iconRadius: 7,
      edgeWidth: 1.8,
      edgeTech: true,
      labelFont: "mono",
      labelSize: 11,
      labelColor: palette.textDim,
      fieldFont: "mono",
      fieldSize: 10.5,
      fieldTypes: true,
      chipFont: "mono",
      card: (accent) => ({ stroke: accent, strokeWidth: 1.2 }),
      iconChip: (accent) => ({ fill: accent, fillAlpha: 0.13 }),
      iconInk: (accent) => accent,
    };
  }

  const light = isLightPalette(palette);
  // The stylesheet's `--as-mk-grad-from` / `--as-mk-grad-to` / `--as-mk-edge`,
  // both branches of each `light-dark()`.
  const gradFrom = (accent: string) => mix(accent, palette.surface, light ? 0.24 : 0.17);
  const gradTo = (accent: string) => mix(accent, palette.surface, light ? 0.07 : 0.04);
  const edge = (accent: string) => mix(accent, palette.border, light ? 0.48 : 0.34);
  // One paint that fades `from` → `to` between two points — or, with
  // gradients off, sits flat a quarter of the way from the pale end (the
  // stylesheet's `--as-mk-flat`): a whole card at the fade's average reads
  // heavier than the fade did. Every marketing fill goes through here, so
  // the setting cannot miss one.
  const fade = (from: string, to: string, x1: number, y1: number, x2: number, y2: number) =>
    gradients ? { gradient: { from, to, x1, y1, x2, y2 } } : { fill: mix(from, to, 0.25) };

  return {
    marketing: true,
    radius: 12,
    groupRadius: 16,
    titleSize: 16,
    descSize: 12,
    descLineH: Math.round(12 * 1.35),
    // `--as-mk-text`: secondary copy pulled off the chrome grey toward the
    // body ink, because a card's own description is read, not glanced past.
    descColor: mix(palette.textDim, palette.text, 0.45),
    kindEyebrow: false,
    iconBox: 36,
    iconRadius: 11,
    edgeWidth: 2.2,
    edgeTech: false,
    labelFont: "sans",
    labelSize: 13,
    labelColor: mix(palette.textDim, palette.text, 0.45),
    fieldFont: "sans",
    fieldSize: 11.5,
    fieldTypes: false,
    chipFont: "sans",
    card: (accent, box, record) => ({
      // 135deg: the CSS angle, which runs top-left to bottom-right. A
      // record's runs straight down and finishes at the 46px header band —
      // both backends pad past the last stop, so the rows below it sit on
      // the flat end colour, which is what the CSS's third stop says too.
      ...fade(
        gradFrom(accent),
        gradTo(accent),
        box.x,
        box.y,
        record ? box.x : box.x + box.width,
        record ? box.y + 46 : box.y + box.height,
      ),
      stroke: edge(accent),
      strokeWidth: 1.2,
      // CSS spreads this one in (`-18px` on a 30px blur) and adds a second
      // 1px contact shadow; a canvas shadow has no spread, so it is one
      // tighter, denser layer instead of two.
      shadow: { color: accent, alpha: light ? 0.34 : 0.3, blur: 18, dy: 7 },
    }),
    iconChip: (accent, x, y, size) =>
      light
        ? {
            // On a light page the chip is the PALE tile — laying more of the
            // kind's hue over an already-tinted card just washes the card
            // twice. See the same inversion in styles.css.
            ...fade(palette.surface, mix(accent, palette.surface, 0.12), x, y, x + size, y + size),
            stroke: mix(accent, palette.surface, 0.3),
            strokeAlpha: 1,
          }
        : {
            ...fade(mix(accent, gradFrom(accent), 0.26), mix(accent, gradTo(accent), 0.1), x, y, x + size, y + size),
            stroke: accent,
            strokeAlpha: 0.22,
          },
    // `--as-node-ink` at the mode's own 60% mix, and nearly the raw hue on a
    // light page where the glyph has a near-white tile under it.
    iconInk: (accent) => mix(accent, palette.text, light ? 0.88 : 0.6),
  };
}

// ─── Command set ─────────────────────────────────────────────────────────────

/**
 * Which document element a command belongs to, and when that element lands
 * (as an epoch day — see `dateToDay`). Stamped by the emitters; the canvas
 * backend ignores it, the SVG backend groups consecutive same-tag commands in
 * a `<g data-el data-day>` so the interactive HTML export can scrub elements
 * in and out client-side without re-rendering anything.
 */
export interface DrawTag {
  id: string;
  day?: number;
  /**
   * Extra `data-*` attributes for the element's group — the interactive HTML
   * export's handles on a task's parts (`data-part`) and state (`data-on`,
   * `data-done`, `data-person`). Part of the grouping key, so a part is its
   * own sibling group under the element's own `data-el`. Absent everywhere
   * else, which keeps every other picture byte-identical.
   */
  attrs?: Readonly<Record<string, string>>;
  /** What a page says of it when it is pointed at: more than there is room to write. */
  title?: string;
}

export type DrawCmd = RawDrawCmd & { tag?: DrawTag };

type RawDrawCmd =
  | {
      op: "path";
      d: string;
      fill?: string;
      fillAlpha?: number;
      /**
       * A linear gradient fill, its endpoints in the same user space as `d`.
       * Wins over `fill` when both are present, so a caller can pass the flat
       * colour as the fallback a reader without gradient support would want.
       * Marketing mode with gradients on is the only thing that emits one.
       */
      gradient?: Gradient;
      /**
       * A soft drop shadow under the shape — `dy` down, no horizontal offset,
       * which is every shadow this editor draws. The colour is a hex and the
       * alpha is separate because the two backends want it both ways round:
       * the canvas needs one `rgba()` string, SVG needs flood-color plus
       * flood-opacity.
       */
      shadow?: { color: string; alpha: number; blur: number; dy: number };
      stroke?: string;
      strokeAlpha?: number;
      strokeWidth?: number;
      dash?: number[];
      /** Round caps/joins — icon strokes want them. */
      round?: boolean;
      /** Applied before drawing: translate then uniform scale. */
      transform?: { tx: number; ty: number; scale: number };
      /** What it is a part of, for a format that puts the parts of a thing together. */
      part?: "badge";
    }
  | {
      op: "poly";
      /** SVG-style points string in local space. */
      points: string;
      fill: string;
      tx: number;
      ty: number;
      rotateDeg: number;
    }
  | { op: "circle"; cx: number; cy: number; r: number; fill: string; stroke?: string; strokeWidth?: number }
  | {
      /**
       * A picture icon — an SVG the host registered whole (svg-icon.ts), as
       * its `data:` URL, fitted in the box. An SVG export carries it as an
       * `<image>`; a canvas draws it once it has loaded (`loadIconImages`)
       * and leaves it out otherwise.
       */
      op: "image";
      href: string;
      x: number;
      y: number;
      w: number;
      h: number;
      alpha?: number;
    }
  | {
      op: "text";
      x: number;
      y: number;
      text: string;
      size: number;
      font: "mono" | "sans";
      color: string;
      alpha?: number;
      weight?: number;
      anchor?: "start" | "middle" | "end";
      /** Turned about its own (x, y), in degrees: −90 reads from the bottom up, as a lane's name does. */
      rotateDeg?: number;
      /** Knock a bg-coloured rect out behind the text (edge labels over lines). */
      knockout?: { color: string; padX: number; height: number };
      /**
       * A halo stroked BEHIND the glyphs, the `paint-order: stroke` the canvas
       * uses on edge text. Unlike `knockout` it hugs the letters instead of
       * filling a box, which is what edge labels need now that they paint over
       * the cards they cross — a page-coloured rectangle on a node reads as a
       * hole punched in it.
       */
      halo?: { color: string; width: number };
      part?: "badge";
    }
  | { op: "grid"; x: number; y: number; w: number; h: number; step: number; color: string }
  /**
   * A field row's footprint, drawing nothing: the SVG backend writes an
   * invisible `<rect data-field>` the interactive HTML export clicks and
   * marks rows by; the canvas backend skips it. Emitted only under
   * `EmitOptions.fieldHits`, so every other export is unchanged.
   */
  | { op: "hit"; x: number; y: number; w: number; h: number; field: string }
  /**
   * A followable link's footprint, drawing nothing: the SVG backend writes
   * an `<a>` over the ↗ already painted beneath it, the canvas backend skips
   * it. Emitted only under `EmitOptions.links`, so every other export is
   * unchanged.
   */
  | { op: "link"; x: number; y: number; w: number; h: number; r: number; href: string; title: string; sameTab?: true };

// ─── Shared approximate text metrics ─────────────────────────────────────────

// These live in the contract because `validateTemplate` grows a wrapped node's
// height with the same measurement the renderer lays it out with. Re-exported
// here so the drawing code keeps reading as one module.
import { approxTextWidth, ellipsise, wrapText, wrappedLineCount } from "../contract/text";
import { CHART_TITLE, CHART_WASH, aimedOnChart, chartArrow, chartMarks, chartPlan, isChartKind, shiftPath, validateAxes } from "../contract/charts";
import { levelCardSide, levelMoreSide, levelScenerySide } from "../contract/boundary-views";
import { methodNumbers } from "../contract/method-numbers";
import { BRIEF_ICON, BRIEF_NAME_SIZE, BRIEF_NOTE_SIZE, briefParts } from "../contract/brief";
import { gatedWork } from "../contract/gates";
import { metricText } from "../contract/metric";
import { defaultFrameOutline, frameKeyword } from "../contract/open-frames";
import { sayable } from "../contract/xml-text";
import { CAPTION_FONT, CAPTION_GAP, CAPTION_PITCH, CAPTION_SIDE_GAP, ICON_SHAPE_FILL, captionLines, cubeDepth, documentWave, isDiamondShape, isGlyphShape, isIconShape, laneBandRect, laneRuns, octagonCut, parallelogramSkew, pipeEndRadius } from "../contract/shapes";
import { captionSides } from "../contract/captions";

export { approxTextWidth, ellipsise, wrapText, wrappedLineCount };

// ─── Small path builders ─────────────────────────────────────────────────────

/** A badge at a line's end: its shape in the line's colour, and its word. */
function badgeCmds(at: PlacedBadge, color: string, palette: Pick<ExportPalette, "surface" | "text" | "accentInk">, opacity?: number): DrawCmd[] {
  const faded = opacity !== undefined;
  return [
    {
      op: "path",
      d: at.d,
      fill: at.solid ? color : palette.surface,
      stroke: color,
      strokeWidth: 1.5,
      round: true,
      part: "badge",
      ...(faded ? { strokeAlpha: opacity } : {}),
      ...(faded && at.solid ? { fillAlpha: opacity } : {}),
    },
    ...(at.text
      ? [
          {
            op: "text" as const,
            x: at.text.x,
            y: at.text.y,
            text: at.text.value,
            size: at.text.size,
            font: "sans" as const,
            weight: 700,
            color: at.solid ? palette.accentInk : palette.text,
            anchor: "middle" as const,
            part: "badge" as const,
            ...(faded ? { alpha: opacity } : {}),
          },
        ]
      : []),
  ];
}

export function roundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const rad = Math.min(r, w / 2, h / 2);
  return (
    `M ${x + rad} ${y} H ${x + w - rad} A ${rad} ${rad} 0 0 1 ${x + w} ${y + rad} ` +
    `V ${y + h - rad} A ${rad} ${rad} 0 0 1 ${x + w - rad} ${y + h} ` +
    `H ${x + rad} A ${rad} ${rad} 0 0 1 ${x} ${y + h - rad} ` +
    `V ${y + rad} A ${rad} ${rad} 0 0 1 ${x + rad} ${y} Z`
  );
}

/**
 * A rectangle with a radius per corner — CSS's `border-radius: a b c d`, in
 * path form.
 *
 * The label chips that sit ON a container's corner need this: the chip's
 * outer corner has to trace the SAME arc as the frame it overlaps, or the two
 * curves cross and the chip reads as a sticker that missed. A uniform radius
 * cannot express "10 here, square there, 6 on the inside corner", which is
 * exactly what those chips are (see .as-group__label / .as-zone__header).
 */
function roundedRectCorners(
  x: number,
  y: number,
  w: number,
  h: number,
  corners: { tl?: number; tr?: number; br?: number; bl?: number },
): string {
  const want = {
    tl: Math.max(0, corners.tl ?? 0),
    tr: Math.max(0, corners.tr ?? 0),
    br: Math.max(0, corners.br ?? 0),
    bl: Math.max(0, corners.bl ?? 0),
  };
  // CSS's own overlap rule: shrink ALL radii by one factor until no edge is
  // asked for more than its length. Capping each corner at half the box
  // instead would clip a deliberately large corner that its edge can afford —
  // an 18px corner on a 22px-tall chip is fine when the corner below it is
  // square, and that case is precisely the chip tracing a zone's boundary.
  const ratio = (edge: number, a: number, b: number) => (a + b > 0 ? edge / (a + b) : Infinity);
  const f = Math.min(
    1,
    ratio(w, want.tl, want.tr),
    ratio(w, want.bl, want.br),
    ratio(h, want.tl, want.bl),
    ratio(h, want.tr, want.br),
  );
  const tl = want.tl * f;
  const tr = want.tr * f;
  const br = want.br * f;
  const bl = want.bl * f;
  // A square corner needs no command at all: the previous H/V already left
  // the pen exactly there.
  const arc = (r: number, ex: number, ey: number) =>
    r > 0 ? `A ${r} ${r} 0 0 1 ${ex} ${ey} ` : "";
  return (
    `M ${x + tl} ${y} H ${x + w - tr} ` +
    arc(tr, x + w, y + tr) +
    `V ${y + h - br} ` +
    arc(br, x + w - br, y + h) +
    `H ${x + bl} ` +
    arc(bl, x, y + h - bl) +
    `V ${y + tl} ` +
    arc(tl, x + tl, y) +
    "Z"
  );
}

function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  return `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`;
}

/**
 * Where a `file:` link's diagram is when its page is exported beside this
 * one: the same relative place, named as its own export names it —
 * `payments.json` → `payments.html`, a workspace's `Order flow` →
 * `Order flow.html`. "" when the link names nothing.
 *
 * The href only ever leads somewhere relative to this page. Each name is
 * percent-encoded, so none reads as a scheme, and empty segments are
 * dropped: a leading `//` would make it scheme-relative — another site, and
 * from a page opened off disk on Windows, a network share that is handed
 * the reader's credentials.
 */
export function fileLinkPage(ref: string): string {
  const path = ref.trim().replace(/\\/g, "/");
  // A trailing slash names a folder, not a diagram.
  if (path.endsWith("/")) return "";
  const parts = path.split("/").filter((part) => part !== "");
  const name = (parts.pop() ?? "").replace(/\.json$/i, "");
  if (!name || name === "." || name === "..") return "";
  return [...parts, `${name}.html`].map((part) => (part === "." || part === ".." ? part : encodeURIComponent(part))).join("/");
}

// ─── Lifecycle stage vocabulary ──────────────────────────────────────────────

/**
 * Outline dashes and body dimming per lifecycle stage — the export half of the
 * `.as-node--status-*` rules. Shared by leaf cards and container frames
 * because the stages mean the same thing on both: a group marked `planned`
 * reads as future work on screen, and used to come back as an ordinary frame
 * in the PNG.
 */
const STATUS_DASH: Record<string, number[]> = {
  proposed: [2, 3],
  planned: [6, 5],
  stubbed: [10, 4],
};

const STATUS_DIM: Record<string, number> = {
  deprecated: 0.55,
  retired: 0.4,
  dark: 0.65,
  stubbed: 0.85,
};

const statusDashOf = (status: string | undefined) => (status ? STATUS_DASH[status] : undefined);
const statusDimOf = (status: string | undefined) => (status ? STATUS_DIM[status] ?? 1 : 1);

// ─── Layout pass (visibility + collapse, shared with nothing else) ───────────

interface Placed {
  node: DiagramNode;
  box: Box;
  depth: number;
  /** Drawn as a chip — the node's own `collapsed`, or the document folding it. */
  chip: boolean;
}

interface Layout {
  placed: Placed[];
  byId: Map<string, Placed>;
  zones: DiagramZone[];
  edges: ViewEdge[];
  /** The drawn edges that stand in for several lines, into a folded group or to a side's card: drawn, but none of them. */
  bundles: ReadonlySet<string>;
  legend: Array<{ provider: string; count: number }>;
  /** The relationship kinds the drawn edges carry, in document order of first use. */
  relations: Array<{ relation: string; count: number }>;
}

function layout(template: DiagramTemplate, containerKinds?: readonly string[], opts: { hushed?: boolean } = {}): Layout {
  const visible = visibleElements(template);
  const collapseHidden = hiddenByCollapse(template, { containerKinds });
  // Chips for the same two reasons the canvas draws them: a group's own flag,
  // or `settings.groupContents: "hide"` folding every group with contents.
  const closed = closedContainers(template, { containerKinds });
  const nodeById = new Map(template.nodes.map((n) => [n.id, n]));
  // What a mind map's topics, and a fishbone's causes, look like where they stand (contract/trees.ts).
  const looks = treeLooks(template.nodes, template.edges);

  const placed = template.nodes
    .filter((n) => visible.nodes.has(n.id) && !collapseHidden.has(n.id))
    .map((n) => {
      const topic = looks.nodes.get(n.id);
      const node: ViewNode = topic ? { ...topicStyle(n, topic), topic } : n;
      const { x, y } = absolutePosition(node, nodeById);
      const chip = closed.has(node.id);
      const width = chip ? COLLAPSED_SIZE.w : node.w;
      const height = chip ? COLLAPSED_SIZE.h : node.h;
      return { node, box: { x, y, width, height }, depth: depthOf(node, nodeById), chip };
    });
  placed.sort((a, b) => a.depth - b.depth);
  const placedIds = new Set(placed.map((p) => p.node.id));

  const zones = [...(template.zones ?? [])].sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  const counts = new Map<string, number>();
  for (const zone of zones) counts.set(zone.provider, (counts.get(zone.provider) ?? 0) + 1);

  /** Stand-ins for several lines: drawn, but none of them, so the key doesn't count them. */
  const bundles = new Set<string>();
  const levelOnly = levelOnlyEdges(template);
  // A line a level's view keeps back is in the picture only where a reader can ask for it.
  const shown = template.edges.filter((e) => visible.edges.has(e.id) && !levelOnly.has(e.id) && (opts.hushed || (e as ViewEdge).hush !== "line"));
  // Rolled up as the canvas rolls them up (`rollUpLines`), so a PNG cannot
  // say less, or draw more, than the screen it was exported from.
  const edges = rollUpLines(shown, (id) => visibleAnchor(id, nodeById, collapseHidden)).flatMap(({ edge: e, source, target, rerouted, summarising, label, under }) => {
      if (!placedIds.has(source) || !placedIds.has(target)) return [];
      if (levelScenerySide(source) || levelScenerySide(target)) bundles.add(e.id);
      if (rerouted) {
        if (summarising) bundles.add(e.id);
        // Anchors/waypoints describe the ORIGINAL endpoints' boxes — the
        // canvas drops them on re-route (toReactFlow), so exports must too.
        return [
          {
            ...e,
            source,
            target,
            under,
            // A stand-in for several originals is none of them: no words but
            // what they all say, no step, and no relationship KIND — the rule
            // toReactFlow applies, so the picture's key counts what the
            // canvas's does.
            ...(summarising ? { label, tech: undefined, seq: undefined, relation: undefined } : {}),
            start: undefined,
            end: undefined,
            points: undefined,
          },
        ];
      }
      return [looks.edges.has(e.id) || under.length ? { ...e, ...(under.length ? { under } : {}), ...(looks.edges.has(e.id) ? { branch: looks.edges.get(e.id) } : {}) } : e];
    });

  const relationCounts = new Map<string, number>();
  for (const e of edges) if (e.relation && !isBranch(e.relation)) relationCounts.set(e.relation, (relationCounts.get(e.relation) ?? 0) + 1);

  return {
    placed,
    byId: new Map(placed.map((p) => [p.node.id, p])),
    zones,
    edges,
    bundles,
    legend: [...counts.entries()].map(([provider, count]) => ({ provider, count })),
    relations: [...relationCounts.entries()].map(([relation, count]) => ({ relation, count })),
  };
}

/**
 * What an export of this document draws, by the ids its SVG groups carry
 * (`node:<id>`, `edge:<id>`): the nodes placed, and each line with the ends
 * it is DRAWN between — a line re-routed onto a folded group's chip names
 * the chip, not the table inside it. The interactive HTML export maps the
 * document onto the picture with it, so it reads the emitter's own layout
 * rather than restating its visibility and collapse rules.
 */
export function drawnElements(
  template: DiagramTemplate,
  containerKinds?: readonly string[],
): { nodes: string[]; edges: Array<{ id: string; source: string; target: string }> } {
  const { placed, edges } = layout(template, containerKinds, { hushed: true });
  return {
    nodes: placed.map((p) => p.node.id),
    edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target })),
  };
}

/**
 * The lineage a picture draws, each link where its two rows are. A table that
 * is folded away, or that another level holds, is met at the middle of what
 * stands for it here, and links that come to the same two places are one line.
 */
function lineageInPicture(whole: Pick<WholeDocument, "nodes" | "settings" | "lineage">, placed: ReadonlyMap<string, Placed>): Array<{ id: string; curve: LineageCurve }> {
  const links = drawnLineage(whole);
  if (!links.length) return [];
  const reps = representatives(whole, placed.keys());
  const rowOf = (ref: FieldRef): (LineagePoint & { own: boolean; on: string }) | undefined => {
    const on = reps.get(ref.nodeId);
    const at = on === undefined ? undefined : placed.get(on);
    if (on === undefined || !at) return undefined;
    const own = documentNodeId(on) === ref.nodeId;
    const t = own && !at.chip ? (fieldRowT({ ...at.node, h: at.box.height }, ref.fieldId) ?? 0.5) : 0.5;
    return { x: at.box.x, y: at.box.y + t * at.box.height, w: at.box.width, own, on };
  };
  const lines = new Map<string, { id: string; curve: LineageCurve }>();
  for (const link of links) {
    if (lines.size >= MAX_LINEAGE_DRAWN) break;
    const from = rowOf(link.from);
    const to = rowOf(link.to);
    if (!from || !to || (from.on === to.on && (!from.own || from.y === to.y))) continue;
    const key = `${from.on} ${from.y} ${to.on} ${to.y}`;
    if (!lines.has(key)) lines.set(key, { id: link.id, curve: lineageCurve(from, to) });
  }
  return [...lines.values()];
}

/**
 * What a format that draws its OWN shapes reads (the PowerPoint export): each
 * box an export places, and each line it draws with the route it takes — the
 * picture's own layout and routing, so a native connector runs exactly where
 * the PNG's line does rather than through a second router.
 */
export function drawnGeometry(
  template: DiagramTemplate,
  registry: ResolvedRegistry,
): {
  nodes: Array<{ node: DiagramNode; box: Box; chip: boolean }>;
  edges: Array<{ edge: DiagramEdge; geo: EdgeGeometry }>;
} {
  registry = registryFor(registry, template);
  const laid = layout(template, registry.containerKinds);
  const routes = routeEdges(template, registry, laid);
  return {
    nodes: laid.placed.map(({ node, box, chip }) => ({ node, box, chip })),
    edges: laid.edges.flatMap((edge, i) => {
      const geo = routes[i];
      return geo ? [{ edge, geo }] : [];
    }),
  };
}

/**
 * Every drawn line's route, in `laid.edges` order (null where an end isn't
 * placed). Field references resolve to row anchors exactly as they do on the
 * canvas — same functions, so a foreign-key line lands on the same column in
 * the PNG as it does on screen, the same pairs of lines trade rows to keep
 * from crossing, and the lines sharing a side bundle the same way. One
 * function for the emitter and `drawnGeometry`, so they cannot disagree.
 */
function routeEdges(
  template: DiagramTemplate,
  registry: ResolvedRegistry,
  laid: Pick<Layout, "edges" | "byId">,
): Array<EdgeGeometry | null> {
  const defaultRouting = defaultRoutingOf(template);
  const anchorNode = ({ node, box }: Placed) => ({
    fields: node.fields,
    description: descriptionOverRows(node),
    h: box.height,
    centerX: box.x + box.width / 2,
  });
  const endSlots = lineEndSlots(
    laid.edges,
    (id) => {
      const p = laid.byId.get(id);
      return p && { fields: p.node.fields, description: descriptionOverRows(p.node), box: p.box, tags: nameTagsReach(p.node) };
    },
    template.settings?.notation,
    drawnFrames(template.nodes, (id) => laid.byId.get(id)?.box),
    template.settings?.layout?.ends,
  );
  return laid.edges.map((edge) => {
    const s = laid.byId.get(edge.source);
    const t = laid.byId.get(edge.target);
    if (!s || !t) return null;
    return edgeGeometryFor(edge.routing ?? defaultRouting, s.box, t.box, edge.labelT ?? 0.5, {
      ...withEndSlots(fieldAnchors(edge, anchorNode(s), anchorNode(t)), endSlots.get(edge.id)),
      points: edge.points,
      startShape: briefOf(s.node) ? undefined : kindDef(registry, s.node.kind).shape,
      endShape: briefOf(t.node) ? undefined : kindDef(registry, t.node.kind).shape,
      aimed: aimedOnChart(edge, s.node, t.node),
    });
  });
}

/** How briefly a level's view draws a node, if it does. */
const briefOf = (node: DiagramNode) => (node as ViewNode).brief;

const defaultRoutingOf = (template: DiagramTemplate) => resolveRouting(template.meta?.routing);

function zoneOutlineAbs(zone: DiagramZone): Array<[number, number]> | null {
  const outline = zoneOutline(zone);
  if (!outline) return null;
  return outline.map(([nx, ny]): [number, number] => [zone.x + nx * zone.w, zone.y + ny * zone.h]);
}

// ─── A roadmap's ruler ───────────────────────────────────────────────────────

/**
 * The calendar a roadmap is read against, in the page's own coordinates:
 * the ruler between `top` and the drawing, and a line from it to `bottom`
 * where each unit begins, stronger where a larger one does. Today's line is
 * the date the picture was made, as overdue is.
 */
function pushRoadmapRuler(
  cmds: DrawCmd[],
  axis: RoadmapAxis,
  at: {
    x0: number;
    x1: number;
    top: number;
    bottom: number;
    unscheduled: number | null;
    palette: ExportPalette;
    font: "mono" | "sans";
  },
) {
  const { palette } = at;
  const base = at.top + RULER_H;
  cmds.push({
    op: "path",
    d: `M ${at.x0} ${at.top} H ${at.x1} V ${base} H ${at.x0} Z`,
    fill: palette.surface,
    fillAlpha: 0.7,
  });
  cmds.push({ op: "path", d: `M ${at.x0} ${base + 0.5} H ${at.x1}`, stroke: palette.border, strokeWidth: 1 });

  // The calendar starts where the dates do: nothing undated is on it.
  const x0 = at.unscheduled === null ? at.x0 : Math.max(at.x0, at.unscheduled);
  const { ticks } = roadmapTicks(axis, x0, at.x1);
  // A label that would run into the one before it is left out, not printed over it.
  const room = (text: string, major: boolean) => approxTextWidth(text, 10, at.font) * (major ? 1.06 : 1) + 12;
  let taken = -Infinity;
  ticks.forEach((tick, i) => {
    const inside = tick.x >= x0;
    if (inside) {
      const x = Math.round(tick.x) + 0.5;
      cmds.push({
        op: "path",
        d: `M ${x} ${at.top} V ${at.bottom}`,
        stroke: palette.border,
        strokeAlpha: tick.major ? 0.9 : 0.45,
        strokeWidth: 1,
      });
    } else {
      const next = ticks[i + 1];
      if (next && next.x - x0 < room(tick.full, tick.major)) return;
    }
    const left = inside ? tick.x : x0;
    // Whichever label comes first names the year.
    const text = taken === -Infinity ? tick.full : tick.label;
    if (left < taken) return;
    taken = left + room(text, tick.major);
    cmds.push({
      op: "text",
      x: left + 6,
      y: at.top + 13,
      text,
      size: 10,
      font: at.font,
      weight: tick.major ? 600 : 500,
      color: tick.major ? palette.text : palette.textDim,
    });
  });

  if (at.unscheduled !== null && at.unscheduled > at.x0) {
    cmds.push({ op: "text", x: at.unscheduled - 6, y: at.top + 13, text: "Unscheduled", size: 10, font: at.font, weight: 500, color: palette.textFaint, anchor: "end" });
  }

  const today = todayIso();
  const now = dayX(axis, today) + axis.dayWidth / 2;
  if (now >= at.x0 && now <= at.x1) {
    const ink = palette.overdue ?? "#f59e0b";
    cmds.push({ op: "path", d: `M ${now} ${at.top} V ${at.bottom}`, stroke: ink, strokeAlpha: 0.75, strokeWidth: 1.5 });
    cmds.push({ op: "text", x: now + 4, y: base - 3, text: "Today", size: 9, font: at.font, weight: 600, color: ink });
  }
}

// ─── The emitter ─────────────────────────────────────────────────────────────

export interface Emitted {
  cmds: DrawCmd[];
  /** Content bounds including padding — the image size. */
  width: number;
  height: number;
  /** Translate content by this to land at the padded origin. */
  originX: number;
  originY: number;
}

/**
 * Every date an image or HTML export prints carries its year.
 *
 * The editor's chips drop it for the current year — the reader is looking at
 * the calendar it was written in. An exported artefact outlives that year: a
 * PNG in next year's slide deck saying "Mar 2" is ambiguous, and the file has
 * no way to say which March it meant. (Mermaid already did this.)
 */
/** The whole document a drawn part belongs to: what a picture reads of it. */
type WholeDocument = StyleRuleDocument & { settings?: { assignees?: string; threats?: string; lineage?: string; shade?: DiagramSettings["shade"]; dataFields?: DiagramSettings["dataFields"] }; lineage?: DiagramTemplate["lineage"] };

/** Drawn height of a date chip — the pill, not its text. */
const DATE_CHIP_H = 15;

const exportDate = (date: DiagramDate | undefined) => formatDiagramDate(date, { year: "always" });

export interface EmitOptions {
  /**
   * Which presentation mode the editor is showing (see `StudioMode`). An
   * export has to say what the screen says: a deck exported out of marketing
   * mode that comes back in the technical dress is the one disagreement
   * between screen and file this module exists to prevent.
   */
  mode?: StudioMode;
  /**
   * Whether marketing paints its gradients (the default) or the flat coat
   * `gradients={false}` shows on screen. Off, no command carries a
   * `gradient`, so an SVG has no `<linearGradient>` and a canvas no
   * `createLinearGradient` — a file for a consumer that mangles either.
   * Ignored in technical, which never had one.
   */
  gradients?: boolean;
  /**
   * Emit a `hit` command per field row (see the op), so the interactive HTML
   * export can pin, mark and open a row. Off by default: a picture has no
   * use for an invisible rectangle per column.
   */
  fieldHits?: boolean;
  /**
   * Draw tasks so the interactive HTML export can change them in the page:
   * the done fade, the strike and the corner check's three faces (open,
   * blocked, done) become parts of their own (`data-part`), each shown or hidden by state,
   * and the People legend's rows become targets. Off by default: a picture
   * shows one state and draws it baked in.
   */
  taskHits?: boolean;
  /**
   * Stamp what the interactive HTML export's viewer reads: each line's group
   * names the two boxes it is drawn between (`data-from`, `data-to`), so the
   * page can show a node's lines while it is hovered — and carries
   * `data-keep` when it is structure the page always draws (it touches a
   * group, or joins two boxes outside every group) — and the legend's own
   * commands group under `legend:` with the box they fill (`data-box`), so
   * the page can dock the legend in the window. Off by default: a picture
   * has no use for either.
   */
  viewerHooks?: boolean;
  /**
   * Draw each card's ↗ — the canvas's link affix (`.as-node__link`) — as a
   * link the reader can follow: the SVG backend wraps it in an `<a>`. Off by
   * default: a picture can't be clicked, so a ↗ in a PNG is a button that
   * does nothing. A `file:` link names a diagram in the editor's workspace,
   * which a page has none of, so it is left out — as the canvas leaves it
   * out when no host follows it.
   */
  links?: boolean;
  /**
   * How many nodes sit directly inside each node, by document id: the
   * `⊞ N` badge the canvas shows on a card or frame that opens a level.
   * Counted on the WHOLE document, because a drilled level's view has
   * dropped its grandchildren — and keyed by document id, so a level's
   * ghosts and boundary frame never match, as on the canvas. Omit for no
   * badges: only a page that opens those levels has a use for them.
   */
  drillCounts?: Readonly<Record<string, number>>;
  /**
   * Boxes that open on a boundary map with nothing inside, by document id: a
   * `⊞` on the corner. The value is where a page's `⊞` leads (`#/…`), or ""
   * where the export links the box itself.
   */
  mapLinks?: Readonly<Record<string, string>>;
  /**
   * Style rules beyond the document's own `settings.styleRules` — the host's
   * (`ArchitectureStudio`'s `styleRules`), applied after them, as on the
   * canvas. Already validated.
   */
  styleRules?: readonly StyleRule[];
  /**
   * The whole document, when the template drawn is a PART of it — a drilled
   * level's view, a timeline slice, a selection. A view carries no settings,
   * so the document-wide ones are read from here (`settings.assignees`,
   * `settings.styleRules`), and style rules are judged against it, as the
   * canvas judges them: a node's parent, children and lines are its real
   * ones, not what the view kept. The legend still counts only what this
   * picture draws.
   */
  wholeDocument?: WholeDocument;
}

/**
 * What a HOST can say about a picture's dress — the same two settings, with
 * `mode` a loose string rather than `StudioMode`, because the value a host
 * has is the one it threaded in from a query string or a saved preference.
 * `emitOptions` coerces it: anything unrecognised resolves to technical
 * rather than half-applying a look, and gradients are on unless said not.
 */
export interface PictureOptions {
  mode?: string;
  gradients?: boolean;
  /** See `EmitOptions.fieldHits` — the interactive HTML export's row targets. */
  fieldHits?: boolean;
  /** See `EmitOptions.taskHits` — the interactive HTML export's task parts. */
  taskHits?: boolean;
  /** See `EmitOptions.viewerHooks` — the interactive HTML export's line ends and legend. */
  viewerHooks?: boolean;
  /** See `EmitOptions.links` — the interactive HTML export's ↗ links. */
  links?: boolean;
  /** See `EmitOptions.drillCounts` — the interactive HTML export's `⊞ N` badges. */
  drillCounts?: Readonly<Record<string, number>>;
  /** See `EmitOptions.mapLinks` — the `⊞` of a box with only a boundary map. */
  mapLinks?: Readonly<Record<string, string>>;
  /** See `EmitOptions.styleRules` — the host's style rules, after the document's. */
  styleRules?: readonly StyleRule[];
  /** See `EmitOptions.wholeDocument` — the whole document a drawn part belongs to. */
  wholeDocument?: WholeDocument;
}

export function emitOptions(opts: PictureOptions): EmitOptions {
  return {
    mode: resolveStudioMode(opts.mode),
    gradients: opts.gradients !== false,
    ...(opts.fieldHits ? { fieldHits: true } : {}),
    ...(opts.taskHits ? { taskHits: true } : {}),
    ...(opts.viewerHooks ? { viewerHooks: true } : {}),
    ...(opts.links ? { links: true } : {}),
    ...(opts.drillCounts ? { drillCounts: opts.drillCounts } : {}),
    ...(opts.mapLinks ? { mapLinks: opts.mapLinks } : {}),
    ...(opts.styleRules?.length ? { styleRules: opts.styleRules } : {}),
    ...(opts.wholeDocument ? { wholeDocument: opts.wholeDocument } : {}),
  };
}

export function emitTemplate(
  template: DiagramTemplate,
  registry: ResolvedRegistry,
  paletteOverride: Partial<ExportPalette> = {},
  opts: EmitOptions = {},
): Emitted {
  registry = registryFor(registry, template);
  const palette: ExportPalette = { ...DARK_EXPORT_PALETTE, ...paletteOverride };
  const skin = makeSkin(resolveStudioMode(opts.mode), palette, opts.gradients !== false);
  // Fixed-hex palettes re-resolve per theme: a light export darkens the edge
  // colours the same way the canvas's CSS variables do.
  const edgeHex = { ...EDGE_COLOR_HEX, ...paletteRecord(palette.edgeColors) };
  const { placed, byId, zones, edges, bundles, legend, relations: relationsUsed } = layout(template, registry.containerKinds, { hushed: !!opts.viewerHooks });
  // The document's style rules (and a host's), matched exactly as the canvas
  // matches them — against the whole document when this is a part of it —
  // so the picture wears the look the screen did.
  const ruleSource = opts.wholeDocument && opts.wholeDocument !== template ? opts.wholeDocument : null;
  const drawnBoxes = new Set(placed.map(({ node }) => documentNodeId(node.id) ?? node.id));
  const threatened = threatMarks(ruleSource ?? template, drawnBoxes);
  const shaded = shadeMarks((ruleSource ?? template) as DiagramTemplate, drawnBoxes, registry);
  const ruled = withShade(withThreatBadges(styleRuleMatches(ruleSource ?? template, opts.styleRules?.length ? { extraRules: opts.styleRules } : {}), threatened), shaded);
  // The key counts what THIS picture draws, not the whole document.
  const drawnIds = ruleSource
    ? { node: new Set(template.nodes.map((n) => (isGhostNodeId(n.id) ? ghostSourceId(n.id) : n.id))), edge: new Set(template.edges.map((e) => e.id)) }
    : null;
  const ruleRows: StyleLegendEntry[] = styleLegend(ruled).map((row) => {
    if (!drawnIds) return row;
    let count = 0;
    for (const id of ruled.members.get(row.id) ?? []) if (drawnIds[row.target].has(id)) count++;
    return { ...row, count };
  });
  const threatsShown = (opts.wholeDocument ?? template).settings?.threats !== "hide";
  // Where only one of the shades, the threats and the lineage has a look of its own, the section is its.
  const lineage = lineageInPicture(opts.wholeDocument ?? template, byId);
  const threatRows = threatLegend(threatened);
  const stylesTitle = looksTitle([[ruleRows.length > 0, "Styles"], [shaded.nodes.size > 0, `Shaded by ${shaded.label}`], [threatRows.length > 0, "Threats"], [lineage.length > 0, "Lineage"]]).toUpperCase();
  ruleRows.push(...shadeLegend(shaded, !ruleRows.length && !threatRows.length && !lineage.length), ...threatRows, ...lineageLegend(lineage.length));
  /** A node's rule look; on a drilled level, a stand-in's is that of the node it is of, as on the canvas. */
  const ruleOf = (id: string) => ruled.nodes.get(isGhostNodeId(id) ? ghostSourceId(id) : id);
  // The key to the notation, when the document asks for it (read from the
  // whole document: a drilled level's view has no settings of its own). Its
  // rows are what THIS picture draws, as the canvas legend's are the canvas's.
  const keySettings = ((opts.wholeDocument ?? template) as { settings?: DiagramSettings }).settings;
  const symbols = symbolsShown(keySettings)
    ? symbolKey(
        {
          nodes: placed
            .filter(({ node }) => !isGhostNodeId(node.id) && !isBoundaryNodeId(node.id))
            .map(({ node }) => ({ kind: node.kind as string })),
          edges: edges.filter((e) => !bundles.has(e.id)),
        },
        keySettings,
        { kindOrder: registry.kindOrder, annotationKinds: registry.annotationKinds, pointKinds: registry.pointKinds },
      )
    : null;
  const keyKinds = symbols?.kinds ?? [];
  // One list for the Lines section: the styles in use, then the colours and the badges that mean something.
  const keyLines: Array<{ style: DiagramEdge["style"]; color: string; label: string; count: number; badge?: EndBadge }> = symbols
    ? [
        ...symbols.styles.map((row) => ({ style: row.style, color: "slate", label: row.label, count: row.count })),
        ...symbols.colors.map((row) => ({ style: "solid" as const, color: row.color, label: row.label, count: row.count })),
        ...symbols.badges.map((row) => ({ style: "solid" as const, color: row.color, label: row.label, count: row.count, badge: row.badge })),
      ]
    : [];
  // The sample's column: a line's, and wider for a badge with a longer word in it.
  const keyLineCol = Math.max(31, ...keyLines.map(({ badge }) => (badge ? endBadgeSwatch(badge, 0, 0).w + 8 : 0)));
  // The assignees' name tabs, unless the document leaves them off (read from
  // the whole document: a drilled level's view has no settings of its own).
  const assigneesShown = (opts.wholeDocument ?? template).settings?.assignees !== "hide";
  // The same order the canvas legend lists them in: the registry's, then
  // whatever the document names that nobody registered.
  const relations = [
    ...everyRelation(registry).filter((id) => relationsUsed.some((r) => r.relation === id)),
    ...relationsUsed.map((r) => r.relation).filter((id) => !everyRelation(registry).includes(id)),
  ].map((id) => ({ relation: id, count: relationsUsed.find((r) => r.relation === id)!.count }));
  const b = templateBounds(template, { onlyVisible: true, containerKinds: registry.containerKinds });
  // Which side each glyph's name stands on: clear of the lines (`captionSides`).
  const nameSides = captionSides(template);
  // The page is the boxes and a margin, and a name beside an icon is neither:
  // one on the outermost icon's outer side ran off the page. Grow the page
  // until every name is inside the margin with a little to spare — measured
  // generously, since the estimate is a model of the font and a reader's
  // sans can set a name some pixels wider than it says.
  {
    const spare = PAD - 24;
    for (const { node, box, chip } of placed) {
      if (chip || briefOf(node) || !isGlyphShape(kindDef(registry, node.kind as string).shape)) continue;
      const named = captionLines(node.label);
      if (!named.length) continue;
      const wide = named.reduce((most, line) => Math.max(most, approxTextWidth(line, CAPTION_FONT, "sans") * 1.15), 0);
      const tall = named.length * CAPTION_PITCH;
      const side = nameSides.get(node.id) ?? "bottom";
      const midX = box.x + box.width / 2;
      const midY = box.y + box.height / 2;
      const left = side === "left" ? box.x - CAPTION_SIDE_GAP - wide : side === "right" ? box.x + box.width + CAPTION_SIDE_GAP : midX - wide / 2;
      const top =
        side === "top" ? box.y - CAPTION_GAP - tall : side === "bottom" ? box.y + box.height + CAPTION_GAP : midY - tall / 2;
      b.minX = Math.min(b.minX, left + spare);
      b.maxX = Math.max(b.maxX, left + wide - spare);
      b.minY = Math.min(b.minY, top + spare);
      b.maxY = Math.max(b.maxY, top + tall - spare);
    }
  }
  // Edges, routed by the one function `drawnGeometry` shares.
  const routes = routeEdges(template, registry, { edges, byId });
  // A line that swings out past the outermost box, and the words on it or at
  // its end, can be off the page too.
  edges.forEach((edge, i) => {
    const geo = routes[i];
    if (!geo) return;
    const spare = PAD - 24;
    for (const drawn of [boundsOf(sampleGeometry(geo, 48)), edgeWordsRect(geo, edge.labelT ?? 0.5, edge, template.settings?.notation)]) {
      if (!drawn) continue;
      b.minX = Math.min(b.minX, drawn.x + spare);
      b.maxX = Math.max(b.maxX, drawn.x + drawn.w - spare);
      b.minY = Math.min(b.minY, drawn.y + spare);
      b.maxY = Math.max(b.maxY, drawn.y + drawn.h - spare);
    }
  });
  for (const { curve } of lineage) {
    b.minX = Math.min(b.minX, curve.minX);
    b.maxX = Math.max(b.maxX, curve.maxX);
  }
  const roadmapAxis = isRoadmap(template) ? roadmapAxisOf(template) : null;
  // What was agreed is over the cards, and can be off to one side of all of them.
  const baselines = roadmapAxis ? baselineMarks(template, roadmapAxis) : [];
  for (const m of baselines) {
    b.minX = Math.min(b.minX, m.x);
    b.maxX = Math.max(b.maxX, m.x + m.w);
    b.minY = Math.min(b.minY, m.y);
  }
  // The task graph: who waits on whom, and the People key. A picture has no
  // hover, so dependencies are drawn like any line and no person is picked.
  const blocked = blockedTasks(template);
  // What each work item waits on that isn't a task (gates.ts).
  const gated = gatedWork(template);
  const people = taskAssignees(template);
  // The colour each team of an organisation chart is in, of the people drawn.
  const teams = teamKey((opts.wholeDocument ?? template).nodes, (id) => byId.has(id));
  // The plan's state for the whole picture — what the editor's cards,
  // frames and legend show (see contract/tasks.ts).
  const ready = readyTasks(template);
  const overdue = overdueWork(template);
  const workDoneMap = workDone(template);
  const rollups = taskRollups(template);
  const plan = planProgress(template);
  const workload = new Map(taskWorkload(template).map((w) => [w.name, w]));
  const hasPlan = template.nodes.some(isWorkItem);
  const planStates = hasPlan
    ? [
        ready.size ? `${ready.size} READY` : "",
        blocked.size ? `${blocked.size} BLOCKED` : "",
        (() => {
          const n = template.nodes.filter((m) => m.kind === TASK_KIND && overdue.has(m.id)).length;
          return n ? `${n} OVERDUE` : "";
        })(),
      ].filter(Boolean).join(" · ")
    : "";
  // The canvas's people colours, picked for this page: the light step on a
  // light export, the dark one on a dark export (the canvas lets the
  // browser's `light-dark()` choose the same way).
  const swatches = assigneeSwatches(people.map((p) => p.name));
  const lightPage = isLightPalette(palette);
  const assigneeInk = (name: string) => {
    const swatch = swatches.get(name) ?? assigneeSwatch(name);
    return lightPage ? swatch.light : swatch.dark;
  };

  // The page's chrome — legend, title block, version tag — is drawn in
  // RESERVED margin rather than over the drawing. A 150px legend box inside a
  // 48px pad lands on whatever occupies the top-right corner, and a version
  // tag stacked under a title block lands inside the content: both were
  // verified sitting on the example's region border and its "Cloud Region"
  // header. Growing the page is the only way an export carries all of it.
  const tag = template.meta?.versionTag ? String(template.meta.versionTag) : "";
  const tagPos = template.meta?.versionTagPosition ?? "top-left";
  const tagW = tag ? approxTextWidth(tag, 10, skin.chipFont) + 20 : 0;
  // One box for both keys — the infra providers, then the relationship kinds
  // — with a title row per section it shows and a gap between two.
  // The Plan section: a progress row, and a row naming what's ready,
  // blocked and overdue (always kept in an interactive page, which changes it).
  // Before them, when the plan ends and what that is against: a second row
  // names what makes it late, kept in an interactive page, where that changes.
  const planDoc = (opts.wholeDocument ?? template) as DiagramTemplate;
  const status = hasPlan ? planStatus(planDoc) : null;
  const statusRows = status && planStatusRows(status, (id) => planDoc.nodes.find((n) => n.id === id)?.label ?? id, exportDate);
  const statusRowCount = statusRows ? (statusRows.why || opts.taskHits ? 2 : 1) : 0;
  const planRows = hasPlan ? statusRowCount + (plan.tasks ? 1 : 0) + (planStates || opts.taskHits ? 1 : 0) : 0;
  // The key is as wide as it has always been, and wider only for a style
  // rule's name: those are the document's own words, and cut short they say
  // nothing. Bounded, so a long name ellipsises rather than eats the page.
  const numbers = methodNumbers(template, registry.containerKinds);
  // What is ready, blocked and overdue, as long as an interactive page's ticks can make it.
  const most = template.nodes.filter((n) => n.kind === TASK_KIND).length;
  const statesAtMost = opts.taskHits && hasPlan ? [`${most} READY`, `${most} BLOCKED`, ...(template.nodes.some((n) => n.kind === TASK_KIND && n.date) ? [`${most} OVERDUE`] : [])].join(" · ") : planStates;
  const legendW = Math.ceil(Math.min(
    240,
    Math.max(
      LEGEND_W,
      statusRows ? LEGEND_PAD * 2 + approxTextWidth(statusRows.short, 11, "sans") * 1.1 + 12 + approxTextWidth(statusRows.end, 10, skin.chipFont) : 0,
      // Capitals, and heavier than what is measured.
      statesAtMost ? LEGEND_PAD * 2 + approxTextWidth(statesAtMost, 9, skin.chipFont) * 1.12 : 0,
      ...ruleRows.map(
        (row) =>
          LEGEND_PAD * 2 + (row.target === "edge" ? 30 : 20) + approxTextWidth(row.label, 11, "sans") + approxTextWidth(String(row.count), 10, skin.chipFont) + 18,
      ),
      ...teams.map((row) => LEGEND_PAD * 2 + 18 + approxTextWidth(row.team, 11, "sans") + approxTextWidth(String(row.count), 10, skin.chipFont) + 14),
      // The key's rows are words too — a kind's name, what a line means.
      ...keyKinds.map(
        (row) => LEGEND_PAD * 2 + 25 + approxTextWidth(kindDef(registry, row.kind).label, 11, "sans") + approxTextWidth(String(row.count), 10, skin.chipFont) + 18,
      ),
      ...relations.map(
        (row) => LEGEND_PAD * 2 + 38 + approxTextWidth(relationDef(registry, row.relation).label, 11, "sans") + approxTextWidth(String(row.count), 10, skin.chipFont) + 8,
      ),
      ...keyLines.map(
        (row) => LEGEND_PAD * 2 + keyLineCol + approxTextWidth(row.label, 11, "sans") + approxTextWidth(String(row.count), 10, skin.chipFont) + 18,
      ),
    ),
  ));
  const legendSections =
    (keyKinds.length ? 1 : 0) + (keyLines.length ? 1 : 0) +
    (legend.length ? 1 : 0) + (teams.length ? 1 : 0) + (relations.length ? 1 : 0) + (planRows ? 1 : 0) + (people.length ? 1 : 0) + (ruleRows.length ? 1 : 0);
  const legendH = legendSections
    ? LEGEND_PAD * 2 +
      legendSections * LEGEND_TITLE_H +
      (keyKinds.length + keyLines.length + legend.length + teams.length + relations.length + planRows + people.length + ruleRows.length) * LEGEND_ROW_H +
      Math.max(0, legendSections - 1) * LEGEND_SECTION_GAP
    : 0;
  /** How much of that the key to the notation is, and to a chart's teams: its rows, titles and the gap after it. */
  const keyRows = keyKinds.length + keyLines.length + teams.length;
  const keySections = (keyKinds.length ? 1 : 0) + (keyLines.length ? 1 : 0) + (teams.length ? 1 : 0);
  const keyH = keyRows
    ? keySections * LEGEND_TITLE_H + keyRows * LEGEND_ROW_H + Math.min(keySections, legendSections - 1) * LEGEND_SECTION_GAP
    : 0;
  // A top-right tag shares the corner with the legend, so it queues below it.
  const tagOffsetY =
    tagPos === "top-left" ? (template.meta?.title ? TITLE_BLOCK_H : 0) : legendH ? legendH + 8 : 0;
  const padTop = Math.max(
    PAD,
    template.meta?.title ? TITLE_BLOCK_H : 0,
    // The legend's own headroom. Without this term a legend taller than the
    // 48px pad hung down INTO the drawing — the very thing the comment above
    // says reserving the margin was for — and a five-provider document painted
    // its key over whatever was in the top-right corner.
    //
    // The key to the notation is left out of it. It is the tall part of a
    // legend that has one, and the legend already has the right-hand gutter
    // to itself (`padRight`): given headroom as well, an eleven-row key put
    // a band of empty page as tall as itself above every picture. It hangs
    // down its gutter instead, and the page is at least as tall as it is.
    legendSections > keySections ? LEGEND_INSET * 2 + legendH - keyH : 0,
    tag && tagPos.startsWith("top") ? 10 + tagOffsetY + 20 + 8 : 0,
  ) + (roadmapAxis ? RULER_H + RULER_GAP : 0);
  const padRight =
    Math.max(PAD, tag && tagPos.endsWith("right") ? tagW + 20 : 0) +
    (legendSections ? legendW + LEGEND_INSET : 0);
  const width = Math.max(1, b.maxX - b.minX + PAD + padRight);
  const height = Math.max(1, b.maxY - b.minY + padTop + PAD, keyH ? legendH + LEGEND_INSET * 2 : 0);
  const cmds: DrawCmd[] = [];

  // Effective landing days, for tagging: nodes after the containment cascade,
  // edges never earlier than either endpoint — the same rules the editor's
  // scrubber applies, resolved here so a viewer only ever compares numbers.
  const nodeDates = effectiveNodeDates(template);
  const dayOf = (date?: string) => (date ? dateToDay(date) : undefined);
  /** Stamp everything pushed since `start` as belonging to one element. */
  const stamp = (start: number, id: string, day?: number, attrs?: DrawTag["attrs"]) => {
    for (let i = start; i < cmds.length; i++) {
      cmds[i].tag ??= { id, ...(day !== undefined ? { day } : {}), ...(attrs ? { attrs } : {}) };
    }
  };

  /**
   * Stacking bands — the export half of the canvas z-index policy (see
   * STACK_BAND). A node sitting ON another node — inside its box, or
   * overlapping most of it — paints in a later band, and so do the edges
   * attached to it, so a stacked card is never visible with its own wiring
   * buried under the card it sits on. Container
   * frames are excluded: they are the band edges already travel over, so
   * nesting in a group lifts nothing.
   *
   * Commands are emitted in one pass and MOVED afterwards rather than the
   * loops running once per band: each element's commands are the contiguous
   * tail of `cmds` at the moment it finishes (that is what `stamp` relies on
   * too), so splicing that tail into a bucket costs one line per element and
   * keeps every tag with the command it belongs to.
   */
  /**
   * A node's accent: its own colour, else the palette's value for its kind,
   * else the registry's. Same precedence the canvas uses, so a light export
   * draws the eyebrows and icons the screen was showing rather than the
   * dark-canvas hues the registry keeps as its fallback.
   */
  const paletteAccents = paletteRecord(palette.nodeAccents);
  const accentOf = (node: { id?: string; kind: string; color?: string }, fallback: string) =>
    (node.id ? ruleOf(node.id)?.accent : undefined) || node.color || paletteAccents?.[node.kind] || fallback;

  const levels = stackLevels(
    placed
      .filter(({ node, chip }) => {
        const def = kindDef(registry, node.kind);
        return !def.container || chip;
      })
      .map(({ node, box }) => ({ id: node.id, box })),
  );
  const bandOf = (id: string) => levels.get(id) ?? 0;
  const deferred = new Map<number, DrawCmd[]>();
  /** Edge text, held back for the final pass — nothing may cover a label. */
  const labelCmds: DrawCmd[] = [];
  const defer = (band: number, start: number) => {
    if (band <= 0) return;
    const chunk = cmds.splice(start);
    const bucket = deferred.get(band);
    if (bucket) bucket.push(...chunk);
    else deferred.set(band, chunk);
  };
  /** Stamp a leaf and file it under its band — every exit of the leaf loop. */
  // The `⊞` of a box with a boundary map and nothing inside, half over its
  // bottom edge by the right corner, clear of its words. Where the outline has
  // no corner there, it sits on the outline: a diamond's lower right edge, an
  // ellipse's curve, in from a corner that is cut, up on a document's wave.
  const pushMapMark = (node: DiagramNode, box: Box) => {
    if (!opts.mapLinks || !Object.hasOwn(opts.mapLinks, node.id)) return;
    const w = 20;
    const h = 14;
    const shape = kindDef(registry, node.kind).shape;
    const on = isDiamondShape(shape) ? 0.75 : shape === "ellipse" ? 0.854 : 0;
    const cut =
      shape === "parallelogram" ? parallelogramSkew(box.width)
      : shape === "octagon" ? octagonCut(box.width, box.height)
      : shape === "cube" ? cubeDepth(box.width, box.height)
      : shape === "pipe" ? pipeEndRadius(box.width, box.height)
      : 0;
    const x = on ? box.x + box.width * on - w / 2 : box.x + box.width - cut - w - 10;
    const y = box.y + box.height * (on || 1) - (shape === "document" ? documentWave(box.height) * 1.4 : 0) - h / 2;
    cmds.push({ op: "path", d: roundedRectPath(x, y, w, h, h / 2), fill: palette.surface2, stroke: palette.border, strokeWidth: 1 });
    cmds.push({ op: "text", x: x + w / 2, y: y + 10.5, text: "⊞", size: 10, font: "sans", color: palette.textDim, anchor: "middle" });
    const href = opts.mapLinks[node.id];
    if (href) cmds.push({ op: "link", x: x - 3, y: y - 4, w: w + 6, h: h + 8, r: 8, href, title: `Open what is round ${node.label.trim() || node.id}`, sameTab: true });
  };
  const endLeaf = (start: number, node: DiagramNode, attrs?: DrawTag["attrs"]) => {
    const at = byId.get(node.id);
    if (at) pushMapMark(node, at.box);
    stamp(start, `node:${node.id}`, dayOf(nodeDates.get(node.id)), attrs);
    defer(bandOf(node.id), start);
  };

  // Background + dot grid.
  cmds.push({
    op: "path",
    d: `M ${b.minX - PAD} ${b.minY - padTop} h ${width} v ${height} h ${-width} Z`,
    fill: palette.bg,
  });
  cmds.push({
    op: "grid",
    x: Math.floor((b.minX - PAD) / GRID) * GRID,
    y: Math.floor((b.minY - padTop) / GRID) * GRID,
    w: width + GRID,
    h: height + GRID,
    step: GRID,
    color: palette.gridDot,
  });

  // A roadmap's calendar: the ruler above the drawing, a line down the page
  // where each unit begins, and today's — all behind the zones and cards, as
  // on the canvas, and untagged, so the HTML page's scrubber never fades it.
  if (roadmapAxis) {
    pushRoadmapRuler(cmds, roadmapAxis, {
      x0: b.minX - PAD,
      x1: b.maxX + PAD,
      top: b.minY - RULER_GAP - RULER_H,
      bottom: b.maxY + PAD,
      unscheduled: unscheduledEdge(template, roadmapAxis, registry.containerKinds),
      palette,
      font: skin.chipFont,
    });
  }
  // What was agreed, over each card, as the canvas draws it (`RoadmapBaselines`).
  for (const m of baselines) {
    cmds.push({ op: "path", d: m.point ? baselineDiamond(m) : roundedRectPath(m.x, m.y, Math.max(BASELINE_BAR.h, m.w), m.h, m.h / 2), fill: palette.textDim, fillAlpha: 0.55 });
  }

  // Zones, back to front. The ink (override or provider colour) mirrors what
  // the canvas paints — see zoneInk; the fill is the same colour tinted.
  for (const zone of zones) {
    const zoneStart = cmds.length;
    const def = providerDef(registry, zone.provider);
    const ink = zoneInk(registry, zone);
    const alpha = zone.opacity ?? DEFAULT_ZONE_OPACITY;
    const outlined = zone.outline !== "none";
    const filled = zone.fill !== false;
    const polygon = zoneOutlineAbs(zone);
    const d =
      zone.shape === "ellipse"
        ? ellipsePath(zone.x + zone.w / 2, zone.y + zone.h / 2, zone.w / 2, zone.h / 2)
        : polygon
          ? `M ${polygon.map(([px, py]) => `${px} ${py}`).join(" L ")} Z`
          : roundedRectPath(zone.x, zone.y, zone.w, zone.h, zoneCornerRadius(zone.shape));
    // No outline AND no fill leaves nothing to draw — skip rather than emit a
    // no-op path that would pollute the HTML player's tagged groups.
    if (outlined || filled) {
      cmds.push({
        op: "path",
        d,
        ...(filled ? { fill: ink, fillAlpha: alpha } : {}),
        ...(outlined
          ? {
              stroke: ink,
              strokeAlpha: 0.75,
              strokeWidth: 1.5,
              // Same dash tables the canvas CSS uses, so the outline in a PNG
              // is the outline on screen.
              ...(zone.outline === "dashed" || zone.outline === "dotted"
                ? { dash: EDGE_DASH[zone.outline] }
                : {}),
            }
          : {}),
      });
    }

    // The date rides inside the zone's own header chip rather than beside it,
    // so the chip's width formula stays the single source of its size. The
    // label keeps the PROVIDER's name — a recoloured zone is still hosted
    // where it is hosted.
    const label = `${zone.label}  ·  ${def.label}${
      zone.date ? `  ·  ${exportDate(zone.date)}` : ""
    }`;
    const chipW = approxTextWidth(label, skin.marketing ? 13 : 11, skin.chipFont) + 26;
    cmds.push({
      op: "path",
      // Same rule as the group chip: the outer corner is the zone's own, so
      // the header sits ON the boundary rather than beside it.
      d: roundedRectCorners(zone.x, zone.y, chipW, 22, { tl: zoneChipRadius(zone), br: 8 }),
      fill: ink,
      fillAlpha: 0.22,
      stroke: ink,
      strokeAlpha: 0.55,
      strokeWidth: 1,
    });
    // A 7px square at y+8 in technical, a 10px rounded one centred in the
    // 22px chip in marketing — the same swatch `.as-zone__swatch` grows into.
    const swatch = skin.marketing ? 10 : 7;
    cmds.push({ op: "path", d: roundedRectPath(zone.x + 8, zone.y + (skin.marketing ? 6 : 8), swatch, swatch, skin.marketing ? 3 : 1.5), fill: ink });
    cmds.push({ op: "text", x: zone.x + (skin.marketing ? 24 : 21), y: zone.y + 15, text: label, size: skin.marketing ? 13 : 11, font: skin.chipFont, weight: 600, color: palette.text });
    stamp(zoneStart, `zone:${zone.id}`, dayOf(zone.date));
  }

  // Date chip — the same outlined grey chip the editor renders (.as-date), so
  // "this lands in June" survives into the shared artefact rather than being
  // an editor-only affordance.
  // Marketing turns it into a sans pill (`.as-root--marketing .as-date`); the
  // width formula reads the mode's own face so the chip still fits its text.
  const DATE_SIZE = skin.marketing ? 10 : 9;
  const DATE_PAD = skin.marketing ? 7 : 6;
  // A task with a start reads as its range, start to due, as on the canvas.
  const chipText = (date: string, start?: string, slip?: number, year: "always" | "never" = "always") => {
    const said = (d: string) => formatDiagramDate(d, { year });
    return `${start && start <= date ? `${said(start)} – ${said(date)}` : said(date)}${slip ? ` ${slipText(slip)}` : ""}`;
  };
  const dateChipW = (date: string, start?: string, slip?: number, year?: "always" | "never") =>
    approxTextWidth(chipText(date, start, slip, year), DATE_SIZE, skin.chipFont) + DATE_PAD * 2;
  const pushDateChip = (date: string, x: number, y: number, overdue = false, start?: string, slip?: number, year?: "always" | "never") => {
    const text = chipText(date, start, slip, year);
    // Overdue — past date, element still pre-active — is the chip's one loud
    // moment: amber border and text, same as the editor.
    const ink = overdue ? (palette.overdue ?? "#f59e0b") : palette.textDim;
    const d = roundedRectPath(x, y, dateChipW(date, start, slip, year), 15, skin.marketing ? 7.5 : 4);
    cmds.push({ op: "path", d, fill: palette.surface, fillAlpha: 0.7 });
    cmds.push({ op: "path", d, stroke: ink, strokeAlpha: overdue ? 0.65 : 0.4, strokeWidth: 1 });
    cmds.push({ op: "text", x: x + DATE_PAD, y: y + 11, text, size: DATE_SIZE, font: skin.chipFont, weight: 500, color: ink });
  };

  // Owning-team tag — the same pill the editor renders (see .as-node__team),
  // so ownership survives into the shared artefact.
  // Chip text is set at weight 600. A monospace glyph keeps its advance in
  // bold; a proportional one widens past the flat per-glyph estimate, and a
  // marketing team pill measured with it let its last letters run out of
  // the pill.
  const chipBoldW = (text: string, size: number) =>
    approxTextWidth(text, size, skin.chipFont) * (skin.chipFont === "sans" ? 1.15 : 1);
  const teamPillW = (team: string) => chipBoldW(team, 9) + 14;
  const pushTeamPill = (team: string, x: number, y: number) => {
    const c = teamColor(team);
    const d = roundedRectPath(x, y, teamPillW(team), 16, 8);
    cmds.push({ op: "path", d, fill: palette.surface });
    cmds.push({ op: "path", d, fill: c, fillAlpha: 0.14, stroke: c, strokeAlpha: 0.55, strokeWidth: 1 });
    cmds.push({ op: "text", x: x + 7, y: y + 11.5, text: team, size: 9, font: skin.chipFont, weight: 600, color: c });
  };

  // The `⊞ N` a node with things inside wears (`.as-node__drill`): a hairline
  // pill on the raised surface, in the dim ink — the canvas's button to open
  // that level, which the page opens on a click anywhere on the node.
  const drillCountOf = (id: string) => {
    const n = opts.drillCounts?.[id];
    return typeof n === "number" && n > 0 ? n : 0;
  };
  const drillText = (count: number) => `⊞ ${count}`;
  const drillBadgeW = (count: number, font: "mono" | "sans") => approxTextWidth(drillText(count), 9, font) + 10;
  /** `baseline` is the text line the badge rides, as the canvas's inline button does. */
  const pushDrillBadge = (count: number, x: number, baseline: number, font: "mono" | "sans", alpha = 1) => {
    const d = roundedRectPath(x, baseline - 9, drillBadgeW(count, font), 12, 6);
    cmds.push({ op: "path", d, fill: palette.surface2, stroke: palette.border, strokeWidth: 1, ...(alpha < 1 ? { fillAlpha: alpha, strokeAlpha: alpha } : {}) });
    cmds.push({ op: "text", x: x + 5, y: baseline, text: drillText(count), size: 9, font, color: palette.textDim, ...(alpha < 1 ? { alpha } : {}) });
  };

  // A card's ↗ (`.as-node__link`), where the canvas pins it: inside the
  // top-right corner on a technical card, a round badge straddling that
  // corner in marketing, and on a task a badge riding the top edge left of
  // the corner check. Painted, then covered by a `link` hit the SVG backend
  // makes an `<a>` of. A web link opens in a new tab, as the canvas's does; a
  // `file:` one has no editor to open it, so it goes to that diagram's own
  // page, where exporting both side by side puts it (`fileLinkPage`).
  const linkOf = (node: DiagramNode): Extract<DrawCmd, { op: "link" }> | null => {
    if (!opts.links) return null;
    // `url` first, then its other links: the page's ↗ opens the first.
    const url = safeUrl(node.url) || safeUrl(node.links?.[0]?.url);
    if (!url) return null;
    if (url.slice(0, FILE_LINK_PREFIX.length).toLowerCase() !== FILE_LINK_PREFIX) {
      return { op: "link", x: 0, y: 0, w: 0, h: 0, r: 0, href: url, title: url };
    }
    const ref = url.slice(FILE_LINK_PREFIX.length).trim();
    const href = fileLinkPage(ref);
    return href ? { op: "link", x: 0, y: 0, w: 0, h: 0, r: 0, href, title: `${ref} — its page, exported beside this one`, sameTab: true } : null;
  };
  const pushLink = (link: Extract<DrawCmd, { op: "link" }>, box: Box, accent: string, onTask: boolean) => {
    const right = box.x + box.width;
    const badge = onTask || skin.marketing;
    const r = onTask ? 11 : 12;
    const cx = onTask ? right - 47 : skin.marketing ? right - 4 : right - 14;
    const cy = onTask ? box.y : skin.marketing ? box.y + 4 : box.y + 14;
    if (badge) {
      cmds.push({
        op: "path",
        d: roundedRectPath(cx - r, cy - r, r * 2, r * 2, r),
        fill: palette.surface,
        stroke: mix(accent, palette.border, 0.4),
        strokeWidth: 1,
        ...(skin.marketing && !onTask ? { shadow: { color: palette.text, alpha: 0.18, blur: 6, dy: 2 } } : {}),
      });
    }
    // The ↗ glyph as strokes rather than a character, so every reader draws
    // the same arrow whatever fonts it has. Marketing inks it in the node's
    // own `--as-node-ink` (its 60% mix); technical in the chrome's dim ink.
    const s = 3.2;
    cmds.push({
      op: "path",
      d: `M ${cx - s} ${cy + s} L ${cx + s} ${cy - s} M ${cx - s * 0.4} ${cy - s} L ${cx + s} ${cy - s} L ${cx + s} ${cy + s * 0.4}`,
      stroke: skin.marketing ? mix(accent, palette.text, 0.6) : palette.textDim,
      strokeWidth: 1.3,
      round: true,
    });
    const half = badge ? r : 12;
    cmds.push({ ...link, x: cx - half, y: cy - half, w: half * 2, h: half * 2, r: badge ? r : 4 });
  };

  // A container's task roll-up (`.as-rollup`): a bar and "8/21 pts", warn
  // past its capacity. In an interactive page it is a part the page rewrites
  // as checks change — the bar's geometry rides on the group for that.
  const warnInk = palette.warn ?? "#fa8072";
  const rollupText = (r: TaskRollup) => `${rollupLabel(r)}${r.capacity !== undefined ? ` · cap ${r.capacity}` : ""}`;
  // Sized for the widest the label can get (everything done), so a live page
  // counting up never spills out of the pill.
  const rollupW = (r: TaskRollup) =>
    6 + 30 + 5 + approxTextWidth(rollupText({ ...r, done: r.tasks, donePoints: r.points }), 9, skin.chipFont) + 7;
  const pushRollup = (containerId: string, r: TaskRollup, x: number, y: number) => {
    const from = cmds.length;
    cmds.push({ op: "path", d: roundedRectPath(x, y, rollupW(r), 16, 8), fill: palette.surface, fillAlpha: 0.85, stroke: palette.border, strokeAlpha: 0.6, strokeWidth: 1 });
    cmds.push({ op: "path", d: roundedRectPath(x + 6, y + 6, 30, 4, 2), fill: palette.textDim, fillAlpha: 0.25 });
    cmds.push({ op: "path", d: roundedRectPath(x + 6, y + 6, Math.max(0.01, 30 * rollupFraction(r)), 4, 2), fill: r.over ? warnInk : "#16a34a" });
    cmds.push({ op: "text", x: x + 41, y: y + 11.5, text: rollupText(r), size: 9, font: skin.chipFont, weight: 600, color: r.over ? warnInk : palette.textDim });
    if (opts.taskHits) {
      const day = dayOf(nodeDates.get(containerId));
      const tag: DrawTag = {
        id: `node:${containerId}`,
        ...(day !== undefined ? { day } : {}),
        attrs: { "data-part": "rollup", "data-on": "", "data-bar": `${x + 6},${y + 6},30,4` },
      };
      for (let i = from; i < cmds.length; i++) cmds[i].tag = tag;
    }
  };

  /**
   * A style rule's marks around a box: its ring just outside (the canvas's
   * outline, 3px off), and its badges along the top edge — from the left on
   * a card, from the right on a frame, as `.as-node__rulebadges` sits.
   */
  const pushRuleMarks = (
    rule: ResolvedNodeStyle | undefined,
    box: { x: number; y: number; width: number; height: number },
    radius: number,
    at: "left" | "right",
    alpha = 1,
    /** Room kept clear at the far end, for the corner check and link (the canvas's max-width). */
    reserve = 10,
  ) => {
    if (!rule) return;
    if (rule.ring) {
      cmds.push({
        op: "path",
        d: roundedRectPath(box.x - 4, box.y - 4, box.width + 8, box.height + 8, radius + 4),
        stroke: rule.ring,
        strokeWidth: 2,
        ...(alpha < 1 ? { strokeAlpha: alpha } : {}),
      });
    }
    if (!rule.badges.length) return;
    const size = 10;
    const h = 16;
    // The row shares the top edge with what holds the corner, and shrinks
    // its badges together to fit, as the canvas's flex row does.
    const room = Math.max(40, box.width - 10 - reserve);
    // Set at weight 600, which the flat per-glyph estimate runs short of.
    const natural = (text: string) => approxTextWidth(text, size, "sans") * 1.15 + 14;
    const gaps = 4 * (rule.badges.length - 1);
    const naturals = rule.badges.map((b) => natural(b.text));
    const sum = naturals.reduce((a, w) => a + w, 0);
    const scale = sum + gaps > room ? Math.max(0, room - gaps) / sum : 1;
    const widths = naturals.map((w) => Math.max(20, w * scale));
    const total = widths.reduce((a, w) => a + w, 0) + gaps;
    let x = at === "left" ? box.x + 10 : box.x + box.width - 10 - total;
    const y = box.y - h / 2 - 2;
    rule.badges.forEach((badge, i) => {
      const w = widths[i]!;
      const ink = badge.color ?? palette.textDim;
      const d = roundedRectPath(x, y, w, h, h / 2);
      cmds.push({ op: "path", d, fill: palette.surface });
      cmds.push({ op: "path", d, fill: ink, fillAlpha: 0.16, stroke: ink, strokeWidth: 1.5 });
      cmds.push({
        op: "text",
        x: x + w / 2,
        y: y + 11.5,
        text: natural(badge.text) <= w ? badge.text : ellipsise(badge.text, size, "sans", (w - 14) / 1.15),
        size,
        font: "sans",
        weight: 600,
        color: mix(ink, palette.text, 0.62),
        anchor: "middle",
      });
      x += w + 4;
    });
  };
  /** A rule's outline style as a dash, or null for "solid", or undefined when it says none. */
  const ruleDashOf = (rule: ResolvedNodeStyle | undefined): number[] | null | undefined =>
    rule?.borderStyle === "dashed" ? [6, 5] : rule?.borderStyle === "dotted" ? [2, 3] : rule?.borderStyle === "solid" ? null : undefined;

  // Expanded container boundaries. Collapsed chips paint later, with the
  // leaves — they are solid cards, and edges travel under cards, not over.
  for (const { node, box, chip } of placed) {
    const def = kindDef(registry, node.kind);
    if (!def.container || chip || briefOf(node)) continue;
    const nodeStart = cmds.length;
    const { card } = node as ViewNode;
    if (card) {
      // The card a side's neighbours are listed on (`.as-levelcard`): they are drawn over it.
      cmds.push({
        op: "path",
        d: roundedRectPath(box.x, box.y, box.width, box.height, 12),
        fill: palette.surface,
        stroke: palette.border,
        strokeWidth: 1,
      });
      const y = box.y + 22;
      cmds.push({ op: "text", x: box.x + 14, y, text: node.label, size: 12, font: "sans", weight: 600, color: palette.textDim });
      cmds.push({ op: "text", x: box.x + box.width - 14, y, text: String(card.count), size: 11, font: "sans", color: palette.textFaint, anchor: "end" });
      stamp(nodeStart, `node:${node.id}`);
      continue;
    }
    // Frame styling, resolved exactly as GroupNode resolves it for the canvas
    // — the ink is the stored colour (or the kind accent), the fill is derived
    // from it, and `fill: false` / `outline: "none"` each drop their layer. A
    // frame with neither is invisible in the export too, which is the point:
    // an abstract grouping box must not reappear in the PNG.
    const frameRule = ruleOf(node.id);
    const frameInk = frameRule?.border ?? accentOf(node, def.accent);
    // An element drawn open (`frameOf`) is that element: its outline, solid, its colour, its icon in the corner.
    const own = !!def.frameOf;
    const frameTinted = own || !!node.color || node.opacity !== undefined;
    const frameOpacity = node.opacity ?? (own ? OPEN_FRAME_OPACITY : DEFAULT_CONTAINER_OPACITY);
    const frameOutline = frameRule?.borderStyle ?? node.outline ?? defaultFrameOutline(node.kind as string);
    // A lifecycle stage restyles the frame exactly as it restyles a card (see
    // .as-group.as-node--status-*): its dashes win over the frame's own, and
    // the whole boundary dims. `outline: "none"` still wins over both — the
    // canvas zeroes the border width there, so a deliberately invisible
    // grouping box stays invisible whatever stage it is at.
    const frameDim = statusDimOf(node.status) * (frameRule?.opacity ?? 1);
    // A `fillColor` is the frame's fill itself, at `opacity` (solid when
    // absent) — the way a card takes its background.
    const ownFill = node.fillColor ? { fill: node.fillColor, fillAlpha: (node.opacity ?? 1) * frameDim } : null;
    // A rule's outline style wins over the stage's and the frame's own.
    const frameRuleDash = ruleDashOf(frameRule);
    const frameDash =
      frameRuleDash !== undefined
        ? (frameRuleDash ?? undefined)
        : (statusDashOf(node.status) ??
          (frameOutline === "dashed" ? [6, 5] : frameOutline === "dotted" ? [2, 4] : undefined));
    // A rule's wash replaces the frame's tint.
    const frameFill = frameRule?.fill
      ? { fill: frameRule.fill, fillAlpha: (frameRule.fillOpacity ?? DEFAULT_RULE_FILL_OPACITY) * frameDim }
      : null;
    if (LANE_KINDS.includes(node.kind as string)) {
      // A swimlane (`.as-lane`): a square, solid band, its hairline centred on
      // the box's edge so two lanes side by side share it, and its name in a
      // band along one end — turned to read up the left end of a lane that
      // runs across the page.
      const runs = laneRuns({ w: box.width, h: box.height });
      const band = laneBandRect({ x: box.x, y: box.y, w: box.width, h: box.height });
      const laneInk = mix(frameInk, palette.border, 0.7);
      const laneD = `M ${box.x} ${box.y} h ${box.width} v ${box.height} h ${-box.width} Z`;
      cmds.push({
        op: "path",
        d: laneD,
        ...(frameFill
          ? frameFill
          : node.fill === false
            ? {}
            : ownFill
              ? ownFill
              : frameTinted
                ? { fill: frameInk, fillAlpha: (node.opacity ?? DEFAULT_CONTAINER_OPACITY) * frameDim }
                : { fill: palette.surface, fillAlpha: 0.45 * frameDim }),
      });
      cmds.push({
        op: "path",
        d: `M ${band.x} ${band.y} h ${band.w} v ${band.h} h ${-band.w} Z`,
        fill: mix(frameInk, palette.surface, 0.12),
        ...(frameDim < 1 ? { fillAlpha: frameDim } : {}),
        stroke: laneInk,
        strokeWidth: 1,
        ...(frameDim < 1 ? { strokeAlpha: frameDim } : {}),
      });
      cmds.push({
        op: "path",
        d: laneD,
        stroke: frameRule?.border ?? laneInk,
        strokeWidth: frameRule?.borderStyle === "none" ? 0 : (frameRule?.borderWidth ?? 1),
        ...(frameDim < 1 ? { strokeAlpha: frameDim } : {}),
        ...(frameRuleDash ? { dash: frameRuleDash } : {}),
      });
      pushRuleMarks(frameRule, box, 0, "right", frameDim);
      const room = (runs === "across" ? band.h : band.w) - 14;
      cmds.push({
        op: "text",
        x: band.x + band.w / 2 + (runs === "across" ? 4 : 0),
        y: band.y + band.h / 2 + (runs === "across" ? 0 : 4),
        text: ellipsise(node.label, 12, "sans", room),
        size: 12,
        font: "sans",
        weight: 600,
        color: frameRule?.text ?? palette.text,
        anchor: "middle",
        ...(runs === "across" ? { rotateDeg: -90 } : {}),
        ...(frameDim < 1 ? { alpha: frameDim } : {}),
      });
      stamp(nodeStart, `node:${node.id}`, dayOf(nodeDates.get(node.id)));
      continue;
    }
    if (isChartKind(node.kind)) {
      // A chart (`.as-chart`): a plain panel, then the areas, lines and words
      // its axes come to (`chartMarks`), the same list the canvas draws.
      const axes = node.axes ?? validateAxes(undefined);
      const boxes = placed.flatMap((p) => (p.node.parentId === node.id && !p.node.attached && !p.node.outside ? [{ id: p.node.id, kind: p.node.kind as string, label: p.node.label, x: p.box.x - box.x, y: p.box.y - box.y, w: p.box.width, h: p.box.height, at: p.node.at }] : []));
      const plan = chartPlan({ label: node.label, w: box.width, h: box.height, axes }, boxes);
      const dim = frameDim < 1 ? { alpha: frameDim } : {};
      const lineDim = frameDim < 1 ? { strokeAlpha: frameDim } : {};
      cmds.push({
        op: "path",
        d: roundedRectPath(box.x, box.y, box.width, box.height, skin.groupRadius),
        ...(frameFill ?? (node.fill === false ? {} : (ownFill ?? { fill: palette.surface, ...(frameDim < 1 ? { fillAlpha: frameDim } : {}) }))),
        ...(node.outline === "none" && !frameRule?.border ? {} : { stroke: frameRule?.border ?? (node.color ? frameInk : palette.border), strokeWidth: frameRule?.borderWidth ?? 1, ...lineDim, ...(frameDash && node.outline ? { dash: frameDash } : {}) }),
      });
      if (node.label.trim()) {
        cmds.push({ op: "text", x: box.x + CHART_TITLE.x, y: box.y + CHART_TITLE.y, text: ellipsise(node.label, CHART_TITLE.size, "sans", box.width - 2 * CHART_TITLE.x), size: CHART_TITLE.size, font: "sans", weight: 600, color: frameRule?.text ?? palette.text, ...dim });
      }
      const [ox, oy] = [box.x, box.y];
      const inkOf = (tone: "grid" | "axis" | "strong") => (tone === "grid" ? palette.border : tone === "axis" ? mix(palette.textDim, palette.border, 0.5) : palette.textDim);
      for (const mark of chartMarks(axes, plan)) {
        if (mark.kind === "area") {
          cmds.push({
            op: "path",
            d: `M ${ox + mark.x} ${oy + mark.y} h ${mark.w} v ${mark.h} h ${-mark.w} Z`,
            ...(mark.color ? { fill: mark.color, fillAlpha: CHART_WASH * frameDim } : { fill: palette.surface2, fillAlpha: (mark.tone === "head" ? 0.55 : 0.22) * frameDim }),
          });
        } else if (mark.kind === "line") {
          const [x1, y1, x2, y2] = [ox + mark.x1, oy + mark.y1, ox + mark.x2, oy + mark.y2];
          const ink = inkOf(mark.tone);
          cmds.push({ op: "path", d: `M ${x1} ${y1} L ${x2} ${y2}`, stroke: ink, strokeWidth: mark.tone === "grid" ? 1 : 1.3, ...(mark.dash ? { dash: mark.dash } : {}), ...lineDim });
          if (mark.arrow) cmds.push({ op: "path", d: chartArrow(x1, y1, x2, y2), fill: ink, ...(frameDim < 1 ? { fillAlpha: frameDim } : {}) });
        } else if (mark.kind === "curve") {
          cmds.push({ op: "path", d: shiftPath(mark.d, ox, oy), stroke: mark.color ?? frameInk, strokeWidth: 2.2, round: true, ...lineDim });
        } else {
          cmds.push({
            op: "text",
            x: ox + mark.x,
            y: oy + mark.y,
            text: mark.text,
            size: mark.size,
            font: "sans",
            color: mark.color ? mix(mark.color, palette.text, 0.55) : mark.tone === "strong" ? palette.text : palette.textDim,
            ...(mark.weight ? { weight: mark.weight } : {}),
            ...(mark.anchor ? { anchor: mark.anchor } : {}),
            ...(mark.rotateDeg === undefined ? {} : { rotateDeg: mark.rotateDeg }),
            ...dim,
          });
        }
      }
      // From a box a crowd moved to where its value is.
      for (const [id, at] of plan.marks) {
        const p = byId.get(id);
        if (!p) continue;
        cmds.push({ op: "path", d: `M ${p.box.x + p.box.width / 2} ${p.box.y + p.box.height / 2} L ${ox + at.x} ${oy + at.y}`, stroke: palette.textDim, strokeWidth: 1, dash: [2, 3], ...lineDim });
        cmds.push({ op: "circle", cx: ox + at.x, cy: oy + at.y, r: 2.5, fill: palette.textDim });
      }
      pushRuleMarks(frameRule, box, skin.groupRadius, "right", frameDim);
      pushMapMark(node, box);
      stamp(nodeStart, `node:${node.id}`, dayOf(nodeDates.get(node.id)));
      continue;
    }
    const ownShape = own && def.shape && def.shape !== "card" ? silhouettePath(def.shape, box.x, box.y, box.width, box.height) : undefined;
    const strip = ownShape?.contentTop ?? 0;
    const frameD = ownShape?.body ?? roundedRectPath(box.x, box.y, box.width, box.height, skin.groupRadius);
    cmds.push({
      op: "path",
      d: frameD,
      // The default tint is the neutral surface wash groups have always used;
      // an ink-derived tint appears only once the node stores a colour.
      ...(frameFill
        ? frameFill
        : node.fill === false
          ? {}
          : ownFill
            ? ownFill
            : {
                fill: frameTinted ? frameInk : palette.surface2,
                fillAlpha: frameOpacity * frameDim,
              }),
      ...(frameOutline === "none"
        ? {}
        : {
            stroke: frameInk,
            strokeWidth: frameRule?.borderWidth ?? 1.2,
            ...(frameDim < 1 ? { strokeAlpha: frameDim } : {}),
            ...(frameDash ? { dash: frameDash } : {}),
          }),
    });
    if (ownShape?.detail && frameOutline !== "none") {
      cmds.push({ op: "path", d: ownShape.detail, stroke: frameInk, strokeWidth: 1.2, ...(frameDim < 1 ? { strokeAlpha: frameDim } : {}), ...(frameDash ? { dash: frameDash } : {}) });
    }
    if (node.status === "dark" && frameOutline !== "none") {
      // Hazard tape, the group's own two-layer form: a black ring outside the
      // frame and white dashes on it (box-shadow + dashed border in the CSS).
      // Undimmed on purpose — "shipped but not switched on" IS the message.
      cmds.push({ op: "path", d: frameD, stroke: "#020617", strokeWidth: 3.5 });
      cmds.push({ op: "path", d: frameD, stroke: "#f8fafc", strokeWidth: 2, dash: [6, 6] });
    }
    // The stage's eyebrow, in the name chip rather than above the frame: a
    // boundary has no card body to hang one under, and the chip is where a
    // reader already looks for the group's name.
    const frameStatusText = saidStatus(node.status) ? ` · ${node.status!.toUpperCase()}` : "";
    const top = box.y + strip;
    const keyword = frameKeyword(node.kind as string);
    const keywordW = keyword ? approxTextWidth(keyword, 11, "sans") + 5 : 0;
    const nameX = box.x + 9 + keywordW;
    const labelW = own ? approxTextWidth(node.label, 12.5, "sans") + 2 : approxTextWidth(node.label, 11, skin.chipFont);
    const statusW = approxTextWidth(frameStatusText, 11, skin.chipFont);
    // After the name and its stage, inside the chip — `.as-group__label`'s order.
    // Marketing sets the name in bold, which the flat per-glyph estimate runs
    // short of; the badge after it needs the true end, or it lands on the name.
    const frameDrill = drillCountOf(node.id);
    const nameW = frameDrill && skin.marketing && !own ? chipBoldW(node.label, 11) : labelW;
    const frameDrillW = frameDrill ? drillBadgeW(frameDrill, skin.chipFont) + 5 : 0;
    const chipW = Math.max(60, keywordW + nameW + statusW + frameDrillW + 18);
    if (!own) cmds.push({
      op: "path",
      // border-radius: 10px 0 6px 0 — the top-left is the FRAME's radius, so
      // the two curves lie on top of each other instead of crossing.
      d: roundedRectCorners(box.x, box.y, chipW, 22, { tl: skin.groupRadius, br: skin.marketing ? 10 : 6 }),
      fill: palette.surface2,
      ...(frameDim < 1 ? { fillAlpha: frameDim } : {}),
    });
    if (keyword) cmds.push({ op: "text", x: box.x + 9, y: top + 16, text: keyword, size: 11, font: "sans", color: palette.textDim, ...(frameDim < 1 ? { alpha: frameDim } : {}) });
    cmds.push(
      own
        ? { op: "text", x: nameX, y: top + 16, text: node.label, size: 12, font: "sans", weight: 600, color: frameRule?.text ?? palette.text, ...(frameDim < 1 ? { alpha: frameDim } : {}) }
        : { op: "text", x: box.x + 9, y: box.y + 15, text: node.label, size: 11, font: skin.chipFont, ...(skin.marketing ? { weight: 600 } : {}), color: frameRule?.text ?? (skin.marketing ? palette.text : palette.textDim), ...(frameDim < 1 ? { alpha: frameDim } : {}) },
    );
    const ownArt = own ? ((frameRule?.icon ? iconArt(registry, frameRule.icon) : undefined) ?? iconArt(registry, node.icon)) : undefined;
    if (ownArt) {
      // In the corner across from the name, inside an open node's front.
      const [tx, ty] = [box.x + box.width - FRAME_ICON - 9 - (def.shape === "cube" ? strip : 0), top + 6];
      if (ownArt.image) cmds.push({ op: "image", href: ownArt.image, x: tx, y: ty, w: FRAME_ICON, h: FRAME_ICON, ...(frameDim < 1 ? { alpha: frameDim } : {}) });
      for (const d of ownArt.paths ?? []) {
        cmds.push({ op: "path", d, stroke: skin.iconInk(frameInk), strokeWidth: 1.8, round: true, ...(frameDim < 1 ? { strokeAlpha: frameDim } : {}), transform: { tx, ty, scale: FRAME_ICON / 24 } });
      }
    }
    if (frameRule?.strike) {
      cmds.push({ op: "path", d: `M ${nameX} ${top + 11} L ${nameX + labelW} ${top + 11}`, stroke: frameRule.text ?? palette.textDim, strokeWidth: 1, ...(frameDim < 1 ? { strokeAlpha: frameDim } : {}) });
    }
    if (frameStatusText) {
      cmds.push({
        op: "text",
        x: nameX + labelW,
        y: top + 15,
        text: frameStatusText,
        size: 11,
        font: skin.chipFont,
        // Same two-colour rule the leaf eyebrow uses: salmon for the stage
        // that means "on its way out", the element's own ink otherwise.
        color: node.status === "deprecated" ? palette.warn ?? "#fa8072" : frameInk,
        alpha: 0.9 * frameDim,
      });
    }
    if (frameDrill) pushDrillBadge(frameDrill, nameX + nameW + statusW + 5, top + 14.5, skin.chipFont, frameDim);
    // Beside the boundary's name chip, in the same order the editor's group
    // label renders them: date first, then the owning team.
    let cursor = box.x + chipW + 6;
    if (node.date) {
      pushDateChip(node.date, cursor, top + 4, isOverdue(node.date, node.status));
      cursor += dateChipW(node.date) + 6;
    }
    if (node.team) {
      pushTeamPill(node.team, cursor, top + 3);
      cursor += teamPillW(node.team) + 6;
    }
    const frameRollup = rollups.get(node.id);
    if (frameRollup) pushRollup(node.id, frameRollup, cursor, top + 3);
    pushRuleMarks(frameRule, box, skin.groupRadius, "right", frameDim);
    pushMapMark(node, box);
    stamp(nodeStart, `node:${node.id}`, dayOf(nodeDates.get(node.id)));
  }

  // For the viewer, the lines that are the picture's structure and stay
  // drawn whatever the page's setting: one touching a group, or joining two
  // boxes outside every group. "Inside" is as drawn — within an open frame's
  // box — because a drill-down level's children sit in its boundary frame
  // without being its children in the document.
  const isGroup = (p: Placed) => !!kindDef(registry, p.node.kind).container;
  const frames = opts.viewerHooks ? placed.filter((p) => isGroup(p) && !p.chip).map((p) => p.box) : [];
  const framed = ({ box }: Placed) =>
    frames.some((f) => f !== box && f.x <= box.x && f.y <= box.y && f.x + f.width >= box.x + box.width && f.y + f.height >= box.y + box.height);
  const keepsLine = (s: Placed, t: Placed) => isGroup(s) || isGroup(t) || (!framed(s) && !framed(t));
  for (const [edgeIndex, edge] of edges.entries()) {
    const edgeStart = cmds.length;
    const s = byId.get(edge.source);
    const t = byId.get(edge.target);
    const geo = routes[edgeIndex];
    if (!s || !t || !geo) continue;
    // A style rule's stroke wins over the line's own, as on the canvas.
    const edgeRule = ruled.edges.get(edge.id);
    const color = edgeRule?.color ?? (edge as ViewEdge).branch ?? edgeHex[edge.color] ?? edgeHex.slate;
    const edgeW = edgeRule?.width ?? skin.edgeWidth;
    const edgeAlpha = edgeRule?.opacity !== undefined ? { strokeAlpha: edgeRule.opacity } : {};
    const headAlpha = edgeRule?.opacity !== undefined ? { fillAlpha: edgeRule.opacity } : {};
    // A line whose dashes flow on the canvas is a dashed line in a picture.
    const ownDash = edgeRule?.style
      ? EDGE_DASH[edgeRule.style]
      : edgeRule?.animated && edge.style === "solid"
        ? EDGE_DASH.dashed
        : EDGE_DASH[edge.style];
    // What each end draws, by the canvas's own rules (`lineEndMarks`): a head,
    // or the crow's foot of a stated cardinality instead, behind a badge.
    const marks = lineEndMarks(edge, template.settings?.notation);
    const at = { start: glyphPlace(geo, "start", marks.start), end: glyphPlace(geo, "end", marks.end) };
    // The stroke stops where an end glyph takes over, as on the canvas.
    const { path: stroked, dash: edgeDash } = dashedStroke(geo, endInset(geo, "start", marks.start), endInset(geo, "end", marks.end), ownDash);
    cmds.push({ op: "path", d: stroked, stroke: color, strokeWidth: edgeW, dash: edgeDash, ...edgeAlpha, ...(skin.marketing ? { round: true } : {}) });
    for (const which of ["end", "start"] as const) {
      const { head } = marks[which];
      if (!head) continue;
      const glyph = edgeHeadPath(head, at[which].point, at[which].angle);
      cmds.push(
        glyph.filled
          ? { op: "path", d: glyph.d, fill: color, ...headAlpha }
          : { op: "path", d: glyph.d, stroke: color, strokeWidth: skin.edgeWidth, round: true, ...edgeAlpha },
      );
    }
    for (const which of ["end", "start"] as const) {
      const { marker } = marks[which];
      if (!marker) continue;
      cmds.push({ op: "path", d: crowsFootPath(marker, at[which].point, at[which].angle), stroke: color, strokeWidth: skin.edgeWidth, round: true, ...edgeAlpha });
    }
    // The badges stand over the line, so nothing shows through them.
    for (const which of ["start", "end"] as const) {
      const { badge } = marks[which];
      if (badge) cmds.push(...badgeCmds(placeEndBadge(badge, geo, which), color, palette, edgeRule?.opacity));
    }

    // Everything from here down is TEXT the edge carries, and it all paints
    // in the final pass — above every card, as it does on the canvas (see
    // .as-edge__labellayer). The commands stay contiguous so the whole run
    // can be moved in one splice below.
    const labelStart = cmds.length;
    // Wrapped and placed as the canvas does it (see edgeLabelLayout).
    // What its neighbour says for it, it doesn't say itself.
    const said = (edge as ViewEdge).hush === "words" ? { label: "", tech: undefined, date: undefined } : edge;
    const menaces = threatsShown ? lineThreats(edge) : [];
    const when = lineNote({ ...said, threats: menaces }, exportDate);
    const menace = menaces.length ? threatMark({ threats: menaces }) : undefined;
    const words = edgeLabelLayout(
      geo,
      edge.labelT ?? 0.5,
      { label: said.label, tech: skin.edgeTech ? said.tech : undefined, date: when, seq: !!edge.seq },
      skin.labelSize,
      skin.labelFont,
      edge.labelAlign ? { which: edge.labelAlign, marks: marks[edge.labelAlign] } : undefined,
    );
    if (edge.seq) {
      const { cx, cy } = words.seq;
      cmds.push({ op: "circle", cx, cy, r: 8, fill: color, stroke: palette.bg, strokeWidth: 1.5 });
      cmds.push({ op: "text", x: cx, y: cy + 3.4, text: String(edge.seq), size: 9, font: "mono", weight: 700, color: palette.accentInk, anchor: "middle" });
    }
    words.lines.forEach((line, i) => {
      cmds.push({
        op: "text",
        x: words.x,
        y: words.baselines[i],
        text: line,
        size: skin.labelSize,
        font: skin.labelFont,
        ...(skin.marketing ? { weight: 500 } : {}),
        color: skin.labelColor,
        anchor: words.anchor,
        halo: { color: palette.bg, width: 4 },
      });
    });
    // The technology sub-label is what marketing tucks away — the reader of a
    // slide does not need "[AMQP]" under "enqueue".
    if (said.tech && skin.edgeTech) {
      cmds.push({
        op: "text",
        x: words.subX,
        y: words.techY,
        text: `[${said.tech}]`,
        size: 9,
        font: "mono",
        color: palette.textDim,
        alpha: 0.8,
        anchor: words.anchor,
        halo: { color: palette.bg, width: 3 },
      });
    }
    // Cardinality, a fixed distance in from each box — near the end it
    // describes rather than wherever the middle label sits.
    for (const which of ["start", "end"] as const) {
      const { text } = marks[which];
      const at = endTextPlace(geo, which, marks[which]);
      if (!text || !at) continue;
      cmds.push({
        op: "text",
        x: at.x,
        y: at.baseline,
        text,
        size: END_TEXT_FONT,
        font: skin.chipFont,
        weight: 600,
        color: palette.text,
        anchor: "middle",
        halo: { color: palette.bg, width: 3.5 },
      });
    }
    if (when) {
      cmds.push({
        op: "text",
        x: words.subX,
        y: words.dateY,
        text: when,
        size: 9,
        font: skin.chipFont,
        ...(menace ? { weight: 600, color: mix(menace.color, palette.text, 0.62) } : { color: palette.textDim, alpha: 0.7 }),
        anchor: words.anchor,
        halo: { color: palette.bg, width: 3 },
      });
    }
    stamp(
      edgeStart,
      `edge:${edge.id}`,
      dayOf(laterDate(edge.date, laterDate(nodeDates.get(edge.source), nodeDates.get(edge.target)))),
      // The boxes it is DRAWN between — after any re-route onto a chip —
      // which are the boxes the reader hovers to see it.
      opts.viewerHooks
        ? { "data-from": edge.source, "data-to": edge.target, ...((edge as ViewEdge).hush === "line" ? { "data-hush": "" } : keepsLine(s, t) ? { "data-keep": "" } : {}) }
        : undefined,
    );
    // Text first — it is the tail of this edge's commands, so lifting it out
    // leaves the line and its glyphs as the tail for the band splice below.
    labelCmds.push(...cmds.splice(labelStart));
    // The higher end wins: a line into a stacked node has to clear the card
    // that node sits on, or the node is visible and its wiring is not.
    defer(Math.max(bandOf(edge.source), bandOf(edge.target)), edgeStart);
  }

  // Leaves, annotations, and collapsed-container chips — everything edges
  // must pass under.
  for (const { node, box, chip } of placed) {
    const def = kindDef(registry, node.kind);
    const brief = briefOf(node);
    if (def.container && !chip && !brief) continue;
    const leafStart = cmds.length;
    const accent = accentOf(node, def.accent);
    // What the document's style rules say about this node (see style-rules.ts).
    const rule = ruleOf(node.id);
    if (brief) {
      // An icon and a name, as `BriefNode` draws it on the canvas.
      const ink = rule?.accent ?? accent;
      const parts = briefParts(node.label, brief, box);
      const art = (rule?.icon ? iconArt(registry, rule.icon) : undefined) ?? iconArt(registry, node.icon) ?? iconArt(registry, def.icon);
      // Its box, unpainted: what an interactive page rings, and what takes the pointer.
      cmds.push({ op: "path", d: roundedRectPath(box.x, box.y, box.width, box.height, 8), fill: "transparent" });
      cmds.push({ op: "path", d: roundedRectPath(parts.icon.x, parts.icon.y, BRIEF_ICON, BRIEF_ICON, 7), fill: mix(ink, palette.surface, 0.14) });
      const size = 15;
      const [tx, ty] = [parts.icon.x + (BRIEF_ICON - size) / 2, parts.icon.y + (BRIEF_ICON - size) / 2];
      if (art?.image) cmds.push({ op: "image", href: art.image, x: tx, y: ty, w: size, h: size });
      for (const d of art?.paths ?? []) cmds.push({ op: "path", d, stroke: skin.iconInk(ink), strokeWidth: 1.8, round: true, transform: { tx, ty, scale: size / 24 } });
      if (!art) cmds.push({ op: "circle", cx: parts.icon.x + BRIEF_ICON / 2, cy: parts.icon.y + BRIEF_ICON / 2, r: 3.5, fill: skin.iconInk(ink) });
      const aligned = { x: parts.x, font: "sans" as const, ...(parts.anchor === "start" ? {} : { anchor: parts.anchor }) };
      for (const { text, y } of parts.lines) cmds.push({ op: "text", ...aligned, y, text, size: BRIEF_NAME_SIZE, weight: 600, color: rule?.text ?? palette.text });
      if (parts.note) cmds.push({ op: "text", ...aligned, y: parts.note.y, text: parts.note.text, size: BRIEF_NOTE_SIZE, color: palette.textDim });
      const rest = (node as ViewNode).more;
      if (rest) for (const cmd of cmds.slice(leafStart)) cmd.tag = { id: `node:${node.id}`, title: rest.names.join(", ") };
      endLeaf(leafStart, node);
      continue;
    }
    // A background of its own writes its words in an ink that reads on it
    // (`fillInk`) — unless a rule's wash is drawn over it, or it is a
    // collapsed group's chip, which keeps the card paint; a glyph's name
    // hangs outside it, on the page.
    const ownInk =
      node.fillColor && !rule?.fill && !def.container && !def.point && !isGlyphShape(def.shape)
        ? fillInk(node.fillColor, node.opacity ?? 1, palette.surface)
        : null;
    const ink = ownInk ?? { text: palette.text, textDim: palette.textDim, textFaint: palette.textFaint };
    // The accent as words on that background: pulled halfway to its ink.
    const accentInk = ownInk ? mix(accent, ownInk.text, 0.45) : accent;

    // A dangling-arrow endpoint: just the dot the canvas shows (.as-point__dot
    // — 7px, dim, on a bg ring), never a card. Its box still routed the edge.
    if (def.point) {
      if (pointIsMarked(node.id, edges)) {
        endLeaf(leafStart, node);
        continue;
      }
      cmds.push({
        op: "circle",
        cx: box.x + box.width / 2,
        cy: box.y + box.height / 2,
        r: 3.5,
        fill: palette.textDim,
        stroke: palette.bg,
        strokeWidth: 1,
      });
      endLeaf(leafStart, node);
      continue;
    }

    if (def.container) {
      // A collapsed group is a mini-card, so it takes the card's paints
      // (`.as-root--marketing .as-group-chip` shares them on the canvas too).
      const chipPaint = skin.card(accent, box);
      const d = roundedRectPath(box.x, box.y, box.width, box.height, skin.marketing ? skin.radius : 9);
      cmds.push({ op: "path", d, fill: palette.surface, ...(chipPaint.shadow ? { shadow: chipPaint.shadow } : {}) });
      const chipDim = rule?.opacity ?? 1;
      cmds.push({
        op: "path",
        d,
        ...(rule?.fill
          ? { fill: rule.fill, fillAlpha: (rule.fillOpacity ?? DEFAULT_RULE_FILL_OPACITY) * chipDim }
          : cardFill(chipPaint, accent, 0.1, chipDim)),
        ...(rule?.borderStyle === "none"
          ? {}
          : {
              stroke: rule?.border ?? chipPaint.stroke,
              strokeAlpha: (rule?.border ? 1 : skin.marketing ? 1 : 0.45) * chipDim,
              strokeWidth: rule?.borderWidth ?? 1,
              ...(ruleDashOf(rule) ? { dash: ruleDashOf(rule)! } : {}),
            }),
      });
      // The chip's `⊞ N` follows its name, so the name gives up the room.
      const chipDrill = drillCountOf(node.id);
      const chipDrillW = chipDrill ? drillBadgeW(chipDrill, skin.chipFont) : 0;
      const chipLabel = ellipsise(`▸ ${node.label}`, skin.marketing ? 13 : 11, skin.chipFont, box.width - 18 - (chipDrill ? chipDrillW + 5 : 0));
      cmds.push({
        op: "text",
        x: box.x + 10,
        y: box.y + box.height / 2 + 4,
        text: chipLabel,
        size: skin.marketing ? 13 : 11,
        font: skin.chipFont,
        weight: 600,
        color: rule?.text ?? palette.text,
        ...(chipDim < 1 ? { alpha: chipDim } : {}),
      });
      if (chipDrill) {
        const after = box.x + 10 + approxTextWidth(chipLabel, skin.marketing ? 13 : 11, skin.chipFont) + 5;
        pushDrillBadge(chipDrill, after, box.y + box.height / 2 + 3.5, skin.chipFont);
      }
      if (node.date) pushDateChip(node.date, box.x + box.width - dateChipW(node.date) - 8, box.y + (box.height - 15) / 2, isOverdue(node.date, node.status));
      if (node.team) {
        const shift = node.date ? dateChipW(node.date) + 6 : 0;
        pushTeamPill(node.team, box.x + box.width - teamPillW(node.team) - 8 - shift, box.y + (box.height - 16) / 2);
      }
      const chipRollup = rollups.get(node.id);
      if (chipRollup) {
        const shift = (node.date ? dateChipW(node.date) + 6 : 0) + (node.team ? teamPillW(node.team) + 6 : 0);
        pushRollup(node.id, chipRollup, box.x + box.width - rollupW(chipRollup) - 8 - shift, box.y + (box.height - 16) / 2);
      }
      pushRuleMarks(rule, box, skin.marketing ? skin.radius : 9, "right", chipDim);
      endLeaf(leafStart, node);
      continue;
    }

    if (def.annotation) {
      const size = node.fontSize || 13;
      // Notes are boxed unless they opt out — matching `.as-annotation--boxed`.
      const boxed = !node.plain;
      const pad = boxed ? 9 : 4;
      const noteD = roundedRectPath(box.x, box.y, box.width, box.height, skin.radius);
      const noteShadow = skin.marketing ? { shadow: { color: palette.text, alpha: 0.14, blur: 14, dy: 6 } } : {};
      if (node.fillColor) {
        // A background, boxed or plain: the colour at its opacity over the
        // surface, as the canvas mixes it (`.as-annotation--filled`), and
        // the box's outline on top when it has one.
        cmds.push({ op: "path", d: noteD, fill: palette.surface, ...(boxed ? noteShadow : {}) });
        cmds.push({ op: "path", d: noteD, fill: node.fillColor, fillAlpha: node.opacity ?? 1 });
        if (boxed) cmds.push({ op: "path", d: noteD, stroke: palette.border, strokeWidth: 1 });
      } else if (boxed) {
        cmds.push({
          op: "path",
          d: noteD,
          fill: palette.surface,
          fillAlpha: skin.marketing ? 0.85 : 0.78,
          stroke: palette.border,
          strokeWidth: 1,
          ...noteShadow,
        });
      }
      // `.as-annotation` inherits the editor root's 1.4 line-height and does
      // not clip (`overflow: visible`), so a note typed as four lines shows
      // four lines on screen however tall its box is. The export says the
      // same: no line cap, or `wrapText`'s hard newline breaks — the very
      // thing that makes a note read as the user typed it — would be silently
      // reflowed away by a height the canvas never enforced.
      const lineH = Math.round(size * ANNOTATION_LINE_HEIGHT);
      const lines = wrapText(node.label, size, "sans", box.width - pad * 2, Number.MAX_SAFE_INTEGER);
      const top = box.y + (boxed ? 6 : 0);
      lines.forEach((line, i) =>
        cmds.push({ op: "text", x: box.x + pad, y: top + size + i * lineH, text: line, size, font: "sans", color: ink.text }),
      );
      // The note's description, as a dim sub-line under its sentence —
      // .as-annotation__desc on the canvas, 0.85em of the note's own size at
      // its own tighter 1.3 line-height. Uncapped for the same reason as the
      // sentence: the canvas shows every line of it.
      const descSize = Math.max(9, Math.round(size * 0.85));
      const descLineH = Math.round(descSize * ANNOTATION_DESC_LINE_HEIGHT);
      const descLines = node.description
        ? wrapText(node.description, descSize, "sans", box.width - pad * 2, Number.MAX_SAFE_INTEGER)
        : [];
      const descTop = top + lines.length * lineH + 3;
      descLines.forEach((line, i) =>
        cmds.push({
          op: "text",
          x: box.x + pad,
          y: descTop + descSize + i * descLineH,
          text: line,
          size: descSize,
          font: "sans",
          color: ink.textDim,
        }),
      );
      if (node.date) {
        // Under the last line of the note, and NOT clamped to the outline:
        // `.as-annotation` lets its content overflow (the chip lands past the
        // bottom edge on screen too), and clamping while the sentence runs on
        // would drop the chip into the middle of the words.
        pushDateChip(
          node.date,
          box.x + pad,
          (descLines.length ? descTop + descLines.length * descLineH : top + lines.length * lineH) + 2,
        );
      }
      endLeaf(leafStart, node);
      continue;
    }

    // Lifecycle status: outline style for not-built-yet, dimming for on-the-
    // way-out — the same conventions the editor's CSS applies. `stubbed` gets
    // the heavy construction dash; `dark` gets a hazard-tape ring on top.
    const status = saidStatus(node.status);
    const statusDash = statusDashOf(status);
    // A post nobody is in yet says so by its name; its dashes are enough beside it.
    const vacancy = node.kind === PERSON_KIND && status === "planned";
    // A finished task recedes like the canvas's `.as-node--done`.
    const isTask = node.kind === TASK_KIND;
    const done = isTask && !!node.done;
    const waitingOn = isTask && !done ? blocked.get(node.id) : undefined;
    // An interactive export (`taskHits`) changes done-ness in the page, so it
    // draws the body as an open task and leaves the fade, the strike and the
    // check's three faces to parts the page shows and hides.
    const interactive = !!opts.taskHits && isTask;
    const isMilestone = node.kind === MILESTONE_KIND;
    const isWork = isTask || isMilestone;
    // Work an interactive page can change: a task's check, and everything a
    // check moves — another task's check going blocked or open, a stage, a
    // milestone's Reached, a date gone late.
    const live = !!opts.taskHits && isWork;
    const reached = isMilestone && !!workDoneMap.get(node.id);
    const dim = statusDimOf(status) * (done && !interactive ? 0.55 : 1) * (rule?.opacity ?? 1);
    /** Parts an interactive page shows by state — pushed at the end of the leaf. */
    const liveParts: Array<{ name: string; on: boolean; draw: () => void }> = [];

    const sil = silhouettePath(def.shape ?? "card", box.x + 0.75, box.y + 0.75, box.width - 1.5, box.height - 1.5, {
      radius: skin.radius,
    });
    const glyph = isGlyphShape(def.shape);
    // An icon on its own has no outline to paint: the icon is the whole mark.
    // Nor has a topic out along a mind map's branch, or a cause on a bone: it is its words.
    const topic = (node as ViewNode).topic;
    const bare = !!sil.bare || (!!topic && wordsOnly(node, topic) && !rule?.fill && !rule?.border);
    const paint = skin.card(accent, box, !!node.fields?.length);
    // Its box is still there, unpainted: what an interactive page rings when
    // the node is found or lit, and what takes the pointer between its strokes.
    // A remark's bracket is an outline with no box, and its box is unpainted too.
    if (bare || sil.open) cmds.push({ op: "path", d: sil.body, fill: "transparent" });
    if (sil.open) cmds.push({ op: "path", d: sil.open, stroke: accent, strokeAlpha: 0.7 * dim, strokeWidth: 1.5 });
    // An event that lets what it is on carry on has its rings dashed.
    const carriesOn = glyph && isNonInterrupting(node) ? [4, 3] : undefined;
    // Base coat first, so a gradient with light stops still sits on the
    // surface rather than on the page. The shadow rides the base coat: it is
    // the SHAPE's shadow, and stacking it under both layers would double it.
    if (!bare && !sil.open) cmds.push({
      op: "path",
      d: sil.body,
      fill: palette.surface,
      ...(paint.shadow && dim >= 1 ? { shadow: paint.shadow } : {}),
    });
    if (!bare && !sil.open) cmds.push({
      op: "path",
      d: sil.body,
      // Technical washes the surface with 6% of the accent; marketing lays a
      // full gradient — or its flat coat — over it (`.as-root--marketing
      // .as-node`). A glyph is a mark rather than a card: a firmer wash and
      // outline in either mode, and an end's ring at its own heavy weight.
      // A rule's wash, outline and dash win over the card's own — and over
      // the stage's dash — as `.as-node--rule-*` does on the canvas.
      ...(rule?.fill
        ? { fill: rule.fill, fillAlpha: (rule.fillOpacity ?? DEFAULT_RULE_FILL_OPACITY) * dim }
        : node.fillColor
          ? { fill: node.fillColor, fillAlpha: (node.opacity ?? 1) * dim }
          : glyph
            ? { fill: accent, fillAlpha: 0.14 * dim }
            : cardFill(paint, accent, 0.06, dim)),
      ...(rule?.borderStyle === "none"
        ? {}
        : {
            stroke: rule?.border ?? (sil.weight ? skin.iconInk(accent) : glyph ? accent : paint.stroke),
            strokeAlpha:
              (rule?.border ? 1 : rule?.borderStyle || rule?.borderWidth ? 0.75 : sil.weight ? 1 : glyph ? 0.7 : skin.marketing ? 1 : 0.4) * dim,
            strokeWidth: rule?.borderWidth ?? sil.weight ?? (glyph ? 1.5 : paint.strokeWidth),
            ...(ruleDashOf(rule) !== undefined
              ? ruleDashOf(rule)
                ? { dash: ruleDashOf(rule)! }
                : {}
              : statusDash || carriesOn
                ? { dash: statusDash ?? carriesOn }
                : {}),
          }),
    });
    if (sil.detail) cmds.push({ op: "path", d: sil.detail, stroke: accent, strokeAlpha: (glyph ? 0.7 : 0.35) * dim, strokeWidth: 1.2, ...(carriesOn ? { dash: carriesOn } : {}) });
    // The marks along a step's foot: again, several, more inside.
    if (!glyph) {
      for (const m of markerPaths(node, { x: box.x, y: box.y, w: box.width, h: box.height })) {
        cmds.push(
          m.fill
            ? { op: "path", d: m.d, fill: skin.iconInk(accent), fillAlpha: dim }
            : { op: "path", d: m.d, stroke: skin.iconInk(accent), strokeAlpha: dim, strokeWidth: 1.4, round: true },
        );
      }
    }
    // A shape's own mark, in its ink at full strength: a gateway's cross,
    // plus or ring, the dot of an end (`.as-node__silhouette-mark`).
    // The dot gives way to an icon that says how it ends (a message, an error).
    const ownIcon = glyph ? ((rule?.icon ? iconArt(registry, rule.icon) : undefined) ?? iconArt(registry, node.icon)) : undefined;
    if (sil.mark && !(ownIcon && sil.mark.fill)) {
      cmds.push(
        sil.mark.fill
          ? { op: "path", d: sil.mark.d, fill: skin.iconInk(accent), fillAlpha: dim }
          : { op: "path", d: sil.mark.d, stroke: skin.iconInk(accent), strokeAlpha: dim, strokeWidth: sil.mark.width, round: true },
      );
    }
    if (glyph) {
      // A glyph is its mark and nothing else of a card: an icon in the middle
      // of an event, and the name under the box, centred on it and wrapped as
      // the canvas wraps it (`.as-node__caption`, measured by `captionLines`).
      // On its own (`bare`) the icon is as large as the box, in the kind's
      // colour at full strength, and never missing: a node with no icon of
      // its own wears its kind's (`ShapeNode` on the canvas does the same).
      const glyphIcon = ownIcon ?? (bare ? iconArt(registry, def.icon) : undefined);
      if (glyphIcon) {
        const size = Math.round(Math.min(box.width, box.height) * (bare ? ICON_SHAPE_FILL : 0.5));
        const tx = box.x + (box.width - size) / 2;
        const ty = box.y + (box.height - size) / 2;
        if (glyphIcon.image) {
          cmds.push({ op: "image", href: glyphIcon.image, x: tx, y: ty, w: size, h: size, ...(dim < 1 ? { alpha: dim } : {}) });
        }
        for (const d of glyphIcon.paths ?? []) {
          cmds.push({
            op: "path",
            d,
            // One that sends is filled in, its lines cut out of it (`solidIcon`).
            ...(def.solidIcon
              ? { fill: skin.iconInk(accent), fillAlpha: dim, stroke: palette.surface }
              : { stroke: bare ? accent : skin.iconInk(accent) }),
            strokeAlpha: dim,
            strokeWidth: def.solidIcon ? 1.4 : bare ? 1.5 : 1.8,
            round: true,
            transform: { tx, ty, scale: size / 24 },
          });
        }
      }
      const captionSide = nameSides.get(node.id) ?? "bottom";
      const named = captionLines(node.label);
      const besideTop = box.y + box.height / 2 - (named.length * CAPTION_PITCH) / 2;
      const shift = captionShift(node, captionSide);
      named.forEach((line, i) =>
        cmds.push({
          op: "text",
          x:
            shift.dx +
            (captionSide === "right"
              ? box.x + box.width + CAPTION_SIDE_GAP
              : captionSide === "left"
                ? box.x - CAPTION_SIDE_GAP
                : box.x + box.width / 2),
          y:
            shift.dy +
            (captionSide === "bottom"
              ? box.y + box.height + CAPTION_GAP + (i + 1) * CAPTION_PITCH - 4
              : captionSide === "top"
                ? box.y - CAPTION_GAP - (named.length - 1 - i) * CAPTION_PITCH - 4
                : besideTop + (i + 1) * CAPTION_PITCH - 4),
          text: line,
          size: CAPTION_FONT,
          font: "sans",
          weight: 500,
          color: palette.text,
          alpha: dim,
          anchor: captionSide === "right" ? "start" : captionSide === "left" ? "end" : "middle",
          // A line that leaves by the foot of the mark runs behind its name.
          halo: { color: palette.bg, width: 3 },
        }),
      );
      pushRuleMarks(rule, box, Math.min(box.width, box.height) / 2, "left", dim);
      endLeaf(leafStart, node);
      continue;
    }
    if (status === "dark") {
      // Black/white hazard tape: a black underlay with white dashes over it,
      // matching the editor's two-layer border. Undimmed on purpose — the
      // warning IS the point, whatever the body fades to.
      cmds.push({ op: "path", d: sil.body, stroke: "#020617", strokeWidth: 2.5 });
      cmds.push({ op: "path", d: sil.body, stroke: "#f8fafc", strokeWidth: 1.8, dash: [6, 6] });
    }

    const rows = node.fields ?? [];
    // A wrapped card reads like a document (`.as-node__below`): its
    // description runs the card's full width under the icon and title, in the
    // technical type it was measured in (`wrappedNodeHeight`) — in either mode.
    const textBelow = !!node.wrap && !rows.length;
    // In a shape, wrapped text keeps to the room it was measured in — for a
    // diamond, a centred column fitted inside the outline — exactly as the
    // canvas pads it (`wrappedTextBox`).
    const room = textBelow
      ? wrappedTextBox(node, box.width, box.height, !!node.icon && node.icon !== "none", def.shape ?? "card")
      : { top: sil.contentTop, bottom: sil.contentBottom + markerRoom(node), inline: sil.contentInlinePad, centred: false };
    const cTop = room.top;
    const cBottom = room.bottom;
    const icon = (rule?.icon ? iconArt(registry, rule.icon) : undefined) ?? iconArt(registry, node.icon);
    // The card's own padding and the flex gap either side of the icon chip —
    // `.as-node` is 6px/12px with a 10px gap, and marketing widens both.
    // A wrapped card's box was measured with the technical ones, chip included,
    // and marketing keeps to them there (`.as-root--marketing .as-node--wrap`).
    const roomy = skin.marketing && !textBelow;
    const chipInset = roomy ? 14 : 12;
    const chipGap = roomy ? 12 : 10;
    const iconBox = textBelow ? Math.min(skin.iconBox, 28) : skin.iconBox;
    const textX = box.x + room.inline + (icon ? chipInset + iconBox + chipGap : topic ? 12 : 14);
    // The shape's inset comes off the right as well as the left, as the
    // canvas's `paddingInline` does — or text runs into a diamond's corner.
    const textW = box.width - (textX - box.x) - (topic ? 12 : 10) - room.inline;
    const number = (node as ViewNode).number ?? numbers.get(node.id);
    const kindText = `${number ? `${number} ` : ""}${def.label.toUpperCase()}`;
    // After the kind: the lifecycle status, then a task's estimate.
    const pointsText = isTask && node.storyPoints !== undefined ? formatPoints(node.storyPoints).toUpperCase() : "";
    const kindEyebrow = skin.kindEyebrow && !def.quiet;
    const eyebrowTail = [number && !kindEyebrow ? number : "", status && !vacancy ? status.toUpperCase() : "", pointsText].filter(Boolean).join(" · ");

    // Text layout — mirrors the CSS classes ShapeNode applies, so an export
    // reproduces what the user arranged rather than a second interpretation.
    // `anchorX` is where a run of text is placed FROM; the anchor tells the
    // backend which end of the run that x refers to.
    // A node's own `fontSize` wins — that number is the author's, not the
    // mode's — but `validateTemplate` stamps every node with the DEFAULT size,
    // so "the author set one" means "set one that isn't the default". That is
    // the same test the canvas applies before it declares `--as-node-font`;
    // without it the marketing step never fired on any real document.
    //
    // `wrap` keeps the technical size in both modes for the reason the
    // stylesheet does (`.as-node--wrap .as-node__title`): the box's height was
    // MEASURED at 13px and holds exactly those lines.
    const authorSize = node.fontSize && node.fontSize !== DEFAULT_FONT_SIZE ? node.fontSize : undefined;
    // A process's kinds keep it too (`.as-node--flowtext`): their boxes are
    // sized to their words at that size, and a chart of them is one text.
    const fontSize =
      authorSize ?? (skin.marketing && !textBelow && !isProcessKind(node.kind as string) ? skin.titleSize : DEFAULT_FONT_SIZE);
    // Marketing tucks the kind away — the icon has already said it — and keeps
    // the row only for a lifecycle status, which the icon has not, or a pill.
    // A live milestone keeps its row even before it is reached: the page can
    // reach it at any moment, and its pill needs the row. (The canvas collapses
    // an empty row in marketing — a small, deliberate difference, so reaching
    // it in the page never lands the pill on the title.)
    const hasPills = isTask
      ? !!node.priority || !!node.stage || node.progress !== undefined || !!taskStatePill(node, template.settings?.taskStates)
      : reached;
    // The row's last item on the canvas is the `⊞ N` of a card with things
    // inside — which keeps the row in marketing too.
    const drillCount = drillCountOf(node.id);
    const eyebrow = kindEyebrow || !!eyebrowTail || hasPills || (live && isMilestone) || drillCount > 0;
    const align = node.textAlign ?? defaultTextAlign(node.kind);
    const anchor = align === "center" ? "middle" : align === "right" ? "end" : "start";
    const anchorX = align === "center" ? textX + textW / 2 : align === "right" ? textX + textW : textX;
    const aligned = anchor === "start" ? {} : ({ anchor } as const);

    // A wrapped title takes as many lines as it needs; validateTemplate has
    // already grown the box to hold them, using this same measurement. Over
    // rows it is one line: they stand where the lines to them expect them.
    const titleLines = textBelow
      ? wrapText(node.label, fontSize, "sans", textW, Number.MAX_SAFE_INTEGER, true)
      : [ellipsise(node.label, fontSize, "sans", textW)];
    const lineH = Math.round(fontSize * 1.35);
    // What the extra lines push down: description, strike-through, everything
    // after the title.
    const titleOverflow = Math.max(0, titleLines.length - 1) * lineH;

    const descSize = textBelow ? DESC_FONT_SIZE : skin.descSize;
    const descLineH = textBelow ? DESC_LINE_H : skin.descLineH;
    const descX = textBelow ? box.x + room.inline + 14 : textX;
    const descW = textBelow ? wrappedDescWidth(box.width) - 2 * room.inline : textW;
    const descAnchorX = align === "center" ? descX + descW / 2 : align === "right" ? descX + descW : descX;
    // A node with rows holds its description to ONE line: the rows below are
    // placed by a shared formula, and a second line would shift every one of
    // them out from under its edge anchor.
    //
    // A wrapped one shows every line: validateTemplate grew the box to hold
    // them. The cap is for a box that never went through it — the lines that
    // fit above the bottom edge, or a long one prints straight through the
    // silhouette.
    const descRoom = Math.max(
      1,
      Math.floor((box.height - cTop - cBottom - 49 - titleOverflow) / descLineH) + 1,
    );
    // A requirement's text stands under its rows, whole, across the card.
    const textUnder = rows.length && node.description && !descriptionOverRows(node) ? box.y + fieldsBoxHeight(rows.length) : undefined;
    const descLines = !node.description
      ? []
      : textUnder !== undefined
        ? wrapText(node.description, DESC_FONT_SIZE, "sans", nodeTextWidth(box.width, !!icon), Math.max(1, Math.floor((box.y + box.height - textUnder) / DESC_LINE_H)), true)
        : wrapText(node.description, descSize, "sans", descW, rows.length ? 1 : textBelow ? descRoom : 2, textBelow);

    // Vertical placement moves the whole text block inside the box.
    //
    // The offsets below (16 for the eyebrow, 31 for the title, 45+ for the
    // description) are measured from the TOP of the content area — `blockH`
    // is exactly where that block ends — so `top` is the un-shifted layout
    // and the other two push down into the slack beneath it. The canvas says
    // the same thing with one flex line: `.as-node` centres its children,
    // `--valign-top`/`--valign-bottom` swap that for flex-start/flex-end.
    //
    // Record nodes are excluded: their rows sit at offsets a field-anchored
    // edge also computes, so shifting them would leave every foreign-key line
    // pointing between columns. (The canvas agrees — .as-node--record pins to
    // the top.)
    // Baselines inside the content box. Technical's are the 16/31/45 this
    // emitter has always used; a marketing card with its eyebrow gone has to
    // close that row up, or the title floats where the eyebrow used to be —
    // the canvas closes it by having one fewer flex child.
    // A wrapped card with no eyebrow is headed by its chip, the title centred
    // beside it, and the description starts below whichever is the taller.
    const titleH = titleLines.length * lineH;
    const headH = textBelow && icon && !eyebrow ? Math.max(iconBox, titleH) : 0;
    const TITLE_DY = headH ? Math.round(6 + (headH - titleH) / 2 + fontSize) : eyebrow ? 31 : Math.round(fontSize * 1.2) + 2;
    // A metric's value, in large type under its name (`.as-node__metric`).
    const metric = node.kind === "metric" ? (metricText(node.data) ?? { value: "—" }) : null;
    const METRIC_H = metric ? 26 : 0;
    const DESC_DY = (headH ? 16 + headH - titleOverflow : TITLE_DY + 14) + METRIC_H;
    // A wrapped diamond centres its date with the rest of the block, as the
    // canvas stacks it: 3px above a 17px chip.
    // A topic with nothing under its name has the name itself in its middle.
    const blockH = topic && !descLines.length && !node.date && !metric
      ? 2 * (TITLE_DY - 0.35 * fontSize) + titleOverflow
      : DESC_DY + titleOverflow + descLines.length * descLineH + (room.centred && node.date ? 20 : 0);
    const slack = Math.max(0, box.height - cTop - cBottom - blockH);
    // Wrapped text reads from the top, as a document does — except in a
    // diamond, which only has room for it in the middle.
    const stepCentred = !!node.wrap && (STEP_KINDS.includes(node.kind as string) || def.quiet || node.kind === "io" || def.shape === "bracket") && !node.description && !node.date;
    const vShift = room.centred || stepCentred || (topic && !rows.length)
      ? slack / 2
      : rows.length || textBelow
        ? 0
        : node.textVAlign === "top"
          ? 0
          : node.textVAlign === "bottom"
            ? slack
            : slack / 2;
    const ty = (offset: number) => box.y + cTop + offset + vShift;

    const contentMidY = box.y + cTop + (box.height - cTop - cBottom) / 2;
    // Icon and text share one flex line on the canvas, so the icon follows
    // the node's vertical alignment too — centred by default, pinned to the
    // padding edge when the text is (records included, which pin to the top).
    // Half the chip plus the card's top padding: where a pinned chip centres,
    // which moves with the chip's own size.
    const iconInset = 6 + iconBox / 2;
    const iconMidY = textBelow
      ? // A wrapped card's chip heads the card beside its title, and the
        // description runs on underneath (`.as-node__below`): centred on that
        // header line, at the top of the card, whatever the alignment says.
        ty(headH ? 6 + headH / 2 : (7 + DESC_DY - 8.5 + titleOverflow) / 2)
      : node.fields?.length || node.textVAlign === "top"
        ? box.y + cTop + iconInset
        : node.textVAlign === "bottom"
          ? box.y + box.height - cBottom - iconInset
          : contentMidY;
    if (icon) {
      const chipX = box.x + room.inline + chipInset;
      const chipY = iconMidY - iconBox / 2;
      const glyph = iconBox * (17 / 28);
      cmds.push({
        op: "path",
        d: roundedRectPath(chipX, chipY, iconBox, iconBox, skin.iconRadius),
        ...skin.iconChip(accent, chipX, chipY, iconBox),
        ...(skin.marketing ? { strokeWidth: 1 } : {}),
      });
      if (icon.image) {
        cmds.push({ op: "image", href: icon.image, x: chipX + (iconBox - glyph) / 2, y: chipY + (iconBox - glyph) / 2, w: glyph, h: glyph });
      }
      for (const d of icon.paths ?? []) {
        cmds.push({
          op: "path",
          d,
          stroke: skin.iconInk(accent),
          strokeWidth: 1.8,
          round: true,
          transform: {
            tx: chipX + (iconBox - glyph) / 2,
            ty: chipY + (iconBox - glyph) / 2,
            scale: glyph / 24,
          },
        });
      }
    }

    // The kind half of the eyebrow, dropped in marketing; the status half is
    // never dropped, in either mode.
    const eyebrowKind = kindEyebrow ? kindText : "";
    const tail = eyebrowTail;
    const eyebrowSep = kindEyebrow ? (tail ? ` · ${tail}` : "") : tail;
    const eyebrowFont = skin.marketing ? "sans" : "mono";
    // After the run, the canvas's pills in its order: a milestone's Reached,
    // or a task's priority then its stage, each a faint tint of its own ink.
    // Reached flips in a live page, but a milestone has nothing after it to
    // move. Whether a task can move is its corner check's to say.
    const pillRun = eyebrowKind + eyebrowSep;
    const pillY = ty(16);
    // The run and the pill labels are bold capitals: a sans run of them is far
    // wider than the mean glyph approxTextWidth assumes (mono keeps its
    // advance at any weight).
    const capsW = (text: string) => (eyebrowFont === "sans" ? text.length * 9 * 0.72 : approxTextWidth(text, 9, "mono"));
    const pillRunW = pillRun ? capsW(pillRun) : 0;
    const pillW = (label: string) => capsW(label) + 10;
    const PRIORITY_INK: Record<string, string> = { p0: "#ef4444", p1: palette.overdue ?? "#f59e0b", p2: edgeHex.sky ?? "#38bdf8", p3: ink.textDim };
    const STAGE_TEXT: Record<string, string> = { "in-progress": "IN PROGRESS", "in-review": "IN REVIEW" };
    const STAGE_INK: Record<string, string> = { "in-progress": edgeHex.sky ?? "#38bdf8", "in-review": "#8b5cf6" };
    const fixedPills: Array<{ label: string; ink: string; part?: { name: string; on: boolean } }> = [];
    if (isTask && node.priority) fixedPills.push({ label: node.priority.toUpperCase(), ink: PRIORITY_INK[node.priority] ?? ink.textDim });
    // States of the task's own wear the canvas's pill: muted where a task
    // starts, a hue per state between, done's green at the end. A live page
    // flips the check itself, so it keeps only the pill a toggle can hide.
    const statePill = isTask ? taskStatePill(node, template.settings?.taskStates) : null;
    if (statePill && !interactive) {
      fixedPills.push({
        label: statePill.label.toUpperCase(),
        ink: statePill.position === "between" ? taskStateInk(statePill.index) : statePill.position === "last" ? TASK_DONE_INK : ink.textDim,
      });
    } else if (!statePill && isTask && node.stage && (!done || interactive)) {
      fixedPills.push({
        label: STAGE_TEXT[node.stage] ?? taskStateLabel(node.stage).toUpperCase(),
        ink: STAGE_INK[node.stage] ?? ink.textDim,
        ...(interactive ? { part: { name: "stage", on: !done } } : {}),
      });
    }
    // How far along an open task is, in words here and as a line along its foot.
    if (isTask && node.progress !== undefined && (!done || interactive)) {
      fixedPills.push({ label: `${node.progress}%`, ink: "#16a34a", ...(interactive ? { part: { name: "stage", on: !done } } : {}) });
    }
    const slot: Array<{ label: string; ink: string; name: string; on: boolean }> = [];
    if (isMilestone) slot.push({ label: "REACHED", ink: "#16a34a", name: "reached", on: reached });
    // A live page ticks tasks itself, so a task with states of its own
    // carries two pills in the one slot: the state it is in while open (the
    // first, when it is saved finished — where an untick puts it) and its
    // last state, shown once it is ticked.
    if (statePill && interactive) {
      const states = taskStatesOf(template, node);
      const open = statePill.position === "last" ? states[0]! : statePill.state;
      const openAt = states.indexOf(open);
      slot.push({ label: taskStateLabel(open).toUpperCase(), ink: openAt > 0 ? taskStateInk(openAt) : ink.textDim, name: "stage", on: !done });
      slot.push({ label: taskStateLabel(states[states.length - 1]!).toUpperCase(), ink: TASK_DONE_INK, name: "state-done", on: done });
    }
    // A fixed picture draws the slot only when it's on; a live page always.
    const slotShown = live ? slot : slot.filter((p) => p.on);
    const slotW = slotShown.reduce((w, p) => Math.max(w, pillW(p.label)), 0);
    const pillWidths = [...fixedPills.map((p) => pillW(p.label)), ...(slotShown.length ? [slotW] : [])];
    const pillsW = pillWidths.reduce((w, x) => w + x, 0) + 4 * Math.max(0, pillWidths.length - 1);
    // The row is one block, as the canvas's flex row is — the run, the pills,
    // then the `⊞ N` — placed whole by the node's alignment: a centred row
    // centres all of it, a right-aligned one ends with its last item.
    const drillW = drillCount ? drillBadgeW(drillCount, eyebrowFont) : 0;
    const rowW =
      pillRunW +
      (pillWidths.length ? (pillRun ? 6 : 0) + pillsW : 0) +
      (drillW ? (pillRun || pillWidths.length ? 5 : 0) + drillW : 0);
    const rowLeft = align === "center" ? anchorX - rowW / 2 : align === "right" ? anchorX - rowW : textX;
    // Alone on its row, the run keeps the exact anchor it has always had.
    const runPlace = !pillWidths.length && !drillW ? { x: anchorX, ...aligned } : { x: rowLeft };
    if (eyebrow && status === "deprecated") {
      // The status token gets the editor's salmon; the node's own dimming
      // still applies through the shared alpha, exactly as opacity does on
      // the canvas. Two halves, each from the row's left edge: anchored on
      // their own, a centred card's halves would land on top of each other.
      const sepX = eyebrowKind ? rowLeft + capsW(eyebrowKind) : rowLeft;
      if (eyebrowKind) {
        cmds.push({ op: "text", x: rowLeft, y: pillY, text: eyebrowKind, size: 9, font: eyebrowFont, color: accentInk, alpha: 0.8 * dim });
      }
      cmds.push({
        op: "text",
        ...(eyebrowKind ? { x: sepX } : runPlace),
        y: pillY,
        text: eyebrowSep,
        size: 9,
        font: eyebrowFont,
        weight: skin.marketing ? 600 : undefined,
        color: palette.warn ?? "#fa8072",
        alpha: 0.8 * dim,
      });
    } else if (eyebrow && pillRun) {
      cmds.push({ op: "text", ...runPlace, y: pillY, text: pillRun, size: 9, font: eyebrowFont, weight: skin.marketing ? 600 : undefined, color: accentInk, alpha: 0.8 * dim });
    }
    let pillX = rowLeft + (pillRun ? pillRunW + 6 : 0);
    const pillAt = (label: string, ink: string, x: number) => () => {
      cmds.push({ op: "path", d: roundedRectPath(x, pillY - 9, pillW(label), 12, 3), fill: ink, fillAlpha: 0.16 });
      cmds.push({ op: "text", x: x + 5, y: pillY, text: label, size: 9, font: eyebrowFont, weight: 700, color: ink });
    };
    const drawSlot = () => {
      for (const p of slotShown) {
        const draw = pillAt(p.label, p.ink, pillX);
        if (live) liveParts.push({ name: p.name, on: p.on, draw });
        else draw();
      }
      if (slotShown.length) pillX += slotW + 4;
    };
    drawSlot();
    for (const p of fixedPills) {
      const draw = pillAt(p.label, p.ink, pillX);
      if (p.part) liveParts.push({ ...p.part, draw });
      else draw();
      pillX += pillW(p.label) + 4;
    }
    if (drillCount) {
      // Alone on a marketing card's top row, under a badge on that corner, it takes the row's other end, as on the canvas.
      const clear = skin.marketing && !!rule?.badges.length && !pillRun && !pillWidths.length;
      const x = clear ? textX + textW - drillW : pillWidths.length ? pillX + 1 : rowLeft + (pillRun ? pillRunW + 5 : 0);
      pushDrillBadge(drillCount, x, pillY, eyebrowFont, dim);
    }
    titleLines.forEach((line, i) =>
      cmds.push({ op: "text", x: anchorX, y: ty(TITLE_DY + i * lineH), text: line, size: fontSize, font: "sans", weight: topic && topic.level > 1 ? 500 : 600, color: rule?.text ?? ink.text, ...aligned, ...(dim < 1 ? { alpha: dim } : {}) }),
    );
    if (topic?.folded) {
      // How many are folded away, on the side they would stand on.
      const said = String(topic.folded);
      const chipW = Math.max(FOLD_CHIP.h, approxTextWidth(said, 10, "sans") + 10);
      const down = topic.outward === "down";
      const chipX = down ? box.x + (box.width - chipW) / 2 : topic.outward === "left" ? box.x - FOLD_CHIP.gap - chipW : box.x + box.width + FOLD_CHIP.gap;
      const chipY = down ? box.y + box.height - FOLD_CHIP.h / 2 : box.y + (box.height - FOLD_CHIP.h) / 2;
      cmds.push({ op: "path", d: roundedRectPath(chipX, chipY, chipW, FOLD_CHIP.h, FOLD_CHIP.h / 2), fill: palette.surface, stroke: accent, strokeAlpha: dim, strokeWidth: 1.2 });
      cmds.push({ op: "text", x: chipX + chipW / 2, y: chipY + 11.5, text: said, size: 10, font: "sans", weight: 700, color: palette.textDim, anchor: "middle" });
    }
    if (isTask && node.progress && (!done || interactive)) {
      const foot = { x: box.x, y: box.y, w: box.width, h: box.height };
      const along = node.progress / 100;
      const draw = () => {
        cmds.push({ op: "path", d: footBarPath(foot, skin.radius, 1), fill: palette.textDim, fillAlpha: 0.16 * dim });
        const d = footBarPath(foot, skin.radius, along);
        if (d) cmds.push({ op: "path", d, fill: "#16a34a", fillAlpha: dim });
      };
      if (interactive) liveParts.push({ name: "stage", on: !done, draw });
      else draw();
    }
    const strikeW = approxTextWidth(titleLines[0] ?? "", fontSize, "sans");
    const strikeX = align === "center" ? anchorX - strikeW / 2 : align === "right" ? anchorX - strikeW : textX;
    const strikeD = `M ${strikeX} ${ty(TITLE_DY - 4.5)} L ${strikeX + strikeW} ${ty(TITLE_DY - 4.5)}`;
    // Retired is a status, struck in every picture; done is struck here only
    // when the picture is fixed (an interactive task strikes as a part).
    if (status === "retired" || (done && !interactive) || rule?.strike) {
      cmds.push({ op: "path", d: strikeD, stroke: rule?.text ?? ink.text, strokeAlpha: dim, strokeWidth: 1 });
    }
    if (metric) {
      const valueY = ty(TITLE_DY + titleOverflow + 24);
      cmds.push({ op: "text", x: anchorX, y: valueY, text: metric.value, size: 22, font: "sans", weight: 700, color: rule?.text ?? ink.text, ...aligned, ...(dim < 1 ? { alpha: dim } : {}) });
      if (metric.target && anchor === "start") {
        const after = textX + approxTextWidth(metric.value, 22, "sans") * 1.05 + 8;
        cmds.push({ op: "text", x: after, y: valueY, text: `target ${metric.target}`, size: 11, font: "sans", color: ink.textDim, ...(dim < 1 ? { alpha: dim } : {}) });
      }
    }
    descLines.forEach((line, i) =>
      cmds.push({
        op: "text",
        ...(textUnder !== undefined ? { x: textX, y: textUnder + 8 + i * DESC_LINE_H } : { x: descAnchorX, y: ty(DESC_DY + titleOverflow + i * descLineH) }),
        text: line,
        size: textUnder !== undefined ? DESC_FONT_SIZE : descSize, font: "sans", color: ownInk ? ownInk.textDim : skin.descColor, ...aligned, ...(dim < 1 ? { alpha: dim } : {}) }),
    );

    // Field rows — the same list the canvas draws, from the same metrics.
    const listTop = box.y + fieldListTop(!!descriptionOverRows(node));
    if (rows.length) {
      const rightEdge = box.x + box.width - 10;
      cmds.push({
        op: "path",
        d: `M ${textX} ${listTop - 4} L ${rightEdge} ${listTop - 4}`,
        stroke: palette.border,
        strokeWidth: 1,
        strokeAlpha: dim,
      });
      // What a class has, and under a rule what it does.
      const firstOperation = operationsFrom(rows);
      if (firstOperation !== null) {
        const y = listTop + firstOperation * FIELD_ROW_H + 0.5;
        cmds.push({ op: "path", d: `M ${textX} ${y} L ${rightEdge} ${y}`, stroke: palette.border, strokeWidth: 1, strokeAlpha: dim });
      }
      rows.forEach((field, i) => {
        const rowTop = listTop + i * FIELD_ROW_H;
        // A hidden row prints quiet, as the canvas's `.as-node__field--hidden` does.
        const rowDim = field.tags?.includes(FIELD_TAG_HIDDEN) ? dim * 0.45 : dim;
        let nameX = textX;
        if (field.key) {
          const badge = field.key.toUpperCase();
          const badgeW = Math.max(20, approxTextWidth(badge, 8, "mono") + 6);
          const d = roundedRectPath(textX, rowTop + 3.5, badgeW, 12, 3);
          // A primary key identifies the record and carries the tint; a
          // foreign key only points elsewhere, so it stays an outline —
          // matching .as-node__fieldkey--pk in the stylesheet.
          if (field.key !== "fk") {
            cmds.push({ op: "path", d, fill: accent, fillAlpha: 0.18 * rowDim });
          }
          cmds.push({ op: "path", d, stroke: accent, strokeAlpha: 0.45 * rowDim, strokeWidth: 1 });
          cmds.push({
            op: "text",
            x: textX + (badgeW - approxTextWidth(badge, 8, "mono")) / 2,
            y: rowTop + 12.5,
            text: badge,
            size: 8,
            font: "mono",
            weight: 700,
            color: accentInk,
            ...(rowDim < 1 ? { alpha: rowDim } : {}),
          });
          nameX = textX + badgeW + 6;
        }
        // The type takes the right edge; the name gets whatever is left, so a
        // long column name ellipsises rather than running under its own type.
        // Marketing prints neither the type nor the required mark — both are
        // still in the document, the inspector and the JSON — so the name
        // takes the whole row (`.as-node__fieldtype`, `.as-node__fieldreq`).
        // A requirement's rows are its id and its risk: what they hold is what they say.
        const typeText = skin.fieldTypes || node.kind === "sysml-requirement" ? (field.type ?? "") : "";
        const typeW = typeText ? approxTextWidth(typeText, 9.5, "mono") : 0;
        // A unique column wears a small UQ badge after its name (the canvas's
        // `.as-node__fieldflag`), then one badge per row tag (`hidden` dims
        // instead), a derived one UML's leading slash. Marketing drops the
        // badges with the other marks.
        const flags = skin.fieldTypes
          ? [...(field.unique ? ["UQ"] : []), ...(field.tags ?? []).map(fieldTagBadge).filter((b): b is string => !!b)]
          : [];
        const flagWs = flags.map((text) => approxTextWidth(text, 8, "mono") + 6);
        const flagsW = flagWs.reduce((sum, w) => sum + w + 4, 0);
        const nameW = rightEdge - nameX - (typeW ? typeW + 8 : 0) - flagsW;
        const nameText = `${field.derived ? "/" : ""}${field.name}${field.required && skin.fieldTypes ? "*" : ""}`;
        const drawnName = ellipsise(nameText, skin.fieldSize, skin.fieldFont, nameW);
        cmds.push({
          op: "text",
          x: nameX,
          y: rowTop + 13,
          text: drawnName,
          size: skin.fieldSize,
          font: skin.fieldFont,
          color: ink.text,
          ...(rowDim < 1 ? { alpha: rowDim } : {}),
        });
        let fx = nameX + approxTextWidth(drawnName, skin.fieldSize, skin.fieldFont) + 4;
        flags.forEach((text, f) => {
          const flagW = flagWs[f]!;
          const d = roundedRectPath(fx, rowTop + 3.5, flagW, 12, 3);
          cmds.push({ op: "path", d, stroke: accent, strokeAlpha: 0.45 * rowDim, strokeWidth: 1 });
          cmds.push({
            op: "text",
            x: fx + 3,
            y: rowTop + 12.5,
            text,
            size: 8,
            font: "mono",
            weight: 700,
            color: accentInk,
            ...(rowDim < 1 ? { alpha: rowDim } : {}),
          });
          fx += flagW + 4;
        });
        if (typeText) {
          cmds.push({
            op: "text",
            x: rightEdge - typeW,
            y: rowTop + 13,
            text: typeText,
            size: 9.5,
            font: "mono",
            color: ink.textFaint,
            ...(rowDim < 1 ? { alpha: rowDim } : {}),
          });
        }
        // Last, so it sits over the row's text and takes the pointer.
        if (opts.fieldHits) {
          cmds.push({ op: "hit", x: box.x + 1, y: rowTop, w: Math.max(0, box.width - 2), h: FIELD_ROW_H, field: field.id });
        }
      });
    }

    let dateBottom = -Infinity;
    if (node.date) {
      // Stacked under whatever text the node ended up with — exactly where
      // the canvas puts it. Clamping it back inside a default-height box was
      // worse than letting it sit low: on a node whose description wrapped to
      // two lines the chip was pushed UP onto the second line and printed
      // over the words, while the canvas (which lets its content overflow the
      // card) showed both. An export that disagrees with the screen is the one
      // thing this emitter exists to prevent.
      const below = rows.length
        ? listTop + rows.length * FIELD_ROW_H + 2
        : ty(DESC_DY - 9 + titleOverflow + descLines.length * descLineH);
      // Aligned with the text it follows, as the canvas's inline chip is: in
      // the middle of a centred node, at the end of a right-aligned one.
      const slip = isWork ? dateSlip(node) : undefined;
      // On a roadmap the ruler says the year, so a short card's dates leave it out.
      const year = roadmapAxis && dateChipW(node.date, node.startDate, slip) > descW ? "never" : "always";
      const chipW = dateChipW(node.date, node.startDate, slip, year);
      const dateX = rows.length
        ? descX
        : align === "center"
          ? descX + (descW - chipW) / 2
          : align === "right"
            ? descX + descW - chipW
            : descX;
      // Work's date is a due date: late once it passes unfinished, whatever
      // the lifecycle status says. A live page decides "late" itself, on the
      // day it is opened, so both chips go in as parts.
      if (live) {
        const date = node.date;
        const late = overdue.has(node.id);
        liveParts.push({ name: "due", on: !late, draw: () => pushDateChip(date, dateX, below, false, node.startDate, slip, year) });
        liveParts.push({ name: "due-late", on: late, draw: () => pushDateChip(date, dateX, below, true, node.startDate, slip, year) });
      } else {
        pushDateChip(node.date, dateX, below, isWork ? overdue.has(node.id) : isOverdue(node.date, node.status), node.startDate, slip, year);
      }
      dateBottom = below + DATE_CHIP_H;
    }
    // Bottom-right, riding the edge — mirrors the editor's placement, unless
    // the text ran long enough that the date chip is already there. Two pieces
    // of chrome printed on top of each other is worse than one sitting a few
    // pixels lower than the edge it usually rides.
    if (assigneesShown && hasAssigneeStrip(node)) {
      // Tabs hanging from the bottom edge (`.as-node__assignees`): flat on
      // top, rounded below, a colour per person — the same names the canvas
      // fits, by the same measurement. The team pill joins the strip's end.
      const stripY = Math.max(box.y + box.height, dateBottom + 2);
      const teamW = node.team ? teamPillW(node.team) + ASSIGNEE_GAP : 0;
      const { shown, more } = fitChips(node.assignees!, Math.max(0, box.width - 20 - teamW));
      let tx = box.x + ASSIGNEE_INSET;
      const tab = (text: string, ink: string) => {
        const w = assigneeChipWidth(text);
        const d = roundedRectCorners(tx, stripY - 1, w, ASSIGNEE_STRIP_HEIGHT - 2, { bl: 6, br: 6 });
        cmds.push({ op: "path", d, fill: palette.surface });
        cmds.push({ op: "path", d, fill: ink, fillAlpha: 0.16 * dim, stroke: ink, strokeAlpha: 0.55 * dim, strokeWidth: 1 });
        cmds.push({ op: "text", x: tx + 8, y: stripY + 10.5, text, size: ASSIGNEE_FONT, font: "sans", weight: 600, color: ink, ...(dim < 1 ? { alpha: dim } : {}) });
        tx += w + ASSIGNEE_GAP;
      };
      for (const name of shown) tab(name, assigneeInk(name));
      if (more) tab(`+${more}`, palette.textDim);
      if (node.team) pushTeamPill(node.team, box.x + box.width - 10 - teamPillW(node.team), stripY + 2);
    } else if (node.team && !isTopicKind(node.kind)) {
      pushTeamPill(
        node.team,
        box.x + box.width - teamPillW(node.team) - 6,
        Math.max(box.y + box.height - 8, dateBottom + 2),
      );
    }
    const link = linkOf(node);
    if (link) {
      // Several links: up to two more badges peek out behind the first, offset
      // up and right, as the canvas stacks them.
      const count = (node.url ? 1 : 0) + (node.links?.length ?? 0);
      for (let k = Math.min(3, count) - 1; k > 0; k--) {
        const r = isTask ? 11 : 12;
        const cx = (isTask ? box.x + box.width - 47 : skin.marketing ? box.x + box.width - 4 : box.x + box.width - 14) + k * 3;
        const cy = (isTask ? box.y : skin.marketing ? box.y + 4 : box.y + 14) - k * 3;
        cmds.push({ op: "path", d: roundedRectPath(cx - r, cy - r, r * 2, r * 2, isTask || skin.marketing ? r : 4), fill: palette.surface, stroke: mix(accent, palette.border, 0.4), strokeWidth: 1 });
      }
      pushLink(count > 1 ? { ...link, title: `${link.title} (${count} links)` } : link, box, accent, isTask);
    }
    // The corner check (`.as-task__check`), riding the top edge 8px in from
    // the corner. Never dimmed: done is the news, not the noise.
    const cx = box.x + box.width - 19;
    const cy = box.y;
    const pushCheckDone = () => {
      cmds.push({ op: "circle", cx, cy, r: 11, fill: "#16a34a", stroke: "#15803d", strokeWidth: 1.5 });
      cmds.push({
        op: "path",
        d: `M ${cx - 4.5} ${cy + 0.5} L ${cx - 1.2} ${cy + 3.8} L ${cx + 4.8} ${cy - 2.8}`,
        stroke: "#ffffff",
        strokeWidth: 2.5,
        round: true,
      });
    };
    const pushCheckOpen = () => {
      cmds.push({ op: "circle", cx, cy, r: 11, fill: palette.surface, stroke: palette.border, strokeWidth: 1.5 });
    };
    // `.as-task__check--blocked`: the open circle struck through in warn ink.
    const pushCheckBlocked = () => {
      cmds.push({ op: "circle", cx, cy, r: 11, fill: palette.surface, stroke: mix(warnInk, palette.border, 0.65), strokeWidth: 1.5 });
      // Ring to ring, like the canvas's ⊘: the stroke-centred ring's inner edge sits at 10.25.
      cmds.push({ op: "path", d: `M ${cx - 7} ${cy + 7} L ${cx + 7} ${cy - 7}`, stroke: warnInk, strokeWidth: 1.75, round: true });
    };
    if (live) {
      // Every state a task or milestone can take in the page, each its own part — a
      // sibling group under the node's own `data-el` (so the scrubber, the
      // explorer and the paths player still treat it as the node), shown by
      // `data-on`. Pushed last, together, so the node's body stays one group
      // and its band carries the parts with it. Stamped with the export's
      // state, so the page is right before its script runs — and where a
      // preview strips scripts.
      const day = dayOf(nodeDates.get(node.id));
      const part = (name: string, on: boolean, draw: () => void) => {
        const from = cmds.length;
        draw();
        const tag: DrawTag = {
          id: `node:${node.id}`,
          ...(day !== undefined ? { day } : {}),
          attrs: { "data-part": name, ...(on ? { "data-on": "" } : {}) },
        };
        for (let i = from; i < cmds.length; i++) cmds[i].tag = tag;
      };
      for (const p of liveParts) part(p.name, p.on, p.draw);
      if (interactive) {
        // The strike carries the done fade itself: no class on the body reaches it.
        part("strike", done, () =>
          cmds.push({ op: "path", d: strikeD, stroke: ink.text, strokeAlpha: statusDimOf(status) * 0.55, strokeWidth: 1 }),
        );
        part("check-open", !done && !waitingOn, pushCheckOpen);
        part("check-blocked", !done && !!waitingOn, pushCheckBlocked);
        part("check-done", done, pushCheckDone);
      }
    } else if (isTask) {
      if (done) pushCheckDone();
      else if (waitingOn) pushCheckBlocked();
      else pushCheckOpen();
    }
    // What it waits on that isn't a task: the bubble above its corner, its
    // tail pointing down at the check (`.as-node__gatebubble`).
    const openGates = (isTask && !done) || isMilestone ? gated.get(node.id) : undefined;
    if (openGates?.length) {
      const words = ellipsise(`Needs: ${openGates[0]!.label}`, 11, "sans", 200) + (openGates.length > 1 ? `  +${openGates.length - 1}` : "");
      const w = Math.min(240, approxTextWidth(words, 11, "sans") * 1.08 + 18);
      // Over a task's check; centred over a milestone's top point, which has none.
      const mid = box.x + box.width / 2;
      const bx = isMilestone ? mid - w / 2 : box.x + box.width - w;
      const tip = isMilestone ? mid : box.x + box.width - 19;
      const by = box.y - 16 - 20;
      const ink = mix(warnInk, palette.border, 0.55);
      cmds.push({ op: "path", d: roundedRectPath(bx, by, w, 20, 8), fill: mix(warnInk, palette.surface, 0.12), stroke: ink, strokeWidth: 1 });
      cmds.push({ op: "path", d: `M ${tip - 6} ${by + 20} L ${tip + 6} ${by + 20} L ${tip} ${by + 26} Z`, fill: ink });
      cmds.push({ op: "text", x: bx + 9, y: by + 14, text: words, size: 11, font: "sans", weight: 600, color: palette.text });
    }
    // Clear of the check (a task's) and of the link beside it, as the canvas keeps them.
    pushRuleMarks(rule, box, skin.radius, "left", dim, isTask ? (link ? 62 : 32) : link ? 30 : 10);
    endLeaf(leafStart, node, interactive && done ? { "data-done": "" } : undefined);
  }

  // Raised bands, in order — each bucket already holds its edges before its
  // leaves, because that is the order they were emitted in.
  for (const band of [...deferred.keys()].sort((a, b) => a - b)) {
    cmds.push(...deferred.get(band)!);
  }
  // Then every edge label, over all of it. Only the diagram's own chrome
  // (legend, title, version tag) paints after this.
  cmds.push(...labelCmds);

  // Column lineage, over the tables it runs between, as the canvas draws it.
  for (const { id, curve } of lineage) {
    const start = cmds.length;
    cmds.push({ op: "path", d: curve.stroke, stroke: LINEAGE_COLOR, strokeWidth: LINEAGE_WIDTH, strokeAlpha: 0.8, dash: [...LINEAGE_DASH] });
    cmds.push({ op: "path", d: edgeHeadPath("arrow", curve.tip, curve.angle).d, fill: LINEAGE_COLOR });
    stamp(start, `lineage:${id}`);
  }

  // Legend — in the right-hand gutter reserved for it above, clear of the
  // drawing rather than on top of it.
  if (legendSections) {
    const rowH = LEGEND_ROW_H;
    const boxW = legendW;
    const boxH = legendH;
    const lx = b.maxX + padRight - boxW - LEGEND_INSET;
    const ly = b.minY - padTop + LEGEND_INSET;
    const legendStart = cmds.length;
    cmds.push({
      op: "path",
      d: roundedRectPath(lx, ly, boxW, boxH, skin.radius),
      fill: palette.surface,
      fillAlpha: 0.92,
      stroke: palette.border,
      strokeWidth: 1,
      ...(skin.marketing ? { shadow: { color: palette.text, alpha: 0.16, blur: 16, dy: 6 } } : {}),
    });
    // The title's baseline sits one cap-height below the pad; the rows start a
    // title-row below that, and the last one ends a full pad above the floor.
    // Anchored to the box's right pad, not placed at it: a three-digit
    // count drawn from that x ran out through the border.
    const countAt = (y: number, count: number) =>
      cmds.push({ op: "text", x: lx + boxW - LEGEND_PAD, y: y + 13, text: String(count), size: 10, font: skin.chipFont, color: palette.textFaint, anchor: "end" });
    let cursor = ly + LEGEND_PAD;
    // A section's title. For the page, which folds a section down to it as
    // the canvas does, the title's row is also a target with a chevron at its
    // end, and once the rows are drawn the title says how tall they are and
    // every row says whose it is. Every other picture is as it was.
    const openSection = (name: LegendSection, title: string) => {
      const titleStart = cmds.length;
      if (opts.viewerHooks) {
        cmds.push({ op: "path", d: roundedRectPath(lx + LEGEND_PAD - 4, cursor - 2, boxW - LEGEND_PAD * 2 + 8, LEGEND_TITLE_H - 2, 4), fill: palette.text, fillAlpha: 0 });
      }
      cmds.push({ op: "text", x: lx + LEGEND_PAD, y: cursor + 9, text: title, size: 9, font: skin.chipFont, weight: 600, color: palette.textDim });
      if (opts.viewerHooks) {
        const cx = lx + boxW - LEGEND_PAD - 3;
        const cy = cursor + 5.5;
        cmds.push({ op: "path", d: `M ${cx - 3} ${cy - 1.5} L ${cx} ${cy + 1.5} L ${cx + 3} ${cy - 1.5}`, stroke: palette.textDim, strokeWidth: 1.3, round: true });
      }
      const titleEnd = cmds.length;
      cursor += LEGEND_TITLE_H;
      const rowsTop = cursor;
      return () => {
        if (!opts.viewerHooks) return;
        const title: DrawTag = { id: `legend:${name}`, attrs: { "data-section": name, "data-title": "", "data-fold": String(cursor - rowsTop) } };
        for (let i = titleStart; i < titleEnd; i++) cmds[i].tag = title;
        const rows: DrawTag = { id: `legend:${name}`, attrs: { "data-section": name } };
        for (let i = titleEnd; i < cmds.length; i++) {
          // The Plan's and People's rows keep their own tags, the page's handles on them.
          const own = cmds[i].tag;
          cmds[i].tag = own ? { ...own, attrs: { ...own.attrs, "data-section": name } } : rows;
        }
      };
    };
    // The key to the notation leads, as on the canvas. Each kind's sample is
    // its own silhouette in its own colour, or for a plain card a small card
    // holding the kind's icon — `KindSwatch` in chrome.tsx, drawn again here.
    if (keyKinds.length) {
      const closeElements = openSection("elements", "ELEMENTS");
      for (const { kind, count } of keyKinds) {
        const def = kindDef(registry, kind);
        const ink = accentOf({ kind }, def.accent);
        const x0 = lx + LEGEND_PAD;
        const y0 = cursor + 3;
        const kindIcon = iconArt(registry, def.icon);
        if (def.container) {
          cmds.push({ op: "path", d: roundedRectPath(x0, y0 + 0.5, 16, 11, 2.5), stroke: ink, strokeWidth: 1.2, dash: [3, 2] });
        } else if (isIconShape(def.shape)) {
          // A kind that is its icon: the icon, with no card round it.
          if (kindIcon?.image) cmds.push({ op: "image", href: kindIcon.image, x: x0 + 1, y: y0 - 1, w: 14, h: 14 });
          for (const d of kindIcon?.paths ?? []) {
            cmds.push({ op: "path", d, stroke: ink, strokeWidth: 1.8, round: true, transform: { tx: x0 + 1, ty: y0 - 1, scale: 14 / 24 } });
          }
        } else if (def.shape) {
          const outline = silhouettePath(def.shape, x0 + 0.5, y0, 15, 12, { radius: 2.5 });
          cmds.push(
            outline.open
              ? { op: "path", d: outline.open, stroke: ink, strokeWidth: 1.2 }
              : { op: "path", d: outline.body, fill: ink, fillAlpha: 0.22, stroke: ink, strokeWidth: Math.min(1.6, outline.weight ?? 1.2), round: true },
          );
          if (outline.detail) cmds.push({ op: "path", d: outline.detail, stroke: ink, strokeWidth: 1 });
          if (outline.mark) {
            cmds.push(outline.mark.fill ? { op: "path", d: outline.mark.d, fill: ink } : { op: "path", d: outline.mark.d, stroke: ink, strokeWidth: 1 });
          }
        } else {
          cmds.push({ op: "path", d: roundedRectPath(x0, y0, 16, 12, 2.5), fill: ink, fillAlpha: 0.14, stroke: ink, strokeWidth: 1.2 });
          if (kindIcon?.image) cmds.push({ op: "image", href: kindIcon.image, x: x0 + 4, y: y0 + 2, w: 8, h: 8 });
          for (const d of kindIcon?.paths ?? []) {
            cmds.push({ op: "path", d, stroke: ink, strokeWidth: 2.4, round: true, transform: { tx: x0 + 4, ty: y0 + 2, scale: 1 / 3 } });
          }
        }
        cmds.push({ op: "text", x: x0 + 25, y: cursor + 13, text: def.label, size: 11, font: "sans", color: palette.text });
        if (count > 1) countAt(cursor, count);
        cursor += rowH;
      }
      closeElements();
      if (keyLines.length || legend.length || teams.length || relations.length || planRows || people.length || ruleRows.length) cursor += LEGEND_SECTION_GAP;
    }
    if (keyLines.length) {
      const closeLines = openSection("lines", "LINES");
      for (const row of keyLines) {
        const x0 = lx + LEGEND_PAD;
        const dash = row.style === "dashed" ? [5, 3] : row.style === "dotted" ? [1, 3.5] : undefined;
        const ink = (edgeHex as Record<string, string>)[row.color] ?? edgeHex.slate;
        if (row.badge) cmds.push(...badgeCmds(endBadgeSwatch(row.badge, x0 + 1, cursor + 2), ink, palette));
        else cmds.push({ op: "path", d: `M ${x0 + 1} ${cursor + 9} H ${x0 + 23}`, stroke: ink, strokeWidth: skin.edgeWidth, ...(dash ? { dash } : {}), ...(row.style === "dotted" ? { round: true } : {}) });
        cmds.push({ op: "text", x: x0 + keyLineCol, y: cursor + 13, text: row.label, size: 11, font: "sans", color: palette.text });
        countAt(cursor, row.count);
        cursor += rowH;
      }
      closeLines();
      if (legend.length || teams.length || relations.length || planRows || people.length || ruleRows.length) cursor += LEGEND_SECTION_GAP;
    }
    if (legend.length) {
      const closeInfra = openSection("infrastructure", "INFRASTRUCTURE");
      for (const { provider, count } of legend) {
        const def = providerDef(registry, provider);
        cmds.push({ op: "path", d: roundedRectPath(lx + LEGEND_PAD, cursor + 3.5, 11, 11, skin.marketing ? 3 : 2), fill: def.color, fillAlpha: 0.3, stroke: def.color, strokeAlpha: 0.7, strokeWidth: 1 });
        cmds.push({ op: "text", x: lx + LEGEND_PAD + 18, y: cursor + 13, text: def.label, size: 11, font: "sans", color: palette.text });
        if (count > 1) countAt(cursor, count);
        cursor += rowH;
      }
      closeInfra();
      if (teams.length || relations.length || planRows || people.length || ruleRows.length) cursor += LEGEND_SECTION_GAP;
    }
    // The teams of an organisation chart: the colour its people are in.
    if (teams.length) {
      const closeTeams = openSection("teams", "TEAMS");
      for (const { team, color, count } of teams) {
        cmds.push({ op: "path", d: roundedRectPath(lx + LEGEND_PAD, cursor + 3.5, 11, 11, skin.marketing ? 3 : 2), fill: color, fillAlpha: 0.3, stroke: color, strokeAlpha: 0.7, strokeWidth: 1 });
        cmds.push({ op: "text", x: lx + LEGEND_PAD + 18, y: cursor + 13, text: ellipsise(team, 11, "sans", boxW - LEGEND_PAD * 2 - 18 - 20), size: 11, font: "sans", color: palette.text });
        if (count > 1) countAt(cursor, count);
        cursor += rowH;
      }
      closeTeams();
      if (relations.length || planRows || people.length || ruleRows.length) cursor += LEGEND_SECTION_GAP;
    }
    // The relationships key: each kind's line drawn as the sample — its dash,
    // its colour, its end glyphs through the same head-path maths as the
    // real lines — so the PNG's key is the canvas legend's.
    if (relations.length) {
      const closeRelations = openSection("relationships", "RELATIONSHIPS");
      for (const { relation, count } of relations) {
        const def = relationDef(registry, relation);
        const ink = edgeHex[def.color] ?? edgeHex.slate;
        const x0 = lx + LEGEND_PAD;
        const y = cursor + 9;
        cmds.push({ op: "path", d: `M ${x0 + 1 + endGlyphInset(def.startHead)} ${y} H ${x0 + 31 - endGlyphInset(def.endHead)}`, stroke: ink, strokeWidth: skin.edgeWidth, dash: EDGE_DASH[def.style] });
        for (const glyph of [
          def.startHead ? edgeHeadPath(def.startHead, { x: x0 + 1, y }, Math.PI) : null,
          def.endHead ? edgeHeadPath(def.endHead, { x: x0 + 31, y }, 0) : null,
        ]) {
          if (!glyph) continue;
          cmds.push(
            glyph.filled
              ? { op: "path", d: glyph.d, fill: ink }
              : { op: "path", d: glyph.d, fill: palette.surface, stroke: ink, strokeWidth: 1.5, round: true },
          );
        }
        cmds.push({ op: "text", x: x0 + 38, y: cursor + 13, text: def.label, size: 11, font: "sans", color: palette.text });
        if (relations.length > 1 || count > 1) countAt(cursor, count);
        cursor += rowH;
      }
      closeRelations();
      if (planRows || people.length || ruleRows.length) cursor += LEGEND_SECTION_GAP;
    }
    // The plan at a glance, as the canvas legend shows it: progress as a bar
    // and a count, and what's ready, blocked and overdue. A live page
    // rewrites both rows as checks change — the bar's geometry rides along.
    if (planRows) {
      const closePlan = openSection("plan", "PLAN");
      if (statusRows) {
        // How it stands on the left, when it ends on the right; under them, why it is late.
        const from = cmds.length;
        const tone = statusRows.tone === "late" ? (palette.overdue ?? "#f59e0b") : statusRows.tone === "done" ? "#16a34a" : palette.text;
        cmds.push({ op: "text", x: lx + LEGEND_PAD, y: cursor + 13, text: statusRows.short, size: 11, font: "sans", weight: 700, color: tone });
        cmds.push({ op: "text", x: lx + boxW - LEGEND_PAD, y: cursor + 13, text: statusRows.end, size: 10, font: skin.chipFont, color: palette.textDim, anchor: "end" });
        cursor += rowH;
        if (statusRowCount > 1) {
          cmds.push({ op: "text", x: lx + LEGEND_PAD, y: cursor + 11, text: ellipsise(statusRows.why, 10, "sans", boxW - LEGEND_PAD * 2), size: 10, font: "sans", color: palette.textDim });
          cursor += rowH;
        }
        if (opts.taskHits) {
          const tag: DrawTag = { id: "plan:", attrs: { "data-plan-status": "", "data-inks": `${palette.text},${palette.overdue ?? "#f59e0b"},#16a34a` } };
          for (let i = from; i < cmds.length; i++) cmds[i].tag = tag;
        }
      }
      const planStart = cmds.length;
      let bar = "";
      if (plan.tasks) {
        const label = rollupLabel(plan);
        const barW = Math.max(20, boxW - LEGEND_PAD * 2 - approxTextWidth(label, 10, skin.chipFont) - 10);
        const bx = lx + LEGEND_PAD;
        const by = cursor + 7;
        bar = `${bx},${by},${barW},5`;
        cmds.push({ op: "path", d: roundedRectPath(bx, by, barW, 5, 2.5), fill: palette.textDim, fillAlpha: 0.25 });
        cmds.push({ op: "path", d: roundedRectPath(bx, by, Math.max(0.01, barW * rollupFraction(plan)), 5, 2.5), fill: "#16a34a" });
        cmds.push({ op: "text", x: lx + boxW - LEGEND_PAD, y: cursor + 13, text: label, size: 10, font: skin.chipFont, color: palette.textFaint, anchor: "end" });
        cursor += rowH;
      }
      if (planStates || opts.taskHits) {
        cmds.push({ op: "text", x: lx + LEGEND_PAD, y: cursor + 13, text: planStates, size: 9, font: skin.chipFont, weight: 600, color: palette.textDim });
        cursor += rowH;
      }
      if (opts.taskHits) {
        const tag: DrawTag = { id: "plan:", attrs: { "data-plan": "", ...(bar ? { "data-bar": bar } : {}) } };
        for (let i = planStart; i < cmds.length; i++) cmds[i].tag = tag;
      }
      closePlan();
      if (people.length || ruleRows.length) cursor += LEGEND_SECTION_GAP;
    }
    // Everyone on a task: a round swatch in their colour, their name, and
    // the open work they hold — points when the plan estimates, else tasks —
    // against their capacity when one is set (warn past it).
    if (people.length) {
      const closePeople = openSection("people", "PEOPLE");
      const byPoints = plan.points > 0;
      for (const { name } of people) {
        const c = assigneeInk(name);
        const load = workload.get(name);
        const held = load ? (byPoints ? load.openPoints : load.openTasks) : 0;
        const countText = `${byPoints && load?.capacity !== undefined ? `${held}/${load.capacity}` : held}${byPoints ? " pts" : ""}`;
        const rowStart = cmds.length;
        // An interactive export makes the row a target: a full-row hit path
        // first (transparent, but painted, so it takes the pointer — and the
        // page tints it when the person is in focus).
        if (opts.taskHits) {
          cmds.push({ op: "path", d: roundedRectPath(lx + LEGEND_PAD - 4, cursor, boxW - LEGEND_PAD * 2 + 8, rowH, 4), fill: palette.text, fillAlpha: 0 });
        }
        cmds.push({ op: "path", d: ellipsePath(lx + LEGEND_PAD + 5.5, cursor + 9, 5.5, 5.5), fill: c, fillAlpha: 0.3, stroke: c, strokeAlpha: 0.7, strokeWidth: 1 });
        const nameW = boxW - LEGEND_PAD * 2 - 18 - approxTextWidth(countText, 10, skin.chipFont) - 6;
        cmds.push({ op: "text", x: lx + LEGEND_PAD + 18, y: cursor + 13, text: ellipsise(name, 11, "sans", nameW), size: 11, font: "sans", color: palette.text });
        cmds.push({ op: "text", x: lx + boxW - LEGEND_PAD, y: cursor + 13, text: countText, size: 10, font: skin.chipFont, ...(load?.over ? { weight: 700 } : {}), color: load?.over ? warnInk : palette.textFaint, anchor: "end" });
        if (opts.taskHits) {
          const tag: DrawTag = { id: `person:${name}`, attrs: { "data-person": "" } };
          for (let i = rowStart; i < cmds.length; i++) cmds[i].tag = tag;
        }
        cursor += rowH;
      }
      closePeople();
      if (ruleRows.length) cursor += LEGEND_SECTION_GAP;
    }
    // The document's style rules that name themselves, as the canvas's Styles
    // section shows them: a small card in the rule's wash, outline and ring
    // (or a line in its stroke, or a pill in its badge's colour), the name,
    // and how many it marks.
    if (ruleRows.length) {
      const closeStyles = openSection("styles", stylesTitle);
      for (const row of ruleRows) {
        const sw = row.swatch;
        const x0 = lx + LEGEND_PAD;
        const alpha = Math.max(0.35, sw.opacity ?? 1);
        if (row.target === "edge") {
          const dash = sw.borderStyle === "dashed" || sw.borderStyle === "dotted" ? EDGE_DASH[sw.borderStyle] : undefined;
          cmds.push({ op: "path", d: `M ${x0 + 1} ${cursor + 9} H ${x0 + 23}`, stroke: sw.border ?? edgeHex.slate, strokeWidth: skin.edgeWidth, strokeAlpha: alpha, ...(dash ? { dash } : {}) });
        } else if (!sw.fill && !sw.border && !sw.ring && sw.badgeColor) {
          cmds.push({ op: "path", d: roundedRectPath(x0, cursor + 5, 14, 8, 4), fill: sw.badgeColor, fillAlpha: 0.18, stroke: sw.badgeColor, strokeWidth: 1.5 });
        } else {
          const d = roundedRectPath(x0, cursor + 4, 14, 10, 3);
          if (sw.ring) cmds.push({ op: "path", d: roundedRectPath(x0 - 1.5, cursor + 2.5, 17, 13, 4), stroke: sw.ring, strokeWidth: 1.5, strokeAlpha: alpha });
          cmds.push({ op: "path", d, fill: palette.surface });
          cmds.push({
            op: "path",
            d,
            ...(sw.fill ? { fill: sw.fill, fillAlpha: sw.fillOpacity ?? 0.35 * alpha } : {}),
            ...(sw.borderStyle === "none"
              ? {}
              : {
                  stroke: sw.border ?? palette.textDim,
                  strokeAlpha: sw.border ? alpha : 0.6 * alpha,
                  strokeWidth: 1,
                  ...(sw.borderStyle === "dashed" ? { dash: [3, 2] } : sw.borderStyle === "dotted" ? { dash: [1, 1.5] } : {}),
                }),
          });
        }
        const labelX = x0 + (row.target === "edge" ? 30 : 20);
        const countText = String(row.count);
        const nameW = boxW - LEGEND_PAD * 2 - (labelX - x0) - approxTextWidth(countText, 10, skin.chipFont) - 6;
        cmds.push({ op: "text", x: labelX, y: cursor + 13, text: ellipsise(row.label, 11, "sans", nameW), size: 11, font: "sans", color: palette.text });
        countAt(cursor, row.count);
        cursor += rowH;
      }
      closeStyles();
    }
    // For the viewer to dock: the box, the one thing no section has tagged,
    // under `legend:` with its size and corners — the page redraws it shorter
    // while a section is folded.
    if (opts.viewerHooks) stamp(legendStart, "legend:", undefined, { "data-box": `${lx} ${ly} ${boxW} ${boxH}`, "data-r": String(skin.radius) });
  }

  // Title block — top-left, in the headroom reserved above the content.
  if (template.meta?.title) {
    // A side's card, a name for the rest and their arrows are how a level is drawn, and what they stand for is still on it.
    const cardCount = placed.filter(({ node }) => (node as ViewNode).card).length;
    const moreCount = placed.filter(({ node }) => (node as ViewNode).more).length;
    const folded = new Set(moreCount ? template.nodes.filter((n) => (n as ViewNode).folded).map((n) => n.id) : []);
    const foldedLines = folded.size ? template.edges.filter((e) => folded.has(e.source) || folded.has(e.target)).length - edges.filter((e) => levelMoreSide(e.source) || levelMoreSide(e.target)).length : 0;
    const arrowCount = cardCount ? edges.filter((e) => levelCardSide(e.source) || levelCardSide(e.target)).length : 0;
    const keptBack = cardCount && !opts.viewerHooks ? template.edges.filter((e) => (e as ViewEdge).hush === "line" && byId.has(e.source) && byId.has(e.target)).length : 0;
    const elementCount = placed.length - cardCount - moreCount + folded.size;
    const lineCount = edges.length - arrowCount + keptBack + foldedLines;
    // Lines the drawn ones stand for: the detail of them, a level further in.
    const inside = linesLeftOut(template, registry.containerKinds).length;
    cmds.push({ op: "text", x: b.minX - PAD + 10, y: b.minY - padTop + 24, text: String(template.meta.title), size: skin.marketing ? 17 : 15, font: "sans", weight: 700, color: palette.text });
    cmds.push({
      op: "text",
      x: b.minX - PAD + 10,
      y: b.minY - padTop + 40,
      text: `${elementCount} element${elementCount === 1 ? "" : "s"} · ${lineCount} connection${lineCount === 1 ? "" : "s"}${inside ? ` · ${inside} more inside` : ""}`,
      size: 10,
      font: "mono",
      color: palette.textFaint,
    });
  }

  // Version tag notice — pinned in its corner, same as the editor's chip, and
  // in margin the bounds above already made room for: it queues under the
  // title block on the left and under the legend on the right.
  if (tag) {
    const px = tagPos.endsWith("left") ? b.minX - PAD + 10 : b.maxX + padRight - tagW - 10;
    const py = tagPos.startsWith("top") ? b.minY - padTop + 10 + tagOffsetY : b.maxY + PAD - 30;
    cmds.push({ op: "path", d: roundedRectPath(px, py, tagW, 20, 10), fill: palette.surface, fillAlpha: 0.92, stroke: palette.border, strokeWidth: 1 });
    cmds.push({ op: "text", x: px + 10, y: py + 14, text: tag, size: 10, font: skin.chipFont, weight: 600, color: palette.textDim });
  }

  return { cmds, width, height, originX: -b.minX + PAD, originY: -b.minY + padTop };
}

// ─── Backends ────────────────────────────────────────────────────────────────

const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";
const SANS = "ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif";
const fontOf = (font: "mono" | "sans") => (font === "mono" ? MONO : SANS);

/**
 * Set `ctx` up to paint `color` at `alpha`, and return the style to assign.
 *
 * `#rrggbb` folds into an `rgba()` string. Anything else — an `hsl()` from a
 * host's palette, a named colour — keeps its own form and gets the alpha
 * through `globalAlpha` instead. The alternative, returning the colour
 * untouched, is how a 14%-tinted team pill came to paint at full strength
 * with its own label invisible inside it: SVG honoured `fill-opacity` and the
 * canvas silently did not, so one document exported as two different pictures.
 *
 * Always writes `globalAlpha`, including the opaque case, because a path fills
 * and then strokes inside one save/restore and the second must not inherit the
 * first's transparency.
 */
/**
 * `#rrggbb` + alpha as an `rgba()` string, for the two places that need the
 * alpha INSIDE the colour rather than as a separate channel: the canvas
 * `shadowColor` (which has no alpha of its own) and SVG's flood-color. A
 * colour that is not a hex comes back untouched and takes the alpha it was
 * already carrying.
 */
function rgba(color: string, alpha: number): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(color.trim());
  if (!m) return color;
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => Number.parseInt(h, 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function withAlpha(ctx: CanvasRenderingContext2D, color: string, alpha: number | undefined): string {
  ctx.globalAlpha = 1;
  if (alpha === undefined || alpha >= 1) return color;
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(color.trim());
  if (!m) {
    ctx.globalAlpha = alpha;
    return color;
  }
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => Number.parseInt(h, 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function drawToCanvas(ctx: CanvasRenderingContext2D, cmds: DrawCmd[]): void {
  for (const cmd of cmds) {
    switch (cmd.op) {
      case "grid": {
        ctx.fillStyle = cmd.color;
        for (let gx = cmd.x; gx < cmd.x + cmd.w; gx += cmd.step) {
          for (let gy = cmd.y; gy < cmd.y + cmd.h; gy += cmd.step) {
            ctx.fillRect(gx, gy, 1.2, 1.2);
          }
        }
        break;
      }
      case "path": {
        ctx.save();
        if (cmd.transform) {
          ctx.translate(cmd.transform.tx, cmd.transform.ty);
          ctx.scale(cmd.transform.scale, cmd.transform.scale);
        }
        const path = new Path2D(cmd.d);
        if (cmd.shadow) {
          ctx.shadowColor = rgba(cmd.shadow.color, cmd.shadow.alpha);
          ctx.shadowBlur = cmd.shadow.blur;
          ctx.shadowOffsetY = cmd.shadow.dy;
        }
        if (cmd.gradient) {
          const g = ctx.createLinearGradient(cmd.gradient.x1, cmd.gradient.y1, cmd.gradient.x2, cmd.gradient.y2);
          g.addColorStop(0, cmd.gradient.from);
          g.addColorStop(1, cmd.gradient.to);
          ctx.globalAlpha = 1;
          ctx.fillStyle = g;
          ctx.fill(path);
        } else if (cmd.fill) {
          ctx.fillStyle = withAlpha(ctx, cmd.fill, cmd.fillAlpha);
          ctx.fill(path);
        }
        // The shadow belongs to the SHAPE, not to each paint of it: leaving it
        // armed would draw it a second time under the outline, doubling its
        // density exactly along the edge where it is most visible.
        ctx.shadowColor = "rgba(0, 0, 0, 0)";
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
        if (cmd.stroke) {
          ctx.strokeStyle = withAlpha(ctx, cmd.stroke, cmd.strokeAlpha);
          ctx.lineWidth = cmd.strokeWidth ?? 1;
          if (cmd.round) {
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
          }
          ctx.setLineDash(cmd.dash ?? []);
          ctx.stroke(path);
        }
        ctx.restore();
        break;
      }
      case "image": {
        const picture = loadedIconImage(cmd.href);
        if (!picture) break;
        ctx.save();
        if (cmd.alpha !== undefined) ctx.globalAlpha = cmd.alpha;
        // Fitted inside its box, centred, in its own proportions — as the
        // screen's `object-fit: contain` and an SVG <image> draw it.
        const natW = picture.naturalWidth || cmd.w;
        const natH = picture.naturalHeight || cmd.h;
        const scale = Math.min(cmd.w / natW, cmd.h / natH);
        const w = natW * scale;
        const h = natH * scale;
        ctx.drawImage(picture, cmd.x + (cmd.w - w) / 2, cmd.y + (cmd.h - h) / 2, w, h);
        ctx.restore();
        break;
      }
      case "poly": {
        ctx.save();
        ctx.fillStyle = cmd.fill;
        ctx.translate(cmd.tx, cmd.ty);
        ctx.rotate((cmd.rotateDeg * Math.PI) / 180);
        ctx.beginPath();
        const pts = cmd.points.split(" ").map((p) => p.split(",").map(Number));
        pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        break;
      }
      case "circle": {
        ctx.save();
        ctx.fillStyle = cmd.fill;
        ctx.beginPath();
        ctx.arc(cmd.cx, cmd.cy, cmd.r, 0, Math.PI * 2);
        ctx.fill();
        if (cmd.stroke) {
          ctx.strokeStyle = cmd.stroke;
          ctx.lineWidth = cmd.strokeWidth ?? 1;
          ctx.stroke();
        }
        ctx.restore();
        break;
      }
      case "text": {
        ctx.save();
        if (cmd.rotateDeg) {
          ctx.translate(cmd.x, cmd.y);
          ctx.rotate((cmd.rotateDeg * Math.PI) / 180);
          ctx.translate(-cmd.x, -cmd.y);
        }
        ctx.font = `${cmd.weight ?? 400} ${cmd.size}px ${fontOf(cmd.font)}`;
        ctx.textAlign = cmd.anchor === "middle" ? "center" : cmd.anchor === "end" ? "right" : "left";
        if (cmd.knockout) {
          const w = approxTextWidth(cmd.text, cmd.size, cmd.font) + cmd.knockout.padX * 2;
          const left =
            cmd.anchor === "middle"
              ? cmd.x - w / 2
              : cmd.anchor === "end"
                ? cmd.x - w + cmd.knockout.padX
                : cmd.x - cmd.knockout.padX;
          ctx.fillStyle = cmd.knockout.color;
          ctx.fillRect(left, cmd.y - cmd.knockout.height + 4, w, cmd.knockout.height);
        }
        if (cmd.halo) {
          ctx.strokeStyle = cmd.halo.color;
          ctx.lineWidth = cmd.halo.width;
          ctx.lineJoin = "round";
          ctx.miterLimit = 2;
          ctx.strokeText(cmd.text, cmd.x, cmd.y);
        }
        ctx.fillStyle = withAlpha(ctx, cmd.color, cmd.alpha);
        ctx.fillText(cmd.text, cmd.x, cmd.y);
        ctx.restore();
        break;
      }
      case "hit":
      case "link":
        break; // a pointer target for the HTML page — nothing to paint
    }
  }
}

/**
 * Every string written into the SVG — text, and each attribute value that is
 * a string (a path's data, a colour) — goes through this: path data and
 * colours can come from a host's registry or theme, and the SVG is inlined
 * into an HTML page other people open.
 */
const esc = (s: string) =>
  sayable(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function drawToSvg(cmds: DrawCmd[], opts: { gridId?: string } = {}): string {
  // Several SVGs inlined into ONE page (the multi-view HTML export) must not
  // share a <pattern> id — the browser resolves url(#…) document-wide.
  const gridId = opts.gridId ?? "as-grid";
  const out: string[] = [];
  // Gradients and drop shadows are referenced by id, and several SVGs are
  // inlined into one page by the multi-view HTML export — so every id is
  // built from `gridId`, which is already per-view unique, plus a counter.
  const defs: string[] = [];
  const defId = () => `${gridId}-d${defs.length}`;
  const gradientRef = (g: Gradient) => {
    const id = defId();
    defs.push(
      `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${g.x1}" y1="${g.y1}" x2="${g.x2}" y2="${g.y2}">` +
        `<stop offset="0" stop-color="${esc(g.from)}"/><stop offset="1" stop-color="${esc(g.to)}"/></linearGradient>`,
    );
    return id;
  };
  const shadowRef = (sh: { color: string; alpha: number; blur: number; dy: number }) => {
    const id = defId();
    // A generous region: the default -10%..120% filter box clips a soft
    // shadow's tail on a small shape, which reads as a hard edge under the
    // card rather than as light falling off.
    defs.push(
      `<filter id="${id}" x="-40%" y="-40%" width="180%" height="180%">` +
        `<feDropShadow dx="0" dy="${sh.dy}" stdDeviation="${sh.blur / 2}" flood-color="${esc(sh.color)}" flood-opacity="${sh.alpha}"/></filter>`,
    );
    return id;
  };
  // Consecutive commands stamped with one tag render inside one group, so a
  // whole element can be shown, dimmed, or hidden by touching a single <g>.
  // The emitters push each element's commands contiguously, which is what
  // makes run-length grouping sufficient.
  let openTag: string | null = null;
  const attrsOf = (tag: DrawTag) =>
    tag.attrs
      ? Object.keys(tag.attrs)
          .filter((k) => /^data-[a-z-]+$/.test(k))
          .sort()
          .map((k) => ` ${k}="${esc(tag.attrs![k]!)}"`)
          .join("")
      : "";
  const keyOf = (tag?: DrawTag) => (tag ? `${tag.id}\u0000${tag.day ?? ""}\u0000${attrsOf(tag)}` : null);
  for (const cmd of cmds) {
    const key = keyOf(cmd.tag);
    if (key !== openTag) {
      if (openTag !== null) out.push("</g>");
      if (key !== null) {
        const tag = cmd.tag!;
        out.push(
          `<g class="bd-el" data-el="${esc(tag.id)}"${tag.day !== undefined ? ` data-day="${tag.day}"` : ""}${attrsOf(tag)}>${tag.title ? `<title>${esc(tag.title)}</title>` : ""}`,
        );
      }
      openTag = key;
    }
    switch (cmd.op) {
      case "grid": {
        // A pattern keeps the SVG small where canvas just loops.
        out.push(
          `<defs><pattern id="${gridId}" width="${cmd.step}" height="${cmd.step}" patternUnits="userSpaceOnUse" x="${cmd.x}" y="${cmd.y}"><rect width="1.2" height="1.2" fill="${esc(cmd.color)}"/></pattern></defs>`,
          `<rect x="${cmd.x}" y="${cmd.y}" width="${cmd.w}" height="${cmd.h}" fill="url(#${gridId})"/>`,
        );
        break;
      }
      case "path": {
        const gradId = cmd.gradient ? gradientRef(cmd.gradient) : null;
        const shadowId = cmd.shadow ? shadowRef(cmd.shadow) : null;
        const attrs = [
          gradId ? `fill="url(#${gradId})"` : cmd.fill ? `fill="${esc(cmd.fill)}"` : `fill="none"`,
          cmd.fillAlpha !== undefined && !gradId ? `fill-opacity="${cmd.fillAlpha}"` : "",
          shadowId ? `filter="url(#${shadowId})"` : "",
          cmd.stroke ? `stroke="${esc(cmd.stroke)}"` : "",
          cmd.strokeAlpha !== undefined ? `stroke-opacity="${cmd.strokeAlpha}"` : "",
          cmd.strokeWidth ? `stroke-width="${cmd.strokeWidth}"` : "",
          cmd.dash?.length ? `stroke-dasharray="${cmd.dash.join(" ")}"` : "",
          cmd.round ? `stroke-linecap="round" stroke-linejoin="round"` : "",
        ]
          .filter(Boolean)
          .join(" ");
        const el = `<path d="${esc(cmd.d)}" ${attrs}/>`;
        out.push(
          cmd.transform
            ? `<g transform="translate(${cmd.transform.tx} ${cmd.transform.ty}) scale(${cmd.transform.scale})">${el}</g>`
            : el,
        );
        break;
      }
      case "image": {
        // A `data:` URL of percent-encoded SVG: nothing in it closes the attribute.
        out.push(
          `<image href="${cmd.href.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}" x="${cmd.x}" y="${cmd.y}" width="${cmd.w}" height="${cmd.h}"${cmd.alpha !== undefined ? ` opacity="${cmd.alpha}"` : ""}/>`,
        );
        break;
      }
      case "poly": {
        out.push(
          `<polygon points="${esc(String(cmd.points))}" fill="${esc(cmd.fill)}" transform="translate(${cmd.tx} ${cmd.ty}) rotate(${cmd.rotateDeg})"/>`,
        );
        break;
      }
      case "circle": {
        out.push(
          `<circle cx="${cmd.cx}" cy="${cmd.cy}" r="${cmd.r}" fill="${esc(cmd.fill)}"${cmd.stroke ? ` stroke="${esc(cmd.stroke)}" stroke-width="${cmd.strokeWidth ?? 1}"` : ""}/>`,
        );
        break;
      }
      case "text": {
        if (cmd.knockout) {
          const w = approxTextWidth(cmd.text, cmd.size, cmd.font) + cmd.knockout.padX * 2;
          const left =
            cmd.anchor === "middle"
              ? cmd.x - w / 2
              : cmd.anchor === "end"
                ? cmd.x - w + cmd.knockout.padX
                : cmd.x - cmd.knockout.padX;
          out.push(
            `<rect x="${left}" y="${cmd.y - cmd.knockout.height + 4}" width="${w}" height="${cmd.knockout.height}" fill="${esc(cmd.knockout.color)}"/>`,
          );
        }
        const attrs = [
          `font-size="${cmd.size}"`,
          `font-family="${fontOf(cmd.font)}"`,
          cmd.weight ? `font-weight="${cmd.weight}"` : "",
          `fill="${esc(cmd.color)}"`,
          cmd.alpha !== undefined ? `fill-opacity="${cmd.alpha}"` : "",
          cmd.anchor === "middle" ? `text-anchor="middle"` : "",
          cmd.anchor === "end" ? `text-anchor="end"` : "",
          cmd.rotateDeg ? `transform="rotate(${cmd.rotateDeg} ${cmd.x} ${cmd.y})"` : "",
        ]
          .filter(Boolean)
          .join(" ");
        // The halo is a SEPARATE stroke-only copy underneath rather than
        // `paint-order="stroke"` on one element: paint-order is SVG 2, and a
        // reader that ignores it would stroke 4px over 11px glyphs and render
        // the label unreadable. Two elements say the same thing everywhere.
        if (cmd.halo) {
          out.push(
            `<text x="${cmd.x}" y="${cmd.y}" ${attrs.replace(`fill="${esc(cmd.color)}"`, 'fill="none"')} stroke="${esc(cmd.halo.color)}" stroke-width="${cmd.halo.width}" stroke-linejoin="round">${esc(cmd.text)}</text>`,
          );
        }
        out.push(`<text x="${cmd.x}" y="${cmd.y}" ${attrs}>${esc(cmd.text)}</text>`);
        break;
      }
      case "hit": {
        // Transparent, not `none`: an unpainted fill takes no pointer events.
        out.push(
          `<rect class="bd-row" data-field="${esc(cmd.field)}" x="${cmd.x}" y="${cmd.y}" width="${cmd.w}" height="${cmd.h}" fill="transparent"/>`,
        );
        break;
      }
      case "link": {
        // A new tab, as the canvas's ↗ opens one — the reader keeps the page.
        // A sibling diagram's page opens in place, as the canvas's file link
        // swaps the diagram on show.
        out.push(
          `<a class="bd-link" href="${esc(cmd.href)}"${cmd.sameTab ? "" : ' target="_blank" rel="noopener noreferrer"'}><title>${esc(cmd.title)}</title>` +
            `<rect x="${cmd.x}" y="${cmd.y}" width="${cmd.w}" height="${cmd.h}" rx="${cmd.r}" fill="transparent"/></a>`,
        );
        break;
      }
    }
  }
  if (openTag !== null) out.push("</g>");
  // One defs block, first: a `url(#…)` may be resolved before the element that
  // defines it in some readers, and putting them all up front costs nothing.
  if (defs.length) out.unshift(`<defs>${defs.join("")}</defs>`);
  return out.join("\n");
}
