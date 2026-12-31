/**
 * boundary-views.ts — the two other ways to see a boundary map.
 *
 * The level inside a box is a boundary map: the box is the frame in the
 * middle, what feeds it is on its left, what it offers is on its right and
 * what it runs on is below. Seen as a map (`placeRound`) every neighbour is a
 * box and every line says what it is, which answers "how does this relate to
 * what is round it". These two answer the other questions a box is opened with.
 *
 * Focus, "what is in here": the neighbours shrink to an icon and a name close
 * to the frame, and what a line said is said under the name of what it goes
 * to. The space goes to the middle, and nothing the map says is lost. A crowd
 * on one side stands two abreast, and past what can be read the least joined
 * of it folds into one name, "and 12 more", which opens.
 *
 * Summary, "what does it depend on": one card a side lists what stands there,
 * and one arrow joins it to the frame. Which line goes to which box inside is
 * shown for the neighbour, or the box, that is pointed at.
 *
 * Both are drawings of the same document as the map. Neither has places of its
 * own to keep: where somebody put something by hand is the map's.
 */
import { briefText, type NodeBrief } from "./brief";
import { placeRound, type RoundInput } from "./context-map";
import {
  BOUNDARY_NODE_PREFIX,
  GHOST_EDGE_PREFIX,
  type DiagramEdge,
  type DiagramNode,
  type LevelSide,
  type ViewEdge,
  type ViewNode,
} from "./schema";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What a view of a level makes of what is round the frame. */
export interface BoundaryPlan {
  frame: Rect;
  /** Each neighbour's place, the size it takes there, and how briefly it is drawn. */
  at: Map<string, Rect & { brief: NodeBrief; folded?: true }>;
  /** What the view adds of its own: the cards behind them, or a name for the ones that are folded. */
  cards: ViewNode[];
  edges: ViewEdge[];
}

/** What stands on each side of a level's frame, in a word: its card's title, and what its + offers. */
export const LEVEL_SIDE_NAMES: Record<LevelSide, string> = { left: "Sources", right: "APIs", bottom: "Technology", top: "Controls" };

/** Whether a side reads across, over or under the frame, rather than down beside it. */
const across = (side: LevelSide | undefined) => side === "bottom" || side === "top";

const SIDES: readonly LevelSide[] = ["left", "right", "bottom", "top"];
/** The side of a neighbour that faces the frame. */
const FACING = { left: "right", right: "left", bottom: "top", top: "bottom" } as const;

/**
 * The id of a side's card. It wears the frame's prefix, as part of the
 * scenery, with a name no node's id gives: an id here starts with a colon.
 */
export const levelCardId = (side: LevelSide): string => `${BOUNDARY_NODE_PREFIX}:${side}`;
/** The side a card on the canvas lists, or nothing for any other node. */
export const levelCardSide = (id: string): LevelSide | undefined => SIDES.find((side) => id === levelCardId(side));

/** The id of the name that stands for what is folded on a side. */
export const levelMoreId = (side: LevelSide): string => `${levelCardId(side)}:more`;
/** The side whose rest this stands for, or nothing for any other node. */
export const levelMoreSide = (id: string): LevelSide | undefined => SIDES.find((side) => id === levelMoreId(side));
/** The side that a level's own scenery is about, a card or a name for the rest: neither is anything of the document's. */
export const levelScenerySide = (id: string): LevelSide | undefined => levelCardSide(id) ?? levelMoreSide(id);

// ─── Focus ───────────────────────────────────────────────────────────────────

/** From the frame to the icons: room for an arrow and the badges on it. */
const FOCUS_GAP = 64;
/** The same beside a crowd, whose lines have further to go up and down. */
const CROWD_GAP = 116;
const FOCUS_STEP = 8;
/** Between two names under the frame, where they stand side by side. */
const FOCUS_APART = 24;
/** More than this on one side stands two abreast. */
const FOCUS_ABREAST = 12;
/** A side shows as many as this. With more, the last of them is the name for all the rest. */
const FOCUS_MOST = 24;
/** Opened, more than twice this down one side stands in more columns than two, this many in each. */
const FOCUS_ROWS = 40;
/** Between the two abreast, and left between two of the inner ones for the line of an outer one. */
const ABREAST_GAP = 28;
const ABREAST_LANE = 14;
/** How far past the inner ones an outer one's line keeps straight, and how far apart two of its lines leave. */
const LANE_OUT = 10;
const LINES_APART = 6;

