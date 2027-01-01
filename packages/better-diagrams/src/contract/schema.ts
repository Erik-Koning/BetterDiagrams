/**
 * schema.ts — the portable contract between an LLM and the editor.
 *
 *   LLM ──(buildSystemPrompt)──▶ DiagramTemplate JSON
 *   DiagramTemplate ──(validateTemplate → toReactFlow)──▶ <ArchitectureStudio />
 *   cursor edits ──(fromReactFlow)──▶ DiagramTemplate JSON ──▶ your database
 *
 * This file has ZERO dependencies on React, React Flow, or the rest of the
 * package — copy it into a backend or an LLM pipeline as-is. The React Flow
 * types at the bottom are structural, and are assignable to @xyflow/react's
 * `Node[]` / `Edge[]` without a cast.
 *
 * It is also the single source of truth for the vocabulary: the node kinds,
 * icon names, edge styles, and the system prompt are all derived from the
 * constants here, so the prompt can never drift from what the validator
 * accepts.
 */

import {
  DEFAULT_POLYGON_POINTS,
  ZONE_OUTLINES,
  ZONE_SHAPES,
  clampBoxIntoZone,
  pointInZone,
  zoneAt,
  type DiagramZone,
  type ZoneOutline,
  type ZonePoint,
  type ZoneShape,
} from "./zones";
import { ALL_CLOUD_KIND_IDS, CLOUD_KIND_ICONS, CLOUD_KIND_SHAPES } from "./cloud";
import { foldedTopics, hasTrees, isBranch, isTopicKind, readTrees, settleTrees, treeLooks, treesOf, type TopicLook } from "./trees";
import { chartSize, isChartKind, readCharts, settleCharts, validateAt, validateAxes, type ChartAt, type ChartAxes } from "./charts";
import { attachedSide, reattach, settleAttached, validateAttached, type AttachedTo } from "./attached";
import { MARKER_ROOM, markersShown, validateMarkers, type NodeMarker } from "./markers";
import { nearestWord } from "./nearest";
import { OWN_FRAME_KINDS, cardKindOf, defaultFrameOutline } from "./open-frames";
import { ALL_METHOD_KIND_IDS, METHOD_CENTRED_KINDS, METHOD_KIND_ICONS, METHOD_KIND_SHAPES, METHOD_KIND_SIZES, METHOD_PROCESS_KINDS, METHOD_QUIET_KINDS, METHOD_FRAME_ICONS, METHOD_SITS_ON, METHOD_STEP_KINDS, mainMethod, methodOfRelation } from "./methods";
import { CAPTION_GAP, CAPTION_SIDE_GAP, captionSize, isGlyphShape, shapeInsets, type NodeShape, type ShapeInsets } from "./shapes";
import { normalizeDate, type DiagramDate } from "./timeline";
import { parseLlmJson } from "./json-repair";
import { approxTextWidth, wrappedLineCount } from "./text";
import type { NodeBrief } from "./brief";
import { fitNodeLabels, fittedBox, type FitContext } from "./fit-labels";
import { validateGates, type NodeGate } from "./gates";
import { validateThreats, type Threat, type ThreatDisplay } from "./threats";
import { validateEvents, type StateEvent } from "./events";
import { parseDuration, readCondition, type StyleCondition } from "./conditions";
import {
  ASSIGNEE_STRIP_HEIGHT,
  MILESTONE_KIND,
  TASK_DEPENDENCIES,
  TASK_KIND,
  dependencyOf,
  hasAssigneeStrip,
  isWorkItem,
  normalizeLag,
  normalizeProgress,
  type PlanBaseline,
  type TaskDependency,
  type WorkBaseline,
} from "./tasks";
import { normalizeTaskStates, sameTaskStates } from "./task-states";
import {
  COMPUTED_NODE_FIELDS,
  DATA_FIELD_TYPES,
  STYLE_BORDER_STYLES,
  STYLE_COLOR_NAMES,
  STYLE_LINE_STYLES,
  validateDataFields,
  validateStyleRules,
  type DocumentDataField,
  type StyleRule,
} from "./style-rules";
import { validatePaths, type DiagramPath, type PathGlow } from "./paths";
import { validateAnalyses, type SavedAnalysis } from "./analyses";
import { validateLineage, type LineageLink } from "./lineage-links";
import type { LineageDisplay } from "./lineage-lines";
import {
  bundleSideEnds,
  endGlyphSpan,
  endSides,
  uncrossSideSlots,
  type Box,
  type BundleEnd,
  type EndSlots,
  type EdgePathSpec,
  type SideSlotEdge,
} from "./geometry";
import { comesOutAt, framesRound, laneSlots, wayOut, type LaneEnd, type LaneNeighbour, type SurroundingFrame } from "./through";
import {
  END_BADGE_SHAPES,
  LABEL_ALIGNS,
  MAX_END_BADGE_TEXT,
  endRoom,
  lineEndMarks,
  validateEndBadge,
  type EndBadge,
  type EndMarks,
  type LabelAlign,
} from "./line-ends";
import { RELATION_KIND_ORDER, heldSideTo, knownRelation, relationDressing, wholeHeads } from "./relations";
export type { EndSlots } from "./geometry";

// ─── Vocabulary ──────────────────────────────────────────────────────────────

export const NODE_KINDS = [
  "service",
  "database",
  "queue",
  "gateway",
  "client",
  "external",
  "actor", // someone who uses the system — UML's actor, C4's Person; an icon with the name beside it
  "icon", // anything else that is not a box of software — a device, a building — as its icon alone
  "system", // a whole software system as one box — what a context diagram is made of
  "table", // data-model entity — its columns live in `fields`
  "enum", // enumeration / picklist — its allowed values live in `fields`
  "group", // container / boundary — other nodes nest inside via parentId
  "text", // free-floating annotation; the text lives in `label`
  "point", // bare arrow endpoint — a dot an edge can end on in empty space
  "decision", // flow-chart branch — renders as a diamond
  "terminator", // flow-chart start/end — renders as a stadium
  "io", // flow-chart input/output — renders as a parallelogram
  "task", // a unit of work — summary, story points, assignees, a done check
  "milestone", // a checkpoint in a plan — reached when everything feeding it is done
  "metric", // one measured value — cost, tokens, coverage — on a step's drill-in level, not its card
  // Language models, by weight class. Three kinds rather than one with a
  // size field: what a reader needs at a glance is whether this box is a
  // 1B router or a frontier model, and a kind is what the eye reads.
  "lm-small", // on-device / a few B params
  "lm-medium", // self-hosted mid-size
  "llm", // frontier, typically hosted
  // A process, as a flow chart, a process model or a state machine draws one.
  "process", // a step — a plain box
  "subprocess", // a step that is a process of its own — a box with doubled sides
  "document", // a document or report a step reads or makes — a box with a wavy foot
  "state", // a state something can be in — a rounded box
  "start", // where a flow or a lifecycle begins — a ring, its name under it
  "end", // where it ends — a heavy ring round a dot
  "event", // something that happens on the way (a timer, a message) — two rings round an icon
  "exclusive", // gateway: exactly one path is taken — a diamond with a cross
  "parallel", // gateway: every path is taken, or all are waited for — a diamond with a plus
  "inclusive", // gateway: one or more paths are taken — a diamond with a ring
  "lane", // swimlane — a container for everything one role or system does
  "chart", // a frame whose boxes stand where their values say: a quadrant, a Wardley map, a journey map
] as const;
export type NodeKind = (typeof NODE_KINDS)[number] | (string & {});

/**
 * The C4 model's levels, outermost first: a system among its users and
 * neighbours, the applications and data stores inside it, the parts of one
 * of those, and the code of one part. A document says which its TOP canvas
 * shows in `meta.level`; each drill is the next one down. See `c4.ts`.
 */
export const C4_LEVELS = ["context", "container", "component", "code"] as const;
export type C4Level = (typeof C4_LEVELS)[number];

/**
 * A level as a person writes it, read as the C4 word: "C2", "containers",
 * "Container", 2 and "level 2" are all `"container"` — what the pill says,
 * "C2 · Containers", typed back. `undefined` for what names no level.
 */
export function c4LevelFrom(value: unknown): C4Level | undefined {
  const text = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim().toLowerCase() : "";
  const word = text.replace(/^(?:c4\s+(?=\S))?(?:level\s*)?/, "").replace(/^c(?=[1-4]$)/, "").replace(/^system\s+/, "");
  const byNumber: Record<string, C4Level> = { "1": "context", "2": "container", "3": "component", "4": "code" };
  if (byNumber[word]) return byNumber[word];
  const singular = word.endsWith("s") && word !== "contexts" ? word.slice(0, -1) : word === "contexts" ? "context" : word;
  return (C4_LEVELS as readonly string[]).includes(singular) ? (singular as C4Level) : undefined;
}

/** Kinds with container semantics, drawn round their children, which reference them via `parentId`: a group, a lane, a chart, and an element drawn open. */
export const CONTAINER_KINDS: readonly string[] = /* @__PURE__ */ (() => ["group", "lane", "chart", ...OWN_FRAME_KINDS])();
/**
 * Kinds that are swimlanes: containers laid side by side, each as long as the
 * process, with the name along one end. What is in a lane is done by whoever
 * the lane is named for. See `lanes.ts`.
 */
export const LANE_KINDS: readonly string[] = ["lane"];
/** Kinds rendered as bare text rather than a box. */
export const ANNOTATION_KINDS: readonly string[] = ["text"];
/**
 * Kinds that render as a bare dot: the free end of a dangling arrow. An edge
 * to a point IS the feature — the arrow exists, the thing it points at
 * doesn't yet. Modelled as a node rather than a nullable edge endpoint so
 * every mechanism that already understands nodes (dragging, undo, clipboard,
 * exports, diff, re-attachment) works on the loose end unchanged.
 */
export const POINT_KINDS: readonly string[] = ["point"];
/**
 * The silhouette each built-in kind draws as, where it is not a card. A
 * wrapped card is measured inside its shape (`wrappedNodeHeight`) and
 * validation runs without a registry, so the shapes it assumes are listed
 * here; a registry's own arrive as `ValidateOptions.kindShapes`.
 */
export const KIND_SHAPES: Readonly<Record<string, NodeShape>> = /* @__PURE__ */ (() => ({
  actor: "icon",
  icon: "icon",
  database: "cylinder",
  queue: "pipe",
  decision: "diamond",
  terminator: "pipe",
  io: "parallelogram",
  milestone: "diamond",
  subprocess: "subroutine",
  document: "document",
  state: "rounded",
  "state-frame": "rounded",
  start: "circle",
  end: "circle-bold",
  event: "circle-double",
  exclusive: "diamond-cross",
  parallel: "diamond-plus",
  inclusive: "diamond-ring",
  ...CLOUD_KIND_SHAPES,
  ...METHOD_KIND_SHAPES,
}))();

/**
 * The kinds a process is drawn with — a flow chart's, a process model's and a
 * state machine's. They are steps in a procedure, not systems anyone owns or
 * deploys: the ownership rules pass them by, and a document made of them is
 * arranged as a flow that reads one way (see `isProcessDocument`).
 */
export const PROCESS_KINDS: readonly string[] = /* @__PURE__ */ (() => [
  "decision",
  "terminator",
  "io",
  "process",
  "subprocess",
  "document",
  "state",
  "start",
  "end",
  "event",
  "exclusive",
  "parallel",
  "inclusive",
  ...METHOD_PROCESS_KINDS,
])();

/**
 * Which way a document reads if it is a process, and undefined if it is not
 * one: most of what it holds is drawn with a process's kinds. A flow chart
 * reads down the page; a process model, with its events and gateways, reads
 * across it, and so does a state machine that marks where it starts; any
 * other set of states takes the shape its transitions give it ("auto"). A
 * document drawn with a pack (methods.ts) reads the way that method does.
 */
export function processReads(template: { nodes: ReadonlyArray<{ kind: string }> }): LayoutDirection | undefined {
  const method = mainMethod(template)?.reads;
  if (method) return method;
  const drawn = template.nodes.filter((n) => !CONTAINER_KINDS.includes(n.kind) && n.kind !== "text" && n.kind !== "point");
  const steps = drawn.filter((n) => PROCESS_KINDS.includes(n.kind));
  if (steps.length < 2 || steps.length * 2 < drawn.length) return undefined;
  if (steps.some((n) => isGlyphKind(n.kind))) return "right";
  return steps.some((n) => n.kind === "state") ? "auto" : "down";
}

/**
 * Whether a node of this kind is a glyph: a small mark with its name under
 * it (see `isGlyphShape`). By kind, for the same reason `KIND_SHAPES` is.
 */
export function isGlyphKind(kind: string, kindShapes: Readonly<Record<string, NodeShape>> = KIND_SHAPES): boolean {
  return isGlyphShape(kindShapes[kind]);
}

/** The steps that take marks along their foot and events on their edge: work, not a paper or a state. */
export const TAKES_MARKS: readonly string[] = /* @__PURE__ */ (() => ["process", "subprocess", ...METHOD_STEP_KINDS])();

/** Whether a mark of one kind can be put on the edge of a box of another, as an event goes on a task. */
export function canSitOn(mark: string, box: string): boolean {
  const on = mark === "event" ? "step" : METHOD_SITS_ON[mark];
  if (!on || isGlyphKind(box) || box === "text" || box === "point" || box === "lane") return false;
  return on === "box" || TAKES_MARKS.includes(cardKindOf(box) ?? box);
}

/**
 * The room a node's name takes outside its box: nothing, except for a glyph,
 * whose name stands beside the mark (under it, unless `captionSide` says
 * otherwise). Its width, and its height with the gap from the mark. Where
 * that puts it past each side of the box is `captionReach`.
 */
export function captionRoom(node: { kind: string; label: string }): { w: number; h: number } {
  return isGlyphKind(node.kind) ? captionSize(node.label) : { w: 0, h: 0 };
}

/** How far a glyph's name runs past each side of its box. */
export interface CaptionReach {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * Room kept clear round a box for the length of one arrangement, for what goes
 * along with it (carried.ts). A symbol, so that copying a node keeps it and
 * writing one out does not. Never in a document.
 */
export const CARRIED = /* @__PURE__ */ Symbol("carried");
export const carriedBy = (node: object): CaptionReach | undefined => (node as { [CARRIED]?: CaptionReach })[CARRIED];

const NO_REACH: CaptionReach = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 });

/**
 * How far a glyph's name runs past each side of its box, on the side it stands
 * (`captionSide`): under the mark and over it, it runs past both sides when
 * it is wider (an actor is 48 wide and "Clinic reception staff" is not);
 * beside it, past that one side by all of its width. Whatever spaces boxes
 * keeps this clear too, or two names in a row run into each other. A name
 * whose side isn't stated is spaced as if under the mark, where it goes
 * unless a line takes that side. Nothing for a box, or a glyph with no name.
 */
export function captionReach(node: { kind: string; label: string; w: number; h: number; captionSide?: CaptionSide }): CaptionReach {
  const carried = carriedBy(node);
  if (carried) return carried;
  const room = captionRoom(node);
  if (!room.w) return NO_REACH;
  const side = node.captionSide ?? "bottom";
  if (side === "left" || side === "right") {
    // Centred on the mark: past its top and foot only when the name is taller.
    const spill = Math.max(0, Math.ceil((room.h - CAPTION_GAP - node.h) / 2));
    const across = Math.ceil(room.w) + CAPTION_SIDE_GAP;
    return { top: spill, bottom: spill, left: side === "left" ? across : 0, right: side === "right" ? across : 0 };
  }
  const beside = Math.max(0, Math.ceil((room.w - node.w) / 2));
  return { top: side === "top" ? room.h : 0, right: beside, bottom: side === "bottom" ? room.h : 0, left: beside };
}

/**
 * How far a name moves from its usual place on `side` to clear the box its
 * mark sits on: half the mark is in that box, and a name centred beside or
 * over it would be on the box's edge.
 */
export function captionShift(node: { label: string; w: number; h: number; attached?: AttachedTo }, side: CaptionSide): { dx: number; dy: number } {
  if (!node.attached) return { dx: 0, dy: 0 };
  const on = attachedSide(node.attached);
  const size = captionSize(node.label);
  const across = on === "top" || on === "bottom";
  if (across === (side === "top" || side === "bottom")) return { dx: 0, dy: 0 };
  const out = across ? (size.h - CAPTION_GAP) / 2 + 3 : size.w / 2 + 5;
  const sign = on === "bottom" || on === "right" ? 1 : -1;
  return across ? { dx: 0, dy: sign * out } : { dx: sign * out, dy: 0 };
}

/**
 * How far a node's drawing hangs below its box: a task's assignee tabs, a
 * glyph's name when it stands under the mark. Everything that spaces boxes
 * spaces them by box and hang together, or the box underneath sits on what
 * hangs.
 */
export function hangBelow(node: {
  kind: string;
  label: string;
  assignees?: readonly string[];
  captionSide?: CaptionSide;
  h?: number;
}): number {
  if (hasAssigneeStrip(node)) return Math.max(ASSIGNEE_STRIP_HEIGHT, carriedBy(node)?.bottom ?? 0);
  return captionReach({ ...node, w: 0, h: node.h ?? 0 }).bottom;
}

/** How far an open gate's speech bubble ("Needs: …") rises above its box: 16px clear of it, and its own height. */
export const GATE_BUBBLE_ROOM = 40;

/** Whether a node has a gate still open, and so its "Needs: …" bubble over it. A gate met by its condition alone still counts: the room is kept for when it opens again. */
export function hasOpenGate(node: { gates?: ReadonlyArray<{ met?: true }> }): boolean {
  return !!node.gates?.some((g) => g.met !== true);
}

/**
 * How far a node's drawing rises above its box: an open gate's bubble, and a
 * glyph's name stood over the mark. Spaced with the box as what hangs below
 * is, so a box above never sits on either.
 */
export function hangAbove(node: {
  gates?: ReadonlyArray<{ met?: true }>;
  kind?: string;
  label?: string;
  captionSide?: CaptionSide;
  h?: number;
}): number {
  const bubble = hasOpenGate(node) ? GATE_BUBBLE_ROOM : 0;
  const carried = carriedBy(node);
  if (carried) return Math.max(bubble, carried.top);
  if (node.kind === undefined || node.label === undefined) return bubble;
  return bubble + captionReach({ kind: node.kind, label: node.label, captionSide: node.captionSide, w: 0, h: node.h ?? 0 }).top;
}

export const ICON_NAMES = [
  "none",
  "user",
  "users",
  "database",
  "server",
  "layers",
  "globe",
  "cloud",
  "window",
  "mobile",
  "lock",
  "gear",
  "bolt",
  "doc",
  "code",
  "mail",
  "box",
  "shield",
  "sparkle",
  // Second wave — see BUILTIN_ICON_PATHS for what each one is FOR. Appended,
  // never interleaved: this order is the order of the inspector's picker, and
  // a reader who knows where `gear` sits should still find it there.
  "key",
  "chart",
  "search",
  "filter",
  "folder",
  "sync",
  "cpu",
  "terminal",
  "balance",
  "share",
  "grid",
  "branch",
  "clock",
  "calendar",
  "bell",
  "card",
  "cart",
  "activity",
  "eye",
  "warning",
  "check",
  "link",
  "image",
  "video",
  "pin",
  "robot",
  "flask",
  // Third wave: what stands on a diagram without being a box — people,
  // places, devices, things that move, the network, everyday things. What a
  // "actor" or an "icon" node wears, drawn alone at the node's size.
  "actor",
  "admin",
  "headset",
  "developer",
  "guest",
  "badge",
  "building",
  "bank",
  "factory",
  "store",
  "hospital",
  "school",
  "home",
  "warehouse",
  "laptop",
  "desktop",
  "tablet",
  "watch",
  "printer",
  "camera",
  "microphone",
  "router",
  "sensor",
  "disk",
  "truck",
  "car",
  "plane",
  "ship",
  "wifi",
  "antenna",
  "satellite",
  "firewall",
  "plug",
  "chat",
  "phone",
  "coin",
  "wrench",
  "bug",
  "lightbulb",
  "tag",
  "flag",
  "star",
  "receipt",
  "briefcase",
  "brain",
  "braces",
  "function",
  "webhook",
  "puzzle",
  "workflow",
  // Fourth wave: what an event is and who does a task, as a process model
  // marks them.
  "error",
  "signal",
  "escalation",
  "compensation",
  "condition",
  "cancel",
  "arrow-right",
  "multiple",
  "hand",
  "send",
  "rules",
] as const;
export type IconName = (typeof ICON_NAMES)[number] | (string & {});

export const EDGE_STYLES = ["solid", "dashed", "dotted"] as const;
export type EdgeStyle = (typeof EDGE_STYLES)[number];

export const EDGE_COLORS = ["slate", "sky", "emerald", "amber", "rose", "violet"] as const;
export type EdgeColor = (typeof EDGE_COLORS)[number];

/** Infra providers a zone can be switched between. Extensible via the registry. */
export const PROVIDER_IDS = ["azure", "aws", "gcp", "onprem", "k8s", "saas"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number] | (string & {});

/**
 * What a zone with no stated provider falls back to. Deliberately NOT a
 * cloud: an unstated provider that resolved to one would tint the zone with
 * that cloud's brand AND make the document "reference" a cloud nobody named —
 * enough to pull that whole component pack into every schema copied from the
 * document. A neutral fallback keeps silence silent.
 */
const NEUTRAL_PROVIDER_ID = "onprem";

/** Arrowhead placement. `forward` (default) points at the target only. */
export const EDGE_DIRECTIONS = ["forward", "both", "none"] as const;
export type EdgeDirection = (typeof EDGE_DIRECTIONS)[number];

/**
 * End-glyph vocabulary: the classic solid arrow, an open chevron, a hollow
 * diamond (UML aggregation), a filled diamond (UML composition), a hollow
 * triangle (UML generalization), a hollow circle, and a bar/tee. `direction`
 * decides WHICH ends get a glyph by default; `startHead`/`endHead` override
 * WHAT is drawn there — and a startHead set explicitly renders even on a
 * `forward` edge, which is how a diamond-at-source aggregation coexists with
 * its arrow-at-target. A recognisable cardinality still wins its end.
 */
export const EDGE_HEADS = ["arrow", "open", "diamond", "diamond-filled", "triangle", "circle", "circle-filled", "bar", "slash"] as const;
export type EdgeHead = (typeof EDGE_HEADS)[number];

/** How an edge is routed. Unset on an edge means "inherit `meta.routing`". */
export const EDGE_ROUTINGS = ["curved", "orthogonal", "straight"] as const;
export type EdgeRouting = (typeof EDGE_ROUTINGS)[number];

/**
 * The routing a stored value resolves to: a known routing, else the "curved"
 * default. Every consumer of `meta.routing` goes through this — the canvas,
 * the exporters, and new-edge defaults — so adding a routing mode is a change
 * to ONE list, not a hunt for hand-written `=== "orthogonal"` checks.
 */
export function resolveRouting(routing: unknown): EdgeRouting {
  return (EDGE_ROUTINGS as readonly string[]).includes(routing as string)
    ? (routing as EdgeRouting)
    : "curved";
}

/** Sides of a node box an edge endpoint can be pinned to. */
export const EDGE_ANCHOR_SIDES = ["top", "right", "bottom", "left"] as const;
export type EdgeAnchorSide = (typeof EDGE_ANCHOR_SIDES)[number];

/**
 * A pinned attachment point on a node box: `side` picks the face, `t` slides
 * along it (0 → the top/left corner, 1 → the other one). An edge without an
 * anchor floats — it attaches to whichever side faces the other end, exactly
 * as every edge did before anchors existed.
 */
export interface EdgeAnchor {
  side: EdgeAnchorSide;
  /** Fraction along the side, 0–1. 0.5 (the centre) is the default and never stored. */
  t?: number;
  /**
   * The auto-placer chose this side, to keep a line entering its box the way
   * the flow runs. A person's pin is intent and survives a Tidy; this one is
   * the last layout's opinion, and the next Tidy forms its own.
   */
  auto?: boolean;
  /**
   * From here the line runs straight on, behind whatever is in the way, until
   * it is out of the group its box is in, and only there turns toward its other
   * end. The way out is `side`: down for `bottom`. It says nothing where there
   * is no group to leave: the box is in none, or in the other end's too.
   */
  through?: boolean;
}

/** Key role of a field: primary key, foreign key, or both. */
export const FIELD_KEYS = ["pk", "fk", "pfk"] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];

/**
 * One row inside a node's body — a table column, a class property, a struct
 * member. This is what makes a data model expressible in the same document as
 * an architecture diagram: a table is a node whose substance is its rows.
 *
 * Fields are CONTENT, not presentation. `splitTemplate` leaves them in the
 * content half, so an elements-only AI edit owns them and a layout file never
 * mentions them — the same division that keeps node x/y out of the model's
 * reach.
 */
export interface NodeField {
  /** Unique within its node. An edge's `startField`/`endField` names this. */
  id: string;
  /** Column / attribute name. */
  name: string;
  /** Data type or signature ("uuid", "varchar(255)"). Omitted when unset. */
  type?: string;
  /** Key role — renders as a leading PK/FK badge. Omit for a plain attribute. */
  key?: FieldKey;
  /** Required / NOT NULL — renders as a trailing marker. */
  required?: boolean;
  /** Unique across rows (UML `{unique}`, ER's UK) — renders as a trailing badge. */
  unique?: boolean;
  /** Computed rather than stored — a formula field, a UML derived attribute. Renders with UML's leading slash. */
  derived?: boolean;
  /** What the field means — documentation, not drawn on the row; the grid, the dictionary and checks read it. */
  description?: string;
  /**
   * Free labels on the row, the node's `tags` one level down — filterable
   * in the editor, a small badge each on the canvas and in image exports.
   * Two are known to every renderer: {@link FIELD_TAG_RO} (not writeable)
   * wears an `RO` badge, {@link FIELD_TAG_HIDDEN} (not readable by the
   * reading principal) dims the row instead of badging it.
   */
  tags?: string[];
}

/** Row tag: the field cannot be written — the folder importer sets it from `updateable: false`. */
export const FIELD_TAG_RO = "ro";
/** Row tag: the field is not readable by the reading principal — from `visible: false`. */
export const FIELD_TAG_HIDDEN = "hidden";
/** At most this many tags survive validation on one row. */
export const MAX_FIELD_TAGS = 8;

/**
 * The badge a row tag draws, or null for a tag that marks the row some
 * other way (`hidden` dims it). Uppercase like the key and unique badges,
 * so `ro` reads as RO beside PK and UQ.
 */
export function fieldTagBadge(tag: string): string | null {
  return tag === FIELD_TAG_HIDDEN ? null : tag.toUpperCase();
}

/**
 * Field-list metrics, in node-local pixels. Three things must agree on where
 * row N sits: the canvas renderer (through matching values in styles.css), the
 * export emitter, and the row-anchor maths below that lands a foreign-key line
 * on its column. They agree because all three derive from these constants —
 * change one here and the line, the screen, and the PNG move together.
 */
export const FIELD_ROW_H = 19;
/** Kind caption + title + the list's own top rule, above the first row. */
const FIELD_HEAD_H = 40;
/**
 * The band a description takes when the node has one. A node with rows shows
 * its description on ONE line (both renderers ellipsise it) — a second line
 * would shift every row below it and put the anchors off their columns.
 */
const FIELD_DESC_H = 14;
/** Breathing room under the last row. */
const FIELD_LIST_PAD = 8;

/** Distance from a node's top edge to the top of its first field row. */
export function fieldListTop(hasDescription: boolean): number {
  return FIELD_HEAD_H + (hasDescription ? FIELD_DESC_H : 0);
}

/** The height a node needs to show `count` rows without clipping any. */
export function fieldsBoxHeight(count: number, hasDescription = false): number {
  return fieldListTop(hasDescription) + count * FIELD_ROW_H + FIELD_LIST_PAD;
}

/**
 * Width left for text once the box's padding and the icon chip are taken.
 *
 * The CSS (12px padding each side, a 10px gap, a 28px chip) and the exporter
 * (`textX` + a 10px right margin) arrive at 62 and 60 respectively for a node
 * with an icon. Measuring with the SMALLER of the two is deliberate: it can
 * only ever over-estimate the number of lines, and a box one line too tall is
 * invisible where a box one line too short clips the label.
 */
export function nodeTextWidth(w: number, hasIcon: boolean): number {
  return Math.max(24, w - (hasIcon ? 62 : 24));
}

/** `.as-node__title` line-height, which the exporter's row pitch also follows. */
const TITLE_LINE_HEIGHT = 1.35;

/**
 * The height a node needs for a WRAPPED title, by the same measurement the
 * renderer and the exporters use (contract/text.ts).
 *
 * Only called when `wrap` is set — an unwrapped title is one ellipsised line
 * and never changes the box.
 */
export function wrappedTitleHeight(
  label: string,
  fontSize: number,
  w: number,
  hasIcon: boolean,
): number {
  const lines = wrappedLineCount(label, fontSize, "sans", nodeTextWidth(w, hasIcon), true);
  return Math.round(lines * fontSize * TITLE_LINE_HEIGHT) + WRAP_BOX_PADDING;
}

/** `.as-node__desc`: 11px type. */
export const DESC_FONT_SIZE = 11;
/** Its 1.25 line pitch, rounded up the way the exporter draws it. */
export const DESC_LINE_H = Math.round(DESC_FONT_SIZE * 1.25);
/** `.as-node--task .as-node__body`'s right padding: the title keeps clear of the corner check. */
const TASK_CHECK_ROOM = 14;
/** A date chip under the text: its 15px line, its border and the 3px above it (`.as-date`). */
const DATE_CHIP_H = 20;

/**
 * Width a wrapped card's description runs at: the card's full inner width,
 * under the icon as well as the title. The card's 12px padding each side
 * and its border.
 */
export function wrappedDescWidth(w: number): number {
  return Math.max(24, w - 26);
}

/**
 * What stands between a record's name and its rows: its description, on one
 * line. A requirement's text is the requirement, so it isn't put there and cut:
 * it stands whole under the rows, as SysML writes `id` and then `text`.
 */
export const descriptionOverRows = (node: { kind?: string | undefined; description?: string | undefined }): string | undefined =>
  node.kind === "sysml-requirement" ? undefined : node.description || undefined;

/** The height a requirement with rows needs: its rows, and all of its text under them. */
export function requirementHeight(rows: number, description: string, w: number, hasIcon: boolean): number {
  return fieldsBoxHeight(rows) + wrappedLineCount(description, DESC_FONT_SIZE, "sans", nodeTextWidth(w, hasIcon), true) * DESC_LINE_H + FIELD_LIST_PAD;
}

/** What a wrapped card's height is measured from. */
interface WrappedText {
  label: string;
  description?: string;
  fontSize?: number;
  kind?: string;
  date?: string;
  markers?: readonly NodeMarker[];
}

/** The strip at a box's foot that its marks take (`markersShown`): text keeps clear of it. */
export const markerRoom = (node: { kind?: string; markers?: readonly NodeMarker[] }): number => (markersShown(node).length ? MARKER_ROOM : 0);

/**
 * The height a WRAPPED card needs to show all of its text, by the same
 * measurement the renderer and the exporters use (contract/text.ts).
 *
 * A wrapped card reads like a document: the title wraps in the column beside
 * the icon, and the description runs the card's full width beneath them
 * (`wrappedDescWidth`). WRAP_BOX_PADDING already holds one line of
 * description; each further line adds a line, and a date adds its chip. A
 * task's title keeps clear of its corner check.
 *
 * A shape other than a card holds the same text inside the room its outline
 * leaves (`wrappedTextBox`): the column narrows by the side insets and the
 * box grows by the top and bottom ones, and a diamond sets its text in the
 * middle, in the column that suits it best (`wrappedTextBox`).
 *
 * Only for cards: a record holds its description to one line and is sized by
 * its rows (`fieldsBoxHeight`). With no description, no date and no task
 * check this is exactly `wrappedTitleHeight`, so those documents keep their
 * stored heights.
 */
export function wrappedNodeHeight(
  node: { label: string; description?: string; fontSize?: number; kind?: string; date?: string; markers?: readonly NodeMarker[] },
  w: number,
  hasIcon: boolean,
  shape: NodeShape = "card",
): number {
  if (shape === "diamond") return diamondLayout(node, w, Infinity, hasIcon).minHeight;
  let h = cardTextHeight(node, w, hasIcon);
  // A pipe's rounded ends deepen as it grows and take more of the column, so
  // its room is settled by growing until it holds. Every other shape's
  // insets barely move with its height, and settle on the first pass.
  for (let pass = 0; pass < 8; pass++) {
    const room = shapeInsets(shape, w - SILHOUETTE_INSET, h - SILHOUETTE_INSET);
    const need = Math.ceil(cardTextHeight(node, w - 2 * room.inline, hasIcon) + room.top + room.bottom);
    if (need <= h) break;
    h = need;
  }
  return h;
}

function cardTextHeight(node: WrappedText, w: number, hasIcon: boolean): number {
  const fontSize = node.fontSize ?? DEFAULT_FONT_SIZE;
  const titleW = nodeTextWidth(w, hasIcon) - (node.kind === TASK_KIND ? TASK_CHECK_ROOM : 0);
  const titleLines = wrappedLineCount(node.label, fontSize, "sans", Math.max(24, titleW), true);
  const descLines = node.description
    ? wrappedLineCount(node.description, DESC_FONT_SIZE, "sans", wrappedDescWidth(w), true)
    : 0;
  return (
    Math.round(titleLines * fontSize * TITLE_LINE_HEIGHT) +
    WRAP_BOX_PADDING -
    (METHOD_QUIET_KINDS.includes(node.kind ?? "") ? KIND_LINE_H + (node.description ? 0 : DESC_LINE_H) : 0) +
    Math.max(0, descLines - 1) * DESC_LINE_H +
    (node.date ? DATE_CHIP_H : 0) +
    markerRoom(node)
  );
}

/** A box's size, and how far its corner moves when the size changes. */
export interface WrappedBoxSize {
  w: number;
  h: number;
  /** Added to `x`: a diamond grows about its middle. */
  dx: number;
  /** Added to `y`. */
  dy: number;
}

/** How far a wrapped diamond may be scaled, either way, looking for its fit. */
const DIAMOND_MAX_SCALE = 8;

/**
 * The box a WRAPPED card needs for all of its text, from the box it has.
 *
 * A card, and every shape but one, keeps its width and takes the height its
 * text needs (`wrappedNodeHeight`), growing downward. A diamond scales
 * instead, about its middle, keeping its proportions: taller alone, its text
 * keeps a column no wider than before and the diamond towers; scaled, it
 * needs a fraction of the height, keeps its shape, and the lines into its
 * points stay where they were.
 *
 * `grow` only ever enlarges the box — what validation does to a document.
 * `fit` follows the text both ways, as an edit does: a wrapped card shrinks
 * back when its description is cleared, never below `NODE_MIN_SIZE`.
 */
export function wrappedBoxSize(
  node: WrappedText,
  box: { w: number; h: number },
  hasIcon: boolean,
  shape: NodeShape,
  mode: "grow" | "fit" = "grow",
): WrappedBoxSize {
  if (shape !== "diamond") {
    const need = wrappedNodeHeight(node, box.w, hasIcon, shape);
    return { w: box.w, h: mode === "grow" ? Math.max(box.h, need) : Math.max(NODE_MIN_SIZE.shape.h, need), dx: 0, dy: 0 };
  }
  const fits = (s: number) => wrappedNodeHeight(node, box.w * s, hasIcon, "diamond") <= box.h * s;
  let lo = mode === "grow" ? 1 : Math.max(NODE_MIN_SIZE.shape.w / box.w, NODE_MIN_SIZE.shape.h / box.h);
  let hi = DIAMOND_MAX_SCALE;
  if (fits(lo)) {
    if (mode === "grow") return { w: box.w, h: box.h, dx: 0, dy: 0 };
    hi = lo;
  } else {
    // Twelve halvings of an 8× range: well under a pixel on any real box.
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) hi = mid;
      else lo = mid;
    }
  }
  const w = Math.ceil(box.w * hi);
  // Whole pixels, and settled at them: re-validating the result must find
  // it fits, or every load would grow it again.
  const h = Math.max(Math.ceil(box.h * hi), wrappedNodeHeight(node, w, hasIcon, "diamond"));
  return { w, h, dx: Math.round((box.w - w) / 2), dy: Math.round((box.h - h) / 2) };
}

/** Where a wrapped card's text goes inside its shape (`wrappedTextBox`). */
export interface WrappedTextBox extends ShapeInsets {
  /** The text sits in the middle of the box, whatever its vertical alignment says. */
  centred: boolean;
}

/**
 * Where a WRAPPED card's text goes inside its shape: the insets the canvas
 * pads it by and the exporters place it from, on top of the card's own
 * 6px × 12px padding — the room `wrappedNodeHeight` measured it in.
 *
 * A card and most shapes keep their outline's insets (`shapeInsets`) and
 * read from the top, as a wrapped card does. A diamond narrows to a point on
 * every side, so its text sits in the middle, in a column chosen to fit
 * there: the one the measurement picked, or in a box taller than that, the
 * widest one that still fits — fewer, longer lines, where the diamond is
 * widest.
 */
