/**
 * shapes.ts — C4-style node silhouettes, as SVG path data.
 *
 * One generator produces ABSOLUTE-coordinate paths for a given box, so the
 * on-screen node (viewBox sized to the node, 1:1 units — no stretch, no
 * distorted circles) and the Canvas2D/SVG exporters draw byte-identical
 * geometry. This is the same parity discipline as `floatingEdgeGeometry`.
 *
 * Shapes:
 *   card          — the default rounded rectangle (screen renders it in CSS;
 *                   the path exists for the exporters)
 *   person        — C4 actor: head circle over a round-shouldered body
 *   cylinder      — data store: elliptical lid over a barrel
 *   pipe          — queue/bus AND flow-chart terminator: stadium ends
 *   diamond       — flow-chart decision
 *   parallelogram — flow-chart input/output
 *
 * and the rest of `NODE_SHAPES`, which contract/shapes.ts describes.
 */
import type { NodeShape } from "./registry-types";
import { approxTextWidth, wrapText, type TextFont } from "../contract/text";
import { runsVerticallyAt, type EdgeGeometry } from "../contract/geometry";
import { alignedWords, type EndMarks, type LabelAlign } from "../contract/line-ends";
import {
  cubeDepth,
  cylinderLidRadius,
  documentWave,
  folderTab,
  gateHollow,
  noteFold,
  octagonCut,
  parallelogramSkew,
  personHeadRadius,
  pipeEndRadius,
  roundedRadius,
  shapeInsets,
  SUBROUTINE_BAR,
} from "../contract/shapes";

export interface Silhouette {
  /** The filled+stroked outline. May contain multiple subpaths. */
  body: string;
  /** Optional stroke-only detail (the cylinder's inner lid arc). */
  detail?: string;
  /**
   * Optional mark drawn in the shape's own ink at full strength: a gateway's
   * cross, plus or ring, the dot of an end, the heavy ring round it. `fill`
   * says whether it is a filled patch or a stroke of `width`.
   */
  mark?: { d: string; fill: boolean; width: number };
  /** The outline's own weight, where it is not the usual hairline: an end's heavy ring. */
  weight?: number;
  /**
   * The outline is not drawn: the shape is its icon and nothing else.
   * `body` is still the node's box, rounded — what a selection or a lit
   * path rings, so an icon can be seen to be picked.
   */
  bare?: boolean;
  /** The outline is this instead, over nothing: a remark's bracket. `body` is still the node's box. */
  open?: string;
  /** Extra top inset the node content needs to clear the shape. */
  contentTop: number;
  /**
   * Extra bottom inset, for a shape that narrows at the foot as well as the
   * head. Centred text sits midway between the two insets, so a shape that
   * set only `contentTop` would centre its label below its middle.
   */
  contentBottom: number;
  /** Extra horizontal inset (the pipe's rounded ends eat into the box). */
  contentInlinePad: number;
}

/**
 * A line along the foot of a rounded box, `fraction` of its width and cut to
 * its corners: how far along a task is. Empty when there is nothing to show.
 */
export function footBarPath(box: { x: number; y: number; w: number; h: number }, radius: number, fraction: number, height = 4): string {
  const r = Math.max(height, Math.min(radius, box.w / 2, box.h / 2));
  const top = box.y + box.h - height;
  const foot = box.y + box.h;
  // Where the band's upper edge meets the corner's arc, and where a cut across the arc lands on it.
  const inset = r - Math.sqrt(r * r - (r - height) ** 2);
  const across = Math.min(1, Math.max(0, fraction)) * box.w;
  const onArc = (fromSide: number) => foot - r + Math.sqrt(r * r - (r - fromSide) ** 2);
  if (across <= inset) return "";
  const left = box.x + inset;
  const x = box.x + across;
  const start = `M ${left} ${top}`;
  if (across < r) return `${start} H ${x} V ${onArc(across)} A ${r} ${r} 0 0 1 ${left} ${top} Z`;
  const back = `H ${box.x + r} A ${r} ${r} 0 0 1 ${left} ${top} Z`;
  const rest = box.w - across;
  if (rest >= r) return `${start} H ${x} V ${foot} ${back}`;
  const right = box.x + box.w - r;
  return rest <= inset
    ? `${start} H ${box.x + box.w - inset} A ${r} ${r} 0 0 1 ${right} ${foot} ${back}`
    : `${start} H ${x} V ${onArc(rest)} A ${r} ${r} 0 0 1 ${right} ${foot} ${back}`;
}

