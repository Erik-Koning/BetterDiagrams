/**
 * function-model.ts — an IDEF0 diagram's own arrangement, on the canvas and
 * round a function that has been opened.
 *
 * IDEF0 (FIPS 183, now IEEE 31320-1) fixes what a general layout chooses: the
 * functions stand on a diagonal, from the one that governs the others down to
 * the last, and which side of a box an arrow meets is what the arrow IS. Inputs
 * enter on the left, controls at the top, mechanisms from below, and outputs
 * leave on the right. A control that comes back goes up and over; an input or a
 * mechanism that comes back goes down and under. So nothing is ranked or
 * compared here: the order the functions are listed in is the order they stand
 * in, and the lines are drawn with it, square, on tracks of their own.
 *
 * With one box to a row and one to a column, the space between is a grid of
 * free channels: a vertical one before each column and after the last, a
 * horizontal one above each row and below the last. Every arrow is a walk
 * through those, and never through a box.
 */
import { roomForWords } from "./arrange";
import type { RoundInput, RoundPlan } from "./context-map";
import { cardParentIdsOf } from "./layout-frames";
import { FUNCTION_KIND } from "./method-numbers";
import { captionReach, CONTAINER_KINDS, resolveRouting, type CaptionSide, type DiagramEdge, type DiagramNode, type DiagramTemplate, type EdgeAnchorSide } from "./schema";
import { approxTextWidth } from "./text";

/** A function: the one box an IDEF0 diagram has. */
export { FUNCTION_KIND } from "./method-numbers";
/** Where an arrow comes onto the diagram, or leaves it. */
export const BOUNDARY_ARROW_KIND = "idef0-boundary";

// ─── The arrangement ─────────────────────────────────────────────────────────

type Role = "input" | "control" | "output" | "mechanism";

/** What a line is to the box it enters. One that doesn't say is an input, as a new one is. */
function roleOf(edge: DiagramEdge): Role {
  switch (edge.relation) {
    case "idef0-control":
      return "control";
    case "idef0-mechanism":
      return "mechanism";
    default:
      return "input";
  }
}

const ROLE_SIDE: Record<Exclude<Role, "output">, EdgeAnchorSide> = { input: "left", control: "top", mechanism: "bottom" };

const MIN_W = 190;
const MIN_H = 96;
/** Between one arrow's end and the next along a side. */
const END_PITCH = 26;
/** Between one track and the next in a channel. */
const TRACK = 16;
/** Clear space either side of a channel's tracks. */
const CHANNEL_PAD = 26;
/** The widest an arrow's words are given to run between two boxes before they wrap. */
const WORDS_MAX = 130;
const WORDS_FONT = 11;
/** From the channel nearest the edge to the names of what comes from outside. */
const MARGIN = 34;
const NAME_GAP = 18;

/** The functions a canvas shows, in order, when it is a function model this can arrange; undefined otherwise. */
export function functionsOn(template: DiagramTemplate, frame: string | null): DiagramNode[] | undefined {
  const here = template.nodes.filter((n) => (n.parentId ?? null) === frame && !n.outside);
  const functions = here.filter((n) => n.kind === FUNCTION_KIND);
  if (!functions.length) return undefined;
  // One in a frame, or held where it is, is a drawing of somebody's own.
  if (here.some((n) => n.locked || CONTAINER_KINDS.includes(n.kind as string))) return undefined;
  if (frame === null && template.zones?.length) return undefined;
  const drawn = here.filter((n) => n.kind !== "text" && n.kind !== "point" && n.kind !== BOUNDARY_ARROW_KIND);
  return functions.length * 2 > drawn.length ? functions : undefined;
}

/** Whether any canvas a Tidy covers is a function model. */
export function hasFunctionModel(template: DiagramTemplate, frames: "root" | "all" | { drill: string } = "root", containerKinds?: readonly string[]): boolean {
  if (!template.nodes.some((n) => n.kind === FUNCTION_KIND)) return false;
  return framesOf(template, frames, containerKinds).some((frame) => !!functionsOn(template, frame));
}

const framesOf = (template: DiagramTemplate, frames: "root" | "all" | { drill: string }, containerKinds?: readonly string[]): Array<string | null> =>
  frames === "root" ? [null] : frames === "all" ? [null, ...cardParentIdsOf(template, containerKinds)] : [frames.drill];

/** A straight stretch of an arrow along a channel, whose place across it is still to be found. */
interface Run {
  /** The channel: V0 is before the first column, H0 above the first row. */
  channel: string;
  /** Where it falls among the channel's runs: lower first, from the left or the top. */
  order: number;
  /** Runs that say the same are one line that forks. */
  trunk: string;
  at: number;
}

/** A place an arrow turns: each coordinate is known, or a run's. */
type Turn = { x: number | Run; y: number | Run };

interface Arrow {
  edge: DiagramEdge;
  role: Role;
  /** Column of the function at each end; undefined for something outside. */
  from?: number;
  to?: number;
}