export function wrappedTextBox(node: WrappedText, w: number, h: number, hasIcon: boolean, shape: NodeShape): WrappedTextBox {
  if (shape !== "diamond") {
    const room = shapeInsets(shape, w - SILHOUETTE_INSET, h - SILHOUETTE_INSET);
    return { ...room, bottom: room.bottom + markerRoom(node), centred: false };
  }
  const { column } = diamondLayout(node, w, h, hasIcon);
  // The tallest block that column leaves room for, centred on the diamond.
  // What the text may take, and what an exporter's line cap reads.
  const air = 2 * DIAMOND_TEXT_AIR;
  const room = Math.max(0, (h - SILHOUETTE_INSET) * (1 - (column.width + air) / (w - SILHOUETTE_INSET)) - air);
  const band = Math.max(0, (h - 2 * CARD_PAD_Y - room) / 2);
  return { top: band, bottom: band, inline: column.inline, centred: true };
}

/** The outline is drawn 0.75px inside the box on every side, so its stroke stays on it. */
const SILHOUETTE_INSET = 1.5;
/** `.as-node`: 6px above and below the content, 12px either side of it. */
const CARD_PAD_Y = 6;
const CARD_PAD_X = 12;
/** `.as-node__kind`: the eyebrow's 10px line at 1.2. */
const EYEBROW_H = 12;
/** `.as-node__iconbox`: the chip a wrapped title sits beside. */
const ICON_CHIP = 28;
/** The chip and the 10px gap after it — what the title gives up to an icon. */
const ICON_COLUMN = ICON_CHIP + 10;
/** Air between a diamond's outline and the text set inside it. */
const DIAMOND_TEXT_AIR = 3;
/** How finely the column is narrowed while a diamond looks for its fit. */
const DIAMOND_COLUMN_STEP = 2;
/**
 * How much taller a diamond may grow to keep every word whole: a quarter.
 * Past that, a narrower column that breaks a long identifier wins — a
 * diamond four times its width is worse than a split word.
 */
const WHOLE_WORDS_ALLOWANCE = 1.25;
/**
 * How much taller a diamond may grow to set its text in fewer lines: a
 * tenth. The shortest diamond often wraps a two-word title onto two lines to
 * save a few pixels; a line fewer reads better than the pixels.
 */
const FEWER_LINES_ALLOWANCE = 1.1;

interface DiamondColumn {
  /** Extra inset each side, beyond the card's padding. */
  inline: number;
  /** The text column: the card's content width less both insets. */
  width: number;
  /** The box height a diamond needs for the text to sit wholly inside it. */
  need: number;
  /** No word is wider than the column, so none has to break. */
  whole: boolean;
  /** Title and description lines together. */
  lines: number;
}

/**
 * The columns a wrapped diamond's text could take, widest first, and what
 * each one costs in height.
 *
 * A centred block `bw` wide and `bh` tall fits inside a `W` × `H` diamond
 * while bw / W + bh / H ≤ 1: the diamond is widest across its middle and
 * narrows to a point on every side. A wider column takes fewer lines but
 * leaves less of the height for them, so every width is tried. Lines are
 * counted with long words broken, as the canvas and the exporters break them
 * here: an overhanging word would cross the outline.
 */
function diamondColumns(node: WrappedText, w: number, hasIcon: boolean): DiamondColumn[] {
  const W = w - SILHOUETTE_INSET;
  const air = 2 * DIAMOND_TEXT_AIR;
  const fontSize = node.fontSize ?? DEFAULT_FONT_SIZE;
  const titleRoom = (hasIcon ? ICON_COLUMN : 0) + (node.kind === TASK_KIND ? TASK_CHECK_ROOM : 0);
  const longest = Math.max(
    longestWordWidth(node.label, fontSize) + titleRoom,
    node.description ? longestWordWidth(node.description, DESC_FONT_SIZE) + 2 : 0,
  );
  // On even widths whatever the box's own width, so a diamond a fraction of a
  // pixel wider weighs the same columns and never fits worse.
  const most = 2 * Math.floor(Math.min(w - 2 * CARD_PAD_X, W - air - 1) / 2);
  const least = Math.min(most, 24 + titleRoom);
  const columns: DiamondColumn[] = [];
  for (let width = most; ; width -= DIAMOND_COLUMN_STEP) {
    const titleLines = wrappedLineCount(node.label, fontSize, "sans", Math.max(24, width - titleRoom), true);
    const descLines = node.description
      ? wrappedLineCount(node.description, DESC_FONT_SIZE, "sans", Math.max(24, width - 2), true)
      : 0;
    const header = EYEBROW_H + Math.round(titleLines * fontSize * TITLE_LINE_HEIGHT);
    const block = Math.max(hasIcon ? ICON_CHIP : 0, header) + descLines * DESC_LINE_H + (node.date ? DATE_CHIP_H : 0);
    const need = (block + air) / (1 - (width + air) / W) + SILHOUETTE_INSET;
    columns.push({
      inline: (w - 2 * CARD_PAD_X - width) / 2,
      width,
      need,
      whole: width >= longest,
      lines: titleLines + descLines,
    });
    if (width - DIAMOND_COLUMN_STEP < least) break;
  }
  return columns;
}

/** The shortest a wrapped diamond can be, and the column its text takes at height `h`. */
function diamondLayout(node: WrappedText, w: number, h: number, hasIcon: boolean): { minHeight: number; column: DiamondColumn } {
  const columns = diamondColumns(node, w, hasIcon);
  const shortest = (from: DiamondColumn[]) => from.reduce((a, b) => (b.need < a.need ? b : a));
  const best = shortest(columns);
  const whole = columns.filter((c) => c.whole);
  const bestWhole = whole.length ? shortest(whole) : null;
  const pool = bestWhole && bestWhole.need <= best.need * WHOLE_WORDS_ALLOWANCE ? whole : columns;
  // Within reach of the shortest diamond, the one that takes fewest lines.
  const least = shortest(pool).need;
  const fit = pool
    .filter((c) => c.need <= least * FEWER_LINES_ALLOWANCE)
    .reduce((a, b) => (b.lines < a.lines || (b.lines === a.lines && b.need < a.need) ? b : a));
  // In a box taller than it has to be, the widest column that fits: fewer,
  // longer lines, across the middle where the diamond is widest.
  return { minHeight: Math.ceil(fit.need), column: columns.find((c) => c.need <= h) ?? fit };
}

function longestWordWidth(text: string, size: number): number {
  return Math.max(0, ...String(text).split(/\s+/).map((word) => approxTextWidth(word, size, "sans")));
}

/**
 * Lifecycle stage of a node. `active` is the default and is never stored —
 * validation strips it so pre-status documents stay byte-identical.
 */
/**
 * Lifecycle stages, in rough chronological order. Everything except `active`
 * renders visually set apart:
 *
 *   proposed   an idea — dotted outline
 *   planned    committed future work — dashed outline
 *   stubbed    scaffolding exists, the implementation doesn't — heavy
 *              construction dashes over a faint diagonal hatch
 *   dark       built and shipped but not yet switched on ("shipped dark") —
 *              black/white hazard-tape outline
 *   active     the default: never drawn, and kept only where a document
 *              writes it, so a style rule or a host can tell the ones it names
 *   deprecated being sunset — dimmed
 *   retired    gone — heavily dimmed, struck through
 *
 * Every dulled stage brightens to full strength under the cursor, so its
 * label stays readable.
 */
export const NODE_STATUSES = ["proposed", "planned", "stubbed", "dark", "active", "deprecated", "retired"] as const;
export type NodeStatus = (typeof NODE_STATUSES)[number];

/** The status a picture says: every one but `active`, which goes without saying. */
export const saidStatus = (status: NodeStatus | undefined): NodeStatus | undefined => (status === "active" ? undefined : status);

/** Corner the version-tag notice sits in. */
export const VERSION_TAG_POSITIONS = ["top-left", "top-right", "bottom-left", "bottom-right"] as const;
export type VersionTagPosition = (typeof VERSION_TAG_POSITIONS)[number];

/**
 * How groups present what they contain, document-wide. "show" is the default
 * and never stored: each group renders as an open frame with its children
 * inside, or as a chip when its own `collapsed` flag says so. "hide" folds
 * EVERY group that has contents into a chip, whatever its own flag says — a
 * high-level overview of the same document. See `DiagramSettings`.
 */
export const GROUP_CONTENTS = ["show", "hide"] as const;
export type GroupContents = (typeof GROUP_CONTENTS)[number];

/**
 * What Tidy optimises for, document-wide. "auto" is the default and never
 * needs storing: the auto-placer lays the document out every way that suits
 * it and keeps the one that measures best (see `arrange.ts`, and
 * `LayoutPreferences` for what a document can ask of it). "flow" is the
 * layout Tidy used to be, kept for the documents that chose it: a
 * left-to-right layered layout where a node sits one rank past its deepest
 * predecessor and rank-mates are ordered by proximity to what they connect
 * to. It is compact, and it leaves zones where they are.
 * "untangle" spends more effort on the lines: crossings are minimised over
 * repeated sweeps, a line that spans several ranks is given a channel of its
 * own so it never runs through a box in between, and nodes are nudged level
 * with what they connect to so lines run straight. "roadmap" lays a plan
 * out by date instead (see `roadmap.ts`): left to right is time, a task is a
 * bar from its `startDate` to its due `date`, and every edit re-lays it, so
 * the dates stay the only record of when. "directed" is for a flow: lines kept
 * from crossing first and running one way second, each traded against the
 * other at a rate the document sets (see `directed/`, and `DirectedPreferences`).
 * "context-map" is one box and what is round it (see `context-map.ts`): what
 * feeds it on its left, the interfaces it offers on its right, and the
 * technology it stands on below. See `DiagramSettings`.
 */
export const ARRANGE_MODES = ["auto", "flow", "untangle", "directed", "roadmap", "context-map"] as const;
export type ArrangeMode = (typeof ARRANGE_MODES)[number];

/**
 * How "auto" arranges a document (`settings.layout`), every part optional and
 * "let the graph decide" by default. A family of layout: "layered" ranks along a
 * direction, "tree" is a tidy hierarchy, "radial" rings around a hub, "organic"
 * lets a mesh take its own shape, "grid" lines up boxes with nothing joining
 * them. "auto" tries the ones that apply and keeps what measures best.
 */
export const LAYOUT_ALGORITHMS = ["auto", "layered", "tree", "radial", "organic", "grid"] as const;
export type LayoutAlgorithm = (typeof LAYOUT_ALGORITHMS)[number];
/** Which way the picture reads. "auto" measures the options and keeps the better one. */
export const LAYOUT_DIRECTIONS = ["auto", "right", "down", "left", "up"] as const;
export type LayoutDirection = (typeof LAYOUT_DIRECTIONS)[number];
/**
 * A shape to aim for. "any", the default, aims for none: a diagram comes out the
 * shape its structure has. The others exist for a person who has somewhere
 * particular to put it, a slide or a sidebar.
 */
export const LAYOUT_SHAPES = ["any", "wide", "tall", "square"] as const;
export type LayoutShape = (typeof LAYOUT_SHAPES)[number];
/** How much room to leave between things. */
export const LAYOUT_SPACINGS = ["compact", "normal", "airy"] as const;
export type LayoutSpacing = (typeof LAYOUT_SPACINGS)[number];
/**
 * Where the lines meeting one side of a box attach. "spread" gives each its own
 * place, so it can be followed from the start; "bundled" keeps them tight together,
 * as if zip-tied, so a fan reads as one thing that divides.
 */
export const LAYOUT_ENDS = ["spread", "bundled"] as const;
export type LayoutEnds = (typeof LAYOUT_ENDS)[number];

/** The parts of `settings.layout`. */
export interface LayoutPreferences {
  algorithm?: LayoutAlgorithm;
  direction?: LayoutDirection;
  /** Which way the picture reads inside groups and zones, when that differs from outside them. */
  inner?: LayoutDirection;
  shape?: LayoutShape;
  spacing?: LayoutSpacing;
  ends?: LayoutEnds;
  /** Room between ranks, in px, overriding what `spacing` would give. */
  rankGap?: number;
  /** Room between boxes in a rank, in px, overriding what `spacing` would give. */
  nodeGap?: number;
}

/**
 * What "directed" gives up for what, when it can't have both: a line running
 * backward, or two lines crossing. The names are the trade, from "crossings"
 * (a crossing costs nine backward lines) through "balanced" (one for one) to
 * "direction" (a backward line costs nine crossings). "mostly-crossings", three
 * for one, is the default: readers lose more time to a crossing than to a line
 * that runs the other way (Purchase 1997).
 */
export const DIRECTED_PRIORITIES = ["crossings", "mostly-crossings", "balanced", "mostly-direction", "direction"] as const;
export type DirectedPriority = (typeof DIRECTED_PRIORITIES)[number];
/**
 * How "directed" finds its arrangement. "layered" ranks the boxes, letting a
 * line run backward where that is cheaper than the crossings it saves; "anneal"
 * is the same search allowed to get worse on the way to better. "best" runs
 * both and keeps the picture that measures best. "stress" has no ranks: boxes
 * are placed so that near in the graph is near on the page, and every line
 * that runs with the flow is held to it. It is there to be asked for and is
 * never chosen by "best": the boxes end up nearer what they join and share no
 * rows or columns, and readers shown both prefer the ranks. "reading" ranks
 * the boxes in the order a reader follows them, from where the flow starts,
 * and searches no further: only a line that returns to an earlier step runs
 * backward, however many there are. It is how a process is drawn — a flow
 * chart with two ways back to one test keeps the test above both — and what
 * Best fit uses for one. All of them keep the direction: a ring or a mesh
 * with none is Best fit's to draw, not this.
 */
export const DIRECTED_METHODS = ["best", "layered", "anneal", "stress", "reading"] as const;
export type DirectedMethod = (typeof DIRECTED_METHODS)[number];

/** The parts of `settings.directed`. */
export interface DirectedPreferences {
  priority?: DirectedPriority;
  method?: DirectedMethod;
}

/** How far the gaps in `settings.layout` may go. */
export const LAYOUT_GAP_RANGE = { min: 8, max: 480 } as const;

/** Where a roadmap's time axis starts and how wide a day is: x = (day − from) × dayWidth. */
export interface RoadmapAxis {
  /** The day at x = 0, `YYYY-MM-DD`. */
  from: DiagramDate;
  /** Canvas pixels per day, a whole number. */
  dayWidth: number;
}

/** The narrowest and widest day a roadmap is drawn at — a decade still fits, a week isn't absurd. */
export const MIN_DAY_WIDTH = 1;
export const MAX_DAY_WIDTH = 40;

/** An open task's workflow stage; absent is "to do", and done is the corner check. */
export const TASK_STAGES = ["in-progress", "in-review"] as const;
export type TaskStage = (typeof TASK_STAGES)[number];

