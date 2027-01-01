/**
 * check.ts — what the editor makes of a diagram file once it's written, for
 * an agent: the reading it gives a file from disk, its Checks, and how its
 * layout measures. And the two changes that aren't an arrangement: a repair,
 * and a report of progress on its elements.
 *
 * Pure: a host's tools wrap it, and do the reading and writing.
 */
import { hotspotHeadline, hotspotView } from "../contract/hotspots";
import { placedNowhere } from "../contract/trees";
import { parseLlmJsonReport } from "../contract/json-repair";
import { LAYOUT_RULES, type LayoutReport, type LayoutRuleId } from "../contract/layout-lint";
import { leftOutByLevel } from "../contract/left-out";
import { lintTemplate } from "../contract/lint";
import { lintSequence } from "../contract/sequence-lint";
import type { DiagramTemplate } from "../contract/schema";
import type { SequenceTemplate } from "../contract/sequence";
import { messageCount } from "../contract/sequence-rows";
import { moveLaterWork, planLine } from "../contract/schedule";
import { applyStatePatchToText } from "../contract/state-patch";
import { keepUnplaced } from "../contract/validation-report";
import { ownVocabulary, type OwnVocabulary } from "../contract/schema";
import { plainJson } from "../disk/format";
import { isDiagram } from "../disk/store";
import { resolveRegistry } from "../react/registry";
import { day, standingOf, type DiagramHistory, type DiagramStanding } from "./history";
import { containerKinds, count, errorsIn, listed, measure, type AgentHost } from "./host";

/**
 * Below this layout score a picture wants arranging, as it does with any
 * error in it (boxes overlapping, a line through a box). Diagrams arranged
 * by hand, or by the editor, score 90 and up.
 */
export const MESSY_SCORE = 80;

/** A fix that is a choice, not something put right (`LintEdit.choice`). */
const isChoice = (fix: object) => (fix as { choice?: boolean }).choice === true;
const isMessy = (report: LayoutReport) => report.score < MESSY_SCORE || errorsIn(report).length > 0;

/**
 * The boxes `raw`, the file `doc` was read from, gives no position: no x or no
 * y that reads as a number. One standing outside its parent isn't among them:
 * its parent's level works out where it goes, so it never has a position.
 */
export function unplacedIds(doc: DiagramTemplate, raw: unknown): string[] {
  return keepUnplaced(doc, raw)
    .nodes.filter((n) => !n.outside && (n.x === undefined || n.y === undefined))
    .map((n) => n.id);
}

/**
 * The boxes still to be placed, and whether nothing is placed at all: written
 * without positions, or every box on the one spot. The editor lays such a
 * diagram out as it opens it.
 */
export function placementOf(doc: DiagramTemplate, raw: unknown): { unplaced: string[]; none: boolean } {
  const boxes = doc.nodes.filter((n) => !n.outside);
  const unplaced = unplacedIds(doc, raw);
  const none = boxes.length > 0 && (unplaced.length >= boxes.length || placedNowhere({ nodes: boxes, edges: doc.edges }));
  return { unplaced, none };
}

/** What a layout report found, by rule: errors, then the commonest warnings. */
function foundIn(report: LayoutReport): string {
  const rules = Object.entries(report.counts) as Array<[LayoutRuleId, number]>;
  const named = (severity: string, most: number) =>
    rules
      .filter(([rule, n]) => n > 0 && LAYOUT_RULES[rule]?.severity === severity)
      .sort((a, b) => b[1] - a[1])
      .slice(0, most)
      .map(([rule, n]) => `${LAYOUT_RULES[rule].label.toLowerCase()} ×${n}`);
  const errors = named("error", 8);
  const warnings = named("warning", 3);
  return [errors.length ? `errors: ${errors.join(", ")}` : "", warnings.length ? `warnings: ${warnings.join(", ")}` : ""].filter(Boolean).join("; ");
}

