/**
 * hierarchy-route.ts — a way round, for a line of the hierarchy that has to
 * be drawn and has no clear run straight down.
 *
 * Most lines there are left out when something stands between their ends. A
 * line to a group isn't one of those (see `hierarchy.ts`), so this finds it a
 * path of level and upright stretches through the gaps between the cells: out
 * of one box, down the corridors the layout already leaves, and in to the
 * other. Never through a cell, never along the top of another line where
 * there is room beside it, and with as few turns as the way allows.
 *
 * Pure geometry: it knows boxes, not nodes.
 */

export interface RouteBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type RoutePoint = [number, number];

export interface RouteRequest {
  from: RouteBox;
  to: RouteBox;
  /** What the line may not run through. Not `from`, `to` or a frame round either. */
  walls: readonly RouteBox[];
  /** Frames round one end or the other: it may cross their edge, not run along it. */
  frames?: readonly RouteBox[];
  /** Where something is written that the line had better not run over. */
  names?: readonly RouteBox[];
  /** The straight stretches already drawn, to run beside and not on top of. */
  drawn?: ReadonlyArray<readonly [RoutePoint, RoutePoint]>;
}

export interface Route {
  /** From `from`'s edge to `to`'s. */
  points: RoutePoint[];
  /** How many times it turns. */
  turns: number;
}

/** How near a line may pass what it isn't about. A gap has to hold it with this on both sides. */
const CLEAR = 4;
/** Between two lines down the same corridor. */
const APART = 8;
/** How far outside everything a line goes when that is the way round: the nearest of three tracks. */
const OUTSIDE = 16;
/** A line meets a box at least this far from its corners. */
const CORNER = 10;
/** The last stretch has to hold the arrow's head. */
const HEAD = 10;
/** What a turn, a crossing, a name run over and a stretch on top of another line are worth, in pixels of detour. */
const TURN = 40;
const CROSSING = 12;
const OVER_NAME = 60;
const ON_TOP = 3;
/** Running this near a cell is a squeeze: worth a longer way with more room, at this much more a pixel. */
const SNUG = 7;
const SQUEEZE = 0.6;
/** Past this many places to turn, a level is too big to look for a way round in. */
const MOST_PLACES = 16_000;

/** The middle of each gap between one edge and the next — and, where there is room, a track either side of it. */
function tracks(edges: readonly number[]): number[] {
  const at = [...new Set(edges)].sort((a, b) => a - b);
  const last = at[at.length - 1]!;
  const outside = [OUTSIDE, OUTSIDE + APART, OUTSIDE + 2 * APART];
  const out = outside.map((by) => at[0]! - by).reverse();
  for (let i = 0; i + 1 < at.length; i++) {
    const room = at[i + 1]! - at[i]!;
    if (room < 2 * CLEAR) continue;
    const middle = Math.round((at[i]! + at[i + 1]!) / 2);
    if (room >= 2 * (APART + CLEAR)) out.push(middle - APART, middle, middle + APART);
    else out.push(middle);
  }
  out.push(...outside.map((by) => last + by));
  return out;
}

/** A queue that gives back the cheapest entry first. */
class Cheapest {
  private readonly keys: number[] = [];
  private readonly costs: number[] = [];
  get size(): number {
    return this.keys.length;
  }
  push(key: number, cost: number): void {
    let i = this.keys.length;
    this.keys.push(key);
    this.costs.push(cost);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (this.costs[up]! <= cost) break;
      this.swap(i, up);
      i = up;
    }
  }
  pop(): { key: number; cost: number } {
    const key = this.keys[0]!;
    const cost = this.costs[0]!;
    const lastKey = this.keys.pop()!;
    const lastCost = this.costs.pop()!;
    if (this.keys.length) {
      this.keys[0] = lastKey;
      this.costs[0] = lastCost;
      for (let i = 0; ; ) {
        const left = 2 * i + 1;
        const right = left + 1;
        let least = i;
        if (left < this.keys.length && this.costs[left]! < this.costs[least]!) least = left;
        if (right < this.keys.length && this.costs[right]! < this.costs[least]!) least = right;
        if (least === i) break;
        this.swap(i, least);
        i = least;
      }
    }
    return { key, cost };
  }
  private swap(i: number, j: number): void {
    [this.keys[i], this.keys[j]] = [this.keys[j]!, this.keys[i]!];
    [this.costs[i], this.costs[j]] = [this.costs[j]!, this.costs[i]!];
  }
}