/** A task's priority, most urgent first. */
export const TASK_PRIORITIES = ["p0", "p1", "p2", "p3"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

/**
 * How a relationship's cardinality is drawn at each end, document-wide.
 * "both" is the default and never needs storing: the crow's-foot symbol at
 * the box AND the multiplicity text further in. "crowsfoot" keeps only the
 * symbol for an end whose text reads as a cardinality (role text still
 * shows). "uml" draws no symbols — the text carries the multiplicity, as a
 * class diagram does — which is also what lets the UML end glyphs show: a
 * composition's filled diamond, a generalization's triangle. The rule that
 * a symbol takes an end's glyph is unchanged; this only decides whether the
 * symbol exists. See `DiagramSettings`.
 */
export const NOTATIONS = ["both", "uml", "crowsfoot"] as const;
export type Notation = (typeof NOTATIONS)[number];

/**
 * How the interactive HTML page shows lines. "all" is the default and never
 * needs storing: every line is drawn, as on the canvas, with the page's
 * **Show all lines** check on. "hover" opens the page with that check off:
 * every line hides but the hovered box's, until the reader ticks it.
 * "structure" is "hover" with the structure always drawn — a line that
 * touches a group, or joins two boxes outside every group — which is the
 * page's **Keep group lines** check. The canvas's `edgesOnHover` takes the
 * same two. Pictures always draw every line. See `DiagramSettings`.
 */
export const HTML_LINES = ["all", "hover", "structure"] as const;
export type HtmlLines = (typeof HTML_LINES)[number];

/**
 * Whether the interactive HTML page opens with its timeline bar. "show" is
 * the default and never needs storing. "hide" opens the page without it,
 * every element shown as at the last date; the page's **Timeline bar** check
 * brings it back. A document without dates has no bar either way. See
 * `DiagramSettings`.
 */
export const HTML_TIMELINES = ["show", "hide"] as const;
export type HtmlTimeline = (typeof HTML_TIMELINES)[number];

/**
 * The date the interactive HTML page's timeline opens on. "today" is the
 * default and never needs storing (held to the document's first and last
 * dates); "first" and "last" open on those, so a page made to walk through a
 * plan, or to show it finished, opens the same whenever it is read. See
 * `DiagramSettings`.
 */
export const HTML_TIMELINE_DATES = ["today", "first", "last"] as const;
export type HtmlTimelineDate = (typeof HTML_TIMELINE_DATES)[number];

/**
 * What the interactive HTML page does with what is dated after its
 * timeline's date. "ghost" is the default and never needs storing: it stays,
 * faint. "hide" opens the page with **Hide later** picked, so it is not drawn
 * until the timeline reaches it. See `DiagramSettings`.
 */
export const HTML_LATER = ["ghost", "hide"] as const;
export type HtmlLater = (typeof HTML_LATER)[number];

/**
 * Whether the interactive HTML page opens with its legend in the window's
 * corner. "show" is the default and never needs storing; "hide" opens it
 * with the page's **Legend** check off. See `DiagramSettings`.
 */
export const HTML_LEGENDS = ["show", "hide"] as const;
export type HtmlLegend = (typeof HTML_LEGENDS)[number];

/**
 * What a node's box does with a name too long for it. "fit" is the default
 * and never stored: validation grows the box until its whole name shows on
 * one line (in both presentation modes), wrapping it past a widest width,
 * and moves what is right of it and below it along so nothing it grows into
 * is covered (see fit-labels.ts). "truncate" keeps every box the size it was
 * given, and a long name ends in "…". See `DiagramSettings`.
 */
export const NODE_LABEL_MODES = ["fit", "truncate"] as const;
/** One of `NODE_LABEL_MODES`: whether boxes grow to show their whole name. */
export type NodeLabelMode = (typeof NODE_LABEL_MODES)[number];

/**
 * How the inside of a box is shown. Opened, a box is a **boundary map**: its
 * frame in the middle, what feeds it on the left, the interfaces it offers on
 * the right and the technology it runs on below. "map" is the default and
 * never stored: each of those a box, each line saying what it is. "focus"
 * draws them as an icon and a name close to the frame, with what a line says
 * under the name, and gives the room to what is inside. "summary" lists them
 * on one card a side, joined to the frame by one arrow, each one's own line
 * shown while it is pointed at. See boundary-views.ts.
 */
export const BOUNDARY_VIEWS = ["map", "focus", "summary"] as const;
/** One of `BOUNDARY_VIEWS`: how the inside of a box is shown. */
export type BoundaryView = (typeof BOUNDARY_VIEWS)[number];

/**
 * Whether a task's cards wear the names of the people assigned to it, as
 * tabs hanging from the bottom edge. "show" is the default and never stored;
 * "hide" leaves them off the canvas and every export (the People legend
 * still lists them). See `DiagramSettings`.
 */
export const ASSIGNEE_DISPLAYS = ["show", "hide"] as const;
/** One of `ASSIGNEE_DISPLAYS`: whether task cards show their assignees' names. */
export type AssigneeDisplay = (typeof ASSIGNEE_DISPLAYS)[number];

/**
 * The side of a glyph its name stands on. A glyph is a mark with its name
 * beside it rather than inside — an event, a gateway, a person, an icon.
 * Absent on a node, the name goes under the mark, or on the first side no
 * line uses (`captionSides`); stated, it stays where it was put.
 */
export const CAPTION_SIDES = ["bottom", "top", "right", "left"] as const;
export type CaptionSide = (typeof CAPTION_SIDES)[number];

/**
 * The sides of a node's own level: what feeds it on the left, the interfaces
 * it offers on the right, the technology it stands on along the bottom.
 */
export const LEVEL_SIDES = ["left", "right", "bottom", "top"] as const;
export type LevelSide = (typeof LEVEL_SIDES)[number];

/** Horizontal placement of a node's text. The default (`defaultTextAlign`) is never stored. */
export const NODE_TEXT_ALIGNS = ["left", "center", "right"] as const;
export type NodeTextAlign = (typeof NODE_TEXT_ALIGNS)[number];

/**
 * The alignment a node's text takes when the document says nothing: left,
 * except in a diamond, which narrows to a point at each side, so left-aligned
 * text starts in its corner. By kind rather than by the registry's shape,
 * because validation decides what to store and runs without a registry.
 */
export function defaultTextAlign(kind: string): NodeTextAlign {
  return kind === "decision" || kind === MILESTONE_KIND || CENTRED_KINDS.has(kind) ? "center" : "left";
}

/**
 * The steps of a flow chart, a process model and a state machine: their one
 * line of text sits in the middle of the shape, as every such chart draws it.
 */
const CENTRED_KINDS: ReadonlySet<string> = /* @__PURE__ */ (() => new Set([
  "terminator",
  "io",
  "process",
  "subprocess",
  "document",
  "state",
  "org-person",
  ...METHOD_CENTRED_KINDS,
]))();

/**
 * The plain steps: a box holding a line or three of words and nothing else.
 * A step with a long name wraps it rather than growing wide, its words sit in
 * the middle of the box however many lines they take, and the steps of one
 * process are one size — as every process chart is drawn.
 */
export const STEP_KINDS: readonly string[] = /* @__PURE__ */ (() => ["process", "subprocess", "document", "state", ...METHOD_STEP_KINDS])();

/**
 * Whether a node's title is set at the size the document stores in every
 * presentation: the kinds a process is drawn with. Their boxes are sized to
 * their words at that size, and a chart of them reads as one text.
 */
export function isProcessKind(kind: string): boolean {
  return PROCESS_KINDS.includes(kind) || METHOD_QUIET_KINDS.includes(kind);
}

/** Vertical placement of a node's text block. "middle" is the default and never stored. */
export const NODE_TEXT_VALIGNS = ["top", "middle", "bottom"] as const;
export type NodeTextVAlign = (typeof NODE_TEXT_VALIGNS)[number];

/**
 * Frame outline style for a container node — the same vocabulary a zone uses,
 * deliberately, so the concept is learned once. "dashed" is the group default
 * and never stored.
 */
export const NODE_OUTLINES = ["solid", "dashed", "dotted", "none"] as const;
export type NodeOutline = (typeof NODE_OUTLINES)[number];

/** Background tint strength for a container node that doesn't specify one. */
export const DEFAULT_CONTAINER_OPACITY = 0.28;
/** How strong an element drawn open is tinted (`open-frames.ts`): its colour, under what it holds. */
export const OPEN_FRAME_OPACITY = 0.08;

/** The label size a node uses when it doesn't specify one. */
export const DEFAULT_FONT_SIZE = 13;

/** Space a wrapped title needs beyond the text itself: eyebrow, padding, chrome. */
const WRAP_BOX_PADDING = 46;
/** The part of it that is the line saying what kind of thing the box is. */
const KIND_LINE_H = 14;

export const EDGE_COLOR_HEX: Record<EdgeColor, string> = {
  slate: "#64748b",
  sky: "#38bdf8",
  emerald: "#34d399",
  amber: "#f59e0b",
  rose: "#fb7185",
  violet: "#a78bfa",
};

export const EDGE_DASH: Record<EdgeStyle, number[]> = {
  solid: [],
  dashed: [8, 5],
  dotted: [2, 4],
};

/** Default geometry per kind, used to fill in anything the LLM omits. */
export const KIND_DEFAULT_SIZE: Record<string, { w: number; h: number }> = /* @__PURE__ */ (() => ({
  group: { w: 320, h: 240 },
  text: { w: 300, h: 60 },
  // A dot, not a box: just big enough that the arrowhead stops visibly short
  // of the exact spot and the dot itself can be grabbed and dragged.
  point: { w: 12, h: 12 },
  // A diamond loses its corners to the shape — squarer than a service card
  // so the label still has room.
  decision: { w: 170, h: 100 },
  terminator: { w: 160, h: 56 },
  io: { w: 180, h: 70 },
  // Wider than a service box: a column line is "name  type", two words that
  // must not ellipsise. The height is a floor — a table with rows grows.
  table: { w: 230, h: 96 },
  // Values are single words, so an enumeration needs less width than a table.
  enum: { w: 180, h: 96 },
  // A ticket: a summary that should not ellipsise at two words, plus the
  // eyebrow's points and a line of description.
  task: { w: 200, h: 84 },
  // An icon standing on its own: twice the size of one inside a card, so it
  // holds its place among the boxes. The box IS the icon's size — resize it.
  actor: { w: 48, h: 48 },
  icon: { w: 48, h: 48 },
  // A diamond, like a decision: squarer, so the label still fits inside.
  milestone: { w: 170, h: 96 },
  metric: { w: 170, h: 84 },
  // A step holds a line or two, centred: a little lower than a service card,
  // which has an icon and a description to fit.
  process: { w: 170, h: 64 },
  subprocess: { w: 180, h: 64 },
  // The wavy foot takes a strip of the box.
  document: { w: 170, h: 76 },
  state: { w: 160, h: 60 },
  // Glyphs: the mark itself. The name hangs under it and takes no part.
  start: { w: 36, h: 36 },
  end: { w: 36, h: 36 },
  event: { w: 40, h: 40 },
  exclusive: { w: 52, h: 52 },
  parallel: { w: 52, h: 52 },
  inclusive: { w: 52, h: 52 },
  // A lane runs the length of its process.
  lane: { w: 900, h: 170 },
  chart: { w: 720, h: 540 },
  ...METHOD_KIND_SIZES,
  ...Object.fromEntries(OWN_FRAME_KINDS.map((kind) => [kind, { w: 320, h: 240 }] as const)),
  default: { w: 170, h: 76 },
}))();

// ─── Template shape (what the LLM generates) ─────────────────────────────────

export interface DiagramNode {
  /** Unique slug, e.g. "api", "postgres", "vpc" */
  id: string;
  /** Display name — or the full annotation text when kind === "text" */
  label: string;
  kind: NodeKind;
  /** Visual glyph; "none" hides it. Ignored for group/text. */
  icon: IconName;
  /** One short line of tech detail rendered under the label. "" to omit. */
  description: string;
  /**
   * The node's rows — a table's columns, a class's properties. Absent on an
   * ordinary architecture box; a node that has them renders them as a list and
   * is grown tall enough to show every one (see `fieldsBoxHeight`).
   */
  fields?: NodeField[];
  /** id of the enclosing container, or null for canvas root */
  parentId: string | null;
  /**
   * Set on a child that stands OUTSIDE its parent on the parent's own level:
   * a source on its left, an interface on its right, a technology under it.
   * It is drawn there and nowhere else, joined to something or not, and no
   * diagram above shows it. Its place is worked out each time (`scopedView`),
   * so `x` and `y` say nothing and are 0; one put somewhere by hand is kept
   * there by the level's own record (`meta.views`). Means nothing without a
   * parent.
   */
  outside?: LevelSide;
  /** Position — RELATIVE to the parent container's top-left when parentId is set */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Label size in px (default 13). Applies to every kind's title. */
  fontSize?: number;

  /**
   * Horizontal placement of the label, description and field rows.
   * Absent = "left", which is how every node rendered before this existed.
   */
  textAlign?: NodeTextAlign;
  /**
   * Vertical placement of the text block inside the box. Absent = "middle"
   * (record kinds pin to the top regardless — their rows are anchored — and
   * so does a wrapped card, which reads from the top like a document).
   */
  textVAlign?: NodeTextVAlign;
  /**
   * Which side of a glyph its name stands on — see `CAPTION_SIDES`. Only a
   * glyph reads it (a person, an icon, an event, a gateway); absent, the
   * name goes under the mark or wherever no line is.
   */
  captionSide?: CaptionSide;
  /**
   * Marks along the foot of a step, as BPMN draws them (`NODE_MARKERS`): done
   * again, several at once, more inside. On an event, `non-interrupting`
   * dashes its rings.
   */
  markers?: NodeMarker[];
  /**
   * A mark sitting on a box's edge: an event on a task, a port on a component.
   * Its `x` and `y` follow from this, on the box's own canvas, whatever the
   * document says of them; it moves, is copied and is deleted with the box.
   * Only for what is drawn as a mark (`isGlyphKind`).
   */
  attached?: AttachedTo;
  /**
   * On a `chart`: what runs across it and up it, each a scale or named
   * columns or rows. See charts.ts.
   */
  axes?: ChartAxes;
  /**
   * In a `chart`: this box's value on each axis, a number on a scale and a
   * name on columns or rows. Its `x` and `y` follow from this, whatever the
   * document says of them.
   */
  at?: ChartAt;
  /**
   * Show all of the text: the label wraps across as many lines as it needs
   * instead of ellipsising on one, and on a card the description runs the
   * card's full width under the icon and title, every line of it, instead of
   * stopping at two. The node's height grows to fit (`wrappedNodeHeight`) and
   * the text sits at the top. Absent = the single-line treatment. Width is
   * never changed — that stays authored.
   */
  wrap?: boolean;

  /**
   * The infra zone this node sits on, or null. Independent of `parentId` — a
   * node can be in the "Azure" zone and the "Payments" group at the same time.
   */
  zoneId?: string | null;
  /**
   * Provider ids this node exists on. Absent or empty means "always visible".
   * Otherwise the node renders only while its zone's active provider is in
   * this list — this is what makes one diagram show several topologies.
   */
  providers?: string[];

  /** Free labels ("pci", "deprecated", "planned") — filterable in the editor. */
  tags?: string[];
  /** Deep link to the thing this box represents: ADR, repo, runbook, dashboard. */
  url?: string;
  /**
   * More links than one — a PR, a CI run, logs, the spec. The card stacks up
   * to three link icons and opens a chooser; `url`, when set, counts as the
   * first. Each is checked as `url` is. See `NodeLink`.
   */
  links?: NodeLink[];
  /**
   * What a task or milestone waits on that isn't another task — an approval,
   * access, a decision. While any is open the task is blocked (a milestone
   * not reached), and the canvas says what it waits on. See gates.ts.
   */
  gates?: NodeGate[];
  /**
   * What can go wrong here, and what was done about it: a threat model's list,
   * kept on the box each was found at. One is open until its `status` says
   * otherwise. Every picture marks the box with how many are. See threats.ts.
   */
  threats?: Threat[];
  /**
   * Owning / contact team ("Payments", "Platform"). Rendered as a small tag
   * riding the node's top edge, coloured stably per team name.
   */
  team?: string;
  /**
   * People working on this — on a `task`, drawn as a tab per name hanging
   * under the card, coloured stably per person and listed in the legend's
   * People section. Names are compared exactly: "Ana" and "ana" are two
   * people. Accepted on any kind so changing a node's kind loses nothing;
   * only a task draws them.
   */
  assignees?: string[];
  /**
   * Estimate in story points, shown in a task's eyebrow ("Task · 3 pts").
   * Not `points` — that key is an edge's waypoints, and Compare ignores it
   * as layout.
   */
  storyPoints?: number;
  /**
   * The task is finished: its corner check is green, the card fades, and
   * the tasks waiting on it stop being blocked. Stored only when true.
   */
  done?: boolean;
  /**
   * Where an open task stands in its workflow: absent is "to do", and a
   * done task has finished with it (checking it done clears this). Drawn in
   * the eyebrow and filterable. See TASK_STAGES. When the task has states of
   * its own (`states`, or the document's `settings.taskStates`) this is the
   * state it is in, when that is neither the first nor the last.
   */
  stage?: TaskStage | (string & {});
  /**
   * The states this task can be in, in order, when they differ from the
   * document's (`settings.taskStates`, else "notDone" then "done"). The
   * first is where it starts and the last counts as done. See task-states.ts.
   */
  states?: string[];
  /** How urgent a task is, P0 the most. A badge in the eyebrow. See TASK_PRIORITIES. */
  priority?: TaskPriority;
  /**
   * How many story points a container — a sprint, a phase — can hold. Its
   * roll-up reads "18/20 pts" against it and warns past it. Containers only.
   */
  capacity?: number;
  /**
   * Lifecycle stage: proposed/planned/stubbed render with dotted/dashed/
   * construction outlines, dark with a hazard-tape outline, deprecated/
   * retired dimmed. Absent means `active`. See NODE_STATUSES.
   */
  status?: NodeStatus;
  /**
   * When this element lands (or landed): `YYYY-MM-DD`. Rendered as a small
   * outlined chip on the node, and it is what the timeline scrubber runs on —
   * absent means "always there", present at every point on the timeline.
   * On a task it is the due date.
   */
  date?: DiagramDate;
  /**
   * Tasks only: when work starts, `YYYY-MM-DD`. With `date` it makes the
   * task a bar on a roadmap (`settings.arrange: "roadmap"`); the timeline
   * scrubber ignores it.
   */
  startDate?: DiagramDate;
  /**
   * Tasks only: how far along the work is, a whole number from 0 to 100. Drawn as a
   * bar along the card's foot, counted for its part in its phase's progress,
   * and used to work out when the task will finish. `done` still says it is
   * finished; while that is set this isn't read.
   */
  progress?: number;
  /**
   * Tasks and milestones: the dates it was agreed at (`settings.baseline` says
   * when). A roadmap draws them as a thin bar over the task's own, and says
   * how many days it has slipped. See schedule.ts.
   */
  baseline?: WorkBaseline;
  /** Pinned in place — the editor refuses to drag or resize it. */
  locked?: boolean;
  /**
   * Annotation kinds only: render as bare text with no outline or background.
   * Absent = the default boxed note.
   */
  plain?: boolean;
  /**
   * On a topic of a mind map or a fishbone: what is under it is folded away.
   * Otherwise container kinds only: render as a compact chip with the contents
   * hidden and their edges re-routed to this node. Stored `w`/`h` are the EXPANDED
   * size and survive collapse — expanding restores the layout exactly.
   */
  collapsed?: boolean;
  /**
   * Container kinds only: what is inside is trusted alike, and what crosses
   * its edge has to say how it is protected. Once one group says so, the
   * threat-model check counts only those that do; until then, every group.
   */
  trustBoundary?: boolean;

  /**
   * Container frame styling — the same four knobs a zone has, with the same
   * names and meanings, so `fill: false` + `outline: "none"` gives an
   * invisible grouping frame that still nests, still accepts drops, and still
   * collapses and drills in.
   *
   * Absent = the default dashed frame over a faint tint.
   */
  fill?: boolean;
  outline?: NodeOutline;
  /** Canonical `#rrggbb`. Absent = the kind's registry accent. */
  color?: string;
  /**
   * The background: a card's, or a container's frame fill. Canonical
   * `#rrggbb`, drawn at `opacity`, and the same on every kind, so a box and
   * a group take a colour the same way. Absent = the kind's own look (a card
   * washed with its accent; a frame tinted from `color`).
   */
  fillColor?: string;
  /**
   * How strong the background is, 0..1. With `fillColor` it is that
   * colour's strength on any node, and absent means 1 (a colour without an
   * alpha is drawn solid). On a container without one it is the strength of
   * the tint derived from `color`, absent = DEFAULT_CONTAINER_OPACITY. A
   * card without a `fillColor` has nothing for it to set.
   */
  opacity?: number;

  /**
   * A free-form bag for whatever the HOST knows about this node that the
   * diagram doesn't: the record it was generated from, an external id, the
   * metadata a custom inspector shows. Nothing here is rendered, validated
   * beyond "a plain object", or interpreted — it round-trips untouched
   * through validation, the canvas, the clipboard and every exporter, the way
   * `meta` does for the document. Omitted when empty.
   */
  data?: Record<string, unknown>;
}

export interface DiagramEdge {
  id: string;
  source: string;
  target: string;
  /**
   * The part inside that end's box the line really goes to: what an arrow
   * drawn to a box is pointed at once the box is opened. Where the box shows as
   * a box the line ends on it, as if this were not said; on the levels inside
   * it, the line goes on to the part. Dropped on validation unless it is in
   * the box.
   */
  sourcePart?: string;
  targetPart?: string;
  /** Short verb phrase or "" */
  label: string;
  /** Label position along the arrow, 0.15–0.85 (default 0.5 = midpoint) */
  labelT?: number;
  /**
   * Keep the words at one end of the line instead: against what that end
   * draws, reading away from the box, with the technology and the date above
   * the line with them. Lines that share a side are spaced to fit. While it is
   * set `labelT` places nothing. Absent = the words ride the line at `labelT`.
   */
  labelAlign?: LabelAlign;
  style: EdgeStyle;
  color: EdgeColor;
  /**
   * Provider ids this connection exists on, mirroring `DiagramNode.providers`.
   * Absent or empty means "wherever both endpoints exist".
   *
   * Evaluated against the zone of the SOURCE node, falling back to the
   * target's — an edge has no position of its own, so it borrows the
   * membership of the end that originates it. With neither endpoint zoned
   * there is no provider to compare against and the list is ignored, exactly
   * as for an unzoned node.
   *
   * Lets you express a link that only exists in one topology, e.g. a
   * cross-region replication stream present on AWS but not on Azure.
   */
  providers?: string[];

  /** Technology / protocol, C4-style: rendered as a smaller `[JSON/HTTPS]` line. */
  tech?: string;
  /**
   * A line that shouldn't shape the layout: drawn as ever, but auto-placement
   * doesn't let it decide what comes after what. For a return path, an offline
   * sync, a monitoring tap: real, but not what the picture is about.
   */
  secondary?: boolean;
  /**
   * What KIND of relationship this is, in the registry's relation vocabulary
   * — `composition`, `reference`, `hierarchy`, `polymorphic` built in (see
   * `contract/relations.ts`); a host or dialect adds and relabels its own.
   * Semantic, like `startField`: the legend counts it and the inspector's
   * picker dresses the line from it, but the line's own `style`, `color`,
   * heads and cardinality stay stored here, so a document is self-contained
   * and a hand-edited line keeps its edit. Free vocabulary, like `kind`.
   */
  relation?: string;
  /**
   * Between two tasks, which end of one waits on which end of the other (see
   * `TASK_DEPENDENCIES`): "start-start" lets the second start once the first
   * has. Absent = "finish-start", the second starting when the first is done.
   */
  dependency?: TaskDependency;
  /**
   * Between two tasks, the days that pass between those two ends: 2 leaves two
   * clear days after the first finishes, -2 lets the second begin two days before.
   */
  lag?: number;
  /** What can go wrong on the way, and what was done about it, as a box's `threats` say of the box. */
  threats?: Threat[];
  /** Arrowheads: `forward` (default), `both`, or `none`. Stored only when non-default. */
  direction?: EdgeDirection;
  /**
   * Which glyph each end draws (see EDGE_HEADS). Absent = the classic arrow
   * wherever `direction` puts one. An explicit `startHead` renders regardless
   * of direction — UML aggregation is a diamond at the source of a `forward`
   * edge.
   */
  startHead?: EdgeHead;
  endHead?: EdgeHead;
  /**
   * A shape with a word in it where the line meets each box: "S" in a circle
   * at the supplier, "ACL" in a box at whoever translates (see `EndBadge`).
   * An end with one draws no arrowhead unless its head is named, when the
   * head points into the badge. The legend can say what each word stands for
   * (`settings.legend.badges`).
   */
  startBadge?: EndBadge;
  endBadge?: EndBadge;
  /** Step number for a C4 dynamic diagram — renders as a circled badge. */
  seq?: number;
  /** Routing override for this edge. Unset inherits `meta.routing`. */
  routing?: EdgeRouting;
  /** Pin the line's start to a side of the source box. Absent = floating. */
  start?: EdgeAnchor;
  /** Pin the line's end to a side of the target box. Absent = floating. */
  end?: EdgeAnchor;
  /**
   * Cardinality (or any role text) at each end: "1", "0..*", "owns". Rendered
   * just inside the endpoint, unlike `label` which rides the middle of the line.
   */
  startLabel?: string;
  endLabel?: string;
  /**
   * The FIELD each end attaches to — a foreign key points at the column it
   * references, not merely at the table. Semantic, so it lives here in content
   * rather than in the layout file: the line re-aims itself when rows are
   * reordered, and degrades to the box when the row isn't on screen (a
   * collapsed group, another drill-in level). Dropped on validation if it
   * names no field of that endpoint.
   */
  startField?: string;
  endField?: string;
  /**
   * Waypoints the line routes through, in ABSOLUTE canvas coordinates —
   * unlike a zone's `points`, which are normalised into its box. Presentation,
   * not architecture: they stay put when a node is dragged (the endpoints
   * remain attached; only the interior route holds still) and a Tidy discards
   * them as stale.
   */
  points?: Array<[number, number]>;
  /**
   * When this connection lands, `YYYY-MM-DD`. On the timeline an edge is never
   * earlier than the boxes it joins, so this only ever pushes it later — use it
   * for a link that arrives after both ends already exist.
   */
  date?: DiagramDate;
  /**
   * The host's own metadata for this connection — see `DiagramNode.data`.
   * A foreign key's delete rule, a relationship name, an API's SLA: things
   * the host wants to keep beside the line without the diagram drawing them.
   */
  data?: Record<string, unknown>;
}

/** Whether the legend carries the key to the notation. */
export const LEGEND_SYMBOLS = ["show", "hide"] as const;
export type LegendSymbols = (typeof LEGEND_SYMBOLS)[number];

/**
 * What the legend says about the diagram's own notation. See `legend.ts`,
 * which derives the rows; only what a line MEANS is written here.
 */
export interface LegendSettings {
  /**
   * "show" adds the key to the legend, on screen and in every picture
   * export: each kind of element drawn, with its shape, colour and icon, and
   * what the lines' styles and colours mean. Absent means "hide".
   */
  symbols?: LegendSymbols;
  /** What a line style means in this diagram — `{ "dashed": "Event, asynchronous" }`. Absent, the usual convention is named. */
  lineStyles?: Partial<Record<EdgeStyle, string>>;
  /** What a line colour means in this diagram — `{ "amber": "Data" }`. A colour with no meaning isn't in the key. */
  lineColors?: Partial<Record<EdgeColor, string>>;
  /** What the word in a badge at a line's end stands for — `{ "ACL": "Anti-corruption layer" }`. */
  badges?: Record<string, string>;
}

/** The parts of `settings.contextMap`, read only while `arrange` is "context-map". */
export interface ContextMapPreferences {
  /** The id of the box the map is of. Absent, or on a level it isn't on, the best-connected one. */
  hub?: string;
}

/**
 * Document-wide rendering preferences — how the diagram is SHOWN, never what
 * it says. Unlike `meta`, whose index signature lets a host stash anything,
 * this object is strict: only the keys below survive validation, so the JSON
 * editor can lint it and every consumer can rely on its shape.
 */
export interface DiagramSettings {
  /**
   * Whether groups render their contents (the default, "show") or fold them
   * away behind a chip ("hide"). Stored only when set; the editor's toolbar
   * offers a toggle whenever the document says something here and some group
   * has contents to fold.
   */
  groupContents?: GroupContents;
  /**
   * What Tidy optimises for — see `ARRANGE_MODES`. Absent means "auto".
   * Picking a mode from the Arrange menu re-arranges the canvas and stores
   * the choice here in the same edit, so one ⌘Z takes both back and the
   * next Tidy keeps arranging the way the document says.
   */
  arrange?: ArrangeMode;
  /**
   * How "auto" arranges this document — see `LayoutPreferences`. Stored when
   * someone chooses from the Layout panel or a model has a reason to say, and
   * every later Tidy keeps to it. Absent lets the graph decide.
   */
  layout?: LayoutPreferences;
  /**
   * How "directed" arranges this document — see `DirectedPreferences`. Read
   * only while `arrange` is "directed"; direction, spacing and gaps still come
   * from `layout`.
   */
  directed?: DirectedPreferences;
  /** Which box "context-map" puts in the middle — see `ContextMapPreferences`. */
  contextMap?: ContextMapPreferences;
  /**
   * The time axis a roadmap is laid out on — see `RoadmapAxis`. Fitted to
   * the plan's dates when it is first laid out by date, or tidied, and kept
   * through every other edit so the canvas never jumps. Left behind when the
   * document stops being a roadmap.
   */
  roadmap?: RoadmapAxis;
  /** How cardinality is drawn — see `NOTATIONS`. Absent means "both". */
  notation?: Notation;
  /**
   * How the interactive HTML export shows lines — see `HTML_LINES`. Absent
   * means "all"; "hover" and "structure" open every export with Show all
   * lines off, "structure" with the lines to groups still drawn.
   */
  htmlLines?: HtmlLines;
  /** Whether the interactive HTML export opens with its timeline bar — see `HTML_TIMELINES`. Absent means "show". */
  htmlTimeline?: HtmlTimeline;
  /** The date the interactive HTML export's timeline opens on — see `HTML_TIMELINE_DATES`. Absent means "today". */
  htmlTimelineDate?: HtmlTimelineDate;
  /** What the interactive HTML export does with what is dated later — see `HTML_LATER`. Absent means "ghost". */
  htmlLater?: HtmlLater;
  /** Whether the interactive HTML export opens with its legend — see `HTML_LEGENDS`. Absent means "show". */
  htmlLegend?: HtmlLegend;
  /**
   * The key to the diagram's own notation, and what its lines mean — see
   * `LegendSettings`. Absent, the legend explains only what the document
   * adds (providers, relationships, paths, people), as it always did.
   */
  legend?: LegendSettings;
  /** Whether boxes grow to show their whole name — see `NODE_LABEL_MODES`. Absent means "fit". */
  nodeLabels?: NodeLabelMode;
  /** Whether task cards show their assignees' names — see `ASSIGNEE_DISPLAYS`. Absent means "show". */
  assignees?: AssigneeDisplay;
  /**
   * Whether a picture, a deck and a page say what threatens the boxes and
   * lines, as marks and as a list — see `THREAT_DISPLAYS`. Absent means "show".
   */
  threats?: ThreatDisplay;
  /**
   * Whether pictures draw the document's column lineage, a line from row to
   * row — see `LINEAGE_DISPLAYS`. Absent means "hide": the editor and a page
   * draw one column's when it is traced.
   */
  lineage?: LineageDisplay;
  /**
   * The number the boxes are shaded by, on the canvas and in every picture:
   * the worse, the darker (`shade.ts`). Absent, nothing is shaded.
   */
  shade?: ShadeSettings;
  /** How the inside of a box shows what is round it — see `BOUNDARY_VIEWS`. Absent means "map". */
  boundaryView?: BoundaryView;
  /**
   * Whether the inside of a box starts from the level above: everything joined
   * to the box there stands round it here, with nothing added by hand. Absent,
   * a box's level shows only what was put on it: what is inside, what was added
   * or chosen beside it, and whatever has a line to something inside.
   */
  inferBoundary?: boolean;
  /**
   * Story points each person can take on, by name — what the People legend
   * and the plan checks weigh their open work against. A person without an
   * entry has no limit.
   */
  capacity?: Record<string, number>;
  /**
   * When the plan's baseline was set, and when the plan was to end then. The
   * dates agreed are on each task and milestone (`baseline`). Set and cleared
   * from View → Tasks.
   */
  baseline?: PlanBaseline;
  /**
   * The states every task can be in, in order — "todo", "doing", "review",
   * "shipped". The first is where a task starts and the last counts as done.
   * Absent means "notDone" then "done"; one task may name its own in
   * `states`. See task-states.ts.
   */
  taskStates?: string[];
  /**
   * How elements look depending on what they hold — see `style-rules.ts`.
   * Each rule is a condition and a style from a fixed vocabulary (colours,
   * an outline, a ring, a badge, an icon…), never CSS. Later rules win.
   */
  styleRules?: StyleRule[];
  /**
   * The custom fields this document's nodes carry in `data`, each offered as
   * an input in the node inspector — see `DocumentDataField`.
   */
  dataFields?: DocumentDataField[];
  /**
   * When a running step counts as stalled: it is in an active state (`when`,
   * default `data.status` is "running") and hasn't reported (`data.updatedAt`)
   * for `after` (default "15m"). Read by `$stale` and `$sinceUpdate`.
   */
  heartbeat?: HeartbeatSettings;
}

export interface DiagramTemplate {
  /**
   * A JSON Schema reference for the editor a file is typed in — a path or
   * URL to the package's `schema.json` — so it autocompletes and checks the
   * document as it is written. Kept exactly as written; nothing else reads it.
   */
  $schema?: string;
  version: 1;
  /**
   * Optional document metadata; unknown keys round-trip untouched.
   * `routing` sets the diagram-wide default edges inherit when they don't
   * carry their own — unset means "curved", so old documents don't change.
   */
  meta?: {
    title?: string;
    routing?: EdgeRouting;
    /** Revision label ("v2.1", "2026-Q3 draft") shown as a corner notice. */
    versionTag?: string;
    /** Which corner the notice sits in. Default "top-left" (legend owns top-right). */
    versionTagPosition?: VersionTagPosition;
    /**
     * Which C4 level the TOP canvas shows — see `C4_LEVELS`. Each drill is
     * the next level down, so a document that opens on its containers names
     * the inside of one "C3 · Components". Absent, the canvas's contents
     * decide (`topLevel` in c4.ts).
     */
    level?: C4Level;
    /**
     * Per-view presentation overrides for drill-in views, keyed by the
     * focused node's id. Presentation data living inline, like node x/y —
     * `splitTemplate` moves it to the layout document.
     */
    views?: Record<string, ViewRecord>;
    [key: string]: unknown;
  };
  /**
   * Infra zones, drawn behind everything. Optional — a template without zones
   * is exactly the document this schema described before zones existed, so old
   * saved diagrams keep loading unchanged.
   */
  zones?: DiagramZone[];
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  /**
   * Named flows the reader can light up — see `paths.ts`. Optional for the
   * same reason zones are: a document without them is exactly the document
   * this schema described before paths existed.
   */
  paths?: DiagramPath[];
  /**
   * Saved analyses — questions kept with the model to open and re-run; see
   * `analyses.ts`. Optional and omitted when empty, like `paths`; ignored by
   * Compare, since they are not architecture.
   */
  analyses?: SavedAnalysis[];
  /**
   * Column lineage — which column's values are made from which, by what job
   * and transform; see `lineage.ts`. Kept apart from `edges` on purpose:
   * lineage is not a relationship, and route search, coverage and impact
   * over keys never see it. Optional and omitted when empty.
   */
  lineage?: LineageLink[];
  /**
   * The run history: every change to an element's state — who, when, what
   * it was — newest last, at most `MAX_EVENTS`. Written by agents' updates
   * and by the editor; replayed by the timeline's History mode. See events.ts.
   */
  events?: StateEvent[];
  /**
   * Rendering preferences for the whole document — see `DiagramSettings`.
   * Optional and omitted when empty, so a document that never set one
   * round-trips byte-identical.
   */
  settings?: DiagramSettings;
}

export const EMPTY_TEMPLATE: DiagramTemplate = { version: 1, nodes: [], edges: [] };

// ─── Key vocabularies ────────────────────────────────────────────────────────
//
// The known keys of each document object, for editors that warn about keys
// the schema doesn't define (they are ignored on load, never an error).
// `Record<keyof T, true>` makes the compiler enforce the list in BOTH
// directions: add a field to the interface and this line stops compiling
// until the list learns it; list a key the interface lacks and it also fails.
// `meta` is deliberately absent — its index signature admits anything.

const TEMPLATE_KEY_MAP: Record<keyof DiagramTemplate, true> = {
  $schema: true,
  version: true,
  meta: true,
  zones: true,
  nodes: true,
  edges: true,
  paths: true,
  analyses: true,
  lineage: true,
  events: true,
  settings: true,
};
export const TEMPLATE_KEYS: readonly string[] = Object.keys(TEMPLATE_KEY_MAP);

const SETTINGS_KEY_MAP: Record<keyof DiagramSettings, true> = {
  groupContents: true,
  arrange: true,
  layout: true,
  directed: true,
  contextMap: true,
  roadmap: true,
  notation: true,
  htmlLines: true,
  htmlTimeline: true,
  htmlTimelineDate: true,
  htmlLater: true,
  htmlLegend: true,
  legend: true,
  nodeLabels: true,
  assignees: true,
  threats: true,
  lineage: true,
  shade: true,
  boundaryView: true,
  inferBoundary: true,
  capacity: true,
  baseline: true,
  taskStates: true,
  styleRules: true,
  dataFields: true,
  heartbeat: true,
};
export const SETTINGS_KEYS: readonly string[] = Object.keys(SETTINGS_KEY_MAP);

const NODE_KEY_MAP: Record<keyof DiagramNode, true> = {
  id: true,
  label: true,
  kind: true,
  icon: true,
  description: true,
  fields: true,
  parentId: true,
  outside: true,
  x: true,
  y: true,
  w: true,
  h: true,
  fontSize: true,
  textAlign: true,
  textVAlign: true,
  captionSide: true,
  markers: true,
  attached: true,
  axes: true,
  at: true,
  wrap: true,
  fill: true,
  outline: true,
  color: true,
  fillColor: true,
  opacity: true,
  zoneId: true,
  providers: true,
  tags: true,
  url: true,
  links: true,
  gates: true,
  threats: true,
  team: true,
  assignees: true,
  storyPoints: true,
  done: true,
  stage: true,
  states: true,
  priority: true,
  capacity: true,
  status: true,
  date: true,
  startDate: true,
  progress: true,
  baseline: true,
  locked: true,
  plain: true,
  collapsed: true,
  trustBoundary: true,
  data: true,
};
export const NODE_KEYS: readonly string[] = Object.keys(NODE_KEY_MAP);

const EDGE_KEY_MAP: Record<keyof DiagramEdge, true> = {
  id: true,
  source: true,
  target: true,
  sourcePart: true,
  targetPart: true,
  label: true,
  labelT: true,
  labelAlign: true,
  style: true,
  color: true,
  providers: true,
  tech: true,
  relation: true,
  dependency: true,
  lag: true,
  threats: true,
  secondary: true,
  direction: true,
  startHead: true,
  endHead: true,
  startBadge: true,
  endBadge: true,
  seq: true,
  routing: true,
  start: true,
  end: true,
  startLabel: true,
  endLabel: true,
  startField: true,
  endField: true,
  points: true,
  date: true,
  data: true,
};
export const EDGE_KEYS: readonly string[] = Object.keys(EDGE_KEY_MAP);

/** The known keys of one `NodeField`, for the JSON editor's key lint. */
const FIELD_KEY_MAP: Record<keyof NodeField, true> = {
  id: true,
  name: true,
  type: true,
  key: true,
  required: true,
  unique: true,
  derived: true,
  description: true,
  tags: true,
};
export const NODE_FIELD_KEYS: readonly string[] = Object.keys(FIELD_KEY_MAP);

// ─── Versioning ──────────────────────────────────────────────────────────────

/** The version this build writes. Bump when a change needs a migration. */
export const CURRENT_VERSION = 1;

/** One step in the upgrade chain: version N in, version N+1 out. */
export type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

/**
 * Registered migrations, keyed by the version they upgrade FROM.
 *
 * Empty today — v1 is the only shape that has ever shipped. It exists so the
 * chain has somewhere to go: without it, bumping to v2 would leave every row
 * already in a database with nothing to run through, and the additive-only
 * changes so far (zones, providers) would have to stay additive forever.
 */
export const MIGRATIONS: Record<number, Migration> = {};

/**
 * Bring a stored document up to `CURRENT_VERSION`.
 *
 * A *newer* version than this build understands throws rather than being
 * coerced: silently dropping fields a future release added would turn "open an
 * old client" into irreversible data loss the moment the user hit save.
 * Everything else is handled by `validateTemplate`, which repairs rather than
 * rejects — so a missing or malformed `version` is treated as v1 rather than
 * failing a document that is otherwise fine.
 */
export function migrateTemplate(raw: unknown): Record<string, unknown> {
  const doc = { ...(raw as Record<string, unknown>) };
  const declared = Number(doc.version);
  let version = Number.isFinite(declared) && declared >= 1 ? Math.floor(declared) : 1;

  if (version > CURRENT_VERSION) {
    throw new Error(
      `This diagram was saved by a newer version (v${version}); this build understands up to v${CURRENT_VERSION}. Upgrade to open it.`,
    );
  }

  let current = doc;
  while (version < CURRENT_VERSION) {
    const migrate = MIGRATIONS[version];
    if (!migrate) {
      throw new Error(`No migration registered from v${version} to v${version + 1}`);
    }
    current = migrate(current);
    version += 1;
  }

  current.version = CURRENT_VERSION;
  return current;
}

// ─── System prompt, generated from the vocabulary above ──────────────────────

export interface PromptOptions {
  /** Extra node kinds contributed by a registry, appended to the built-ins. */
  kinds?: readonly string[];
  /** Extra icon names contributed by a registry. */
  icons?: readonly string[];
  /** Provider ids contributed by a registry. */
  providers?: readonly string[];
  /** Relationship kinds contributed by a registry, appended to the built-ins. */
  relations?: readonly string[];
  /** Appended verbatim — domain rules like "always place the CDN left of the ALB". */
  extraRules?: string;
  /**
   * The providers this prompt is scoped to, used ONLY where the skeleton and
   * the rules need a concrete provider to point at. Absent or empty leaves
   * both spots showing the enum instead of a value, so an unscoped prompt
   * never nudges the model toward one cloud — the caller (or the user, in
   * their own words) supplies that.
   */
  exampleProviders?: readonly string[];
  /**
   * When false, the prompt describes the CONTENT form: no node x/y/w/h, no
   * labelT, and layout rules replaced by "never emit geometry, keep ids
   * stable". Used for refine flows that merge the reply with the document's
   * own presentation — the model cannot mangle a layout it never sees.
   * Zone boxes stay in the skeleton either way: zone geometry is membership,
   * not presentation. Default true (the full inline form).
   */
  geometry?: boolean;
  /**
   * "tasks" appends a section steering the model toward a task graph —
   * every node a `task`, prerequisites as ordinary arrows — for the Task
   * flow preset. The vocabulary is unchanged: a task graph is an ordinary
   * architecture document.
   */
  focus?: "tasks";
}

/**
 * The icon rule: what is drawn as an icon on its own rather than as a box,
 * and the three things a document says about one.
 */
const iconRule = (geometry: boolean) =>
  'ICONS ON THEIR OWN: an "actor" and an "icon" are not boxes — each is drawn as its icon alone, with the label outside it, and no description shown. Use "actor" for someone who uses the system and "icon" for any other thing that is not software: a device, a building, a vehicle, a document on paper. ' +
  '"icon" names the picture (an actor defaults to "user"; "admin", "developer", "headset" or "users" say more; give an "icon" node one that fits — "laptop", "building", "truck")' +
  // Its size is its box, and a prompt that leaves placement to the editor leaves that too.
  (geometry ? '; "w" and "h", equal, are its size: omit them for the usual 48, 72–96 for one that should stand out. ' : ". ") +
  '"captionSide" ("bottom"|"top"|"right"|"left") puts the label on a side; omit it and the label goes under the icon, or wherever no line is. Keep the label short: a name, not a sentence.';

/**
 * The C4 rule: who an "actor" is, what a "system" is, and how a document
 * keeps each canvas to one level. One constant, because the level pill
 * (`topLevel` in c4.ts) reads the same `meta.level` this tells a model to
 * write — the two have to describe one convention.
 */
const C4_RULE =
  'PEOPLE AND C4 LEVELS: an "actor" is someone who uses the system — a role, never a named individual ("Clinic staff", "Support agent"), C4\'s Person; "client" is a client APPLICATION (a browser, a mobile app), not its user. A "system" is a whole software system as ONE box. ' +
  'meta.level names the C4 level the TOP canvas shows, and every canvas holds one level only: ' +
  '"context" (C1) = the system in scope as one "system" node, the people who use it as "actor" nodes and the other systems it talks to, each as ONE box — "external" for a third party\'s, "system" for another of the organisation\'s own — with no services, clients, databases or queues at this level; ' +
  '"container" (C2) = the applications and data stores inside one system (service, database, queue, gateway, client…), with the people and other systems they talk to; ' +
  '"component" (C3) = the parts of one container, with the people, systems and other containers they talk to; ' +
  '"code" (C4) = what one component is made of — its classes, functions or tables — drawn only when the user asks for that detail. ' +
  'Set meta.level whenever the diagram is a software architecture: the level the user names when they ask for a C1, C2, C3 or C4; otherwise the ONE level that fits what the boxes are — "context" when they are whole systems and the people who use them (a system context, a landscape), "container" for the usual picture of services and data stores, "component" when they are the parts of a single application. ' +
  'A simple request gets a simple diagram: ONE canvas at that level with no box given children of its own, unless the user asks for several levels or for what is inside a box (a "group" framing boxes is not a level, and stays). ' +
  'To give several levels in one document, nest them, each one drill down: the containers are the children (parentId) of the "system" node and a container\'s components are its children — never draw a level\'s contents beside the box they belong to. Omit meta.level for a flow chart, a process, a plan or a data model.';

/**
 * Build the system prompt from the live vocabulary. Because the enumerations
 * are interpolated rather than hand-written, the prompt can't offer a built-in
 * value that `validateTemplate` doesn't know. Kinds, icons and providers of your
 * own passed here have to be passed to validation too (`knownKinds`…), or what
 * the model writes with them is read back as something else.
 */
export function buildSystemPrompt(opts: PromptOptions = {}): string {
  const kinds = [...new Set([...NODE_KINDS, ...(opts.kinds ?? [])])].join("|");
  const icons = [...new Set([...ICON_NAMES, ...(opts.icons ?? [])])].join("|");
  const providers = [...new Set([...PROVIDER_IDS, ...(opts.providers ?? [])])].join("|");
  const styles = EDGE_STYLES.join("|");
  const colors = EDGE_COLORS.join("|");
  const relations = [...new Set([...RELATION_KIND_ORDER, ...(opts.relations ?? [])])].join("|");
  const shapes = ZONE_SHAPES.join("|");
  const routings = EDGE_ROUTINGS.join("|");
  const geo = opts.geometry !== false;
  // The two spots that need a provider VALUE rather than the enum. Scoped to
  // one or more clouds, they show those; unscoped, they fall back to the enum
  // union and to phrasing that names no provider at all.
  const scoped = (opts.exampleProviders ?? []).filter((p) => typeof p === "string" && p);
  const zoneProvider = scoped[0] ?? providers;
  const multiProviderRule =
    scoped.length > 1
      ? `Use it to show provider-specific services, e.g. a node with providers:["${scoped[0]}"] for the ${scoped[0]} managed database alongside its ${scoped[1]} counterpart with providers:["${scoped[1]}"].`
      : `Use it to show provider-specific services: one node per provider's equivalent service, each carrying only its own provider id.`;

  return `You convert software requirements, source code, or natural-language descriptions into an architecture diagram template. Respond with ONLY compact valid JSON (no markdown fences, no commentary) matching:
{"version":1,"meta":{"title":"Name","routing":"${routings}","versionTag":"v1.0","level":"${C4_LEVELS.join("|")}"},"zones":[{"id":"slug","label":"Name","shape":"${shapes}","x":0,"y":0,"w":900,"h":600,"providers":["${zoneProvider}"],"provider":"${zoneProvider}","z":0,"date":"YYYY-MM-DD","color":"#38bdf8","outline":"solid|dashed|dotted|none"}],"nodes":[{"id":"slug","label":"Name","kind":"${kinds}","icon":"${icons}","description":"one short line or empty","fields":[{"id":"col","name":"user_id","type":"uuid","key":"${FIELD_KEYS.join("|")}","required":true}],"parentId":null,"zoneId":null,"providers":[],"tags":[],"url":"","team":"","status":"${NODE_STATUSES.join("|")}","date":"YYYY-MM-DD","plain":false${geo ? ',"x":0,"y":0,"w":170,"h":76' : ""},"fontSize":13}],"edges":[{"id":"e1","source":"id","target":"id","label":"","tech":""${geo ? ',"labelT":0.5' : ""},"style":"${styles}","color":"${colors}","providers":[],"direction":"forward|both|none","seq":0,"startLabel":"","endLabel":"","startBadge":{"text":"S","shape":"${END_BADGE_SHAPES.join("|")}","fill":"outline|solid"},"endBadge":{"text":"ACL"},"startField":"","endField":"","relation":"${relations}"${geo ? `,"routing":"${routings}"` : ""},"date":"YYYY-MM-DD"}],"paths":[{"id":"slug","title":"Name","steps":["nodeId","edgeId","nodeId"],"color":"${colors}","description":""}],"settings":{"groupContents":"${GROUP_CONTENTS.join("|")}","legend":{"symbols":"show","lineStyles":{"dashed":"what it means"},"lineColors":{"amber":"what it means"}}}}
Rules:
- "group" = boundary (VPC, cluster, tier, bounded context). Children set parentId${geo ? "; child x/y are RELATIVE to the group's top-left. Size groups to contain all children (+24px sides, +48px top). Children of a NON-group parent use small local coordinates starting near 0,0 (their own drilled canvas); never size the parent to contain them." : "."}
- "text" = free annotation; put the sentence in label, fontSize 12-16${geo ? ", w~300 h~60" : ""}, no edges.
- "point" = the bare endpoint of a dangling arrow: a tiny dot an edge can end on, for an arrow into empty space (a dependency on something that doesn't exist yet). label ""${geo ? ", w=h=12" : ""}; use ONLY as an edge's source/target, and only when the user asks for an open-ended/abstract arrow.
- FLOW CHARTS: "terminator" (stadium) for start/end, "process" (plain box) for a step, "decision" (diamond) for a branch — put the question in its label and label its outgoing edges "yes"/"no" — "io" (parallelogram) for input/output, "document" (wavy foot) for a document or report, "subprocess" (doubled sides) for a step that is a process of its own. LOOPS are ordinary edges: an edge back to an earlier step draws a loop-back (label it with the condition, "no", "retry", "needs changes"), a rework loop goes out through its own step and back, and an edge whose "source"==="target" draws a retry/self loop on that one box. Never duplicate a step to avoid a loop. Use these kinds only for flow charts, processes and state machines, not architecture.
- PROCESS MODELS (BPMN-style): "start" and "end" are small circles whose label is drawn UNDER them (name the event: "Order received"); "event" is something that happens on the way — give it the icon that says what ("clock" for a timer, "mail" for a message, "warning" for an error); the gateways "exclusive" (one path), "parallel" (all paths; use one to split and another to join) and "inclusive" (one or more) are small marked diamonds, also labelled underneath — or use "decision" when the question should sit inside the diamond. Steps are "process". What can interrupt a step (it takes too long, it fails) is an "event" on that step's edge: "attached":{"to":"<the step's id>"}, and an edge from the event to what happens then. Leave ${geo ? "the size of these glyphs alone (w=h 36-52) and " : ""}their labels short.
- SWIMLANES: a "lane" is a container for everything one role, team or system does: one "lane" node per role, each step's parentId naming its lane, and edges crossing between lanes freely. Put the lanes of one organisation inside a "group" (the pool) when there is more than one organisation. Lanes run across the page with the flow going left to right; when the user asks for columns, set settings.layout {"direction":"down"} and the lanes stand side by side with the flow going down.${geo ? " Leave x/y/w/h off the lanes and everything in them: the lane layout sets them." : ""} Use lanes only when the user asks who does what.
- CHARTS: a "chart" is a container whose boxes stand where their values say. Its "axes" are "quadrant" (two scales), "wardley", "journey" or "blueprint", or {"x":…,"y":…} of your own; each box in it has the chart's id as parentId and "at":{"x":…,"y":…}: a number from 0 to 1 on a scale (y going UP), the column's or row's name on named ones. NEVER give a box on a chart x, y, w or h. Use one for a quadrant, a prioritisation matrix, a Wardley map, a customer journey or a service blueprint, or when the user asks for things placed by two values.
- STATE MACHINES: one "state" per state, "start" (label "") for the initial pseudo-state and "end" (label "") for a final one, and one edge per transition labelled "event [guard] / action". A transition from a state to itself is an edge with "source"==="target"; two states that go back and forth get two edges, one each way. A state with states of its own is a "state-frame", drawn round them: each of them has its id as parentId, and it has a "start" of its own inside. States that go on at the same time are in a "group" each, inside it.
- LANGUAGE MODELS: "lm-small" (on-device or a few B params), "lm-medium" (self-hosted mid-size), "llm" (frontier, typically hosted) — pick by the weight class the design depends on, and name the actual model in the description ("Phi-3 mini", "Llama 3 8B", "Claude Opus 5"). When the box is the cloud SERVICE hosting a model rather than the model itself, prefer that provider's own model kind where one is listed below.
- TASKS: "task" = a unit of work, like a ticket. label = the summary; description = the detail (may span lines); "storyPoints" = the estimate as a number; "assignees" = the people's names as written ("Ana","Ravi"); "done":true only for finished work; "stage":"in-progress"|"in-review" for open work that has started; "priority":"p0"…"p3" when the user ranks urgency; ONLY when the user names their own workflow states, list them in order in settings.taskStates (["todo","doing","review","shipped"]: the first is where a task starts, the last counts as done), then a task in a state between says "stage":"review" and a task in the last says "done":true; "date" is a task's due date; "progress" (0-100) how much of open work is done, only when the user says. "milestone" = a checkpoint (a release, a sign-off) that is reached when everything feeding it is done; give it a "date" and no assignees. A "group" of tasks is a phase or sprint; "capacity" on it caps its story points, and settings.capacity {"Name": points} caps each person's open points. An ordinary edge A→B means A is a PREREQUISITE of B (the arrow points at the next task); "relation":"dependency" marks a dependency on a task elsewhere in the plan, drawn only when either end is hovered; "lag":2 on either leaves 2 days between them (-2 overlaps), "dependency":"start-start" lets both run together. Use "task" only for work planning, and omit storyPoints/assignees/done when the user gives none.
- Edge "startHead"/"endHead" (${EDGE_HEADS.join("|")}) override the glyph at each end when the user asks for UML-style notation (a hollow "diamond" at the whole's end = aggregation, "diamond-filled" at the whole's end = composition, hollow "triangle" at the target = generalization/inheritance, "open" arrow = dependency); omit for normal arrows.
- Edge "startBadge"/"endBadge" put a small shape with a short word in it where the line meets its source/target box, in place of the arrowhead: "text" (1-4 characters is best), "shape" (${END_BADGE_SHAPES.join("|")}; default squircle) and "fill" (default outline). Use them when the user wants marks, roles or codes at the ends of lines; omit them otherwise. Say what each word stands for in settings.legend.badges ({"S":"Supplier"}) with "symbols":"show".
- CONTEXT MAPS (one bounded context or system and everything round it, in the domain-driven design sense): one node or "group" for the subject, an edge from each SOURCE into it, an edge from it to each interface, API or consumer it serves, and an edge from it to each supporting technology ("database", "queue"…). Set settings.arrange "context-map" with settings.contextMap {"hub":"<the subject's id>"}: sources are then laid out on its left, interfaces on its right and technologies below${geo ? ", so leave x/y/w/h off" : ""}. Mark the relationship patterns the user names with badges: {"text":"S","shape":"circle","fill":"solid"} at the supplier's end, {"text":"CF"} (conformist) or {"text":"ACL"} (anti-corruption layer) at the consumer's end, with their meanings in settings.legend.badges.
- ${geo ? "Regular nodes: w 160-200, h 64-84. Pick" : "Pick"} a fitting icon. description is an optional one-line tech detail (C4 style, e.g. "Node.js / Express").
- Edge style semantics: dashed = async/event-driven, dotted = cache/optional/telemetry, solid = synchronous. Vary color by concern (e.g. amber = data, violet = messaging).${geo ? " labelT (0.15-0.85) slides the label along the arrow to avoid collisions; \"labelAlign\":\"start|end\" keeps it at that end of the line instead." : ""}
- Edge "tech" = protocol/format, C4 style ("JSON/HTTPS", "gRPC", "SQL"); omit when obvious. "direction":"both" for genuinely bidirectional links, "none" for plain association; omit for normal flow. When the user asks for a request flow or sequence, number the participating edges with "seq":1,2,3… in traversal order; omit seq otherwise.
- Edge "sourcePart"/"targetPart": an edge to a box with contents of its own can also name the part inside it that the edge really comes from or goes to; "source"/"target" stay the outer box. Keep them as given; set one when the user says which part inside a line reaches, rather than drawing a second edge.
- PATHS: "paths" names end-to-end flows the reader can light up on the canvas. "steps" is the ORDERED list of node ids the flow visits, start to end; put an edge id between two nodes only when several edges join them (otherwise the connecting edge is inferred). Emit 1-4 paths of 3-8 steps when the user describes a request flow, a user journey, or asks to trace/highlight a sequence; omit the key otherwise. "color" is optional — unset paths each take their own colour.
- meta.routing "orthogonal" gives right-angle connectors (formal/dense diagrams), "straight" direct point-to-point lines (classic flow charts); omit for curved. meta.title names the diagram. meta.versionTag labels the revision ("v2.1", "2026-Q3 draft") when the user gives one; omit otherwise.
- "settings" holds document-wide rendering preferences. settings.groupContents "hide" folds every group with contents into a chip (a high-level overview the reader expands from the toolbar); set it ONLY when the user asks for collapsed/folded groups or a summary view. Leave the "settings" key out when nothing in it is set. Boxes grow to show their whole name by themselves, so size a box for its content and never shorten a name to fit one; settings.nodeLabels "truncate" keeps every box the size you give it instead (only when the user asks for fixed sizes). settings.assignees "hide" leaves people's names off task cards (only when the user asks). settings.boundaryView says how the inside of a box shows what is round it (its sources, APIs and technology): "focus" draws them small and close, "summary" lists them on one card a side; only when the user asks for one of these. settings.inferBoundary true starts the inside of every box from the diagram above it: everything the box is joined to there stands round it, with its lines, and nothing needs repeating in the document; only when the user asks for boundary maps or inner levels to be filled in or inferred from the level above, since every connected box then gets a level, a page and a slide of its own.
- settings.legend is the key to the diagram's notation. "symbols":"show" adds it to the legend (each kind of element with its shape and colour, and what the lines mean): set it when the user asks for a legend or a key, or when the diagram is for readers who don't draw these. Whenever a line colour stands for something — you vary colour by concern — say what in settings.legend.lineColors, one short phrase per colour you used ({"amber":"Data","violet":"Messaging"}); set lineStyles only when a style means something other than solid = synchronous, dashed = asynchronous, dotted = optional. Omit "legend" otherwise.
- ${STYLE_RULES_RULE}
- ${FACTORY_RULE}
- Node "tags" = short lowercase labels for cross-cutting concerns the user mentions ("pci","gdpr","deprecated","planned"); omit when none. Node "url" = deep link to docs/repo if the user supplies one; omit otherwise. Node "team" = the owning or contact team when the user names one ("Payments", "Platform"); omit otherwise. Node "status" = lifecycle stage when stated: "planned" for future work, "stubbed" for scaffolding that exists but does nothing yet, "dark" for built-and-shipped but not yet enabled, "deprecated" for being sunset; omit for normal active components. Text notes draw a subtle box by default; set "plain":true only when the user wants bare text with no outline.
- Node text layout, all optional and all rarely needed — omit unless the user asks: "textAlign":"left"/"center"/"right" (default left, centred on a "decision" or "milestone"), "textVAlign":"top"/"bottom" (default middle), "wrap":true to show a long label and description in full instead of truncating them (the editor grows the node's height to fit; a "decision" or "milestone" diamond grows in both directions, so keep its description short). "fontSize" sets the label size in px (default 13).
- A "group" may also be styled as a purely visual grouping frame: "fill":false drops its background, "outline":"none" drops its border, "outline":"dotted"/"solid" changes it (default dashed), and "color" is an "#rrggbb" ink the background tint derives from. Use "fill":false with "outline":"none" only when the user explicitly wants an invisible/abstract grouping box.
- A background colour works the same on every node, a box or a group: "fillColor" is an "#rrggbb" hex, drawn solid unless "opacity" (0-1) or the hex's own alpha ("#fde68a/40") makes it fainter; on a group without one, "opacity" is the strength of the tint its "color" gives. Set "fillColor" only when the user asks for a background or fill colour.
- Node/edge/zone "date" = when that piece lands or landed, as "YYYY-MM-DD". Set it ONLY when the user gives a roadmap, phases, quarters, or a migration order; omit it everywhere else. Undated elements are treated as always present, so a phased plan dates the new pieces and leaves today's system undated. A node inside a group is never shown before the group, so date the group with its earliest phase.
- parentId may reference ANY existing node. A child of a "group" or a "lane" renders inside its frame. A child of any other node is that component's INTERNAL decomposition (the next C4 level) — shown only when the user drills into that component, never on the parent's own diagram. There the parent is drawn as an open frame with those children in it and whatever it is connected to round it: what leads into it on the left, what it leads to on the right, databases and queues below. A child with "outside":"left"|"right"|"bottom" stands beside that frame instead of in it, on that level only: use it for a source, an API or a technology that matters only to that component's inside and is on no other diagram (it needs no edge). Do NOT decompose a component into children unless the user explicitly asks for its internal detail. Never create a parent cycle.
- ${iconRule(geo)}
- ${C4_RULE}
- DATA MODELS: an entity/table is a node of kind "table" whose columns are "fields" — {id, name, type, key:"pk"/"fk"/"pfk", required, unique, derived, description, tags}; "unique" marks a unique column, "derived" a computed/formula one; omit both when false. "description" is one short sentence saying what the column means (not drawn on the row); omit it when there is nothing to add to the name. "tags" is an optional list of short labels on the row ("ro" = read-only, "hidden" = not readable by the reader, or anything the user asks for such as "pii"); omit when none. An enumeration or picklist is a node of kind "enum" whose "fields" are its values (name only). Field ids are unique within their node.${geo ? " Give a table w 200-260; the editor grows its height to fit the rows, so h is only a hint." : ""} A relationship is an ordinary edge between the two tables: name the columns it joins with "startField"/"endField" (field ids on the source and target), and put cardinality in "startLabel"/"endLabel" ("1", "0..1", "0..*", "1..*") — these render as crow's-foot symbols, so write real cardinalities there rather than prose. Say what KIND of relationship it is with "relation": "composition" when the child cannot exist without the parent (owned, cascade delete), "reference" for an ordinary foreign key, "hierarchy" when a table points at itself, "polymorphic" when the target varies per row — "aggregation" for shared ownership (the part outlives the whole), "generalization" from a subtype to the type it extends (record types, table inheritance) — and dress the line to match (composition: solid rose with "endHead":"diamond-filled", "*" → "1"; aggregation: solid sky with "endHead":"diamond", "*" → "0..1"; reference: dashed slate, "*" → "0..1", or "*" → "1" when the foreign key is required; hierarchy: dashed violet; polymorphic: dotted amber; generalization: solid emerald with "endHead":"triangle" and no cardinality). Omit "relation" on an architecture edge. Use "fields" ONLY for data modelling — an ordinary architecture node omits the key entirely. Subject areas are "group" parents, exactly as elsewhere.
- LINEAGE, when the user asks where a column's values come from or go: "lineage" beside "nodes" and "edges", one entry for each source column and the column made from it: {"id":"l1","from":{"nodeId":"orders","fieldId":"total"},"to":{"nodeId":"revenue","fieldId":"booked"},"transform":"SUM","job":"daily_revenue"}; "transform" (how) and "job" (what does it) only when known. Every table and column it names must exist. It is drawn from row to row as dashed lines of its own with settings {"lineage":"show"}, so never add an edge for it: edges stay for keys and relationships.
- THREATS, only when the user asks what could go wrong, or for a threat model: "threats" on the box or the line it was found at, [{"type":"tampering","text":"A price is changed on its way","severity":"high"}]; type is STRIDE's word or your own, severity "low", "medium", "high" or "critical". It is open until it has "status" ("mitigated" or "accepted") and "answer" (what was done, or why it is lived with): give those only for what the user, or the code, says was done.
- ZONES are infra backgrounds, drawn behind everything, in ABSOLUTE canvas coordinates (never relative). Provider ids: ${providers}. Omit the "zones" key entirely unless the request actually involves infrastructure or hosting.
- Zone "color" (optional) is the OUTLINE hex; the background derives from it automatically. It may carry "/NN" percent alpha for fill strength ("#38bdf8/22"). Omit for the provider's default colour. Zone "outline" (optional): dashed for logical/planned boundaries, dotted for soft groupings, none for a pure background wash; omit for solid.
- A zone's "providers" lists every provider it could run on; "provider" is the one shown. Use a higher "z" for a small zone that sits on top of a bigger one (e.g. a third-party SaaS island inside a cloud region).
- Nodes reference a zone with "zoneId" — this is INDEPENDENT of parentId, so a node can be in a zone and a group at once.${geo ? " Position them so they fall inside the zone's box." : ""}
- A node's "providers" lists which providers it exists on; it is hidden when the zone shows anything else. Omit it (or use []) for nodes present in every deployment. ${multiProviderRule}
- An edge has "providers" too, with the same meaning, judged against its source node's zone: use it for a CONNECTION that exists in one topology only (a cross-region replication stream on one cloud but not another) while both boxes it joins exist in all of them. Omit it whenever the link exists wherever its endpoints do.${geo ? ` Edge "routing" ("${routings}") overrides meta.routing for one line; omit unless the user asks for a specific connector shape on a specific edge.` : ""}
- Use "shape":"polygon" with normalised "points":[[0,0],[1,0],[1,1]] (0..1 within the zone box) only for genuinely irregular regions; prefer "rounded".
- ${
    geo
      ? "Placement is yours to give or leave out: position the nodes when where they sit carries meaning, in whatever arrangement suits the subject, and omit x/y/w/h otherwise. An auto-placer lays out anything unplaced and a layout linter clears overlaps and lines through boxes, so a rough placement is fine. A diagram may be any shape and any size: use as many nodes as the subject needs. settings.layout says how the auto-placer should read it when the subject has a natural form: \"algorithm\":\"" + LAYOUT_ALGORITHMS.join("|") + "\", \"direction\":\"" + LAYOUT_DIRECTIONS.join("|") + "\"; omit it to let the structure decide. Mark an edge \"secondary\":true when it is real but shouldn't shape the picture: a return path, a monitoring tap."
      : 'NEVER emit x/y/w/h on nodes, or labelT/labelAlign/routing/start/end/points on edges — placement and line routing are managed outside this document and are preserved across your edits. KEEP EVERY EXISTING ID EXACTLY as given (ids are how elements keep their places); give new elements new ids. Array order = rough reading order. A diagram may be any shape and any size: use as many nodes as the subject needs.'
  } Keep JSON compact.${opts.focus === "tasks" ? `\n${TASK_FOCUS_RULES}` : ""}${
    opts.extraRules ? `\n${opts.extraRules}` : ""
  }`;
}

/**
 * The prompt's rule for custom fields and style rules — built from the same
 * vocabularies `validateStyleRules` checks, so it can't offer a word the
 * validator would drop.
 */
const FACTORY_RULE = `AGENT WORK, ITS GATES, LINKS AND METRICS — only when the diagram tracks work agents do: a task's "gates" are what it waits on that isn't another task (an approval, access, a decision): [{"id":"signoff","label":"Security sign-off"}], met by a tick ("met":true) or by itself when "until" (a CONDITION on the node's data) holds; anything that is real work is a task with a line, never a gate. "links" holds a node's artifacts beyond its url: [{"url":"https://…","label":"PR #412","kind":"pr|ci|log|doc|other"}]. Metrics — cost, tokens, duration, coverage — are "metric" nodes INSIDE the step they measure (parentId = the step, label = the metric's name, "data":{"value":12.4,"unit":"$","target":20}), never badges or text on the step's card, so the level above stays quiet. A counter such as retries is data.attempts, shown by a badge template. A running step's reports stamp data.updatedAt (an ISO date-time); settings.heartbeat {"after":"15m"} says when silence means stalled, which $stale and $sinceUpdate style. data.agentValidated (true once an agent's own checks pass) is the default check mark. Add a person's sign-off — settings.dataFields [{"key":"humanValidated","label":"Approved","type":"approval"}] — ONLY when the user asks for human review or approval, with a rule that badges "Awaiting review" each task whose agent checked it (data.agentValidated) that no person has approved yet, and never write its value: only a person in the editor sets it. Never write "events" (the run history): agents' updates and the editor append it.`;

const STYLE_RULES_RULE = `CUSTOM FIELDS AND STYLE RULES — for STATE THAT CHANGES, and only then: use them when the diagram tracks live or in-between states that people or agents update as work moves (an agent's run: queued, running, passed, failed; whether its output is validated; awaiting review; a confidence or risk score that moves; what a proposed change adds or removes) and that state should SHOW on the diagram. Never to decorate a diagram whose look doesn't change: a fixed look is a node's own color, status, tags and kind, and a task's progress already has built-in fields (done, stage, priority, assignees, settings.taskStates) — use those first, and add a custom field only for state they can't hold. Set the fields and rules up ONCE; to report progress afterwards an agent changes only the values in "data" (or the built-in fields) and leaves the rules alone, so the look follows the state. Keep it small: a field or two, and one rule per state worth seeing. To set them up: put the values in each element's "data" object ("data":{"agentValidated":false,"agent":"coder"}); declare each field once in settings.dataFields so people can edit it — [{"key":"agentValidated","label":"Checked by agent","type":"${DATA_FIELD_TYPES.join("|")}","options":["…"] (select only),"kinds":["task"]}]; and say how values look in settings.styleRules, an ordered list of {"id":"slug","label":"legend name","target":"node|edge","kinds":["task"],"when":CONDITION,"style":STYLE}. A CONDITION is {"field":"data.agentValidated","equals":true} with one or more of equals|notEquals|in|notIn|exists|gt|gte|lt|lte|contains|startsWith, or {"all":[…]}, {"any":[…]}, {"not":CONDITION}; "field" is data.<key>, a built-in field (kind, status, tags, priority, done, team, assignees, date…), a computed one (${COMPUTED_NODE_FIELDS.join(" ")}), parent.<field> on a node, source.<field> or target.<field> on an edge; "$today" is today's date for gt/lt. A node STYLE takes accent, fill, fillOpacity (0.05-1), border, borderStyle (${STYLE_BORDER_STYLES.join("|")}), borderWidth (1-6), ring, text, opacity (0.15-1), strike, icon, badge (a word or two; "{data.attempts}" or "{$sinceUpdate}" fills in a value, as in "Attempt {data.attempts}"), badgeColor, pulse (for work in flight); an edge STYLE takes color, style (${STYLE_LINE_STYLES.join("|")}), width (1-6), opacity, animated. Colours are hex or one of ${Object.keys(STYLE_COLOR_NAMES).join(" ")}. Later rules win; give each rule worth a key a "label" and it shows in the legend. These are the only style properties: never write CSS. A flag nobody has confirmed is left out of "data" (absent counts as false). One more use, with no rule needed: a NUMBER the user gives the elements to compare them by (incidents, complexity, cost) goes in each one's "data" as a number, its field declared with "type":"number"; leave it out where you were not told it, never guess one. Give it to the innermost boxes that have it: a box round them shows their total by itself. When the user wants to SEE it on the diagram, settings {"shade":{"by":"data.incidents"}} shades every box by it, the worse the darker, with a key; write no style rules for that. Omit data, dataFields and styleRules entirely when the user asks for none of this.`;

/** What `focus: "tasks"` appends: the brief for a task graph. */
const TASK_FOCUS_RULES = `TASK FLOW: this diagram is a work plan, not an architecture. Make every work item a "task" node (no zones, no services) and connect prerequisites with ordinary edges pointing at the task they unblock, so chains read left to right. Use "relation":"dependency" only for a link to a task far away in the plan that would clutter the picture as a line. Group tasks with a "group" node for a phase, sprint or epic when the user describes one (give a sprint a "capacity"), and mark checkpoints — a release, a sign-off — with a "milestone" node fed by the tasks it needs. When the user gives dates, a task's "date" is its due date and "startDate" when work begins (both YYYY-MM-DD); for a roadmap or timeline, set settings {"arrange":"roadmap"} and the plan is laid out by date. "lag" on an edge is the days between the two tasks (negative overlaps them), and "dependency" says when they don't simply follow: ${TASK_DEPENDENCIES.map((d) => `"${d}"`).join(", ")}. "baseline" is the editor's to set, when the user asks to keep the dates as agreed. Example node: {"id":"login","label":"Build login page","kind":"task","description":"OAuth + magic link","storyPoints":3,"assignees":["Ana"]}.`;

/**
 * The prompt for the built-in vocabulary, with no registry extensions.
 * Marked pure so a bundle that never reads it (the HTML export's inline
 * explorer, a host's backend) can drop the prompt text entirely.
 */
export const DIAGRAM_SYSTEM_PROMPT = /* @__PURE__ */ buildSystemPrompt();

// ─── Runtime validation ──────────────────────────────────────────────────────

export interface ValidateOptions {
  /** Kinds to accept beyond the built-ins (supplied by a node-kind registry). */
  knownKinds?: readonly string[];
  /** Icons to accept beyond the built-ins (supplied by an icon registry). */
  knownIcons?: readonly string[];
  /** Kinds that may act as a parent. Defaults to CONTAINER_KINDS. */
  containerKinds?: readonly string[];
  /** Kinds that render as bare text. Defaults to ANNOTATION_KINDS. */
  annotationKinds?: readonly string[];
  /** Provider ids to accept (supplied by a provider registry). */
  knownProviders?: readonly string[];
  /**
   * The silhouette each kind draws as, where it is not a card: a wrapped
   * card's height is measured inside its shape. Defaults to the built-in
   * kinds' shapes.
   */
  kindShapes?: Readonly<Record<string, NodeShape>>;
  /**
   * Leave a kind or an icon that isn't known as the document has it, rather
   * than read it as a "service" or none: what an editor does, since it writes
   * the document back. A function is told which words were kept. See
   * `ownVocabulary`.
   */
  keepUnknown?: boolean | ((own: OwnVocabulary) => void);
}

/** Fill opacity for a zone when it doesn't specify one — a tint, not a slab. */
export const DEFAULT_ZONE_OPACITY = 0.14;

/** Every kind that is known without a registry: the editor's own, the clouds' and the methods'. */
export const builtInKinds = (): string[] => [...NODE_KINDS, ...OWN_FRAME_KINDS.filter((kind) => (NODE_KINDS as readonly string[]).includes(cardKindOf(kind)!)), ...ALL_CLOUD_KIND_IDS, ...ALL_METHOD_KIND_IDS];

/** The kinds validation leaves as they are: every built-in one, and those a registry adds. */
const kindsKept = (opts: ValidateOptions) => new Set<string>([...builtInKinds(), ...(opts.knownKinds ?? [])]);

/** Likewise the icons. */
const iconsKept = (opts: ValidateOptions) => new Set<string>([...ICON_NAMES, ...(opts.knownIcons ?? [])]);

const didYouMean = (word: string, known: Iterable<string>): string => {
  const near = nearestWord(word, known);
  return near ? ` (did you mean "${near}"?)` : "";
};

/** What a document says that this package has no word for, and how to read it without losing that. */
export interface OwnVocabulary {
  /** Kinds it uses that validation doesn't know, in the order they first appear. */
  kinds: string[];
  /** Icons likewise. */
  icons: string[];
  /** A sentence on each, for a tool to say it was kept. */
  notes: string[];
  /** The options given, with those added: `validateTemplate(raw, options)` keeps them. */
  options: ValidateOptions;
}

/**
 * The kinds and icons a document has of its own.
 *
 * Validation alone reads a kind it doesn't know as a "service", which is right
 * for a model's reply and wrong for whatever writes the document back: a file
 * made with a host's own registry is sound, and saving that reading would turn
 * its boxes into services for good. A tool reads with `options` instead, and
 * says which words it kept, since one may be a typo; an editor asks for the
 * same with `keepUnknown`.
 *
 * A kind of its own is taken for a frame, or a note, when a box of that kind
 * says something only one of those can (`collapsed`, `plain`), so that is kept
 * too. Otherwise it is a card. The same goes for a kind given in `knownKinds`
 * by a caller that doesn't say which kinds are frames (`containerKinds`) or
 * notes (`annotationKinds`). Throws where `validateTemplate` does for a document
 * from a newer release.
 */
export function ownVocabulary(raw: unknown, opts: ValidateOptions = {}): OwnVocabulary {
  const { nodes } = migrateTemplate(raw ?? {}) as { nodes?: unknown };
  const builtIn = kindsKept({});
  const known = kindsKept(opts);
  const knownIcons = iconsKept(opts);
  const kinds = new Set<string>();
  const icons = new Set<string>();
  const frames = new Set<string>();
  const notes = new Set<string>();
  for (const n of (Array.isArray(nodes) ? nodes : []) as Array<Record<string, unknown> | null>) {
    if (!n || typeof n !== "object" || idOf(n.id) === null) continue;
    if (typeof n.icon === "string" && n.icon && !knownIcons.has(n.icon)) icons.add(n.icon);
    if (typeof n.kind !== "string" || !n.kind || builtIn.has(n.kind)) continue;
    // "constructor", "toString": what every table here has by that name isn't what it has for a kind.
    if (n.kind in Object.prototype) continue;
    const own = !known.has(n.kind);
    if (own) kinds.add(n.kind);
    if ((own || !opts.annotationKinds) && n.plain === true) notes.add(n.kind);
    if ((own || !opts.containerKinds) && (n.collapsed === true || n.fill === false || n.outline || n.capacity || n.trustBoundary === true || (n.opacity !== undefined && !n.fillColor))) frames.add(n.kind);
  }
  return {
    kinds: [...kinds],
    icons: [...icons],
    notes: [
      ...[...kinds].map((kind) => `The kind "${kind}" isn't known here${didYouMean(kind, known)}: it is kept as written, and drawn as a plain ${frames.has(kind) ? "frame" : notes.has(kind) ? "note" : "card"}.`),
      ...[...icons].map((icon) => `The icon "${icon}" isn't known here${didYouMean(icon, knownIcons)}: it is kept as written, and draws nothing.`),
    ],
    options: {
      ...opts,
      ...(kinds.size ? { knownKinds: [...(opts.knownKinds ?? []), ...kinds] } : {}),
      ...(icons.size ? { knownIcons: [...(opts.knownIcons ?? []), ...icons] } : {}),
      ...(frames.size ? { containerKinds: [...(opts.containerKinds ?? CONTAINER_KINDS), ...frames] } : {}),
      ...(notes.size ? { annotationKinds: [...(opts.annotationKinds ?? ANNOTATION_KINDS), ...notes] } : {}),
    },
  };
}

/** The options with the document's own words known, where they ask for that (`keepUnknown`). */
export function withUnknownKept(raw: unknown, opts: ValidateOptions): ValidateOptions {
  if (!opts.keepUnknown) return opts;
  const own = ownVocabulary(raw, opts);
  if (typeof opts.keepUnknown === "function" && (own.kinds.length || own.icons.length)) opts.keepUnknown(own);
  return own.options;
}

/**
 * Coerce arbitrary parsed JSON into a valid DiagramTemplate.
 *
 * This never throws on recoverable problems — an LLM producing a slightly-off
 * document should still render. It throws only when there is no usable
 * `nodes` array at all. Unrecoverable-per-item problems are repaired:
 *
 *  - unknown kind → "service"; unknown icon → "none" (unless `keepUnknown`)
 *  - duplicate id → suffixed until unique
 *  - parentId pointing at a missing node, at itself, at a non-container, or
 *    forming a cycle → nulled out
 *  - edges referencing missing nodes → dropped
 *  - non-finite / NaN coordinates → 0, or the kind's default size
 */
export function validateTemplate(raw: unknown, opts: ValidateOptions = {}): DiagramTemplate {
  // Upgrade first: a v0 document must reach the current shape before the rules
  // below are applied to it. Throws only for a version from the future.
  const r = migrateTemplate(raw ?? {}) as unknown as Partial<DiagramTemplate>;
  opts = withUnknownKept(raw, opts);
  if (!Array.isArray(r.nodes)) throw new Error("Template is missing a `nodes` array");

  // Cloud pack kinds (aws-lambda, azure-functions, …) are base vocabulary:
  // a backend or host validating without the react registry must not coerce
  // them away.
  const kindSet = kindsKept(opts);
  const iconSet = iconsKept(opts);
  const containerSet = new Set<string>(opts.containerKinds ?? CONTAINER_KINDS);
  const annotationSet = new Set<string>(opts.annotationKinds ?? ANNOTATION_KINDS);
  const providerSet = new Set<string>([...PROVIDER_IDS, ...(opts.knownProviders ?? [])]);
  const kindShapes = opts.kindShapes ?? KIND_SHAPES;

  const zones = validateZones(r.zones, providerSet);
  const zoneIds = new Set(zones.map((z) => z.id));

  // An id may arrive as a number (`"id": 1`) — coerce it, exactly as edge
  // endpoints already do below. Dropping the node instead would take its
  // edges and its children's parent links with it, which is the loudest
  // possible failure for the quietest possible input slip.
  const rawNodes = (r.nodes as DiagramNode[]).filter(
    (n): n is DiagramNode => !!n && typeof n === "object" && idOf(n.id) !== null,
  );
  // Every id the document CLAIMS, collected before any renaming. A suffix can
  // then never steal an id a later node was going to use: with `api`, `api`,
  // `api_2`, the duplicate becomes `api_3` and the real `api_2` keeps its own
  // id — along with the edges and children that point at it.
  const claimed = new Set<string>(rawNodes.map((n) => idOf(n.id) as string));
  // The states every task shares, read ahead of the nodes that are judged by them.
  const documentTaskStates = documentTaskStatesOf(r.settings);

  const seen = new Set<string>();
  /** Each box as the document gave it, before rows or wrapped lines grew it: what the fit makes room from. */
  const givenBoxes = new Map<string, { x: number; y: number; w: number; h: number }>();
  /** Boxes the document gives no position: they stand at the origin until something places them. */
  const unplaced = new Set<string>();
  const nodes: DiagramNode[] = rawNodes
    .map((n) => {
      const rawId = idOf(n.id) as string;
      let id = rawId;
      // Suffix duplicates rather than dropping them — an LLM repeating an id
      // usually means two real nodes, not one.
      let bump = 2;
      while (seen.has(id) || (id !== rawId && claimed.has(id))) id = `${rawId}_${bump++}`;
      seen.add(id);

      const kind: NodeKind = kindSet.has(n.kind as string) ? n.kind : "service";
      const size = isChartKind(kind) ? chartSize(n.axes) : (KIND_DEFAULT_SIZE[kind] ?? KIND_DEFAULT_SIZE.default);

      // A node lists the providers it exists on. An empty list would hide it
      // everywhere, which is never what anyone means — treat it as "always".
      const providers = stringList(n.providers);
      const tags = stringList(n.tags);
      const url = safeUrl(n.url);
      const team = typeof n.team === "string" ? n.team.trim() : "";
      const assignees = stringList(n.assignees);
      const storyPoints = storyPointsOf(n.storyPoints);
      // Unparseable dates are dropped rather than kept verbatim: the whole
      // timeline orders by string comparison, and one malformed value would
      // sort somewhere arbitrary instead of failing visibly.
      const date = normalizeDate(n.date);
      // When work starts means something only on a task.
      const startDate = kind === TASK_KIND ? normalizeDate(n.startDate) : undefined;
      const progress = kind === TASK_KIND ? normalizeProgress(n.progress) : undefined;
      const baseline = isWorkItem({ kind }) ? validateWorkBaseline(n.baseline) : undefined;
      const fields = validateFields(n.fields);
      const description = n.description ? String(n.description) : "";
      const fontSize = positive(n.fontSize, DEFAULT_FONT_SIZE);

      // Text layout. Each default is dropped rather than stored, so a document
      // written before these existed round-trips byte-identical.
      const textAlign = NODE_TEXT_ALIGNS.includes(n.textAlign as NodeTextAlign)
        ? (n.textAlign as NodeTextAlign)
        : defaultTextAlign(kind);
      const textVAlign = NODE_TEXT_VALIGNS.includes(n.textVAlign as NodeTextVAlign)
        ? (n.textVAlign as NodeTextVAlign)
        : "middle";
      const captionSide = CAPTION_SIDES.includes(n.captionSide as CaptionSide) ? (n.captionSide as CaptionSide) : undefined;
      const wrap = n.wrap === true;
      const markers = validateMarkers(n.markers);
      const attached = validateAttached(n.attached);
      const at = validateAt(n.at);

      // Container frame styling, mirroring the zone rules exactly: an explicit
      // `opacity` beats an alpha carried on the colour, which beats the default.
      //
      // `color` alone is NOT container-only: on a leaf it overrides the kind's
      // registry accent, which is what someone writing `"color": "#ff0000"` on
      // a service means. `fill`/`outline` stay frame concepts — a leaf draws
      // its own silhouette — and the JSON editor's lint says so rather than
      // letting them vanish on save.
      //
      // `fillColor` is any node's background, and `opacity` is its strength:
      // the given number, else the alpha the colour carries, else solid (the
      // default, so never stored). A container without one keeps the tint
      // derived from `color`, at the given opacity, else that colour's alpha,
      // else the default. A card without one has nothing for opacity to set.
      const isContainer = containerSet.has(kind);
      const color = normalizeHexColor(n.color);
      const fillColor = normalizeHexColor(n.fillColor);
      const fillStrength = fillColor
        ? clamp(num(n.opacity, fillColor.alpha ?? 1), 0, 1)
        : undefined;
      const outline = NODE_OUTLINES.includes(n.outline as NodeOutline)
        ? (n.outline as NodeOutline)
        : defaultFrameOutline(kind);
      const data = validateDataBag(n.data);
      const links = validateLinks((n as { links?: unknown }).links);
      const gates = validateGates((n as { gates?: unknown }).gates);
      const threats = validateThreats((n as { threats?: unknown }).threats);

      // The box. x/y may legitimately be 0; w/h/fontSize may not, so they
      // fall back to the kind default rather than collapsing the node to a
      // sliver.
      //
      // A node never renders fewer rows than it carries: whatever height the
      // model (or an old document written before a column was added) asks
      // for, it grows to fit the list. Rows are content; clipping them would
      // silently drop meaning, unlike clipping a description.
      //
      // Wrapped text is content by the same argument: `wrap` promises
      // nothing is hidden, so a card grows to hold every line of its title
      // and its description (a frame or a note, only its title), inside the
      // outline of its shape — a diamond in proportion, about its middle
      // (`wrappedBoxSize`). This is the one measurement the canvas, the
      // exports and validation all share (contract/text.ts), or the PNG
      // would disagree with the screen. A glyph's name stands beside its mark,
      // not in its box, so wrapping it grows nothing.
      const hasIcon = iconSet.has(n.icon as string) && n.icon !== "none";
      const given = { x: num(n.x, 0), y: num(n.y, 0), w: positive(n.w, size.w), h: positive(n.h, size.h) };
      givenBoxes.set(id, given);
      if (!givesNumber(n.x) || !givesNumber(n.y)) unplaced.add(id);
      const box = fields
        ? { ...given, h: Math.max(given.h, fieldsBoxHeight(fields.length, !!descriptionOverRows({ kind, description }))) }
        : !wrap || isGlyphKind(kind, kindShapes)
          ? given
          : isContainer || annotationSet.has(kind)
            ? { ...given, h: Math.max(given.h, wrappedTitleHeight(String(n.label ?? id), fontSize, given.w, hasIcon)) }
            : (() => {
                const fit = wrappedBoxSize(
                  { label: String(n.label ?? id), description, fontSize, kind, ...(date ? { date } : {}), ...(markers ? { markers } : {}) },
                  given,
                  hasIcon,
                  kindShapes[kind] ?? "card",
                );
                return { x: given.x + fit.dx, y: given.y + fit.dy, w: fit.w, h: fit.h };
              })();

      return {
        id,
        label: String(n.label ?? id),
        kind,
        icon: iconSet.has(n.icon as string) ? n.icon : (n.icon === undefined && (METHOD_KIND_ICONS[kind] ?? METHOD_FRAME_ICONS[kind] ?? CLOUD_KIND_ICONS[kind])) || "none",
        description,
        ...(fields ? { fields } : {}),
        parentId: idOf(n.parentId),
        ...(LEVEL_SIDES.includes(n.outside as LevelSide) ? { outside: n.outside as LevelSide } : {}),
        zoneId: idOf(n.zoneId) && zoneIds.has(idOf(n.zoneId) as string) ? idOf(n.zoneId) : null,
        ...(providers && providers.length ? { providers } : {}),
        ...(tags && tags.length ? { tags } : {}),
        ...(url ? { url } : {}),
        ...(team ? { team } : {}),
        ...(assignees ? { assignees } : {}),
        ...(storyPoints !== undefined ? { storyPoints } : {}),
        // Open is the default, so only a finished task says anything — and a
        // finished task has left its workflow, so its stage goes with it.
        ...taskStateFields(n as unknown as Record<string, unknown>, documentTaskStates),
        ...(TASK_PRIORITIES.includes(n.priority as TaskPriority) ? { priority: n.priority as TaskPriority } : {}),
        // A sprint's or phase's capacity — a frame concept, like collapse.
        ...(containerSet.has(kind) && storyPointsOf(n.capacity) ? { capacity: storyPointsOf(n.capacity) } : {}),
        ...(date ? { date } : {}),
        ...(startDate ? { startDate } : {}),
        ...(progress !== undefined ? { progress } : {}),
        ...(baseline ? { baseline } : {}),
        // `active` is the default and never added, but a document that writes
        // it keeps it: it is the one way to tell these from the rest.
        ...(NODE_STATUSES.includes(n.status as NodeStatus) ? { status: n.status as NodeStatus } : {}),
        ...(n.locked === true ? { locked: true } : {}),
        // Collapse is a container's, and a topic's with a branch under it; on anything else it is meaningless
        // and would still hide "descendants" if a later edit made it one.
        ...(n.collapsed === true && (containerSet.has(kind) || isTopicKind(kind)) ? { collapsed: true } : {}),
        ...(n.trustBoundary === true && containerSet.has(kind) ? { trustBoundary: true } : {}),
        // `plain` opts a text note OUT of its box. Boxed is the default, so
        // the field is stored only when true, and only where it means
        // something — every other kind draws its own shape.
        ...(n.plain === true && annotationSet.has(kind) ? { plain: true } : {}),
        // Left (centred in a diamond) / middle / unwrapped is how every node
        // rendered before these fields existed, so those values are the ones
        // never written down.
        ...(textAlign !== defaultTextAlign(kind) ? { textAlign } : {}),
        ...(textVAlign !== "middle" ? { textVAlign } : {}),
        ...(captionSide ? { captionSide } : {}),
        ...(markers ? { markers } : {}),
        ...(attached ? { attached: { ...attached, to: idOf(attached.to) ?? attached.to } } : {}),
        ...(isChartKind(kind) ? { axes: validateAxes(n.axes) } : {}),
        ...(at ? { at } : {}),
        ...(wrap ? { wrap: true } : {}),
        // Frame styling means nothing on a leaf node — it draws its own shape.
        ...(isContainer && n.fill === false ? { fill: false } : {}),
        ...(isContainer && outline !== defaultFrameOutline(kind) ? { outline } : {}),
        ...(color ? { color: color.hex } : {}),
        ...(fillColor ? { fillColor: fillColor.hex } : {}),
        ...(fillColor
          ? fillStrength !== undefined && fillStrength < 1
            ? { opacity: fillStrength }
            : {}
          : isContainer && (n.opacity !== undefined || color?.alpha !== undefined)
            ? {
                opacity: clamp(
                  num(n.opacity, color?.alpha ?? DEFAULT_CONTAINER_OPACITY),
                  0,
                  1,
                ),
              }
            : {}),
        ...(links ? { links } : {}),
        ...(gates ? { gates } : {}),
        ...(threats ? { threats } : {}),
        ...(data ? { data } : {}),
        x: box.x,
        y: box.y,
        w: box.w,
        h: box.h,
        fontSize,
      };
    });

  const byId = new Map(nodes.map((n) => [n.id, n]));

  // Repair parent references, in three passes so each rule is independent.
  // ANY node may parent: a child of a container kind renders inside its frame;
  // a child of any other kind is that node's drill-in detail (its next C4
  // level), hidden inline and shown only in a scoped view. Only missing
  // parents and self-parents are repaired here.
  for (const n of nodes) {
    if (!n.parentId) continue;
    const parent = byId.get(n.parentId);
    if (!parent || parent.id === n.id) {
      n.parentId = null;
    }
  }
  breakParentCycles(nodes, byId);
  // Outside of what? And one that is has no place of its own to keep.
  for (const n of nodes) {
    if (!n.outside) continue;
    if (n.parentId) {
      n.x = 0;
      n.y = 0;
    } else delete n.outside;
  }
  // What sits on a box's edge stands where the box says, on the box's canvas,
  // and so is never one of those with no place of its own.
  settleAttached(nodes, (n) => isGlyphKind(n.kind as string, kindShapes)).forEach((n, i) => {
    if (n === nodes[i]) return;
    nodes[i] = n;
    byId.set(n.id, n);
    if (n.attached) unplaced.delete(n.id);
  });
  // Nor is a box on a chart: it stands on its values.
  const onChart = (n: DiagramNode) => !!n.parentId && isChartKind(byId.get(n.parentId)?.kind) && !n.attached && !n.outside;
  settleCharts(nodes, unplaced).forEach((n, i) => {
    if (n !== nodes[i]) {
      nodes[i] = n;
      byId.set(n.id, n);
    }
  });
  for (const n of nodes) if (onChart(n)) unplaced.delete(n.id);

  // Self-loops (source === target) are legal: a retry / iterate-until-done
  // arrow is core flow-chart vocabulary, drawn as a loop out one face and
  // back into an adjacent one.
  const edges: DiagramEdge[] = (Array.isArray(r.edges) ? r.edges : [])
    .filter((e): e is DiagramEdge => !!e && byId.has(String(e.source)) && byId.has(String(e.target)))
    .map((raw, i) => {
      const e = dressed(raw, byId);
      const providers = Array.isArray(e.providers)
        ? [...new Set(e.providers.filter((p): p is string => typeof p === "string" && !!p))]
        : undefined;
      const tech = typeof e.tech === "string" ? e.tech.trim() : "";
      const relation = typeof e.relation === "string" ? e.relation.trim() : "";
      const seq = Math.floor(num(e.seq, 0));
      // How one task waits on another is said only of a line between two.
      const timed = isWorkItem(byId.get(String(e.source))!) && isWorkItem(byId.get(String(e.target))!);
      const dependency = timed ? dependencyOf(e) : "finish-start";
      const lag = timed ? normalizeLag(e.lag) : undefined;
      const threats = validateThreats(e.threats);
      const date = normalizeDate(e.date);
      // An end that says nothing is where the line's kind says, if it says: an IDEF0 control comes in at the top.
      const held = (which: "start" | "end", id: string): EdgeAnchor | undefined => {
        const box = byId.get(id);
        const side = relation || box?.attached ? heldSideTo({ relation, source: String(e.source), target: String(e.target) }, which, (at) => byId.get(at)) : undefined;
        return side && { side, auto: true };
      };
      const start = validateAnchor(e.start) ?? held("start", String(e.source));
      const end = validateAnchor(e.end) ?? held("end", String(e.target));
      const points = validateEdgePoints(e.points);
      const startLabel = typeof e.startLabel === "string" ? e.startLabel.trim() : "";
      const endLabel = typeof e.endLabel === "string" ? e.endLabel.trim() : "";
      // A field reference is only meaningful if that endpoint actually has the
      // row. A dangling one is dropped rather than kept: the line would attach
      // to a phantom position, and the same repair-don't-throw rule already
      // governs every other reference in this document.
      const startField = fieldIdOn(byId.get(String(e.source)), e.startField);
      const endField = fieldIdOn(byId.get(String(e.target)), e.endField);
      const data = validateDataBag(e.data);
      const head = (raw: unknown) => EDGE_HEADS.find((h) => h === raw);
      const startBadge = validateEndBadge(e.startBadge);
      const endBadge = validateEndBadge(e.endBadge);
      const from = settleEnd(String(e.source), e.sourcePart, byId, containerSet);
      const to = settleEnd(String(e.target), e.targetPart, byId, containerSet);
      return {
        id: e.id ? String(e.id) : `e${i}`,
        source: from.id,
        target: to.id,
        ...(from.part ? { sourcePart: from.part } : {}),
        ...(to.part ? { targetPart: to.part } : {}),
        label: e.label ? String(e.label) : "",
        labelT: clamp(num(e.labelT, 0.5), 0.15, 0.85),
        ...((LABEL_ALIGNS as readonly unknown[]).includes(e.labelAlign) ? { labelAlign: e.labelAlign } : {}),
        style: (EDGE_STYLES as readonly string[]).includes(e.style) ? e.style : "solid",
        color: (EDGE_COLORS as readonly string[]).includes(e.color) ? e.color : "slate",
        // An empty list would hide the edge everywhere, which is never meant.
        ...(providers && providers.length ? { providers } : {}),
        ...(tech ? { tech } : {}),
        ...(relation ? { relation } : {}),
        ...(dependency !== "finish-start" ? { dependency } : {}),
        ...(lag ? { lag } : {}),
        ...(threats ? { threats } : {}),
        ...(e.secondary === true ? { secondary: true } : {}),
        ...(date ? { date } : {}),
        // Defaults are stripped so an old document round-trips byte-identical.
        ...(e.direction === "both" || e.direction === "none" ? { direction: e.direction } : {}),
        ...wholeHeads({ relation, startHead: head(e.startHead), endHead: head(e.endHead), startLabel, endLabel }),
        ...(startBadge ? { startBadge } : {}),
        ...(endBadge ? { endBadge } : {}),
        ...(seq > 0 ? { seq } : {}),
        ...((EDGE_ROUTINGS as readonly string[]).includes(e.routing as string)
          ? { routing: e.routing }
          : {}),
        ...(start ? { start } : {}),
        ...(end ? { end } : {}),
        ...(startLabel ? { startLabel } : {}),
        ...(endLabel ? { endLabel } : {}),
        ...(startField ? { startField } : {}),
        ...(endField ? { endField } : {}),
        ...(points ? { points } : {}),
        ...(data ? { data } : {}),
      };
    });

  // De-duplicate edge ids the same way as node ids.
  const edgeSeen = new Set<string>();
  for (const e of edges) {
    let bump = 2;
    let id = e.id;
    while (edgeSeen.has(id)) id = `${e.id}_${bump++}`;
    edgeSeen.add(id);
    e.id = id;
  }

  // Paths are judged against the FINAL ids: a step naming a node or edge
  // that was dropped or renamed above is dropped with it.
  const paths = validatePaths(r.paths, {
    nodeIds: new Set(nodes.map((n) => n.id)),
    edgeIds: edgeSeen,
    colors: EDGE_COLORS,
  });

  // A `$schema` reference leads the document, where editors look for it.
  const schemaRef = typeof r.$schema === "string" ? r.$schema.trim() : "";
  const out: DiagramTemplate = { ...(schemaRef ? { $schema: schemaRef } : {}), version: 1, nodes, edges };
  // Only attach `zones` when there are some, so a zone-less document
  // round-trips byte-identical to what it was before zones existed.
  if (zones.length) out.zones = zones;
  // Same rule for paths.
  if (paths.length) out.paths = paths;
  if (r.meta && typeof r.meta === "object") {
    const meta: NonNullable<DiagramTemplate["meta"]> = { ...r.meta };
    const versionTag = typeof meta.versionTag === "string" ? meta.versionTag.trim() : "";
    if (versionTag) meta.versionTag = versionTag;
    else delete meta.versionTag;
    if (!VERSION_TAG_POSITIONS.includes(meta.versionTagPosition as VersionTagPosition)) {
      delete meta.versionTagPosition;
    }
    // As a person writes it ("C2", "Containers") read as the C4 word; what
    // names no level goes, as an unknown value of any other key does.
    const level = c4LevelFrom(meta.level);
    if (level) meta.level = level;
    else delete meta.level;
    // Repaired and re-appended LAST — a canonical key position, so the
    // split/merge round-trip stays byte-identical.
    const views = validateViewRecords(meta.views);
    delete meta.views;
    if (views) meta.views = views;
    out.meta = meta;
  }
  const settings = validateSettings(r.settings, byId);
  if (settings) out.settings = settings;
  // Judged against the final node ids, like paths: a node that left takes
  // its references with it, and an analysis about nothing goes too.
  const finalIds = new Set(nodes.map((n) => n.id));
  const analyses = validateAnalyses(r.analyses, { nodeIds: finalIds });
  if (analyses.length) out.analyses = analyses;
  const lineage = validateLineage(r.lineage, { nodeIds: finalIds });
  if (lineage.length) out.lineage = lineage;
  const events = validateEvents((r as { events?: unknown }).events, finalIds);
  if (events) out.events = events;
  // How the words of a box are measured, for the boxes that take their size from them.
  const context: FitContext = {
    shapeOf: (kind) => kindShapes[kind] ?? "card",
    skips: (n) =>
      containerSet.has(n.kind as string) ||
      annotationSet.has(n.kind as string) ||
      POINT_KINDS.includes(n.kind as string) ||
      isGlyphKind(n.kind as string, kindShapes),
    isContainer: (kind) => containerSet.has(kind),
    isProcess: isProcessKind,
    wrapped: (n, box, hasIcon, shape) => {
      const fit = wrappedBoxSize(
        {
          label: n.label,
          description: n.description ?? "",
          fontSize: n.fontSize ?? DEFAULT_FONT_SIZE,
          kind: n.kind as string,
          ...(n.date ? { date: n.date } : {}),
          ...(n.markers ? { markers: n.markers } : {}),
        },
        box,
        hasIcon,
        shape,
      );
      return { x: box.x + fit.dx, y: box.y + fit.dy, w: fit.w, h: fit.h };
    },
    diamondColumn: (n, box, hasIcon) => {
      const text = { label: n.label, description: n.description ?? "", fontSize: n.fontSize ?? DEFAULT_FONT_SIZE, kind: n.kind as string, ...(n.date ? { date: n.date } : {}) };
      return box.w - 2 * CARD_PAD_X - 2 * wrappedTextBox(text, box.w, box.h, hasIcon, "diamond").inline;
    },
    foldAll: settings?.groupContents === "hide",
    textHeight: (n, w) => {
      if (!n.description || descriptionOverRows(n)) return null;
      const hasIcon = !!n.icon && n.icon !== "none";
      if (n.fields?.length) return requirementHeight(n.fields.length, n.description, w, hasIcon);
      // Two lines of it show on any card: only more than that needs one of its own.
      return wrappedLineCount(n.description, DESC_FONT_SIZE, "sans", nodeTextWidth(w, hasIcon), true) > 2 ? wrappedNodeHeight(n, w, hasIcon) : null;
    },
  };
  // A mind map and a fishbone place themselves, each topic in a box the size of its words (trees.ts).
  if (hasTrees(nodes)) {
    const settled = settleTrees(nodes, edges, { fresh: unplaced, containerKinds: [...containerSet] });
    settled.nodes.forEach((n, i) => (nodes[i] = n));
    settled.edges.forEach((e, i) => (edges[i] = e));
    const middles = new Set(treesOf(nodes, edges).map((tree) => tree.root));
    for (const n of nodes) if (isTopicKind(n.kind) && !middles.has(n.id)) unplaced.delete(n.id);
  }
  // Last, once every box and setting is settled: boxes grow to show their
  // whole names, and the layout opens out round them (fit-labels.ts). Not
  // on a roadmap, whose boxes are dates: a bar's width is how long it takes.
  if (settings?.nodeLabels !== "truncate" && settings?.arrange !== "roadmap") {
    // A mark on a box's edge has no place to keep and is in nobody's way: it
    // goes back on its box once the boxes are settled. So does a box on a
    // chart, on its value, which takes the size its words need by itself.
    const charted = new Set(inCharts(nodes).map((n) => n.id));
    for (const n of nodes) if (isTopicKind(n.kind)) charted.add(n.id);
    const aside = charted.size > 0 || nodes.some((n) => n.attached);
    // With nothing placed there is no arrangement to keep: it is all laid out next.
    const fit = fitNodeLabels(aside ? { ...out, nodes: nodes.filter((n) => !n.attached && !charted.has(n.id)) } : out, context, givenBoxes, unplaced.size < nodes.length ? unplaced : undefined);
    const own = new Map(
      nodes.flatMap((n) => {
        const box = charted.has(n.id) && !n.attached && !isTopicKind(n.kind) ? fittedBox(n, { ...context, keepsWidth: onChart }) : null;
        return box ? [[n.id, { ...n, ...box }] as const] : [];
      }),
    );
    // Once more over what grew: a box set to wrap takes its key's own place
    // and its wrapped size, as it will on every load from now on — and the
    // fit, finding everything fits, leaves it as it is.
    if (fit || own.size) {
      const fitted = new Map(fit?.nodes.map((n) => [n.id, n]));
      const all = nodes.map((n) => own.get(n.id) ?? fitted.get(n.id) ?? n);
      return validateTemplate({ ...out, nodes: all, edges: fit?.edges ?? edges, ...(fit?.zones ? { zones: fit.zones } : {}) }, opts);
    }
  }
  return out;
}

/** The boxes that are in a chart, however deep. */
function inCharts(nodes: readonly DiagramNode[]): DiagramNode[] {
  if (!nodes.some((n) => isChartKind(n.kind))) return [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const known = new Map<string, boolean>();
  const inside = (n: DiagramNode): boolean => {
    const at = known.get(n.id);
    if (at !== undefined) return at;
    known.set(n.id, false);
    const parent = n.parentId ? byId.get(n.parentId) : undefined;
    const is = !!parent && (isChartKind(parent.kind) || inside(parent));
    known.set(n.id, is);
    return is;
  };
  return nodes.filter(inside);
}

/**
 * Coerce a node's or edge's `data` bag. The one lenient field on an otherwise
 * strict element: any plain object is kept as-is (a shallow copy, so a later
 * edit never reaches back into the caller's object), and anything else — an
 * array, a string, an empty object — is dropped so the key is present exactly
 * when it carries something.
 */
function validateDataBag(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value !== undefined) out[key] = value;
  }
  return Object.keys(out).length ? out : undefined;
}