export function silhouettePath(
  shape: NodeShape,
  x: number,
  y: number,
  w: number,
  h: number,
  /**
   * The plain card's corner. Only the card shape has one to set — a cylinder
   * or a person is curved by its own geometry — and it is a parameter because
   * marketing mode rounds cards harder (12px, matching `--as-radius` under
   * `.as-root--marketing`) while the editor's own CSS handles that case with
   * a border-radius the export has no access to.
   */
  opts: { radius?: number } = {},
): Silhouette {
  // The room each outline leaves for text is the contract's: validation
  // measures a wrapped card inside the same insets (`wrappedNodeHeight`).
  const insets = shapeInsets(shape, w, h);
  const room = { contentTop: insets.top, contentBottom: insets.bottom, contentInlinePad: insets.inline };
  switch (shape) {
    case "person": {
      const headR = personHeadRadius(w, h);
      const cx = x + w / 2;
      const bodyTop = y + headR * 1.55;
      const r = Math.min(10, (h - (bodyTop - y)) / 2);
      const body =
        `M ${x + r} ${bodyTop} ` +
        `H ${x + w - r} A ${r} ${r} 0 0 1 ${x + w} ${bodyTop + r} ` +
        `V ${y + h - r} A ${r} ${r} 0 0 1 ${x + w - r} ${y + h} ` +
        `H ${x + r} A ${r} ${r} 0 0 1 ${x} ${y + h - r} ` +
        `V ${bodyTop + r} A ${r} ${r} 0 0 1 ${x + r} ${bodyTop} Z ` +
        // Head as its own subpath — same fill, one shape to the eye.
        `M ${cx - headR} ${y + headR} A ${headR} ${headR} 0 1 1 ${cx + headR} ${y + headR} ` +
        `A ${headR} ${headR} 0 1 1 ${cx - headR} ${y + headR} Z`;
      return { body, ...room };
    }
    case "cylinder": {
      const ry = cylinderLidRadius(h);
      const body =
        `M ${x} ${y + ry} A ${w / 2} ${ry} 0 0 1 ${x + w} ${y + ry} ` +
        `V ${y + h - ry} A ${w / 2} ${ry} 0 0 1 ${x} ${y + h - ry} Z`;
      // The lid's lower arc — the line that makes a cylinder read as one.
      const detail = `M ${x} ${y + ry} A ${w / 2} ${ry} 0 0 0 ${x + w} ${y + ry}`;
      return { body, detail, ...room };
    }
    case "pipe": {
      // Half-circle ends on an ordinary box; past `pipeEndRadius`'s cap the
      // sides run straight between quarter-circle corners.
      const r = pipeEndRadius(w, h);
      const body =
        `M ${x + r} ${y} H ${x + w - r} A ${r} ${r} 0 0 1 ${x + w} ${y + r} ` +
        `V ${y + h - r} A ${r} ${r} 0 0 1 ${x + w - r} ${y + h} ` +
        `H ${x + r} A ${r} ${r} 0 0 1 ${x} ${y + h - r} ` +
        `V ${y + r} A ${r} ${r} 0 0 1 ${x + r} ${y} Z`;
      return { body, ...room };
    }
    case "diamond": {
      const cx = x + w / 2;
      const cy = y + h / 2;
      const body = `M ${cx} ${y} L ${x + w} ${cy} L ${cx} ${y + h} L ${x} ${cy} Z`;
      return { body, ...room };
    }
    case "diamond-cross":
    case "diamond-plus":
    case "diamond-ring":
    case "diamond-event":
    case "diamond-star": {
      // A gateway: the diamond, and inside it the mark that says how many of
      // its paths are taken — one (a cross), all (a plus), any (a ring).
      const cx = x + w / 2;
      const cy = y + h / 2;
      const body = `M ${cx} ${y} L ${x + w} ${cy} L ${cx} ${y + h} L ${x} ${cy} Z`;
      const r = Math.min(w, h) * 0.2;
      if (shape === "diamond-event") {
        // Whichever comes first of the events after it: an event's two rings round a pentagon.
        const five = [0, 1, 2, 3, 4].map((i) => {
          const a = (i * 2 * Math.PI) / 5 - Math.PI / 2;
          return `${i ? "L" : "M"} ${cx + Math.cos(a) * r * 0.62} ${cy + Math.sin(a) * r * 0.62}`;
        });
        const rings = `${circlePath(cx, cy, r * 1.3, r * 1.3)} ${circlePath(cx, cy, r * 1.05, r * 1.05)}`;
        return { body, mark: { d: `${rings} ${five.join(" ")} Z`, fill: false, width: 1.2 }, ...room };
      }
      if (shape === "diamond-star") {
        const k = r * 0.72;
        const d = `M ${cx - r} ${cy} H ${cx + r} M ${cx} ${cy - r} V ${cy + r} M ${cx - k} ${cy - k} L ${cx + k} ${cy + k} M ${cx + k} ${cy - k} L ${cx - k} ${cy + k}`;
        return { body, mark: { d, fill: false, width: Math.max(2, Math.min(w, h) * 0.05) }, ...room };
      }
      const d =
        shape === "diamond-plus"
          ? `M ${cx - r} ${cy} H ${cx + r} M ${cx} ${cy - r} V ${cy + r}`
          : shape === "diamond-cross"
            ? `M ${cx - r * 0.72} ${cy - r * 0.72} L ${cx + r * 0.72} ${cy + r * 0.72} M ${cx + r * 0.72} ${cy - r * 0.72} L ${cx - r * 0.72} ${cy + r * 0.72}`
            : circlePath(cx, cy, r * 0.95, r * 0.95);
      return { body, mark: { d, fill: false, width: Math.max(2, Math.min(w, h) * 0.055) }, ...room };
    }
    case "icon": {
      const r = Math.min(8, w / 4, h / 4);
      const body =
        `M ${x + r} ${y} H ${x + w - r} A ${r} ${r} 0 0 1 ${x + w} ${y + r} ` +
        `V ${y + h - r} A ${r} ${r} 0 0 1 ${x + w - r} ${y + h} ` +
        `H ${x + r} A ${r} ${r} 0 0 1 ${x} ${y + h - r} ` +
        `V ${y + r} A ${r} ${r} 0 0 1 ${x + r} ${y} Z`;
      return { body, bare: true, ...room };
    }
    case "circle":
    case "circle-bold":
    case "circle-heavy":
    case "circle-double": {
      const cx = x + w / 2;
      const cy = y + h / 2;
      const rx = w / 2;
      const ry = h / 2;
      const body = circlePath(cx, cy, rx, ry);
      if (shape === "circle-double") {
        // An event on the way: a second ring just inside the first.
        const gap = Math.max(2.5, Math.min(rx, ry) * 0.16);
        return { body, detail: circlePath(cx, cy, rx - gap, ry - gap), ...room };
      }
      if (shape === "circle-heavy") {
        const heavy = Math.max(2.5, Math.min(rx, ry) * 0.16);
        return { body: circlePath(cx, cy, rx - heavy / 2 + 0.75, ry - heavy / 2 + 0.75), weight: heavy, ...room };
      }
      if (shape === "circle-bold") {
        // The end: a heavy ring round a dot, a state machine's final state
        // and a process model's end event at once.
        const heavy = Math.max(2.5, Math.min(rx, ry) * 0.16);
        const dot = circlePath(cx, cy, rx * 0.5, ry * 0.5);
        // Drawn inside its box, so the heavy stroke stays on the node.
        const ring = circlePath(cx, cy, rx - heavy / 2 + 0.75, ry - heavy / 2 + 0.75);
        return { body: ring, mark: { d: dot, fill: true, width: 0 }, weight: heavy, ...room };
      }
      return { body, ...room };
    }
    case "dot": {
      const [cx, cy] = [x + w / 2, y + h / 2];
      return { body: circlePath(cx, cy, w / 2, h / 2), mark: { d: circlePath(cx, cy, w / 2 - 1, h / 2 - 1), fill: true, width: 0 }, ...room };
    }
    case "square":
      return { body: `M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`, ...room };
    case "heavy": {
      const r = opts.radius ?? 8;
      // Drawn inside its box, so the heavy border stays on the node.
      const by = 1;
      return { body: silhouettePath("card", x + by, y + by, w - 2 * by, h - 2 * by, { radius: r }).body, weight: 3, ...room };
    }
    case "bracket": {
      const arm = Math.min(12, w * 0.12);
      return { body: `M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`, open: `M ${x + arm} ${y} H ${x} V ${y + h} H ${x + arm}`, ...room };
    }
    case "rounded": {
      const r = roundedRadius(w, h);
      const body =
        `M ${x + r} ${y} H ${x + w - r} A ${r} ${r} 0 0 1 ${x + w} ${y + r} ` +
        `V ${y + h - r} A ${r} ${r} 0 0 1 ${x + w - r} ${y + h} ` +
        `H ${x + r} A ${r} ${r} 0 0 1 ${x} ${y + h - r} ` +
        `V ${y + r} A ${r} ${r} 0 0 1 ${x + r} ${y} Z`;
      return { body, ...room };
    }
    case "document": {
      // A sheet of paper: square top, and a foot that curls down on the left
      // and up on the right.
      const wave = documentWave(h);
      const r = Math.min(4, opts.radius ?? 4);
      const by = y + h - wave;
      const body =
        `M ${x + r} ${y} H ${x + w - r} A ${r} ${r} 0 0 1 ${x + w} ${y + r} V ${by} ` +
        `C ${x + w * 0.75} ${by - wave * 2.1}, ${x + w * 0.5} ${by + wave * 0.4}, ${x + w * 0.5} ${by} ` +
        `C ${x + w * 0.5} ${by + wave * 0.4}, ${x + w * 0.25} ${by + wave * 2.1}, ${x} ${by} ` +
        `V ${y + r} A ${r} ${r} 0 0 1 ${x + r} ${y} Z`;
      return { body, ...room };
    }
    case "subroutine": {
      // A predefined process: a plain box whose sides are drawn twice.
      const r = Math.min(4, opts.radius ?? 4);
      const body =
        `M ${x + r} ${y} H ${x + w - r} A ${r} ${r} 0 0 1 ${x + w} ${y + r} ` +
        `V ${y + h - r} A ${r} ${r} 0 0 1 ${x + w - r} ${y + h} ` +
        `H ${x + r} A ${r} ${r} 0 0 1 ${x} ${y + h - r} ` +
        `V ${y + r} A ${r} ${r} 0 0 1 ${x + r} ${y} Z`;
      const detail = `M ${x + SUBROUTINE_BAR} ${y} V ${y + h} M ${x + w - SUBROUTINE_BAR} ${y} V ${y + h}`;
      return { body, detail, ...room };
    }
    case "ellipse":
      return { body: circlePath(x + w / 2, y + h / 2, w / 2, h / 2), ...room };
    case "store": {
      // The two rules a data flow's store is drawn with; its sides stay faint.
      const mark = { d: `M ${x} ${y} H ${x + w} M ${x} ${y + h} H ${x + w}`, fill: false, width: 2 };
      return { body: `M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`, mark, ...room };
    }
    case "folder": {
      const tab = folderTab(w, h);
      const slant = Math.min(8, tab.h);
      const top = y + tab.h;
      const body = `M ${x} ${y} H ${x + tab.w - slant} L ${x + tab.w} ${top} H ${x + w} V ${y + h} H ${x} Z`;
      return { body, detail: `M ${x} ${top} H ${x + tab.w}`, ...room };
    }
    case "cube": {
      const d = cubeDepth(w, h);
      const right = x + w - d;
      const top = y + d;
      const body = `M ${x} ${top} L ${x + d} ${y} H ${x + w} V ${y + h - d} L ${right} ${y + h} H ${x} Z`;
      return { body, detail: `M ${x} ${top} H ${right} V ${y + h} M ${right} ${top} L ${x + w} ${y}`, ...room };
    }
    case "octagon": {
      const c = octagonCut(w, h);
      const body =
        `M ${x + c} ${y} H ${x + w - c} L ${x + w} ${y + c} V ${y + h - c} L ${x + w - c} ${y + h} ` +
        `H ${x + c} L ${x} ${y + h - c} V ${y + c} Z`;
      return { body, ...room };
    }
    case "note": {
      const c = noteFold(w, h);
      const body = `M ${x} ${y} H ${x + w - c} L ${x + w} ${y + c} V ${y + h} H ${x} Z`;
      return { body, detail: `M ${x + w - c} ${y} V ${y + c} H ${x + w}`, ...room };
    }
    case "gate-and": {
      // Flat where its inputs come in, a dome where its output leaves.
      const mid = y + h / 2;
      return { body: `M ${x} ${y + h} V ${mid} A ${w / 2} ${h / 2} 0 0 1 ${x + w} ${mid} V ${y + h} Z`, ...room };
    }
    case "gate-or": {
      // Hollow where its inputs come in, a point where its output leaves.
      const mid = y + h / 2;
      const foot = y + h;
      const cx = x + w / 2;
      // A quadratic's middle is half way to its control point.
      const body =
        `M ${x} ${foot} V ${mid} C ${x} ${y + h * 0.26}, ${x + w * 0.26} ${y + h * 0.08}, ${cx} ${y} ` +
        `C ${x + w * 0.74} ${y + h * 0.08}, ${x + w} ${y + h * 0.26}, ${x + w} ${mid} V ${foot} ` +
        `Q ${cx} ${foot - gateHollow(h) * 2} ${x} ${foot} Z`;
      return { body, ...room };
    }
    case "parallelogram": {
      const skew = parallelogramSkew(w);
      const body = `M ${x + skew} ${y} H ${x + w} L ${x + w - skew} ${y + h} H ${x} Z`;
      return { body, ...room };
    }
    default: {
      const r = opts.radius ?? 8;
      const body =
        `M ${x + r} ${y} H ${x + w - r} A ${r} ${r} 0 0 1 ${x + w} ${y + r} ` +
        `V ${y + h - r} A ${r} ${r} 0 0 1 ${x + w - r} ${y + h} ` +
        `H ${x + r} A ${r} ${r} 0 0 1 ${x} ${y + h - r} ` +
        `V ${y + r} A ${r} ${r} 0 0 1 ${x + r} ${y} Z`;
      return { body, ...room };
    }
  }
}