export interface FocusOptions {
  containerKinds?: readonly string[];
  /** Sides opened by a reader, on which everything is shown. */
  opened?: readonly LevelSide[];
}

export function focusView(input: RoundInput, options: FocusOptions = {}): BoundaryPlan {
  const folds = foldsOf(input, options.opened);
  if (!folds.size) return shutAgain(placedBriefly(input, options), input, options.opened);
  const away = new Set([...folds.values()].flatMap((list) => list.map((n) => n.id)));
  const gone = (e: DiagramEdge) => away.has(e.source) || away.has(e.target);
  const plan = placedBriefly({ ...input, beside: input.beside.filter((n) => !away.has(n.id)), edges: input.edges.filter((e) => !gone(e)) }, options);
  const notes = notesOf(input);
  for (const [side, list] of folds) {
    const icon = side === "left" ? "right" : side === "right" ? "left" : "top";
    const names = list.map((n) => n.label.trim() || notes.get(n.id) || "a box with no name");
    const label = `and ${list.length} more`;
    const brief: NodeBrief = { icon, note: names.join(", ") };
    const { w, h } = briefText(label, brief);
    const { x, y } = afterAll(plan, input.beside.filter((n) => input.sides.get(n.id) === side && !away.has(n.id)).map((n) => n.id), side, { w, h });
    plan.cards.push({ id: levelMoreId(side), label, kind: "group", icon: "layers", description: "", parentId: null, x, y, w, h, locked: true, brief, more: { side, names } });
    for (const n of list) {
      const own: NodeBrief = { icon };
      plan.at.set(n.id, { x, y, w: briefText(n.label, own).w, h: briefText(n.label, own).h, brief: own, folded: true });
    }
    const arrow = arrowOf(side, input.frame.id, input.edges, new Set(list.map((n) => n.id)), levelMoreId(side));
    if (arrow) plan.edges.push(arrow);
  }
  return shutAgain({ ...plan, edges: [...plan.edges, ...input.edges.filter(gone)] }, input, options.opened);
}

/** What shuts a side that was opened, after the last of its names. */
function shutAgain(plan: BoundaryPlan, { beside, sides }: RoundInput, opened: readonly LevelSide[] = []): BoundaryPlan {
  for (const side of opened) {
    const list = beside.filter((n) => sides.get(n.id) === side);
    if (list.length <= FOCUS_MOST) continue;
    const label = "show fewer";
    const brief: NodeBrief = { icon: side === "left" ? "right" : side === "right" ? "left" : "top" };
    const { w, h } = briefText(label, brief);
    plan.cards.push({ id: levelMoreId(side), label, kind: "group", icon: "layers", description: "", parentId: null, ...afterAll(plan, list.map((n) => n.id), side, { w, h }), w, h, locked: true, brief, more: { side, names: [] } });
  }
  return plan;
}

/** What each crowded side folds: the ones with the fewest lines, and of those the last. */
function foldsOf({ beside, sides, edges }: RoundInput, opened: readonly LevelSide[] = []): Map<LevelSide, DiagramNode[]> {
  const lines = new Map<string, number>();
  for (const e of edges) for (const id of new Set([e.source, e.target])) lines.set(id, (lines.get(id) ?? 0) + 1);
  const folds = new Map<LevelSide, DiagramNode[]>();
  for (const side of SIDES) {
    const list = beside.filter((n) => sides.get(n.id) === side);
    if (list.length <= FOCUS_MOST || opened.includes(side)) continue;
    const kept = new Set([...list].sort((a, b) => (lines.get(b.id) ?? 0) - (lines.get(a.id) ?? 0)).slice(0, FOCUS_MOST - 1));
    folds.set(side, list.filter((n) => !kept.has(n)));
  }
  return folds;
}

