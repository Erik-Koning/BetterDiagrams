/**
 * nodes.tsx — the three custom React Flow node renderers.
 *
 *   shape      → a boxed service/database/queue/... node
 *   group      → a resizable container other nodes nest into
 *   annotation → free text with no chrome
 *
 * Which renderer a kind uses is decided by the registry (`container` /
 * `annotation` flags), not by a hard-coded list — see `toReactFlow`.
 */
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { isGlobalChord } from "./keys";
import {
  Handle,
  NodeResizer,
  Position,
  useEdgesStore,
  useReactFlow,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import type { CSSProperties, KeyboardEvent, MouseEvent as ReactMouseEvent, SyntheticEvent } from "react";
import { fieldKey } from "../contract/fields";
import { operationsFrom } from "../contract/operations";
import { defaultFrameOutline, frameKeyword } from "../contract/open-frames";
import { SvgIcon } from "./icons";
import { chartPlan, isChartKind } from "../contract/charts";
import { PERSON_KIND, topicStyle, wordsOnly } from "../contract/trees";
import { ChartFrame, chartFloor } from "./ChartFrame";
import { useStudio, type NodeDecoration } from "./context";
import { groupRuleClasses, groupRuleVars, nodeRuleClasses, nodeRuleVars } from "./rule-style";
import { titleFitWidth } from "../contract/fit-labels";
import type { RuleBadge } from "../contract/style-rules";
import type { NodeGate } from "../contract/gates";
import { dataFieldLabel } from "../contract/style-rules";
import { GatePanel } from "./gate-panel";
import { metricText } from "../contract/metric";
import { pointIsMarked } from "../contract/line-ends";
import { DateChip } from "./chrome";
import { formatDiagramDate, isOverdue } from "../contract/timeline";
import { dateSlip } from "../contract/schedule";
import { kindDef, iconArt } from "./registry-types";
import { ZoneNode } from "./ZoneNode";
import {
  ASSIGNEE_GAP,
  assigneeSwatch,
  fitChips,
  formatPoints,
  silhouettePath,
  swatchColor,
  teamColor,
} from "./shapes";
import { MILESTONE_KIND, TASK_KIND, hasAssigneeStrip, rollupFraction, rollupLabel, slipText, type TaskRollup } from "../contract/tasks";
import { CAPTION_WIDTH, ICON_SHAPE_FILL, isGlyphShape, isIconShape, laneRuns } from "../contract/shapes";

import { TASK_DONE_INK, taskStateInk, taskStatePill } from "../contract/task-states";

/** The words an open task's stage reads as on its card. */
const STAGE_LABELS: Record<string, string> = { "in-progress": "In progress", "in-review": "In review" };
import { approxTextWidth } from "../contract/text";
import { fittedWrappedBox, groupContentBox, shapeMinHeight, wrappedTextRoom } from "./resize";
import { useResizeHandles } from "./resize-handles";
import {
  DEFAULT_CONTAINER_OPACITY,
  OPEN_FRAME_OPACITY,
  DEFAULT_FONT_SIZE,
  FIELD_TAG_HIDDEN,
  FIELD_TAG_RO,
  LANE_KINDS,
  NODE_MIN_SIZE,
  STEP_KINDS,
  defaultTextAlign,
  saidStatus,
  fieldTagBadge,
  ghostSourceId,
  isBoundaryNodeId,
  isGhostNodeId,
  isProcessKind,
  type DiagramEdgeData,
  type DiagramNodeData,
  type NodeField,
  captionShift,
  markerRoom,
  descriptionOverRows,
} from "../contract/schema";
import { isNonInterrupting, markerPaths } from "../contract/markers";

/** Breathing room kept between a frame's edge and the last thing inside it. */

/** The icon glyph's pixel size per presentation mode; the chip around it is CSS. */
export const ICON_SIZE = { technical: 17, marketing: 22 } as const;

export type ShapeNodeType = Node<DiagramNodeData, "shape">;
export type GroupNodeType = Node<DiagramNodeData, "group">;
export type AnnotationNodeType = Node<DiagramNodeData, "annotation">;

/**
 * Four handles per node, all declared as sources. The editor runs React Flow
 * in `ConnectionMode.Loose`, which lets a source handle also accept an incoming
 * connection — so a drag from any side to any side works without doubling the
 * handle count, and without the user having to aim at a specific dot.
 */
const HANDLE_POSITIONS: Array<[string, Position]> = [
  ["top", Position.Top],
  ["right", Position.Right],
  ["bottom", Position.Bottom],
  ["left", Position.Left],
];

/**
 * `hidden` makes the handles inert, NOT absent.
 *
 * Unmounting them looks like the obvious way to hide a connect affordance, and
 * it silently removes every edge from the diagram: React Flow positions an
 * edge from its endpoints' measured handle bounds, and a node with no handles
 * has none, so `EdgeWrapper` renders nothing at all. A read-only or scrubbed
 * diagram would draw its boxes and none of its connections.
 *
 * Keeping them mounted, un-connectable, and painted-out costs four empty divs
 * per node and keeps the bounds React Flow needs.
 */
export function ConnectHandles({ hidden }: { hidden: boolean }) {
  return (
    <>
      {HANDLE_POSITIONS.map(([id, position]) => (
        <Handle
          key={id}
          id={id}
          type="source"
          position={position}
          isConnectable={!hidden}
          className={hidden ? "as-handle--inert" : undefined}
        />
      ))}
    </>
  );
}

// ─── Shape ───────────────────────────────────────────────────────────────────

/**
 * A node's rows — a table's columns, a class's properties.
 *
 * The rendered row height must stay equal to the contract's `FIELD_ROW_H`
 * (styles.css pins it, with the same warning). That constant is what a
 * field-anchored edge and the PNG exporter both compute a row's position from,
 * so a row that renders taller here would leave foreign-key lines pointing
 * between columns on screen while landing correctly in the export.
 */
/** Whether any mark is a whole table's — the sign a reference is being shown. */
function marksTables(marks: ReadonlySet<string>): boolean {
  for (const key of marks) if (key.endsWith("\u0000")) return true;
  return false;
}

/** Whether the card, or any row on it, carries a mark. */
function nodeMarked(marks: ReadonlySet<string>, nodeId: string): boolean {
  const prefix = `${nodeId}\u0000`;
  for (const key of marks) if (key.startsWith(prefix)) return true;
  return false;
}

/** Whether a tag list meets the View menu's filter. */
export const meetsFilter = (tags: readonly string[] | undefined, filter: readonly string[]): boolean =>
  !!tags?.some((tag) => filter.includes(tag));

function FieldList({
  nodeId,
  fields,
  valued,
  rowsFiltered,
}: {
  nodeId: string;
  fields: readonly NodeField[];
  /** The rows say something by what they hold (a requirement's id, its risk), so both looks print it. */
  valued: boolean;
  /** The tag filter is on and it was a ROW of this table that met it — so rows that don't are dimmed. */
  rowsFiltered: boolean;
}) {
  const { onFieldClick, pinnedFields, highlightFields, tagFilter } = useStudio();
  // Rows are inert unless the editor offers a field menu. When it does, a
  // row owns its own press: `nodrag` keeps React Flow and the marquee off it
  // (see marquee.ts PASSTHROUGH), the stops keep the wrapper's click-select
  // and double-click-drill from firing on top. The row stays an <li> — one
  // <button> per row would be a tab stop per field, and a nested box a risk
  // to the 19px the anchors and the PNG export are computed from.
  const interactive = !!onFieldClick;
  const stop = (event: SyntheticEvent) => event.stopPropagation();
  const firstOperation = operationsFrom(fields);
  return (
    <ul className={valued ? "as-node__fields as-node__fields--valued" : "as-node__fields"}>
      {fields.map((field, i) => {
        const key = fieldKey({ nodeId, fieldId: field.id });
        const hidden = !!field.tags?.includes(FIELD_TAG_HIDDEN);
        const className = [
          "as-node__field",
          i === firstOperation ? "as-node__field--parted" : "",
          interactive ? "nodrag" : "",
          pinnedFields.has(key) ? "as-node__field--pinned" : "",
          highlightFields.has(key) ? "as-node__field--match" : "",
          hidden ? "as-node__field--hidden" : "",
          rowsFiltered && !meetsFilter(field.tags, tagFilter) ? "as-node__field--dimmed" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return (
        <li
          key={field.id}
          className={className}
          data-field-id={field.id}
          role={interactive ? "button" : undefined}
          aria-label={interactive ? `${field.name} — field actions` : undefined}
          onPointerDown={interactive ? stop : undefined}
          onDoubleClick={interactive ? stop : undefined}
          onClick={
            interactive
              ? (event) => {
                  event.stopPropagation();
                  onFieldClick({ nodeId, fieldId: field.id }, { clientX: event.clientX, clientY: event.clientY });
                }
              : undefined
          }
          onContextMenu={
            interactive
              ? (event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  onFieldClick({ nodeId, fieldId: field.id }, { clientX: event.clientX, clientY: event.clientY });
                }
              : undefined
          }
        >
          {field.key ? (
            <span className={`as-node__fieldkey as-node__fieldkey--${field.key}`}>{field.key}</span>
          ) : null}
          <span
            className="as-node__fieldname"
            title={
              hidden
                ? `${field.name} — hidden: not readable by the reading principal`
                : field.derived
                  ? `${field.name} — derived: computed, not stored`
                  : field.name
            }
          >
            {/* UML's leading slash for a derived attribute. */}
            {field.derived ? (
              <span className="as-node__fieldderived" aria-hidden="true">
                /
              </span>
            ) : null}
            {field.name}
            {field.required ? (
              <span className="as-node__fieldreq" title="Required">
                *
              </span>
            ) : null}
          </span>
          {field.unique ? (
            <span className="as-node__fieldflag" title="Unique">
              UQ
            </span>
          ) : null}
          {/* Row tags as badges, after the unique mark; `hidden` dims the row instead. */}
          {field.tags?.map((tag) => {
            const badge = fieldTagBadge(tag);
            return badge ? (
              <span key={tag} className="as-node__fieldflag as-node__fieldflag--tag" title={tag === FIELD_TAG_RO ? "Read-only" : tag}>
                {badge}
              </span>
            ) : null;
          })}
          {field.type ? (
            <span className="as-node__fieldtype" title={field.type}>
              {field.type}
            </span>
          ) : null}
        </li>
        );
      })}
    </ul>
  );
}

/**
 * A name, renameable in place where double-click has nothing better to do.
 *
 * Double-click is this editor's DRILL gesture, and that is worth keeping: a
 * box with internals opens them. But a box with NO internals answered the
 * universal rename gesture by zooming to 250% and showing an empty level —
 * so on those, and only those, the name takes the double-click. (F2 renames
 * whatever is selected, wherever it is; see the keyboard handler.)
 *
 * Enter commits, Escape abandons, blur commits — the same contract as the
 * annotation editor and the edge label, so the behaviour is learned once.
 * `onKey` hears Enter, Tab and ⇧Tab once the name is in: the hierarchy makes
 * the next box with them, as an outline is typed. Given, Tab stays here.
 * `onMore` hears the name and the ones to follow it: ⇧Enter asks for one more
 * with no name yet, and a list pasted in is a name a line.
 */
export function InlineName({
  id,
  value,
  className,
  onCommit,
  title,
  onKey,
  onMore,
}: {
  id: string;
  value: string;
  className: string;
  onCommit: (next: string) => void;
  title?: string;
  onKey?: ((key: "enter" | "tab" | "shift-tab") => void) | undefined;
  onMore?: ((name: string, names: string[]) => void) | undefined;
}) {
  const { renamingId, setRenamingId } = useStudio();
  const editing = renamingId === id;
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) return;
    setDraft(value);
    inputRef.current?.focus();
    inputRef.current?.select();
    // `value` is deliberately not a dependency: re-seeding the draft on every
    // keystroke would fight the field it is meant to fill.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  if (!editing) {
    return (
      <div className={className} title={title ?? value}>
        {value}
      </div>
    );
  }

  const commit = () => {
    setRenamingId(null);
    const next = draft.trim();
    if (next && next !== value) onCommit(next);
  };

  return (
    <input
      ref={inputRef}
      className={`${className} as-inline-name nodrag`}
      value={draft}
      aria-label="Name"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      title={onMore ? "Enter to finish · ⇧Enter to add another · paste a list to add one for each line" : undefined}
      onPaste={(event) => {
        const names = event.clipboardData.getData("text/plain").split(/\r?\n/).map((name) => name.replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)?/, "").trim()).filter(Boolean);
        if (!onMore || names.length < 2) return;
        event.preventDefault();
        onMore(names[0]!, names.slice(1));
      }}
      onKeyDown={(event) => {
        // ⌘S takes the name with it, and is not this field's key to keep.
        if (isGlobalChord(event.nativeEvent)) return flushSync(commit);
        if (event.key === "Enter" && event.shiftKey && onMore && !event.nativeEvent.isComposing) {
          event.preventDefault();
          onMore(draft.trim() || value, []);
        } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          commit();
          onKey?.("enter");
        } else if (event.key === "Tab" && onKey) {
          event.preventDefault();
          commit();
          onKey(event.shiftKey ? "shift-tab" : "tab");
        }
        if (event.key === "Escape") setRenamingId(null);
        event.stopPropagation();
      }}
    />
  );
}

