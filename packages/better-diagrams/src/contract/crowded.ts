/**
 * crowded.ts — a level with more on it than can be read at once, and the
 * group whose folding clears the most.
 *
 * Two things together make one: seen whole its names are too small to read,
 * and its lines go round and round, so a reader can't follow it in pieces
 * either. A long chain, a wall of notes or a tree is big and still reads.
 */
import { isLane } from "./lane-fit";
import { levelsOf } from "./left-out";
import { cardKindOf } from "./open-frames";
import { COLLAPSED_SIZE, CONTAINER_KINDS, absolutePosition, hiddenByCollapse, isBoundaryNodeId, levelOnlyEdges, rollUpLines, visibleAnchor, visibleElements, type DiagramNode, type DiagramTemplate } from "./schema";
import { scopedView } from "./scope";

/** A laptop's canvas, and the least a whole level can be shown at on one with its names still legible. */
const CANVAS = { width: 1400, height: 820 };
const LEAST_ZOOM = 0.5;
/** Fewer than this many boxes are read one by one. */
const FEWEST = 24;
/** Lines more than boxes. A tree has none, however big, and each one past that is another way round. */
const WAYS_ROUND = 12;
/** A group with more of the level in it than this is the level: folding it leaves nothing to look at. */
const MOST_FOLDED = 0.6;
/** Folding a group is offered when it takes this many lines away, or more. */
const FEWEST_LINES = 3;

export interface CrowdedLevel {
  /** The box whose inside it is; null for the top level. */
  level: string | null;
  /** What is drawn on it: boxes (a folded group is one), and lines. */
  boxes: number;
  lines: number;
  /** Its busiest open group, and what is drawn once it is folded. Absent when no group's folding would help. */
  fold?: { id: string; boxes: number; lines: number };
  /** The box the most lines meet at. */
  hub: string;
}

export interface CrowdedOptions {
  containerKinds?: readonly string[];
  /** Whether somebody has said of a box that its level is as it should be. */
  settled?: (node: DiagramNode) => boolean;
}

/** What a canvas draws of one level: its boxes, its frames and its lines. */
function drawnOn(view: DiagramTemplate, containers: ReadonlySet<string>) {
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  const options = { containerKinds: [...containers] };
  const visible = visibleElements(view);
  const hidden = hiddenByCollapse(view, options);
  const levelOnly = levelOnlyEdges(view);
  const shows = (id: string) => visible.nodes.has(id) && !hidden.has(id);
  const open = new Set(view.nodes.filter((n) => shows(n.id) && containers.has(n.kind as string) && view.nodes.some((m) => m.parentId === n.id && shows(m.id))).map((n) => n.id));
  const boxes = view.nodes.filter((n) => shows(n.id) && !open.has(n.id) && !isBoundaryNodeId(n.id) && n.kind !== "text" && n.kind !== "point");
  const edges = view.edges.filter((e) => visible.edges.has(e.id) && !levelOnly.has(e.id));
  const lines = (closed: ReadonlySet<string>) => rollUpLines(edges, (id) => visibleAnchor(id, byId, closed)).filter(({ source, target }) => visible.nodes.has(source) && visible.nodes.has(target) && !closed.has(source) && !closed.has(target));
  return { byId, hidden, open, boxes, lines };
}

/** How much of a layout is boxes, about: a twelfth. */
const ROOM_EACH = 12;

/** The zoom that shows all of it. Boxes nobody has placed yet, all in a heap, are taken to need the room they will. */
function wholeZoom(boxes: readonly DiagramNode[], byId: Map<string, DiagramNode>, containers: ReadonlySet<string>): number {
  let [left, top, right, bottom, area] = [Infinity, Infinity, -Infinity, -Infinity, 0];
  for (const n of boxes) {
    const { x, y } = absolutePosition(n, byId);
    const { w, h } = n.collapsed && containers.has(n.kind as string) ? COLLAPSED_SIZE : n;
    [left, top, right, bottom, area] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + w), Math.max(bottom, y + h), area + w * h];
  }
  if ((right - left) * (bottom - top) < area) return Math.sqrt((CANVAS.width * CANVAS.height) / (area * ROOM_EACH));
  return 1 / Math.max((right - left) / CANVAS.width, (bottom - top) / CANVAS.height);
}