/** The way from one box to the other with the least detour, or null when there is none. */
export function routeRound(request: RouteRequest): Route | null {
  const { from, to, walls, frames = [], names = [], drawn = [] } = request;
  const every = [from, to, ...walls, ...frames];
  const xs = tracks(every.flatMap((b) => [b.x, b.x + b.w]));
  const ys = tracks(every.flatMap((b) => [b.y, b.y + b.h]));
  const wide = xs.length;
  if (wide * ys.length > MOST_PLACES) return null;

  // A pixel short of CLEAR, so the middle of the narrowest gap is free.
  const near = CLEAR - 1;
  const cuts = (box: RouteBox, x0: number, y0: number, x1: number, y1: number, by: number): boolean =>
    x1 > box.x - by && x0 < box.x + box.w + by && y1 > box.y - by && y0 < box.y + box.h + by;
  /** What a stretch costs, its ends in either order; Infinity where it can't run. `out` is a box it is leaving or meeting. */
  const costOf = (ax: number, ay: number, bx: number, by: number, out?: RouteBox): number => {
    const x0 = Math.min(ax, bx);
    const x1 = Math.max(ax, bx);
    const y0 = Math.min(ay, by);
    const y1 = Math.max(ay, by);
    for (const wall of walls) if (cuts(wall, x0, y0, x1, y1, near)) return Infinity;
    if (out !== from && cuts(from, x0, y0, x1, y1, near)) return Infinity;
    if (out !== to && cuts(to, x0, y0, x1, y1, near)) return Infinity;
    let cost = x1 - x0 + (y1 - y0);
    if (walls.some((wall) => cuts(wall, x0, y0, x1, y1, SNUG))) cost += cost * SQUEEZE;
    for (const name of names) if (cuts(name, x0, y0, x1, y1, 0)) cost += OVER_NAME;
    const upright = x0 === x1;
    for (const [p, q] of drawn) {
      const px0 = Math.min(p[0], q[0]);
      const px1 = Math.max(p[0], q[0]);
      const py0 = Math.min(p[1], q[1]);
      const py1 = Math.max(p[1], q[1]);
      if (upright === (px0 === px1)) {
        const apart = upright ? Math.abs(px0 - x0) : Math.abs(py0 - y0);
        const along = upright ? Math.min(y1, py1) - Math.max(y0, py0) : Math.min(x1, px1) - Math.max(x0, px0);
        if (apart < APART - 1 && along > 0) cost += along * ON_TOP;
      } else if (upright ? px0 < x0 && px1 > x0 && py0 >= y0 && py0 < y1 : py0 < y0 && py1 > y0 && px0 >= x0 && px0 < x1) {
        cost += CROSSING;
      }
    }
    return cost;
  };

  // Where a line can leave a box or meet it: from its edge to the first track
  // outside it, on any of its four sides.
  interface Door {
    place: number;
    upright: boolean;
    cost: number;
    /** How long its own stretch is, when the line turns straight after it. */
    room: number;
    point: RoutePoint;
  }
  const doorsOf = (box: RouteBox): Door[] => {
    const doors: Door[] = [];
    const add = (xi: number, yi: number, point: RoutePoint, upright: boolean): void => {
      if (xi < 0 || yi < 0 || xi >= wide || yi >= ys.length) return;
      const cost = costOf(point[0], point[1], xs[xi]!, ys[yi]!, box);
      if (cost < Infinity) doors.push({ place: yi * wide + xi, upright, cost, room: Math.abs(point[0] - xs[xi]!) + Math.abs(point[1] - ys[yi]!), point });
    };
    const right = box.x + box.w;
    const bottom = box.y + box.h;
    // The nearest track clear of it on each side.
    const below = ys.findIndex((y) => y >= bottom + CLEAR);
    const above = ys.filter((y) => y <= box.y - CLEAR).length - 1;
    const after = xs.findIndex((x) => x >= right + CLEAR);
    const before = xs.filter((x) => x <= box.x - CLEAR).length - 1;
    xs.forEach((x, xi) => {
      if (x < box.x + CORNER || x > right - CORNER) return;
      add(xi, below, [x, bottom], true);
      add(xi, above, [x, box.y], true);
    });
    ys.forEach((y, yi) => {
      if (y < box.y + CORNER || y > bottom - CORNER) return;
      add(after, yi, [right, y], false);
      add(before, yi, [box.x, y], false);
    });
    return doors;
  };

  // Each place twice over: come to upright, and come to level.
  const best = new Float64Array(wide * ys.length * 2).fill(Infinity);
  const cameFrom = new Int32Array(best.length).fill(-1);
  const leftBy = new Map<number, Door>();
  const queue = new Cheapest();
  for (const door of doorsOf(from)) {
    const key = door.place * 2 + (door.upright ? 1 : 0);
    const cost = door.cost + (door.room < HEAD ? TURN / 2 : 0);
    if (cost >= best[key]!) continue;
    best[key] = cost;
    leftBy.set(key, door);
    queue.push(key, cost);
  }
  const goals = new Map(doorsOf(to).map((door) => [door.place, door]));
  let arrived: { key: number; door: Door; cost: number } | null = null;
  while (queue.size) {
    const { key, cost } = queue.pop();
    if (cost > best[key]!) continue;
    if (arrived && cost >= arrived.cost) break;
    const place = key >> 1;
    const upright = (key & 1) === 1;
    const goal = goals.get(place);
    if (goal) {
      const turns = goal.upright !== upright;
      const whole = cost + goal.cost + (turns ? TURN + (goal.room < HEAD ? TURN * 2 : 0) : 0);
      if (!arrived || whole < arrived.cost) arrived = { key, door: goal, cost: whole };
    }
    const xi = place % wide;
    const yi = (place - xi) / wide;
    const step = (nx: number, ny: number): void => {
      if (nx < 0 || ny < 0 || nx >= wide || ny >= ys.length) return;
      const goesUpright = nx === xi;
      const next = (ny * wide + nx) * 2 + (goesUpright ? 1 : 0);
      const base = cost + (goesUpright === upright ? 0 : TURN);
      if (base >= best[next]!) return;
      const total = base + costOf(xs[xi]!, ys[yi]!, xs[nx]!, ys[ny]!);
      if (total >= best[next]!) return;
      best[next] = total;
      cameFrom[next] = key;
      leftBy.delete(next);
      queue.push(next, total);
    };
    step(xi, yi + 1);
    step(xi, yi - 1);
    step(xi + 1, yi);
    step(xi - 1, yi);
  }
  if (!arrived) return null;

  const path: RoutePoint[] = [arrived.door.point];
  let key = arrived.key;
  for (;;) {
    const place = key >> 1;
    path.push([xs[place % wide]!, ys[Math.floor(place / wide)]!]);
    const door = leftBy.get(key);
    if (door) {
      path.push(door.point);
      break;
    }
    key = cameFrom[key]!;
  }
  path.reverse();
  // Only the corners.
  const points = path.filter((p, i) => {
    const a = path[i - 1];
    const b = path[i + 1];
    return !a || !b || !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1]));
  });
  return { points, turns: points.length - 2 };
}
