/**
 * charts.ts — a frame whose boxes stand where their values say.
 *
 * A quadrant, a Wardley map, a journey map and a service blueprint are one
 * thing drawn four ways: a frame with something running across it and
 * something running up it. A node of kind `chart` says what (`axes`), and a
 * box inside says its value on each (`at`). Each axis is one of two:
 *
 *   - a SCALE, a number from `min` to `max` (0 to 1 unless told), which may be
 *     marked off in named stages (`bands` that say `until`);
 *   - BANDS, named columns or rows, each as big as what stands in it.
 *
 * A box's place follows from its values and from nothing else, as an event's
 * on a task's edge does (`attached.ts`): however the chart is moved, resized
 * or rewritten its boxes are on their values. `x` and `y` are written out for
 * whoever reads the file, and worked out again on reading. Going the other
 * way, a box somebody drags takes the value of where it was put
 * (`chart-edit.ts`).
 *
 * Everything drawn of a chart besides its boxes is a list of areas, lines and
 * words (`chartMarks`), so the canvas, a picture and a slide show the same.
 */
import { isGlyphKind } from "./schema";
import { CAPTION_GAP, captionSize } from "./shapes";
import { approxTextWidth, ellipsise, wrapText } from "./text";

export const CHART_KIND = "chart";
export const isChartKind = (kind: unknown): boolean => kind === CHART_KIND;

export const CHART_USES = ["quadrant", "wardley", "journey", "blueprint"] as const;
export type ChartUse = (typeof CHART_USES)[number];

export interface ChartBand {
  name: string;
  /** On a scale: where this stage ends. Bands of which none says so are columns or rows, not a scale. */
  until?: number;
  /** A line along its far side, with these words on it ("Line of visibility"). */
  line?: string;
  /** Its boxes are joined by a curve, each as high as its `at.level`. */
  curve?: boolean;
  /** `#rrggbb` */
  color?: string;
}

export interface ChartAxis {
  /** What it measures or lists. */
  label?: string;
  /** Words at its low end and its high end. */
  from?: string;
  to?: string;
  /** A scale's numbers. Given, they are written along it. */
  min?: number;
  max?: number;
  bands?: ChartBand[];
}

export interface ChartAxes {
  /** Which ready-made chart it started as. */
  use?: ChartUse;
  x: ChartAxis;
  y: ChartAxis;
  /** The four corners' names: top left, top right, bottom left, bottom right. */
  quadrants?: string[];
}

/** A box's values: a number on a scale, a band's name on bands. */
export interface ChartAt {
  x?: number | string;
  y?: number | string;
  /** How high in a row with a curve, 0 to 1. */
  level?: number;
}

const HEX = /^#[0-9a-f]{6}$/i;
const PAINS = "#fb7185";
const IDEAS = "#34d399";
const FEELING = "#38bdf8";
const STAGES = ["Before", "During", "After"].map((name) => ({ name }));

export const CHART_AXES_KEYS: readonly string[] = ["use", "x", "y", "quadrants"];
export const CHART_AXIS_KEYS: readonly string[] = ["label", "from", "to", "min", "max", "bands"];
export const CHART_BAND_KEYS: readonly string[] = ["name", "until", "line", "curve", "color"];
export const CHART_AT_KEYS: readonly string[] = ["x", "y", "level"];

/** The ready-made axes, for a chart that names one and leaves the rest out. */
export const CHART_PRESETS: Readonly<Record<ChartUse, ChartAxes>> = /* @__PURE__ */ (() => ({
  quadrant: { use: "quadrant" as const, x: { from: "Low", to: "High" }, y: { from: "Low", to: "High" } },
  wardley: {
    use: "wardley" as const,
    x: {
      label: "Evolution",
      bands: [{ name: "Genesis", until: 0.175 }, { name: "Custom built", until: 0.4 }, { name: "Product (+rental)", until: 0.7 }, { name: "Commodity (+utility)" }],
    },
    y: { label: "Value chain", from: "Invisible", to: "Visible" },
  },
  journey: {
    use: "journey" as const,
    x: { bands: STAGES },
    y: {
      bands: [
        { name: "Doing" },
        { name: "Thinking" },
        { name: "Feeling", curve: true, color: FEELING },
        { name: "Pains", color: PAINS },
        { name: "Ideas", color: IDEAS },
      ],
    },
  },
  blueprint: {
    use: "blueprint" as const,
    x: { bands: STAGES },
    y: {
      bands: [
        { name: "Evidence" },
        { name: "Customer", line: "Line of interaction" },
        { name: "Front of stage", line: "Line of visibility" },
        { name: "Back of stage", line: "Line of internal interaction" },
        { name: "Support" },
      ],
    },
  },
}))();

/** How big a chart is that doesn't say. */
export function chartSize(axes: unknown): { w: number; h: number } {
  return validateAxes(axes).use === "wardley" ? { w: 980, h: 620 } : { w: 720, h: 540 };
}

// ─── Reading ─────────────────────────────────────────────────────────────────