function crowdedAt(view: DiagramTemplate, level: string | null, containers: ReadonlySet<string>, settled: CrowdedOptions["settled"]): CrowdedLevel | null {
  const { byId, hidden, open, boxes, lines: drawnLines } = drawnOn(view, containers);
  if (boxes.length < FEWEST || (settled && view.nodes.some((n) => (open.has(n.id) || boxes.includes(n)) && settled(n)))) return null;
  const lines = drawnLines(hidden);
  if (lines.length - boxes.length < WAYS_ROUND || wholeZoom(boxes, byId, containers) >= LEAST_ZOOM) return null;

  const around = (id: string) => {
    const groups: string[] = [];
    for (let at = byId.get(id)?.parentId; at && !groups.includes(at); at = byId.get(at)?.parentId) if (open.has(at)) groups.push(at);
    return groups;
  };
  const tally = new Map<string, { boxes: number; inside: number; crossing: number; to: Set<string> }>();
  const of = (id: string) => tally.get(id) ?? tally.set(id, { boxes: 0, inside: 0, crossing: 0, to: new Set() }).get(id)!;
  for (const n of boxes) for (const g of around(n.id)) of(g).boxes++;
  const met = new Map<string, number>();
  for (const { source, target } of lines) {
    for (const end of [source, target]) met.set(end, (met.get(end) ?? 0) + 1);
    const [from, to] = [around(source), around(target)];
    for (const g of from) {
      const t = of(g);
      if (to.includes(g)) t.inside++;
      else (t.crossing++, t.to.add(`>${target}`));
    }
    for (const g of to) if (!from.includes(g)) (of(g).crossing++, of(g).to.add(`<${source}`));
  }
  const fewer = (t: { inside: number; crossing: number; to: Set<string> }) => t.inside + t.crossing - t.to.size;
  // A lane is part of the process, a chart's boxes stand on values, and a box drawn open says what it is made of.
  const busiest = [...tally]
    .filter(([id, t]) => t.boxes >= 3 && t.boxes <= boxes.length * MOST_FOLDED && fewer(t) >= FEWEST_LINES && !isLane(byId.get(id)) && byId.get(id)!.kind !== "chart" && !cardKindOf(byId.get(id)!.kind as string))
    .sort(([, a], [, b]) => fewer(b) - fewer(a) || b.boxes - a.boxes)[0];
  let fold: CrowdedLevel["fold"];
  if (busiest) {
    const [id, { boxes: inside }] = busiest;
    const closed = new Set(hidden);
    for (const n of view.nodes) for (let at = n.parentId, seen = 0; at && seen < view.nodes.length; at = byId.get(at)?.parentId ?? null, seen++) if (at === id) closed.add(n.id);
    fold = { id, boxes: boxes.length - inside + 1, lines: drawnLines(closed).length };
  }
  const hub = [...met].sort(([, a], [, b]) => b - a)[0]![0];
  return { level, boxes: boxes.length, lines: lines.length, ...(fold ? { fold } : {}), hub };
}

/** Whether one level (null for the top) has more on it than can be read at once, and what would clear it. */
export function crowdedLevel(t: DiagramTemplate, level: string | null, { containerKinds = CONTAINER_KINDS, settled }: CrowdedOptions = {}): CrowdedLevel | null {
  if (t.nodes.length < FEWEST || t.edges.length < FEWEST + WAYS_ROUND) return null;
  return crowdedAt(level === null ? t : scopedView(t, level, { containerKinds: [...containerKinds] }), level, new Set(containerKinds), settled);
}

/** Whether a level's names can be read with all of it in sight, on a laptop's canvas. */
export function readsWhole(t: DiagramTemplate, level: string | null, { containerKinds = CONTAINER_KINDS }: CrowdedOptions = {}): boolean {
  const containers = new Set(containerKinds);
  const { boxes, byId } = drawnOn(level === null ? t : scopedView(t, level, { containerKinds: [...containerKinds] }), containers);
  return !boxes.length || wholeZoom(boxes, byId, containers) >= LEAST_ZOOM;
}

/** The levels of a diagram with more on them than can be read at once. */
export function crowdedLevels(t: DiagramTemplate, options: CrowdedOptions = {}): CrowdedLevel[] {
  if (t.nodes.length < FEWEST || t.edges.length < FEWEST + WAYS_ROUND) return [];
  return [null, ...levelsOf(t, options.containerKinds)].flatMap((level) => crowdedLevel(t, level, options) ?? []);
}
