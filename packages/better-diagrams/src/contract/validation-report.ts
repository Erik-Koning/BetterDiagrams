/**
 * validation-report.ts — what `validateTemplate` changed, and where.
 *
 * Validation repairs rather than rejects, so a slightly-off document still
 * loads. That is right for rendering and wrong for a program editing the
 * document: an edge pointing at a typo'd id simply disappears. This runs the
 * same validation and lists every repair that lost or changed something the
 * input said, each with a JSON Pointer into the INPUT:
 *
 *   const { template, issues } = validateTemplateReport(json);
 *   for (const i of issues) console.warn(i.path, i.message);
 *   // /edges/4  The edge's target "paymnts" names no node, so the edge was left out.
 *
 * Defaults filled in or stripped (a missing `icon`, `status: "active"`) are
 * not issues: nothing the author wrote was lost. The template returned is
 * exactly `validateTemplate(raw, opts)`.
 */
import { ATTACHED_SIDES } from "./attached";
import { CHART_AT_KEYS, CHART_AXES_KEYS, CHART_AXIS_KEYS, CHART_BAND_KEYS, CHART_USES, isBanded, isChartKind, type ChartAxes } from "./charts";
import { NODE_MARKERS } from "./markers";
import { MAX_THREATS, THREAT_KEYS, THREAT_SEVERITIES, THREAT_STATUSES, validateThreats } from "./threats";
import { TREE_STYLES, isBranch, isTopicKind } from "./trees";
import {
  ANNOTATION_KINDS,
  c4LevelFrom,
  ARRANGE_MODES,
  DIRECTED_METHODS,
  DIRECTED_PRIORITIES,
  LAYOUT_ALGORITHMS,
  LAYOUT_DIRECTIONS,
  LAYOUT_ENDS,
  LAYOUT_SHAPES,
  LAYOUT_SPACINGS,
  CONTAINER_KINDS,
  EDGE_COLORS,
  EDGE_DIRECTIONS,
  EDGE_HEADS,
  EDGE_KEYS,
  EDGE_ROUTINGS,
  EDGE_STYLES,
  FIELD_KEYS,
  GROUP_CONTENTS,
  MAX_NODE_FIELDS,
  NODE_FIELD_KEYS,
  NODE_KEYS,
  defaultTextAlign,
  NODE_OUTLINES,
  NODE_STATUSES,
  NODE_TEXT_ALIGNS,
  NODE_TEXT_VALIGNS,
  NOTATIONS,
  BOUNDARY_VIEWS,
  PARTS_TOGETHER,
  HTML_LINES,
  HTML_TIMELINES,
  HTML_TIMELINE_DATES,
  HTML_LATER,
  HTML_LEGENDS,
  CAPTION_SIDES,
  LEVEL_SIDES,
  LEGEND_SYMBOLS,
  C4_LEVELS,
  SETTINGS_KEYS,
  TASK_PRIORITIES,
  TASK_STAGES,
  TEMPLATE_KEYS,
  VERSION_TAG_POSITIONS,
  givesNumber,
  idOf,
  migrateTemplate,
  validateTemplate,
  withUnknownKept,
  type DiagramNode,
  type DiagramTemplate,
  type ValidateOptions,
} from "./schema";
import { parseLlmJsonReport } from "./json-repair";
import { ZONE_KEYS, ZONE_OUTLINES, ZONE_SHAPES } from "./zones";
import { PATH_KEYS } from "./paths";
import { TASK_DEPENDENCIES, TASK_KIND, isWorkItem } from "./tasks";
import { sameTaskStates, taskStatesOf } from "./task-states";
import { styleRuleIssues } from "./style-rules";
import { MAX_LEGEND_MEANING } from "./legend";
import { END_BADGE_FILLS, END_BADGE_KEYS, END_BADGE_SHAPES, LABEL_ALIGNS, MAX_END_BADGE_TEXT } from "./line-ends";

export const VALIDATION_ISSUE_CODES = [
  /** An element that couldn't be read at all — no usable id, or not an object. */
  "dropped",
  /** An id already in use; the element was renamed (`api` → `api_2`). */
  "duplicate-id",
  /** A key the schema doesn't define; it was dropped. */
  "unknown-key",
  /** A value outside its vocabulary, or not a number; reset to the default. */
  "unknown-value",
  /** A reference to an id the document doesn't have; the reference (or, for an edge's end, the edge) was dropped. */
  "missing-reference",
  /** A `parentId` that made a node contain itself; it was cleared. */
  "parent-cycle",
  /** A date that isn't `YYYY-MM-DD` (or a form that reads as one); it was dropped. */
  "invalid-date",
  /** A key that means something only on another kind of element — frame styling on a card; it was dropped. */
  "not-applicable",
] as const;
export type ValidationIssueCode = (typeof VALIDATION_ISSUE_CODES)[number];

