/**
 * import/place.ts — an imported diagram with everything in its place.
 *
 * Most formats say nothing of where things stand, or say it for boxes of
 * another size. One that does, a BPMN file with its drawing, keeps it.
 */
import { arrangeBest, type ArrangeOptions } from "../arrange";
import { autoLayout } from "../layout";
import type { DiagramTemplate } from "../schema";

/** Past this many boxes, measuring several arrangements to keep the best is a wait. */
const MEASURED = 160;

export function placeImported(doc: DiagramTemplate, options: ArrangeOptions = {}): DiagramTemplate {
  if (doc.nodes.length < 2 || doc.nodes.some((n) => n.x !== 0 || n.y !== 0)) return doc;
  // Every frame: a diagram with levels has nobody's arrangement on any of them.
  const everywhere = { ...options, frames: "all" as const };
  // One that names its arrangement, a plan along its dates, is laid out by that.
  return (doc.settings?.arrange ?? "auto") === "auto" && doc.nodes.length <= MEASURED ? arrangeBest(doc, everywhere).template : autoLayout(doc, everywhere);
}
