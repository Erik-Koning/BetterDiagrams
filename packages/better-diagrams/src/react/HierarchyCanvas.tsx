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
 * picked, a box to add above or below one, a box to set into a line, a new
 * name — for the host to do to the document; the view is derived again from
 * what that makes.
 */
import {
  memo,
  useEffect,
  useId,
  useMemo,
  useRef,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
  type SyntheticEvent,
} from "react";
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
  useStore,
  type FitViewOptions,
  type Node,
  type NodeProps,
  type ReactFlowState,
} from "@xyflow/react";
import type { HierarchyCell, HierarchyLink, HierarchyView } from "../contract/hierarchy";
import { StudioContext, useStudio } from "./context";
import { SvgIcon } from "./icons";
import { InlineName } from "./nodes";
import { actorKindsOf, hierarchyCellLines, hierarchyLeftOut, hierarchyLinkPath } from "./hierarchy-picture";
import { iconArt, kindDef } from "./registry-types";

// Drawn the same way in the interactive HTML page, which cannot load this module.
export { actorKindsOf, hierarchyCellLines, hierarchyLeftOut, hierarchyLinkPath };

/** Where a box is added from a picked cell: one that leads into it, or one it leads to. */
export type HierarchyAddPlace = "above" | "below";

/**
 * Which way the canvas draws a level: the diagram as it is laid out, or the
 * same level as a hierarchy. View state — never in the document.
 */
export type StudioView = "diagram" | "hierarchy";

/** What the canvas tells its cells: what a press on one does. */
interface CellData extends Record<string, unknown> {
  cell: HierarchyCell;
  marked?: boolean;
  selected?: boolean;
  onInside?: (id: string) => void;
  onBelow?: (id: string) => void;
  onOpen?: (id: string) => void;
  onOutside?: (id: string) => void;
  onRename?: (id: string, label: string) => void;
}

const stop = (event: { stopPropagation: () => void }) => event.stopPropagation();

/** The roles a press picks, and that a box can be added above or below: the level's own elements. */
const PICKABLE: ReadonlySet<HierarchyCell["role"]> = new Set(["cell", "loose", "actor"]);
const ADDABLE: ReadonlySet<HierarchyCell["role"]> = new Set(["cell", "loose"]);

const HierarchyCellNode = memo(function HierarchyCellNode({ data }: NodeProps) {
  const { cell, marked, selected, onInside, onBelow, onOpen, onOutside, onRename } = data as CellData;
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
        className={`as-hier__actor as-hier__actor--${cell.side ?? "left"}${marked ? " as-hier__actor--marked" : ""}${selected ? " as-hier__actor--selected" : ""}`}
        style={style}
        title={hint}
        {...press}
      >
        {art ? <SvgIcon paths={art.paths} image={art.image} size={34} color="var(--as-hier-ink)" strokeWidth={1.5} /> : null}
        <div className="as-hier__actorname" title={name}>
          {name}
        </div>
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
      className={`as-hier__cell${marked ? " as-hier__cell--marked" : ""}${selected ? " as-hier__cell--selected" : ""}${cell.role === "loose" ? " as-hier__cell--loose" : ""}${outside ? " as-hier__cell--context" : ""}${tall ? " as-hier__cell--tall" : ""}${cell.status ? ` as-hier__cell--${cell.status}` : ""}${cell.fillColor ? " as-hier__cell--filled" : ""}${act ? " as-hier__cell--pressable" : ""}`}
      style={cellStyle}
      title={hint}
      {...press}
    >
      <div className="as-hier__head">
        {art ? <SvgIcon paths={art.paths} image={art.image} size={18} color="var(--as-hier-ink)" /> : null}
        {onRename && ADDABLE.has(cell.role) ? (
          // The editor's own name field: open while this is the box being
          // named (a box just added here is), a plain name otherwise.
          <InlineName id={cell.id} className="as-hier__name" value={name} title={name} onCommit={(label) => onRename(cell.id, label)} />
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
function HierarchyLinks({ view }: { view: HierarchyView }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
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
          className={`as-hier__link as-hier__link--${link.kind}`}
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
 * Where a box can be set into a line: a wide, invisible run along each link
 * that can take one, and a "+" in its middle that shows while the pointer is
 * on the line, while a box it touches is picked, or while it has the focus.
 * Kept the same size on screen at any zoom, like the editor's own handles.
 */
function InsertSpots({
  view,
  selectedId,
  onInsert,
  canInsert,
}: {
  view: HierarchyView;
  selectedId: string | null;
  onInsert: (edgeId: string) => void;
  canInsert?: (edgeId: string) => boolean;
}) {
  const zoom = useStore((s: ReactFlowState) => s.transform[2]);
  const spots = view.links.filter((link) => insertable(link, canInsert));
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
          onInsert(edgeId);
        };
        return (
          <g key={link.id} className={`as-hier__spot nopan${near ? " as-hier__spot--near" : ""}`} data-edge={edgeId}>
            <path className="as-hier__spothit" d={hierarchyLinkPath(link)} />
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
          </g>
        );
      })}
    </svg>
  );
}

