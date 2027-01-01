/**
 * HierarchyCanvas.tsx — a level of the document, drawn as a hierarchy.
 *
 * The other way of looking at the level the canvas shows: each element as
 * wide as everything that can only be reached through it, a faint arrow down
 * to what is under it, and the people who use it standing beside it. The
 * layout is `hierarchyView` in the contract, derived from the document as it
 * is — nothing is authored for this view and nothing is written by it.
 *
 * Like the Compare view, it renders in place of the editor's <ReactFlow>
 * only, with a React Flow of its own for the pan and the zoom, and never
 * touches the editor's state: the editor's nodes, refs and history keep
 * running behind it, and leaving the view puts the canvas back as it was.
 * What it draws are plain boxes at positions the layout decided, so nothing
 * here drags or connects. What it can do is say what was asked of it — a box
 * picked, a box to add above, below or beside one, a box to set into a line,
 * a new name — for the host to do to the document; the view is derived again
 * from what that makes.
 */
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type SyntheticEvent,
} from "react";
import { flushSync } from "react-dom";
import { isGlobalChord } from "./keys";
import {
  Background,
  BackgroundVariant,
  Controls,
  NodeToolbar,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  ViewportPortal,
  useReactFlow,
  useViewportStore,
  type FitViewOptions,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import type { HierarchyCell, HierarchyLink, HierarchyView } from "../contract/hierarchy";
import { StudioContext, useStudio } from "./context";
import { SvgIcon } from "./icons";
import { InlineName } from "./nodes";
import { actorKindsOf, hierarchyCellLines, hierarchyLeftOut, hierarchyLinkPath } from "./hierarchy-picture";
import { iconArt, kindDef } from "./registry-types";
import { CONTROLS_FIT } from "./studio-utils";

// Drawn the same way in the interactive HTML page, which cannot load this module.
export { actorKindsOf, hierarchyCellLines, hierarchyLeftOut, hierarchyLinkPath };

/**
 * Where a box is added from a cell: above it, one that leads into it; below
 * it, one it leads to; or beside it, on its left or right — a sibling, led
 * into by what leads into it, so what is above the two spans them both.
 */
export type HierarchyAddPlace = "above" | "below" | "left" | "right";

/**
 * Which way the canvas draws a level: the diagram as it is laid out, or the
 * same level as a hierarchy, or as a ranking of what to work on first. View
 * state — never in the document.
 */
export type StudioView = "diagram" | "hierarchy" | "hotspots";

/** What the canvas tells its cells: what a press on one does. */
interface CellData extends Record<string, unknown> {
  cell: HierarchyCell;
  marked?: boolean;
  selected?: boolean;
  /** It leads into the cell a box is about to be added beside: the box will hang from it too. */
  feeding?: boolean;
  /** Its handles are up because the pointer is on it. */
  active?: boolean;
  /** Being dragged: drawn faint where it was, its ghost under the pointer. */
  dragging?: boolean;
  /** Where a drag would land: the box a line would reach, or the one a box would hang under. */
  dropTarget?: boolean;
  /** Pressed: the start of a drag, if the pointer moves. Given, the cell can be dragged. */
  onDragStart?: (id: string, event: ReactPointerEvent) => void;
  onInside?: (id: string) => void;
  onBelow?: (id: string) => void;
  onOpen?: (id: string) => void;
  onOutside?: (id: string) => void;
  onRename?: (id: string, label: string) => void;
  /** A key in the name field after the name is in: Enter, Tab or ⇧Tab. */
  onNameKey?: (id: string, key: HierarchyNameKey) => void;
}

const stop = (event: { stopPropagation: () => void }) => event.stopPropagation();

/** The roles a press picks, and that a box can be added above or below: the level's own elements. */
const PICKABLE: ReadonlySet<HierarchyCell["role"]> = new Set(["cell", "loose", "actor"]);
const ADDABLE: ReadonlySet<HierarchyCell["role"]> = new Set(["cell", "loose"]);

const HierarchyCellNode = memo(function HierarchyCellNode({ data }: NodeProps) {
  const { cell, marked, selected, feeding, active, dragging, dropTarget, onDragStart, onInside, onBelow, onOpen, onOutside, onRename, onNameKey } = data as CellData;
  const nameKey = onNameKey ? (key: HierarchyNameKey) => onNameKey(cell.id, key) : undefined;
  const { registry } = useStudio();
  const def = kindDef(registry, cell.kind);
  // The node's own colour first, then the theme's for its kind, as on the canvas.
  const accent = cell.color || `var(--as-node-${cell.kind}, ${def.accent})`;
  const style = {
    "--as-node-accent": accent,
    ...(cell.fillColor ? { "--as-hier-fill": cell.fillColor } : {}),
  } as CSSProperties;
  // Someone beside the hierarchy is drawn as a figure whatever their node
  // says: their own icon, else their kind's, else a person.
  const art =
    iconArt(registry, cell.icon) ??
    (cell.role === "actor" ? (iconArt(registry, def.icon) ?? iconArt(registry, "user")) : undefined);
  const name = cell.label.trim() || def.label;

  if (cell.role === "frame" || cell.role === "boundary") {
    return (
      <div
        className={`as-hier__frame${cell.role === "boundary" ? " as-hier__frame--boundary" : ""}${marked ? " as-hier__frame--marked" : ""}`}
        style={style}
      >
        <div
          className="as-hier__framename"
          title={name}
          // A level's frame writes its name where no line crosses in.
          style={cell.labelSpan ? { paddingLeft: 0, paddingRight: 0, marginLeft: cell.labelSpan.x, maxWidth: cell.labelSpan.w } : undefined}
        >
          {name}
        </div>
      </div>
    );
  }

  // The nearest thing a double-click can mean: the level inside, then what
  // was folded away under it, then the element itself on the canvas. From
  // outside the level, the element where it is.
  const outside = cell.role === "context";
  const act = outside ? onOutside : cell.inside ? onInside : cell.below ? onBelow : onOpen;
  const hint = outside
    ? `Outside this level — ${cell.side === "bottom" ? "it sends to this" : "this sends into it"}${onOutside ? "; double-click to go to it" : ""}`
    : cell.inside
      ? `${cell.inside} inside — double-click to open this level`
      : cell.below
        ? `${cell.below} more under this — double-click to show them`
        : onOpen
          ? "Double-click to show this in the diagram"
          : undefined;
  const press = act
    ? {
        tabIndex: 0,
        onDoubleClick: () => act(cell.id),
        onKeyDown: (event: { key: string; preventDefault: () => void }) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          act(cell.id);
        },
      }
    : {};

  if (cell.role === "actor") {
    return (
      <div
        className={`as-hier__actor as-hier__actor--${cell.side ?? "left"}${marked ? " as-hier__actor--marked" : ""}${selected ? " as-hier__actor--selected" : ""}${feeding ? " as-hier__actor--feeding" : ""}${dropTarget ? " as-hier__actor--droptarget" : ""}`}
        style={style}
        title={hint}
        {...press}
      >
        {art ? <SvgIcon paths={art.paths} image={art.image} size={34} color="var(--as-hier-ink)" strokeWidth={1.5} /> : null}
        {onRename ? (
          // Named in place, as a box is: someone just added is open for their name.
          <InlineName id={cell.id} className="as-hier__actorname" value={name} title={name} onCommit={(label) => onRename(cell.id, label)} />
        ) : (
          <div className="as-hier__actorname" title={name}>
            {name}
          </div>
        )}
      </div>
    );
  }

  const tall = cell.h > 84;
  const description = cell.description.trim();
  // The width the name wraps in: the cell less its padding, its icon and its badges.
  const textWidth =
    cell.w - 26 - (art ? 26 : 0) - (cell.inside && onInside ? 44 : 0) - (cell.below && onBelow ? 44 : 0);
  const lines = hierarchyCellLines(cell.h, tall, name, description, textWidth);
  const cellStyle = { ...style, "--as-hier-lines": lines.name, "--as-hier-desc-lines": lines.desc || 1 } as CSSProperties;
  return (
    <div
      className={`as-hier__cell${marked ? " as-hier__cell--marked" : ""}${selected ? " as-hier__cell--selected" : ""}${feeding ? " as-hier__cell--feeding" : ""}${active ? " as-hier__cell--active" : ""}${dragging ? " as-hier__cell--dragging" : ""}${dropTarget ? " as-hier__cell--droptarget" : ""}${onDragStart ? " as-hier__cell--draggable nopan" : ""}${cell.role === "loose" ? " as-hier__cell--loose" : ""}${outside ? " as-hier__cell--context" : ""}${tall ? " as-hier__cell--tall" : ""}${cell.status ? ` as-hier__cell--${cell.status}` : ""}${cell.fillColor ? " as-hier__cell--filled" : ""}${act ? " as-hier__cell--pressable" : ""}`}
      style={cellStyle}
      title={hint}
      {...press}
      onPointerDown={
        onDragStart
          ? (event) => {
              // Not from a badge or a name being typed: those are presses of their own.
              if ((event.target as HTMLElement).closest("button, input, textarea")) return;
              onDragStart(cell.id, event);
            }
          : undefined
      }
    >
      <div className="as-hier__head">
        {art ? <SvgIcon paths={art.paths} image={art.image} size={18} color="var(--as-hier-ink)" /> : null}
        {onRename && ADDABLE.has(cell.role) ? (
          // The editor's own name field: open while this is the box being
          // named (a box just added here is), a plain name otherwise.
          <InlineName id={cell.id} className="as-hier__name" value={name} title={name} onCommit={(label) => onRename(cell.id, label)} onKey={nameKey} />
        ) : (
          <div className="as-hier__name" title={name}>
            {name}
          </div>
        )}
        {cell.inside && onInside ? (
          <button
            type="button"
            className="as-node__drill nodrag as-hier__badge"
            title={`${cell.inside} inside — open this level`}
            aria-label={`Open ${name} — ${cell.inside} inside`}
            onPointerDown={stop}
            onDoubleClick={stop}
            onClick={(event) => {
              event.stopPropagation();
              onInside(cell.id);
            }}
          >
            ⊞ {cell.inside}
          </button>
        ) : null}
        {cell.below && onBelow ? (
          <button
            type="button"
            className="as-node__drill nodrag as-hier__badge"
            title={`${cell.below} more under this — show them`}
            aria-label={`Show what is under ${name} — ${cell.below} more`}
            onPointerDown={stop}
            onDoubleClick={stop}
            onClick={(event) => {
              event.stopPropagation();
              onBelow(cell.id);
            }}
          >
            ▾ {cell.below}
          </button>
        ) : null}
      </div>
      {description ? (
        <div className="as-hier__desc" title={cell.description}>
          {cell.description}
        </div>
      ) : null}
    </div>
  );
});