function historyLine(history: DiagramHistory): string {
  const standing = standingOf(history);
  if (standing === "new") {
    return "How new: new. It isn't committed to git, no one has changed it in the diagram editor, and it hasn't been arranged.";
  }
  if (standing === "arranged") {
    return `How new: arranged by the arrange tool on ${day(history.arrangedAt!)}. No one has changed it in the diagram editor since, and it isn't committed to git.`;
  }
  const said = [
    history.personEditedAt ? `a person changed it in the diagram editor on ${day(history.personEditedAt)}` : "",
    history.committedAt ? `it was committed to git on ${day(history.committedAt)}` : "",
  ].filter(Boolean);
  return `How new: established: ${said.join(", and ")}.`;
}

/** What an agent should arrange, given how the diagram measures and how settled it is: "Nothing to arrange." when it measures well. */
function arrangeAdvice(host: AgentHost, standing: DiagramStanding, { messy, unplaced, none }: { messy: boolean; unplaced: number; none: boolean }): string {
  if (none) return 'Next: arrange it. arrange_better_diagram with scope "all" lays out the whole diagram.';
  if (!messy && !unplaced) return "Nothing to arrange.";
  const keep =
    'arrange_better_diagram with scope "new" and the ids of the boxes you added places just those, beside what they\'re wired to; ' +
    'scope "polish" clears overlaps and lines things up by the smallest moves.';
  if (standing === "new") {
    return (
      'Next: if you created this diagram for this request, arrange it: arrange_better_diagram with scope "all" (Best fit keeps ' +
      'your placement where it already measures well). If it was there before this request, keep its arrangement: ' +
      keep
    );
  }
  if (standing === "arranged") {
    return `Next: it has been arranged once already, so keep that arrangement: ${keep} Arrange all of it again only if the person asks.`;
  }
  return `Next: keep the person's arrangement: ${keep} Arrange all of it only if the person asks; ${host.says.confirm}.`;
}

/** When a plan with dates ends, against what, and why: undefined for any other diagram. */
export function planWords(doc: DiagramTemplate): string | undefined {
  const line = planLine(doc);
  return line && `Plan: ${line}${moveLaterWork(doc).moved.length ? " build_better_diagram's move_along gives them the first that work." : ""}`;
}

/** Where a diagram whose elements have been given numbers says to start; undefined for one with none, and for a plan's points, which say how much there is to do and not what is wrong. */
export function startWords(host: AgentHost, doc: DiagramTemplate, number?: string): string | undefined {
  const view = hotspotView(doc, { ...resolveRegistry(host.registry), number });
  const said = view.number.counted || view.number.id === "storyPoints" ? null : hotspotHeadline(view);
  return said === null ? undefined : `Hotspots: ${said}`;
}

/** The layout part of a check: how the picture measures, what has no position, how new it is, and what to arrange. */
function layoutLines(host: AgentHost, doc: DiagramTemplate, raw: unknown, history: DiagramHistory | undefined, own?: OwnVocabulary): string[] {
  const { unplaced, none } = placementOf(doc, raw);
  const report = measure(host, doc, own);
  const lines = [""];
  if (none) {
    lines.push("Layout: nothing in it has a position yet. The editor lays it out as it opens it; the arrange tool lays it out in the file.");
  } else {
    const found = foundIn(report);
    lines.push(`Layout: score ${report.score}/100 (diagrams arranged by hand score 90 and up)${found ? `; ${found}` : ""}.`);
    if (unplaced.length) {
      lines.push(
        `${count(unplaced.length, "box", "boxes")} without a position (${listed(unplaced)}): ` +
          `${unplaced.length === 1 ? "it opens" : "they open"} at the top left, over whatever is there.`,
      );
    }
  }
  // JSON text, not a file: it has no history, and nothing to arrange in place.
  if (!history) return lines;
  lines.push(historyLine(history), arrangeAdvice(host, standingOf(history), { messy: isMessy(report), unplaced: unplaced.length, none }));
  return lines;
}

/**
 * What the editor makes of `text`, the contents of the file `name`, for an
 * agent to act on: whether it opens, what opening it would repair or drop,
 * the diagram's Checks, and how its layout measures. Given the file's
 * `history`, also how new it is and what of it to arrange.
 */