/** Something that isn't a function, standing at the edge of the diagram: a boundary arrow, or whoever does the work. */
interface Terminal {
  node: DiagramNode;
  side: EdgeAnchorSide;
  arrows: Arrow[];
}

/**
 * The lines between a function on a canvas and something that isn't on it: by
 * the part of the function that is open they go on to.
 */
function crossing(template: DiagramTemplate, frame: string | null, column: ReadonlyMap<string, number>): Array<{ edge: DiagramEdge; inner: number; out: boolean; other: string }> {
  if (frame === null) return [];
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  /** The function on the canvas an end is at, or in; null for one that is in the open box and in none of them; undefined for one outside. */
  const at = (id: string): number | null | undefined => {
    const guard = new Set<string>();
    for (let step: string | null | undefined = id; step && !guard.has(step); step = byId.get(step)?.parentId) {
      const found = column.get(step);
      if (found !== undefined) return found;
      if (step === frame) return id === frame ? null : byId.get(id)?.outside ? undefined : null;
      guard.add(step);
    }
    return undefined;
  };
  return template.edges.flatMap((edge): Array<{ edge: DiagramEdge; inner: number; out: boolean; other: string }> => {
    const [from, to] = [at(edge.sourcePart ?? edge.source), at(edge.targetPart ?? edge.target)];
    if (typeof from === "number" && to === undefined) return [{ edge, inner: from, out: true, other: edge.target }];
    if (typeof to === "number" && from === undefined) return [{ edge, inner: to, out: false, other: edge.source }];
    return [];
  });
}

const FACING: Record<EdgeAnchorSide, EdgeAnchorSide> = { left: "right", right: "left", top: "bottom", bottom: "top" };

/**
 * Set one canvas out as an IDEF0 diagram. A canvas that isn't one comes back
 * as it is.
 */
