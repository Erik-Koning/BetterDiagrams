/**
 * context.ts — ambient state the custom node and edge renderers need.
 *
 * React Flow instantiates node/edge components itself, so they cannot receive
 * the registry as a prop. A context keeps the alternative — stuffing a copy of
 * the registry into every node's `data` — out of the serialised document.
 */
import type { BandChange } from "../contract/chart-edit";
import type { ChartAt } from "../contract/charts";
import type { NodeGate } from "../contract/gates";
import type { LayoutEnds, Notation, LevelSide } from "../contract/schema";
import type { CaptionSide } from "../contract/captions";
import { createContext, useContext, type ReactNode } from "react";
import { createRegistry } from "./create-registry";
import type { ZoneBox } from "../contract/schema";
import type { FieldRef } from "../contract/fields";
import type { ResolvedRegistry } from "./registry-types";
import type { StudioMode } from "./theme";
import type { TaskRollup } from "../contract/tasks";
import type { ResolvedEdgeStyle, ResolvedNodeStyle } from "../contract/style-rules";

/**
 * A mark a host puts on a node that is its own, not the document's — see
 * `nodeDecorations`. Shown on the canvas only: never saved or exported.
 */
export interface NodeDecoration {
  /** Shown in the card's top corner: a short word, a count, an avatar. */
  badge?: ReactNode;
  /** A ring round the node, in any CSS colour. */
  ring?: string;
  /** The badge's tooltip. */
  title?: string;
  /** A class added to the node, for styling of the host's own. */
  className?: string;
}

