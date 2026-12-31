/**
 * schema-lint.ts — warning-level lint for everything the diagram validators
 * repair SILENTLY: keys the schema doesn't define, enum values it doesn't
 * know, references to ids the document never declares, and dates it can't
 * read.
 *
 * The validators deliberately coerce or drop rather than reject, so a
 * document that carries any of these still loads — but the user only finds
 * out by noticing something missing. This surfaces each case in the JSON
 * editor as a yellow warning whose message states the validator's TRUE
 * consequence ("the whole edge will be dropped on insert") — never an error:
 * Insert stays available.
 *
 * Positions come from the Lezer JSON syntax tree, so a warning underlines
 * exactly the offending property name or value. Reference pools come from a
 * JSON.parse of the document — when it doesn't parse, reference checks are
 * skipped wholesale (fewer warnings, never wrong ones) while key/value/date
 * checks still run off the partial tree.
 *
 * Accepted under-reporting, by design: non-string values under checked keys
 * (the validator repairs them, a different error class); ordering-only
 * violations (an activation `to` before its `from`); and compound failures
 * on one element, which may draw two overlapping-but-individually-true
 * warnings.
 */
import { ATTACHED_SIDES } from "../contract/attached";
import { CHART_AT_KEYS, CHART_AXES_KEYS, CHART_AXIS_KEYS, CHART_BAND_KEYS, CHART_USES } from "../contract/charts";
import { NODE_MARKERS } from "../contract/markers";
import {
  ARRANGE_MODES,
  LAYOUT_ALGORITHMS,
  LAYOUT_DIRECTIONS,
  LAYOUT_ENDS,
  LAYOUT_SHAPES,
  LAYOUT_SPACINGS,
  LEVEL_SIDES,
  NOTATIONS,
  BOUNDARY_VIEWS,
  HTML_LINES,
  HTML_TIMELINES,
  HTML_TIMELINE_DATES,
  HTML_LATER,
  HTML_LEGENDS,
  EDGE_COLORS,
  EDGE_DIRECTIONS,
  EDGE_HEADS,
  EDGE_KEYS,
  EDGE_ROUTINGS,
  EDGE_STYLES,
  FIELD_KEYS,
  GROUP_CONTENTS,
  ICON_NAMES,
  NODE_FIELD_KEYS,
  NODE_KEYS,
  NODE_KINDS,
  NODE_STATUSES,
  TASK_PRIORITIES,
  PROVIDER_IDS,
  SETTINGS_KEYS,
  TEMPLATE_KEYS,
  validateTemplate,
} from "../contract/schema";
import { ZONE_KEYS, ZONE_OUTLINES, ZONE_SHAPES } from "../contract/zones";
import { PATH_KEYS } from "../contract/paths";
import { END_BADGE_FILLS, END_BADGE_KEYS, END_BADGE_SHAPES, LABEL_ALIGNS } from "../contract/line-ends";
import {
  ACTIVATION_KEYS,
  FRAGMENT_ELSE_KEYS,
  FRAGMENT_KEYS,
  FRAGMENT_KINDS,
  MESSAGE_KEYS,
  MESSAGE_STYLES,
  NOTE_KEYS,
  NOTE_SIDES,
  PARTICIPANT_KEYS,
  PARTICIPANT_KINDS,
  SEQUENCE_KEYS,
  validateSequence,
} from "../contract/sequence";
import { ALL_CLOUD_KIND_IDS } from "../contract/cloud";
import { ALL_METHOD_KIND_IDS } from "../contract/methods";
import { nearestWord } from "../contract/nearest";
import { TASK_DEPENDENCIES } from "../contract/tasks";

/**
 * Allowed keys for the object at `path` (array indices normalised to "*"),
 * or null for "anything goes" — unknown structures and `meta`, whose index
 * signature admits arbitrary keys.
 */
export type KeyLookup = (path: readonly string[]) => readonly string[] | null;

/** An enum-ish string field checked against a vocabulary. */
export interface ValueRule {
  path: string;
  key: string;
  allowed: ReadonlySet<string>;
  /** "kind" — names the field class in the message. */
  noun: string;
  /** "a node kind" — the phrase after "not …". */
  describe: string;
  /** Full trailing sentence stating the validator's handling. */
  consequence: string;
  /** The value is an array of strings — check each entry (providers). */
  each?: boolean;
}

