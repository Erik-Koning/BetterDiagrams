/**
 * attached-marks.ts — events on the edges of tasks, on the canvas.
 *
 * The document says which box a mark sits on, which side, and how far along
 * (`DiagramNode.attached`). The canvas has positions, so three things keep the
 * two in step: a box that is dragged or resized takes its marks along in the
 * same change (`withAttachedMarks`), a mark that is dragged clings to an edge
 * it comes near (the same function, and `edgeUnder` where it is let go), and
 * after any other edit whatever is out of place is put back (`strayMarks`).
 */
import type { Node, NodeChange } from "@xyflow/react";
import { attachedPoint, nearestEdge, settleAttached, type AttachedTo } from "../contract/attached";
import { canSitOn, isBoundaryNodeId, isGhostNodeId, isZoneNodeId, type DiagramNode, type DiagramNodeData } from "../contract/schema";

/** How near an edge a dragged mark's middle has to come to cling to it. */
const CLING = 14;

const dataOf = (n: Node) => n.data as DiagramNodeData;
const sizeOf = (n: Node) => ({ w: n.width ?? n.measured?.width ?? 0, h: n.height ?? n.measured?.height ?? 0 });

/** Each node's corner on the canvas, for nodes whose positions are in their parents' frames. */
function placesOf(nodes: readonly Node[]): (id: string) => { x: number; y: number } {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return (id) => {
    let [x, y] = [0, 0];
    const seen = new Set<string>();
    for (let n = byId.get(id); n && !seen.has(n.id); n = n.parentId ? byId.get(n.parentId) : undefined) {
      seen.add(n.id);
      x += n.position.x;
      y += n.position.y;
    }
    return { x, y };
  };
}

/** The box whose edge a mark's middle is on or near, if it is one the mark can sit on. */
export function edgeUnder(
  mark: { id: string; kind: string; x: number; y: number; w: number; h: number },
  nodes: readonly Node[],
): { host: Node; attached: AttachedTo; x: number; y: number } | null {
  const place = placesOf(nodes);
  const middle = { x: mark.x + mark.w / 2, y: mark.y + mark.h / 2 };
  let best: { host: Node; attached: AttachedTo; x: number; y: number; distance: number } | null = null;
  for (const host of nodes) {
    if (host.id === mark.id || isZoneNodeId(host.id) || isGhostNodeId(host.id) || isBoundaryNodeId(host.id)) continue;
    if (dataOf(host).attached || !canSitOn(mark.kind, dataOf(host).kind)) continue;
    const box = { ...place(host.id), ...sizeOf(host) };
    if (!box.w || !box.h) continue;
    const { side, at, distance } = nearestEdge(box, middle);
    if (distance > CLING || (best && best.distance <= distance)) continue;
    best = { host, attached: { to: host.id, ...(side === "bottom" ? {} : { side }), at }, distance, ...attachedPoint(box, mark, side, at) };
  }
  return best;
}

/** The canvas's changes, with the marks of every box they move or resize moved too, and a dragged mark clinging to an edge it is near. */
export function withAttachedMarks(changes: NodeChange[], nodes: readonly Node[]): NodeChange[] {
  if (!changes.some((c) => c.type === "position" || c.type === "dimensions")) return changes;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const next = new Map<string, Node>();
  const now = (id: string) => next.get(id) ?? byId.get(id);
  for (const change of changes) {
    if (change.type === "position" && change.position && byId.has(change.id)) next.set(change.id, { ...now(change.id)!, position: change.position });
    if (change.type === "dimensions" && change.dimensions && byId.has(change.id)) {
      next.set(change.id, { ...now(change.id)!, width: change.dimensions.width, height: change.dimensions.height });
    }
  }
  let out = changes;
  const place = (id: string, position: { x: number; y: number }) => {
    const said = out.findIndex((c) => c.type === "position" && c.id === id);
    out = said < 0 ? [...out, { id, type: "position", position }] : out.map((c, i) => (i === said ? { ...c, position } : c));
  };

  // A mark dragged on its own clings to the edge it is near, its own box's or another's.
  const dragged = changes.filter((c) => c.type === "position" && c.dragging && c.position);
  const alone = dragged.length === 1 ? now((dragged[0] as { id: string }).id) : undefined;
  if (alone) {
    const all = nodes.map((n) => next.get(n.id) ?? n);
    const at = placesOf(all)(alone.id);
    const under = edgeUnder({ id: alone.id, kind: dataOf(alone).kind, ...at, ...sizeOf(alone) }, all);
    if (under) place(alone.id, { x: alone.position.x + under.x - at.x, y: alone.position.y + under.y - at.y });
  }

  const boxes = new Set([...next.keys()]);
  if (!nodes.some((n) => dataOf(n).attached && boxes.has(dataOf(n).attached!.to))) return out;
  for (const [id, at] of settledMarks(nodes.map((n) => next.get(n.id) ?? n))) {
    if (id !== alone?.id && boxes.has(dataOf(byId.get(id)!).attached!.to)) place(id, at.position);
  }
  return out;
}

/** Where every attached mark on the canvas belongs, by its id. */
function settledMarks(nodes: readonly Node[]): Map<string, { position: { x: number; y: number }; parentId: string | undefined }> {
  const boxes = nodes.flatMap((n) =>
    isZoneNodeId(n.id) ? [] : [{ id: n.id, kind: dataOf(n).kind, attached: dataOf(n).attached, parentId: n.parentId ?? null, x: n.position.x, y: n.position.y, ...sizeOf(n) } as DiagramNode],
  );
  return new Map(
    settleAttached(boxes, (n) => !!n.attached).flatMap((n) => (n.attached ? [[n.id, { position: { x: n.x, y: n.y }, parentId: n.parentId ?? undefined }] as const] : [])),
  );
}

/** The attached marks that are not where their boxes are, with where they belong: none being dragged. */
export function strayMarks(nodes: readonly Node[]): ReturnType<typeof settledMarks> {
  if (!nodes.some((n) => dataOf(n)?.attached)) return new Map();
  const settled = settledMarks(nodes);
  for (const n of nodes) {
    const at = settled.get(n.id);
    if (at && (n.dragging || (Math.abs(at.position.x - n.position.x) < 1 && Math.abs(at.position.y - n.position.y) < 1 && at.parentId === n.parentId))) settled.delete(n.id);
  }
  return settled;
}

/** What an attached mark says once it is moved by hand: along the side it is on, never off it. */
export function slidAlong(mark: Node, nodes: readonly Node[], dx: number, dy: number): AttachedTo | null {
  const attached = dataOf(mark).attached;
  const host = attached && nodes.find((n) => n.id === attached.to);
  if (!attached || !host) return null;
  const box = { x: host.position.x, y: host.position.y, ...sizeOf(host) };
  const size = sizeOf(mark);
  const across = attached.side !== "left" && attached.side !== "right";
  // From where it says it is, when it says: a key held down asks again before the canvas has moved it.
  const from = attached.at ?? (across ? (mark.position.x + size.w / 2 - box.x) / box.w : (mark.position.y + size.h / 2 - box.y) / box.h);
  const at = from + (across ? dx / box.w : dy / box.h);
  return { ...attached, at: Math.min(1, Math.max(0, Math.round(at * 10000) / 10000)) };
}
