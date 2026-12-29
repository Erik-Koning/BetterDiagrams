/**
 * MessageEdge.tsx — a horizontal message arrow at a time row.
 *
 * The path ignores React Flow's handle geometry entirely: it runs between the
 * two participants' lifeline x positions at `data.y` (the LabeledEdge
 * approach). Vertical dragging reorders time: a transparent strip rendered
 * through EdgeLabelRenderer (ABOVE the node layer, so nothing steals the
 * gesture) patches `data.y` live; releasing hands the final row to
 * `commitMessageOrder`, which moves the message through the document rather
 * than re-deriving order from the canvas.
 *
 * The label is also the only obvious thing to click, so a press that never
 * becomes a drag selects the message: ⇧ adds it to what is picked, ⌘/Ctrl adds
 * it or takes it out. It is a portal child, outside the edge's own `<g>` on the
 * page but not in React, where its click still reaches React Flow's edge — which
 * would take a message just added straight out again, so that click stops here. A
 * double-click on it types a new label in place, and a right-click opens the
 * editor's menu for the message (both portal children too, so both are wired
 * here rather than through React Flow's edge callbacks).
 *
 * A selected message shows a grip at each end. Dragging one to another
 * lifeline re-points that end there (onto the other end's lifeline, the
 * message calls itself); let go nowhere near a lifeline, it stays as it was.
 * A lost or found end is set in the inspector, as "(environment)".
 */
import { memo, useCallback, useState } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  useInternalNode,
  useNodesStore,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type NodesStore,
} from "@xyflow/react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useSequence } from "./context";
import { InlineEdit } from "./InlineEdit";
import { isMac } from "../keys";
import type { SeqMessage } from "../../contract/sequence";
import { formatDiagramDate } from "../../contract/timeline";
import { BAR_W, HEADER_W, LOST_DOT_R, SELF_LOOP_W, barCoversRow, barReach } from "../../contract/sequence-layout";
import { endGlyphInset } from "../../contract/geometry";

export type MessageEdgeType = Edge<
  { message: SeqMessage; index: number; y: number; future?: boolean },
  "message"
>;

/** How far a lost/found stub extends from its one known lifeline. */
const STUB = 90;

/** Movement that separates a drag from a click. Matches the other gestures. */
const DRAG_THRESHOLD = 4;

/**
 * Whether an activation bar is on `participant`'s lifeline at row `y`, as the
 * canvas has it now: a bar being dragged or stretched counts where it is, so
 * the arrows that meet it follow the gesture.
 */
const onBarAt = ({ nodes }: NodesStore, participant: string, y: number): boolean =>
  nodes.some(
    (node) =>
      node.type === "activation" &&
      node.parentId === participant &&
      barCoversRow(node.position.y, node.height ?? node.measured?.height ?? 0, y),
  );