/**
 * The accent a node draws with: the node's own colour if it has one, else the
 * kind's, resolved THROUGH a theme token.
 *
 * The registry's hex stays the fallback — it is what `draw.ts`, the minimap
 * and the inspector's colour input read directly, none of which can resolve a
 * CSS variable. Going through the token is what lets a light theme retune
 * every kind: the registry hues were picked for the dark canvas and sit around
 * 2:1 on a white card. Same shape `SequenceNodes` already uses for `--as-seq-*`.
 */
export function nodeAccent(data: { color?: string; kind: string }, fallback: string): string {
  return data.color || `var(--as-node-${data.kind}, ${fallback})`;
}

/**
 * The custom properties a node's own background draws from: `fillColor` at
 * `opacity` (solid when absent), as a percentage for a card's colour-mix and
 * as a number for a silhouette's fill-opacity. Nothing without a colour.
 */
function nodeFillVars(data: { fillColor?: string; opacity?: number }): Record<string, string | number> {
  if (!data.fillColor) return {};
  const alpha = data.opacity ?? 1;
  return {
    "--as-node-fill": data.fillColor,
    "--as-node-fill-mix": `${Math.round(alpha * 100)}%`,
    "--as-node-fill-alpha": alpha,
  };
}

export const ShapeNode = memo(function ShapeNode({
  id,
  data: stored,
  selected,
  width,
  height,
}: NodeProps<ShapeNodeType>) {
  const { registry, readOnly, mode, tagFilter, showTeams, showAssignees, fitNames, showLinks, requestCommit, navigateFile, drillInto, navigateToNode, setRenamingId, childCounts, captionSides, numbers, dimmedIds, pinnedFields, highlightFields, domainTint, blockedIds, taskStates, taskLabelOf, personPreview, personFocus, overdueIds, reachedIds, taskFilterIds, today, nodeDecorations, ruleStyles, gated, openLinks, currentUser, fieldLabelOf, addMoreLike, topics, foldTopic, stretchDates, ruled } = useStudio();
  const { updateNodeData, updateNode } = useReactFlow();
  // A topic of a mind map looks as its place in the map says (contract/trees.ts).
  const topic = stored.topic;
  const data = useMemo(() => (topic ? topicStyle(stored, topic) : stored), [stored, topic]);
  const def = kindDef(registry, data.kind);
  // What the document's style rules say about this node: on a level, about the
  // node a stand-in is of, which looks here as it does where it lives. One the
  // provider selection leaves out has no look of its own.
  const rule = data.ghost ? undefined : ruleStyles?.get(isGhostNodeId(id) ? ghostSourceId(id) : id);
  const shape = def.shape ?? "card";
  // A rule's icon, when the registry knows it; else the node's own. A node
  // that IS its icon (a person, a device) can't go without one, so with none
  // of its own it wears its kind's.
  const art =
    (rule?.icon ? iconArt(registry, rule.icon) : undefined) ??
    iconArt(registry, data.icon) ??
    (isIconShape(shape) ? iconArt(registry, def.icon) : undefined);
  const accent = rule?.accent ?? nodeAccent(data, def.accent);
  // A glyph (an event, a gateway) is its mark: the name hangs under the box
  // and nothing else of a card is drawn.
  const glyph = isGlyphShape(shape);
  // Marketing mode draws a bigger glyph in a bigger chip. The size is a
  // pixel attribute on the SVG, so it cannot come from the stylesheet the way
  // the chip's does.
  const iconSize = mode === "marketing" ? ICON_SIZE.marketing : ICON_SIZE.technical;
  // A silhouette's gradient has to be an SVG <linearGradient>, referenced by
  // id — CSS gradients don't paint SVG fills. One per MOUNTED node, from
  // useId rather than the document id: the compare overlay renders a
  // document id twice, a ghost's id carries a colon, and an author's id can
  // hold anything — none of which a `url(#…)` reference should have to
  // survive. Stripped to the characters an id fragment never needs escaping.
  const gradientId = `as-grad-${useId().replace(/[^A-Za-z0-9_-]/g, "")}`;

  // A scoped view's ghost stands in for an element on another level: it
  // renders dimmed-and-dashed, and its double-click visits the real thing.
  //
  // Otherwise double-click opens the box: what is in it, what feeds it, what
  // it offers and what it runs on. An empty one opens too, as the place where
  // its breakdown starts. A glyph (an event, a gateway) is a mark with a name
  // and has no inside, and a note on a chart is only its words, so there it is
  // the name that opens; everywhere else that is F2 or Enter. A viewer only opens what has something to see, which
  // `drillInto` looks at when it is asked.
  const scopeGhost = isGhostNodeId(id);
  const childCount = scopeGhost ? 0 : (childCounts.get(id) ?? 0);
  const onDoubleClick = scopeGhost
    ? () => navigateToNode(ghostSourceId(id))
    : childCount > 0 || !(glyph || def.quiet)
      ? () => drillInto(id, childCount === 0)
      : !readOnly
        ? () => setRenamingId(id)
        : undefined;
  const handles = useResizeHandles(!readOnly && !data.locked && !scopeGhost && !topic, selected);
  // Stable, like `requestCommit` alone was: React Flow rebuilds a resizer
  // whenever its callbacks change identity, and this renders every frame of
  // a resize.
  // On a roadmap a task's sides are its dates, so stretching it is a way of setting them.
  const stretchFrom = useRef<{ x: number; width: number } | null>(null);
  const onResizeStart = useCallback((_event: unknown, params: { x: number; width: number }) => {
    handles.onResizeStart();
    stretchFrom.current = { x: params.x, width: params.width };
  }, [handles.onResizeStart]);
  const onResizeEnd = useCallback((_event: unknown, params: { x: number; width: number }) => {
    handles.onResizeEnd();
    const from = stretchFrom.current;
    stretchFrom.current = null;
    const [left, right] = [params.x, params.x + params.width];
    const dates =
      from &&
      stretchDates?.(id, {
        ...(Math.abs(left - from.x) >= 1 ? { left } : {}),
        ...(Math.abs(right - from.x - from.width) >= 1 ? { right } : {}),
      });
    if (dates) updateNodeData(id, dates);
    // A box that changed size moved its sides: its connectors go with them.
    requestCommit(undefined, [id]);
  }, [handles.onResizeEnd, requestCommit, id, stretchDates, updateNodeData]);

  const w = width ?? 170;
  const h = height ?? 76;

  // The same measurement `validateTemplate` uses, so the canvas and the
  // document can never disagree about how tall this box has to be — and the
  // same floor a multi-selection resize holds this box to (see resize.ts).
  // A wrapped diamond tries every column for its fit, so both are kept
  // until the text or the box changes.
  const minHeight = useMemo(() => shapeMinHeight(data, w, shape), [data, w, shape]);
  // While the document fits names, the handle stops where this one would be
  // cut off: dragged narrower, validation would grow it straight back and
  // move everything beside it along.
  const minWidth = useMemo(() => {
    if (glyph) return NODE_MIN_SIZE.glyph.w;
    if (fitNames === false || (data.wrap && !data.fields?.length) || data.locked) return NODE_MIN_SIZE.shape.w;
    const need = titleFitWidth({ ...data, h }, shape, isProcessKind(data.kind));
    return Math.max(NODE_MIN_SIZE.shape.w, need ?? 0);
  }, [glyph, fitNames, data, h, shape]);
  // Absolute-coordinate silhouette in a 1:1 viewBox — no stretch, so the
  // person's head and the pipe's ends stay circular at any aspect ratio.
  const sil = shape !== "card" ? silhouettePath(shape, 0.75, 0.75, w - 1.5, h - 1.5) : null;
  // A record keeps its one-line description above its rows, wrapped or not
  // (see `wrappedNodeHeight`).
  const textBelow = !!data.wrap && !data.fields?.length;
  // A requirement's text stands under its rows, whole.
  const textUnder = !!data.fields?.length && !!data.description && !descriptionOverRows(data);
  // Wrapped text inside a shape sits in the room it was measured in: the
  // outline's own insets, or for a diamond the centred column that fits it.
  const wrappedRoom = useMemo(
    () => (shape !== "card" && textBelow ? wrappedTextRoom(data, shape, w, h) : null),
    [data, shape, textBelow, w, h],
  );
  // On a box's edge the name moves out from the box (`captionShift`).
  const nameAt = glyph && data.attached ? captionShift({ label: data.label, w, h, attached: data.attached }, captionSides?.get(id) ?? "bottom") : undefined;
  const nameShift = nameAt && (nameAt.dx || nameAt.dy) ? `${nameAt.dx}px ${nameAt.dy}px` : undefined;
  // The marks along a step's foot, and the strip the words leave them.
  const marks = glyph ? [] : markerPaths(data, { x: 0, y: 0, w, h });
  const markRoom = glyph ? 0 : markerRoom(data);
  const room =
    wrappedRoom ??
    (sil
      ? { top: sil.contentTop, bottom: sil.contentBottom + markRoom, inline: sil.contentInlinePad, centred: false }
      : markRoom
        ? { top: 0, bottom: markRoom, inline: 0, centred: false }
        : null);
  // A step's wrapped name sits in the middle of its box, as its one line
  // does: there is nothing under it to read on to.
  const stepCentred = !!data.wrap && (STEP_KINDS.includes(data.kind) || def.quiet || data.kind === "io" || shape === "bracket") && !data.description && !data.date;

  // The document node this card stands for — a ghost's rows and its place
  // in a reachable set belong to the real thing.
  const docId = scopeGhost ? ghostSourceId(id) : id;
  // Tag filter and the path panel's reachable set: dim, never hide. Purely
  // presentational, so neither can interact with the visibility machinery
  // that decides what persists.
  // A table whose ROW carries the tag is kept, so the filter can point at
  // "every table with a pii column" as well as at tagged boxes. In that
  // table the rows that don't carry it dim; a table that met the filter by
  // its OWN tags keeps every row bright — the filter was about the table.
  const tableTagged = tagFilter.length > 0 && meetsFilter(data.tags, tagFilter);
  const rowTagged = tagFilter.length > 0 && !!data.fields?.some((f) => meetsFilter(f.tags, tagFilter));
  const rowsFiltered = rowTagged && !tableTagged;
  // A work item: the corner check (open, blocked or done), the estimate and
  // the assignee tabs belong to the task kind alone, whatever another kind's
  // data happens to carry (see tasks.ts).
  const isTask = data.kind === TASK_KIND;
  // The People legend: a hovered person keeps their task cards and mutes
  // every other one; a focused person (the dim chain's keep set) mutes every
  // node that isn't theirs. Either way the mute drains colour as well as
  // detail — it is a deliberate look at one person's work.
  const outsideKeep = dimmedIds !== null && !dimmedIds.has(docId);
  const personMuted = (isTask && !!personPreview && !personPreview.has(docId)) || (!!personFocus && outsideKeep);
  // View → Tasks filter: the tasks it doesn't keep recede, like a tag filter.
  const filteredOut = isTask && !!taskFilterIds && !taskFilterIds.has(docId);
  const dimmed = (tagFilter.length > 0 && !tableTagged && !rowTagged) || outsideKeep || personMuted || filteredOut;
  // A stand-in is as faint as what a filter dims, so one the filter keeps is drawn in full.
  const found = scopeGhost && !dimmed && (tagFilter.length > 0 || dimmedIds !== null);
  const done = isTask && !!data.done;
  const statePill = isTask ? taskStatePill({ id, ...data }, taskStates) : null;
  const blockers = isTask && !done ? blockedIds?.get(docId) : undefined;
  // What it waits on that isn't a task (gates.ts): named in a bubble from its check.
  const openGates = (isTask && !done) || data.kind === MILESTONE_KIND ? gated?.get(docId) : undefined;
  // The bubble's panel: opened from the bubble, or from the blocked check.
  const [gatePanel, setGatePanel] = useState(false);
  // Its links: `url` first, then the rest — a stack of up to three past one.
  const allLinks = [...(data.url ? [{ url: data.url }] : []), ...(data.links ?? [])];
  // The host's mark on this node, if it has one — never on a stand-in.
  const deco = scopeGhost || data.ghost ? undefined : nodeDecorations?.[docId];
  const isMilestone = data.kind === MILESTONE_KIND;
  const reached = isMilestone && !!reachedIds?.has(docId);
  // Work's date is a due date: it is overdue when it passes unfinished,
  // whatever the lifecycle status says (which is about systems, not tasks).
  const isWork = isTask || isMilestone;
  const overdue = isWork ? !!overdueIds?.has(docId) : isOverdue(data.date, data.status, today);

  const style = {
    // A colour stored on the node wins over the kind's registry accent: it is
    // the one thing someone writing `"color": "#ff0000"` on a service could
    // possibly mean, and until now it was accepted by the types, allowed by
    // the key lint, and then silently dropped.
    "--as-node-accent": accent,
    // The title carries the node's own size; the eyebrow, description and
    // rows keep their fixed scale so a resized label doesn't drag the whole
    // card's typography with it.
    ...(data.fontSize && data.fontSize !== DEFAULT_FONT_SIZE
      ? { "--as-node-font": `${data.fontSize}px` }
      : {}),
    ...(domainTint?.get(docId) ? { "--as-node-domain": domainTint.get(docId) } : {}),
    ...(deco?.ring ? { "--as-deco-ring": deco.ring } : {}),
    ...nodeFillVars(data),
    ...nodeRuleVars(rule),
    ...(room && !glyph
      ? {
          paddingTop: 6 + room.top,
          paddingBottom: 6 + room.bottom,
          paddingInline: 12 + room.inline,
        }
      : {}),
  } as CSSProperties;

  const slip = isWork ? dateSlip(data) : undefined;
  // On a roadmap the ruler says the year, so a card too short for it leaves it out.
  const bothDates = `${data.startDate ? `${formatDiagramDate(data.startDate)} – ` : ""}${formatDiagramDate(data.date)}${slip ? ` ${slipText(slip)}` : ""}`;
  const dateYear = ruled && approxTextWidth(bothDates, 10, "mono") + 12 > w - 24 ? "never" : undefined;
  const dateChip = <DateChip date={data.date} start={data.startDate} prefix={isWork ? "Due" : "Lands"} overdue={overdue} slip={slip} year={dateYear} />;
  // How far along, while it is open: a line along the card's foot.
  const progress = isTask && !done ? data.progress : undefined;
  const textAlign = data.textAlign ?? defaultTextAlign(data.kind);

  const className = [
    "as-node",
    shape !== "card" ? `as-node--shaped as-node--${shape}` : "",
    glyph ? "as-node--glyph" : "",
    glyph && isNonInterrupting(data) ? "as-node--carries-on" : "",
    sil?.open ? "as-node--open" : "",
    data.fields?.length ? "as-node--record" : "",
    selected ? "as-node--selected" : "",
    data.ghost || (scopeGhost && !found) ? "as-ghost" : "",
    scopeGhost ? "as-node--scope-ghost" : "",
    dimmed ? "as-node--dimmed" : "",
    deco?.ring ? "as-node--ringed" : "",
    deco?.className ?? "",
    data.fillColor ? "as-node--filled" : "",
    ...nodeRuleClasses(rule),
    personMuted ? "as-node--person-muted" : "",
    domainTint?.get(docId) ? "as-node--domain" : "",
    pinnedFields.has(fieldKey({ nodeId: docId })) ? "as-node--pinned" : "",
    highlightFields.has(fieldKey({ nodeId: docId })) ? "as-node--match" : "",
    // A shown reference marks TABLES (keys ending in an empty field). While
    // one is up, every card it did not touch steps back, so the marked ones
    // read as the picture rather than as a few bars in a crowd. A followed
    // reference or a search hit marks rows only and fades nothing.
    marksTables(highlightFields) && !nodeMarked(highlightFields, docId) ? "as-node--unmarked" : "",
    data.status ? `as-node--status-${data.status}` : "",
    def.quiet ? "as-node--quiet" : "",
    isTask ? "as-node--task" : "",
    isMilestone ? "as-node--milestone" : "",
    done ? "as-node--done" : "",
    blockers ? "as-node--blocked" : "",
    // Text layout. Absent data means the pre-existing look, so no class —
    // except the centring a diamond has by default.
    textAlign !== "left" ? `as-node--align-${textAlign}` : "",
    data.textVAlign ? `as-node--valign-${data.textVAlign}` : "",
    data.wrap ? "as-node--wrap" : "",
    room?.centred || stepCentred ? "as-node--wrap-centred" : "",
    // A process's kinds set their titles at one size in every presentation.
    isProcessKind(data.kind) && !glyph ? "as-node--flowtext" : "",
    topic ? `as-node--topic as-node--topic-${Math.min(topic.level, 2)}` : "",
    topic && wordsOnly(stored, topic) ? "as-node--words" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      <NodeResizer
        isVisible={handles.visible}
        minWidth={minWidth}
        // Rows and a wrapped title are CONTENT: `validateTemplate` grows the
        // stored height to hold them, so a box dragged shorter than they need
        // spilled its text out of the card AND saved a height the canvas was
        // not showing — the file then reloaded taller than the screen. The
        // floor is whatever the content actually needs. A glyph holds no
        // text, and stays as round as it was.
        minHeight={glyph ? NODE_MIN_SIZE.glyph.h : minHeight}
        keepAspectRatio={glyph}
        lineClassName="as-resize-line"
        onResizeStart={onResizeStart}
        onResizeEnd={onResizeEnd}
      />
      <ConnectHandles hidden={readOnly} />
      <div
        ref={handles.hostRef}
        className={className}
        style={style}
        onDoubleClick={onDoubleClick}
        title={
          scopeGhost
            ? "External to this view — double-click to visit"
            : data.ghost
              ? `Hidden by the current provider selection — visible on ${data.providers?.join(", ")}`
              : undefined
        }
      >
        {sil ? (
          <svg className="as-node__silhouette" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
            {/* The marketing gradient, as stops the stylesheet colours
                (`stop-color` is a presentation property, so the same
                `--as-node-accent` mix the card gradient uses applies here).
                The path that references it is display:none in technical
                mode, so the def is inert there. */}
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
                <stop className="as-node__gradstop as-node__gradstop--from" offset="0" />
                <stop className="as-node__gradstop as-node__gradstop--to" offset="1" />
              </linearGradient>
            </defs>
            {/* The path glow, traced along the outline: a box-shaped halo
                around a person or a cylinder would light up the empty
                corners. Hidden unless the wrapper says the node is lit. */}
            <path className="as-node__silhouette-glow" d={sil.body} />
            <path className="as-node__silhouette-base" d={sil.body} />
            <path className="as-node__silhouette-grad" d={sil.body} fill={`url(#${gradientId})`} />
            <path
              className="as-node__silhouette-tint"
              d={sil.body}
              style={sil.weight ? { strokeWidth: sil.weight } : undefined}
            />
            {sil.open ? <path className="as-node__silhouette-open" d={sil.open} /> : null}
            {sil.detail ? <path className="as-node__silhouette-detail" d={sil.detail} /> : null}
            {/* An end's dot gives way to an icon that says how it ends (a message, an error). */}
            {sil.mark && !(glyph && art && sil.mark.fill) ? (
              <path
                className={`as-node__silhouette-mark${sil.mark.fill ? " as-node__silhouette-mark--fill" : ""}`}
                d={sil.mark.d}
                style={sil.mark.fill ? undefined : { strokeWidth: sil.mark.width }}
              />
            ) : null}
          </svg>
        ) : null}
        {marks.length ? (
          <svg className="as-node__markers" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
            {marks.map((m) => (
              <path key={m.marker} className={m.fill ? "as-node__marker as-node__marker--fill" : "as-node__marker"} d={m.d} />
            ))}
          </svg>
        ) : null}
        {glyph ? (
          <>
            {art ? (
              <span className="as-node__glyphicon" aria-hidden="true">
                {/* In a ring, the icon is half the mark. On its own it is the
                    mark: as large as the box, a little lighter in the stroke
                    than it is at card size, where it has to hold up at 22px. */}
                <SvgIcon
                  paths={art.paths}
                  image={art.image}
                  size={Math.round(Math.min(w, h) * (isIconShape(shape) ? ICON_SHAPE_FILL : 0.5))}
                  color={accent}
                  {...(isIconShape(shape) ? { strokeWidth: 1.5 } : {})}
                  {...(def.solidIcon ? { solid: "var(--as-surface)" } : {})}
                />
              </span>
            ) : null}
            {/* The name, under the mark — or on the first side no line uses
                (`captionSides`). As wide as a caption runs, whatever the
                mark's own width, and centred on it. */}
            <div
              className={`as-node__caption as-node__caption--${captionSides?.get(id) ?? "bottom"} nodrag`}
              style={{ width: CAPTION_WIDTH, ...(nameShift ? { translate: nameShift } : {}) }}
              onDoubleClick={onDoubleClick}
            >
              <InlineName
                id={id}
                className="as-node__captiontext"
                value={data.label}
                title={data.label}
                onMore={data.outside && addMoreLike ? (name, names) => addMoreLike(id, name, names) : undefined}
                onCommit={(label) => {
                  updateNodeData(id, { label });
                  requestCommit();
                }}
              />
            </div>
          </>
        ) : null}
        {progress ? (
          <span className="as-node__progress" aria-hidden="true">
            <span style={{ width: `${progress}%` }} />
          </span>
        ) : null}
        {art && !glyph ? (
          <span className="as-node__iconbox" aria-hidden="true">
            <SvgIcon paths={art.paths} image={art.image} size={iconSize} color={accent} />
          </span>
        ) : null}
        {glyph ? null : (
        <div className="as-node__body">
          <div className="as-node__kind">
            {/* The kind's name in its own span so marketing mode can tuck it
                away (the icon already says it) while the status and the
                drill badge beside it stay. */}
            {numbers?.get(id) ? <span className="as-node__number">{numbers.get(id)}{" "}</span> : null}
            <span className="as-node__kindname">{def.label}</span>
            {saidStatus(data.status) && !(data.kind === PERSON_KIND && data.status === "planned") ? (
              <span className="as-node__status">
                <span className="as-node__statussep"> · </span>
                {data.status}
              </span>
            ) : null}
            {isTask && data.storyPoints !== undefined ? (
              <span className="as-node__points">
                <span className="as-node__statussep"> · </span>
                {formatPoints(data.storyPoints)}
              </span>
            ) : null}
            {/* A milestone's Reached, or a task's priority then stage. Whether a
                task can move — Ready or Blocked — is its corner check's to say. */}
            {reached ? (
              <span className="as-node__reached" title="Reached — everything feeding it is done">
                Reached
              </span>
            ) : null}
            {isTask && data.priority ? (
              <span className={`as-node__priority as-node__priority--${data.priority}`} title={`Priority ${data.priority.toUpperCase()}`}>
                {data.priority.toUpperCase()}
              </span>
            ) : null}
            {statePill ? (
              // States of the task's own: the pill always says which it is in
              // — muted where it starts, done's green where it ends, and a
              // hue of its own for each state between.
              <span
                className={`as-node__stage as-node__stage--${statePill.position}`}
                style={
                  statePill.position === "between"
                    ? ({ "--as-pill": taskStateInk(statePill.index) } as CSSProperties)
                    : statePill.position === "last"
                      ? ({ "--as-pill": TASK_DONE_INK } as CSSProperties)
                      : undefined
                }
                title={`State: ${statePill.label}`}
              >
                {statePill.label}
              </span>
            ) : isTask && !done && data.stage && STAGE_LABELS[data.stage] ? (
              <span className={`as-node__stage as-node__stage--${data.stage}`}>{STAGE_LABELS[data.stage]}</span>
            ) : null}
            {progress !== undefined ? (
              <span className="as-node__stage as-node__percent" title={`${progress}% done`}>
                {progress}%
              </span>
            ) : null}
            {childCount > 0 ? (
              <button
                type="button"
                className="as-node__drill nodrag"
                title={`${childCount} inside — open this level`}
                aria-label={`Open ${data.label} — ${childCount} inside`}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  drillInto(id);
                }}
              >
                ⊞ {childCount}
              </button>
            ) : null}
          </div>
          <InlineName
            id={id}
            className="as-node__title"
            value={data.label}
            title={data.label}
            onMore={topic && topics ? (name, names) => topics.more(id, name, names) : data.outside && addMoreLike ? (name, names) => addMoreLike(id, name, names) : undefined}
            onKey={topic && topics ? (key) => topics.named(id, key) : undefined}
            onCommit={(label) => {
              // Its box, and the map round it, follow at once.
              if (topic && topics) return topics.rename(id, label);
              updateNodeData(id, { label });
              // A wrapped card fits its text, as the inspector's edits keep it
              // (`patchNodes`): a longer name needs a taller box, or a
              // bigger diamond.
              if (data.wrap) {
                updateNode(id, (n) => {
                  const fit = fittedWrappedBox({ ...data, label }, shape, { ...n.position, w, h });
                  return {
                    position: { x: fit.x, y: fit.y },
                    width: fit.w,
                    height: fit.h,
                    style: { ...n.style, width: fit.w, height: fit.h },
                  };
                });
              }
              requestCommit();
            }}
          />
          {data.kind === "metric" ? <MetricValue data={data.data} /> : null}
          {data.description && !textBelow && !textUnder ? <div className="as-node__desc">{data.description}</div> : null}
          {data.fields?.length ? <FieldList nodeId={docId} fields={data.fields} valued={data.kind === "sysml-requirement"} rowsFiltered={rowsFiltered} /> : null}
          {textBelow ? null : dateChip}
          {textUnder ? <div className="as-node__under">{data.description}</div> : null}
        </div>
        )}
        {/* A wrapped card reads like a document: the icon and title head it,
            and the description runs the card's full width underneath. */}
        {textBelow && !glyph && (data.description || data.date) ? (
          <div className="as-node__below">
            {data.description ? <div className="as-node__desc">{data.description}</div> : null}
            {dateChip}
          </div>
        ) : null}
        {topic?.under && (topic.level > 0 || topic.folded) ? (
          // Folds away what is under it, on the side that stands on.
          <button
            type="button"
            className={`as-node__fold as-node__fold--${topic.outward === "left" || topic.outward === "down" ? topic.outward : "right"}${topic.folded ? " as-node__fold--shut" : ""} nodrag`}
            title={topic.folded ? `Show the ${topic.folded} under it (/)` : "Fold away what is under it (/)"}
            aria-label={topic.folded ? `Show the ${topic.folded} under ${data.label}` : `Fold away what is under ${data.label}`}
            aria-expanded={!topic.folded}
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              if (foldTopic) foldTopic(id);
              else updateNodeData(id, { collapsed: !topic.folded });
            }}
          >
            {topic.folded || "−"}
          </button>
        ) : null}
        {!showLinks || !allLinks.length ? null : allLinks.length > 1 ? (
          <button
            type="button"
            className="as-node__link as-node__links nodrag"
            title={`${allLinks.length} links — choose one`}
            aria-label={`${allLinks.length} links — choose one to open`}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              openLinks?.(docId);
            }}
          >
            {allLinks.slice(0, 3).map((_, i) => (
              <span key={i} className="as-node__linkstack" style={{ "--as-link-i": i } as CSSProperties} aria-hidden="true">
                ↗
              </span>
            ))}
          </button>
        ) : allLinks[0]!.url.startsWith("file:") ? (
          navigateFile ? (
            <button
              type="button"
              className="as-node__link nodrag"
              title={`Open linked file: ${allLinks[0]!.url.slice(5)}`}
              aria-label={`Open linked file ${allLinks[0]!.url.slice(5)}`}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                navigateFile(allLinks[0]!.url.slice(5));
              }}
            >
              ↗
            </button>
          ) : null
        ) : (
          <a
            className="as-node__link nodrag"
            href={allLinks[0]!.url}
            target="_blank"
            rel="noopener noreferrer"
            title={allLinks[0]!.url}
            aria-label={`Open ${allLinks[0]!.url}`}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          >
            ↗
          </a>
        )}
        {isTask ? (
          <TaskCheck
            done={done}
            label={data.label}
            blockers={blockers}
            gates={openGates}
            labelOf={taskLabelOf}
            onBlocked={scopeGhost ? undefined : () => setGatePanel((on) => !on)}
            // A ghost stands in for a task on another level, and Compare and
            // a viewer can't edit — they show the state without offering it.
            onToggle={
              readOnly || scopeGhost
                ? undefined
                : () => {
                    // Done leaves the workflow: its stage goes with it.
                    updateNodeData(id, done ? { done: undefined } : { done: true, stage: undefined });
                    requestCommit();
                  }
            }
          />
        ) : null}
        {!scopeGhost && ((isTask && !done) || data.kind === MILESTONE_KIND) && (data.gates?.length || blockers?.length) ? (
          <GatePanel
            gates={openGates ?? []}
            blockers={(blockers ?? []).map((b) => ({ id: b, label: taskLabelOf?.(b) ?? b }))}
            data={data.data}
            fieldLabel={fieldLabelOf ?? dataFieldLabel}
            currentUser={currentUser}
            open={gatePanel}
            onOpenChange={setGatePanel}
            onGoTo={navigateToNode}
            onSet={
              readOnly
                ? undefined
                : (gateId, met) => {
                    // A person acting here — a person-only gate too; the run history says who.
                    updateNodeData(id, {
                      gates: (data.gates ?? []).map((g) => {
                        if (g.id !== gateId) return g;
                        const { met: _met, ...rest } = g;
                        return met ? { ...rest, met: true as const } : rest;
                      }),
                    });
                    requestCommit();
                  }
            }
          />
        ) : null}
        {data.locked ? (
          <span className="as-node__lock" title="Locked" aria-label="Locked">
            🔒
          </span>
        ) : null}
        <RuleBadges badges={rule?.badges} />
        <DecorationBadge deco={deco} />
        {data.ghost ? <span className="as-ghost__badge">{data.providers?.join(" · ")}</span> : null}
        {showAssignees !== false && hasAssigneeStrip(data) ? (
          <AssigneeStrip
            assignees={data.assignees!}
            team={showTeams ? data.team : undefined}
            width={w}
          />
        ) : data.team && showTeams && !topic ? (
          <span
            className="as-node__team"
            style={{ "--as-team-color": teamColor(data.team) } as CSSProperties}
            title={`Owned by ${data.team}`}
          >
            {data.team}
          </span>
        ) : null}
      </div>
    </>
  );
});

