/**
 * attached.ts — a mark that sits on a box's edge: the timer on a task that
 * says what happens when it takes too long, a port on a component.
 *
 * The document says which box, which side and how far along it
 * (`DiagramNode.attached`). Where the mark stands on the canvas follows from
 * that and from nothing else, so however a box is moved (dragged, arranged,
 * resized, rewritten by an agent) its marks are still on it. `x` and `y` are
 * written out for whoever reads the file, and worked out again on reading.
 */
import type { DiagramNode, DiagramTemplate, EdgeAnchorSide } from "./schema";

export const ATTACHED_SIDES = ["bottom", "top", "right", "left"] as const satisfies readonly EdgeAnchorSide[];

export interface AttachedTo {
  /** The id of the box it sits on. */
  to: string;
  /** Which of the box's sides. Absent, the foot. */
  side?: EdgeAnchorSide;
  /** How far along that side, 0 (its left or top end) to 1. Absent, spread with the others there. */
  at?: number;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What a document says about being attached, read. Whether the box is there is `settleAttached`'s to see. */
export function validateAttached(raw: unknown): AttachedTo | undefined {
  const said = typeof raw === "string" ? { to: raw } : raw;
  if (!said || typeof said !== "object") return undefined;
  const { to, side, at } = said as Record<string, unknown>;
  if (typeof to !== "string" && typeof to !== "number") return undefined;
  const id = String(to).trim();
  if (!id) return undefined;
  return {
    to: id,
    ...((ATTACHED_SIDES as readonly unknown[]).includes(side) && side !== "bottom" ? { side: side as EdgeAnchorSide } : {}),
    ...(typeof at === "number" && Number.isFinite(at) ? { at: Math.min(1, Math.max(0, Math.round(at * 1000) / 1000)) } : {}),
  };
}

export const attachedSide = (attached: AttachedTo): EdgeAnchorSide => attached.side ?? "bottom";

const ACROSS: Record<EdgeAnchorSide, EdgeAnchorSide> = { top: "bottom", bottom: "top", left: "right", right: "left" };

/**
 * The side of a mark its line to `other` leaves by: away from the box, or into
 * it for a line to something drawn inside that box, as a port of an open block
 * is joined to the part that serves it.
 */
export function markSide(attached: AttachedTo, other: string | undefined, parentOf: (id: string) => string | null | undefined): EdgeAnchorSide {
  const side = attachedSide(attached);
  const seen = new Set<string>();
  for (let at = other === undefined ? undefined : parentOf(other); at && !seen.has(at); at = parentOf(at)) {
    if (at === attached.to) return ACROSS[side];
    seen.add(at);
  }
  return side;
}

/** The corner of a mark of this size, sitting on that place of a box's edge. */
export function attachedPoint(host: Box, mark: { w: number; h: number }, side: EdgeAnchorSide, at: number): { x: number; y: number } {
  const across = side === "top" || side === "bottom";
  const cx = across ? host.x + host.w * at : side === "left" ? host.x : host.x + host.w;
  const cy = across ? (side === "top" ? host.y : host.y + host.h) : host.y + host.h * at;
  return { x: Math.round(cx - mark.w / 2), y: Math.round(cy - mark.h / 2) };
}

/** The place on a box's edge nearest a point, and how far off it is: where a dragged mark lands. */
export function nearestEdge(host: Box, point: { x: number; y: number }): { side: EdgeAnchorSide; at: number; distance: number } {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const px = clamp(point.x, host.x, host.x + host.w);
  const py = clamp(point.y, host.y, host.y + host.h);
  const places: Array<{ side: EdgeAnchorSide; at: number; distance: number }> = [
    { side: "bottom", at: (px - host.x) / host.w, distance: Math.hypot(point.x - px, point.y - (host.y + host.h)) },
    { side: "top", at: (px - host.x) / host.w, distance: Math.hypot(point.x - px, point.y - host.y) },
    { side: "right", at: (py - host.y) / host.h, distance: Math.hypot(point.x - (host.x + host.w), point.y - py) },
    { side: "left", at: (py - host.y) / host.h, distance: Math.hypot(point.x - host.x, point.y - py) },
  ];
  const best = places.reduce((a, b) => (b.distance < a.distance ? b : a));
  return { ...best, at: Math.round(best.at * 1000) / 1000 };
}

/** The marks on each box, by the box's id. */
export function attachedTo(nodes: ReadonlyArray<Pick<DiagramNode, "id" | "attached">>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const n of nodes) {
    if (!n.attached) continue;
    const list = out.get(n.attached.to);
    if (list) list.push(n.id);
    else out.set(n.attached.to, [n.id]);
  }
  return out;
}

/**
 * Put every attached mark on its box's edge, on the box's own canvas. One that
 * names a box that isn't there, itself, a mark (`isMark`) or a note comes off,
 * and is a node like any other.
 */
export function settleAttached(nodes: DiagramNode[], isMark: (node: DiagramNode) => boolean): DiagramNode[] {
  if (!nodes.some((n) => n.attached)) return nodes;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const hostOf = (n: DiagramNode) => {
    const host = n.attached && isMark(n) ? byId.get(n.attached.to) : undefined;
    return host && host.id !== n.id && !host.attached && !isMark(host) && host.kind !== "point" && host.kind !== "text" ? host : undefined;
  };
  // Those that say no place along their side share it out, in the order they are written.
  const spread = new Map<string, string[]>();
  for (const n of nodes) {
    if (!hostOf(n) || n.attached!.at !== undefined) continue;
    const key = `${n.attached!.to}\u0000${attachedSide(n.attached!)}`;
    spread.set(key, [...(spread.get(key) ?? []), n.id]);
  }
  return nodes.map((n) => {
    if (!n.attached) return n;
    const host = hostOf(n);
    if (!host) {
      const { attached: _attached, ...free } = n;
      return free;
    }
    const { outside: _outside, ...rest } = n;
    const side = attachedSide(n.attached);
    const mates = spread.get(`${host.id}\u0000${side}`) ?? [];
    // One alone stands towards the end the flow leaves by, where its line has the shortest way out.
    const at = n.attached.at ?? (mates.length > 1 ? (mates.indexOf(n.id) + 1) / (mates.length + 1) : side === "bottom" || side === "top" ? 0.75 : 0.5);
    return { ...rest, parentId: host.parentId ?? null, zoneId: host.zoneId ?? null, ...(host.outside ? { outside: host.outside } : {}), ...attachedPoint(host, n, side, at) };
  });
}

/** A document whose boxes have moved, with every attached mark back on its box's edge. */
export function reattach(template: DiagramTemplate): DiagramTemplate {
  const nodes = settleAttached(template.nodes, (n) => !!n.attached);
  return nodes === template.nodes ? template : { ...template, nodes };
}