export function checkDiagram(host: AgentHost, name: string, text: string, history?: DiagramHistory): string {
  if (!text.trim()) return `${name} is empty. The editor opens it as a new architecture diagram; write one into it.`;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return `${name} isn't valid JSON: ${(error as Error).message}. The editor won't open it until it parses.`;
  }
  if (!isDiagram(raw)) {
    const first = (raw as { nodes?: unknown[] } | null)?.nodes?.[0];
    if (first && typeof first === "object" && "position" in first) {
      return `${name} is a React Flow export (its nodes have "position"). The editor converts one on import but never edits it in place: write a Better Diagrams document instead (see the schema tool).`;
    }
    return `${name} is JSON, but not a Better Diagrams diagram: one has a "nodes" array (an architecture diagram or task flow) or a "participants" array (a sequence diagram).`;
  }
  const kind = host.kindOf(raw);
  let doc: DiagramTemplate | SequenceTemplate;
  let own: OwnVocabulary | undefined;
  try {
    own = kind === "sequence" ? undefined : ownVocabulary(raw, host.VALIDATE);
    doc = host.validateDoc(kind, raw, own?.options);
  } catch (error) {
    return `${name} couldn't be read as a ${kind} diagram: ${(error as Error).message}`;
  }
  const lines: string[] = [];
  if (kind === "sequence") {
    const seq = doc as SequenceTemplate;
    lines.push(`${name}: a sequence diagram, ${count(seq.participants.length, "participant")} and ${count(messageCount(seq), "message")}.`);
  } else {
    const arch = doc as DiagramTemplate;
    const zones = arch.zones?.length ? `, ${count(arch.zones.length, "zone")}` : "";
    lines.push(`${name}: an architecture diagram, ${count(arch.nodes.length, "node")}, ${count(arch.edges.length, "edge")}${zones}.`);
  }
  const loss = host.lossOf(kind, raw, own?.options);
  // Not among the losses: the editor and the tools that write the file keep them, so there may be nothing to fix.
  const unknown = own ? own.notes : [];
  if (loss.length) {
    lines.push("", `The editor would repair or drop ${count(loss.length, "thing")} as it opens it. Fix them in the file:`);
    for (const line of loss) lines.push(`- ${line}`);
  } else if (!unknown.length) {
    lines.push("", "The editor reads it exactly as written: nothing is repaired or dropped.");
  }
  if (unknown.length) lines.push("", ...unknown, "Correct it if it's a typo; leave it if another app of the person's adds it.");
  const findings = kind === "sequence" ? lintSequence(doc as SequenceTemplate) : lintTemplate(doc as DiagramTemplate, resolveRegistry(host.registry).lintRules);
  if (findings.length) {
    lines.push("", `Checks, as the editor's Checks menu lists them (fix errors; warnings may be deliberate):`);
    for (const finding of findings) {
      const ids = [...(finding.nodeIds ?? []), ...(finding.edgeIds ?? [])];
      lines.push(`- ${finding.severity} ${finding.rule}: ${finding.message}${ids.length ? ` (${ids.join(", ")})` : ""}${finding.fix ? ` ${isChoice(finding.fix) ? "Could" : "Fix"}: ${finding.fix.label.charAt(0).toLowerCase()}${finding.fix.label.slice(1)}.` : ""}`);
    }
    if (findings.some((f) => f.fix && !isChoice(f.fix))) lines.push('build_better_diagram\'s {"op":"fix_checks"} makes each change that follows "Fix:", or with "rule" only that rule\'s.');
    if (findings.some((f) => f.fix && isChoice(f.fix))) lines.push('What follows "Could:" changes only what is seen, not what the diagram says. Offer it to the person, and with their yes give fix_checks that "rule".');
  } else {
    lines.push("", "Checks: none.");
  }
  if (kind === "architecture") {
    const inside = leftOutByLevel(doc as DiagramTemplate, containerKinds(host, own));
    if (inside.length) lines.push("", ...inside);
    const plan = planWords(doc as DiagramTemplate);
    if (plan) lines.push("", plan);
    const start = startWords(host, doc as DiagramTemplate);
    if (start) lines.push("", start);
    lines.push(...layoutLines(host, doc as DiagramTemplate, raw, history, own));
  }
  return lines.join("\n");
}