/**
 * The badges a node's style rules hang on it, along its top edge from the
 * left: the text is the rule's, drawn as text, in the rule's colour.
 */
export function RuleBadges({ badges }: { badges: readonly RuleBadge[] | undefined }) {
  if (!badges?.length) return null;
  return (
    <span className="as-node__rulebadges">
      {badges.map((b) => (
        <span
          key={`${b.rule}:${b.text}`}
          className="as-node__rulebadge"
          style={b.color ? ({ "--as-badge-ink": b.color } as CSSProperties) : undefined}
          title={b.text}
        >
          {b.text}
        </span>
      ))}
    </span>
  );
}

/** The badge of a host's mark on a node — see `NodeDecoration`. */
function DecorationBadge({ deco }: { deco: NodeDecoration | undefined }) {
  if (deco?.badge === undefined || deco.badge === null || deco.badge === false || deco.badge === "") return null;
  return (
    <span className="as-node__deco nodrag" title={deco.title}>
      {deco.badge}
    </span>
  );
}

/**
 * A container's task roll-up: done over total (points, or tasks when nothing
 * is estimated), a thin progress bar, and the capacity when one is set — in
 * the warn colour once the frame holds more than it.
 */
function RollupBadge({ rollup }: { rollup: TaskRollup }) {
  const pct = Math.round(rollupFraction(rollup) * 100);
  const label = rollupLabel(rollup);
  const capacity = rollup.capacity !== undefined ? ` · cap ${rollup.capacity}` : "";
  return (
    <span
      className={`as-rollup${rollup.over ? " as-rollup--over" : ""}`}
      title={`${rollup.done} of ${rollup.tasks} tasks done · ${pct}%${
        rollup.capacity !== undefined ? ` · ${rollup.points} of ${rollup.capacity} pts capacity${rollup.over ? " — over capacity" : ""}` : ""
      }`}
    >
      <span className="as-rollup__bar" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </span>
      {label}
      {capacity}
    </span>
  );
}