export interface StudioContextValue {
  registry: ResolvedRegistry;
  /** The host's marks, by document node id — see `NodeDecoration`. */
  nodeDecorations?: Readonly<Record<string, NodeDecoration>>;
  /** Editing is disabled; renderers hide affordances and block inline edits. */
  readOnly: boolean;
  /**
   * The presentation mode (see `StudioMode`). Renderers read it for the few
   * things a stylesheet cannot decide — an SVG icon's pixel size, a gradient
   * definition — and never for behaviour: both modes have every capability.
   */
  mode: StudioMode;
  /**
   * Active tag filter. Nodes carrying none of these tags render dimmed —
   * dimmed, never hidden, so the filter is purely presentational and can't
   * interact with what persists.
   */
  tagFilter: string[];
  /**
   * Render each node's owning-team badge. A view preference like the tag
   * filter — presentational only, so hiding badges can't touch what persists.
   */
  showTeams: boolean;
  /** Mark lines with how many of their threats are open (`settings.threats`). Absent means they are. */
  showThreats?: boolean;
  /**
   * Hang the assignees' name tabs under each task card — the document's
   * `settings.assignees` (or a read-only viewer's own say on it). Hidden, a
   * card with a team still shows the team's badge. Absent means shown.
   */
  showAssignees?: boolean;
  /**
   * Boxes grow to show their whole names (`settings.nodeLabels`), so a card's
   * resize handle stops where its name would be cut off. Absent means yes.
   */
  fitNames?: boolean;
  /** Each work item's open gates (gates.ts) — what its bubble names. */
  gated?: ReadonlyMap<string, readonly NodeGate[]>;
  /** Open the chooser for a node's links (more than one: `url` and `links`). */
  openLinks?: (nodeId: string) => void;
  /** Who is editing, for "Confirmed by Ana" on a gate. */
  currentUser?: string;
  /** A data field's name in words: the document's label for it, else the key's. */
  fieldLabelOf?: (key: string) => string;
  /**
   * Render the ↗ link affix on nodes that carry a `url`. The same kind of
   * view preference as the team badges: the links stay in the document, so
   * exports and the inspector still have them — only the canvas stops
   * wearing them, which a hundred imported tables can be glad of.
   */
  showLinks: boolean;
  /**
   * Ask the editor to record the current state — an undo point plus onChange.
   * Node renderers mutate state directly via updateNodeData/setNodes (inline
   * annotation editing, polygon vertex drags, resizes); without calling this
   * afterwards those edits are invisible to undo and to a controlled host
   * until some unrelated action commits.
   */
  /**
   * `moved` names boxes the edit moved or resized, so that right-angle
   * connectors routed to where they were are routed again in the same step.
   */
  requestCommit: (coalesce?: string, moved?: readonly string[]) => void;
  /**
   * Zone-resize gesture, two-phase because the editor derives the document
   * every drag frame and re-judges zone membership against the mid-drag box:
   * `begin` captures the membership to scale, `end` scales those members
   * proportionally into the new box and commits once.
   */
  beginZoneResize: (zoneId: string, box: ZoneBox) => void;
  endZoneResize: (zoneId: string, box: ZoneBox) => void;
  /**
   * Present when the host supports cross-file navigation. A node whose `url`
   * uses the `file:` prefix renders its ↗ affix as a jump to that file
   * (resolved by the host — id first, then name) instead of a browser link.
   */
  navigateFile?: (ref: string) => void;
  /**
   * The drill-in position: null at the root level (C1), else the focused
   * node and how deep it sits. Renderers use it to suppress affordances that
   * would corrupt a scoped view (a chip's expand toggle) and to label levels.
   */
  focus: { id: string; depth: number } | null;
  /** Step one level into a node — the drill badge and double-click land here. */
  drillInto: (id: string, tip?: boolean) => void;
  /** Draw an element open with its parts in it, or closed again as one box. */
  toggleOpen: (id: string) => void;
  /** Add, name, order or remove a chart's columns or rows; its boxes go along. */
  changeChartBands: (chartId: string, which: "x" | "y", change: BandChange) => void;
  /** Put a new box on a chart, worth this, ready to be named. */
  addOnChart: (chartId: string, at: ChartAt, point: { x: number; y: number }) => void;
  /** Jump to the level that shows a node — a ghost's "go to definition". */
  navigateToNode: (id: string) => void;
  /**
   * Direct-child counts by DOCUMENT node id — the drill badge's number.
   * Computed from the document, not the canvas, so a card's hidden detail
   * still counts.
   */
  childCounts: ReadonlyMap<string, number>;
  /**
   * The side a glyph's name is drawn on, for the glyphs whose name is not
   * simply under the mark (`captionSides`): a line leaves by the bottom, so
   * the name stands clear of it.
   */
  captionSides?: ReadonlyMap<string, CaptionSide>;
  /** What a method numbers each box, by its id on the canvas (`methodNumbers`): an IDEF0 function's A1, a process's 1.1. */
  numbers?: ReadonlyMap<string, string>;
  /**
   * Make icons a size — nodes that are their icon alone (a person, a
   * device), by document id — as one edit, each kept on its centre. What the
   * inspector's size buttons call; dragging a corner does the same freely.
   */
  resizeIcons?: (ids: readonly string[], size: number) => void;
  /**
   * The element whose NAME is open for editing on the canvas, or null.
   *
   * Renaming needed a gesture of its own: double-click is the drill gesture
   * and worth keeping (it is how an empty level is started), so F2 — and
   * Enter on a single selection — opens the name in place instead. Held here
   * rather than in each renderer because the trigger is a keystroke the
   * studio owns and the field belongs to the node.
   */
  renamingId: string | null;
  setRenamingId: (id: string | null) => void;
  /**
   * Name what stands beside a level's frame and add more like it: one for each
   * of `names`, or one still to be named when there are none.
   */
  addMoreLike?: ((id: string, name: string, names: string[]) => void) | undefined;
  /** Show everything on a crowded side of a level seen compact, or only what is joined most again. */
  openLevelSide?: ((side: LevelSide, open: boolean) => void) | undefined;
  /**
   * What a topic of a mind map or a fishbone does for itself: takes a name, a
   * key pressed while it is typed, and more like it. Absent where the canvas
   * can't be edited.
   */
  topics?:
    | {
        rename: (id: string, label: string) => void;
        named: (id: string, key: "enter" | "tab" | "shift-tab") => void;
        more: (id: string, name: string, names: readonly string[]) => void;
      }
    | undefined;
  /** Fold or unfold what is under a topic: in the document, or for a reader in what they see of it. */
  foldTopic?: ((id: string) => void) | undefined;
  /**
   * Say something in the editor's status strip.
   *
   * Renderers need it for the gestures they own: a refused bend, a drop that
   * did nothing. A gesture that silently declines reads as the editor being
   * broken, which is worse than the limit it is enforcing.
   */
  showToast: (message: string) => void;
  /**
   * A field row was clicked or right-clicked. Present when the editor offers
   * a field menu; absent, rows stay inert. Renderers report where the press
   * landed so the menu can open there.
   */
  onFieldClick?: (ref: FieldRef, at: { clientX: number; clientY: number }) => void;
  /** `fieldKey`s of the pinned fields — a pinned row wears a mark; a pinned TABLE (no field) marks the card. */
  pinnedFields: ReadonlySet<string>;
  /** `fieldKey`s of the rows the reader was just taken to — a search hit, a pin chip, or both halves of a followed reference. */
  highlightFields: ReadonlySet<string>;
  /**
   * When set, every node NOT in it renders dimmed — the path panel's
   * "outside the reachable set" view. Presentational like the tag filter
   * (dimmed, never hidden), and combined with it.
   */
  dimmedIds: ReadonlySet<string> | null;
  /**
   * A colour per node id — the Model structure panel's "Colour tables by
   * domain". A display pass only: the card wears an outline in it; nothing
   * reaches the document. Absent or null, no card is outlined.
   */
  domainTint?: ReadonlyMap<string, string> | null;
  /**
   * Open tasks waiting on open tasks, each mapped to the ids of the tasks it
   * waits on — `blockedTasks` over the whole document, so a task blocked by
   * work on another level still says so. Absent, no card is blocked.
   */
  blockedIds?: ReadonlyMap<string, readonly string[]>;
  /** The states every task shares (`settings.taskStates`); absent means the default pair. */
  taskStates?: readonly string[];
  /** A task's current label by document id — for naming blockers. Stable. */
  taskLabelOf?: (id: string) => string;
  /** Work past its date and unfinished — a task due, a milestone not reached. */
  overdueIds?: ReadonlySet<string>;
  /** Laid out by date, under a ruler that says the year: a short card's dates can leave it out. */
  ruled?: boolean;
  /** On a roadmap, the dates a task gets where one or both of its sides were put (x, as the node's own is); null anywhere else. */
  stretchDates?: (id: string, sides: { left?: number; right?: number }) => { date?: string; startDate?: string } | null;
  /** Today as `YYYY-MM-DD`, turning over at midnight — what a date chip is late against. */
  today?: string;
  /** Milestones reached: everything feeding them is done. */
  reachedIds?: ReadonlySet<string>;
  /** Containers holding tasks, by id: their progress against any capacity. */
  rollups?: ReadonlyMap<string, TaskRollup>;
  /**
   * The View menu's task filter, as the tasks it keeps: every other task
   * card recedes. Null (no filter) keeps them all.
   */
  taskFilterIds?: ReadonlySet<string> | null;
  /**
   * A person's colour, as a CSS colour — assigned across the whole plan so
   * two people never share one (see `assigneeSwatches`). Absent, a name
   * falls back to its own preferred slot.
   */
  assigneeColorOf?: (name: string) => string;
  /**
   * While a person is hovered in the People legend: the ids of their tasks.
   * Every OTHER task card recedes; other nodes and the lines are left alone.
   */
  personPreview?: ReadonlySet<string> | null;
  /**
   * Whether `dimmedIds` currently comes from a person focused in the People
   * legend — whose mute drains a card's colour, not just its detail.
   */
  personFocus?: boolean;
  /**
   * How a line's ends draw their cardinality — the document's
   * `settings.notation`, "both" when it says nothing. See `NOTATIONS`.
   */
  notation: Notation;
  /** Whether lines that meet one side of a box stand together, however wide it is: `settings.layout.ends`. */
  sharedEnds?: LayoutEnds;
  /**
   * What the style rules (`settings.styleRules`, then the host's) add up to,
   * by document node id. Absent or missing an id: the node looks as it would.
   */
  ruleStyles?: ReadonlyMap<string, ResolvedNodeStyle>;
  /** The same for lines, by document edge id. */
  ruleEdgeStyles?: ReadonlyMap<string, ResolvedEdgeStyle>;
}

const FALLBACK: StudioContextValue = {
  registry: createRegistry(),
  readOnly: false,
  mode: "technical",
  tagFilter: [],
  showTeams: true,
  showAssignees: true,
  showLinks: true,
  requestCommit: () => {},
  beginZoneResize: () => {},
  endZoneResize: () => {},
  focus: null,
  drillInto: () => {},
  toggleOpen: () => {},
  changeChartBands: () => {},
  addOnChart: () => {},
  navigateToNode: () => {},
  childCounts: new Map(),
  renamingId: null,
  setRenamingId: () => {},
  showToast: () => {},
  pinnedFields: new Set(),
  highlightFields: new Set(),
  dimmedIds: null,
  notation: "both",
};

export const StudioContext = createContext<StudioContextValue>(FALLBACK);

export function useStudio(): StudioContextValue {
  return useContext(StudioContext);
}
