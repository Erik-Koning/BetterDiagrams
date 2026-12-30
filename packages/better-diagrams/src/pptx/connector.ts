/**
 * connector.ts — a line's route as a PowerPoint connector.
 *
 * A connector (`p:cxnSp`) glued to two shapes is drawn from its OWN geometry
 * until one of those shapes moves; only then does PowerPoint re-route it,
 * from the connection sites it is glued to. So the geometry written here has
 * to draw where the picture's line actually runs, or the slide shows a
 * different line from the PNG until someone nudges a box.
 *
 * The connector presets are fixed paths in a box from its top-left corner to
 * its bottom-right, with adjust values placing the elbows:
 *
 *   straightConnector1  (0,0) → (w,h)
 *   bentConnector2      → (w,0) → (w,h)                          one elbow
 *   bentConnector3      → (x1,0) → (x1,h) → (w,h)                adj1 = x1/w
 *   bentConnector4      → (x1,0) → (x1,y2) → (w,y2) → (w,h)      adj1, adj2 = y2/h
 *   bentConnector5      → (x1,0) → (x1,y2) → (x3,y2) → (x3,h) → (w,h)
 *   curvedConnector2    (0,0) ~ (w,h), leaving across, arriving down
 *   curvedConnector3    (0,0) ~ (x2,h/2) ~ (w,h), leaving and arriving across
 *
 * Every one of them leaves along its box's x axis. A route that leaves
 * vertically is the same preset turned a quarter (`rot`), and a route that
 * runs leftwards or upwards is the preset mirrored (`flipH`/`flipV`) — the
 * eight orientations a square has. The adjust values are then the route's
 * own elbows read back into the preset's box. A route none of them can draw
 * — a loop back to its own box, a polyline with more than four elbows, a
 * line through waypoints at angles — keeps its exact path as custom geometry,
 * on a plain shape (`lineXml`): PowerPoint calls a file damaged, and blanks
 * the slide, when a connector has geometry that isn't a preset.
 */
import type { Pt, Seg } from "./path";
import { emu } from "./xml";

export interface ConnectorGeometry {
  /** The preset, or null for custom geometry (`custom`). */
  prst: string | null;
  adj?: Record<string, number>;
  /** The UNROTATED box (`a:off`/`a:ext`), in EMU. */
  x: number;
  y: number;
  w: number;
  h: number;
  rot: 0 | 90;
  flipH: boolean;
  flipV: boolean;
  /** Custom geometry: the route, in EMU, when no preset draws it. */
  custom?: Seg[];
}

/**
 * The smallest box side an elbow can be measured against. A route that goes
 * out and comes back level (a U from one side of a box to the same side of
 * the box below) has no width at all, and an adjust value is a fraction of
 * the width — so a flat box gets one point of it, the width PowerPoint gives
 * such a connector itself. It moves the end by half a point and keeps every
 * adjust value well inside a 32-bit integer.
 */
const MIN_SIDE = 12700;

/**
 * How far off level a run may be and still count as level: a thousandth of
 * the line, and never more than a quarter of a point, which nobody can see. A
 * route's ends come from boxes measured in fractions of a pixel, and a run a
 * hair off is still an elbow's.
 */
function levelWithin(pts: readonly Pt[]): number {
  const span = (of: (p: Pt) => number) => (pts.length ? Math.max(...pts.map(of)) - Math.min(...pts.map(of)) : 0);
  return Math.min(3175, Math.max(2, Math.max(span((p) => p.x), span((p) => p.y)) / 1000));
}

const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

/**
 * The corners of a route the picture drew as a polyline — straight segments,
 * with each corner rounded by a quadratic, which `parsePath` has turned into
 * the equivalent cubic. A curve with nowhere to bend to, such as the end of a
 * line that runs straight out of its group and on to a box right under it, is
 * one more straight segment. Null when any piece is a true curve.
 */
export function polylineVertices(segs: readonly Seg[]): Pt[] | null {
  const pts: Pt[] = [];
  let cur: Pt | null = null;
  for (const s of segs) {
    if (s.op === "Z") return null;
    if (s.op === "M") {
      if (pts.length) return null; // a second subpath is no single line
      pts.push(s.p);
    } else if (s.op === "L") {
      pts.push(s.p);
    } else {
      if (!cur) return null;
      // A quadratic's control point, recovered from either cubic handle: if
      // the two disagree this was a real cubic, not a rounded corner.
      const q1 = { x: cur.x + 1.5 * (s.c1.x - cur.x), y: cur.y + 1.5 * (s.c1.y - cur.y) };
      const q2 = { x: s.p.x + 1.5 * (s.c2.x - s.p.x), y: s.p.y + 1.5 * (s.c2.y - s.p.y) };
      const tol = Math.max(1, Math.hypot(s.p.x - cur.x, s.p.y - cur.y) * 1e-3);
      if (near(q1.x, q2.x, tol) && near(q1.y, q2.y, tol)) pts.push(q1, s.p);
      else if (straight(cur, s.c1, s.c2, s.p, 1)) pts.push(s.p);
      else return null;
    }
    cur = s.op === "M" || s.op === "L" || s.op === "C" ? s.p : cur;
  }
  return simplify(pts);
}