/** A metric's value in large type, under its name, and the target it is held to. */
function MetricValue({ data }: { data?: Record<string, unknown> }) {
  const shown = metricText(data);
  return (
    <div className={`as-node__metric${shown ? "" : " as-node__metric--empty"}`}>
      <span className="as-node__metricvalue">{shown?.value ?? "—"}</span>
      {shown?.target ? <span className="as-node__metrictarget">target {shown.target}</span> : null}
    </div>
  );
}

/** "Blocked — waiting on Design, Infra; Security sign-off": the blocked check's tooltip. */
function blockedTitle(blockers: readonly string[], labelOf?: (id: string) => string, gates?: readonly NodeGate[]): string {
  const work = blockers.map((id) => labelOf?.(id) ?? id).join(", ");
  const outside = (gates ?? []).map((g) => g.label).join(", ");
  return `Blocked — waiting on ${[work, outside].filter(Boolean).join("; ")}`;
}

/**
 * The task's corner check — the one place a card says whether it can move:
 * an open circle while it can be done, the circle struck through while it
 * waits on unfinished work, and on a click a filled green disc with a white
 * tick. Pressing it toggles `done` and nothing else — the card is not
 * selected, dragged, or drilled into (a quick double-click would otherwise
 * reach the card's drill handler).
 *
 * A blocked check doesn't toggle: pressing it opens the panel of what it
 * waits on (`onBlocked`, gate-panel.tsx), the tasks and the gates, where each
 * can be gone to or acted on. Its tooltip names them too (re-read on arrival,
 * so a blocker renamed since the card last rendered is named as it is now).
 * The inspector's status can still close the task by hand. Without
 * `onToggle` it is a picture of the state, not a control.
 */