/** A field whose string value must name an id declared elsewhere in the doc. */
export interface RefRule {
  path: string;
  key: string;
  pool: "node" | "zone" | "field" | "element" | "participant" | "message";
  /** null / "" / absent are legal (lost/found messages, unparented nodes). */
  optional?: boolean;
  noun: string;
  consequence: string;
  /** The value is an array of ids — check each entry (a path's steps). */
  each?: boolean;
}

interface DateRule {
  path: string;
  key: string;
}

export interface JsonDocLint {
  /** Names the schema in messages — "architecture" | "sequence". */
  name: string;
  keys: KeyLookup;
  values: ValueRule[];
  refs: RefRule[];
  dates: DateRule[];
  /** zones.*.provider must be a member of the SAME zone's `providers` array. */
  sibling?: { path: string; key: string; arrayKey: string };
  /** Id pools for RefRules, from the JSON.parse'd document. */
  refPools?: (parsed: unknown) => Record<string, ReadonlySet<string>>;
}

// ─── Key lookups ─────────────────────────────────────────────────────────────

const architectureKeyLookup: KeyLookup = (path) => {
  switch (path.join(".")) {
    case "":
      return TEMPLATE_KEYS;
    case "nodes.*.attached":
      return ["to", "side", "at"];
    case "nodes.*.axes":
      return CHART_AXES_KEYS;
    case "nodes.*.axes.x":
    case "nodes.*.axes.y":
      return CHART_AXIS_KEYS;
    case "nodes.*.axes.x.bands.*":
    case "nodes.*.axes.y.bands.*":
      return CHART_BAND_KEYS;
    case "nodes.*.at":
      return CHART_AT_KEYS;
    case "nodes.*":
      return NODE_KEYS;
    case "nodes.*.fields.*":
      return NODE_FIELD_KEYS;
    case "edges.*":
      return EDGE_KEYS;
    case "zones.*":
      return ZONE_KEYS;
    case "paths.*":
      return PATH_KEYS;
    case "settings":
      return SETTINGS_KEYS;
    case "settings.roadmap":
      return ROADMAP_AXIS_KEYS;
    case "nodes.*.baseline":
      return WORK_BASELINE_KEYS;
    case "settings.baseline":
      return PLAN_BASELINE_KEYS;
    case "edges.*.startBadge":
    case "edges.*.endBadge":
      return END_BADGE_KEYS;
    default:
      return null;
  }
};

const ROADMAP_AXIS_KEYS: readonly string[] = ["from", "dayWidth"];
const WORK_BASELINE_KEYS: readonly string[] = ["startDate", "date"];
const PLAN_BASELINE_KEYS: readonly string[] = ["set", "finish"];

const sequenceKeyLookup: KeyLookup = (path) => {
  switch (path.join(".")) {
    case "":
      return SEQUENCE_KEYS;
    case "participants.*":
      return PARTICIPANT_KEYS;
    case "messages.*":
      return MESSAGE_KEYS;
    case "activations.*":
      return ACTIVATION_KEYS;
    case "fragments.*":
      return FRAGMENT_KEYS;
    case "fragments.*.elses.*":
      return FRAGMENT_ELSE_KEYS;
    case "notes.*":
      return NOTE_KEYS;
    default:
      return null;
  }
};

// ─── Ref pools ───────────────────────────────────────────────────────────────

/** String `id`s from a raw array of objects — tolerant of any malformed entry. */
function rawIds(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return list
    .map((el) => (el && typeof el === "object" ? (el as { id?: unknown }).id : undefined))
    .filter((id): id is string => typeof id === "string");
}

/**
 * Pools are RAW ids ∪ VALIDATED-doc ids. Raw keeps references to duplicated
 * ids resolving (the validator suffixes the second occurrence, not the
 * first); validated adds the ids the validator INVENTS — sequence documents
 * may omit ids entirely and get "p1"/"m1" generated, where a raw-only pool
 * would emit a wrong "will be dropped" warning. Dropped-but-declared ids stay
 * in via the raw side, which keeps cascades single-reported: an activation
 * naming a doomed message's id stays quiet; only the root cause warns.
 */