/** A closed ellipse as two arcs, so `Path2D` and an SVG both take it. */
function circlePath(cx: number, cy: number, rx: number, ry: number): string {
  return `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 1 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 1 ${cx - rx} ${cy} Z`;
}

/**
 * Horizontal offset of the seq badge from the label centre — one formula for
 * the screen, the canvas exporter, and the SVG exporter, so the badge sits in
 * the same place in all three. Approximate metrics (11px mono ≈ 6.4px/char)
 * beat exact-but-divergent ones: parity is the goal.
 */
export function seqBadgeOffset(label: string | undefined): number {
  return label ? (label.length * 6.4) / 2 + 14 : 0;
}

/** The narrowest an edge label wraps to, however short its line. */
const EDGE_LABEL_MIN_WRAP = 72;
/** How wide a label beside an up-and-down line runs before it wraps. */
const EDGE_LABEL_SIDE_WRAP = 160;
const EDGE_LABEL_MAX_LINES = 4;
/** Gap between an up-and-down line and the label beside it. */
const EDGE_LABEL_SIDE_GAP = 8;
/** Line pitch of the small text under a label: `[tech]`, then the date. */
const EDGE_SUBLABEL_PITCH = 11;

/** Where an edge's words go — see `edgeLabelLayout`. */
export interface EdgeLabelLayout {
  /** The label, wrapped. Empty when the edge has none. */
  lines: string[];
  /** x of every line: the centre above a line, the left edge beside one. */
  x: number;
  /** Baseline of each of `lines`, top to bottom. */
  baselines: number[];
  anchor: "middle" | "start" | "end";
  /** Beside an up-and-down line rather than above an across one. */
  beside: boolean;
  /** x and baseline of `[tech]`, then of the date, under the label. */
  subX: number;
  techY: number;
  dateY: number;
  /** The step badge's centre. */
  seq: { cx: number; cy: number };
  /** How far the top line sits above where a one-line label's would. */
  rise: number;
}