function TaskCheck({
  done,
  label,
  blockers,
  gates,
  labelOf,
  onToggle,
  onBlocked,
}: {
  done: boolean;
  label: string;
  /** What it waits on, when it is blocked — empty when only a gate holds it. */
  blockers?: readonly string[];
  gates?: readonly NodeGate[];
  labelOf?: (id: string) => string;
  onToggle?: () => void;
  /** Pressed while blocked: show what it waits on. */
  onBlocked?: () => void;
}) {
  const blocked = !done && (!!blockers?.length || !!gates?.length);
  const why = () => blockedTitle(blockers ?? [], labelOf, gates);
  const className = `as-task__check nodrag${done ? " as-task__check--done" : ""}${blocked ? " as-task__check--blocked" : ""}`;
  const mark = (
    <svg viewBox="0 0 22 22" width="22" height="22" aria-hidden="true">
      {blocked ? (
        <path className="as-task__slash" d="M4.7 17.3 17.3 4.7" />
      ) : (
        <path className="as-task__tick" d="M6.5 11.5 9.8 14.8 15.8 8.2" />
      )}
    </svg>
  );
  if (!onToggle) {
    return (
      <span
        className={`${className} as-task__check--static`}
        role="img"
        aria-label={done ? "Done" : blocked ? why() : "Not done"}
        title={blocked ? why() : undefined}
      >
        {mark}
      </span>
    );
  }
  const stop = (event: SyntheticEvent) => event.stopPropagation();
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-disabled={(blocked && !onBlocked) || undefined}
      aria-haspopup={blocked && onBlocked ? "true" : undefined}
      data-gate-toggle={blocked && onBlocked ? "" : undefined}
      className={className}
      aria-label={`${label} — ${done ? "done" : blocked ? why() : "not done"}`}
      title={blocked ? `${why()} — click to see` : done ? "Done — click to reopen" : "Mark done"}
      onPointerEnter={
        blocked
          ? (event) => {
              event.currentTarget.title = onBlocked ? `${why()} — click to see` : why();
            }
          : undefined
      }
      onPointerDown={stop}
      onDoubleClick={stop}
      onKeyDown={stop}
      onClick={(event) => {
        event.stopPropagation();
        if (!blocked) onToggle();
        else onBlocked?.();
      }}
    >
      {mark}
    </button>
  );
}

