/**
 * arrange-offer.ts — whether a diagram that has just been opened is worth
 * offering to arrange, and the words that say why.
 *
 * Only for one whose names can't be read for what lies over them: mostly a
 * diagram an AI wrote with positions of its own. A plain, cramped or unusual
 * picture is its author's business, and is never remarked on.
 */
import { lintLayout, type LintLayoutOptions } from "../contract/layout-lint";
import type { DiagramTemplate } from "../contract/schema";

/** Under this the picture is wrong in many places, not one. */
const POOR = 50;
/** More than this and measuring it would be felt while the diagram opens. */
const MOST = 400;
/**
 * Boxes on boxes are always cleared. Lines over names aren't, in a diagram
 * dense enough: past this many boxes and lines the best arrangement there is
 * can still have some, and offering it again would be offering nothing.
 * (Finding out takes seconds, which opening a diagram hasn't got.)
 */
const LINES_CLEAR = 60;

export interface ArrangeOffer {
  /** Why it is made, in a sentence. */
  why: string;
  /** Boxes lie on boxes: there is no arrangement here to keep. */
  piled: boolean;
}

export function arrangeOffer(template: DiagramTemplate, options: LintLayoutOptions): ArrangeOffer | null {
  // A roadmap stands by its dates, and a locked box stays where it is put.
  if (template.settings?.arrange === "roadmap" || template.nodes.length + template.edges.length > MOST) return null;
  const { score, counts } = lintLayout(template, options);
  const size = template.nodes.length + template.edges.length;
  if (score >= POOR) return null;
  const said = (counts["words-collision"] ?? 0) + (counts["line-over-title"] ?? 0) + (counts["line-through-box"] ?? 0);
  const boxes = counts["box-overlap"] ?? 0;
  if (!boxes && (!said || size > LINES_CLEAR)) return null;
  return { piled: boxes > 0, why: boxes && said ? "Boxes and lines cover some names." : boxes ? "Some boxes cover others." : "Lines cover some names." };
}

const ANSWERED_KEY = "better-diagrams:arranged";
const answeredHere = new Set<string>();

/** Where everything is, short enough to keep. */
function arrangementOf(template: DiagramTemplate): string {
  let hash = 5381;
  for (const n of template.nodes) {
    for (const c of `${n.id}:${Math.round(n.x)},${Math.round(n.y)};`) hash = ((hash << 5) + hash + c.charCodeAt(0)) | 0;
  }
  return (hash >>> 0).toString(36);
}

const answered = (): string[] => {
  try {
    return (localStorage.getItem(ANSWERED_KEY) ?? "").split(" ").filter(Boolean);
  } catch {
    // Storage can be blocked, or missing: the page remembers instead.
    return [];
  }
};

/** Whether someone has already said what they think of this arrangement, in this browser. */
export function wasAnswered(template: DiagramTemplate): boolean {
  const key = arrangementOf(template);
  return answeredHere.has(key) || answered().includes(key);
}

/** This arrangement was chosen, or left as it is: it isn't asked about again. */
export function rememberAnswer(template: DiagramTemplate): void {
  const key = arrangementOf(template);
  answeredHere.add(key);
  try {
    localStorage.setItem(ANSWERED_KEY, [...answered().filter((k) => k !== key), key].slice(-100).join(" "));
  } catch {
    // As above.
  }
}