function architecturePools(parsed: unknown): Record<string, ReadonlySet<string>> {
  const doc = parsed as { nodes?: unknown; edges?: unknown; zones?: unknown };
  const node = new Set(rawIds(doc?.nodes));
  const edge = new Set(rawIds(doc?.edges));
  const zone = new Set(rawIds(doc?.zones));
  // Every field id in the document, not just the ones on this edge's own
  // endpoints. A pool is global by construction, so this catches the typo it
  // can catch and stays quiet about the rest — a warning that fires on a valid
  // reference would be worse than one that misses an invalid one.
  const field = new Set<string>();
  for (const n of Array.isArray(doc?.nodes) ? doc.nodes : []) {
    for (const f of Array.isArray((n as { fields?: unknown })?.fields)
      ? ((n as { fields: unknown[] }).fields)
      : []) {
      const id = (f as { id?: unknown })?.id;
      if (typeof id === "string" && id) field.add(id);
    }
  }
  try {
    const validated = validateTemplate(parsed);
    for (const n of validated.nodes) {
      node.add(n.id);
      for (const f of n.fields ?? []) field.add(f.id);
    }
    for (const e of validated.edges) edge.add(e.id);
    for (const z of validated.zones ?? []) zone.add(z.id);
  } catch {
    // Unvalidatable doc — the raw pools still serve.
  }
  // A path step may name either a node or an edge, so its pool is the union.
  const element = new Set([...node, ...edge]);
  return { node, edge, zone, field, element };
}

function sequencePools(parsed: unknown): Record<string, ReadonlySet<string>> {
  const doc = parsed as { participants?: unknown; messages?: unknown };
  const participant = new Set(rawIds(doc?.participants));
  const message = new Set(rawIds(doc?.messages));
  try {
    const validated = validateSequence(parsed);
    for (const p of validated.participants) participant.add(p.id);
    for (const m of validated.messages) message.add(m.id);
  } catch {
    // Unvalidatable doc — the raw pools still serve.
  }
  return { participant, message };
}

// ─── Specs ───────────────────────────────────────────────────────────────────

const setOf = (...lists: (readonly string[] | undefined)[]): ReadonlySet<string> =>
  new Set(lists.flatMap((list) => [...(list ?? [])]));

const PROVIDER_CONSEQUENCE =
  "It is kept on insert, but the element will be hidden while its zone shows a known provider.";

/**
 * The architecture spec. Vocabularies union the builtins with the live
 * registry's — mirroring how validateTemplate builds its kind/icon sets — so
 * a custom kind lints clean exactly where it inserts clean.
 */