/** The place after the last of a side's names: under them, or at the end of the row nearest the frame. */
function afterAll({ frame, at }: BoundaryPlan, ids: readonly string[], side: LevelSide, { w, h }: { w: number; h: number }): { x: number; y: number } {
  const there = ids.map((id) => at.get(id)!);
  if (!across(side)) {
    const near = side === "left" ? Math.max(...there.map((r) => r.x + r.w)) - w : Math.min(...there.map((r) => r.x));
    return { x: near, y: Math.max(...there.map((r) => r.y + r.h)) + FOCUS_STEP * 2 };
  }
  const near = side === "bottom" ? Math.min(...there.map((r) => r.y)) : Math.max(...there.map((r) => r.y + r.h)) - h;
  return { x: Math.max(frame.x, ...there.map((r) => r.x + r.w)) + FOCUS_APART, y: near };
}

function placedBriefly(input: RoundInput, options: FocusOptions): BoundaryPlan {
  const { beside, sides, edges } = input;
  const notes = notesOf(input);
  const brief = new Map(
    beside.map((n): [string, NodeBrief] => {
      const side = sides.get(n.id)!;
      const note = notes.get(n.id);
      return [n.id, { icon: side === "left" ? "right" : side === "right" ? "left" : "top", ...(note ? { note } : {}) }];
    }),
  );
  const size = new Map(beside.map((n) => [n.id, briefText(n.label, brief.get(n.id)!)]));
  const stands = new Set(beside.map((n) => n.id));
  const placed = (at: ReadonlyMap<string, { x: number; y: number }>) =>
    new Map(beside.map((n) => [n.id, { ...at.get(n.id)!, w: size.get(n.id)!.w, h: size.get(n.id)!.h, brief: brief.get(n.id)! }]));
  const on = (side: LevelSide) => beside.filter((n) => sides.get(n.id) === side);

  if ((["left", "right"] as const).some((side) => on(side).length > FOCUS_ROWS * 2)) {
    const at = new Map<string, { x: number; y: number }>();
    for (const side of SIDES) columns(input.frame, on(side), side, size, at);
    return { frame: rectOf(input.frame), at: placed(at), cards: [], edges: edges.map((e) => (isTo(e, stands) ? { ...inward(e, input), hush: "words" as const } : e)) };
  }

  // Names side by side want more between them than names one under another.
  const spare = (id: string) => (across(sides.get(id)) ? (FOCUS_APART - FOCUS_STEP) / 2 : 0);
  const quiet = edges.map((e) => (isTo(e, stands) ? wordless(e) : e));
  const round = (boxes: readonly DiagramNode[], lines: readonly DiagramEdge[], rankGap = FOCUS_GAP) =>
    placeRound(
      // Without their words the lines need no more than their arrows do.
      { ...input, beside: boxes, edges: lines },
      { ...(options.containerKinds ? { containerKinds: options.containerKinds } : {}), rankGap, nodeGap: FOCUS_STEP, tight: true },
    );
  const single = (n: DiagramNode) => plain(n, { w: size.get(n.id)!.w + spare(n.id) * 2, h: size.get(n.id)!.h });
  let plan = round(beside.map(single), quiet);
  let places = new Map([...plan.at].map(([id, p]) => [id, { x: p.x + spare(id), y: p.y }]));
  /** The straight start of each outer one's lines, out past the inner ones. */
  let lanes = new Map<string, Rect>();

  const crowded = SIDES.filter((side) => on(side).length > FOCUS_ABREAST);
  if (crowded.length) {
    // The arrangement of them all says who stands next to whom; then each two are placed as one.
    const abreast = crowded.map((side) => pairUp(side, on(side).sort((a, b) => (across(side) ? places.get(a.id)!.x - places.get(b.id)!.x : places.get(a.id)!.y - places.get(b.id)!.y)), size));
    const holder = new Map(abreast.flatMap((s) => s.pairs.flatMap((pair) => pair.map((n) => [n.id, pair[0]!.id] as const))));
    const boxes = [...beside.filter((n) => !holder.has(n.id)).map(single), ...abreast.flatMap((s) => s.pairs.map((pair) => plain(pair[0]!, s.box)))];
    plan = round(
      boxes,
      quiet.map((e) => ({ ...e, source: holder.get(e.source) ?? e.source, target: holder.get(e.target) ?? e.target })),
      CROWD_GAP,
    );
    places = new Map([...plan.at].map(([id, p]) => [id, { x: p.x + (holder.has(id) ? 0 : spare(id)), y: p.y }]));
    lanes = new Map();
    for (const s of abreast) for (const pair of s.pairs) s.unpack(pair, places.get(pair[0]!.id)!, places, lanes);
  }

  const set = new Map(plan.edges.map((e) => [e.id, e]));
  /** Under the frame a name is wider than its icon, and it is the icon that a line goes to. */
  const onIcon = (id: string, end: DiagramEdge["start"]) => (across(sides.get(id)) && (end?.side === "top" || end?.side === "bottom") && end.t === undefined ? { ...end, t: 0.5 } : end);
  const leave = crowded.length ? leaving(beside.filter((n) => crowded.includes(sides.get(n.id)!)), edges, plan, input, size) : new Map<string, number>();
  return {
    frame: plan.frame,
    at: placed(places),
    cards: [],
    edges: edges.map((e) => {
      const { points, ...ends } = set.get(e.id) ?? e;
      const { start: _start, end: _end, points: _points, ...rest } = e;
      const hush = isTo(e, stands) ? { hush: "words" as const } : {};
      const off = leave.get(e.id);
      if (off !== undefined) {
        const id = stands.has(e.source) ? e.source : e.target;
        const side = sides.get(id)!;
        const [{ x, y }, { w, h }] = [places.get(id)!, size.get(id)!];
        const mine = { side: FACING[side], t: 0.5 + off / (across(side) ? w : h) };
        const lane = lanes.get(id);
        const straight = lane && laneOf(lane, side, Math.round(across(side) ? x + w / 2 + off : y + h / 2 + off));
        const theirs = id === e.source ? ends.end : ends.start;
        return { ...rest, ...(id === e.source ? { start: mine, ...(theirs ? { end: theirs } : {}) } : { ...(theirs ? { start: theirs } : {}), end: mine }), ...(straight ? { points: id === e.source ? straight : straight.reverse() } : {}), ...hush };
      }
      const [start, end] = [onIcon(e.source, ends.start), onIcon(e.target, ends.end)];
      return { ...rest, ...(start ? { start } : {}), ...(end ? { end } : {}), ...(points ? { points } : {}), ...hush };
    }),
  };
}

