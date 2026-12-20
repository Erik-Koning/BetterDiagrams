/**
 * @mosphere/better-diagrams/pptx — a diagram as a PowerPoint deck.
 *
 *   import { createRegistry, LIGHT_EXPORT_PALETTE } from "@mosphere/better-diagrams";
 *   import { renderTemplateToPptx, renderSequenceToPptx } from "@mosphere/better-diagrams/pptx";
 *
 *   const bytes = renderTemplateToPptx(doc, createRegistry(), LIGHT_EXPORT_PALETTE, { mode: "marketing" });
 *   writeFileSync("architecture.pptx", bytes);
 *   // The same levels read as a hierarchy, as the editor's Hierarchy view draws them:
 *   writeFileSync("hierarchy.pptx", renderTemplateToPptx(doc, createRegistry(), LIGHT_EXPORT_PALETTE, { view: "hierarchy" }));
 *   // A sequence diagram:
 *   writeFileSync("checkout.pptx", renderSequenceToPptx(sequence, LIGHT_EXPORT_PALETTE));
 *
 * Every deck opens on a title slide (`titleSlide: false` leaves it out) and
 * carries speaker notes: each slide's boxes that have a description, and
 * what the level itself is.
 *
 * Its own entry so the main bundle never carries it: the editor's PowerPoint
 * exports load this module with `import()` when one is asked for.
 */
export { renderTemplateToPptx, renderSequenceToPptx, type PptxOptions } from "./deck";