/**
 * Where an edge's label, `[tech]`, date and step badge go. One function for
 * the canvas and the exporters, so a wrapped label breaks at the same words
 * on screen and in every image.
 *
 * A label used to be one line centred on the line's midpoint: on a short
 * arrow between neighbouring boxes it ran over both boxes, and on an
 * up-and-down line it sat across the stroke. Now, where the line runs
 * across, the label sits above it, wrapped to the room between the line's
 * ends (never narrower than EDGE_LABEL_MIN_WRAP); where it runs up and down,
 * the label moves beside it, the step badge sitting on the line itself.
 * A one-line label on an across line is exactly where it always was.
 *
 * A line that keeps its words at one end (`aligned`) has them there instead,
 * past what that end draws: see `alignedWords` in contract/line-ends.ts.
 */
export function edgeLabelLayout(
  geo: EdgeGeometry,
  labelT: number,
  text: { label?: string; tech?: boolean | string; date?: boolean | string; seq?: boolean },
  size: number,
  font: TextFont,
  aligned?: { which: LabelAlign; marks: EndMarks },
): EdgeLabelLayout {
  const pitch = Math.round(size * 1.25);
  if (geo.loop) return loopLabelLayout(geo.loop, text, size, font, pitch);
  if (aligned) {
    const { rect: _rect, ...at } = alignedWords(geo, aligned.which, aligned.marks, text, size, font);
    return { ...at, subX: at.x, rise: 0 };
  }
  const { x, y } = geo.label;
  const beside = runsVerticallyAt(geo, labelT);
  const origin = geo.at(0);
  const room = beside
    ? EDGE_LABEL_SIDE_WRAP
    : Math.max(EDGE_LABEL_MIN_WRAP, Math.abs(geo.tip.x - origin.x) - 12);
  const lines = text.label ? wrapText(text.label, size, font, room, EDGE_LABEL_MAX_LINES) : [];

  if (!beside) {
    const rise = Math.max(0, lines.length - 1) * pitch;
    const widest = lines.reduce((a, b) => (b.length > a.length ? b : a), "");
    return {
      lines,
      x: x + (text.seq ? 6 : 0),
      baselines: lines.map((_, i) => y - 5 - rise + i * pitch),
      anchor: "middle",
      beside,
      subX: x,
      techY: y + (lines.length ? 8 : -5),
      dateY: y + (lines.length ? 8 : -5) + (text.tech ? EDGE_SUBLABEL_PITCH : 0),
      seq: { cx: x - seqBadgeOffset(widest), cy: y - 9 },
      rise,
    };
  }

  // Beside: the whole stack — label lines, then [tech], then the date —
  // centred on the label point, starting clear of the line (and of the
  // step badge, which sits on it).
  const left = x + EDGE_LABEL_SIDE_GAP + (text.seq ? 10 : 0);
  const stack =
    lines.length * pitch + (text.tech ? EDGE_SUBLABEL_PITCH : 0) + (text.date ? EDGE_SUBLABEL_PITCH : 0);
  const top = y - stack / 2;
  const baselines = lines.map((_, i) => top + (i + 1) * pitch - Math.round(pitch * 0.25));
  // The small text keeps the label's spacing under it, or starts the stack.
  const afterLabel = baselines.length ? baselines[baselines.length - 1] : top - 2;
  const techY = afterLabel + EDGE_SUBLABEL_PITCH;
  return {
    lines,
    x: left,
    baselines,
    anchor: "start",
    beside,
    subX: left,
    techY,
    dateY: text.tech ? techY + EDGE_SUBLABEL_PITCH : techY,
    seq: { cx: x, cy: y },
    rise: 0,
  };
}