export function functionModelLayout(given: DiagramTemplate, frame: string | null, options: { fitText?: boolean; containerKinds?: readonly string[] } = {}): DiagramTemplate {
  if (!functionsOn(given, frame)) return given;
  const template = roomForWords(given, { fitText: options.fitText, containerKinds: options.containerKinds, frames: frame === null ? "root" : { drill: frame } });
  const functions = functionsOn(template, frame)!;
  const column = new Map(functions.map((n, i) => [n.id, i]));
  const here = new Map(template.nodes.filter((n) => (n.parentId ?? null) === frame && !n.outside).map((n) => [n.id, n]));
  const last = functions.length;

  // ── What comes and goes ──
  const arrows: Arrow[] = [];
  const terminals = new Map<string, Terminal>();
  for (const edge of template.edges) {
    const [s, t] = [here.get(edge.source), here.get(edge.target)];
    if (!s || !t) continue;
    const [from, to] = [column.get(s.id), column.get(t.id)];
    if (from === undefined && to === undefined) continue;
    const arrow: Arrow = { edge, role: to === undefined ? "output" : roleOf(edge), from, to };
    const outside = to === undefined ? t : from === undefined ? s : undefined;
    if (outside) {
      const side: EdgeAnchorSide = arrow.role === "output" ? "right" : ROLE_SIDE[arrow.role];
      const terminal = terminals.get(outside.id) ?? { node: outside, side, arrows: [] };
      terminals.set(outside.id, terminal);
      terminal.arrows.push(arrow);
    }
    arrows.push(arrow);
  }

  // ── Where each arrow meets its boxes ──
  /** The key an end is ordered by along its side, and what shares its place: one output that several boxes take forks. */
  interface End {
    arrow: Arrow;
    order: number;
    key: string;
  }
  const ends = new Map<string, End[]>();
  const place = (i: number, side: EdgeAnchorSide, end: End) => {
    const id = `${i}:${side}`;
    const list = ends.get(id);
    if (list) list.push(end);
    else ends.set(id, [end]);
  };
  const FAR = 1000;
  // What comes from outside an opened function is drawn round its own level
  // (`placeRoundFunctions`), and finds room here for its arrow.
  for (const { edge, inner, out, other } of crossing(template, frame, column)) {
    const role = out ? "output" : roleOf(edge);
    place(inner, out ? "right" : ROLE_SIDE[role as Exclude<Role, "output">], { arrow: { edge, role }, order: out ? FAR : 2 * FAR, key: `beyond:${other}` });
  }
  arrows.forEach((arrow) => {
    const { from, to, role, edge } = arrow;
    if (from !== undefined) {
      // Down the right side: back over the top, off the diagram, on to a later
      // box's top (the farthest highest), its left, its foot, back underneath.
      const back = to !== undefined && to <= from;
      const order =
        to === undefined ? FAR
        : back && role === "control" ? 0
        : role === "control" ? 2 * FAR - to
        : back ? 5 * FAR - to
        : role === "input" ? 3 * FAR - to
        : 4 * FAR - to;
      place(from, "right", { arrow, order, key: edge.label.trim() ? `label:${edge.label.trim()}` : edge.id });
    }
    if (to !== undefined) {
      const side = ROLE_SIDE[role as Exclude<Role, "output">];
      const forward = from !== undefined && from < to;
      const back = from !== undefined && !forward;
      // From an earlier box, then from outside, then from a later one. Of two
      // from earlier boxes, the nearer one's is outermost, so neither crosses.
      const order = forward ? last - from : back ? 3 * FAR + from! : 2 * FAR;
      place(to, side, { arrow, order, key: from === undefined ? edge.source : edge.id });
    }
  });
  const spots = new Map<string, number>();
  let w = MIN_W;
  let h = MIN_H;
  const groupsOf = (list: End[]) => {
    const groups = new Map<string, End[]>();
    for (const end of [...list].sort((a, b) => a.order - b.order)) groups.set(end.key, [...(groups.get(end.key) ?? []), end]);
    return [...groups.values()];
  };
  for (const [id, list] of ends) {
    const need = (groupsOf(list).length + 1) * END_PITCH;
    if (id.endsWith("left") || id.endsWith("right")) h = Math.max(h, need);
    else w = Math.max(w, need);
  }
  // One size for every box: none is more of a function than another.
  for (const n of functions) {
    w = Math.max(w, n.w);
    h = Math.max(h, n.h);
  }
  for (const [id, list] of ends) {
    const side = id.slice(id.indexOf(":") + 1);
    const groups = groupsOf(list);
    groups.forEach((group, i) => {
      for (const end of group) spots.set(`${end.arrow.edge.id}:${side === "right" ? "start" : "end"}`, (i + 1) / (groups.length + 1));
    });
  }
  const startT = (a: Arrow) => spots.get(`${a.edge.id}:start`) ?? 0.5;
  const endT = (a: Arrow) => spots.get(`${a.edge.id}:end`) ?? 0.5;

  // ── The way each one takes ──
  const runs = new Map<string, Run[]>();
  const run = (channel: string, order: number, trunk: string): Run => {
    const list = runs.get(channel) ?? [];
    runs.set(channel, list);
    const same = list.find((r) => r.trunk === trunk);
    if (same) return same;
    const fresh = { channel, order, trunk, at: 0 };
    list.push(fresh);
    return fresh;
  };
  /** Turns between the two ends, as channel runs; the ends' own coordinates are filled in once the boxes are placed. */
  const ways = new Map<string, (p: { sx: number; sy: number; ex: number; ey: number }) => Turn[]>();
  for (const arrow of arrows) {
    const { from, to, role, edge } = arrow;
    const id = edge.id;
    // What leaves by one place is one line until it forks.
    const stem = from === undefined ? `from:${edge.source}` : `out:${from}:${startT(arrow)}`;
    if (from !== undefined && to === undefined) {
      const first = terminals.get(edge.target)!.arrows[0] === arrow;
      if (first) ways.set(id, () => []);
      else {
        const v = run(`V${last}`, startT(arrow), `to:${edge.target}`);
        ways.set(id, ({ sy, ey }) => [{ x: v, y: sy }, { x: v, y: ey }]);
      }
      continue;
    }
    const j = to!;
    // Which way it reaches the channel its end is in: straight from an earlier
    // box, round by the outside from a later one, or in from the edge.
    if (from !== undefined && from < j) {
      if (role === "control") ways.set(id, ({ sy, ex }) => [{ x: ex, y: sy }]);
      else if (role === "input") {
        const v = run(`V${j}`, 1 + (1 - endT(arrow)), id);
        ways.set(id, ({ sy, ey }) => [{ x: v, y: sy }, { x: v, y: ey }]);
      } else {
        const v = run(`V${j}`, 0.9, id);
        const lane = run(`H${j + 1}`, endT(arrow), id);
        ways.set(id, ({ sy, ex }) => [{ x: v, y: sy }, { x: v, y: lane }, { x: ex, y: lane }]);
      }
      continue;
    }
    if (from !== undefined) {
      const over = role === "control";
      const out = run(`V${from + 1}`, over ? startT(arrow) * 0.4 : 0.4 + (1 - startT(arrow)) * 0.4, stem + role);
      if (over) {
        const lane = run(`H${j}`, 1 + endT(arrow), id);
        ways.set(id, ({ sy, ex }) => [{ x: out, y: sy }, { x: out, y: lane }, { x: ex, y: lane }]);
      } else {
        const lane = run(`H${from + 1}`, 2 + (role === "mechanism" ? 1 - endT(arrow) : 1), stem + role);
        if (role === "mechanism") ways.set(id, ({ sy, ex }) => [{ x: out, y: sy }, { x: out, y: lane }, { x: ex, y: lane }]);
        else {
          const v = run(`V${j}`, 2 + endT(arrow), id);
          ways.set(id, ({ sy, ey }) => [{ x: out, y: sy }, { x: out, y: lane }, { x: v, y: lane }, { x: v, y: ey }]);
        }
      }
      continue;
    }
    const terminal = terminals.get(edge.source)!;
    if (terminal.arrows[0] === arrow) {
      ways.set(id, () => []);
      continue;
    }
    // A thing that comes from outside to a second box: along the edge it is on, then in.
    if (terminal.side === "left") {
      const v = run("V0", 0.5, stem);
      if (role === "input") ways.set(id, ({ sy, ey }) => [{ x: v, y: sy }, { x: v, y: ey }]);
      else {
        const lane = run(role === "control" ? `H${j}` : `H${j + 1}`, role === "control" ? 0.5 : 0.8, id);
        ways.set(id, ({ sy, ex }) => [{ x: v, y: sy }, { x: v, y: lane }, { x: ex, y: lane }]);
      }
    } else {
      const top = terminal.side === "top";
      const edgeLane = run(top ? "H0" : `H${last}`, top ? 0 : 4, stem);
      if ((top && role === "control") || (!top && role === "mechanism")) {
        ways.set(id, ({ sx, ex }) => [{ x: sx, y: edgeLane }, { x: ex, y: edgeLane }]);
      } else {
        const v = run(`V${j}`, 1.5, id);
        if (role === "input") ways.set(id, ({ sx, ey }) => [{ x: sx, y: edgeLane }, { x: v, y: edgeLane }, { x: v, y: ey }]);
        else {
          const lane = run(role === "control" ? `H${j}` : `H${j + 1}`, 0.6, id);
          ways.set(id, ({ sx, ex }) => [{ x: sx, y: edgeLane }, { x: v, y: edgeLane }, { x: v, y: lane }, { x: ex, y: lane }]);
        }
      }
    }
  }

  // ── The room each channel needs ──
  /** Words that have only the space between two neighbouring boxes to stand in. */
  const wordsIn = (i: number) =>
    arrows.reduce((most, a) => {
      if (a.from === undefined || a.to === undefined || a.to !== i || a.from !== i - 1 || a.role === "mechanism") return most;
      return Math.max(most, Math.min(WORDS_MAX, approxTextWidth(a.edge.label, WORDS_FONT, "mono") + 16));
    }, 0);
  const width = (channel: string, words = 0) => {
    const count = runs.get(channel)?.length ?? 0;
    return CHANNEL_PAD * 2 + Math.max(0, count - 1) * TRACK + words;
  };
  /** Set a channel's runs side by side in the middle of it, in order. */
  const settle = (channel: string, from: number, size: number) => {
    const list = [...(runs.get(channel) ?? [])].sort((a, b) => a.order - b.order);
    const start = from + (size - Math.max(0, list.length - 1) * TRACK) / 2;
    list.forEach((r, i) => {
      r.at = Math.round(start + i * TRACK);
    });
  };
  const xs: number[] = [];
  const ys: number[] = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i <= last; i += 1) {
    const vw = width(`V${i}`, wordsIn(i));
    const vh = width(`H${i}`);
    settle(`V${i}`, x, vw);
    settle(`H${i}`, y, vh);
    x += vw;
    y += vh;
    if (i === last) break;
    xs.push(x);
    ys.push(y);
    x += w;
    y += h;
  }
  const size = { w: x, h: y };

  const at = new Map<string, { x: number; y: number; w?: number; h?: number; captionSide?: CaptionSide }>();
  functions.forEach((n, i) => at.set(n.id, { x: xs[i]!, y: ys[i]!, w, h }));

  // ── What stands round the edge ──
  /** Where the arrow meets its box, on the canvas. */
  const meets = (a: Arrow): { x: number; y: number } => {
    if (a.role === "output") return { x: xs[a.from!]! + w, y: ys[a.from!]! + h * startT(a) };
    const [bx, by] = [xs[a.to!]!, ys[a.to!]!];
    return a.role === "control" ? { x: bx + w * endT(a), y: by } : a.role === "mechanism" ? { x: bx + w * endT(a), y: by + h } : { x: bx, y: by + h * endT(a) };
  };
  /** Its first arrow's place along the edge, before its neighbours have had their say. */
  const centres = new Map<string, number>();
  const jogs: Run[] = [];
  let [top, foot] = [-MARGIN, size.h + MARGIN];
  for (const side of ["left", "right", "top", "bottom"] as const) {
    const list = [...terminals.values()].filter((t) => t.side === side);
    const sideways = side === "left" || side === "right";
    const sized = list.map((t) => {
      const node = { ...t.node, captionSide: side as CaptionSide };
      const reach = captionReach(node);
      const spot = meets(t.arrows[0]!);
      return { t, node, reach, want: sideways ? spot.y : spot.x };
    });
    sized.sort((a, b) => a.want - b.want);
    // Along the edge, clear of the one before: names are what need the room.
    const half = (s: (typeof sized)[number]) => (sideways ? Math.max(s.node.h / 2, s.reach.top + s.node.h / 2) : Math.max(s.node.w / 2, s.reach.left + s.node.w / 2));
    const spots = spread(sized.map((s) => ({ want: s.want, half: half(s) + NAME_GAP / 2 })));
    // Moved off its arrow's line, one has to come back to it: each on a lane of its own.
    const moved = sized.filter((s, i) => Math.abs(spots[i]! - s.want) > 1);
    sized.forEach((s, i) => {
      const { node, t } = s;
      const straight = Math.abs(spots[i]! - s.want) <= 1;
      const c = straight ? s.want : spots[i]!;
      centres.set(node.id, c);
      if (!straight) {
        // Those that go right turn back in the order that keeps them apart; those that go left, the other.
        const n = moved.indexOf(s);
        const lane = c < s.want ? n : moved.length - 1 - n;
        const first = t.arrows[0]!;
        const out = side === "top" || side === "left" ? -1 : 1;
        const edgeAt = side === "top" || side === "left" ? 0 : sideways ? size.w : size.h;
        const jog: Run = { channel: `jog:${side}`, order: lane, trunk: first.edge.id, at: Math.round(edgeAt + out * (8 + lane * 12)) };
        jogs.push(jog);
        ways.set(first.edge.id, ({ sx, sy, ex, ey }) => (sideways ? [{ x: jog, y: sy }, { x: jog, y: ey }] : [{ x: sx, y: jog }, { x: ex, y: jog }]));
      }
    });
    const depth = MARGIN + Math.max(0, moved.length) * 12;
    sized.forEach(({ node }) => {
      const c = centres.get(node.id)!;
      const box =
        side === "left" ? { x: -depth - node.w, y: c - node.h / 2 }
        : side === "right" ? { x: size.w + depth, y: c - node.h / 2 }
        : side === "top" ? { x: c - node.w / 2, y: -depth - node.h }
        : { x: c - node.w / 2, y: size.h + depth };
      at.set(node.id, { ...box, captionSide: side });
      const reach = captionReach(node);
      top = Math.min(top, box.y - reach.top);
      foot = Math.max(foot, box.y + node.h + reach.bottom);
    });
  }

  // ── What is joined to nothing: the purpose and the viewpoint under the diagram ──
  let nextX = Math.min(0, ...[...at.values()].map((p) => p.x));
  for (const n of here.values()) {
    if (at.has(n.id)) continue;
    at.set(n.id, { x: nextX, y: foot + 32 });
    nextX += n.w + 32;
  }

  // ── Onto the canvas ──
  const reachOf = (n: DiagramNode, p: { captionSide?: CaptionSide }) => captionReach({ ...n, ...(p.captionSide ? { captionSide: p.captionSide } : {}) });
  const left = Math.min(...[...at].map(([id, p]) => p.x - reachOf(here.get(id)!, p).left));
  const upper = Math.min(...[...at].map(([id, p]) => p.y - reachOf(here.get(id)!, p).top));
  const shift = { x: Math.round((frame === null ? 40 : 32) - left), y: Math.round((frame === null ? 40 : 56) - upper) };
  const nodes = template.nodes.map((n) => {
    const p = at.get(n.id);
    if (!p) return n;
    const { captionSide: _side, ...rest } = n;
    return {
      ...rest,
      x: Math.round(p.x + shift.x),
      y: Math.round(p.y + shift.y),
      ...(p.w !== undefined ? { w: Math.round(p.w), h: Math.round(p.h!) } : {}),
      ...(p.captionSide && p.captionSide !== "bottom" ? { captionSide: p.captionSide } : {}),
    } as DiagramNode;
  });

  // Waypoints are canvas coordinates of the canvas a line is drawn on, as its boxes' are.
  const square = resolveRouting(template.meta?.routing) === "orthogonal";
  const drawn = new Map(arrows.map((a) => [a.edge.id, a]));
  const edges = template.edges.map((e) => {
    const arrow = drawn.get(e.id);
    if (!arrow) return e;
    const inner = meets(arrow);
    const terminal = arrow.from === undefined ? terminals.get(e.source) : arrow.to === undefined ? terminals.get(e.target) : undefined;
    const rim = terminal ? rimOf(terminal, at.get(terminal.node.id)!) : inner;
    const s = arrow.from === undefined ? rim : { x: xs[arrow.from]! + w, y: ys[arrow.from]! + h * startT(arrow) };
    const t = arrow.to === undefined ? rim : inner;
    const value = (v: number | Run) => (typeof v === "number" ? v : v.at);
    const turns = (ways.get(e.id)?.({ sx: s.x, sy: s.y, ex: t.x, ey: t.y }) ?? []).map((p) => ({ x: value(p.x), y: value(p.y) }));
    const path = straightened([s, ...turns, t]);
    const { points: _points, start: _start, end: _end, labelT: _labelT, ...rest } = e;
    const anchor = (side: EdgeAnchorSide, at: number) => ({ side, ...(Math.abs(at - 0.5) < 0.0005 ? {} : { t: Math.round(at * 10000) / 10000 }), auto: true as const });
    const inSide = arrow.role === "output" ? "left" : ROLE_SIDE[arrow.role];
    return {
      ...rest,
      labelT: wordsAt(path),
      ...(square || e.routing === "orthogonal" ? {} : { routing: "orthogonal" as const }),
      start: arrow.from === undefined ? anchor(FACING[terminal!.side], 0.5) : anchor("right", startT(arrow)),
      end: arrow.to === undefined ? anchor("left", 0.5) : anchor(inSide, endT(arrow)),
      ...(path.length > 2 ? { points: path.slice(1, -1).map((p): [number, number] => [Math.round(p.x + shift.x), Math.round(p.y + shift.y)]) } : {}),
    } as DiagramEdge;
  });
  return { ...template, nodes, edges };
}