/**
 * The people on a task, one tab each hanging under the card's bottom edge,
 * coloured per person. As many as fit the card's width show; the rest fold
 * into a "+N" tab whose tooltip names them. The owning team, when there is
 * one, rides at the strip's far end rather than on top of the tabs.
 *
 * What fits is MEASURED: whenever the names, the team or the card's width
 * change, one pass renders every tab (before paint, so it is never seen),
 * reads their real widths, and keeps as many as the strip holds. The shared
 * text estimate (`fitChips`) is only the fallback where nothing has layout —
 * a tab squeezed by an estimate that ran short ellipsised every name to its
 * first letter.
 */
function AssigneeStrip({ assignees, team, width }: { assignees: readonly string[]; team?: string; width: number }) {
  const ref = useRef<HTMLDivElement>(null);
  // The mode changes the team pill's face, so it is part of what was measured.
  const { mode, assigneeColorOf } = useStudio();
  const colorOf = (name: string) => assigneeColorOf?.(name) ?? swatchColor(assigneeSwatch(name));
  const key = `${mode}|${width}|${team ?? ""}|${assignees.join("\u0000")}`;
  const [fit, setFit] = useState<{ key: string; count: number } | null>(null);
  const measuring = fit?.key !== key;
  const count = measuring ? assignees.length : fit.count;

  useLayoutEffect(() => {
    if (!measuring) return;
    const strip = ref.current;
    const room = strip?.clientWidth ?? 0;
    if (!strip || !room) {
      // No layout (a test DOM, a detached node): the shared estimate.
      const teamWidth = team ? approxTextWidth(team, 10, "mono") + 16 + ASSIGNEE_GAP : 0;
      setFit({ key, count: fitChips(assignees, Math.max(0, width - 20 - teamWidth)).shown.length });
      return;
    }
    const tabs = [...strip.querySelectorAll<HTMLElement>(".as-node__assignee:not(.as-node__assignee--more)")];
    const more = strip.querySelector<HTMLElement>(".as-node__assignee--more");
    const teamEl = strip.querySelector<HTMLElement>(".as-node__team--strip");
    const avail = room - (teamEl ? teamEl.offsetWidth + ASSIGNEE_GAP : 0);
    const reserve = more ? more.offsetWidth + ASSIGNEE_GAP : 0;
    let used = 0;
    let shown = 0;
    for (let i = 0; i < tabs.length; i++) {
      const w = tabs[i]!.offsetWidth + (i ? ASSIGNEE_GAP : 0);
      const last = i === tabs.length - 1;
      if (i > 0 && used + w + (last ? 0 : reserve) > avail) break;
      used += w;
      shown = i + 1;
    }
    setFit({ key, count: Math.max(1, shown) });
  }, [measuring, key, assignees, team, width]);

  const shown = assignees.slice(0, count);
  const hidden = assignees.slice(count);
  return (
    <div ref={ref} className={`as-node__assignees${measuring ? " as-node__assignees--measuring" : ""}`}>
      {shown.map((name) => (
        <span
          key={name}
          className="as-node__assignee"
          style={{ "--as-assignee-color": colorOf(name) } as CSSProperties}
          title={`Assigned to ${name}`}
        >
          {name}
        </span>
      ))}
      {/* While measuring, the widest "+N" the strip could need is the reserve. */}
      {measuring && assignees.length > 1 ? (
        <span className="as-node__assignee as-node__assignee--more" aria-hidden="true">
          +{assignees.length - 1}
        </span>
      ) : hidden.length ? (
        <span className="as-node__assignee as-node__assignee--more" title={`Also assigned: ${hidden.join(", ")}`}>
          +{hidden.length}
        </span>
      ) : null}
      {team ? (
        <span
          className="as-node__team as-node__team--strip"
          style={{ "--as-team-color": teamColor(team) } as CSSProperties}
          title={`Owned by ${team}`}
        >
          {team}
        </span>
      ) : null}
    </div>
  );
}

// ─── Group ───────────────────────────────────────────────────────────────────

const FRAME_EDGES = ["top", "right", "bottom", "left"] as const;

