/**
 * org-links.ts — the dashed lines of an organisation chart: to somebody from
 * a second person they also answer to.
 *
 * Such a line crosses the chart, and there is always a way that passes nobody:
 * the gaps between the rows and between the teams. This finds the shortest
 * with the fewest corners, along those gaps, clear of the cards and off the
 * lines that are there already.
 */
import { Cheapest } from "./cheapest";
import type { EdgeAnchorSide } from "./schema";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
type Pt = [number, number];

/** How far off a card a line runs. */
const CLEAR = 10;
/** What a corner costs, a line crossed, and running along on top of one, against a pixel of length. */
const CORNER = 40;
const CROSS = 24;
const ALONG = 6;
/** Past this many cards times lines the search isn't worth its wait, and they run as any line does. */
const MOST = 4000;

const WAYS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;
const SIDES: readonly EdgeAnchorSide[] = ["right", "bottom", "left", "top"];

export interface LinkRoute {
  start: EdgeAnchorSide;
  end: EdgeAnchorSide;
  points: Pt[];
}

/** A way for each link round `cards`, by its id. `lines` are the corners of what is drawn already. */
export function routeOrgLinks(links: ReadonlyArray<{ id: string; source: string; target: string }>, cards: ReadonlyMap<string, Rect>, lines: ReadonlyArray<readonly Pt[]>): Map<string, LinkRoute> {
  const out = new Map<string, LinkRoute>();
  if (!links.length || links.length * cards.size > MOST) return out;
  const all = [...cards.values()];
  const sorted = (values: number[]) => [...new Set(values.map(Math.round))].sort((a, b) => a - b).filter((v, i, own) => !i || v - own[i - 1]! >= 1);
  const xs = sorted(all.flatMap((r) => [r.x - CLEAR, r.x + r.w / 2, r.x + r.w + CLEAR]));
  const ys = sorted(all.flatMap((r) => [r.y - CLEAR, r.y + r.h / 2, r.y + r.h + CLEAR]));
  const at = (ix: number, iy: number) => iy * xs.length + ix;
  const segments = lines.flatMap((pts) => pts.slice(1).map((b, i): [Pt, Pt] => [pts[i]!, b]));
  /** What a step from one crossing of the grid to the next costs beside its length, or undefined where a card is in the way. */
  const known = new Map<number, number | undefined>();
  const step = (ix: number, iy: number, way: 0 | 1): number | undefined => {
    const key = at(ix, iy) * 2 + way;
    if (known.has(key)) return known.get(key);
    const [x1, y1, x2, y2] = way === 0 ? [xs[ix]!, ys[iy]!, xs[ix + 1]!, ys[iy]!] : [xs[ix]!, ys[iy]!, xs[ix]!, ys[iy + 1]!];
    let cost: number | undefined = 0;
    if (all.some((r) => x2 > r.x - 4 && x1 < r.x + r.w + 4 && y2 > r.y - 4 && y1 < r.y + r.h + 4)) cost = undefined;
    else
      for (const [a, b] of segments) {
        const [l, r, t, u] = [Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1])];
        if (r < x1 - 4 || l > x2 + 4 || u < y1 - 4 || t > y2 + 4) continue;
        const level = u - t < 1;
        if (level === (way === 0)) cost += ALONG * (way === 0 ? Math.min(r, x2) - Math.max(l, x1) : Math.min(u, y2) - Math.max(t, y1));
        else cost += CROSS / 2;
      }
    known.set(key, cost === undefined ? undefined : Math.max(0, cost));
    return known.get(key);
  };

  for (const link of links) {
    const [from, to] = [cards.get(link.source), cards.get(link.target)];
    if (!from || !to || from === to) continue;
    /** The crossing a line reaches a card's side at, going straight out from its middle. */
    const doors = (r: Rect) =>
      SIDES.map((side, way) => {
        const [dx, dy] = WAYS[way]!;
        const x = dx ? (dx > 0 ? r.x + r.w + CLEAR : r.x - CLEAR) : r.x + r.w / 2;
        const y = dy ? (dy > 0 ? r.y + r.h + CLEAR : r.y - CLEAR) : r.y + r.h / 2;
        return { side, way, node: at(xs.indexOf(Math.round(x)), ys.indexOf(Math.round(y))) };
      });
    // Who somebody reports to comes in at the top, and who reports to them leaves at the foot: a second line keeps to the sides where it can.
    const shy = (side: EdgeAnchorSide) => (side === "top" || side === "bottom" ? CORNER : 0);
    const queue = new Cheapest();
    const best = new Map<number, number>();
    const came = new Map<number, number>();
    const reach = (key: number, cost: number, before?: number) => {
      if (cost >= (best.get(key) ?? Infinity)) return;
      best.set(key, cost);
      if (before === undefined) came.delete(key);
      else came.set(key, before);
      queue.push(key, cost);
    };
    for (const d of doors(from)) reach(d.node * 4 + d.way, shy(d.side));
    const ends = new Map(doors(to).map((d) => [d.node, d]));
    let found: { key: number; side: EdgeAnchorSide } | undefined;
    let least = Infinity;
    while (queue.size) {
      const { key, cost } = queue.pop();
      if (cost > (best.get(key) ?? Infinity)) continue;
      if (cost >= least) break;
      const [node, way] = [key >> 2, key & 3];
      const end = ends.get(node);
      if (end) {
        // In at that side, against the way it faces.
        const total = cost + shy(end.side) + (way === (end.way + 2) % 4 ? 0 : way === end.way ? Infinity : CORNER);
        if (total < least) [least, found] = [total, { key, side: end.side }];
      }
      const [ix, iy] = [node % xs.length, Math.floor(node / xs.length)];
      for (let next = 0; next < 4; next += 1) {
        if (next === (way + 2) % 4) continue;
        const [dx, dy] = WAYS[next]!;
        const [jx, jy] = [ix + dx, iy + dy];
        if (jx < 0 || jy < 0 || jx >= xs.length || jy >= ys.length) continue;
        const extra = step(Math.min(ix, jx), Math.min(iy, jy), dx ? 0 : 1);
        if (extra === undefined) continue;
        reach(at(jx, jy) * 4 + next, cost + Math.abs(xs[jx]! - xs[ix]!) + Math.abs(ys[jy]! - ys[iy]!) + extra + (next === way ? 0 : CORNER), key);
      }
    }
    if (!found) continue;
    const path: Pt[] = [];
    let first = found.key;
    for (let key: number | undefined = found.key; key !== undefined; key = came.get(key)) {
      const node = key >> 2;
      path.unshift([xs[node % xs.length]!, ys[Math.floor(node / xs.length)]!]);
      first = key;
    }
    const start = doors(from).find((d) => d.node * 4 + d.way === first)!.side;
    // Its corners alone, with the middles of the two sides it runs between.
    const mid = (r: Rect, side: EdgeAnchorSide): Pt => [side === "left" ? r.x : side === "right" ? r.x + r.w : r.x + r.w / 2, side === "top" ? r.y : side === "bottom" ? r.y + r.h : r.y + r.h / 2];
    const whole = [mid(from, start), ...path, mid(to, found.side)];
    const flat = (a: number, b: number) => Math.abs(a - b) < 1;
    const corners = whole.filter((p, i) => i > 0 && i < whole.length - 1 && !(flat(whole[i - 1]![0], p[0]) && flat(p[0], whole[i + 1]![0])) && !(flat(whole[i - 1]![1], p[1]) && flat(p[1], whole[i + 1]![1])));
    out.set(link.id, { start, end: found.side, points: corners });
    // The next keeps off this one too.
    const run = [whole[0]!, ...corners, whole[whole.length - 1]!];
    segments.push(...run.slice(1).map((b, i): [Pt, Pt] => [run[i]!, b]));
    known.clear();
  }
  return out;
}