/** Where the arrows of something at the edge leave it, or reach it: the middle of the side that faces the diagram. */
function rimOf({ node, side }: Terminal, p: { x: number; y: number }): { x: number; y: number } {
  switch (side) {
    case "left":
      return { x: p.x + node.w, y: p.y + node.h / 2 };
    case "right":
      return { x: p.x, y: p.y + node.h / 2 };
    case "top":
      return { x: p.x + node.w / 2, y: p.y + node.h };
    case "bottom":
      return { x: p.x + node.w / 2, y: p.y };
  }
}

/** Places along a line as near as may be to where each wants to be, none nearer another than their halves. In order. */
export function spread(items: ReadonlyArray<{ want: number; half: number }>): number[] {
  // Runs of items that touch, each set where its members want to be on average.
  const blocks: Array<{ items: Array<{ want: number; half: number }>; at: number; size: number }> = [];
  const settle = (list: Array<{ want: number; half: number }>) => {
    let offset = 0;
    let sum = 0;
    list.forEach((item, i) => {
      if (i > 0) offset += list[i - 1]!.half + item.half;
      sum += item.want - offset;
    });
    return { items: list, at: sum / list.length, size: offset };
  };
  for (const item of items) {
    let block = settle([item]);
    for (let prev = blocks[blocks.length - 1]; prev && prev.at + prev.size + prev.items[prev.items.length - 1]!.half + block.items[0]!.half > block.at; prev = blocks[blocks.length - 1]) {
      blocks.pop();
      block = settle([...prev.items, ...block.items]);
    }
    blocks.push(block);
  }
  return blocks.flatMap(({ items: list, at }) => {
    let offset = 0;
    return list.map((item, i) => {
      if (i > 0) offset += list[i - 1]!.half + item.half;
      return Math.round(at + offset);
    });
  });
}

