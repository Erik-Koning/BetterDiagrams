/**
 * agent.ts — Better Diagrams for an AI agent: the format to write, and what
 * the editor makes of a file once it's written. Both are the web app's own:
 * the prompt its Copy Schema & System Prompt button copies (with the app's
 * registry, so its extra kinds are offered), and the reading it gives a file
 * from disk (example/src/documents.js), plus its Checks. And its layout: how
 * it measures, and the editor's arrangements applied to it, as much of it as
 * an agent should move given how settled the diagram is.
 *
 * Pure. The language model tools and the Add Agent Instructions command
 * (agent-tools.ts) wrap it.
 */
import {
  ARRANGE_MODES,
  EMPTY_TEMPLATE,
  LAYOUT_DIRECTIONS,
  LAYOUT_RULES,
  arrangeBest,
  autoLayout,
  buildSequencePrompt,
  keepUnplaced,
  lintLayout,
  lintTemplate,
  methodOptionsFor,
  modeLayoutOptions,
  ownVocabulary,
  placeAdded,
  polishLayout,
  resolveRegistry,
  templatePromptContext,
  applyStatePatchToText,
  parseLlmJsonReport,
  type ArrangeMode,
  type DiagramTemplate,
  type LayoutDirection,
  type LayoutReport,
  type LayoutRuleId,
  type OwnVocabulary,
  type SequenceTemplate,
  type StudioMode,
} from "@mosphere/better-diagrams";
import { isDiagram, plainJson } from "@mosphere/better-diagrams/disk";
import { VALIDATE, kindOf, lossOf, registry, validateDoc } from "@app/documents.js";

export const DIAGRAM_KINDS = ["architecture", "tasks", "sequence"] as const;
export type DiagramKind = (typeof DIAGRAM_KINDS)[number];

/** The clouds whose component packs a prompt can carry. */
export const CLOUDS = ["aws", "azure", "gcp"] as const;

/** The diagramming methods whose packs a prompt can carry, as a list to choose from. */
export const METHODS = methodOptionsFor(resolveRegistry(registry)).map(({ id, label }) => ({ id, label }));

/** Prefaces the prompt: it was written for the editor's own model, which answers with JSON. */
const WRITING_A_FILE =
  "This is the prompt Better Diagrams gives its own AI. Where it says to respond with JSON, " +
  "write that JSON to the diagram's .json file instead (any formatting: the editor reformats it " +
  "on save). When editing an existing diagram, keep every id that stays: other elements and " +
  "people's links refer to them. Check the file afterwards with the Better Diagrams validate tool: " +
  "it says whether the layout wants the arrange tool, and how much of it to arrange.";

export interface SchemaRequest {
  /** Default: the existing diagram's kind, else architecture. */
  kind?: DiagramKind;
  /** Default: the clouds the existing diagram already uses, else none. */
  clouds?: readonly string[];
  /** Diagramming methods to teach (idef0, archimate…). Default: the ones the existing diagram already uses, else none. */
  methods?: readonly string[];
  /** `false` asks for the content form: elements only, no positions or sizes, the editor lays them out. */
  geometry?: boolean;
  /** An existing diagram (parsed JSON) to tailor the prompt to. */
  existing?: unknown;
}

const existingKindOf = (existing: unknown): DiagramKind | undefined =>
  existing !== undefined && isDiagram(existing) ? kindOf(existing) : undefined;

/** The kind of diagram a request's prompt is for: the one asked for, else the existing diagram's, else architecture. */
export const promptKindOf = ({ kind, existing }: SchemaRequest = {}): DiagramKind => kind ?? existingKindOf(existing) ?? "architecture";