/** Gap between a loop and the words outside it. */
const LOOP_LABEL_GAP = 6;

/**
 * The words of a line that loops back to its own box: outside the loop, on
 * the side the geometry names. Above a loop on the top of its box and under
 * one on the bottom, centred on it; beside one on the left or right. Never
 * wrapped to the loop's own width, which is a few dozen pixels.
 */
function loopLabelLayout(
  loop: NonNullable<EdgeGeometry["loop"]>,
  text: { label?: string; tech?: boolean | string; date?: boolean | string; seq?: boolean },
  size: number,
  font: TextFont,
  pitch: number,
): EdgeLabelLayout {
  const lines = text.label ? wrapText(text.label, size, font, EDGE_LABEL_SIDE_WRAP, EDGE_LABEL_MAX_LINES) : [];
  const subs = (text.tech ? 1 : 0) + (text.date ? 1 : 0);
  const stack = lines.length * pitch + subs * EDGE_SUBLABEL_PITCH;
  const widest = lines.reduce((m, l) => Math.max(m, approxTextWidth(l, size, font)), 0);
  const upright = loop.side === "top" || loop.side === "bottom";
  // The block's top edge, and the x its lines hang from.
  const top =
    loop.side === "top"
      ? loop.y - LOOP_LABEL_GAP - stack
      : loop.side === "bottom"
        ? loop.y + LOOP_LABEL_GAP
        : loop.y - stack / 2;
  const x = upright ? loop.x : loop.side === "right" ? loop.x + LOOP_LABEL_GAP : loop.x - LOOP_LABEL_GAP - widest;
  const baselines = lines.map((_, i) => top + (i + 1) * pitch - Math.round(pitch * 0.25));
  const afterLabel = baselines.length ? baselines[baselines.length - 1] : top - 2;
  const techY = afterLabel + EDGE_SUBLABEL_PITCH;
  return {
    lines,
    x,
    baselines,
    anchor: upright ? "middle" : "start",
    beside: !upright,
    subX: x,
    techY,
    dateY: text.tech ? techY + EDGE_SUBLABEL_PITCH : techY,
    // The step badge rides the loop's outermost point.
    seq: { cx: loop.x, cy: loop.y },
    rise: 0,
  };
}