/** Drop repeated points and points lying on the straight run between their neighbours. */
function simplify(pts: Pt[]): Pt[] {
  const within = levelWithin(pts) / 2;
  const out: Pt[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && near(last.x, p.x, 1) && near(last.y, p.y, 1)) continue;
    out.push(p);
    while (out.length >= 3) {
      const [a, b, c] = out.slice(-3) as [Pt, Pt, Pt];
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      const len = Math.hypot(c.x - a.x, c.y - a.y) || 1;
      const between = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) >= 0;
      if (Math.abs(cross) / len <= within && between) out.splice(out.length - 2, 1);
      else break;
    }
  }
  return out;
}

interface Frame {
  rot: 0 | 90;
  flipH: boolean;
  flipV: boolean;
  /** Centre of the box, and its unrotated size. */
  cx: number;
  cy: number;
  w: number;
  h: number;
}

/**
 * The orientation that puts the preset's start on `p0` and its end on `pn`,
 * leaving along the world axis `rot` names (0: across, 90: down).
 */
function frameFor(p0: Pt, pn: Pt, rot: 0 | 90): Frame {
  const dx = pn.x - p0.x;
  const dy = pn.y - p0.y;
  const cx = (p0.x + pn.x) / 2;
  const cy = (p0.y + pn.y) / 2;
  // Turned a quarter, the box's x runs down the page and its y runs right
  // to left: (u, v) → (−v, u) about the centre.
  return rot === 0
    ? { rot, flipH: dx < 0, flipV: dy < 0, cx, cy, w: Math.abs(dx), h: Math.abs(dy) }
    : { rot, flipH: dy < 0, flipV: dx > 0, cx, cy, w: Math.abs(dy), h: Math.abs(dx) };
}

/** A world point in the frame's own unflipped, unrotated coordinates (0..w, 0..h). */
function toLocal(f: Frame, p: Pt): Pt {
  const ox = p.x - f.cx;
  const oy = p.y - f.cy;
  // Undo the rotation, then the flips.
  const [dx, dy] = f.rot === 0 ? [ox, oy] : [oy, -ox];
  const u = dx + f.w / 2;
  const v = dy + f.h / 2;
  return { x: f.flipH ? f.w - u : u, y: f.flipV ? f.h - v : v };
}

/** Give a flat side the minimum length, keeping the box centred where it was. */
function widen(f: Frame, side: "w" | "h"): Frame {
  return f[side] >= MIN_SIDE ? f : { ...f, [side]: MIN_SIDE };
}

function placed(f: Frame, prst: string, adj?: Record<string, number>): ConnectorGeometry {
  return {
    prst,
    ...(adj ? { adj } : {}),
    x: emu(f.cx - f.w / 2),
    y: emu(f.cy - f.h / 2),
    w: emu(f.w),
    h: emu(f.h),
    rot: f.rot,
    flipH: f.flipH,
    flipV: f.flipV,
  };
}

const pct = (part: number, whole: number) => Math.round((part / whole) * 100000);

/** An adjust value PowerPoint will take: a 32-bit integer. */
const fits = (adj: Record<string, number>) =>
  Object.values(adj).every((v) => Number.isFinite(v) && Math.abs(v) < 2_000_000_000);

/**
 * The connector for a route given in slide EMU. Never fails: whatever no
 * preset can draw comes back as custom geometry.
 *
 * `elbow` draws a straight run that is level or plumb as an elbow connector
 * (`bentConnector3`, its elbows meeting halfway) rather than a straight one:
 * it looks the same, and when either end's shape is moved PowerPoint
 * re-routes it as an elbow — the org-chart line a hierarchy is drawn with.
 */
