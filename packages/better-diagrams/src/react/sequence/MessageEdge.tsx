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
 * becomes a drag selects the message — it is a portal child, outside the
 * edge's own `<g>`, so React Flow's own selection can never reach it.
 */
import { memo, useCallback } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  useInternalNode,
  useReactFlow,
  useStore,
  type Edge,
  type EdgeProps,
  type ReactFlowState,
} from "@xyflow/react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useSequence } from "./context";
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
const onBarAt = (state: ReactFlowState, participant: string, y: number): boolean =>
  state.nodes.some(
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
  const { readOnly, autonumber, commitMessageOrder } = useSequence();
  const { setEdges, setNodes, screenToFlowPosition } = useReactFlow();
  const s = useInternalNode(source);
  const t = useInternalNode(target);
  const rowY = data?.y ?? 0;
  const fromBar = useStore((state) => onBarAt(state, source, rowY));
  const toBar = useStore((state) => onBarAt(state, target, rowY));

  const startDrag = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (readOnly || event.button !== 0) return;
      event.stopPropagation();
      const strip = event.currentTarget;
      const origin = { x: event.clientX, y: event.clientY };
      const additive = event.shiftKey || event.metaKey || event.ctrlKey;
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
              ? { ...edge, selected: true }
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

  if (!s || !t || !data) return null;
  const m = data.message;
  const y = data.y;
  const sx = s.internals.positionAbsolute.x + HEADER_W / 2;
  const tx = t.internals.positionAbsolute.x + HEADER_W / 2;

  const open = m.style !== "sync";
  const dashArray = m.style === "sync" ? undefined : m.style === "async" ? "7 5" : "4 4";
  const number = autonumber ? `${data.index + 1}. ` : "";
  const labelText = `${number}${m.label}`.trim();

  const isSelf = m.from !== null && m.from === m.to;
  // Lost/found stubs: one real endpoint, the other floats in the environment.
  const x1 = m.from !== null ? sx : tx - STUB;
  const x2 = m.to !== null ? (isSelf ? sx : tx) : sx + STUB;

  const dir = isSelf ? -1 : x2 > x1 ? 1 : -1;
  // A message meets a participant at the edge of a bar that is on its lifeline
  // at this row, else on the lifeline. A lost or found end has no participant.
  const fromReach = m.from !== null ? barReach(fromBar) : 0;
  const toReach = m.to !== null ? barReach(toBar) : 0;
  // A message to itself loops out to the right and back to where it left.
  const selfX = sx + fromReach;
  const selfOut = sx + BAR_W / 2 + SELF_LOOP_W - 14 - selfX;
  // Where the head's point is: where the message arrives (a chevron a pixel off
  // a bar, so its round join stays clear of the border), or the near edge of a
  // lost message's dot.
  const tipX = isSelf
    ? selfX + (open && fromBar ? 1 : 0)
    : x2 - (m.to === null ? LOST_DOT_R : toReach + (open && toReach ? 1 : 0)) * dir;
  const tipY = isSelf ? y + 10 : y;
  // A filled head takes over from the line short of its point: run to the
  // point, the line is wider than the point and shows past it.
  const stop = open ? 0 : endGlyphInset("arrow");
  const path = isSelf
    ? `M ${selfX} ${y - 10} h ${selfOut} v 20 h ${-(selfOut - stop)}`
    : `M ${x1 + fromReach * dir} ${y} H ${open ? (m.to === null ? x2 : tipX) : tipX - stop * dir}`;

  const labelX = isSelf ? sx + BAR_W / 2 + 12 : (x1 + x2) / 2;
  const stripW = Math.max(Math.abs(x2 - x1), SELF_LOOP_W + 40);

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        className={`as-seq-msg__line${selected ? " as-edge__stroke--selected" : ""}`}
        style={{ strokeDasharray: dashArray }}
        interactionWidth={14}
      />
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
      {m.from === null ? <circle className="as-seq-msg__dot" cx={x1} cy={y} r={LOST_DOT_R} /> : null}
      {m.to === null ? <circle className="as-seq-msg__dot" cx={x2} cy={y} r={LOST_DOT_R} /> : null}

      <EdgeLabelRenderer>
        <div
          className={`as-seq-msg__label${selected ? " as-seq-msg__label--selected" : ""}${readOnly ? "" : " nodrag"}${data.future ? " as-future" : ""}`}
          style={{
            transform: isSelf
              ? `translate(0, -100%) translate(${labelX}px, ${y - 12}px)`
              : `translate(-50%, -100%) translate(${labelX}px, ${y - 4}px)`,
            cursor: readOnly ? "default" : "ns-resize",
            width: isSelf ? undefined : Math.max(60, stripW - 40),
          }}
          onPointerDown={startDrag}
          title={readOnly ? undefined : "Click to select · drag up or down to reorder in time"}
        >
          <span className="as-seq-msg__text">{labelText || "​"}</span>
          {m.tech ? <span className="as-seq-msg__tech">[{m.tech}]</span> : null}
          {m.date ? (
            <span className="as-date as-date--inline" title={formatDiagramDate(m.date, { year: "always" })}>
              {formatDiagramDate(m.date)}
            </span>
          ) : null}
        </div>
      </EdgeLabelRenderer>
    </>
  );
});

export const SEQUENCE_EDGE_TYPES = { message: MessageEdge };
