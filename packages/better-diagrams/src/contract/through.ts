/**
 * through.ts — a line that runs straight out of a group before it turns.
 *
 * A box in a group may have others between it and the way out. Its line then
 * runs on behind them, and only where it leaves the group does it bend toward
 * what it goes to: `through` on that end's anchor (`EdgeAnchor`). Where it comes
 * out is worked out here, each time, from where the group is, so nothing of the
 * route is stored and none of it can be left behind when something moves.
 */
import type { Box, EdgeAnchorSpec, EndSlots } from "./geometry";
import type { EndRoom } from "./line-ends";

type Side = EdgeAnchorSpec["side"];

/** A frame drawn round a node. */
export interface SurroundingFrame {
  id: string;
  box: Box;
}

const across = (side: Side) => side === "left" || side === "right";

/**
 * The frames drawn round each node, innermost first. `frameOf` is a node's own
 * frame's id, whatever that means on the canvas asked about; `boxOf` is where a
 * frame is drawn, and nothing for one that isn't.
 */
export function framesRound(frameOf: (id: string) => string | null | undefined, boxOf: (id: string) => Box | undefined): (id: string) => readonly SurroundingFrame[] {
  const known = new Map<string, readonly SurroundingFrame[]>();
  return (id) => {
    const hit = known.get(id);
    if (hit) return hit;
    const frames: SurroundingFrame[] = [];
    const guard = new Set([id]);
    for (let at = frameOf(id); at && !guard.has(at); at = frameOf(at)) {
      guard.add(at);
      const box = boxOf(at);
      if (box) frames.push({ id: at, box });
    }
    known.set(id, frames);
    return frames;
  };
}

/** The outermost frame round `id` that `other` is neither in nor is, and where a line out of it by `side` comes out. */
export function wayOut(side: Side, id: string, other: string, framesOf: (id: string) => readonly SurroundingFrame[]): { frame: string; at: number } | undefined {
  const shared = new Set([other, ...framesOf(other).map((f) => f.id)]);
  const frame = framesOf(id).filter((f) => !shared.has(f.id)).at(-1);
  if (!frame) return undefined;
  const { x, y, width, height } = frame.box;
  return { frame: frame.id, at: side === "left" ? x : side === "right" ? x + width : side === "top" ? y : y + height };
}

/** The spot a line out of `box` comes out at, as a box of no size. */
export function comesOutAt(box: Box, anchor: EdgeAnchorSpec, at: number): Box {
  const t = anchor.t ?? 0.5;
  return across(anchor.side) ? { x: at, y: box.y + box.height * t, width: 0, height: 0 } : { x: box.x + box.width * t, y: at, width: 0, height: 0 };
}

/** One end that runs straight out of a group, with nothing yet saying where along its box's side it starts. */
export interface LaneEnd {
  id: string;
  which: "start" | "end";
  /** The frame it comes out of, and by which side. */
  frame: string;
  side: Side;
  box: Box;
  /** The room it takes either way along that side. */
  room: Pick<EndRoom, "before" | "after" | "gap">;
  /** Where it goes from there, along the same axis: what the lanes are in order of. */
  far: number;
  /** How far on from the frame that is. */
  run: number;
}

/** Where another line meets a box in the frame, by a side the lanes run square to. */
export interface LaneNeighbour {
  frame: string;
  x: number;
  y: number;
  /** Whether it is met from above or below, rather than from beside. */
  upright: boolean;
}

/** The least there is between two lines running out of a group side by side. */
const LANE = 16;
/** How near its box's corner a lane may start. */
const CORNER = 10;
/** The stretch of the way on in which lines that come out together turn, as fractions of the nearest one's. */
export const TURNS = [0.28, 0.6] as const;

/**
 * A lane each for the lines that run out of one side of a frame: boxes in a
 * stack have their middles over one another, and their lines would run down one
 * another, and down the lines from one box of the stack to the next. They leave
 * in the order of where they are going, so that none crosses another on the
 * way, and turn in that order too, the furthest first.
 */
