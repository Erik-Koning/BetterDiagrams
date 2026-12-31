/**
 * arrange.ts — the editor's arrangements applied to a diagram file, as much
 * of it as an agent should move given how settled the diagram is.
 *
 * Pure: a host's tool wraps it, and does the reading, the asking and the writing.
 */
import { arrangeBest, polishLayout } from "../contract/arrange";
import { autoLayout } from "../contract/layout";
import { LAYOUT_RULES, type LayoutReport } from "../contract/layout-lint";
import { placeAdded } from "../contract/place-added";
import { arrangeAsSaid, parseArrangement } from "../contract/ask-arrange";
import { SketchError, sketchLayout } from "../contract/sketch";
import { ARRANGE_MODES, LAYOUT_DIRECTIONS, type ArrangeMode, type DiagramTemplate, type LayoutDirection } from "../contract/schema";
import { ownVocabulary, type OwnVocabulary } from "../contract/schema";
import { plainJson } from "../disk/format";
import { isDiagram } from "../disk/store";
import { modeLayoutOptions, type StudioMode } from "../react/theme";
import { checkDiagram, placementOf } from "./check";
import { day, standingOf, type DiagramHistory } from "./history";
import { containerKinds, count, errorsIn, listed, measure, type AgentHost } from "./host";

/** How much of a diagram the arrange tool lays out: all of it, only what was added, or a polish of what's there. */
export const ARRANGE_SCOPES = ["all", "new", "polish"] as const;
export type ArrangeScope = (typeof ARRANGE_SCOPES)[number];

export interface ArrangeRequest {
  /** Unset: "all" for a new diagram, else "new" when there's something to place, else "polish". */
  scope?: ArrangeScope;
  /** For "all": the editor's arrangement to use. Unset, Best fit, or the one the document is set to. */
  mode?: ArrangeMode;
  /** For "all": the way the picture reads. */
  direction?: LayoutDirection;
  /** For "all": who stands beside whom, as rows of box ids (contract/sketch.ts), in place of a mode. */
  rows?: string;
  /** With `rows`: keep what they put over what, and put the boxes side by side in the order that crosses fewest lines. */
  untangle?: boolean;
  /** For "new": the boxes to place. Any box the file gives no position is placed too. */
  ids?: readonly string[];
  /** What has happened to the file. Unset: nothing known, so new. */
  history?: DiagramHistory;
  /** The editor's presentation, whose gaps an arrangement keeps, as its Tidy does. */
  presentation?: StudioMode;
}

export interface ArrangePlan {
  scope: ArrangeScope;
  /** Why the person is asked before it's arranged; unset when they needn't be. */
  ask?: string;
}

const MODE_NOTES: Record<ArrangeMode, string> = {
  auto: "placed from the graph (Best fit)",
  flow: "placed left to right (Flow)",
  untangle: "placed to untangle its lines (Untangle)",
  directed: "placed as a directed flow (Directed)",
  roadmap: "placed by date (Roadmap)",
  "context-map": "placed round one box, sources left and interfaces right (Context map)",
};

/** A diagram read for arranging: the document, the boxes the file gives no position, and whether nothing at all is placed. */
interface Read {
  doc: DiagramTemplate;
  own: OwnVocabulary;
  unplaced: string[];
  none: boolean;
}

/**
 * A mode or direction other than "auto". Only these ask for the whole diagram
 * to be laid out: "auto" is what leaving one out means, and a model filling in
 * every field it's offered sends it on a follow-up as readily as on a new one.
 */
const chosen = <T extends string>(value: T | undefined): T | undefined => (value && value !== "auto" ? value : undefined);

function scopeOf(request: ArrangeRequest, { unplaced, none }: Read): ArrangeScope {
  // Nothing placed is nothing to keep: the whole picture is laid out, as the editor would on opening it.
  if (none) return "all";
  if (request.scope) return request.scope;
  if (request.rows || chosen(request.mode) || chosen(request.direction)) return "all";
  if (standingOf(request.history) === "new") return "all";
  return request.ids?.length || unplaced.length ? "new" : "polish";
}