export const GroupNode = memo(function GroupNode({ id, data, selected, draggable, width, height }: NodeProps<GroupNodeType>) {
  const { registry, readOnly, showTeams, requestCommit, focus, drillInto, toggleOpen, navigateToNode, setRenamingId, childCounts, dimmedIds, rollups, today, nodeDecorations, ruleStyles } = useStudio();
  const { updateNodeData, getNodes, setNodes, setEdges } = useReactFlow();
  // A phase's or sprint's progress, when it holds tasks: "8/21 pts" and a
  // bar, warn-coloured past the capacity set on it.
  const rollup = rollups?.get(isGhostNodeId(id) ? ghostSourceId(id) : id);
  const rollupBadge = rollup ? <RollupBadge rollup={rollup} /> : null;
  const def = kindDef(registry, data.kind);

  /**
   * Dragging the TOP or LEFT handle moves the frame's origin, and a child's
   * stored position is relative to that origin — so every child slid across
   * the canvas while the user believed they were only moving an edge of the
   * box. Counter-move them by the same delta, each frame, so the frame grows
   * around its contents instead of dragging them along.
   */
  const resizeOrigin = useRef<{ x: number; y: number } | null>(null);
  const holdChildrenStill = useCallback(
    (_event: unknown, params: { x: number; y: number }) => {
      const from = resizeOrigin.current;
      if (!from) return;
      const dx = params.x - from.x;
      const dy = params.y - from.y;
      resizeOrigin.current = { x: params.x, y: params.y };
      if (!dx && !dy) return;
      setNodes((current) =>
        current.map((n) =>
          n.parentId === id
            ? { ...n, position: { x: n.position.x - dx, y: n.position.y - dy } }
            : n,
        ),
      );
    },
    [id, setNodes],
  );

  /** How much room the children need, in the frame's own coordinates. */
  const contentBox = groupContentBox(id, getNodes());

  // In a scoped view every group child renders as a chip BY FORCE — expanding
  // one there would write the chip's 180×44 over the stored size. The toggle
  // disappears while drilled in; double-click drills instead.
  const scopeGhost = isGhostNodeId(id);
  const isBoundary = isBoundaryNodeId(id);
  const inScopedView = focus !== null;
  const childCount = scopeGhost || isBoundary ? 0 : (childCounts.get(id) ?? 0);
  // The host ref goes on the chip as well as the frame: the wrapper's hover
  // listener is attached once, at mount, whichever of the two mounted.
  //
  // A scope ghost is excluded exactly as it is on a card: it stands in for a
  // frame on another level, its size is DERIVED (`renderSize`), and
  // `liftScopedReactFlow` drops it on the way back — so a resize of one
  // snaps back on the next derive. Selecting one to find that out was
  // already a dead end; hovering must not offer it on the way past.
  const handles = useResizeHandles(!readOnly && !data.locked && !scopeGhost, selected);
  // The frame of a box's own level IS the box: picked by its name or its edge,
  // so that the space inside stays for what it holds, and named in place.
  const pickFrame = (event: ReactMouseEvent) => {
    const more = event.shiftKey || event.metaKey || event.ctrlKey;
    setNodes((current) => current.map((n) => (n.id === id ? { ...n, selected: more ? !n.selected : true } : n.selected && !more ? { ...n, selected: false } : n)));
    if (!more) setEdges((current) => current.map((e) => (e.selected ? { ...e, selected: false } : e)));
  };
  const onDoubleClick = isBoundary
    ? !readOnly
      ? () => setRenamingId(id)
      : undefined
    : scopeGhost
      ? () => navigateToNode(ghostSourceId(id))
      : () => drillInto(id, childCount === 0);
  const drillBadge =
    childCount > 0 ? (
      <button
        type="button"
        className="as-node__drill nodrag"
        title={`${childCount} inside — open this level`}
        aria-label={`Open ${data.label} — ${childCount} inside`}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          drillInto(id);
        }}
      >
        ⊞ {childCount}
      </button>
    ) : null;

  // Frame styling, resolved exactly as a zone's is: the stored colour is the
  // INK (what a human reads as the boundary), and the fill is derived from it
  // as a tint at `opacity`, so light and dark mode each get a sensible wash
  // from one stored value. `fill: false` + `outline: "none"` is the fully
  // transparent grouping frame. A `fillColor` is the fill itself, at
  // `opacity` (solid when absent), the way a card takes its background.
  const ink = data.color || def.accent;
  // An element drawn open (`frameOf`) is that element: its outline, solid, its colour, its icon in the corner.
  const own = !!def.frameOf;
  // Untinted groups keep the neutral surface wash they have always had — the
  // ink-derived tint kicks in only once a colour or an opacity is actually
  // stored, so every pre-existing diagram renders pixel-identical.
  const tinted = own || !!data.fillColor || !!data.color || data.opacity !== undefined;
  const fill =
    data.fill === false
      ? "transparent"
      : data.fillColor
        ? `color-mix(in srgb, ${data.fillColor} ${Math.round((data.opacity ?? 1) * 100)}%, transparent)`
        : tinted
          ? `color-mix(in srgb, ${ink} ${Math.round((data.opacity ?? (own ? OPEN_FRAME_OPACITY : DEFAULT_CONTAINER_OPACITY)) * 100)}%, transparent)`
          : "color-mix(in srgb, var(--as-surface-2) 28%, transparent)";
  // What the document's style rules say about this frame — never a stand-in's.
  const rule = ruleStyles?.get(scopeGhost ? ghostSourceId(id) : id);
  const style = {
    "--as-node-accent": nodeAccent(data, def.accent),
    "--as-group-ink": ink,
    "--as-group-fill": fill,
    "--as-group-outline": data.outline ?? defaultFrameOutline(data.kind),
    "--as-group-border-width": data.outline === "none" ? "0" : "1px",
    ...groupRuleVars(rule),
  } as CSSProperties;
  // The host's mark on this frame, if it has one — never on a stand-in.
  const deco = scopeGhost ? undefined : nodeDecorations?.[id];
  const decoClass = `${deco?.ring ? " as-node--ringed" : ""}${deco?.className ? ` ${deco.className}` : ""}${groupRuleClasses(rule)}`;
  const decoStyle = deco?.ring ? ({ ...style, "--as-deco-ring": deco.ring } as CSSProperties) : style;
  const teamBadge =
    data.team && showTeams ? (
      <span
        className="as-node__team as-node__team--inline"
        style={{ "--as-team-color": teamColor(data.team) } as CSSProperties}
        title={`Owned by ${data.team}`}
      >
        {data.team}
      </span>
    ) : null;

  // Flipping `collapsed` changes which nodes exist on the canvas, so it flows
  // through the same materialization path as a provider switch: this data
  // change reaches the derived template, the view signature changes, and the
  // canvas rebuilds (hiding/revealing children, re-routing their edges). It
  // lands in the undo stack like any other document change.
  const toggle = (
    <button
      type="button"
      className="as-group__collapse nodrag"
      onClick={(event) => {
        event.stopPropagation();
        // An element has a card to close to; a group only its chip.
        if (own && !data.collapsed) toggleOpen(id);
        else updateNodeData(id, { collapsed: !data.collapsed });
      }}
      title={data.collapsed ? "Expand — restores the saved size and layout" : own ? "Close to one box (O)" : "Collapse to a chip"}
      aria-label={data.collapsed ? `Expand ${data.label}` : `${own ? "Close" : "Collapse"} ${data.label}`}
      aria-expanded={!data.collapsed}
    >
      {data.collapsed ? "▸" : "▾"}
    </button>
  );

  if (data.collapsed || data.folded) {
    // The chip: a solid mini-card standing in for the whole group. Edges from
    // the hidden contents attach here (see toReactFlow's re-routing).
    //
    // A FOLDED chip is the document's doing (`settings.groupContents`), not
    // this group's, so it shows no expand toggle: flipping the group's own
    // flag underneath a fold would change nothing on screen and leave a
    // stray `collapsed` behind for when the fold lifts. The toolbar's
    // "Fold groups" toggle is where the fold is undone.
    //
    // The chip recedes with the tables it hides. The paths panel's keep-set
    // is widened to stand-ins (`keptOnCanvas`), so a chip hiding a kept
    // table is in the set and stays bright; one hiding none steps back like
    // any other card. An open frame never dims — its children do, each for
    // itself.
    const dimmed = dimmedIds !== null && !dimmedIds.has(scopeGhost ? ghostSourceId(id) : id);
    return (
      <>
        <ConnectHandles hidden={readOnly} />
        <div
          ref={handles.hostRef}
          className={`as-group-chip${selected ? " as-group-chip--selected" : ""}${scopeGhost ? `${dimmedIds !== null && !dimmed ? "" : " as-ghost"} as-node--scope-ghost` : ""}${dimmed ? " as-node--dimmed" : ""}${decoClass}`}
          style={decoStyle}
          onDoubleClick={onDoubleClick}
          title={
            scopeGhost
              ? "External to this view — double-click to visit"
              : data.folded
                ? `${data.label} — contents folded by the diagram's group setting · double-click to open`
                : `${data.label} — collapsed · double-click to open`
          }
        >
          {!readOnly && !inScopedView && !scopeGhost && !data.folded ? (
            toggle
          ) : (
            <span className="as-group__collapse">▸</span>
          )}
          <span className="as-group-chip__label">{data.label}</span>
          {!scopeGhost ? drillBadge : null}
          <DateChip date={data.date} inline prefix="Lands" overdue={isOverdue(data.date, data.status, today)} />
          {rollupBadge}
          {teamBadge}
          <RuleBadges badges={rule?.badges} />
          <DecorationBadge deco={deco} />
        </div>
      </>
    );
  }

  const resizer = (
    <NodeResizer
      isVisible={handles.visible}
      // Never smaller than what it contains: shrinking past a child used to
      // leave it parented but hanging outside the frame, visibly not in the
      // box it still belongs to.
      minWidth={Math.max(NODE_MIN_SIZE.group.w, contentBox.w)}
      minHeight={Math.max(NODE_MIN_SIZE.group.h, contentBox.h)}
      onResize={holdChildrenStill}
      onResizeEnd={(event, params) => {
        holdChildrenStill(event, params);
        resizeOrigin.current = null;
        handles.onResizeEnd();
        requestCommit();
      }}
      onResizeStart={(_event, params) => {
        resizeOrigin.current = { x: params.x, y: params.y };
        handles.onResizeStart();
      }}
    />
  );

  // A chart is never smaller than its columns, rows and boxes come to; and while
  // it is resized what is in it stays on its value, not where it was.
  const chart = isChartKind(data.kind);
  const chartNodes = chart ? getNodes().filter((n) => n.parentId === id && !(n.data as DiagramNodeData).attached) : [];
  const chartLive = chartNodes.map((n) => ({ id: n.id, kind: (n.data as DiagramNodeData).kind as string, label: (n.data as DiagramNodeData).label, x: n.position.x, y: n.position.y, w: n.width ?? 0, h: n.height ?? 0, at: (n.data as DiagramNodeData).at }));
  const chartMin = chart ? chartFloor(data.axes, data.label, chartLive) : null;
  const chartResizer = chartMin ? (
    <NodeResizer
      isVisible={handles.visible}
      minWidth={chartMin.w}
      minHeight={chartMin.h}
      onResizeStart={handles.onResizeStart}
      onResize={(_event, params) => {
        const { places } = chartPlan({ label: data.label, w: params.width, h: params.height, axes: data.axes }, chartLive);
        setNodes((current) => current.map((n) => (places.has(n.id) ? { ...n, position: places.get(n.id)! } : n)));
      }}
      onResizeEnd={() => {
        handles.onResizeEnd();
        requestCommit(undefined, [id, ...chartLive.map((b) => b.id)]);
      }}
    />
  ) : null;

  if (LANE_KINDS.includes(data.kind)) {
    // A swimlane: a plain band the length of its process, its name along one
    // end — up the left of a lane that runs across, over the top of one that
    // runs down (`laneRuns`, by the lane's own box). No name chip and no
    // collapse: a lane folded to a chip is no longer a lane of the picture.
    const runs = laneRuns({ w: width ?? 900, h: height ?? 170 });
    const laneStyle = {
      ...decoStyle,
      "--as-group-fill":
        data.fill === false ? "transparent" : tinted ? fill : "color-mix(in srgb, var(--as-surface) 45%, transparent)",
      ...groupRuleVars(rule),
    } as CSSProperties;
    return (
      <>
        {resizer}
        <ConnectHandles hidden={readOnly} />
        <div
          ref={handles.hostRef}
          className={`as-group as-lane as-lane--${runs}${selected ? " as-group--selected" : ""}${data.status ? ` as-node--status-${data.status}` : ""}${decoClass}`}
          style={laneStyle}
        >
          <RuleBadges badges={rule?.badges} />
          <DecorationBadge deco={deco} />
          <div className="as-lane__band" title={data.label} onDoubleClick={onDoubleClick}>
            <InlineName
              id={id}
              className="as-lane__name"
              value={data.label}
              title={data.label}
              onCommit={(label) => {
                updateNodeData(id, { label });
                requestCommit();
              }}
            />
          </div>
        </div>
      </>
    );
  }

  if (isChartKind(data.kind)) {
    const chartStyle = {
      ...decoStyle,
      "--as-group-fill": data.fill === false ? "transparent" : tinted && (data.fillColor || data.opacity !== undefined) ? fill : "var(--as-surface)",
      "--as-group-ink": data.color || "var(--as-border)",
      "--as-group-outline": data.outline ?? "solid",
      ...groupRuleVars(rule),
    } as CSSProperties;
    return (
      <>
        {chartResizer}
        <ConnectHandles hidden={readOnly} />
        <ChartFrame
          id={id}
          data={data}
          width={width ?? 720}
          height={height ?? 540}
          hostRef={handles.hostRef}
          className={`${selected ? " as-group--selected" : ""}${data.status ? ` as-node--status-${data.status}` : ""}${decoClass}`}
          style={chartStyle}
          still={readOnly || !!data.locked || scopeGhost}
        >
          <InlineName
            id={id}
            className="as-group__name"
            value={data.label}
            title={draggable && !readOnly ? `${data.label || "Chart"} — drag here to move the chart, double-click to rename it` : data.label}
            onCommit={(label) => {
              updateNodeData(id, { label });
              requestCommit();
            }}
          />
          <DateChip date={data.date} inline prefix="Lands" overdue={isOverdue(data.date, data.status, today)} />
          {teamBadge}
          <RuleBadges badges={rule?.badges} />
          <DecorationBadge deco={deco} />
        </ChartFrame>
      </>
    );
  }

  const [frameW, frameH] = [width ?? 320, height ?? 240];
  const outline = own && def.shape && def.shape !== "card" ? silhouettePath(def.shape, 0.5, 0.5, frameW - 1, frameH - 1) : null;
  const ownArt = own ? iconArt(registry, rule?.icon ?? data.icon) : undefined;
  const keyword = own ? frameKeyword(data.kind) : "";
  const ownStyle = own
    ? ({
        ...decoStyle,
        "--as-open-strip": `${outline?.contentTop ?? 0}px`,
        "--as-open-depth": `${def.shape === "cube" ? (outline?.contentTop ?? 0) : 0}px`,
        "--as-open-dash": data.outline === "dashed" ? "6 5" : data.outline === "dotted" ? "2 4" : "none",
      } as CSSProperties)
    : decoStyle;

  return (
    <>
      {resizer}
      <ConnectHandles hidden={readOnly} />
      <div
        ref={handles.hostRef}
        className={`as-group${own ? " as-group--own" : ""}${outline ? " as-group--shaped" : ""}${isBoundary ? " as-group--boundary" : ""}${selected ? " as-group--selected" : ""}${data.status ? ` as-node--status-${data.status}` : ""}${decoClass}`}
        style={ownStyle}
      >
        {outline ? (
          <svg className="as-group__outline" width={frameW} height={frameH} viewBox={`0 0 ${frameW} ${frameH}`} aria-hidden="true">
            <path className="as-group__outline-body" d={outline.body} />
            {outline.detail ? <path className="as-group__outline-detail" d={outline.detail} /> : null}
          </svg>
        ) : null}
        {ownArt ? <SvgIcon className="as-group__icon" paths={ownArt.paths} image={ownArt.image} size={16} /> : null}
        {isBoundary
          ? FRAME_EDGES.map((side) => <div key={side} className={`as-group__edge as-group__edge--${side}`} onClick={pickFrame} />)
          : null}
        <RuleBadges badges={rule?.badges} />
        <DecorationBadge deco={deco} />
        {/* An open frame moves by this bar alone — the space inside it is for
            drag-selecting what it holds — so the bar says so: a grab cursor
            (styles.css) and this. */}
        <div
          className="as-group__label"
          title={
            isBoundary && !readOnly
              ? `${data.label} — click to select, double-click to rename`
              : draggable && !readOnly
                ? `${data.label} — drag here to move the group`
                : data.label
          }
          onClick={isBoundary ? pickFrame : undefined}
          onDoubleClick={onDoubleClick}
        >
          {!readOnly && !inScopedView ? toggle : null}
          {keyword ? <span className="as-group__keyword">{keyword}</span> : null}
          {/* The name owns the truncation so the chips after it stay whole. */}
          <InlineName
            id={id}
            className="as-group__name"
            value={data.label}
            title={data.label}
            onCommit={(label) => {
              updateNodeData(id, { label });
              requestCommit();
            }}
          />
          {drillBadge}
          <DateChip date={data.date} inline prefix="Lands" overdue={isOverdue(data.date, data.status, today)} />
          {rollupBadge}
          {teamBadge}
        </div>
      </div>
    </>
  );
});

