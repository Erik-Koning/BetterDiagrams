/**
 * legend-sections.ts — the corner legend's sections, by name: what a click on
 * a section's title folds down to that title, on the canvas and in the
 * interactive HTML page alike, and what a host names to fold them itself
 * (`legendFolded`, `defaultLegendFolded`).
 */

/**
 * The legend's sections, top to bottom: the key to the notation (`elements`,
 * `lines`), the infrastructure providers, the `teams` of an organisation
 * chart, the relationship kinds, the lit
 * `paths` and `routes`, the `critical` path, the `plan`'s progress, the
 * `people` on its tasks, and the document's named `styles`. A section shows
 * only while the canvas has something for it.
 */
export const LEGEND_SECTIONS = [
  "elements",
  "lines",
  "infrastructure",
  "teams",
  "relationships",
  "paths",
  "routes",
  "critical",
  "plan",
  "people",
  "styles",
] as const;

/** One of `LEGEND_SECTIONS`. */
export type LegendSection = (typeof LEGEND_SECTIONS)[number];

const KNOWN = new Set<string>(LEGEND_SECTIONS);

/**
 * The sections in a host's list that the legend has, in the legend's order,
 * each once. Anything else — a typo, a section from a later version — is
 * dropped rather than failing, as `controls` treats a key it doesn't know.
 */
export function legendSections(input: readonly unknown[] | null | undefined): LegendSection[] {
  if (!Array.isArray(input)) return [];
  const asked = new Set(input.filter((s): s is string => typeof s === "string" && KNOWN.has(s)));
  return LEGEND_SECTIONS.filter((s) => asked.has(s));
}