export function buildArchitectureLint(
  vocab: {
    kinds?: readonly string[];
    icons?: readonly string[];
    providers?: readonly string[];
  } = {},
): JsonDocLint {
  // Cloud pack ids are base vocabulary, exactly as validateTemplate treats them.
  const kinds = setOf(NODE_KINDS, ALL_CLOUD_KIND_IDS, ALL_METHOD_KIND_IDS, vocab.kinds);
  const icons = setOf(ICON_NAMES, vocab.icons);
  const providers = setOf(PROVIDER_IDS, vocab.providers);
  const providersRule = (path: string): ValueRule => ({
    path,
    key: "providers",
    allowed: providers,
    noun: "provider",
    describe: "a provider",
    consequence: PROVIDER_CONSEQUENCE,
    each: true,
  });
  return {
    name: "architecture",
    keys: architectureKeyLookup,
    values: [
      { path: "nodes.*", key: "kind", allowed: kinds, noun: "kind", describe: "a node kind", consequence: 'It will be inserted as "service".' },
      { path: "nodes.*", key: "icon", allowed: icons, noun: "icon", describe: "an icon", consequence: 'It will be inserted as "none".' },
      { path: "nodes.*", key: "status", allowed: setOf(NODE_STATUSES), noun: "status", describe: "a status", consequence: "It will be ignored." },
      { path: "nodes.*", key: "priority", allowed: setOf(TASK_PRIORITIES), noun: "priority", describe: "a priority", consequence: "It will be ignored." },
      { path: "nodes.*.fields.*", key: "key", allowed: setOf(FIELD_KEYS), noun: "field key", describe: "a key role", consequence: "It will be ignored (the row renders without a key badge)." },
      { path: "edges.*", key: "style", allowed: setOf(EDGE_STYLES), noun: "edge style", describe: "an edge style", consequence: 'It will be inserted as "solid".' },
      { path: "edges.*", key: "color", allowed: setOf(EDGE_COLORS), noun: "edge color", describe: "an edge color", consequence: 'It will be inserted as "slate".' },
      { path: "edges.*", key: "direction", allowed: setOf(EDGE_DIRECTIONS), noun: "direction", describe: "a direction", consequence: "It will be ignored (the edge defaults to forward)." },
      { path: "edges.*", key: "startHead", allowed: setOf(EDGE_HEADS), noun: "end glyph", describe: "an end glyph", consequence: "It will be ignored (the end follows the direction setting)." },
      { path: "edges.*", key: "endHead", allowed: setOf(EDGE_HEADS), noun: "end glyph", describe: "an end glyph", consequence: "It will be ignored (the end follows the direction setting)." },
      ...["edges.*.startBadge", "edges.*.endBadge"].flatMap((path) => [
        { path, key: "shape", allowed: setOf(END_BADGE_SHAPES), noun: "badge shape", describe: "a badge shape", consequence: "It will be ignored (the badge is a squircle)." },
        { path, key: "fill", allowed: setOf(END_BADGE_FILLS), noun: "badge fill", describe: "a badge fill", consequence: "It will be ignored (the badge is an outline)." },
      ]),
      { path: "edges.*", key: "dependency", allowed: setOf(TASK_DEPENDENCIES), noun: "dependency", describe: "a way one task waits on another", consequence: "It will be ignored (the second task starts when the first finishes)." },
      { path: "edges.*", key: "labelAlign", allowed: setOf(LABEL_ALIGNS), noun: "label end", describe: "an end of the line", consequence: "It will be ignored (the label rides the line)." },
      { path: "nodes.*", key: "markers", allowed: setOf(NODE_MARKERS), noun: "mark", describe: "a mark a step can have", consequence: "It will be ignored.", each: true },
      { path: "nodes.*.attached", key: "side", allowed: setOf(ATTACHED_SIDES), noun: "side", describe: "a side of a box", consequence: "It will be ignored (it sits on the box's foot)." },
      { path: "nodes.*.axes", key: "use", allowed: setOf(CHART_USES), noun: "chart", describe: "a ready-made chart", consequence: "It will be ignored (only what else the axes say is used)." },
      { path: "nodes.*", key: "outside", allowed: setOf(LEVEL_SIDES), noun: "side", describe: "a side of the box it is in", consequence: "It will be ignored (the node stands inside its parent)." },
      { path: "edges.*", key: "routing", allowed: setOf(EDGE_ROUTINGS), noun: "routing", describe: "a routing", consequence: "It will be ignored (the edge inherits the diagram default)." },
      { path: "zones.*", key: "shape", allowed: setOf(ZONE_SHAPES), noun: "zone shape", describe: "a zone shape", consequence: 'It will be inserted as "rounded".' },
      { path: "zones.*", key: "outline", allowed: setOf(ZONE_OUTLINES), noun: "zone outline", describe: "a zone outline", consequence: "It will be ignored (the outline stays solid)." },
      { path: "paths.*", key: "color", allowed: setOf(EDGE_COLORS), noun: "path color", describe: "an edge color", consequence: "It will be ignored (the path takes the next colour in the cycle)." },
      { path: "settings", key: "groupContents", allowed: setOf(GROUP_CONTENTS), noun: "group contents setting", describe: "a group contents setting", consequence: "It will be ignored (groups show their contents)." },
      { path: "settings", key: "arrange", allowed: setOf(ARRANGE_MODES), noun: "arrange mode", describe: "an arrange mode", consequence: "It will be ignored (Tidy picks the layout that measures best)." },
      { path: "settings.layout", key: "algorithm", allowed: setOf(LAYOUT_ALGORITHMS), noun: "layout algorithm", describe: "a layout algorithm", consequence: "It will be ignored (Tidy tries every family that applies)." },
      { path: "settings.layout", key: "direction", allowed: setOf(LAYOUT_DIRECTIONS), noun: "layout direction", describe: "a layout direction", consequence: "It will be ignored (Tidy tries the directions that apply)." },
      { path: "settings.layout", key: "inner", allowed: setOf(LAYOUT_DIRECTIONS), noun: "layout direction", describe: "a layout direction", consequence: "It will be ignored (Tidy tries the directions that apply inside containers)." },
      { path: "settings.layout", key: "shape", allowed: setOf(LAYOUT_SHAPES), noun: "layout shape", describe: "a layout shape", consequence: "It will be ignored (the diagram comes out the shape its structure has)." },
      { path: "settings.layout", key: "ends", allowed: setOf(LAYOUT_ENDS), noun: "line ends setting", describe: "a line ends setting", consequence: "It will be ignored (each line gets its own place on a box)." },
      { path: "settings.layout", key: "spacing", allowed: setOf(LAYOUT_SPACINGS), noun: "layout spacing", describe: "a layout spacing", consequence: "It will be ignored (normal spacing is used)." },
      { path: "settings", key: "notation", allowed: setOf(NOTATIONS), noun: "notation", describe: "a notation", consequence: "It will be ignored (ends show both the symbol and the text)." },
      { path: "settings", key: "boundaryView", allowed: setOf(BOUNDARY_VIEWS), noun: "boundary view", describe: "a boundary view", consequence: "It will be ignored (the inside of a box is shown as a map)." },
      { path: "settings", key: "htmlLines", allowed: setOf(HTML_LINES), noun: "HTML lines setting", describe: "an HTML lines setting", consequence: "It will be ignored (the HTML page shows every line)." },
      { path: "settings", key: "htmlTimeline", allowed: setOf(HTML_TIMELINES), noun: "HTML timeline setting", describe: "an HTML timeline setting", consequence: "It will be ignored (the HTML page opens with its timeline bar)." },
      { path: "settings", key: "htmlTimelineDate", allowed: setOf(HTML_TIMELINE_DATES), noun: "HTML timeline date", describe: "an HTML timeline date", consequence: "It will be ignored (the HTML page's timeline opens on today)." },
      { path: "settings", key: "htmlLater", allowed: setOf(HTML_LATER), noun: "HTML later setting", describe: "an HTML later setting", consequence: "It will be ignored (the HTML page ghosts what is dated later)." },
      { path: "settings", key: "htmlLegend", allowed: setOf(HTML_LEGENDS), noun: "HTML legend setting", describe: "an HTML legend setting", consequence: "It will be ignored (the HTML page opens with its legend)." },
      providersRule("nodes.*"),
      providersRule("edges.*"),
      providersRule("zones.*"),
    ],
    refs: [
      { path: "edges.*", key: "source", pool: "node", noun: "node id", consequence: "The whole edge will be dropped on insert." },
      { path: "edges.*", key: "target", pool: "node", noun: "node id", consequence: "The whole edge will be dropped on insert." },
      { path: "settings.contextMap", key: "hub", pool: "node", optional: true, noun: "node id", consequence: "It will be cleared on insert (the best-connected box is the middle)." },
      { path: "nodes.*", key: "parentId", pool: "node", optional: true, noun: "node id", consequence: "It will be cleared on insert." },
      { path: "nodes.*.attached", key: "to", pool: "node", noun: "node id", consequence: "It will stand on its own on insert." },
      { path: "nodes.*", key: "zoneId", pool: "zone", optional: true, noun: "zone id", consequence: "It will be cleared on insert." },
      { path: "edges.*", key: "sourcePart", pool: "node", optional: true, noun: "node id", consequence: "It will be cleared on insert (the line goes to the box alone)." },
      { path: "edges.*", key: "targetPart", pool: "node", optional: true, noun: "node id", consequence: "It will be cleared on insert (the line goes to the box alone)." },
      { path: "edges.*", key: "startField", pool: "field", optional: true, noun: "field id", consequence: "It will be cleared on insert (the line attaches to the box)." },
      { path: "edges.*", key: "endField", pool: "field", optional: true, noun: "field id", consequence: "It will be cleared on insert (the line attaches to the box)." },
      { path: "paths.*", key: "steps", pool: "element", each: true, noun: "node or edge id", consequence: "It will be dropped from the path on insert." },
    ],
    dates: [
      { path: "nodes.*", key: "date" },
      { path: "nodes.*", key: "startDate" },
      { path: "nodes.*.baseline", key: "startDate" },
      { path: "nodes.*.baseline", key: "date" },
      { path: "settings.baseline", key: "set" },
      { path: "settings.baseline", key: "finish" },
      { path: "edges.*", key: "date" },
      { path: "zones.*", key: "date" },
      { path: "settings.roadmap", key: "from" },
    ],
    sibling: { path: "zones.*", key: "provider", arrayKey: "providers" },
    refPools: architecturePools,
  };
}