// ─── Annotation ──────────────────────────────────────────────────────────────

export const AnnotationNode = memo(function AnnotationNode({
  id,
  data,
  selected,
}: NodeProps<AnnotationNodeType>) {
  const { readOnly, requestCommit } = useStudio();
  const { updateNodeData, updateNode } = useReactFlow();
  /** Which of the note's two texts the caret went to, or null when not editing. */
  const [editing, setEditing] = useState<"label" | "description" | null>(null);
  const labelRef = useRef<HTMLTextAreaElement>(null);
  const descRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const area = editing ? (editing === "description" ? descRef : labelRef).current : null;
    if (!area) return;
    area.focus();
    // At the end of what is there, so typing adds to the note rather than
    // landing in front of its first word.
    area.setSelectionRange(area.value.length, area.value.length);
  }, [editing]);

  // The description field grows with what is typed in it, as the sub-line
  // it stands in for does — the note's box never clipped it.
  useLayoutEffect(() => {
    const area = descRef.current;
    if (!area) return;
    area.style.height = "auto";
    if (area.scrollHeight) area.style.height = `${area.scrollHeight}px`;
  }, [editing, data.description]);

  /** What the texts were when editing began, so Escape can put them back. */
  const beforeEdit = useRef({ label: data.label, description: data.description });

  const startEditing = (which: "label" | "description") => {
    beforeEdit.current = { label: data.label, description: data.description };
    setEditing(which);
  };

  /** Set as an edit finishes, so the render after it can fit the box and commit. */
  const finishing = useRef(false);
  const stopEditing = useCallback(() => {
    finishing.current = true;
    setEditing(null);
  }, []);

  /**
   * Escape ABANDONS the edit, because that is what Escape means in a text
   * field everywhere else. Committing on Escape left a mistyped note with no
   * way back except undo — and undo, from inside a field, is not where anyone
   * looks first.
   */
  const cancelEditing = useCallback(() => {
    updateNodeData(id, { label: beforeEdit.current.label, description: beforeEdit.current.description });
    setEditing(null);
  }, [id, updateNodeData]);

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Escape reverts and exits; the editor's global Delete/Backspace
    // handler must not fire while a caret is in this field.
    if (e.key === "Escape") {
      e.stopPropagation();
      cancelEditing();
    }
    e.stopPropagation();
  };

  const style = {
    fontSize: data.fontSize ?? 13,
    lineHeight: 1.35,
    ...nodeFillVars(data),
  } as CSSProperties;

  // A note reached by an edge from inside a focused level is derived as a
  // ghost too, and a ghost's size is not the document's to keep — the same
  // exclusion a card and a frame make.
  const sizable = !readOnly && !data.locked && !isGhostNodeId(id);
  const handles = useResizeHandles(sizable, selected);

  // Once the fields are gone and the note shows its text again: a box the
  // text now runs past grows to hold it — a description added on the canvas
  // used to spill over the bottom edge — and never shrinks, so a note sized
  // by hand keeps its room. Then the finished edit is recorded: inline edits
  // go through updateNodeData, which bypasses the editor's commit path, so
  // this is what makes them undoable and emitted.
  useLayoutEffect(() => {
    if (editing || !finishing.current) return;
    finishing.current = false;
    const host = handles.host();
    const over = host ? host.scrollHeight - host.clientHeight : 0;
    if (sizable && host && over > 1) {
      const height = Math.ceil(host.offsetHeight + over);
      updateNode(id, (n) => ({ height, style: { ...n.style, height } }));
    }
    requestCommit();
  }, [editing, sizable, id, updateNode, requestCommit, handles.host]);
  const onResizeEnd = useCallback(() => {
    handles.onResizeEnd();
    // A box that changed size moved its sides: its connectors go with them.
    requestCommit(undefined, [id]);
  }, [handles.onResizeEnd, requestCommit, id]);

  return (
    <>
      <NodeResizer
        isVisible={handles.visible}
        minWidth={NODE_MIN_SIZE.annotation.w}
        minHeight={NODE_MIN_SIZE.annotation.h}
        onResizeStart={handles.onResizeStart}
        onResizeEnd={onResizeEnd}
      />
      <ConnectHandles hidden={readOnly} />
      <div
        ref={handles.hostRef}
        className={`as-annotation${data.plain ? "" : " as-annotation--boxed"}${data.fillColor ? " as-annotation--filled" : ""}${selected ? " as-annotation--selected" : ""}${editing ? " as-annotation--editing" : ""}`}
        style={style}
        onDoubleClick={
          readOnly || editing
            ? undefined
            : (event) =>
                // On the sub-line, the caret goes to the description.
                startEditing((event.target as Element).closest(".as-annotation__desc") ? "description" : "label")
        }
        title={readOnly ? undefined : "Double-click to edit · Escape to cancel"}
      >
        {editing ? (
          // One edit across both fields: moving from the sentence to its
          // description (Tab, or a click) keeps editing; leaving them both
          // finishes it.
          <div
            className="as-annotation__edit"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as HTMLElement | null)) stopEditing();
            }}
          >
            <textarea
              ref={labelRef}
              className="as-annotation__input nodrag nowheel"
              value={data.label}
              aria-label="Note text"
              onChange={(e) => updateNodeData(id, { label: e.target.value })}
              onKeyDown={onKeyDown}
            />
            <textarea
              ref={descRef}
              className="as-annotation__input as-annotation__input--desc nodrag nowheel"
              value={data.description ?? ""}
              rows={1}
              placeholder="Description…"
              aria-label="Note description"
              onChange={(e) => updateNodeData(id, { description: e.target.value })}
              onKeyDown={onKeyDown}
            />
          </div>
        ) : (
          <>
            {data.label}
            {/* A note's description is a sub-line under its sentence — the
                same dim gray a component card gives its own description, so
                the two read as the same kind of remark. */}
            {data.description ? (
              <div className="as-annotation__desc">{data.description}</div>
            ) : null}
            <DateChip date={data.date} inline prefix="Lands" />
          </>
        )}
      </div>
    </>
  );
});

export type PointNodeType = Node<DiagramNodeData, "point">;

/**
 * The free end of a dangling arrow: a bare dot. Born when a connection drag
 * is released over empty canvas, and dragged around like any node — the
 * arrow follows. Its handles stay mounted so a chain can continue FROM the
 * dot, and so the edge that ends on it can be measured at all (see
 * ConnectHandles on why unmounting them would erase the edge).
 *
 * Unlike every other node, the handles do NOT appear on mere hover: on a
 * 12px dot the four of them cover everything, burying the head the pointer
 * came to drag. They arm — become visible and grabbable — only while the
 * pointer rests EXACTLY on the small trigger dot beside the head, and
 * disarm when it leaves the cluster (trigger, head, and handles all count
 * as inside, so travelling from the trigger to a handle keeps them armed).
 * Incoming connections are unaffected: drops snap to handles by distance,
 * not through these pointer targets.
 */
export const PointNode = memo(function PointNode({ id, selected }: NodeProps<PointNodeType>) {
  const { readOnly } = useStudio();
  // A line that ends here in a badge marks the spot itself.
  const marked = useEdgesStore(({ edges }) => {
    for (const { hidden, source, target, data } of edges) {
      if (!hidden && pointIsMarked(id, [{ source, target, ...(data as Partial<DiagramEdgeData> | undefined) }])) return true;
    }
    return false;
  });
  const [armed, setArmed] = useState(false);
  return (
    <div
      className={["as-point", selected ? "as-point--selected" : "", armed ? "as-point--armed" : ""]
        .filter(Boolean)
        .join(" ")}
      onMouseLeave={() => setArmed(false)}
    >
      <ConnectHandles hidden={readOnly} />
      <div className={`as-point__dot${marked ? " as-point__dot--marked" : ""}`} />
      {!readOnly ? (
        <div
          className="as-point__arm nodrag"
          onMouseEnter={() => setArmed(true)}
          title="Start another arrow from this point"
        />
      ) : null}
    </div>
  );
});

export const NODE_TYPES = {
  shape: ShapeNode,
  group: GroupNode,
  annotation: AnnotationNode,
  point: PointNode,
  zone: ZoneNode,
};