type Pt = { x: number; y: number };

/** The path without the points it only passes through. */
function straightened(path: readonly Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of path) {
    const [a, b] = [out[out.length - 2], out[out.length - 1]];
    if (b && Math.abs(b.x - p.x) < 0.5 && Math.abs(b.y - p.y) < 0.5) continue;
    if (a && b && ((Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - p.x) < 0.5) || (Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - p.y) < 0.5))) out.pop();
    out.push(p);
  }
  return out;
}

/** How far along a path its words go: the middle of its longest level stretch, or of the path if it has none. */
function wordsAt(path: readonly Pt[]): number {
  let total = 0;
  let best = { length: 0, middle: 0 };
  for (let i = 1; i < path.length; i += 1) {
    const [a, b] = [path[i - 1]!, path[i]!];
    const length = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    if (Math.abs(b.y - a.y) < 0.5 && length > best.length) best = { length, middle: total + length / 2 };
    total += length;
  }
  const t = total && best.length ? best.middle / total : 0.5;
  return Math.round(Math.min(0.85, Math.max(0.15, t)) * 1000) / 1000;
}

type Frames = "root" | "all" | { drill: string };

/**
 * Every canvas in scope set out: a function model as one, any other as
 * `otherwise` arranges it. A document can hold both, since what is inside a
 * function may be drawn with anything.
 */
