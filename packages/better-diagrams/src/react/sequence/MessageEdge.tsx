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
 * A reference to another sequence is a row like the others, so it is an edge
 * too: a box over the lifelines it is about instead of an arrow, moved, picked,
 * renamed and re-pointed the same way.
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
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { useSequence } from "./context";
import { InlineEdit } from "./InlineEdit";
import { isMac } from "../keys";
import type { SeqRFEdge } from "../../contract/sequence";
import { FILE_LINK_PREFIX } from "../../contract/schema";
import { formatDiagramDate } from "../../contract/timeline";
import { BAR_W, CROSS_R, HEADER_W, LOST_DOT_R, REF_LINE, REF_TAB_H, REF_TAB_W, SELF_LOOP_W, barCoversRow, barReach } from "../../contract/sequence-layout";
import { MESSAGE_LINE } from "../../contract/sequence-rows";
import { endGlyphInset } from "../../contract/geometry";

export type MessageEdgeType = Edge<SeqRFEdge["data"], "message">;

/** How far a lost/found stub extends from its one known lifeline. */
const STUB = 90;

/** Movement that separates a drag from a click. Matches the other gestures. */
const DRAG_THRESHOLD = 4;

/**
 * Whether an activation bar is on `participant`'s lifeline at row `y`, as the
 * canvas has it now: a bar being dragged or stretched counts where it is, so
 * the arrows that meet it follow the gesture.
 */
const onBarAt = ({ nodes }: NodesStore, participant: string, y: number): boolean => {
  // A bar's place is told from its participant's box, which may stand part way down.
  const top = nodes.find((node) => node.id === participant)?.position.y ?? 0;
  return nodes.some(
    (node) =>
      node.type === "activation" &&
      node.parentId === participant &&
      barCoversRow(node.position.y + top, node.height ?? node.measured?.height ?? 0, y),
  );
};

/** The ↗ of a reference: the other diagram through the host, or a page. */
function RefLink({ url, open }: { url: string; open?: (ref: string) => void }) {
  const stop = (event: { stopPropagation(): void }) => event.stopPropagation();
  if (url.startsWith(FILE_LINK_PREFIX)) {
    const name = url.slice(FILE_LINK_PREFIX.length);
    if (!open) return null;
    return (
      <button type="button" className="as-seq-ref__link nodrag nopan" title={`Open ${name}`} aria-label={`Open ${name}`} onPointerDown={stop} onDoubleClick={stop} onClick={(event) => { event.stopPropagation(); open(name); }}>
        ↗
      </button>
    );
  }
  return (
    <a className="as-seq-ref__link nodrag nopan" href={url} target="_blank" rel="noopener noreferrer" title={url} aria-label={`Open ${url}`} onPointerDown={stop} onDoubleClick={stop} onClick={stop}>
      ↗
    </a>
  );
}