/** The system prompt for writing a diagram, exactly as the web app's copy button gives it. */
export function schemaPrompt({ kind, clouds, methods, geometry = true, existing }: SchemaRequest = {}): string {
  const existingKind = existingKindOf(existing);
  const wanted = promptKindOf({ kind, existing });
  if (wanted === "sequence") return buildSequencePrompt();
  const doc = existingKind === "architecture" ? validateDoc("architecture", existing) : EMPTY_TEMPLATE;
  const context = templatePromptContext(doc, registry);
  const scope = clouds ? clouds.filter((cloud) => (CLOUDS as readonly string[]).includes(cloud)) : context.referencedClouds;
  return context.promptForClouds(scope, {
    ...(geometry ? {} : { geometry: false }),
    ...(methods ? { methods } : {}),
    ...(wanted === "tasks" ? { focus: "tasks" as const } : {}),
  });
}

/** What the schema tool answers: how to use the prompt, then the prompt. */
export const schemaAnswer = (request: SchemaRequest = {}) => `${WRITING_A_FILE}\n\n${schemaPrompt(request)}`;

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * What has happened to a diagram file: what decides how much of it an agent
 * may arrange (history.ts gathers it).
 */
export interface DiagramHistory {
  /** When a person last changed it in the diagram editor, as far as this VS Code knows. */
  personEditedAt?: string;
  /** When it was last committed to git. */
  committedAt?: string;
  /** When the arrange tool last laid it out. */
  arrangedAt?: string;
}

/**
 * How settled a diagram's arrangement is. `new`: nobody has arranged it, so an
 * agent that made it may lay it all out. `arranged`: the arrange tool laid it
 * out and nobody has touched it since, so a change now is most likely a
 * follow-up. `established`: a person has edited or committed it, and the
 * arrangement is theirs.
 */
export type DiagramStanding = "new" | "arranged" | "established";

export function standingOf(history: DiagramHistory = {}): DiagramStanding {
  if (history.personEditedAt || history.committedAt) return "established";
  return history.arrangedAt ? "arranged" : "new";
}

/**
 * Below this layout score a picture wants arranging, as it does with any
 * error in it (boxes overlapping, a line through a box). Diagrams arranged
 * by hand, or by the editor, score 90 and up.
 */
export const MESSY_SCORE = 80;

/** The registry's frames, and any the document has of its own. */
export const containerKinds = (own?: OwnVocabulary) => [...new Set([...resolveRegistry(registry).containerKinds, ...(own?.options.containerKinds ?? [])])];
const measure = (doc: DiagramTemplate, own?: OwnVocabulary): LayoutReport => lintLayout(doc, { frames: "all", containerKinds: containerKinds(own) });
const errorsIn = (report: LayoutReport) => report.findings.filter((finding) => finding.severity === "error");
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
function placementOf(doc: DiagramTemplate, raw: unknown): { unplaced: string[]; none: boolean } {
  const boxes = doc.nodes.filter((n) => !n.outside);
  const unplaced = unplacedIds(doc, raw);
  const none = boxes.length > 0 && (unplaced.length >= boxes.length || (boxes.length > 1 && boxes.every((n) => n.x === 0 && n.y === 0)));
  return { unplaced, none };
}

const listed = (ids: readonly string[], most = 8) =>
  ids.length > most ? `${ids.slice(0, most).join(", ")} and ${ids.length - most} more` : ids.join(", ");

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

const day = (iso: string) => iso.slice(0, 10);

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
function arrangeAdvice(standing: DiagramStanding, { messy, unplaced, none }: { messy: boolean; unplaced: number; none: boolean }): string {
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
  return `Next: keep the person's arrangement: ${keep} Arrange all of it only if the person asks; VS Code asks them to confirm.`;
}

/** The layout part of a check: how the picture measures, what has no position, how new it is, and what to arrange. */
function layoutLines(doc: DiagramTemplate, raw: unknown, history: DiagramHistory | undefined, own?: OwnVocabulary): string[] {
  const { unplaced, none } = placementOf(doc, raw);
  const report = measure(doc, own);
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
  lines.push(historyLine(history), arrangeAdvice(standingOf(history), { messy: isMessy(report), unplaced: unplaced.length, none }));
  return lines;
}

