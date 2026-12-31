/**
 * SequenceNodes.tsx — the sequence renderers: participant headers (with the
 * lifeline and the press-drag bar-creation strip), activation bars, fragment
 * frames, and notes.
 *
 * The lifeline lives INSIDE the participant node as an absolutely-positioned
 * overflow child, so it moves with its column for free — and because
 * absolutely-positioned children don't contribute to offsetHeight, React Flow
 * measures just the header.
 *
 * `nokey` on what can be pressed (here and on a message) keeps ⇧+click for
 * adding to the selection: without it React Flow takes any press with ⇧ held
 * as the start of a rubber band, and the press never arrives.
 */
import { memo, useCallback, useState } from "react";
import {
  NodeResizeControl,
  NodeResizer,
  ResizeControlVariant,
  useInternalNode,
  useReactFlow,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { useSequence } from "./context";
import { InlineEdit } from "./InlineEdit";
import { ConnectHandles } from "../nodes";
import { DateChip } from "../chrome";
import { isOverdue } from "../../contract/timeline";
import { teamColor } from "../shapes";
import { SEQ_KIND_ACCENT } from "../sequence-draw";
import type {
  SeqActivation,
  SeqFragment,
  SeqMessage,
  SeqNote,
  SeqParticipant,
} from "../../contract/sequence";
import { ACT_ID_PREFIX } from "../../contract/sequence";
import {
  BAR_W,
  HEADER_H,
  HEADER_W,
  MIN_BAR_H,
  messageRowAt,
} from "../../contract/sequence-layout";

let barCounter = 0;

/**
 * How far the pointer must travel before a press becomes a drag — the same
 * 4px the architecture editor's edge-bend gesture uses. Below it the press is
 * a CLICK, and a click must never leave a document edit (and an undo entry)
 * behind.
 */
const DRAG_THRESHOLD = 4;

/**
 * How far a press on a lifeline travels before it says which way it is going:
 * down the lifeline is a bar, across it is a message. A little further than a
 * click's wobble, so the first pixel's jitter does not decide.
 */
const AXIS_DECIDED = 6;

/**
 * Eat the click a drag ends in. Let through, it lands on the node the press
 * started on and picks it — the participant whose lifeline a message was
 * drawn from, in place of the message just made.
 */
function swallowNextClick(): void {
  const swallow = (event: MouseEvent) => {
    event.stopPropagation();
    event.preventDefault();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  // A drag let go off the element gets no click at all; the next real one is not this one.
  setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
}

/** What a press on a lifeline (or a bar on it) turns into, told as it goes. */
interface LifelinePress {
  /** It went across: the pointer, in flow x. */
  across: (x: number) => void;
  /** Let go after going across, at flow x — or `null`, cancelled. */
  acrossEnd: (x: number | null) => void;
  /** It went along the lifeline: the pointer, in flow y. */
  along: (y: number) => void;
  alongEnd: () => void;
  /** It never went anywhere: a click, with ⇧/⌘/Ctrl or not. */
  click: (additive: boolean) => void;
}

/**
 * Follow a press on a lifeline or a bar. Below {@link DRAG_THRESHOLD} it is
 * a click; past it, the way it went decides — across is a message being
 * drawn, along the lifeline is the bar's own gesture — once it has gone far
 * enough to tell ({@link AXIS_DECIDED}).
 */
function followLifelinePress(
  event: ReactPointerEvent<HTMLElement>,
  toFlow: (point: { x: number; y: number }) => { x: number; y: number },
  press: LifelinePress,
): void {
  event.stopPropagation();
  const el = event.currentTarget;
  const origin = { x: event.clientX, y: event.clientY };
  const additive = event.shiftKey || event.metaKey || event.ctrlKey;
  let gesture: "across" | "along" | null = null;

  el.setPointerCapture(event.pointerId);
  const move = (e: PointerEvent) => {
    const at = toFlow({ x: e.clientX, y: e.clientY });
    if (gesture === "across") return press.across(at.x);
    if (gesture === "along") return press.along(at.y);
    const dx = e.clientX - origin.x;
    const dy = e.clientY - origin.y;
    const travelled = Math.hypot(dx, dy);
    if (travelled < DRAG_THRESHOLD) return;
    // Past a click's wobble but not yet clearly one way: wait.
    if (travelled < AXIS_DECIDED && Math.abs(Math.abs(dx) - Math.abs(dy)) < 2) return;
    gesture = Math.abs(dx) > Math.abs(dy) ? "across" : "along";
    if (gesture === "across") press.across(at.x);
    else press.along(at.y);
  };
  const up = (e: PointerEvent) => {
    if (el.hasPointerCapture?.(event.pointerId)) el.releasePointerCapture(event.pointerId);
    el.removeEventListener("pointermove", move as EventListener);
    el.removeEventListener("pointerup", up as EventListener);
    el.removeEventListener("pointercancel", up as EventListener);
    if (gesture) swallowNextClick();
    if (gesture === "across") {
      // A cancelled pointer drew nothing.
      press.acrossEnd(e.type === "pointerup" ? toFlow({ x: e.clientX, y: e.clientY }).x : null);
    } else if (gesture === "along") {
      press.alongEnd();
    } else {
      press.click(additive);
    }
  };
  el.addEventListener("pointermove", move as EventListener);
  el.addEventListener("pointerup", up as EventListener);
  el.addEventListener("pointercancel", up as EventListener);
}

/** The message being drawn: a dashed line from `x1` (node-relative) to the pointer, in an overflowing SVG. */
function DraftMessage({ x1, y, x2 }: { x1: number; y: number; x2: number }) {
  return (
    <svg className="as-seq-draft" aria-hidden="true" width={1} height={1}>
      <line x1={x1} y1={y} x2={x2} y2={y} />
      <circle cx={x2} cy={y} r={4} />
    </svg>
  );
}

// ─── Participant ─────────────────────────────────────────────────────────────

export type ParticipantNodeType = Node<
  { participant: SeqParticipant; order: number; lifeEnd: number },
  "participant"
>;

export const ParticipantNode = memo(function ParticipantNode({
  id,
  data,
  selected,
  positionAbsoluteX,
  positionAbsoluteY,
}: NodeProps<ParticipantNodeType>) {
  const { readOnly, commitSpanGeometry, renamingId, setRenamingId, renameTo, drawMessage } = useSequence();
  const { setEdges, setNodes, screenToFlowPosition } = useReactFlow();
  /** A message being drawn across from this lifeline: its row and where the pointer is, in flow space. */
  const [draft, setDraft] = useState<{ y: number; x: number } | null>(null);
  const p = data.participant;
  // Resolved through a per-kind variable so a light theme can darken it; the
  // table hex rides along as the fallback.
  const accent = `var(--as-seq-${p.kind}, ${SEQ_KIND_ACCENT[p.kind] ?? "#64748b"})`;

  /**
   * Press-DRAG on the lifeline: DOWN it creates an activation bar over the
   * rows the gesture covers (the polygon editor's press-drag recipe); ACROSS
   * it draws a message from this participant, put in at the moment pressed
   * and sent to the lifeline it is let go on. Which one is decided once the
   * press has travelled {@link AXIS_DECIDED} px, by the way it went.
   *
   * The bar is born on the first movement past {@link DRAG_THRESHOLD}, never
   * on the press itself: a plain click on a lifeline used to commit a one-row
   * bar plus an undo entry that nobody asked for. Below the threshold the
   * press is a click, and a click on a column selects that column — the strip
   * covers the whole lifeline, so swallowing it left a participant
   * unselectable everywhere below its header.
   */
  const startBar = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (readOnly || event.button !== 0) return;
      const startY = screenToFlowPosition({ x: event.clientX, y: event.clientY }).y;
      const barId = `${ACT_ID_PREFIX}bar_${Date.now().toString(36)}${(barCounter++).toString(36)}`;
      let born = false;
      followLifelinePress(event, screenToFlowPosition, {
        across: (x) => setDraft({ y: startY, x }),
        acrossEnd: (x) => {
          setDraft(null);
          if (x !== null) drawMessage(id, startY, x);
        },
        along: (y) => {
          if (!born) {
            born = true;
            // The document object is a stub until the gesture ends —
            // commitSpanGeometry rewrites the anchors before anything persists.
            setNodes((nodes) => [
              ...nodes,
              {
                id: barId,
                type: "activation" as const,
                position: { x: (HEADER_W - BAR_W) / 2, y: startY - positionAbsoluteY },
                width: BAR_W,
                height: MIN_BAR_H,
                style: { width: BAR_W, height: MIN_BAR_H },
                parentId: id,
                zIndex: 600,
                data: {
                  activation: { id: barId.slice(ACT_ID_PREFIX.length), participant: id, from: "" },
                },
              },
            ]);
          }
          const top = Math.min(startY, y) - positionAbsoluteY;
          const height = Math.max(MIN_BAR_H, Math.abs(y - startY));
          setNodes((nodes) =>
            nodes.map((n) =>
              n.id === barId
                ? { ...n, position: { ...n.position, y: top }, height, style: { ...n.style, width: BAR_W, height } }
                : n,
            ),
          );
        },
        alongEnd: () => commitSpanGeometry(barId),
        // A click: select this column, exactly as clicking its header does.
        // With ⇧/⌘/Ctrl it is left to React Flow, whose click on the column
        // follows: adding it here too would have that take it out again.
        click: (additive) => {
          if (additive) return;
          setNodes((nodes) =>
            nodes.map((n) => (n.id === id ? { ...n, selected: true } : n.selected ? { ...n, selected: false } : n)),
          );
          setEdges((edges) => edges.map((e) => (e.selected ? { ...e, selected: false } : e)));
        },
      });
    },
    [readOnly, id, positionAbsoluteY, setNodes, setEdges, screenToFlowPosition, commitSpanGeometry, drawMessage],
  );

  const renaming = renamingId === id && !readOnly;

  return (
    <>
      <ConnectHandles hidden={readOnly} />
      <div
        className={`as-seq-head nokey${selected ? " as-seq-head--selected" : ""}${p.status ? ` as-node--status-${p.status}` : ""}`}
        style={{ "--as-seq-accent": accent } as CSSProperties}
        onDoubleClick={readOnly ? undefined : () => setRenamingId(id)}
      >
        <div className="as-seq-head__body">
          <div className="as-seq-head__kind">
            {p.kind}
            {p.status ? <span className="as-node__status"> · {p.status}</span> : null}
            <DateChip date={p.date} inline prefix="Joins" overdue={isOverdue(p.date, p.status)} />
          </div>
          {renaming ? (
            <InlineEdit
              className="as-seq-head__label"
              label="Rename participant"
              value={p.label}
              onCommit={(text) => renameTo(id, text)}
              onCancel={() => setRenamingId(null)}
            />
          ) : (
            <div
              className="as-seq-head__label"
              title={
                readOnly
                  ? p.description
                    ? `${p.label} — ${p.description}`
                    : p.label
                  : `${p.description ? `${p.label} — ${p.description}` : p.label} · double-click to rename`
              }
            >
              {p.label}
            </div>
          )}
        </div>
        {p.team ? (
          <span
            className="as-node__team"
            style={{ "--as-team-color": teamColor(p.team) } as CSSProperties}
            title={`Owned by ${p.team}`}
          >
            {p.team}
          </span>
        ) : null}
      </div>

      {/* The lifeline: a dashed spine plus a narrow interactive strip. */}
      <div
        className="as-seq-lifeline"
        style={{ top: HEADER_H, height: Math.max(0, data.lifeEnd - positionAbsoluteY - HEADER_H) }}
      >
        <div className="as-seq-lifeline__line" aria-hidden="true" />
        {!readOnly ? (
          <div
            className="as-seq-lifeline__hit nodrag nokey"
            onPointerDown={startBar}
            title="Drag across to another lifeline for a message · down the lifeline for an activation bar"
          />
        ) : null}
      </div>

      {/* The message being drawn: from this lifeline at the pressed row to the
          pointer. Node-relative. */}
      {draft ? <DraftMessage x1={HEADER_W / 2} y={draft.y - positionAbsoluteY} x2={draft.x - positionAbsoluteX} /> : null}
    </>
  );
});