function planOf(request: ArrangeRequest, read: Read): ArrangePlan {
  const scope = scopeOf(request, read);
  const history = request.history ?? {};
  if (scope !== "all" || read.none || standingOf(history) !== "established") return { scope };
  const why = [
    history.personEditedAt ? `a person changed it in the diagram editor on ${day(history.personEditedAt)}` : "",
    history.committedAt ? `it's committed to git (${day(history.committedAt)})` : "",
  ].filter(Boolean);
  const said = why.join(", and ");
  return { scope, ask: `${said.charAt(0).toUpperCase()}${said.slice(1)}. Arranging all of it may move every box in it.` };
}

/** The architecture diagram in `text`, read as the editor reads it; a report instead when it can't be arranged. */
function readForArranging(host: AgentHost, name: string, text: string): Read | { report: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return { report: `${name} isn't valid JSON (${(error as Error).message}). Repair it first: validate_better_diagram with fix: true.` };
  }
  if (!isDiagram(raw)) return { report: checkDiagram(host, name, text) };
  const kind = host.kindOf(raw);
  if (kind === "sequence") {
    return { report: `${name} is a sequence diagram: its participants and messages set out its layout, so there's nothing to arrange.` };
  }
  let doc: DiagramTemplate;
  let own: OwnVocabulary;
  try {
    // Written back afterwards, so a kind of the document's own is kept, as the repair keeps it.
    own = ownVocabulary(raw, host.VALIDATE);
    doc = host.validateDoc("architecture", raw, own.options);
  } catch (error) {
    return { report: `${name} couldn't be read as a diagram: ${(error as Error).message}` };
  }
  const loss = host.lossOf(kind, raw, own.options);
  if (loss.length) {
    // Arranging writes the document as it was read: what reading dropped would go from the file with it.
    const lines = [
      `${name} wasn't arranged: the editor would repair or drop ${count(loss.length, "thing")} as it reads it, and arranging would write that into the file:`,
      ...loss.slice(0, 12).map((line) => `- ${line}`),
      "Fix them first (validate_better_diagram with fix: true repairs what it can), then arrange it.",
    ];
    return { report: lines.join("\n") };
  }
  return { doc, own, ...placementOf(doc, raw) };
}

/**
 * How much of the diagram in `text` the arrange tool would lay out for
 * `request`, and whether the person is asked first: they are before all of an
 * established diagram is arranged. Undefined when it can't be arranged
 * (arrangeDiagram says why).
 */
export function arrangePlan(host: AgentHost, text: string, request: ArrangeRequest = {}): ArrangePlan | undefined {
  const read = readForArranging(host, "", text);
  return "report" in read ? undefined : planOf(request, read);
}

/** The settings a chosen arrangement leaves in the document, as bd-layout and the editor record it: so the next Tidy arranges it the same way. */
function withArrangement(doc: DiagramTemplate, mode: ArrangeMode, direction: LayoutDirection | undefined): DiagramTemplate {
  const { layout: was, arrange: _arrange, ...settings } = doc.settings ?? {};
  const layout = { ...was, ...(direction ? { direction } : {}) };
  if (layout.direction === "auto") delete layout.direction;
  const next = {
    ...settings,
    ...(mode !== "auto" || doc.settings?.arrange ? { arrange: mode } : {}),
    ...(Object.keys(layout).length ? { layout } : {}),
  };
  const { settings: _settings, ...rest } = doc;
  return Object.keys(next).length ? { ...rest, settings: next } : rest;
}

const sameDoc = (a: DiagramTemplate, b: DiagramTemplate) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** How the error-level findings changed, rule by rule: "boxes overlap 3 → 0". */
function errorChanges(before: LayoutReport, after: LayoutReport): string[] {
  const rules = new Set([...errorsIn(before), ...errorsIn(after)].map((finding) => finding.rule));
  return [...rules].map((rule) => `${LAYOUT_RULES[rule].label.toLowerCase()} ${before.counts[rule] ?? 0} → ${after.counts[rule] ?? 0}`);
}

export interface ArrangeResult {
  /** The file's new text, when anything changed. */
  text?: string;
  report: string;
  /** What was arranged, when anything was. */
  scope?: ArrangeScope;
  /** Best fit kept the arrangement that was there, at most polished. */
  kept?: boolean;
  /** Boxes the rows leave out, placed beside what they're wired to. */
  left?: string[];
}

/**
 * The diagram in `text`, the file `name`, laid out as `request` asks, and
 * written in the repo's formatting (`format`). Answers what was done and how
 * the layout measures before and after, and the new text when anything
 * changed.
 */
