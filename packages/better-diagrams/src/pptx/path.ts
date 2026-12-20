/**
 * path.ts — SVG path data, read into the four moves DrawingML draws with.
 *
 * Everything the picture export draws freehand arrives as SVG path data: an
 * icon's strokes on its 24×24 grid, a crow's foot, a gateway's cross, a line's
 * route. DrawingML's custom geometry (`a:custGeom`) speaks moveTo, lnTo,
 * cubicBezTo and close — so every SVG command is reduced to those: H/V to
 * lines, S/T/Q to cubics (a quadratic is exactly a cubic with its control
 * points at two thirds), and an elliptical arc to cubics of a quarter turn or
 * less (`a:arcTo` cannot express an arc's x-axis rotation, and a cubic per
 * quarter is within a fraction of a pixel at any size an icon is drawn).
 */
import { emu } from "./xml";

export interface Pt {
  x: number;
  y: number;
}

/** One absolute move. `C` carries its two control points and its end. */
export type Seg =
  | { op: "M"; p: Pt }
  | { op: "L"; p: Pt }
  | { op: "C"; c1: Pt; c2: Pt; p: Pt }
  | { op: "Z" };

const ARGS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

/** Split path data into commands and their numbers. Arc flags may be written unspaced (`a1 1 0 011 1`). */
function tokenize(d: string): Array<{ cmd: string; args: number[] }> {
  const out: Array<{ cmd: string; args: number[] }> = [];
  const re = /([MmLlHhVvCcSsQqTtAaZz])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;
  let current: { cmd: string; args: number[] } | null = null;
  for (const m of d.matchAll(re)) {
    if (m[1]) {
      current = { cmd: m[1], args: [] };
      out.push(current);
    } else if (current) {
      // An arc's two flags are single digits that need no separator.
      const lower = current.cmd.toLowerCase();
      if (lower === "a") {
        const slot = current.args.length % 7;
        if ((slot === 3 || slot === 4) && m[2]!.length > 1 && /^[01]/.test(m[2]!)) {
          let rest = m[2]!;
          let at = slot;
          while ((at === 3 || at === 4) && rest.length && /^[01]/.test(rest)) {
            current.args.push(Number(rest[0]));
            rest = rest.slice(1);
            at = current.args.length % 7;
          }
          if (rest.length) current.args.push(Number(rest));
          continue;
        }
      }
      current.args.push(Number(m[2]));
    }
  }
  return out;
}

/** Parse SVG path data into absolute segments. Malformed tails are dropped, not thrown. */
export function parsePath(d: string): Seg[] {
  const segs: Seg[] = [];
  let cur: Pt = { x: 0, y: 0 };
  let start: Pt = { x: 0, y: 0 };
  // The reflected control point S and T need: the previous cubic's or
  // quadratic's second control, else the current point.
  let lastC2: Pt | null = null;
  let lastQ: Pt | null = null;
  const quad = (q: Pt, p: Pt) => {
    segs.push({
      op: "C",
      c1: { x: cur.x + (2 / 3) * (q.x - cur.x), y: cur.y + (2 / 3) * (q.y - cur.y) },
      c2: { x: p.x + (2 / 3) * (q.x - p.x), y: p.y + (2 / 3) * (q.y - p.y) },
      p,
    });
  };
  for (const { cmd, args } of tokenize(d)) {
    const lower = cmd.toLowerCase();
    const rel = cmd !== cmd.toUpperCase();
    const n = ARGS[lower]!;
    if (lower === "z") {
      segs.push({ op: "Z" });
      cur = start;
      lastC2 = lastQ = null;
      continue;
    }
    for (let i = 0; i + n <= args.length; i += n) {
      const a = args.slice(i, i + n);
      const ox = rel ? cur.x : 0;
      const oy = rel ? cur.y : 0;
      let nextC2: Pt | null = null;
      let nextQ: Pt | null = null;
      switch (lower) {
        case "m": {
          const p = { x: ox + a[0]!, y: oy + a[1]! };
          // Pairs after the first are implicit line-tos.
          segs.push(i === 0 ? { op: "M", p } : { op: "L", p });
          if (i === 0) start = p;
          cur = p;
          break;
        }
        case "l": {
          cur = { x: ox + a[0]!, y: oy + a[1]! };
          segs.push({ op: "L", p: cur });
          break;
        }
        case "h": {
          cur = { x: ox + a[0]!, y: cur.y };
          segs.push({ op: "L", p: cur });
          break;
        }
        case "v": {
          cur = { x: cur.x, y: oy + a[0]! };
          segs.push({ op: "L", p: cur });
          break;
        }
        case "c": {
          const c1 = { x: ox + a[0]!, y: oy + a[1]! };
          const c2 = { x: ox + a[2]!, y: oy + a[3]! };
          const p = { x: ox + a[4]!, y: oy + a[5]! };
          segs.push({ op: "C", c1, c2, p });
          cur = p;
          nextC2 = c2;
          break;
        }
        case "s": {
          const c1 = lastC2 ? { x: 2 * cur.x - lastC2.x, y: 2 * cur.y - lastC2.y } : cur;
          const c2 = { x: ox + a[0]!, y: oy + a[1]! };
          const p = { x: ox + a[2]!, y: oy + a[3]! };
          segs.push({ op: "C", c1, c2, p });
          cur = p;
          nextC2 = c2;
          break;
        }
        case "q": {
          const q = { x: ox + a[0]!, y: oy + a[1]! };
          const p = { x: ox + a[2]!, y: oy + a[3]! };
          quad(q, p);
          cur = p;
          nextQ = q;
          break;
        }
        case "t": {
          const q: Pt = lastQ ? { x: 2 * cur.x - lastQ.x, y: 2 * cur.y - lastQ.y } : cur;
          const p = { x: ox + a[0]!, y: oy + a[1]! };
          quad(q, p);
          cur = p;
          nextQ = q;
          break;
        }
        case "a": {
          const p = { x: ox + a[5]!, y: oy + a[6]! };
          segs.push(...arcToCubics(cur, a[0]!, a[1]!, a[2]!, a[3]! !== 0, a[4]! !== 0, p));
          cur = p;
          break;
        }
      }
      lastC2 = nextC2;
      lastQ = nextQ;
    }
  }
  return segs;
}