/** `settings.taskStates` as the document keeps it: absent when it only restates the default. */
function documentTaskStatesOf(settings: unknown): string[] | undefined {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return undefined;
  const states = normalizeTaskStates((settings as Record<string, unknown>).taskStates);
  return states && !sameTaskStates(states, undefined) ? states : undefined;
}

/**
 * A task's state as the document stores it: `done` for its last state, `stage`
 * for one between, nothing for its first — and `states` when the node names a
 * list of its own. Open is the default, so only a finished task says `done`,
 * and a finished task has left its workflow, so its stage goes with it.
 */
function taskStateFields(
  n: Record<string, unknown>,
  shared: string[] | undefined,
): { done?: true; stage?: string; states?: string[] } {
  const named = normalizeTaskStates(n.states);
  const own = named && !sameTaskStates(named, shared) ? named : undefined;
  const states = own ?? shared;
  const out: { done?: true; stage?: string; states?: string[] } = {};
  if (!states) {
    // No list of its own: the check, and the built-in stages of an open task.
    if (n.done === true) out.done = true;
    else if (TASK_STAGES.includes(n.stage as TaskStage)) out.stage = n.stage as TaskStage;
  } else {
    const at = typeof n.stage === "string" ? states.indexOf(n.stage.trim()) : -1;
    if (n.done === true || at === states.length - 1) out.done = true;
    else if (at > 0) out.stage = states[at]!;
  }
  if (own) out.states = own;
  return out;
}