/**
 * HSL → `#rrggbb`, the CSS conversion done by hand.
 *
 * Colours that reach the exporters have to be canonical hex: the Canvas2D
 * backend applies an alpha by taking the colour apart, and a colour it cannot
 * parse paints at full strength. `hsl()` is legal everywhere else and would
 * look right on screen and in SVG, so the failure would only ever show up in
 * a PNG or a PDF — the two formats nobody re-checks.
 */
function hslToHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

/**
 * Stable colour for a team name — hash the name to a hue, so "Payments" is
 * the same colour on every node, in every session, on screen and in exports,
 * with no registry to maintain. Saturation/lightness are pinned mid-range so
 * every hue stays readable on both the dark and light themes.
 *
 * Returned as hex rather than the `hsl()` it is computed from: the team pill
 * is drawn as a 14% tint with its label in the same hue, so a colour the
 * canvas backend cannot fade turns the pill into a solid blob with invisible
 * text in every raster export.
 */
export function teamColor(team: string): string {
  return stableColor(team);
}

/** One person colour: its step for a light theme and its step for a dark one. */
export interface AssigneeSwatch {
  light: string;
  dark: string;
}

/**
 * The colours people wear on a task graph. A hash-to-hue (what a team pill
 * uses) put two of five people in near-identical greens, so people take
 * slots from a fixed categorical palette instead: the dataviz reference
 * palette's blue, orange, aqua, yellow, magenta, green and violet, each with
 * its light- and dark-surface step. Red is left out on purpose — it is the
 * warn ink of a blocked check, and the reference's closest pair to orange.
 * Validated against the editor's own surfaces (#ffffff, #0b1220): with every
 * pair on screen at once the closest pair sits at ΔE 12.9 light / 9.8 dark,
 * where the hashed hues could land on top of each other. The name on each
 * tab is what identifies a person; the colour helps the eye group them.
 */