/**
 * What the editor makes of `text`, the contents of the file `name`, for an
 * agent to act on: whether it opens, what opening it would repair or drop,
 * the diagram's Checks, and how its layout measures. Given the file's
 * `history`, also how new it is and what of it to arrange.
 */
export function checkDiagram(name: string, text: string, history?: DiagramHistory): string {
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
  const kind = kindOf(raw);
  let doc: DiagramTemplate | SequenceTemplate;
  let own: OwnVocabulary | undefined;
  try {
    own = kind === "sequence" ? undefined : ownVocabulary(raw, VALIDATE);
    doc = validateDoc(kind, raw, own?.options);
  } catch (error) {
    return `${name} couldn't be read as a ${kind} diagram: ${(error as Error).message}`;
  }
  const lines: string[] = [];
  if (kind === "sequence") {
    const seq = doc as SequenceTemplate;
    lines.push(`${name}: a sequence diagram, ${count(seq.participants.length, "participant")} and ${count(seq.messages.length, "message")}.`);
  } else {
    const arch = doc as DiagramTemplate;
    const zones = arch.zones?.length ? `, ${count(arch.zones.length, "zone")}` : "";
    lines.push(`${name}: an architecture diagram, ${count(arch.nodes.length, "node")}, ${count(arch.edges.length, "edge")}${zones}.`);
  }
  const loss = lossOf(kind, raw, own?.options);
  // Not among the losses: the tools that write the file keep them, so there may be nothing to fix.
  const unknown = [
    own?.kinds.length ? `The editor doesn't know the ${own.kinds.length === 1 ? "kind" : "kinds"} ${listed(own.kinds)}: it draws a plain service, and saves one if the diagram is edited there.` : "",
    own?.icons.length ? `The editor doesn't know the ${own.icons.length === 1 ? "icon" : "icons"} ${listed(own.icons)}: it draws none, and drops it if the diagram is edited there.` : "",
  ].filter(Boolean);
  if (loss.length) {
    lines.push("", `The editor would repair or drop ${count(loss.length, "thing")} as it opens it. Fix them in the file:`);
    for (const line of loss) lines.push(`- ${line}`);
  } else if (!unknown.length) {
    lines.push("", "The editor reads it exactly as written: nothing is repaired or dropped.");
  }
  if (unknown.length) lines.push("", ...unknown, "Correct it if it's a typo; leave it if another app of the person's adds it.");
  if (kind === "architecture") {
    const findings = lintTemplate(doc as DiagramTemplate, resolveRegistry(registry).lintRules);
    if (findings.length) {
      lines.push("", `Checks, as the editor's Checks menu lists them (fix errors; warnings may be deliberate):`);
      for (const finding of findings) {
        const ids = [...(finding.nodeIds ?? []), ...(finding.edgeIds ?? [])];
        lines.push(`- ${finding.severity} ${finding.rule}: ${finding.message}${ids.length ? ` (${ids.join(", ")})` : ""}`);
      }
    } else {
      lines.push("", "Checks: none.");
    }
    lines.push(...layoutLines(doc as DiagramTemplate, raw, history, own));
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
  if (!isDiagram(raw)) return { report: checkDiagram(name, text) };
  const kind = kindOf(raw);
  let doc: DiagramTemplate | SequenceTemplate;
  let own: OwnVocabulary | undefined;
  try {
    own = kind === "sequence" ? undefined : ownVocabulary(raw, VALIDATE);
    doc = validateDoc(kind, raw, own?.options);
  } catch (error) {
    return { report: `${name} couldn't be read as a ${kind} diagram: ${(error as Error).message}` };
  }
  const fixed = await format(kind === "sequence" ? doc : keepUnplaced(doc as DiagramTemplate, raw));
  const kept = own?.notes ?? [];
  if (fixed === text) {
    return { report: kept.length ? [`${name} needed no repair.`, ...kept].join("\n") : `${name} needed no repair: the editor reads it exactly as written.` };
  }
  const loss = lossOf(kind, raw, own?.options);
  if (cutOff) loss.unshift("The file ended before the diagram did: whatever came after that is missing, so check nothing is lost.");
  const lines = [`Repaired ${name}${healed ? " — its JSON was damaged and was healed first" : ""}, and wrote it as the editor saves it.`];
  if (loss.length) {
    lines.push("What was repaired or dropped:");
    for (const line of loss) lines.push(`- ${line}`);
  }
  lines.push(...kept);
  return { text: fixed, report: lines.join("\n") };
}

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
  if (chosen(request.mode) || chosen(request.direction)) return "all";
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
function readForArranging(name: string, text: string): Read | { report: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return { report: `${name} isn't valid JSON (${(error as Error).message}). Repair it first: validate_better_diagram with fix: true.` };
  }
  if (!isDiagram(raw)) return { report: checkDiagram(name, text) };
  const kind = kindOf(raw);
  if (kind === "sequence") {
    return { report: `${name} is a sequence diagram: its participants and messages set out its layout, so there's nothing to arrange.` };
  }
  let doc: DiagramTemplate;
  let own: OwnVocabulary;
  try {
    // Written back afterwards, so a kind of the document's own is kept, as the repair keeps it.
    own = ownVocabulary(raw, VALIDATE);
    doc = validateDoc("architecture", raw, own.options);
  } catch (error) {
    return { report: `${name} couldn't be read as a diagram: ${(error as Error).message}` };
  }
  const loss = lossOf(kind, raw, own.options);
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
export function arrangePlan(text: string, request: ArrangeRequest = {}): ArrangePlan | undefined {
  const read = readForArranging("", text);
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

/**
 * The diagram in `text`, the file `name`, laid out as `request` asks, and
 * written in the repo's formatting (`format`). Answers what was done and how
 * the layout measures before and after, and the new text when anything
 * changed. `scope` is what was arranged, when anything was.
 */
export async function arrangeDiagram(
  name: string,
  text: string,
  request: ArrangeRequest = {},
  format: (doc: unknown) => string | Promise<string> = plainJson,
): Promise<{ text?: string; report: string; scope?: ArrangeScope }> {
  if (request.mode !== undefined && !ARRANGE_MODES.includes(request.mode)) {
    return { report: `mode is one of ${ARRANGE_MODES.join(", ")}, not ${request.mode}.` };
  }
  if (request.direction !== undefined && !LAYOUT_DIRECTIONS.includes(request.direction)) {
    return { report: `direction is one of ${LAYOUT_DIRECTIONS.join(", ")}, not ${request.direction}.` };
  }
  if (request.scope !== undefined && !ARRANGE_SCOPES.includes(request.scope)) {
    return { report: `scope is one of ${ARRANGE_SCOPES.join(", ")}, not ${request.scope}.` };
  }
  const read = readForArranging(name, text);
  if ("report" in read) return read;
  const { doc, unplaced } = read;
  const { scope } = planOf(request, read);
  if (scope !== "all" && (chosen(request.mode) || chosen(request.direction))) {
    return { report: `mode and direction lay out the whole diagram: they go with scope "all", not "${scope}".` };
  }
  const gaps = modeLayoutOptions(request.presentation);
  const options = { containerKinds: containerKinds(read.own), frames: "all" as const, ...gaps };

  let result: DiagramTemplate;
  let done: string;
  if (scope === "all") {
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

  const before = measure(doc, read.own);
  const after = measure(result, read.own);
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
  if (fixed === text) return { report: lines.join("\n"), scope };
  lines.push("The person can take it back with Undo.");
  return { text: fixed, report: lines.join("\n"), scope };
}

/**
 * The one stretch of text `longer` adds to `base`: the task-flow prompt is
 * the architecture prompt with its brief inserted (before any extra rules).
 * All of `longer`, should it ever differ some other way.
 */
function inserted(base: string, longer: string): string {
  let start = 0;
  while (start < base.length && base[start] === longer[start]) start++;
  let end = 0;
  while (end < base.length - start && base[base.length - 1 - end] === longer[longer.length - 1 - end]) end++;
  return start + end === base.length ? longer.slice(start, longer.length - end).trim() : longer;
}

/** The instructions file's first line: how a later run knows the file is its own to rewrite. */
export const INSTRUCTIONS_MARK = "<!-- Written by Better Diagrams for VS Code";

/**
 * A short fingerprint of `text` (32-bit FNV-1a). The file records the one it
 * was written with, so whether it is out of date is asked of what was written,
 * not of what a formatter or a checkout's line endings have made of it since.
 */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, "0");
}

const STAMP = /^<!--[^>]*? Version (\d+)\.(\d+)\.(\d+)\S*, contents ([0-9a-f]{8})\. -->/;

/** The fingerprint an instructions file was written with; undefined for one from before they were recorded. */
export const instructionsPrint = (text: string): string | undefined => STAMP.exec(text)?.[4];

/** The clouds and methods an instructions file says it carries, by the names it gives them. */
function carried(text: string): { clouds: string[]; methods: string[] } {
  const said = /It\s+carries\s+(?:the\s+([\w,\s]+?)\s+component\s+packs)?(?:\s+and\s+)?(?:the\s+elements\s+and\s+lines\s+of\s+([^.]+))?\./.exec(text);
  const names = (list = "") => list.split(",").map((name) => name.trim().replace(/\s+/g, " ")).filter(Boolean);
  return { clouds: names(said?.[1]), methods: names(said?.[2]) };
}

/**
 * What an instructions file written earlier would say if `version` wrote it
 * now, for the same clouds and methods; undefined when it is up to date, or
 * isn't ours, or carries something this version can't give it. A file a newer
 * version wrote is up to date: two people on different versions would
 * otherwise each be asked to undo the other's.
 */
export function refreshedInstructions(text: string, version: string): string | undefined {
  if (!text.startsWith(INSTRUCTIONS_MARK)) return undefined;
  const { clouds, methods } = carried(text);
  const known = METHODS.filter((method) => methods.includes(method.label));
  if (known.length < methods.length || clouds.some((cloud) => !(CLOUDS as readonly string[]).includes(cloud))) return undefined;
  const fresh = instructionsMarkdown(version, clouds, known.map((method) => method.id));
  const written = STAMP.exec(text);
  if (!written) return fresh;
  const mine = version.split(/[.-]/).map(Number);
  const ahead = [0, 1, 2].map((i) => Number(written[i + 1]) - (mine[i] || 0)).find((difference) => difference !== 0) ?? 0;
  return ahead > 0 || written[4] === instructionsPrint(fresh) ? undefined : fresh;
}

/**
 * The repo's instructions for agents that read files rather than call
 * tools: what a diagram is here, how to keep one intact, and the format
 * itself (architecture, the task-flow addition, sequence). `version` is the
 * extension's own, recorded with the text's fingerprint in the first line.
 */
export function instructionsMarkdown(version: string, requested: readonly string[] = [], asked: readonly string[] = []): string {
  const clouds = requested.filter((cloud) => (CLOUDS as readonly string[]).includes(cloud));
  const methods = METHODS.filter((method) => asked.includes(method.id));
  const architecture = schemaPrompt({ kind: "architecture", clouds, methods: methods.map((method) => method.id) });
  const taskBrief = inserted(architecture, schemaPrompt({ kind: "tasks", clouds }));
  const packs = [
    ...(clouds.length ? [`the ${clouds.join(", ")} component packs`] : []),
    ...(methods.length ? [`the elements and lines of ${methods.map((method) => method.label).join(", ")}`] : []),
  ];
  const scope = packs.length ? ` It carries ${packs.join(" and ")}.` : "";
  const body = `# Better Diagrams

Diagrams in this repo are Better Diagrams documents: JSON files with a \`"nodes"\` array (an
architecture diagram or a task flow) or a \`"participants"\` array (a sequence diagram). People
open them in the Better Diagrams editor, in VS Code (Open With… → Better Diagrams) or in a
browser (\`npx @mosphere/better-diagrams path/to/diagram.json\`), and edits save back to the file.

When you write or edit one:

- Follow the format below. Where it says to respond with JSON, write that JSON to the file.
- Keep every id that stays: other elements, and people's links, refer to them.
- A key the format doesn't have, or a value outside its vocabulary, is dropped the next time
  someone edits the file in the editor.
- In VS Code, the \`#betterDiagramsValidate\` tool says what the editor would repair or drop in a
  file, and lists the diagram's checks. Run it on each file you write and fix what it reports.
  Elsewhere, \`npx @mosphere/better-diagrams check <file>\` says what it would repair or drop.
- Arrange a diagram only as far as its arrangement is yours. One you created for this request
  may be laid out whole. In one that was there before, above all one a person has edited or
  committed, place only the boxes you added and leave the rest where it is: people find their
  way round a diagram by where things are. A new diagram can leave out positions and sizes; the
  editor lays it out as it opens it.
- In VS Code, \`#betterDiagramsArrange\` does both with the editor's own arrangements: scope
  \`"all"\` lays out the whole diagram, scope \`"new"\` places just the boxes you name beside what
  they're wired to. \`#betterDiagramsValidate\` measures the layout and says how new the file is.
  \`#betterDiagramsBuild\` adds to an existing diagram's hierarchy by box id (and an indented
  outline as boxes), placing what it adds without moving the rest.
  Elsewhere, \`npx -p @mosphere/better-diagrams bd-layout best <file> --write\` lays out a new
  diagram (keeping its placement if that already measures well), and \`bd-layout lint <file>\`
  measures one.

## Architecture diagrams

The prompt the editor gives its own AI.${scope}

${architecture}

## Task flows

A task flow is an architecture document whose nodes are tasks. On top of the above:

${taskBrief}

## Sequence diagrams

${buildSequencePrompt()}
`;
  return `${INSTRUCTIONS_MARK} (Better Diagrams: Add Agent Instructions). Run it again to refresh; edits here are replaced. Version ${version}, contents ${fingerprint(body)}. -->
${body}`;
}

/** Where a pointer to the instructions starts and ends in AGENTS.md, CLAUDE.md and the like. */
const POINTER_START = "<!-- better-diagrams -->";
const POINTER_END = "<!-- /better-diagrams -->";

/**
 * `existing` (a repo's AGENTS.md, say) with a pointer to the instructions
 * at `path`, relative to it: added at the end, or replacing the pointer an
 * earlier run added. Everything else in the file is left as it was.
 */
export function withPointer(existing: string, path: string): string {
  const pointer = `${POINTER_START}
Diagrams here are Better Diagrams JSON files. Before writing or editing one, read
[${path}](${path}) for the format and how to keep a diagram intact.
${POINTER_END}`;
  const start = existing.indexOf(POINTER_START);
  const end = existing.indexOf(POINTER_END, start);
  if (start !== -1 && end !== -1) return existing.slice(0, start) + pointer + existing.slice(end + POINTER_END.length);
  if (!existing.trim()) return `${pointer}\n`;
  return `${existing.replace(/\s*$/, "")}\n\n${pointer}\n`;
}

/** The path a pointer in `existing` leads to, relative to that file; undefined when it has none. */
export function pointedAt(existing: string): string | undefined {
  const start = existing.indexOf(POINTER_START);
  const end = existing.indexOf(POINTER_END, start);
  if (start === -1 || end === -1) return undefined;
  return /\]\((.+?)\)\s+for\s+the\s+format/.exec(existing.slice(start, end))?.[1];
}