export function arrangeFunctionModels(
  template: DiagramTemplate,
  options: { frames?: Frames; fitText?: boolean; containerKinds?: readonly string[] },
  otherwise: (template: DiagramTemplate, frames: Frames) => DiagramTemplate,
): DiagramTemplate {
  return framesOf(template, options.frames ?? "root", options.containerKinds).reduce(
    (doc, frame) => (functionsOn(doc, frame) ? functionModelLayout(doc, frame, options) : otherwise(doc, frame === null ? "root" : { drill: frame })),
    template,
  );
}

// ─── Round an opened function ────────────────────────────────────────────────

/** Whether a level is a function opened, which has a side above it: what governs a function comes in at the top. */
export function isFunctionLevel(template: Pick<DiagramTemplate, "nodes">, focusId: string | null | undefined): boolean {
  return !!focusId && template.nodes.some((n) => n.id === focusId && n.kind === FUNCTION_KIND);
}

/** From the frame to what stands round it. */
const ROUND_GAP = 72;
/** From the frame to the first lane round it, and from one lane to the next. */
const LANE_OFF = 20;
const LANE_STEP = 12;

/**
 * What stands round a function that has been opened: each thing level with the
 * arrow it has to a function inside, on the side that says what the arrow is.
 * On a staircase there is nothing between a box and the edge on any of its four
 * sides, so the arrow runs straight in. One that has another arrow besides, by
 * another side, sends that round the frame.
 */