/**
 * Coerce the settings object. Strict where `meta` is lenient: a key the
 * schema doesn't define is dropped, a value outside its vocabulary is dropped,
 * and an object left empty by that is omitted entirely — so `settings` is
 * present exactly when it says something.
 */
function validateSettings(raw: unknown, nodeIds: { has(id: string): boolean }): DiagramSettings | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const out: DiagramSettings = {};
  if (GROUP_CONTENTS.includes(r.groupContents as GroupContents)) {
    out.groupContents = r.groupContents as GroupContents;
  }
  if (ARRANGE_MODES.includes(r.arrange as ArrangeMode)) {
    out.arrange = r.arrange as ArrangeMode;
  }
  if (r.layout && typeof r.layout === "object" && !Array.isArray(r.layout)) {
    const l = r.layout as Record<string, unknown>;
    const layout: LayoutPreferences = {};
    if (LAYOUT_ALGORITHMS.includes(l.algorithm as LayoutAlgorithm)) layout.algorithm = l.algorithm as LayoutAlgorithm;
    if (LAYOUT_DIRECTIONS.includes(l.direction as LayoutDirection)) layout.direction = l.direction as LayoutDirection;
    if (LAYOUT_DIRECTIONS.includes(l.inner as LayoutDirection)) layout.inner = l.inner as LayoutDirection;
    if (LAYOUT_SHAPES.includes(l.shape as LayoutShape)) layout.shape = l.shape as LayoutShape;
    if (LAYOUT_SPACINGS.includes(l.spacing as LayoutSpacing)) layout.spacing = l.spacing as LayoutSpacing;
    if (LAYOUT_ENDS.includes(l.ends as LayoutEnds)) layout.ends = l.ends as LayoutEnds;
    for (const key of ["rankGap", "nodeGap"] as const) {
      const value = l[key];
      if (typeof value === "number" && Number.isFinite(value)) {
        layout[key] = Math.round(Math.min(LAYOUT_GAP_RANGE.max, Math.max(LAYOUT_GAP_RANGE.min, value)));
      }
    }
    if (Object.keys(layout).length) out.layout = layout;
  }
  if (r.directed && typeof r.directed === "object" && !Array.isArray(r.directed)) {
    const d = r.directed as Record<string, unknown>;
    const directed: DirectedPreferences = {};
    if (DIRECTED_PRIORITIES.includes(d.priority as DirectedPriority)) directed.priority = d.priority as DirectedPriority;
    if (DIRECTED_METHODS.includes(d.method as DirectedMethod)) directed.method = d.method as DirectedMethod;
    if (Object.keys(directed).length) out.directed = directed;
  }
  if (r.contextMap && typeof r.contextMap === "object" && !Array.isArray(r.contextMap)) {
    const hub = (r.contextMap as Record<string, unknown>).hub;
    if (typeof hub === "string" && nodeIds.has(hub)) out.contextMap = { hub };
  }
  if (r.roadmap && typeof r.roadmap === "object" && !Array.isArray(r.roadmap)) {
    const { from, dayWidth } = r.roadmap as Record<string, unknown>;
    const day = normalizeDate(from);
    const width = typeof dayWidth === "number" ? dayWidth : typeof dayWidth === "string" ? Number(dayWidth) : NaN;
    if (day && Number.isFinite(width)) {
      out.roadmap = { from: day, dayWidth: Math.min(MAX_DAY_WIDTH, Math.max(MIN_DAY_WIDTH, Math.round(width))) };
    }
  }
  if (NOTATIONS.includes(r.notation as Notation)) {
    out.notation = r.notation as Notation;
  }
  if (HTML_LINES.includes(r.htmlLines as HtmlLines)) {
    out.htmlLines = r.htmlLines as HtmlLines;
  }
  if (HTML_TIMELINES.includes(r.htmlTimeline as HtmlTimeline)) {
    out.htmlTimeline = r.htmlTimeline as HtmlTimeline;
  }
  if (HTML_TIMELINE_DATES.includes(r.htmlTimelineDate as HtmlTimelineDate)) {
    out.htmlTimelineDate = r.htmlTimelineDate as HtmlTimelineDate;
  }
  if (HTML_LATER.includes(r.htmlLater as HtmlLater)) {
    out.htmlLater = r.htmlLater as HtmlLater;
  }
  if (HTML_LEGENDS.includes(r.htmlLegend as HtmlLegend)) {
    out.htmlLegend = r.htmlLegend as HtmlLegend;
  }
  const legend = validateLegendSettings(r.legend);
  if (legend) out.legend = legend;
  // Each kept only when it isn't the default, so a document that never said
  // round-trips without the key.
  if (r.nodeLabels === "truncate") out.nodeLabels = "truncate";
  if (r.assignees === "hide") out.assignees = "hide";
  if (r.threats === "hide") out.threats = "hide";
  if (r.lineage === "show") out.lineage = "show";
  const shade = validateShade(r.shade);
  if (shade) out.shade = shade;
  if (r.boundaryView === "focus" || r.boundaryView === "summary") out.boundaryView = r.boundaryView;
  if (r.inferBoundary === true) out.inferBoundary = true;
  if (r.capacity && typeof r.capacity === "object" && !Array.isArray(r.capacity)) {
    const capacity: Record<string, number> = {};
    for (const [name, value] of Object.entries(r.capacity as Record<string, unknown>)) {
      const points = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
      if (name.trim() && Number.isFinite(points) && points > 0) capacity[name.trim()] = points;
    }
    if (Object.keys(capacity).length) out.capacity = capacity;
  }
  if (r.baseline && typeof r.baseline === "object" && !Array.isArray(r.baseline)) {
    const set = normalizeDate((r.baseline as Record<string, unknown>).set);
    const finish = normalizeDate((r.baseline as Record<string, unknown>).finish);
    if (set) out.baseline = { set, ...(finish ? { finish } : {}) };
  }
  const taskStates = documentTaskStatesOf(r);
  if (taskStates) out.taskStates = taskStates;
  const styleRules = validateStyleRules(r.styleRules);
  if (styleRules) out.styleRules = styleRules;
  const dataFields = validateDataFields(r.dataFields);
  if (dataFields) out.dataFields = dataFields;
  const heartbeat = validateHeartbeat(r.heartbeat);
  if (heartbeat) out.heartbeat = heartbeat;
  return Object.keys(out).length ? out : undefined;
}

/**
 * Coerce `settings.legend`: the key only when it is asked for, and a meaning
 * only for a line style or colour there is, as a few plain words. A badge's
 * word is the author's own, so any that fits in a badge can have one.
 */
function validateLegendSettings(raw: unknown): LegendSettings | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const meanings = (value: unknown, known?: readonly string[]): Record<string, string> | undefined => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
    const out: Record<string, string> = {};
    for (const key of known ?? Object.keys(value)) {
      if (!known && (!key.trim() || [...key].length > MAX_END_BADGE_TEXT || key === "__proto__")) continue;
      const text = (value as Record<string, unknown>)[key];
      // Cut by characters, never in half of one (an emoji is two code units).
      const words = typeof text === "string" ? [...text.replace(/\s+/g, " ").trim()].slice(0, 60).join("") : "";
      if (words) out[key] = words;
    }
    return Object.keys(out).length ? out : undefined;
  };
  const lineStyles = meanings(r.lineStyles, EDGE_STYLES);
  const lineColors = meanings(r.lineColors, EDGE_COLORS);
  const badges = meanings(r.badges);
  const out: LegendSettings = {
    ...(r.symbols === "show" ? { symbols: "show" } : {}),
    ...(lineStyles ? { lineStyles } : {}),
    ...(lineColors ? { lineColors } : {}),
    ...(badges ? { badges } : {}),
  };
  return Object.keys(out).length ? out : undefined;
}

/**
 * Coerce the zones array. Like node validation, this repairs rather than
 * rejects: an unknown shape becomes "rounded", an out-of-range polygon point is
 * clamped, and an active provider that isn't in the zone's own list falls back
 * to the first one it does offer.
 */
function validateZones(raw: unknown, providerSet: Set<string>): DiagramZone[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();

  return raw
    .filter((z): z is DiagramZone => !!z && typeof (z as DiagramZone).id === "string")
    .map((z) => {
      let id = String(z.id);
      let bump = 2;
      while (seen.has(id)) id = `${String(z.id)}_${bump++}`;
      seen.add(id);

      // A zone must offer at least one provider, or its toggle is meaningless
      // and its colour is undefined.
      let providers = Array.isArray(z.providers)
        ? [...new Set(z.providers.filter((p): p is string => typeof p === "string" && !!p))]
        : [];
      if (!providers.length) {
        providers = [
          typeof z.provider === "string" && z.provider ? z.provider : NEUTRAL_PROVIDER_ID,
        ];
      }
      // Unknown provider ids are kept — a registry may define them, and
      // dropping them would silently destroy the author's intent.
      void providerSet;

      const provider =
        typeof z.provider === "string" && providers.includes(z.provider) ? z.provider : providers[0];

      const shape: ZoneShape = (ZONE_SHAPES as readonly string[]).includes(z.shape)
        ? z.shape
        : "rounded";

      const points = shape === "polygon" ? validatePolygon(z.points) : undefined;
      const date = normalizeDate(z.date);
      const color = normalizeHexColor(z.color);

      return {
        id,
        label: String(z.label ?? id),
        shape,
        ...(points ? { points } : {}),
        ...(date ? { date } : {}),
        ...(color ? { color: color.hex } : {}),
        // `solid` is the default and never stored; garbage strips with it.
        ...((ZONE_OUTLINES as readonly string[]).includes(z.outline as string) &&
        z.outline !== "solid"
          ? { outline: z.outline as ZoneOutline }
          : {}),
        // Filled is the default; only the opt-out persists.
        ...(z.fill === false ? { fill: false } : {}),
        x: num(z.x, 0),
        y: num(z.y, 0),
        w: positive(z.w, 400),
        h: positive(z.h, 300),
        providers,
        provider,
        // Precedence via num()'s fallback chain: an explicit `opacity` wins,
        // an alpha carried on the colour ("#38bdf8/40" or #rrggbbaa) comes
        // second, the default last.
        opacity: clamp(num(z.opacity, color?.alpha ?? DEFAULT_ZONE_OPACITY), 0, 1),
        z: Math.round(num(z.z, 0)),
        ...(z.locked === true ? { locked: true } : {}),
      };
    });
}

/** At least 3 points, each clamped into the normalised 0..1 box. */
function validatePolygon(raw: unknown): ZonePoint[] | undefined {
  if (!Array.isArray(raw)) return [...DEFAULT_POLYGON_POINTS];
  // A vertex missing a coordinate is dropped, not pinned to the corner: an
  // unreadable point silently becomes (0, 0), which folds the shape rather
  // than leaving it alone.
  const points = raw
    .filter((p): p is [unknown, unknown] => Array.isArray(p) && p.length >= 2)
    .map(([x, y]) => [coord(x), coord(y)] as const)
    .filter((p): p is readonly [number, number] => p[0] !== null && p[1] !== null)
    .map(([x, y]): ZonePoint => [clamp(x, 0, 1), clamp(y, 0, 1)]);
  return points.length >= 3 ? points : [...DEFAULT_POLYGON_POINTS];
}

/**
 * How many rows one node may carry.
 *
 * A sanity bound against pathological input, NOT a display budget: rows are
 * content, and a load/save round-trip that quietly deleted a real table's
 * 41st column would be data loss with no error and no undo. The node grows to
 * hold whatever it carries (see `fieldsBoxHeight`), so a wide table reads as a
 * tall box rather than a truncated one — which is the user's problem to solve
 * by drilling in or splitting the entity, not ours to solve by forgetting.
 */
export const MAX_NODE_FIELDS = 500;

/**
 * Coerce a node's rows. Repairs in the house style: an entry with no usable
 * name is dropped, a missing id is derived from the name, duplicates are
 * suffixed (an edge references a row BY id, so two rows sharing one would
 * silently re-aim a foreign key), and an unknown key role is simply forgotten.
 * Returns undefined for "no rows", so a node without them round-trips
 * byte-identical to what it was before fields existed.
 */
/** A row's description is documentation, not an essay: longer text is cut here. */
const MAX_FIELD_DESCRIPTION = 2000;

function validateFields(raw: unknown): NodeField[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const out: NodeField[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const f = entry as Partial<NodeField>;
    const name = typeof f.name === "string" ? f.name.trim() : "";
    const rawId = typeof f.id === "string" ? f.id.trim() : "";
    if (!name && !rawId) continue;
    let id = rawId || slugifyFieldId(name);
    let bump = 2;
    while (seen.has(id)) id = `${rawId || slugifyFieldId(name)}_${bump++}`;
    seen.add(id);
    const type = typeof f.type === "string" ? f.type.trim() : "";
    const description = typeof f.description === "string" ? f.description.trim().slice(0, MAX_FIELD_DESCRIPTION) : "";
    const tags = validateFieldTags(f.tags);
    out.push({
      id,
      name: name || id,
      ...(type ? { type } : {}),
      ...((FIELD_KEYS as readonly string[]).includes(f.key as string)
        ? { key: f.key as FieldKey }
        : {}),
      ...(f.required === true ? { required: true } : {}),
      ...(f.unique === true ? { unique: true } : {}),
      ...(f.derived === true ? { derived: true } : {}),
      ...(description ? { description } : {}),
      ...(tags.length ? { tags } : {}),
    });
    if (out.length === MAX_NODE_FIELDS) break;
  }
  return out.length ? out : undefined;
}

/** Trimmed, de-duplicated, capped; anything that isn't a non-empty string is dropped. */
function validateFieldTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const t of raw) {
    if (typeof t !== "string") continue;
    const tag = t.trim();
    if (tag && !out.includes(tag)) out.push(tag);
    if (out.length === MAX_FIELD_TAGS) break;
  }
  return out;
}

/** A URL-ish id from a column name: "User ID" → "user_id". */
function slugifyFieldId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return slug || "field";
}

/** The field id if that node really has it, else undefined. */
function fieldIdOn(node: DiagramNode | undefined, fieldId: unknown): string | undefined {
  if (typeof fieldId !== "string" || !fieldId) return undefined;
  return node?.fields?.some((f) => f.id === fieldId) ? fieldId : undefined;
}

/** Where a row's centre sits as a fraction of the node's height, or nothing. */
export function fieldRowT(
  node: { kind?: string; fields?: readonly NodeField[]; description?: string; h: number },
  fieldId: string | undefined,
): number | undefined {
  if (!fieldId || !node.fields?.length || !(node.h > 0)) return undefined;
  const index = node.fields.findIndex((f) => f.id === fieldId);
  if (index < 0) return undefined;
  const y = fieldListTop(!!descriptionOverRows(node)) + index * FIELD_ROW_H + FIELD_ROW_H / 2;
  return clamp(y / node.h, 0, 1);
}

/** A node as the row-anchor maths needs to see it: its rows and its box. */
export interface FieldAnchorNode {
  fields?: readonly NodeField[];
  description?: string;
  h: number;
  /** Absolute centre x — decides which face the line leaves through. */
  centerX: number;
}

/**
 * Resolve an edge's stored anchors with its field references applied, so a
 * foreign key lands on the row it references rather than the middle of the
 * table.
 *
 * The side is the user's if they pinned one and the rows are vertical there
 * (left/right); otherwise it's the face looking at the other box. A pin to top
 * or bottom wins outright — a row fraction along a horizontal face points at a
 * column of the box, which is not what a row means. Everything else falls
 * through untouched, so an edge with no field references routes exactly as it
 * always did.
 *
 * Both the canvas and the exporters call this, which is what keeps a PNG's
 * foreign-key lines on the same rows as the screen's.
 */
export function fieldAnchors(
  edge: Pick<DiagramEdge, "start" | "end" | "startField" | "endField">,
  source: FieldAnchorNode,
  target: FieldAnchorNode,
): { start?: EdgeAnchor; end?: EdgeAnchor } {
  const start = rowAnchor(edge.start, edge.startField, source, target).anchor;
  const end = rowAnchor(edge.end, edge.endField, target, source).anchor;
  return { ...(start ? { start } : {}), ...(end ? { end } : {}) };
}

/**
 * One end of `fieldAnchors`: the anchor, and whether a ROW placed it — the
 * fact the un-crossing pass needs, because only a row-placed end may be
 * traded (see `uncrossFieldAnchors`).
 */
function rowAnchor(
  anchor: EdgeAnchor | undefined,
  fieldId: string | undefined,
  self: FieldAnchorNode,
  other: FieldAnchorNode,
): { anchor: EdgeAnchor | undefined; onRow: boolean } {
  if (!fieldId) return { anchor, onRow: false };
  if (anchor && (anchor.side === "top" || anchor.side === "bottom")) return { anchor, onRow: false };
  const t = fieldRowT({ fields: self.fields, description: self.description, h: self.h }, fieldId);
  if (t === undefined) return { anchor, onRow: false };
  const side: EdgeAnchorSide = anchor?.side ?? (other.centerX >= self.centerX ? "right" : "left");
  return { anchor: { side, t, ...(anchor?.through ? { through: true } : {}) }, onRow: true };
}

/** A node as the un-crossing pass needs to see it: its rows and its absolute box. */
export interface UncrossNode {
  fields?: readonly NodeField[];
  description?: string;
  box: Box;
  /** How far in from the left its name tags hang along the bottom (`nameTagsReach`). */
  tags?: number;
}

/**
 * Which row-anchored ends should trade rows so lines leaving one side of a
 * table don't cross — a document-wide pass, where `fieldAnchors` is one
 * edge's.
 *
 * Two foreign keys on neighbouring rows whose targets lie the other way
 * round cross each other the moment they leave the table. The pass hands
 * the same rows out in destination order instead (`uncrossSideSlots` has
 * the rule), so the lines fan out cleanly — at the price that a traded line
 * leaves from its neighbour's row rather than its own. Only ends a ROW
 * placed take part: a fraction the user dragged into place is theirs, a
 * top/bottom pin has no row, and a floating end has no slot to trade.
 *
 * Returns the fraction each moved end now sits at, by edge id, for callers
 * to lay over `fieldAnchors` with `withEndSlots`. Both the canvas and the
 * exporters run this over the same edges, which is what keeps a PNG's lines
 * leaving the same rows as the screen's.
 */
export function uncrossFieldAnchors(
  edges: ReadonlyArray<
    Pick<DiagramEdge, "id" | "source" | "target" | "start" | "end" | "startField" | "endField" | "points">
  >,
  nodeOf: (id: string) => UncrossNode | undefined,
): Map<string, EndSlots> {
  const anchorNode = (n: UncrossNode): FieldAnchorNode => ({
    fields: n.fields,
    description: n.description,
    h: n.box.height,
    centerX: n.box.x + n.box.width / 2,
  });
  const items: SideSlotEdge[] = [];
  for (const e of edges) {
    const s = nodeOf(e.source);
    const t = nodeOf(e.target);
    if (!s || !t) continue;
    const start = rowAnchor(e.start, e.startField, anchorNode(s), anchorNode(t));
    const end = rowAnchor(e.end, e.endField, anchorNode(t), anchorNode(s));
    if (!start.onRow && !end.onRow) continue;
    items.push({
      id: e.id,
      source: e.source,
      target: e.target,
      spec: { start: start.anchor, end: end.anchor, points: e.points },
      autoStart: start.onRow,
      autoEnd: end.onRow,
    });
  }
  return uncrossSideSlots(items, (id) => nodeOf(id)?.box);
}

/**
 * Where every line's ends sit, document-wide: rows traded so foreign keys
 * don't cross (`uncrossFieldAnchors`), and the ends that share a side of a
 * box bundled side by side (`bundleSideEnds`) — arrowheads a pixel apart,
 * centred on the side, so lines into one box arrive together and stay put
 * while the boxes at their other ends are dragged.
 *
 * Bundled are the ends nothing else places: no row, no fraction the user
 * dragged in. A side pinned without a fraction joins its side's bundle.
 * Each end is as wide as the glyph it draws — the same head and crow's foot
 * resolution the renderers use, so `notation` matters — or, with a badge or
 * a label standing there, as those need (`endRoom`).
 *
 * Both the canvas and the exporters lay this over `fieldAnchors` with
 * `withEndSlots`, so a PNG's lines meet their boxes where the screen's do.
 *
 * A line its view keeps back (`hush`) takes no place from those that are
 * drawn: its ends are placed as if it were the only one.
 */
export function lineEndSlots(
  edges: ReadonlyArray<
    Pick<DiagramEdge, "id" | "source" | "target" | "start" | "end" | "startField" | "endField" | "points"> &
      Partial<
        Pick<
          DiagramEdge,
          | "direction"
          | "startHead"
          | "endHead"
          | "startLabel"
          | "endLabel"
          | "startBadge"
          | "endBadge"
          | "label"
          | "labelAlign"
          | "tech"
          | "date"
          | "seq"
          | "relation"
        > &
          Pick<ViewEdge, "hush">
      >
  >,
  nodeOf: (id: string) => UncrossNode | undefined,
  notation?: Notation,
  /** The frames drawn round a node, innermost first (`framesRound`): what an end that goes `through` comes out of. */
  framesOf?: (id: string) => readonly SurroundingFrame[],
  /** What the document says of ends that share a side: bundled, they stand together however wide the side is. */
  sharing?: LayoutEnds,
): Map<string, EndSlots> {
  if (edges.some((e) => e.hush === "line")) {
    const slots = lineEndSlots(edges.filter((e) => e.hush !== "line"), nodeOf, notation, framesOf, sharing);
    for (const e of edges) {
      if (e.hush !== "line") continue;
      for (const [id, entry] of lineEndSlots([{ ...e, hush: undefined }], nodeOf, notation, framesOf, sharing)) slots.set(id, entry);
    }
    return slots;
  }
  const slots = uncrossFieldAnchors(edges, nodeOf);
  const lanes: LaneEnd[] = [];
  const anchorNode = (n: UncrossNode): FieldAnchorNode => ({
    fields: n.fields,
    description: n.description,
    h: n.box.height,
    centerX: n.box.x + n.box.width / 2,
  });
  const ends: BundleEnd[] = [];
  for (const e of edges) {
    // Branches leave a topic from one point, as bones leave a spine.
    if (isBranch(e.relation)) continue;
    const s = nodeOf(e.source);
    const t = nodeOf(e.target);
    if (!s || !t || e.source === e.target) continue;
    const start = rowAnchor(e.start, e.startField, anchorNode(s), anchorNode(t));
    const end = rowAnchor(e.end, e.endField, anchorNode(t), anchorNode(s));
    const out = {
      start: framesOf && start.anchor?.through ? wayOut(start.anchor.side, e.source, e.target, framesOf) : undefined,
      end: framesOf && end.anchor?.through ? wayOut(end.anchor.side, e.target, e.source, framesOf) : undefined,
    };
    // One that goes straight out of its group sets off from where it comes out.
    const from = out.start ? comesOutAt(s.box, start.anchor!, out.start.at) : s.box;
    const to = out.end ? comesOutAt(t.box, end.anchor!, out.end.at) : t.box;
    const sides = endSides(from, to, { start: start.anchor, end: end.anchor, points: e.points });
    const points = e.points ?? [];
    const marks = lineEndMarks(e, notation);
    // How far the line runs sideways between its boxes: what a label at an end wraps to.
    const reachX = ({ x, width }: Box, side: EdgeAnchorSide) => (side === "left" ? x : side === "right" ? x + width : x + width / 2);
    const run = Math.abs(reachX(t.box, sides.end) - reachX(s.box, sides.start));
    const add = (
      which: "start" | "end",
      placed: { anchor: EdgeAnchor | undefined; onRow: boolean },
      node: string,
      other: Box,
      drawn: EndMarks,
    ) => {
      const way = out[which];
      if (way) slots.set(e.id, { ...slots.get(e.id), [which === "start" ? "startThrough" : "endThrough"]: way.at });
      if (placed.onRow || placed.anchor?.t !== undefined) return;
      const side = sides[which];
      // The first thing the line travels to from this end: its nearest waypoint, else the other box.
      const [x, y] = points.length
        ? which === "start"
          ? points[0]
          : points[points.length - 1]
        : [other.x + other.width / 2, other.y + other.height / 2];
      const { before, after, gap, roomy } = endRoom(drawn, side, e.labelAlign === which ? { ...e, run } : undefined);
      if (way) {
        const run = side === "bottom" ? other.y - way.at : side === "top" ? way.at - other.y - other.height : side === "right" ? other.x - way.at : way.at - other.x - other.width;
        lanes.push({ id: e.id, which, frame: way.frame, side, box: which === "start" ? s.box : t.box, room: { before, after, gap }, far: side === "left" || side === "right" ? y : x, run });
        return;
      }
      ends.push({
        id: e.id,
        which,
        node,
        side,
        span: endGlyphSpan(drawn.head, drawn.marker),
        ...(roomy ? { room: { before, after, gap } } : {}),
        ...(!placed.anchor && sharing !== "bundled" ? { floats: true } : {}),
        far: side === "left" || side === "right" ? y : x,
      });
    };
    add("start", start, e.source, to, marks.start);
    add("end", end, e.target, from, marks.end);
  }
  if (lanes.length) for (const [id, entry] of laneSlots(lanes, besideLanes(edges, nodeOf, framesOf!))) slots.set(id, { ...slots.get(id), ...entry });
  for (const [id, entry] of bundleSideEnds(ends, (id) => nodeOf(id)?.box, (id) => nodeOf(id)?.tags)) {
    slots.set(id, { ...slots.get(id), ...entry });
  }
  spreadSharedRows(edges, nodeOf, slots);
  return slots;
}