/**
 * An SVG elliptical arc (endpoint form) as cubics of at most a quarter turn
 * each — the conversion in the SVG spec's implementation notes (F.6.5),
 * then the standard 4/3·tan(θ/4) handle length.
 */
function arcToCubics(from: Pt, rxIn: number, ryIn: number, rotDeg: number, large: boolean, sweep: boolean, to: Pt): Seg[] {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if ((from.x === to.x && from.y === to.y)) return [];
  if (!rx || !ry) return [{ op: "L", p: to }];
  const phi = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (from.x - to.x) / 2;
  const dy = (from.y - to.y) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  // Radii too small for the chord grow until they just reach.
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    rx *= s;
    ry *= s;
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const coef = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cx1 = (coef * rx * y1) / ry;
  const cy1 = (-coef * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (from.x + to.x) / 2;
  const cy = sin * cx1 + cos * cy1 + (from.y + to.y) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const theta1 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let delta = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  const parts = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2) - 1e-9));
  const step = delta / parts;
  const handle = (4 / 3) * Math.tan(step / 4);
  const point = (t: number) => ({
    x: cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin,
    y: cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos,
  });
  const deriv = (t: number) => ({
    x: -rx * Math.sin(t) * cos - ry * Math.cos(t) * sin,
    y: -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos,
  });
  const out: Seg[] = [];
  for (let i = 0; i < parts; i++) {
    const t1 = theta1 + i * step;
    const t2 = t1 + step;
    const p1 = point(t1);
    const p2 = i === parts - 1 ? to : point(t2);
    const d1 = deriv(t1);
    const d2 = deriv(t2);
    out.push({
      op: "C",
      c1: { x: p1.x + handle * d1.x, y: p1.y + handle * d1.y },
      c2: { x: p2.x - handle * d2.x, y: p2.y - handle * d2.y },
      p: p2,
    });
  }
  return out;
}

/** Translate-then-scale, the only transform the emitter puts on a path (icons). */
export function transformSegs(segs: Seg[], t: { tx: number; ty: number; scale: number }): Seg[] {
  const f = (p: Pt) => ({ x: t.tx + p.x * t.scale, y: t.ty + p.y * t.scale });
  return segs.map((s) =>
    s.op === "Z" ? s : s.op === "C" ? { op: "C", c1: f(s.c1), c2: f(s.c2), p: f(s.p) } : { op: s.op, p: f(s.p) },
  );
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The box a path's points and control points span. A cubic lies inside its
 * control hull, so this can only be generous, never clip — and it is the
 * frame the custom geometry's coordinates are measured from.
 */
export function segsBounds(segs: readonly Seg[]): Rect | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (p: Pt) => {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  };
  for (const s of segs) {
    if (s.op === "Z") continue;
    if (s.op === "C") {
      add(s.c1);
      add(s.c2);
    }
    add(s.p);
  }
  return Number.isFinite(minX) ? { x: minX, y: minY, w: maxX - minX, h: maxY - minY } : null;
}

/**
 * The `<a:path>` for segments already mapped to EMU, measured from `origin`.
 * The path's own coordinate space is the shape's extent in EMU, 1:1 — but
 * never zero wide or tall, which would divide by zero when PowerPoint scales
 * it onto a flat line's box.
 */
export function drawingPath(segs: readonly Seg[], origin: Pt, size: { w: number; h: number }, opts: { fill?: boolean; stroke?: boolean } = {}): string {
  const pt = (p: Pt) => `<a:pt x="${emu(p.x - origin.x)}" y="${emu(p.y - origin.y)}"/>`;
  let body = "";
  for (const s of segs) {
    if (s.op === "M") body += `<a:moveTo>${pt(s.p)}</a:moveTo>`;
    else if (s.op === "L") body += `<a:lnTo>${pt(s.p)}</a:lnTo>`;
    else if (s.op === "C") body += `<a:cubicBezTo>${pt(s.c1)}${pt(s.c2)}${pt(s.p)}</a:cubicBezTo>`;
    else body += "<a:close/>";
  }
  const fill = opts.fill === false ? ' fill="none"' : "";
  const stroke = opts.stroke === false ? ' stroke="0"' : "";
  return `<a:path w="${Math.max(1, emu(size.w))}" h="${Math.max(1, emu(size.h))}"${fill}${stroke}>${body}</a:path>`;
}