export async function arrangeDiagram(
  host: AgentHost,
  name: string,
  text: string,
  request: ArrangeRequest = {},
  format: (doc: unknown) => string | Promise<string> = plainJson,
): Promise<ArrangeResult> {
  if (request.mode !== undefined && !ARRANGE_MODES.includes(request.mode)) {
    return { report: `mode is one of ${ARRANGE_MODES.join(", ")}, not ${request.mode}.` };
  }
  if (request.direction !== undefined && !LAYOUT_DIRECTIONS.includes(request.direction)) {
    return { report: `direction is one of ${LAYOUT_DIRECTIONS.join(", ")}, not ${request.direction}.` };
  }
  if (request.scope !== undefined && !ARRANGE_SCOPES.includes(request.scope)) {
    return { report: `scope is one of ${ARRANGE_SCOPES.join(", ")}, not ${request.scope}.` };
  }
  const read = readForArranging(host, name, text);
  if ("report" in read) return read;
  const { doc, unplaced } = read;
  const { scope } = planOf(request, read);
  if (scope !== "all" && (chosen(request.mode) || chosen(request.direction))) {
    return { report: `mode and direction lay out the whole diagram: they go with scope "all", not "${scope}".` };
  }
  if (request.untangle && !request.rows) return { report: "untangle goes with rows: it puts the boxes of a row in the order that crosses fewest lines." };
  if (request.rows && scope !== "all") return { report: `rows lay out the whole diagram: they go with scope "all", not "${scope}".` };
  if (request.rows && (chosen(request.mode) || chosen(request.direction))) return { report: "rows say where everything goes, so they take no mode and no direction." };
  const gaps = modeLayoutOptions(request.presentation);
  const options = { containerKinds: containerKinds(host, read.own), frames: "all" as const, ...gaps };

  let result: DiagramTemplate;
  let done: string;
  let more: Pick<ArrangeResult, "kept" | "left"> = {};
  if (request.rows) {
    try {
      const said = parseArrangement(request.rows);
      const laid = request.untangle ? arrangeAsSaid(doc, said, {}, options) : sketchLayout(doc, said.sketch, options);
      result = laid.template;
      more = { left: laid.left };
      done = [
        `Arranged ${name} in the rows you gave${request.untangle ? ", boxes side by side put in the order that crosses fewest lines" : ""}`,
        laid.left.length ? `. Placed ${listed(laid.left)}, which the rows leave out, beside what ${laid.left.length === 1 ? "it's" : "they're"} wired to` : "",
        laid.locked.length ? `. Left the locked ${listed(laid.locked)} where ${laid.locked.length === 1 ? "it is" : "they are"}` : "",
      ].join("");
    } catch (error) {
      if (!(error instanceof SketchError)) throw error;
      const { problems } = error;
      return {
        report: [
          `${name} wasn't arranged: ${problems.length === 1 ? "one thing in the rows doesn't" : `${problems.length} things in the rows don't`} fit it.`,
          ...problems.slice(0, 12).map((problem) => `- ${problem}`),
          ...(problems.length > 12 ? [`- …and ${problems.length - 12} more`] : []),
        ].join("\n"),
      };
    }
  } else if (scope === "all") {
    // "auto" changes something only where the document is set otherwise: back to Best fit, or to no set direction.
    const own = doc.settings?.arrange ?? "auto";
    const direction = chosen(request.direction) ?? (request.direction && doc.settings?.layout?.direction ? request.direction : undefined);
    const mode = chosen(request.mode) ?? (request.mode && own !== "auto" ? request.mode : undefined) ?? (direction ? own : undefined);
    if (mode) {
      result = autoLayout(withArrangement(doc, mode, direction), { ...options, mode });
      done = `Arranged all of ${name}: ${MODE_NOTES[mode]}, and set it to arrange that way at its next Tidy`;
    } else if (own !== "auto") {
      result = autoLayout(doc, options);
      done = `Arranged all of ${name} the way it's set to arrange: ${MODE_NOTES[own]}`;
    } else {
      const best = arrangeBest(doc, options);
      result = best.template;
      more = { kept: best.source !== "placed" };
      done =
        best.source === "placed"
          ? `Arranged all of ${name}: ${MODE_NOTES.auto}`
          : best.source === "polished"
            ? `Kept ${name}'s arrangement, which measures about as well as Best fit's, and polished it`
            : `Kept ${name}'s arrangement: it measures about as well as Best fit's, and a polish wouldn't improve it`;
    }
  } else if (scope === "polish") {
    // A box without a position isn't part of the arrangement: it's placed first, beside what it's wired to.
    const first = unplaced.length ? placeAdded(doc, unplaced, { containerKinds: options.containerKinds, rankGap: gaps.rankGap, nodeGap: gaps.nodeGap }) : undefined;
    const placedFirst = first ? [...first.beside, ...first.stacked] : [];
    result = polishLayout(first?.template ?? doc, options);
    done = sameDoc(result, doc)
      ? `Left ${name} as it was: a polish wouldn't improve its arrangement`
      : `${placedFirst.length ? `Placed ${listed(placedFirst)}, which had no position, then polished ${name}` : `Polished ${name}`}: kept its arrangement, cleared overlaps and lined up what was nearly in line`;
  } else {
    const asked = request.ids ?? [];
    const missing = asked.filter((id) => !doc.nodes.some((n) => n.id === id));
    const wanted = [...new Set([...asked, ...unplaced])].filter((id) => !missing.includes(id));
    const nowhere = missing.length ? `No box has the id ${listed(missing)}.` : "";
    if (!wanted.length) {
      return { report: `Nothing to place in ${name}: give the ids of the boxes you added as ids.${nowhere ? ` ${nowhere}` : ""}` };
    }
    const placed = placeAdded(doc, wanted, { containerKinds: options.containerKinds, rankGap: gaps.rankGap, nodeGap: gaps.nodeGap });
    result = placed.template;
    const was = new Map(doc.nodes.map((n) => [n.id, n]));
    const stayed = wanted.filter((id) => !placed.beside.includes(id) && !placed.stacked.includes(id));
    const outside = stayed.filter((id) => was.get(id)?.outside);
    const locked = stayed.filter((id) => !outside.includes(id));
    const along = result.nodes.filter((n) => {
      const before = was.get(n.id);
      return before && !wanted.includes(n.id) && (before.x !== n.x || before.y !== n.y);
    }).length;
    const them = (ids: readonly string[], one: string, many: string) => (ids.length === 1 ? one : many);
    const parts = [
      placed.beside.length ? `Placed ${listed(placed.beside)} in ${name} beside what ${them(placed.beside, "it's", "they're")} wired to` : "",
      placed.stacked.length
        ? `${placed.beside.length ? "; stacked" : `Stacked`} ${listed(placed.stacked)}${placed.beside.length ? "" : ` in ${name}`} below the rest: nothing placed in ${them(placed.stacked, "its", "their")} frame is wired to ${them(placed.stacked, "it", "them")}`
        : "",
    ].join("");
    done = [
      parts || `Placed nothing in ${name}`,
      placed.beside.length || placed.stacked.length
        ? along
          ? `. ${count(along, "other box", "other boxes")} moved along to make room where a frame grew`
          : ". Nothing else moved"
        : "",
      outside.length ? `. Left ${listed(outside)} as ${them(outside, "it is", "they are")}: a box standing outside its parent is placed by its parent's own level` : "",
      locked.length ? `. Left the locked ${listed(locked)} where ${them(locked, "it is", "they are")}` : "",
      nowhere ? `. ${nowhere.replace(/\.$/, "")}` : "",
    ].join("");
  }

  const before = measure(host, doc, read.own);
  const after = measure(host, result, read.own);
  // An arrangement that moved nothing leaves the file as its author wrote it.
  const fixed = sameDoc(result, doc) ? text : await format(result);
  const changes = errorChanges(before, after);
  const lines = [`${done}. Layout score ${before.score} → ${after.score}${changes.length ? ` (${changes.join(", ")})` : ""}.`];
  const left = errorsIn(after);
  if (left.length) {
    lines.push("Still wrong in the picture:");
    for (const finding of left.slice(0, 6)) lines.push(`- ${finding.message}`);
    if (left.length > 6) lines.push(`- …and ${left.length - 6} more`);
  }
  if (fixed === text) return { report: lines.join("\n"), scope, ...more };
  if (host.says.undo) lines.push("The person can take it back with Undo.");
  return { text: fixed, report: lines.join("\n"), scope, ...more };
}
