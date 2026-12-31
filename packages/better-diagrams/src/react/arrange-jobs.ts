/**
 * arrange-jobs.ts — what arranging a diagram takes, said as plain data, so that
 * it can be done here or in a worker and come to the same picture either way.
 *
 * Finding the best arrangement of a diagram past a few dozen boxes takes from a
 * moment to several seconds. `use-arranger.ts` decides where a job is done.
 */
import { arrangeBest, autoPlace, layoutCandidates, polishLayout, type ArrangeOptions, type LayoutCandidate } from "../contract/arrange";
import { directedLayout } from "../contract/directed";
import { placeImported } from "../contract/import/place";
import { autoLayout, type LayoutOptions } from "../contract/layout";
import { lintLayout } from "../contract/layout-lint";
import type { DiagramTemplate } from "../contract/schema";

export type ArrangeJob =
  /** Arrange as the document asks to be: Tidy, and every choice in the Layout panel. */
  | { do: "tidy"; template: DiagramTemplate; options: LayoutOptions }
  /** One family of layout, as a card in the gallery shows it. */
  | { do: "place"; template: DiagramTemplate; options: ArrangeOptions }
  /** Keep the arrangement there is unless another is clearly better. */
  | { do: "best"; template: DiagramTemplate; options: ArrangeOptions }
  /** Place what was brought in from another format, where it says nothing of where things stand. */
  | { do: "import"; template: DiagramTemplate; options: ArrangeOptions }
  | { do: "polish"; template: DiagramTemplate; options: ArrangeOptions }
  /** The pictures to choose between, and a directed flow with them where `directed` asks for one. */
  | { do: "compare"; template: DiagramTemplate; options: ArrangeOptions; directed: boolean };

export interface ArrangeResults {
  tidy: DiagramTemplate;
  place: DiagramTemplate;
  import: DiagramTemplate;
  /** `null` where the arrangement there was is the best of them. */
  best: { template: DiagramTemplate; polished: boolean } | null;
  /** `null` where there was nothing to improve. */
  polish: { template: DiagramTemplate; before: number; after: number } | null;
  compare: { candidates: LayoutCandidate[]; directed: { template: DiagramTemplate; score: number } | null };
}
export type ArrangeResult<J extends ArrangeJob> = ArrangeResults[J["do"]];

function done(job: ArrangeJob): ArrangeResults[ArrangeJob["do"]] {
  const { template, options } = job;
  switch (job.do) {
    case "tidy":
      return autoLayout(template, job.options);
    case "place":
      return autoPlace(template, job.options);
    case "import":
      return placeImported(template, job.options);
    case "best": {
      const { template: next, source } = arrangeBest(template, job.options);
      return source === "kept" ? null : { template: next, polished: source === "polished" };
    }
    case "polish": {
      const next = polishLayout(template, job.options);
      return next === template ? null : { template: next, before: lintLayout(template, options).score, after: lintLayout(next, options).score };
    }
    case "compare": {
      const arranged = job.directed ? directedLayout(template, job.options) : null;
      return { candidates: layoutCandidates(template, job.options), directed: arranged && { template: arranged, score: lintLayout(arranged, options).score } };
    }
  }
}

export const doArrange = <J extends ArrangeJob>(job: J): ArrangeResult<J> => done(job) as ArrangeResult<J>;

/**
 * Everything in a place of its own, for somebody who won't wait for the best
 * one: a single way round, where the time otherwise goes on comparing several.
 */
export function placeQuickly(template: DiagramTemplate, options: ArrangeOptions): DiagramTemplate {
  const { direction, inner } = template.settings?.layout ?? {};
  const way = direction && direction !== "auto" ? direction : "right";
  return autoPlace(template, { ...options, frames: "all", direction: way, inner: inner && inner !== "auto" ? inner : way, draft: true });
}