/**
 * An agent's progress report applied to a diagram file's text: only the
 * nodes it changed (and the run history) are rewritten. Answers what was
 * applied and, for each node left as it was, why — and the new text when
 * anything changed.
 */
export function updateDiagramState(name: string, text: string, patch: unknown, now = Date.now()): { text?: string; report: string } {
  let result: ReturnType<typeof applyStatePatchToText>;
  try {
    result = applyStatePatchToText(text, patch, { now });
  } catch (error) {
    return { report: `${name} wasn't changed: ${(error as Error).message}` };
  }
  const lines: string[] = [];
  if (result.applied.length) {
    lines.push(`Updated ${result.applied.join(", ")} in ${name}; ${count(result.events.length, "change")} joined its history.`);
  }
  const stamped = (patch as { heartbeat?: unknown })?.heartbeat;
  if (Array.isArray(stamped) && stamped.length) lines.push(`Stamped ${stamped.length} as alive (data.updatedAt).`);
  if (result.refused.length) {
    lines.push("Left as they were — fix the patch and send it again:");
    for (const r of result.refused) lines.push(`- ${r.node}: ${r.reason}`);
  }
  if (!lines.length) lines.push(`${name}: nothing to change — each value was already as given.`);
  return { ...(result.doc !== text ? { text: result.doc } : {}), report: lines.join("\n") };
}

/**
 * A diagram file repaired as the editor reads it — damaged JSON healed, what
 * validation repairs repaired — and written in the repo's formatting
 * (`format`). A box without a position is left without one, for the arrange
 * tool to place, and a kind or an icon the app doesn't know stays as written.
 * Answers what changed, and the new text when anything did.
 */
export async function fixDiagram(
  host: AgentHost,
  name: string,
  text: string,
  format: (doc: unknown) => string | Promise<string> = plainJson,
): Promise<{ text?: string; report: string }> {
  let raw: unknown;
  let healed = false;
  let cutOff = false;
  try {
    raw = JSON.parse(text);
  } catch {
    try {
      ({ value: raw, truncated: cutOff } = parseLlmJsonReport(text));
      healed = true;
    } catch (error) {
      return { report: `${name} isn't valid JSON and couldn't be repaired: ${(error as Error).message}` };
    }
  }
  if (!isDiagram(raw)) return { report: checkDiagram(host, name, text) };
  const kind = host.kindOf(raw);
  let doc: DiagramTemplate | SequenceTemplate;
  let own: OwnVocabulary | undefined;
  try {
    own = kind === "sequence" ? undefined : ownVocabulary(raw, host.VALIDATE);
    doc = host.validateDoc(kind, raw, own?.options);
  } catch (error) {
    return { report: `${name} couldn't be read as a ${kind} diagram: ${(error as Error).message}` };
  }
  const fixed = await format(kind === "sequence" ? doc : keepUnplaced(doc as DiagramTemplate, raw));
  const kept = own?.notes ?? [];
  if (fixed === text) {
    return { report: kept.length ? [`${name} needed no repair.`, ...kept].join("\n") : `${name} needed no repair: the editor reads it exactly as written.` };
  }
  const loss = host.lossOf(kind, raw, own?.options);
  if (cutOff) loss.unshift("The file ended before the diagram did: whatever came after that is missing, so check nothing is lost.");
  const lines = [`Repaired ${name}${healed ? " — its JSON was damaged and was healed first" : ""}, and wrote it as the editor saves it.`];
  if (loss.length) {
    lines.push("What was repaired or dropped:");
    for (const line of loss) lines.push(`- ${line}`);
  }
  lines.push(...kept);
  return { text: fixed, report: lines.join("\n") };
}