/**
 * A path the picture built from one of its primitives, recognised so it can
 * be written as PowerPoint's own shape rather than traced: a rectangle (its
 * corners rounded alike, or a chip's diagonal pair, or a tab's foot), an
 * ellipse, a straight line. A preset is what PowerPoint's Format pane can
 * restyle — and what readers that draw freeforms poorly (Quick Look draws
 * none inside a group) still draw. Null for anything else.
 */
export type Primitive =
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number }
  | { kind: "ellipse"; x: number; y: number; w: number; h: number }
  | { kind: "rect"; x: number; y: number; w: number; h: number; tl: number; tr: number; br: number; bl: number };

export function primitiveOf(d: string): Primitive | null {
  const toks = tokenize(d);
  const cmds = toks.map((t) => t.cmd).join("");
  const n = (i: number, j: number) => toks[i]?.args[j] ?? NaN;
  // M + one straight run: a line.
  if (/^M[LHV]$/.test(cmds) && toks[0]!.args.length === 2) {
    const [x1, y1] = [n(0, 0), n(0, 1)];
    const t = toks[1]!;
    if (t.args.length !== (t.cmd === "L" ? 2 : 1)) return null;
    const x2 = t.cmd === "V" ? x1 : n(1, 0);
    const y2 = t.cmd === "L" ? n(1, 1) : t.cmd === "H" ? y1 : n(1, 0);
    return [x1, y1, x2, y2].every(Number.isFinite) ? { kind: "line", x1, y1, x2, y2 } : null;
  }
  // Two half-turns about one centre: an ellipse (or a circle).
  if (/^MAAZ?$/.test(cmds) && toks[1]!.args.length === 7 && toks[2]!.args.length === 7) {
    const [x0, y0] = [n(0, 0), n(0, 1)];
    const [rx, ry] = [Math.abs(n(1, 0)), Math.abs(n(1, 1))];
    const [x1, y1] = [n(1, 5), n(1, 6)];
    if (Math.abs(y1 - y0) < 1e-6 && Math.abs(Math.abs(x1 - x0) - 2 * rx) < 1e-3 && n(2, 5) === x0 && n(2, 6) === y0) {
      return { kind: "ellipse", x: Math.min(x0, x1), y: y0 - ry, w: 2 * rx, h: 2 * ry };
    }
    return null;
  }
  // A box drawn relatively: M x y h w v h h -w Z.
  if (/^MhvhZ$/.test(cmds)) {
    const [x, y, w, h, back] = [n(0, 0), n(0, 1), n(1, 0), n(2, 0), n(3, 0)];
    if (Math.abs(back + w) > 1e-6) return null;
    return { kind: "rect", x: Math.min(x, x + w), y: Math.min(y, y + h), w: Math.abs(w), h: Math.abs(h), tl: 0, tr: 0, br: 0, bl: 0 };
  }
  // A box round its four sides clockwise from the top-left, each corner an
  // optional quarter arc: what roundedRectPath and its per-corner twin draw.
  const m = /^MH(A?)V(A?)H(A?)V(A?)Z$/.exec(cmds);
  if (!m) return null;
  let i = 0;
  const [mx, my] = [n(i, 0), n(i, 1)];
  i++;
  const top = n(i++, 0);
  const arc = (present: string) => {
    if (!present) return 0;
    const t = toks[i++]!;
    if (t.args.length !== 7 || t.args[0] !== t.args[1] || t.args[2] !== 0 || t.args[3] !== 0 || t.args[4] !== 1) return NaN;
    return t.args[0]!;
  };
  const tr = arc(m[1]!);
  const right = toks[i - 1]!.cmd === "A" ? toks[i - 1]!.args[5]! : top;
  const bottomEdge = n(i++, 0);
  const br = arc(m[2]!);
  const bottom = toks[i - 1]!.cmd === "A" ? toks[i - 1]!.args[6]! : bottomEdge;
  i++; // H back along the bottom
  const bl = arc(m[3]!);
  i++; // V up the left side
  const tl = arc(m[4]!);
  const x = mx - tl;
  const y = my;
  const w = right - x;
  const h = bottom - y;
  if (![x, y, w, h, tl, tr, br, bl].every(Number.isFinite) || w < 0 || h < 0) return null;
  return { kind: "rect", x, y, w, h, tl, tr, br, bl };
}

/** Map every point of a segment list through `f` (world px → slide EMU). */
export function mapSegs(segs: readonly Seg[], f: (p: Pt) => Pt): Seg[] {
  return segs.map((s) =>
    s.op === "Z" ? s : s.op === "C" ? { op: "C", c1: f(s.c1), c2: f(s.c2), p: f(s.p) } : { op: s.op, p: f(s.p) },
  );
}