export function placeRoundFunctions(input: RoundInput): RoundPlan {
  const { inside, beside, sides } = input;
  const inner = new Map<string, DiagramNode>(inside.map((n) => [n.id, n]));
  const outer = new Map(beside.map((n) => [n.id, n]));

  // ── The frame, round its lines as well as its boxes ──
  const own = input.edges.filter((e) => inner.has(e.source) && inner.has(e.target));
  const points = own.flatMap((e) => e.points ?? []);
  const was = input.frame;
  let left = Math.min(was.x, ...points.map(([x]) => x - 20));
  const topEdge = Math.min(was.y, ...points.map(([, y]) => y - 44));
  const right = Math.max(was.x + was.w, ...points.map(([x]) => x + 20));
  const foot = Math.max(was.y + was.h, ...points.map(([, y]) => y + 20));

  // ── Where each arrow from outside meets what is inside ──
  interface Way {
    edge: DiagramEdge;
    /** The one outside, and the side of the frame it stands on. */
    id: string;
    side: EdgeAnchorSide;
    /** Whether the line starts outside. */
    enters: boolean;
    /** The box inside, or the frame. */
    to: string;
    /** The side of that box it meets. */
    by: EdgeAnchorSide;
    t: number;
  }
  const ways: Way[] = [];
  for (const edge of input.edges) {
    const enters = outer.has(edge.source);
    if (enters === outer.has(edge.target)) continue;
    const id = enters ? edge.source : edge.target;
    const to = enters ? edge.target : edge.source;
    const side = sides.get(id) as EdgeAnchorSide;
    const isFunction = (inner.get(to)?.kind ?? (to === was.id ? FUNCTION_KIND : undefined)) === FUNCTION_KIND;
    const by: EdgeAnchorSide = !isFunction ? side : enters ? (edge.relation ? ROLE_SIDE[roleOf(edge) as Exclude<Role, "output">] : side === "right" ? "left" : side) : "right";
    ways.push({ edge, id, side, enters, to, by, t: 0.5 });
  }
  const meetings = new Map<string, Way[]>();
  for (const way of ways) {
    const key = `${way.to}\u0000${way.by}`;
    const list = meetings.get(key);
    if (list) list.push(way);
    else meetings.set(key, [way]);
  }
  for (const list of meetings.values()) {
    const { to, by } = list[0]!;
    const who = [...new Set(list.map((w) => w.id))];
    const taken = own.flatMap((e) => [...(e.source === to && e.start?.side === by ? [e.start.t ?? 0.5] : []), ...(e.target === to && e.end?.side === by ? [e.end.t ?? 0.5] : [])]);
    const used = [...new Set(taken)];
    // The places a Tidy left free, or the ones that would be if it had.
    const slots = Array.from({ length: used.length + who.length }, (_, i) => (i + 1) / (used.length + who.length + 1));
    for (const t of used) slots.splice(slots.reduce((near, s, i) => (Math.abs(s - t) < Math.abs(slots[near]! - t) ? i : near), 0), 1);
    for (const way of list) way.t = slots[who.indexOf(way.id)]!;
  }

  // ── Its title is by the top left corner: an arrow coming down keeps clear of it ──
  const title = approxTextWidth(was.label, 12, "mono") + 36;
  const boxOf = (id: string) => inner.get(id) ?? { x: left, y: topEdge, w: right - left, h: foot - topEdge };
  const down = ways.filter((w) => w.by === "top" && w.to !== was.id).map((w) => boxOf(w.to).x + boxOf(w.to).w * w.t);
  if (down.length) left = Math.min(left, Math.min(...down) - title);
  const frame = { x: Math.round(left), y: Math.round(topEdge), w: Math.round(right - left), h: Math.round(foot - topEdge) };
  const meets = (w: Way): Pt => {
    const box = w.to === was.id ? frame : inner.get(w.to)!;
    return w.by === "left" ? { x: box.x, y: box.y + box.h * w.t }
      : w.by === "right" ? { x: box.x + box.w, y: box.y + box.h * w.t }
      : w.by === "top" ? { x: box.x + box.w * w.t, y: box.y }
      : { x: box.x + box.w * w.t, y: box.y + box.h };
  };

  // ── Each thing, level with its first arrow that comes in by its own side ──
  const at = new Map<string, { x: number; y: number }>();
  const captions = new Map<string, CaptionSide>();
  const leads = new Map<string, Way>();
  for (const way of ways) if (way.by === way.side && !leads.has(way.id)) leads.set(way.id, way);
  const lanes: Record<EdgeAnchorSide, number> = { left: 0, right: 0, top: 0, bottom: 0 };
  const laneAt = (side: EdgeAnchorSide): number => {
    const off = LANE_OFF + LANE_STEP * lanes[side]++;
    return side === "left" ? frame.x - off : side === "right" ? frame.x + frame.w + off : side === "top" ? frame.y - off : frame.y + frame.h + off;
  };
  const routes = new Map<Way, (rim: Pt) => Pt[]>();
  const sideways = (side: EdgeAnchorSide) => side === "left" || side === "right";
  for (const side of ["left", "right", "top", "bottom"] as const) {
    const flat = sideways(side);
    const list = beside
      .filter((n) => sides.get(n.id) === side)
      .map((n, i) => {
        const lead = leads.get(n.id);
        const spot = lead && meets(lead);
        const reach = captionReach({ ...n, captionSide: side });
        const middle = flat ? frame.y + frame.h / 2 : frame.x + frame.w / 2;
        return { n, i, lead, want: spot ? (flat ? spot.y : spot.x) : middle, half: flat ? n.h / 2 + reach.top : n.w / 2 + reach.left };
      })
      .sort((a, b) => a.want - b.want || a.i - b.i);
    const spots = spread(list.map((s) => ({ want: s.want, half: s.half + NAME_GAP / 2 })));
    const words = Math.max(0, ...ways.filter((w) => w.side === side).map((w) => (flat ? Math.min(WORDS_MAX, approxTextWidth(w.edge.label, WORDS_FONT, "mono")) + 24 : 0)));
    // Lanes first, since how many there are is how far off everything stands.
    for (const [i, s] of list.entries()) {
      if (!s.lead || Math.abs(spots[i]! - s.want) <= 1) continue;
      const lane = laneAt(side);
      const end = meets(s.lead);
      routes.set(s.lead, (rim) => (flat ? [{ x: lane, y: rim.y }, { x: lane, y: end.y }] : [{ x: rim.x, y: lane }, { x: end.x, y: lane }]));
    }
    for (const way of ways.filter((w) => w.side === side && leads.get(w.id) !== w)) {
      const end = meets(way);
      const out = laneAt(side);
      if (way.by === side) {
        routes.set(way, (rim) => (flat ? [{ x: out, y: rim.y }, { x: out, y: end.y }] : [{ x: rim.x, y: out }, { x: end.x, y: out }]));
        continue;
      }
      const lane = laneAt(way.by);
      const last = sideways(way.by) ? { x: lane, y: end.y } : { x: end.x, y: lane };
      const first = (rim: Pt) => (flat ? { x: out, y: rim.y } : { x: rim.x, y: out });
      if (flat !== sideways(way.by)) routes.set(way, (rim) => [first(rim), flat ? { x: out, y: lane } : { x: lane, y: out }, last]);
      else {
        // Right across: round by the foot, or for what is above or below, by the left.
        const round = laneAt(flat ? "bottom" : "left");
        routes.set(way, (rim) => [first(rim), ...(flat ? [{ x: out, y: round }, { x: lane, y: round }] : [{ x: round, y: out }, { x: round, y: lane }]), last]);
      }
    }
    const depth = Math.max(ROUND_GAP, words, LANE_OFF * 2 + LANE_STEP * lanes[side]);
    list.forEach(({ n, want }, i) => {
      const c = Math.abs(spots[i]! - want) <= 1 ? want : spots[i]!;
      captions.set(n.id, side);
      at.set(n.id, {
        x: side === "left" ? frame.x - depth - n.w : side === "right" ? frame.x + frame.w + depth : c - n.w / 2,
        y: side === "top" ? frame.y - depth - n.h : side === "bottom" ? frame.y + frame.h + depth : c - n.h / 2,
      });
    });
  }

  // ── The lines ──
  const square = resolveRouting(input.routing) === "orthogonal";
  const byEdge = new Map(ways.map((w) => [w.edge.id, w]));
  const edges = input.edges.map((e) => {
    const way = byEdge.get(e.id);
    if (!way) return e;
    const node = outer.get(way.id)!;
    const rim = rimOf({ node, side: way.side, arrows: [] }, at.get(way.id)!);
    const end = meets(way);
    const path = straightened([rim, ...(routes.get(way)?.(rim) ?? []), end]);
    const there = { side: FACING[way.side], auto: true as const };
    const here = { side: way.by, t: Math.round(way.t * 10000) / 10000, auto: true as const };
    const ordered = way.enters ? path : [...path].reverse();
    const { points: _points, start: _start, end: _end, ...rest } = e;
    // Its words by what is outside, in the clear between that and the frame.
    const total = path.reduce((sum, p, i) => (i ? sum + Math.abs(p.x - path[i - 1]!.x) + Math.abs(p.y - path[i - 1]!.y) : 0), 0);
    const gap = Math.abs(path[1]!.x - rim.x) + Math.abs(path[1]!.y - rim.y);
    const clear = Math.min(gap, ROUND_GAP) / 2 / Math.max(1, total);
    return {
      ...rest,
      ...(e.label.trim() ? { labelT: Math.round((way.enters ? clear : 1 - clear) * 1000) / 1000 } : {}),
      ...(square || e.routing === "orthogonal" ? {} : { routing: "orthogonal" as const }),
      start: way.enters ? there : here,
      end: way.enters ? here : there,
      ...(ordered.length > 2 ? { points: ordered.slice(1, -1).map((p): [number, number] => [Math.round(p.x), Math.round(p.y)]) } : {}),
    } as DiagramEdge;
  });
  return { frame, at, edges, captions };
}