/** Where the lines that stay in their groups meet their boxes: what a line running out of one keeps clear of. */
function besideLanes(
  edges: ReadonlyArray<Pick<DiagramEdge, "source" | "target" | "start" | "end" | "points">>,
  nodeOf: (id: string) => UncrossNode | undefined,
  framesOf: (id: string) => readonly SurroundingFrame[],
): LaneNeighbour[] {
  return edges.flatMap((e) => {
    const s = nodeOf(e.source)?.box;
    const t = nodeOf(e.target)?.box;
    if (!s || !t || e.source === e.target) return [];
    const sides = endSides(s, t, { start: e.start, end: e.end, points: e.points });
    return (["start", "end"] as const).flatMap((which) => {
      if (e[which]?.through) return [];
      const [id, box, side] = which === "start" ? [e.source, s, sides.start] : [e.target, t, sides.end];
      const at = e[which]?.t ?? 0.5;
      const upright = side === "top" || side === "bottom";
      const x = upright ? box.x + box.width * at : side === "left" ? box.x : box.x + box.width;
      const y = upright ? (side === "top" ? box.y : box.y + box.height) : box.y + box.height * at;
      return framesOf(id).map((frame) => ({ frame: frame.id, x, y, upright }));
    });
  });
}

/** On a box's own level, whether a box is in the frame that is that box, rather than beside it. */
export const inLevelFrame = (node: Pick<DiagramNode, "id" | "outside">): boolean => !node.outside && !isGhostNodeId(node.id) && !isBoundaryNodeId(node.id);

/**
 * The frames drawn round each node of a canvas, for `lineEndSlots`: the groups
 * it is in, and on a box's own level the frame that is the box. `boxOf` is
 * where a node is drawn, or nothing for one that isn't.
 */
export function drawnFrames(
  nodes: Iterable<Pick<DiagramNode, "id" | "outside"> & { parentId?: string | null }>,
  boxOf: (id: string) => Box | undefined,
): (id: string) => readonly SurroundingFrame[] {
  const byId = new Map([...nodes].map((n) => [n.id, n]));
  const level = [...byId.keys()].find(isBoundaryNodeId);
  return framesRound((id) => {
    const node = byId.get(id);
    if (!node || node.parentId) return node?.parentId;
    return level && inLevelFrame(node) ? level : null;
  }, boxOf);
}

/** Whether either end of a line runs straight out of its group: that is its route, and no router's to change. */
export const runsThrough = (edge: Pick<DiagramEdge, "start" | "end">): boolean => !!edge.start?.through || !!edge.end?.through;

/**
 * Lines that land on one row land side by side inside it. A table's primary key is
 * what everything points at, so otherwise its crow's feet and cardinalities pile up
 * on a single point and nobody can tell them apart. In the order they arrive from,
 * so they fan rather than cross; a row a person placed an end on isn't touched.
 */
function spreadSharedRows(
  edges: ReadonlyArray<
    Pick<DiagramEdge, "id" | "source" | "target" | "start" | "end" | "startField" | "endField" | "points">
  >,
  nodeOf: (id: string) => UncrossNode | undefined,
  slots: Map<string, EndSlots>,
): void {
  const anchorNode = (n: UncrossNode): FieldAnchorNode => ({
    fields: n.fields,
    description: n.description,
    h: n.box.height,
    centerX: n.box.x + n.box.width / 2,
  });
  type Landing = { id: string; which: "start" | "end"; t: number; far: number };
  const rows = new Map<string, Landing[]>();
  const add = (key: string, landing: Landing) => {
    const row = rows.get(key);
    if (row) row.push(landing);
    else rows.set(key, [landing]);
  };
  for (const e of edges) {
    const s = nodeOf(e.source);
    const t = nodeOf(e.target);
    if (!s || !t || e.source === e.target) continue;
    const start = rowAnchor(e.start, e.startField, anchorNode(s), anchorNode(t));
    const end = rowAnchor(e.end, e.endField, anchorNode(t), anchorNode(s));
    const slot = slots.get(e.id);
    const farOf = (b: Box) => b.y + b.height / 2;
    if (start.onRow && start.anchor) {
      const at = slot?.start ?? start.anchor.t ?? 0.5;
      add(`${e.source}\u0000${start.anchor.side}\u0000${Math.round(at * 10000)}`, { id: e.id, which: "start", t: at, far: farOf(t.box) });
    }
    if (end.onRow && end.anchor) {
      const at = slot?.end ?? end.anchor.t ?? 0.5;
      add(`${e.target}\u0000${end.anchor.side}\u0000${Math.round(at * 10000)}`, { id: e.id, which: "end", t: at, far: farOf(s.box) });
    }
  }
  for (const [key, landings] of rows) {
    if (landings.length < 2) continue;
    // Keyed on a NUL, which no id contains: an id may hold any character a key could be split on.
    const box = nodeOf(key.split("\u0000")[0]!)?.box;
    if (!box || !(box.height > 0)) continue;
    // Inside the row's own height: a little further and a line reads as joining the next one.
    const step = Math.min(FIELD_ROW_H * 0.45, (FIELD_ROW_H * 0.9) / (landings.length - 1)) / box.height;
    const order = [...landings].sort((a, b) => a.far - b.far);
    const first = order[0]!.t - (step * (order.length - 1)) / 2;
    order.forEach((landing, i) => {
      const entry = slots.get(landing.id) ?? {};
      entry[landing.which] = first + step * i;
      slots.set(landing.id, entry);
    });
  }
}

/**
 * `fieldAnchors` with the document-wide pass laid over it: a traded or
 * bundled end takes its new fraction, and a bundled end that was floating
 * takes the side its slot is on.
 */
export function withEndSlots(
  anchors: { start?: EdgeAnchor; end?: EdgeAnchor },
  slots: EndSlots | undefined,
): { start?: EdgeAnchor; end?: EdgeAnchor } & Pick<EdgePathSpec, "startThrough" | "endThrough" | "bend"> {
  if (!slots) return anchors;
  const placed = (anchor: EdgeAnchor | undefined, t: number | undefined, side: EdgeAnchorSide | undefined) =>
    t === undefined ? anchor : anchor ? { ...anchor, t } : side ? { side, t } : undefined;
  const start = placed(anchors.start, slots.start, slots.startSide);
  const end = placed(anchors.end, slots.end, slots.endSide);
  return {
    ...(start ? { start } : {}),
    ...(end ? { end } : {}),
    ...(slots.startThrough !== undefined ? { startThrough: slots.startThrough } : {}),
    ...(slots.endThrough !== undefined ? { endThrough: slots.endThrough } : {}),
    ...(slots.bend !== undefined ? { bend: slots.bend } : {}),
  };
}

/**
 * An edge anchor, or nothing. Repair rules: an unknown side drops the whole
 * anchor (there is no sensible fallback side), `t` clamps into 0..1, and a
 * centred `t` is stripped so the default is never stored.
 */
function validateAnchor(raw: unknown): EdgeAnchor | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const side = (raw as { side?: unknown }).side;
  if (!(EDGE_ANCHOR_SIDES as readonly string[]).includes(side as string)) return undefined;
  const t = clamp(num((raw as { t?: unknown }).t, 0.5), 0, 1);
  const auto = (raw as { auto?: unknown }).auto === true ? { auto: true } : {};
  const through = (raw as { through?: unknown }).through === true ? { through: true } : {};
  return { side: side as EdgeAnchorSide, ...(t === 0.5 ? {} : { t }), ...auto, ...through };
}

/**
 * A line that says which kind of a pack's it is (methods.ts) and nothing about
 * how it looks, drawn as that kind is: what a model or a person writing the
 * JSON leaves out. A validated line always has both a style and a colour, so a
 * line with both is left as it is, and what somebody changed by hand is never
 * undone. One with only one of them was written that way: it keeps that, and
 * its kind gives it the rest.
 */
function dressed(edge: DiagramEdge, byId: ReadonlyMap<string, DiagramNode>): DiagramEdge {
  const relation = typeof edge.relation === "string" ? edge.relation.trim() : "";
  if ((edge.style !== undefined && edge.color !== undefined) || !methodOfRelation(relation)) return edge;
  const def = knownRelation(relation)!;
  const ends = { source: byId.get(String(edge.source))!.kind as string, target: byId.get(String(edge.target))!.kind as string };
  const said = Object.fromEntries(Object.entries(edge).filter(([, value]) => value !== undefined && value !== null));
  // «extend» and «include» are drawn alike, so the word stays beside a condition: "«extend» [overdue]".
  const words = typeof edge.label === "string" ? edge.label.trim() : "";
  const label = def.keyword && !words.includes(def.keyword) ? `${def.keyword} ${words}`.trim() : words;
  const { routing, ...dressing } = relationDressing(def, ends);
  // Straight from place to place on a chart; anywhere else its lines go round what is in their way, as the document's do.
  const charted = !!routing && [edge.source, edge.target].every((id) => isChartKind(byId.get(String(byId.get(String(id))!.parentId))?.kind));
  return { ...dressing, ...(charted ? { routing } : {}), ...said, label } as DiagramEdge;
}

/**
 * Edge waypoints — NOT `validatePolygon`, which clamps into a zone's
 * normalised 0..1 box; these are absolute canvas coordinates. Rounded to
 * whole pixels, capped so a runaway document can't smuggle in thousands.
 */
export const MAX_EDGE_POINTS = 16;

/**
 * A coordinate, or null.
 *
 * `Number(null)`, `Number("")`, `Number(false)` and `Number([])` are all 0 —
 * finite, and silently a real position at the canvas origin. A waypoint that
 * lost one coordinate has to be dropped, not moved to (0, y).
 */
function coord(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function validateEdgePoints(raw: unknown): Array<[number, number]> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const points: Array<[number, number]> = [];
  for (const p of raw) {
    if (!Array.isArray(p) || p.length < 2) continue;
    const x = coord(p[0]);
    const y = coord(p[1]);
    if (x === null || y === null) continue;
    points.push([Math.round(x), Math.round(y)]);
    if (points.length === MAX_EDGE_POINTS) break;
  }
  return points.length ? points : undefined;
}

// ─── Per-view records ────────────────────────────────────────────────────────

/**
 * Presentation overrides for ONE drill-in view (`meta.views[focusId]`).
 *
 * Records are keyed by DERIVED ids only — a ghost stand-in's placement, a
 * ghost edge's route. Real children need no record: their document x/y ARE
 * their placement in the focused view (coordinate identity).
 */
export interface ViewRecord {
  /**
   * Placement overrides in this view: for a `ghost:` node, and for a child
   * standing outside the frame (`DiagramNode.outside`), which keeps its own size.
   */
  nodes?: Record<string, { x: number; y: number; w: number; h: number }>;
  /** Which side of the frame a `ghost:` node stands on, when its lines would say another. */
  sides?: Record<string, LevelSide>;
  /**
   * Whether a `ghost:` node is on this level at all, where somebody has said:
   * chosen for it, or hidden from it. Its lines are the document's either way.
   */
  shown?: Record<string, boolean>;
  /** Route overrides for `ghost:` edges in this view. */
  edges?: Record<
    string,
    { labelT?: number; start?: EdgeAnchor; end?: EdgeAnchor; points?: Array<[number, number]> }
  >;
}

/**
 * Repair a `views` map the same way `validatePresentation` repairs its
 * records: broken geometry dropped, defaults stripped, empty layers removed.
 * Returns undefined when nothing survives, so the key is default-absent.
 * Stale focus ids are KEPT — validation cannot know which content edit made
 * them stale, and they are bytes, not behavior.
 */
export function validateViewRecords(raw: unknown): Record<string, ViewRecord> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: Record<string, ViewRecord> = {};
  for (const [focusId, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!focusId || !entry || typeof entry !== "object") continue;
    const view: ViewRecord = {};

    const rawNodes = (entry as { nodes?: unknown }).nodes;
    if (rawNodes && typeof rawNodes === "object" && !Array.isArray(rawNodes)) {
      const nodes: NonNullable<ViewRecord["nodes"]> = {};
      for (const [id, rec] of Object.entries(rawNodes as Record<string, unknown>)) {
        if (!id || !rec || typeof rec !== "object") continue;
        const { x, y, w, h } = rec as Record<string, unknown>;
        if (![x, y, w, h].every((v) => Number.isFinite(Number(v)))) continue;
        if (Number(w) <= 0 || Number(h) <= 0) continue;
        nodes[id] = { x: Number(x), y: Number(y), w: Number(w), h: Number(h) };
      }
      if (Object.keys(nodes).length) view.nodes = nodes;
    }

    const rawSides = (entry as { sides?: unknown }).sides;
    if (rawSides && typeof rawSides === "object" && !Array.isArray(rawSides)) {
      const sides = Object.entries(rawSides as Record<string, unknown>).filter((e): e is [string, LevelSide] => !!e[0] && LEVEL_SIDES.includes(e[1] as LevelSide));
      if (sides.length) view.sides = Object.fromEntries(sides);
    }

    const rawShown = (entry as { shown?: unknown }).shown;
    if (rawShown && typeof rawShown === "object" && !Array.isArray(rawShown)) {
      const shown = Object.entries(rawShown as Record<string, unknown>).filter((e): e is [string, boolean] => !!e[0] && typeof e[1] === "boolean");
      if (shown.length) view.shown = Object.fromEntries(shown);
    }

    const rawEdges = (entry as { edges?: unknown }).edges;
    if (rawEdges && typeof rawEdges === "object" && !Array.isArray(rawEdges)) {
      const edges: NonNullable<ViewRecord["edges"]> = {};
      for (const [id, rec] of Object.entries(rawEdges as Record<string, unknown>)) {
        if (!id || !rec || typeof rec !== "object") continue;
        const route: NonNullable<ViewRecord["edges"]>[string] = {};
        // The middle is said too: a level keeps a line's words at one end unless told where they go.
        const labelT = num((rec as { labelT?: unknown }).labelT, NaN);
        if (!Number.isNaN(labelT)) route.labelT = clamp(labelT, 0.15, 0.85);
        const start = validateAnchor((rec as { start?: unknown }).start);
        if (start) route.start = start;
        const end = validateAnchor((rec as { end?: unknown }).end);
        if (end) route.end = end;
        const points = validateEdgePoints((rec as { points?: unknown }).points);
        if (points) route.points = points;
        if (Object.keys(route).length) edges[id] = route;
      }
      if (Object.keys(edges).length) view.edges = edges;
    }

    if (view.nodes || view.sides || view.shown || view.edges) out[focusId] = view;
  }
  return Object.keys(out).length ? out : undefined;
}

// ─── Collapse ────────────────────────────────────────────────────────────────

/** Rendered size of a collapsed container chip. Stored w/h keep the expanded size. */
export const COLLAPSED_SIZE = { w: 180, h: 44 } as const;

/** Ids of nodes whose descendants are hidden below them (they render closed). */
function hiddenBelow(t: DiagramTemplate, closed: ReadonlySet<string>, open?: ReadonlySet<string>, away?: ReadonlySet<string>): Set<string> {
  // What stands outside its parent is on the parent's own level only, even
  // when the parent is a group whose other children are drawn right here.
  const hidden = new Set<string>(t.nodes.filter((n) => (n.outside && n.parentId && !open?.has(n.parentId)) || away?.has(n.id)).map((n) => n.id));
  if (!closed.size && !hidden.size) return hidden;

  let grew = true;
  while (grew) {
    grew = false;
    for (const node of t.nodes) {
      if (!node.parentId || hidden.has(node.id)) continue;
      if (closed.has(node.parentId) || hidden.has(node.parentId)) {
        hidden.add(node.id);
        grew = true;
      }
    }
  }
  return hidden;
}

/** Parents whose kind is not a container: their children are drill-in detail. */
function cardParentIds(t: DiagramTemplate, containerKinds?: readonly string[]): Set<string> {
  const containerSet = new Set(containerKinds ?? CONTAINER_KINDS);
  const parentIds = new Set(t.nodes.map((n) => n.parentId).filter((p): p is string => !!p));
  return new Set(
    t.nodes.filter((n) => parentIds.has(n.id) && !containerSet.has(n.kind as string)).map((n) => n.id),
  );
}

/**
 * Containers the document folds: with `settings.groupContents` at "hide",
 * every container that has something inside it. An empty frame hides nothing,
 * so it stays open — the same rule a drill-in view applies when it chips the
 * groups on a level (`scopedView`). Empty under any other setting.
 *
 * Distinct from a group's own `collapsed` flag, and never written into it: the
 * setting is one switch over the whole document, and flipping it back to
 * "show" must reopen exactly what was open before.
 */
export function foldedContainers(
  t: DiagramTemplate,
  opts: { containerKinds?: readonly string[] } = {},
): Set<string> {
  if (t.settings?.groupContents !== "hide") return new Set();
  const containerSet = new Set(opts.containerKinds ?? CONTAINER_KINDS);
  const parentIds = new Set(t.nodes.filter((n) => !n.outside).map((n) => n.parentId).filter((p): p is string => !!p));
  return new Set(
    t.nodes
      .filter((n) => containerSet.has(n.kind as string) && parentIds.has(n.id))
      .map((n) => n.id),
  );
}

/**
 * Every container rendering closed — as a chip, contents folded away — for
 * either reason: its own `collapsed` flag, or the document folding it (see
 * `foldedContainers`). The one set every renderer sizes chips from, so the
 * canvas, the image exporters and the export crop cannot disagree about
 * which frames are drawn.
 */
export function closedContainers(
  t: DiagramTemplate,
  opts: { containerKinds?: readonly string[] } = {},
): Set<string> {
  const closed = foldedContainers(t, opts);
  for (const n of t.nodes) if (n.collapsed && !isTopicKind(n.kind)) closed.add(n.id);
  return closed;
}

/**
 * Every node hidden because an ancestor renders closed — a collapsed or
 * folded container or a non-container parent (whose children are drill-in
 * detail, its next C4 level, never shown inline).
 *
 * The closed node itself stays visible (chip or card); its descendants
 * disappear. Shared by `toReactFlow` and `fromReactFlow` so both sides agree
 * on what "was hidden" means — if they disagreed, an edit while a group is
 * collapsed would judge its children as user-deleted and destroy them, the
 * same data-loss class as the provider-toggle bugs.
 */
export function hiddenByCollapse(
  t: DiagramTemplate,
  opts: { containerKinds?: readonly string[] } = {},
): Set<string> {
  const closed = closedContainers(t, opts);
  for (const id of cardParentIds(t, opts.containerKinds)) closed.add(id);
  return hiddenBelow(t, closed, undefined, foldedTopics(t.nodes, t.edges));
}

/**
 * Only the nodes hidden inline by non-container parents — transient collapse
 * flags deliberately ignored. This is the set view derivation keys on: which
 * level a node belongs to must not change when the user collapses a group.
 *
 * Seen from `within`, a node of the document, what that node is in is open:
 * the others in there with it stand beside it, however deep it is.
 */
export function hiddenInline(
  t: DiagramTemplate,
  containerKinds?: readonly string[],
  within?: string,
): Set<string> {
  const open = new Set<string>();
  if (within !== undefined) {
    const parentOf = new Map(t.nodes.map((n) => [n.id, n.parentId]));
    for (let at = parentOf.get(within); at && !open.has(at); at = parentOf.get(at)) open.add(at);
  }
  return hiddenBelow(t, new Set([...cardParentIds(t, containerKinds)].filter((id) => !open.has(id))), open);
}

/** A line as a canvas draws it: between the boxes that show there, which may be round what it is really to. */
export interface RolledLine {
  edge: DiagramEdge;
  source: string;
  target: string;
  /** Moved off its own ends, on to boxes that hold them. */
  rerouted: boolean;
  /** Drawn for several lines, so that what one of them says is not said. */
  summarising: boolean;
  /** The words to draw on it. */
  label: string;
  /** The lines it is drawn for besides itself, which aren't drawn. */
  under: readonly DiagramEdge[];
}

/**
 * The lines a canvas draws for these, `anchor` saying which box shows for a
 * node. One whose ends both show is itself. The rest are drawn once a pair,
 * and not at all where a line of the canvas's own already runs the same way
 * between those boxes: that says what this canvas has to say of the two, and
 * the others are the detail of it, for the levels inside. One that stands for
 * several says only what they all say. Wiring inside one box is not drawn;
 * a loop the document states is.
 */
export function rollUpLines(edges: readonly DiagramEdge[], anchor: (nodeId: string) => string): RolledLine[] {
  const key = (source: string, target: string) => `${source}\u0000${target}`;
  /** The first line of the canvas's own between two boxes, which speaks for those inside them. */
  const own = new Map<string, DiagramEdge>();
  const alike = new Map<string, DiagramEdge[]>();
  const placed = edges.map((edge) => {
    const source = anchor(edge.source);
    const target = anchor(edge.target);
    const rerouted = source !== edge.source || target !== edge.target;
    const pair = key(source, target);
    if (!rerouted) {
      if (!own.has(pair)) own.set(pair, edge);
    }
    else (alike.get(pair) ?? alike.set(pair, []).get(pair)!).push(edge);
    return { edge, source, target, rerouted, pair };
  });
  return placed.flatMap(({ edge, source, target, rerouted, pair }): RolledLine[] => {
    const before = (edge as ViewEdge).under ?? [];
    if (!rerouted) {
      const under = source !== target && own.get(pair) === edge ? (alike.get(pair) ?? []) : [];
      return [{ edge, source, target, rerouted, summarising: false, label: edge.label, under: [...before, ...under] }];
    }
    const all = alike.get(pair)!;
    if (source === target || own.has(pair) || all[0] !== edge) return [];
    const said = all.every((e) => e.label === edge.label);
    return [{ edge, source, target, rerouted, summarising: all.length > 1, label: said ? edge.label : "", under: [...before, ...all.slice(1)] }];
  });
}

/**
 * Where a line's end is, settled: the box it is drawn to, and the part inside
 * that it goes on to, if there is one and it is in there. An open frame draws
 * what it holds, so there the line goes as far as what shows.
 */
function settleEnd(id: string, part: unknown, byId: ReadonlyMap<string, DiagramNode>, containers: ReadonlySet<string>): { id: string; part?: string } {
  if (typeof part !== "string" || part === id || !byId.has(part)) return { id };
  /** From just inside the box down to the part. */
  const way: DiagramNode[] = [];
  let at = byId.get(part);
  for (; at && at.id !== id && !way.includes(at); at = at.parentId ? byId.get(at.parentId) : undefined) way.unshift(at);
  if (at?.id !== id) return { id };
  let end = id;
  while (way.length && containers.has(byId.get(end)!.kind as string) && !way[0]!.outside) end = way.shift()!.id;
  return way.length ? { id: end, part } : { id: end };
}

/**
 * Where an edge endpoint attaches while collapse hides its node: the nearest
 * visible ancestor — by construction a collapsed container rendering as a chip.
 */
export function visibleAnchor(
  nodeId: string,
  byId: Map<string, DiagramNode>,
  hidden: ReadonlySet<string>,
): string {
  let id = nodeId;
  const guard = new Set<string>();
  while (hidden.has(id) && !guard.has(id)) {
    guard.add(id);
    const parent = byId.get(id)?.parentId;
    if (!parent) break;
    id = parent;
  }
  return id;
}

/**
 * Lines that only a box's own level shows: from something standing outside its
 * frame (`DiagramNode.outside`) to the box, or to what is in it. Anywhere else
 * both ends are inside the box, and for an open group, drawn with its contents
 * showing, that leaves a line from one of them to the group round it.
 */
export function levelOnlyEdges(t: DiagramTemplate): Set<string> {
  const only = new Set<string>();
  if (!t.nodes.some((n) => n.outside && n.parentId)) return only;
  const byId = new Map(t.nodes.map((n) => [n.id, n]));
  /** The node and all round it, innermost first. */
  const pathOf = (id: string): string[] => {
    const path: string[] = [];
    for (let at = byId.get(id); at && !path.includes(at.id); at = at.parentId ? byId.get(at.parentId) : undefined) path.push(at.id);
    return path;
  };
  for (const e of t.edges) {
    if (e.source === e.target) continue;
    const ends = [pathOf(e.source), pathOf(e.target)] as const;
    // The outermost box one end stands outside of, and whether the other is that box or in it.
    if (ends.some((path, i) => path.some((id) => byId.get(id)!.outside && ends[1 - i]!.includes(byId.get(id)!.parentId!)))) only.add(e.id);
  }
  return only;
}

/** Synthetic id marker for edges re-routed to a collapsed chip. */
export const COLLAPSED_EDGE_PREFIX = "collapsed:";
export const isCollapsedEdgeId = (id: string) => id.startsWith(COLLAPSED_EDGE_PREFIX);

/**
 * Synthetic id markers for elements a scoped view derives (see scope.ts): the
 * boundary frame standing for the focused node, and ghost stand-ins for
 * elements outside the focused level. Like `collapsed:` and the React Flow
 * `zone:` prefix, these are RESERVED — a document element whose own id starts
 * with one of them would be stripped as a view artifact on the next canvas
 * round-trip.
 */
export const BOUNDARY_NODE_PREFIX = "boundary:";
export const GHOST_NODE_PREFIX = "ghost:";
/** Ghost EDGES share the "ghost:" string — node and edge ids never mix. */
export const GHOST_EDGE_PREFIX = "ghost:";
export const isBoundaryNodeId = (id: string) => id.startsWith(BOUNDARY_NODE_PREFIX);
export const isGhostNodeId = (id: string) => id.startsWith(GHOST_NODE_PREFIX);
export const isGhostEdgeId = (id: string) => id.startsWith(GHOST_EDGE_PREFIX);

/**
 * What a level's view says of how to draw a node, beyond the node itself: as an
 * icon and a name (`brief`), as the card a side's neighbours are listed on
 * (`card`), or not at all, one name standing for it and others (`folded`, `more`).
 * Worked out with the view and never part of a document: validation drops it.
 */
export type ViewNode = DiagramNode & { brief?: NodeBrief; card?: LevelCard; folded?: true; more?: LevelMore; /** What a method numbers it: see `methodNumbers`. */ number?: string; /** Its place in a mind map or a fishbone. */ topic?: TopicLook };
/** A card listing what stands on one side of a level's frame. */
export interface LevelCard {
  /** How many it lists. */
  count: number;
}
/** What one name at the end of a crowded side stands for. */
export interface LevelMore {
  side: LevelSide;
  /** The names of the ones it stands for. None where the side has been opened, and this shuts it again. */
  names: string[];
}
/**
 * What a level's view keeps quiet about a line: "words", which its neighbour
 * says instead, or the whole "line", drawn only while one of its ends is
 * pointed at or selected.
 */
export type EdgeHush = "words" | "line";
/** A line as a level's view has it. Like `ViewNode`, never part of a document. */
export type ViewEdge = DiagramEdge & {
  hush?: EdgeHush;
  /** A mind map's branch: the colour of what it leads to. */
  branch?: string;
  /** Lines of the document that run the same way between the same two here, and aren't drawn because this one is. */
  under?: readonly DiagramEdge[];
};

/** The document id a ghost stands in for — the target of click-to-navigate. */
export const ghostSourceId = (id: string) => id.slice(GHOST_NODE_PREFIX.length);

// ─── Provider-driven visibility ──────────────────────────────────────────────

export interface Visibility {
  nodes: Set<string>;
  edges: Set<string>;
  /** Nodes hidden by the current provider selection, for reporting in the UI. */
  hiddenNodeCount: number;
}

/**
 * Which nodes and edges render under the current provider selection.
 *
 * A node is hidden when it sits on a zone and declares a `providers` list that
 * excludes that zone's active provider. Hiding cascades through `parentId` —
 * hiding a group must hide everything nested inside it, or orphaned children
 * would float over the canvas. Edges hide with either endpoint.
 *
 * On a level's view, what a crowded side folds (`ViewNode.folded`) isn't drawn either.
 */
export function visibleElements(template: DiagramTemplate): Visibility {
  const zoneById = new Map((template.zones ?? []).map((z) => [z.id, z]));

  const hidden = new Set<string>();
  for (const node of template.nodes) {
    if ((node as ViewNode).folded) hidden.add(node.id);
    if (!node.zoneId || !node.providers?.length) continue;
    const zone = zoneById.get(node.zoneId);
    if (!zone) continue;
    if (!node.providers.includes(zone.provider)) hidden.add(node.id);
  }

  // Cascade to descendants of anything hidden, and to what sits on its edge.
  let grew = true;
  while (grew) {
    grew = false;
    for (const node of template.nodes) {
      if (((node.parentId && hidden.has(node.parentId)) || (node.attached && hidden.has(node.attached.to))) && !hidden.has(node.id)) {
        hidden.add(node.id);
        grew = true;
      }
    }
  }

  const nodes = new Set(template.nodes.filter((n) => !hidden.has(n.id)).map((n) => n.id));

  const nodeById = new Map(template.nodes.map((n) => [n.id, n]));
  const edges = new Set(
    template.edges
      .filter((e) => {
        // An edge always needs both ends present.
        if (!nodes.has(e.source) || !nodes.has(e.target)) return false;
        if (!e.providers?.length) return true;
        // Borrow membership from the source, then the target. With neither
        // zoned there is nothing to compare against, so the list is ignored.
        const zoneId = nodeById.get(e.source)?.zoneId ?? nodeById.get(e.target)?.zoneId;
        if (!zoneId) return true;
        const zone = zoneById.get(zoneId);
        return !zone || e.providers.includes(zone.provider);
      })
      .map((e) => e.id),
  );
  return { nodes, edges, hiddenNodeCount: hidden.size };
}

// ─── Zone membership reconciliation ──────────────────────────────────────────
//
// `zoneId` and node position can disagree, and which one is right depends on
// how they came to disagree — so there are two reconcilers, not one:
//
//   editor  → the user dragged something, so GEOMETRY is truth
//   import  → an author declared membership, so the DECLARATION is truth
//
// Without the first, dragging a zone over some nodes leaves them un-enrolled:
// they look enclosed but the provider toggle ignores them. Without the second,
// LLM output that gets membership right and coordinates slightly wrong loses
// the membership entirely.

/**
 * Recompute every node's `zoneId` from where it actually sits.
 *
 * Uses the node's centre and shape-aware containment, so an L-shaped zone's
 * notch does not enrol anything. Call after any change to zone geometry.
 *
 * Nodes hidden inline under a non-container parent are SKIPPED: their
 * coordinates live in that parent's drilled canvas, so their absolute centre
 * is meaningless against root-space zone boxes — the declared membership
 * passes through verbatim.
 */
export function assignZonesByGeometry(
  template: DiagramTemplate,
  opts: { containerKinds?: readonly string[] } = {},
): DiagramTemplate {
  const zones = template.zones ?? [];
  if (!zones.length) {
    // No zones left — clear stale ids rather than leaving dangling references.
    if (!template.nodes.some((n) => n.zoneId)) return template;
    return { ...template, nodes: template.nodes.map((n) => ({ ...n, zoneId: null })) };
  }

  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const drillHidden = hiddenInline(template, opts.containerKinds);
  let changed = false;

  const nodes = template.nodes.map((node) => {
    if (drillHidden.has(node.id)) return node;
    const { x, y } = absolutePosition(node, byId);
    const zone = zoneAt(zones, x + node.w / 2, y + node.h / 2);
    const zoneId = zone?.id ?? null;
    if (zoneId === (node.zoneId ?? null)) return node;
    changed = true;
    return { ...node, zoneId };
  });

  // A mark on a box's edge is where the box is, however far it hangs over.
  return changed ? reattach({ ...template, nodes }) : template;
}

/**
 * Move nodes so they satisfy the `zoneId` they declare.
 *
 * The inverse of `assignZonesByGeometry`, for freshly imported or generated
 * documents where the declaration is the author's intent and the coordinates
 * are the unreliable part.
 *
 * Only touches root-level nodes: a node inside a group is positioned relative
 * to that group, so moving it would fight the group's own layout. Its zone is
 * corrected by geometry instead.
 */
export function snapNodesIntoZones(
  template: DiagramTemplate,
  opts: { containerKinds?: readonly string[] } = {},
): DiagramTemplate {
  const zones = template.zones ?? [];
  if (!zones.length) return template;
  const zoneById = new Map(zones.map((z) => [z.id, z]));
  let changed = false;

  const nodes = template.nodes.map((node) => {
    if (!node.zoneId || node.parentId) return node;
    const zone = zoneById.get(node.zoneId);
    if (!zone) return node;
    if (pointInZone(zone, node.x + node.w / 2, node.y + node.h / 2)) return node;
    const { x, y } = clampBoxIntoZone({ x: node.x, y: node.y, w: node.w, h: node.h }, zone);
    if (x === node.x && y === node.y) return node;
    changed = true;
    return { ...node, x, y };
  });

  // Nodes the snap could not fix (nested, or in a zone that no longer exists)
  // still need their membership to match reality.
  return assignZonesByGeometry(changed ? { ...template, nodes } : template, opts);
}

/**
 * Minimum node sizes by kind class. These mirror the editor's resize-handle
 * minima (react/nodes.tsx), which read this table — one source of truth for
 * "how small can it get" whether the user drags a corner or a zone scales it.
 */
/**
 * The class a press must land on to drag a zone. Shared by the renderer (which
 * puts it on the header chip and on a selected zone's grab pad) and by both
 * places that build a zone's React Flow node, so the two can never drift.
 */
export const ZONE_DRAG_HANDLE = ".as-zone__grab";

export const NODE_MIN_SIZE = {
  shape: { w: 110, h: 52 },
  // A glyph is a mark, not a box of text: its name hangs under it.
  glyph: { w: 20, h: 20 },
  group: { w: 160, h: 120 },
  annotation: { w: 80, h: 28 },
} as const;

/** A zone's bounding box, absolute canvas coordinates. */
export interface ZoneBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ScaleZoneOptions {
  /**
   * Root-level member ids captured BEFORE the gesture. Defaults to nodes with
   * `zoneId === zoneId` and no parent — pass explicitly when membership may
   * have been re-judged mid-gesture (the editor derives the document every
   * frame of a resize drag, and `assignZonesByGeometry` re-judges membership
   * against the mid-drag box).
   */
  memberIds?: readonly string[];
  /** Kinds that clamp to the group minimum. Defaults to CONTAINER_KINDS. */
  containerKinds?: readonly string[];
  /** Kinds that clamp to the annotation minimum. Defaults to ANNOTATION_KINDS. */
  annotationKinds?: readonly string[];
}

/**
 * Move a zone's box from `before` to `after` and scale its members with it —
 * positions relative to the box and node sizes, per axis, so the layout
 * inside the zone keeps its proportions.
 *
 * Only root-level members transform directly; descendants follow by having
 * their parent-relative offsets and sizes scaled by the same factors, so a
 * group's inner layout tracks the group (offsetting them absolutely would
 * double the shift — see the same rule in clipboard.ts's pasteFragment).
 * Locked nodes scale too: `locked` guards individual gestures, and this is a
 * zone-level transform of everything the zone contains. Sizes clamp to the
 * per-kind minima, so extreme shrinks trade strict proportionality for
 * legibility. Polygon points are untouched — they are normalised 0..1, so the
 * silhouette rides the box for free.
 *
 * Degenerate axes pass through: a `before` width/height of zero scales that
 * axis by 1 rather than producing NaN. Returns the SAME template reference
 * when there is nothing to do (unknown zone, or no members and the box
 * already at `after`), so callers can skip re-materialising.
 */