// ─── Activation bar ──────────────────────────────────────────────────────────

export type ActivationNodeType = Node<{ activation: SeqActivation }, "activation">;

export const ActivationBarNode = memo(function ActivationBarNode({
  id,
  data,
  selected,
  positionAbsoluteX,
  positionAbsoluteY,
}: NodeProps<ActivationNodeType>) {
  const { readOnly, commitSpanGeometry, drawMessage } = useSequence();
  const { setNodes, screenToFlowPosition, getNode } = useReactFlow();
  const [draft, setDraft] = useState<{ y: number; x: number } | null>(null);
  // The bar tints like its participant, matching the image exporter.
  const participant = data.activation.participant;
  const parent = useInternalNode(participant);
  const kind = (parent?.data as { participant?: SeqParticipant } | undefined)?.participant?.kind;
  const accent = `var(--as-seq-${kind ?? "service"}, ${SEQ_KIND_ACCENT[kind ?? "service"] ?? SEQ_KIND_ACCENT.service})`;

  /**
   * A bar stands over its lifeline, so it takes the lifeline's gesture: drawn
   * ACROSS it is a message from this participant (the usual place a message
   * leaves from); dragged ALONG it, the bar moves to other rows. Done here
   * rather than as React Flow's drag, which moved the bar either way.
   */
  const pressBar = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (readOnly || event.button !== 0) return;
      const pressY = screenToFlowPosition({ x: event.clientX, y: event.clientY }).y;
      const startTop = getNode(id)?.position.y ?? 0;
      followLifelinePress(event, screenToFlowPosition, {
        across: (x) => setDraft({ y: pressY, x }),
        acrossEnd: (x) => {
          setDraft(null);
          if (x !== null) drawMessage(participant, pressY, x);
        },
        along: (y) => {
          // Only up and down its own lifeline, and never above the headers.
          const top = Math.max(HEADER_H, startTop + (y - pressY));
          setNodes((nodes) =>
            nodes.map((n) => (n.id === id ? { ...n, position: { x: (HEADER_W - BAR_W) / 2, y: top } } : n)),
          );
        },
        alongEnd: () => commitSpanGeometry(id),
        // React Flow picks the bar on the click itself.
        click: () => {},
      });
    },
    [readOnly, id, participant, screenToFlowPosition, getNode, setNodes, drawMessage, commitSpanGeometry],
  );

  return (
    <>
      <NodeResizer
        isVisible={!!selected && !readOnly}
        minWidth={BAR_W}
        maxWidth={BAR_W}
        minHeight={MIN_BAR_H}
        onResizeEnd={() => commitSpanGeometry(id)}
      />
      <div
        className={`as-seq-bar nokey${selected ? " as-seq-bar--selected" : ""}${readOnly ? "" : " nodrag"}`}
        style={{ "--as-seq-accent": accent } as CSSProperties}
        onPointerDown={readOnly ? undefined : pressBar}
        title={readOnly ? "Activation" : "Activation · drag up or down to move · drag across for a message"}
      />
      {draft ? (
        <DraftMessage
          x1={BAR_W / 2}
          y={draft.y - positionAbsoluteY}
          x2={draft.x - positionAbsoluteX}
        />
      ) : null}
    </>
  );
});

