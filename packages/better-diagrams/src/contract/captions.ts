/**
 * Where a glyph's name is drawn.
 *
 * An event or a gateway is a small mark with its name beside it, and the name
 * goes under the mark unless a line leaves or arrives there — a branch that
 * turns down out of a gateway, the way on from a start in a process that
 * reads down the page. Then it goes to the first side no line uses: above,
 * then right, then left. With a line on every side it stays under the mark.
 *
 * Worked out from the lines as they are drawn and never stored: a line moved
 * to another side takes the name's place, and the name moves off it. A node
 * that states a side (`captionSide`) keeps it, whatever the lines do.
 */
import { attachedSide } from "./attached";
import { endSides, type Box } from "./geometry";
import { CAPTION_GAP, CAPTION_SIDE_GAP, captionSize } from "./shapes";
import { CAPTION_SIDES, captionShift, isGlyphKind, type CaptionSide, type DiagramEdge, type DiagramNode, type DiagramTemplate } from "./schema";

export type { CaptionSide } from "./schema";

/** The sides a name is tried on, in order. */
const CAPTION_ORDER: readonly CaptionSide[] = CAPTION_SIDES;

/** Where a glyph's name is drawn, `at` being its mark on the canvas and `side` where the name stands. None for a glyph with no name. */
export function captionRect(
  node: Pick<DiagramNode, "label" | "w" | "h" | "attached">,
  at: { x: number; y: number },
  side: CaptionSide,
): { x: number; y: number; w: number; h: number } | undefined {
  const size = captionSize(node.label);
  if (!size.w) return undefined;
  const h = size.h - CAPTION_GAP;
  const { dx, dy } = captionShift(node, side);
  const x = side === "right" ? at.x + node.w + CAPTION_SIDE_GAP : side === "left" ? at.x - CAPTION_SIDE_GAP - size.w : at.x + (node.w - size.w) / 2;
  const y = side === "bottom" ? at.y + node.h + CAPTION_GAP : side === "top" ? at.y - CAPTION_GAP - h : at.y + (node.h - h) / 2;
  return { x: x + dx, y: y + dy, w: size.w, h };
}

/**
 * The side each glyph's name is drawn on, for the glyphs that are not simply
 * under their mark: a glyph missing from the map is "bottom".
 */
export function captionSides(
  template: { nodes: readonly DiagramNode[]; edges: readonly DiagramEdge[] } | DiagramTemplate,
): Map<string, CaptionSide> {
  const out = new Map<string, CaptionSide>();
  const glyphs = template.nodes.filter((n) => isGlyphKind(n.kind as string) && n.label.trim() !== "");
  if (!glyphs.length) return out;
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const boxes = new Map<string, Box>();
  const boxOf = (id: string): Box | undefined => {
    const known = boxes.get(id);
    if (known) return known;
    let node = byId.get(id);
    if (!node) return undefined;
    const box = { x: node.x, y: node.y, width: node.w, height: node.h };
    const seen = new Set<string>([id]);
    while (node.parentId && byId.has(node.parentId) && !seen.has(node.parentId)) {
      seen.add(node.parentId);
      node = byId.get(node.parentId)!;
      box.x += node.x;
      box.y += node.y;
    }
    boxes.set(id, box);
    return box;
  };
  const named = new Set(glyphs.map((n) => n.id));
  const used = new Map<string, Set<string>>();
  const use = (id: string, side: string) => {
    if (!named.has(id)) return;
    const sides = used.get(id);
    if (sides) sides.add(side);
    else used.set(id, new Set([side]));
  };
  for (const edge of template.edges) {
    if (!named.has(edge.source) && !named.has(edge.target)) continue;
    if (edge.source === edge.target) {
      // A loop with nothing said leaves by the right and returns by the top (`selfLoopGeometry`).
      use(edge.source, edge.start?.side ?? edge.end?.side ?? "right");
      use(edge.source, edge.end?.side ?? edge.start?.side ?? "top");
      continue;
    }
    const source = boxOf(edge.source);
    const target = boxOf(edge.target);
    if (!source || !target) continue;
    const sides = endSides(source, target, { start: edge.start, end: edge.end, points: edge.points });
    use(edge.source, sides.start);
    use(edge.target, sides.end);
  }
  for (const [id, sides] of used) {
    if (byId.get(id)!.attached) continue;
    const free = CAPTION_ORDER.find((side) => !sides.has(side));
    if (free && free !== "bottom") out.set(id, free);
  }
  // On a box's edge a name goes out from the box, or to the end the flow comes
  // from, off the way its line leaves by. Never over the box.
  for (const node of glyphs) {
    if (!node.attached) continue;
    const on = attachedSide(node.attached);
    const taken = used.get(node.id);
    const order: CaptionSide[] = on === "bottom" || on === "top" ? [on, "left", "right"] : [on, "bottom", "top"];
    const side = order.find((s) => !taken?.has(s)) ?? order[1]!;
    if (side !== "bottom") out.set(node.id, side);
  }
  // A side the document states wins over the one the lines leave free.
  for (const node of glyphs) {
    if (!node.captionSide) continue;
    if (node.captionSide === "bottom") out.delete(node.id);
    else out.set(node.id, node.captionSide);
  }
  return out;
}
