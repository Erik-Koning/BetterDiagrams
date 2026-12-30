/**
 * place-added.ts — boxes added to a diagram that's already laid out, given a
 * place without laying it out again.
 *
 * What an incremental edit needs: an agent (or an import, or a script) adds a
 * cache to an arrangement somebody made, and the cache has to go somewhere.
 * Arranging the whole diagram would find it a spot, and move every box the
 * person put where they wanted it on the way. This moves only the boxes it's
 * told about:
 *
 *  1. BESIDE WHAT IT'S WIRED TO. A box with a line to a box already in place,
 *     in the same frame, goes where the editor's quick-add would put a box
 *     added beside that one (`addConnected`): out from it the way the flow
 *     runs, at the arrangement's gap, in the nearest free spot. A box wired to
 *     one that's being placed too waits for it, so a chain of new boxes runs
 *     out from the arrangement one after another.
 *  2. IN FREE SPACE. A box with no line to anything in place in its frame is
 *     stacked below what its frame holds (`placeUnpositioned`).
 *
 * Deepest first: what a new group holds is placed inside it before the group
 * is placed, so the group finds its spot at the size it ends up.
 *
 * Nothing else moves, except as a quick-add moves it: a frame grows to hold
 * what's placed in it, and what the grown frame would cover moves along. A
 * locked box is never moved. The boxes keep their ids, sizes and everything
 * else; their lines keep their ids and order, and the route of each line to a
 * placed box is dropped, to be drawn afresh from where the box is now.
 */
import { addConnected } from "./add-connected";
import type { NodeInput } from "./edit";
import { reattach } from "./attached";
import { holdsTrees, treesAsBoxes } from "./outside";
import { fitLanes, isLane } from "./lane-fit";
import { placeUnpositioned } from "./layout";
import type { DiagramEdge, DiagramNode, DiagramTemplate } from "./schema";

/** How `placeAdded` places boxes. */
export interface PlaceAddedOptions {
  /** The kinds that hold other boxes: the registry's, when it has its own. */
  containerKinds?: readonly string[];
  /** The gap out from the box a placed one is wired to. Unset, the document's own. */
  rankGap?: number;
  /** The gap beside the boxes next to it. Unset, the document's own. */
  nodeGap?: number;
}

/** What `placeAdded` did. */
export interface PlaceAddedResult {
  /** The document with the boxes placed. The one given, when there was nothing to place. */
  template: DiagramTemplate;
  /** Placed beside a box they're wired to. */
  beside: string[];
  /** Stacked in free space: nothing in place in their frame is wired to them. */
  stacked: string[];
}

/** A zone grown round a box it's said to hold, keeping this much room past it. */
const ZONE_PAD = 24;

/**
 * Give the boxes `ids` names a place in `template`, beside what they're wired
 * to, moving nothing else. Ids that aren't there, and locked boxes, are left
 * out. Pure; the input is never touched.
 */
export function placeAdded(template: DiagramTemplate, ids: readonly string[], options: PlaceAddedOptions = {}): PlaceAddedResult {
  const known = new Map(template.nodes.map((n) => [n.id, n]));
  const pending = new Set(ids.filter((id) => known.has(id) && !known.get(id)!.locked && !known.get(id)!.outside && !known.get(id)!.attached && !known.get(id)!.at));
  const beside: string[] = [];
  const stacked: string[] = [];
  if (!pending.size) return { template, beside, stacked };
  if (holdsTrees(template)) {
    // A new mind map or fishbone is placed whole, and one that is there is one box in the way.
    let done: PlaceAddedResult = { template, beside, stacked };
    const placed = treesAsBoxes(template, (doc) => (done = placeAdded(doc, ids, options)).template, options.containerKinds);
    return { ...done, template: placed };
  }

  const depthOf = (id: string): number => {
    let depth = 0;
    const seen = new Set([id]);
    for (let p = known.get(id)?.parentId; p && known.has(p) && !seen.has(p); p = known.get(p)?.parentId) {
      seen.add(p);
      depth++;
    }
    return depth;
  };
  const levels = [...new Set([...pending].map(depthOf))].sort((a, b) => b - a);

  let doc = template;
  for (const level of levels) {
    const here = [...pending].filter((id) => depthOf(id) === level);
    let progress = true;
    while (progress) {
      progress = false;
      for (const id of here) {
        if (!pending.has(id)) continue;
        const next = placeBeside(doc, id, pending, options);
        if (!next) continue;
        doc = next;
        pending.delete(id);
        beside.push(id);
        progress = true;
      }
    }
    const left = here.filter((id) => pending.has(id));
    if (left.length) {
      doc = placeUnpositioned(doc, left, options.containerKinds ? { containerKinds: options.containerKinds } : {});
      for (const id of left) {
        pending.delete(id);
        stacked.push(id);
      }
    }
  }
  // A step that is new to a lane leaves the pool's lanes even.
  const laned = beside.filter((id) => isLane(known.get(known.get(id)?.parentId ?? "")));
  if (laned.length) doc = fitLanes(doc, { containerKinds: options.containerKinds, frames: "all", touching: new Set(laned) });
  return { template: reattach(doc), beside, stacked };
}