export function scaleZoneMembers(
  template: DiagramTemplate,
  zoneId: string,
  before: ZoneBox,
  after: ZoneBox,
  opts: ScaleZoneOptions = {},
): DiagramTemplate {
  const zone = (template.zones ?? []).find((z) => z.id === zoneId);
  if (!zone) return template;

  const rawSx = after.w / before.w;
  const rawSy = after.h / before.h;
  const sx = before.w > 0 && Number.isFinite(rawSx) ? rawSx : 1;
  const sy = before.h > 0 && Number.isFinite(rawSy) ? rawSy : 1;

  const memberSet = new Set(
    opts.memberIds ??
      template.nodes.filter((n) => n.zoneId === zoneId && !n.parentId).map((n) => n.id),
  );

  const boxUnchanged =
    zone.x === after.x && zone.y === after.y && zone.w === after.w && zone.h === after.h;
  if (!memberSet.size && boxUnchanged) return template;

  const containerSet = new Set(opts.containerKinds ?? CONTAINER_KINDS);
  const annotationSet = new Set(opts.annotationKinds ?? ANNOTATION_KINDS);
  const minFor = (kind: string) =>
    containerSet.has(kind)
      ? NODE_MIN_SIZE.group
      : annotationSet.has(kind)
        ? NODE_MIN_SIZE.annotation
        : NODE_MIN_SIZE.shape;

  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const descendsFromMember = (node: DiagramNode): boolean => {
    // Parent cycles are broken at validation time, but guard anyway.
    let parentId = node.parentId;
    let guard = 0;
    while (parentId && guard++ < 10_000) {
      if (memberSet.has(parentId)) return true;
      parentId = byId.get(parentId)?.parentId ?? null;
    }
    return false;
  };

  const nodes = template.nodes.map((node) => {
    const min = minFor(node.kind);
    // A glyph is a mark of a chosen size, not a box of room: it keeps its
    // size and its place in the zone, by its middle. Stretched with the zone
    // an icon would stop being square, and at a card's floor be 110 wide.
    const glyph = isGlyphKind(node.kind);
    if (memberSet.has(node.id) && !node.parentId) {
      if (glyph) {
        return {
          ...node,
          x: after.x + (node.x + node.w / 2 - before.x) * sx - node.w / 2,
          y: after.y + (node.y + node.h / 2 - before.y) * sy - node.h / 2,
        };
      }
      return {
        ...node,
        x: after.x + (node.x - before.x) * sx,
        y: after.y + (node.y - before.y) * sy,
        w: Math.max(min.w, node.w * sx),
        h: Math.max(min.h, node.h * sy),
      };
    }
    if (node.parentId && descendsFromMember(node)) {
      // Parent-relative: scaling the offset keeps the child at the same
      // fraction of its container.
      if (glyph) {
        return { ...node, x: (node.x + node.w / 2) * sx - node.w / 2, y: (node.y + node.h / 2) * sy - node.h / 2 };
      }
      return {
        ...node,
        x: node.x * sx,
        y: node.y * sy,
        w: Math.max(min.w, node.w * sx),
        h: Math.max(min.h, node.h * sy),
      };
    }
    return node;
  });

  const zones = (template.zones ?? []).map((z) =>
    z.id === zoneId ? { ...z, x: after.x, y: after.y, w: after.w, h: after.h } : z,
  );

  // Waypoints are canvas-absolute, so a route between two transformed nodes
  // must ride the same transform or it would stay behind at the old location.
  // An edge with only one end inside keeps its points: half a transform would
  // bend it unpredictably, and the untouched route still ends where the
  // outside node still is.
  const moved = new Set<string>();
  for (const node of template.nodes) {
    if ((memberSet.has(node.id) && !node.parentId) || (node.parentId && descendsFromMember(node))) {
      moved.add(node.id);
    }
  }
  const needsRouteScale = template.edges.some(
    (e) => e.points && moved.has(e.source) && moved.has(e.target),
  );
  const edges = needsRouteScale
    ? template.edges.map((e) => {
        if (!e.points || !moved.has(e.source) || !moved.has(e.target)) return e;
        return {
          ...e,
          points: e.points.map(([px, py]): [number, number] => [
            Math.round(after.x + (px - before.x) * sx),
            Math.round(after.y + (py - before.y) * sy),
          ]),
        };
      })
    : template.edges;

  return { ...template, nodes, zones, edges };
}

/** Set one zone's active provider, ignoring providers it doesn't offer. */
export function setZoneProvider(
  template: DiagramTemplate,
  zoneId: string,
  provider: string,
): DiagramTemplate {
  return {
    ...template,
    zones: (template.zones ?? []).map((z) =>
      z.id === zoneId && z.providers.includes(provider) ? { ...z, provider } : z,
    ),
  };
}

/**
 * Drive every zone to one provider — the "show me the all-AWS build" control.
 * Zones that don't offer the provider keep their current selection rather than
 * being forced onto something they can't represent.
 */
export function setAllZoneProviders(template: DiagramTemplate, provider: string): DiagramTemplate {
  return {
    ...template,
    zones: (template.zones ?? []).map((z) =>
      z.providers.includes(provider) ? { ...z, provider } : z,
    ),
  };
}

/** Every provider offered by any zone, in first-seen order. */
export function templateProviders(template: DiagramTemplate): string[] {
  const out: string[] = [];
  for (const zone of template.zones ?? []) {
    for (const p of zone.providers) if (!out.includes(p)) out.push(p);
  }
  return out;
}

/**
 * The provider every zone currently sits on, or null when they differ.
 * Drives the "Mixed" state of the global scenario control.
 */
export function activeScenario(template: DiagramTemplate): string | null {
  const zones = template.zones ?? [];
  if (!zones.length) return null;
  const first = zones[0].provider;
  return zones.every((z) => z.provider === first) ? first : null;
}

/**
 * Null out the `parentId` that closes each parent cycle (a→b→a).
 * The original code guarded traversals with a depth counter, which stopped the
 * infinite loop but left the document in a state that laid out nonsensically
 * and could not round-trip. Breaking the cycle at validation time means every
 * downstream consumer can assume the parent graph is a forest.
 */
function breakParentCycles(nodes: DiagramNode[], byId: Map<string, DiagramNode>): void {
  const state = new Map<string, "visiting" | "done">();

  for (const start of nodes) {
    if (state.get(start.id) === "done") continue;

    // Walk this node's ancestor chain, marking as we go.
    const path: DiagramNode[] = [];
    let cur: DiagramNode | undefined = start;

    while (cur) {
      const seenState = state.get(cur.id);
      if (seenState === "done") break;
      if (seenState === "visiting") {
        // `cur` is already on the current path — the edge into it closes a
        // cycle. Cut it at `cur` itself, which is the deepest repeated node.
        cur.parentId = null;
        break;
      }
      state.set(cur.id, "visiting");
      path.push(cur);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }

    for (const n of path) state.set(n.id, "done");
  }
}

/**
 * A usable element id from whatever the document carried, or null.
 *
 * Numbers are coerced: `"id": 1` means a node called "1", and every reference
 * to it (`source`, `parentId`, `zoneId`) is stringified the same way, so the
 * graph still joins up. Objects, arrays, booleans, null and the empty string
 * have no honest reading and are refused — which drops the element, the only
 * case where that is the right answer.
 */
export function idOf(raw: unknown): string | null {
  if (typeof raw === "string") return raw.trim() || null;
  if (typeof raw === "number") return Number.isFinite(raw) ? String(raw) : null;
  if (typeof raw === "bigint") return String(raw);
  return null;
}

/**
 * A list of non-empty strings from whatever was written.
 *
 * A bare string is the common single-value slip (`"providers": "aws"`), and
 * DROPPING it inverts the meaning — an AWS-only node would become visible on
 * every provider — so it is repaired into a one-element list. An empty result
 * comes back as undefined, so "no list" and "list of nothing" stay the same
 * thing to every caller.
 */
/**
 * A story-point estimate: a finite number, zero or more. A numeric string
 * ("3", "0.5") is what a hand-edited file or a model often writes, so it is
 * read as the number it spells; anything else is dropped rather than kept.
 */
function storyPointsOf(raw: unknown): number | undefined {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** The dates a task or a milestone was agreed at, or undefined when neither reads as one. */
function validateWorkBaseline(raw: unknown): WorkBaseline | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const { startDate, date } = raw as Record<string, unknown>;
  const start = normalizeDate(startDate);
  const due = normalizeDate(date);
  return start || due ? { ...(start ? { startDate: start } : {}), ...(due ? { date: due } : {}) } : undefined;
}

function stringList(raw: unknown): string[] | undefined {
  const items = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : null;
  if (!items) return undefined;
  const out = [
    ...new Set(
      items
        .map((t) => (typeof t === "string" || typeof t === "number" ? String(t).trim() : ""))
        .filter(Boolean),
    ),
  ];
  return out.length ? out : undefined;
}

/**
 * Schemes a node's ↗ link may use.
 *
 * The link is rendered as a real anchor, and documents arrive from an LLM
 * proxy, a paste, a dropped file and the system clipboard — so a scheme that
 * EXECUTES when clicked is dropped rather than trusted. Relative and
 * scheme-relative links pass through: they inherit the page's own scheme and
 * can only ever be a navigation.
 */
const SAFE_URL_SCHEMES: readonly string[] = ["http:", "https:", "mailto:", "tel:", "ftp:"];

/** Prefix marking a cross-DOCUMENT link, resolved by the host, never fetched. */
export const FILE_LINK_PREFIX = "file:";

export function safeUrl(raw: unknown): string {
  const url = typeof raw === "string" ? raw.trim() : "";
  if (!url) return "";
  // The internal cross-file reference (`file:Order flow`). It never becomes an
  // href — the ↗ hands it to `onNavigateFile` — so it is not a scheme at all.
  if (url.slice(0, FILE_LINK_PREFIX.length).toLowerCase() === FILE_LINK_PREFIX) return url;

  // Browsers strip control characters and whitespace from INSIDE a scheme
  // before acting on it, so "java\nscript:x" is a javascript: URL however it
  // reads here. Judge the flattened form, which is what the browser will see.
  const flat = url.replace(/[\u0000-\u0020\u007f-\u00a0]/g, "");
  const colon = flat.indexOf(":");
  const pathStart = flat.search(/[/?#]/);
  // No colon, or the path starts before it ("/a:b") — a relative link.
  if (colon < 0 || (pathStart >= 0 && pathStart < colon)) return url;
  return SAFE_URL_SCHEMES.includes(flat.slice(0, colon + 1).toLowerCase()) ? url : "";
}

/** What a link is to, which picks its icon. */
export const LINK_KINDS = ["pr", "ci", "log", "doc", "other"] as const;
/** One of `LINK_KINDS`. */
export type LinkKind = (typeof LINK_KINDS)[number];

/** One of a node's links (`DiagramNode.links`). */
export interface NodeLink {
  /** Checked as `url` is: a navigation, never a script. */
  url: string;
  /** What the chooser calls it; absent, the URL's host and path. */
  label?: string;
  /** What it is a link to — picks its icon. */
  kind?: LinkKind;
}

/** How many links a node keeps. */
export const MAX_NODE_LINKS = 20;

/** Coerce `links`: a URL each (a bare string is one), safe, at most `MAX_NODE_LINKS`, each once. */
export function validateLinks(raw: unknown): NodeLink[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: NodeLink[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (out.length >= MAX_NODE_LINKS) break;
    const r = typeof entry === "string" ? { url: entry } : entry && typeof entry === "object" ? (entry as Record<string, unknown>) : null;
    const url = r ? safeUrl(r.url) : "";
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const label = typeof r!.label === "string" ? [...r!.label.replace(/\s+/g, " ").trim()].slice(0, 60).join("") : "";
    const kind = LINK_KINDS.includes(r!.kind as LinkKind) ? (r!.kind as LinkKind) : undefined;
    out.push({ url, ...(label ? { label } : {}), ...(kind ? { kind } : {}) });
  }
  return out.length ? out : undefined;
}

/** When a running step counts as stalled (`settings.heartbeat`). */
export interface HeartbeatSettings {
  /** How long without a word before it is stale: `90s`, `15m`, `2h`. Default `15m`. */
  after?: string;
  /** Which elements are running, so can stall. Default: `data.status` is "running". */
  when?: StyleCondition;
}

/** The default window before a running step counts as stalled. */
export const DEFAULT_HEARTBEAT_AFTER = "15m";

/** How the numbers of a box's parts make one for a box that has none: added up, or their average. */
export const PARTS_TOGETHER = ["total", "average"] as const;
export type PartsTogether = (typeof PARTS_TOGETHER)[number];

/** Which number the boxes are shaded by (`settings.shade`), and how it reads. */
export interface ShadeSettings {
  /** The number, as Hotspots names it: `data.<key>`, `storyPoints` or `metric:<name>`. */
  by: string;
  /** Which end is the bad one, and the darkest. Absent, told from its name: a low coverage, a high count. */
  worse?: "low" | "high";
  /** How a box without one takes its parts'. Absent, told from its name: shares and ages are averaged. */
  parts?: PartsTogether;
}

/** Coerce `settings.shade`. A bare name is one of the `data` numbers. */
function validateShade(raw: unknown): ShadeSettings | undefined {
  const r = typeof raw === "string" ? { by: raw } : raw;
  if (!r || typeof r !== "object" || Array.isArray(r)) return undefined;
  const { by, worse, parts } = r as Record<string, unknown>;
  const name = typeof by === "string" ? by.trim().slice(0, 120) : "";
  if (!name) return undefined;
  return {
    by: name === "storyPoints" || /^(data\.|metric:)./.test(name) ? name : `data.${name}`,
    ...(worse === "low" || worse === "high" ? { worse } : {}),
    ...(parts === "total" || parts === "average" ? { parts } : {}),
  };
}

function validateHeartbeat(raw: unknown): HeartbeatSettings | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const after = typeof r.after === "string" && parseDuration(r.after) !== null ? r.after.trim() : undefined;
  const when = r.when !== undefined ? readCondition(r.when) : null;
  const out: HeartbeatSettings = { ...(after ? { after } : {}), ...(when ? { when } : {}) };
  return Object.keys(out).length ? out : undefined;
}

/**
 * Coerce to a finite number.
 *
 * Note `Number(null)` and `Number("")` are both 0, not NaN — so absent values
 * have to be rejected explicitly or a missing width becomes a zero width.
 */
function num(v: unknown, fallback: number): number {
  return givesNumber(v) ? Number(v) : fallback;
}

/** Whether a value says a number, as `num` reads it: blank and unreadable ones don't. */
export function givesNumber(v: unknown): boolean {
  return v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v));
}