/** The straight start of an outer one's line, past an inner one and a little further, so that it doesn't sag into it. */
function laneOf(inner: Rect, side: LevelSide, at: number): Array<[number, number]> {
  const wide = across(side);
  const [low, high] = wide ? [inner.y, inner.y + inner.h] : [inner.x, inner.x + inner.w];
  const out = side === "left" || side === "top" ? [low, high, high + LANE_OUT] : [high, low, low - LANE_OUT];
  return out.map((past) => (wide ? [at, Math.round(past)] : [Math.round(past), at]));
}

/** A crowded side's names in twos, the second of each two behind the first, level with the space after it. */
function pairUp(side: LevelSide, list: readonly DiagramNode[], size: ReadonlyMap<string, { w: number; h: number }>) {
  const pairs = Array.from({ length: Math.ceil(list.length / 2) }, (_, i) => list.slice(i * 2, i * 2 + 2));
  const inner = pairs.map((p) => size.get(p[0]!.id)!);
  const outer = pairs.flatMap((p) => (p[1] ? [size.get(p[1].id)!] : []));
  const wide = across(side);
  const most = (of: ReadonlyArray<{ w: number; h: number }>, key: "w" | "h") => Math.max(0, ...of.map((s) => s[key]));
  // Along the side everyone takes the room of the longest, so the spaces between come at even steps.
  const along = most([...inner, ...outer], wide ? "w" : "h");
  const lane = wide ? FOCUS_APART : ABREAST_LANE;
  const [near, far] = [most(inner, wide ? "h" : "w"), most(outer, wide ? "h" : "w")];
  const deep = near + (far ? ABREAST_GAP + far : 0);
  const box = wide ? { w: along + lane - FOCUS_STEP, h: deep } : { w: deep, h: along + lane - FOCUS_STEP };
  return {
    pairs,
    box,
    unpack(pair: readonly DiagramNode[], corner: { x: number; y: number }, at: Map<string, { x: number; y: number }>, lanes: Map<string, Rect>) {
      const face = wide ? (side === "bottom" ? corner.y : corner.y + deep) : side === "right" ? corner.x : corner.x + deep;
      pair.forEach((n, i) => {
        const { w, h } = size.get(n.id)!;
        const back = i ? near + ABREAST_GAP : 0;
        const middle = (wide ? corner.x : corner.y) + along / 2 + (i ? (along + lane) / 2 : 0);
        at.set(
          n.id,
          wide
            ? { x: middle - w / 2, y: side === "bottom" ? face + back : face - back - h }
            : { x: side === "right" ? face + back : face - back - w, y: middle - h / 2 },
        );
        if (i) lanes.set(n.id, wide ? { x: corner.x, y: side === "bottom" ? face : face - near, w: along, h: near } : { x: side === "right" ? face : face - near, y: corner.y, w: near, h: along });
      });
    },
  };
}

