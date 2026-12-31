/**
 * arrange-offer.ts — whether a diagram that has just been opened is worth
 * offering to arrange, and the words that say why.
 *
 * Only for one whose names can't be read for what lies over them: mostly a
 * diagram an AI wrote with positions of its own. A plain, cramped or unusual
 * picture is its author's business, and is never remarked on.
 */
import { lintLayout, type LintLayoutOptions } from "../contract/layout-lint";
import { COLLAPSED_SIZE, type DiagramTemplate } from "../contract/schema";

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

/** Closer than this is touching, not covering. */
const TOUCHING = 4;

/** Of the groups that were closed and are open now, the first that lies over a box beside it: what stood there had moved up while it was closed. */
export function openedOver(template: DiagramTemplate, wasClosed: ReadonlySet<string>): { id: string; label: string } | null {
  if (template.settings?.arrange === "roadmap") return null;
  for (const group of template.nodes) {
    if (group.collapsed || !wasClosed.has(group.id)) continue;
    const covers = template.nodes.some((n) => {
      if (n.id === group.id || n.attached || n.outside || (n.parentId ?? null) !== (group.parentId ?? null)) return false;
      const { w, h } = n.collapsed ? COLLAPSED_SIZE : n;
      return n.x + w - group.x > TOUCHING && group.x + group.w - n.x > TOUCHING && n.y + h - group.y > TOUCHING && group.y + group.h - n.y > TOUCHING;
    });
    if (covers) return { id: group.id, label: group.label || group.id };
  }
  return null;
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

/** A level of a diagram by what is in it, wherever it stands: what was said of how much it holds. */
const levelKey = (template: DiagramTemplate, level: string | null): string =>
  `${level ?? ""}#${arrangementOf({ ...template, nodes: template.nodes.filter((n) => level === null || n.parentId === level).map((n) => ({ ...n, x: 0, y: 0 })).sort((a, b) => (a.id < b.id ? -1 : 1)) })}`.replace(/\s/g, "_");

/** Whether someone has already said what they think of this arrangement, or of how full one of its levels is, in this browser. */
export function wasAnswered(template: DiagramTemplate, level?: string | null): boolean {
  const key = level === undefined ? arrangementOf(template) : levelKey(template, level);
  return answeredHere.has(key) || answered().includes(key);
}

/** This arrangement was chosen, or left as it is: it isn't asked about again. Given a level, how full that is. */
export function rememberAnswer(template: DiagramTemplate, level?: string | null): void {
  const key = level === undefined ? arrangementOf(template) : levelKey(template, level);
  answeredHere.add(key);
  try {
    localStorage.setItem(ANSWERED_KEY, [...answered().filter((k) => k !== key), key].slice(-100).join(" "));
  } catch {
    // As above.
  }
}