export const MessageEdge = memo(function MessageEdge({
  id,
  source,
  target,
  selected,
  data,
}: EdgeProps<MessageEdgeType>) {
  const { readOnly, autonumber, commitMessageOrder, renamingId, setRenamingId, renameTo, moveMessageEnd, openContextMenu } =
    useSequence();
  const { setEdges, setNodes, screenToFlowPosition } = useReactFlow();
  /** An end being dragged to another lifeline, and where the pointer has it, in flow x. */
  const [endDrag, setEndDrag] = useState<{ end: "from" | "to"; x: number } | null>(null);
  const s = useInternalNode(source);
  const t = useInternalNode(target);
  const rowY = data?.y ?? 0;
  const fromBar = useNodesStore((state) => onBarAt(state, source, rowY));
  const toBar = useNodesStore((state) => onBarAt(state, target, rowY));

  const startDrag = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (readOnly || event.button !== 0) return;
      event.stopPropagation();
      const strip = event.currentTarget;
      const origin = { x: event.clientX, y: event.clientY };
      const additive = event.shiftKey || event.metaKey || event.ctrlKey;
      // Ctrl+click is a right-click on a Mac: it opens the menu, and takes nothing out.
      const toggles = isMac() ? event.metaKey : event.ctrlKey;
      // The label floats above its arrow, so following the raw pointer y made
      // the row jump under the cursor on the very first pixel. Hold the grab
      // offset and the arrow stays exactly where it was picked up.
      const grabOffset = screenToFlowPosition({ x: event.clientX, y: event.clientY }).y - rowY;
      let dragging = false;
      let lastY = rowY;

      strip.setPointerCapture(event.pointerId);
      const move = (e: PointerEvent) => {
        if (!dragging && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < DRAG_THRESHOLD) {
          return;
        }
        dragging = true;
        lastY = screenToFlowPosition({ x: e.clientX, y: e.clientY }).y - grabOffset;
        setEdges((edges) =>
          edges.map((edge) =>
            edge.id === id ? { ...edge, data: { ...edge.data, y: lastY } } : edge,
          ),
        );
      };
      const up = () => {
        strip.releasePointerCapture(event.pointerId);
        strip.removeEventListener("pointermove", move as EventListener);
        strip.removeEventListener("pointerup", up);
        strip.removeEventListener("pointercancel", up);
        if (dragging) {
          commitMessageOrder(id, lastY);
          return;
        }
        // A click on the obvious target: select the message so the inspector
        // opens on it (and shift-click piles messages up for "Fragment
        // around selection").
        setEdges((edges) =>
          edges.map((edge) =>
            edge.id === id
              ? { ...edge, selected: !(toggles && edge.selected) }
              : additive
                ? edge
                : edge.selected
                  ? { ...edge, selected: false }
                  : edge,
          ),
        );
        if (!additive) {
          setNodes((nodes) => nodes.map((n) => (n.selected ? { ...n, selected: false } : n)));
        }
      };
      strip.addEventListener("pointermove", move as EventListener);
      strip.addEventListener("pointerup", up);
      strip.addEventListener("pointercancel", up);
    },
    [readOnly, id, rowY, setEdges, setNodes, screenToFlowPosition, commitMessageOrder],
  );

  /** Press on an end's grip: the end follows the pointer across, and lands on the lifeline it is let go by. */
  const startEndDrag = useCallback(
    (end: "from" | "to") => (event: ReactPointerEvent<HTMLDivElement>) => {
      if (readOnly || event.button !== 0) return;
      event.stopPropagation();
      event.preventDefault();
      const grip = event.currentTarget;
      const origin = { x: event.clientX, y: event.clientY };
      let dragging = false;
      grip.setPointerCapture(event.pointerId);
      const move = (e: PointerEvent) => {
        if (!dragging && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < DRAG_THRESHOLD) return;
        dragging = true;
        setEndDrag({ end, x: screenToFlowPosition({ x: e.clientX, y: e.clientY }).x });
      };
      const up = (e: PointerEvent) => {
        grip.releasePointerCapture(event.pointerId);
        grip.removeEventListener("pointermove", move as EventListener);
        grip.removeEventListener("pointerup", up as EventListener);
        grip.removeEventListener("pointercancel", up as EventListener);
        setEndDrag(null);
        if (dragging && e.type === "pointerup") {
          moveMessageEnd(id, end, screenToFlowPosition({ x: e.clientX, y: e.clientY }).x);
        }
      };
      grip.addEventListener("pointermove", move as EventListener);
      grip.addEventListener("pointerup", up as EventListener);
      grip.addEventListener("pointercancel", up as EventListener);
    },
    [readOnly, id, screenToFlowPosition, moveMessageEnd],
  );

  if (!s || !t || !data) return null;
  const m = data.message;
  const y = data.y;
  const sx = s.internals.positionAbsolute.x + HEADER_W / 2;
  const tx = t.internals.positionAbsolute.x + HEADER_W / 2;

  const open = m.style !== "sync";
  const dashArray = m.style === "sync" ? undefined : m.style === "async" ? "7 5" : "4 4";
  const number = autonumber ? `${data.index + 1}. ` : "";
  const labelText = `${number}${m.label}`.trim();

  // While an end is dragged the arrow is drawn straight to the pointer, as a
  // message between two columns, whatever it was before.
  const isSelf = m.from !== null && m.from === m.to && !endDrag;
  // Lost/found stubs: one real endpoint, the other floats in the environment.
  let x1 = m.from !== null ? sx : tx - STUB;
  let x2 = m.to !== null ? (isSelf ? sx : tx) : sx + STUB;
  if (endDrag?.end === "from") x1 = endDrag.x;
  if (endDrag?.end === "to") x2 = endDrag.x;

  const dir = isSelf ? -1 : x2 > x1 ? 1 : -1;
  // A message meets a participant at the edge of a bar that is on its lifeline
  // at this row, else on the lifeline. A lost or found end has no participant.
  const fromReach = m.from !== null && endDrag?.end !== "from" ? barReach(fromBar) : 0;
  const toReach = m.to !== null && endDrag?.end !== "to" ? barReach(toBar) : 0;
  // A message to itself loops out to the right and back to where it left.
  const selfX = sx + fromReach;
  const selfOut = sx + BAR_W / 2 + SELF_LOOP_W - 14 - selfX;
  // Where the head's point is: where the message arrives (a chevron a pixel off
  // a bar, so its round join stays clear of the border), or the near edge of a
  // lost message's dot.
  const lostEnd = m.to === null && endDrag?.end !== "to";
  const tipX = isSelf
    ? selfX + (open && fromBar ? 1 : 0)
    : x2 - (lostEnd ? LOST_DOT_R : toReach + (open && toReach ? 1 : 0)) * dir;
  const tipY = isSelf ? y + 10 : y;
  // A filled head takes over from the line short of its point: run to the
  // point, the line is wider than the point and shows past it.
  const stop = open ? 0 : endGlyphInset("arrow");
  const path = isSelf
    ? `M ${selfX} ${y - 10} h ${selfOut} v 20 h ${-(selfOut - stop)}`
    : `M ${x1 + fromReach * dir} ${y} H ${open ? (lostEnd ? x2 : tipX) : tipX - stop * dir}`;

  const labelX = isSelf ? sx + BAR_W / 2 + 12 : (x1 + x2) / 2;
  const renaming = renamingId === id && !readOnly;
  const stripW = Math.max(Math.abs(x2 - x1), SELF_LOOP_W + 40);

  return (
    <>
      <g className="nokey">
        <BaseEdge
          id={id}
          path={path}
          className={`as-seq-msg__line${selected ? " as-edge__stroke--selected" : ""}`}
          style={{ strokeDasharray: dashArray }}
          interactionWidth={14}
        />
      </g>
      {open ? (
        <path
          className="as-seq-msg__arrow-open"
          d={`M ${tipX - 9 * dir} ${tipY - 4.5} L ${tipX} ${tipY} L ${tipX - 9 * dir} ${tipY + 4.5}`}
          style={{ pointerEvents: "none" }}
        />
      ) : (
        <polygon
          className="as-seq-msg__arrow"
          // Drawn back from its point, like the chevron: the point is where the message arrives.
          points="-9,-4.5 0,0 -9,4.5"
          transform={`translate(${tipX} ${tipY})${dir === -1 ? " rotate(180)" : ""}`}
          style={{ pointerEvents: "none" }}
        />
      )}
      {m.from === null && endDrag?.end !== "from" ? (
        <circle className="as-seq-msg__dot" cx={x1} cy={y} r={LOST_DOT_R} />
      ) : null}
      {lostEnd ? <circle className="as-seq-msg__dot" cx={x2} cy={y} r={LOST_DOT_R} /> : null}

      <EdgeLabelRenderer>
        <div
          className={`as-seq-msg__label nokey${selected ? " as-seq-msg__label--selected" : ""}${readOnly ? "" : " nodrag"}${data.future ? " as-future" : ""}`}
          style={{
            transform: isSelf
              ? `translate(0, -100%) translate(${labelX}px, ${y - 12}px)`
              : `translate(-50%, -100%) translate(${labelX}px, ${y - 4}px)`,
            cursor: readOnly ? "default" : "ns-resize",
            width: isSelf ? undefined : Math.max(60, stripW - 40),
          }}
          data-message-id={id}
          onPointerDown={renaming ? undefined : startDrag}
          onClick={(event) => {
            if (!readOnly && (event.shiftKey || event.metaKey || event.ctrlKey)) event.stopPropagation();
          }}
          onDoubleClick={readOnly ? undefined : () => setRenamingId(id)}
          onContextMenu={(event) => openContextMenu(event, "message", id)}
          title={
            readOnly
              ? undefined
              : "Click to select · drag up or down to reorder in time · double-click to rename · right-click for more"
          }
        >
          {renaming ? (
            <InlineEdit
              className="as-seq-msg__text"
              label="Rename message"
              value={m.label}
              onCommit={(text) => renameTo(id, text)}
              onCancel={() => setRenamingId(null)}
            />
          ) : (
            <span className="as-seq-msg__text">{labelText || "​"}</span>
          )}
          {m.tech ? <span className="as-seq-msg__tech">[{m.tech}]</span> : null}
          {m.date ? (
            <span className="as-date as-date--inline" title={formatDiagramDate(m.date, { year: "always" })}>
              {formatDiagramDate(m.date)}
            </span>
          ) : null}
        </div>
        {/* The ends, to re-point: only on the message picked, so they never
            stand in the way of a press meant for something else. */}
        {selected && !readOnly && !renaming
          ? (
              [
                ["from", isSelf ? selfX : x1 + fromReach * dir, isSelf ? y - 10 : y],
                ["to", tipX, tipY],
              ] as const
            ).map(([end, gx, gy]) => (
              <div
                key={end}
                className={`as-seq-msg__grip nodrag nopan nokey${endDrag?.end === end ? " as-seq-msg__grip--dragging" : ""}`}
                style={{ transform: `translate(-50%, -50%) translate(${gx}px, ${gy}px)` }}
                onPointerDown={startEndDrag(end)}
                title={
                  end === "from"
                    ? "Drag to another lifeline to send this message from there"
                    : "Drag to another lifeline to send this message there"
                }
                aria-label={end === "from" ? "Start of the message" : "End of the message"}
                data-end={end}
              />
            ))
          : null}
      </EdgeLabelRenderer>
    </>
  );
});

export const SEQUENCE_EDGE_TYPES = { message: MessageEdge };