/** The sequence spec — nothing in it is registry-extensible, so a constant. */
export const SEQUENCE_LINT: JsonDocLint = {
  name: "sequence",
  keys: sequenceKeyLookup,
  values: [
    { path: "participants.*", key: "kind", allowed: setOf(PARTICIPANT_KINDS), noun: "kind", describe: "a participant kind", consequence: 'It will be inserted as "service".' },
    { path: "participants.*", key: "status", allowed: setOf(NODE_STATUSES), noun: "status", describe: "a status", consequence: "It will be ignored." },
    { path: "messages.*", key: "style", allowed: setOf(MESSAGE_STYLES), noun: "message style", describe: "a message style", consequence: 'It will be inserted as "sync".' },
    { path: "fragments.*", key: "kind", allowed: setOf(FRAGMENT_KINDS), noun: "fragment kind", describe: "a fragment kind", consequence: 'It will be inserted as "opt".' },
    { path: "notes.*", key: "side", allowed: setOf(NOTE_SIDES), noun: "note side", describe: "a note side", consequence: 'It will be inserted as "right".' },
  ],
  refs: [
    { path: "participants.*", key: "from", pool: "message", optional: true, noun: "message id", consequence: "It will be ignored on insert (it is there from the start)." },
    { path: "participants.*", key: "to", pool: "message", optional: true, noun: "message id", consequence: "It will be ignored on insert (it stays to the end)." },
    { path: "messages.*", key: "from", pool: "participant", optional: true, noun: "participant id", consequence: "The whole message will be dropped on insert." },
    { path: "messages.*", key: "to", pool: "participant", optional: true, noun: "participant id", consequence: "The whole message will be dropped on insert." },
    { path: "activations.*", key: "participant", pool: "participant", noun: "participant id", consequence: "The activation bar will be dropped on insert." },
    { path: "activations.*", key: "from", pool: "message", noun: "message id", consequence: "The activation bar will be dropped on insert." },
    { path: "activations.*", key: "to", pool: "message", optional: true, noun: "message id", consequence: "It will be ignored on insert (the bar runs to the end of the lifeline)." },
    { path: "fragments.*", key: "from", pool: "message", noun: "message id", consequence: "The whole fragment will be dropped on insert." },
    { path: "fragments.*", key: "to", pool: "message", noun: "message id", consequence: "The whole fragment will be dropped on insert." },
    { path: "fragments.*.elses.*", key: "at", pool: "message", noun: "message id", consequence: "The branch divider will be dropped on insert." },
    { path: "notes.*", key: "participant", pool: "participant", noun: "participant id", consequence: "The whole note will be dropped on insert." },
    { path: "notes.*", key: "across", pool: "participant", optional: true, noun: "participant id", consequence: "It will be ignored on insert." },
    { path: "notes.*", key: "at", pool: "message", optional: true, noun: "message id", consequence: "It will be ignored on insert." },
  ],
  dates: [
    { path: "participants.*", key: "date" },
    { path: "messages.*", key: "date" },
  ],
  refPools: sequencePools,
};

// ─── Suggestions ─────────────────────────────────────────────────────────────

export const suggest = (value: string, known: Iterable<string>): string => {
  const hit = nearestWord(value, known, 2);
  return hit ? ` (did you mean "${hit}"?)` : "";
};
