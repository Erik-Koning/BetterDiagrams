/**
 * json-schema.ts — the document as a JSON Schema (draft 2020-12).
 *
 * For everything that isn't TypeScript: an editor's `$schema` autocompletion,
 * a backend in another language. It describes the document validation PRODUCES —
 * closed vocabularies, no unknown keys — so a value the schema rejects is one
 * `validateTemplate` would repair or drop. Not for a model API's structured
 * output, which takes a part of JSON Schema only: Claude's refuses the number
 * and array limits, the `not` and the free-key maps here. A model gets the
 * prompt (`buildSystemPrompt`), and its reply goes to `parseLlmTemplateReport`.
 *
 *   import schema from "@mosphere/better-diagrams/schema.json";   // built-ins
 *   diagramJsonSchema({ knownKinds: ["vault"] });                    // plus a registry's
 *
 * Built from the same vocabularies and key lists validation uses, and tested
 * against them, so it cannot fall behind a new property or enum value.
 */
import { ATTACHED_SIDES } from "./attached";
import { CHART_USES } from "./charts";
import { NODE_MARKERS } from "./markers";
import {
  ARRANGE_MODES,
  DIRECTED_METHODS,
  DIRECTED_PRIORITIES,
  LAYOUT_ALGORITHMS,
  LAYOUT_GAP_RANGE,
  LAYOUT_DIRECTIONS,
  LAYOUT_ENDS,
  LAYOUT_SHAPES,
  LAYOUT_SPACINGS,
  EDGE_ANCHOR_SIDES,
  EDGE_COLORS,
  EDGE_DIRECTIONS,
  EDGE_HEADS,
  EDGE_ROUTINGS,
  EDGE_STYLES,
  FIELD_KEYS,
  GROUP_CONTENTS,
  ICON_NAMES,
  MAX_DAY_WIDTH,
  MIN_DAY_WIDTH,
  NODE_KINDS,
  NODE_OUTLINES,
  NODE_STATUSES,
  NODE_TEXT_ALIGNS,
  NODE_TEXT_VALIGNS,
  NOTATIONS,
  HTML_LINES,
  HTML_TIMELINES,
  HTML_TIMELINE_DATES,
  HTML_LATER,
  HTML_LEGENDS,
  CAPTION_SIDES,
  LEVEL_SIDES,
  LEGEND_SYMBOLS,
  C4_LEVELS,
  BOUNDARY_VIEWS,
  PARTS_TOGETHER,
  NODE_LABEL_MODES,
  ASSIGNEE_DISPLAYS,
  LINK_KINDS,
  MAX_NODE_LINKS,
  PROVIDER_IDS,
  TASK_PRIORITIES,
  TASK_STAGES,
  VERSION_TAG_POSITIONS,
  type ValidateOptions,
} from "./schema";
import { ZONE_OUTLINES, ZONE_SHAPES } from "./zones";
import { MAX_GATES, MAX_GATE_LABEL } from "./gates";
import { LINEAGE_DISPLAYS } from "./lineage-lines";
import { MAX_THREATS, MAX_THREAT_TEXT, STRIDE_THREATS, THREAT_DISPLAYS, THREAT_SEVERITIES, THREAT_STATUSES } from "./threats";
import { MAX_TASK_LAG, TASK_DEPENDENCIES } from "./tasks";
import { MAX_EVENTS } from "./events";
import { MAX_LEGEND_MEANING } from "./legend";
import { END_BADGE_FILLS, END_BADGE_SHAPES, LABEL_ALIGNS, MAX_END_BADGE_TEXT } from "./line-ends";

import { ALL_CLOUD_KIND_IDS } from "./cloud";
import { ALL_METHOD_KIND_IDS } from "./methods";
import { ANALYSIS_KINDS } from "./analyses";
import {
  COMPUTED_NODE_FIELDS,
  DATA_FIELD_TYPES,
  MAX_CONDITION_VALUES,
  MAX_DATA_FIELDS,
  MAX_STYLE_RULES,
  STYLE_BORDER_STYLES,
  STYLE_COLOR_NAMES,
  STYLE_LINE_STYLES,
  STYLE_RULE_TARGETS,
} from "./style-rules";

/** What a line style or colour means in the legend: some words, trimmed of space at the ends and inside before it is counted. */
const MEANING = {
  type: "string",
  pattern: "\\S",
  maxLength: MAX_LEGEND_MEANING,
  description: `A few words; runs of space are made one and the ends trimmed, then cut to ${MAX_LEGEND_MEANING} characters.`,
} as const;

/** A JSON Schema object — kept structural so the contract stays dependency-free. */
export type JsonSchema = Record<string, unknown>;

export type JsonSchemaOptions = Pick<ValidateOptions, "knownKinds" | "knownIcons" | "knownProviders">;