/** `doc` with the box `id` placed beside a box in place that it's wired to; null when there's none. */
function placeBeside(
  doc: DiagramTemplate,
  id: string,
  pending: ReadonlySet<string>,
  options: PlaceAddedOptions,
): DiagramTemplate | null {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const self = byId.get(id)!;
  const parent = self.parentId ?? null;
  const inPlace = (other: string) => {
    const n = byId.get(other);
    return !!n && !n.outside && !n.attached && other !== id && !pending.has(other) && (n.parentId ?? null) === parent;
  };
  // What leads into it first: a flow reads forward, so a box goes after what it follows.
  const wired = (e: DiagramEdge) => e.source !== e.target;
  const into = doc.edges.find((e) => wired(e) && e.target === id && inPlace(e.source));
  const out = into ? undefined : doc.edges.find((e) => wired(e) && e.source === id && inPlace(e.target));
  const anchor = into?.source ?? out?.target;
  if (!anchor) return null;

  // The box and what it holds come out while it's placed, so nothing it holds
  // stands in its way or counts as a box beside it.
  const held = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const n of doc.nodes) {
      if (n.parentId && held.has(n.parentId) && !held.has(n.id)) {
        held.add(n.id);
        grew = true;
      }
    }
  }
  const touches = (e: DiagramEdge) => held.has(e.source) || held.has(e.target);
  const without: DiagramTemplate = {
    ...doc,
    nodes: doc.nodes.filter((n) => !held.has(n.id)),
    edges: doc.edges.filter((e) => !touches(e)),
  };
  const { x: _x, y: _y, parentId: _parent, zoneId: _zone, ...rest } = self;
  const result = addConnected(without, anchor, {
    direction: into ? "after" : "before",
    node: rest as NodeInput,
    ...(options.containerKinds ? { containerKinds: options.containerKinds } : {}),
    ...(options.rankGap !== undefined ? { rankGap: options.rankGap } : {}),
    ...(options.nodeGap !== undefined ? { nodeGap: options.nodeGap } : {}),
  });
  if (!result) return null;

  // Every box as the quick-add left it, in the document's own order, the box
  // itself with only its place changed and what it holds as it was.
  const after = new Map(result.template.nodes.map((n) => [n.id, n]));
  const spot = after.get(id)!;
  let zones = result.template.zones;
  let zoneId = spot.zoneId;
  const said = self.zoneId ? zones?.find((z) => z.id === self.zoneId) : undefined;
  if (said && !parent && zoneId !== said.id) {
    // Said to be in a zone and placed past its edge: the zone grows to hold it.
    const x0 = Math.min(said.x, spot.x - ZONE_PAD);
    const y0 = Math.min(said.y, spot.y - ZONE_PAD);
    const x1 = Math.max(said.x + said.w, spot.x + spot.w + ZONE_PAD);
    const y1 = Math.max(said.y + said.h, spot.y + spot.h + ZONE_PAD);
    zones = zones!.map((z) => (z.id === said.id ? { ...z, x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : z));
    zoneId = said.id;
  }
  const placed: DiagramNode = { ...self, x: spot.x, y: spot.y };
  // Out of every zone, in the shape the document says "no zone" in.
  if (zoneId) placed.zoneId = zoneId;
  else if ("zoneId" in self) placed.zoneId = null;
  const nodes = doc.nodes.map((n) => (n.id === id ? placed : held.has(n.id) ? n : (after.get(n.id) ?? n)));

  // Every line as it was, in its order: a route the quick-add redrew for a
  // box that moved along is kept, and a placed box's lines lose theirs.
  const rerouted = new Map(result.template.edges.map((e) => [e.id, e]));
  const edges = doc.edges.map((e) => {
    if (touches(e)) {
      const { points: _stale, ...line } = e;
      return line as DiagramEdge;
    }
    return rerouted.get(e.id) ?? e;
  });
  return { ...result.template, nodes, edges, ...(zones ? { zones } : {}) };
}
