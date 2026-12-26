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
 * to. The space goes to the middle, and nothing the map says is lost.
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
  at: Map<string, Rect & { brief: NodeBrief }>;
  /** The cards behind them, if any. */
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

// ─── Focus ───────────────────────────────────────────────────────────────────

/** From the frame to the icons: room for an arrow and the badges on it. */
const FOCUS_GAP = 64;
const FOCUS_STEP = 8;
/** Between two names under the frame, where they stand side by side. */
const FOCUS_APART = 24;
/** More than this down one side stands in columns, going out. */
const FOCUS_ROWS = 40;

export function focusView(input: RoundInput, options: { containerKinds?: readonly string[] } = {}): BoundaryPlan {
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
  const crowded = (["left", "right"] as const).some((side) => beside.filter((n) => sides.get(n.id) === side).length > FOCUS_ROWS);

  if (crowded) {
    const at = new Map<string, { x: number; y: number }>();
    for (const side of SIDES) columns(input.frame, beside.filter((n) => sides.get(n.id) === side), side, size, at);
    return { frame: rectOf(input.frame), at: placed(at), cards: [], edges: edges.map((e) => (isTo(e, stands) ? { ...inward(e, input), hush: "words" as const } : e)) };
  }

  // Names side by side want more between them than names one under another.
  const spare = (id: string) => (across(sides.get(id)) ? (FOCUS_APART - FOCUS_STEP) / 2 : 0);
  const plan = placeRound(
    {
      ...input,
      beside: beside.map((n) => plain(n, { w: size.get(n.id)!.w + spare(n.id) * 2, h: size.get(n.id)!.h })),
      // Without their words the lines need no more than their arrows do.
      edges: edges.map((e) => (isTo(e, stands) ? wordless(e) : e)),
    },
    { ...options, rankGap: FOCUS_GAP, nodeGap: FOCUS_STEP, tight: true },
  );
  const set = new Map(plan.edges.map((e) => [e.id, e]));
  /** Under the frame a name is wider than its icon, and it is the icon that a line goes to. */
  const onIcon = (id: string, end: DiagramEdge["start"]) => (across(sides.get(id)) && (end?.side === "top" || end?.side === "bottom") && end.t === undefined ? { ...end, t: 0.5 } : end);
  return {
    frame: plan.frame,
    at: placed(new Map([...plan.at].map(([id, p]) => [id, { x: p.x + spare(id), y: p.y }]))),
    cards: [],
    edges: edges.map((e) => {
      const { points, ...ends } = set.get(e.id) ?? e;
      const [start, end] = [onIcon(e.source, ends.start), onIcon(e.target, ends.end)];
      const { start: _start, end: _end, points: _points, ...rest } = e;
      return { ...rest, ...(start ? { start } : {}), ...(end ? { end } : {}), ...(points ? { points } : {}), ...(isTo(e, stands) ? { hush: "words" as const } : {}) };
    }),
  };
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
function arrowOf(side: LevelSide, frameId: string, edges: readonly DiagramEdge[], there: ReadonlySet<string>): ViewEdge | undefined {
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
    source: from ? levelCardId(side) : frameId,
    target: from ? frameId : levelCardId(side),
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