const str = (description: string, extra: JsonSchema = {}): JsonSchema => ({ type: "string", description, ...extra });
const bool = (description: string): JsonSchema => ({ type: "boolean", description });
const num = (description: string, extra: JsonSchema = {}): JsonSchema => ({ type: "number", description, ...extra });
const oneOf = (values: readonly string[], description: string): JsonSchema => ({
  type: "string",
  enum: [...new Set(values)],
  description,
});
const strings = (description: string): JsonSchema => ({ type: "array", items: { type: "string" }, description });
const ref = (name: string, description?: string): JsonSchema =>
  description ? { $ref: `#/$defs/${name}`, description } : { $ref: `#/$defs/${name}` };
const object = (properties: Record<string, JsonSchema>, required: string[] = [], description?: string): JsonSchema => ({
  type: "object",
  ...(description ? { description } : {}),
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
});

/**
 * The document's JSON Schema. Pass a registry's kinds, icons and providers to
 * accept them too — the same lists `validateTemplate` takes, and for the same
 * reason: without them a custom kind is one validation turns into "service".
 */
export function diagramJsonSchema(options: JsonSchemaOptions = {}): JsonSchema {
  const kinds = [...NODE_KINDS, ...ALL_CLOUD_KIND_IDS, ...ALL_METHOD_KIND_IDS, ...(options.knownKinds ?? [])];
  const icons = [...ICON_NAMES, ...(options.knownIcons ?? [])];
  const providers = [...PROVIDER_IDS, ...(options.knownProviders ?? [])];

  const chartAxis = (description: string): JsonSchema =>
    object(
      {
        label: str("What it measures or lists."),
        from: str("Words at its low end."),
        to: str("Words at its high end."),
        min: num("A scale's lowest number. Default 0."),
        max: num("A scale's highest number. Default 1."),
        bands: {
          type: "array",
          description: "Named columns or rows in place of a scale; or, with `until` on each but the last, named stages along one.",
          items: {
            anyOf: [
              { type: "string", minLength: 1 },
              object(
                {
                  name: str("Unique on its axis.", { minLength: 1 }),
                  until: num("On a scale: where this stage ends."),
                  line: str('Words on a line drawn under this row: "Line of visibility".'),
                  curve: bool("Join this row's boxes with a curve, each as high as its `level`."),
                  color: ref("color", "`#rrggbb`"),
                },
                ["name"],
              ),
            ],
          },
        },
      },
      [],
      description,
    );

  const node = object(
    {
      id: str("Unique among nodes. Edges, children and paths refer to it.", { minLength: 1 }),
      label: str("The title on the card. Defaults to the id."),
      kind: oneOf(kinds, "What the box is: picks its shape, colour and icon. `group` is a container; `text` a note; `table` a data-model entity."),
      icon: oneOf(icons, "An icon drawn on the card; `none` for the kind's own."),
      description: str("A line or two under the title."),
      fields: { type: "array", items: ref("field"), maxItems: 500, description: "Rows — a table's columns, an enum's values." },
      parentId: { type: ["string", "null"], description: "The node this one sits inside: a container's frame, or another node's drill-in detail." },
      outside: oneOf(LEVEL_SIDES, "On a child: stands outside its parent on the parent's own level, on this side of it, and is drawn nowhere else. `left` for what feeds it, `right` for the interfaces it offers, `bottom` for the technology it stands on, `top` for what governs it (the control of an IDEF0 function). It needs no edge, and no x/y."),
      x: num("Left edge, relative to the parent when there is one."),
      y: num("Top edge, relative to the parent when there is one."),
      w: num("Width.", { exclusiveMinimum: 0 }),
      h: num("Height. Grows to fit fields and wrapped text.", { exclusiveMinimum: 0 }),
      fontSize: num("Title size in px. Default 13.", { exclusiveMinimum: 0 }),
      textAlign: oneOf(NODE_TEXT_ALIGNS, "Horizontal text alignment. Default left; center on a decision or milestone, which draw as diamonds."),
      textVAlign: oneOf(NODE_TEXT_VALIGNS, "Vertical text alignment. Default middle; a wrapped card reads from the top."),
      captionSide: oneOf(CAPTION_SIDES, "Which side of a glyph its name stands on (a person, an icon, an event, a gateway). Absent, under the mark or wherever no line is."),
      markers: {
        type: "array",
        items: { type: "string", enum: [...NODE_MARKERS] },
        description: "Marks along a step's foot, as BPMN draws them: loop (again until done), parallel (several at once), sequential (several in turn), ad-hoc (in any order), compensation (undoes another), inside (more inside). On an event, non-interrupting dashes its rings.",
      },
      attached: object(
        {
          to: str("The id of the box it sits on.", { minLength: 1 }),
          side: oneOf(ATTACHED_SIDES, "Which side of the box. Default bottom."),
          at: num("How far along that side, from its left or top end. Absent, spread with the others there.", { minimum: 0, maximum: 1 }),
        },
        ["to"],
        "A mark that sits on a box's edge: an event on a task, saying what happens if it comes up while the task runs. x and y follow from it.",
      ),
      axes: {
        anyOf: [
          oneOf(CHART_USES, "A ready-made chart's axes, by name."),
          object(
            {
              use: oneOf(CHART_USES, "Start from a ready-made chart's axes; what else is given here replaces its own."),
              x: chartAxis("What runs across."),
              y: chartAxis("What runs up. Rows are listed from the top."),
              quadrants: { type: "array", items: { type: "string" }, maxItems: 4, description: "The four corners' names: top left, top right, bottom left, bottom right." },
            },
          ),
        ],
        description: "On a `chart`: what its boxes are placed by, each axis a scale or named columns or rows.",
      },
      at: object(
        {
          x: { type: ["number", "string"], description: "Its value across: a number on a scale, a column's name, or a stage's." },
          y: { type: ["number", "string"], description: "Its value up: a number on a scale, higher being further up, or a row's name." },
          level: num("In a row with a curve, how high: 0 at its foot, 1 at its top.", { minimum: 0, maximum: 1 }),
        },
        [],
        "In a `chart`: what this box is worth on each axis. Its place follows from it, so it needs no x or y.",
      ),
      wrap: bool("Show all the text: the title wraps and the card grows to fit — a diamond in proportion, about its middle."),
      fill: bool("Containers: false draws the frame without its tint."),
      outline: oneOf(NODE_OUTLINES, "Containers: the frame's line. Default dashed."),
      color: ref("color", "Accent colour, `#rrggbb`. Absent means the kind's own."),
      fillColor: ref("color", "Background colour, a card's or a frame's, drawn at `opacity`. Absent means the kind's own."),
      opacity: num("Background strength: of `fillColor` (default 1), or on a container without one, of the tint from `color`.", { minimum: 0, maximum: 1 }),
      zoneId: { type: ["string", "null"], description: "The infrastructure zone this node sits on." },
      providers: strings("Provider ids this node exists on. Absent means always visible."),
      tags: strings("Free labels, filterable in the editor."),
      url: str("A deep link: an ADR, a repo, a runbook, a dashboard."),
      links: {
        type: "array",
        maxItems: MAX_NODE_LINKS,
        items: ref("nodeLink"),
        description: "More links: a PR, a CI run, logs, the spec. The card stacks their icons; url counts as the first.",
      },
      gates: {
        type: "array",
        maxItems: MAX_GATES,
        items: ref("gate"),
        description: "What a task or milestone waits on that isn't another task. While any is open the task is blocked.",
      },
      threats: {
        type: "array",
        maxItems: MAX_THREATS,
        items: ref("threat"),
        description: "What can go wrong here, for a threat model. One is open until its status says otherwise, and every picture marks the box with how many are.",
      },
      team: str("The owning team, shown as a tag on the card."),
      assignees: strings("People working on it — drawn on tasks."),
      storyPoints: num("A task's estimate.", { minimum: 0 }),
      done: bool("A task is finished."),
      stage: str(`Where an open task stands: ${TASK_STAGES.join(" or ")}, or one of the task's own states between its first and last. Absent means its first state.`),
      states: { ...strings("The states this task can be in, in order, when they differ from settings.taskStates. The first is where it starts; the last counts as done."), minItems: 2 },
      priority: oneOf(TASK_PRIORITIES, "How urgent a task is, p0 the most."),
      capacity: num("Containers: the story points a sprint or phase can hold.", { minimum: 0 }),
      status: oneOf(NODE_STATUSES, "Lifecycle stage. Default active."),
      date: ref("date", "When this lands, for the timeline. A task's due date."),
      startDate: ref("date", "Tasks: when work starts. With `date`, a bar on a roadmap."),
      progress: num("Tasks: how far along the work is, in per cent. `done` says it is finished.", { minimum: 0, maximum: 100 }),
      baseline: {
        type: "object",
        properties: { startDate: ref("date", "When it was to start."), date: ref("date", "When it was due.") },
        additionalProperties: false,
        description: "Tasks and milestones: the dates it was agreed at. The editor sets it (View, Set baseline); `settings.baseline` says when.",
      },
      locked: bool("Pinned in place in the editor."),
      plain: bool("Text notes: bare text without a box."),
      collapsed: bool("Containers: folded into a chip. On a topic of a mind map or a fishbone: what is under it folded away."),
      trustBoundary: bool("Containers: a trust boundary. Data that crosses its edge has to say how it is protected."),
      data: ref("data", "The host's own metadata. Never drawn."),
    },
    ["id"],
    "A box on the canvas.",
  );

  const endBadge: JsonSchema = {
    anyOf: [
      { type: "string", pattern: "\\S", description: "The word alone, in the default shape." },
      object({
        text: { type: ["string", "number"], description: `The word: S, CF, ACL. Cut to ${MAX_END_BADGE_TEXT} characters. Absent draws the shape alone.` },
        shape: oneOf(END_BADGE_SHAPES, "Default squircle."),
        fill: oneOf(END_BADGE_FILLS, "outline, or solid in the line's own colour. Default outline."),
      }),
    ],
    description: "A mark where a line meets a box.",
  };

  const edge = object(
    {
      id: str("Unique among edges. Generated when absent.", { minLength: 1 }),
      source: str("The node the line starts from.", { minLength: 1 }),
      target: str("The node it points at. May equal source for a loop.", { minLength: 1 }),
      sourcePart: str("The part inside source the line really comes from, drawn only on the levels inside source. A descendant of source."),
      targetPart: str("The part inside target the line really goes to, drawn only on the levels inside target. A descendant of target."),
      label: str("A short verb phrase on the line."),
      labelT: num("Where the label sits along the line.", { minimum: 0.15, maximum: 0.85 }),
      labelAlign: oneOf(LABEL_ALIGNS, "Keep the label at one end of the line, past what that end draws, instead of at labelT."),
      style: oneOf(EDGE_STYLES, "Line style. Default solid."),
      color: oneOf(EDGE_COLORS, "Line colour. Default slate."),
      providers: strings("Provider ids this connection exists on."),
      tech: str("Technology or protocol, C4 style: `[JSON/HTTPS]`."),
      relation: str("What kind of relationship: composition, reference, hierarchy, polymorphic, or a registry's own."),
      dependency: oneOf(TASK_DEPENDENCIES, "Between two tasks: which end of the second waits on which end of the first. Default finish-start, the second starting once the first is done."),
      lag: { type: "integer", minimum: -MAX_TASK_LAG, maximum: MAX_TASK_LAG, description: "Between two tasks: days that pass between those two ends. Negative overlaps them." },
      threats: { type: "array", maxItems: MAX_THREATS, items: ref("threat"), description: "What can go wrong on the way, as a node's threats say of the node." },
      secondary: { type: "boolean", description: "Real, but shouldn't shape the layout: a return path, a monitoring tap." },
      direction: oneOf(EDGE_DIRECTIONS, "Arrowheads. Default forward."),
      startHead: oneOf(EDGE_HEADS, "The glyph at the source end."),
      endHead: oneOf(EDGE_HEADS, "The glyph at the target end."),
      startBadge: ref("endBadge", "A shape with a word in it at the source end, in place of an arrowhead."),
      endBadge: ref("endBadge", "A shape with a word in it at the target end, in place of the arrowhead."),
      seq: { type: "integer", minimum: 1, description: "Step number for a dynamic diagram." },
      routing: oneOf(EDGE_ROUTINGS, "Routing for this line. Absent follows meta.routing."),
      start: ref("anchor", "Pin the start to a side of the source box."),
      end: ref("anchor", "Pin the end to a side of the target box."),
      startLabel: str("Cardinality or role text at the source end."),
      endLabel: str("Cardinality or role text at the target end."),
      startField: str("The source node's field the line attaches to."),
      endField: str("The target node's field the line attaches to."),
      points: ref("points", "Waypoints in absolute canvas coordinates."),
      date: ref("date", "When this connection lands."),
      data: ref("data", "The host's own metadata. Never drawn."),
    },
    ["source", "target"],
    "A line between two nodes.",
  );

  const zone = object(
    {
      id: str("Unique among zones.", { minLength: 1 }),
      label: str("The zone's title."),
      shape: oneOf(ZONE_SHAPES, "Outline shape. Default rounded."),
      points: {
        type: "array",
        minItems: 3,
        items: { type: "array", prefixItems: [{ type: "number", minimum: 0, maximum: 1 }, { type: "number", minimum: 0, maximum: 1 }], minItems: 2, maxItems: 2 },
        description: "Polygon corners, normalised 0..1 inside the box.",
      },
      x: num("Left edge."),
      y: num("Top edge."),
      w: num("Width.", { exclusiveMinimum: 0 }),
      h: num("Height.", { exclusiveMinimum: 0 }),
      providers: { type: "array", items: { type: "string", examples: providers }, description: "The providers this zone can show." },
      provider: str("The provider shown now; one of `providers`.", { examples: providers }),
      color: ref("color", "Tint colour."),
      outline: oneOf(ZONE_OUTLINES, "Outline. Default solid."),
      fill: bool("False draws the outline only."),
      opacity: num("Tint strength.", { minimum: 0, maximum: 1 }),
      z: { type: "integer", description: "Stacking order among zones." },
      locked: bool("Pinned in place in the editor."),
      date: ref("date", "When this zone lands."),
    },
    ["id"],
    "An infrastructure zone drawn behind the nodes.",
  );

  const field = object(
    {
      id: str("Unique on its node. Made from the name when absent."),
      name: str("The column or value name.", { minLength: 1 }),
      type: str("Its type, as written: `uuid`, `varchar(64)`."),
      key: oneOf(FIELD_KEYS, "pk, fk or pfk."),
      required: bool("Not nullable."),
      unique: bool("Unique."),
      derived: bool("Computed from other fields."),
      description: str("A note about the field."),
      tags: strings("Short tags; `hidden` keeps the row off the card."),
    },
    ["name"],
    "A row on a node.",
  );

  const path = object(
    {
      id: str("Unique among paths.", { minLength: 1 }),
      title: str("What the flow is called."),
      steps: { type: "array", items: { type: "string" }, minItems: 1, description: "Node ids start to end, with an edge id between two nodes only when several edges join them." },
      color: oneOf(EDGE_COLORS, "Glow colour. Absent takes the next in the cycle."),
      description: str("One line about the flow."),
    },
    ["id", "steps"],
    "A named flow the reader can light up.",
  );

  const viewRecord = object(
    {
      nodes: {
        type: "object",
        additionalProperties: object({ x: num("Left."), y: num("Top."), w: num("Width.", { exclusiveMinimum: 0 }), h: num("Height.", { exclusiveMinimum: 0 }) }, ["x", "y", "w", "h"]),
      },
      sides: {
        type: "object",
        additionalProperties: oneOf(LEVEL_SIDES, "The side of the frame it stands on."),
      },
      shown: {
        type: "object",
        additionalProperties: { type: "boolean", description: "Whether an element from elsewhere is on this level: true chosen for it, false hidden from it." },
      },
      edges: {
        type: "object",
        additionalProperties: object({
          labelT: num("Label position.", { minimum: 0.15, maximum: 0.85 }),
          start: ref("anchor"),
          end: ref("anchor"),
          points: ref("points"),
        }),
      },
    },
    [],
    "Layout for one drill-in level, keyed by the focused node's id.",
  );

  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "BetterDiagrams diagram",
    description:
      "An architecture, data-model or task diagram. See DiagramTemplate in @mosphere/better-diagrams for the full meaning of each property.",
    type: "object",
    properties: {
      $schema: str("This schema's location, for editors."),
      version: { const: 1, description: "The document format version." },
      meta: {
        type: "object",
        description: "Document metadata. Unknown keys round-trip untouched.",
        properties: {
          title: str("The diagram's title."),
          routing: oneOf(EDGE_ROUTINGS, "The routing edges inherit. Default curved."),
          versionTag: str("A revision label shown in a corner."),
          versionTagPosition: oneOf(VERSION_TAG_POSITIONS, "Which corner. Default top-left."),
          level: oneOf(C4_LEVELS, "Which C4 level the top canvas shows; each drill-in is the next one down. Absent, the canvas's contents decide."),
          views: { type: "object", additionalProperties: ref("viewRecord"), description: "Per-level layout for drill-in views." },
        },
        additionalProperties: true,
      },
      zones: { type: "array", items: ref("zone") },
      nodes: { type: "array", items: ref("node") },
      edges: { type: "array", items: ref("edge") },
      paths: { type: "array", items: ref("path") },
      analyses: { type: "array", items: ref("analysis"), maxItems: 200 },
      lineage: { type: "array", items: ref("lineageLink") },
      events: {
        type: "array",
        maxItems: MAX_EVENTS,
        items: ref("stateEvent"),
        description: "The run history: each change to an element's state, who made it and when. Written by updates and the editor; oldest first.",
      },
      settings: object(
        {
          groupContents: oneOf(GROUP_CONTENTS, "Whether groups show their contents. Default show."),
          arrange: oneOf(ARRANGE_MODES, "What Tidy optimises for. Default auto, which picks the layout that measures best; directed keeps a flow's lines from crossing and running backward; roadmap lays a plan out by date; context-map puts one box in the middle, what feeds it on its left, its interfaces on its right and the technology it stands on below."),
          layout: object(
            {
              algorithm: oneOf(LAYOUT_ALGORITHMS, "Which family of layout auto uses. Default auto: try those that apply and keep the best."),
              direction: oneOf(LAYOUT_DIRECTIONS, "Which way the picture reads. Default auto."),
              inner: oneOf(LAYOUT_DIRECTIONS, "Which way it reads inside groups and zones. Default auto."),
              shape: oneOf(LAYOUT_SHAPES, "A shape to aim for. Default any: the diagram comes out the shape its structure has."),
              spacing: oneOf(LAYOUT_SPACINGS, "How much room to leave between things. Default normal."),
              ends: oneOf(LAYOUT_ENDS, "Where the lines meeting one side of a box attach: each in its own place, or bundled tight. Default spread."),
              rankGap: num("Room between ranks, overriding spacing.", { minimum: LAYOUT_GAP_RANGE.min, maximum: LAYOUT_GAP_RANGE.max }),
              nodeGap: num("Room between boxes in a rank, overriding spacing.", { minimum: LAYOUT_GAP_RANGE.min, maximum: LAYOUT_GAP_RANGE.max }),
            },
            [],
            "How auto arranges the diagram. Omit to let the graph decide.",
          ),
          directed: object(
            {
              priority: oneOf(DIRECTED_PRIORITIES, "What directed gives up for what: from crossings (never cross, whatever runs backward) to direction (never run backward, whatever crosses). Default mostly-crossings."),
              method: oneOf(DIRECTED_METHODS, "How directed finds its arrangement: layered and anneal search for ranks, stress places boxes by distance with the direction held, reading keeps the order a reader follows (a process, where only a way back runs backward). Default best: every method, and the picture that measures best."),
            },
            [],
            "How the directed arrangement trades crossings against direction. Read only when arrange is directed.",
          ),
          contextMap: object(
            { hub: str("The id of the box in the middle. Absent, the best-connected one.") },
            [],
            "What a context map is a map of. Read only when arrange is context-map.",
          ),
          roadmap: object(
            {
              from: ref("date", "The day at the left edge of the axis."),
              dayWidth: num("Canvas pixels per day.", { minimum: MIN_DAY_WIDTH, maximum: MAX_DAY_WIDTH }),
            },
            ["from", "dayWidth"],
            "A roadmap's time axis. Fitted to the plan's dates when absent.",
          ),
          notation: oneOf(NOTATIONS, "How cardinality is drawn. Default both."),
          htmlLines: oneOf(HTML_LINES, "How the interactive HTML export shows lines: all opens with every line shown, hover shows a box's lines while it is hovered, structure is hover with lines to groups (and between boxes outside every group) always shown. Default all."),
          htmlTimeline: oneOf(HTML_TIMELINES, "Whether the interactive HTML export opens with its timeline bar: hide opens without it, everything shown as at the last date. Default show."),
          htmlTimelineDate: oneOf(HTML_TIMELINE_DATES, "The date the interactive HTML export's timeline opens on: today (held to the document's dates), or its first or last date. Default today."),
          htmlLater: oneOf(HTML_LATER, "What the interactive HTML export does with what is dated after its timeline's date: ghost draws it faint, hide leaves it out. Default ghost."),
          htmlLegend: oneOf(HTML_LEGENDS, "Whether the interactive HTML export opens with its legend shown. Default show."),
          legend: object(
            {
              symbols: oneOf(LEGEND_SYMBOLS, "show adds a key to the legend: each kind of element drawn, with its shape, colour and icon, and what the lines' styles and colours mean. Default hide."),
              lineStyles: {
                type: "object",
                properties: Object.fromEntries(EDGE_STYLES.map((style) => [style, MEANING])),
                additionalProperties: false,
                description: "What a line style means in this diagram, in a few words. Absent, the usual convention is named: solid synchronous, dashed asynchronous, dotted optional.",
              },
              lineColors: {
                type: "object",
                properties: Object.fromEntries(EDGE_COLORS.map((color) => [color, MEANING])),
                additionalProperties: false,
                description: "What a line colour means in this diagram, in a few words. A colour with no meaning isn't in the key.",
              },
              badges: {
                type: "object",
                propertyNames: { minLength: 1, maxLength: MAX_END_BADGE_TEXT },
                additionalProperties: MEANING,
                description: "What the word in a badge at a line's end stands for, by the word: ACL, Anti-corruption layer.",
              },
            },
            [],
            "The key to the diagram's own notation, and what its lines and badges mean.",
          ),
          nodeLabels: oneOf(NODE_LABEL_MODES, "fit grows each box until its whole name shows, moving what is beside and below it along; truncate keeps the sizes given, and a long name ends in an ellipsis. Default fit."),
          assignees: oneOf(ASSIGNEE_DISPLAYS, "Whether task cards show the names of the people assigned to them. Default show."),
          threats: oneOf(THREAT_DISPLAYS, "Whether pictures, decks and pages say what threatens the boxes and lines: a mark on each, and the list. Default show."),
          lineage: oneOf(LINEAGE_DISPLAYS, "Whether pictures draw the document's lineage: a dashed line from each source column's row to the row made from it. Default hide."),
          shade: object(
            {
              by: { type: "string", minLength: 1, maxLength: 120, description: "Which number: data.incidents for one in the boxes' data, metric:Errors for a metric, or storyPoints." },
              worse: oneOf(["high", "low"], "Which end is the bad one, and so the darkest. Default: told from the number's name; coverage and confidence are worse when low."),
              parts: oneOf(PARTS_TOGETHER, "What a box with no number of its own shows of its parts'. Default: told from the name; shares, ages and scores are averaged, the rest added up."),
            },
            ["by"],
            "Shades the boxes by a number they have, the worse the darker, with a key and the number on each: on the canvas and in every picture.",
          ),
          boundaryView: oneOf(BOUNDARY_VIEWS, "How the inside of a box shows what is round it. map draws each source, API and technology as a box, with words on the lines; focus draws them as an icon and a name close to the frame, giving the room to what is inside; summary lists them on one card a side, joined by one arrow. Default map."),
          inferBoundary: { type: "boolean", description: "Whether the inside of a box starts from the level above: everything joined to the box there stands round it. Default false: a box's level shows what was put on it, and whatever has a line to something inside." },
          capacity: { type: "object", additionalProperties: { type: "number", minimum: 0 }, description: "Story points per person, by name." },
          baseline: {
            type: "object",
            properties: { set: ref("date", "The day it was set."), finish: ref("date", "When the plan was to end.") },
            required: ["set"],
            additionalProperties: false,
            description: "When the plan's dates were last agreed. The dates themselves are each task's `baseline`.",
          },
          taskStates: { ...strings("The states every task can be in, in order. The first is where a task starts; the last counts as done. Absent means notDone, then done."), minItems: 2 },
          styleRules: {
            type: "array",
            items: ref("styleRule"),
            maxItems: MAX_STYLE_RULES,
            description: "How elements look depending on what they hold: each rule a condition and a style. Later rules win, property by property.",
          },
          dataFields: {
            type: "array",
            items: ref("dataField"),
            maxItems: MAX_DATA_FIELDS,
            description: "The custom fields nodes carry in `data`, each offered as an input in the node inspector.",
          },
          heartbeat: object(
            {
              after: str("How long a running element may go without a word before it is stalled: 90s, 15m, 2h. Default 15m.", { pattern: "^\\s*\\d+(\\.\\d+)?\\s*(s|m|h|d)\\s*$" }),
              when: ref("styleCondition", "Which elements are running, so can stall. Default: data.status is running."),
            },
            [],
            "When a running element counts as stalled ($stale): it hasn't reported (data.updatedAt) for as long as `after` allows.",
          ),
        },
        [],
        "How the whole document is shown.",
      ),
    },
    required: ["nodes", "edges"],
    additionalProperties: false,
    $defs: {
      node,
      edge,
      endBadge,
      zone,
      field,
      path,
      viewRecord,
      date: str("A day, YYYY-MM-DD.", { pattern: "^\\d{4}-\\d{2}-\\d{2}$" }),
      color: str("`#rgb`, `#rrggbb`, `#rrggbbaa`, or `#rrggbb/NN` with NN a percent opacity.", {
        pattern: "^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$|^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})/\\d{1,3}$",
      }),
      anchor: object({ side: oneOf(EDGE_ANCHOR_SIDES, "Which side."), t: num("Where along that side.", { minimum: 0, maximum: 1 }), auto: { type: "boolean", description: "Chosen by the auto-placer rather than a person, so the next Tidy may change it." }, through: { type: "boolean", description: "The line runs straight on from this side, behind whatever is in the way, until it is out of the group its box is in, and turns only there. Use it for a line out of a box in a group whose way out other boxes are in." } }, ["side"]),
      points: {
        type: "array",
        items: { type: "array", prefixItems: [{ type: "number" }, { type: "number" }], minItems: 2, maxItems: 2 },
      },
      data: { type: "object", description: "Anything; kept as-is." },
      ruleColor: {
        type: "string",
        description: `A hex colour (#rgb, #rrggbb, #rrggbbaa) or one of: ${Object.keys(STYLE_COLOR_NAMES).join(", ")}.`,
        anyOf: [
          { pattern: "^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$" },
          { enum: Object.keys(STYLE_COLOR_NAMES) },
        ],
      },
      styleValue: { type: ["string", "number", "boolean", "null"] },
      styleCondition: {
        description:
          "A test of one field ({ field, equals | notEquals | in | notIn | exists | gt | gte | lt | lte | contains | startsWith }), or all / any of several, or not one.",
        anyOf: [
          object(
            {
              field: str(
                `What to read: data.<key>, a node or edge field (kind, status, tags, …), on a node parent.<field> or a computed ${COMPUTED_NODE_FIELDS.join(" ")}, on an edge source.<field> or target.<field>.`,
                { minLength: 1 },
              ),
              equals: ref("styleValue"),
              notEquals: ref("styleValue"),
              in: { type: "array", items: ref("styleValue"), maxItems: MAX_CONDITION_VALUES },
              notIn: { type: "array", items: ref("styleValue"), maxItems: MAX_CONDITION_VALUES },
              exists: bool("Has a value (not missing, null, empty text or an empty list)."),
              gt: { type: ["number", "string"], description: "Numbers as numbers, YYYY-MM-DD dates as dates; $today is today." },
              gte: { type: ["number", "string"] },
              lt: { type: ["number", "string"] },
              lte: { type: ["number", "string"] },
              contains: ref("styleValue", "A substring of the text (any case), or one item of a list."),
              startsWith: str("The text begins with this (any case)."),
            },
            ["field"],
          ),
          object({ all: { type: "array", items: ref("styleCondition"), minItems: 1 } }, ["all"]),
          object({ any: { type: "array", items: ref("styleCondition"), minItems: 1 } }, ["any"]),
          object({ not: ref("styleCondition") }, ["not"]),
        ],
      },
      styleRule: object(
        {
          id: str("A slug, unique among the rules. Given one when absent."),
          label: str("The legend's name for what the rule marks. Absent keeps it out of the legend.", { maxLength: 48 }),
          description: str("The legend row's tooltip.", { maxLength: 200 }),
          target: oneOf(STYLE_RULE_TARGETS, "What it styles. Default node."),
          kinds: strings("Node rules: the kinds it applies to. Absent means every kind."),
          when: ref("styleCondition", "Absent matches every element the target and kinds allow."),
          style: {
            type: "object",
            description: "A node rule: accent, fill, fillOpacity, border, borderStyle, borderWidth, ring, text, opacity, strike, icon, badge, badgeColor, pulse. An edge rule: color, style, width, opacity, animated.",
            properties: {
              accent: ref("ruleColor", "The node's colour: icon, eyebrow and wash."),
              fill: ref("ruleColor", "The card's background, as a tint."),
              fillOpacity: num("How strong the fill is. Default 0.18.", { minimum: 0.05, maximum: 1 }),
              border: ref("ruleColor", "The outline's colour."),
              borderStyle: oneOf(STYLE_BORDER_STYLES, "The outline's style."),
              borderWidth: num("The outline's width in px.", { minimum: 1, maximum: 6 }),
              ring: ref("ruleColor", "A halo just outside the card."),
              text: ref("ruleColor", "The title's colour."),
              opacity: num("How far it steps back.", { minimum: 0.15, maximum: 1 }),
              strike: bool("Strike the title through."),
              icon: oneOf(icons, "An icon in place of the node's own."),
              badge: str(
                'A short chip on the card\'s top edge: up to 24 characters, or up to 80 as a template whose "{data.attempts}"-style fields fill in (the filled text is cut to 24).',
                { maxLength: 80 },
              ),
              badgeColor: ref("ruleColor", "The badge's colour. Default: ring, else border."),
              pulse: bool("The ring breathes, on the canvas only."),
              color: ref("ruleColor", "Edge rules: the line's colour."),
              style: oneOf(STYLE_LINE_STYLES, "Edge rules: the line's stroke."),
              width: num("Edge rules: the stroke's width in px.", { minimum: 1, maximum: 6 }),
              animated: bool("Edge rules: the dashes flow along the line, on the canvas only."),
            },
            additionalProperties: false,
          },
        },
        ["style"],
        "One style rule: when its condition holds for an element, the element wears its style.",
      ),
      dataField: object(
        {
          key: str("The key in the node's data bag.", { minLength: 1, maxLength: 64 }),
          label: str("What the inspector calls it. Default: the key, in words."),
          type: oneOf(DATA_FIELD_TYPES, "The input. Default text."),
          options: {
            type: "array",
            maxItems: 32,
            items: { anyOf: [{ type: "string" }, object({ value: str("The stored value."), label: str("What to call it.") }, ["value"])] },
            description: "A select's choices.",
          },
          kinds: strings("Only on these node kinds. Absent means every kind."),
          placeholder: str("Shown in an empty input."),
          setBy: oneOf(["person"], "Only a person in the editor may set it; an agent's update is refused. Implied by approval."),
        },
        ["key"],
        "A custom field the document's nodes carry in data.",
      ),
      nodeLink: object(
        {
          url: str("Where it goes: http(s), mailto, a relative path, or file:<diagram>.", { minLength: 1 }),
          label: str("What the chooser calls it.", { maxLength: 60 }),
          kind: oneOf(LINK_KINDS, "What it is a link to; picks its icon."),
        },
        ["url"],
        "One of a node's links.",
      ),
      gate: object(
        {
          id: str("A slug, unique among the node's gates. Default: from the label."),
          label: str("What has to happen, in a few words.", { minLength: 1, maxLength: MAX_GATE_LABEL }),
          met: { const: true, description: "Ticked: met." },
          until: ref("styleCondition", "Met by itself whenever this holds of the node (its stored fields)."),
          setBy: oneOf(["person"], "Only a person in the editor may tick it."),
        },
        ["label"],
        "Something a task waits on that isn't another task: an approval, access, a decision.",
      ),
      threat: object(
        {
          type: str(`Its kind: ${Object.keys(STRIDE_THREATS).join(", ")}, or a word of your own.`),
          text: str("What could happen, in a sentence.", { maxLength: MAX_THREAT_TEXT }),
          severity: oneOf(THREAT_SEVERITIES, "How bad it would be."),
          status: oneOf(THREAT_STATUSES, "What was decided about it: something was done against it, or it is lived with. Absent means it is open."),
          answer: str("What was done against it, or why it is accepted.", { maxLength: MAX_THREAT_TEXT }),
        },
        ["type"],
        "One threat, on the box or line it was found at.",
      ),
      stateEvent: object(
        {
          at: str("When, as an ISO date-time.", { minLength: 16 }),
          node: str("The node it changed.", { minLength: 1 }),
          by: str("Who: agent:<name> or person:<name>."),
          set: { type: "object", description: "What it set, by path: data.<key>, stage, done, gates.<id>.met, links. Null = removed." },
          was: { type: "object", description: "What each path held before." },
          note: str("A line about why."),
        },
        ["at", "node", "set"],
        "One change to one element's state.",
      ),
      fieldRef: object({ nodeId: str("A node id.", { minLength: 1 }), fieldId: str("A field id on it.", { minLength: 1 }) }, ["nodeId", "fieldId"]),
      lineageLink: object(
        {
          id: str("Unique among links.", { minLength: 1 }),
          from: ref("fieldRef", "The source column."),
          to: ref("fieldRef", "The column made from it."),
          transform: str("How: the expression or step."),
          job: str("What runs it."),
        },
        ["id", "from", "to"],
        "Which column's values are made from which.",
      ),
      analysis: {
        type: "object",
        description: "A saved analysis, written by the editor's Save analysis. Its body depends on `kind`.",
        properties: {
          id: str("Unique among analyses.", { minLength: 1 }),
          title: str("What it asks.", { minLength: 1 }),
          kind: oneOf(ANALYSIS_KINDS, "Which panel opens it."),
          note: str("A note kept with it."),
          created: str("When it was saved."),
        },
        required: ["id", "title", "kind"],
        additionalProperties: true,
      },
    },
  };
}