export const MessageEdge = memo(function MessageEdge({
  id,
  source,
  target,
  selected,
  data,
}: EdgeProps<MessageEdgeType>) {
  const { readOnly, commitMessageOrder, renamingId, setRenamingId, renameTo, moveMessageEnd, navigateFile, openContextMenu } =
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
  const number = data.number === undefined ? "" : `${data.number}. `;
  const labelText = `${number}${m.label}`.trim();

  // While an end is dragged the arrow is drawn straight to the pointer, as a
  // message between two columns, whatever it was before.
  const isSelf = m.from !== null && m.from === m.to && !endDrag;
  // Lost/found stubs: one real endpoint, the other floats in the environment.
  const making = data.stop === HEADER_W / 2;
  let x1 = m.from !== null ? sx : tx - STUB - (making ? HEADER_W / 2 : 0);
  let x2 = m.to !== null ? (isSelf ? sx : tx) : sx + STUB;
  if (endDrag?.end === "from") x1 = endDrag.x;
  if (endDrag?.end === "to") x2 = endDrag.x;

  const dir = isSelf ? -1 : x2 > x1 ? 1 : -1;
  // A message meets a participant at the edge of a bar that is on its lifeline
  // at this row, else on the lifeline. A lost or found end has no participant.
  const fromReach = m.from !== null && endDrag?.end !== "from" ? barReach(fromBar) : 0;
  // One that makes its receiver ends at its box, and one that ends it at the cross.
  const stopAt = endDrag?.end === "to" ? undefined : data.stop;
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
    : x2 - (lostEnd ? LOST_DOT_R : (stopAt ?? toReach + (open && toReach ? 1 : 0))) * dir;
  const tipY = isSelf ? y + 10 : y;
  // A filled head takes over from the line short of its point: run to the
  // point, the line is wider than the point and shows past it.
  const stop = open ? 0 : endGlyphInset("arrow");
  const path = isSelf
    ? `M ${selfX} ${y - 10} h ${selfOut} v 20 h ${-(selfOut - stop)}`
    : `M ${x1 + fromReach * dir} ${y} H ${open ? (lostEnd ? x2 : tipX) : tipX - stop * dir}`;

  // Words stand over the line there is: up to the box it makes.
  const labelX = isSelf ? sx + BAR_W / 2 + 12 : (x1 + (making ? tipX : x2)) / 2;
  const renaming = renamingId === id && !readOnly;
  const stripW = Math.max(Math.abs(x2 - x1), SELF_LOOP_W + 40);

  /** What a press on the words, or on a reference's box, does. */
  const handle = {
    "data-message-id": id,
    onPointerDown: renaming ? undefined : startDrag,
    onClick: (event: ReactMouseEvent) => {
      if (!readOnly && (event.shiftKey || event.metaKey || event.ctrlKey)) event.stopPropagation();
    },
    onDoubleClick: readOnly ? undefined : () => setRenamingId(id),
    onContextMenu: (event: ReactMouseEvent) => openContextMenu(event, "message", id),
  };
  const grips = (ends: ReadonlyArray<readonly ["from" | "to", number, number]>) =>
    selected && !readOnly && !renaming
      ? ends.map(([end, gx, gy]) => (
          <div
            key={end}
            className={`as-seq-msg__grip nodrag nopan nokey${endDrag?.end === end ? " as-seq-msg__grip--dragging" : ""}`}
            style={{ transform: `translate(-50%, -50%) translate(${gx}px, ${gy}px)` }}
            onPointerDown={startEndDrag(end)}
            title={
              m.style === "ref"
                ? "Drag to the lifeline it should reach"
                : end === "from"
                  ? "Drag to another lifeline to send this message from there"
                  : "Drag to another lifeline to send this message there"
            }
            aria-label={end === "from" ? "Start of the message" : "End of the message"}
            data-end={end}
          />
        ))
      : null;
  const date = m.date ? (
    <span className="as-date as-date--inline" title={formatDiagramDate(m.date, { year: "always" })}>
      {formatDiagramDate(m.date)}
    </span>
  ) : null;

  if (m.style === "ref") {
    const [left, right] = [Math.min(x1, x2) - HEADER_W / 2, Math.max(x1, x2) + HEADER_W / 2];
    const h = data.box?.h ?? REF_TAB_H + REF_LINE + 8;
    const top = y - h / 2;
    return (
      <>
        <g className="nokey">
          <rect className={`as-seq-ref__box${selected ? " as-seq-ref__box--selected" : ""}`} x={left} y={top} width={right - left} height={h} rx={4} />
          <path className="as-seq-ref__tab" d={`M ${left} ${top} h ${REF_TAB_W} v ${REF_TAB_H - 7} l -7 7 h ${-(REF_TAB_W - 7)} Z`} />
        </g>
        <EdgeLabelRenderer>
          <div
            className={`as-seq-ref nokey${selected ? " as-seq-ref--selected" : ""}${readOnly ? "" : " nodrag"}${data.future ? " as-future" : ""}`}
            style={{ transform: `translate(${left}px, ${top}px)`, width: right - left, height: h, cursor: readOnly ? "default" : "ns-resize" }}
            title={readOnly ? undefined : "What happens here is told in another diagram · drag up or down to move · double-click to rename · right-click for more"}
            {...handle}
          >
            <span className="as-seq-ref__kind">ref</span>
            {renaming ? (
              <InlineEdit className="as-seq-ref__name" label="Rename reference" value={m.label} onCommit={(text) => renameTo(id, text)} onCancel={() => setRenamingId(null)} />
            ) : (
              <span className="as-seq-ref__name">
                {(data.lines?.length ? data.lines : [""]).map((line, i) => (
                  <span key={i} className="as-seq-ref__line">
                    {line || "​"}
                  </span>
                ))}
              </span>
            )}
            <span className="as-seq-ref__corner">
              {date}
              {m.url && !renaming ? <RefLink url={m.url} open={navigateFile} /> : null}
            </span>
          </div>
          {grips([
            ["from", x1 <= x2 ? left : right, y],
            ["to", x1 <= x2 ? right : left, y],
          ])}
        </EdgeLabelRenderer>
      </>
    );
  }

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
      {data.crosses?.map(({ participant, dy }) => {
        const cx = participant === source ? sx : tx;
        const cy = y + dy;
        return (
          <path
            key={participant}
            className="as-seq-msg__cross"
            d={`M ${cx - CROSS_R} ${cy - CROSS_R} L ${cx + CROSS_R} ${cy + CROSS_R} M ${cx + CROSS_R} ${cy - CROSS_R} L ${cx - CROSS_R} ${cy + CROSS_R}`}
            data-ends={participant}
          />
        );
      })}

      <EdgeLabelRenderer>
        <div
          className={`as-seq-msg__label nokey${selected ? " as-seq-msg__label--selected" : ""}${readOnly ? "" : " nodrag"}${data.future ? " as-future" : ""}`}
          style={{
            transform: isSelf
              ? `translate(0, -100%) translate(${labelX}px, ${y - 12}px)`
              : `translate(-50%, -100%) translate(${labelX}px, ${y - 4}px)`,
            cursor: readOnly ? "default" : "ns-resize",
            width: isSelf ? undefined : making ? Math.max(60, Math.abs(tipX - x1) - 4) : Math.max(60, stripW - 40),
          }}
          {...handle}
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
            <span className={`as-seq-msg__text${making ? " as-seq-msg__text--lines" : ""}`} style={making ? { lineHeight: `${MESSAGE_LINE}px` } : undefined}>
              {making && data.lines ? data.lines.join("\n") : labelText || "​"}
            </span>
          )}
          {making ? null : (
            <>
              {m.tech ? <span className="as-seq-msg__tech">[{m.tech}]</span> : null}
              {date}
            </>
          )}
        </div>
        {/* Beside the box it makes there is no room on the line's own row: under it. */}
        {making && (m.tech || date) ? (
          <div className={`as-seq-msg__under${data.future ? " as-future" : ""}`} style={{ transform: `translate(-50%, 0) translate(${labelX}px, ${y + 4}px)` }}>
            {m.tech ? <span className="as-seq-msg__tech">[{m.tech}]</span> : null}
            {date}
          </div>
        ) : null}
        {/* The ends, to re-point: only on the message picked, so they never
            stand in the way of a press meant for something else. */}
        {grips([
          ["from", isSelf ? selfX : x1 + fromReach * dir, isSelf ? y - 10 : y],
          ["to", tipX, tipY],
        ])}
      </EdgeLabelRenderer>
    </>
  );
});

export const SEQUENCE_EDGE_TYPES = { message: MessageEdge };
