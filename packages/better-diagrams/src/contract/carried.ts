/**
 * carried.ts — what a box takes along through an arrangement: the events on
 * its edge (`DiagramNode.attached`), and what is only there to say something
 * about it, a process model's notes and data (`METHOD_BESIDE`).
 *
 * To an arrangement neither is a step of the flow. It sees the box alone, with
 * the room they need kept clear round it (`CARRIED`, which every arrangement
 * reads through `captionReach`, `hangAbove` and `hangBelow`), so the boxes of
 * one row still line up by their middles. Afterwards they are put back.
 */
import { attachedSide, markSide, settleAttached } from "./attached";
import { hasLanes, lanesRun } from "./lanes";
import { METHOD_BESIDE, METHOD_SITS_ON } from "./methods";
import { CARRIED, captionReach, type CaptionReach, type DiagramEdge, type DiagramNode, type DiagramTemplate } from "./schema";

/** From a box to what stands beside it (room for a right-angled line to turn), and from one of those to the next. */
const BESIDE_GAP = 60;
const BESIDE_ROW_GAP = 24;

interface Load {
  marks: DiagramNode[];
  beside: DiagramNode[];
}

/**
 * The notes and data that stand by a box, with the box each is by: the one it
 * is made by, or else the first it is joined to, on the same canvas and in the
 * same frame. One that is locked, or joined to nothing there, is a box like
 * any other. `own` are ids the arrangement places itself.
 */
export function besideHosts(template: DiagramTemplate, own: ReadonlySet<string> = new Set()): Map<string, string> {
  const out = new Map<string, string>();
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const isBeside = (n: DiagramNode | undefined) => !!n && METHOD_BESIDE.includes(n.kind as string);
  for (const n of template.nodes) {
    if (!isBeside(n) || n.locked || n.attached || own.has(n.id)) continue;
    const homes = (ends: readonly string[]) =>
      ends.flatMap((id) => {
        const end = byId.get(id);
        const home = end?.attached ? byId.get(end.attached.to) : end;
        return home && !isBeside(home) && (home.parentId ?? null) === (n.parentId ?? null) && (home.zoneId ?? null) === (n.zoneId ?? null) ? [home.id] : [];
      });
    const home = homes(template.edges.filter((e) => e.target === n.id).map((e) => e.source))[0] ?? homes(template.edges.filter((e) => e.source === n.id).map((e) => e.target))[0];
    if (home) out.set(n.id, home);
  }
  return out;
}

/** Whether a document has anything a box takes along through an arrangement. */
export const carriesAny = (template: DiagramTemplate): boolean => template.nodes.some((n) => n.attached || METHOD_BESIDE.includes(n.kind as string));

export interface CarryOptions {
  /** Boxes the arrangement places itself, whatever they are. */
  own?: Iterable<string>;
  /** Leave notes and data where they are drawn, as an arrangement that only tidies does. */
  marksOnly?: boolean;
  /** Notes stand over their box, or beside it. Default: over it, unless the document's lanes run down the page. */
  over?: boolean;
  /** Given what comes out, with lines to route. */
  settle?: (template: DiagramTemplate) => DiagramTemplate;
}