export function connectorFor(segs: readonly Seg[], opts: { elbow?: boolean } = {}): ConnectorGeometry {
  const custom = (): ConnectorGeometry => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const s of segs) {
      if (s.op === "Z") continue;
      for (const p of s.op === "C" ? [s.c1, s.c2, s.p] : [s.p]) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
    }
    if (!Number.isFinite(minX)) minX = minY = maxX = maxY = 0;
    return { prst: null, x: emu(minX), y: emu(minY), w: emu(maxX - minX), h: emu(maxY - minY), rot: 0, flipH: false, flipV: false, custom: [...segs] };
  };

  const vertices = polylineVertices(segs);
  if (vertices && vertices.length >= 2) {
    const p0 = vertices[0]!;
    const pn = vertices[vertices.length - 1]!;
    const tol = levelWithin(vertices);
    if (vertices.length === 2) {
      const level = near(p0.y, pn.y, tol);
      if (opts.elbow && (level || near(p0.x, pn.x, tol))) return placed(widen(frameFor(p0, pn, level ? 0 : 90), "w"), "bentConnector3", { adj1: 50000 });
      return placed(frameFor(p0, pn, 0), "straightConnector1");
    }
    const axisAligned = vertices.every((p, i) => i === 0 || near(p.x, vertices[i - 1]!.x, tol) || near(p.y, vertices[i - 1]!.y, tol));
    if (!axisAligned || vertices.length > 6) return custom();
    const firstAcross = Math.abs(vertices[1]!.x - p0.x) >= Math.abs(vertices[1]!.y - p0.y);
    const rot: 0 | 90 = firstAcross ? 0 : 90;
    let f = frameFor(p0, pn, rot);
    const elbows = vertices.length - 2;
    if (elbows === 1) return placed(f, "bentConnector2");
    // Widen only the sides an adjust value is a fraction of.
    f = widen(f, "w");
    if (elbows >= 3) f = widen(f, "h");
    const local = vertices.map((p) => toLocal(f, p));
    const adj: Record<string, number> =
      elbows === 2
        ? { adj1: pct(local[1]!.x, f.w) }
        : elbows === 3
          ? { adj1: pct(local[1]!.x, f.w), adj2: pct(local[2]!.y, f.h) }
          : { adj1: pct(local[1]!.x, f.w), adj2: pct(local[2]!.y, f.h), adj3: pct(local[3]!.x, f.w) };
    return fits(adj) ? placed(f, `bentConnector${elbows + 1}`, adj) : custom();
  }

  // A single curve: PowerPoint's curved connectors leave and arrive along an
  // axis, which is how the picture's floating curves leave a box's side.
  const body = segs.filter((s) => s.op !== "M");
  const start = segs[0];
  const curve = body[0];
  if (body.length !== 1 || start?.op !== "M" || curve?.op !== "C") return custom();
  const p0 = start.p;
  const pn = curve.p;
  // The curve between two level boxes, say.
  if (straight(p0, curve.c1, curve.c2, pn)) return placed(frameFor(p0, pn, 0), "straightConnector1");
  const t0 = curve.c1.x !== p0.x || curve.c1.y !== p0.y ? sub(curve.c1, p0) : sub(curve.c2, p0);
  const t1 = curve.c2.x !== pn.x || curve.c2.y !== pn.y ? sub(pn, curve.c2) : sub(pn, curve.c1);
  const leavesAcross = Math.abs(t0.x) >= Math.abs(t0.y);
  const arrivesAcross = Math.abs(t1.x) >= Math.abs(t1.y);
  const f0 = frameFor(p0, pn, leavesAcross ? 0 : 90);
  // The tangents in the preset's own frame: both presets leave along +x.
  const dir = (t: Pt) => sub(toLocal(f0, add(p0, t)), toLocal(f0, p0));
  const lt0 = dir(t0);
  const lt1 = dir(t1);
  if (lt0.x <= 0) return custom();
  if (leavesAcross === arrivesAcross) {
    // Leaving and arriving along the same axis: the S (or the C, when it
    // arrives travelling back) of curvedConnector3, its bulge at x2.
    const f = widen(f0, "w");
    const x2 = bulgeX(f, p0, curve);
    const adj = { adj1: pct(x2, f.w) };
    return fits(adj) && (lt1.x > 0 || x2 > f.w || x2 < 0) ? placed(f, "curvedConnector3", adj) : custom();
  }
  // Turning a quarter on the way: curvedConnector2, arriving along +y.
  return lt1.y > 0 && f0.w > 0 && f0.h > 0 ? placed(f0, "curvedConnector2") : custom();
}

/** Whether a curve's handles lie on its chord, near enough: it is a straight line, and is written as one. */
function straight(p0: Pt, c1: Pt, c2: Pt, pn: Pt, within = MIN_SIDE): boolean {
  const chord = sub(pn, p0);
  const length = Math.hypot(chord.x, chord.y);
  const offChord = (p: Pt) => Math.abs((p.x - p0.x) * chord.y - (p.y - p0.y) * chord.x) / (length || 1);
  return length > 0 && Math.max(offChord(c1), offChord(c2)) <= Math.max(within, length * 0.002);
}

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });

/**
 * Where curvedConnector3 should turn (its x2, in the frame): the point on the
 * route where it runs straight up or down — for an S its middle, for a C the
 * far point of its bulge.
 */
function bulgeX(f: Frame, p0: Pt, c: Extract<Seg, { op: "C" }>): number {
  const [a, b, d, e] = [toLocal(f, p0), toLocal(f, c.c1), toLocal(f, c.c2), toLocal(f, c.p)].map((p) => p.x) as [number, number, number, number];
  // x'(t) of the cubic is a quadratic At² + Bt + C; its roots are where it turns.
  const A = 3 * (-a + 3 * b - 3 * d + e);
  const B = 6 * (a - 2 * b + d);
  const C = 3 * (b - a);
  const roots: number[] = [];
  if (Math.abs(A) < 1e-9) {
    if (Math.abs(B) > 1e-9) roots.push(-C / B);
  } else {
    const disc = B * B - 4 * A * C;
    if (disc >= 0) roots.push((-B + Math.sqrt(disc)) / (2 * A), (-B - Math.sqrt(disc)) / (2 * A));
  }
  const xAt = (t: number) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * d + t ** 3 * e;
  const inside = roots.filter((t) => t > 0.02 && t < 0.98).sort((m, n) => Math.abs(m - 0.5) - Math.abs(n - 0.5));
  return xAt(inside[0] ?? 0.5);
}