// ─── Fragment frame ──────────────────────────────────────────────────────────

export type FragmentNodeType = Node<
  {
    fragment: SeqFragment;
    elseOffsets: Array<{ label: string; at: string; dy: number }>;
    /** The boxes of participants made inside it, from its corner. */
    inside?: Array<{ x: number; y: number; w: number; h: number }>;
  },
  "fragment"
>;

/** Everything but these boxes, as a clip. */
const around = (boxes: ReadonlyArray<{ x: number; y: number; w: number; h: number }>): string =>
  `path(evenodd, "M -1 -1 H 100000 V 100000 H -1 Z ${boxes.map(({ x, y, w, h }) => `M ${x} ${y} h ${w} v ${h} h ${-w} Z`).join(" ")}")`;

export const FragmentNode = memo(function FragmentNode({
  id,
  data,
  selected,
  positionAbsoluteY,
}: NodeProps<FragmentNodeType>) {
  const { readOnly, commitSpanGeometry, requestCommit, renamingId, setRenamingId, renameTo } = useSequence();
  const { getEdges, setNodes, screenToFlowPosition } = useReactFlow();
  const frag = data.fragment;
  const renaming = renamingId === id && !readOnly;

  /** Drag a branch divider to another message row inside the span. */
  const startDividerDrag = useCallback(
    (branchAt: string) => (event: ReactPointerEvent<HTMLDivElement>) => {
      if (readOnly) return;
      event.stopPropagation();
      const el = event.currentTarget;
      el.setPointerCapture(event.pointerId);
      const move = (e: PointerEvent) => {
        const y = screenToFlowPosition({ x: e.clientX, y: e.clientY }).y;
        el.style.top = `${y - positionAbsoluteY}px`;
      };
      const up = (e: PointerEvent) => {
        el.releasePointerCapture(event.pointerId);
        el.removeEventListener("pointermove", move as EventListener);
        el.removeEventListener("pointerup", up as EventListener);
        el.style.top = "";
        const y = screenToFlowPosition({ x: e.clientX, y: e.clientY }).y;
        const rows = [...getEdges()].sort(
          (a, b) => ((a.data?.y as number) ?? 0) - ((b.data?.y as number) ?? 0),
        );
        const rowId = (i: number) => (rows[i]?.data as { message: SeqMessage })?.message.id;
        const index = new Map(rows.map((_r, i) => [rowId(i), i]));
        const fromIdx = index.get(frag.from) ?? 0;
        const toIdx = index.get(frag.to) ?? fromIdx;
        // A divider lives strictly inside (from .. to].
        const wanted = Math.max(fromIdx + 1, Math.min(toIdx, messageRowAt(y + 20, rows.map((r) => (r.data?.y as number) ?? 0))));
        // Two dividers on the same row is not a diagram — validation drops the
        // duplicate, so dropping one branch onto another used to DELETE that
        // branch. Land on the nearest row nobody else is holding instead.
        const taken = new Set(
          (frag.elses ?? []).flatMap((b) => (b.at === branchAt ? [] : [index.get(b.at)])),
        );
        let target = -1;
        for (let d = 0; d <= toIdx - fromIdx; d++) {
          for (const candidate of [wanted - d, wanted + d]) {
            if (candidate < fromIdx + 1 || candidate > toIdx) continue;
            if (taken.has(candidate)) continue;
            target = candidate;
            break;
          }
          if (target >= 0) break;
        }
        const at = target >= 0 ? rowId(target) : undefined;
        if (!at) return;
        setNodes((cur) =>
          cur.map((n) =>
            n.id === id
              ? {
                  ...n,
                  data: {
                    ...n.data,
                    fragment: {
                      ...frag,
                      elses: (frag.elses ?? []).map((b) => (b.at === branchAt ? { ...b, at } : b)),
                    },
                  },
                }
              : n,
          ),
        );
        requestCommit();
      };
      el.addEventListener("pointermove", move as EventListener);
      el.addEventListener("pointerup", up as EventListener);
    },
    [readOnly, id, frag, positionAbsoluteY, getEdges, setNodes, screenToFlowPosition, requestCommit],
  );

  return (
    <>
      {/* Top and bottom only. A fragment's x-extent is DERIVED from the
          columns its messages touch, so side and corner handles moved during
          the drag and snapped back on release — a control that lies about
          what it does. Vertical resizing is the one that means something:
          it re-anchors the frame to different message rows. */}
      {selected && !readOnly ? (
        <>
          <NodeResizeControl
            position="top"
            variant={ResizeControlVariant.Line}
            minHeight={40}
            onResizeEnd={() => commitSpanGeometry(id)}
          />
          <NodeResizeControl
            position="bottom"
            variant={ResizeControlVariant.Line}
            minHeight={40}
            onResizeEnd={() => commitSpanGeometry(id)}
          />
        </>
      ) : null}
      <div className={`as-seq-frag nokey${selected ? " as-seq-frag--selected" : ""}${data.inside ? " as-seq-frag--holed" : ""}`}>
        {/* Its wash lies over the lifelines and bars in it, and not over a box made there. */}
        {data.inside ? <div className="as-seq-frag__wash" style={{ clipPath: around(data.inside) }} aria-hidden="true" /> : null}
        <div
          className="as-seq-frag__head"
          onDoubleClick={readOnly ? undefined : () => setRenamingId(id)}
          title={readOnly ? undefined : "Drag the tab to move · double-click to edit the guard"}
        >
          <span className="as-seq-frag__tab">{frag.kind}</span>
          {renaming ? (
            <InlineEdit
              className="as-seq-frag__guard"
              label="Edit guard"
              value={frag.label}
              onCommit={(text) => renameTo(id, text)}
              onCancel={() => setRenamingId(null)}
            />
          ) : frag.label ? (
            <span className="as-seq-frag__guard">[{frag.label}]</span>
          ) : null}
        </div>
        {data.elseOffsets.map((branch) => (
          <div
            key={branch.at}
            className={`as-seq-frag__else${readOnly ? "" : " nodrag"}`}
            style={{ top: branch.dy }}
            onPointerDown={readOnly ? undefined : startDividerDrag(branch.at)}
            title={readOnly ? undefined : "Drag to move this branch to another row"}
          >
            <span className="as-seq-frag__guard">[{branch.label || "else"}]</span>
          </div>
        ))}
      </div>
    </>
  );
});

// ─── Note ────────────────────────────────────────────────────────────────────

export type SeqNoteNodeType = Node<{ note: SeqNote }, "seqnote">;

export const SeqNoteNode = memo(function SeqNoteNode({
  id,
  data,
  selected,
}: NodeProps<SeqNoteNodeType>) {
  const { readOnly, renamingId, setRenamingId, renameTo } = useSequence();
  const note = data.note;
  const editing = renamingId === id && !readOnly;

  return (
    <div
      className={`as-seq-note nokey${selected ? " as-seq-note--selected" : ""}`}
      onDoubleClick={readOnly ? undefined : () => setRenamingId(id)}
      title={readOnly ? undefined : "Double-click to edit · drag to move"}
    >
      {editing ? (
        <InlineEdit
          multiline
          className="as-seq-note__input"
          label="Edit note"
          value={note.text}
          onCommit={(text) => renameTo(id, text)}
          onCancel={() => setRenamingId(null)}
        />
      ) : (
        note.text || "…"
      )}
    </div>
  );
});

export const SEQUENCE_NODE_TYPES = {
  participant: ParticipantNode,
  activation: ActivationBarNode,
  fragment: FragmentNode,
  seqnote: SeqNoteNode,
};