export function laneSlots(ends: readonly LaneEnd[], neighbours: readonly LaneNeighbour[] = []): Map<string, EndSlots> {
  const groups = new Map<string, LaneEnd[]>();
  for (const end of ends) {
    const key = `${end.frame}|${end.side}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(end);
  }
  const slots = new Map<string, EndSlots>();
  const put = (end: LaneEnd, entry: EndSlots) => slots.set(end.id, { ...slots.get(end.id), ...entry });
  for (const group of groups.values()) {
    const span = ({ side, box }: LaneEnd) => (across(side) ? { from: box.y, size: box.height } : { from: box.x, size: box.width });
    const middle = (end: LaneEnd) => span(end).from + span(end).size / 2;
    const lane = new Map(group.map((end) => [end, middle(end)]));
    /** Where lines from box to box run, on the way out from this one. */
    const beside = ({ frame, side, box }: LaneEnd): number[] =>
      neighbours
        .filter((n) => n.frame === frame && n.upright !== across(side))
        .filter(({ x, y }) => (side === "bottom" ? y > box.y + box.height - 1 : side === "top" ? y < box.y + 1 : side === "right" ? x > box.x + box.width - 1 : x < box.x + 1))
        .map(({ x, y }) => (across(side) ? y : x));
    const sorted = [...group].sort((a, b) => middle(a) - middle(b));
    for (let i = 0; i < sorted.length; ) {
      let to = i + 1;
      while (to < sorted.length && middle(sorted[to]!) - middle(sorted[to - 1]!) < LANE) to += 1;
      const together = sorted.slice(i, to).sort((a, b) => a.far - b.far);
      i = to;
      const offsets = [0];
      for (let k = 1; k < together.length; k += 1) {
        const [a, b] = [together[k - 1]!.room, together[k]!.room];
        offsets.push(offsets[k - 1]! + Math.max(LANE, a.after + b.before + Math.max(a.gap, b.gap)));
      }
      const wide = offsets[offsets.length - 1]!;
      const room = Math.min(...together.map((end) => Math.max(0, span(end).size - CORNER * 2)));
      const squeeze = wide > room ? room / wide : 1;
      const centre = together.reduce((sum, end) => sum + middle(end), 0) / together.length;
      const inside = (end: LaneEnd, at: number) => {
        const { from, size } = span(end);
        return size > CORNER * 2 ? Math.min(from + size - CORNER, Math.max(from + CORNER, at)) : from + size / 2;
      };
      const taken = together.map(beside);
      const toward = together.reduce((sum, end) => sum + end.far - middle(end), 0) < 0 ? -1 : 1;
      const lanes = (by: number) => together.map((end, k) => inside(end, centre + by + (offsets[k]! - wide / 2) * squeeze));
      const clear = (at: number[], by: number) =>
        at.every((x, k) => taken[k]!.every((other) => Math.abs(other - x) >= LANE - 4) && Math.abs(x - (centre + by + (offsets[k]! - wide / 2) * squeeze)) < 0.5);
      const shift = [0, 1, -1, 2, -2, 3, -3, 4, -4].map((n) => (n * toward * LANE) / 2).find((by) => clear(lanes(by), by)) ?? 0;
      lanes(shift).forEach((at, k) => lane.set(together[k]!, at));
    }
    for (const end of group) {
      const { from, size } = span(end);
      if (size > 0 && Math.abs(lane.get(end)! - middle(end)) > 0.01) put(end, { [end.which]: (lane.get(end)! - from) / size });
    }
    // Those that turn the same way turn one after another, before the first box any of them comes to.
    for (const way of [-1, 1]) {
      const turning = group.filter((end) => end.run > 0 && (end.far - lane.get(end)!) * way > 1).sort((a, b) => (b.far - a.far) * way);
      if (turning.length < 2) continue;
      const nearest = Math.min(...turning.map((end) => end.run));
      turning.forEach((end, k) => {
        const f = ((TURNS[0] + ((TURNS[1] - TURNS[0]) * k) / (turning.length - 1)) * nearest) / end.run;
        put(end, { bend: end.which === "start" ? f : 1 - f });
      });
    }
  }
  return slots;
}