/** Where on its name each line to a crowded side leaves it, from the middle: in the order of what they go to, so none cross. */
function leaving(crowd: readonly DiagramNode[], edges: readonly DiagramEdge[], plan: { frame: Rect }, { inside, sides, frame }: RoundInput, size: ReadonlyMap<string, { w: number; h: number }>): Map<string, number> {
  const boxes = new Map(inside.map((n) => [n.id, n]));
  const out = new Map<string, number>();
  const ids = new Set(crowd.map((n) => n.id));
  for (const n of crowd) {
    const wide = across(sides.get(n.id));
    const middle = (id: string) => {
      const box = id === frame.id ? plan.frame : boxes.get(id);
      return box ? (wide ? box.x + box.w / 2 : box.y + box.h / 2) : 0;
    };
    const lines = edges.filter((e) => (e.source === n.id) !== (e.target === n.id) && !(ids.has(e.source) && ids.has(e.target)));
    const other = (e: DiagramEdge) => (e.source === n.id ? e.target : e.source);
    // To something else beside the frame it goes its own way.
    const joined = lines.filter((e) => other(e) === frame.id || boxes.has(other(e))).sort((a, b) => middle(other(a)) - middle(other(b)));
    const step = Math.min(LINES_APART, ((wide ? size.get(n.id)!.w : size.get(n.id)!.h) - 12) / Math.max(1, joined.length));
    joined.forEach((e, i) => out.set(e.id, (i - (joined.length - 1) / 2) * step));
  }
  return out;
}

/** A box for the arrangement to place: a plain card of a neighbour's size, with nothing hanging off it. */
function plain(n: DiagramNode, { w, h }: { w: number; h: number }): DiagramNode {
  return { id: n.id, label: "", kind: "service", icon: "server", description: "", parentId: null, x: 0, y: 0, w, h };
}

function wordless(e: DiagramEdge): DiagramEdge {
  const { tech: _tech, date: _date, labelAlign: _labelAlign, labelT: _labelT, ...rest } = e;
  return { ...rest, label: "" };
}