const text = (v: unknown): string | undefined => {
  if (typeof v !== "string" && typeof v !== "number") return undefined;
  const s = String(v).trim();
  return s || undefined;
};
const number = (v: unknown): number | undefined => {
  const n = typeof v === "string" && v.trim() ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
};
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function readBands(raw: unknown, lo: number, hi: number): ChartBand[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const taken = new Set<string>();
  const bands = raw.flatMap((item): ChartBand[] => {
    const said: Record<string, unknown> = isObject(item) ? item : { name: item };
    const given = text(said.name) ?? text(said.label);
    if (!given) return [];
    let name = given;
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${given} ${i}`;
    taken.add(name.toLowerCase());
    const until = number(said.until);
    const line = text(said.line);
    const color = typeof said.color === "string" && HEX.test(said.color.trim()) ? said.color.trim().toLowerCase() : undefined;
    return [{ name, ...(until === undefined ? {} : { until }), ...(line ? { line } : {}), ...(said.curve === true ? { curve: true } : {}), ...(color ? { color } : {}) }];
  });
  if (!bands.length) return undefined;
  if (!bands.some((b) => b.until !== undefined)) return bands;
  // A scale's stages, in order, the last to its end; one that says no end shares the room to the next that does.
  let from = lo;
  const out: ChartBand[] = [];
  bands.forEach((band, i) => {
    if (i === bands.length - 1) {
      const { until: _until, ...last } = band;
      out.push(last);
      return;
    }
    const nextSaid = bands.slice(i).findIndex((b, k) => b.until !== undefined && i + k < bands.length - 1);
    const end = nextSaid < 0 ? hi : bands[i + nextSaid].until!;
    const steps = nextSaid < 0 ? bands.length - i : nextSaid + 1;
    const until = tidyNumber(Math.min(hi, Math.max(from, band.until ?? from + (end - from) / steps)), hi - lo);
    out.push({ ...band, until });
    from = until;
  });
  return out;
}

function readAxis(raw: unknown): ChartAxis {
  if (typeof raw === "string" || typeof raw === "number") return { label: String(raw) };
  if (Array.isArray(raw)) return readAxis({ bands: raw });
  if (!isObject(raw)) return {};
  const [label, from, to] = [text(raw.label), text(raw.from), text(raw.to)];
  let [min, max] = [number(raw.min), number(raw.max)];
  if ((min ?? 0) >= (max ?? 1)) min = max = undefined;
  const bands = readBands(raw.bands, min ?? 0, max ?? 1);
  return {
    ...(label ? { label } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(min === undefined ? {} : { min }),
    ...(max === undefined ? {} : { max }),
    ...(bands ? { bands } : {}),
  };
}

/** What a chart says runs across it and up it. One of `CHART_USES` by name, or `use` with some of it said, takes the rest from there. */
export function validateAxes(raw: unknown): ChartAxes {
  const said = typeof raw === "string" ? { use: raw } : isObject(raw) ? raw : {};
  const word = typeof said.use === "string" ? said.use.trim().toLowerCase() : "";
  const use = (CHART_USES as readonly string[]).includes(word) ? (word as ChartUse) : undefined;
  const base = use ? CHART_PRESETS[use] : undefined;
  const names = Array.isArray(said.quadrants) ? said.quadrants.slice(0, 4).map((q) => text(q) ?? "") : [];
  return {
    ...(use ? { use } : {}),
    x: said.x === undefined && base ? structuredCopy(base.x) : readAxis(said.x),
    y: said.y === undefined && base ? structuredCopy(base.y) : readAxis(said.y),
    ...(names.some(Boolean) ? { quadrants: [...names, "", "", "", ""].slice(0, 4) } : {}),
  };
}

const structuredCopy = (axis: ChartAxis): ChartAxis => ({ ...axis, ...(axis.bands ? { bands: axis.bands.map((b) => ({ ...b })) } : {}) });

/** What a box says its values are. Whether the chart has them is `chartPlan`'s to see. */
export function validateAt(raw: unknown): ChartAt | undefined {
  const said = Array.isArray(raw) ? { x: raw[0], y: raw[1] } : raw;
  if (!isObject(said)) return undefined;
  const value = (v: unknown): number | string | undefined => (typeof v === "number" ? (Number.isFinite(v) ? v : undefined) : text(v));
  const [x, y, level] = [value(said.x), value(said.y), number(said.level)];
  if (x === undefined && y === undefined && level === undefined) return undefined;
  return {
    ...(x === undefined ? {} : { x }),
    ...(y === undefined ? {} : { y }),
    ...(level === undefined ? {} : { level: Math.min(1, Math.max(0, Math.round(level * 100) / 100)) }),
  };
}

// ─── Values ──────────────────────────────────────────────────────────────────

/** Named columns or rows, rather than a scale. */
export const isBanded = (axis: ChartAxis): boolean => !!axis.bands?.length && !axis.bands.some((b) => b.until !== undefined);
export const scaleOf = (axis: ChartAxis): { min: number; max: number } => ({ min: axis.min ?? 0, max: axis.max ?? 1 });

/** To a thousandth of the whole scale, which is finer than a pixel. */
function tidyNumber(value: number, span: number): number {
  const step = 10 ** Math.floor(Math.log10(Math.abs(span) / 500 || 1));
  return Number((Math.round(value / step) * step).toPrecision(8));
}

/** The band a value names: in any case, or by how its name starts when only one does. */
export function bandNamed(bands: readonly ChartBand[] | undefined, value: unknown): number {
  if (!bands || (typeof value !== "string" && typeof value !== "number")) return -1;
  const word = String(value).trim().toLowerCase();
  if (!word) return -1;
  const whole = bands.findIndex((b) => b.name.toLowerCase() === word);
  if (whole >= 0) return whole;
  const starts = bands.flatMap((b, i) => (b.name.toLowerCase().startsWith(word) || word.startsWith(b.name.toLowerCase()) ? [i] : []));
  return starts.length === 1 ? starts[0] : -1;
}

/** Where along a scale a value is, 0 to 1: a number, or the middle of the stage it names. Undefined when it says neither. */
export function alongScale(axis: ChartAxis, value: unknown): number | undefined {
  const { min, max } = scaleOf(axis);
  const n = number(value);
  if (n !== undefined) return Math.min(1, Math.max(0, (n - min) / (max - min)));
  const at = bandNamed(axis.bands, value);
  if (at < 0) return undefined;
  const from = at ? axis.bands![at - 1].until! : min;
  return ((from + (axis.bands![at].until ?? max)) / 2 - min) / (max - min);
}

/** What a chart can't place a value by, in words, or null: for the checks and the editor. */
export function valueProblem(axis: ChartAxis, value: unknown): "missing" | "unknown" | "outside" | null {
  if (value === undefined) return "missing";
  if (isBanded(axis)) return bandNamed(axis.bands, value) < 0 ? "unknown" : null;
  const n = number(value);
  if (n === undefined) return bandNamed(axis.bands, value) < 0 ? "unknown" : null;
  const { min, max } = scaleOf(axis);
  return n < min || n > max ? "outside" : null;
}

// ─── The plan: where everything stands ───────────────────────────────────────

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface ChartSection {
  name: string;
  /** From the chart's corner. */
  from: number;
  size: number;
}
export interface ChartFrame {
  label?: string;
  w: number;
  h: number;
  axes?: ChartAxes;
}
export interface ChartBox extends Rect {
  id: string;
  kind?: string;
  label?: string;
  at?: ChartAt;
  /** It has no place yet: it goes after the others in its cell. */
  fresh?: boolean;
}
export interface ChartPlan {
  /** The frame, as big as it is or as what is in it needs. */
  w: number;
  h: number;
  plot: Rect;
  cols: ChartSection[];
  rows: ChartSection[];
  /** Each box's corner in the frame. */
  places: Map<string, { x: number; y: number }>;
  /** Each box's value in the frame, where a crowd moved the box off it. */
  marks: Map<string, { x: number; y: number }>;
  /** The curve of each row that has one: its row, and its boxes' middles from left to right. */
  curves: Array<{ row: number; points: Array<{ x: number; y: number }> }>;
  strips: { title: number; heads: number; words: number; ticks: number; names: number; left: { words: number; ticks: number; names: number } };
}

/** The room a box takes in a cell: a dot's, with its name under it. */
function roomOf(n: ChartBox): { w: number; h: number; under: number } {
  if (!n.label?.trim() || !n.kind || !isGlyphKind(n.kind)) return { w: n.w, h: n.h, under: 0 };
  const name = captionSize(n.label);
  return { w: Math.max(n.w, name.w), h: n.h, under: name.h + CAPTION_GAP };
}

const PAD = 20;
const TITLE = 46;
const ROW_HEAD = 124;
const COL_MIN = 176;
const ROW_MIN = 76;
const CURVE_MIN = 140;
/** Round what stands in a cell, and between two there. */
const CELL_PAD = 16;
const CELL_GAP = 10;
/** Over and under a curve's highest and lowest point: room for a name. */
const CURVE_PAD = 34;
const PLOT_MIN = 200;
const HEAD_FONT = 12;
const HEAD_PITCH = 15;
const LINE_FONT = 10.5;

/** Share a length out: each at least what it needs, and past that as even as they come. */
function shareOut(needs: readonly number[], length: number): number[] {
  const total = needs.reduce((a, b) => a + b, 0);
  if (length <= total) return needs.map((n) => Math.ceil(n));
  let level = 0;
  let open = needs.map((_, i) => i);
  for (;;) {
    const fixed = needs.reduce((sum, n, i) => (open.includes(i) ? sum : sum + n), 0);
    level = (length - fixed) / open.length;
    const over = open.filter((i) => needs[i] > level);
    if (!over.length) break;
    open = open.filter((i) => !over.includes(i));
  }
  const out = needs.map((n) => Math.floor(Math.max(n, level)));
  out[out.length - 1] += Math.round(length - out.reduce((a, b) => a + b, 0));
  return out;
}

const sectionsOf = (bands: readonly ChartBand[], sizes: readonly number[], start: number): ChartSection[] => {
  let at = start;
  return bands.map((b, i) => {
    const section = { name: b.name, from: at, size: sizes[i] };
    at += sizes[i];
    return section;
  });
};

const wordsOn = (axis: ChartAxis) => !!(axis.label || axis.from || axis.to);
const ticksOn = (axis: ChartAxis) => axis.min !== undefined || axis.max !== undefined;

/** Everything about how a chart of this size with these boxes is set out. */
export function chartPlan(frame: ChartFrame, boxes: readonly ChartBox[]): ChartPlan {
  const axes = frame.axes ?? validateAxes(undefined);
  const [xBands, yBands] = [isBanded(axes.x), isBanded(axes.y)];
  const inBands = (n: ChartBox, axis: "x" | "y") => Math.max(0, bandNamed(axes[axis].bands, n.at?.[axis]));
  const curved = (row: number) => yBands && !!axes.y.bands![row]?.curve;

  // The strips round the plot: names and words, on the sides that have them.
  // A line with words on it says them under its row's name, clear of what stands in the row.
  const lined = yBands ? Math.max(0, ...axes.y.bands!.map((b) => (b.line ? approxTextWidth(b.line, LINE_FONT, "sans") + 24 : 0))) : 0;
  const left = {
    words: !yBands && wordsOn(axes.y) ? 24 : 0,
    ticks: !yBands && ticksOn(axes.y) ? 34 : 0,
    names: yBands ? Math.max(ROW_HEAD, Math.ceil(lined)) : axes.y.bands?.length ? 96 : 0,
  };
  const words = !xBands && wordsOn(axes.x) ? 24 : 0;
  const ticks = !xBands && ticksOn(axes.x) ? 18 : 0;
  const names = !xBands && axes.x.bands?.length ? 22 : 0;
  const title = frame.label?.trim() ? TITLE : PAD;
  const plotX = PAD + left.words + left.ticks + left.names;

  // What stands in each cell, in the order it stands there now, new ones last.
  const cells = new Map<string, ChartBox[]>();
  boxes.forEach((n) => {
    const key = `${xBands ? inBands(n, "x") : ""}|${yBands ? inBands(n, "y") : ""}`;
    const list = cells.get(key);
    if (list) list.push(n);
    else cells.set(key, [n]);
  });
  const across = (key: string) => curved(Number(key.split("|")[1])) || !yBands;
  for (const [key, list] of cells) {
    const along = across(key) ? (n: ChartBox) => n.x + n.w / 2 : (n: ChartBox) => n.y + n.h / 2;
    const order = new Map(list.map((n, i) => [n.id, i]));
    list.sort((a, b) => Number(!!a.fresh) - Number(!!b.fresh) || (a.fresh ? 0 : along(a) - along(b)) || order.get(a.id)! - order.get(b.id)!);
  }

  const colNeeds = (axes.x.bands ?? []).map((_, c) =>
    Math.max(
      COL_MIN,
      ...[...cells].flatMap(([key, list]) => {
        if (Number(key.split("|")[0]) !== c) return [];
        if (across(key) && yBands) return [list.reduce((sum, n) => sum + roomOf(n).w + CELL_GAP, 0) + CELL_PAD];
        return list.map((n) => roomOf(n).w + 2 * CELL_PAD);
      }),
    ),
  );
  const rowNeeds = (axes.y.bands ?? []).map((band, r) =>
    Math.max(
      band.curve ? CURVE_MIN : ROW_MIN,
      ...[...cells].flatMap(([key, list]) => {
        if (Number(key.split("|")[1]) !== r || !yBands) return [];
        if (band.curve || !xBands) return list.map((n) => n.h + (band.curve ? 2 * CURVE_PAD : 2 * CELL_PAD + 2 * roomOf(n).under));
        return [list.reduce((sum, n) => sum + n.h + roomOf(n).under + CELL_GAP, 0) - CELL_GAP + 2 * CELL_PAD];
      }),
    ),
  );
  const biggest = { w: Math.max(0, ...boxes.map((n) => n.w)), h: Math.max(0, ...boxes.map((n) => n.h)) };
  const plotW = Math.max(frame.w - plotX - PAD, xBands ? colNeeds.reduce((a, b) => a + b, 0) : Math.max(PLOT_MIN, biggest.w + 2 * CELL_PAD));
  const colSizes = xBands ? shareOut(colNeeds, plotW) : [];
  const headLines = xBands ? Math.max(1, ...axes.x.bands!.map((b, i) => wrapText(b.name, HEAD_FONT, "sans", colSizes[i] - 16, 2).length)) : 0;
  const heads = xBands ? headLines * HEAD_PITCH + 17 : 0;
  const plotY = title + heads;
  const foot = PAD + words + ticks + names;
  const plotH = Math.max(frame.h - plotY - foot, yBands ? rowNeeds.reduce((a, b) => a + b, 0) : Math.max(PLOT_MIN, biggest.h + 2 * CELL_PAD));
  const plot = { x: plotX, y: plotY, w: plotW, h: plotH };

  const stages = (axis: ChartAxis, start: number, size: number, up: boolean): ChartSection[] => {
    const { min, max } = scaleOf(axis);
    let from = min;
    return (axis.bands ?? []).map((b) => {
      const until = b.until ?? max;
      const [a, z] = [(from - min) / (max - min), (until - min) / (max - min)];
      from = until;
      return { name: b.name, from: Math.round(up ? start + size * (1 - z) : start + size * a), size: Math.round(size * (z - a)) };
    });
  };
  const cols = xBands ? sectionsOf(axes.x.bands!, colSizes, plot.x) : stages(axes.x, plot.x, plot.w, false);
  const rows = yBands ? sectionsOf(axes.y.bands!, shareOut(rowNeeds, plotH), plot.y) : stages(axes.y, plot.y, plot.h, true);

  // The boxes.
  const places = new Map<string, { x: number; y: number }>();
  const marks = new Map<string, { x: number; y: number }>();
  const put = (n: ChartBox, cx: number, cy: number) => places.set(n.id, { x: Math.round(cx - n.w / 2), y: Math.round(cy - n.h / 2) });
  const within = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  if (xBands && yBands) {
    for (const [key, list] of cells) {
      const [c, r] = key.split("|").map(Number);
      const [col, row] = [cols[c], rows[r]];
      if (curved(r)) {
        const slot = col.size / list.length;
        list.forEach((n, i) => put(n, col.from + slot * (i + 0.5), levelY(row, n.at?.level ?? 0.5)));
        continue;
      }
      let y = row.from + (row.size - (list.reduce((sum, n) => sum + n.h + roomOf(n).under + CELL_GAP, 0) - CELL_GAP)) / 2;
      for (const n of list) {
        put(n, col.from + col.size / 2, y + n.h / 2);
        y += n.h + roomOf(n).under + CELL_GAP;
      }
    }
  } else {
    const taken: Rect[] = [];
    for (const n of boxes) {
      const col = xBands ? cols[inBands(n, "x")] : { from: plot.x, size: plot.w };
      const row = yBands ? rows[inBands(n, "y")] : { from: plot.y, size: plot.h };
      const vx = xBands ? 0.5 : (alongScale(axes.x, n.at?.x) ?? 0.5);
      const vy = yBands ? (axes.y.bands![inBands(n, "y")]?.curve ? undefined : 0.5) : 1 - (alongScale(axes.y, n.at?.y) ?? 0.5);
      const want = { x: col.from + col.size * vx, y: vy === undefined ? levelY(row, n.at?.level ?? 0.5) : row.from + row.size * vy };
      const fit = (x: number, y: number) => ({ x: within(x, col.from + n.w / 2 + 4, col.from + col.size - n.w / 2 - 4), y: within(y, row.from + n.h / 2 + 4, row.from + row.size - n.h / 2 - 4) });
      const room = roomOf(n);
      const clear = (p: { x: number; y: number }) => taken.every((t) => p.x + room.w / 2 + 6 <= t.x || t.x + t.w + 6 <= p.x - room.w / 2 || p.y + n.h / 2 + room.under + 4 <= t.y || t.y + t.h + 4 <= p.y - n.h / 2);
      let spot = fit(want.x, want.y);
      if (!clear(spot)) {
        search: for (let reach = 8; reach <= 480; reach += 8) {
          for (let turn = 0; turn < 16; turn++) {
            const angle = ((turn % 2 ? -1 : 1) * Math.ceil(turn / 2) * Math.PI) / 8 + Math.PI / 2;
            const p = fit(want.x + reach * Math.cos(angle), want.y + reach * Math.sin(angle));
            if (!clear(p)) continue;
            spot = p;
            break search;
          }
        }
      }
      put(n, spot.x, spot.y);
      taken.push({ x: spot.x - room.w / 2, y: spot.y - n.h / 2, w: room.w, h: n.h + room.under });
      // Its value, where that isn't under the box itself.
      if (Math.abs(spot.x - want.x) > n.w / 2 + 2 || Math.abs(spot.y - want.y) > n.h / 2 + 2) marks.set(n.id, { x: Math.round(want.x), y: Math.round(want.y) });
    }
  }

  const middle = (n: ChartBox) => ({ x: places.get(n.id)!.x + n.w / 2, y: places.get(n.id)!.y + n.h / 2 });
  const curves = rows.flatMap((_, r) => {
    if (!curved(r)) return [];
    const points = boxes.filter((n) => inBands(n, "y") === r).map(middle).sort((a, b) => a.x - b.x);
    return points.length > 1 ? [{ row: r, points }] : [];
  });
  return {
    w: plot.x + plot.w + PAD,
    h: plot.y + plot.h + foot,
    plot,
    cols,
    rows,
    places,
    marks,
    curves,
    strips: { title, heads, words, ticks, names, left },
  };
}

const levelY = (row: { from: number; size: number }, level: number) => row.from + CURVE_PAD + (row.size - 2 * CURVE_PAD) * (1 - level);

/** The values of a place in the chart: what a box is worth whose middle is put there. */
export function valuesAt(axes: ChartAxes, plan: ChartPlan, point: { x: number; y: number }): ChartAt {
  const { plot, cols, rows } = plan;
  const sectionAt = (sections: readonly ChartSection[], v: number) => {
    const at = sections.findIndex((s) => v < s.from + s.size);
    return at < 0 ? sections.length - 1 : at;
  };
  const value = (axis: ChartAxis, along: number) => {
    const { min, max } = scaleOf(axis);
    return tidyNumber(min + Math.min(1, Math.max(0, along)) * (max - min), max - min);
  };
  const row = isBanded(axes.y) ? sectionAt(rows, point.y) : -1;
  const band = row >= 0 ? rows[row] : undefined;
  return {
    x: isBanded(axes.x) ? cols[sectionAt(cols, point.x)].name : value(axes.x, (point.x - plot.x) / plot.w),
    y: band ? band.name : value(axes.y, 1 - (point.y - plot.y) / plot.h),
    ...(band && axes.y.bands![row].curve
      ? { level: Math.min(1, Math.max(0, Math.round((1 - (point.y - band.from - CURVE_PAD) / (band.size - 2 * CURVE_PAD)) * 100) / 100)) }
      : {}),
  };
}

// ─── What is drawn ───────────────────────────────────────────────────────────

/** Where a chart's title starts, and its size. */
export const CHART_TITLE = { x: PAD, y: 30, size: 14 };
/** How strongly a band's own colour is laid over it. */
export const CHART_WASH = 0.09;

/** The head of an axis's arrow, as a path. */
export function chartArrow(x1: number, y1: number, x2: number, y2: number): string {
  const length = Math.hypot(x2 - x1, y2 - y1) || 1;
  const [ux, uy] = [(x2 - x1) / length, (y2 - y1) / length];
  const at = (along: number, across: number) => `${Math.round((x2 + ux * along - uy * across) * 10) / 10} ${Math.round((y2 + uy * along + ux * across) * 10) / 10}`;
  return `M ${at(6, 0)} L ${at(-3, 4)} L ${at(-3, -4)} Z`;
}

/** A curve of `chartMarks`, moved: its path is pairs of numbers and nothing else. */
export function shiftPath(d: string, dx: number, dy: number): string {
  let across = false;
  return d.replace(/-?\d+(\.\d+)?/g, (v) => {
    across = !across;
    return String(Math.round((Number(v) + (across ? dx : dy)) * 10) / 10);
  });
}

/** The parts a chart is drawn in; each surface gives them its own colours. */
export type ChartMark =
  | ({ kind: "area"; tone: "plot" | "head"; color?: string } & Rect)
  | { kind: "line"; tone: "grid" | "axis" | "strong"; x1: number; y1: number; x2: number; y2: number; dash?: [number, number]; arrow?: boolean; color?: string }
  | {
      kind: "text";
      tone: "strong" | "dim";
      x: number;
      y: number;
      text: string;
      size: number;
      weight?: number;
      anchor?: "start" | "middle" | "end";
      rotateDeg?: number;
      color?: string;
    }
  | { kind: "curve"; d: string; color?: string };

/** A band's name on the canvas: where it is, for one to be renamed there. */
export interface ChartHead extends Rect {
  axis: "x" | "y";
  index: number;
  name: string;
}

export function chartHeads(axes: ChartAxes, plan: ChartPlan): ChartHead[] {
  const { plot, cols, rows, strips } = plan;
  const xBands = isBanded(axes.x);
  return [
    ...cols.map((c, index) => ({ axis: "x" as const, index, name: c.name, x: c.from, w: c.size, ...(xBands ? { y: plot.y - strips.heads, h: strips.heads } : { y: plot.y + plot.h, h: strips.names }) })),
    ...rows.map((r, index) => ({ axis: "y" as const, index, name: r.name, y: r.from, h: r.size, x: plot.x - strips.left.names, w: strips.left.names })),
  ];
}

/** A smooth line through points in order from left to right, flat at each crest. */
function smooth(points: ReadonlyArray<{ x: number; y: number }>): string {
  const r = (v: number) => Math.round(v * 10) / 10;
  const slope = points.map((p, i) => {
    const [a, b] = [points[i - 1], points[i + 1]];
    if (!a || !b || (p.y - a.y) * (b.y - p.y) <= 0) return 0;
    return (b.y - a.y) / Math.max(1, b.x - a.x);
  });
  return points
    .map((p, i) => {
      if (!i) return `M ${r(p.x)} ${r(p.y)}`;
      const a = points[i - 1];
      const third = (p.x - a.x) / 3;
      return `C ${r(a.x + third)} ${r(a.y + slope[i - 1] * third)} ${r(p.x - third)} ${r(p.y - slope[i] * third)} ${r(p.x)} ${r(p.y)}`;
    })
    .join(" ");
}

/** Round numbers along a scale, five or so. */
function tickValues({ min, max }: { min: number; max: number }): number[] {
  const rough = (max - min) / 5;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * size).find((s) => s >= rough)!;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step / 1e6; v += step) out.push(Number(v.toPrecision(10)));
  return out;
}

/**
 * Everything of a chart but its boxes and its title, from its corner, back to
 * front. Sizes and places are the drawing's; what colour each is, is the
 * surface's own.
 */
export function chartMarks(axes: ChartAxes, plan: ChartPlan): ChartMark[] {
  const { plot, cols, rows, strips } = plan;
  const [xBands, yBands] = [isBanded(axes.x), isBanded(axes.y)];
  const [right, bottom] = [plot.x + plot.w, plot.y + plot.h];
  const out: ChartMark[] = [];
  out.push({ kind: "area", tone: "plot", ...plot });
  if (yBands) {
    out.push({ kind: "area", tone: "head", x: plot.x - strips.left.names, y: plot.y, w: strips.left.names, h: plot.h });
    rows.forEach((r, i) => {
      const { color } = axes.y.bands![i];
      if (color) out.push({ kind: "area", tone: "head", color, x: plot.x - strips.left.names, y: r.from, w: strips.left.names + plot.w, h: r.size });
    });
  }
  if (xBands) {
    out.push({ kind: "area", tone: "head", x: plot.x, y: plot.y - strips.heads, w: plot.w, h: strips.heads });
    cols.forEach((c, i) => {
      const { color } = axes.x.bands![i];
      if (color) out.push({ kind: "area", tone: "head", color, x: c.from, y: plot.y - strips.heads, w: c.size, h: strips.heads + plot.h });
    });
  }

  // The lines between bands or stages, and a quadrant's cross.
  const [top, start] = [plot.y - strips.heads, yBands ? plot.x - strips.left.names : plot.x];
  cols.slice(1).forEach((c) => out.push({ kind: "line", tone: "grid", x1: c.from, y1: xBands ? top : plot.y, x2: c.from, y2: bottom, ...(xBands ? {} : { dash: [4, 4] as [number, number] }) }));
  rows.forEach((r, i) => {
    const band = axes.y.bands![i];
    const y = yBands ? r.from + r.size : r.from;
    if (i === rows.length - 1 && !band.line) return;
    if (band.line) {
      out.push({ kind: "line", tone: "strong", x1: start, y1: y, x2: right, y2: y, dash: [7, 5] });
      out.push({ kind: "text", tone: "dim", x: start + 12, y: y - 6, text: band.line, size: LINE_FONT });
    } else out.push({ kind: "line", tone: "grid", x1: start, y1: y, x2: right, y2: y, ...(yBands ? {} : { dash: [4, 4] as [number, number] }) });
  });
  if (!xBands && !yBands && (axes.quadrants || axes.use === "quadrant")) {
    const [mx, my] = [Math.round(plot.x + plot.w / 2), Math.round(plot.y + plot.h / 2)];
    out.push({ kind: "line", tone: "grid", x1: mx, y1: plot.y, x2: mx, y2: bottom });
    out.push({ kind: "line", tone: "grid", x1: plot.x, y1: my, x2: right, y2: my });
    axes.quadrants?.forEach((name, i) => {
      if (!name) return;
      const [cx, cy] = [i % 2 ? mx : plot.x, i > 1 ? my : plot.y];
      out.push({ kind: "text", tone: "dim", x: cx + 12, y: cy + 22, text: ellipsise(name, 13, "sans", plot.w / 2 - 24), size: 13, weight: 600 });
    });
  }

  // The axes themselves, for a scale; the frame of the table, for bands.
  if (!xBands) out.push({ kind: "line", tone: "axis", x1: plot.x, y1: bottom, x2: right + 6, y2: bottom, arrow: true });
  if (!yBands) out.push({ kind: "line", tone: "axis", x1: plot.x, y1: bottom, x2: plot.x, y2: plot.y - 6, arrow: true });
  if (xBands) out.push({ kind: "line", tone: "axis", x1: start, y1: plot.y, x2: right, y2: plot.y });
  if (yBands) out.push({ kind: "line", tone: "axis", x1: plot.x, y1: top, x2: plot.x, y2: bottom });

  for (const head of chartHeads(axes, plan)) {
    const banded = head.axis === "x" ? xBands : yBands;
    const color = axes[head.axis].bands![head.index].color;
    const lines = wrapText(head.name, banded ? HEAD_FONT : 11, "sans", head.w - (head.axis === "x" ? 16 : 20), head.axis === "x" ? (banded ? 2 : 1) : 3);
    const y0 = head.y + head.h / 2 - ((lines.length - 1) * HEAD_PITCH) / 2 + 4;
    lines.forEach((line, i) =>
      out.push({
        kind: "text",
        tone: banded ? "strong" : "dim",
        x: head.axis === "x" ? head.x + head.w / 2 : head.x + 12,
        y: Math.round(y0 + i * HEAD_PITCH),
        text: line,
        size: banded ? HEAD_FONT : 11,
        ...(banded ? { weight: 600 } : {}),
        ...(head.axis === "x" ? { anchor: "middle" as const } : {}),
        ...(color ? { color } : {}),
      }),
    );
  }

  // A scale's numbers and words, outside the names of its stages.
  if (strips.ticks) {
    const { min, max } = scaleOf(axes.x);
    for (const v of tickValues({ min, max })) out.push({ kind: "text", tone: "dim", x: Math.round(plot.x + ((v - min) / (max - min)) * plot.w), y: bottom + strips.names + 13, text: String(v), size: 10.5, anchor: "middle" });
  }
  if (strips.left.ticks) {
    const { min, max } = scaleOf(axes.y);
    for (const v of tickValues({ min, max })) out.push({ kind: "text", tone: "dim", x: plot.x - strips.left.names - 7, y: Math.round(bottom - ((v - min) / (max - min)) * plot.h) + 4, text: String(v), size: 10.5, anchor: "end" });
  }
  const say = (axis: ChartAxis, length: number, place: (along: number) => { x: number; y: number }, rotateDeg?: number) => {
    const turn = rotateDeg === undefined ? {} : { rotateDeg };
    const ends = (axis.from ? approxTextWidth(axis.from, 11, "sans") + 12 : 0) + (axis.to ? approxTextWidth(axis.to, 11, "sans") + 12 : 0);
    if (axis.from) out.push({ kind: "text", tone: "dim", ...place(0), text: axis.from, size: 11, ...turn });
    if (axis.label) out.push({ kind: "text", tone: "strong", ...place(0.5), text: ellipsise(axis.label, 12, "sans", Math.max(40, length - 2 * Math.max(ends / 2, 0))), size: 12, weight: 600, anchor: "middle", ...turn });
    if (axis.to) out.push({ kind: "text", tone: "dim", ...place(1), text: axis.to, size: 11, anchor: "end", ...turn });
  };
  if (strips.words) say(axes.x, plot.w, (t) => ({ x: Math.round(plot.x + plot.w * t), y: bottom + strips.names + strips.ticks + 18 }));
  if (strips.left.words) say(axes.y, plot.h, (t) => ({ x: PAD + 12, y: Math.round(bottom - plot.h * t) }), -90);

  // What bands list, in the corner their names leave free.
  if (yBands) {
    const corner = [xBands && axes.x.label ? `${axes.x.label} →` : "", axes.y.label ? `${axes.y.label} ↓` : ""].filter(Boolean);
    const room = strips.heads ? Math.floor(strips.heads / 14) : 0;
    corner.slice(0, room).forEach((line, i, all) =>
      out.push({ kind: "text", tone: "dim", x: plot.x - strips.left.names + 12, y: plot.y - 8 - (all.length - 1 - i) * 13, text: ellipsise(line, 10.5, "sans", ROW_HEAD - 20), size: 10.5 }),
    );
  } else if (xBands && axes.x.label) {
    out.push({ kind: "text", tone: "dim", x: right, y: top - 7, text: axes.x.label, size: 10.5, anchor: "end" });
  }

  for (const { row, points } of plan.curves) {
    const { color } = axes.y.bands![row];
    out.push({ kind: "line", tone: "grid", x1: plot.x, y1: Math.round(rows[row].from + rows[row].size / 2), x2: right, y2: Math.round(rows[row].from + rows[row].size / 2), dash: [2, 5] });
    out.push({ kind: "curve", d: smooth(points), ...(color ? { color } : {}) });
  }
  return out;
}

// ─── In a document ───────────────────────────────────────────────────────────

interface ChartNodeLike extends Rect {
  id: string;
  kind: string;
  label?: string;
  parentId?: string | null;
  attached?: unknown;
  outside?: unknown;
  axes?: ChartAxes;
  at?: ChartAt;
}

/** The boxes that stand on a chart's values: its children, less what sits on an edge or beside it. */
export const chartBoxes = <N extends ChartNodeLike>(nodes: readonly N[], chartId: string): N[] => nodes.filter((n) => n.parentId === chartId && !n.attached && !n.outside);

/** Whether a document has a chart with anything in it. */
export const hasCharts = (nodes: ReadonlyArray<Pick<ChartNodeLike, "kind">>): boolean => nodes.some((n) => isChartKind(n.kind));

/** Values in full, by the chart's own names and numbers: a stage named on a scale is its middle, and what the chart hasn't got is left as it was said. */
function settledAt(axes: ChartAxes, plan: ChartPlan, node: ChartNodeLike, fresh: boolean): ChartAt {
  const middle = plan.places.get(node.id)!;
  const drawn = valuesAt(axes, plan, fresh ? { x: middle.x + node.w / 2, y: middle.y + node.h / 2 } : { x: node.x + node.w / 2, y: node.y + node.h / 2 });
  const said = node.at ?? {};
  const one = (which: "x" | "y") => {
    const axis = axes[which];
    const value = said[which];
    if (value === undefined) return drawn[which]!;
    if (isBanded(axis)) {
      const at = bandNamed(axis.bands, value);
      return at < 0 ? value : axis.bands![at].name;
    }
    const { min, max } = scaleOf(axis);
    const along = alongScale(axis, value);
    return along === undefined ? value : number(value) !== undefined ? number(value)! : tidyNumber(min + along * (max - min), max - min);
  };
  const [x, y] = [one("x"), one("y")];
  const row = isBanded(axes.y) ? bandNamed(axes.y.bands, y) : -1;
  return { x, y, ...(row >= 0 && axes.y.bands![row].curve ? { level: said.level ?? (said.y === undefined ? drawn.level : undefined) ?? 0.5 } : {}) };
}

/**
 * Put every box of every chart on its values, and make each chart big enough
 * for what stands in it. A box with no value takes the value of where it is;
 * one with no place either (`fresh`), the middle. The same array when nothing
 * changes.
 */
export function settleCharts<N extends ChartNodeLike>(nodes: readonly N[], fresh?: ReadonlySet<string>): N[] {
  const charts = nodes.filter((n) => isChartKind(n.kind));
  if (!charts.length && !nodes.some((n) => n.at)) return nodes as N[];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const depth = (n: N) => {
    let d = 0;
    for (let at = n.parentId; at && d < 100; at = byId.get(at)?.parentId) d += 1;
    return d;
  };
  // From the inside out: a chart on a chart is a box of the one it is on.
  for (const { id } of [...charts].sort((a, b) => depth(b) - depth(a))) {
    const chart = byId.get(id)!;
    const axes = chart.axes ?? validateAxes(undefined);
    const boxes = nodes.flatMap((n) => (n.parentId === id && !n.attached && !n.outside ? [byId.get(n.id)!] : []));
    const read = () => boxes.map((n) => ({ id: n.id, kind: n.kind, label: n.label, x: n.x, y: n.y, w: n.w, h: n.h, at: byId.get(n.id)!.at, ...(fresh?.has(n.id) ? { fresh: true } : {}) }));
    // Once for what the values are, again for where that puts everything.
    let plan = chartPlan({ ...chart, axes }, read());
    for (const n of boxes) byId.set(n.id, { ...n, at: settledAt(axes, plan, n, !!fresh?.has(n.id)) });
    plan = chartPlan({ ...chart, axes }, read());
    for (const n of boxes) byId.set(n.id, { ...byId.get(n.id)!, ...plan.places.get(n.id)! });
    byId.set(id, { ...chart, axes, w: plan.w, h: plan.h });
  }
  const inChart = new Set(charts.map((c) => c.id));
  let changed = false;
  const out = nodes.map((n) => {
    let next = byId.get(n.id)!;
    if (next.at && (!next.parentId || !inChart.has(next.parentId) || next.attached || next.outside)) {
      const { at: _at, ...free } = next;
      next = free as N;
    }
    if (next.axes && !isChartKind(next.kind)) {
      const { axes: _axes, ...plain } = next;
      next = plain as N;
    }
    if (next === n || JSON.stringify(next) === JSON.stringify(n)) return n;
    changed = true;
    return next;
  });
  return changed ? out : (nodes as N[]);
}

const near = (a: number, b: number) => Math.abs(a - b) < 1;
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * What an edit made each box of a chart worth. One it moved, or put on the
 * chart, takes the value of where it is; one whose value it changed has that;
 * and when the chart itself was resized, or its axes changed, every box keeps
 * what it had. The same array when nobody's value changed.
 */
export function readCharts<N extends ChartNodeLike>(before: readonly N[], after: readonly N[]): N[] {
  const charts = after.filter((n) => isChartKind(n.kind));
  if (!charts.length) return after as N[];
  const was = new Map(before.map((n) => [n.id, n]));
  const worth = new Map<string, ChartAt>();
  for (const chart of charts) {
    const old = was.get(chart.id);
    const known = !!old && isChartKind(old.kind);
    const axes = chart.axes ?? validateAxes(undefined);
    const resized = known && (!near(old.w, chart.w) || !near(old.h, chart.h));
    const redrawn = known && !same(old.axes, axes);
    // Read off the chart as it was on the screen when the box was let go of.
    const drawnAs = known && !redrawn;
    let plan: ChartPlan | undefined;
    for (const n of chartBoxes(after, chart.id)) {
      // One the canvas has not measured yet has no middle to read.
      if (!Number.isFinite(n.x + n.w + n.y + n.h)) continue;
      const prior = was.get(n.id);
      const here = !!prior && prior.parentId === chart.id;
      const still = here && near(prior.x + prior.w / 2, n.x + n.w / 2) && near(prior.y + prior.h / 2, n.y + n.h / 2);
      if (n.at && (!prior || !same(prior.at, n.at) || (here && (resized || redrawn || still)))) continue;
      plan ??= chartPlan({ ...(drawnAs ? old : chart), axes }, drawnAs ? chartBoxes(before, chart.id) : chartBoxes(after, chart.id));
      worth.set(n.id, valuesAt(axes, plan, { x: n.x + n.w / 2, y: n.y + n.h / 2 }));
    }
  }
  return worth.size ? after.map((n) => (worth.has(n.id) ? { ...n, at: worth.get(n.id) } : n)) : (after as N[]);
}

/** What a copy is worth: a step further along each scale, or back from the end of one, and in the same column, row and level. */
export function besideOnChart(axes: ChartAxes | undefined, at: ChartAt): ChartAt {
  const step = (axis: ChartAxis | undefined, value: number | string | undefined, by: number) => {
    if (!axis || typeof value !== "number" || isBanded(axis)) return value;
    const { min, max } = scaleOf(axis);
    const next = value + by * (max - min);
    return tidyNumber(next > max || next < min ? value - by * (max - min) : next, max - min);
  };
  return { ...at, x: step(axes?.x, at.x, 0.04), y: step(axes?.y, at.y, -0.06) };
}

/** Whether a line joins two places on one chart and nobody pinned its ends: drawn straight, it goes from middle to middle. */
export function aimedOnChart(
  edge: { start?: { auto?: boolean }; end?: { auto?: boolean } } | undefined,
  source: { at?: ChartAt; parentId?: string | null } | undefined,
  target: { at?: ChartAt; parentId?: string | null } | undefined,
): boolean {
  return !!source?.at && !!target?.at && (source.parentId ?? null) === (target.parentId ?? null) && !(edge?.start && !edge.start.auto) && !(edge?.end && !edge.end.auto);
}