export interface ValidationIssue {
  code: ValidationIssueCode;
  /** JSON Pointer (RFC 6901) into the document as given, e.g. `/nodes/3/kind`. */
  path: string;
  /** One sentence: what was wrong, and what validation did about it. */
  message: string;
}

export interface ValidationReport {
  /** The validated document — identical to `validateTemplate(raw, opts)`. */
  template: DiagramTemplate;
  /** Every repair that lost or changed something the input said, in document order. */
  issues: ValidationIssue[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const given = (v: unknown) => v !== undefined && v !== null && v !== "";
const show = (v: unknown) => (typeof v === "string" ? `"${v}"` : JSON.stringify(v));
const pointer = (...parts: Array<string | number>) =>
  parts.map((p) => `/${String(p).replace(/~/g, "~0").replace(/\//g, "~1")}`).join("");

/** The `num()` reading validation uses: blank means "not given", anything else must be finite. */
const readsAsNumber = (v: unknown) => !given(v) || givesNumber(v);

/** A model's reply read into a document, and everything that was done to it on the way. */
export interface LlmTemplateReport extends ValidationReport {
  /** What the healer fixed in the JSON itself: smart quotes, a trailing comma. */
  repairs: string[];
  /** The reply stopped before the document did. */
  truncated: boolean;
}

/**
 * `parseLlmTemplate`, plus what was done to the reply to get there.
 *
 * Two of these a caller must not swallow, because the document looks sound
 * without them:
 *
 *  - `truncated`: a reply cut off by max_tokens closes cleanly and validates
 *    cleanly, so the nodes and edges that never arrived are indistinguishable
 *    from ones the model chose to delete — and a refine merges that as a
 *    deletion.
 *  - `issues`: what validation dropped or changed in what did arrive — a line
 *    to an id that isn't there, a kind it doesn't know read as a "service"
 *    (pass a registry's own as `knownKinds`). Paths point into the reply's JSON.
 */
export function parseLlmTemplateReport(llmText: string, opts?: ValidateOptions): LlmTemplateReport {
  const { value, repairs, truncated } = parseLlmJsonReport(llmText);
  return { ...validateTemplateReport(value, opts), repairs, truncated };
}

/** A document as a file may hold it: a box can have no position yet. */
export type UnplacedTemplate = Omit<DiagramTemplate, "nodes"> & {
  nodes: Array<Omit<DiagramNode, "x" | "y"> & Partial<Pick<DiagramNode, "x" | "y">>>;
};

/**
 * `template`, validated from `raw`, without the positions validation filled
 * in: a box `raw` gives no x or y has none here either.
 *
 * For writing a repaired document back to its file. Validation stands an
 * unplaced box at 0,0, and written out like that it can't be told from one
 * somebody put there: the next arrangement takes it for part of the picture,
 * and moves the boxes round it instead of placing it.
 */
export function keepUnplaced(template: DiagramTemplate, raw: unknown): UnplacedTemplate {
  // Validation keeps every node with an id, in order: the nth of these is the nth of those.
  const from = list((migrateTemplate(raw ?? {}) as Obj).nodes).filter((n): n is Obj => isObj(n) && idOf(n.id) !== null);
  return {
    ...template,
    nodes: template.nodes.map((node, i) => {
      const kept: UnplacedTemplate["nodes"][number] = { ...node };
      if (from[i] && !givesNumber(from[i].x)) delete kept.x;
      if (from[i] && !givesNumber(from[i].y)) delete kept.y;
      return kept;
    }),
  };
}

/**
 * Validate a document and list what validation repaired. Throws exactly
 * where `validateTemplate` does: no `nodes` array, or a `version` from a
 * newer release.
 */
export function validateTemplateReport(raw: unknown, opts: ValidateOptions = {}): ValidationReport {
  const template = validateTemplate(raw, opts);
  opts = withUnknownKept(raw, { ...opts, keepUnknown: !!opts.keepUnknown });
  const doc = migrateTemplate(raw ?? {}) as Obj;
  const issues: ValidationIssue[] = [];
  const add = (code: ValidationIssueCode, path: string, message: string) => issues.push({ code, path, message });
  const unknownKeys = (value: Obj, known: readonly string[], at: string, what: string) => {
    for (const key of Object.keys(value)) {
      if (!known.includes(key)) add("unknown-key", `${at}${pointer(key)}`, `"${key}" isn't a ${what} property, so it was dropped.`);
    }
  };
  const vocab = (value: Obj, key: string, allowed: readonly string[], at: string, fallback: string) => {
    if (given(value[key]) && !allowed.includes(value[key] as string)) {
      const article = /^[aeiou]/i.test(key) ? "an" : "a";
      add("unknown-value", `${at}${pointer(key)}`, `${show(value[key])} isn't ${article} ${key} value (${allowed.join(", ")}), so ${fallback}.`);
    }
  };
  const date = (value: Obj, at: string, kept: unknown, key = "date") => {
    if (given(value[key]) && !kept) {
      add("invalid-date", `${at}/${key}`, `${show(value[key])} isn't a date this reads (YYYY-MM-DD), so it was dropped.`);
    }
  };
  const threats = (raw: unknown, on: string) => {
    if (!given(raw)) return;
    const at = `${on}/threats`;
    if (!Array.isArray(raw)) return add("dropped", at, `"threats" is a list, so ${show(raw)} was dropped.`);
    raw.forEach((item, i) => {
      const read = validateThreats([item])?.[0];
      if (!read) return add("dropped", `${at}/${i}`, `A threat needs a "type", so ${show(item)} was dropped.`);
      if (!isObj(item)) return;
      unknownKeys(item, THREAT_KEYS, `${at}/${i}`, "threat");
      if (!read.severity) vocab(item, "severity", THREAT_SEVERITIES, `${at}/${i}`, `the threat doesn't say how bad it is`);
      if (!read.status && String(item.status ?? "").trim().toLowerCase() !== "open") vocab(item, "status", THREAT_STATUSES, `${at}/${i}`, `the threat stays open`);
    });
    if (raw.length > MAX_THREATS) add("dropped", at, `One element keeps ${MAX_THREATS} threats, so the last ${raw.length - MAX_THREATS} were dropped.`);
  };

  unknownKeys(doc, TEMPLATE_KEYS, "", "document");
  const containers = new Set(opts.containerKinds ?? CONTAINER_KINDS);
  const annotations = new Set(opts.annotationKinds ?? ANNOTATION_KINDS);

  // ── Zones ──
  const rawZones = list(doc.zones);
  let z = 0;
  rawZones.forEach((zone, i) => {
    const at = pointer("zones", i);
    if (!isObj(zone) || typeof zone.id !== "string") {
      add("dropped", at, "A zone without a string id can't be read, so it was left out.");
      return;
    }
    const out = template.zones?.[z++];
    if (!out) return;
    unknownKeys(zone, ZONE_KEYS, at, "zone");
    if (out.id !== zone.id) add("duplicate-id", `${at}/id`, `Zone id "${zone.id}" was already used, so this one became "${out.id}".`);
    vocab(zone, "shape", ZONE_SHAPES, at, `it became "rounded"`);
    vocab(zone, "outline", ZONE_OUTLINES, at, "the default solid outline is used");
    date(zone, at, out.date);
  });
  const zoneIds = new Set((template.zones ?? []).map((zone) => zone.id));

  // ── Nodes ──
  const finalIds = new Set(template.nodes.map((node) => node.id));
  const byFinalId = new Map(template.nodes.map((node) => [node.id, node]));
  const chartAxes = (said: unknown, at: string, read: ChartAxes | undefined) => {
    if (typeof said === "string") {
      if (!(CHART_USES as readonly string[]).includes(said)) add("unknown-value", at, `${show(said)} isn't a ready-made chart (${CHART_USES.join(", ")}), so the chart has two plain scales.`);
      return;
    }
    if (!isObj(said)) return;
    unknownKeys(said, CHART_AXES_KEYS, at, "chart");
    vocab(said, "use", CHART_USES, at, "only what else is given is used");
    for (const which of ["x", "y"] as const) {
      const axis = said[which];
      if (!isObj(axis)) continue;
      unknownKeys(axis, CHART_AXIS_KEYS, `${at}/${which}`, "axis");
      list(axis.bands).forEach((band, i) => {
        const bat = `${at}/${which}/bands/${i}`;
        if (isObj(band)) unknownKeys(band, CHART_BAND_KEYS, bat, which === "x" ? "column" : "row");
        const name = String((isObj(band) ? band.name : band) ?? "").trim();
        const kept = list(axis.bands).length === read?.[which].bands?.length ? read[which].bands[i]!.name : name;
        if (name && list(axis.bands).slice(0, i).some((b) => String((isObj(b) ? b.name : b) ?? "").trim().toLowerCase() === name.toLowerCase()))
          add("duplicate-id", bat, `There is a ${which === "x" ? "column" : "row"} called ${show(name)} already, and a box says by name which it is in, so this one became ${show(kept)}.`);
      });
    }
  };
  let n = 0;
  list(doc.nodes).forEach((node, i) => {
    const at = pointer("nodes", i);
    if (!isObj(node) || idOf(node.id) === null) {
      add("dropped", at, "A node needs an id (a string or a number), so this one was left out.");
      return;
    }
    const out = template.nodes[n++];
    const rawId = idOf(node.id) as string;
    unknownKeys(node, NODE_KEYS, at, "node");
    if (out.id !== rawId) add("duplicate-id", `${at}/id`, `Node id "${rawId}" was already used, so this one became "${out.id}".`);
    if (given(node.kind) && node.kind !== out.kind) {
      add(
        "unknown-value",
        `${at}/kind`,
        `Kind ${show(node.kind)} isn't known here, so the node became a "${out.kind}". A custom kind needs its registry's kinds passed as \`knownKinds\`.`,
      );
    }
    if (given(node.icon) && node.icon !== out.icon) {
      add("unknown-value", `${at}/icon`, `Icon ${show(node.icon)} isn't known here, so the node has none.`);
    }
    for (const key of ["x", "y", "w", "h", "fontSize"] as const) {
      const bad = !readsAsNumber(node[key]) || (key !== "x" && key !== "y" && given(node[key]) && Number(node[key]) <= 0);
      if (bad) add("unknown-value", `${at}/${key}`, `${key} must be ${key === "x" || key === "y" ? "a number" : "a positive number"}, so the default was used.`);
    }
    vocab(node, "status", NODE_STATUSES, at, `the node is "active"`);
    vocab(node, "textAlign", NODE_TEXT_ALIGNS, at, defaultTextAlign(out.kind) === "center" ? `the text is centred` : `the text is left-aligned`);
    vocab(node, "textVAlign", NODE_TEXT_VALIGNS, at, `the text is centred vertically`);
    vocab(node, "captionSide", CAPTION_SIDES, at, `the name goes under the mark, or where no line is`);
    if (given(node.markers)) {
      const said = Array.isArray(node.markers) ? node.markers : [node.markers];
      for (const m of said.filter((m) => !(NODE_MARKERS as readonly unknown[]).includes(m))) {
        add("unknown-value", `${at}/markers`, `${show(m)} isn't a mark a step can have (${NODE_MARKERS.join(", ")}), so it was left off.`);
      }
    }
    if (given(node.attached)) {
      const said = isObj(node.attached) ? node.attached : { to: node.attached };
      unknownKeys(said, ["to", "side", "at"], `${at}/attached`, "attachment");
      vocab(said, "side", ATTACHED_SIDES, `${at}/attached`, `it sits on the box's foot`);
      const host = idOf(said.to);
      if (!host || !finalIds.has(host)) add("missing-reference", `${at}/attached`, `It is attached to ${show(said.to)}, which names no node, so it stands on its own.`);
      else if (!out.attached) {
        add("not-applicable", `${at}/attached`, `Only a mark (an event, a port) sits on a box's edge, and only on a box, so this ${out.kind} stands on its own.`);
      }
    }
    if (given(node.axes)) {
      if (!isChartKind(out.kind)) add("not-applicable", `${at}/axes`, `"axes" applies to a chart only, and this node is a "${out.kind}", so it was dropped.`);
      else chartAxes(node.axes, `${at}/axes`, out.axes);
    }
    if (given(node.at)) {
      const chart = out.parentId ? byFinalId.get(out.parentId) : undefined;
      if (isObj(node.at)) unknownKeys(node.at, CHART_AT_KEYS, `${at}/at`, "chart value");
      if (!chart || !isChartKind(chart.kind)) add("not-applicable", `${at}/at`, `"at" says what a box in a chart is worth, and this one is in no chart, so it was dropped.`);
      else if (isObj(node.at)) {
        const said = node.at;
        for (const axis of ["x", "y"] as const) {
          if (given(said[axis]) || given(node[axis]) || out.at?.[axis] === undefined) continue;
          add("unknown-value", `${at}/at`, `It doesn't say its ${axis}, so it was put at ${show(out.at[axis])}.`);
        }
      }
      // A value the chart hasn't got is kept as it was said: the checks point at it (lint.ts, "chart-values").
    } else if (out.at && !given(node.x) && !given(node.y)) {
      add("unknown-value", `${at}/at`, `It is on a chart and doesn't say what it is worth ("at"), so it was put in the ${isBanded(byFinalId.get(out.parentId!)!.axes!.x) ? "first column" : "middle"}.`);
    }
    vocab(node, "outside", LEVEL_SIDES, at, `the node is inside its parent`);
    if (LEVEL_SIDES.includes(node.outside as (typeof LEVEL_SIDES)[number]) && !out.outside) {
      add("not-applicable", `${at}/outside`, `"outside" says which side of its parent a child stands on, and this node has no parent, so it was dropped.`);
    }
    // A stage is one of the task's own states when it has them, else a built-in one.
    if (given(node.stage) && node.stage !== out.stage && !out.done) {
      const states = taskStatesOf(template, out);
      const allowed = sameTaskStates(states, undefined) ? TASK_STAGES : states.slice(1, -1);
      add(
        "unknown-value",
        `${at}/stage`,
        `${show(node.stage)} isn't a stage value (${allowed.join(", ")}), so the task reads as "${sameTaskStates(states, undefined) ? "to do" : states[0]}".`,
      );
    }
    vocab(node, "priority", TASK_PRIORITIES, at, `it has no priority`);
    date(node, at, out.date);
    if (out.kind !== TASK_KIND && given(node.startDate)) {
      add("not-applicable", `${at}/startDate`, `"startDate" applies to tasks only, and kind "${out.kind}" isn't one, so it was dropped.`);
    } else {
      date(node, at, out.startDate, "startDate");
    }
    if (given(node.progress) && out.progress === undefined) {
      if (out.kind !== TASK_KIND) add("not-applicable", `${at}/progress`, `"progress" applies to tasks only, and kind "${out.kind}" isn't one, so it was dropped.`);
      else add("unknown-value", `${at}/progress`, `${show(node.progress)} isn't a number from 0 to 100, so the task says nothing of how far along it is.`);
    }
    if (given(node.baseline) && !out.baseline) {
      if (!isWorkItem(out)) add("not-applicable", `${at}/baseline`, `"baseline" applies to tasks and milestones only, and kind "${out.kind}" isn't one, so it was dropped.`);
      else add("unknown-value", `${at}/baseline`, `The baseline has no date that reads as YYYY-MM-DD, so it was dropped.`);
    }

    threats(node.threats, at);

    const isContainer = containers.has(out.kind);
    if (isContainer) vocab(node, "outline", NODE_OUTLINES, at, `the frame is dashed`);
    const frameOnly: Array<[string, boolean]> = [
      // A topic of a mind map or a fishbone folds what is under it.
      ["collapsed", node.collapsed === true && !isTopicKind(out.kind)],
      ["fill", node.fill === false],
      ["outline", given(node.outline)],
      ["capacity", given(node.capacity)],
      ["trustBoundary", node.trustBoundary === true],
    ];
    if (!isContainer) {
      for (const [key, set] of frameOnly) {
        if (set) add("not-applicable", `${at}/${key}`, `"${key}" applies to containers only, and kind "${out.kind}" isn't one, so it was dropped.`);
      }
      // On a card, opacity is how strong its background colour is.
      if (given(node.opacity) && !out.fillColor) {
        add("not-applicable", `${at}/opacity`, `"opacity" sets how strong "fillColor" is, and this ${out.kind} has none, so it was dropped.`);
      }
    }
    if (given(node.fillColor) && !out.fillColor) {
      add("unknown-value", `${at}/fillColor`, `${show(node.fillColor)} isn't a hex colour ("#rrggbb"), so the node keeps its own background.`);
    }
    if (node.plain === true && !annotations.has(out.kind)) {
      add("not-applicable", `${at}/plain`, `"plain" applies to text notes only, so it was dropped.`);
    }

    const parent = idOf(node.parentId);
    if (parent && out.parentId === null) {
      if (parent === out.id || !finalIds.has(parent)) {
        add("missing-reference", `${at}/parentId`, `parentId "${parent}" names no other node, so the node sits at the top level.`);
      } else {
        add("parent-cycle", `${at}/parentId`, `parentId "${parent}" would put the node inside itself, so it was cleared.`);
      }
    }
    const zone = idOf(node.zoneId);
    if (zone && !zoneIds.has(zone)) {
      add("missing-reference", `${at}/zoneId`, `zoneId "${zone}" names no zone, so the node is in none.`);
    }

    // Fields: entries without a name or id are skipped, then the rest map in order.
    let f = 0;
    list(node.fields).forEach((field, j) => {
      const fat = `${at}/fields/${j}`;
      const named = isObj(field) && ((typeof field.name === "string" && field.name.trim()) || (typeof field.id === "string" && field.id.trim()));
      if (!named) {
        add("dropped", fat, "A field needs a name or an id, so this one was left out.");
        return;
      }
      const kept = out.fields?.[f++];
      if (!kept) {
        add("dropped", fat, `A node holds at most ${MAX_NODE_FIELDS} fields, so this one was left out.`);
        return;
      }
      unknownKeys(field as Obj, NODE_FIELD_KEYS, fat, "field");
      const fieldId = typeof (field as Obj).id === "string" ? ((field as Obj).id as string).trim() : "";
      if (fieldId && kept.id !== fieldId) add("duplicate-id", `${fat}/id`, `Field id "${fieldId}" was already used on this node, so this one became "${kept.id}".`);
      vocab(field as Obj, "key", FIELD_KEYS, fat, "it is not a key");
    });
  });

  // ── Edges ── (kept in order when both ends name a node, as validation filters them)
  let e = 0;
  list(doc.edges).forEach((edge, i) => {
    const at = pointer("edges", i);
    if (!isObj(edge)) {
      add("dropped", at, "An edge must be an object, so this one was left out.");
      return;
    }
    const missing = (["source", "target"] as const).filter((end) => !finalIds.has(String(edge[end])));
    if (missing.length) {
      const ends = missing.map((end) => `${end} ${show(edge[end])}`).join(" and ");
      add("missing-reference", at, `The edge's ${ends} names no node, so the edge was left out.`);
      return;
    }
    const out = template.edges[e++];
    unknownKeys(edge, EDGE_KEYS, at, "edge");
    if (given(edge.id) && out.id !== String(edge.id)) {
      add("duplicate-id", `${at}/id`, `Edge id "${String(edge.id)}" was already used, so this one became "${out.id}".`);
    }
    if (isBranch(edge.relation as string | undefined) && out.relation !== edge.relation) {
      const under = template.edges.find((e) => isBranch(e.relation) && e.target === out.target && e.id !== out.id);
      if (out.relation === TREE_STYLES.org.link) add("unknown-value", `${at}/relation`, `${show(out.target)} ${under ? `reports to ${show(under.source)} already` : `is further up the same chart`}, and somebody reports to one person, so this line became a dashed one.`);
      else add("unknown-value", `${at}/relation`, out.relation ? `${show(out.target)} is ${under ? `under ${show(under.source)} already` : "further up the same map"}, and a topic is in one place, so this line became a link.` : `A branch joins two topics of one map, so this became a plain line.`);
    }
    vocab(edge, "style", EDGE_STYLES, at, `it is drawn solid`);
    vocab(edge, "color", EDGE_COLORS, at, `it is drawn slate`);
    vocab(edge, "direction", EDGE_DIRECTIONS, at, `it points forward`);
    vocab(edge, "startHead", EDGE_HEADS, at, `the end draws the default head`);
    vocab(edge, "endHead", EDGE_HEADS, at, `the end draws the default head`);
    for (const key of ["startBadge", "endBadge"] as const) {
      const badge = edge[key];
      if (!given(badge)) continue;
      const bat = `${at}/${key}`;
      if (isObj(badge)) {
        unknownKeys(badge, END_BADGE_KEYS, bat, "badge");
        vocab(badge, "shape", END_BADGE_SHAPES, bat, out[key] ? `it is drawn as a squircle` : `there was nothing to draw`);
        vocab(badge, "fill", END_BADGE_FILLS, bat, `it is drawn as an outline`);
      }
      const word = isObj(badge) ? badge.text : badge;
      if (!out[key]) {
        add("dropped", bat, `A badge needs a "text" or a "shape", so ${show(badge)} was dropped.`);
      } else if (given(word) && typeof word !== "string" && typeof word !== "number") {
        add("unknown-value", isObj(badge) ? `${bat}/text` : bat, `A badge's text is a short word, so ${show(word)} was dropped.`);
      } else if ([...String(word ?? "").replace(/\s+/g, " ").trim()].length > MAX_END_BADGE_TEXT) {
        add("unknown-value", isObj(badge) ? `${bat}/text` : bat, `A badge's text is at most ${MAX_END_BADGE_TEXT} characters, so this one was cut short.`);
      }
    }
    const nodeOf = (id: unknown) => template.nodes.find((n) => n.id === id);
    if ((given(edge.dependency) && edge.dependency !== "finish-start") || given(edge.lag)) {
      if (![out.source, out.target].every((id) => isWorkItem(nodeOf(id) ?? {}))) {
        for (const key of ["dependency", "lag"] as const) {
          if (given(edge[key])) add("not-applicable", `${at}/${key}`, `"${key}" is said of a line between two tasks or milestones, and this one isn't, so it was dropped.`);
        }
      } else {
        vocab(edge, "dependency", TASK_DEPENDENCIES, at, `the second starts when the first finishes`);
        if (given(edge.lag) && Number(edge.lag) !== 0 && out.lag === undefined) add("unknown-value", `${at}/lag`, `${show(edge.lag)} isn't a whole number of days, so the line has no lag.`);
      }
    }
    threats(edge.threats, at);
    vocab(edge, "labelAlign", LABEL_ALIGNS, at, `the label rides the line`);
    vocab(edge, "routing", EDGE_ROUTINGS, at, `it follows the document's routing`);
    for (const [key, endKey] of [
      ["startField", "source"],
      ["endField", "target"],
    ] as const) {
      if (given(edge[key]) && !out[key]) {
        add("missing-reference", `${at}/${key}`, `${key} ${show(edge[key])} names no field of the ${endKey} node, so the line attaches to the box.`);
      }
    }
    for (const [key, end] of [
      ["sourcePart", "source"],
      ["targetPart", "target"],
    ] as const) {
      // Settled on to what shows in an open frame, it is said by the end itself.
      if (given(edge[key]) && !out[key] && edge[key] !== out[end]) {
        add("missing-reference", `${at}/${key}`, `${key} ${show(edge[key])} is nothing inside the ${end} node, so the line goes to that node alone.`);
      }
    }
    date(edge, at, out.date);
  });

  // ── Paths, analyses, lineage ──
  const rawPaths = list(doc.paths);
  const keptPaths = new Map((template.paths ?? []).map((p) => [p.id, p]));
  rawPaths.forEach((path, i) => {
    const at = pointer("paths", i);
    if (!isObj(path)) return;
    unknownKeys(path, PATH_KEYS, at, "path");
    const kept = keptPaths.get(String(idOf(path.id)));
    const steps = list(path.steps).length;
    if (kept && kept.steps.length < steps) {
      add("missing-reference", `${at}/steps`, `${steps - kept.steps.length} of the path's steps named nothing that exists, so they were dropped.`);
    }
  });
  const droppedPaths = rawPaths.length - (template.paths?.length ?? 0);
  if (droppedPaths > 0) {
    add("dropped", "/paths", `${droppedPaths} path${droppedPaths === 1 ? "" : "s"} had no step left that names a node, so ${droppedPaths === 1 ? "it was" : "they were"} left out.`);
  }
  for (const [key, one, many] of [
    ["analyses", "saved analysis", "saved analyses"],
    ["lineage", "lineage link", "lineage links"],
  ] as const) {
    const dropped = list(doc[key]).length - (template[key]?.length ?? 0);
    if (dropped > 0) {
      add("dropped", `/${key}`, `${dropped} ${dropped === 1 ? one : many} couldn't be read or named nodes that don't exist, so ${dropped === 1 ? "it was" : "they were"} left out.`);
    }
  }

  // ── Settings and meta ──
  if (isObj(doc.settings)) {
    unknownKeys(doc.settings, SETTINGS_KEYS, "/settings", "settings");
    vocab(doc.settings, "groupContents", GROUP_CONTENTS, "/settings", `groups show their contents`);
    vocab(doc.settings, "arrange", ARRANGE_MODES, "/settings", `Tidy picks the layout that measures best`);
    if (isObj(doc.settings.layout)) {
      vocab(doc.settings.layout, "algorithm", LAYOUT_ALGORITHMS, "/settings/layout", `Tidy tries every family that applies`);
      vocab(doc.settings.layout, "direction", LAYOUT_DIRECTIONS, "/settings/layout", `Tidy tries the directions that apply`);
      vocab(doc.settings.layout, "inner", LAYOUT_DIRECTIONS, "/settings/layout", `Tidy tries the directions that apply inside containers`);
      vocab(doc.settings.layout, "shape", LAYOUT_SHAPES, "/settings/layout", `the diagram comes out the shape its structure has`);
      vocab(doc.settings.layout, "spacing", LAYOUT_SPACINGS, "/settings/layout", `normal spacing is used`);
      vocab(doc.settings.layout, "ends", LAYOUT_ENDS, "/settings/layout", `each line gets its own place on a box`);
    }
    if (isObj(doc.settings.directed)) {
      vocab(doc.settings.directed, "priority", DIRECTED_PRIORITIES, "/settings/directed", `a crossing counts three times a backward line`);
      vocab(doc.settings.directed, "method", DIRECTED_METHODS, "/settings/directed", `every method is tried`);
    }
    if (isObj(doc.settings.shade)) {
      unknownKeys(doc.settings.shade, ["by", "worse", "parts"], "/settings/shade", "shade");
      vocab(doc.settings.shade, "worse", ["high", "low"], "/settings/shade", `it is told from the number's name`);
      vocab(doc.settings.shade, "parts", PARTS_TOGETHER, "/settings/shade", `it is told from the number's name`);
    }
    if (given(doc.settings.shade) && !template.settings?.shade) {
      add("dropped", "/settings/shade", `shade names a number ({"by":"data.incidents"}), so ${show(doc.settings.shade)} was dropped and nothing is shaded.`);
    }
    if (given(doc.settings.contextMap)) {
      const map = doc.settings.contextMap;
      if (!isObj(map)) {
        add("unknown-value", "/settings/contextMap", `contextMap is an object ({"hub":"a node's id"}), so ${show(map)} was dropped.`);
      } else {
        unknownKeys(map, ["hub"], "/settings/contextMap", "contextMap");
        if (given(map.hub) && !template.settings?.contextMap?.hub) {
          add("missing-reference", "/settings/contextMap/hub", `hub ${show(map.hub)} names no node, so the best-connected box is the middle.`);
        }
      }
    }
    if (given(doc.settings.roadmap) && !template.settings?.roadmap) {
      add("unknown-value", "/settings/roadmap", `The roadmap axis needs a "from" date and a numeric "dayWidth", so it was dropped and is fitted to the plan.`);
    }
    vocab(doc.settings, "notation", NOTATIONS, "/settings", `both notations are drawn`);
    vocab(doc.settings, "boundaryView", BOUNDARY_VIEWS, "/settings", `the inside of a box is shown as a map`);
    if (given(doc.settings.inferBoundary) && typeof doc.settings.inferBoundary !== "boolean") {
      add("unknown-value", "/settings/inferBoundary", `${show(doc.settings.inferBoundary)} isn't true or false, so a box's level shows only what was put on it.`);
    }
    vocab(doc.settings, "htmlLines", HTML_LINES, "/settings", `the HTML page shows every line`);
    vocab(doc.settings, "htmlTimeline", HTML_TIMELINES, "/settings", `the HTML page opens with its timeline bar`);
    vocab(doc.settings, "htmlTimelineDate", HTML_TIMELINE_DATES, "/settings", `the HTML page's timeline opens on today`);
    vocab(doc.settings, "htmlLater", HTML_LATER, "/settings", `the HTML page ghosts what is dated later`);
    vocab(doc.settings, "htmlLegend", HTML_LEGENDS, "/settings", `the HTML page opens with its legend`);
    if (isObj(doc.settings.legend)) {
      const legend = doc.settings.legend;
      unknownKeys(legend, ["symbols", "lineStyles", "lineColors", "badges"], "/settings/legend", "legend");
      vocab(legend, "symbols", LEGEND_SYMBOLS, "/settings/legend", `the legend has no key to the notation`);
      const meanings = (key: "lineStyles" | "lineColors" | "badges", known: readonly string[] | undefined, what: string) => {
        const value = legend[key];
        if (!given(value)) return;
        const at = `/settings/legend${pointer(key)}`;
        if (!isObj(value)) {
          add("unknown-value", at, `${key} is an object of meanings by ${what}, so it was dropped.`);
          return;
        }
        for (const [name, text] of Object.entries(value)) {
          if (!known && (!name.trim() || [...name].length > MAX_END_BADGE_TEXT)) {
            add("unknown-key", `${at}${pointer(name)}`, `"${name}" isn't a word a badge can hold (1 to ${MAX_END_BADGE_TEXT} characters), so its meaning was dropped.`);
          } else if (known && !known.includes(name)) {
            add("unknown-key", `${at}${pointer(name)}`, `"${name}" isn't a ${what} (${known.join(", ")}), so its meaning was dropped.`);
          } else if (typeof text !== "string") {
            if (given(text)) add("unknown-value", `${at}${pointer(name)}`, `A meaning is a few words of text, so ${show(text)} was dropped.`);
          } else if (!text.trim()) {
            add("dropped", `${at}${pointer(name)}`, `A meaning with no words in it was dropped.`);
          } else if ([...text.replace(/\s+/g, " ").trim()].length > MAX_LEGEND_MEANING) {
            add("unknown-value", `${at}${pointer(name)}`, `A meaning is at most ${MAX_LEGEND_MEANING} characters, so this one was cut short.`);
          }
        }
      };
      meanings("lineStyles", EDGE_STYLES, "line style");
      meanings("lineColors", EDGE_COLORS, "line colour");
      meanings("badges", undefined, "badge");
    } else if (given(doc.settings.legend)) {
      add("unknown-value", "/settings/legend", `legend is an object ({"symbols":"show"}), so ${show(doc.settings.legend)} was dropped.`);
    }
    for (const issue of styleRuleIssues(doc.settings.styleRules)) {
      add(issue.code, `/settings/styleRules${issue.path}`, issue.message);
    }
    const droppedFields = list(doc.settings.dataFields).length - (template.settings?.dataFields?.length ?? 0);
    if (droppedFields > 0) {
      add(
        "dropped",
        "/settings/dataFields",
        `${droppedFields} data field${droppedFields === 1 ? "" : "s"} had no usable key or repeated one, so ${droppedFields === 1 ? "it was" : "they were"} left out.`,
      );
    }
  }
  if (isObj(doc.meta)) {
    vocab(doc.meta, "versionTagPosition", VERSION_TAG_POSITIONS, "/meta", `the tag sits top-left`);
    const level = c4LevelFrom(doc.meta.level);
    if (given(doc.meta.level) && !level) vocab(doc.meta, "level", C4_LEVELS, "/meta", `the top level is read from what the canvas holds`);
    else if (given(doc.meta.level) && level !== doc.meta.level) {
      add("unknown-value", "/meta/level", `${show(doc.meta.level)} was read as the level "${level}".`);
    }
  }
  return { template, issues };
}