/** What the lines to each neighbour say, once each. */
function notesOf({ beside, edges }: RoundInput): Map<string, string> {
  const stands = new Set(beside.map((n) => n.id));
  const said = new Map<string, Set<string>>();
  for (const e of edges) {
    const words = e.label.trim() || e.tech?.trim();
    if (!words || !isTo(e, stands)) continue;
    const id = stands.has(e.source) ? e.source : e.target;
    (said.get(id) ?? said.set(id, new Set()).get(id)!).add(words);
  }
  return new Map([...said].map(([id, words]) => [id, [...words].join(" · ")]));
}

/** Columns going out from one side of the frame, or rows down from the foot of it, none much longer than the frame needs. */
function columns(frame: Rect, list: readonly DiagramNode[], side: LevelSide, size: ReadonlyMap<string, { w: number; h: number }>, at: Map<string, { x: number; y: number }>): void {
  const down = !across(side);
  const long = (n: DiagramNode) => (down ? size.get(n.id)!.h : size.get(n.id)!.w) + (down ? FOCUS_STEP : FOCUS_APART);
  const total = list.reduce((sum, n) => sum + long(n), 0);
  const parts = Math.max(1, Math.ceil(down ? list.length / FOCUS_ROWS : total / Math.max(frame.w, 640)));
  const per = Math.ceil(list.length / parts);
  let out = FOCUS_GAP;
  for (let i = 0; i < list.length; i += per) {
    const column = list.slice(i, i + per);
    let along = (down ? frame.y + frame.h / 2 : frame.x + frame.w / 2) - column.reduce((sum, n) => sum + long(n), 0) / 2;
    for (const n of column) {
      const { w } = size.get(n.id)!;
      at.set(n.id, down ? { x: side === "left" ? frame.x - out - w : frame.x + frame.w + out, y: along } : { x: along, y: side === "top" ? frame.y - out - size.get(n.id)!.h : frame.y + frame.h + out });
      along += long(n);
    }
    out += Math.max(...column.map((n) => (down ? size.get(n.id)!.w : size.get(n.id)!.h))) + (down ? FOCUS_STEP * 4 : FOCUS_STEP * 2);
  }
}

// ─── Summary ─────────────────────────────────────────────────────────────────

/** From the frame to a card. */
const CARD_GAP = 84;
/** A card's title, and the edge left round its rows. */
export const CARD_TITLE = 34;
const CARD_PAD = 8;
const ROW_STEP = 34;
const ROW_WIDTH = { least: 148, most: 236 };
/** How wide the card under the frame may be, however narrow that is. */
const BASE_WIDTH = 480;
/** Rows a card grows to before it takes a second column, and the most columns it takes. */
const CARD_ROWS = 8;
const CARD_COLUMNS = 3;