export const ASSIGNEE_PALETTE: readonly AssigneeSwatch[] = [
  { light: "#2a78d6", dark: "#3987e5" }, // blue
  { light: "#eb6834", dark: "#d95926" }, // orange
  { light: "#1baf7a", dark: "#199e70" }, // aqua
  { light: "#eda100", dark: "#c98500" }, // yellow
  { light: "#e87ba4", dark: "#d55181" }, // magenta
  { light: "#008300", dark: "#008300" }, // green
  { light: "#4a3aa7", dark: "#9085e9" }, // violet
];

/** A name's own slot — where it lands when nobody else wants it. */
const preferredSlot = (name: string) => nameHash(name) % ASSIGNEE_PALETTE.length;

/** One person's colour with no one else to make room for — its preferred slot. */
export function assigneeSwatch(name: string): AssigneeSwatch {
  return ASSIGNEE_PALETTE[preferredSlot(name)]!;
}

/**
 * Everyone's colour at once, two people never sharing one while the palette
 * lasts. Each takes its preferred slot (a hash of the name), or the next free
 * one when that is taken — resolved in name order, so the answer depends
 * only on WHO is on the plan, never on where they appear. A person keeps
 * their colour as others come and go unless a newcomer wants their slot and
 * sorts first. Past seven people, colours are shared — the names still say
 * who is who.
 */