const NODE_TYPES = { hier: HierarchyCellNode };

/** The lines of a view, as one drawing laid over its cells. */
function HierarchyLinks({ view, selectedEdgeIds }: { view: HierarchyView; selectedEdgeIds?: readonly string[] | undefined }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const picked = new Set(selectedEdgeIds ?? []);
  if (!view.links.length) return null;
  return (
    <svg
      className="as-hier__links"
      width={Math.max(1, view.width)}
      height={Math.max(1, view.height)}
      viewBox={`0 0 ${Math.max(1, view.width)} ${Math.max(1, view.height)}`}
      aria-hidden="true"
    >
      <defs>
        {(["spine", "actor", "context", "cross"] as const).map((kind) => (
          <marker
            key={kind}
            id={`${id}-${kind}`}
            className={`as-hier__head-${kind}`}
            viewBox="0 0 10 10"
            refX="8.5"
            refY="5"
            markerWidth="6.5"
            markerHeight="6.5"
            orient="auto-start-reverse"
          >
            <path d="M1,1.5 L9,5 L1,8.5 z" />
          </marker>
        ))}
      </defs>
      {view.links.map((link) => (
        <path
          key={link.id}
          className={`as-hier__link as-hier__link--${link.kind}${link.edgeIds.some((e) => picked.has(e)) ? " as-hier__link--selected" : ""}`}
          d={hierarchyLinkPath(link)}
          markerEnd={link.heads !== "none" ? `url(#${id}-${link.kind})` : undefined}
          markerStart={link.heads === "both" ? `url(#${id}-${link.kind})` : undefined}
        />
      ))}
    </svg>
  );
}

/**
 * The middle of a link, where a box set into it would go: the middle of its
 * longest stretch, or of its curve.
 */
export function hierarchyLinkMiddle(link: Pick<HierarchyLink, "points" | "curve">): [number, number] {
  const points = link.points;
  if (link.curve && points.length === 3) {
    const [a, c, b] = points as [[number, number], [number, number], [number, number]];
    return [(a[0] + 2 * c[0] + b[0]) / 4, (a[1] + 2 * c[1] + b[1]) / 4];
  }
  let best: [number, number] = points[0] ?? [0, 0];
  let longest = -1;
  for (let i = 1; i < points.length; i++) {
    const [px, py] = points[i - 1]!;
    const [x, y] = points[i]!;
    const length = Math.hypot(x - px, y - py);
    if (length > longest) {
      longest = length;
      best = [(px + x) / 2, (py + y) / 2];
    }
  }
  return best;
}

/**
 * A link a box can be set into: one line of the document, on this level —
 * and, where the caller can say (`canInsert`), one whose ends are both on the
 * level's own canvas, not a line into a card's inside drawn to the card.
 */
const insertable = (link: HierarchyLink, canInsert?: (edgeId: string) => boolean) =>
  link.edgeIds.length === 1 && link.kind !== "context" && (canInsert?.(link.edgeIds[0]!) ?? true);