/** Run an arrangement over the boxes alone, and put what each carries back with it. */
export function carrying(template: DiagramTemplate, run: (template: DiagramTemplate) => DiagramTemplate, options: CarryOptions = {}): DiagramTemplate {
  const beside = options.marksOnly ? new Map<string, string>() : besideHosts(template, new Set(options.own));
  const loads = new Map<string, Load>();
  const loadOf = (id: string) => loads.get(id) ?? loads.set(id, { marks: [], beside: [] }).get(id)!;
  const homes = new Map<string, string>(beside);
  for (const n of template.nodes) {
    if (n.attached) {
      homes.set(n.id, n.attached.to);
      loadOf(n.attached.to).marks.push(n);
    } else if (beside.has(n.id)) loadOf(beside.get(n.id)!).beside.push(n);
  }
  if (!homes.size) return run(template);
  // Over the box in a process that runs across; past its side where lanes run down the page.
  const over = options.over ?? !(hasLanes(template) && lanesRun(template) === "down");
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const isMark = (id: string) => !!byId.get(id)?.attached;
  const holds = (frame: string, id: string) => {
    const seen = new Set<string>();
    for (let at = byId.get(id)?.parentId; at && !seen.has(at); at = byId.get(at)?.parentId) {
      if (at === frame) return true;
      seen.add(at);
    }
    return false;
  };

  const edges = template.edges.flatMap((e): DiagramEdge[] => {
    if (!homes.has(e.source) && !homes.has(e.target)) return [e];
    // What a note is about, and what reads a paper, order nothing.
    if (beside.has(e.source) || beside.has(e.target)) return [];
    const [source, target] = [homes.get(e.source) ?? e.source, homes.get(e.target) ?? e.target];
    // A port and what is inside its box: nothing either of them is placed by.
    if (source === target || holds(source, target) || holds(target, source)) return [];
    const { points: _points, start: _start, end: _end, ...rest } = e;
    // What happens when an event comes up is beside the main flow; a line through a port is its box's own.
    const event = isMark(e.source) && METHOD_SITS_ON[byId.get(e.source)!.kind as string] !== "box";
    return [{ ...rest, source, target, ...(event ? { secondary: true } : {}) }];
  });
  const laid = run({
    ...template,
    nodes: template.nodes.flatMap((n) => {
      if (homes.has(n.id)) return [];
      const load = loads.get(n.id);
      return [load ? ({ ...n, [CARRIED]: roomFor(n, load, over) } as DiagramNode) : n];
    }),
    edges,
  });

  const placed = new Map<string, DiagramNode>();
  for (const n of laid.nodes) {
    const { [CARRIED]: _room, ...bare } = n as DiagramNode & { [CARRIED]?: CaptionReach };
    placed.set(n.id, bare);
    const load = loads.get(n.id);
    if (load) for (const b of standBeside(bare, load, over)) placed.set(b.id, b);
  }
  const nodes = settleAttached(
    template.nodes.map((n) => placed.get(n.id) ?? n),
    (n) => isMark(n.id),
  );
  const drawn = new Map(laid.edges.map((e) => [e.id, e]));
  const settle = options.settle ?? ((t: DiagramTemplate) => t);
  return settle({
    ...laid,
    nodes,
    edges: template.edges.map((e) => {
      if (!homes.has(e.source) && !homes.has(e.target)) return drawn.get(e.id) ?? e;
      const by = beside.has(e.source) || beside.has(e.target);
      const pinned = (end: DiagramEdge["start"]) => !!end && !end.auto;
      if (by && (pinned(e.start) || pinned(e.end))) return e;
      const { points: _points, start: _start, end: _end, ...rest } = e;
      // From a mark, on the side it faces; between a box and what stands over it, straight down.
      const sideOf = (id: string, other: string) => {
        if (isMark(id)) return markSide(byId.get(id)!.attached!, other, (at) => byId.get(at)?.parentId);
        if (beside.get(id) === other) return over ? ("bottom" as const) : ("left" as const);
        if (beside.get(other) === id) return over ? ("top" as const) : ("right" as const);
        return undefined;
      };
      const [start, end] = [sideOf(e.source, e.target), sideOf(e.target, e.source)];
      return { ...rest, ...(start ? { start: { side: start, auto: true } } : {}), ...(end ? { end: { side: end, auto: true } } : {}) };
    }),
  });
}

/** How far past its box each side of a row of what stands beside it, and of the marks on its edge, reaches. */
function roomFor(host: DiagramNode, load: Load, over: boolean): CaptionReach {
  const room = { top: 0, right: 0, bottom: 0, left: 0 };
  for (const mark of load.marks) {
    const side = attachedSide(mark.attached!);
    const half = side === "top" || side === "bottom" ? mark.h / 2 : mark.w / 2;
    room[side] = Math.max(room[side], Math.ceil(half + captionReach({ ...mark, captionSide: undefined, ...(side === "left" || side === "right" ? { captionSide: side } : {}) })[side === "top" ? "bottom" : side]));
  }
  for (const b of standBeside(host, load, over)) {
    room.top = Math.max(room.top, host.y - b.y);
    room.left = Math.max(room.left, host.x - b.x);
    room.right = Math.max(room.right, b.x + b.w - host.x - host.w);
    room.bottom = Math.max(room.bottom, b.y + b.h - host.y - host.h);
  }
  return room;
}

/** A box's notes and data in a row over it, or in a column past its side. */
function standBeside(host: DiagramNode, load: Load, over: boolean): DiagramNode[] {
  if (!load.beside.length) return [];
  const taken = Math.max(0, ...load.marks.flatMap((m) => (attachedSide(m.attached!) === (over ? "top" : "right") ? [m.h / 2 + 24] : [])));
  const size = (n: DiagramNode) => (over ? n.w : n.h);
  const length = load.beside.reduce((sum, n) => sum + size(n), 0) + (load.beside.length - 1) * BESIDE_ROW_GAP;
  let at = Math.round((over ? host.x + host.w / 2 : host.y + host.h / 2) - length / 2);
  return load.beside.map((n) => {
    const next = over ? { x: at, y: host.y - taken - BESIDE_GAP - n.h } : { x: host.x + host.w + taken + BESIDE_GAP, y: at };
    at += size(n) + BESIDE_ROW_GAP;
    return { ...n, ...next };
  });
}