/**
 * The two arrows off a picked cell, as the editor's quick-add arrows stand
 * off a selected card: above it, a box that leads into it; below it, a box it
 * leads to. Drawn with React Flow's NodeToolbar, so they keep their size at
 * any zoom and stand a fixed screen distance off the cell.
 */
function AddHandles({ cell, onAdd }: { cell: HierarchyCell; onAdd: (id: string, place: HierarchyAddPlace) => void }) {
  const name = cell.label.trim() || cell.kind;
  const places: ReadonlyArray<[HierarchyAddPlace, Position, string]> = [
    ["above", Position.Top, `Add a box above ${name} — one that leads into it`],
    ["below", Position.Bottom, `Add a box below ${name} — one it leads to`],
  ];
  return (
    <>
      {places.map(([place, position, label]) => (
        <NodeToolbar key={place} nodeId={cell.id} isVisible position={position} offset={10} className="as-quick-add as-hier__add nopan nodrag">
          <button
            type="button"
            className={`as-quick-add__btn as-quick-add__btn--${place === "above" ? "top" : "bottom"}`}
            aria-label={label}
            title={label}
            onPointerDown={stop}
            onDoubleClick={stop}
            onKeyDown={stop}
            onClick={(event) => {
              event.stopPropagation();
              onAdd(cell.id, place);
            }}
          >
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path d="M3 8h9.5M8.5 4 12.5 8l-4 4" />
            </svg>
          </button>
        </NodeToolbar>
      ))}
    </>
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
  paneRef,
}: {
  fitKey: string;
  markedId: string | null;
  paneRef?: MutableRefObject<HierarchyPane | null> | undefined;
}) {
  const flow = useReactFlow();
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
  /** The cell drawn picked: the editor's selection, where it is one element of the level. */
  selectedId?: string | null;
  /** A cell was picked with one press, or the empty canvas cleared the pick (null). */
  onSelect?: (id: string | null) => void;
  /**
   * Add a box above the picked cell (one that leads into it) or below it (one
   * it leads to). Given, the picked cell has an arrow for each.
   */
  onAdd?: (id: string, place: HierarchyAddPlace) => void;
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
   * For a host drawing the canvas on its own: the cell whose name field is
   * open (null for none). Absent, the editor's own renaming is followed.
   */
  renamingId?: string | null;
  /** With `renamingId`: the name field closed (null), or asked to open on another cell. */
  onRenamingChange?: (id: string | null) => void;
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
  onSelect,
  onAdd,
  onInsert,
  canInsert,
  onRename,
  renamingId,
  onRenamingChange,
}: HierarchyCanvasProps) {
  const showAll = view.showAll;
  // The host's renaming laid over the editor's, when it says which cell.
  const studio = useStudio();
  const context = useMemo(
    () => (renamingId === undefined ? studio : { ...studio, renamingId, setRenamingId: onRenamingChange ?? (() => {}) }),
    [studio, renamingId, onRenamingChange],
  );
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
            selected: cell.id === selectedId && PICKABLE.has(cell.role),
            onInside,
            onBelow,
            onOpen,
            onOutside,
            ...(onRename ? { onRename } : {}),
          } satisfies CellData,
          draggable: false,
          selectable: false,
          connectable: false,
          deletable: false,
          // The level's frame under everything, a group's under what it holds, the deeper the higher.
          zIndex: cell.role === "boundary" ? 0 : cell.role === "frame" ? 1 + cell.depth : 100 + cell.depth,
        }),
      ),
    [view, markedId, selectedId, onInside, onBelow, onOpen, onOutside, onRename],
  );
  const picked = selectedId ? view.cells.find((c) => c.id === selectedId && PICKABLE.has(c.role)) : undefined;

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
          onNodeClick={
            onCellClick || onSelect
              ? (event, node) => {
                  const cell = (node.data as CellData).cell;
                  if (onSelect && PICKABLE.has(cell.role)) onSelect(cell.id);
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
            <HierarchyLinks view={view} />
            {onInsert ? <InsertSpots view={view} selectedId={picked?.id ?? null} onInsert={onInsert} canInsert={canInsert} /> : null}
          </ViewportPortal>
          {picked && onAdd && ADDABLE.has(picked.role) ? <AddHandles key={picked.id} cell={picked} onAdd={onAdd} /> : null}
          <Pane fitKey={fitKey} markedId={markedId} paneRef={paneRef} />
          {controls ? <Controls showInteractive={false} /> : null}
          {!view.cells.length ? (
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
    </div>
    </StudioContext.Provider>
  );
});

const NO_EDGES: never[] = [];