/** Like `num`, but for values where zero and negatives are meaningless. */
function positive(v: unknown, fallback: number): number {
  const n = num(v, fallback);
  return n > 0 ? n : fallback;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Coerce a colour into canonical lowercase `#rrggbb`, or null.
 *
 * Accepts `#rgb` (expanded), `#rrggbb`, `#rrggbbaa` (CSS 8-digit hex), and
 * `#rrggbb/NN` (NN = percent). An alpha, however written, comes back as a
 * separate 0..1 number rather than staying inside the colour — the schema
 * stores fill opacity in one place (`opacity`), and a second copy riding the
 * hex would drift from it.
 */
function normalizeHexColor(raw: unknown): { hex: string; alpha?: number } | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim().toLowerCase();

  const slash = /^(#[0-9a-f]{3}|#[0-9a-f]{6})\/(\d{1,3})$/.exec(text);
  const base = slash ? slash[1] : text;
  let alpha: number | undefined = slash ? clamp(Number(slash[2]), 0, 100) / 100 : undefined;

  let hex: string | null = null;
  if (/^#[0-9a-f]{6}$/.test(base)) hex = base;
  else if (/^#[0-9a-f]{3}$/.test(base)) hex = `#${[...base.slice(1)].map((c) => c + c).join("")}`;
  else if (/^#[0-9a-f]{8}$/.test(base)) {
    hex = base.slice(0, 7);
    // 8-digit hex carries its own alpha; a /NN suffix on top is malformed and
    // the explicit suffix wins.
    alpha ??= Number.parseInt(base.slice(7), 16) / 255;
  }
  if (!hex) return null;
  return alpha !== undefined ? { hex, alpha } : { hex };
}

/**
 * Strip markdown fences / prose and parse the first JSON object in an LLM
 * reply or a pasted document. Lightly damaged JSON (smart quotes, trailing
 * commas, a truncated reply) is healed by json-repair rather than rejected;
 * what can't be healed throws a user-facing message pointing at the damage.
 *
 * It says nothing about what was lost on the way: `parseLlmTemplateReport`
 * (validation-report.ts) does.
 */
export function parseLlmTemplate(llmText: string, opts?: ValidateOptions): DiagramTemplate {
  return validateTemplate(parseLlmJson(llmText), opts);
}

// ─── Geometry helpers ────────────────────────────────────────────────────────

/** Absolute canvas position of a node, resolving the parent chain. */
export function absolutePosition(
  node: DiagramNode,
  byId: Map<string, DiagramNode>,
): { x: number; y: number } {
  let x = node.x;
  let y = node.y;
  let parent = node.parentId ? byId.get(node.parentId) : undefined;
  // The parent graph is a forest after validateTemplate, but guard anyway so
  // this helper is safe on hand-built input.
  const guard = new Set<string>([node.id]);
  while (parent && !guard.has(parent.id)) {
    guard.add(parent.id);
    x += parent.x;
    y += parent.y;
    parent = parent.parentId ? byId.get(parent.parentId) : undefined;
  }
  return { x, y };
}

/** Nesting depth — 0 for a root node. */
export function depthOf(node: DiagramNode, byId: Map<string, DiagramNode>): number {
  let depth = 0;
  let parent = node.parentId ? byId.get(node.parentId) : undefined;
  const guard = new Set<string>([node.id]);
  while (parent && !guard.has(parent.id)) {
    guard.add(parent.id);
    depth++;
    parent = parent.parentId ? byId.get(parent.parentId) : undefined;
  }
  return depth;
}

/**
 * Bounding box of the whole diagram in absolute coordinates, including zones —
 * a zone usually extends past the nodes sitting on it, and an export that
 * cropped to the nodes would slice its background off.
 *
 * `onlyVisible` restricts the box to what the current provider selection
 * actually renders, so exporting a scenario doesn't leave whitespace where the
 * hidden nodes would have been.
 */
export function templateBounds(
  t: DiagramTemplate,
  opts: { onlyVisible?: boolean; containerKinds?: readonly string[] } = {},
): { minX: number; minY: number; maxX: number; maxY: number } {
  const zones = t.zones ?? [];
  const visible = opts.onlyVisible ? visibleElements(t).nodes : null;
  // Children of non-container parents live in that parent's drilled canvas —
  // summing their local coords into root space would inflate the box with
  // phantom area no renderer draws.
  const drillHidden = hiddenInline(t, opts.containerKinds);
  const byId = new Map(t.nodes.map((n) => [n.id, n]));
  const containerSet = new Set(opts.containerKinds ?? CONTAINER_KINDS);

  // A closed container — collapsed itself, or folded by the document — draws
  // a chip, not its stored (expanded) frame, and its contents draw nothing at
  // all. Measuring either would leave a large blank region in the crop where
  // the frame used to be.
  const collapsed = new Set(
    [...closedContainers(t, opts)].filter((id) => containerSet.has(byId.get(id)?.kind as string)),
  );
  const insideCollapsed = (n: DiagramNode): boolean => {
    let cur = n.parentId ? byId.get(n.parentId) : undefined;
    const guard = new Set<string>([n.id]);
    while (cur && !guard.has(cur.id)) {
      if (collapsed.has(cur.id)) return true;
      guard.add(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    return false;
  };

  const nodes = t.nodes.filter(
    (n) =>
      !drillHidden.has(n.id) &&
      (!visible || visible.has(n.id)) &&
      (!collapsed.size || !insideCollapsed(n)),
  );
  if (!nodes.length && !zones.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const extend = (x: number, y: number, w: number, h: number) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
  };

  for (const zone of zones) extend(zone.x, zone.y, zone.w, zone.h);
  const drawn = new Set<string>();
  for (const n of nodes) {
    const { x, y } = absolutePosition(n, byId);
    const chip = collapsed.has(n.id);
    extend(x, y, chip ? COLLAPSED_SIZE.w : n.w, chip ? COLLAPSED_SIZE.h : n.h);
    drawn.add(n.id);
  }

  // Edge routes are drawn too. A waypoint dragged above the topmost node sits
  // outside every box, so a bounds taken from boxes alone crops the arc: the
  // line leaves the image and comes back. Only routes whose ends are both
  // drawn count — a waypoint on an edge into a hidden node draws nothing.
  const visibleEdges = opts.onlyVisible ? visibleElements(t).edges : null;
  for (const e of t.edges) {
    if (!e.points?.length) continue;
    if (visibleEdges && !visibleEdges.has(e.id)) continue;
    if (!drawn.has(e.source) || !drawn.has(e.target)) continue;
    for (const [px, py] of e.points) extend(px, py, 0, 0);
  }
  return { minX, minY, maxX, maxY };
}

// ─── React Flow conversion ───────────────────────────────────────────────────
// Declared as type aliases (not interfaces) so they carry implicit index
// signatures and are assignable to @xyflow/react's Node<T>/Edge<T> generics
// without a cast.

export type DiagramNodeData = {
  label: string;
  kind: NodeKind;
  icon: IconName;
  description: string;
  /** The node's rows — a table's columns. Absent on an ordinary box. */
  fields?: NodeField[];
  fontSize?: number;
  zoneId?: string | null;
  /** Which side of its parent's frame it stands on, on the parent's level: see `DiagramNode.outside`. */
  outside?: LevelSide;
  /** Drawn as an icon and a name, or as a side's card, by a level's view: see `ViewNode`. */
  brief?: NodeBrief;
  card?: LevelCard;
  more?: LevelMore;
  providers?: string[];
  tags?: string[];
  url?: string;
  links?: NodeLink[];
  gates?: NodeGate[];
  threats?: Threat[];
  team?: string;
  assignees?: string[];
  storyPoints?: number;
  done?: boolean;
  stage?: TaskStage | (string & {});
  states?: string[];
  priority?: TaskPriority;
  capacity?: number;
  status?: NodeStatus;
  plain?: boolean;
  locked?: boolean;
  collapsed?: boolean;
  trustBoundary?: boolean;
  date?: DiagramDate;
  startDate?: DiagramDate;
  progress?: number;
  baseline?: WorkBaseline;
  textAlign?: NodeTextAlign;
  textVAlign?: NodeTextVAlign;
  captionSide?: CaptionSide;
  markers?: NodeMarker[];
  attached?: AttachedTo;
  axes?: ChartAxes;
  at?: ChartAt;
  wrap?: boolean;
  fill?: boolean;
  outline?: NodeOutline;
  color?: string;
  fillColor?: string;
  opacity?: number;
  /** The host's free-form bag — see `DiagramNode.data`. Carried, never read. */
  data?: Record<string, unknown>;
  /**
   * Rendered only because ghost mode is on — this node is hidden by the active
   * provider selection. Purely presentational; never persisted, because it
   * describes the current view rather than the document.
   */
  ghost?: boolean;
  /**
   * A container drawn as a chip because the document's `settings.groupContents`
   * is "hide" (see `foldedContainers`). Presentational like `ghost` and never
   * persisted: the group's own `collapsed` flag is untouched underneath, so
   * flipping the setting back reopens exactly what was open before.
   */
  folded?: boolean;
  /**
   * What a mind map's topic, or a fishbone's cause, looks like where it stands
   * in its tree (trees.ts). Presentational, worked out each time and never
   * persisted.
   */
  topic?: TopicLook;
};

/** Payload for the React Flow node that renders a zone. */
export type ZoneNodeData = {
  zone: DiagramZone;
};

/** React Flow node ids are one namespace; zones get a prefix so a zone and a
 *  node may share an id without colliding. */
export const ZONE_ID_PREFIX = "zone:";
export const toZoneNodeId = (zoneId: string) => `${ZONE_ID_PREFIX}${zoneId}`;
export const fromZoneNodeId = (nodeId: string) => nodeId.slice(ZONE_ID_PREFIX.length);
export const isZoneNodeId = (nodeId: string) => nodeId.startsWith(ZONE_ID_PREFIX);

export type DiagramEdgeData = {
  style: EdgeStyle;
  color: EdgeColor;
  labelT: number;
  /** Which end the words stand at, when they don't ride the line at `labelT`. */
  labelAlign?: LabelAlign;
  label: string;
  providers?: string[];
  tech?: string;
  /** The relationship kind; see the schema field of the same name. */
  relation?: string;
  /** What a level's view keeps quiet about it: see `EdgeHush`. */
  hush?: EdgeHush;
  /** A view artifact: this line stands in for several that end inside a folded group, and is none of them. */
  bundle?: boolean;
  /** A view artifact: what threatens the lines this one is drawn for. */
  threatsInside?: Threat[];
  /** A view artifact: a mind map's branch, in the colour of what it leads to. */
  branch?: string;
  /** Doesn't shape the layout; see the schema field of the same name. */
  secondary?: boolean;
  direction?: EdgeDirection;
  /** End glyph overrides; see the schema field of the same name. */
  startHead?: EdgeHead;
  endHead?: EdgeHead;
  /** The badge at each end; see the schema field of the same name. */
  startBadge?: EndBadge;
  endBadge?: EndBadge;
  /** The part inside the box at each end; see the schema field of the same name. */
  sourcePart?: string;
  targetPart?: string;
  /** Between two tasks; see the schema fields of the same names. */
  dependency?: TaskDependency;
  lag?: number;
  threats?: Threat[];
  seq?: number;
  date?: DiagramDate;
  /**
   * The edge's OWN routing, possibly unset — this is what persists. Writing
   * the resolved value here instead would bake the diagram default onto every
   * edge, and flipping `meta.routing` later would stop affecting them.
   */
  routing?: EdgeRouting;
  /** routing ?? meta.routing ?? "curved" — what renderers/exporters draw. */
  routingResolved: EdgeRouting;
  /** Pinned attachment on the source box. Absent = floating. */
  start?: EdgeAnchor;
  /** Pinned attachment on the target box. Absent = floating. */
  end?: EdgeAnchor;
  /** Cardinality / role text rendered just inside each endpoint. */
  startLabel?: string;
  endLabel?: string;
  /** The row each end attaches to, when the endpoint has fields. */
  startField?: string;
  endField?: string;
  /** Absolute-canvas waypoints the line routes through. */
  points?: Array<[number, number]>;
  /** The host's free-form bag — see `DiagramEdge.data`. Carried, never read. */
  data?: Record<string, unknown>;
  /**
   * Set only by the read-only DiffCanvas overlay — recolours the edge by its
   * comparison state. View-only, like a node's `ghost`; never persisted
   * (`fromReactFlow` reads named fields and this is not one of them).
   */
  diffState?: "added" | "removed" | "changed";
  /**
   * Set only by the timeline view pass: this edge lands after the cursor.
   * View-only, like `diffState`. The dimming itself is a class on the edge
   * WRAPPER, which is enough for the line — but an edge's text renders
   * through the viewport portal, outside that wrapper, where CSS inheritance
   * cannot reach it. The flag is how the label learns to fade with its line.
   */
  future?: boolean;
  /**
   * Edges-on-hover display flag (see `ArchitectureStudioProps.edgesOnHover`):
   * nothing is pointing at this edge, so its line and its labels are not
   * drawn. Set on the view, never persisted — like `future`.
   */
  dormant?: boolean;
  /**
   * Set only by the path view pass: this edge is on one or more LIT paths.
   * View-only, like `future`, and on the data for the same reason — the glow
   * and its dash flow are drawn by the edge component, which is the only
   * thing that knows the line's geometry. Never persisted.
   */
  pathGlow?: PathGlow[];
  /**
   * Set only by the path view pass on a BRIGHT lit route: the key (the
   * referencing field) carrying this hop, drawn as a badge on the line.
   * View-only, like `pathGlow`; never persisted.
   */
  routeKey?: string;
};

export type RFNode = {
  /** On the canvas and not drawn: what a level's view folds. */
  hidden?: boolean;
  id: string;
  type: string;
  data: DiagramNodeData;
  position: { x: number; y: number };
  width: number;
  height: number;
  style: { width: number; height: number };
  parentId?: string;
  extent?: "parent";
  /** Groups sit behind their children and must not capture clicks meant for them. */
  zIndex?: number;
};

export type RFEdge = {
  /** On the canvas and not drawn: what a level's view folds. */
  hidden?: boolean;
  id: string;
  source: string;
  target: string;
  type: string;
  data: DiagramEdgeData;
  style: { stroke: string; strokeDasharray?: string; strokeWidth: number };
  /** The edge's painting band — EDGE_Z_INDEX, raised by its endpoints' stack. */
  zIndex?: number;
};

/**
 * The shape `fromReactFlow` reads. Deliberately looser than `RFNode`: live
 * React Flow state stores dimensions in several places depending on how the
 * node got its size (authored, measured from the DOM, or set by NodeResizer),
 * and `width`/`height` are optional there.
 */
export type RFNodeLike = {
  id: string;
  type?: string;
  data?: Partial<DiagramNodeData>;
  position: { x: number; y: number };
  width?: number | null;
  height?: number | null;
  measured?: { width?: number | null; height?: number | null };
  style?: { width?: number | string; height?: number | string };
  parentId?: string;
};

export type RFEdgeLike = {
  id: string;
  source: string;
  target: string;
  data?: Partial<DiagramEdgeData>;
};

/** First finite number among the candidates, else undefined. */
function firstSize(...values: Array<number | string | null | undefined>): number | undefined {
  for (const v of values) {
    const n = typeof v === "string" ? Number.parseFloat(v) : v;
    if (typeof n === "number" && Number.isFinite(n) && n > 0) return n;
  }
  return undefined;
}

/**
 * The canvas paints in fixed bands: zones (-1000…) under container boundaries
 * (0…depth) under edges under leaf nodes (1000…). This is the edges' band —
 * splines must clear a container's translucent body but always travel UNDER
 * the nodes themselves, never across a card. Requires the canvas to run React
 * Flow in `zIndexMode="manual"`; the default "basic" mode raises any edge
 * whose endpoint sits inside a container to that node's own z, putting the
 * spline on top of every node it crosses.
 */
export const EDGE_Z_INDEX = 500;

/** The leaf band's base: every card paints above every edge at the same level. */
export const LEAF_Z_INDEX = 1000;

/**
 * One stacking band. A node sitting ON another node — inside its box, or
 * overlapping most of it — paints in the band above it, card and attached
 * edges together, so:
 *
 *   … edges(0) < leaves(0) < edges(1) < leaves(1) …
 *
 * The gap between the two bases (500) is what keeps an edge under its OWN
 * level's cards, and the band being wider than that is what lifts a nested
 * node's wiring clear of the card it sits on. Without the lift, a node placed
 * on top of another is visible but its lines vanish underneath.
 */
export const STACK_BAND = 1000;

/** Absurd nesting shouldn't run the z-index away; 20 bands is already a lot. */
const MAX_STACK_LEVEL = 20;

/** A box in ABSOLUTE canvas coordinates, as the stacking rules see it. */
interface StackBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * How much of the smaller box has to lie inside the bigger one before it counts
 * as sitting ON it rather than merely touching it. Full containment is 1; a
 * card dropped on another and left hanging over an edge is still "on" it; two
 * neighbours whose corners graze are not.
 */
const SITS_ON_OVERLAP = 0.6;

/**
 * Does `over` sit on `under` — is it the one a reader sees as on top?
 *
 * Two conditions, both needed. `under` must be the BIGGER box: that is what
 * makes the answer stable in one direction, and it settles identical boxes
 * (neither sits on the other, so they tie and document order decides, exactly
 * as before). And most of `over` must actually lie within `under`, so a small
 * card overlapping a big one counts while two cards sharing a corner do not.
 */
function sitsOn(under: StackBox, over: StackBox): boolean {
  const underArea = under.width * under.height;
  const overArea = over.width * over.height;
  if (overArea <= 0 || underArea <= overArea) return false;
  const w = Math.min(under.x + under.width, over.x + over.width) - Math.max(under.x, over.x);
  const h = Math.min(under.y + under.height, over.y + over.height) - Math.max(under.y, over.y);
  if (w <= 0 || h <= 0) return false;
  return w * h >= overArea * SITS_ON_OVERLAP;
}

/**
 * How deep each box sits in the OVERLAP stack: 0 for one nothing sits under,
 * 1 for one resting on a single card, 2 for a card resting on that, and so on.
 *
 * Counting what each box sits on rather than walking a tree keeps chains
 * consistent without building one: with a on b on c, a sits on two boxes and b
 * on one, so a paints above b paints above c whatever order they arrive in.
 *
 * Pass only boxes that share the leaf band — expanded container frames are a
 * band of their own (edges cross them by design), so a node inside a group is
 * NOT stacked for this purpose and its wiring stays where it was.
 */
export function stackLevels(
  boxes: ReadonlyArray<{ id: string; box: StackBox }>,
): Map<string, number> {
  const levels = new Map<string, number>();
  if (!boxes.length) return levels;

  // This runs on every canvas rebuild and every export, so the pair count is
  // the thing to keep down. Below the threshold the flat scan is faster than
  // the index that avoids it; above it, bucketing by cell turns "every card
  // against every card" into "every card against its neighbours", which is
  // what the answer actually depends on — two boxes that share no cell cannot
  // overlap at all.
  if (boxes.length < STACK_INDEX_MIN) {
    for (const entry of boxes) {
      let under = 0;
      for (const other of boxes) {
        if (other.id !== entry.id && sitsOn(other.box, entry.box)) under += 1;
      }
      levels.set(entry.id, Math.min(under, MAX_STACK_LEVEL));
    }
    return levels;
  }

  const cellsOf = (b: StackBox): string[] => {
    const keys: string[] = [];
    const x1 = Math.floor((b.x + b.width) / STACK_GRID);
    const y1 = Math.floor((b.y + b.height) / STACK_GRID);
    for (let cx = Math.floor(b.x / STACK_GRID); cx <= x1; cx += 1) {
      for (let cy = Math.floor(b.y / STACK_GRID); cy <= y1; cy += 1) keys.push(`${cx}:${cy}`);
    }
    return keys;
  };

  const cells = new Map<string, Array<{ id: string; box: StackBox }>>();
  for (const entry of boxes) {
    for (const key of cellsOf(entry.box)) {
      const bucket = cells.get(key);
      if (bucket) bucket.push(entry);
      else cells.set(key, [entry]);
    }
  }

  for (const entry of boxes) {
    const near = new Set<{ id: string; box: StackBox }>();
    for (const key of cellsOf(entry.box)) {
      for (const other of cells.get(key) ?? []) near.add(other);
    }
    let under = 0;
    for (const other of near) {
      if (other.id !== entry.id && sitsOn(other.box, entry.box)) under += 1;
    }
    levels.set(entry.id, Math.min(under, MAX_STACK_LEVEL));
  }
  return levels;
}

/** Grid cell size for the overlap index, in canvas px — about two cards wide. */
const STACK_GRID = 256;
/** Below this many boxes the flat scan beats building the index. */
const STACK_INDEX_MIN = 64;

/**
 * Map a validated template to React Flow nodes/edges.
 *
 * React Flow requires a parent to appear BEFORE its children in the array for
 * sub-flows to lay out, so nodes are sorted by nesting depth.
 */
export function toReactFlow(
  t: DiagramTemplate,
  opts: {
    annotationKinds?: readonly string[];
    containerKinds?: readonly string[];
    /** Kinds rendered as a bare dot (dangling-arrow endpoints). */
    pointKinds?: readonly string[];
    /** Drop nodes hidden by the active provider selection. Default true. */
    applyVisibility?: boolean;
    /**
     * Fold collapsed containers and drill-in detail away. Default true — that
     * is what a CANVAS shows. An exporter writing "the whole document" turns
     * it off, or the file it produces silently lacks every folded group's
     * contents and every card's internal level, with edges into them replaced
     * by synthetic stand-ins.
     */
    applyCollapse?: boolean;
    /**
     * Keep hidden nodes on the canvas, flagged `data.ghost`, instead of
     * omitting them. Without this a provider-hidden node cannot be selected,
     * edited, or deleted at all — the only way to reach it is to switch the
     * zone to a provider that shows it.
     */
    showHidden?: boolean;
  } = {},
): { nodes: RFNode[]; edges: RFEdge[] } {
  const byId = new Map(t.nodes.map((n) => [n.id, n]));
  const containers = new Set(opts.containerKinds ?? CONTAINER_KINDS);
  const annotations = new Set(opts.annotationKinds ?? ANNOTATION_KINDS);
  const points = new Set(opts.pointKinds ?? POINT_KINDS);

  const applyVisibility = opts.applyVisibility !== false;
  const visible = applyVisibility ? visibleElements(t) : null;

  // Zones render first and lowest — they are the backdrop everything sits on.
  // Sorted by `z` so an island stacks above the region hosting it.
  const zoneNodes: RFNode[] = [...(t.zones ?? [])]
    .sort((a, b) => (a.z ?? 0) - (b.z ?? 0))
    .map((zone, index) => ({
      id: toZoneNodeId(zone.id),
      type: "zone",
      data: { zone } as unknown as DiagramNodeData,
      position: { x: zone.x, y: zone.y },
      width: zone.w,
      height: zone.h,
      style: { width: zone.w, height: zone.h },
      // Negative so every real node paints on top, whatever its own zIndex.
      zIndex: -1000 + index,
      // What a press has to land on to move the zone. The header chip always
      // carries this class; a SELECTED zone also lays a full-size pad under
      // its contents, so once you have picked a region up you can drag it
      // from anywhere inside it. Unselected, the body stays click-through and
      // never steals a press meant for a node sitting on top of it.
      dragHandle: ZONE_DRAG_HANDLE,
      ...(zone.locked ? { draggable: false } : {}),
      selectable: true,
    })) as RFNode[];

  const showHidden = opts.showHidden === true;
  // Collapse hides regardless of ghost mode — ghosts reveal provider-hidden
  // nodes for editing, but a collapsed group is intentional viewing state.
  const collapseHidden =
    opts.applyCollapse === false
      ? new Set<string>()
      : hiddenByCollapse(t, { containerKinds: opts.containerKinds });
  // The document-wide fold, and with it the chip it makes of every group with
  // contents. Off alongside collapse: "the whole document, expanded" means
  // the frames too.
  const folded =
    opts.applyCollapse === false
      ? new Set<string>()
      : foldedContainers(t, { containerKinds: opts.containerKinds });
  /** Drawn as a chip — its own flag, or the document's fold. */
  const chipped = (n: DiagramNode) => (n.collapsed === true && !isTopicKind(n.kind)) || folded.has(n.id);
  const looks = treeLooks(t.nodes, t.edges);

  // What a crowded side of a level folds is on the canvas and not drawn there,
  // or an edit of the level would read as having deleted it.
  const away = new Set(t.nodes.filter((n) => (n as ViewNode).folded).map((n) => n.id));

  const rendered = [...t.nodes]
    .filter((n) => !collapseHidden.has(n.id) && (!visible || showHidden || visible.nodes.has(n.id) || away.has(n.id)))
    .sort((a, b) => depthOf(a, byId) - depthOf(b, byId));

  // The overlap stack, over the leaf band only: a card dropped on another card
  // — or a note dropped on one — paints above it, and so do its edges. Group
  // frames are excluded on purpose: they are the band edges already travel
  // over, so nesting in a group must not lift anything.
  const levels = stackLevels(
    rendered
      .filter((n) => !containers.has(n.kind as string) || chipped(n))
      .map((n) => ({
        id: n.id,
        box: {
          ...absolutePosition(n, byId),
          width: chipped(n) ? COLLAPSED_SIZE.w : n.w,
          height: chipped(n) ? COLLAPSED_SIZE.h : n.h,
        },
      })),
  );

  const diagramNodes: RFNode[] = rendered
    .map((n) => {
      const depth = depthOf(n, byId);
      const ghost = !!visible && !visible.nodes.has(n.id) && !away.has(n.id);
      const { brief, card, more } = n as ViewNode;
      // An icon and a name is drawn the same whatever it is of.
      const isContainer = !brief && containers.has(n.kind as string);
      const type = isContainer
        ? card
          ? "levelcard"
          : "group"
        : brief
          ? more
            ? "levelmore"
            : "brief"
          : annotations.has(n.kind as string)
            ? "annotation"
            : points.has(n.kind as string)
              ? "point"
              : "shape";
      // A closed container renders as a compact chip; its stored w/h are
      // the expanded size and come back untouched on expand.
      const chip = chipped(n);
      const w = chip ? COLLAPSED_SIZE.w : n.w;
      const h = chip ? COLLAPSED_SIZE.h : n.h;
      return {
        id: n.id,
        type,
        data: {
          label: n.label,
          kind: n.kind,
          icon: n.icon,
          description: n.description,
          ...(n.fields?.length ? { fields: n.fields } : {}),
          fontSize: n.fontSize,
          zoneId: n.zoneId ?? null,
          ...(n.outside ? { outside: n.outside } : {}),
          ...(brief ? { brief } : {}),
          ...(card ? { card } : {}),
          ...(more ? { more } : {}),
          ...(n.providers?.length ? { providers: n.providers } : {}),
          ...(n.tags?.length ? { tags: n.tags } : {}),
          ...(n.url ? { url: n.url } : {}),
          ...(n.team ? { team: n.team } : {}),
          ...(n.assignees?.length ? { assignees: n.assignees } : {}),
          ...(n.storyPoints !== undefined ? { storyPoints: n.storyPoints } : {}),
          ...(n.done ? { done: true } : {}),
          ...(n.stage ? { stage: n.stage } : {}),
          ...(n.states ? { states: n.states } : {}),
          ...(n.priority ? { priority: n.priority } : {}),
          ...(n.capacity !== undefined ? { capacity: n.capacity } : {}),
          ...(n.status ? { status: n.status } : {}),
          ...(n.date ? { date: n.date } : {}),
          ...(n.startDate ? { startDate: n.startDate } : {}),
          ...(n.progress !== undefined ? { progress: n.progress } : {}),
          ...(n.baseline ? { baseline: n.baseline } : {}),
          ...(n.plain ? { plain: true } : {}),
          ...(n.locked ? { locked: true } : {}),
          ...(n.collapsed ? { collapsed: true } : {}),
          ...(n.trustBoundary ? { trustBoundary: true } : {}),
          ...(folded.has(n.id) ? { folded: true } : {}),
          ...(looks.nodes.has(n.id) ? { topic: looks.nodes.get(n.id) } : {}),
          ...(n.textAlign ? { textAlign: n.textAlign } : {}),
          ...(n.textVAlign ? { textVAlign: n.textVAlign } : {}),
          ...(n.captionSide ? { captionSide: n.captionSide } : {}),
          ...(n.markers ? { markers: n.markers } : {}),
          ...(n.attached ? { attached: n.attached } : {}),
          ...(n.axes ? { axes: n.axes } : {}),
          ...(n.at ? { at: n.at } : {}),
          ...(n.wrap ? { wrap: true } : {}),
          ...(n.data ? { data: n.data } : {}),
          ...(n.links ? { links: n.links } : {}),
          ...(n.gates ? { gates: n.gates } : {}),
          ...(n.threats ? { threats: n.threats } : {}),
          ...(n.fill === false ? { fill: false } : {}),
          ...(n.outline ? { outline: n.outline } : {}),
          ...(n.color ? { color: n.color } : {}),
          ...(n.fillColor ? { fillColor: n.fillColor } : {}),
          ...(n.opacity !== undefined ? { opacity: n.opacity } : {}),
          ...(ghost ? { ghost: true } : {}),
        },
        position: { x: n.x, y: n.y },
        width: w,
        height: h,
        style: { width: w, height: h },
        // Containers must render behind their children; deeper nesting wins.
        // A closed container is a solid chip with no children on the canvas,
        // so it joins the leaf band and edges pass under it too.
        zIndex:
          isContainer && !chip
            ? depth
            : // What sits on a box's edge is drawn over the box, whichever of the two is written first.
              LEAF_Z_INDEX + (levels.get(n.id) ?? 0) * STACK_BAND + depth + (n.attached ? 1 : 0),
        ...(n.locked ? { draggable: false } : {}),
        ...(away.has(n.id) ? { hidden: true } : {}),
        // An OPEN container is dragged by its label bar, exactly as a zone is.
        // With the whole frame as the drag surface there was no empty canvas
        // inside a group to start a rubber band from, so its children could
        // never be marquee-selected — and every press aimed at the space
        // between them moved the group instead. A closed chip IS its label,
        // so it keeps the whole surface.
        ...(isContainer && !chip ? { dragHandle: ".as-group__label" } : {}),
        // Deliberately NOT `extent: "parent"`. That clamps a child inside its
        // container, which makes it impossible to drag a node back out of a
        // group. The editor re-parents on drop instead, so nesting stays
        // reversible.
        ...(n.parentId ? { parentId: n.parentId } : {}),
      };
    });

  const renderedNodeIds = new Set(diagramNodes.map((n) => n.id));
  const defaultRouting = resolveRouting(t.meta?.routing);

  // Provider hiding drops an edge; collapse RE-ROUTES it (below). In ghost
  // mode an edge renders whenever both ends are on the canvas, so a ghosted
  // node still shows what it connects to.
  const levelOnly = levelOnlyEdges(t);
  const shown = t.edges.filter((e) =>
    levelOnly.has(e.id)
      ? false
      : !visible
      ? true
      : showHidden
        ? renderedNodeIds.has(visibleAnchor(e.source, byId, collapseHidden)) &&
          renderedNodeIds.has(visibleAnchor(e.target, byId, collapseHidden))
        : visible.edges.has(e.id) || away.has(e.source) || away.has(e.target),
  );
  // Edges into a collapsed group attach to its chip instead of vanishing —
  // the chip must still show what the hidden contents talk to. Asked of the
  // edges that actually render: a hidden sibling must not talk one out of its
  // own label.
  const edges: RFEdge[] = rollUpLines(shown, (id) => visibleAnchor(id, byId, collapseHidden))
    .flatMap(({ edge: e, source, target, rerouted, summarising, label, under }) => {
      if (!renderedNodeIds.has(source) || !renderedNodeIds.has(target)) return [];
      return [
        {
          // Synthetic id so fromReactFlow can strip re-routed edges — they are
          // a view artifact, never part of the document.
          id: rerouted ? `${COLLAPSED_EDGE_PREFIX}${e.id}` : e.id,
          source,
          target,
          type: "labeled",
          // The higher of the two ends' bands: a line reaching a node that
          // sits ON another card has to clear that card, or the node is
          // visible with its wiring buried underneath. It still passes under
          // every card in its own band.
          zIndex:
            EDGE_Z_INDEX +
            Math.max(levels.get(source) ?? 0, levels.get(target) ?? 0) * STACK_BAND,
          data: { ...lineData({ ...e, under } as ViewEdge, { rerouted, summarising, label, routing: defaultRouting }), ...(looks.edges.has(e.id) ? { branch: looks.edges.get(e.id) } : {}) },
          style: {
            stroke: EDGE_COLOR_HEX[e.color],
            strokeDasharray: EDGE_DASH[e.style].join(" ") || undefined,
            strokeWidth: 1.8,
          },
          ...(away.has(source) || away.has(target) ? { hidden: true } : {}),
        },
      ];
    });

  return { nodes: [...zoneNodes, ...diagramNodes], edges };
}

/**
 * What a canvas line carries of the document's. One drawn between other boxes
 * than its own (`rerouted`) keeps what is said of the line and drops what is
 * said of its ends; one drawn for several (`summarising`) is none of them, and
 * says only what they share.
 */
function lineData(
  e: DiagramEdge,
  { rerouted, summarising, label, routing }: { rerouted: boolean; summarising: boolean; label: string; routing: EdgeRouting },
): DiagramEdgeData {
  const threatsInside = ((e as ViewEdge).under ?? []).flatMap((line) => line.threats ?? []);
  return {
    style: e.style,
    color: e.color,
    labelT: e.labelT ?? 0.5,
    ...(e.labelAlign ? { labelAlign: e.labelAlign } : {}),
    ...(!rerouted && e.sourcePart ? { sourcePart: e.sourcePart } : {}),
    ...(!rerouted && e.targetPart ? { targetPart: e.targetPart } : {}),
    label,
    ...(e.providers?.length ? { providers: e.providers } : {}),
    ...(!summarising && e.tech ? { tech: e.tech } : {}),
    ...(!summarising && e.relation ? { relation: e.relation } : {}),
    ...(!summarising && e.dependency ? { dependency: e.dependency } : {}),
    ...(!summarising && e.lag ? { lag: e.lag } : {}),
    ...(e.threats ? { threats: e.threats } : {}),
    ...(threatsInside.length ? { threatsInside } : {}),
    ...(summarising ? { bundle: true } : {}),
    ...(e.secondary ? { secondary: true } : {}),
    ...((e as ViewEdge).hush ? { hush: (e as ViewEdge).hush } : {}),
    ...(!summarising && e.date ? { date: e.date } : {}),
    ...(e.direction ? { direction: e.direction } : {}),
    ...(e.startHead ? { startHead: e.startHead } : {}),
    ...(e.endHead ? { endHead: e.endHead } : {}),
    // What a badge says is said of the one line it is on.
    ...(!summarising && e.startBadge ? { startBadge: e.startBadge } : {}),
    ...(!summarising && e.endBadge ? { endBadge: e.endBadge } : {}),
    ...(!summarising && e.seq ? { seq: e.seq } : {}),
    ...(e.routing ? { routing: e.routing } : {}),
    // Anchors/waypoints describe the ORIGINAL endpoints' boxes; a
    // re-routed edge connects different boxes, so they don't apply.
    ...(!rerouted && e.start ? { start: e.start } : {}),
    ...(!rerouted && e.end ? { end: e.end } : {}),
    // Cardinality and row anchors name the ORIGINAL endpoints: "0..*"
    // against a chip standing in for six hidden tables is a claim
    // about none of them.
    ...(!rerouted && e.startLabel ? { startLabel: e.startLabel } : {}),
    ...(!rerouted && e.endLabel ? { endLabel: e.endLabel } : {}),
    ...(!rerouted && e.startField ? { startField: e.startField } : {}),
    ...(!rerouted && e.endField ? { endField: e.endField } : {}),
    ...(!rerouted && e.points ? { points: e.points } : {}),
    // A stand-in for several originals is none of them; a lone
    // re-route is still the original edge and keeps its bag.
    ...(!summarising && e.data ? { data: e.data } : {}),
    routingResolved: e.routing ?? routing,
  };
}

/**
 * An edit made to a line that was drawn between the boxes its ends are in, as
 * the document's line: it is the line between those boxes from now on, and goes
 * on to the same two inside them. Null when nothing about it was edited, or it
 * stands for several and is none of them.
 */
function claimLine(e: RFEdgeLike, base: DiagramTemplate, containerKinds: readonly string[] = CONTAINER_KINDS): DiagramEdge | null {
  if (!isCollapsedEdgeId(e.id) || e.data?.bundle) return null;
  const line = base.edges.find((own) => own.id === e.id.slice(COLLAPSED_EDGE_PREFIX.length));
  if (!line) return null;
  const now = (e.data ?? {}) as unknown as Record<string, unknown>;
  const was = lineData(line, { rerouted: true, summarising: false, label: line.label, routing: resolveRouting(base.meta?.routing) }) as unknown as Record<string, unknown>;
  const byId = new Map(base.nodes.map((n) => [n.id, n]));
  const holds = (box: string, id: string) => {
    const guard = new Set<string>();
    for (let at: string | null | undefined = id; at && !guard.has(at); at = byId.get(at)?.parentId) {
      if (at === box) return true;
      guard.add(at);
    }
    return false;
  };
  const changed = [...new Set([...Object.keys(now), ...Object.keys(was)])].filter(
    (key) => key !== "routingResolved" && key !== "hush" && key !== "threatsInside" && JSON.stringify(now[key]) !== JSON.stringify(was[key]),
  );
  if (!changed.length && holds(e.source, line.source) && holds(e.target, line.target)) return null;
  const inner = { source: line.sourcePart ?? line.source, target: line.targetPart ?? line.target };
  const part = (box: string) => [inner.source, inner.target].find((id) => id !== box && holds(box, id));
  const containers = new Set(containerKinds);
  const from = settleEnd(e.source, part(e.source), byId, containers);
  const to = settleEnd(e.target, part(e.target), byId, containers);
  // A shut frame gives the line back to what is in it, and an end that is where
  // it was keeps what was said of it. Said of a part, it isn't true of its box.
  const sameStart = from.id === line.source;
  const sameEnd = to.id === line.target;
  const { start, startLabel, startField, end, endLabel, endField, points, ...own } = line;
  return {
    ...own,
    ...(sameStart ? { start, startLabel, startField } : {}),
    ...(sameEnd ? { end, endLabel, endField } : {}),
    ...(sameStart && sameEnd ? { points } : {}),
    ...Object.fromEntries(changed.map((key) => [key, now[key]])),
    source: from.id,
    target: to.id,
    sourcePart: from.part,
    targetPart: to.part,
  } as DiagramEdge;
}

/**
 * Lift React Flow state back into the template shape — this is what makes
 * cursor edits savable. Runs through validateTemplate so the result is
 * guaranteed to satisfy the same contract as LLM output.
 */
export function fromReactFlow(
  nodes: readonly RFNodeLike[],
  edges: readonly RFEdgeLike[],
  opts: ValidateOptions & {
    meta?: DiagramTemplate["meta"];
    /**
     * The document's paths. They have no canvas representation, so like
     * `meta` they ride through; absent, `base.paths` serves. Re-validated
     * against the rebuilt ids, so a deleted node leaves every path it was on.
     */
    paths?: DiagramPath[];
    /** The document's settings — ride through like `paths`; absent, `base.settings` serves. */
    settings?: DiagramSettings;
    /** The document's saved analyses — ride through like `paths`; absent, `base.analyses` serves. */
    analyses?: SavedAnalysis[];
    /** The document's column lineage — rides through like `paths`; absent, `base.lineage` serves. */
    lineage?: LineageLink[];
    /** The document's run history — rides through like `paths`; absent, `base.events` serves. */
    events?: StateEvent[];
    /**
     * The document the React Flow state was derived from.
     *
     * REQUIRED whenever zones are in play. `toReactFlow` omits nodes hidden by
     * the active provider selection, so without the original document those
     * nodes would be absent here and silently deleted on the next edit —
     * toggling a zone to AWS and back would permanently destroy every
     * Azure-only node. With `base`, anything still hidden is carried through
     * untouched.
     */
    base?: DiagramTemplate;
    /**
     * The React Flow state already contains every node, hidden ones included —
     * i.e. ghost mode is on. Skips the carry-through entirely, because with
     * nothing missing, an absent node can only mean the user deleted it.
     * Without this, deleting a ghosted node would silently resurrect it.
     */
    allNodesPresent?: boolean;
    /**
     * The exact set of base elements the current VIEW hides (a scoped
     * drill-in canvas shows one level only). When provided it REPLACES the
     * collapse-derived hidden set: the view knows better — elements it shows
     * that collapse would call hidden are genuinely editable there, so their
     * absence means deletion, not hiding.
     */
    viewHidden?: { nodes: ReadonlySet<string>; edges: ReadonlySet<string> };
    /**
     * The canvas holding no zone nodes is a view artifact (scoped views never
     * render zones), not a deletion — keep the base document's zones.
     */
    carryZones?: boolean;
  } = {},
): DiagramTemplate {
  const zoneNodes = nodes.filter((n) => isZoneNodeId(n.id));
  // Boundary frames and ghost stand-ins are scoped-view artifacts, never
  // document content — same rule as `collapsed:` edges below.
  const diagramNodes = nodes.filter(
    (n) => !isZoneNodeId(n.id) && !isBoundaryNodeId(n.id) && !isGhostNodeId(n.id),
  );
  const baseNodeById = new Map((opts.base?.nodes ?? []).map((n) => [n.id, n]));

  const zones: DiagramZone[] = zoneNodes.map((n) => {
    const stored = (n.data as unknown as ZoneNodeData | undefined)?.zone;
    return {
      ...(stored ?? { id: fromZoneNodeId(n.id), label: fromZoneNodeId(n.id), shape: "rounded", providers: [], provider: "" }),
      id: fromZoneNodeId(n.id),
      // Geometry is owned by React Flow once the zone has been dragged or
      // resized, so it wins over whatever the stored copy still says.
      x: n.position.x,
      y: n.position.y,
      w: firstSize(n.width, n.style?.width, n.measured?.width) ?? stored?.w ?? 400,
      h: firstSize(n.height, n.style?.height, n.measured?.height) ?? stored?.h ?? 300,
    } as DiagramZone;
  });

  const built = diagramNodes.map((n) => {
    const collapsed = n.data?.collapsed === true;
    // A closed container renders at chip size — its stored w/h are the
    // EXPANDED dimensions and must never be overwritten by the chip's, or
    // expanding would restore a group shrunk to 180×44 with its layout gone.
    // `folded` is the same chip for the document's reason, with the same
    // stakes: unfolding a whole diagram must not hand back a row of 180×44
    // frames.
    //
    // What counts is how the box was DRAWN. One just opened is still the size
    // of its chip until the canvas is drawn again, and one just closed is still
    // the size of its frame, which may be newer than the document's.
    const before = baseNodeById.get(n.id);
    const atChip =
      firstSize(n.width, n.style?.width, n.measured?.width) === COLLAPSED_SIZE.w &&
      firstSize(n.height, n.style?.height, n.measured?.height) === COLLAPSED_SIZE.h;
    const drawnShut = n.data?.folded === true || (before?.collapsed === true ? collapsed || atChip : collapsed && atChip);
    const baseSize = drawnShut ? before : undefined;
    return {
      id: n.id,
      label: n.data?.label ?? n.id,
      kind: n.data?.kind ?? (n.type === "group" ? "group" : "service"),
      icon: n.data?.icon ?? "none",
      description: n.data?.description ?? "",
      fields: n.data?.fields,
      parentId: n.parentId ?? null,
      zoneId: n.data?.zoneId ?? null,
      outside: n.data?.outside,
      providers: n.data?.providers,
      tags: n.data?.tags,
      url: n.data?.url,
      team: n.data?.team,
      assignees: n.data?.assignees,
      storyPoints: n.data?.storyPoints,
      done: n.data?.done,
      stage: n.data?.stage,
      states: n.data?.states,
      priority: n.data?.priority,
      capacity: n.data?.capacity,
      status: n.data?.status,
      date: n.data?.date,
      startDate: n.data?.startDate,
      progress: n.data?.progress,
      baseline: n.data?.baseline,
      trustBoundary: n.data?.trustBoundary,
      plain: n.data?.plain,
      locked: n.data?.locked,
      collapsed,
      textAlign: n.data?.textAlign,
      textVAlign: n.data?.textVAlign,
      captionSide: n.data?.captionSide,
      markers: n.data?.markers,
      attached: n.data?.attached,
      axes: n.data?.axes,
      at: n.data?.at,
      wrap: n.data?.wrap,
      fill: n.data?.fill,
      outline: n.data?.outline,
      color: n.data?.color,
      fillColor: n.data?.fillColor,
      opacity: n.data?.opacity,
      data: n.data?.data,
      links: n.data?.links,
      gates: n.data?.gates,
      threats: n.data?.threats,
      x: n.position.x,
      y: n.position.y,
      // Size can live in any of three places: `width`/`height` after a
      // NodeResizer drag, `style` as authored, or `measured` once the DOM has
      // been laid out. Take the first that has a usable number; validateTemplate
      // fills in the kind default if none do.
      w: baseSize?.w ?? firstSize(n.width, n.style?.width, n.measured?.width),
      h: baseSize?.h ?? firstSize(n.height, n.style?.height, n.measured?.height),
      fontSize: n.data?.fontSize ?? 13,
    };
  });

  // Re-routed collapse edges and scoped-view ghost edges are view
  // artifacts; the originals they stand in for come back via the
  // carry-through below. One that is a line of the document's drawn from
  // further out, and was edited here, is that line with the edit.
  const claimed = new Map(edges.flatMap((e) => {
    const line = opts.base && claimLine(e, opts.base, opts.containerKinds);
    return line ? [[line.id, line] as const] : [];
  }));
  /** On the canvas by another name: not gone, whatever the document says of it by now. */
  const byStandIn = new Set(edges.filter((e) => isCollapsedEdgeId(e.id)).map((e) => e.id.slice(COLLAPSED_EDGE_PREFIX.length)));
  const builtEdges = edges
    .filter((e) => !isCollapsedEdgeId(e.id) && !isGhostEdgeId(e.id))
    .map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourcePart: e.data?.sourcePart,
      targetPart: e.data?.targetPart,
      label: e.data?.label ?? "",
      style: e.data?.style ?? "solid",
      color: e.data?.color ?? "slate",
      labelT: e.data?.labelT ?? 0.5,
      labelAlign: e.data?.labelAlign,
      providers: e.data?.providers,
      tech: e.data?.tech,
      relation: e.data?.relation,
      dependency: e.data?.dependency,
      lag: e.data?.lag,
      threats: e.data?.threats,
      ...(e.data?.secondary ? { secondary: true } : {}),
      direction: e.data?.direction,
      startHead: e.data?.startHead,
      endHead: e.data?.endHead,
      startBadge: e.data?.startBadge,
      endBadge: e.data?.endBadge,
      seq: e.data?.seq,
      date: e.data?.date,
      // The edge's OWN routing — never routingResolved, which would bake the
      // diagram default onto every edge.
      routing: e.data?.routing,
      start: e.data?.start,
      end: e.data?.end,
      startLabel: e.data?.startLabel,
      endLabel: e.data?.endLabel,
      startField: e.data?.startField,
      endField: e.data?.endField,
      points: e.data?.points,
      data: e.data?.data,
    }));

  // Carry through whatever was hidden, and only that.
  if (opts.base) {
    const present = new Set(built.map((n) => n.id));
    const presentEdges = new Set(builtEdges.map((e) => e.id));

    // Evaluate visibility against the base's OWN zones — the selection the
    // React Flow state was built from. Using the new zones would be wrong at
    // exactly the moment that matters: right after a provider toggle, React
    // Flow still holds the previous selection, so a node the new provider
    // reveals is absent from it. Judged against the new zones that node looks
    // "visible but missing" — i.e. deleted — and would be dropped.
    //
    // Against the old zones the rule is unambiguous:
    //   absent + was hidden  → it was never rendered, so carry it through
    //   absent + was visible → the user deleted it, so let it go
    //
    // Two independent reasons a node can be hidden, with different ghost-mode
    // behaviour: provider hiding is revealed by ghost mode (allNodesPresent ⇒
    // an absent provider-hidden node WAS deleted), while collapse hiding is
    // not — collapsed children are off the canvas in every mode, so they are
    // always carried.
    const before = visibleElements(opts.base);
    const beforeCollapse = hiddenByCollapse(opts.base, { containerKinds: opts.containerKinds });
    const wasNodeHidden = (id: string) =>
      (opts.viewHidden ? opts.viewHidden.nodes.has(id) : beforeCollapse.has(id)) ||
      (!opts.allNodesPresent && !before.nodes.has(id));
    const wasEdgeHidden = (e: DiagramEdge) =>
      (opts.viewHidden
        ? opts.viewHidden.edges.has(e.id)
        : beforeCollapse.has(e.source) || beforeCollapse.has(e.target)) ||
      (!opts.allNodesPresent && !before.edges.has(e.id));

    for (const node of opts.base.nodes) {
      if (!present.has(node.id) && wasNodeHidden(node.id)) {
        built.push({ ...node, providers: node.providers } as (typeof built)[number]);
      }
    }
    for (const edge of opts.base.edges) {
      if (!presentEdges.has(edge.id) && (byStandIn.has(edge.id) || wasEdgeHidden(edge))) {
        const own = claimed.get(edge.id) ?? edge;
        builtEdges.push({
          ...own,
          labelT: own.labelT ?? 0.5,
          providers: own.providers,
        } as (typeof builtEdges)[number]);
      }
    }
    // In the order the document has them: one that wasn't on the canvas is not
    // to come out from under the rest for that.
    const rank = new Map(opts.base.edges.map((e, i) => [e.id, i]));
    builtEdges.sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || 0);
  }

  const carriedZones = zones.length
    ? zones
    : opts.carryZones && opts.base?.zones?.length
      ? opts.base.zones
      : [];
  const carriedPaths = opts.paths ?? opts.base?.paths;
  const carriedSettings = opts.settings ?? opts.base?.settings;
  const carriedAnalyses = opts.analyses ?? opts.base?.analyses;
  const carriedLineage = opts.lineage ?? opts.base?.lineage;
  const carriedEvents = opts.events ?? opts.base?.events;
  return validateTemplate(
    {
      version: 1,
      meta: opts.meta,
      ...(carriedZones.length ? { zones: carriedZones } : {}),
      // A box moved on a chart is worth what its new place says, before it is put on what it is worth.
      // And a mind map goes where its middle was dragged.
      nodes: readTrees(opts.base?.nodes ?? [], readCharts(opts.base?.nodes ?? [], built as DiagramNode[]), builtEdges as DiagramEdge[]),
      edges: builtEdges,
      ...(carriedPaths?.length ? { paths: carriedPaths } : {}),
      ...(carriedSettings ? { settings: carriedSettings } : {}),
      ...(carriedAnalyses?.length ? { analyses: carriedAnalyses } : {}),
      ...(carriedLineage?.length ? { lineage: carriedLineage } : {}),
      ...(carriedEvents?.length ? { events: carriedEvents } : {}),
    },
    opts,
  );
}

// ─── Example ─────────────────────────────────────────────────────────────────

export const EXAMPLE_TEMPLATE: DiagramTemplate = {
  version: 1,
  meta: { title: "Clinic platform" },
  nodes: [
    { id: "u", label: "Clinic Staff", kind: "client", icon: "users", description: "Dentists & admins on desktop", parentId: null, x: 30, y: 190, w: 180, h: 76 },
    { id: "gw", label: "API Gateway", kind: "gateway", icon: "shield", description: "Auth, rate limiting", parentId: null, x: 280, y: 190, w: 184, h: 76 },
    { id: "vpc", label: "Application VPC", kind: "group", icon: "none", description: "", parentId: null, x: 534, y: 40, w: 516, h: 380 },
    { id: "api", label: "REST API", kind: "service", icon: "box", description: "Node / TypeScript", parentId: "vpc", x: 30, y: 60, w: 170, h: 76 },
    { id: "wrk", label: "Worker Service", kind: "service", icon: "gear", description: "Billing & claim jobs", parentId: "vpc", x: 30, y: 260, w: 208, h: 76 },
    { id: "q", label: "Job Queue", kind: "queue", icon: "layers", description: "", parentId: "vpc", x: 288, y: 165, w: 204, h: 64 },
    { id: "db", label: "Postgres", kind: "database", icon: "database", description: "Per-tenant schemas", parentId: null, x: 1120, y: 110, w: 170, h: 76 },
    { id: "cache", label: "Redis", kind: "database", icon: "bolt", description: "Sessions & cache", parentId: null, x: 1120, y: 270, w: 170, h: 76 },
    { id: "note", label: "All traffic is TLS. Tenant isolation enforced at the schema layer.", kind: "text", icon: "none", description: "", parentId: null, x: 534, y: 460, w: 340, h: 60, fontSize: 13 },
  ],
  edges: [
    { id: "e1", source: "u", target: "gw", label: "HTTPS", style: "solid", color: "slate" },
    { id: "e2", source: "gw", target: "api", label: "", style: "solid", color: "sky" },
    { id: "e3", source: "api", target: "q", label: "enqueue", style: "dashed", color: "violet" },
    { id: "e4", source: "q", target: "wrk", label: "consume", style: "dashed", color: "violet" },
    { id: "e5", source: "api", target: "db", label: "read/write", style: "solid", color: "amber" },
    { id: "e6", source: "api", target: "cache", label: "", style: "dotted", color: "rose" },
    { id: "e7", source: "wrk", target: "db", label: "", style: "solid", color: "amber" },
  ],
};

/**
 * A diagram that exercises zones: one cloud region that can be switched between
 * Azure, AWS, and GCP, with a third-party SaaS *island* drawn on top of it that
 * stays put whichever cloud is selected.
 *
 * The managed-database nodes each declare a single provider, so exactly one of
 * them is visible at a time — switching the region's toggle swaps Azure SQL for
 * RDS for Cloud SQL, in place, without editing the document.
 *
 * It also carries `date`s, so the timeline scrubber has something to run on out
 * of the box: the CDN and API are undated (they already exist), the worker
 * tier and the payments island land later in the year.
 */
export const EXAMPLE_ZONED_TEMPLATE: DiagramTemplate = {
  version: 1,
  meta: { title: "Multi-cloud deployment", versionTag: "v2.1" },
  zones: [
    {
      id: "region",
      label: "Cloud Region",
      shape: "rounded",
      x: 40,
      y: 40,
      w: 946,
      h: 520,
      providers: ["azure", "aws", "gcp"],
      provider: "azure",
      z: 0,
    },
    {
      id: "vendor",
      label: "Stripe",
      shape: "hexagon",
      x: 660,
      y: 340,
      w: 286,
      h: 190,
      providers: ["saas"],
      provider: "saas",
      // Higher z so it sits on top of the region and claims the nodes inside it.
      z: 1,
      // The island arrives with the node on it — a zone's date is its own, so
      // this has to be stated rather than inherited from `pay`.
      date: "2026-09-30",
    },
  ],
  nodes: [
    { id: "cdn", label: "CDN", kind: "gateway", icon: "globe", description: "Edge cache", parentId: null, zoneId: "region", x: 90, y: 130, w: 170, h: 76 },
    { id: "api", label: "REST API", kind: "service", icon: "box", description: "Node / TypeScript", parentId: null, zoneId: "region", tags: ["core"], url: "https://github.com/example/api", team: "Platform", x: 330, y: 130, w: 170, h: 76 },
    // Ordered down the column the way the numbered flow runs — api ① queue
    // ② worker. With the worker in the middle, the "enqueue" arrow ran
    // straight THROUGH it and printed its label over the worker's own name,
    // which was the first thing anyone opening the editor saw.
    { id: "q", label: "Queue", kind: "queue", icon: "layers", description: "", parentId: null, zoneId: "region", date: "2026-06-15", x: 330, y: 300, w: 170, h: 64 },
    { id: "wrk", label: "Worker", kind: "service", icon: "gear", description: "Background jobs", parentId: null, zoneId: "region", date: "2026-06-15", x: 330, y: 430, w: 170, h: 76 },

    // Exactly one of these three renders at a time.
    { id: "sql-az", label: "Azure SQL", kind: "database", icon: "database", description: "Managed, geo-replicated", parentId: null, zoneId: "region", providers: ["azure"], date: "2026-03-02", x: 590, y: 120, w: 186, h: 76 },
    { id: "sql-aws", label: "Amazon RDS", kind: "database", icon: "database", description: "Multi-AZ Postgres", parentId: null, zoneId: "region", providers: ["aws"], date: "2026-03-02", x: 590, y: 120, w: 186, h: 76 },
    { id: "sql-gcp", label: "Cloud SQL", kind: "database", icon: "database", description: "Regional Postgres", parentId: null, zoneId: "region", providers: ["gcp"], date: "2026-03-02", x: 590, y: 120, w: 186, h: 76 },

    // Azure and AWS have a first-party cache here; the GCP build does without.
    { id: "cache", label: "Redis", kind: "database", icon: "bolt", description: "Sessions", parentId: null, zoneId: "region", providers: ["azure", "aws"], status: "deprecated", x: 590, y: 240, w: 180, h: 76 },

    // On the island — unaffected by the region's toggle.
    { id: "pay", label: "Payments", kind: "external", icon: "lock", description: "PCI scope", parentId: null, zoneId: "vendor", tags: ["pci"], team: "Fintech", date: "2026-09-30", x: 725, y: 405, w: 162, h: 72 },
  ],
  edges: [
    { id: "z1", source: "cdn", target: "api", label: "HTTPS", style: "solid", color: "sky" },
    { id: "z2", source: "api", target: "sql-az", label: "read/write", tech: "SQL", style: "solid", color: "amber" },
    { id: "z3", source: "api", target: "sql-aws", label: "read/write", style: "solid", color: "amber" },
    { id: "z4", source: "api", target: "sql-gcp", label: "read/write", style: "solid", color: "amber" },
    { id: "z5", source: "api", target: "cache", label: "", style: "dotted", color: "rose" },
    { id: "z6", source: "api", target: "q", label: "enqueue", tech: "AMQP", seq: 1, style: "dashed", color: "violet" },
    { id: "z7", source: "q", target: "wrk", label: "consume", tech: "AMQP", seq: 2, style: "dashed", color: "violet" },
    // Pushed along the curve so the label clears the Redis cylinder it used
    // to be printed on top of.
    { id: "z8", source: "api", target: "pay", label: "charge", labelT: 0.78, style: "solid", color: "emerald" },
  ],
  // Two flows to light up from the Paths menu. The first names only nodes —
  // its edges are inferred; the second spells out its edges and its colour.
  paths: [
    { id: "checkout", title: "Checkout charge", steps: ["cdn", "api", "pay"] },
    { id: "jobs", title: "Background job", steps: ["api", "z6", "q", "z7", "wrk"], color: "violet" },
  ],
};