export function assigneeSwatches(names: Iterable<string>): Map<string, AssigneeSwatch> {
  const out = new Map<string, AssigneeSwatch>();
  const taken = new Set<number>();
  for (const name of [...new Set(names)].sort()) {
    let slot = preferredSlot(name);
    if (taken.size < ASSIGNEE_PALETTE.length) {
      while (taken.has(slot)) slot = (slot + 1) % ASSIGNEE_PALETTE.length;
    }
    taken.add(slot);
    out.set(name, ASSIGNEE_PALETTE[slot]!);
  }
  return out;
}

/**
 * A swatch as one CSS colour: the browser picks the step for the element's
 * `color-scheme`, which the studio root takes from its theme.
 */
export function swatchColor(swatch: AssigneeSwatch): string {
  return `light-dark(${swatch.light}, ${swatch.dark})`;
}

/** "1 pt", "3 pts", "0.5 pts" — a task's estimate, on the card and in exports. */
export function formatPoints(points: number): string {
  return `${points} ${points === 1 ? "pt" : "pts"}`;
}

/** Type size of an assignee tab, px — the canvas CSS and the exporter agree on it. */
export const ASSIGNEE_FONT = 10;
/** Horizontal padding inside a tab, both sides together, plus its border. */
const ASSIGNEE_PAD = 16;
/** Gap between tabs. */
export const ASSIGNEE_GAP = 3;

/** Drawn width of one assignee tab. */
export function assigneeChipWidth(label: string): number {
  return approxTextWidth(label, ASSIGNEE_FONT, "sans") + ASSIGNEE_PAD;
}

/**
 * Which assignee tabs fit along a card's bottom edge, and how many are left
 * for a "+N" tab. Measured with the shared text approximation rather than
 * the DOM, so the canvas and an image export show the same names. The first
 * name always shows — its tab ellipsises if the card is narrower than it.
 */
export function fitChips(names: readonly string[], width: number): { shown: string[]; more: number } {
  const shown: string[] = [];
  let used = 0;
  for (let i = 0; i < names.length; i++) {
    const w = assigneeChipWidth(names[i]!) + (shown.length ? ASSIGNEE_GAP : 0);
    const left = names.length - i - 1;
    // Room for this tab, plus the "+N" tab if any would still be left over.
    const reserve = left ? ASSIGNEE_GAP + assigneeChipWidth(`+${left}`) : 0;
    if (shown.length && used + w + reserve > width) break;
    shown.push(names[i]!);
    used += w;
  }
  return { shown, more: names.length - shown.length };
}

/**
 * A deterministic colour for a name nobody registered — the same input always
 * gives the same hue, on every machine and in every export, with no table to
 * maintain. Saturation and lightness are pinned mid-range so every hue stays
 * readable on both the dark and the light theme.
 *
 * Used for owning-team pills and for infra providers a host never declared:
 * without it every unregistered provider drew in the same grey, so two of
 * them were indistinguishable on the canvas, in the legend, and in the
 * provider toggle.
 */
export function stableColor(name: string): string {
  return hslToHex(nameHash(name) % 360, 0.6, 0.55);
}

/** The string hash behind every name-keyed colour here. */
function nameHash(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h;
}