export function summaryView(input: RoundInput): BoundaryPlan {
  const { beside, sides, edges } = input;
  const frame = rectOf(input.frame);
  const stands = new Set(beside.map((n) => n.id));
  const notes = notesOf(input);
  const at: BoundaryPlan["at"] = new Map();
  const cards: ViewNode[] = [];
  const arrows: ViewEdge[] = [];

  for (const side of SIDES) {
    const list = beside.filter((n) => sides.get(n.id) === side);
    if (!list.length) continue;
    const wide = Math.min(ROW_WIDTH.most, Math.max(ROW_WIDTH.least, ...list.map((n) => briefText(n.label.trim(), { icon: "left" }).w)));
    const wideways = across(side);
    const columnsWide =
      wideways
        ? Math.min(list.length, Math.max(1, Math.floor((Math.max(frame.w, BASE_WIDTH) - CARD_PAD * 2) / wide)))
        : Math.min(CARD_COLUMNS, Math.ceil(list.length / Math.max(CARD_ROWS, Math.floor((frame.h - CARD_TITLE - CARD_PAD) / ROW_STEP))));
    const rows = Math.ceil(list.length / columnsWide);
    const w = CARD_PAD * 2 + wide * columnsWide;
    const h = CARD_TITLE + ROW_STEP * rows + CARD_PAD - 2;
    const x = Math.round(side === "left" ? frame.x - CARD_GAP - w : side === "right" ? frame.x + frame.w + CARD_GAP : frame.x + (frame.w - w) / 2);
    const y = Math.round(side === "bottom" ? frame.y + frame.h + CARD_GAP : side === "top" ? frame.y - CARD_GAP - h : frame.y + (frame.h - h) / 2);
    cards.push({
      id: levelCardId(side),
      label: LEVEL_SIDE_NAMES[side],
      kind: "group",
      icon: "box",
      description: "",
      parentId: null,
      x,
      y,
      w,
      h,
      locked: true,
      card: { count: list.length },
    });
    list.forEach((n, i) => {
      // The loose end of an arrow has no name: what the arrow says is what it is.
      const note = n.label.trim() ? undefined : notes.get(n.id);
      const brief: NodeBrief = { icon: "left", w: wide, ...(note ? { note } : {}) };
      // Under the frame they read across, as a row of things it stands on; beside it, down.
      const [column, row] = wideways ? [i % columnsWide, Math.floor(i / columnsWide)] : [Math.floor(i / rows), i % rows];
      at.set(n.id, { x: x + CARD_PAD + column * wide, y: y + CARD_TITLE + row * ROW_STEP, w: wide, h: briefText(n.label, brief).h, brief });
    });
    const arrow = arrowOf(side, input.frame.id, edges, new Set(list.map((n) => n.id)));
    if (arrow) arrows.push(arrow);
  }
  return { frame, at, cards, edges: [...edges.map((e) => (stands.has(e.source) || stands.has(e.target) ? { ...inward(e, input), hush: "line" as const } : e)), ...arrows] };
}

/** One arrow for all the lines to a side, pointing the ways they do. */
function arrowOf(side: LevelSide, frameId: string, edges: readonly DiagramEdge[], there: ReadonlySet<string>, stand = levelCardId(side)): ViewEdge | undefined {
  let into = false;
  let out = false;
  let any = false;
  for (const e of edges) {
    if (there.has(e.source) === there.has(e.target)) continue;
    any = true;
    if (e.direction === "none") continue;
    if (e.direction === "both") into = out = true;
    else if (there.has(e.source)) into = true;
    else out = true;
  }
  if (!any) return undefined;
  const card = { side: FACING[side], auto: true as const };
  const frame = { side, auto: true as const };
  const from = into || !out;
  return {
    id: `${GHOST_EDGE_PREFIX}:${side}`,
    source: from ? stand : frameId,
    target: from ? frameId : stand,
    label: "",
    style: "solid",
    color: "slate",
    start: from ? card : frame,
    end: from ? frame : card,
    ...(into && out ? { direction: "both" as const } : !into && !out ? { direction: "none" as const } : {}),
  };
}

// ─── Both ────────────────────────────────────────────────────────────────────

const rectOf = ({ x, y, w, h }: Rect): Rect => ({ x, y, w, h });

/** Whether a line joins one of these to something that is not. */
const isTo = (e: DiagramEdge, stands: ReadonlySet<string>) => stands.has(e.source) !== stands.has(e.target);

/** A line from a neighbour to the frame, or straight on through the side of it to the box inside that it is really to. */
function inward(e: DiagramEdge, { frame, sides }: RoundInput): DiagramEdge {
  const end = (id: string, other: string): DiagramEdge["start"] => {
    const mine = sides.get(id);
    const theirs = sides.get(other);
    if (mine) return theirs ? undefined : { side: FACING[mine], auto: true };
    return theirs ? { side: theirs, auto: true, ...(id === frame.id ? {} : { through: true as const }) } : undefined;
  };
  // A loop is its box's own, wherever that stands.
  if (e.source === e.target) return e;
  const start = end(e.source, e.target);
  const stop = end(e.target, e.source);
  const { start: _start, end: _end, points: _points, ...rest } = e;
  return { ...rest, ...(start ? { start } : {}), ...(stop ? { end: stop } : {}) };
}