/**
 * The lines' own presses: a wide, invisible run along each line, that picks
 * the line (every edge it stands for, so Delete removes them all) — and, on a
 * line a box can be set into, a "+" in its middle that shows while the
 * pointer is on the line, while a box it touches is picked, or while it has
 * the focus. Kept the same size on screen at any zoom, like the editor's own
 * handles.
 */
function InsertSpots({
  view,
  selectedId,
  onInsert,
  canInsert,
  onSelectLine,
}: {
  view: HierarchyView;
  selectedId: string | null;
  onInsert?: ((edgeId: string) => void) | undefined;
  canInsert?: (edgeId: string) => boolean;
  /** A press on the line itself, away from its "+": pick it, so Delete removes it. */
  onSelectLine?: ((edgeIds: string[]) => void) | undefined;
}) {
  const zoom = useViewportStore((s) => s.transform[2]);
  const takes = (link: HierarchyLink) => !!onInsert && insertable(link, canInsert);
  const spots = view.links.filter((link) => takes(link) || (onSelectLine && link.kind !== "context" && link.edgeIds.length > 0));
  if (!spots.length) return null;
  const labelOf = new Map(view.cells.map((c) => [c.id, c.label.trim() || c.kind]));
  return (
    <svg
      className="as-hier__spots"
      width={Math.max(1, view.width)}
      height={Math.max(1, view.height)}
      viewBox={`0 0 ${Math.max(1, view.width)} ${Math.max(1, view.height)}`}
    >
      {spots.map((link) => {
        const [x, y] = hierarchyLinkMiddle(link);
        const edgeId = link.edgeIds[0]!;
        const name = `Add a box on the line from ${labelOf.get(link.from) ?? link.from} to ${labelOf.get(link.to) ?? link.to}`;
        const near = selectedId !== null && (link.from === selectedId || link.to === selectedId);
        const press = (event: SyntheticEvent) => {
          event.stopPropagation();
          onInsert?.(edgeId);
        };
        return (
          <g key={link.id} className={`as-hier__spot nopan${near ? " as-hier__spot--near" : ""}`} data-edge={edgeId}>
            <path
              className="as-hier__spothit"
              d={hierarchyLinkPath(link)}
              onPointerDown={onSelectLine ? stop : undefined}
              onClick={
                onSelectLine
                  ? (event) => {
                      event.stopPropagation();
                      onSelectLine(link.edgeIds);
                    }
                  : undefined
              }
            />
            {takes(link) ? (
              <g
                className="as-hier__insert"
                role="button"
                tabIndex={0}
                aria-label={name}
                transform={`translate(${x} ${y}) scale(${1 / Math.max(zoom, 0.05)})`}
                onPointerDown={stop}
                onDoubleClick={stop}
                onClick={press}
                onKeyDown={(event: ReactKeyboardEvent) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  press(event);
                }}
              >
                <title>{name}</title>
                <circle r="10" />
                <path d="M-4.5 0h9M0 -4.5v9" />
              </g>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

/** What each place is called, for a person, and the key that does it. */
const PLACE_WORDS: Record<HierarchyAddPlace, { label: (name: string) => string; key: string }> = {
  above: { label: (name) => `Add a box above ${name} — one that leads into it`, key: "⌥↑" },
  below: { label: (name) => `Add a box below ${name} — one it leads to`, key: "⌥↓" },
  left: { label: (name) => `Add a box beside ${name}, on its left — fed by what feeds it`, key: "⌥←" },
  right: { label: (name) => `Add a box beside ${name}, on its right — fed by what feeds it`, key: "⌥→" },
};

const PLACE_POSITION: Record<HierarchyAddPlace, Position> = {
  above: Position.Top,
  below: Position.Bottom,
  left: Position.Left,
  right: Position.Right,
};

/** A box being added, before it is: which cell, and where. */
interface HierarchyAddPreview {
  id: string;
  place: HierarchyAddPlace;
}

/**
 * The handles round a cell, as the editor's quick-add arrows stand round a
 * selected card: above it, an arrow for a box that leads into it; below it,
 * one for a box it leads to; on each side, a box-and-plus for a box beside
 * it. They show on the cell the pointer is on and on the picked one. Drawn
 * with React Flow's NodeToolbar, so they keep their size at any zoom and
 * stand a fixed screen distance off the cell; pointing at one previews what
 * it adds (`onPreview`), and holding the pointer on one keeps them up
 * (`onHold`) after it has left the cell. Above and below can also be
 * DRAGGED onto another box, to wire the two rather than add one
 * (`onConnectStart`); a press that became a drag is not also a click.
 */
function AddHandles({
  cell,
  places,
  onAdd,
  onPreview,
  onHold,
  onConnectStart,
  wasDrag,
}: {
  cell: HierarchyCell;
  places: readonly HierarchyAddPlace[];
  onAdd: (id: string, place: HierarchyAddPlace) => void;
  onPreview: (preview: HierarchyAddPreview | null) => void;
  onHold: (held: boolean) => void;
  onConnectStart?: (id: string, place: "above" | "below", event: ReactPointerEvent) => void;
  wasDrag?: () => boolean;
}) {
  const name = cell.label.trim() || cell.kind;
  return (
    <>
      {places.map((place) => {
        const words = PLACE_WORDS[place];
        const beside = place === "left" || place === "right";
        const drags = !beside && !!onConnectStart;
        const label = drags ? `${words.label(name)}; drag onto a box to connect them instead` : words.label(name);
        const show = () => onPreview({ id: cell.id, place });
        const hide = () => onPreview(null);
        return (
          <NodeToolbar
            key={place}
            nodeId={cell.id}
            isVisible
            position={PLACE_POSITION[place]}
            // Beside: centred on the cell's own edge, so it reads as this
            // cell's and not the neighbour's across a narrow gap. Above and
            // below: in the room between the rows.
            offset={beside ? -12 : 8}
            className="as-quick-add as-hier__add nopan nodrag"
          >
            <button
              type="button"
              className={`as-quick-add__btn as-quick-add__btn--${PLACE_POSITION[place]}${beside ? " as-hier__beside" : ""}`}
              aria-label={label}
              title={`${label} (${words.key})`}
              data-place={place}
              onPointerDown={(event) => {
                event.stopPropagation();
                if (drags) onConnectStart!(cell.id, place as "above" | "below", event);
              }}
              onDoubleClick={stop}
              onKeyDown={stop}
              onPointerEnter={() => {
                onHold(true);
                show();
              }}
              onPointerLeave={() => {
                onHold(false);
                hide();
              }}
              onFocus={show}
              onBlur={hide}
              onClick={(event) => {
                event.stopPropagation();
                hide();
                if (wasDrag?.()) return;
                onAdd(cell.id, place);
              }}
            >
              {beside ? (
                // The box there now, and a new one beside it.
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                  <rect x="1.5" y="4" width="6" height="8" rx="1.6" />
                  <path d="M12 5.5v5M9.5 8h5" />
                </svg>
              ) : (
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                  <path d="M3 8h9.5M8.5 4 12.5 8l-4 4" />
                </svg>
              )}
            </button>
          </NodeToolbar>
        );
      })}
    </>
  );
}

/**
 * Where a box added beside a cell will stand, drawn while its handle is
 * pointed at: a dashed box in the room beside the cell — or, where a
 * neighbour stands in that room, a bar in the gap between them, since the
 * neighbour moves along to make the room.
 */
function BesidePreview({ view, preview }: { view: HierarchyView; preview: HierarchyAddPreview }) {
  const cell = view.cells.find((c) => c.id === preview.id);
  if (!cell || (preview.place !== "left" && preview.place !== "right")) return null;
  const gap = 10;
  const right = preview.place === "right";
  const ghost = { x: right ? cell.x + cell.w + gap : cell.x - gap - cell.w, y: cell.y, w: cell.w, h: Math.min(cell.h, 56) };
  const blocked = view.cells.some(
    (c) =>
      c.id !== cell.id &&
      c.role !== "frame" &&
      c.role !== "boundary" &&
      c.x < ghost.x + ghost.w &&
      ghost.x < c.x + c.w &&
      c.y < ghost.y + ghost.h &&
      ghost.y < c.y + c.h,
  );
  if (blocked) {
    const x = right ? cell.x + cell.w + gap / 2 : cell.x - gap / 2;
    return <div className="as-hier__ghostbar" aria-hidden="true" style={{ left: x - 2, top: cell.y - 4, height: ghost.h + 8 }} />;
  }
  return (
    <div className="as-hier__ghost" aria-hidden="true" style={{ left: ghost.x, top: ghost.y, width: ghost.w, height: ghost.h }}>
      New box
    </div>
  );
}

/**
 * The next box of an outline, before it is one: drawn where it would go —
 * beside its anchor on the row, or under it — with its name field open. Not
 * in the document until a name is typed and Enter pressed; Escape, or Enter
 * with no name, and nothing was made. Tab takes it a level in (under the box
 * it is beside), ⇧Tab a level out.
 */
function NextBox({
  view,
  next,
  onNext,
}: {
  view: HierarchyView;
  next: HierarchyNextBox;
  onNext: (event: HierarchyNextEvent) => void;
}) {
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  // Focused when it appears, and again wherever Tab moves it.
  useEffect(() => {
    inputRef.current?.focus();
  }, [next.anchor, next.place]);
  const cell = view.cells.find((c) => c.id === next.anchor);
  if (!cell) return null;
  const gap = 10;
  const kids = view.links
    .filter((l) => l.from === cell.id && l.kind !== "actor" && l.kind !== "context")
    .map((l) => view.cells.find((c) => c.id === l.to))
    .filter((c): c is HierarchyCell => !!c)
    .sort((p, q) => p.x - q.x);
  const last = kids[kids.length - 1];
  const h = Math.min(cell.h, 56);
  let spot =
    next.place === "right"
      ? { x: cell.x + cell.w + gap, y: cell.y }
      : last
        ? { x: last.x + last.w + gap, y: last.y }
        : { x: cell.x, y: cell.y + cell.h + 40 };
  const clash = (x: number, y: number) =>
    view.cells.some(
      (c) => c.role !== "frame" && c.role !== "boundary" && c.x < x + cell.w && x < c.x + c.w && c.y < y + h && y < c.y + c.h,
    );
  // A neighbour where it would stand moves along when it is made: drawn just
  // under its anchor meanwhile, so it covers nothing.
  if (clash(spot.x, spot.y)) spot = { x: cell.x + 18, y: cell.y + cell.h + 12 };
  const where = next.place === "right" ? `beside ${cell.label.trim() || cell.kind}` : `under ${cell.label.trim() || cell.kind}`;
  const finish = (name: string) => {
    const text = name.trim();
    setDraft("");
    onNext(text ? { kind: "name", name: text } : { kind: "cancel" });
  };
  return (
    <div className="as-hier__ghost as-hier__next nopan nodrag" style={{ left: spot.x, top: spot.y, width: cell.w, height: h }}>
      <input
        ref={inputRef}
        className="as-hier__nextname"
        value={draft}
        placeholder="Name, then Enter"
        aria-label={`Name of the next box, ${where}`}
        title={`The next box, ${where}: Enter makes it, Tab takes it a level in, ⇧Tab out, Esc stops`}
        onChange={(event) => setDraft(event.target.value)}
        onPointerDown={stop}
        onDoubleClick={stop}
        onBlur={() => {
          // Clicked away: a name typed is kept, as a name field keeps it.
          if (draft.trim()) finish(draft);
          else onNext({ kind: "cancel" });
        }}
        onKeyDown={(event) => {
          if (isGlobalChord(event.nativeEvent)) return flushSync(() => finish(draft));
          event.stopPropagation();
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            finish(draft);
          } else if (event.key === "Escape") {
            event.preventDefault();
            setDraft("");
            onNext({ kind: "cancel" });
          } else if (event.key === "Tab") {
            event.preventDefault();
            onNext({ kind: "move", direction: event.shiftKey ? "out" : "in" });
          }
        }}
      />
    </div>
  );
}

// ─── Dragging ────────────────────────────────────────────────────────────────
//
// Two drags build the hierarchy without leaving it. From an above or below
// handle: a line, dropped on another box, wires the two. A box itself: dropped
// on the middle of another, it hangs under that one; dropped beside a
// sibling, or along its own row, it takes that place among its siblings. A
// press only becomes a drag past a few pixels, so a click is still a click.

/** Where a box being dragged would land. */
type MoveDrop =
  | { under: string }
  | { order: string[]; bar: { x: number; y: number; h: number } };

type DragState =
  | { kind: "connect"; from: string; place: "above" | "below"; at: [number, number]; target: string | null }
  | { kind: "move"; id: string; at: [number, number]; drop: MoveDrop | null };

/** What the drag controller lends the canvas: a way to start one, and whether one just ended. */
export interface HierarchyDragApi {
  start(kind: "connect" | "move", id: string, event: ReactPointerEvent, place?: "above" | "below"): void;
  wasDrag(): boolean;
}

/** What a drag in progress flags on the cells: the one dragged, and where it would land. */
export interface HierarchyDragMarks {
  dragging: string | null;
  target: string | null;
}

const MOVABLE: ReadonlySet<HierarchyCell["role"]> = new Set(["cell", "loose"]);
const PAST = 5;

/** Each cell's parents in the view: the cells a line comes into it from, but a person's. */
function parentsIn(view: HierarchyView): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const link of view.links) {
    if (link.kind === "actor") continue;
    const set = out.get(link.to) ?? new Set<string>();
    set.add(link.from);
    out.set(link.to, set);
  }
  return out;
}

/** What `id` leads to in the view, all the way down: its branch. */
function branchOf(view: HierarchyView, id: string): Set<string> {
  const kids = new Map<string, string[]>();
  for (const link of view.links) {
    if (link.kind === "actor" || link.kind === "context") continue;
    (kids.get(link.from) ?? kids.set(link.from, []).get(link.from)!).push(link.to);
  }
  const seen = new Set<string>();
  const queue = [id];
  for (let i = 0; i < queue.length; i++) {
    for (const next of kids.get(queue[i]!) ?? []) if (!seen.has(next)) seen.add(next), queue.push(next);
  }
  return seen;
}

/**
 * A cell's siblings on its row, itself among them, left to right: the cells
 * at its height that the same cells lead into (for a top cell, the other top
 * cells) — what its place among them can be.
 */
export function hierarchyRowSiblings(view: HierarchyView, id: string): HierarchyCell[] {
  const me = view.cells.find((c) => c.id === id);
  if (!me) return [];
  const parents = parentsIn(view);
  const mine = parents.get(id) ?? new Set<string>();
  const same = (other: Set<string> | undefined) => {
    const set = other ?? new Set<string>();
    return set.size === mine.size && [...set].every((p) => mine.has(p));
  };
  return view.cells
    .filter((c) => MOVABLE.has(c.role) && c.y === me.y && c.frameId === me.frameId && same(parents.get(c.id)))
    .sort((p, q) => p.x - q.x);
}

const inside = (c: HierarchyCell, x: number, y: number) => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h;

function DragController({
  view,
  apiRef,
  onMarks,
  onConnect,
  onMoveUnder,
  onReorder,
  picks,
}: {
  view: HierarchyView;
  apiRef: MutableRefObject<HierarchyDragApi | null>;
  onMarks: (marks: HierarchyDragMarks | null) => void;
  onConnect?: (sourceId: string, targetId: string) => void;
  onMoveUnder?: (id: string, parentId: string) => void;
  onReorder?: (orderedIds: string[], movedId: string) => void;
  /** The boxes picked: a picked box dragged takes the others with it. */
  picks?: ReadonlySet<string>;
}) {
  const flow = useReactFlow();
  const zoom = useViewportStore((s) => s.transform[2]);
  const [drag, setDrag] = useState<DragState | null>(null);
  const ended = useRef(0);
  const viewRef = useRef(view);
  viewRef.current = view;

  /** What a line dragged from `from` would reach at (x, y): another box, or a person. */
  const connectTarget = (from: string, x: number, y: number): string | null => {
    const hit = viewRef.current.cells.find((c) => c.id !== from && (MOVABLE.has(c.role) || c.role === "actor") && inside(c, x, y));
    return hit?.id ?? null;
  };

  /** Where `id` would land at (x, y): under the box it is on the middle of, else a place on its row. */
  const moveDrop = (id: string, x: number, y: number): MoveDrop | null => {
    const v = viewRef.current;
    const me = v.cells.find((c) => c.id === id);
    if (!me) return null;
    const branch = branchOf(v, id);
    const row = hierarchyRowSiblings(v, id);
    const over = v.cells.find((c) => c.id !== id && MOVABLE.has(c.role) && inside(c, x, y));
    const middle = over && x > over.x + over.w * 0.25 && x < over.x + over.w * 0.75;
    if (over && middle && !branch.has(over.id) && onMoveUnder) return { under: over.id };
    // Along its own row: the place among its siblings the pointer is at.
    const band = y >= me.y - 14 && y <= me.y + me.h + 14;
    if (!onReorder || row.length < 2 || (!band && !(over && row.some((c) => c.id === over.id)))) return null;
    const others = row.filter((c) => c.id !== id);
    const at = others.filter((c) => c.x + c.w / 2 < x).length;
    const order = [...others.slice(0, at).map((c) => c.id), id, ...others.slice(at).map((c) => c.id)];
    if (order.join("\u0000") === row.map((c) => c.id).join("\u0000")) return null;
    const before = others[at - 1];
    const after = others[at];
    const barX = before && after ? (before.x + before.w + after.x) / 2 : before ? before.x + before.w + 5 : after!.x - 5;
    return { order, bar: { x: barX, y: me.y, h: me.h } };
  };

  const start = useCallback<HierarchyDragApi["start"]>(
    (kind, id, event, place) => {
      if (event.button !== 0) return;
      const sx = event.clientX;
      const sy = event.clientY;
      let begun = false;
      let last: DragState | null = null;
      const toFlow = (e: PointerEvent) => flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
      const track = (e: PointerEvent) => {
        if (!begun) {
          if (Math.hypot(e.clientX - sx, e.clientY - sy) < PAST) return;
          begun = true;
        }
        const p = toFlow(e);
        let next: DragState;
        let target: string | null;
        if (kind === "connect") {
          target = connectTarget(id, p.x, p.y);
          next = { kind, from: id, place: place ?? "below", at: [p.x, p.y], target };
        } else {
          const drop = moveDrop(id, p.x, p.y);
          target = drop && "under" in drop ? drop.under : null;
          next = { kind, id, at: [p.x, p.y], drop };
        }
        last = next;
        setDrag(next);
        onMarks({ dragging: kind === "move" ? id : null, target });
      };
      const finish = (commit: boolean) => {
        window.removeEventListener("pointermove", track, true);
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("pointercancel", cancel, true);
        window.removeEventListener("blur", cancel);
        window.removeEventListener("keydown", key, true);
        if (!begun) return;
        ended.current = performance.now();
        setDrag(null);
        onMarks(null);
        const done = last;
        if (!commit || !done) return;
        if (done.kind === "connect" && done.target) {
          const [source, target] = done.place === "below" ? [done.from, done.target] : [done.target, done.from];
          onConnect?.(source, target);
        } else if (done.kind === "move" && done.drop) {
          if ("under" in done.drop) onMoveUnder?.(done.id, done.drop.under);
          else onReorder?.(done.drop.order, done.id);
        }
      };
      const up = () => finish(true);
      // Let go outside the window, or taken by the browser: nothing lands.
      const cancel = () => finish(false);
      const key = (e: KeyboardEvent) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      };
      window.addEventListener("pointermove", track, true);
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", cancel, true);
      window.addEventListener("blur", cancel);
      window.addEventListener("keydown", key, true);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flow, onMarks, onConnect, onMoveUnder, onReorder],
  );
  useEffect(() => {
    apiRef.current = { start, wasDrag: () => performance.now() - ended.current < 350 };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef, start]);

  if (!drag) return null;
  const scale = 1 / Math.max(zoom, 0.05);
  if (drag.kind === "connect") {
    const from = view.cells.find((c) => c.id === drag.from);
    if (!from) return null;
    const target = drag.target ? view.cells.find((c) => c.id === drag.target) : undefined;
    // From the side of the box the handle was on, to the box it would reach or the pointer.
    const a: [number, number] = [from.x + from.w / 2, drag.place === "below" ? from.y + from.h : from.y];
    const b: [number, number] = target ? [target.x + target.w / 2, drag.place === "below" ? target.y : target.y + target.h] : drag.at;
    const [x1, y1, x2, y2] = drag.place === "below" ? [...a, ...b] : [...b, ...a];
    return (
      <svg className="as-hier__dragline" width={Math.max(1, view.width)} height={Math.max(1, view.height)} aria-hidden="true">
        <defs>
          <marker id="as-hier-draghead" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
            <path d="M1,1.5 L9,5 L1,8.5 z" />
          </marker>
        </defs>
        <line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={2 * scale} markerEnd="url(#as-hier-draghead)" />
      </svg>
    );
  }
  const me = view.cells.find((c) => c.id === drag.id);
  if (!me) return null;
  // Below and right of the pointer, as a drag image stands, so what it would
  // land on — a box ringed, a bar in a gap — stays in sight; and what letting
  // go does, in words.
  const under = drag.drop && "under" in drag.drop ? view.cells.find((c) => c.id === (drag.drop as { under: string }).under) : undefined;
  const says = under ? `Under ${under.label.trim() || under.kind}` : drag.drop ? "Here, among its siblings" : "Drop on a box, or along its row";
  return (
    <>
      <div
        className={`as-hier__dragghost${drag.drop ? " as-hier__dragghost--lands" : ""}`}
        aria-hidden="true"
        style={{ left: drag.at[0] + 14 * scale, top: drag.at[1] + 14 * scale, transform: `scale(${scale})`, transformOrigin: "0 0" }}
      >
        <span className="as-hier__dragname">
          {me.label.trim() || me.kind}
          {picks?.has(me.id) && picks.size > 1 ? <span className="as-hier__dragmore"> and {picks.size - 1} more</span> : null}
        </span>
        <span className="as-hier__dragsays">{says}</span>
      </div>
      {drag.drop && "order" in drag.drop ? (
        <div
          className="as-hier__ghostbar"
          aria-hidden="true"
          style={{ left: drag.drop.bar.x - 2, top: drag.drop.bar.y - 4, height: drag.drop.bar.h + 8 }}
        />
      ) : null}
    </>
  );
}

/**
 * An empty level, ready to be built: a box drawn where the first one would
 * go, not yet in the document. A press puts it there, named and picked.
 */
function FirstBox({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="as-hier__first">
      <button type="button" className="as-hier__firstbox" onClick={onAdd} aria-label="Add the first box on this level">
        <span className="as-hier__firstplus" aria-hidden="true">
          +
        </span>
        <span>Add a box</span>
      </button>
      <span className="as-hier__firsthint">Nothing on this level yet. Start it with a box, then add above, below and beside it.</span>
    </div>
  );
}

/**
 * The fit every hierarchy gets: clear of the note at the top and the hints
 * and zoom buttons at the bottom, and never blown up past a readable size.
 */
const FIT: FitViewOptions = { padding: { top: "64px", right: "40px", bottom: "76px", left: "40px" }, maxZoom: 1.25 };

/** The view's pan and zoom, for chrome outside it: the toolbar's Fit and its zoom readout. */
export interface HierarchyPane {
  fit: () => void;
  zoomTo: (zoom: number) => void;
}

/**
 * Fit the view to the hierarchy whenever it becomes a different one — or,
 * when a cell has just been marked, centre on that cell instead — and lend
 * its pan and zoom out.
 */
function Pane({
  fitKey,
  markedId,
  followId,
  paneRef,
}: {
  fitKey: string;
  markedId: string | null;
  /** The picked box: brought into sight when it is picked out of it — the arrow keys walk there. */
  followId?: string | null | undefined;
  paneRef?: MutableRefObject<HierarchyPane | null> | undefined;
}) {
  const flow = useReactFlow();
  const paneWidth = useViewportStore((s) => s.width);
  const paneHeight = useViewportStore((s) => s.height);
  const followed = useRef<string | null>(null);
  useEffect(() => {
    if (!followId || followId === followed.current) {
      followed.current = followId ?? null;
      return;
    }
    followed.current = followId;
    const node = flow.getNode(followId);
    if (!node || !paneWidth || !paneHeight) return;
    const w = node.width ?? node.measured?.width ?? 0;
    const h = node.height ?? node.measured?.height ?? 0;
    const { x, y, zoom } = flow.getViewport();
    // On screen, with a margin: then nothing moves.
    const margin = 24;
    const left = node.position.x * zoom + x;
    const top = node.position.y * zoom + y;
    if (left >= margin && top >= margin && left + w * zoom <= paneWidth - margin && top + h * zoom <= paneHeight - margin) return;
    void flow.setCenter(node.position.x + w / 2, node.position.y + h / 2, { zoom, duration: 200 });
  }, [flow, followId, paneWidth, paneHeight]);
  const seen = useRef<{ fitKey: string | null; markedId: string | null }>({ fitKey: null, markedId: null });
  useEffect(() => {
    const last = seen.current;
    seen.current = { fitKey, markedId };
    const marking = !!markedId && markedId !== last.markedId;
    if (!marking && fitKey === last.fitKey) return;
    // After the nodes have their sizes: one frame, as the editor's own fit waits.
    const timer = window.setTimeout(() => {
      const node = marking ? flow.getNode(markedId) : undefined;
      if (!node) return void flow.fitView({ ...FIT, duration: 200 });
      const w = node.width ?? node.measured?.width ?? 0;
      const h = node.height ?? node.measured?.height ?? 0;
      void flow.setCenter(node.position.x + w / 2, node.position.y + h / 2, {
        zoom: Math.min(1.25, Math.max(flow.getViewport().zoom, 0.9)),
        duration: 300,
      });
    }, 40);
    return () => window.clearTimeout(timer);
  }, [flow, fitKey, markedId]);
  useEffect(() => {
    if (!paneRef) return;
    paneRef.current = {
      fit: () => void flow.fitView({ ...FIT, duration: 300 }),
      zoomTo: (zoom) => void flow.zoomTo(zoom, { duration: 120 }),
    };
    return () => {
      paneRef.current = null;
    };
  }, [flow, paneRef]);
  return null;
}

/** A key pressed in a cell's name field, once the name is in. */
export type HierarchyNameKey = "enter" | "tab" | "shift-tab";

/** Where the next box of an outline would go: beside `anchor` on its row, or under it. */
export interface HierarchyNextBox {
  anchor: string;
  place: "right" | "below";
}

/** What the next box's name field said: a name (make it), a level in or out, or stop. */
export type HierarchyNextEvent = { kind: "name"; name: string } | { kind: "move"; direction: "in" | "out" } | { kind: "cancel" };

export interface HierarchyCanvasProps {
  /** The level's hierarchy — `hierarchyView` of the document, at the level and the reading wanted. */
  view: HierarchyView;
  /** Offered where the view left something out, and where it is showing everything. */
  onShowAllChange?: (showAll: boolean) => void;
  /** A cell with a level inside it was opened. */
  onInside?: (id: string) => void;
  /** A cell with more folded under it was opened. */
  onBelow?: (id: string) => void;
  /** A cell with neither was opened: show it in the diagram. */
  onOpen?: (id: string) => void;
  /** An element outside the level, drawn in grey round it, was opened: go to it. */
  onOutside?: (id: string) => void;
  onCellClick?: (id: string, event: ReactMouseEvent) => void;
  /** The zoom buttons in the corner: the host's `controls.canvasControls`. */
  controls?: boolean;
  /** Filled with the view's pan and zoom while it is mounted. */
  paneRef?: MutableRefObject<HierarchyPane | null>;
  /** The view was zoomed. */
  onZoomChange?: (zoom: number) => void;
  /** A cell to ring and centre on: what a search landed on. */
  markedId?: string | null;
  /** The empty canvas was clicked. */
  onPaneClick?: () => void;
  /** The cell drawn picked: the editor's selection, where it is one element of the level. It has the handles. */
  selectedId?: string | null;
  /** Every cell drawn picked, when several are (⇧ or ⌘ and a press). Absent, only `selectedId`. */
  selectedIds?: readonly string[];
  /**
   * A cell was picked with one press, or the empty canvas cleared the pick
   * (null). `extend`: the press had ⇧, ⌘ or Ctrl — the cell joins the cells
   * picked, or leaves them.
   */
  onSelect?: (id: string | null, extend?: boolean) => void;
  /**
   * Add a box above a cell (one that leads into it), below it (one it leads
   * to), or beside it on the left or right (one fed by what feeds it). Given,
   * the cell the pointer is on, and the picked one, have a handle for each.
   */
  onAdd?: (id: string, place: HierarchyAddPlace) => void;
  /**
   * Which of those a cell offers; absent, all four. The editor leaves out
   * beside a box nothing leads into, which has nothing above it to share.
   */
  canAdd?: (id: string, place: HierarchyAddPlace) => boolean;
  /** Set a box into a line, by the document edge's id. Given, each line that is one edge has a "+" for it. */
  onInsert?: (edgeId: string) => void;
  /**
   * Which of those lines a box can go into, by edge id; absent, all of them.
   * The editor passes one that leaves out a line into a card's inside, which
   * is drawn to the card but can't take a box on this level.
   */
  canInsert?: (edgeId: string) => boolean;
  /**
   * A cell's new name, from the editor's own name field — open on the cell
   * being renamed: inside the editor, the one it is renaming; on its own, the
   * one `renamingId` says.
   */
  onRename?: (id: string, label: string) => void;
  /**
   * A key in a cell's name field, after the name is in: "enter", "tab" or
   * "shift-tab" — what the editor makes the next box with, or takes the box
   * a level in or out with, as an outline is typed.
   */
  onNameKey?: (id: string, key: HierarchyNameKey) => void;
  /** The next box of an outline being typed: drawn with its name field open, not yet in the document. */
  nextBox?: HierarchyNextBox | null;
  /** What the next box's name field said. Given with `nextBox`. */
  onNext?: (event: HierarchyNextEvent) => void;
  /**
   * For a host drawing the canvas on its own: the cell whose name field is
   * open (null for none). Absent, the editor's own renaming is followed.
   */
  renamingId?: string | null;
  /** With `renamingId`: the name field closed (null), or asked to open on another cell. */
  onRenamingChange?: (id: string | null) => void;
  /**
   * An empty level was asked for its first box. Given, an empty level draws a
   * box ready to be pressed in place of saying there is nothing there — not
   * in the document until it is pressed.
   */
  onAddFirst?: () => void;
  /** An above or below handle was dragged onto another box: a line from `sourceId` to `targetId`. Given, those handles drag. */
  onConnect?: (sourceId: string, targetId: string) => void;
  /** A box was dragged onto the middle of another, to hang under it. Given, boxes drag. */
  onMoveUnder?: (id: string, parentId: string) => void;
  /** A box was dragged to another place among its siblings: the row, in its new order, and the box that was dragged. Given, boxes drag. */
  onReorder?: (orderedIds: string[], movedId: string) => void;
  /** Lines drawn picked, by the document edge ids they stand for. */
  selectedEdgeIds?: readonly string[];
  /** A line was picked with a press on it: the edges it stands for. Given, lines can be picked. */
  onSelectLine?: (edgeIds: string[]) => void;
}

export const HierarchyCanvas = memo(function HierarchyCanvas({
  view,
  onShowAllChange,
  onInside,
  onBelow,
  onOpen,
  onOutside,
  onCellClick,
  controls = true,
  paneRef,
  onZoomChange,
  markedId = null,
  onPaneClick,
  selectedId = null,
  selectedIds,
  onSelect,
  onAdd,
  canAdd,
  onInsert,
  canInsert,
  onRename,
  onNameKey,
  nextBox,
  onNext,
  renamingId,
  onRenamingChange,
  onAddFirst,
  onConnect,
  onMoveUnder,
  onReorder,
  selectedEdgeIds,
  onSelectLine,
}: HierarchyCanvasProps) {
  const showAll = view.showAll;
  // Dragging: the controller inside the flow lends a way to start one, and
  // says which cell is dragged and where it would land.
  const dragApi = useRef<HierarchyDragApi | null>(null);
  const [marks, setMarks] = useState<HierarchyDragMarks | null>(null);
  const movable = !!(onMoveUnder || onReorder);
  const dragStart = useCallback((id: string, event: ReactPointerEvent) => dragApi.current?.start("move", id, event), []);
  const connectStart = useCallback(
    (id: string, place: "above" | "below", event: ReactPointerEvent) => dragApi.current?.start("connect", id, event, place),
    [],
  );
  const wasDrag = useCallback(() => dragApi.current?.wasDrag() ?? false, []);
  // The cell the pointer is on, for its handles. Leaving it starts a short
  // wait, so the pointer can cross the gap to a handle; a handle under the
  // pointer holds them up.
  const [hoverId, setHoverId] = useState<string | null>(null);
  const leaveTimer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const stay = useCallback(() => window.clearTimeout(leaveTimer.current), []);
  const leave = useCallback(() => {
    window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => {
      if (!held.current) setHoverId(null);
    }, 260);
  }, []);
  const hold = useCallback(
    (on: boolean) => {
      held.current = on;
      if (on) stay();
      else leave();
    },
    [stay, leave],
  );
  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);
  // What a pointed-at handle would add, drawn before it is.
  const [preview, setPreview] = useState<HierarchyAddPreview | null>(null);
  /** What leads into the cell a box is about to go beside: the new box hangs from it too. */
  const feeding = useMemo(() => {
    if (!preview || (preview.place !== "left" && preview.place !== "right")) return null;
    return new Set(view.links.filter((link) => link.to === preview.id).map((link) => link.from));
  }, [preview, view]);
  // The host's renaming laid over the editor's, when it says which cell.
  const studio = useStudio();
  const context = useMemo(
    () => (renamingId === undefined ? studio : { ...studio, renamingId, setRenamingId: onRenamingChange ?? (() => {}) }),
    [studio, renamingId, onRenamingChange],
  );
  const picks = useMemo(() => new Set(selectedIds ?? (selectedId ? [selectedId] : [])), [selectedIds, selectedId]);
  /** What a drag takes: the dragged box, and the boxes picked with it. */
  const dragged = marks?.dragging ?? null;
  const carried = useMemo(() => (dragged ? (picks.has(dragged) ? picks : new Set([dragged])) : null), [dragged, picks]);
  const nodes = useMemo(
    () =>
      view.cells.map(
        (cell): Node => ({
          id: cell.id,
          type: "hier",
          position: { x: cell.x, y: cell.y },
          width: cell.w,
          height: cell.h,
          data: {
            cell,
            marked: cell.id === markedId,
            selected: picks.has(cell.id) && PICKABLE.has(cell.role),
            ...(feeding?.has(cell.id) ? { feeding: true } : {}),
            ...(onAdd && cell.id === hoverId && cell.id !== selectedId && ADDABLE.has(cell.role) && !marks ? { active: true } : {}),
            ...(carried?.has(cell.id) ? { dragging: true } : {}),
            ...(marks?.target === cell.id ? { dropTarget: true } : {}),
            ...(movable && MOVABLE.has(cell.role) ? { onDragStart: dragStart } : {}),
            onInside,
            onBelow,
            onOpen,
            onOutside,
            ...(onRename ? { onRename } : {}),
            ...(onNameKey ? { onNameKey } : {}),
          } satisfies CellData,
          draggable: false,
          selectable: false,
          connectable: false,
          deletable: false,
          // The level's frame under everything, a group's under what it holds, the deeper the higher.
          zIndex: cell.role === "boundary" ? 0 : cell.role === "frame" ? 1 + cell.depth : 100 + cell.depth,
        }),
      ),
    [view, markedId, selectedId, picks, carried, feeding, hoverId, marks, movable, dragStart, onAdd, onInside, onBelow, onOpen, onOutside, onRename, onNameKey],
  );
  const picked = selectedId ? view.cells.find((c) => c.id === selectedId && PICKABLE.has(c.role)) : undefined;
  const hovered = hoverId && hoverId !== picked?.id ? view.cells.find((c) => c.id === hoverId && ADDABLE.has(c.role)) : undefined;
  /** The places a cell offers a box at. */
  const placesOf = (cell: HierarchyCell): HierarchyAddPlace[] =>
    (["above", "below", "left", "right"] as const).filter((place) => canAdd?.(cell.id, place) ?? true);
  const handlesFor = (cell: HierarchyCell | undefined) =>
    cell && onAdd && ADDABLE.has(cell.role) && !marks ? (
      <AddHandles
        key={cell.id}
        cell={cell}
        places={placesOf(cell)}
        onAdd={onAdd}
        onPreview={setPreview}
        onHold={hold}
        {...(onConnect ? { onConnectStart: connectStart } : {})}
        wasDrag={wasDrag}
      />
    ) : null;

  const leftOut = hierarchyLeftOut(view);
  // A different level, or a different reading of it — not every edit to the document.
  const fitKey = `${view.focusId ?? ""}\u0000${view.below.join("\u0000")}\u0000${showAll}\u0000${view.width}x${view.height}`;

  return (
    <StudioContext.Provider value={context}>
    <div className="as-hier" data-testid="hierarchy-canvas">
      <ReactFlowProvider>
        <ReactFlow
          nodes={nodes}
          edges={NO_EDGES}
          nodeTypes={NODE_TYPES}
          zIndexMode="manual"
          fitView
          fitViewOptions={FIT}
          minZoom={0.05}
          onMove={onZoomChange ? (_, viewport) => onZoomChange(viewport.zoom) : undefined}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          elementsSelectable={false}
          zoomOnDoubleClick={false}
          onNodeMouseEnter={
            onAdd
              ? (_, node) => {
                  if (!ADDABLE.has((node.data as CellData).cell.role)) return;
                  stay();
                  setHoverId(node.id);
                }
              : undefined
          }
          onNodeMouseLeave={onAdd ? leave : undefined}
          onNodeClick={
            onCellClick || onSelect
              ? (event, node) => {
                  // The press that ended a drag is not also a pick.
                  if (wasDrag()) return;
                  const cell = (node.data as CellData).cell;
                  if (onSelect && PICKABLE.has(cell.role)) onSelect(cell.id, event.shiftKey || event.metaKey || event.ctrlKey);
                  onCellClick?.(node.id, event);
                }
              : undefined
          }
          onPaneClick={
            onPaneClick || onSelect
              ? () => {
                  onSelect?.(null);
                  onPaneClick?.();
                }
              : undefined
          }
          proOptions={{ hideAttribution: false }}
        >
          <Background variant={BackgroundVariant.Dots} gap={24} size={1.2} color="var(--as-grid-dot)" />
          <ViewportPortal>
            <HierarchyLinks view={view} selectedEdgeIds={selectedEdgeIds} />
            {onInsert || onSelectLine ? (
              <InsertSpots view={view} selectedId={picked?.id ?? null} onInsert={onInsert} canInsert={canInsert} onSelectLine={onSelectLine} />
            ) : null}
            {preview ? <BesidePreview view={view} preview={preview} /> : null}
            {nextBox && onNext ? <NextBox view={view} next={nextBox} onNext={onNext} /> : null}
            {movable || onConnect ? (
              <DragController
                view={view}
                apiRef={dragApi}
                onMarks={setMarks}
                {...(onConnect ? { onConnect } : {})}
                {...(onMoveUnder ? { onMoveUnder } : {})}
                {...(onReorder ? { onReorder } : {})}
                picks={picks}
              />
            ) : null}
          </ViewportPortal>
          {handlesFor(picked)}
          {handlesFor(hovered)}
          <Pane fitKey={fitKey} markedId={markedId} followId={picked?.id ?? null} paneRef={paneRef} />
          {controls ? <Controls showInteractive={false} fitViewOptions={CONTROLS_FIT} /> : null}
          {!view.cells.length && !onAddFirst ? (
            <Panel position="top-center" className="as-hier__empty">
              Nothing on this level to lay out.
            </Panel>
          ) : leftOut || showAll ? (
            <Panel position="top-center" className="as-hier__note">
              <span>{showAll ? "Showing everything on this level" : `Showing what shapes the hierarchy — ${leftOut}`}</span>
              {onShowAllChange ? (
                <button type="button" className="as-hier__notebtn" onClick={() => onShowAllChange(!showAll)}>
                  {showAll ? "Show less" : "Show all"}
                </button>
              ) : null}
            </Panel>
          ) : null}
        </ReactFlow>
      </ReactFlowProvider>
      {!view.cells.length && onAddFirst ? <FirstBox onAdd={onAddFirst} /> : null}
    </div>
    </StudioContext.Provider>
  );
});

const NO_EDGES: never[] = [];
