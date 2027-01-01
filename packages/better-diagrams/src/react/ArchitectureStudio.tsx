/**
 * ArchitectureStudio.tsx — the editor component.
 *
 * Integration contract:
 *   - Controlled with `value` + `onChange`, or uncontrolled with `defaultValue`.
 *   - Sizes to its parent box. The host decides whether it is a full page or a
 *     panel; the component never assumes the viewport.
 *   - Every visual is registry- and token-driven, so extending it does not
 *     require forking it.
 *   - No network calls unless the host supplies `generate`.
 */
import {
  Fragment,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type Ref,
} from "react";
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  ControlButton,
  Controls,
  NodeChangeset,
  SelectionMode,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  ViewportPortal,
  getViewportForBounds,
  useEdgesState,
  useNodesState,
  useReactFlow,
  useReactFlowStoreApi,
  useViewportStore,
  type Connection,
  type FitViewOptions,
  type Edge,
  type EdgeChangeset,
  type MiniMapProps,
  type Node,
  type OnConnectEnd,
  type OnSelectionChangeParams,
} from "@xyflow/react";

import {
  COLLAPSED_EDGE_PREFIX,
  GHOST_NODE_PREFIX,
  DEFAULT_ZONE_OPACITY,
  EDGE_Z_INDEX,
  BOUNDARY_NODE_PREFIX,
  LEAF_Z_INDEX,
  EDGE_COLOR_HEX,
  EDGE_DASH,
  EMPTY_TEMPLATE,
  DEFAULT_FONT_SIZE,
  fieldsBoxHeight,
  isGlyphKind,
  KIND_DEFAULT_SIZE,
  absolutePosition,
  activeScenario,
  assignZonesByGeometry,
  foldedContainers,
  snapNodesIntoZones,
  fromReactFlow,
  fromZoneNodeId,
  ghostSourceId,
  isBoundaryNodeId,
  isCollapsedEdgeId,
  isGhostEdgeId,
  isGhostNodeId,
  isZoneNodeId,
  resolveRouting,
  scaleZoneMembers,
  setAllZoneProviders,
  templateBounds,
  templateProviders,
  toReactFlow,
  toZoneNodeId,
  validateTemplate,
  ZONE_DRAG_HANDLE,
  visibleElements,
  type DiagramEdgeData,
  type DiagramEdge,
  type DiagramNode,
  type DiagramNodeData,
  type C4Level,
  type DiagramTemplate,
  type EdgeRouting,
  type ArrangeMode,
  type DirectedPreferences,
  type LayoutPreferences,
  type LevelSide,
  type ViewNode,
  type Notation,
  type GroupContents,
  BOUNDARY_VIEWS,
  type BoundaryView,
  type DiagramSettings,
  type PartsTogether,
  type ShadeSettings,
  type AssigneeDisplay,
  type NodeLabelMode,
  type NodeField,
  type VersionTagPosition,
  type ZoneBox,
  type ZoneNodeData,
  TAKES_MARKS,
  canSitOn,
} from "../contract/schema";
import { captionSides, type CaptionSide } from "../contract/captions";
import { isGlyphShape } from "../contract/shapes";
import { pinnedSides, type Box as EdgeBox } from "../contract/geometry";
import { pathColor, type DiagramPath } from "../contract/paths";
import { applyOutsideView, applyPathView, buildPathGlowIndex, canvasStandIns, documentEdgeId, documentNodeId, keptOnCanvas, representatives, transientPathColors } from "./path-view";
import { FieldPathPanel } from "./FieldPathPanel";
import { computeRouteView, litRoutes, ROUTE_CAP, structureSignature, type RouteView } from "./field-routes";
import { ReferencePanel } from "./ReferencePanel";
import { walkToPath } from "../contract/graph";
import {
  zoneAt,
  type DiagramZone,
} from "../contract/zones";
import { crowdedLevel, readsWhole, type CrowdedLevel } from "../contract/crowded";
import { lintIgnored } from "../contract/lint-ignore";
import { lintTemplate, type LintFinding } from "../contract/lint";
import { applyLintFix } from "../contract/lint-fix";
import { around, showBox } from "./show-box";
import { CHECKS_MENU_CAP, fixDone } from "./ChecksPanel";
import { templateReplyLosses } from "../contract/reply-losses";
import { diffTemplates, nodeMoves, type NodeMove, type TemplateDiff } from "../contract/diff";
import { setTaskState, setTaskStates, taskState, taskStateChanges, taskStatesOf } from "../contract/task-states";
import { gatedWork, type NodeGate } from "../contract/gates";
import { hasThreats, listThreats, threatLegend, threatMarks, threatRowMembers, withThreatBadges, type ThreatDisplay } from "../contract/threats";
import { guardPersonFields, MAX_EVENTS, stateAt, stateEvents, type StateEvent } from "../contract/events";
import {
  dataFieldLabel,
  looksTitle,
  styleLegend,
  styleRuleMatches,
  validateStyleRules,
  type DocumentDataField,
  type StyleRuleInput,
  type StyleRuleMatches,
} from "../contract/style-rules";
import { styleMatchesKey } from "./rule-style";
import { applyHistoryView, HistoryBar } from "./history-view";
import { titleFitWidth } from "../contract/fit-labels";
import { isProcessKind, LANE_KINDS } from "../contract/schema";
import { insertOnLine } from "../contract/insert-on-line";
import { layoutGaps } from "../contract/arrange";
import { lineInsertChoices } from "./line-insert";
import { LinkChooser } from "./link-chooser";
import {
  openingCursor,
  templateTimeline,
  timelineView,
  type DiagramDate,
  type TimelineFutureMode,
  type TimelineView,
} from "../contract/timeline";
import {
  countStateCombos,
  materializeCombo,
  templateStateAxes,
} from "../contract/states";
import { focusPath, levelAbsentees, levelOwnLines, levelSides, levelView, liftScopedReactFlow, scopedView } from "../contract/scope";
import { C4_LEVEL_NAMES, ICON_KIND, ACTOR_KIND, drillDepth, levelLabelAt, setTopLevel, topLevel } from "../contract/c4";
import { endBadgeSwatch } from "../contract/line-ends";
import { setLegendMeaning, setLegendSymbols, symbolKey, symbolKeySize, symbolsShown } from "../contract/legend";
import { DiffCanvas } from "./DiffCanvas";
import { isNumberTable } from "../contract/import/numbers-csv";
import { addHotspotNumber, hotspotCsv, hotspotView, setHotspotValue, type HotspotOptions } from "../contract/hotspots";
import { documentNumbers, lowIsWorseFor, numberLabel, togetherFor } from "../contract/numbers";
import { shadeLegend, shadeMarks, shadeRowMembers, withShade } from "../contract/shade";
import { HotspotsView } from "./HotspotsView";
import { HierarchyCanvas, actorKindsOf, hierarchyRowSiblings, type HierarchyAddPlace, type HierarchyPane, type StudioView } from "./HierarchyCanvas";
import { hierarchyView } from "../contract/hierarchy";
import { useHierarchyBuilding } from "./use-hierarchy-building";
import { HierarchyBuildSection, HierarchyInspectorSize, HierarchyMultiSection } from "./HierarchyInspector";
import { claimKeyboard, controlOwnsKey, isMac, isTypingTarget, ownsKeyboard as ownsKeyboardOf, releaseKeyboard } from "./keys";
import {
  FileMenu,
  Breadcrumbs,
  Modal,
  ShortcutsModal,
  InspectorBar,
  InspectorSection,
  RelationSwatch,
  KindSwatch,
  LineSwatch,
  BadgeSwatch,
  LegendMeaning,
  LegendTitle,
  RuleSwatch,
  TimelineScrubber,
  ToolbarMenu,
  ToolPicker,
  VersionTagChip,
  handOffImportReport,
  ImportNotesBar,
  takeImportReport,
  LINK_FILE_HINT,
  NEW_FILE_HINT,
  copyNote,
  type CanvasTool,
  type HostHistory,
  type ImportReport,
  type StudioFile,
  type StudioFileInit,
} from "./chrome";
import { UiIcon } from "./ui-icons";
import { DRAG_THRESHOLD, useMarqueeSelect, useZonesWholeInBand } from "./marquee";
import { useLineSweep } from "./line-sweep";
import {
  WelcomeModal,
  clearWelcomeSuppression,
  suppressNextWelcome,
  welcomeSuppressed,
} from "./WelcomeModal";
import { buildArchitectureLint } from "./schema-lint";
import { fanOutResize, fittedWrappedBox } from "./resize";
import { attachedPoint, type AttachedTo } from "../contract/attached";
import { BUILTIN_ICON_PATHS, SvgIcon } from "./icons";
import { edgeUnder, slidAlong, strayMarks, withAttachedMarks } from "./attached-marks";
import { NestingModal } from "./NestingModal";
import { closeToCard, inlineContents, nestContents, openInPlace, putInside, ungroup } from "../contract/nesting";
import { cardKindOf, frameKindOf } from "../contract/open-frames";
import { removeElements } from "../contract/edit";
import { parseLlmTemplateReport, validateTemplateReport, type ValidationReport } from "../contract/validation-report";
import { importFolder } from "../contract/folder";
import { buildFieldIndex, fieldKey, fieldRecords, hasField, keyFields, keyReferences, referencedKey, referencesTo, sameFieldRef, searchFields, type FieldRef, type FieldTarget, type KeyLink, type Pin } from "../contract/fields";
import { keyCoverage, marginalGains, minimalKeyCover, storesFields, type CoverageScope } from "../contract/coverage";
import { ANALYSIS_KIND_LABEL, analysisDrift, analysisId, type SavedAnalysis, type SavedAnalysisBody, type SavedAnalysisKind } from "../contract/analyses";
import { readAnalysis } from "./saved-analyses";
import { SaveAnalysisDialog, SavedAnalysesMenu } from "./SavedAnalyses";
import { importOpenLineage, mergeLineage } from "../contract/lineage";
import { LineageOverlay, type OverlayLink } from "./LineageOverlay";
import { LINEAGE_ROW, lineageLegend, lineageTables, MAX_LINEAGE_DRAWN, type LineageDisplay } from "../contract/lineage-lines";
import { legendCorner, type LegendCorner, type ScreenRect } from "./legend-corner";
import { importDbt, isDbtManifest } from "../contract/import/dbt";
import type { SchemaImport } from "../contract/import/table-model";
import { CoveragePanel } from "./CoveragePanel";
import { fieldUsage, searchFieldUsage, usageCoverage } from "../contract/key-usage";
import { KeyUsagePanel } from "./KeyUsagePanel";
import { AiModelSelect, pickedAiModel } from "./ai-model-select";
import { useAnalysisSidebar, type AnalysisMask, type AnalysisState } from "./analysis-sidebar";
import { ContextMapControls, DirectedControls, type LayoutPatch } from "./LayoutPanel";
import { arrangeOffer, openedOver, rememberAnswer, wasAnswered, type ArrangeOffer } from "./arrange-offer";
import { routeSql } from "../contract/route-sql";
import {
  DEPENDENCY_RELATION,
  MILESTONE_KIND,
  TASK_KIND,
  blockedTasks,
  daysText,
  dependencyOf,
  hasAssigneeStrip,
  isStarted,
  isWorkItem,
  overdueWork,
  planProgress,
  readyTasks,
  rollupFraction,
  rollupLabel,
  taskAssignees,
  taskChanges,
  taskRollups,
  taskWorkload,
  workDone,
  type PlanBaseline,
  type TaskAssignee,
  type TaskDocument,
} from "../contract/tasks";
import { assigneeSwatch, assigneeSwatches, swatchColor } from "./shapes";
import { CapacityModal } from "./CapacityModal";
import { HtmlSettingsModal, htmlSettingsSummary, sameHtmlSettings, withHtmlSettings, type HtmlSettings } from "./HtmlSettingsModal";
import { FieldGridModal } from "./FieldGridModal";
import { copyText } from "./copy-text";
import { PinStrip } from "./FieldPins";
import { HighlightBar, nameList, type HighlightItem } from "./HighlightBar";
import { CLOUD_PROVIDER_IDS } from "../contract/cloud";
import {
  cloudOptionsFor,
  cloudResourceOptions,
  methodOptionsFor,
  promptForCloudSelection,
  referencedProviders,
  usedCloudResources,
  type PromptScopeOptions,
} from "./template-prompt";
import { hasOverlaps, type LayoutOptions } from "../contract/layout";
import { arrangeAsSaid } from "../contract/ask-arrange";
import { SketchError } from "../contract/sketch";
import { AskArrangeModal, type ArrangementPick } from "./AskArrangeModal";
import { contextMapHub } from "../contract/context-map";
import { isFunctionLevel } from "../contract/function-model";
import { methodNumbers } from "../contract/method-numbers";
import { rerouteAfterMove, restyleLines } from "../contract/route-lines";
import { arrangeSelection, straightenLines, type LayoutCandidate } from "../contract/arrange";
import { baselineMarks, besideDates, dependencySidesPatch, hasRoadmapWork, isRoadmap, roadmapAxisOf, roadmapDragPatch, roadmapStretchPatch, settleRoadmap, unscheduledEdge } from "../contract/roadmap";
import { clearBaseline, criticalPath, hasBaseline, moveLaterWork, planSchedule, planStatus, planStatusWords, setBaseline, workStatusText, type CriticalPath } from "../contract/schedule";
import { chartSize, hasCharts, isBanded, isChartKind, type ChartAt, type ChartAxes } from "../contract/charts";
import { isBranch, isTopicKind, placedNowhere, teamKey, topicsOf, treeStyleOf } from "../contract/trees";
import { TREE_STARTERS, TREE_STYLE_NAMES, foldTopics, treeHolding, treeWords } from "../contract/tree-edit";
import { roomForTrees } from "../contract/tree-room";
import { CHART_STARTERS, changeBands, chartFromLanes, roomForCharts, wardleyLanes, type BandChange } from "../contract/chart-edit";
import { collapseJunctions, junctionTables } from "../contract/junctions";
import {
  PRESENTATION_FORMAT,
  mergeTemplate,
  splitTemplate,
  validatePresentation,
} from "../contract/presentation";
import { buildSequencePrompt, parseLlmSequence } from "../contract/sequence";
import { OPENS, OPENS_SAID, otherFormat } from "./read-in";
import { NUMBER_FILES, useNumbersIn } from "./use-numbers-in";
import { useReadIn } from "./use-read-in";
import { layoutIfUnpositioned, readArchitectureText } from "./welcome-parse";
import { ArrangingVeil } from "./Arranging";
import { placeQuickly, type ArrangeJob, type ArrangeResult } from "./arrange-jobs";
import { useArranger, type CalledOff } from "./use-arranger";
import {
  copyFragment,
  duplicateWithConnections,
  parseFragment,
  pasteFragment,
} from "../contract/clipboard";
import { createRegistry } from "./create-registry";
import { BUILTIN_EXPORTERS, renderTemplateToCanvas, renderTemplateToSvg } from "./exporters";
import { exportMenuRows } from "./export-menu";
import { ExportStatesModal, type ExportStatesChoice } from "./ExportStatesModal";
import { runStateExport, type StateExportFormat } from "./state-export";
import type { ExportResult, RegistryExtensions, ResolvedRegistry } from "./registry-types";
import { NothingToExport, everyRelation, iconArt, kindDef, knowsKind, providerDef, documentOptions, relationDef, zoneInk } from "./registry-types";
import { loadIconImages } from "./svg-icon";
import { relationDressing, relationTurned, sidesMeant } from "../contract/relations";
import { methodRelationFor, methodsNamedIn, referencedMethods } from "../contract/methods";
import { CANVAS_NODE_TYPES } from "./BoundaryNodes";
import { levelCardSide } from "../contract/boundary-views";
import { QuickAddHandles } from "./QuickAddHandles";
import { RoadmapBackdrop, RoadmapBaselines, RoadmapRuler } from "./RoadmapChrome";
import { addBeside, containerInk, type QuickAddSide } from "./quick-add";
import { EDGE_TYPES } from "./edges";
import { topDropTarget } from "./dangling";
import { drawnFrames } from "../contract/schema";
import { wayOut } from "../contract/through";
import { BOUNDARY_VIEW_TEXT, LevelAbsent, LevelAddControls, LevelPickBar, LevelPlaceControl, levelSideText } from "./LevelControls";
import { levelDrift, useLevelAdding, type LevelPick } from "./use-level-adding";
import { useTreeEditing } from "./use-tree-editing";
import { lookup } from "../contract/lookup";
import { addOutside, clearLevelPlaces, dropOnLevel, leaveLevel, levelSidesOf, linesBetween, setLevelSide, showOnLevel, showOnLevelAbove, sideOfFrame, unjoinedBy } from "../contract/level-edit";
import { StudioContext, type NodeDecoration } from "./context";
import { useToday } from "./today";
import {
  modeClassName,
  modeLayoutOptions,
  paletteFromTheme,
  resolveStudioMode,
  colorSchemeOf,
  themeToStyle,
  useResolvedTheme,
  type ColorSchemeSetting,
  type StudioMode,
  type ThemeInput,
} from "./theme";
import { STUDIO_CONTROLS, resolveControls, type StudioControlsInput } from "./controls";
import { legendSections, type LegendSection } from "./legend-sections";
import { useHistory, type Snapshot } from "./history";
import {
  buildRefineMessage,
  CHAT_REPLY_RULE,
  replyNote,
  type AiModelOption,
  type DiagramGenerator,
  type GenerateTurn,
} from "../contract/llm";
import { isNodeLocked, type AlignMode, type EdgePatch, type NodePatch, type PatchOptions, type StudioDataField } from "./studio-shared";
import { ContextItem, EdgeInspector, endPatch, MultiInspector, NodeInspector, WayOutRow, ZoneInspector } from "./studio-inspectors";
import { ThreatsEditor } from "./threats-ui";
import {
  documentSelection,
  withMetaTitle,
  registryKinds,
  FIT_MARGIN,
  FIT_MARGIN_WIDE,
  viewSignatureOf,
  documentNodeOf,
  prunePins,
  clampMenu,
  pruneFocusStack,
  decorateLevel,
  drawnForReader,
  freeSpot,
  isBundleEdge,
  shownFrom,
  applyTimelineView,
  canvasBoxes,
  drawsSizes,
  drawsTrees,
  topicsPicked,
  sameCharts,
  sortByDepth,
} from "./studio-utils";

// Module-level so the object identity is stable across renders — React Flow
// stores it and would churn on a fresh literal every pass. See EDGE_Z_INDEX
// for the layering bands this pins edges into.
const DEFAULT_EDGE_OPTIONS = { zIndex: EDGE_Z_INDEX };

/**
 * How far a selected node floats above the rest. Bigger than every stacking
 * band put together, so the node under the pointer is always the visible one
 * — a lift of one band would only reach the things nested on top of it.
 */
const SELECT_ELEVATION = 100_000;

/** The words a toast ends with when what it reports can be undone: an Undo button stands for them. */
const UNDO_HINT = /\s*·\s*(?:⌘Z|Ctrl\+Z) to undo$/;
/** A stable empty list, so a path-less document does not re-run every memo keyed on it. */
const EMPTY_PATHS: readonly DiagramPath[] = [];
const EMPTY_ANALYSES: readonly SavedAnalysis[] = [];

/**
 * How far a SELECTED edge floats — above a selected node, so its endpoint and
 * waypoint handles are the topmost thing under the pointer while it is the
 * element being worked on.
 */
const SELECTED_EDGE_ELEVATION = SELECT_ELEVATION * 2;

/**
 * How far Fit will zoom in. A few boxes blown up to fill the window read as a poster
 * rather than a diagram, and each one fitted at a different scale from the last.
 */
const FIT_MAX_ZOOM = 1.25;
/** No folds stepped into: one array, so a level without any keeps its identity. */
const NO_FOLDS: readonly string[] = [];
const NO_TOPICS: ReadonlyMap<string, boolean> = new Map();
/** The margin a fit leaves: a share of the view, or that with one side given in pixels. */
type FitPadding = NonNullable<FitViewOptions["padding"]>;
/** The strip along an open frame's top with its name on it, and the one a roadmap's ruler takes. */
const FRAME_NAME_HEIGHT = 34;
const RULER_BAND = 26;
/** A canvas narrower than this has no room to give the legend; the fit ignores it. */
const KEY_RESERVE_MIN_CANVAS = 720;
/** As far out as the canvas zooms, fitted or by hand. */
const FIT_MIN_ZOOM = 0.15;
/** Room kept round a line that reaches past the boxes, when the view is fitted to it. */
const FIT_LINE_MARGIN = 16;

/** How close an edge has to come to a neighbour's before the guide catches. */
const ALIGN_TOL = 6;

/** No row marked — one shared empty set, so an unchanged "nothing" never re-renders the rows. */
const NO_FIELDS: ReadonlySet<string> = new Set();

// ─── Props ───────────────────────────────────────────────────────────────────

export interface StudioSlotContext {
  /** The diagram as it stands, ready to persist. */
  template: DiagramTemplate;
  registry: ResolvedRegistry;
  /** Replace the whole document (adds an undo point). */
  setTemplate: (next: DiagramTemplate) => void;
  /** The drill-in stack, root first — empty at the top level. */
  focus: string[];
  /** Drill to a level; see {@link StudioHandle.drillTo}. */
  drillTo: (stack: readonly string[]) => void;
  /** Ids of the document paths currently lit. */
  activePaths: string[];
  /** Light exactly these document paths; see {@link StudioHandle.setActivePaths}. */
  setActivePaths: (ids: readonly string[]) => void;
  /** The pinned fields and tables; see {@link StudioHandle.getPins}. */
  pins: Pin[];
  setPins: (refs: readonly Pin[]) => void;
  /** The keys the coverage panel is scoring; see {@link StudioHandle.getCoverageKeys}. */
  coverageKeys: FieldRef[];
  setCoverageKeys: (refs: readonly FieldRef[]) => void;
  /** The field names the key-usage panel is scoring; see {@link StudioHandle.getUsageKeys}. */
  usageKeys: string[];
  setUsageKeys: (names: readonly string[]) => void;
}

/**
 * What a host reaches through the component's `ref`: the two pieces of VIEW
 * state the editor keeps outside the document — where the reader is drilled
 * in, and which paths are lit — as reads and writes. Neither is content: a
 * drill never enters undo or `onChange`, and lighting a path stores nothing.
 * Mirror them with `onFocusChange` / `onActivePathsChange` when the host
 * wants to render its own breadcrumbs or path list.
 */
/** How `StudioHandle.update` applies an edit. */
export interface StudioUpdateOptions {
  /** Fit the view to the whole level afterwards. Default false: the view stays where the person left it. */
  fit?: boolean;
}

/** Where the canvas is looking: the pan in screen pixels and the zoom (1 is actual size). */
export interface StudioViewport {
  x: number;
  y: number;
  zoom: number;
}

/** What `onTaskDoneChange` says beyond the task and its new state. */
export interface TaskStateChangeDetail {
  /** The state the task was in before. */
  previous: string;
  /** Whether the new state is the task's last — it now counts as done. */
  done: boolean;
  /** Every state the task can be in, in order (see `taskStatesOf`). */
  states: string[];
  /** The task as the document now holds it. */
  node: DiagramNode;
}

/** A connection someone is drawing, as `isValidConnection` is asked about it: the document ids of its two ends. */
export interface StudioConnection {
  source: string;
  target: string;
}

/** What was right-clicked, as `contextMenuItems` is asked about it. */
export interface StudioMenuTarget {
  /** What the pointer was on; "pane" is the empty canvas. */
  kind: "node" | "edge" | "zone" | "pane";
  /** What the menu acts on: the selection, which a right-click on something outside it replaces. */
  selection: StudioSelection;
  template: DiagramTemplate;
}

/** A row a host adds to the right-click menu. */
export interface StudioMenuItem {
  label: string;
  /** Quiet text at the row's right edge: a shortcut, a count. */
  hint?: string;
  /** Drawn as a destructive action. */
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export interface StudioHandle {
  // ── The document ──
  /** The document as it stands now — what `onChange` last reported. */
  getTemplate: () => DiagramTemplate;
  /**
   * Edit the document from outside as ONE undo step, exactly as an edit on
   * the canvas lands: validated against the registry, redrawn, reported
   * through `onChange`. Pass the next document, or a function of the current
   * one — the contract's edit helpers fit straight in:
   *
   *   studio.update((doc) => addNode(doc, { label: "Cache", kind: "database" }));
   *
   * Returns the document as applied and what validation repaired in the
   * edit (see `validateTemplateReport`) — an edge to a typo'd id is listed,
   * not silently lost. Selection and the drill level carry over for
   * everything that still exists. When `onBeforeChange` refuses the edit,
   * the document returned is the one that was there before.
   */
  update: (
    edit: DiagramTemplate | ((current: DiagramTemplate) => DiagramTemplate),
    options?: StudioUpdateOptions,
  ) => ValidationReport;
  /**
   * The state a task is in — "notDone" or "done" unless the document or the
   * task names its own (`settings.taskStates`, `node.states`). Undefined
   * when the document holds no task by that id.
   */
  getTaskState: (nodeId: string) => string | undefined;
  /**
   * Move a task to a state, as one undo step — what ticking its corner check
   * does for the last state. Reported through `onChange` and
   * `onTaskDoneChange` like any other edit. Returns false, and changes
   * nothing, when there is no such task, the state isn't one of its own, or
   * `onBeforeChange` refused the change.
   */
  setTaskState: (nodeId: string, state: string) => boolean;
  /** Step back through the undo history; false when there was nothing to undo, or the editor is read-only. */
  undo: () => boolean;
  /** Step forward again; false when there was nothing to redo, or the editor is read-only. */
  redo: () => boolean;
  canUndo: () => boolean;
  canRedo: () => boolean;
  /** The canvas selection in document ids — what `onSelectionChange` reports. */
  getSelection: () => StudioSelection;
  /**
   * Select exactly these elements on the level showing now; everything else
   * is deselected. Ids this level doesn't draw are ignored — `navigateTo`
   * goes to another level first.
   */
  select: (selection: Partial<StudioSelection>) => void;
  /**
   * Fit the view to these nodes, or to the whole level when none are given.
   * Ids this level doesn't draw are ignored, as by `select`; when none of
   * them is drawn the view stays where it is.
   */
  fitView: (nodeIds?: readonly string[]) => void;
  /** Where the canvas is looking now — to keep, and hand back to `setViewport` later. */
  getViewport: () => StudioViewport;
  /** Look somewhere else: a pan and a zoom, animated over `duration` ms when given. */
  setViewport: (viewport: StudioViewport, options?: { duration?: number }) => void;

  // ── The view ──
  /** The drill-in stack, root first — empty at the top level. */
  getFocus: () => string[];
  /**
   * Drill to a level, given as the stack of node ids from the root down
   * (`[]` for the top). The deepest id the document knows names the level
   * and its real ancestry becomes the stack, so the breadcrumbs never show
   * a chain that isn't one. Fits the view to the new level. Ignored while
   * compare mode owns the canvas.
   */
  drillTo: (stack: readonly string[]) => void;
  /** Drill to the level that shows a node, then select and centre it. */
  navigateTo: (id: string) => void;
  /** Which way the level is drawn: `"diagram"`, `"hierarchy"` or `"hotspots"`. */
  getView: () => StudioView;
  /**
   * Draw the level as the diagram, or as its hierarchy — each element as
   * wide as everything that is only reached through it. Compare shows its
   * own view of the canvas either way.
   */
  setView: (view: StudioView) => void;
  /** Whether the hierarchy view shows everything on the level. */
  getHierarchyShowAll: () => boolean;
  /** Show everything on the level in the hierarchy view, or only what shapes the hierarchy. */
  setHierarchyShowAll: (showAll: boolean) => void;
  /** Whether the corner legend is on show: the View menu's Legend check. */
  getLegendShown: () => boolean;
  /**
   * Show the corner legend, or hide it. Only the screen, as its folds are;
   * `legend={false}` shows none whatever this says.
   */
  setLegendShown: (shown: boolean) => void;
  /** The legend's sections folded down to their titles, in the legend's order. */
  getLegendFolded: () => LegendSection[];
  /** Fold exactly these legend sections, opening the rest (`LEGEND_SECTIONS`). */
  setLegendFolded: (sections: readonly LegendSection[]) => void;
  /** Ids of the document paths currently lit. */
  getActivePaths: () => string[];
  /**
   * Light exactly these paths (by id, from `template.paths`). Ids the
   * document doesn't name are kept but light nothing until it does — so a
   * host may set them before the path lands in the document.
   */
  setActivePaths: (ids: readonly string[]) => void;
  /**
   * The pinned fields and tables (a pin without `fieldId` is a whole table),
   * in pin order. View state like the drill stack: never in the document,
   * pruned when a pin's node leaves it.
   */
  getPins: () => Pin[];
  /** Replace the pins (deduplicated; unknown fields are dropped on the next document change). */
  setPins: (refs: readonly Pin[]) => void;
  /** Go to the level that shows a field's node, select it, and mark the row. */
  navigateToField: (ref: FieldRef) => void;
  /** Open the field grid for a node, scrolled to a field when given. */
  openFieldGrid: (nodeId: string, fieldId?: string) => void;
  /**
   * The keys the coverage panel scores — view state like pins, mirrored by
   * `onCoverageChange`, pruned when a key's node leaves the document.
   */
  getCoverageKeys: () => FieldRef[];
  setCoverageKeys: (refs: readonly FieldRef[]) => void;
  /** Open (or close) the key-coverage panel. */
  openCoverage: (open?: boolean) => void;
  /**
   * Back to the plain diagram: everything the Highlighting strip lists goes —
   * lit paths, the paths, references, coverage, key-usage and analysis
   * panels, row marks, a person's focus, the task and tag filters, the
   * critical path. Pins, the selection, the level and the timeline stay.
   * Returns false when nothing was highlighted.
   */
  clearHighlights: () => boolean;
  /**
   * The field names the key-usage panel scores, lowercased — view state like
   * the coverage keys, mirrored by `onKeyUsageChange`. A name no table
   * carries is kept (an undo may bring it back) and simply scores nothing.
   */
  getUsageKeys: () => string[];
  setUsageKeys: (names: readonly string[]) => void;
  /** Open (or close) the key-usage panel in the left sidebar. */
  openKeyUsage: (open?: boolean) => void;
  /** The document's saved analyses (`template.analyses`), in order. */
  getAnalyses: () => SavedAnalysis[];
  /**
   * Open a saved analysis by id: set the view state its panel reads (pins,
   * usage picks, coverage keys, an impact subject, a neighbourhood focus) and
   * open that panel. View state only — nothing enters the document. Returns
   * false when the document has no analysis with that id.
   */
  openAnalysis: (id: string) => boolean;

  // ── What the toolbar does, for a host with its own buttons ──
  /**
   * Run an exporter by its registry key (`"png"`, `"svg"`, `"json"`…) on what
   * the screen shows, exactly as its Export menu row does — the level drilled
   * into, the timeline slice, the theme. By default the file is downloaded;
   * `{ download: false }` hands it back instead (a blob and a filename), for
   * a host that uploads or attaches it. Resolves `undefined` when the
   * exporter delivered the result itself (a clipboard copy). Rejects when
   * there is no such exporter or it fails. Works whatever `controls` shows.
   */
  exportAs: (format: string, options?: { download?: boolean }) => Promise<ExportResult | undefined>;
  /**
   * Read a file in, as Import ▸ Open file… does with one picked there: a
   * diagram JSON, a SQL schema, a dbt manifest, a tracker CSV. It asks before
   * replacing a diagram that has something in it. Nothing in a read-only editor.
   */
  importFile: (file: File) => void;
  /**
   * Save now, as the Save button and ⌘S do: `onSave` is called with the
   * document as it stands — an `update()` made just before is in it — and
   * its rejection is shown. Resolves `true` once `onSave` has taken it, and
   * `false` when it rejected or there is no `onSave`. Called while a save is
   * under way, it resolves with that save.
   */
  save: () => Promise<boolean>;
}

/**
 * The canvas selection in DOCUMENT terms — ids bucketed by the template
 * section they live in, so a host can point straight at `template.nodes`,
 * `.edges`, or `.zones` (e.g. to highlight those entries in a JSON view).
 * Canvas-only artifacts (zone-node prefixes, collapse-rerouted edge ids)
 * never leak through.
 */
export interface StudioSelection {
  nodes: string[];
  edges: string[];
  zones: string[];
}

export interface ArchitectureStudioProps {
  /** Controlled document. Provide with `onChange`. */
  value?: DiagramTemplate;
  /** Initial document for uncontrolled use. Defaults to an empty diagram. */
  defaultValue?: DiagramTemplate;
  /** Fires on every committed edit with the full, validated template. */
  onChange?: (template: DiagramTemplate) => void;
  /**
   * Fires once per task whose state changed, with the task's id and the
   * state it is in now — "done" or "notDone" unless the document or the task
   * names its own states (`settings.taskStates`, `node.states`). Whatever
   * changed it is reported: the corner check, the inspector, undo and redo,
   * an AI reply, the `ref`'s `setTaskState` or `update`, or a new `value`.
   * A task added or removed is not a change of state; `onDocumentChange`
   * lists those. A host that shows another document in the same editor
   * without `activeFileId` should remount it with a `key`, or tasks sharing
   * an id across the two will be compared.
   */
  onTaskDoneChange?: (nodeId: string, state: string, detail: TaskStateChangeDetail) => void;
  /**
   * `onChange`, itemised: which nodes, edges and zones an edit added,
   * removed or changed, and which of their fields — positions included, so a
   * drag lists `x` and `y`. Fires after every edit made in the editor or
   * through its `ref` that changed any of those (a change to `settings`
   * alone is `onChange`'s to report), and not for a new `value`, which the
   * host made itself.
   */
  onDocumentChange?: (diff: TemplateDiff, template: DiagramTemplate) => void;
  /**
   * Nodes were moved. Fires ONCE per finished move with every node it moved
   * — when a drag is let go, never during it — and likewise for an arrow-key
   * nudge, Align, Distribute, Tidy, a paste into a frame, or an undo that
   * puts things back. Each entry carries where the node was and where it is
   * (`from`, `to`: the document's `x`, `y` and `parentId`; see `nodeMoves`).
   * Like `onDocumentChange`, it reports edits made in the editor or through
   * its `ref`, not a new `value`.
   */
  onNodesMove?: (moves: NodeMove[], template: DiagramTemplate) => void;
  /**
   * Asked before an edit lands, with the document it would produce and the
   * one it replaces. Return `false` to refuse it (the canvas goes back to
   * `previous` and a short notice says so; return a string to word that
   * notice yourself), or a document to commit in its place — the edit with
   * something corrected. Anything else lets it through. Asked for edits made
   * in the editor or through its `ref`; not for undo and redo, which only
   * return to documents already let through, nor for a new `value`. Compare
   * the two with `diffTemplates`, `taskStateChanges` or `nodeMoves`. Runs
   * inside the edit, so keep it quick and synchronous.
   */
  onBeforeChange?: (next: DiagramTemplate, previous: DiagramTemplate) => boolean | string | DiagramTemplate | void;
  /**
   * Whether a connection being DRAWN may be made. Asked when the drag is let
   * go on a node, with the document ids of both ends; `false` leaves no line
   * behind. It covers that gesture alone: a connection that arrives another
   * way (a paste, swapped ends, an AI reply, the `ref`) is not put to it. A
   * rule that must always hold belongs in `onBeforeChange`, which sees them all.
   */
  isValidConnection?: (connection: StudioConnection, template: DiagramTemplate) => boolean;
  /** Nodes were added — drawn, pasted, duplicated, generated, or brought back by an undo. One call per edit. */
  onNodesAdd?: (nodes: DiagramNode[], template: DiagramTemplate) => void;
  /** Nodes were removed. One call per edit, with the nodes as they last were. */
  onNodesDelete?: (nodes: DiagramNode[], template: DiagramTemplate) => void;
  /** Connections were added — drawn, pasted, generated, or brought back by an undo. One call per edit. */
  onEdgesAdd?: (edges: DiagramEdge[], template: DiagramTemplate) => void;
  /** Connections were removed — their own delete, or their node's. One call per edit, with the edges as they last were. */
  onEdgesDelete?: (edges: DiagramEdge[], template: DiagramTemplate) => void;
  /** The pointer came to rest on a node (its document id), or left it (`null`). */
  onNodeHover?: (nodeId: string | null) => void;
  /** The view was panned or zoomed. Fires when the gesture ends, not during it. */
  onViewportChange?: (viewport: StudioViewport) => void;
  /** Something failed and the editor said so: a save, an export, an import, opening a file, an AI request. The message is the one shown. */
  onError?: (message: string) => void;
  /**
   * Rows to add to the right-click menu, above the editor's own. Asked each
   * time the menu opens. The menu does not open in a read-only editor.
   */
  contextMenuItems?: (target: StudioMenuTarget) => StudioMenuItem[] | null | undefined;
  /**
   * Marks on nodes that are the host's, not the document's: a badge in the
   * card's corner and a ring round it, by document node id. Never saved,
   * exported or undone — live state such as "failing" or "being edited by
   * Ana". Keep the object's identity stable while nothing changed.
   */
  nodeDecorations?: Readonly<Record<string, NodeDecoration>>;
  /**
   * Fields of the host's own to edit in the node inspector. Each reads and
   * writes one key of the node's `data` bag, as one undo step.
   */
  dataFields?: readonly StudioDataField[];
  /**
   * Style rules of the host's own, applied after the document's
   * `settings.styleRules`, so they win where both say something. The same
   * vocabulary and the same checks as the document's (see `StyleRule`);
   * never saved. Keep the array's identity stable while nothing changed.
   */
  styleRules?: readonly StyleRuleInput[];
  /**
   * Who is editing, by name — what an approval records (`{ by, at }`) and the
   * run history attributes a person's changes to. Absent: "Someone".
   */
  currentUser?: string;
  /** A node was clicked. Fires with its document id; zones and canvas-only stand-ins don't report. */
  onNodeClick?: (nodeId: string, event: ReactMouseEvent) => void;
  /** A node was double-clicked — beside what the editor does with it (drill in, or rename). */
  onNodeDoubleClick?: (nodeId: string, event: ReactMouseEvent) => void;
  /** A connection was clicked. Fires with its document id. */
  onEdgeClick?: (edgeId: string, event: ReactMouseEvent) => void;
  /** Shows a Save button in the toolbar when provided. */
  onSave?: (template: DiagramTemplate) => void | Promise<void>;
  /** Disable all editing; the canvas stays pannable and exportable. */
  readOnly?: boolean;
  /** Add or override node kinds, icons, and exporters. */
  registry?: RegistryExtensions;
  /**
   * Override design tokens: one theme, or one per scheme (`{ light, dark }`)
   * for `colorScheme` to choose between. See `resolveTheme`.
   */
  theme?: ThemeInput;
  /**
   * What pictures are drawn in, when that isn't what the editor wears: PNG,
   * SVG, a web page, slides. A host whose own theme is brown sends out a plain
   * diagram this way. Absent, a picture looks as the editor does.
   */
  exportTheme?: ThemeInput;
  /**
   * The host's light or dark. With it, the editor is that scheme's complete
   * look (`LIGHT_THEME` or `DARK_THEME`, image exports included) with `theme`
   * laid over it, so a host passes its own mode and nothing else:
   *
   *   <ArchitectureStudio colorScheme={hostMode} />
   *
   * `"system"` follows the operating system's setting, live; the editor never
   * reads that setting otherwise. Absent, nothing changes: the stylesheet's
   * dark look, with whatever `theme` overrides. Unknown values count as absent.
   */
  colorScheme?: ColorSchemeSetting;
  /**
   * Which of the editor's own controls to show: `false` for none (the canvas
   * alone, driven through the `ref`), or each by name, on unless it says
   * `false` — `{ import: false, export: false }`. See `StudioControls`.
   */
  controls?: StudioControlsInput;
  /**
   * Presentation mode. `"technical"` (the default) is the dense, exact look
   * this shipped with; `"marketing"` restyles the same document for a slide
   * or a landing page — larger icons and type, a soft per-kind gradient on
   * every card, wider auto-layout spacing, and the labels a lay reader would
   * find redundant tucked away. Nothing else changes: every tool, export and
   * keyboard shortcut works identically in both. Unknown values fall back to
   * technical.
   */
  mode?: StudioMode;
  /**
   * Marketing's one setting: whether its cards wear their gradients. Default
   * `true`. `false` paints every fade the mode draws — cards, icon chips,
   * silhouettes, collapsed groups — as one flat coat at the fade's midpoint,
   * on screen and in every picture export (PNG, PDF, SVG, HTML), which then
   * carry no gradient at all. Shadows, type, corners and spacing stay.
   * Ignored in technical, which has none to switch off.
   */
  gradients?: boolean;
  /** Supply to enable the AI panel. Omit and no network code runs. */
  generate?: DiagramGenerator;
  /**
   * Names what answers `generate` — "Claude Opus 5.5" — for the AI panel to
   * show when it offers no choice of model. Purely informative.
   */
  aiLabel?: string;
  /**
   * The models the AI panel can choose between. Two or more show a picker, and
   * the chosen `id` travels as `model` on each `GenerateRequest` for the
   * host's route to honour. `GET /api/ai` on `@mosphere/better-diagrams/server`
   * lists what it offers as `models`.
   */
  aiModels?: AiModelOption[];
  /** The chosen `id` in `aiModels`. With none, or one not listed, the first is used. */
  aiModel?: string;
  /** A different model was chosen. Keep it and pass it back as `aiModel`. */
  onAiModelChange?: (id: string) => void;
  /** Base name for exported files. Defaults to "architecture". */
  filename?: string;
  /** Show the React Flow minimap. Defaults to true. */
  minimap?: boolean;
  /**
   * Hide every connection until the pointer is over a node it touches.
   * Default `false`. On, the canvas shows cards alone; hovering a node draws
   * its lines, hovering a group draws its members' lines, and the lines of a
   * selected node or a selected connection stay visible — so a click pins a
   * node's wiring while the pointer moves on. `"structure"` is the same with
   * the structure always drawn: a connection that touches a group, or joins
   * two nodes outside every group (the interactive HTML page's
   * `settings.htmlLines: "structure"`). A view setting only: the
   * document, the inspector and every export still carry every connection.
   */
  edgesOnHover?: boolean | "structure";
  /**
   * Show the welcome/import modal over a brand-new document (or an empty
   * workspace): brand mark, "Insert Node Manually", "Copy Schema & System
   * Prompt", a paste-JSON editor (which takes a file's path instead when
   * `onOpenPath` is set), and "Link a file on disk…" when `onLinkFile` is
   * set. Defaults to true; suppressed while `readOnly` or
   * `diffBase` is set.
   */
  welcome?: boolean;
  /**
   * Show the legend in the corner. Defaults to true: it appears once there is
   * something to explain (zones, relationship kinds, lit paths, people, style
   * rules), and carries the key to the notation — each kind of element with
   * its shape and colour, and what the lines mean — when the document asks
   * for it (`settings.legend.symbols`, View ▸ Symbol key). `"symbols"` shows
   * that key whatever the document says; `false` shows no legend at all, and
   * takes View ▸ Legend away with it.
   */
  legend?: boolean | "symbols";
  /**
   * Whether the legend is on show. View ▸ Legend hides it and brings it back,
   * for an editor and a reader alike. Controlled; pair with
   * `onLegendShownChange`. Absent, the editor keeps its own, starting from
   * `defaultLegendShown`. Only the screen: a picture exported still has its
   * legend, and the interactive HTML page has a setting of its own
   * (`settings.htmlLegend`). `legend={false}` shows none whatever this says.
   */
  legendShown?: boolean;
  /** Whether the legend is on show to start with when `legendShown` is not passed. Defaults to true. */
  defaultLegendShown?: boolean;
  /** The legend was hidden or shown — View ▸ Legend, or the `ref`. */
  onLegendShownChange?: (shown: boolean) => void;
  /**
   * The legend's sections folded down to their titles (`LEGEND_SECTIONS`):
   * a click on a section's title folds it or opens it again, for an editor
   * and a reader alike. Controlled; pair with `onLegendFoldedChange`. Absent,
   * the editor keeps its own, starting from `defaultLegendFolded`. Only the
   * screen: a picture exported still has every row, and the interactive HTML
   * page opens with these folded.
   */
  legendFolded?: readonly LegendSection[];
  /** The sections folded to start with when `legendFolded` is not passed. Defaults to none. */
  defaultLegendFolded?: readonly LegendSection[];
  /** A section was folded or opened — the full list now folded, in the legend's order. */
  onLegendFoldedChange?: (folded: LegendSection[]) => void;
  /**
   * Show the Highlighting strip above the canvas while something is lighting
   * or dimming it — a lit path, routes between pins, a reference, an analysis,
   * a filter — with a way off for each. Defaults to true. Pass false when the
   * host lights the canvas itself and draws its own label; `Esc` and
   * `clearHighlights()` on the ref work either way.
   */
  highlightBar?: boolean;
  /** Start with provider-hidden nodes ghosted rather than omitted. Defaults to false. */
  defaultShowHidden?: boolean;
  /**
   * Which way the canvas draws the level it shows: `"diagram"`, as it is
   * laid out, or `"hierarchy"` — the same level as an org chart of what goes
   * through what, each element as wide as everything that is only reached
   * through it (`hierarchyView` in the contract), or `"hotspots"` — what to
   * work on first, by a number beside how much relies on each element
   * (`hotspotView`). Derived from the document
   * as it is: nothing is authored for it and switching edits nothing.
   * Controlled; pair with `onViewChange`. Absent, the editor keeps its own,
   * starting from `defaultView`.
   */
  view?: StudioView;
  /** The view to start in when `view` is not passed. Defaults to `"diagram"`. */
  defaultView?: StudioView;
  /** The reader switched views — the toolbar's Hierarchy and Hotspots buttons, or the `ref`. */
  onViewChange?: (view: StudioView) => void;
  /**
   * In the hierarchy view, every element and line of the level — notes, what
   * nothing connects to, what was folded away — rather than only what shapes
   * the hierarchy. Controlled; pair with `onHierarchyShowAllChange`. Absent,
   * the editor keeps its own, starting from `defaultHierarchyShowAll`.
   */
  hierarchyShowAll?: boolean;
  /** Show all to start with when `hierarchyShowAll` is not passed. Defaults to false. */
  defaultHierarchyShowAll?: boolean;
  /**
   * Show all was turned on or off — its buttons, a search that found an
   * element the shorter reading leaves out, or the `ref`.
   */
  onHierarchyShowAllChange?: (showAll: boolean) => void;
  /**
   * How many boxes a level of the hierarchy view shows before it folds some
   * away: groups shut first, then what sits under a box goes behind its `▾`.
   * Defaults to `HIERARCHY_MAX_CELLS` (36). At least 4; `Infinity` never folds.
   */
  hierarchyMaxCells?: number;
  /**
   * Baseline to compare against. While set, the canvas becomes a read-only
   * diff view — added / removed / changed vs this template — and the document
   * itself is untouched. The toolbar's Compare button offers the same via a
   * file picker; this prop wins when both are present.
   */
  diffBase?: DiagramTemplate;
  /**
   * The host's workspace files. When provided, the brand in the toolbar
   * becomes a file selector; every operation calls back — the editor stores
   * nothing. `onNavigateFile` fires when a node's `url` uses the `file:`
   * prefix and its ↗ affix is clicked.
   */
  files?: StudioFile[];
  activeFileId?: string;
  onFileSelect?: (id: string) => void;
  /**
   * Create a file. Called with no argument from the file menu's "＋ New file";
   * the welcome modal passes a {@link StudioFileInit} so the host can seed the
   * name and (when JSON was inserted) the document.
   */
  onFileCreate?: (init?: StudioFileInit) => void;
  onFileRename?: (id: string, name: string) => void;
  onFileDelete?: (id: string) => void;
  /** Deleted documents the host still holds, offered for recovery. */
  removedFiles?: StudioFile[];
  onFileRestore?: (id: string) => void;
  /**
   * Link a diagram file that lives elsewhere on disk. The host does the
   * picking and the linking (the example app symlinks it into its templates
   * folder and opens it live); the editor only offers the action, in the
   * Import menu and on the welcome modal. Absent, neither offers it.
   */
  onLinkFile?: () => void;
  /**
   * Import → Open file… through the host instead of the browser's picker,
   * which never says where a file lives. The host shows its own dialog: a
   * diagram JSON picked there it links and opens, as `onLinkFile` does, and
   * resolves `null` (as it does when the person cancels); any other file it
   * resolves as a `File`, which the editor reads in as a copy, the way Open
   * file… always has. Absent, Open file… uses the browser's picker.
   */
  onOpenFile?: () => Promise<File | null>;
  /**
   * Start a new diagram file somewhere on disk the person picks — in another
   * repo, say — and edit it there: `onLinkFile` for a file that isn't there
   * yet. The host does the picking, the writing and the linking (the example
   * app has its dev server show the system's save dialog, makes the file
   * blank and opens it live; a file picked that exists is linked as it is,
   * never written over); the editor only offers the action, beside Link a
   * file on disk… in the Import menu and on the welcome modal. Absent,
   * neither offers it.
   */
  onNewFileOnDisk?: () => void;
  /**
   * Open the diagram file at a path the person typed or pasted, where it is.
   * With it, a file path pasted into the welcome modal's JSON box offers
   * Open file in place of Insert diagram, and the host opens that file as a
   * file of its own, as `onLinkFile` does for one it picks (the example app
   * has its server link the file, so edits save back to it and nothing is
   * copied). Reject with the reason when it can't be opened; the modal shows
   * it. Absent, a path in the box is text that isn't JSON.
   */
  onOpenPath?: (path: string) => Promise<void>;
  /**
   * Save the open file somewhere the person picks, and keep editing it there.
   * The host does the picking and the writing (the example app has its dev
   * server show the system's save dialog, writes the file and links it as if
   * it had been opened from there); the editor offers the action in the file
   * menu and on ⇧⌘S. Absent, neither offers it.
   */
  onSaveFileAs?: () => void;
  /**
   * Leave the document's undo history to the host: the toolbar's Undo and
   * Redo, ⌘Z, ⇧⌘Z and ⌘Y call these instead of stepping the editor's own,
   * and the host's next `value` shows the result. For a host whose file has
   * an undo of its own (the VS Code extension: the text's), so there is one
   * history, not two. The handle's `undo` and `redo` still step the editor's.
   */
  hostHistory?: HostHistory;
  onNavigateFile?: (ref: string) => void;
  /**
   * Fires with the {@link StudioSelection} on mount (empty) and whenever it
   * changes — so a host that remounts the editor per file never holds a
   * selection from the previous document.
   */
  onSelectionChange?: (selection: StudioSelection) => void;
  /**
   * Fires with the drill-in stack on mount (empty) and whenever the reader
   * drills in or out — by double-click, breadcrumb, Escape, or the `ref`.
   */
  onFocusChange?: (focus: string[]) => void;
  /** Fires with the lit path ids on mount (empty) and whenever they change. */
  onActivePathsChange?: (ids: string[]) => void;
  /** Fires with the pinned fields and tables on mount (empty) and whenever they change. */
  onPinsChange?: (pins: Pin[]) => void;
  /** Fires with the coverage panel's chosen keys on mount (empty) and whenever they change. */
  onCoverageChange?: (keys: FieldRef[]) => void;
  /** Fires with the key-usage panel's picked field names on mount (empty) and whenever they change. */
  onKeyUsageChange?: (names: string[]) => void;
  /** Extra toolbar content, rendered after the built-in buttons. */
  toolbarExtras?: ReactNode | ((ctx: StudioSlotContext) => ReactNode);
  /** Extra inspector content, rendered when something is selected. */
  inspectorExtras?: ReactNode | ((ctx: StudioSlotContext) => ReactNode);
  className?: string;
  style?: CSSProperties;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────


/** One search hit: a node, or a field on one (`id` is always the node). */
type SearchMatch =
  | { kind: "node"; id: string; w: number; h: number }
  | {
      kind: "field";
      id: string;
      w: number;
      h: number;
      field: { fieldId: string; name: string; row: boolean; nodeLabel: string };
    };

/**
 * React Flow's minimap, away while the view is not a number. A pan or a zoom
 * animated on a canvas with no size — an editor in a tab that is put away —
 * passes through NaN on its way. The minimap (13.1.0) compares what it draws
 * with `===`, and NaN is never equal to itself: it would render until React
 * gives up, and take the whole editor down with it.
 */
function SafeMiniMap(props: MiniMapProps) {
  const numeric = useViewportStore((s) => s.transform.every(Number.isFinite));
  return numeric ? <MiniMap {...props} /> : null;
}

/** First usable number among React Flow's three places a size can live. */
function firstNumber(...values: unknown[]): number | undefined {
  for (const v of values) if (typeof v === "number" && Number.isFinite(v) && v > 0) return v;
  return undefined;
}

/**
 * How far a pasted or duplicated copy lands from its source.
 *
 * Larger than the contract's 28px default on purpose: the smallest node is
 * 110×52 and the default is 170×76, so 28px left a copy almost exactly on top
 * of the original. 60 clears it in both axes while keeping the copy inside the
 * same glance.
 */
const PASTE_OFFSET = 60;

/** Breathing room a newly placed zone keeps from the viewport edge and from
 *  anything already on the canvas. */
const ZONE_DROP_MARGIN = 24;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** A new zone's preferred size, and the floor it may be shrunk to. */
const ZONE_DEFAULT_SIZE = { w: 520, h: 360 };
const ZONE_DROP_MIN = { w: 240, h: 160 };

/**
 * Where a new zone should land, and how big it should be: a corner of the
 * visible canvas that is clear of everything already drawn.
 *
 * It used to be dropped dead-centre in the viewport at a fixed 520x360, which
 * put it straight over whatever the person was looking at. Worse, a zone is
 * dragged by the small chip at its TOP-LEFT corner, so that corner could land
 * under the toolbar or past the edge of the canvas, leaving a zone that could
 * not be picked up at all.
 *
 * Two things follow from that. The zone is SIZED to the visible canvas first,
 * because a box larger than the viewport cannot have all four of its corners
 * in view whichever one you anchor it to. Then it is placed at the first free
 * corner in reading order, so its drag chip is always somewhere a pointer can
 * reach.
 *
 * `occupied` is every node and zone box in absolute canvas coordinates. When
 * no corner is clear the zone goes below the whole diagram instead, and the
 * caller pans to it — an honest "there was no room here" rather than a
 * pile-up on top of the work.
 */
/**
 * Which nodes travel with a zone that is being dragged.
 *
 * Every member of the zone, minus two groups that must not be moved:
 *
 * - a node whose CONTAINER is also coming, because React Flow stores a
 *   child's position relative to its container — the child moves for free,
 *   and applying the delta to both would move it twice as far;
 * - anything not on the canvas the drag is happening on. `onCanvas` is the
 *   guard for that: a node that lives on a drilled-in level keeps its
 *   declared `zoneId` while its coordinates are in its parent's space, not
 *   root space, so a root-space delta would shove it across a level nobody
 *   is looking at.
 */
export function zoneDragMembers(
  nodes: readonly DiagramNode[],
  zoneId: string,
  onCanvas?: ReadonlySet<string>,
): string[] {
  const members = new Set<string>();
  for (const n of nodes) {
    if (n.zoneId === zoneId && (!onCanvas || onCanvas.has(n.id))) members.add(n.id);
  }
  const parentOf = new Map(nodes.map((n) => [n.id, n.parentId ?? null]));
  return [...members].filter((id) => {
    const parent = parentOf.get(id);
    return !parent || !members.has(parent);
  });
}

export function placeNewZone(
  view: Box,
  occupied: readonly Box[],
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
): Box & { offscreen: boolean } {
  const m = ZONE_DROP_MARGIN;
  const size = {
    w: Math.max(ZONE_DROP_MIN.w, Math.min(ZONE_DEFAULT_SIZE.w, view.w - m * 2)),
    h: Math.max(ZONE_DROP_MIN.h, Math.min(ZONE_DEFAULT_SIZE.h, view.h - m * 2)),
  };
  const corners = [
    { x: view.x + m, y: view.y + m },
    { x: view.x + view.w - size.w - m, y: view.y + m },
    { x: view.x + m, y: view.y + view.h - size.h - m },
    { x: view.x + view.w - size.w - m, y: view.y + view.h - size.h - m },
  ];
  for (const at of corners) {
    const box = { ...at, ...size };
    if (!occupied.some((o) => overlaps(box, o))) {
      return { x: Math.round(box.x), y: Math.round(box.y), ...size, offscreen: false };
    }
  }
  // Nothing free in view: sit below everything, clear of the last row.
  return {
    x: Math.round(bounds.minX),
    y: Math.round(bounds.maxY) + m * 2,
    ...size,
    offscreen: true,
  };
}

let idCounter = 0;
/** Collision-resistant without pulling in a uuid dependency. */
function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}`;
}

/** A view by name, or undefined for anything else: a typo, a view from a later version. */
const studioViewOf = (view: unknown): StudioView | undefined =>
  view === "diagram" || view === "hierarchy" || view === "hotspots" ? view : undefined;

function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke on the next tick — revoking synchronously can cancel the download
  // in some browsers before it has started reading the blob.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}


// ─── Component ───────────────────────────────────────────────────────────────

/** Where an import lands: over the open diagram, or in a new file beside it. See `runImport`. */
type ImportTarget = "here" | "new";

/** One bubble in the Adjust with AI chat. */
interface ChatEntry {
  id: number;
  role: "user" | "assistant";
  text: string;
  /** What the turn did to the diagram, counted from the documents — the model's note can be wrong. */
  detail?: string;
  /** What the reply asked for that isn't in the picture, a sentence each: the model is told too, so "fix that" works. */
  lost?: string[];
  /** A turn that failed or was stopped: shown, never sent back as history. */
  failed?: boolean;
}

/** What the model is told a turn said: the words, and what of the reply couldn't be drawn. */
const saidIn = ({ text, lost }: ChatEntry) => (lost?.length ? `${text}\n(From the editor, on this reply: ${lost.join(" ")})` : text);

/** How much of a pasted description stands in the chat as what was asked. */
const ASKED_CHARS = 280;

/** How many earlier turns a chat message carries as context. */
const CHAT_HISTORY_TURNS = 16;

/** How many of the boxes an arrow goes on to are named under "Further in". */
const FURTHER_IN = 6;

/** "2 added · 1 changed" — what a turn did. */
function changeCount(summary: { added: number; removed: number; changed: number }): string {
  return [
    summary.added ? `${summary.added} added` : "",
    summary.removed ? `${summary.removed} removed` : "",
    summary.changed ? `${summary.changed} changed` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What a step's menu puts on its edge: what can come up while the step runs. */
const EDGE_EVENTS = [
  { icon: "clock", label: "Timer", title: "It takes too long" },
  { icon: "error", label: "Error", title: "It fails" },
  { icon: "mail", label: "Message", title: "Word comes meanwhile" },
] as const;

/** The kinds other parts connect to at a point on their edge, and what stands there. */
const PORT_ON: Readonly<Record<string, string>> = { "uml-component": "uml-port", "uml-class": "uml-port", "sysml-block": "sysml-port" };
const portOn = (kind: string | undefined): string | undefined => (kind ? PORT_ON[cardKindOf(kind) ?? kind] : undefined);

/**
 * How much of a closed element, in from each side, a box can be let go of
 * over without going inside it: a box put down half over another was only
 * put down close.
 */
const CLOSED_DROP_MARGIN = 0.2;

/** The node fields a wrapped card's height is measured from (`wrappedNodeHeight`). */
const WRAP_MEASURED_KEYS = ["label", "description", "fontSize", "icon", "kind", "date"] as const;

/**
 * Fields a person edits by TYPING, where the inspector commits on every
 * keystroke so a controlled host stays live.
 *
 * A run of commits into one of these collapses into a single undo entry (see
 * CommitOptions in history.ts); everything else — a kind, a status, a colour
 * swatch — is one deliberate action per commit and undoes on its own. A
 * slider or a colour picker being dragged is the exception the inspector
 * marks itself (`continuous`), since the same field also takes clicks.
 */
const TYPED_FIELDS = new Set([
  "label",
  "description",
  "tech",
  "team",
  "url",
  "startLabel",
  "endLabel",
  "startBadge",
  "endBadge",
  "fields",
  "storyPoints",
  "progress",
  "lag",
  "capacity",
]);

const TIPS_KEY = "better-diagrams:tips";
const toldTips = new Set<string>();
/** Whether a tip has yet to be shown in this browser, which it then has been. Without storage, once a page. */
function firstTime(tip: string): boolean {
  let told = [...toldTips];
  try {
    told = told.concat((localStorage.getItem(TIPS_KEY) ?? "").split(" "));
    localStorage.setItem(TIPS_KEY, [...new Set([...told.filter(Boolean), tip])].join(" "));
  } catch {
    // Storage can be blocked, or missing: the page remembers instead.
  }
  toldTips.add(tip);
  return !told.includes(tip);
}

/** How long a critical path is, in what it was worked out from. */
const criticalLength = (path: CriticalPath): string => (path.by === "dates" ? daysText(path.weight) : `${path.weight} pts left`);

/** What the View menu's task filter can keep: each a set of tasks, the rest receding. */
type TaskFilterKind = "open" | "ready" | "started" | "blocked" | "overdue";
const TASK_FILTERS: ReadonlyArray<[TaskFilterKind, string, string]> = [
  ["open", "Open", "Every task not done"],
  ["ready", "Ready", "Open, not started, waiting on nothing — what someone could pick up now"],
  ["started", "In progress", "In progress or in review"],
  ["blocked", "Blocked", "Waiting on unfinished work"],
  ["overdue", "Overdue", "Past the due date and not done"],
];

/** No people yet — one shared empty list, so the legend's memo holds. */
const EMPTY_PEOPLE: TaskAssignee[] = [];


/**
 * The coalescing key for a patch, or nothing when it is not a typing run.
 * `continuous` is a frame of a drag — a slider, a colour picker — which is a
 * run whatever the field.
 */
function typingRunKey(scope: string, id: string, patch: object, continuous = false): string | undefined {
  const keys = Object.keys(patch);
  if (continuous && keys.length) return `${scope}:${id}:${keys.sort().join("+")}`;
  return keys.length === 1 && TYPED_FIELDS.has(keys[0]!) ? `${scope}:${id}:${keys[0]}` : undefined;
}

/** The frames a node sits inside, innermost first. */
function framesAround(nodes: readonly Node[], id: string): Set<string> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Set<string>();
  for (let p = byId.get(id)?.parentId; p && !out.has(p); p = byId.get(p)?.parentId) out.add(p);
  return out;
}

/**
 * How strongly a frame claims a node dropped with its centre at (cx, cy), or
 * -1 when it doesn't: the deepest frame the centre is inside wins. On a
 * roadmap a frame the node already sits in (`holds`) keeps it anywhere along
 * its band, since a drag sideways there is a change of dates, not of frame
 * — though a frame the centre is actually inside wins at the same depth.
 */
function dropRank(
  box: { x: number; y: number; w: number; h: number },
  cx: number,
  cy: number,
  holds: boolean,
  depth: () => number,
): number {
  const inBand = cy > box.y && cy < box.y + box.h;
  const inside = inBand && cx > box.x && cx < box.x + box.w;
  if (!inside && !(holds && inBand)) return -1;
  return depth() * 2 + (inside ? 1 : 0);
}

/** A line drawn only while one of its own ends is pointed at or picked: a task's dependency, or one a level's view keeps back. */
const drawnOnAsking = (data: DiagramEdgeData | undefined): boolean => data?.relation === DEPENDENCY_RELATION || data?.hush === "line";

export const ArchitectureStudio = forwardRef<StudioHandle, ArchitectureStudioProps>(
  function ArchitectureStudio(props, ref) {
    // React Flow hooks require the provider to be an ancestor, so the real
    // implementation lives one level down.
    return (
      <ReactFlowProvider>
        <StudioInner {...props} handleRef={ref} />
      </ReactFlowProvider>
    );
  },
);

/** What the host's model answers, or its being stopped, whichever comes first: a host need not heed the signal. */
const untilStopped = <T,>(answer: T | Promise<T>, signal: AbortSignal): Promise<T> =>
  new Promise((resolve, reject) => {
    const stop = () => reject(new DOMException("Stopped", "AbortError"));
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) stop();
    void Promise.resolve(answer).then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });

/** Said of a diagram that was still being placed when what it was for was gone. */
const LEFT_OUT = "It wasn't brought in: the diagram it was for was closed, or can't be edited any more";

/** What one list of nodes or edges holds that the other doesn't, by id: [added, removed]. */
function addedAndRemoved<T extends { id: string }>(before: readonly T[], after: readonly T[]): [T[], T[]] {
  const was = new Set(before.map((item) => item.id));
  const is = new Set(after.map((item) => item.id));
  return [after.filter((item) => !was.has(item.id)), before.filter((item) => !is.has(item.id))];
}

function StudioInner({
  handleRef,
  value,
  defaultValue,
  onChange,
  onTaskDoneChange,
  onDocumentChange,
  onNodesMove,
  onBeforeChange,
  isValidConnection,
  onNodesAdd,
  onNodesDelete,
  onEdgesAdd,
  onEdgesDelete,
  onNodeHover,
  onViewportChange,
  onError,
  contextMenuItems,
  nodeDecorations,
  dataFields,
  styleRules: hostStyleRules,
  currentUser,
  onNodeClick: onHostNodeClick,
  onNodeDoubleClick: onHostNodeDoubleClick,
  onEdgeClick: onHostEdgeClick,
  onSave,
  readOnly = false,
  registry: registryExtensions,
  theme: themeInput,
  exportTheme: exportThemeInput,
  colorScheme,
  controls,
  mode,
  gradients = true,
  generate,
  aiLabel,
  aiModels,
  aiModel,
  onAiModelChange,
  filename = "architecture",
  minimap = true,
  edgesOnHover = false,
  welcome: welcomeProp = true,
  legend = true,
  legendShown: legendShownProp,
  defaultLegendShown = true,
  onLegendShownChange,
  legendFolded: legendFoldedProp,
  defaultLegendFolded,
  onLegendFoldedChange,
  highlightBar = true,
  defaultShowHidden = false,
  view: viewProp,
  defaultView = "diagram",
  onViewChange,
  hierarchyShowAll: hierarchyShowAllProp,
  defaultHierarchyShowAll = false,
  onHierarchyShowAllChange,
  hierarchyMaxCells,
  diffBase,
  files,
  activeFileId,
  onFileSelect,
  onFileCreate,
  onFileRename,
  onFileDelete,
  removedFiles,
  onFileRestore,
  onLinkFile,
  onOpenFile,
  onNewFileOnDisk,
  onOpenPath,
  onSaveFileAs,
  hostHistory,
  onNavigateFile,
  onSelectionChange: onHostSelectionChange,
  onFocusChange,
  onActivePathsChange,
  onPinsChange,
  onCoverageChange,
  onKeyUsageChange,
  toolbarExtras,
  inspectorExtras,
  className,
  style,
}: ArchitectureStudioProps & { handleRef: Ref<StudioHandle> }) {
  // This editor's own, so that it can learn the open document's unknown kinds (`learnKinds`).
  const registry = useMemo(() => ({ ...createRegistry(registryExtensions), learns: true }), [registryExtensions]);
  const flow = useReactFlow();
  // The theme to draw with: the host's scheme, if it gave one, under its tokens.
  const theme = useResolvedTheme(themeInput, colorScheme);
  const pictureTheme = useResolvedTheme(exportThemeInput ?? themeInput, colorScheme);
  // Which controls this host shows. Keyed by what was decided, so an object
  // written inline on every render doesn't make a new one of these each time.
  const decidedControls = resolveControls(controls);
  const controlsKey = STUDIO_CONTROLS.map((key) => (decidedControls[key] ? "1" : "0")).join("");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ui = useMemo(() => decidedControls, [controlsKey]);
  // The welcome modal is a way in for a pasted or picked document, so a host
  // that offers no import doesn't open with it.
  const welcome = welcomeProp && ui.import;
  const studioMode = resolveStudioMode(mode);
  // Read by effects that must NOT re-run on a mode flip (the controlled-value
  // sync would re-adopt a content doc and drop the edits since).
  const studioModeRef = useRef(studioMode);
  studioModeRef.current = studioMode;

  const initialTemplate = useMemo(
    // layoutIfUnpositioned keeps the split contract at the host door too: a
    // CONTENT doc handed as value/defaultValue lays itself out instead of
    // piling every node at the origin. No-op for placed documents.
    () =>
      settleRoadmap(
        layoutIfUnpositioned(
          validateTemplate(value ?? defaultValue ?? EMPTY_TEMPLATE, documentOptions(registry)),
          modeLayoutOptions(studioMode),
        ),
        { containerKinds: registry.containerKinds },
      ),
    // Only for first mount; `value` changes are handled by the sync effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const initialFlow = useMemo(
    () => toReactFlow(initialTemplate, registryKinds(registry, defaultShowHidden)),
    [initialTemplate, registry, defaultShowHidden],
  );

  const [nodes, setNodes, flowNodesChange] = useNodesState<Node>(initialFlow.nodes as Node[]);
  const [edges, setEdges, flowEdgesChange] = useEdgesState<Edge>(initialFlow.edges as Edge[]);

  /**
   * What was selected when an additive rubber band started — or null.
   *
   * React Flow's own band (the Cursor tool's) calls `resetSelectedElements()`
   * the moment the drag passes its click threshold and then re-derives the
   * selection from the band on every frame, so holding ⌘ or ⇧ did nothing:
   * the second band replaced the first selection instead of adding to it. The
   * pre-drag set is snapshotted on the pointerdown that starts the gesture and
   * put back after each of React Flow's own select changes, so it stays
   * visibly selected THROUGHOUT the drag rather than blinking out and
   * reappearing at the end. The Select tool's band does its own merging (see
   * marquee.ts) and never arms this.
   */
  const mergeBase = useRef<{ nodes: Set<string>; edges: Set<string> } | null>(null);

  const history = useHistory({
    nodes: initialFlow.nodes as Node[],
    edges: initialFlow.edges as Edge[],
    meta: initialTemplate.meta,
    template: initialTemplate,
  });
  // `history` is a fresh object each render (canUndo/canRedo change), so it must
  // never appear in an effect's dependency array — the effect would re-run every
  // render, and any reset() inside it would re-render again, forever. The
  // individual callbacks are stable, so depend on those instead.
  const {
    commit: commitHistory,
    reset: resetHistory,
    undo: undoHistory,
    redo: redoHistory,
    endRun: endHistoryRun,
    hasUndo,
    hasRedo,
  } = history;

  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<string[]>([]);
  /** The same selection, readable from callbacks that run outside render. */
  const selectionRef = useRef<{ nodes: string[]; edges: string[] }>({ nodes: [], edges: [] });

  /**
   * The canvas reports its selection through `onSelectionChange`, which React
   * Flow fires from an effect — one scheduler tick after the click that made
   * it. A shortcut pressed in that gap (automation does; a person under load
   * can) would act on the PREVIOUS selection: ⌘D duplicating the node you
   * had, not the one you just clicked. So the selection is also mirrored
   * synchronously from the node and edge change streams (`onNodesChange`),
   * which carry the same click in the same task, and this is the one place
   * either path writes it — content-keyed, so the later report of the same
   * selection is a no-op rather than a second render.
   */
  const setSelection = useCallback(
    (nodeIds: string[], edgeIds: string[]) => {
      const before = selectionRef.current;
      const same = (a: readonly string[], b: readonly string[]) =>
        a.length === b.length && a.every((id, i) => id === b[i]);
      if (same(before.nodes, nodeIds) && same(before.edges, edgeIds)) return;
      // Selecting something else ends any run of typing: the next keystroke
      // is a different edit and must undo on its own.
      endHistoryRun();
      // Mirrored into a ref because `materializeTemplate` runs outside render
      // and needs the CURRENT selection to carry it across a rebuild.
      selectionRef.current = { nodes: nodeIds, edges: edgeIds };
      setSelectedNodeIds((current) => (same(current, nodeIds) ? current : nodeIds));
      setSelectedEdgeIds((current) => (same(current, edgeIds) ? current : edgeIds));
    },
    [endHistoryRun],
  );

  /** What was just put on the canvas is what is picked, now: a key pressed right after it is meant for it. Lines stay as they are. */
  const pickAdded = useCallback((...ids: string[]) => setSelection(ids, selectionRef.current.edges), [setSelection]);

  /** Whether the document fits names (`settings.nodeLabels`), for the resize fan-out — set where it is read off the document. */
  const fitNamesRef = useRef(true);
  const onNodesChange = useCallback(
    (changes: NodeChangeset<Node>) => {
      // A resize of one selected node is repeated for the rest of the
      // selection, so they follow the handle together (see resize.ts).
      // The marks on a box's edge go where it goes, in the same change.
      const present = flow.getNodes();
      flowNodesChange(new NodeChangeset(withAttachedMarks(fanOutResize(changes.toArray(), present, registry, fitNamesRef.current), present)));
      if (!changes.getByType("select").length) return;
      // The selection this click (or key) just made, taken NOW — see
      // `setSelection` for why the canvas's own report is too late.
      const next = changes.applyTo(flow.getNodes());
      const base = mergeBase.current;
      // With what a ⇧/⌘ band — or a ⇧/⌘+click on bare canvas — keeps counted
      // in: it is put back just below, and React Flow never sees it leave, so
      // its own report would not come to correct a record that said it had.
      // The boxes stayed lit while the editor held nothing selected.
      setSelection(next.filter((n) => n.selected || base?.nodes.has(n.id)).map((n) => n.id), selectionRef.current.edges);
      if (!base?.nodes.size) return;
      setNodes((current) =>
        current.some((n) => !n.selected && base.nodes.has(n.id))
          ? current.map((n) => (!n.selected && base.nodes.has(n.id) ? { ...n, selected: true } : n))
          : current,
      );
    },
    [flowNodesChange, setNodes, flow, registry, setSelection],
  );

  // Whatever else moved a box (a dropped one changing frames, one growing with
  // its words, an alignment) left the marks on its edge behind: they follow.
  useEffect(() => {
    const stray = strayMarks(nodes);
    if (!stray.size) return;
    setNodes((current) => {
      let moved = false;
      const next = current.map((n) => {
        const at = stray.get(n.id);
        if (!at) return n;
        if (at.parentId !== n.parentId) moved = true;
        const { parentId: _was, ...rest } = n;
        return { ...rest, position: at.position, ...(at.parentId ? { parentId: at.parentId } : {}) } as Node;
      });
      return moved ? sortByDepth(next) : next;
    });
  }, [nodes, setNodes]);

  const onEdgesChange = useCallback(
    (changes: EdgeChangeset<Edge>) => {
      flowEdgesChange(changes);
      if (!changes.getByType("select").length) return;
      const next = changes.applyTo(flow.getEdges());
      const base = mergeBase.current;
      setSelection(selectionRef.current.nodes, next.filter((e) => e.selected || base?.edges.has(e.id)).map((e) => e.id));
      if (!base?.edges.size) return;
      setEdges((current) =>
        current.some((e) => !e.selected && base.edges.has(e.id))
          ? current.map((e) => (!e.selected && base.edges.has(e.id) ? { ...e, selected: true } : e))
          : current,
      );
    },
    [flowEdgesChange, setEdges, flow, setSelection],
  );

  /**
   * What a bulk edit applies to, with the derived view elements taken out —
   * a ghost belongs to another level, and a level's frame is the box the level
   * is of, which is not in it.
   */
  const selectedDocNodeIds = selectedNodeIds.filter(
    (id) => !isZoneNodeId(id) && !isGhostNodeId(id) && !isBoundaryNodeId(id),
  );
  const selectedZoneIds = selectedNodeIds.filter(isZoneNodeId).map(fromZoneNodeId);
  const multiSelected =
    selectedDocNodeIds.length + selectedZoneIds.length + selectedEdgeIds.length > 1;
  /**
   * Which toolbar dropdown is open. One slot for all of them, so opening a
   * menu closes whichever other menu was open — no two-menus-at-once states.
   */
  const [openMenu, setOpenMenu] = useState<
    "files" | "insert" | "arrange" | "view" | "paths" | "analyses" | "checks" | "export" | "import" | null
  >(null);
  /**
   * What a press and a drag on the canvas mean. See CANVAS_TOOLS in chrome.tsx.
   *
   * `cursor` is exactly the canvas this editor has always had, so the tray is
   * additive: nobody who never opens it notices it exists.
   */
  const [tool, setTool] = useState<CanvasTool>("cursor");
  /**
   * The tool tray, deliberately NOT in the `openMenu` slot above.
   *
   * That slot's dismiss handler eats the press that closes a menu when it
   * lands on the canvas — right for a menu you opened on purpose, wrong for a
   * tray that opens by itself when the pointer passes over it, which would
   * then cost the user the click they were actually going for.
   */
  const [toolsOpen, setToolsOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  /** The `?` shortcuts sheet. */
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  /** The node whose links the chooser is open for (more than one link). */
  const [linksFor, setLinksFor] = useState<string | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [toast, setToast] = useState<{ message: string; color?: string; undo?: boolean } | null>(null);
  const [error, setError] = useState("");
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  useEffect(() => {
    if (error) onErrorRef.current?.(error);
  }, [error]);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [createInput, setCreateInput] = useState("");
  /** Arrange → Ask the AI: the document it was opened on, or null while it is closed. */
  const [askingArrange, setAskingArrange] = useState<{ on: DiagramTemplate; from: DiagramTemplate } | null>(null);
  /** The Adjust with AI message being typed. */
  const [refineInput, setRefineInput] = useState("");
  /** The Adjust with AI conversation — this editor's own; a new mount starts fresh. */
  const [chat, setChat] = useState<ChatEntry[]>([]);
  const chatSeq = useRef(0);
  const chatThreadRef = useRef<HTMLDivElement>(null);
  /** The AI panel, whose width the chat keeps a re-fit clear of. */
  const aiPanelRef = useRef<HTMLDivElement>(null);
  /** Whether the AI panel's Generate section is expanded. */
  const [createOpen, setCreateOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [showHidden, setShowHidden] = useState(defaultShowHidden);
  /**
   * A read-only viewer's own say on the document's fold (see
   * `settings.groupContents`). The toolbar toggle EDITS the document when
   * editing is allowed; a viewer cannot edit, but "show me what is inside"
   * is exactly what a viewer needs most — so for them the toggle overrides
   * the setting in the view alone. Never persisted, never in undo, and
   * dropped the moment editing is re-enabled, so the canvas an editor sees
   * is always the document's own.
   */
  const [foldOverride, setFoldOverride] = useState<GroupContents | null>(null);
  useEffect(() => {
    if (!readOnly) {
      setFoldOverride(null);
      setTopicOverrides(NO_TOPICS);
    }
  }, [readOnly]);
  /** What the canvas is rendered under — the override while it stands, else nothing. */
  const viewFold: GroupContents | null = readOnly ? foldOverride : null;
  /** The same for the topics of a mind map: what a viewer folded or unfolded, for themselves. */
  const [topicOverrides, setTopicOverrides] = useState(NO_TOPICS);
  const viewTopics = readOnly ? topicOverrides : NO_TOPICS;
  /** The document as a viewer has folded its maps, what is beside one moved out of the way of what they opened. */
  const asFolded = useCallback(
    (doc: DiagramTemplate): DiagramTemplate => {
      if (!viewTopics.size) return doc;
      const opts = { containerKinds: registry.containerKinds };
      const those = (folded: boolean) => [...viewTopics].flatMap(([id, is]) => (is === folded ? [id] : []));
      return roomForTrees(doc, foldTopics(foldTopics(doc, those(false), false, opts), those(true), true, opts), opts);
    },
    [viewTopics, registry.containerKinds],
  );
  /**
   * A read-only viewer's own say on the assignees' name tabs (see
   * `settings.assignees`), the way `foldOverride` is on the fold: a view,
   * never written, dropped once editing is allowed again.
   */
  const [assigneesOverride, setAssigneesOverride] = useState<AssigneeDisplay | null>(null);
  const [threatsOverride, setThreatsOverride] = useState<ThreatDisplay | null>(null);
  const [lineageOverride, setLineageOverride] = useState<LineageDisplay | null>(null);
  /** A read-only viewer's own say on `settings.shade`: another number, or none. */
  const [shadeOverride, setShadeOverride] = useState<ShadeSettings | "off" | null>(null);
  /** A read-only viewer's own way of seeing the inside of a box, over `settings.boundaryView`. */
  const [boundaryOverride, setBoundaryOverride] = useState<BoundaryView | null>(null);
  /** Their own say on whether a level starts from the one above, over `settings.inferBoundary`. */
  const [inferOverride, setInferOverride] = useState<boolean | null>(null);
  /** The reader's own way of drawing a level, where they have one. */
  const viewLevel = useMemo(
    () =>
      readOnly && (boundaryOverride || inferOverride !== null)
        ? { ...(boundaryOverride ? { boundaryView: boundaryOverride } : {}), ...(inferOverride !== null ? { inferBoundary: inferOverride } : {}) }
        : null,
    [readOnly, boundaryOverride, inferOverride],
  );
  /** The crowded sides opened on a level seen compact: this view's own, and of the last level one was opened on. */
  const [openedOn, setOpenedOn] = useState<{ focus: string | null; sides: readonly LevelSide[] }>({ focus: null, sides: [] });
  const viewLevelKey = viewLevel || openedOn.sides.length ? JSON.stringify([viewLevel, openedOn]) : null;
  /** What decides what a level draws, besides the document: for everything that asks what is on it. */
  const levelOptions = useMemo(() => ({ containerKinds: registry.containerKinds, includeHidden: showHidden, ...viewLevel }), [registry, showHidden, viewLevel]);
  const openLevelSide = useCallback((side: LevelSide, open: boolean, focus = focusStackRef.current.at(-1) ?? null) => {
    setOpenedOn((was) => {
      const others = was.focus === focus ? was.sides.filter((s) => s !== side) : [];
      return { focus, sides: open ? [...others, side] : others };
    });
  }, []);
  /** The level inside a box, as this canvas shows it. */
  const levelShown = useCallback(
    (doc: DiagramTemplate, focus: string): DiagramTemplate => {
      const opened = openedOn.focus === focus ? openedOn.sides : [];
      return viewLevel || opened.length ? scopedView(doc, focus, { ...levelOptions, opened }) : levelView(doc, focus, registry.containerKinds, showHidden);
    },
    [viewLevel, openedOn, levelOptions, registry, showHidden],
  );
  useEffect(() => {
    if (!readOnly) setAssigneesOverride(null);
  }, [readOnly]);
  // The same for the key to the notation: a viewer's toggle is theirs alone.
  const [symbolsOverride, setSymbolsOverride] = useState<boolean | null>(null);
  useEffect(() => {
    if (!readOnly) setSymbolsOverride(null);
  }, [readOnly]);
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  /**
   * Which of the document's paths are lit. View state like the tag filter —
   * never in the document, never in undo. Ids that stop existing (the path
   * was edited away in JSON) are simply never matched, so no pruning.
   */
  const [activePathIds, setActivePathIds] = useState<string[]>([]);
  /**
   * Pinned fields — view state like the lit paths, never in the document.
   * Unlike lit path ids they ARE pruned when a node vanishes (see
   * `materializeTemplate`): a chip for a field that no longer exists would
   * be a dead control and a bad path endpoint. The ref is the FACT the
   * imperative reads answer from.
   */
  const [pins, setPinsState] = useState<Pin[]>([]);
  const pinsRef = useRef<Pin[]>([]);
  /**
   * The rows the reader was just taken to, as `fieldKey`s: the one a search
   * or a pin chip jumped to, or both halves of a followed reference — the
   * foreign key here and the key it points at there.
   */
  const [highlightFields, setHighlightFields] = useState<ReadonlySet<string>>(NO_FIELDS);
  /** The node whose field grid is open, and the row to scroll to. */
  const [fieldGrid, setFieldGrid] = useState<{ nodeId: string; fieldId?: string } | null>(null);
  /** The row the inspector should put its cursor in — the field menu's Edit…. */
  const [editField, setEditField] = useState<FieldRef | null>(null);
  /**
   * Whether the inspector bar is folded down to a pill. Held here, above the
   * bar, so it survives the bar unmounting between selections: collapse it
   * once and it stays collapsed from node to node until it is opened again.
   */
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  /**
   * The hierarchy's inspector: its small form (false) or every setting.
   * Held here, so it follows the reader from box to box — small until they
   * ask for all, then all until they ask for fewer.
   */
  const [hierarchyInspectorFull, setHierarchyInspectorFull] = useState(false);
  const toggleInspector = useCallback(() => setInspectorCollapsed((c) => !c), []);
  /** The paths panel: routes between the pins. Opens from the pin strip. */
  const [pathPanelOpen, setPathPanelOpen] = useState(false);
  /** The table or field whose keys the references panel lists; shares the panel slot. */
  const [refPanel, setRefPanel] = useState<Pin | null>(null);
  /** Ignore arrow direction — the default a "how do these connect" question wants. */
  const [routeUndirected, setRouteUndirected] = useState(true);
  /** With three or more pins: dim the canvas to what lies between, or to what they reach. */
  const [routeMode, setRouteMode] = useState<"between" | "reachable">("between");
  /** The route under the pointer (lit alone) and the one clicked (kept lit alone). */
  const [hoverRoute, setHoverRoute] = useState<number | null>(null);
  const [stickyRoute, setStickyRoute] = useState<number | null>(null);
  /**
   * Past the first few routes, the rest — in the list, on the canvas, in
   * the legend — show only on request. Held as the view it was asked for,
   * so a new view (other pins, the direction toggled) folds them back.
   */
  const [routesExpandedFor, setRoutesExpandedFor] = useState<RouteView | null>(null);
  /**
   * Whether the legend is on show: the host's (`legendShown`) or the editor's
   * own, from the View menu. A view, as its folds are: nothing to undo, and
   * every picture exported still has its legend.
   */
  const [ownLegendShown, setOwnLegendShown] = useState(defaultLegendShown !== false);
  const legendShown = typeof legendShownProp === "boolean" ? legendShownProp : ownLegendShown;
  const legendShownRef = useRef(legendShown);
  legendShownRef.current = legendShown;
  const onLegendShownChangeRef = useRef(onLegendShownChange);
  onLegendShownChangeRef.current = onLegendShownChange;
  const setLegendShown = useCallback((next: boolean) => {
    if (next === legendShownRef.current) return;
    // Held at once, as the folds are: a get straight after reads this.
    legendShownRef.current = next;
    setOwnLegendShown(next);
    onLegendShownChangeRef.current?.(next);
  }, []);
  /** A legend is drawn at all: the host allows one, and nobody has hidden it. */
  const legendOn = !!legend && legendShown;
  /**
   * The legend's sections folded down to their titles: the host's
   * (`legendFolded`) or the editor's own. A view, not the document — nothing
   * to undo, and every picture exported still has the rows.
   */
  const [ownLegendFolded, setOwnLegendFolded] = useState(() => legendSections(defaultLegendFolded));
  // Keyed by content, so a host passing a fresh array each render changes nothing.
  const legendFoldedKey = (legendFoldedProp ? legendSections(legendFoldedProp) : ownLegendFolded).join(" ");
  const legendFoldedList = useMemo(() => (legendFoldedKey ? legendFoldedKey.split(" ") : []) as LegendSection[], [legendFoldedKey]);
  const legendFolded = useMemo(() => new Set(legendFoldedList) as ReadonlySet<LegendSection>, [legendFoldedList]);
  const legendFoldedRef = useRef(legendFoldedList);
  legendFoldedRef.current = legendFoldedList;
  const onLegendFoldedChangeRef = useRef(onLegendFoldedChange);
  onLegendFoldedChangeRef.current = onLegendFoldedChange;
  const setLegendFolded = useCallback((next: LegendSection[]) => {
    if (next.join(" ") === legendFoldedRef.current.join(" ")) return;
    // Held at once, not at the next render: a second call in the same
    // handler, or a get straight after, starts from this one.
    legendFoldedRef.current = next;
    setOwnLegendFolded(next);
    onLegendFoldedChangeRef.current?.(next);
  }, []);
  const toggleLegendSection = useCallback(
    (section: LegendSection) => {
      const now = legendFoldedRef.current;
      setLegendFolded(legendSections(now.includes(section) ? now.filter((s) => s !== section) : [...now, section]));
    },
    [setLegendFolded],
  );
  /** A section's title, which folds it: `legendTitle("plan", "Plan")`. */
  const legendTitle = (section: LegendSection, title: string) => (
    <LegendTitle folded={legendFolded.has(section)} onToggle={() => toggleLegendSection(section)}>
      {title}
    </LegendTitle>
  );
  /**
   * The key under the pointer in "Keys most routes use", and the one clicked:
   * every route through it lights. A kept key and a kept route are two
   * answers to "what stays lit", so keeping one lets go of the other.
   */
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const [stickyKey, setStickyKey] = useState<string | null>(null);
  /** The key-coverage panel: which keys are chosen, how coverage is scoped, what is hovered. */
  const [coverageOpen, setCoverageOpen] = useState(false);
  const [coverageKeys, setCoverageKeysState] = useState<FieldRef[]>([]);
  const coverageKeysRef = useRef<FieldRef[]>([]);
  const [coverageScope, setCoverageScope] = useState<CoverageScope>({ kind: "all" });
  const [coverageHover, setCoverageHover] = useState<FieldRef | null>(null);
  /** What the last "Find smallest set" said about its answer; cleared when the keys change by hand. */
  const [smallest, setSmallest] = useState<{ optimal: boolean; truncated: boolean } | null>(null);
  /**
   * The key-usage panel (left sidebar): which field names are picked, how a
   * table is counted, and what the search says. View state, like coverage.
   */
  const [usageOpen, setUsageOpen] = useState(false);
  const [usageQuery, setUsageQuery] = useState("");
  const [usageKeysOnly, setUsageKeysOnly] = useState(false);
  const [usageInconsistentOnly, setUsageInconsistentOnly] = useState(false);
  /** One way a picked name is stored, focused — the list and the canvas narrow to its tables. */
  const [usageVariant, setUsageVariant] = useState<{ id: string; family: string } | null>(null);
  const [usageKeys, setUsageKeysState] = useState<string[]>([]);
  const usageKeysRef = useRef<string[]>([]);
  const [usageMatch, setUsageMatch] = useState<"any" | "all">("any");
  const [usageTargets, setUsageTargets] = useState(false);
  const [usageHover, setUsageHover] = useState<string | null>(null);
  const [showTeams, setShowTeams] = useState(true);
  const [showLinks, setShowLinks] = useState(true);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  /** The match the canvas is centred on. -1 = a query typed but not yet jumped to. */
  const [searchIndex, setSearchIndex] = useState(-1);
  /** Set by "Set version tag…" so the chip it just created opens for typing. */
  const [editVersionTag, setEditVersionTag] = useState(false);
  /**
   * The right-click menu: where it is, and what it was opened on.
   *
   * Duplicate, lock, nest, align and delete lived only in toolbar menus, the
   * bottom bar and the shortcut sheet — so the gesture every canvas editor
   * answers with "here is what you can do to this" answered with the
   * browser's own menu instead.
   */
  /** The alignment snap the guide is promising, applied when the drag ends. */
  const pendingSnap = useRef<{ id: string; moving: ReadonlySet<string> } | null>(null);

  /** The alignment guide showing while a node is being dragged. */
  const [dragGuides, setDragGuides] = useState<
    { axis: "x" | "y"; at: number; from: number; to: number } | null
  >(null);
  /** The container the dragged node would land in, highlighted while it moves. */
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  /** `toggleOpen`, for the boxes' own buttons: a ref, so their context holds still while it changes. */
  const toggleOpenRef = useRef<(id: string) => void>(() => {});
  const changeChartBandsRef = useRef<(chartId: string, which: "x" | "y", change: BandChange) => void>(() => {});
  /** The node under the pointer — only tracked while `edgesOnHover` is on. */
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  /** Dormant twins of the view edges, keyed by the edge object they came from. */
  const dormantEdgeCache = useRef(new WeakMap<Edge, Edge>());

  /** Narrow picture exports to the selection. See `runDirectExport`. */
  const [exportSelectionOnly, setExportSelectionOnly] = useState(false);
  const [contextMenu, setContextMenu] = useState<
    | {
        x: number;
        y: number;
        kind: "node" | "edge" | "zone" | "pane";
        /** A line's menu: which line, and where on the canvas it was picked — where a box set into it goes. */
        edgeId?: string;
        at?: { x: number; y: number };
      }
    | { x: number; y: number; kind: "field"; ref: FieldRef }
    | null
  >(null);
  /**
   * The element whose name is open for editing on the canvas.
   *
   * F2 (and Enter on a single selection) opens it. Double-click is spoken for
   * — it drills into a node's next level, including the empty one you start a
   * decomposition from — so renaming needed a gesture that collides with
   * nothing, and F2 is what every file manager and IDE already uses.
   */
  const [renamingId, setRenamingId] = useState<string | null>(null);
  /**
   * Which timeline stop is being shown, or null when the scrubber is off.
   * Pure view state: it never reaches the document, and the scrubbed canvas is
   * a separate read-only React Flow instance, so nothing here can edit.
   */
  const [timelineCursor, setTimelineCursor] = useState<DiagramDate | null>(null);
  /**
   * The moment of its run history the canvas is showing (`events`), in ms —
   * null for now. A view, never written: each element shows its state as it
   * stood then, rebuilt from the events after it (`stateAt`).
   */
  const [historyAt, setHistoryAt] = useState<number | null>(null);
  const [timelineFuture, setTimelineFuture] = useState<TimelineFutureMode>("dim");
  /** A PNG/SVG/PDF export waiting on the states modal. Null = no modal open. */
  const [pendingExport, setPendingExport] = useState<StateExportFormat | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  /** What the last folder import had to say — warnings and registry advice, dismissable. */
  const [importNotes, setImportNotes] = useState<string[]>([]);
  /**
   * An import waiting on "Replace this diagram?". One question for the three
   * ways a document can arrive — Import's Open file… and Import folder…, and
   * a drop — asked only when it lands over something to lose (see
   * `runImport`).
   */
  const [pendingReplace, setPendingReplace] = useState<{ name: string; run: () => void } | null>(null);
  const compareInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  /**
   * The room every fit leaves round the picture. While the legend carries
   * the key to the notation it is a tall panel in the top-right corner, and a
   * picture fitted to the whole canvas ends up under it — so the fit leaves
   * the legend's width free on that side instead. Without the key this is
   * the fit it always was: the legend's few rows sit over the margin.
   */
  const fitPaddingRef = useRef<FitPadding>(FIT_MARGIN);
  /** The legend's width when last drawn with its key, and the canvas's: what the reserve is worked out from. */
  const keyedLegendWidth = useRef(0);
  const canvasWidth = useRef(0);
  /** The corner the legend stands in: one with no box under it (see legend-corner.ts). */
  const [legendAt, setLegendAt] = useState<LegendCorner>("top-right");
  const legendAtRef = useRef(legendAt);
  legendAtRef.current = legendAt;
  /** What else stands in the canvas's corners, and how far down its top ones start. */
  const cornersRef = useRef<{ taken: string[]; top: number }>({ taken: [], top: 0 });
  /**
   * Stand the legend where no box is under it with the canvas at `viewport`.
   * False when every corner has one under it, so a fit can leave it room.
   */
  const placeLegend = useCallback(
    (viewport: { x: number; y: number; zoom: number }): boolean => {
      const canvas = canvasRef.current?.querySelector<HTMLElement>(".react-flow");
      const legend = canvas?.querySelector<HTMLElement>(".as-legend");
      // One with the key to the notation has the right-hand side to itself.
      if (!canvas || !legend || legend.classList.contains("as-legend--keyed")) {
        setLegendAt("top-right");
        return true;
      }
      const size = { w: legend.offsetWidth, h: legend.offsetHeight };
      if (!size.w || !canvas.clientWidth) return true;
      const boxes = flow.getNodes().flatMap((n): ScreenRect[] => {
        const at = n.hidden || n.type === "zone" ? undefined : flow.getInternalNode(n.id);
        if (!at) return [];
        const { x, y } = at.internals.positionAbsolute;
        const w = at.measured.width ?? 0;
        // An open frame is not in the way; its name is.
        const h = n.type === "group" && !(n.data as DiagramNodeData).collapsed ? Math.min(at.measured.height ?? 0, FRAME_NAME_HEIGHT) : (at.measured.height ?? 0);
        return [{ x: x * viewport.zoom + viewport.x, y: y * viewport.zoom + viewport.y, w: w * viewport.zoom, h: h * viewport.zoom }];
      });
      const { corner, clear } = legendCorner({ pane: { w: canvas.clientWidth, h: canvas.clientHeight }, legend: size, boxes, current: legendAtRef.current, ...cornersRef.current });
      setLegendAt(clear ? corner : "top-right");
      return clear;
    },
    [flow],
  );

  /**
   * Fit the picture, its lines included. The canvas's own fit looks only at
   * the boxes, and a line that goes round (an arc past a column, a channel
   * above a row) reaches beyond them: fitted to the boxes alone, it is cut off
   * at the edge of the view. Where no line reaches out, this is the same fit
   * as ever.
   */
  const fitPicture = useCallback(
    (duration = 300) => {
      const shown = flow.getNodes().filter((n) => !n.hidden);
      const pane = canvasRef.current?.querySelector(".react-flow")?.getBoundingClientRect();
      const boxes = shown.length ? flow.getNodesBounds(shown) : null;
      if (!boxes || !pane || !(pane.width > 0) || !(pane.height > 0)) {
        return void flow.fitView({ padding: fitPaddingRef.current, maxZoom: FIT_MAX_ZOOM, duration });
      }
      let minX = boxes.x;
      let minY = boxes.y;
      let maxX = boxes.x + boxes.width;
      let maxY = boxes.y + boxes.height;
      for (const edge of flow.getEdges()) {
        if (edge.hidden) continue;
        for (const [x, y] of (edge.data as DiagramEdgeData | undefined)?.points ?? []) {
          minX = Math.min(minX, x - FIT_LINE_MARGIN);
          minY = Math.min(minY, y - FIT_LINE_MARGIN);
          maxX = Math.max(maxX, x + FIT_LINE_MARGIN);
          maxY = Math.max(maxY, y + FIT_LINE_MARGIN);
        }
      }
      const within = (padding: FitPadding) =>
        getViewportForBounds({ x: minX, y: minY, width: maxX - minX, height: maxY - minY }, pane.width, pane.height, FIT_MIN_ZOOM, FIT_MAX_ZOOM, padding);
      // The legend stands where the picture isn't. Where the picture is in
      // every corner it is fitted smaller, beside the legend.
      let padding = fitPaddingRef.current;
      if (!placeLegend(within(padding)) && pane.width >= KEY_RESERVE_MIN_CANVAS) {
        const wide = canvasRef.current?.querySelector<HTMLElement>(".as-legend")?.offsetWidth ?? 0;
        padding = { top: FIT_MARGIN, bottom: FIT_MARGIN, left: FIT_MARGIN, right: `${wide + 32}px` };
      }
      if (minX >= boxes.x && minY >= boxes.y && maxX <= boxes.x + boxes.width && maxY <= boxes.y + boxes.height) {
        return void flow.fitView({ padding, maxZoom: FIT_MAX_ZOOM, duration });
      }
      void flow.setViewport(within(padding), { duration });
    },
    [flow, placeLegend],
  );
  const searchInputRef = useRef<HTMLInputElement>(null);
  /** The inspector's Link field, so ⌘⇧K can put the cursor in it. */
  const linkInputRef = useRef<HTMLInputElement>(null);
  /** The component's outermost element — how it tells its own keys from the host's. */
  const rootRef = useRef<HTMLDivElement>(null);

  /** Identity for the keyboard claim. See `ownsKeyboard` in keys.ts. */
  const studioId = useMemo(() => Symbol("studio"), []);
  // The first editor on the page claims the keyboard, so a lone one works
  // before it has been touched.
  useEffect(() => {
    claimKeyboard(studioId, { ifFree: true });
    return () => releaseKeyboard(studioId);
  }, [studioId]);
  const abortRef = useRef<AbortController | null>(null);
  /** JSON of the last template this component emitted, so echoes don't re-sync. */
  // Seeded with the initial document so a controlled mount doesn't re-sync
  // from its own `value` prop before the user has touched anything.
  const lastEmitted = useRef<string | null>(JSON.stringify(initialTemplate));
  const meta = useRef<DiagramTemplate["meta"]>(initialTemplate.meta);
  /** Which provider each zone is on; a change here means the canvas must rebuild. */
  const zoneSignatureRef = useRef<string>(
    viewSignatureOf(initialTemplate, defaultShowHidden, null, registry.containerKinds, null),
  );
  /**
   * Whether the React Flow state currently includes provider-hidden nodes.
   *
   * NOT the same as `showHidden`. The toggle flips a render before the canvas
   * is rebuilt, so between those two moments React Flow still holds the old
   * set. Deriving with the *intent* rather than the *fact* would skip the
   * hidden-node carry-through while those nodes were still missing — and
   * delete them a frame before they were due to appear.
   */
  const rfIncludesHiddenRef = useRef(defaultShowHidden);

  /**
   * The drill-in stack: [] = the root level (C1), each entry one level
   * deeper. Pure view state, like the timeline cursor — drilling never enters
   * undo and never reaches the host. The INTENT ref feeds event handlers; the
   * FACT ref (`rfFocusRef`) records which focus the React Flow state was
   * actually materialized under, following the `rfIncludesHiddenRef` doctrine:
   * between a drill and the rebuild, deriving with the intent would judge the
   * previous canvas against the wrong view and corrupt the document.
   */
  const [focusStack, setFocusStack] = useState<string[]>([]);
  const focusId = focusStack.at(-1) ?? null;

  // ── The view: the diagram, or the same level as a hierarchy ───────────────
  // View state, like the drill stack: never in the document, so nothing is
  // authored for it and a reader switching views edits nothing.
  const [ownView, setOwnView] = useState<StudioView>(studioViewOf(defaultView) ?? "diagram");
  const studioView: StudioView = studioViewOf(viewProp) ?? ownView;
  const studioViewRef = useRef(studioView);
  studioViewRef.current = studioView;
  const onViewChangeRef = useRef(onViewChange);
  onViewChangeRef.current = onViewChange;
  const setStudioView = useCallback((next: StudioView) => {
    if (next === studioViewRef.current) return;
    studioViewRef.current = next;
    setOwnView(next);
    setHierarchyMark(null);
    onViewChangeRef.current?.(next);
  }, []);
  /** Everything on the level, rather than what shapes the hierarchy. Controlled or the editor's own, as the view is. */
  const [ownHierarchyAll, setOwnHierarchyAll] = useState(defaultHierarchyShowAll === true);
  const hierarchyAll = typeof hierarchyShowAllProp === "boolean" ? hierarchyShowAllProp : ownHierarchyAll;
  const hierarchyAllRef = useRef(hierarchyAll);
  hierarchyAllRef.current = hierarchyAll;
  const onHierarchyShowAllChangeRef = useRef(onHierarchyShowAllChange);
  onHierarchyShowAllChangeRef.current = onHierarchyShowAllChange;
  const setHierarchyAll = useCallback((next: boolean) => {
    if (next === hierarchyAllRef.current) return;
    hierarchyAllRef.current = next;
    setOwnHierarchyAll(next);
    onHierarchyShowAllChangeRef.current?.(next);
  }, []);
  /**
   * Folds stepped into under a level, outermost first, kept with the level
   * they were stepped into on: a fold is a step below one level, so another
   * level starts at its own top, however the level changed.
   */
  const [hierarchyFold, setHierarchyFold] = useState<{ focus: string | null; ids: readonly string[] }>({ focus: null, ids: [] });
  const hierarchyBelow = hierarchyFold.focus === focusId ? hierarchyFold.ids : NO_FOLDS;
  const setHierarchyBelow = useCallback((ids: readonly string[]) => {
    setHierarchyFold({ focus: focusStackRef.current[focusStackRef.current.length - 1] ?? null, ids: [...ids] });
  }, []);
  /** The element a search or a jump landed on, ringed in the hierarchy. */
  const [hierarchyMark, setHierarchyMark] = useState<string | null>(null);
  const hierarchyMarkRef = useRef(hierarchyMark);
  hierarchyMarkRef.current = hierarchyMark;
  const focusStackRef = useRef<string[]>([]);
  const rfFocusRef = useRef<string | null>(null);

  /**
   * `color` tints the toast like its subject — e.g. the zone a node moved into.
   *
   * The timer is tracked by identity rather than by message text: an earlier
   * version cleared "whatever is showing if it still reads the same", so a
   * second "Moved into Payments" two seconds after the first was dismissed
   * almost instantly by the FIRST one's timer. Repeating an action is exactly
   * when the confirmation matters most.
   */
  const toastTimer = useRef<number | null>(null);
  /**
   * True for the rest of the tick in which a host refused an edit
   * (`onBeforeChange`). Whatever asked for the edit goes on to say it
   * worked — "Tidied", "Diagram generated" — and that would replace the
   * notice saying it didn't.
   */
  const refusalHold = useRef(false);
  const showToast = useCallback((message: string, color?: string, stay = 2200) => {
    if (refusalHold.current) return;
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    // A toast that says how to undo what it reports has an Undo button in
    // place of the words, and stays long enough to reach it.
    const undo = UNDO_HINT.test(message);
    setToast({ message: undo ? message.replace(UNDO_HINT, "") : message, color, ...(undo ? { undo } : {}) });
    toastTimer.current = window.setTimeout(
      () => {
        toastTimer.current = null;
        setToast(null);
      },
      undo ? 6000 : stay,
    );
  }, []);
  useEffect(
    () => () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    },
    [],
  );
  // An import that opened as a new file said what it read in the editor that
  // read it, which a host keyed per file has just unmounted; say it here.
  // Held in a ref so StrictMode's second run says it again: the cleanup
  // above cancels the first run's hide timer, which would strand the toast.
  const handedReport = useRef<ImportReport | null | undefined>(undefined);
  useEffect(() => {
    if (handedReport.current === undefined) handedReport.current = takeImportReport();
    const report = handedReport.current;
    if (!report) return;
    setImportNotes(report.notes ?? []);
    showToast(report.message);
  }, [showToast]);

  // ── Derived template ──────────────────────────────────────────────────────

  /**
   * The document the current React Flow state was MATERIALIZED from — the
   * frame every derivation is judged against. It advances only at
   * materialization points: mount, a document import, the controlled sync,
   * the zone-rebuild effect, and undo/redo.
   *
   * It must NEVER advance during render. An earlier version updated it inside
   * the `template` useMemo, and StrictMode's double render made the second
   * pass judge the (not yet rebuilt) canvas against the already-advanced
   * frame: a node hidden under the old provider but visible under the new one
   * read as "absent but should be visible" — i.e. user-deleted — and was
   * destroyed. That is why provider toggles ate nodes in the example app
   * while passing every non-StrictMode test.
   */
  const baseRef = useRef<DiagramTemplate>(initialTemplate);
  /** Whether the canvas has a viewer's own folds in it (`viewTopics`). */
  const rfTopicsRef = useRef(false);

  /**
   * The latest derived document, for event handlers (copy, tidy, export…).
   * Synced from the pure memo in an effect — after render, so StrictMode's
   * double render writes the same settled value twice, harmlessly.
   */
  const templateRef = useRef<DiagramTemplate>(initialTemplate);

  /**
   * The scrub cursor, for the insert handlers.
   *
   * They are declared above the timeline block and only ever fire from user
   * events, so a ref keeps them out of the dependency chain — reading the
   * state directly would rebuild every insert callback on every day of a drag.
   */
  const timelineAtRef = useRef<DiagramDate | null>(null);
  /** The element being chosen for a level, if one is (use-level-adding.ts). */
  const levelPickRef = useRef<LevelPick | null>(null);

  const deriveTemplate = useCallback(
    (n: Node[], e: Edge[]): DiagramTemplate => {
      // A focused canvas is a scoped view: lift it back into the FULL
      // document (derived elements dropped, everything off-level carried from
      // the base). Branches on the FACT ref — what the RF state actually is.
      // Read against the document THIS canvas was drawn from: what stands
      // round the frame is where that document put it, and against any other
      // everything the level moved by itself would read as moved by hand.
      const focus = rfFocusRef.current;
      // A viewer folded a map for themselves: what that hides is not gone, and nothing here is an edit but a group they closed.
      if (rfTopicsRef.current) {
        const shut = new Map(n.map((node) => [node.id, !!(node.data as { collapsed?: boolean }).collapsed]));
        const other = (b: DiagramNode) => shut.has(b.id) && !isTopicKind(b.kind) && shut.get(b.id) !== !!b.collapsed;
        const base = baseRef.current;
        return base.nodes.some(other) ? { ...base, nodes: base.nodes.map((b) => (other(b) ? { ...b, collapsed: shut.get(b.id) } : b)) } : base;
      }
      if (focus && drawnForReader(n)) return assignZonesByGeometry(shownFrom(n) ?? baseRef.current, { containerKinds: registry.containerKinds });
      const lifted = focus
        ? liftScopedReactFlow(n, e, focus, {
            ...documentOptions(registry),
            meta: meta.current,
            base: shownFrom(n) ?? baseRef.current,
            includeHidden: rfIncludesHiddenRef.current,
          })
        : fromReactFlow(n, e, {
            ...documentOptions(registry),
            meta: meta.current,
            base: baseRef.current,
            allNodesPresent: rfIncludesHiddenRef.current,
          });
      // Geometry is truth in the editor: the user just dragged something, so a
      // node's zone is whichever zone it now sits in. This is what makes
      // dragging a *zone* over some nodes actually enrol them. (Drill-hidden
      // nodes keep their declared membership — their coords aren't root-space.)
      return assignZonesByGeometry(lifted, { containerKinds: registry.containerKinds });
    },
    [registry],
  );

  // Pure — same inputs, same output, no writes. Safe to double-invoke.
  const template = useMemo(() => deriveTemplate(nodes, edges), [deriveTemplate, nodes, edges]);
  /**
   * The document by its content. A pick changes the canvas's nodes, so
   * `template` is a new object with nothing in it changed; what lays the
   * whole document out again (the hierarchy) keys on this instead.
   */
  const templateJson = useMemo(() => JSON.stringify(template), [template]);
  const sameTemplateRef = useRef({ json: templateJson, doc: template });
  if (sameTemplateRef.current.json !== templateJson) sameTemplateRef.current = { json: templateJson, doc: template };
  const contentTemplate = sameTemplateRef.current.doc;

  useEffect(() => {
    templateRef.current = template;
  }, [template]);

  const visibility = useMemo(() => visibleElements(template), [template]);
  const hiddenCount = template.nodes.length - visibility.nodes.size;

  // ── Materialization: the ONE way a document becomes a canvas ──────────────

  /**
   * Re-materialize the canvas from a document, advancing every ref that marks
   * a materialization point together — the controlled sync, the rebuild
   * effect, applyTemplate, undo, and any future document-level transform all
   * share this, because a canvas rebuilt against half-advanced refs re-judges
   * (and loses) hidden nodes. Focus-aware: while drilled in, the canvas shows
   * `scopedView(doc, focus)` and the FACT ref records that; a focus whose
   * node vanished (undo, AI edit, controlled swap) prunes automatically.
   *
   * `select` names what the rebuilt canvas should have selected — the copies
   * a paste just made, say — in place of the selection carried from before.
   * It is applied IN the rebuild rather than by a follow-up `setNodes`: a
   * second write straight after a rebuild is exactly what wipes the handle
   * geometry (see the `measured` carry below).
   */
  const canvasOf = useCallback(
    (whole: DiagramTemplate, focus: string | null): { nodes: Node[]; edges: Edge[] } => {
      const doc = asFolded(whole);
      const scoped = focus ? levelShown(doc, focus) : doc;
      // A viewer's fold override is applied to the VIEW document only — the
      // base the canvas is judged against stays the document as written.
      const viewDoc = viewFold
        ? { ...scoped, settings: { ...scoped.settings, groupContents: viewFold } }
        : scoped;
      const rf = toReactFlow(viewDoc, registryKinds(registry, showHidden)) as { nodes: Node[]; edges: Edge[] };
      return focus ? decorateLevel(rf, doc, levelOwnLines(doc, focus, levelOptions), !!viewLevel) : rf;
    },
    [registry, showHidden, viewFold, viewLevel, levelOptions, levelShown, asFolded],
  );

  const materializeTemplate = useCallback(
    (doc: DiagramTemplate, select?: { nodes: readonly string[]; edges?: readonly string[] }) => {
      const stack = pruneFocusStack(doc, focusStackRef.current);
      const top = stack.at(-1) ?? null;
      if (stack.length !== focusStackRef.current.length) {
        focusStackRef.current = stack;
        setFocusStack(stack);
      }
      const keptPins = prunePins(doc, pinsRef.current);
      if (keptPins.length !== pinsRef.current.length) {
        pinsRef.current = keptPins;
        setPinsState(keptPins);
      }
      const keptKeys = coverageKeysRef.current.filter((k) => hasField(doc, k));
      if (keptKeys.length !== coverageKeysRef.current.length) {
        coverageKeysRef.current = keptKeys;
        setCoverageKeysState(keptKeys);
      }
      // A coverage scope whose root has gone would score every key at zero
      // and label a button with a missing id — fall back to the whole model.
      setCoverageScope((current) =>
        current.kind === "from" && !doc.nodes.some((n) => n.id === current.nodeId) ? { kind: "all" } : current,
      );
      meta.current = doc.meta;
      baseRef.current = doc; // materialization point
      templateRef.current = doc;
      zoneSignatureRef.current = viewSignatureOf(doc, showHidden, top, registry.containerKinds, viewFold, viewLevelKey, viewTopics);
      rfIncludesHiddenRef.current = showHidden;
      rfFocusRef.current = top;
      rfTopicsRef.current = viewTopics.size > 0;
      const rf = canvasOf(doc, top);
      const fresh = rf.nodes;

      // Carry each surviving node's DOM measurement across the rebuild.
      //
      // React Flow keeps a node's handle geometry across a `nodes` update
      // only when the incoming node already carries `measured`; unmeasured,
      // it is treated as new — handle bounds dropped — until its
      // ResizeObserver reports again. `toReactFlow` builds unmeasured
      // objects, so every rebuild used to blink every line out for a frame,
      // and it opened a window in which any further `setNodes` was fatal: a
      // write landing after the observer had re-measured but before that
      // `dimensions` change had round-tripped through React state wiped the
      // fresh handle bounds — and since the node THEN arrived measured, React
      // Flow never observed it again. No handle bounds, no edge: that was
      // "paste deleted every line on the diagram" (the paste's deferred
      // select was exactly such a write). Carried, a surviving node never
      // leaves the initialized state. One the document resized is reported
      // at its old size for a frame, as React Flow itself does for any style
      // change, until the observer — still attached — sees the new one.
      const measuredById = new Map(flow.getNodes().map((n) => [n.id, n.measured]));
      const rfNodes = fresh.map((n) => {
        const measured = measuredById.get(n.id);
        return measured?.width && measured?.height ? { ...n, measured } : n;
      });

      // Carry the selection across the rebuild for everything that still
      // exists. `toReactFlow` produces a fresh, unselected canvas, so without
      // this every undo closes the inspector — and "edit a label, press ⌘Z"
      // becomes "edit a label, press ⌘Z, find the node again".
      // A selection asked for goes through `setSelection`, not just the ref:
      // the canvas's own report of it comes next and, finding the ref already
      // equal, changes nothing, so the inspector went on showing whatever was
      // selected before (after an insert on a line, that line).
      if (select) setSelection([...select.nodes], [...(select.edges ?? [])]);
      const keepNodes = new Set(selectionRef.current.nodes);
      const keepEdges = new Set(selectionRef.current.edges);
      const selected = keepNodes.size || keepEdges.size;
      const outNodes = selected
        ? rfNodes.map((n) => (keepNodes.has(n.id) ? { ...n, selected: true } : n))
        : rfNodes;
      const outEdges = selected
        ? rf.edges.map((e) => (keepEdges.has(e.id) ? { ...e, selected: true } : e))
        : rf.edges;

      setNodes(outNodes);
      setEdges(outEdges);
      return { nodes: outNodes, edges: outEdges };
    },
    [registry, showHidden, viewFold, viewLevelKey, viewTopics, flow, setNodes, setEdges, setSelection, canvasOf],
  );

  // ── What the host hears beside onChange ───────────────────────────────────

  // Read through a ref, so a host passing fresh callbacks each render doesn't
  // rebuild every commit path below.
  const hostEvents = useRef({ onTaskDoneChange, onDocumentChange, onNodesMove, onBeforeChange, isValidConnection, onNodesAdd, onNodesDelete, onEdgesAdd, onEdgesDelete });
  hostEvents.current = { onTaskDoneChange, onDocumentChange, onNodesMove, onBeforeChange, isValidConnection, onNodesAdd, onNodesDelete, onEdgesAdd, onEdgesDelete };
  /** The document the host was last told about — what the next report is measured from. */
  const notifiedRef = useRef<DiagramTemplate>(initialTemplate);
  /**
   * Tell the host what moved between the last document it heard of and this
   * one: each task whose state changed, and — for an edit made here, not one
   * the host handed in — the edit itemised.
   */
  const notifyHost = useCallback((doc: DiagramTemplate, edited = true) => {
    const before = notifiedRef.current;
    if (before === doc) return;
    notifiedRef.current = doc;
    const { onTaskDoneChange: onTask, onDocumentChange: onDiff, onNodesMove: onMove } = hostEvents.current;
    if (onTask) {
      for (const change of taskStateChanges(before, doc)) {
        const node = doc.nodes.find((n) => n.id === change.nodeId)!;
        onTask(change.nodeId, change.state, {
          previous: change.previous,
          done: change.done,
          states: taskStatesOf(doc, node),
          node,
        });
      }
    }
    if (edited && onMove) {
      const moves = nodeMoves(before, doc);
      if (moves.length) onMove(moves, doc);
    }
    if (edited && onDiff) {
      const diff = diffTemplates(before, doc, { ignore: [] });
      const { added, removed, changed } = diff.summary;
      if (added || removed || changed || diff.meta.length) onDiff(diff, doc);
    }
    const { onNodesAdd: onAdd, onNodesDelete: onDelete, onEdgesAdd: onLink, onEdgesDelete: onUnlink } = hostEvents.current;
    if (edited && (onAdd || onDelete)) {
      const [added, removed] = addedAndRemoved(before.nodes, doc.nodes);
      if (added.length) onAdd?.(added, doc);
      if (removed.length) onDelete?.(removed, doc);
    }
    if (edited && (onLink || onUnlink)) {
      const [added, removed] = addedAndRemoved(before.edges, doc.edges);
      if (added.length) onLink?.(added, doc);
      if (removed.length) onUnlink?.(removed, doc);
    }
  }, []);

  /**
   * Put an edit to the host before it lands (`onBeforeChange`). Returns the
   * document to commit — the edit, or the host's correction of it — or null
   * when the host refused, after saying so.
   */
  /**
   * `next` with what a person's edit changed in any element's state appended
   * to its run history. A run of typing in one field is one event, not one
   * per keystroke: a change to the same paths of the same node by the same
   * person within a minute folds into the event before it.
   */
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const withPersonEvents = useCallback((previous: DiagramTemplate | null, next: DiagramTemplate): DiagramTemplate => {
    if (!previous || previous === next) return next;
    const now = Date.now();
    const by = `person:${currentUserRef.current || "Someone"}`;
    const fresh = stateEvents(previous, next, { at: new Date(now).toISOString(), by });
    if (!fresh.length) return next;
    const history = [...(next.events ?? [])];
    for (const e of fresh) {
      const last = history.at(-1);
      const samePaths = last && Object.keys(last.set).sort().join() === Object.keys(e.set).sort().join();
      if (last && last.node === e.node && last.by === e.by && samePaths && now - Date.parse(last.at) < 60_000) {
        const merged = { ...last, at: e.at, set: e.set };
        // Changed and changed back (a gate confirmed, then Undo): nothing happened.
        const undone = Object.entries(merged.set).every(
          ([path, v]) => JSON.stringify(v ?? null) === JSON.stringify(merged.was?.[path] ?? null),
        );
        if (undone) history.pop();
        else history[history.length - 1] = merged;
      } else history.push(e);
    }
    return { ...next, events: history.slice(-MAX_EVENTS) };
  }, []);

  const askHost = useCallback(
    (incoming: DiagramTemplate): DiagramTemplate | null => {
      const ask = hostEvents.current.onBeforeChange;
      const previous = notifiedRef.current;
      // A person's change to an element's STATE joins the run history (events.ts).
      const next = withPersonEvents(previous, incoming);
      // Not every commit changes the document (a selection settling, a
      // re-materialized view): the host is asked about edits, not those.
      if (!ask || next === previous || JSON.stringify(next) === JSON.stringify(previous)) return next;
      const answer = ask(next, previous);
      if (answer === false || typeof answer === "string") {
        showToast(typeof answer === "string" && answer ? answer : "That change isn't allowed here");
        refusalHold.current = true;
        window.setTimeout(() => {
          refusalHold.current = false;
        }, 0);
        return null;
      }
      if (!answer || answer === true || answer === next) return next;
      return settleRoadmap(validateTemplate(answer, documentOptions(registry)), {
        containerKinds: registry.containerKinds,
      });
    },
    [registry, showToast, withPersonEvents],
  );

  // ── Commit: snapshot for undo, then notify the host ───────────────────────

  const commit = useCallback(
    (n: Node[], e: Edge[], derived?: DiagramTemplate, coalesce?: string) => {
      const edited = derived ?? deriveTemplate(n, e);
      // A plan laid out by date is placed by its dates, so whatever this edit
      // changed — a date in the inspector, a card added or dragged — the plan
      // is re-laid in the SAME commit: one undo step, and the host only ever
      // hears of a laid-out document. A no-op on any other document.
      // And a chart that had to grow for what was put on it makes room round itself.
      const opts = { containerKinds: registry.containerKinds };
      const onCanvas = hasCharts(edited.nodes) ? canvasBoxes(n, edited) : edited;
      // So does a mind map that grew.
      const roomy = roomForTrees(baseRef.current, onCanvas === edited ? edited : roomForCharts(onCanvas, edited, opts), opts);
      const next = askHost(settleRoadmap(roomy, opts));
      if (next === null) {
        // Refused: the canvas already shows the edit, so put back the
        // document it was made on — what an undo does, with nothing to undo.
        materializeTemplate(notifiedRef.current);
        return;
      }
      // The boxes of a chart stand on their values, wherever on it one was let
      // go of: the canvas shows the document, not the hand. And the document
      // the next edit is read against is this one.
      // A mind map places itself, so an edit to one moves what nobody touched.
      // And a box that grew for a longer name or row moved what is beside it.
      if (next !== edited || onCanvas !== edited || !sameCharts(baseRef.current, next) || !drawsTrees(n, baseRef.current, next) || !drawsSizes(n, next)) ({ nodes: n, edges: e } = materializeTemplate(next));
      // The snapshot carries the full document so undo can re-materialize it
      // instead of re-deriving against whatever frame is current by then —
      // undoing across a provider toggle must not re-judge (and lose) nodes.
      // `coalesce` folds a run of keystrokes in one field into one entry; see
      // CommitOptions in history.ts.
      commitHistory({ nodes: n, edges: e, meta: meta.current, template: next }, { coalesce });
      notifyHost(next);
      if (!onChange) return;
      const json = JSON.stringify(next);
      if (json === lastEmitted.current) return;
      lastEmitted.current = json;
      onChange(next);
    },
    [commitHistory, onChange, deriveTemplate, registry, materializeTemplate, notifyHost, askHost],
  );

  /**
   * Commit whatever is in state right now — for changes applied via setNodes.
   *
   * `coalesce` names the field being edited, so a run of typing in one
   * inspector input undoes as the one edit it was rather than a character at
   * a time. Omit it for anything a person would call a single action.
   */
  /**
   * The deferred commit in flight, if any. The rebuild effect below
   * SUPERSEDES it: when the edit it was queued for also changes what the
   * canvas shows (a group folding, a provider hiding nodes), the effect
   * rebuilds and commits the rebuilt canvas itself — and the deferred commit
   * must then stand down rather than derive a second document from a store
   * the rebuild has not reached yet. That derive was judged against the
   * ALREADY-advanced base, so a node the rebuild was about to reveal read as
   * "absent but visible" — user-deleted — and was dropped: the data-loss
   * class the FACT refs exist to prevent, arriving by another door. The
   * token is what a superseded microtask checks; the coalescing key rides
   * along so the effect's commit joins the same undo run the edit meant to.
   */
  const deferredCommit = useRef<{ token: number; coalesce?: string } | null>(null);
  const commitLater = useCallback(
    (coalesce?: string, moved?: readonly string[]) => {
      const token = (deferredCommit.current?.token ?? 0) + 1;
      deferredCommit.current = { token, coalesce };
      // Read the freshest state from the store rather than the render closure.
      queueMicrotask(() => {
        if (deferredCommit.current?.token !== token) return; // superseded
        deferredCommit.current = null;
        // `moved`: boxes this edit moved. Right-angle connectors an arrangement
        // routed are corners at fixed places, and left alone a moved box's
        // would still go by way of where it was: they are routed again in the
        // same write as the move, so it is one undo step. Nothing to put right
        // (the usual case: curved lines, or connectors nobody has arranged)
        // and the edit commits as it always did.
        const doc = templateRef.current;
        const square = !!moved?.length && (resolveRouting(doc.meta?.routing) === "orthogonal" || doc.edges.some((e) => e.routing === "orthogonal"));
        if (square) {
          const lifted = deriveTemplate(flow.getNodes() as Node[], flow.getEdges() as Edge[]);
          const focus = rfFocusRef.current;
          // A dragged zone takes its members with it, and it is their connectors that have corners.
          const zonesMoved = new Set(moved!.filter(isZoneNodeId).map(fromZoneNodeId));
          const movedBoxes = zonesMoved.size
            ? [...moved!, ...lifted.nodes.filter((n) => n.zoneId && zonesMoved.has(n.zoneId)).map((n) => n.id)]
            : moved!;
          const rerouted = rerouteAfterMove(lifted, movedBoxes, {
            containerKinds: registry.containerKinds,
            ...(focus ? { frames: { drill: focus } } : {}),
          });
          if (rerouted !== lifted) {
            const next = validateTemplate(rerouted, documentOptions(registry));
            const rf = materializeTemplate(next);
            commit(rf.nodes, rf.edges, next, coalesce);
            return;
          }
        }
        commit(flow.getNodes(), flow.getEdges(), undefined, coalesce);
      });
    },
    [commit, flow, deriveTemplate, materializeTemplate, registry],
  );

  /** Whether the document folds its groups (`settings.groupContents`), read off the live document. */
  const documentFolds = useCallback(
    () => templateRef.current.settings?.groupContents === "hide",
    [],
  );

  // ── Controlled mode: adopt external value changes ─────────────────────────

  /**
   * The file the undo history belongs to. A host's change to `value` within
   * one file is an EDIT — a JSON pane, an agent, a collaborator — and lands
   * as one undo step, so the person's own history survives it; a change of
   * `activeFileId` is a different document, and starts the history afresh.
   * (A host that swaps documents without files remounts with a `key`.)
   */
  const historyFileRef = useRef(activeFileId);

  useEffect(() => {
    const fileChanged = activeFileId !== historyFileRef.current;
    historyFileRef.current = activeFileId;
    const current = (): Snapshot => ({
      nodes: flow.getNodes(),
      edges: flow.getEdges(),
      meta: meta.current,
      template: templateRef.current,
    });
    if (!value) {
      if (fileChanged) {
        resetHistory(current());
        // Another file: nothing in it changed state, it is simply what is open.
        notifiedRef.current = templateRef.current;
      }
      return;
    }
    // Compare the VALIDATED form on both sides. Comparing the raw prop against
    // the validated JSON never matches — validation fills in defaults such as
    // `fontSize`, so the guard would fail and this effect would re-sync on
    // every render. layoutIfUnpositioned is a no-op on anything this editor
    // ever emitted (always placed), so the echo guard is unaffected; it only
    // fires when the host swaps in a CONTENT doc, which lays itself out.
    // A plan laid out by date settles the same way, and for the same reason:
    // a no-op on what this editor emitted, a re-lay of an edit made elsewhere.
    const validated = settleRoadmap(
      layoutIfUnpositioned(
        validateTemplate(value, documentOptions(registry)),
        modeLayoutOptions(studioModeRef.current),
      ),
      { containerKinds: registry.containerKinds },
    );
    // Only a person in the editor approves: an approval (or a person's gate)
    // changed outside it — an agent editing the file — is put back, and the
    // corrected document written back so the file says so too (events.ts).
    const guarded = fileChanged ? null : guardPersonFields(validated, templateRef.current);
    const incoming = guarded?.reverted.length ? guarded.doc : validated;
    const json = JSON.stringify(incoming);
    // Say what was put back, and hand the host the corrected document so the
    // file stops holding the outside approval — even when, put back, nothing
    // on the canvas changes (the approval was all the edit did).
    const reportGuarded = () => {
      if (!guarded?.reverted.length) return;
      const names = [...new Set(guarded.reverted.map((r) => incoming.nodes.find((n) => n.id === r.node)?.label ?? r.node))];
      showToast(
        `Only a person approves, here in the editor: the change to ${names.slice(0, 2).join(" and ")}${names.length > 2 ? ` and ${names.length - 2} more` : ""} made outside it was undone`,
      );
      onChange?.(incoming);
    };
    if (json === lastEmitted.current) {
      // The echo of our own onChange — or a new file with the same content,
      // whose history must not reach back into the last file's.
      if (fileChanged) {
        resetHistory(current());
        notifiedRef.current = templateRef.current;
      }
      reportGuarded();
      return;
    }

    lastEmitted.current = json;
    const next = materializeTemplate(incoming);
    const snapshot: Snapshot = { nodes: next.nodes, edges: next.edges, meta: meta.current, template: incoming };
    if (fileChanged) {
      resetHistory(snapshot);
      notifiedRef.current = incoming;
    } else {
      commitHistory(snapshot);
      // The host's own edit: it knows what it changed, but whoever listens
      // for a task changing state hears of it wherever the change came from.
      notifyHost(incoming, false);
    }
    reportGuarded();
  }, [value, activeFileId, registry, materializeTemplate, resetHistory, commitHistory, flow, notifyHost, showToast, onChange]);

  /**
   * Re-render the canvas when a zone's provider changes.
   *
   * Toggling a provider only mutates that zone node's `data`, which React Flow
   * happily re-renders — but the *set* of nodes on the canvas has to change
   * too, because a provider switch reveals and hides nodes. Rebuilding from
   * the full template is what actually makes the toggle do anything.
   */
  useEffect(() => {
    // Judged against the document this canvas was MATERIALIZED from, not the
    // render closure. On a host that swaps `value` and `activeFileId` in one
    // render without remounting, the closure still holds the previous file's
    // document — and with an inline `onChange` or `registry` this effect's
    // deps change every render, so it would run, rebuild from the OLD file
    // and commit it into the new one.
    const live = templateRef.current;
    if (live !== template) return;
    const signature = viewSignatureOf(template, showHidden, focusId, registry.containerKinds, viewFold, viewLevelKey, viewTopics);
    if (signature === zoneSignatureRef.current) return;
    // The document part alone decides whether this rebuild is an EDIT
    // (provider switch, collapse — belongs in undo, host must hear) or a pure
    // VIEW change (ghost toggle, drill in/out — committing it would put a
    // do-nothing entry in the undo stack and burn a ⌘Z press on it).
    const docChanged =
      signature.split("|hidden:")[0] !== zoneSignatureRef.current.split("|hidden:")[0];
    // A rebuild replaces every node OBJECT, which silently dropped whatever
    // was selected. Inserting a zone is the case that made it visible: the
    // new zone is created selected, adding it changes the signature, the
    // rebuild ran, and the zone came back unselected — so its inspector never
    // opened and its body was not yet a drag surface, leaving "click it
    // first" as an undocumented step. Selection is view state about IDS, and
    // ids survive a rebuild, so carry it across.
    const selected = new Set(flow.getNodes().filter((n) => n.selected).map((n) => n.id));
    // The fold never eats an edit. Under `settings.groupContents: "hide"`
    // a canvas edit that gives a group contents — a card dropped into a
    // frame, a selection wrapped in one — would fold that group right here
    // and take the very cards the user just placed off the canvas. The fold
    // is for READING; an edit that fills a group is the user working, so
    // the document flips to "show" in the same commit. (Edits that arrive
    // as whole documents — import, paste, an AI reply — materialize directly
    // and never pass through here, so a generated overview folds as
    // authored.) The toolbar toggle folds it all again.
    const opts = { containerKinds: registry.containerKinds };
    const foldedBefore = foldedContainers(baseRef.current, opts);
    const newlyFolded = [...foldedContainers(template, opts)].some((id) => !foldedBefore.has(id));
    const doc = newlyFolded
      ? validateTemplate(
          { ...template, settings: { ...template.settings, groupContents: "show" } },
          documentOptions(registry),
        )
      : template;
    const next = materializeTemplate(doc);
    if (selected.size) {
      // A node the rebuild removed (hidden by a provider switch, collapsed
      // into its frame) is simply not in the new list, so it drops out here
      // without needing a special case.
      setNodes((current) =>
        current.map((n) => (selected.has(n.id) ? { ...n, selected: true } : n)),
      );
    }
    if (docChanged) {
      // This commit is the edit's commit — see `deferredCommit`.
      const pending = deferredCommit.current;
      deferredCommit.current = null;
      commit(next.nodes, next.edges, doc, pending?.coalesce);
    }
  }, [template, focusId, materializeTemplate, showHidden, viewFold, viewLevelKey, viewTopics, commit, flow, setNodes, registry]);

  /**
   * Keep a level's own work up with its contents.
   *
   * The frame of a level, what stands round it and the lines to that are drawn
   * from the document rather than held in it: the frame wraps what is inside,
   * and everything beside it makes way. So each edit here, every frame of a
   * drag included, is followed by putting those where the edited document has
   * them. Where the edit changed what there IS to draw (a line just drawn to
   * the frame becomes one of the level's own) the level is drawn again.
   *
   * None of it is an edit: the document read back is the one it was drawn
   * from, so there is nothing to commit, and a commit still on its way finds
   * the same document either side of this.
   */
  useEffect(() => {
    const focus = rfFocusRef.current;
    if (!focus || focus !== focusId || templateRef.current !== template || baseRef.current === template) return;
    const drift = levelDrift({ nodes, edges }, canvasOf(template, focus), {
      node: (n) => isBoundaryNodeId(n.id) || isGhostNodeId(n.id) || (n.data as DiagramNodeData).outside !== undefined,
      edge: (e) => isGhostEdgeId(e.id),
    });
    if (!drift) return;
    if (drift === "redraw") {
      const lines = new Set(template.edges.map((e) => e.id));
      const own = new Map([...levelOwnLines(template, focus, levelOptions)].map(([shown, id]) => [id, shown]));
      const picked = selectionRef.current;
      materializeTemplate(template, {
        nodes: picked.nodes,
        edges: picked.edges.map((id) => (lines.has(id) ? (own.get(id) ?? id) : id)),
      });
      return;
    }
    baseRef.current = template;
    meta.current = template.meta;
    setNodes((current) =>
      current.map((n) => {
        const put = drift.nodes.get(n.id);
        const now = put && !n.dragging && !n.resizing ? { ...n, ...put } : n;
        return isBoundaryNodeId(n.id) ? { ...now, data: { ...now.data, shownFrom: template } } : now;
      }),
    );
    if (drift.edges.size) setEdges((current) => current.map((e) => (drift.edges.has(e.id) ? { ...e, ...drift.edges.get(e.id) } : e)));
  }, [template, focusId, nodes, edges, canvasOf, materializeTemplate, levelOptions, setNodes, setEdges]);

  // ── Replace the whole document ────────────────────────────────────────────

  const applyTemplate = useCallback(
    (
      incoming: DiagramTemplate,
      {
        fit = true,
        coalesce,
        select,
      }: {
        fit?: boolean;
        coalesce?: string;
        /** What to leave selected — see materializeTemplate. */
        select?: { nodes: readonly string[]; edges?: readonly string[] };
      } = {},
    ) => {
      // The declaration is truth on import: a generated document usually gets
      // membership right and coordinates approximately right, so move the node
      // to match its declared zone rather than dropping the membership.
      const opts = { containerKinds: registry.containerKinds };
      const inZones = snapNodesIntoZones(validateTemplate(incoming, documentOptions(registry)), opts);
      const validated = askHost(settleRoadmap(roomForTrees(baseRef.current, inZones, opts), opts));
      if (validated === null) return false;
      const next = materializeTemplate(validated, select);
      commitHistory(
        { nodes: next.nodes, edges: next.edges, meta: meta.current, template: validated },
        { coalesce },
      );
      notifyHost(validated);
      if (onChange) {
        const json = JSON.stringify(validated);
        lastEmitted.current = json;
        onChange(validated);
      }
      if (fit) window.setTimeout(() => fitPicture(300), 50);
      return true;
    },
    [registry, materializeTemplate, commitHistory, onChange, fitPicture, notifyHost, askHost],
  );
  /**
   * `applyTemplate` as it is when something that took a while is done: a host's
   * `onChange` is often a function of what it held as it drew, and the one from
   * before the wait would put that back.
   */
  const applyRef = useRef(applyTemplate);
  applyRef.current = applyTemplate;
  const applyNow = useCallback<typeof applyTemplate>((...args) => applyRef.current(...args), []);

  // ── Node / edge mutations ─────────────────────────────────────────────────

  /** A brand-new node of `kind` at the origin, with the defaults every way of inserting one shares. */
  const freshNode = useCallback(
    (kind: string): Node => {
      const def = kindDef(registry, kind);
      const type = def.container ? "group" : def.annotation ? "annotation" : "shape";
      // A record node starts with its key row, so the box arrives as a table
      // rather than as an empty card the user has to discover the rows on.
      const fields = def.record
        ? [{ id: "id", name: "id", type: "uuid", key: "pk" as const, required: true }]
        : undefined;
      let size = def.container
        ? // A swimlane arrives as the row it is, not as a group's box.
          (KIND_DEFAULT_SIZE[kind] ?? { w: 320, h: 240 })
        : def.annotation
          ? { w: 280, h: 56 }
          : def.record
            ? { w: 230, h: fieldsBoxHeight(fields!.length) }
            : // The kind's own default (a decision diamond is squarer than a
              // card), falling back to the ordinary box.
              KIND_DEFAULT_SIZE[kind] ?? { w: 170, h: 76 };
      // Born wide enough for its own name while names fit (fit-labels.ts), so
      // dropping one in never makes the boxes beside it move to make room.
      // Not a glyph: its name stands beside its mark, and the box is the mark.
      if (!def.container && !def.annotation && !def.record && !isGlyphShape(def.shape) && fitNamesRef.current) {
        const need = titleFitWidth(
          { label: `New ${def.label}`, kind, icon: def.icon, h: size.h },
          def.shape ?? "card",
          isProcessKind(kind),
        );
        if (need && need > size.w) size = { ...size, w: need };
      }
      return {
        id: nextId(kind),
        type,
        position: { x: 0, y: 0 },
        width: size.w,
        height: size.h,
        style: { width: size.w, height: size.h },
        zIndex: def.container ? 0 : LEAF_Z_INDEX,
        selected: true,
        data: {
          label: def.annotation ? "Double-click to edit this note." : `New ${def.label}`,
          kind,
          icon: def.icon,
          description: "",
          ...(fields ? { fields } : {}),
          fontSize: 13,
          // Inserted while scrubbing: the new box belongs to the moment being
          // looked at, or it would appear to have existed all along — and in
          // "Hide later" it would vanish the instant it was created.
          ...(timelineAtRef.current ? { date: timelineAtRef.current } : {}),
        } satisfies DiagramNodeData,
      };
    },
    [registry],
  );

  /** Growing a mind map or a fishbone: use-tree-editing.ts, set up further down with what it needs. */
  const treesRef = useRef<ReturnType<typeof useTreeEditing> | null>(null);

  /** Put a chart on the canvas, ready made or bare, clear of what is there. */
  const addChart = useCallback(
    (axes: ChartAxes, label: string) => {
      if (readOnly) return;
      const node = freshNode("chart");
      const size = chartSize(axes);
      const rect = canvasRef.current?.getBoundingClientRect();
      const middle = rect ? flow.screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }) : { x: 0, y: 0 };
      const center = Number.isFinite(middle.x) && Number.isFinite(middle.y) ? middle : { x: 0, y: 0 };
      const taken = flow.getNodes().flatMap((n) => {
        if (n.hidden || n.parentId || isZoneNodeId(n.id) || isBoundaryNodeId(n.id)) return [];
        return [{ x: n.position.x, y: n.position.y, w: n.measured?.width ?? n.width ?? 0, h: n.measured?.height ?? n.height ?? 0 }];
      });
      node.data = { ...node.data, label, axes };
      // Not picked: what is picked has its settings laid over the foot of the canvas, and a new chart is looked at whole.
      node.selected = false;
      Object.assign(node, { width: size.w, height: size.h, style: { width: size.w, height: size.h } });
      node.position = freeSpot({ x: center.x - size.w / 2, y: center.y - size.h / 2, ...size }, taken);
      // A frame is written before what it will hold.
      setNodes((current) => sortByDepth([node, ...current.map((n) => ({ ...n, selected: false }))]));
      pickAdded();
      commitLater();
      window.setTimeout(() => fitPicture(300), 60);
    },
    [readOnly, freshNode, flow, setNodes, pickAdded, commitLater, fitPicture],
  );

  const addNode = useCallback(
    (kind: string) => {
      if (readOnly) return;
      if (isChartKind(kind)) return addChart(CHART_STARTERS[0].axes, "New chart");
      // A topic is the middle of a map, ready to grow.
      if (isTopicKind(kind)) return treesRef.current?.insert(TREE_STYLE_NAMES[treeStyleOf(kind)!]);
      const node = freshNode(kind);
      const w = node.width!;
      const h = node.height!;

      // Drop the new node at the centre of the *canvas element*, not the
      // window — this component is often embedded in a panel, so the viewport
      // centre is usually somewhere else entirely.
      const rect = canvasRef.current?.getBoundingClientRect();
      const middle = rect
        ? flow.screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
        : { x: 0, y: 0 };
      // On a canvas with no size (an editor in a tab that is put away) the view is not a number while a
      // fit is animated, and a box placed by it would be saved at 0, 0 with the next one on top of it.
      const center = Number.isFinite(middle.x) && Number.isFinite(middle.y) ? middle : { x: 0, y: 0 };
      const wanted = { x: center.x - w / 2, y: center.y - h / 2, w, h };
      const taken = flow.getNodes().flatMap((n) => {
        if (n.hidden || isZoneNodeId(n.id) || isBoundaryNodeId(n.id) || kindDef(registry, (n.data as DiagramNodeData).kind).container) return [];
        const at = flow.getInternalNode(n.id)?.internals.positionAbsolute ?? n.position;
        return [{ x: at.x, y: at.y, w: n.measured?.width ?? n.width ?? 0, h: n.measured?.height ?? n.height ?? 0 }];
      });
      // Several added one after another would hide each other there. On the top level what it lands
      // in may matter more than what it touches, so there it goes aside only for one it would cover.
      const covers = taken.some((t) => Math.abs(t.x - wanted.x) < w / 4 && Math.abs(t.y - wanted.y) < h / 4);
      node.position = focusId || covers ? freeSpot(wanted, taken) : { x: wanted.x, y: wanted.y };

      setNodes((current) => [...current.map((n) => ({ ...n, selected: false })), node]);
      pickAdded(node.id);
      // Inside a box it opens ready to be named, as what is added beside the frame does. A note says what it says.
      if (focusId && kind !== "text") setRenamingId(node.id);
      commitLater();
    },
    [readOnly, freshNode, flow, setNodes, pickAdded, commitLater, focusId, registry, addChart],
  );

  /** Put a box on a chart where it was double-clicked, of the kind its neighbours are, ready to be named. */
  const addOnChart = useCallback(
    (chartId: string, at: ChartAt, point: { x: number; y: number }) => {
      const chart = flow.getNode(chartId);
      const axes = (chart?.data as DiagramNodeData | undefined)?.axes;
      if (readOnly || !chart || !axes) return;
      const beside = flow.getNodes().filter((n) => n.parentId === chartId && !(n.data as DiagramNodeData).attached).map((n) => n.data as DiagramNodeData);
      const curved = isBanded(axes.y) && !!axes.y.bands!.find((b) => b.name === at.y)?.curve;
      const scaled = !isBanded(axes.x) && !isBanded(axes.y);
      // In a row of columns a box is like the others in its row; on scales, like the last one put there.
      const like = beside.filter((d) => scaled || d.at?.y === at.y).pop()?.kind as string | undefined;
      const node = freshNode(like ?? (axes.use === "wardley" ? "wardley-component" : scaled || curved ? "chart-point" : "chart-note"));
      node.data = { ...node.data, at };
      node.position = { x: Math.round(point.x - node.width! / 2), y: Math.round(point.y - node.height! / 2) };
      node.parentId = chartId;
      node.zIndex = LEAF_Z_INDEX + (chart.zIndex ?? 0) + 1;
      setNodes((current) => sortByDepth([...current.map((n) => ({ ...n, selected: false })), node]));
      pickAdded(node.id);
      setRenamingId(node.id);
      commitLater();
    },
    [readOnly, freshNode, flow, setNodes, pickAdded, commitLater],
  );

  /** Put an event on a step's edge, ready to be named: what happens if it comes up while the step runs. */
  const addOnEdge = useCallback(
    (hostId: string, icon: string | undefined, port?: string) => {
      const host = flow.getNode(hostId);
      if (readOnly || !host) return;
      const node = freshNode(port ?? (String((host.data as DiagramNodeData).kind).startsWith("bpmn-") ? "bpmn-catch" : "event"));
      const box = { x: host.position.x, y: host.position.y, w: host.width ?? host.measured?.width ?? 0, h: host.height ?? host.measured?.height ?? 0 };
      // A port stands on the right, the next below the last; an event along the foot.
      const ports = port ? flow.getNodes().filter((n) => (n.data as DiagramNodeData).attached?.to === hostId && (n.data as DiagramNodeData).attached?.side === "right").length : 0;
      const [side, at] = port ? (["right", [0.5, 0.25, 0.75][ports] ?? 0.5] as const) : (["bottom", 0.75] as const);
      node.data = { ...node.data, label: "", ...(icon ? { icon } : {}), attached: port ? { to: hostId, side: "right", at } : { to: hostId } };
      node.position = attachedPoint(box, { w: node.width!, h: node.height! }, side, at);
      node.zIndex = (host.zIndex ?? 0) + 1;
      if (host.parentId) node.parentId = host.parentId;
      else delete node.parentId;
      setNodes((current) => sortByDepth([...current.map((n) => ({ ...n, selected: false })), node]));
      pickAdded(node.id);
      setRenamingId(node.id);
      commitLater();
    },
    [readOnly, freshNode, flow, setNodes, pickAdded, commitLater],
  );

  /**
   * An in-memory fallback for the system clipboard, which needs a permission
   * the user may not have granted (and which jsdom does not implement at all).
   */
  const localClipboard = useRef<DiagramTemplate | null>(null);

  /**
   * How far the next paste lands from what it was copied from.
   *
   * The contract's 28px default is smaller than any node, so a copy covered
   * ~84% of its original and — because a single-node fragment carries no lines
   * by design, and the pasted node is selected, which lifts it a z-band — read
   * as "pasting deleted my node's edges". They were drawn underneath. Clear
   * the original, and cascade so a run of ⌘V fans out instead of stacking.
   */
  const pasteStep = useRef(0);
  /** What the cascade is counting pastes OF, so a new fragment restarts it. */
  const lastPasted = useRef<string | null>(null);

  const copySelection = useCallback(async () => {
    const ids = selectedNodeIds.filter((id) => !isZoneNodeId(id));
    // A selected zone copies as a SUBJECT: the zone plus its member nodes.
    const zoneIds = selectedNodeIds.filter(isZoneNodeId).map(fromZoneNodeId);
    if (!ids.length && !zoneIds.length) return;
    const fragment = copyFragment(templateRef.current, ids, { zones: zoneIds });
    if (!fragment.nodes.length && !fragment.zones?.length) {
      // Only what stands for something else is picked: there is nothing of its own to copy.
      showToast("That lives on another level. Go to its definition to copy it");
      return;
    }
    localClipboard.current = fragment;
    pasteStep.current = 0; // a fresh copy restarts the cascade
    try {
      await navigator.clipboard?.writeText(JSON.stringify(fragment, null, 2));
    } catch {
      // No clipboard permission — the in-memory copy still works in-app.
    }
    const parts = [
      fragment.nodes.length ? `${fragment.nodes.length} node${fragment.nodes.length === 1 ? "" : "s"}` : "",
      zoneIds.length ? `${zoneIds.length} zone${zoneIds.length === 1 ? "" : "s"}` : "",
    ].filter(Boolean);
    showToast(`Copied ${parts.join(" + ")}`);
    return fragment;
  }, [selectedNodeIds, showToast]);

  /** Reading other formats in, once it is declared (`useReadIn`, further down). */
  const readingRef = useRef<ReturnType<typeof useReadIn> | null>(null);
  /** A block in another format, off the clipboard: beside what is here, or as the document where there is nothing yet. */
  const pasteOther = useCallback(
    async (text: string, label: string) => {
      try {
        const { read: readText, offer } = readingRef.current!;
        const read = await readText(text);
        const [only] = read.diagrams;
        if (read.diagrams.length > 1 || only!.kind === "sequence" || !templateRef.current.nodes.length) {
          offer(read, { source: "the clipboard" });
          return;
        }
        await pasteClipboardRef.current(only!.doc as DiagramTemplate, `Pasted ${only!.said} from ${only!.what}`);
        setImportNotes([...only!.notes, ...read.unread]);
      } catch (err) {
        showToast(`Couldn't read that as ${label}: ${(err as Error).message}`);
      }
    },
    [showToast],
  );
  const pasteClipboardRef = useRef<(fragment?: DiagramTemplate | null, whole?: string) => Promise<void>>(async () => undefined);
  const pasteClipboard = useCallback(
    async (fragment?: DiagramTemplate | null, whole?: string) => {
      if (readOnly) return;
      let source = fragment ?? null;
      if (!source) {
        // Prefer the system clipboard so a fragment copied in another tab
        // pastes here; fall back to the in-memory copy ONLY when the system
        // clipboard could not be read at all.
        //
        // The distinction matters: clipboard text that simply isn't a fragment
        // means the user copied something else since, and re-pasting the last
        // in-app copy then looks like the editor inventing a node out of
        // nowhere. "Nothing to paste" is the honest answer.
        let reachable = false;
        let text: string | undefined;
        try {
          // A missing API is "unreachable", not "empty": jsdom and insecure
          // contexts have no clipboard at all, and there the in-memory copy is
          // the only clipboard the editor has.
          if (!navigator.clipboard?.readText) throw new Error("no clipboard");
          text = await navigator.clipboard.readText();
          reachable = true;
        } catch {
          // Permission denied or unsupported — the in-memory copy is all we have.
        }
        if (text) {
          // With the registry, or an extension kind pasted from another tab
          // is coerced back to a plain "service".
          source = parseFragment(text, documentOptions(registry));
          // Mermaid, a schema, a page with diagrams in it: asked before a list, which much of that would read as.
          const other = source ? null : otherFormat(text);
          if (other) return void (await pasteOther(text, other.label));
          // A list, as an outline or a note has one: topics.
          if (!source && treesRef.current?.pasteText(text, selectionRef.current.nodes)) return;
          if (!source) {
            // Text on the clipboard, but not ours. A run of pastes from
            // elsewhere must not keep cascading either.
            pasteStep.current = 0;
            showToast("Nothing on the clipboard to paste here");
            return;
          }
        } else if (!reachable) {
          source = localClipboard.current;
        }
      }
      if (!source?.nodes.length && !source?.zones?.length) return;
      // Topics go under the topic that is picked, as a list pasted there does.
      const under = source.nodes.some((n) => isTopicKind(n.kind)) ? (treesRef.current?.topicOf(selectionRef.current.nodes) ?? null) : null;

      // The cascade is about repeat pastes of the SAME thing. A different
      // fragment — copied in another tab, or a second copy here — starts over,
      // or a long session of pasting walks the offset off the canvas.
      const signature = JSON.stringify(source);
      if (signature !== lastPasted.current) {
        pasteStep.current = 0;
        lastPasted.current = signature;
      }

      // Pasting while drilled in pastes INTO the level: fragment roots become
      // children of the focus (their nested structure comes along untouched).
      const { template: next, newNodeIds, newZoneIds } = pasteFragment(templateRef.current, source, {
        ...documentOptions(registry),
        offset: PASTE_OFFSET * ++pasteStep.current,
        into: rfFocusRef.current,
        under,
        beside: !!whole,
      });
      // Selected as it lands, so it can be dragged away immediately. Never
      // as a follow-up `setNodes` on a timer: that second write is what
      // stripped every line off the canvas (see materializeTemplate).
      const beside = next.nodes.filter((n) => n.outside && newNodeIds.includes(n.id));
      // Beside a level's frame a copy goes to the end of its side, and a whole map below what is there: off the screen, it may be.
      applyTemplate(next, { fit: !!whole || beside.length > 0 || newNodeIds.some((id) => treeHolding(next, id)?.root === id), select: { nodes: topicsPicked(next, newNodeIds) } });
      const parts = [
        newNodeIds.length ? `${newNodeIds.length} node${newNodeIds.length === 1 ? "" : "s"}` : "",
        newZoneIds.length ? `${newZoneIds.length} zone${newZoneIds.length === 1 ? "" : "s"}` : "",
      ].filter(Boolean);
      showToast(whole ?? `Pasted ${parts.join(" + ")}${beside.length === 1 && newNodeIds.length === 1 ? " · F2 to name it" : ""}`);
    },
    [readOnly, registry, applyTemplate, showToast, pasteOther],
  );
  pasteClipboardRef.current = pasteClipboard;

  const duplicateSelection = useCallback(() => {
    if (readOnly) return;
    const ids = selectedNodeIds.filter((id) => !isZoneNodeId(id));
    const zoneIds = selectedNodeIds.filter(isZoneNodeId).map(fromZoneNodeId);
    if (!ids.length && !zoneIds.length) return;
    // Duplicate happens in the same document, so it carries direct
    // connections too: internal edges clone between the copies, boundary
    // edges re-attach their cloned end to the clone and keep the original
    // neighbour. Copy/paste deliberately stays internal-edges-only — a
    // fragment can't assume the neighbours exist wherever it lands. A
    // selected zone duplicates as a subject: the region, its members, and
    // their connections.
    const { template: next, newNodeIds } = duplicateWithConnections(templateRef.current, ids, {
      ...documentOptions(registry),
      offset: PASTE_OFFSET,
      zones: zoneIds,
      into: rfFocusRef.current,
    });
    // Selected as they land, so they can be dragged away immediately (and not
    // by a deferred `setNodes` — see materializeTemplate for why that broke).
    applyTemplate(next, { fit: next.nodes.some((n) => n.outside && newNodeIds.includes(n.id)) || newNodeIds.some((id) => treeHolding(next, id)?.root === id), select: { nodes: topicsPicked(next, newNodeIds) } });
    const what = zoneIds.length
      ? `${zoneIds.length} zone${zoneIds.length === 1 ? "" : "s"} + ${newNodeIds.length} node${newNodeIds.length === 1 ? "" : "s"}`
      : `${newNodeIds.length} node${newNodeIds.length === 1 ? "" : "s"}`;
    showToast(`Duplicated ${what} with connections`);
  }, [readOnly, selectedNodeIds, registry, applyTemplate, showToast]);

  // ── Search ────────────────────────────────────────────────────────────────

  /**
   * DOCUMENT nodes that match the query — not just the canvas's. While
   * drilled in, most of the architecture lives on other levels; a search that
   * couldn't see them would read as data loss.
   */
  // The field index exists only while a query is typed: a drag with an
  // empty search box rebuilds nothing, and a keystroke scans it with one
  // `includes` per field.
  const searching = searchQuery.trim().length > 0;
  const fieldIndex = useMemo(() => (searching ? buildFieldIndex(template) : null), [template, searching]);
  const searchMatches = useMemo((): SearchMatch[] => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const nodes: SearchMatch[] = template.nodes
      .filter(
        (n) =>
          n.id.toLowerCase().includes(q) ||
          n.label?.toLowerCase().includes(q) ||
          n.description?.toLowerCase().includes(q) ||
          String(n.kind).toLowerCase().includes(q) ||
          n.tags?.some((t) => t.toLowerCase().includes(q)),
      )
      .map((n) => ({ kind: "node", id: n.id, w: n.w, h: n.h }));
    if (!fieldIndex) return nodes;
    const byId = new Map(template.nodes.map((n) => [n.id, n]));
    const fields: SearchMatch[] = searchFields(fieldIndex, q, { limit: 200 }).flatMap((hit) => {
      const n = byId.get(hit.nodeId);
      return n
        ? [{ kind: "field", id: n.id, w: n.w, h: n.h, field: { fieldId: hit.fieldId, name: hit.name, row: hit.row, nodeLabel: hit.nodeLabel } }]
        : [];
    });
    return [...nodes, ...fields];
  }, [template, searchQuery, fieldIndex]);
  const currentMatch = searchMatches.length
    ? searchMatches[(searchIndex < 0 ? 0 : searchIndex) % searchMatches.length]
    : undefined;

  /** Declared later (needs the drill machinery); the search and Checks jump through it. */
  const navigateToNodeRef = useRef<
    (id: string, select?: { nodes?: readonly string[]; edges?: readonly string[] }) => void
  >(() => {});

  /** Select + centre one match. Enter cycles through them. */
  const jumpToMatch = useCallback(
    (index: number) => {
      const match = searchMatches[((index % searchMatches.length) + searchMatches.length) % searchMatches.length];
      if (!match) return;
      // A field hit marks its row; one the node doesn't draw opens the grid
      // on it instead (after the level has had its moment to materialise).
      const land = () => {
        if (match.kind !== "field") return;
        setHighlightFields(new Set([fieldKey({ nodeId: match.id, fieldId: match.field.fieldId })]));
        if (!match.field.row) {
          window.setTimeout(() => setFieldGrid({ nodeId: match.id, fieldId: match.field.fieldId }), 80);
        }
      };
      const internal = hierarchyOnRef.current || hotspotsOnRef.current ? undefined : flow.getInternalNode(match.id);
      if (!internal || internal.hidden) {
        // The match lives on another level (or is hidden, or folded with the
        // rest of a crowded side), or the hierarchy is up — go to it.
        navigateToNodeRef.current(match.id);
        land();
        return;
      }
      const abs = internal.internals.positionAbsolute;
      const w = (internal.measured?.width as number) ?? match.w;
      const h = (internal.measured?.height as number) ?? match.h;
      setNodes((current) => current.map((n) => ({ ...n, selected: n.id === match.id })));
      void flow.setCenter(abs.x + w / 2, abs.y + h / 2, {
        zoom: Math.max(flow.getViewport().zoom, 0.9),
        duration: 300,
      });
      land();
    },
    [searchMatches, flow, setNodes],
  );

  // ── Align / distribute ────────────────────────────────────────────────────

  const selectedDiagramIds = useMemo(
    () => selectedNodeIds.filter((id) => !isZoneNodeId(id)),
    [selectedNodeIds],
  );

  /**
   * All maths in ABSOLUTE space (children store parent-relative positions), so
   * a mixed selection across groups aligns visually; the delta is applied to
   * each node's stored position, which keeps it in its own frame.
   */
  const transformSelection = useCallback(
    (compute: (boxes: Array<{ id: string; x: number; y: number; w: number; h: number }>) => Map<string, { x: number; y: number }>) => {
      const boxes = selectedDiagramIds
        .map((id) => {
          const internal = flow.getInternalNode(id);
          if (!internal) return null;
          return {
            id,
            x: internal.internals.positionAbsolute.x,
            y: internal.internals.positionAbsolute.y,
            w: (internal.measured?.width as number) ?? 170,
            h: (internal.measured?.height as number) ?? 76,
          };
        })
        .filter((b): b is NonNullable<typeof b> => b !== null);
      if (boxes.length < 2) return;

      const targets = compute(boxes);
      if (!targets.size) return;
      setNodes((current) =>
        current.map((n) => {
          const target = targets.get(n.id);
          if (!target) return n;
          const box = boxes.find((b) => b.id === n.id)!;
          // Absolute delta applied to the stored (possibly parent-relative) position.
          return {
            ...n,
            position: { x: n.position.x + (target.x - box.x), y: n.position.y + (target.y - box.y) },
          };
        }),
      );
      setOpenMenu(null);
      commitLater(undefined, [...targets.keys()]);
    },
    [selectedDiagramIds, flow, setNodes, commitLater],
  );

  const alignSelection = useCallback(
    (mode: AlignMode) => {
      transformSelection((boxes) => {
        const minX = Math.min(...boxes.map((b) => b.x));
        const maxR = Math.max(...boxes.map((b) => b.x + b.w));
        const minY = Math.min(...boxes.map((b) => b.y));
        const maxB = Math.max(...boxes.map((b) => b.y + b.h));
        const midX = (minX + maxR) / 2;
        const midY = (minY + maxB) / 2;
        return new Map(
          boxes.map((b) => [
            b.id,
            {
              x:
                mode === "left" ? minX
                : mode === "centerX" ? midX - b.w / 2
                : mode === "right" ? maxR - b.w
                : b.x,
              y:
                mode === "top" ? minY
                : mode === "centerY" ? midY - b.h / 2
                : mode === "bottom" ? maxB - b.h
                : b.y,
            },
          ]),
        );
      });
    },
    [transformSelection],
  );

  const distributeSelection = useCallback(
    (axis: "x" | "y") => {
      transformSelection((boxes) => {
        if (boxes.length < 3) return new Map();
        const sorted = [...boxes].sort((a, b) => (axis === "x" ? a.x - b.x : a.y - b.y));
        const first = sorted[0];
        const last = sorted[sorted.length - 1];
        const span =
          axis === "x" ? last.x + last.w - first.x : last.y + last.h - first.y;
        const content = sorted.reduce((sum, b) => sum + (axis === "x" ? b.w : b.h), 0);
        const gap = (span - content) / (sorted.length - 1);
        const targets = new Map<string, { x: number; y: number }>();
        let cursor = axis === "x" ? first.x : first.y;
        for (const b of sorted) {
          targets.set(b.id, axis === "x" ? { x: cursor, y: b.y } : { x: b.x, y: cursor });
          cursor += (axis === "x" ? b.w : b.h) + gap;
        }
        return targets;
      });
    },
    [transformSelection],
  );

  // ── Tag filter + routing toggle ───────────────────────────────────────────

  /** Every tag any node carries, for the filter dropdown. */
  // ── Paths: the document's named flows, and which of them are lit ─────────
  const paths = template.paths ?? EMPTY_PATHS;
  /** The lit paths in document order, each with the colour it always wears. */
  const activePaths = useMemo(
    () =>
      paths
        .map((path, i) => ({ id: path.id, title: path.title, color: pathColor(path, i) }))
        .filter((p) => activePathIds.includes(p.id)),
    [paths, activePathIds],
  );
  // Routes between the pins. Memoised on the document's STRUCTURE — ids,
  // endpoints, anchors, direction — so a drag never re-runs a search that
  // may take its whole 300 ms budget; and only while the panel is open.
  const structureSig = useMemo(() => structureSignature(template), [template]);
  const routeColors = useMemo(
    () => transientPathColors(10, activePaths.map((p) => p.color), paths.length),
    [activePaths, paths.length],
  );
  const routeView = useMemo<RouteView | null>(() => {
    if (!pathPanelOpen || pins.length < 2) return null;
    return computeRouteView(templateRef.current, { pins, undirected: routeUndirected, mode: routeMode }, routeColors);
    // `structureSig` stands in for the template on purpose (see above).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [structureSig, pins, routeUndirected, routeMode, pathPanelOpen, routeColors]);
  /** The keys of the table or field the references panel is open on; memoised like the routes. */
  const refView = useMemo(() => {
    if (!refPanel) return null;
    return keyReferences(templateRef.current, refPanel);
    // `structureSig` stands in for the template on purpose (see above).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [structureSig, refPanel]);
  // The panel's subject went with an edit or an import: close it.
  useEffect(() => {
    if (refPanel && !hasField(template, refPanel)) setRefPanel(null);
  }, [template, refPanel]);
  // The Generate panel shares the slot and is drawn below the references
  // and paths panels in it: when it SHOWS, it must close both, or its button
  // would light up with nothing to show. Only when it shows — a failed save
  // or export also sets `panelOpen`, and with no generator its error goes to
  // the error bar instead, so closing the reader's panel would buy nothing.
  // The pins stay; Show paths brings the same view back.
  const generateShows = panelOpen && !!generate && !readOnly && ui.ai;
  useEffect(() => {
    if (!generateShows) return;
    setRefPanel(null);
    setPathPanelOpen(false);
  }, [generateShows]);
  const routesExpanded = routesExpandedFor !== null && routesExpandedFor === routeView;
  const setRoutesExpanded = useCallback((expanded: boolean) => setRoutesExpandedFor(expanded ? routeView : null), [routeView]);
  /**
   * The shown routes as transient paths — the first few or all of them, or
   * the hovered/kept one alone, or what a hovered/kept key lights. Which
   * walks is `litRoutes`, the one rule the HTML export lights by too.
   */
  const transientPaths = useMemo(() => {
    if (!routeView) return [];
    const doc = templateRef.current;
    const label = (id: string) => doc.nodes.find((n) => n.id === id)?.label ?? id;
    const focus = { expanded: routesExpanded, hoverRoute, stickyRoute, hoverKey, stickyKey };
    return litRoutes(routeView, focus, label, routeColors[0] ?? "sky").map((lit) =>
      walkToPath(doc, lit.walk, { id: `~${lit.id}`, title: lit.title, color: lit.color }),
    );
  }, [routeView, routesExpanded, hoverRoute, stickyRoute, hoverKey, stickyKey, routeColors]);
  // What overdue is measured against — a new day re-counts without an edit.
  const today = useToday();
  // Architecture, data-model and plan lint — pure over the document, so it
  // re-runs per committed edit and can never touch what persists. And once a
  // day: the plan checks read today's date for what's overdue.
  const findings = useMemo(
    () => lintTemplate(template, registry.lintRules),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- today re-runs it at midnight
    [template, registry, today],
  );
  // The sidebar's data-model analyses (neighbourhood, impact, checks, …):
  // one hook owns their state and results; the studio places the panel and
  // takes the mask. Navigation and the finding jump go through refs — they
  // are declared later.
  const analysisNavigate = useCallback((id: string) => navigateToNodeRef.current(id), []);
  const analysisNodeLabel = useCallback((id: string) => templateRef.current.nodes.find((n) => n.id === id)?.label ?? id, []);
  const jumpToFindingRef = useRef<(finding: LintFinding) => void>(() => {});
  const analysisJump = useCallback((finding: LintFinding) => jumpToFindingRef.current(finding), []);
  const ruleInfo = useCallback(
    (rule: string) => {
      const def = registry.lintRules[rule];
      return { label: def?.label ?? rule, ...(def?.description ? { description: def.description } : {}) };
    },
    [registry],
  );
  /** Excuse a finding: tag the column it is about (or its table) `lint-ignore:<rule>` — one undoable edit. */
  const ignoreFinding = useCallback(
    (finding: LintFinding) => {
      const doc = templateRef.current;
      const tag = `lint-ignore:${finding.rule}`;
      const field = finding.fields?.[0];
      const withTag = (tags: readonly string[] | undefined) => [...new Set([...(tags ?? []), tag])];
      let done = false;
      const nodes = doc.nodes.map((n) => {
        if (done) return n;
        if (field && n.id === field.nodeId && n.fields?.some((r) => r.id === field.fieldId)) {
          done = true;
          return { ...n, fields: n.fields.map((r) => (r.id === field.fieldId ? { ...r, tags: withTag(r.tags) } : r)) };
        }
        // A column the table doesn't draw has no row to tag: the table carries it.
        if (n.id === (field?.nodeId ?? finding.nodeIds?.[0])) {
          done = true;
          return { ...n, tags: withTag(n.tags) };
        }
        return n;
      });
      if (!done) return;
      applyTemplate({ ...doc, nodes }, { fit: false });
      showToast(`Ignored — tagged ${tag}`);
    },
    [applyTemplate, showToast],
  );
  /** Apply a finding's fix, whatever it is, as one undoable edit. */
  const fixFinding = useCallback(
    (finding: LintFinding) => {
      if (!finding.fix) return;
      const doc = templateRef.current;
      const fixed = applyLintFix(doc, finding.fix, {
        iconOf: (kind) => kindDef(registry, kind).icon,
        hasIcon: (icon) => !!iconArt(registry, icon),
        reference: relationDef(registry, "reference"),
      });
      if (fixed === doc) return;
      applyTemplate(fixed, { fit: false });
      showToast(fixDone(finding.fix.label));
    },
    [applyTemplate, registry, showToast],
  );
  // Compare mode's baseline from the toolbar picker (declared here: the
  // schema-changes analysis below reads it).
  const [compareTemplate, setCompareTemplate] = useState<DiagramTemplate | null>(null);
  const navigateToFieldRef = useRef<(ref: FieldRef) => void>(() => {});
  const analysisNavigateField = useCallback((ref: FieldRef) => navigateToFieldRef.current(ref), []);
  /** Save an open analysis (declared further down, with the panels it reads). */
  const saveAnalysisRef = useRef<(kind: SavedAnalysisKind) => void>(() => {});
  const analysisStateKindRef = useRef<string | undefined>(undefined);
  // The Layout panel's actions are defined further down, with the rest of Arrange.
  const layoutActionsRef = useRef({
    setLayoutPrefs: (_patch: LayoutPatch) => {},
    setDirectedPrefs: (_patch: DirectedPreferences) => {},
    resetLayoutPrefs: () => {},
    tidy: () => {},
    polishNow: () => {},
    arrangeSelected: () => {},
    straighten: () => {},
    useLayoutCandidate: (_candidate: LayoutCandidate) => {},
    askArrange: () => {},
  });
  const layoutFocus = focusId ?? null;
  const { underWay: arranging, run: runArrange, stop: stopArranging, drop: dropArranging } = useArranger();
  // What was being arranged, or asked about, isn't here any more, or isn't to be changed.
  useEffect(
    () => () => {
      abortRef.current?.abort();
      dropArranging();
    },
    [activeFileId, readOnly, dropArranging],
  );
  /** The document as the arrangement under way was asked of it, and the one on screen then: a choice made meanwhile adds to the one before. */
  const askedRef = useRef<{ template: DiagramTemplate; from: DiagramTemplate } | null>(null);
  const layoutPanelOptions = useMemo(
    () => ({
      containerKinds: registry.containerKinds,
      ...modeLayoutOptions(studioMode),
      ...(layoutFocus ? { frames: { drill: layoutFocus } as const } : {}),
    }),
    [registry, studioMode, layoutFocus],
  );
  /** Select a set of tables (a Model structure domain) — ⌘G then groups them. */
  const analysisSelect = useCallback((ids: readonly string[]) => {
    if (!ids.length) return;
    navigateToNodeRef.current(ids[0]!, { nodes: ids });
    showToast(`Selected ${ids.length} table${ids.length === 1 ? "" : "s"}${readOnly ? "" : " — ⌘G groups them"}`);
  }, [readOnly, showToast]);
  const analysis = useAnalysisSidebar({
    template,
    navigateToField: analysisNavigateField,
    diffBase: diffBase ?? compareTemplate,
    title: String(template.meta?.title ?? filename),
    nodeLabel: analysisNodeLabel,
    navigateToNode: analysisNavigate,
    findings,
    ruleInfo,
    canEdit: !readOnly && !template.meta?.folderFormat,
    onJumpFinding: analysisJump,
    onIgnoreFinding: ignoreFinding,
    onFixFinding: fixFinding,
    // `export: false` is no files at all: the panels' CSV and Markdown too.
    ...(ui.export ? { download } : {}),
    selectNodes: analysisSelect,
    ...(readOnly ? {} : { onSave: () => saveAnalysisRef.current(analysisStateKindRef.current === "neighbourhood" ? "neighbourhood" : "impact") }),
    layout: {
      options: layoutPanelOptions,
      ...(arranging && arranging.template === askedRef.current?.template ? { asked: arranging.template.settings ?? {} } : {}),
      canEdit: !readOnly,
      selected: selectedNodeIds.filter((id) => !isZoneNodeId(id)).length,
      selectedLines: selectedEdgeIds.length,
      onPrefs: (patch) => layoutActionsRef.current.setLayoutPrefs(patch),
      onDirected: (patch) => layoutActionsRef.current.setDirectedPrefs(patch),
      onReset: () => layoutActionsRef.current.resetLayoutPrefs(),
      onArrange: () => layoutActionsRef.current.tidy(),
      onPolish: () => layoutActionsRef.current.polishNow(),
      onArrangeSelection: () => layoutActionsRef.current.arrangeSelected(),
      onStraighten: () => layoutActionsRef.current.straighten(),
      onCandidate: (candidate) => layoutActionsRef.current.useLayoutCandidate(candidate),
      ...(generate && ui.ai ? { onAsk: () => layoutActionsRef.current.askArrange() } : {}),
      onJump: analysisJump,
    },
  });
  analysisStateKindRef.current = analysis.state?.kind;
  // Several routes lit at once keep their palette colours so they stay
  // distinguishable; one route singled out (hovered or kept) goes bright —
  // and so does an analysis's own walk (an impact chain under the pointer).
  const glowPaths = useMemo(
    () => (analysis.paths.length ? [...transientPaths, ...analysis.paths] : transientPaths),
    [transientPaths, analysis.paths],
  );
  /**
   * The task graph's critical path, lit while View → Show critical path is
   * on: the chain of prerequisites carrying the most work still to do. A
   * computed path, so it glows in its own colour — never the "singled out"
   * route colour a lone route takes — and Compare draws none.
   */
  const [showCritical, setShowCritical] = useState(false);
  /** Whether View → Team capacity… is open. */
  const [capacityOpen, setCapacityOpen] = useState(false);
  const [htmlSettingsOpen, setHtmlSettingsOpen] = useState(false);
  const criticalWalk = useMemo(
    () => (showCritical && !(diffBase || compareTemplate) ? criticalPath(template, { today }) : null),
    [showCritical, template, diffBase, compareTemplate, today],
  );
  const criticalPaths = useMemo<DiagramPath[]>(
    () =>
      criticalWalk
        ? [walkToPath(template, criticalWalk, { id: "~critical", title: `Critical path · ${criticalLength(criticalWalk)}`, color: "amber" })]
        : [],
    [criticalWalk, template],
  );
  const pathGlowIndex = useMemo(
    () =>
      buildPathGlowIndex(template, activePathIds, glowPaths, {
        bright: glowPaths.length === 1,
        ...(criticalPaths.length ? { steady: criticalPaths } : {}),
      }),
    [template, activePathIds, glowPaths, criticalPaths],
  );
  // Key coverage — memoised on structure like the routes, and only while open.
  const coverageResult = useMemo(
    () => (coverageOpen ? keyCoverage(templateRef.current, coverageKeys, { scope: coverageScope }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [structureSig, coverageKeys, coverageScope, coverageOpen],
  );
  const coverageGains = useMemo(
    () => (coverageOpen ? marginalGains(templateRef.current, coverageKeys, { scope: coverageScope }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [structureSig, coverageKeys, coverageScope, coverageOpen],
  );
  /** With keys chosen (or a candidate hovered) the canvas dims to what they reach. */
  const coverageMask = useMemo(() => {
    if (!coverageOpen || !coverageResult || (!coverageKeys.length && !coverageHover)) return null;
    const keep = new Set(coverageResult.reached);
    if (coverageHover) {
      const gain = coverageGains.find((g) => sameFieldRef(g.ref, coverageHover));
      for (const id of gain?.adds ?? []) keep.add(id);
      // A chosen key hovered: what it contributes is already in `reached`.
    }
    if (coverageScope.kind === "from") keep.add(coverageScope.nodeId);
    return keep;
  }, [coverageOpen, coverageResult, coverageKeys, coverageHover, coverageGains, coverageScope]);
  const coverageKeepEdges = useMemo(() => {
    if (!coverageMask) return null;
    const chosen = new Set([...coverageKeys, ...(coverageHover ? [coverageHover] : [])].map(fieldKey));
    const doc = templateRef.current;
    const carried = new Set(
      keyFields(doc)
        .filter((k) => chosen.has(fieldKey(k.ref)))
        .flatMap((k) => k.edges),
    );
    // Both ends have to be in the lit set: a chosen key's line that leads out
    // of a "from" scope is not part of what the reader can reach.
    return new Set(doc.edges.filter((e) => carried.has(e.id) && coverageMask.has(e.source) && coverageMask.has(e.target)).map((e) => e.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coverageMask, coverageKeys, coverageHover, structureSig]);
  /**
   * Which canvas node stands for each document node right now — a folded
   * group's chip for the tables inside it, a ghost for a table on another
   * level. Keyed on the canvas's ID SET rather than the node array, so a
   * drag (positions only) leaves it, and everything memoised on it, alone.
   */
  const canvasIdsKey = useMemo(() => nodes.map((n) => n.id).join("\n"), [nodes]);
  const canvasReps = useMemo(
    () => representatives(template, canvasIdsKey ? canvasIdsKey.split("\n") : []),
    [template, canvasIdsKey],
  );
  // Key usage — only while its panel is open. Field names and rows are
  // content, not structure, so it follows the template; one linear pass.
  const usageIndex = useMemo(() => (usageOpen ? fieldUsage(template) : null), [template, usageOpen]);
  const usageResults = useMemo(
    () => (usageIndex ? searchFieldUsage(usageIndex, usageQuery, { keysOnly: usageKeysOnly, inconsistentOnly: usageInconsistentOnly }) : []),
    [usageIndex, usageQuery, usageKeysOnly, usageInconsistentOnly],
  );
  const usageResult = useMemo(
    () => (usageIndex ? usageCoverage(usageIndex, usageKeys, { match: usageMatch, includeTargets: usageTargets }) : null),
    [usageIndex, usageKeys, usageMatch, usageTargets],
  );
  /**
   * With names picked (or one hovered) the canvas dims to the tables using
   * them. A hovered name not yet picked previews the set with it added; a
   * picked one shows its own share.
   */
  const usageMask = useMemo(() => {
    // A focused variant of a picked name: the tables storing it that way.
    const variant = usageVariant && usageKeys.includes(usageVariant.id)
      ? usageIndex?.byId.get(usageVariant.id)?.variants.find((v) => v.family === usageVariant.family)
      : undefined;
    if (variant && !usageHover) return new Set(variant.tables.map((t) => t.nodeId));
    if (!usageIndex || !usageResult || (!usageKeys.length && !usageHover)) return null;
    const opts = { match: usageMatch, includeTargets: usageTargets };
    const shown = !usageHover
      ? usageResult
      : usageKeys.includes(usageHover)
        ? usageCoverage(usageIndex, [usageHover], opts)
        : usageCoverage(usageIndex, [...usageKeys, usageHover], opts);
    return new Set(shown.covered.map((c) => c.nodeId));
  }, [usageIndex, usageResult, usageKeys, usageHover, usageMatch, usageTargets, usageVariant]);
  /** Lines between two tables still lit stay lit; the rest recede with their cards. */
  const usageKeepEdges = useMemo(
    () => (usageMask ? new Set(template.edges.filter((e) => usageMask.has(e.source) && usageMask.has(e.target)).map((e) => e.id)) : null),
    [usageMask, template],
  );
  /** Names are matched without regard to case, so a pick is its lowercased name, once. */
  const setUsageKeys = useCallback((names: readonly string[]) => {
    const next = [...new Set(names.map((n) => n.trim().toLowerCase()).filter(Boolean))];
    usageKeysRef.current = next;
    setUsageKeysState(next);
  }, []);
  const toggleUsageKey = useCallback(
    (id: string) => {
      const current = usageKeysRef.current;
      setUsageKeys(current.includes(id) ? current.filter((k) => k !== id) : [...current, id]);
    },
    [setUsageKeys],
  );
  /**
   * One dim mask for the canvas: the coverage panel's while it is showing
   * something, else the key-usage panel's, else the paths panel's reachable
   * set, else nothing — widened
   * to the stand-ins, so a chip hiding a kept table stays bright and a chip
   * hiding none recedes like any other card.
   */
  /** The one active analysis mask: key usage's, else the open analysis panel's. */
  const analysisMask = useMemo<AnalysisMask | null>(
    () => (usageMask ? { keep: usageMask, keepEdges: usageKeepEdges } : analysis.mask),
    [usageMask, usageKeepEdges, analysis.mask],
  );
  // ── Tasks ─────────────────────────────────────────────────────────────────

  /**
   * The task graph's structure as one string: each task's id, done flag and
   * people, and each line between two tasks. It is everything the blocked
   * marks and the People legend read, and nothing a drag or a rename changes
   * — `template` is rebuilt every frame of a drag and every keystroke of a
   * label, and a fresh blocked map each time would re-render every card on
   * the canvas. (The blocked tooltip names tasks through `taskLabelOf`.)
   */
  const taskSig = useMemo(() => {
    const work = template.nodes.filter(isWorkItem);
    if (!work.length) return "";
    const ids = new Set(work.map((n) => n.id));
    return JSON.stringify([
      // A gate's own tick, and — when it is met by a condition — the data it reads.
      work.map((n) => [
        n.id,
        n.kind,
        n.done ? 1 : 0,
        n.stage ?? "",
        // What the schedule reads: when, how far along, and what was agreed.
        { date: n.date, startDate: n.startDate, progress: n.progress, baseline: n.baseline },
        n.assignees ?? [],
        n.storyPoints ?? null,
        n.parentId ?? null,
        n.gates ?? null,
        n.gates?.some((g) => g.until) ? (n.data ?? null) : null,
      ]),
      // The containment chain above the work (roll-ups climb it) and any
      // container's capacity.
      template.nodes
        .filter((n) => !ids.has(n.id) && (n.parentId || n.capacity))
        .map((n) => [n.id, n.parentId ?? null, n.capacity ?? null]),
      template.edges
        .filter((e) => ids.has(e.source) && ids.has(e.target))
        .map((e) => [e.id, e.source, e.target, e.relation ?? "", e.direction ?? "", e.dependency ?? "", e.lag ?? 0]),
      template.settings?.capacity ?? null,
      template.settings?.baseline ?? null,
    ]);
  }, [template]);
  const taskGraph = useMemo(() => {
    if (!taskSig) return null;
    const [rawWork, rawFrames, rawLinks, capacity, baseline] = JSON.parse(taskSig) as [
      Array<[string, string, number, string, Pick<DiagramNode, "date" | "startDate" | "progress" | "baseline">, string[], number | null, string | null, NodeGate[] | null, Record<string, unknown> | null]>,
      Array<[string, string | null, number | null]>,
      Array<[string, string, string, string, string, string, number]>,
      Record<string, number> | null,
      PlanBaseline | null,
    ];
    const doc: TaskDocument = {
      nodes: [
        ...rawWork.map(([id, kind, done, stage, dates, assignees, points, parentId, gates, data]) => ({
          id,
          kind,
          done: !!done,
          ...(stage ? { stage } : {}),
          ...dates,
          assignees,
          ...(points !== null ? { storyPoints: points } : {}),
          parentId,
          ...(gates ? { gates } : {}),
          ...(data ? { data } : {}),
        })),
        ...rawFrames.map(([id, parentId, cap]) => ({ id, parentId, ...(cap !== null ? { capacity: cap } : {}) })),
      ],
      edges: rawLinks.map(([id, source, target, relation, direction, dependency, lag]) => ({
        id,
        source,
        target,
        ...(relation ? { relation } : {}),
        ...(direction ? { direction } : {}),
        ...(dependency ? { dependency } : {}),
        ...(lag ? { lag } : {}),
      })),
      ...(capacity || baseline ? { settings: { ...(capacity ? { capacity } : {}), ...(baseline ? { baseline } : {}) } } : {}),
    };
    const blocked = blockedTasks(doc);
    const byPerson = new Map<string, Set<string>>();
    for (const [id, kind, , , , assignees] of rawWork) {
      if (kind !== TASK_KIND) continue;
      for (const name of assignees) {
        if (!byPerson.has(name)) byPerson.set(name, new Set());
        byPerson.get(name)!.add(id);
      }
    }
    const done = workDone(doc);
    return {
      doc,
      blocked,
      gated: gatedWork(doc),
      ready: readyTasks(doc),
      overdue: overdueWork(doc, today),
      reached: new Set(rawWork.filter(([id, kind]) => kind === MILESTONE_KIND && done.get(id)).map(([id]) => id)),
      people: taskAssignees(doc),
      workload: new Map(taskWorkload(doc).map((w) => [w.name, w])),
      rollups: taskRollups(doc),
      plan: planProgress(doc),
      byPerson,
      // When it ends, and what decides that; null for a plan without dates.
      schedule: planSchedule(doc, { today }),
      status: planStatus(doc, { today }),
      /** What later work is in the way, and would move along. */
      inTheWay: moveLaterWork(doc).moved,
    };
  }, [taskSig, today]);
  const blockedIds = taskGraph?.blocked;
  const planWords = useMemo(
    () => (taskGraph?.status ? planStatusWords(taskGraph.status, (id) => template.nodes.find((n) => n.id === id)?.label ?? id) : null),
    [taskGraph, template],
  );

  // ── Run history: the canvas as it stood at a moment (events.ts) ───────────
  const historyMoments = useMemo(
    () => [...new Set((template.events ?? []).map((e) => Date.parse(e.at)))].sort((a, b) => a - b),
    [template.events],
  );
  // Gone from the document (an undo past them): back to now.
  useEffect(() => {
    if (historyAt !== null && !historyMoments.length) setHistoryAt(null);
  }, [historyAt, historyMoments]);
  const historyDoc = useMemo(
    () => (historyAt !== null && historyMoments.length ? stateAt(template, historyAt) : null),
    [template, historyAt, historyMoments],
  );
  /** The run history of one node, oldest first. */
  const nodeHistory = useCallback(
    (id: string): StateEvent[] => (template.events ?? []).filter((e) => e.node === id),
    [template.events],
  );
  /** Show the diagram as it stood at a moment of its history. */
  const showMoment = useCallback((at: string) => {
    const t = Date.parse(at);
    if (Number.isFinite(t)) {
      setHistoryAt(t);
      setTimelineCursor(null);
    }
  }, []);

  // ── Style rules: the document's look, as data ─────────────────────────────
  // The document's `settings.styleRules`, then the host's. Judged against
  // every derive (a rule may read anything but geometry, and is cheap), but
  // HELD by what they decide: a drag re-derives the document every frame,
  // and a new map each frame would redraw every card.
  const hostRules = useMemo(() => validateStyleRules(hostStyleRules) ?? [], [hostStyleRules]);
  // Time passes without an edit: a rule that reads it ($stale, $sinceUpdate,
  // $now) is judged again each minute — and only then.
  const readsTime = useMemo(
    () => /\$(stale|sinceUpdate|quietFor|now)/.test(JSON.stringify([template.settings?.styleRules ?? [], hostRules])),
    [template.settings?.styleRules, hostRules],
  );
  const [clockNow, setClockNow] = useState(() => Date.now());
  useEffect(() => {
    if (!readsTime) return;
    setClockNow(Date.now());
    const timer = window.setInterval(() => setClockNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [readsTime]);
  // What threatens a box is hung beside the rules' badges, by the same way.
  const anyThreats = useMemo(() => hasThreats(template), [template]);
  const canBeThreatened = useMemo(() => template.nodes.some((n) => !isWorkItem(n) && !kindDef(registry, n.kind).annotation && !kindDef(registry, n.kind).container), [template, registry]);
  /** Whether boxes and lines wear their marks: the viewer's say, else the document's (`settings.threats`). */
  const threatsShown = ((readOnly ? threatsOverride : null) ?? template.settings?.threats ?? "show") !== "hide";
  // The inspector's custom fields: the host's, then the document's own
  // (`settings.dataFields`) under any key the host doesn't define. Held by
  // content — the settings object is rebuilt with every derive.
  const docDataFieldsKey = JSON.stringify(template.settings?.dataFields ?? []);
  /**
   * A data field's name in words — what a gate's panel calls what it watches.
   * Held by content, as the fields are: it reaches every card through the
   * context, and a host's new array of the same fields must not redraw them all.
   */
  const hostFieldLabelsKey = JSON.stringify((dataFields ?? []).map((f) => [f.key, f.label ?? null]));
  const fieldLabelOf = useMemo(() => {
    const labels = new Map(
      (JSON.parse(docDataFieldsKey) as DocumentDataField[]).map((f) => [f.key, f.label ?? dataFieldLabel(f.key)] as const),
    );
    for (const [key, label] of JSON.parse(hostFieldLabelsKey) as Array<[string, string | null]>) if (label) labels.set(key, label);
    return (key: string) => labels.get(key) ?? dataFieldLabel(key);
  }, [hostFieldLabelsKey, docDataFieldsKey]);
  /** What shades the boxes: the viewer's say, else the document's (`settings.shade`). */
  const shade = readOnly && shadeOverride ? (shadeOverride === "off" ? undefined : shadeOverride) : template.settings?.shade;
  const drawnBoxes = shade || (anyThreats && threatsShown) ? nodes.flatMap((n) => (n.hidden ? [] : [documentNodeId(n.id) ?? n.id])).join("\n") : "";
  const threatened = useMemo(() => threatMarks(template, new Set(drawnBoxes.split("\n")), threatsShown), [template, drawnBoxes, threatsShown]);
  const shadeKey = shade ? JSON.stringify(shade) : "";
  const shaded = useMemo(
    () => shadeMarks(historyDoc ?? template, new Set(drawnBoxes.split("\n")), { shade: shadeKey ? (JSON.parse(shadeKey) as ShadeSettings) : null, containerKinds: registry.containerKinds, annotationKinds: registry.annotationKinds, labelOf: fieldLabelOf }),
    [template, historyDoc, drawnBoxes, shadeKey, registry, fieldLabelOf],
  );
  const ruleMatchesNow = useMemo(
    () =>
      withShade(
        withThreatBadges(
          styleRuleMatches(historyDoc ?? template, {
            extraRules: hostRules,
            today,
            now: historyAt ?? (readsTime ? clockNow : Date.now()),
          }),
          threatened,
        ),
        shaded,
      ),
    [template, historyDoc, historyAt, hostRules, today, readsTime, clockNow, threatened, shaded],
  );
  const ruleMatchesKey = useMemo(() => styleMatchesKey(ruleMatchesNow), [ruleMatchesNow]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- held by content: see above
  const ruleMatches = useMemo<StyleRuleMatches>(() => ruleMatchesNow, [ruleMatchesKey]);
  const ruleRows = useMemo(() => styleLegend(ruleMatches), [ruleMatches]);
  /** Whether the canvas draws the document's column lineage: the viewer's say, else the document's (`settings.lineage`). */
  const lineageShown = ((readOnly ? lineageOverride : null) ?? template.settings?.lineage ?? "hide") === "show";
  /** The lineage on screen: the column being traced, else all of it when it is shown. */
  const allLineage = useMemo<readonly OverlayLink[]>(() => (lineageShown ? (template.lineage ?? []).slice(0, MAX_LINEAGE_DRAWN) : []), [lineageShown, template.lineage]);
  const lineageOnScreen = analysis.lineageLinks.length ? analysis.lineageLinks : allLineage;
  const ruleLegend = useMemo(() => {
    const [threats, lineage] = [threatLegend(threatened), lineageLegend(lineageOnScreen.length)];
    return [...ruleRows, ...shadeLegend(shaded, !ruleRows.length && !threats.length && !lineage.length), ...threats, ...lineage];
  }, [ruleRows, shaded, threatened, lineageOnScreen]);
  const stylesTitle = looksTitle([[ruleRows.length > 0, "Styles"], [shaded.nodes.size > 0, `Shaded by ${shaded.label}`], [threatened.nodes.size + threatened.edges.size > 0, "Threats"], [lineageOnScreen.length > 0, "Lineage"]]);
  const inspectorDataFields = useMemo<readonly StudioDataField[] | undefined>(() => {
    const own = (JSON.parse(docDataFieldsKey) as DocumentDataField[]).map(
      (f): StudioDataField => ({ ...f, label: f.label ?? dataFieldLabel(f.key) }),
    );
    const hostKeys = new Set((dataFields ?? []).map((f) => f.key));
    const merged = [...(dataFields ?? []), ...own.filter((f) => !hostKeys.has(f.key))];
    return merged.length ? merged : undefined;
  }, [dataFields, docDataFieldsKey]);

  // The document's own task states, held by content: the list is rebuilt with
  // every derive, and a new array each frame of a drag would redraw every card.
  const taskStatesKey = (template.settings?.taskStates ?? []).join("\u0000");
  const sharedTaskStates = useMemo(
    () => (taskStatesKey ? taskStatesKey.split("\u0000") : undefined),
    [taskStatesKey],
  );
  /**
   * The View menu's task filter: the tasks it keeps bright, every other task
   * card receding. A view, like the tag filter — never saved.
   */
  const [taskFilter, setTaskFilter] = useState<TaskFilterKind | null>(null);
  // A document without tasks has no plan views to keep: open another plan and
  // it starts unfiltered, not on a filter left from two files ago.
  useEffect(() => {
    if (taskGraph) return;
    setTaskFilter(null);
    setShowCritical(false);
  }, [taskGraph]);
  const taskFilterIds = useMemo<ReadonlySet<string> | null>(() => {
    if (!taskFilter || !taskGraph) return null;
    const tasks = taskGraph.doc.nodes.filter((n) => n.kind === TASK_KIND);
    switch (taskFilter) {
      case "open":
        return new Set(tasks.filter((n) => !n.done).map((n) => n.id));
      case "ready":
        return taskGraph.ready;
      case "started":
        return new Set(tasks.filter((n) => !n.done && isStarted(n)).map((n) => n.id));
      case "blocked":
        return new Set(taskGraph.blocked.keys());
      case "overdue":
        return new Set(tasks.filter((n) => taskGraph.overdue.has(n.id)).map((n) => n.id));
    }
  }, [taskFilter, taskGraph]);
  /**
   * A task's current label by document id, read off the live document. Stable
   * on purpose: the blocked tooltip asks it when the card renders and again
   * when the pointer arrives, so a rename upstream never has to re-render
   * every card to keep the tooltip true.
   */
  const taskLabelOf = useCallback(
    (id: string) => templateRef.current.nodes.find((n) => n.id === id)?.label ?? id,
    [],
  );
  const peopleRows = taskGraph?.people ?? EMPTY_PEOPLE;
  const assigneeNames = useMemo(() => peopleRows.map((row) => row.name), [peopleRows]);
  /**
   * Everyone's colour, assigned across the whole plan at once so no two
   * people share one — the cards, the legend and the picker all ask here.
   */
  const assigneeColorOf = useMemo(() => {
    const swatches = assigneeSwatches(assigneeNames);
    return (name: string) => swatchColor(swatches.get(name) ?? assigneeSwatch(name));
  }, [assigneeNames]);
  const anyTasks = taskGraph !== null;

  /**
   * The People legend, in two strengths — both views, like the tag filter:
   * never in the document, never in undo.
   *
   *   click — `assigneeFilter`: the person's FOCUS. Their task cards stay as
   *           they are; every other node, and every line that doesn't touch
   *           one of their tasks, recedes. Click again to clear.
   *   hover — `hoveredPerson`: a quick PREVIEW. Only the task cards that
   *           aren't theirs recede; lines and everything else stay put.
   *           Hovering someone other than the focused person previews them
   *           instead, and leaving the row brings the focus back.
   *
   * Both are off while Compare is up, which draws the same canvas and would
   * inherit the muting.
   */
  const [assigneeFilter, setAssigneeFilter] = useState<string | null>(null);
  const [hoveredPerson, setHoveredPerson] = useState<string | null>(null);
  useEffect(() => {
    if (assigneeFilter && !taskGraph?.byPerson.has(assigneeFilter)) setAssigneeFilter(null);
    if (hoveredPerson && !taskGraph?.byPerson.has(hoveredPerson)) setHoveredPerson(null);
  }, [assigneeFilter, hoveredPerson, taskGraph]);
  const comparing = !!(diffBase || compareTemplate);
  /** The person being previewed — never the one already in focus, whose click wins. */
  const previewPerson = !comparing && hoveredPerson && hoveredPerson !== assigneeFilter ? hoveredPerson : null;
  const personPreview = useMemo(
    () => (previewPerson ? (taskGraph?.byPerson.get(previewPerson) ?? null) : null),
    [previewPerson, taskGraph],
  );
  const focusKeep = !comparing && assigneeFilter ? (taskGraph?.byPerson.get(assigneeFilter) ?? null) : null;
  /**
   * Every line touching one of the focused person's tasks, as a string —
   * whatever is at its other end. Read off the live document, so a line
   * drawn mid-focus counts; signed, so a drag (which rebuilds `template`
   * every frame) does not rebuild the mask and re-render every card.
   */
  const focusEdgeSig = useMemo(
    () =>
      focusKeep
        ? template.edges
            .filter((e) => focusKeep.has(e.source) || focusKeep.has(e.target))
            .map((e) => e.id)
            .join("\u0000")
        : "",
    [template, focusKeep],
  );
  /**
   * The focus as a mask: the person's tasks, and the lines they are part of.
   * The LAST fallback in the dim chain below, so an open coverage, analysis
   * or path view says what is bright. Stood down while another person is
   * previewed — the preview is about cards alone.
   */
  const assigneeMask = useMemo<AnalysisMask | null>(() => {
    if (!focusKeep || previewPerson) return null;
    return { keep: focusKeep, keepEdges: new Set(focusEdgeSig ? focusEdgeSig.split("\u0000") : []) };
  }, [focusKeep, focusEdgeSig, previewPerson]);

  /**
   * The Styles legend's focus: one style rule's elements stay as they are and
   * everything else steps back — a node rule keeps its nodes and the lines
   * between them, a line rule its lines and their ends. A view, like the
   * person focus; off while Compare is up. Signed by content, so a drag
   * doesn't rebuild the mask every frame.
   */
  const [ruleFocus, setRuleFocus] = useState<string | null>(null);
  useEffect(() => {
    if (ruleFocus && !ruleMatches.members.has(ruleFocus) && !ruleLegend.some((row) => row.id === ruleFocus)) setRuleFocus(null);
  }, [ruleFocus, ruleMatches, ruleLegend]);
  const ruleFocusSig = useMemo(() => {
    if (!ruleFocus || comparing) return "";
    if (ruleFocus === LINEAGE_ROW) return JSON.stringify([[...lineageTables(lineageOnScreen)], []]);
    const shades = shadeRowMembers(shaded, ruleFocus);
    if (shades) return JSON.stringify([[...shades], []]);
    const threats = threatRowMembers(threatened, ruleFocus);
    if (threats) {
      const lines = template.edges.filter((e) => threats.edges.has(e.id));
      return JSON.stringify([[...threats.nodes, ...lines.flatMap((e) => [e.source, e.target])], lines.map((e) => e.id)]);
    }
    const members = ruleMatches.members.get(ruleFocus);
    const rule = ruleMatches.rules.find((r) => r.id === ruleFocus);
    if (!members || !rule) return "";
    const keep = new Set<string>();
    const keepEdges: string[] = [];
    if (rule.target === "edge") {
      for (const e of template.edges) {
        if (!members.has(e.id)) continue;
        keepEdges.push(e.id);
        keep.add(e.source);
        keep.add(e.target);
      }
    } else {
      for (const id of members) keep.add(id);
      for (const e of template.edges) if (members.has(e.source) && members.has(e.target)) keepEdges.push(e.id);
    }
    return JSON.stringify([[...keep], keepEdges]);
  }, [ruleFocus, comparing, ruleMatches, template, threatened, lineageOnScreen]);
  const ruleMask = useMemo<AnalysisMask | null>(() => {
    if (!ruleFocusSig) return null;
    const [keep, keepEdges] = JSON.parse(ruleFocusSig) as [string[], string[]];
    return { keep: new Set(keep), keepEdges: new Set(keepEdges) };
  }, [ruleFocusSig]);

  /** Whether the person focus is what the dim chain is showing — it is the last fallback. */
  const personFocus = !!assigneeMask && !coverageMask && !analysisMask && !routeView && !ruleMask;
  const dimmedIds = useMemo(() => {
    const keep = coverageMask ?? analysisMask?.keep ?? routeView?.keep ?? ruleMask?.keep ?? assigneeMask?.keep ?? null;
    return keep ? keptOnCanvas(keep, canvasReps) : null;
  }, [coverageMask, analysisMask, routeView, ruleMask, assigneeMask, canvasReps]);
  const routeKeepEdges = coverageMask
    ? coverageKeepEdges
    : analysisMask
      ? analysisMask.keepEdges
      : routeView
        ? routeView.keepEdges
        : ruleMask
          ? ruleMask.keepEdges
          : (assigneeMask?.keepEdges ?? null);

  const allTags = useMemo(() => {
    const out: string[] = [];
    for (const n of template.nodes) {
      for (const t of n.tags ?? []) if (!out.includes(t)) out.push(t);
      for (const f of n.fields ?? []) for (const t of f.tags ?? []) if (!out.includes(t)) out.push(t);
    }
    return out.sort();
  }, [template]);

  const anyTeams = useMemo(() => template.nodes.some((n) => n.team), [template]);
  const anyLinks = useMemo(() => template.nodes.some((n) => n.url), [template]);
  /** Whether any line states a cardinality or a kind — what the notation choice acts on. */
  const anyCardinality = useMemo(
    // A dependency is a task graph's kind of line, not a data model's: it
    // states no cardinality, so a plan alone offers no notation choice.
    () =>
      template.edges.some(
        (e) => e.startLabel || e.endLabel || (e.relation && e.relation !== DEPENDENCY_RELATION),
      ),
    [template],
  );
  /**
   * The C4 level the top canvas shows, and whether the document says so or
   * its contents do — see c4.ts. Every drill counts on from it.
   */
  const top = useMemo(() => topLevel(template, registry), [template, registry]);
  /**
   * What the level pill says where the reader is: "C3 · Components". Counted
   * from the box that is open, not from the steps taken to reach it: opening
   * a group on the way is not a level, and a jump from search lands on the
   * same level a double-click does.
   */
  const levelFocus = focusStack[focusStack.length - 1];
  const levelName = useMemo(
    () => levelLabelAt(template, drillDepth(template, levelFocus, registry), registry, levelFocus),
    [template, levelFocus, registry],
  );
  /** Whether any box has a level inside it — when what the top level is called starts to show. */
  const anyLevels = useMemo(() => {
    const frames = new Set(registry.containerKinds);
    const byId = new Map(template.nodes.map((n) => [n.id, n]));
    return template.nodes.some((n) => {
      const parent = n.parentId ? byId.get(n.parentId) : undefined;
      return !!parent && !frames.has(parent.kind as string);
    });
  }, [template, registry]);
  /** Whether there is a level to open: any box, of any kind, with something in it or beside it. */
  const anyInsides = useMemo(() => template.nodes.some((n) => !!n.parentId), [template]);
  /** Many-to-many spelled as tables — what *Collapse junction tables* folds into one line each. */
  const junctions = useMemo(() => junctionTables(template), [template]);
  // Key coverage scores tables; a document with none has nothing for it to
  // say, so the View menu does not offer it — as *Paths* is only offered
  // when the document names one. `openCoverage()` on the ref still works.
  const anyTables = useMemo(() => template.nodes.some(storesFields), [template]);

  // Architecture lint — pure over the document, so it re-runs per committed
  // edit and can never touch what persists.

  const jumpToFinding = useCallback(
    (finding: LintFinding) => {
      // (Kept current in jumpToFindingRef below, for the checks panel.)
      const nodeIds = new Set(finding.nodeIds ?? []);
      const edgeIds = new Set(finding.edgeIds ?? []);
      // A finding about columns marks them, wherever the jump lands.
      if (finding.fields?.length) setHighlightFields(new Set(finding.fields.map(fieldKey)));
      setNodes((current) => current.map((n) => ({ ...n, selected: nodeIds.has(n.id) })));
      setEdges((current) => current.map((e) => ({ ...e, selected: edgeIds.has(e.id) })));
      // Where to aim. A rule may name only edges — the shape lint.ts documents
      // for a host's own rules — and a line has no position of its own, so its
      // ends stand in for it. They steer the view only; the SELECTION stays
      // what the rule actually blamed, or an edge-only finding would light up
      // two boxes it never accused.
      const aimAt = finding.nodeIds?.length
        ? finding.nodeIds
        : templateRef.current.edges
            .filter((e) => edgeIds.has(e.id))
            .flatMap((e) => [e.source, e.target]);
      const shown = aimAt.flatMap((id) => {
        const internal = flow.getInternalNode(id);
        return internal ? [{ ...internal.internals.positionAbsolute, width: internal.measured?.width ?? 170, height: internal.measured?.height ?? 76 }] : [];
      });
      if (shown.length) {
        showBox(flow, canvasRef.current, around(shown), shown[0]);
        return;
      }
      // Nothing to aim at is on this canvas: it lives inside a collapsed
      // group, under the document's fold, or on a level the reader is not
      // standing on — the shape a big folder import opens in, where the
      // unconnected entity the lint is complaining about is inside a chip.
      // Drill to the level that shows it, exactly as the search does, rather
      // than leaving the menu item doing nothing.
      const offender = aimAt.find((id) => templateRef.current.nodes.some((n) => n.id === id));
      if (offender) {
        navigateToNodeRef.current(offender, {
          nodes: finding.nodeIds ?? [],
          edges: finding.edgeIds ?? [],
        });
      }
    },
    [flow, setNodes, setEdges],
  );

  jumpToFindingRef.current = jumpToFinding;

  // ── Compare mode ──────────────────────────────────────────────────────────
  // The baseline can come controlled (the diffBase prop) or from the toolbar
  // file picker. While active, DiffCanvas replaces the editor's <ReactFlow>
  // JSX only — every editor hook and ref keeps running, so entering and
  // leaving compare mode cannot touch the document.
  const activeDiffBase = diffBase ?? compareTemplate;

  // The hierarchy takes the canvas the way Compare does, and gives way to it.
  // Derived here rather than in its canvas so the breadcrumbs can name the
  // folds it resolved.
  const hierarchyOn = studioView === "hierarchy" && !activeDiffBase;
  const hierarchyOnRef = useRef(hierarchyOn);
  hierarchyOnRef.current = hierarchyOn;
  // So does the ranking: which element to start with, by a number and by what relies on it.
  const hotspotsOn = studioView === "hotspots" && !activeDiffBase;
  const hotspotsOnRef = useRef(hotspotsOn);
  hotspotsOnRef.current = hotspotsOn;
  /** Another view of the level has the canvas's place, and what lights or arranges the canvas stands down. */
  const canvasAway = hierarchyOn || hotspotsOn;
  /** The registry's vocabulary as the hierarchy reads it, and the host's fold threshold. */
  /**
   * Boxes made in the hierarchy that nothing connects yet — a first box, a
   * second one at the top. The view's default reading leaves such boxes out;
   * these stay where they were made, for the editing session.
   */
  const [hierarchyKeep, setHierarchyKeep] = useState<readonly string[]>([]);
  const keepInHierarchy = useCallback((id: string) => setHierarchyKeep((current) => (current.includes(id) ? current : [...current, id])), []);
  const hierarchyKinds = useMemo(
    () => ({
      containerKinds: registry.containerKinds,
      annotationKinds: registry.annotationKinds,
      pointKinds: registry.pointKinds,
      actorKinds: actorKindsOf(registry),
      ...(typeof hierarchyMaxCells === "number" ? { maxCells: hierarchyMaxCells } : {}),
      ...(hierarchyKeep.length ? { keep: hierarchyKeep } : {}),
      // A box whose inside is being started is a level of its own, empty.
      openEmpty: true,
    }),
    [registry, hierarchyMaxCells, hierarchyKeep],
  );
  const hierarchy = useMemo(
    () =>
      hierarchyOn
        ? hierarchyView(contentTemplate, { ...hierarchyKinds, focusId, below: hierarchyBelow, showAll: hierarchyAll })
        : null,
    [hierarchyOn, contentTemplate, focusId, hierarchyBelow, hierarchyAll, hierarchyKinds],
  );
  /** How the ranking is read. View state, like the view itself. */
  const [hotspotChoice, setHotspotChoice] = useState<Pick<HotspotOptions, "number" | "lowIsWorse" | "together" | "arrows" | "order">>({});
  const hotspots = useMemo(
    () =>
      hotspotsOn
        ? hotspotView(contentTemplate, {
            ...hotspotChoice,
            focusId,
            labelOf: fieldLabelOf,
            containerKinds: registry.containerKinds,
            annotationKinds: registry.annotationKinds,
            pointKinds: registry.pointKinds,
            actorKinds: actorKindsOf(registry),
          })
        : null,
    [hotspotsOn, contentTemplate, hotspotChoice, focusId, fieldLabelOf, registry],
  );
  /** The number a switch would shade by: the one Hotspots has in use, else the one most boxes have. */
  const numberToShadeBy = (): string | undefined => {
    const numbers = documentNumbers(template, registry);
    if (hotspotChoice.number && numbers.ids.includes(hotspotChoice.number)) return hotspotChoice.number;
    const many = (id: string) => template.nodes.filter((n) => numbers.of(id, n.id, "total")).length;
    return numbers.ids.map((id) => ({ id, count: many(id) })).filter(({ count }) => count > 0).sort((a, b) => b.count - a.count)[0]?.id;
  };
  /** The shading brought up to how the ranking reads its number; only a number it is shaded by already, unless it is being switched on. */
  const reshade = (change: { lowIsWorse?: boolean; together?: PartsTogether }, on = shade?.by === hotspots?.number.id) => {
    if (!on || !hotspots) return;
    const { id, label, unit } = hotspots.number;
    const low = change.lowIsWorse ?? hotspots.lowIsWorse;
    const parts = change.together ?? hotspots.together;
    // What its name says already isn't written down.
    setShade({ by: id, ...(low === lowIsWorseFor(id, label) ? {} : { worse: low ? "low" : "high" }), ...(parts === togetherFor(id, label, unit) ? {} : { parts }) });
  };
  const hierarchyBelowRef = useRef<readonly string[]>([]);
  hierarchyBelowRef.current = hierarchy?.below ?? [];
  const hierarchyViewRef = useRef(hierarchy);
  hierarchyViewRef.current = hierarchy;
  // While the hierarchy is up nothing reports the selection but the
  // hierarchy itself: what an undo took away is dropped from it here, as the
  // canvas's own report would have dropped it.
  useEffect(() => {
    if (!hierarchyOn) return;
    const nodeIds = new Set(template.nodes.map((n) => n.id));
    const edgeIds = new Set(template.edges.map((e) => e.id));
    const { nodes: picked, edges: pickedEdges } = selectionRef.current;
    const keep = picked.filter((id) => nodeIds.has(id) || isZoneNodeId(id));
    const keepEdges = pickedEdges.filter((id) => edgeIds.has(id));
    if (keep.length !== picked.length || keepEdges.length !== pickedEdges.length) setSelection(keep, keepEdges);
  }, [hierarchyOn, template, setSelection]);
  /** The cell the hierarchy draws picked: the selection, while it is one box. */
  const hierarchyPick = selectedNodeIds.length === 1 && !selectedEdgeIds.length ? selectedNodeIds[0]! : null;
  const clearHierarchyMark = useCallback(() => setHierarchyMark(null), []);
  /** The hierarchy view's own pan and zoom, for the toolbar's Fit and zoom readout. */
  const hierarchyPane = useRef<HierarchyPane | null>(null);
  const onHierarchyZoom = useCallback(
    (next: number) => setZoom((current) => (Math.round(current * 100) === Math.round(next * 100) ? current : next)),
    [],
  );

  const diff = useMemo(
    () => (activeDiffBase ? diffTemplates(activeDiffBase, template) : null),
    [activeDiffBase, template],
  );
  /** Compare's task line: what moved in the plan since the baseline. */
  const taskDiff = useMemo(
    () =>
      activeDiffBase && (activeDiffBase.nodes.some(isWorkItem) || template.nodes.some(isWorkItem))
        ? taskChanges(activeDiffBase, template)
        : null,
    [activeDiffBase, template],
  );

  const loadCompareFile = useCallback(
    async (file: File) => {
      try {
        const raw = JSON.parse(await file.text());
        // A content doc as the baseline lays itself out — its removed nodes
        // render in the diff overlay, and the origin pile-up is not a layout.
        setCompareTemplate(
          layoutIfUnpositioned(
            validateTemplate(raw, documentOptions(registry)),
            modeLayoutOptions(studioMode),
          ),
        );
        // Compare takes over the canvas; leaving the scrubber "on" underneath
        // would make the toolbar claim a mode the canvas is not in.
        setTimelineCursor(null);
        showToast(`Comparing against ${file.name}`);
      } catch (err) {
        setError(`Could not load ${file.name}: ${(err as Error).message}`);
        setPanelOpen(true);
      }
    },
    [registry, showToast],
  );

  // ── Canvas tools ──────────────────────────────────────────────────────────
  //
  // Below compare mode rather than up with the other refs: both gestures have
  // to stand down while DiffCanvas is on screen. It renders its own
  // <ReactFlow> — with its own pane — inside this canvas, so a band there
  // would draw over a read-only diff and quietly re-select the editor's
  // elements underneath it, in coordinates taken from a flow that is no longer
  // mounted.

  /**
   * The Select tool's rubber band — ours, not React Flow's.
   *
   * React Flow only starts a band on a press that lands on the bare pane, so
   * its band cannot begin on top of a box; and it resets the selection at the
   * start of every drag, so it cannot merge. Both are the point of the tool.
   */
  const banding = tool === "select" && !activeDiffBase;
  const { bandRef, onPointerDownCapture: onMarqueePointerDown } = useMarqueeSelect({
    enabled: banding,
    surfaceRef: canvasRef,
    flow,
    setNodes,
    setEdges,
  });

  // React Flow's band, the Cursor tool's, catches a region on the same terms
  // as ours: only when it takes in all of it.
  useZonesWholeInBand({ flow, setNodes, keepRef: mergeBase });

  // ⇧+click takes in every line — or every box, frame, note or region — the
  // straight line from the last click to this one crosses (line-sweep.ts).
  // Not over Compare's canvas or the hierarchy: neither is this flow.
  const sweepOn = !activeDiffBase && !canvasAway;
  const { optionsStore } = useReactFlowStoreApi();
  // React Flow's ⇧ band starts on the first pixel moved, so a ⇧+click whose
  // pointer drifted is a band to it — the sweep settles that as the click.
  const flowBand = useMemo(
    () => ({
      active: () => optionsStore.getState().userSelectionActive,
      dismiss: () => optionsStore.setState({ nodesSelectionActive: false }),
    }),
    [optionsStore],
  );
  const sweep = useLineSweep({
    enabled: sweepOn,
    surfaceRef: canvasRef,
    flow,
    setNodes,
    setEdges,
    onSelect: setSelection,
    band: flowBand,
  });

  const onCanvasPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      onMarqueePointerDown(event);
      sweep.onPointerDownCapture(event);
      mergeBase.current = null;
      if (activeDiffBase) return;
      if (event.button !== 0 || !(event.metaKey || event.ctrlKey || event.shiftKey)) return;
      // Only a band gesture arms the merge. A ⌘-CLICK on a box is React Flow's
      // own add/remove toggle, and restoring the pre-click set would undo the
      // remove — so ⌘ arms it on the bare pane alone. ⇧ is React Flow's band
      // key, and its band starts wherever ⇧ is pressed, a box included, so ⇧
      // arms it anywhere on the canvas. Neither reaches a click: the merge is
      // dropped on the pointerup before it.
      const target = event.target as HTMLElement | null;
      const shiftOnly = event.shiftKey && !event.metaKey && !event.ctrlKey;
      if (!target?.classList.contains("react-flow__pane") && !(shiftOnly && target?.closest(".react-flow__pane"))) return;
      mergeBase.current = {
        nodes: new Set(flow.getNodes().filter((n) => n.selected).map((n) => n.id)),
        edges: new Set(flow.getEdges().filter((e) => e.selected).map((e) => e.id)),
      };
    },
    [activeDiffBase, flow, onMarqueePointerDown, sweep.onPointerDownCapture],
  );

  // ── Timeline mode ─────────────────────────────────────────────────────────
  // The stops ARE the document's own dates, so the scrubber offers itself the
  // moment something is dated and withdraws when the last date is removed —
  // there is no separate timeline to keep in sync with the diagram.
  const timeline = useMemo(() => templateTimeline(template), [template]);
  // Compare and timeline are both views of the same canvas, and a host can
  // turn compare on via the `diffBase` prop at any moment. Deciding the
  // precedence once, here, is what keeps the toolbar, the bar, and the canvas
  // from ever disagreeing about which mode is on.
  const timelineActive = timelineCursor !== null && timeline.stops.length > 0 && !activeDiffBase;
  const timelineAt = timelineActive ? timelineCursor : null;

  /**
   * What is dated after the cursor. Asked in "dim" mode deliberately: the sets
   * are the same either way, and that mode returns the document as-is instead
   * of allocating a filtered copy on every day of a drag.
   */
  const timelineViewState: TimelineView | null = useMemo(
    () => (timelineAt ? timelineView(template, timelineAt, "dim") : null),
    [template, timelineAt],
  );
  const timelineFutureIds = timelineViewState?.future ?? null;

  // The view already counted — re-summing the sets here was a second copy of
  // the same formula that had to stay in agreement by luck.
  const timelineFutureCount = timelineViewState?.futureCount ?? 0;

  const enterTimeline = useCallback(() => {
    setHistoryAt(null);
    // Open on today, held inside the plan's own span — "what changes from
    // here" is the question, not "what did we start with".
    setTimelineCursor(openingCursor(timeline));
    setCompareTemplate(null);
    setOpenMenu(null);
  }, [timeline]);

  /** Jump to the next real dated point in a direction. */
  const stepTimelineStop = useCallback(
    (direction: 1 | -1) => {
      setTimelineCursor((current) => {
        if (current === null) return current;
        const next =
          direction === 1
            ? timeline.stops.find((s) => s > current)
            : [...timeline.stops].reverse().find((s) => s < current);
        return next ?? current;
      });
    },
    [timeline.stops],
  );

  /**
   * The timeline applied as a DISPLAY pass, over the canvas the editor is
   * already holding.
   *
   * Deliberately NOT a re-materialization. The editor derives its document
   * from its canvas, so a canvas rebuilt without the later elements would read
   * as "the user deleted them" — the exact failure the provider machinery
   * exists to prevent. Flagging a complete node array instead means `nodes`
   * stays whole, `fromReactFlow` is untouched, dragging and inserting behave
   * normally while scrubbing, and moving the cursor a day costs one map
   * instead of a full rebuild.
   */
  const { nodes: viewNodes, edges: viewEdges } = useMemo(() => {
    const scrubbed = applyTimelineView(nodes, edges, timelineFutureIds, timelineFuture);
    // What stands for what on this canvas — a chip for the tables folded
    // into it, one line for a bundle of edges — so a lit or kept element the
    // canvas hides shows on its stand-in. Only while something is lit or
    // kept; the common case stays a pass-through.
    const standIns = pathGlowIndex || routeKeepEdges ? canvasStandIns(template, scrubbed.nodes, scrubbed.edges) : null;
    // Lit paths glow. After the timeline pass (a hidden node stays hidden),
    // before the lifts below, which append their classes rather than replace.
    const replayed = historyDoc ? applyHistoryView(scrubbed.nodes, historyDoc, template) : scrubbed.nodes;
    const lit = applyPathView(replayed, scrubbed.edges, pathGlowIndex, standIns);
    // Everything outside the pins' reach recedes (nodes take the same
    // treatment through the studio context, where the renderer dims).
    const view = { nodes: lit.nodes, edges: applyOutsideView(lit.edges, routeKeepEdges, standIns) };
    // Manual z-index mode (see the <ReactFlow> props) drops React Flow's
    // built-in elevate-on-select, so restore it here as a display pass: a
    // selected node floats above whatever it is dragged across. Containers
    // stay put — lifting one would put its translucent body over the edges
    // pinned below the leaf band, washing out its own children's wiring.
    // The lift clears every stacking band at once: one band's worth would
    // merely tie a selected node with whatever is nested on top of it.
    return {
      ...view,
      nodes: view.nodes.map((n) => {
        // The frame a dragged node is about to land in says so while the
        // drag is happening, rather than in a toast after the drop.
        const lifted =
          n.selected && n.type !== "group" && n.type !== "zone"
            ? { ...n, zIndex: (n.zIndex ?? 0) + SELECT_ELEVATION }
            : n;
        return n.id === dropTargetId
          ? { ...lifted, className: `${lifted.className ?? ""} as-node--droptarget`.trim() }
          : lifted;
      }),
      // A SELECTED edge is lifted above every node, and it has to be: its
      // endpoint handles sit exactly where the node's own (invisible, but
      // still clickable) connect handles are, and the node paints above the
      // edge layer. Pressing the handle started a new connection instead of
      // moving the endpoint — so the documented "drag an endpoint to pin
      // where the line attaches" gesture was unreachable on every fresh edge.
      // Unselected edges stay under the cards, which is the design.
      edges: view.edges.map((e) =>
        e.selected ? { ...e, zIndex: (e.zIndex ?? 0) + SELECTED_EDGE_ELEVATION } : e,
      ),
    };
  }, [nodes, edges, timelineFutureIds, timelineFuture, dropTargetId, pathGlowIndex, routeKeepEdges, template, historyDoc]);

  /**
   * Whether any line is a task DEPENDENCY — the one kind that stays hidden
   * until hovered whatever `edgesOnHover` says (see tasks.ts). Without one,
   * nothing below costs anything.
   */
  const anyDependency = useMemo(
    () => template.edges.some((e) => e.relation === DEPENDENCY_RELATION),
    [template],
  );
  /** Whether a level's view keeps lines back for its boxes to show: a dependency's rule, for another reason. */
  const anyKeptBack = useMemo(() => viewEdges.some((e) => (e.data as DiagramEdgeData | undefined)?.hush === "line"), [viewEdges]);
  /** Canvas ids a dependency, or a line kept back, touches — the only nodes whose hover matters for them. */
  const dependencyEnds = useMemo(() => {
    const out = new Set<string>();
    if (!anyDependency && !anyKeptBack) return out;
    for (const e of viewEdges) {
      if (!drawnOnAsking(e.data as DiagramEdgeData | undefined)) continue;
      out.add(e.source);
      out.add(e.target);
    }
    return out;
  }, [anyDependency, anyKeptBack, viewEdges]);

  /**
   * The edges-on-hover pass, after every other display pass: a connection
   * shows when the pointer is over a node it touches (or a group holding
   * one), when either end is selected, or when it is selected itself. The
   * rest wear `as-edge--dormant`, which the stylesheet fades to nothing.
   * Kept out of the memo above so a hover costs one map over the edges,
   * not the timeline and path work too.
   *
   * A task DEPENDENCY gets the same treatment with or without the setting —
   * it is the long-range line of a plan, drawn only for the task you are
   * looking at — and only for its OWN ends: hovering a group doesn't light
   * the dependencies of everything inside it. A lit path still draws one.
   * The lines a level's summary keeps back (`hush`) follow the same rule.
   */
  const displayEdges = useMemo(() => {
    if (!edgesOnHover && !anyDependency && !anyKeptBack) return viewEdges;
    const direct = new Set<string>();
    for (const n of viewNodes) if (n.selected) direct.add(n.id);
    if (hoveredNodeId) direct.add(hoveredNodeId);
    let shown: Set<string> = direct;
    if (edgesOnHover && hoveredNodeId) {
      shown = new Set(direct);
      // A group's members: hovering the frame lights the wiring inside it.
      let grew = true;
      while (grew) {
        grew = false;
        for (const n of viewNodes) {
          if (n.parentId && shown.has(n.parentId) && !shown.has(n.id)) {
            shown.add(n.id);
            grew = true;
          }
        }
      }
    }
    // "structure": a line touching a group, or joining two nodes outside
    // every group, is never dormant — the HTML page's data-keep rule.
    const keepStructure = edgesOnHover === "structure";
    const groupIds = new Set<string>();
    const outside = new Set<string>();
    if (keepStructure) {
      for (const n of viewNodes) {
        if (kindDef(registry, (n.data as DiagramNodeData).kind).container) groupIds.add(n.id);
        if (!n.parentId) outside.add(n.id);
      }
    }
    const keeps = (e: Edge) =>
      keepStructure &&
      (groupIds.has(e.source) || groupIds.has(e.target) || (outside.has(e.source) && outside.has(e.target)));
    // The class hides the line; the data flag reaches the labels, which
    // render through a portal outside the edge wrapper (see edges.tsx).
    // Each dormant edge is built once per source object and reused across
    // hovers, so moving the pointer re-renders the edges that change and
    // not every hidden one on the canvas.
    const cache = dormantEdgeCache.current;
    // While a box shows the lines a level keeps back, the arrows that stand for a whole side give way to them.
    const asked = anyKeptBack && viewEdges.some((e) => (e.data as DiagramEdgeData).hush === "line" && (e.selected || direct.has(e.source) || direct.has(e.target)));
    return viewEdges.map((e) => {
      const data = e.data as DiagramEdgeData | undefined;
      if (asked && (levelCardSide(e.source) || levelCardSide(e.target))) return { ...e, className: `${e.className ? `${e.className} ` : ""}as-edge--outside`, data: { ...data, dormant: true } };
      const dependency = drawnOnAsking(data);
      if (!dependency && !edgesOnHover) return e;
      const lit = dependency ? direct : shown;
      if (e.selected || lit.has(e.source) || lit.has(e.target)) return e;
      if (dependency && data?.pathGlow?.length) return e;
      if (!dependency && keeps(e)) return e;
      let dormant = cache.get(e);
      if (!dormant) {
        dormant = {
          ...e,
          className: `${e.className ? `${e.className} ` : ""}as-edge--dormant`,
          data: { ...e.data, dormant: true },
        };
        cache.set(e, dormant);
      }
      return dormant;
    });
  }, [edgesOnHover, anyDependency, anyKeptBack, viewEdges, viewNodes, hoveredNodeId, registry]);

  /**
   * The key to the notation (legend.ts): asked for by the document, by a
   * viewer's own toggle, or by the host (`legend="symbols"`). Its rows are
   * what THIS canvas draws — the level drilled into, a folded group as its
   * one chip — never the whole document, and never a level's stand-ins.
   */
  const symbolsOn =
    legend === "symbols" || ((readOnly ? symbolsOverride : null) ?? symbolsShown(template.settings));
  const symbols = useMemo(() => {
    if (!legendOn || !symbolsOn) return null;
    const key = symbolKey(
      {
        nodes: viewNodes
          .filter((n) => !n.hidden && !isZoneNodeId(n.id) && !isGhostNodeId(n.id) && !isBoundaryNodeId(n.id))
          .map((n) => ({ kind: (n.data as DiagramNodeData).kind as string })),
        // A stand-in for several lines is none of them: its style and colour
        // are its first line's, and say nothing of the rest.
        edges: viewEdges
          .filter((e) => !e.hidden && !(e.data as DiagramEdgeData | undefined)?.bundle)
          .map((e) => (e.data ?? {}) as DiagramEdgeData),
      },
      template.settings,
      { kindOrder: registry.kindOrder, annotationKinds: registry.annotationKinds, pointKinds: registry.pointKinds, unnamedColors: !readOnly },
    );
    return symbolKeySize(key) ? key : null;
  }, [legendOn, symbolsOn, viewNodes, viewEdges, template.settings, registry, readOnly]);
  // Leave the keyed legend its side of the canvas (see `fitPaddingRef`). Set
  // while rendering, so the canvas's very first fit has it; measured after,
  // so the next fit knows the legend's real width.
  fitPaddingRef.current =
    symbols && (canvasWidth.current === 0 || canvasWidth.current >= KEY_RESERVE_MIN_CANVAS)
      ? { top: FIT_MARGIN, bottom: FIT_MARGIN, left: FIT_MARGIN, right: `${(keyedLegendWidth.current || 200) + 32}px` }
      : FIT_MARGIN;
  useEffect(() => {
    // Only while the key is up, the one time these are read: measuring after
    // every render would be a reflow on every frame of a drag.
    const canvas = canvasRef.current;
    if (!canvas || !symbols) return;
    canvasWidth.current = canvas.clientWidth;
    keyedLegendWidth.current = canvas.querySelector<HTMLElement>(".as-legend--keyed")?.offsetWidth ?? 0;
  });

  /**
   * Hover is tracked only while something reads it — the setting, or a
   * dependency to reveal — and, for dependencies alone, only over a node one
   * touches: in a plan every card is hovered constantly, and each hover is a
   * studio re-render (see the <ReactFlow> props).
   */
  const trackHover = edgesOnHover || anyDependency || anyKeptBack;
  useEffect(() => {
    if (!trackHover) setHoveredNodeId(null);
  }, [trackHover]);

  useEffect(() => {
    timelineAtRef.current = timelineAt;
  }, [timelineAt]);

  // Editing can remove the last dated element mid-scrub. The bar disappears
  // the moment the stops empty, so the cursor must go with it — a lingering
  // cursor would resurrect the scrubber, uninvited, the next time anything
  // acquires a date.
  useEffect(() => {
    if (timelineCursor !== null && !timeline.stops.length) setTimelineCursor(null);
  }, [timelineCursor, timeline.stops.length]);

  const versionTag = template.meta?.versionTag;
  const versionTagPosition: VersionTagPosition = template.meta?.versionTagPosition ?? "top-left";
  const patchVersionTag = useCallback(
    (patch: { versionTag?: string; versionTagPosition?: VersionTagPosition }) => {
      // Through applyTemplate (the setDefaultRouting pattern) so the change is
      // validated, committed, undoable, and emitted like any document edit.
      applyTemplate(
        { ...templateRef.current, meta: { ...templateRef.current.meta, ...patch } },
        { fit: false },
      );
    },
    [applyTemplate],
  );

  const routing: EdgeRouting = resolveRouting(template.meta?.routing);

  // ── Notation: how a line's ends draw their cardinality ────────────────────

  /** The document's `settings.notation`, "both" when it says nothing. */
  const notation: Notation = template.settings?.notation ?? "both";
  const sharedEnds = template.settings?.layout?.ends;

  /**
   * A document setting, like the default routing: through applyTemplate so
   * it is validated, committed, undoable, and emitted, and every line on
   * the canvas re-reads it through the studio context.
   */
  const setNotation = useCallback(
    (next: Notation) => {
      if (readOnly) return;
      applyTemplate(
        { ...templateRef.current, settings: { ...templateRef.current.settings, notation: next } },
        { fit: false },
      );
      showToast(
        next === "uml"
          ? "UML notation: multiplicities as numbers, glyphs at the ends"
          : next === "crowsfoot"
            ? "Crow's-foot notation: symbols at the boxes"
            : "Symbols at the boxes, numbers beside them",
      );
    },
    [readOnly, applyTemplate, showToast],
  );

  /**
   * More document settings, set from Export → Interactive HTML → Page settings…:
   * how the exported page opens — its lines, legend and timeline. Stored in
   * the document, so every later export — from any host, or an agent's —
   * opens the same way; a default is never stored. One save is one edit, so
   * one ⌘Z takes all of it back.
   */
  const saveHtmlSettings = useCallback(
    (next: HtmlSettings) => {
      setHtmlSettingsOpen(false);
      if (readOnly) return;
      // Unchanged is no edit — judged by what each setting does, so a
      // default the file happens to spell out isn't a change either.
      const before = templateRef.current.settings;
      if (sameHtmlSettings(before, next)) return;
      applyTemplate({ ...templateRef.current, settings: withHtmlSettings(before, next) }, { fit: false });
      showToast("Interactive HTML page settings saved — every export opens this way");
    },
    [readOnly, applyTemplate, showToast],
  );

  /**
   * Fold every junction table into the many-to-many line it stands for —
   * one document edit, so one ⌘Z brings the tables back.
   */
  const collapseJunctionTables = useCallback(() => {
    if (readOnly) return;
    const found = junctionTables(templateRef.current);
    if (!found.length) return;
    applyTemplate(collapseJunctions(templateRef.current), { fit: false });
    const mod = isMac() ? "⌘" : "Ctrl+";
    showToast(
      `${found.length} junction table${found.length === 1 ? "" : "s"} folded into a many-to-many line · ${mod}Z to undo`,
    );
  }, [readOnly, applyTemplate, showToast]);

  // ── Group contents: the document-wide fold ────────────────────────────────

  const groupContents = template.settings?.groupContents;
  /**
   * Whether the fold has anything to fold — some group with contents. The
   * toolbar toggle exists only while it does: a document whose groups are all
   * empty would otherwise show a switch that changes nothing on the canvas.
   */
  const groupsFoldable = useMemo(() => {
    const containers = new Set(
      template.nodes.filter((n) => kindDef(registry, n.kind).container).map((n) => n.id),
    );
    return template.nodes.some((n) => !!n.parentId && containers.has(n.parentId));
  }, [template, registry]);
  /**
   * The toggle appears once the document says something about group
   * contents. A diagram that never set `settings.groupContents` keeps the
   * toolbar it always had; one that folds its groups gets the switch — and
   * keeps it after unfolding, or there would be no way back. Read-only
   * viewers get it too, as a view-only override (see `foldOverride`).
   */
  const showGroupsToggle = groupContents !== undefined && groupsFoldable;
  /** What the canvas is actually showing: the viewer's override, else the document. */
  const groupsShownFolded = (viewFold ?? groupContents) === "hide";

  const setGroupContents = useCallback(
    (next: GroupContents) => {
      if (readOnly) {
        // A viewer's toggle is a view override, never a document edit.
        setFoldOverride(next);
        return;
      }
      // Through applyTemplate (the setDefaultRouting pattern) so the fold is
      // validated, committed, undoable, and emitted like any document edit —
      // and the canvas rebuilds from the document, folding or unfolding every
      // group at once.
      applyTemplate(
        {
          ...templateRef.current,
          settings: { ...templateRef.current.settings, groupContents: next },
        },
        { fit: false },
      );
      showToast(next === "hide" ? "Group contents folded away" : "Group contents shown");
    },
    [readOnly, applyTemplate, showToast],
  );

  // ── Names: whole on every box, and the people on each task ────────────────

  /** Whether the canvas hangs the assignees' name tabs: the viewer's override, else the document. */
  const assigneesShown = ((readOnly ? assigneesOverride : null) ?? template.settings?.assignees ?? "show") !== "hide";
  const anyAssignees = useMemo(() => template.nodes.some(hasAssigneeStrip), [template]);

  /** Write a document-wide setting, or take it back to its default, as one undoable edit. */
  const setDocumentSetting = useCallback(
    <K extends "assignees" | "threats" | "lineage" | "shade" | "nodeLabels" | "boundaryView" | "inferBoundary">(key: K, value: NonNullable<DiagramSettings[K]> | undefined) => {
      const { [key]: _old, ...rest } = templateRef.current.settings ?? {};
      applyTemplate(
        { ...templateRef.current, settings: { ...rest, ...(value === undefined ? {} : { [key]: value }) } },
        { fit: false },
      );
    },
    [applyTemplate],
  );

  /** How the inside of a box is shown: the viewer's own say, else the document's. */
  const boundaryView = viewLevel?.boundaryView ?? template.settings?.boundaryView ?? "map";
  const chooseBoundaryView = useCallback(
    (next: BoundaryView) => {
      if (readOnly) setBoundaryOverride(next);
      else setDocumentSetting("boundaryView", next === "map" ? undefined : next);
      // Everything round the frame is somewhere else, and the frame can be another size.
      if (focusStackRef.current.length) window.setTimeout(() => fitPicture(300), 50);
      else showToast(`The inside of a box will show as ${BOUNDARY_VIEW_TEXT[next].name.toLowerCase()}`);
    },
    [readOnly, setDocumentSetting, fitPicture, showToast],
  );

  /** Whether a level starts from the one above it: the viewer's own say, else the document's. */
  const inferBoundary = viewLevel?.inferBoundary ?? template.settings?.inferBoundary ?? false;
  const chooseInferBoundary = useCallback(
    (next: boolean) => {
      if (readOnly) setInferOverride(next);
      else setDocumentSetting("inferBoundary", next || undefined);
      if (focusStackRef.current.length) window.setTimeout(() => fitPicture(300), 50);
      else showToast(next ? "Open a box: what it is joined to here will stand round it" : "Open a box: it will show what is on its own level");
    },
    [readOnly, setDocumentSetting, fitPicture, showToast],
  );

  /** Show the key to the notation in the legend, or stop: the document's setting, or a viewer's own view. */
  const setSymbolsShown = useCallback(
    (show: boolean) => {
      if (readOnly) setSymbolsOverride(show);
      else applyTemplate(setLegendSymbols(templateRef.current, show), { fit: false });
      // Asking for the key is asking to see it: a hidden legend comes back.
      if (show) setLegendShown(true);
      showToast(show ? "The legend explains this diagram's symbols and lines" : "Symbol key hidden");
    },
    [readOnly, applyTemplate, showToast, setLegendShown],
  );
  /** Say what a line style, a colour or a badge means here — typed into its row of the key. */
  const setSymbolMeaning = useCallback(
    (what: "style" | "color" | "badge", key: string, meaning: string) => {
      const next = setLegendMeaning(templateRef.current, what, key, meaning);
      if (next !== templateRef.current) applyTemplate(next, { fit: false });
    },
    [applyTemplate],
  );

  const setAssigneeDisplay = useCallback(
    (next: AssigneeDisplay) => {
      // A viewer's toggle is a view override, never a document edit.
      if (readOnly) setAssigneesOverride(next);
      else setDocumentSetting("assignees", next === "hide" ? "hide" : undefined);
      showToast(next === "hide" ? "Assignees' names hidden on the cards" : "Assignees' names shown on the cards");
    },
    [readOnly, setDocumentSetting, showToast],
  );

  const setThreatDisplay = useCallback(
    (next: ThreatDisplay) => {
      if (readOnly) setThreatsOverride(next);
      else setDocumentSetting("threats", next === "hide" ? "hide" : undefined);
      showToast(next === "hide" ? "Threat marks hidden" : "Threat marks shown");
    },
    [readOnly, setDocumentSetting, showToast],
  );

  const setShade = useCallback(
    (next: ShadeSettings | undefined) => {
      if (readOnly) setShadeOverride(next ?? "off");
      else setDocumentSetting("shade", next);
    },
    [readOnly, setDocumentSetting],
  );

  const setLineageDisplay = useCallback(
    (next: LineageDisplay) => {
      if (readOnly) setLineageOverride(next);
      else setDocumentSetting("lineage", next === "show" ? "show" : undefined);
      showToast(next === "show" ? "Column lineage shown" : "Column lineage hidden");
    },
    [readOnly, setDocumentSetting, showToast],
  );

  /**
   * Whether boxes grow to show their whole names (`settings.nodeLabels`).
   * Back on, validation grows every box that cuts its name off and opens the
   * layout out round it — one edit, so ⌘Z takes it back. Off, boxes keep the
   * sizes they have now.
   */
  const fitNames = template.settings?.nodeLabels !== "truncate";
  fitNamesRef.current = fitNames;
  const setNodeLabels = useCallback(
    (next: NodeLabelMode) => {
      if (readOnly) return;
      setDocumentSetting("nodeLabels", next === "truncate" ? "truncate" : undefined);
      showToast(next === "truncate" ? "Boxes keep their sizes; a long name ends in …" : "Boxes grow to show their whole names");
    },
    [readOnly, setDocumentSetting, showToast],
  );

  /**
   * What a Tidy of the level you are looking at tells the layout: the
   * focused component's own canvas while drilled in, the root canvas
   * otherwise. Either way the levels you can't see are left exactly as you
   * left them. The arrange MODE is not in here on purpose — the layout reads
   * it off the document's `settings.arrange`, so a Tidy keeps arranging the
   * way the document was last set.
   */
  const levelLayoutOptions = useCallback((): LayoutOptions => {
    const focus = rfFocusRef.current;
    return {
      containerKinds: registry.containerKinds,
      ...modeLayoutOptions(studioMode),
      ...(focus ? { frames: { drill: focus } } : {}),
    };
  }, [registry, studioMode]);

  /**
   * Make icons a size (see `StudioContextValue.resizeIcons`): a document
   * edit, so it is one undo step and the lines re-meet the new boxes.
   */
  const resizeIcons = useCallback(
    (ids: readonly string[], size: number) => {
      if (readOnly || !ids.length) return;
      const targets = new Set(ids);
      const doc = templateRef.current;
      const nodes = doc.nodes.map((n) =>
        targets.has(n.id) && (n.w !== size || n.h !== size)
          ? { ...n, x: Math.round(n.x + (n.w - size) / 2), y: Math.round(n.y + (n.h - size) / 2), w: size, h: size }
          : n,
      );
      if (nodes.some((n, i) => n !== doc.nodes[i])) applyTemplate({ ...doc, nodes }, { fit: false });
    },
    [readOnly, applyTemplate],
  );

  /** Say which C4 level the top canvas shows, or with `null` leave it to its contents. */
  const chooseTopLevel = useCallback(
    (level: C4Level | null) => {
      if (readOnly) return;
      const next = setTopLevel(templateRef.current, level);
      if (next === templateRef.current) return;
      applyTemplate(next, { fit: false });
      showToast(
        level
          ? `The top level is ${C4_LEVEL_NAMES[level].toLowerCase()}: one drill in is ${levelLabelAt(next, 1, registry)}`
          : `The top level follows its contents: ${levelLabelAt(next, 0, registry)}`,
      );
    },
    [readOnly, applyTemplate, showToast, registry],
  );

  const setDefaultRouting = useCallback(
    (next: EdgeRouting) => {
      if (readOnly) return;
      // Through applyTemplate so every edge's resolved routing refreshes. The
      // lines an arrangement routed are routed again for the new style, in the
      // same undo step: a route made for curves is not a route for elbows.
      applyTemplate(restyleLines(templateRef.current, next, levelLayoutOptions()), { fit: false });
      showToast(
        next === "orthogonal"
          ? "Right-angle connectors"
          : next === "straight"
            ? "Straight connectors"
            : "Curved connectors",
      );
    },
    [readOnly, applyTemplate, showToast, levelLayoutOptions],
  );

  /**
   * Arranging a level starts with it forgetting what was put by hand round its
   * frame, as arranging a canvas forgets where its boxes were.
   */
  const unplaced = useCallback((doc: DiagramTemplate) => (rfFocusRef.current && (doc.settings?.boundaryView ?? "map") === "map" ? clearLevelPlaces(doc, rfFocusRef.current, { containerKinds: registry.containerKinds }) : doc), []);

  /** Whether the document has changed since `from`: a linked file, or the host, can do that while it is being arranged. */
  const changedSince = (from: DiagramTemplate) => templateRef.current !== from && JSON.stringify(templateRef.current) !== JSON.stringify(from);
  const asArranged = useCallback(() => (askedRef.current && !changedSince(askedRef.current.from) ? askedRef.current.template : templateRef.current), []);
  /** Arrange this document and hand over the result: in the click that asked for a small one, later for a larger. */
  const arrange = useCallback(
    <J extends ArrangeJob>(job: J, then: (result: ArrangeResult<J>) => void) => {
      const from = templateRef.current;
      const asked = { template: job.template, from };
      askedRef.current = asked;
      const over = () => {
        if (askedRef.current === asked) askedRef.current = null;
      };
      runArrange(
        job,
        (result) => {
          over();
          if (changedSince(from)) {
            showToast("The diagram changed while it was being arranged, so it was left as it is", undefined, 5000);
            return;
          }
          then(result);
        },
        {
          stopped: (why) => {
            // By a newer choice, it was handed on to that; by anything else, it is gone, and nothing else would say so.
            if (why === "replaced" && askedRef.current === asked) showToast("That arrangement was given up for what was started after it. Arrange again to have it.", undefined, 6000);
            over();
          },
          failed: (message) => {
            over();
            showToast(`This diagram couldn't be arranged: ${message}`, undefined, 6000);
          },
        },
      );
    },
    [runArrange, showToast],
  );
  /**
   * Put everything in a new document in its place, if it says nothing of where
   * that is, and land it. Called off, or with something else started meanwhile,
   * it is placed the quick way: somebody asked for it. Only one that was to go
   * into a diagram which is gone is left out; `own` is for a file of its own.
   */
  const placeNew = useCallback(
    (doc: DiagramTemplate, land: (placed: DiagramTemplate) => void, { source, own }: { source: string; own: boolean }) => {
      const then = (placed: DiagramTemplate) => {
        try {
          land(placed);
        } catch (err) {
          setError(`Could not load ${source}: ${(err as Error).message}`);
          setPanelOpen(true);
        }
      };
      if (!placedNowhere(doc)) return then(doc);
      const options = { ...modeLayoutOptions(studioModeRef.current), frames: "all" as const };
      const quickly = () => then(placeQuickly(doc, options));
      runArrange({ do: "tidy", template: doc, options }, then, {
        failed: quickly,
        stopped: (why) => (why === "gone" && !own ? setError(LEFT_OUT) : quickly()),
      });
    },
    [runArrange],
  );

  const tidyThen = useCallback(
    (then?: () => void) => {
      if (readOnly) return;
      const said = rfFocusRef.current ? "Tidied this level" : "Tidied";
      arrange({ do: "tidy", template: unplaced(asArranged()), options: levelLayoutOptions() }, (next) => {
        applyNow(next, { fit: true });
        showToast(said);
        then?.();
      });
    },
    [readOnly, arrange, asArranged, applyNow, showToast, levelLayoutOptions, unplaced],
  );
  const tidy = useCallback(() => tidyThen(), [tidyThen]);

  /** What Tidy optimises for, read off the live document. Absent means "auto". */
  const arrangeMode: ArrangeMode = template.settings?.arrange ?? "auto";
  /** The time axis the canvas is drawn on, at the top level of a roadmap; null anywhere else. */
  const roadmapAxis = arrangeMode === "roadmap" && !focusId ? roadmapAxisOf(template) : null;
  const ruledByDate = !!roadmapAxis;
  const roadmapUnscheduled = roadmapAxis ? unscheduledEdge(template, roadmapAxis, registry.containerKinds) : null;
  const roadmapBaselines = roadmapAxis && !activeDiffBase ? baselineMarks(template, roadmapAxis) : [];
  /** What stretching a task on the roadmap says: its sides are its dates. */
  const stretchDates = useCallback((id: string, sides: { left?: number; right?: number }) => {
    const doc = templateRef.current;
    const axis = isRoadmap(doc) && !rfFocusRef.current ? roadmapAxisOf(doc) : null;
    const node = axis && doc.nodes.find((n) => n.id === id);
    if (!axis || !node) return null;
    // From where its frame stands, which stretching it doesn't move.
    const origin = absolutePosition(node, new Map(doc.nodes.map((n) => [n.id, n]))).x - node.x;
    return roadmapStretchPatch(node, axis, {
      ...(sides.left !== undefined ? { left: origin + sides.left } : {}),
      ...(sides.right !== undefined ? { right: origin + sides.right } : {}),
    });
  }, []);

  /**
   * Pick what Tidy optimises for — and tidy, right there, so the choice is
   * seen rather than remembered. The setting and the new arrangement travel
   * in ONE applyNow, so they are one undo entry: ⌘Z puts every box back
   * AND forgets the choice, and redo restores both. The setting lives in the
   * document, so every later Tidy — and the auto-tidy after a generation —
   * keeps arranging the same way.
   */
  const setArrangeMode = useCallback(
    (next: ArrangeMode, hub?: string | null) => {
      if (readOnly) return;
      const current = asArranged();
      // Leaving a roadmap, a task's width stops meaning how long it runs:
      // every task goes back to a standard card, and the axis is forgotten.
      const from = next === "roadmap" ? current : offRoadmap(current);
      const { contextMap: _contextMap, ...settings } = from.settings ?? {};
      // `hub` names the box a context map goes round, and null forgets it.
      const contextMap = hub === undefined ? from.settings?.contextMap : hub === null ? undefined : { hub };
      const arranged: DiagramTemplate = { ...from, settings: { ...settings, arrange: next, ...(contextMap ? { contextMap } : {}) } };
      const mod = isMac() ? "⌘" : "Ctrl+";
      // Drilled in, only the level on screen was arranged (levelLayoutOptions),
      // though the choice is the document's: say so, as Tidy does, so the
      // levels left as they were don't read as a choice that didn't take.
      const level = rfFocusRef.current ? " this level" : "";
      const said =
        next === "auto"
          ? `Arranged${level} · ${mod}Z to undo`
          : next === "directed"
            ? `Arranged${level} as a flow: fewest crossings, then one direction · ${mod}Z to undo`
            : next === "untangle"
            ? `Untangled the lines${level ? " on this level" : ""} · ${mod}Z to undo`
            : next === "context-map"
              ? `${contextMapNote(arranged, rfFocusRef.current, registry.containerKinds, level)} · ${mod}Z to undo`
            : next === "roadmap"
              ? `Laid out${level} by date · ${mod}Z to undo`
              : `Arranged${level} left to right · ${mod}Z to undo`;
      arrange({ do: "tidy", template: unplaced(arranged), options: levelLayoutOptions() }, (done) => {
        applyNow(done, { fit: true });
        showToast(said);
      });
    },
    [readOnly, arrange, asArranged, applyNow, showToast, levelLayoutOptions, registry, unplaced],
  );

  /**
   * Choose how "auto" arranges this document and arrange it that way, in one
   * undo step. A choice equal to the default is dropped rather than stored, so a
   * document only says something here when someone has said something.
   */
  const setLayoutPrefs = useCallback(
    (patch: LayoutPatch) => {
      if (readOnly) return;
      const current = asArranged();
      const merged: LayoutPreferences = { ...current.settings?.layout };
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) delete merged[key as keyof LayoutPreferences];
        else (merged as Record<string, unknown>)[key] = value;
      }
      if (merged.algorithm === "auto") delete merged.algorithm;
      if (merged.direction === "auto") delete merged.direction;
      if (merged.inner === "auto") delete merged.inner;
      if (merged.shape === "any") delete merged.shape;
      if (merged.spacing === "normal") delete merged.spacing;
      if (merged.ends === "spread") delete merged.ends;
      const from = offRoadmap(current);
      const { layout: _layout, ...settings } = from.settings ?? {};
      // A directed flow takes its direction, spacing and gaps from here too, and
      // stays one. A family of layout is Best fit's to choose between, so picking
      // one goes back to it, as it does from every other arrangement.
      // A context map takes its gaps from here and nothing else.
      const spacingOnly = Object.keys(patch).every((key) => key === "spacing" || key === "rankGap" || key === "nodeGap");
      const mode: ArrangeMode =
        current.settings?.arrange === "directed" && !("algorithm" in patch)
          ? "directed"
          : current.settings?.arrange === "context-map" && spacingOnly
            ? "context-map"
            : "auto";
      const arranged = unplaced({ ...from, settings: { ...settings, arrange: mode, ...(Object.keys(merged).length ? { layout: merged } : {}) } });
      arrange({ do: "tidy", template: arranged, options: { ...levelLayoutOptions(), mode } }, (next) => applyNow(next, { fit: true }));
    },
    [readOnly, arrange, asArranged, unplaced, applyNow, levelLayoutOptions],
  );

  /**
   * Arrange as a directed flow, with what it trades for what and how it looks
   * for it, in one undo step. A choice equal to the default is dropped, like
   * every other layout choice.
   */
  const setDirectedPrefs = useCallback(
    (patch: DirectedPreferences) => {
      if (readOnly) return;
      const from = offRoadmap(asArranged());
      const merged: DirectedPreferences = { ...from.settings?.directed, ...patch };
      if (merged.priority === "mostly-crossings") delete merged.priority;
      if (merged.method === "best") delete merged.method;
      const { directed: _directed, ...settings } = from.settings ?? {};
      const arranged: DiagramTemplate = { ...from, settings: { ...settings, arrange: "directed", ...(Object.keys(merged).length ? { directed: merged } : {}) } };
      arrange({ do: "tidy", template: arranged, options: { ...levelLayoutOptions(), mode: "directed" } }, (next) => applyNow(next, { fit: true }));
    },
    [readOnly, arrange, asArranged, applyNow, levelLayoutOptions],
  );

  /**
   * The Layout panel's Reset: forget every layout and directed-flow choice and
   * arrange again, in one undo step. How the document is arranged
   * (`settings.arrange`) stays — Reset puts the choices back to their
   * defaults, it doesn't switch a directed flow to Best fit.
   */
  const resetLayoutPrefs = useCallback(() => {
    if (readOnly) return;
    const current = asArranged();
    if (!current.settings?.layout && !current.settings?.directed) return;
    const { layout: _layout, directed: _directed, ...settings } = current.settings;
    const { settings: _settings, ...rest } = current;
    const mod = isMac() ? "⌘" : "Ctrl+";
    const said = `Layout choices back to their defaults${rfFocusRef.current ? ", this level arranged again" : ""} · ${mod}Z to undo`;
    arrange({ do: "tidy", template: { ...rest, ...(Object.keys(settings).length ? { settings } : {}) }, options: levelLayoutOptions() }, (next) => {
      applyNow(next, { fit: true });
      showToast(said);
    });
  }, [readOnly, arrange, asArranged, applyNow, showToast, levelLayoutOptions]);

  /** Keep the arrangement and fix what lint finds. Never makes it measure worse. */
  const polishNow = useCallback(() => {
    if (readOnly) return;
    // It would take the place of what is under way, and of the choice that asked for that.
    if (askedRef.current) return showToast("Still arranging: polish it once that is done");
    const mod = isMac() ? "⌘" : "Ctrl+";
    arrange({ do: "polish", template: templateRef.current, options: levelLayoutOptions() }, (polished) => {
      if (!polished) return showToast("Nothing a polish could improve");
      applyNow(polished.template, { fit: false });
      showToast(`Polished · score ${polished.before} → ${polished.after} · ${mod}Z to undo`);
    });
  }, [readOnly, arrange, applyNow, showToast, levelLayoutOptions]);

  /**
   * Said once, as a diagram opens with names covered: an offer, never an
   * arrangement made unasked. Any edit is an answer to it, and so is closing it.
   */
  const [offer, setOffer] = useState<ArrangeOffer | null>(null);
  const offers = !readOnly && ui.arrange;
  useEffect(() => {
    if (!offers) return;
    // Once the names have been measured and the boxes grown to hold them.
    const timer = window.setTimeout(() => {
      const current = templateRef.current;
      if (!wasAnswered(current)) setOffer(arrangeOffer(current, { containerKinds: registry.containerKinds, frames: "root" }));
    }, 600);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the document as it opened, not each one after
  }, []);
  const takeOffer = useCallback(() => {
    setOffer(null);
    if (offer?.piled) {
      tidyThen(() => rememberAnswer(templateRef.current));
      return;
    }
    // Lines over names in an arrangement somebody made: keep it if clearing them is enough.
    arrange({ do: "best", template: templateRef.current, options: { ...levelLayoutOptions(), frames: "all" } }, (best) => {
      rememberAnswer(best?.template ?? templateRef.current);
      if (!best) return showToast("No arrangement found that reads better than this one");
      applyNow(best.template, { fit: true });
      showToast(best.polished ? "Kept the arrangement and cleared what covered it" : "Arranged");
    });
  }, [offer, tidyThen, arrange, applyNow, showToast, levelLayoutOptions]);

  const leaveOffer = useCallback(() => {
    setOffer(null);
    rememberAnswer(templateRef.current);
  }, []);

  /**
   * Said once of a level, as it is opened with more on it than can be read at
   * once: its busiest group, to fold. Taking it offers the next, until there
   * is little enough; what is folded leaves room behind, and closing that up
   * (`gaps`) is what makes the names larger.
   */
  const [crowd, setCrowd] = useState<CrowdedLevel | null>(null);
  const [gaps, setGaps] = useState(false);
  /** A group opened again where others have closed in on it meanwhile. */
  const [over, setOver] = useState<{ id: string; label: string } | null>(null);
  const closedRef = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const closed = new Set(template.nodes.filter((n) => n.collapsed).map((n) => n.id));
    const before = closedRef.current;
    closedRef.current = closed;
    if (readOnly || focusId) return setOver(null);
    // Up already, it goes once there is room, or the group is closed again.
    setOver((was) => openedOver(template, was ? new Set([...before, was.id]) : before));
  }, [template, readOnly, focusId]);
  const crowdHere = useCallback((doc = templateRef.current) => {
    const here = crowdedLevel(doc, focusId, { containerKinds: registry.containerKinds, settled: (n) => lintIgnored(n, "crowded-level") });
    return here?.fold ? here : null;
  }, [focusId, registry]);
  const crowdChecked = !readOnly && ui.checks && !!registry.lintRules["crowded-level"];
  useEffect(() => {
    if (!crowdChecked) return;
    const timer = window.setTimeout(() => {
      if (!wasAnswered(templateRef.current, focusId)) setCrowd(crowdHere());
    }, 700);
    return () => {
      window.clearTimeout(timer);
      setCrowd(null);
      setGaps(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the level as it was opened, not after each edit on it
  }, [focusId, crowdChecked]);
  // Up already, it keeps to what is there now.
  useEffect(() => {
    setCrowd((was) => (was ? crowdHere() : was));
    setGaps((was) => was && !crowdHere() && !readsWhole(templateRef.current, focusId, { containerKinds: registry.containerKinds }));
  }, [template, crowdHere, focusId, registry]);
  const foldBusiest = useCallback(() => {
    const id = crowd?.fold?.id;
    if (!id) return;
    const doc = templateRef.current;
    const label = doc.nodes.find((n) => n.id === id)?.label || id;
    flow.updateNodeData(id, { collapsed: true });
    const after = { ...doc, nodes: doc.nodes.map((n) => (n.id === id ? { ...n, collapsed: true } : n)) };
    if (!crowdHere(after)) setGaps(!readsWhole(after, focusId, { containerKinds: registry.containerKinds }));
    showToast(`Folded “${label}” · ${isMac() ? "⌘" : "Ctrl+"}Z to undo`);
  }, [crowd, crowdHere, flow, focusId, registry, showToast]);
  const closeGaps = useCallback(() => {
    setGaps(false);
    setOver(null);
    tidy();
  }, [tidy]);
  const leaveCrowd = useCallback(() => {
    setCrowd(null);
    rememberAnswer(templateRef.current, focusId);
  }, [focusId]);

  /** Use an arrangement from the Layout panel's gallery, and remember how it was made. */
  const useLayoutCandidate = useCallback(
    (candidate: LayoutCandidate) => {
      if (readOnly) return;
      const { algorithm, direction } = candidate;
      // The card was measured once the document settled, so it can be a moment
      // older than what's on the canvas: arrange what's there now the same way,
      // which gives the card's picture when nothing has changed since.
      // Best fit's card is what Tidy draws, which is more than the auto-placer's own choice.
      const from = offRoadmap(asArranged());
      const job: ArrangeJob =
        algorithm === "auto" && direction === "auto"
          ? { do: "tidy", template: from, options: { ...levelLayoutOptions(), mode: "auto" } }
          : { do: "place", template: from, options: { ...levelLayoutOptions(), algorithm, direction } };
      arrange(job, (placed) => {
        const layout: LayoutPreferences = { ...placed.settings?.layout };
        if (algorithm === "auto") delete layout.algorithm;
        else layout.algorithm = algorithm;
        // A ring, a mesh and a grid read no particular way: the direction someone chose stays theirs.
        if (algorithm === "auto" || algorithm === "layered" || algorithm === "tree") {
          if (direction === "auto") delete layout.direction;
          else layout.direction = direction;
        }
        const { layout: _layout, ...settings } = placed.settings ?? {};
        applyNow(
          {
            ...placed,
            settings: { ...settings, arrange: "auto", ...(Object.keys(layout).length ? { layout } : {}) },
          },
          { fit: true },
        );
      });
    },
    [readOnly, arrange, asArranged, applyNow, levelLayoutOptions],
  );

  /** What Arrange → Ask the AI starts from: this level with nothing on it held to a date or a side. */
  const readyToArrange = useCallback(() => unplaced(offRoadmap(templateRef.current)), [unplaced]);
  const bestFitOf = useCallback(
    (from: DiagramTemplate) => ({ do: "tidy" as const, template: { ...from, settings: { ...from.settings, arrange: "auto" as const } }, options: { ...levelLayoutOptions(), mode: "auto" as const } }),
    [levelLayoutOptions],
  );
  const askArrange = useCallback(() => {
    if (!readOnly && generate) setAskingArrange({ on: templateRef.current, from: readyToArrange() });
  }, [readOnly, generate, readyToArrange]);
  /** Use what was chosen there, on the document as it is by now, in one undo step. */
  const useAsked = useCallback(
    (pick: ArrangementPick) => {
      // What was drawn to choose from is what is used, unless the diagram has changed since (a linked file can).
      const same = askingArrange?.on === templateRef.current;
      setAskingArrange(null);
      if (readOnly) return;
      const mod = isMac() ? "⌘" : "Ctrl+";
      if (pick.by === "best-fit") {
        const use = (next: DiagramTemplate) => {
          applyNow(next, { fit: true });
          showToast(`Arranged with Best fit · ${mod}Z to undo`);
        };
        if (same) use(pick.drawn);
        else arrange(bestFitOf(readyToArrange()), use);
        return;
      }
      try {
        const scope = { frame: rfFocusRef.current ?? null, containerKinds: registry.containerKinds };
        const next = same ? pick.drawn : arrangeAsSaid(readyToArrange(), pick.said, scope, levelLayoutOptions()).template;
        // An arrangement that means something by where things stand is no longer the one on the canvas.
        const mode = templateRef.current.settings?.arrange;
        const stale = mode === "roadmap" || mode === "context-map";
        applyNow(stale ? { ...next, settings: { ...next.settings, arrange: "auto" } } : next, { fit: true });
        showToast(`Arranged as the AI said · ${mod}Z to undo`);
      } catch (error) {
        if (!(error instanceof SketchError)) throw error;
        showToast("The diagram changed while you were choosing, so that arrangement no longer fits it. Ask again");
      }
    },
    [readOnly, arrange, applyNow, showToast, bestFitOf, readyToArrange, levelLayoutOptions, askingArrange, registry],
  );

  /** Arrange only the selected boxes, around where they are now. */
  const arrangeSelected = useCallback(() => {
    if (readOnly) return;
    const ids = flow
      .getNodes()
      .filter((n) => n.selected && !isZoneNodeId(n.id))
      .map((n) => n.id);
    if (ids.length < 2) return;
    applyTemplate(arrangeSelection(templateRef.current, ids, levelLayoutOptions()), { fit: false });
    const mod = isMac() ? "⌘" : "Ctrl+";
    showToast(`Arranged ${ids.length} boxes · ${mod}Z to undo`);
  }, [readOnly, flow, applyTemplate, showToast, levelLayoutOptions]);

  /** Run the selected lines dead straight. */
  const straighten = useCallback(() => {
    if (readOnly) return;
    const ids = flow
      .getEdges()
      .filter((e) => e.selected)
      .map((e) => e.id);
    if (!ids.length) return;
    const current = templateRef.current;
    const next = straightenLines(current, ids);
    if (next === current) {
      showToast("Those lines can't be straightened without moving a box onto another");
      return;
    }
    applyTemplate(next, { fit: false });
    const mod = isMac() ? "⌘" : "Ctrl+";
    showToast(`Straightened · ${mod}Z to undo`);
  }, [readOnly, flow, applyTemplate, showToast]);

  layoutActionsRef.current = { setLayoutPrefs, setDirectedPrefs, resetLayoutPrefs, tidy, polishNow, arrangeSelected, straighten, useLayoutCandidate, askArrange };

  const addZone = useCallback(() => {
    if (readOnly) return;
    // Zones are regions of the top level: none is drawn in a box, and one made there would be in the wrong place.
    if (rfFocusRef.current) {
      showToast("Zones go on the top level. Go out to it to add one");
      return;
    }
    const rect = canvasRef.current?.getBoundingClientRect();
    const doc = templateRef.current;

    // The visible canvas in FLOW coordinates — what "a corner" means depends
    // on where the person is looking and how far they are zoomed in.
    const topLeft = rect
      ? flow.screenToFlowPosition({ x: rect.left, y: rect.top })
      : { x: 0, y: 0 };
    const bottomRight = rect
      ? flow.screenToFlowPosition({ x: rect.right, y: rect.bottom })
      : { x: ZONE_DEFAULT_SIZE.w * 2, y: ZONE_DEFAULT_SIZE.h * 2 };
    // No floor on the size here: clamping the VIEW up to the zone's own
    // dimensions was the original mistake, because it made a viewport that
    // could not hold the zone report that it could, and the bottom corners
    // were then computed off the edge of the screen.
    const view = {
      x: topLeft.x,
      y: topLeft.y,
      w: Math.max(1, bottomRight.x - topLeft.x),
      h: Math.max(1, bottomRight.y - topLeft.y),
    };

    // Everything already drawn, in absolute coordinates. Nodes nested in a
    // container carry their parent's offset, which is what `absolutePosition`
    // resolves; a zone's box is already absolute.
    const byId = new Map(doc.nodes.map((n) => [n.id, n]));
    const occupied: Box[] = [
      ...doc.nodes.map((n) => {
        const at = absolutePosition(n, byId);
        return { x: at.x, y: at.y, w: n.w ?? 170, h: n.h ?? 76 };
      }),
      ...(doc.zones ?? []).map((z) => ({ x: z.x, y: z.y, w: z.w, h: z.h })),
    ];
    const spot = placeNewZone(view, occupied, templateBounds(doc));

    // Offer every registered provider so the toggle is useful immediately.
    const providers = registry.providerOrder.length ? registry.providerOrder : ["onprem"];
    // Stack a new zone above existing ones, so drawing an island on top of a
    // region claims the nodes inside it rather than disappearing behind it.
    const topZ = Math.max(0, ...(templateRef.current.zones ?? []).map((z) => z.z ?? 0));

    const zone: DiagramZone = {
      id: nextId("zone"),
      label: "New Zone",
      shape: "rounded",
      x: spot.x,
      y: spot.y,
      w: spot.w,
      h: spot.h,
      providers: [...providers],
      provider: providers[0],
      opacity: DEFAULT_ZONE_OPACITY,
      z: topZ + 1,
      ...(timelineAtRef.current ? { date: timelineAtRef.current } : {}),
    };

    const node: Node = {
      id: toZoneNodeId(zone.id),
      type: "zone",
      position: { x: zone.x, y: zone.y },
      width: zone.w,
      height: zone.h,
      style: { width: zone.w, height: zone.h },
      zIndex: -1000 + (zone.z ?? 0),
      dragHandle: ZONE_DRAG_HANDLE,
      selected: true,
      data: { zone } as unknown as Node["data"],
    };

    // Zones must precede real nodes in the array so they paint behind them.
    setNodes((current) => [node, ...current.map((n) => ({ ...n, selected: false }))]);
    pickAdded(node.id);
    commitLater();
    // Nowhere in view was free, so the zone went below the diagram. Pan to it
    // rather than leaving the person looking at the space it could not use.
    if (spot.offscreen) {
      flow.setCenter(zone.x + spot.w / 2, zone.y + spot.h / 2, {
        zoom: flow.getZoom(),
        duration: 300,
      });
      showToast("No clear space in view — new zone placed below the diagram");
    }
  }, [readOnly, flow, registry.providerOrder, setNodes, pickAdded, commitLater, showToast]);

  const setScenario = useCallback(
    (provider: string) => {
      if (readOnly) return;
      applyTemplate(setAllZoneProviders(templateRef.current, provider), { fit: false });
      showToast(
        `Showing the ${providerDef(registry, provider).label} deployment`,
        providerDef(registry, provider).color,
      );
    },
    [readOnly, applyTemplate, registry, showToast],
  );

  /**
   * The sides a new connection keeps: the dot it was drawn out of and the
   * dot it was dropped on, where either differs from the side the line would
   * float to (see `pinnedSides`). Drawing out of a box's bottom dot toward a
   * box on its right means the bottom, and the line used to leave the right
   * side regardless. `targetBox` stands in for a target that isn't on the
   * canvas yet — a dangling arrow's dot.
   */
  const pinnedEnds = useCallback(
    (connection: Connection, targetBox?: EdgeBox): Pick<DiagramEdgeData, "start" | "end"> => {
      if (connection.source === connection.target) return {};
      const boxOf = (id: string): EdgeBox | undefined => {
        const node = flow.getInternalNode(id);
        if (!node?.measured?.width || !node.measured.height) return undefined;
        const { x, y } = node.internals.positionAbsolute;
        return { x, y, width: node.measured.width, height: node.measured.height };
      };
      const s = boxOf(connection.source);
      const t = targetBox ?? boxOf(connection.target);
      if (!s || !t) return {};
      return pinnedSides(s, t, { start: connection.sourceHandle, end: connection.targetHandle });
    },
    [flow],
  );

  /** The kinds of the two boxes a line joins, which some kinds of line go by. */
  const kindsAt = useCallback(
    (sourceId: string, targetId: string) => {
      const kindOf = (id: string) => (flow.getNode(id)?.data as DiagramNodeData | undefined)?.kind ?? "";
      return { source: kindOf(sourceId), target: kindOf(targetId) };
    },
    [flow],
  );

  /** `targetBox` and `targetKind` stand in for a target that isn't on the canvas yet. */
  const onConnect = useCallback(
    (connection: Connection, targetBox?: EdgeBox, targetKind?: string) => {
      if (readOnly) return;
      const allow = hostEvents.current.isValidConnection;
      if (
        allow &&
        !allow(
          { source: documentNodeOf(connection.source), target: documentNodeOf(connection.target) },
          templateRef.current,
        )
      ) {
        showToast("Those two can't be connected here");
        return;
      }
      // source === target is a SELF-LOOP — a retry arrow, drawn out one face
      // and back into an adjacent one. Legal since validation learned it.
      //
      // Appended directly rather than through React Flow's `addEdge`, which
      // refuses a connection whose (source, target, handles) tuple already
      // exists. Every body-drop passes null handles, so a SECOND line between
      // the same two boxes — "reads" and then "writes" — was silently dropped
      // with no edge and no explanation. Two connections between two systems
      // is an ordinary thing to draw, and the document has always allowed it.
      // Between two of a method's elements the line may be of one kind only,
      // or of the kind the side it was drawn to says: it is dressed as that.
      const pins = pinnedEnds(connection, targetBox);
      const there = kindsAt(connection.source, connection.target);
      const kinds = { ...there, target: there.target || targetKind || "" };
      const relation = methodRelationFor(kinds.source, kinds.target, pins.end?.side);
      const known = lookup(registry.relationKinds, relation);
      const dress = known ? { relation, ...relationDressing(known, kinds) } : {};
      const edge: Edge = {
        ...connection,
        id: nextId("e"),
        type: "labeled",
        data: {
          label: "",
          labelT: 0.5,
          style: "solid",
          color: "slate",
          ...(timelineAtRef.current ? { date: timelineAtRef.current } : {}),
          // New edges inherit the diagram default (no own `routing`).
          routingResolved: resolveRouting(meta.current?.routing),
          ...dress,
          ...pins,
        } satisfies DiagramEdgeData,
        style: { stroke: EDGE_COLOR_HEX[known?.color ?? "slate"], strokeWidth: 1.8 },
      };
      setEdges((current) => [...current, edge]);
      // A second line between the same pair lands exactly on the first, so it
      // reads as nothing happening — say what was drawn, and offset it so it
      // can be seen and grabbed.
      const twin = flow
        .getEdges()
        .some((e) => e.source === connection.source && e.target === connection.target);
      if (twin) showToast("Second connection added — drag it clear of the first");
      // Both ends from other levels: the line is theirs, and goes from the
      // screen as it is let go of.
      else if (isGhostNodeId(connection.source) && isGhostNodeId(connection.target)) {
        const nameOf = (id: string) => templateRef.current.nodes.find((n) => n.id === ghostSourceId(id))?.label.trim() || "it";
        showToast(`${nameOf(connection.source)} is joined to ${nameOf(connection.target)}. That line shows on their own level, not in here`);
      }
      commitLater();
    },
    [readOnly, setEdges, commitLater, flow, showToast, pinnedEnds, kindsAt, registry],
  );

  /**
   * A connection drag released with no handle under it. Two meanings:
   * over a node's BODY (handles are 8px dots — sloppy drops are the norm)
   * the user meant that node, so connect to it; over empty canvas they meant
   * a DANGLING arrow — an arrow to something that doesn't exist yet. A bare
   * "point" node is born under the pointer to hold the loose end, and the
   * edge attaches to it like any other, so the whole edge toolbox (bending,
   * labels, re-attachment, undo, exports) works on it unchanged.
   */
  /** Set by Escape mid-drag, read (and cleared) by `onConnectEnd`. */
  const connectCancelled = useRef(false);

  /**
   * Watch for Escape while a connection is being dragged.
   *
   * React Flow has no cancel API, so the drag runs to completion and the
   * decision is made at the end — which is the same place every other outcome
   * is decided, so nothing half-applies.
   */
  const onConnectStart = useCallback(() => {
    connectCancelled.current = false;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      connectCancelled.current = true;
    };
    window.addEventListener("keydown", onKey, true);
    const stop = () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }, []);

  const onConnectEnd = useCallback<OnConnectEnd>(
    (event, connectionState) => {
      const cancelled = connectCancelled.current;
      connectCancelled.current = false;
      if (readOnly) return;
      // Escape during the drag abandons it. Once the pointer has moved, EVERY
      // release used to produce something — a self-loop, a dangling dot, or an
      // edge — so a drag started by accident could only be taken back with
      // undo, after the fact.
      if (cancelled) return;
      // A drop that completed on a handle already went through onConnect.
      if (connectionState.isValid) return;
      const from = connectionState.fromNode;
      if (!from) return;
      if (isZoneNodeId(from.id)) return;
      // From the EVENT, not connectionState.to — `to` is where the last move
      // left the line, and the release is what says where it was dropped.
      const touch = "changedTouches" in event ? event.changedTouches[0] : undefined;
      const clientX = touch?.clientX ?? (event as MouseEvent).clientX;
      const clientY = touch?.clientY ?? (event as MouseEvent).clientY;
      if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return;
      const at = flow.screenToFlowPosition({ x: clientX, y: clientY });

      const over = topDropTarget(flow, at, { ghosts: true });
      // The dot the drag left from: a body drop keeps that end's side too.
      const sourceHandle = connectionState.fromHandle?.id ?? null;
      // Released back on its own node included: that's a SELF-LOOP, the
      // flow-chart retry arrow.
      if (over) {
        if (over === from.id && isGhostNodeId(from.id)) return;
        onConnect({ source: from.id, target: over, sourceHandle, targetHandle: null });
        return;
      }
      // On a box's own level the drop is in the frame or beside it. In it, a
      // line from something beside it is a line to the box; and one from the
      // frame itself is going nowhere.
      const frame = flow.getNodes().find((n) => isBoundaryNodeId(n.id));
      const outside = frame
        ? sideOfFrame({ ...frame.position, w: frame.width ?? 0, h: frame.height ?? 0 }, { ...at, w: 0, h: 0 }, undefined, levelSidesRef.current.includes("top"))
        : null;
      if (frame && outside === null) {
        if (from.id === frame.id) return;
        if (isGhostNodeId(from.id) || (from.data as DiagramNodeData).outside) {
          onConnect({ source: from.id, target: frame.id, sourceHandle, targetHandle: null });
          return;
        }
      }
      // A loose end is the new line's alone: one from an element that lives on
      // another level is drawn there.
      if (isGhostNodeId(from.id)) return;

      const size = KIND_DEFAULT_SIZE.point;
      const pointNode: Node = {
        id: nextId("point"),
        type: "point",
        position: { x: Math.round(at.x - size.w / 2), y: Math.round(at.y - size.h / 2) },
        width: size.w,
        height: size.h,
        style: { width: size.w, height: size.h },
        zIndex: LEAF_Z_INDEX,
        data: {
          label: "",
          kind: "point",
          icon: "none",
          description: "",
          fontSize: 13,
          // Beside the frame it stays beside it, with the line running out to it.
          ...(frame && outside !== null ? { outside: outside ?? "right" } : {}),
          ...(timelineAtRef.current ? { date: timelineAtRef.current } : {}),
        } satisfies DiagramNodeData,
      };
      setNodes((current) => [...current, pointNode]);
      // Through onConnect, so a dangling edge is styled, defaulted, and
      // committed exactly like a completed one. The dot isn't measured yet,
      // so its box goes along.
      onConnect(
        { source: from.id, target: pointNode.id, sourceHandle, targetHandle: null },
        { x: pointNode.position.x, y: pointNode.position.y, width: size.w, height: size.h },
      );
    },
    [readOnly, flow, onConnect, setNodes],
  );

  /**
   * One of a selected card's side arrows (QuickAddHandles): a node of the
   * same kind on that side, wired from the card, selected, and open for its
   * name — so a chain is typed out a click and a name at a time.
   */
  /** The sides the level on screen has, and whether it is an IDEF0 function opened, for handlers made before those are known. */
  const levelSidesRef = useRef<readonly LevelSide[]>([]);
  const functionLevelRef = useRef(false);
  const addMoreRef = useRef<ReturnType<typeof useLevelAdding>["addMore"]>(() => false);
  const quickAdd = useCallback(
    (sourceId: string, side: QuickAddSide) => {
      if (readOnly) return;
      const source = flow.getNode(sourceId);
      if (!source) return;
      if (treesRef.current?.addOnSide(sourceId, side)) return;
      const blank = freshNode((source.data as DiagramNodeData).kind);
      // Beside a level's frame, the next one goes beside it too.
      const besides = (source.data as DiagramNodeData).outside;
      const level = rfFocusRef.current;
      if (besides && level) {
        // Away from the frame is what this one leads to; along the side it
        // stands on, another like it.
        if (side !== besides) {
          addMoreRef.current(sourceId, [levelSideText(besides, functionLevelRef.current).fresh], { open: true });
          return;
        }
        const data = blank.data as DiagramNodeData;
        const added = addOutside(templateRef.current, level, besides, {
          node: { id: blank.id, kind: data.kind, label: data.label, icon: data.icon, description: "", w: blank.width!, h: blank.height!, ...(data.fields ? { fields: data.fields } : {}), ...(data.date ? { date: data.date } : {}) },
        });
        if (!added) return;
        const line = { id: nextId("e"), source: sourceId, target: added.nodeId, label: "", style: "solid" as const, color: "slate" as const };
        if (applyTemplate({ ...added.template, edges: [...added.template.edges, line] }, { fit: false, select: { nodes: [added.nodeId] } })) setRenamingId(added.nodeId);
        return;
      }
      // On a roadmap, where a card goes says when: the next task follows this
      // one, the one above runs alongside it.
      const dates = isRoadmap(templateRef.current) ? besideDates(source.data as DiagramNodeData, side) : {};
      const fresh = { ...blank, data: { ...blank.data, ...dates } };
      // As a drop decides it — and not at all on a drilled-in canvas, whose
      // zone boxes live in root space (see onNodeDragStop).
      const zones = rfFocusRef.current ? [] : (templateRef.current.zones ?? []);
      setNodes(
        (current) =>
          addBeside(current, sourceId, side, fresh, (x, y) => zoneAt(zones, x, y)?.id ?? null) ?? current,
      );
      // Through onConnect, like a drawn connection: styled, defaulted, committed.
      onConnect({ source: sourceId, target: fresh.id, sourceHandle: null, targetHandle: null }, undefined, (fresh.data as DiagramNodeData).kind);
      setRenamingId(fresh.id);
    },
    [readOnly, flow, freshNode, setNodes, onConnect, applyTemplate],
  );

  /**
   * Set a new box into a line, from the line's right-click menu: A → B
   * becomes A → new → B, the box placed near where the line was picked and
   * the layout opened out round it where there is no room, at the gaps this
   * document is arranged with (insert-on-line.ts). One document edit, so one
   * ⌘Z takes it all back. The new box is selected and open for its name, as
   * a quick-add's is; a junction has no name to type.
   */
  const insertIntoLine = useCallback(
    (edgeId: string, kind: string, at?: { x: number; y: number }) => {
      if (readOnly) return;
      const current = templateRef.current;
      const dot = registry.pointKinds.includes(kind);
      const fresh = freshNode(kind);
      const data = fresh.data as DiagramNodeData;
      // A frame set into a row is a smaller one than Insert's: it starts empty.
      const size = dot
        ? (KIND_DEFAULT_SIZE[kind] ?? KIND_DEFAULT_SIZE.point!)
        : kindDef(registry, kind).container && !LANE_KINDS.includes(kind)
          ? { w: 240, h: 140 }
          : { w: fresh.width!, h: fresh.height! };
      const result = insertOnLine(current, edgeId, {
        node: {
          id: fresh.id,
          kind,
          label: dot ? "" : data.label,
          icon: dot ? "none" : data.icon,
          description: "",
          ...(data.fields ? { fields: data.fields } : {}),
          ...(data.date ? { date: data.date } : {}),
          w: size.w,
          h: size.h,
        },
        ...(at ? { at } : {}),
        level: rfFocusRef.current,
        containerKinds: registry.containerKinds,
        pointKinds: registry.pointKinds,
        ...layoutGaps(current, modeLayoutOptions(studioModeRef.current)),
      });
      if (!result) {
        showToast("Nothing can be set into that line from here");
        return;
      }
      if (!applyTemplate(result.template, { fit: false, select: { nodes: [result.nodeId] } })) return;
      if (!dot) setRenamingId(result.nodeId);
      const mod = isMac() ? "⌘" : "Ctrl+";
      showToast(
        result.moved.length
          ? `Inserted, and moved ${result.moved.length} box${result.moved.length === 1 ? "" : "es"} to make room · ${mod}Z to undo`
          : `Inserted · ${mod}Z to undo`,
      );
    },
    [readOnly, registry, freshNode, applyTemplate, showToast],
  );

  const deleteSelection = useCallback(() => {
    if (readOnly) return;

    // On a box's own level: an element from elsewhere is taken off the level
    // by taking away the lines that bring it there, and stays where it lives;
    // a line that is one line of the document is that line; the box the level
    // is of is not in it. Zones live in the same canvas array but in a different document
    // collection, so they are separated here rather than left to a filter
    // that would silently match nothing.
    const nodeIds = selectedNodeIds.filter(
      (id) => !isGhostNodeId(id) && !isBoundaryNodeId(id) && !isZoneNodeId(id),
    );
    const zoneIds = selectedNodeIds.filter(isZoneNodeId).map(fromZoneNodeId);
    const focus = rfFocusRef.current;
    const kinds = { containerKinds: registry.containerKinds, includeHidden: rfIncludesHiddenRef.current };
    const own = focus ? levelOwnLines(templateRef.current, focus, kinds) : null;
    const bundles = new Set(flow.getEdges().filter(isBundleEdge).map((e) => e.id));
    // One drawn from further out than it goes is that line; one that stands for several is none of them.
    const edgeIds = selectedEdgeIds.flatMap((id) => (isGhostEdgeId(id) ? (own?.get(id) ?? []) : bundles.has(id) ? [] : [documentEdgeId(id)]));
    let left = templateRef.current;
    for (const id of selectedNodeIds) if (focus && isGhostNodeId(id)) left = leaveLevel(left, focus, id, kinds) ?? left;
    if (!nodeIds.length && !edgeIds.length && !zoneIds.length && left === templateRef.current) {
      const nameOf = (id: string) => templateRef.current.nodes.find((n) => n.id === documentNodeOf(id))?.label.trim() || "It";
      const ghost = selectedNodeIds.find(isGhostNodeId);
      const frame = selectedNodeIds.find(isBoundaryNodeId);
      if (ghost) showToast(`${nameOf(ghost)} has several lines behind one here. Delete them where both ends show, or right-click it to hide it on this level`);
      else if (frame) showToast(`Go out a level to delete ${nameOf(frame)}`);
      else if (selectedEdgeIds.length) showToast("This line stands for several inside. Open the box to delete them");
      return;
    }

    {
      // ALWAYS route through the DOCUMENT. The canvas holds only what this
      // view draws, so a cascade over it cannot see a deleted box's hidden
      // contents — the children of a COLLAPSED group at root, or the drill-in
      // detail of a card one level down. Those survived the delete and came
      // back on the next derive with their parent gone: root nodes at
      // coordinates that only meant something inside the box that no longer
      // exists, sitting on top of whatever was there. The document knows the
      // whole tree, so it is the only place the cascade is correct.
      // The cascade itself is the contract's `removeElements`, the one a host
      // editing the document directly gets: descendants, the edges touching
      // them, a dot left with no line, and a zone's members kept with their
      // `zoneId` cleared.
      const next = validateTemplate(
        removeElements(
          left,
          { nodes: nodeIds, edges: edgeIds, zones: zoneIds },
          { pointKinds: registry.pointKinds },
        ),
        documentOptions(registry),
      );
      const was = templateRef.current;
      const rf = materializeTemplate(next);
      commit(rf.nodes, rf.edges, next);
      // What a delete here did where it can't be seen from here.
      const undo = `${isMac() ? "⌘" : "Ctrl+"}Z to undo`;
      const nameOf = (id: string) => was.nodes.find((n) => n.id === id)?.label.trim() || "One element";
      if (focus) {
        const cut = unjoinedBy(was, next, focus, kinds);
        const who = cut.length > 2 ? `${cut.length} elements` : cut.map(nameOf).join(" and ");
        if (cut.length) showToast(`${who} ${cut.length === 1 ? "is" : "are"} no longer joined to ${nameOf(focus)}, on the level above too · ${undo}`);
      } else {
        const line = edgeIds.length === 1 && !nodeIds.length && !zoneIds.length ? was.edges.find((e) => e.id === edgeIds[0]) : undefined;
        const box = selectedEdgeIds[0] === line?.id ? line : undefined;
        const left = box ? linesBetween(next, box.source, box.target).length : 0;
        if (box && left) showToast(`${nameOf(box.source)} and ${nameOf(box.target)} are still joined by ${left === 1 ? "a line" : `${left} lines`} further in`);
        else if (line && !box) showToast(`That line was between ${nameOf(line.source)} and ${nameOf(line.target)}, and is gone there too · ${undo}`);
      }
    }
  }, [readOnly, selectedNodeIds, selectedEdgeIds, showToast, registry, materializeTemplate, commit, flow]);

  /**
   * Patch several nodes in ONE state write and ONE commit — what the
   * multi-selection inspector runs on, so "align five labels centre" is one
   * undo entry rather than five. `patch` may be a function of each node's
   * current data, for edits that depend on what the node already has (adding
   * a tag to whatever tags it carries, say).
   */
  const patchNodes = useCallback(
    (ids: readonly string[], patch: NodePatch, options?: PatchOptions) => {
      if (readOnly || !ids.length) return;
      const targets = new Set(ids);
      const typing = options?.typing
        ? `node:${ids.join("+")}:${options.typing}`
        : typeof patch === "function"
          ? undefined
          : typingRunKey("node", ids.join("+"), patch, options?.continuous);
      // The box a level is of is the level's frame, not one of the canvas's
      // nodes: what is set on it is set on the document.
      const focus = rfFocusRef.current;
      if (focus && targets.has(focus)) {
        const doc = templateRef.current;
        const nodes = doc.nodes.map((n) => {
          if (!targets.has(n.id)) return n;
          const { id: _id, parentId: _parent, x: _x, y: _y, w: _w, h: _h, ...data } = n;
          return { ...n, ...(typeof patch === "function" ? patch(data as DiagramNodeData) : patch) } as DiagramNode;
        });
        applyTemplate({ ...doc, nodes }, { fit: false, coalesce: typing, select: { nodes: selectionRef.current.nodes, edges: selectionRef.current.edges } });
        return;
      }
      setNodes((current) =>
        current.map((n) => {
          if (!targets.has(n.id)) return n;
          const own = typeof patch === "function" ? patch(n.data as DiagramNodeData) : patch;
          const data = { ...(n.data as DiagramNodeData), ...own };
          // Explicit undefined means "clear the field", not "keep the old value".
          for (const key of [
            "tags",
            "url",
            "locked",
            "providers",
            "date",
            "startDate",
            "textAlign",
            "textVAlign",
            "captionSide",
            "wrap",
            "fill",
            "outline",
            "color",
            "fillColor",
            "opacity",
            "fontSize",
            "team",
            "assignees",
            "storyPoints",
            "progress",
            "baseline",
            "done",
            "stage",
            "states",
            "priority",
            "capacity",
            "trustBoundary",
            "threats",
            "status",
            "plain",
            "data",
          ] as const) {
            if (key in own && own[key] === undefined) delete data[key];
          }
          // Changing kind can change which renderer the node needs.
          const def = kindDef(registry, data.kind);
          const type = def.container
            ? "group"
            : def.annotation
              ? "annotation"
              : def.point
                ? "point"
                : "shape";

          // Wrapped text decides the node's size. `validateTemplate` grows the
          // stored box for it, but the DOCUMENT is derived from the canvas —
          // so unless the canvas node grows too, the next derive reads the
          // old size back off it and the extra lines spill out of the box.
          // Anything that changes how many lines the title or description
          // takes, or what sits under them, lands here — and the box fits the
          // text again, shrinking as well as growing: a card by its height, a
          // diamond in proportion about its middle.
          const affectsHeight =
            "wrap" in own ||
            (!!data.wrap && WRAP_MEASURED_KEYS.some((key) => key in own));
          const grown =
            affectsHeight && data.wrap && !def.container && !def.annotation && !isGlyphShape(def.shape)
              ? fittedWrappedBox(data, def.shape, {
                  ...n.position,
                  w: firstNumber(n.width, n.style?.width, n.measured?.width) ?? 170,
                  h: firstNumber(n.height, n.style?.height, n.measured?.height) ?? 76,
                })
              : null;

          // Materializing a dangling arrow's dot: changing a point's kind is
          // how "the thing this arrow points at" comes into existence, and a
          // real node in the dot's 12×12 box would be an invisible sliver.
          // Size it like a freshly inserted node of the new kind. (The other
          // direction — shrinking a node INTO a dot — keeps the box; the
          // stored size survives the round trip, like a collapsed group's.)
          const was = kindDef(registry, (n.data as DiagramNodeData).kind);
          const wasPoint = was.point;
          // Likewise into or out of a glyph: an event is a small ring with its
          // name under it, and a card's box drawn as one is a 170px ellipse,
          // as a ring's box drawn as a card is a stub with no room for a word.
          // It keeps its middle, so the lines to it stay where they were.
          const reshaped =
            !def.point && !def.container && !def.annotation && !was.container && !was.annotation && isGlyphShape(was.shape) !== isGlyphShape(def.shape);
          const bodied =
            "kind" in own && ((wasPoint && !def.point) || reshaped)
              ? KIND_DEFAULT_SIZE[data.kind] ?? KIND_DEFAULT_SIZE.default
              : null;
          const recentred =
            bodied && reshaped
              ? {
                  x: n.position.x + ((firstNumber(n.width, n.style?.width, n.measured?.width) ?? bodied.w) - bodied.w) / 2,
                  y: n.position.y + ((firstNumber(n.height, n.style?.height, n.measured?.height) ?? bodied.h) - bodied.h) / 2,
                }
              : null;

          return {
            ...n,
            type,
            data,
            zIndex: def.container ? 0 : LEAF_Z_INDEX,
            ...(bodied
              ? {
                  ...(recentred ? { position: recentred } : {}),
                  width: bodied.w,
                  height: bodied.h,
                  style: { ...(n.style ?? {}), width: bodied.w, height: bodied.h },
                }
              : grown
                ? {
                    position: { x: grown.x, y: grown.y },
                    width: grown.w,
                    height: grown.h,
                    style: { ...(n.style ?? {}), width: grown.w, height: grown.h },
                  }
                : {}),
            // React Flow reads draggability from the node object, not data.
            ...("locked" in own ? { draggable: !data.locked } : {}),
          };
        }),
      );
      commitLater(typing);
    },
    [readOnly, setNodes, registry, commitLater, applyTemplate],
  );

  /** The edge twin of `patchNodes`. */
  const patchEdges = useCallback(
    (ids: readonly string[], patch: EdgePatch, options?: PatchOptions) => {
      if (readOnly || !ids.length) return;
      const targets = new Set(ids);
      setEdges((current) =>
        current.map((e) => {
          if (!targets.has(e.id) || isBundleEdge(e)) return e;
          const asked = typeof patch === "function" ? patch((e.data ?? {}) as DiagramEdgeData) : patch;
          // On a roadmap a bar's sides are its start and its finish, so how a line waits says which it meets.
          const own =
            "dependency" in asked && isRoadmap(templateRef.current)
              ? { ...dependencySidesPatch(e.data as DiagramEdgeData, dependencyOf(e.data as DiagramEdgeData), dependencyOf(asked)), ...asked }
              : asked;
          const data = { ...(e.data as DiagramEdgeData), ...own };
          // An end put on another side may make it another kind of line: IDEF0's.
          const meant = !("relation" in own) && ("start" in own || "end" in own) ? sidesMeant(data, kindsAt(e.source, e.target), registry.relationKinds) : {};
          Object.assign(data, meant);
          // A spread keeps keys explicitly set to undefined; delete them so
          // "routing: default" and a cleared seq, date, anchor, or route
          // genuinely unset the field.
          for (const key of ["routing", "seq", "direction", "startHead", "endHead", "date", "start", "end", "points", "providers", "startLabel", "endLabel", "startField", "endField", "startBadge", "endBadge", "labelAlign", "tech", "relation", "dependency", "lag", "threats"] as const) {
            if ((key in own || key in meant) && data[key] === undefined) delete data[key];
          }
          // The edge's own routing changed (or was cleared) — recompute what
          // the renderer draws from the diagram default.
          if ("routing" in own) {
            data.routingResolved = data.routing ?? resolveRouting(meta.current?.routing);
          }
          return {
            ...e,
            data,
            style: {
              stroke: EDGE_COLOR_HEX[data.color] ?? EDGE_COLOR_HEX.slate,
              strokeDasharray: EDGE_DASH[data.style]?.join(" ") || undefined,
              strokeWidth: 1.8,
            },
          };
        }),
      );
      commitLater(options?.typing ? `edge:${ids.join("+")}:${options.typing}` : typeof patch === "function" ? undefined : typingRunKey("edge", ids.join("+"), patch, options?.continuous));
    },
    [readOnly, setEdges, commitLater, kindsAt, registry],
  );


  // ── Re-parenting on drop ──────────────────────────────────────────────────

  /**
   * After a drag, put the node inside whichever container its centre landed in
   * (deepest wins), or lift it to the root if it landed on empty canvas.
   * Positions are converted between absolute and parent-relative by hand
   * because React Flow stores child positions relative to the parent.
   */
  /**
   * Alt-drag leaves a copy behind, the way every canvas editor does.
   *
   * Recorded on drag START but applied on drag STOP: cloning mid-gesture would
   * re-materialize the canvas under the pointer and drop the drag. The end
   * state is identical either way — the user drags the original away and the
   * clone is left where the drag began.
   */
  /**
   * A zone drag in progress: which nodes travel with the region, and where
   * the region was on the previous frame.
   *
   * A zone is not a container — a node references one by `zoneId` rather than
   * being parented to it — so React Flow moves the backdrop and nothing else,
   * and a region dragged across the canvas slid out from under its own
   * contents. Resizing a zone has always carried its members (see
   * `scaleZoneMembers`), so this is what makes the two gestures agree.
   *
   * Membership is captured at drag START and not re-judged mid-gesture: the
   * commit re-derives it from geometry, and a set that changed every frame
   * would enrol whatever the region swept over on its way past.
   */
  const zoneDrag = useRef<{ ids: string[]; last: { x: number; y: number }; lines?: ReadonlySet<string> } | null>(null);

  const altDragOrigins = useRef<Map<string, { x: number; y: number }> | null>(null);
  /** Ties an alt-drag's clone and its move into one undo entry. */
  const altDragCommitKey = useRef<string | null>(null);
  /** On a roadmap, where each dragged node started, in absolute x — the drop reads the move as new dates. */
  const roadmapDragFrom = useRef<Map<string, number> | null>(null);

  const onNodeDragStart = useCallback(
    (event: MouseEvent | TouchEvent, node: Node, dragged: Node[]) => {
      zoneDrag.current = null;
      // Exactly one zone, dragged on its own: the contents come along. A
      // mixed selection is left alone — the person picked those nodes
      // themselves, and moving them twice would double every delta.
      if (!readOnly && isZoneNodeId(node.id) && dragged.length === 1) {
        const ids = zoneDragMembers(
          templateRef.current.nodes,
          fromZoneNodeId(node.id),
          new Set(flow.getNodes().map((n) => n.id)),
        );
        if (ids.length) zoneDrag.current = { ids, last: { ...node.position } };
      }
      // A topic takes what is under it along, and the lines between them.
      const riders = readOnly ? [] : (treesRef.current?.ridersOf(dragged) ?? []);
      if (riders.length || (!readOnly && dragged.some((n) => treesRef.current?.topicOf([n.id])))) {
        zoneDrag.current = { ids: riders, last: { ...node.position }, lines: new Set([...riders, ...dragged.map((n) => n.id)]) };
      }
      roadmapDragFrom.current =
        !readOnly && isRoadmap(templateRef.current)
          ? new Map(
              dragged
                .filter((n) => !isZoneNodeId(n.id) && !isBoundaryNodeId(n.id) && !isGhostNodeId(n.id))
                .flatMap((n) => {
                  const x = flow.getInternalNode(n.id)?.internals.positionAbsolute.x;
                  return x === undefined ? [] : [[n.id, x] as const];
                }),
            )
          : null;
      // Touch has no alt key, so a touch drag simply never clones.
      if (readOnly || !("altKey" in event && event.altKey)) {
        altDragOrigins.current = null;
        return;
      }
      altDragOrigins.current = new Map(
        dragged
          .filter((n) => !isZoneNodeId(n.id) && !isBoundaryNodeId(n.id) && !isGhostNodeId(n.id))
          .map((n) => [n.id, { x: n.position.x, y: n.position.y }]),
      );
    },
    [readOnly, flow],
  );

  /**
   * Carry a dragging zone's members with it, one frame at a time.
   *
   * Applied as a DELTA rather than an absolute offset from the gesture's
   * start, so it composes with anything else moving a node mid-drag and
   * cannot drift if a frame is dropped.
   */
  const dragZoneMembers = useCallback(
    (node: Node) => {
      const state = zoneDrag.current;
      if (!state) return;
      const dx = node.position.x - state.last.x;
      const dy = node.position.y - state.last.y;
      if (!dx && !dy) return;
      state.last = { ...node.position };
      if (state.lines) treesRef.current?.carryLines(state.lines, dx, dy);
      if (!state.ids.length) return;
      const ids = new Set(state.ids);
      setNodes((current) =>
        current.map((n) =>
          ids.has(n.id)
            ? { ...n, position: { x: n.position.x + dx, y: n.position.y + dy } }
            : n,
        ),
      );
    },
    [setNodes],
  );

  const finishAltDrag = useCallback(() => {
    const origins = altDragOrigins.current;
    altDragOrigins.current = null;
    if (!origins?.size || readOnly) return false;

    const ids = [...origins.keys()].filter((id) => templateRef.current.nodes.some((n) => n.id === id));
    if (!ids.length) return false;
    // offset 0 — the clone is placed by its recorded origin, not nudged.
    const { template: next, idMap } = duplicateWithConnections(templateRef.current, ids, {
      ...documentOptions(registry),
      offset: 0,
      into: rfFocusRef.current,
    });
    const placed = {
      ...next,
      nodes: next.nodes.map((n) => {
        const from = ids.find((id) => idMap[id] === n.id);
        const origin = from && !n.outside ? origins.get(from) : undefined;
        return origin ? { ...n, x: origin.x, y: origin.y } : n;
      }),
    };
    // The clone and the move that follows it are ONE gesture, so they share a
    // coalescing key and undo together. Two entries meant the first ⌘Z left
    // the original visually inside the group it was dragged into while its
    // stored parent still said otherwise — a state the user never made.
    const key = `altdrag:${Date.now()}`;
    altDragCommitKey.current = key;
    applyTemplate(placed, { fit: false, coalesce: key });
    showToast(`Left a copy of ${ids.length} node${ids.length === 1 ? "" : "s"} behind`);
    return true;
  }, [readOnly, registry, applyTemplate, showToast]);

  /**
   * Alignment guides and a drop-target highlight, while a node is moving.
   *
   * Two things were missing at once: nothing told you where a box would land
   * relative to its neighbours until you let go, and nothing told you which
   * container was about to swallow it — the answer to that arrived as a toast
   * AFTER the drop, which is the wrong end of the gesture.
   *
   * Guides are for a SINGLE dragged node. A multi-selection has no one box to
   * align, and snapping the group by one member's edge moves the others by an
   * amount nobody asked for.
   */
  /**
   * The nearest alignment between one node's edges/centres and any other's.
   *
   * Recomputed rather than remembered: `onNodeDrag` is throttled, so a delta
   * captured on the last frame is a frame stale by the time the pointer is
   * released — enough to land a box one pixel off the line the guide just
   * promised it was on.
   */
  const bestAlignment = useCallback(
    (nodeId: string, movingIds: ReadonlySet<string>) => {
      const boxOf = (id: string) => {
        const internal = flow.getInternalNode(id);
        if (!internal) return null;
        const { x, y } = internal.internals.positionAbsolute;
        const w = (internal.measured?.width as number) ?? 0;
        const h = (internal.measured?.height as number) ?? 0;
        return { x, y, w, h };
      };
      const self = boxOf(nodeId);
      if (!self) return null;

      // Left / centre / right and top / middle / bottom, against the same
      // three lines on every other box: the six alignments a person actually
      // reaches for.
      const selfX = [self.x, self.x + self.w / 2, self.x + self.w];
      const selfY = [self.y, self.y + self.h / 2, self.y + self.h];
      let best: { axis: "x" | "y"; at: number; delta: number; from: number; to: number } | null =
        null;
      for (const other of flow.getNodes()) {
        if (movingIds.has(other.id) || isBoundaryNodeId(other.id) || isGhostNodeId(other.id)) continue;
        const box = boxOf(other.id);
        if (!box) continue;
        const axes = [
          { axis: "x" as const, mine: selfX, theirs: [box.x, box.x + box.w / 2, box.x + box.w] },
          { axis: "y" as const, mine: selfY, theirs: [box.y, box.y + box.h / 2, box.y + box.h] },
        ];
        for (const { axis, mine, theirs } of axes) {
          for (const m of mine) {
            for (const t of theirs) {
              const delta = t - m;
              if (Math.abs(delta) > ALIGN_TOL) continue;
              if (best && Math.abs(best.delta) <= Math.abs(delta)) continue;
              best = {
                axis,
                at: t,
                delta,
                from: axis === "x" ? Math.min(self.y, box.y) : Math.min(self.x, box.x),
                to:
                  axis === "x"
                    ? Math.max(self.y + self.h, box.y + box.h)
                    : Math.max(self.x + self.w, box.x + box.w),
              };
            }
          }
        }
      }
      return best;
    },
    [flow],
  );

  /**
   * The closed element a dragged box is held over: one that can be drawn open,
   * with the box's middle well within it. Letting go puts it inside, a level
   * down, as letting go over the open one puts it in the frame.
   */
  const closedUnder = useCallback(
    (node: Node, movingIds: ReadonlySet<string>): Node | null => {
      const placeOf = (id: string) => {
        const internal = flow.getInternalNode(id);
        if (!internal) return null;
        const { x, y } = internal.internals.positionAbsolute;
        return { x, y, w: (internal.measured?.width as number) ?? 0, h: (internal.measured?.height as number) ?? 0 };
      };
      if (isZoneNodeId(node.id) || isGhostNodeId(node.id) || isBoundaryNodeId(node.id) || (node.data as DiagramNodeData).attached || (node.data as DiagramNodeData).outside) return null;
      const self = placeOf(node.id);
      if (!self) return null;
      const [cx, cy] = [self.x + self.w / 2, self.y + self.h / 2];
      return (
        flow.getNodes().find((n) => {
          const data = n.data as DiagramNodeData;
          if (movingIds.has(n.id) || isZoneNodeId(n.id) || isBoundaryNodeId(n.id) || isGhostNodeId(n.id) || data.locked) return false;
          if (!frameKindOf(data.kind) || (n.parentId && movingIds.has(n.parentId))) return false;
          const box = placeOf(n.id);
          const [mx, my] = box ? [box.w * CLOSED_DROP_MARGIN, box.h * CLOSED_DROP_MARGIN] : [0, 0];
          return !!box && cx > box.x + mx && cx < box.x + box.w - mx && cy > box.y + my && cy < box.y + box.h - my;
        }) ?? null
      );
    },
    [flow],
  );

  const onNodeDrag = useCallback(
    (event: unknown, node: Node, dragged: Node[]) => {
      if (readOnly) return;
      dragZoneMembers(node);
      const boxOf = (id: string) => {
        const internal = flow.getInternalNode(id);
        if (!internal) return null;
        const { x, y } = internal.internals.positionAbsolute;
        const w = (internal.measured?.width as number) ?? 0;
        const h = (internal.measured?.height as number) ?? 0;
        return { x, y, w, h };
      };

      const self = boxOf(node.id);
      if (!self) return;

      // Which open container the centre is over — the same deepest-wins rule
      // the drop itself uses, so the highlight cannot promise a different
      // answer from the one the drop gives.
      const cx = self.x + self.w / 2;
      const cy = self.y + self.h / 2;
      const movingIds = new Set([...dragged.map((n) => n.id), ...(zoneDrag.current?.lines ?? [])]);
      // A topic goes where the map has room for it: under the one it is held over, or between two.
      const topicDrop = zoneDrag.current?.lines ? treesRef.current?.dropOf(event, node, dragged) : null;
      if (topicDrop || (zoneDrag.current?.lines && treesRef.current?.allBranches(dragged))) {
        const by = topicDrop && topicDrop.place !== "under" ? boxOf(topicDrop.at) : null;
        setDropTargetId(topicDrop?.place === "under" ? topicDrop.at : null);
        const before = topicDrop?.place === "before";
        setDragGuides(
          !by
            ? null
            : topicDrop!.across
              ? { axis: "x", at: before ? by.x - 4 : by.x + by.w + 4, from: by.y, to: by.y + by.h }
              : { axis: "y", at: before ? by.y - 4 : by.y + by.h + 4, from: by.x, to: by.x + by.w },
        );
        pendingSnap.current = null;
        return;
      }
      const holding = roadmapDragFrom.current ? framesAround(flow.getNodes(), node.id) : null;
      let over: string | null = null;
      let overRank = -1;
      for (const candidate of flow.getNodes()) {
        if (movingIds.has(candidate.id) || isZoneNodeId(candidate.id)) continue;
        if (isBoundaryNodeId(candidate.id) || isGhostNodeId(candidate.id)) continue;
        const data = candidate.data as DiagramNodeData;
        if (!kindDef(registry, data.kind).container || data.collapsed || data.folded) continue;
        const box = boxOf(candidate.id);
        if (!box) continue;
        const rank = dropRank(box, cx, cy, holding?.has(candidate.id) ?? false, () => {
          let depth = 0;
          for (let p = candidate.parentId; p; p = flow.getNode(p)?.parentId) depth += 1;
          return depth;
        });
        if (rank > overRank) {
          overRank = rank;
          over = candidate.id;
        }
      }
      setDropTargetId((roadmapDragFrom.current ? null : closedUnder(node, movingIds)?.id) ?? over);

      // Guides are for a SINGLE dragged node — a multi-selection has no one
      // box to align, and snapping the group by one member's edge moves the
      // others by an amount nobody asked for.
      if (dragged.length !== 1) {
        setDragGuides(null);
        pendingSnap.current = null;
        return;
      }

      const best = bestAlignment(node.id, movingIds);
      if (!best) {
        setDragGuides(null);
        pendingSnap.current = null;
        return;
      }
      setDragGuides({ axis: best.axis, at: best.at, from: best.from - 24, to: best.to + 24 });
      // Only WHETHER to snap and for which node — the amount is measured
      // again on release, from where the box actually ended up. With
      // snap-to-grid on there is no snap at all: two of them fighting over
      // the same axis would land the box on neither. The guide still shows,
      // because "you are level with that box" is worth knowing whichever
      // thing decides the last few pixels.
      pendingSnap.current = snapEnabled || roadmapDragFrom.current ? null : { id: node.id, moving: movingIds };
    },
    [readOnly, flow, registry, snapEnabled, bestAlignment, dragZoneMembers, closedUnder],
  );

  const onNodeDragStop = useCallback(
    (event: unknown, node: Node, dragged: Node[]) => {
      // The last pointer move can land after the final `onNodeDrag`, so the
      // members settle here too before the gesture is forgotten.
      dragZoneMembers(node);
      zoneDrag.current = null;
      setDragGuides(null);
      setDropTargetId(null);
      const snap = pendingSnap.current;
      pendingSnap.current = null;
      const roadmapFrom = roadmapDragFrom.current;
      roadmapDragFrom.current = null;
      if (readOnly) return;
      // An alt-drag drops its copy first, so the clone is in the document
      // before this move is committed on top of it.
      altDragCommitKey.current = null;
      finishAltDrag();
      const dragKey = altDragCommitKey.current ?? undefined;
      if (treesRef.current?.drop(event, node, dragged)) return;

      // Let go of over a closed element: inside it, on the level a click down.
      const closed = roadmapFrom || dragKey ? null : closedUnder(node, new Set(dragged.map((n) => n.id)));
      if (closed) {
        const ids = dragged.filter((n) => !isZoneNodeId(n.id) && !isGhostNodeId(n.id) && !isBoundaryNodeId(n.id)).map((n) => n.id);
        const put = putInside(templateRef.current, ids, closed.id, { containerKinds: registry.containerKinds });
        if (put && applyTemplate(put.template, { fit: false, select: { nodes: [closed.id] } })) {
          showToast(`Moved inside ${(closed.data as DiagramNodeData).label || "the box"}, one level down`);
          return;
        }
      }

      const all = flow.getNodes();
      const absOf = (id: string) => flow.getInternalNode(id)?.internals.positionAbsolute;
      const sizeOf = (n: Node) => ({
        w: n.width ?? (n.measured?.width as number) ?? 0,
        h: n.height ?? (n.measured?.height as number) ?? 0,
      });

      const descendantsOf = (rootId: string) => {
        const out = new Set<string>([rootId]);
        let grew = true;
        while (grew) {
          grew = false;
          for (const n of all) {
            if (n.parentId && out.has(n.parentId) && !out.has(n.id)) {
              out.add(n.id);
              grew = true;
            }
          }
        }
        return out;
      };

      const depthOfNode = (n: Node) => {
        let depth = 0;
        let cursor = n.parentId ? all.find((m) => m.id === n.parentId) : undefined;
        const guard = new Set<string>([n.id]);
        while (cursor && !guard.has(cursor.id)) {
          guard.add(cursor.id);
          depth++;
          cursor = cursor.parentId ? all.find((m) => m.id === cursor!.parentId) : undefined;
        }
        return depth;
      };

      // In a focused view the zone boxes live in root space while the canvas
      // shows drill space — judging one against the other would enrol nodes
      // in zones they never touched. Zones simply don't apply on this canvas.
      const zones = rfFocusRef.current ? [] : (templateRef.current.zones ?? []);
      const updates = new Map<
        string,
        { parentId?: string; position: { x: number; y: number }; zoneId?: string | null; attached?: AttachedTo | null }
      >();
      /** What stands beside a level's frame: its place is the level's record, not the node's own geometry. */
      const besideMoves = new Map<string, { x: number; y: number; w: number; h: number }>();
      /** Collapsed frames that received a drop and must open to show it. */
      const expanded = new Set<string>();

      for (const node of dragged) {
        // Dragging a zone moves the backdrop; it has no parent and no zone.
        if (isZoneNodeId(node.id) || isBoundaryNodeId(node.id)) continue;
        if (isGhostNodeId(node.id) || (rfFocusRef.current && (node.data as DiagramNodeData).outside)) {
          const { w, h } = sizeOf(node);
          besideMoves.set(node.id, { x: node.position.x, y: node.position.y, w, h });
          continue;
        }
        const abs = absOf(node.id);
        if (!abs) continue;
        const { w, h } = sizeOf(node);
        const cx = abs.x + w / 2;
        const cy = abs.y + h / 2;
        const excluded = descendantsOf(node.id);
        const holding = roadmapFrom ? framesAround(all, node.id) : null;

        // An event let go of on a task's edge is put on it, and one pulled
        // clear of its task comes off. Moved along with other boxes it stays on.
        const was = (node.data as DiagramNodeData).attached;
        const under = dragged.length === 1 ? edgeUnder({ id: node.id, kind: (node.data as DiagramNodeData).kind, ...abs, w, h }, all) : null;
        if (under) {
          const { host, attached } = under;
          const frame = host.parentId ? absOf(host.parentId) : undefined;
          updates.set(node.id, {
            parentId: host.parentId,
            position: { x: under.x - (frame?.x ?? 0), y: under.y - (frame?.y ?? 0) },
            zoneId: (host.data as DiagramNodeData).zoneId ?? null,
            attached,
          });
          if (was?.to !== host.id) showToast(`Put on the edge of ${(host.data as DiagramNodeData).label || "the box"}`);
          continue;
        }
        if (was && dragged.length > 1) continue;

        let target: Node | null = null;
        let targetRank = -1;
        for (const candidate of all) {
          if (excluded.has(candidate.id)) continue;
          // The boundary frame is scenery, and a ghost standing for a group
          // still isn't a drop target — neither exists in the document.
          if (isBoundaryNodeId(candidate.id) || isGhostNodeId(candidate.id)) continue;
          const def = kindDef(registry, (candidate.data as DiagramNodeData).kind);
          if (!def.container) continue;
          const cAbs = absOf(candidate.id);
          if (!cAbs) continue;
          const cSize = sizeOf(candidate);
          const rank = dropRank(
            { ...cAbs, ...cSize },
            cx,
            cy,
            holding?.has(candidate.id) ?? false,
            () => depthOfNode(candidate),
          );
          if (rank > targetRank) {
            targetRank = rank;
            target = candidate;
          }
        }

        // Zone membership is decided by shape-aware containment, so dropping a
        // node in the notch of an L-shaped region does not put it in that
        // region — and a small island on top wins over the region hosting it.
        const currentZoneId = (node.data as DiagramNodeData).zoneId ?? null;
        const nextZone = zoneAt(zones, cx, cy);
        const nextZoneId = nextZone?.id ?? null;

        const nextParent = target?.id;
        const parentChanged = (nextParent ?? null) !== (node.parentId ?? null);
        const zoneChanged = nextZoneId !== currentZoneId;
        if (!parentChanged && !zoneChanged && !was) continue;

        const parentAbs = target ? absOf(target.id) : { x: 0, y: 0 };
        updates.set(node.id, {
          parentId: nextParent,
          position: parentChanged
            ? { x: abs.x - (parentAbs?.x ?? 0), y: abs.y - (parentAbs?.y ?? 0) }
            : node.position,
          zoneId: nextZoneId,
          ...(was ? { attached: null } : {}),
        });
        if (was && !parentChanged) {
          const host = all.find((n) => n.id === was.to);
          showToast(`Taken off ${(host?.data as DiagramNodeData | undefined)?.label || "its box"}`);
        }

        if (parentChanged) {
          // Dropping into a COLLAPSED frame opens it. The node genuinely
          // joins the group, but the chip draws none of its contents — so it
          // sat on top of the chip looking un-nested until some later rebuild
          // swallowed it. Expanding shows the drop happening.
          if (target && (target.data as DiagramNodeData).collapsed) {
            expanded.add(target.id);
          }
          // Under the document's fold the frame would close over the drop;
          // the rebuild lifts the fold instead (see the rebuild effect).
          showToast(
            target
              ? `Moved into ${(target.data as DiagramNodeData).label}${
                  documentFolds() ? " — group contents shown" : ""
                }`
              : "Moved to canvas",
          );
        } else if (zoneChanged) {
          // Tinted like the zone it landed in, so the toast and the region
          // read as one thing.
          showToast(
            nextZone ? `Now on ${nextZone.label}` : "Removed from zone",
            nextZone ? providerDef(registry, nextZone.provider).color : undefined,
          );
        }
      }

      if (expanded.size) {
        setNodes((current) =>
          current.map((n) =>
            expanded.has(n.id) ? { ...n, data: { ...n.data, collapsed: false } } : n,
          ),
        );
      }

      // The alignment guide's snap, applied here rather than mid-drag and
      // measured from where the node actually ended up.
      const snapTo = snap ? bestAlignment(snap.id, snap.moving) : null;
      if (snapTo?.delta) {
        const existing = updates.get(snap!.id);
        const from =
          existing?.position ?? flow.getNode(snap!.id)?.position ?? { x: 0, y: 0 };
        const moved =
          snapTo.axis === "x"
            ? { x: Math.round(from.x + snapTo.delta), y: from.y }
            : { x: from.x, y: Math.round(from.y + snapTo.delta) };
        if (existing) updates.set(snap!.id, { ...existing, position: moved });
        else {
          const live = flow.getNode(snap!.id);
          updates.set(snap!.id, {
            ...(live?.parentId ? { parentId: live.parentId } : {}),
            position: moved,
            zoneId: (live?.data as DiagramNodeData | undefined)?.zoneId ?? null,
          });
        }
      }

      // On a roadmap a sideways drag is a reschedule: the move becomes new
      // dates here, in the same write as any change of frame, and the commit
      // re-lays the plan from them — one gesture, one undo step.
      const axis = roadmapFrom ? roadmapAxisOf(templateRef.current) : null;
      const dated =
        roadmapFrom && axis
          ? roadmapDragPatch(
              templateRef.current,
              axis,
              [...roadmapFrom].flatMap(([id, from]) => {
                const to = absOf(id)?.x;
                if (to === undefined || Math.abs(to - from) < 4) return [];
                // A drilled-in canvas isn't on the axis: only a move counts there, not where it lands.
                const data = flow.getNode(id)?.data as DiagramNodeData | undefined;
                if (rfFocusRef.current && !data?.date && !data?.startDate && !kindDef(registry, data?.kind ?? "").container) return [];
                return [{ id, from, to }];
              }),
              registry.containerKinds,
            )
          : null;

      if (updates.size || dated?.size) {
        setNodes((current) => {
          const next = current.map((n) => {
            const dates = dated?.get(n.id);
            const update = updates.get(n.id);
            if (!update) return dates ? { ...n, data: { ...(n.data as DiagramNodeData), ...dates } } : n;
            const { parentId, position, zoneId, attached } = update;
            const copy: Node = {
              ...n,
              position,
              data: { ...(n.data as DiagramNodeData), ...dates, zoneId, ...(attached === undefined ? {} : { attached: attached ?? undefined }) },
            };
            if (parentId) copy.parentId = parentId;
            else delete copy.parentId;
            return copy;
          });
          // React Flow requires parents to precede children in the array.
          return sortByDepth(next);
        });
      }
      if (besideMoves.size && rfFocusRef.current) {
        // Put down on another side of the frame it stands on that side; put
        // down in the frame, one of the box's own goes in (`dropOnLevel`).
        const focus = rfFocusRef.current;
        queueMicrotask(() => {
          const lifted = deriveTemplate(flow.getNodes() as Node[], flow.getEdges() as Edge[]);
          const put = [...besideMoves].reduce((doc, [id, box]) => dropOnLevel(doc, focus, id, box, { containerKinds: registry.containerKinds, includeHidden: rfIncludesHiddenRef.current }), lifted);
          const next = validateTemplate(put, documentOptions(registry));
          const rf = materializeTemplate(next);
          commit(rf.nodes, rf.edges, next, dragKey);
        });
        return;
      }
      commitLater(dragKey, dragged.map((n) => n.id));
    },
    [readOnly, flow, registry, setNodes, showToast, commitLater, documentFolds, deriveTemplate, materializeTemplate, commit, finishAltDrag, dragZoneMembers, closedUnder, applyTemplate],
  );

  // ── Undo / redo ───────────────────────────────────────────────────────────

  const applySnapshot = useCallback(
    (snapshot: Snapshot) => {
      // Undo restores the DOCUMENT and re-materializes the view from it.
      // Re-deriving from the snapshot's stored arrays would judge them against
      // whatever frame is current *now* — undoing across a provider toggle
      // would then delete the very nodes the undo was meant to bring back.
      const doc =
        (snapshot.template as DiagramTemplate | undefined) ??
        deriveTemplate(snapshot.nodes, snapshot.edges);
      materializeTemplate(doc);
      notifyHost(doc);
      if (onChange) {
        lastEmitted.current = JSON.stringify(doc);
        onChange(doc);
      }
    },
    [materializeTemplate, onChange, deriveTemplate, notifyHost],
  );

  // A read-only editor steps nowhere. Its history still fills — a host's
  // change to `value` lands in it as a step — but undoing one would put the
  // old document back and hand it to onChange, an edit from an editor that
  // was told not to make any.
  const doUndo = useCallback(() => {
    if (readOnly) return false;
    const snapshot = undoHistory();
    if (snapshot) applySnapshot(snapshot);
    return !!snapshot;
  }, [readOnly, undoHistory, applySnapshot]);

  const doRedo = useCallback(() => {
    if (readOnly) return false;
    const snapshot = redoHistory();
    if (snapshot) applySnapshot(snapshot);
    return !!snapshot;
  }, [readOnly, redoHistory, applySnapshot]);

  // What the toolbar's Undo and Redo and the history keys do: the host's
  // history when it keeps one, else this editor's. Neither while read-only.
  const undoStep = useCallback(() => {
    if (readOnly) return;
    if (hostHistory) hostHistory.undo();
    else doUndo();
  }, [readOnly, hostHistory, doUndo]);
  const redoStep = useCallback(() => {
    if (readOnly) return;
    if (hostHistory) hostHistory.redo();
    else doRedo();
  }, [readOnly, hostHistory, doRedo]);
  const undoDisabled = readOnly || (hostHistory ? hostHistory.canUndo === false : !history.canUndo);
  const redoDisabled = readOnly || (hostHistory ? hostHistory.canRedo === false : !history.canRedo);

  // ── Drill navigation (C4 levels) ──────────────────────────────────────────

  /** Set the whole focus stack — the one write path for drill state. */
  const drillTo = useCallback((stack: string[]) => {
    focusStackRef.current = stack;
    setFocusStack(stack);
  }, []);

  /**
   * Step one level into a node. Zoom toward its box first when motion is
   * welcome; the swap itself is timer-driven so correctness never depends on
   * the tween (jsdom, reduced-motion, node off-canvas all skip it).
   *
   * `tip`: a double-click opened a box with nothing in it. Elsewhere that
   * gesture names a thing, so whoever tried it is told once what does here.
   */
  const drillInto = useCallback(
    (id: string, tip = false) => {
      if (activeDiffBase) return; // compare mode owns the canvas
      // A reader can add nothing to an empty level, so there has to be something on it.
      const doc = templateRef.current;
      // What is in a chart is on this canvas, on its values: there is no level in it.
      if (isChartKind(doc.nodes.find((n) => n.id === id)?.kind)) return;
      if (readOnly && !doc.nodes.some((n) => n.parentId === id) && !levelSides(doc, id, levelOptions).size) return;
      const internal = flow.getInternalNode(id);
      const reduced =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const swap = () => {
        // The document may have changed mid-tween (an AI reply landing) —
        // a vanished target must not throw inside a timer callback.
        if (!templateRef.current.nodes.some((n) => n.id === id)) return;
        // A double-click on the drill badge is click, click, dblclick: three
        // drills into the same node, each queued behind its own tween. The
        // first lands; the rest would stack the focus on itself.
        if (focusStackRef.current[focusStackRef.current.length - 1] === id) return;
        drillTo([...focusStackRef.current, id]);
        if (tip && !readOnly && firstTime("rename")) showToast("This is the inside of the box. To rename a box, select it and press F2", undefined, 6000);
        canvasRef.current?.classList.remove("as-canvas--refocus");
        window.setTimeout(
          () => fitPicture(reduced ? 0 : 250),
          60,
        );
      };
      if (internal && !reduced) {
        const abs = internal.internals.positionAbsolute;
        canvasRef.current?.classList.add("as-canvas--refocus");
        void flow.fitBounds(
          {
            x: abs.x,
            y: abs.y,
            width: (internal.measured?.width as number) ?? 170,
            height: (internal.measured?.height as number) ?? 76,
          },
          { duration: 200, padding: FIT_MARGIN_WIDE },
        );
        window.setTimeout(swap, 210);
      } else {
        swap();
      }
    },
    [activeDiffBase, flow, drillTo, readOnly, levelOptions, showToast, fitPicture],
  );

  /** Step one level out. Esc's "clean" press and the breadcrumbs share this. */
  const drillOut = useCallback(() => {
    if (!focusStackRef.current.length) return;
    drillTo(focusStackRef.current.slice(0, -1));
    canvasRef.current?.classList.add("as-canvas--refocus");
    window.setTimeout(() => {
      canvasRef.current?.classList.remove("as-canvas--refocus");
      fitPicture(250);
    }, 60);
  }, [drillTo, fitPicture]);

  // ── The hierarchy view's own steps ────────────────────────────────────────

  /** Open the level inside a cell: the drill the canvas makes, without its zoom. */
  const openHierarchyLevel = useCallback(
    (id: string) => {
      if (!templateRef.current.nodes.some((n) => n.id === id)) return;
      if (focusStackRef.current[focusStackRef.current.length - 1] === id) return;
      drillTo([...focusStackRef.current, id]);
    },
    [drillTo],
  );
  /** Step into what was folded away under a cell. */
  const openHierarchyBelow = useCallback((id: string) => {
    const at = hierarchyBelowRef.current;
    if (at[at.length - 1] !== id) setHierarchyBelow([...at, id]);
  }, []);
  /**
   * Show an element in the hierarchy: the level it is on — the inside of the
   * nearest card round it, groups being frames there — then the fold it was
   * folded into, and everything on the level if this reading left it out;
   * and ring it. What search, the Checks menu and `navigateTo` do while the
   * hierarchy is up.
   */
  const revealInHierarchy = useCallback(
    (id: string) => {
      const doc = templateRef.current;
      const kindOf = new Map(doc.nodes.map((n) => [n.id, n.kind as string]));
      const path = focusPath(doc, id);
      let end = path.length;
      while (end > 0 && hierarchyKinds.containerKinds.includes(kindOf.get(path[end - 1]) ?? "")) end -= 1;
      const stack = path.slice(0, end);
      drillTo(stack);
      const focus = stack[stack.length - 1] ?? null;
      let all = hierarchyAllRef.current;
      let below: string[] = [];
      for (let step = 0; step < 12; step++) {
        const view = hierarchyView(doc, { ...hierarchyKinds, focusId: focus, below, showAll: all });
        const cell = view.cellOf[id];
        if (!cell) {
          if (all) break;
          all = true;
          below = [];
          continue;
        }
        // Folded away under another cell: step into that fold, and look again.
        if (cell === id || !view.cells.find((c) => c.id === cell)?.below) break;
        below = [...view.below, cell];
      }
      if (all !== hierarchyAllRef.current) setHierarchyAll(all);
      setHierarchyBelow(below);
      setHierarchyMark(id);
    },
    [drillTo, hierarchyKinds, setHierarchyBelow, setHierarchyAll],
  );

  /** Back to the diagram, at an element the hierarchy showed. */
  const showInDiagram = useCallback(
    (id: string) => {
      setStudioView("diagram");
      // After the canvas is back and has its nodes — the post-materialize
      // timer `navigateToNode` waits on, and for the same reason.
      window.setTimeout(() => {
        setNodes((current) => current.map((n) => (!!n.selected === (n.id === id) ? n : { ...n, selected: n.id === id })));
        setEdges((current) => current.map((e) => (e.selected ? { ...e, selected: false } : e)));
        const internal = flow.getInternalNode(id);
        if (!internal) return;
        const abs = internal.internals.positionAbsolute;
        void flow.setCenter(
          abs.x + ((internal.measured?.width as number) ?? 170) / 2,
          abs.y + ((internal.measured?.height as number) ?? 76) / 2,
          { zoom: Math.max(flow.getViewport().zoom, 0.9), duration: 300 },
        );
      }, 120);
    },
    [setStudioView, setNodes, setEdges, flow],
  );

  // ── Editing from the hierarchy: use-hierarchy-building.ts ───────────────
  const hierarchyBuild = useHierarchyBuilding({
    readOnly,
    registry,
    templateRef,
    contentTemplate,
    applyTemplate,
    showToast,
    freshNode,
    hierarchyKinds,
    viewRef: hierarchyViewRef,
    focusStackRef,
    belowRef: hierarchyBelowRef,
    showAllRef: hierarchyAllRef,
    modeRef: studioModeRef,
    keep: keepInHierarchy,
    reveal: revealInHierarchy,
    setRenamingId,
    drillTo,
    setBelow: setHierarchyBelow,
    setNodes,
    setEdges,
    setSelection,
    selection: { nodes: selectedNodeIds, edges: selectedEdgeIds },
    insertIntoLine,
    copySelection,
    localClipboard,
    deleteSelection,
    // The keyboard handler's own test, declared further down with it.
    ownsKeyboard: () => ownsKeyboardOf(rootRef.current, studioId),
    pasteOther: (text) => {
      const other = otherFormat(text);
      if (other) void pasteOther(text, other.label);
      return !!other;
    },
    active: hierarchyOn && !readOnly,
  });
  /** Read by the keyboard handler through a ref, so its long dependency list stays as it is. */
  const hierarchyBuildRef = useRef(hierarchyBuild);
  hierarchyBuildRef.current = hierarchyBuild;

  /**
   * Jump to the level that shows a node, then select and centre it — the
   * search's cross-level fallback, a ghost's "go to definition", and the
   * Checks menu's way to an offender that is folded away.
   *
   * `select` names what the level should land with selected in place of the
   * node itself: a lint finding blames a whole set (both ends of an edge,
   * every node on a cycle), and centring on one of them while silently
   * deselecting the rest would under-report the offence.
   */
  const navigateToNode = useCallback(
    (id: string, select?: { nodes?: readonly string[]; edges?: readonly string[] }) => {
      const doc = templateRef.current;
      if (!doc.nodes.some((n) => n.id === id)) return;
      // The hierarchy is the picture on screen: the element is found there.
      // It never draws what the provider selection hides, so that is said.
      if (hierarchyOnRef.current) {
        if (visibleElements(doc).nodes.has(id)) revealInHierarchy(id);
        else showToast(`"${doc.nodes.find((n) => n.id === id)?.label ?? id}" is hidden by the current provider`);
        return;
      }
      // The ranking has no box to land on: the diagram comes back to show it.
      const fromHotspots = hotspotsOnRef.current;
      if (fromHotspots) setStudioView("diagram");
      const selectNodes = new Set(select?.nodes ?? [id]);
      const selectEdges = select?.edges ? new Set(select.edges) : null;
      // A node the provider selection hides has no box to land on however far
      // we drill, so revealing it is what "go there" means — a view toggle
      // (the View menu shows it ticked, and it is how you get back), never a
      // document edit. The toast is the house style for a view the canvas
      // just changed under you: without it, a lint finding or a search hit
      // sprouts ghosts across the diagram and nothing says why.
      //
      // A read-only viewer has no such toggle, so there is nothing to reveal
      // and nothing to undo it with. Say why instead of fitting the view to a
      // box that will not be there — moving the canvas to the wrong place is
      // worse than not moving it, because it reads as the answer.
      if (!visibleElements(doc).nodes.has(id)) {
        const label = doc.nodes.find((n) => n.id === id)?.label ?? id;
        if (readOnly) {
          showToast(`"${label}" is hidden by the current provider`);
          return;
        }
        setShowHidden(true);
        showToast(`Showing nodes hidden by the current provider — "${label}" is one`);
      }
      const path = focusPath(doc, id);
      const level = path.at(-1);
      // Folded with the rest of a crowded side, it is brought out first.
      const there = level === undefined ? undefined : (levelShown(doc, level).nodes.find((n) => n.id === id) as ViewNode | undefined);
      if (there?.folded && there.outside) openLevelSide(there.outside, true, level);
      drillTo(path);
      // Post-materialize timer, the applyTemplate precedent: the rebuild
      // effect must run before the node exists to select.
      window.setTimeout(() => {
        setNodes((current) => current.map((n) => ({ ...n, selected: selectNodes.has(n.id) })));
        if (selectEdges) {
          setEdges((current) => current.map((e) => ({ ...e, selected: selectEdges.has(e.id) })));
        }
        const internal = flow.getInternalNode(id);
        if (internal) {
          const abs = internal.internals.positionAbsolute;
          void flow.setCenter(
            abs.x + ((internal.measured?.width as number) ?? 170) / 2,
            abs.y + ((internal.measured?.height as number) ?? 76) / 2,
            { zoom: Math.max(flow.getViewport().zoom, 0.9), duration: 300 },
          );
        } else {
          fitPicture(250);
        }
        // The canvas is mounted again as well as filled, so it needs a little longer.
      }, fromHotspots ? 160 : 80);
    },
    [drillTo, flow, setNodes, setEdges, readOnly, showToast, revealInHierarchy, setStudioView, levelShown, openLevelSide],
  );

  useEffect(() => {
    navigateToNodeRef.current = navigateToNode;
  }, [navigateToNode]);

  /**
   * The host's way in: drill to a whole level and fit to it. The focus stack
   * is an ancestry chain by construction (every drill pushes a child of the
   * current level), so a host-supplied stack is canonicalised rather than
   * trusted: the deepest id the document knows names the level, and
   * `focusPath` supplies its real ancestors — a stale or mis-ordered stack
   * lands on a level that exists instead of drawing breadcrumbs that lie.
   */
  const drillToLevel = useCallback(
    (stack: readonly string[]) => {
      if (activeDiffBase) return; // compare mode owns the canvas
      const doc = templateRef.current;
      const known = new Set(doc.nodes.map((n) => n.id));
      const top = [...stack].reverse().find((id) => known.has(id));
      const next = top ? [...focusPath(doc, top), top] : [];
      const same =
        next.length === focusStackRef.current.length &&
        next.every((id, i) => id === focusStackRef.current[i]);
      if (same) return;
      drillTo(next);
      canvasRef.current?.classList.add("as-canvas--refocus");
      window.setTimeout(() => {
        canvasRef.current?.classList.remove("as-canvas--refocus");
        fitPicture(250);
      }, 60);
    },
    [activeDiffBase, drillTo, fitPicture],
  );

  const setActivePaths = useCallback((ids: readonly string[]) => {
    setActivePathIds([...new Set(ids)]);
  }, []);

  const setPins = useCallback((refs: readonly Pin[]) => {
    const next: Pin[] = [];
    for (const raw of refs) {
      // A pin names a DOCUMENT node: a ghost on a drilled-in level stands for
      // a table on another level, and pinning it means pinning that table.
      const ref: Pin = { ...raw, nodeId: documentNodeOf(raw.nodeId) };
      if (next.some((p) => sameFieldRef(p, ref))) continue;
      next.push(ref.fieldId ? { nodeId: ref.nodeId, fieldId: ref.fieldId } : { nodeId: ref.nodeId });
    }
    pinsRef.current = next;
    setPinsState(next);
  }, []);
  const togglePin = useCallback(
    (raw: Pin) => {
      // Resolved before the comparison, as `setPins` resolves before storing:
      // a ghost's pin must find the table's pin to take it out.
      const ref: Pin = { ...raw, nodeId: documentNodeOf(raw.nodeId) };
      const current = pinsRef.current;
      setPins(current.some((p) => sameFieldRef(p, ref)) ? current.filter((p) => !sameFieldRef(p, ref)) : [...current, ref]);
    },
    [setPins],
  );
  /** Pin several tables at once — or, when every one is already pinned, unpin them all. */
  const toggleTablePins = useCallback(
    (ids: readonly string[]) => {
      const current = pinsRef.current;
      const isPinned = (id: string) => current.some((p) => !p.fieldId && p.nodeId === id);
      setPins(
        ids.every(isPinned)
          ? current.filter((p) => p.fieldId || !ids.includes(p.nodeId))
          : [...current, ...ids.filter((id) => !isPinned(id)).map((nodeId) => ({ nodeId }))],
      );
    },
    [setPins],
  );
  /** Make these tables THE pins and open the panel on them. */
  const showPathsBetween = useCallback(
    (ids: readonly string[]) => {
      // Pins are view state, outside undo: say what the replace let go of,
      // so the reader knows what to pin again.
      const dropped = pinsRef.current.filter((p) => p.fieldId || !ids.includes(p.nodeId)).length;
      setPins(ids.map((nodeId) => ({ nodeId })));
      setPathPanelOpen(true);
      setPanelOpen(false); // the panels share a slot
      setRefPanel(null);
      if (dropped) showToast(`Paths between ${ids.length} tables · ${dropped} earlier pin${dropped === 1 ? "" : "s"} replaced`);
    },
    [setPins, showToast],
  );
  const setCoverageKeys = useCallback((refs: readonly FieldRef[]) => {
    const next: FieldRef[] = [];
    for (const ref of refs) if (!next.some((k) => sameFieldRef(k, ref))) next.push({ nodeId: ref.nodeId, fieldId: ref.fieldId });
    coverageKeysRef.current = next;
    setCoverageKeysState(next);
    setSmallest(null);
  }, []);
  const toggleCoverageKey = useCallback(
    (ref: FieldRef) => {
      const current = coverageKeysRef.current;
      setCoverageKeys(current.some((k) => sameFieldRef(k, ref)) ? current.filter((k) => !sameFieldRef(k, ref)) : [...current, ref]);
    },
    [setCoverageKeys],
  );
  /** The fewest keys that reach everything any key can, in the current scope. */
  const findSmallestCover = useCallback(() => {
    const result = minimalKeyCover(templateRef.current, { scope: coverageScope });
    coverageKeysRef.current = result.keys;
    setCoverageKeysState(result.keys);
    setSmallest({ optimal: result.optimal, truncated: result.truncated });
  }, [coverageScope]);
  useEffect(() => {
    if (!coverageOpen) setCoverageHover(null);
  }, [coverageOpen]);
  useEffect(() => {
    if (!usageOpen) setUsageHover(null);
  }, [usageOpen]);
  // The key-usage panel shares the left sidebar with the paths, references
  // and Generate panels, and answers the same kind of question as key
  // coverage: whichever opens last wins, and the others close.
  useEffect(() => {
    if (refPanel || pathPanelOpen || panelOpen || coverageOpen) setUsageOpen(false);
  }, [refPanel, pathPanelOpen, panelOpen, coverageOpen]);
  const closeAnalysis = analysis.close;
  const openUsagePanel = useCallback((open: boolean) => {
    setUsageOpen(open);
    if (!open) return;
    setRefPanel(null);
    setPathPanelOpen(false);
    setPanelOpen(false);
    setCoverageOpen(false);
    closeAnalysis();
  }, [closeAnalysis]);
  // The analysis panels take the same sidebar: one of them opening closes
  // the others, and any of the others opening closes it.
  const openAnalysisState = analysis.open;
  const openAnalysis = useCallback(
    (next: AnalysisState) => {
      openAnalysisState(next);
      setRefPanel(null);
      setPathPanelOpen(false);
      setPanelOpen(false);
      setUsageOpen(false);
    },
    [openAnalysisState],
  );
  useEffect(() => {
    if (refPanel || pathPanelOpen || panelOpen || usageOpen) closeAnalysis();
  }, [refPanel, pathPanelOpen, panelOpen, usageOpen, closeAnalysis]);
  // Schema changes are against the compare baseline: leaving Compare closes them.
  const analysisKind = analysis.state?.kind;
  useEffect(() => {
    if (analysisKind === "changes" && !(diffBase ?? compareTemplate)) closeAnalysis();
  }, [analysisKind, diffBase, compareTemplate, closeAnalysis]);

  // ── Column lineage ──
  /** Every column a lineage link names — what the field menu offers "Trace lineage" on. */
  const lineageKeys = useMemo(() => {
    const out = new Set<string>();
    for (const l of template.lineage ?? []) out.add(fieldKey(l.from)).add(fieldKey(l.to));
    return out;
  }, [template.lineage]);
  /** Rows marked on the cards: the reader's own marks, and a lineage trace's columns. */
  const shownHighlights = useMemo(
    () => (analysis.rowMarks ? new Set([...highlightFields, ...analysis.rowMarks]) : highlightFields),
    [highlightFields, analysis.rowMarks],
  );
  const lineageInputRef = useRef<HTMLInputElement>(null);
  const importLineage = useCallback(
    async (file: File) => {
      const doc = templateRef.current;
      const result = importOpenLineage(doc, await file.text());
      if (!result.lineage.length) {
        showToast(result.events ? "No column lineage in those events matched this model's tables" : "No OpenLineage events in that file");
        return;
      }
      applyTemplate({ ...doc, lineage: mergeLineage(doc.lineage, result.lineage) }, { fit: false });
      showToast(
        `Imported ${result.lineage.length} lineage link${result.lineage.length === 1 ? "" : "s"}` +
          (result.unmatched.length ? ` · ${result.unmatched.length} dataset${result.unmatched.length === 1 ? "" : "s"} matched no table` : ""),
      );
    },
    [applyTemplate, showToast],
  );

  // ── Saved analyses ──
  // A question kept with the model: saving one is a document edit (undoable,
  // reported through onChange); opening one only sets the view state its
  // panel reads, and opens that panel.
  const savedAnalyses = template.analyses ?? EMPTY_ANALYSES;
  const [analysisDialog, setAnalysisDialog] = useState<
    | { mode: "save"; body: SavedAnalysisBody; headline: string; value?: number; title: string }
    | { mode: "rename"; id: string; title: string; note: string }
    | null
  >(null);
  /** What the open panel of a kind would save, or null when it is not open (or asks about nothing). */
  const analysisBodyOf = useCallback(
    (kind: SavedAnalysisKind): SavedAnalysisBody | null => {
      const s = analysis.state;
      switch (kind) {
        case "impact":
          return s?.kind === "impact"
            ? { kind, subject: s.subject, direction: s.direction, via: s.via, ...(s.maxDepth !== null ? { maxDepth: s.maxDepth } : {}) }
            : null;
        case "neighbourhood":
          return s?.kind === "neighbourhood" ? { kind, from: s.from, depth: s.depth, direction: s.direction, keysOnly: s.keysOnly } : null;
        case "usage":
          return usageOpen && usageKeys.length ? { kind, names: usageKeys, match: usageMatch, includeTargets: usageTargets } : null;
        case "coverage":
          return coverageOpen && coverageKeys.length ? { kind, keys: coverageKeys, scope: coverageScope } : null;
        case "paths":
          return pathPanelOpen && pins.length >= 2 ? { kind, pins, undirected: routeUndirected, mode: routeMode } : null;
      }
    },
    [analysis.state, usageOpen, usageKeys, usageMatch, usageTargets, coverageOpen, coverageKeys, coverageScope, pathPanelOpen, pins, routeUndirected, routeMode],
  );
  /** The open analysis the Analyses menu would save — the sidebar's first, then coverage, then routes. */
  const currentAnalysisKind = useMemo(
    () => (["impact", "neighbourhood", "usage", "coverage", "paths"] as const).find((k) => analysisBodyOf(k) !== null) ?? null,
    [analysisBodyOf],
  );
  const analysisTitleFor = useCallback(
    (body: SavedAnalysisBody): string => {
      const label = analysisNodeLabel;
      const subject =
        body.kind === "usage"
          ? body.names.join(", ")
          : body.kind === "coverage"
            ? body.keys.map((k) => k.fieldId).join(", ")
            : body.kind === "impact"
              ? label(body.subject.nodeId) + (body.subject.fieldId ? `.${body.subject.fieldId}` : "")
              : body.kind === "neighbourhood"
                ? body.from.map(label).join(", ")
                : body.pins.map((p) => label(p.nodeId)).join(" ↔ ");
      return `${ANALYSIS_KIND_LABEL[body.kind]}: ${subject}`.slice(0, 200);
    },
    [analysisNodeLabel],
  );
  const saveAnalysis = useCallback(
    (kind: SavedAnalysisKind) => {
      if (readOnly) return;
      const body = analysisBodyOf(kind);
      if (!body) return;
      const reading = readAnalysis(templateRef.current, body, analysisNodeLabel);
      setOpenMenu(null);
      setAnalysisDialog({ mode: "save", body, headline: reading.headline, ...(reading.value !== undefined ? { value: reading.value } : {}), title: analysisTitleFor(body) });
    },
    [readOnly, analysisBodyOf, analysisNodeLabel, analysisTitleFor],
  );
  saveAnalysisRef.current = saveAnalysis;
  const submitAnalysisDialog = useCallback(
    (title: string, note: string) => {
      const dialog = analysisDialog;
      if (!dialog) return;
      const doc = templateRef.current;
      const list = doc.analyses ?? [];
      if (dialog.mode === "save") {
        const entry = {
          id: analysisId(title, list),
          title,
          ...(note ? { note } : {}),
          created: new Date().toISOString().slice(0, 10),
          snapshot: { headline: dialog.headline, ...(dialog.value !== undefined ? { value: dialog.value } : {}) },
          ...dialog.body,
        } as SavedAnalysis;
        applyTemplate({ ...doc, analyses: [...list, entry] }, { fit: false });
        showToast(`Saved “${title}”`);
      } else {
        applyTemplate(
          { ...doc, analyses: list.map((a) => (a.id === dialog.id ? ({ ...a, title, ...(note ? { note } : { note: undefined }) } as SavedAnalysis) : a)) },
          { fit: false },
        );
      }
      setAnalysisDialog(null);
    },
    [analysisDialog, applyTemplate, showToast],
  );
  const deleteSavedAnalysis = useCallback(
    (a: SavedAnalysis) => {
      const doc = templateRef.current;
      applyTemplate({ ...doc, analyses: (doc.analyses ?? []).filter((x) => x.id !== a.id) }, { fit: false });
      setOpenMenu(null);
      showToast(`Deleted “${a.title}” — undo brings it back`);
    },
    [applyTemplate, showToast],
  );
  /** Open a saved analysis: set the view state its panel reads, and open the panel. */
  const openSavedAnalysis = useCallback(
    (a: SavedAnalysis) => {
      setOpenMenu(null);
      switch (a.kind) {
        case "paths":
          setPins(a.pins);
          setRouteUndirected(a.undirected);
          setRouteMode(a.mode);
          setPathPanelOpen(true);
          setPanelOpen(false);
          setRefPanel(null);
          setCoverageOpen(false);
          break;
        case "usage":
          setUsageKeys(a.names);
          setUsageMatch(a.match);
          setUsageTargets(a.includeTargets);
          openUsagePanel(true);
          break;
        case "coverage":
          setCoverageKeys(a.keys);
          setCoverageScope(a.scope);
          setCoverageOpen(true);
          break;
        case "impact":
          openAnalysis({ kind: "impact", subject: a.subject, direction: a.direction, via: a.via, maxDepth: a.maxDepth ?? null });
          break;
        case "neighbourhood":
          openAnalysis({ kind: "neighbourhood", from: a.from, depth: a.depth, direction: a.direction, keysOnly: a.keysOnly });
          break;
      }
    },
    [setPins, setUsageKeys, openUsagePanel, setCoverageKeys, openAnalysis],
  );
  /** What each saved analysis says now — computed only while the menu is open. */
  const analysisReadings = useMemo(() => {
    const out = new Map<string, { headline: string; drift: string | null }>();
    if (openMenu !== "analyses") return out;
    for (const a of savedAnalyses) {
      const now = readAnalysis(template, a, analysisNodeLabel);
      out.set(a.id, { headline: now.headline, drift: analysisDrift(a.kind, a.snapshot, now) });
    }
    return out;
  }, [openMenu, savedAnalyses, template, analysisNodeLabel]);

  /** Go to a field: its node's level, selected and centred, with the row marked. */
  const navigateToField = useCallback(
    (ref: FieldRef) => {
      navigateToNode(ref.nodeId);
      setHighlightFields(new Set([fieldKey(ref)]));
    },
    [navigateToNode],
  );
  /**
   * A pin chip, wherever one is drawn — the strip above the canvas, the
   * references panel's subject, the paths panel's pins. One callback so a
   * chip means the same thing in all three: a field pin lands on its row,
   * a table pin on the table.
   */
  navigateToFieldRef.current = navigateToField;
  const jumpToPin = useCallback(
    (pin: Pin) =>
      pin.fieldId
        ? navigateToField({ nodeId: pin.nodeId, fieldId: pin.fieldId })
        : navigateToNode(pin.nodeId),
    [navigateToField, navigateToNode],
  );
  /**
   * Go to what a CANVAS id stands for — the inspector names an edge's two
   * ends, and on a drilled level an end can be a ghost or the boundary
   * frame, which stand in for a document node rather than being one.
   */
  const navigateToCanvasNode = useCallback(
    (id: string) => {
      const docId = documentNodeId(id);
      if (docId) navigateToNode(docId);
    },
    [navigateToNode],
  );
  /**
   * Follow a reference: go to the table it points at with BOTH rows marked —
   * the referencing field left behind and the key it lands on. A foreign key
   * is a pair, and a reader who followed one wants to see the join, not just
   * arrive at a table.
   */
  const followReference = useCallback(
    (from: FieldRef, target: FieldTarget) => {
      if (!target.nodeId) return;
      navigateToNode(target.nodeId);
      const key = referencedKey(templateRef.current, target);
      setHighlightFields(new Set([fieldKey(from), ...(key ? [fieldKey(key)] : [])]));
    },
    [navigateToNode],
  );
  const closeRefPanel = useCallback(() => {
    setRefPanel(null);
    setHighlightFields(NO_FIELDS);
  }, []);
  /** A key from the references panel: go to the key it lands on, both rows marked. */
  const followLink = useCallback(
    (link: KeyLink) => {
      navigateToNode(link.to.nodeId);
      setHighlightFields(new Set([fieldKey(link.from), ...(link.to.fieldId ? [fieldKey(link.to)] : [])]));
    },
    [navigateToNode],
  );
  /**
   * The marks *Show references* leaves: the key itself, its table, and every
   * row pointing at it with the table that holds it. Shared with the panel's
   * subject chip — the way back has to restore the same answer the way in
   * drew, and two copies of this would drift.
   */
  const referenceMarks = useCallback((ref: Pin) => {
    const refs = referencesTo(templateRef.current, ref);
    const marks = new Set<string>([fieldKey(ref), fieldKey({ nodeId: ref.nodeId })]);
    for (const r of refs) {
      marks.add(fieldKey({ nodeId: r.nodeId }));
      if (r.fieldId) marks.add(fieldKey(r));
    }
    return { marks, refs };
  }, []);

  /**
   * The other direction: light everything that points AT a key — its own
   * row, every foreign-key row landing on it, and the tables those rows sit
   * in, so a reference from across the canvas still shows. A table (no
   * field) lights every reference into it. The marks are the transient kind
   * a followed reference leaves, and clear the same way.
   */
  const showReferences = useCallback(
    (ref: Pin) => {
      const { marks, refs } = referenceMarks(ref);
      setHighlightFields(marks);
      setRefPanel({ ...ref });
      setPathPanelOpen(false);
      setPanelOpen(false); // the panels share a slot
      const tables = new Set(refs.map((r) => r.nodeId)).size;
      showToast(
        refs.length
          ? `${refs.length} reference${refs.length === 1 ? "" : "s"} from ${tables} table${tables === 1 ? "" : "s"} marked`
          : "Nothing points at it",
      );
    },
    [referenceMarks, showToast],
  );

  /**
   * The references panel's subject chip. Goes to what the panel is about and
   * puts its OWN marks back — following a row leaves the canvas marked with
   * that join instead, and a plain field jump would mark the single row,
   * quietly discarding the "everything points here" answer on the way back
   * to the thing it is an answer about. No toast: this is a return, not a
   * new query, and the panel's lists already say the count.
   */
  const jumpToRefSubject = useCallback(
    (pin: Pin) => {
      navigateToNode(pin.nodeId);
      setHighlightFields(referenceMarks(pin).marks);
    },
    [navigateToNode, referenceMarks],
  );
  const pinnedFields = useMemo(() => new Set(pins.map(fieldKey)), [pins]);
  /** "Account · AccountId" — what a chip and a menu caption call a field; a table pin is the label alone. */
  const fieldLabel = useCallback((ref: Pin) => {
    const label = templateRef.current.nodes.find((n) => n.id === ref.nodeId)?.label ?? ref.nodeId;
    return ref.fieldId ? `${label} · ${ref.fieldId}` : label;
  }, []);
  // The row marks are transient: they go when the reader selects something
  // else (a click elsewhere, not the jump's own selection — a drill clears
  // the selection on the way, which must not take the marks with it; and
  // either table of a followed reference keeps the pair) or starts a new
  // search.
  const highlightFieldsRef = useRef<ReadonlySet<string>>(NO_FIELDS);
  highlightFieldsRef.current = highlightFields;
  useEffect(() => {
    const marks = highlightFieldsRef.current;
    if (!marks.size || !selectedNodeIds.length) return;
    const marked = new Set([...marks].map((mark) => mark.slice(0, mark.indexOf("\u0000"))));
    if (!selectedNodeIds.some((id) => marked.has(id))) setHighlightFields(NO_FIELDS);
  }, [selectedNodeIds]);
  useEffect(() => {
    setHighlightFields(NO_FIELDS);
  }, [searchQuery]);
  const togglePathPanel = useCallback(() => {
    setPathPanelOpen((open) => !open);
    setPanelOpen(false); // the panels share a slot
    setRefPanel(null);
  }, []);
  /**
   * Everything lighting or dimming the canvas right now, in the order the
   * canvas resolves them (the dim chain first, then what only lights) — what
   * the Highlighting strip lists, each with its own way off. Only what stays
   * on: a hover's preview comes and goes with the pointer. Compare draws
   * another canvas, which none of these reach.
   */
  const analysisState = analysis.state;
  const highlightItems = useMemo<HighlightItem[]>(() => {
    if (activeDiffBase) return [];
    const nodeName = (id: string) => template.nodes.find((n) => n.id === id)?.label ?? id;
    const items: HighlightItem[] = [];
    if (coverageOpen && coverageKeys.length) {
      items.push({
        id: "coverage",
        label: `Key coverage · ${coverageKeys.length} key${coverageKeys.length === 1 ? "" : "s"}`,
        hint: "The tables the chosen keys reach stay bright. Closing the Key coverage panel ends it",
        onClear: () => setCoverageOpen(false),
      });
    }
    if (usageOpen && usageKeys.length) {
      items.push({
        id: "usage",
        label: `Key usage · ${nameList(usageKeys)}`,
        hint: "The tables carrying the picked field names stay bright. Closing the Key usage panel ends it",
        onClear: () => setUsageOpen(false),
      });
    }
    if (analysisState?.kind === "neighbourhood") {
      items.push({
        id: "analysis",
        label: `Neighbourhood of ${nameList(analysisState.from.map(nodeName))}`,
        hint: `Everything within ${analysisState.depth} step${analysisState.depth === 1 ? "" : "s"} stays bright. Closing the Neighbourhood panel ends it`,
        onClear: closeAnalysis,
      });
    } else if (analysisState?.kind === "impact") {
      items.push({
        id: "analysis",
        label: `${analysisState.direction === "dependents" ? "Impact of" : "Dependencies of"} ${fieldLabel(analysisState.subject)}`,
        hint: "What it reaches stays bright. Closing the Impact panel ends it",
        onClear: closeAnalysis,
      });
    } else if (analysisState?.kind === "lineage") {
      items.push({
        id: "analysis",
        label: `Lineage of ${fieldLabel(analysisState.subject)}`,
        hint: "The tables the trace touches stay bright. Closing the Lineage panel ends it",
        onClear: closeAnalysis,
      });
    } else if (analysisState?.kind === "structure" && analysisState.domain) {
      items.push({
        id: "analysis",
        label: "Model structure · one domain",
        hint: "The picked domain's tables stay bright. Closing the Model structure panel ends it",
        onClear: closeAnalysis,
      });
    }
    if (refPanel) {
      items.push({
        id: "references",
        label: `References to ${fieldLabel(refPanel)}`,
        hint: "It, and every row and table pointing at it, are marked. Closing the References panel ends it",
        onClear: closeRefPanel,
      });
    } else if (highlightFields.size) {
      // A followed reference, a search hit, a finding's columns: rows (or
      // tables) marked with no panel to say so.
      const marks = [...highlightFields].map((mark) => {
        const cut = mark.indexOf("\u0000");
        const fieldId = mark.slice(cut + 1);
        return fieldLabel(fieldId ? { nodeId: mark.slice(0, cut), fieldId } : { nodeId: mark.slice(0, cut) });
      });
      items.push({
        id: "marks",
        label: marks.length <= 2 ? `Marked: ${nameList(marks)}` : `${marks.length} rows marked`,
        hint: marks.join("\n"),
        onClear: () => setHighlightFields(NO_FIELDS),
      });
    }
    if (pathPanelOpen && routeView) {
      const tables = pins.every((p) => !p.fieldId);
      items.push({
        id: "routes",
        label:
          pins.length === 2
            ? `Paths between ${nameList(pins.map(fieldLabel))}`
            : `${routeMode === "reachable" ? "Reachable from" : "Paths between"} ${pins.length} pinned ${tables ? "tables" : "fields"}`,
        hint: "The routes between the pins are lit and everything off them steps back. The pins stay; Show paths brings this back",
        onClear: () => setPathPanelOpen(false),
      });
    }
    // Each lit path wears its colour; past a few, one chip says how many.
    if (activePaths.length > 3) {
      items.push({
        id: "paths",
        label: `${activePaths.length} paths lit`,
        hint: activePaths.map((p) => p.title).join("\n"),
        onClear: () => setActivePathIds([]),
      });
    } else {
      for (const path of activePaths) {
        items.push({
          id: `path:${path.id}`,
          label: `Path: ${path.title}`,
          hint: "A named flow, lit from the Paths menu",
          color: `var(--as-edge-${path.color})`,
          onClear: () => setActivePathIds((current) => current.filter((id) => id !== path.id)),
        });
      }
    }
    if (criticalWalk) {
      items.push({
        id: "critical",
        label: "Critical path",
        hint: "The chain of prerequisites with the most work left (View → Show critical path)",
        color: "var(--as-edge-amber)",
        onClear: () => setShowCritical(false),
      });
    }
    if (ruleFocus && !comparing) {
      const row = ruleLegend.find((r) => r.id === ruleFocus);
      items.push({
        id: "style",
        label: /^shade:/.test(ruleFocus) ? `${shaded.label}: ${row?.label.replace(`${shaded.label} `, "") ?? ""}` : /^(threats|lineage):/.test(ruleFocus) ? (row?.label ?? "Threats") : `Style: ${row?.label ?? ruleFocus}`,
        hint: "What this marks stays as it is; everything else steps back",
        ...(row?.swatch.ring ?? row?.swatch.border ?? row?.swatch.fill
          ? { color: row?.swatch.ring ?? row?.swatch.border ?? row?.swatch.fill }
          : {}),
        onClear: () => setRuleFocus(null),
      });
    }
    if (assigneeFilter && !comparing) {
      items.push({
        id: "person",
        label: `Focus: ${assigneeFilter}`,
        hint: "Their tasks stay as they are; everything else steps back",
        color: assigneeColorOf(assigneeFilter),
        onClear: () => setAssigneeFilter(null),
      });
    }
    if (taskFilter && taskGraph) {
      items.push({
        id: "tasks",
        label: `Tasks: ${TASK_FILTERS.find(([kind]) => kind === taskFilter)?.[1] ?? taskFilter}`,
        hint: "Every other task steps back (View → Tasks)",
        onClear: () => setTaskFilter(null),
      });
    }
    if (tagFilter.length) {
      items.push({
        id: "tags",
        label: `${tagFilter.length === 1 ? "Tag" : "Tags"}: ${nameList(tagFilter)}`,
        hint: "Nodes without the tag step back (View → tag filter)",
        onClear: () => setTagFilter([]),
      });
    }
    return items;
    // `template` is read through the ref and `fieldLabel`, and listed so a
    // rename relabels a chip. The list is a dozen entries; a drag rebuilding
    // it costs nothing next to the canvas it is dragging.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeDiffBase, coverageOpen, coverageKeys, usageOpen, usageKeys, analysisState, closeAnalysis, refPanel, closeRefPanel,
    highlightFields, pathPanelOpen, routeView, pins, routeMode, activePaths, criticalWalk, assigneeFilter, comparing,
    assigneeColorOf, taskFilter, taskGraph, tagFilter, fieldLabel, template, ruleFocus, ruleLegend,
  ]);
  /** Back to the plain diagram — the strip's Clear, `Esc`'s last word on the view, and the ref's `clearHighlights`. */
  const clearHighlights = useCallback(() => {
    if (!highlightItemsRef.current.length) return false;
    for (const item of highlightItemsRef.current) item.onClear();
    return true;
  }, []);
  const highlightItemsRef = useRef<HighlightItem[]>(highlightItems);
  highlightItemsRef.current = highlightItems;
  const clearHighlightsRef = useRef(clearHighlights);
  clearHighlightsRef.current = clearHighlights;
  // Fewer than two pins, nothing to search: the panel closes; a changed set
  // of pins forgets which route was kept.
  useEffect(() => {
    if (pins.length < 2) setPathPanelOpen(false);
    setStickyRoute(null);
    setHoverRoute(null);
    setHoverKey(null);
    setStickyKey(null);
  }, [pins]);
  /** Keep every route through a key lit — or let it go, clicked again. */
  const pickKey = useCallback((key: string) => {
    setStickyKey((current) => (current === key ? null : key));
    setStickyRoute(null);
  }, []);
  /**
   * Keep a route lit alone and frame it. The frame goes around whatever
   * STANDS for each hop on the level being shown — the table itself, the
   * chip of the group it is folded into, a ghost — so a route through a
   * collapsed group frames as A → [G] → B here, lit chip and all, rather than
   * jumping inside. The view moves only when some hop has nothing standing
   * for it on this level: to the deepest level every hop is under, framed
   * there once it has drawn.
   */
  const pickRoute = useCallback(
    (index: number) => {
      setStickyRoute((current) => (current === index ? null : index));
      setStickyKey(null);
      const route = routeView?.routes[index];
      if (!route) return;
      const doc = templateRef.current;
      const standIns = () => {
        const reps = representatives(doc, flow.getNodes().map((n) => n.id));
        return route.walk.nodes.map((id) => reps.get(id));
      };
      const frame = () => {
        const boxes = [...new Set(standIns())].flatMap((id) => (id === undefined ? [] : (flow.getInternalNode(id) ?? [])));
        if (!boxes.length) {
          fitPicture(250);
          return;
        }
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const b of boxes) {
          const abs = b.internals.positionAbsolute;
          const w = (b.measured?.width as number) ?? 170;
          const h = (b.measured?.height as number) ?? 76;
          minX = Math.min(minX, abs.x);
          minY = Math.min(minY, abs.y);
          maxX = Math.max(maxX, abs.x + w);
          maxY = Math.max(maxY, abs.y + h);
        }
        void flow.fitBounds({ x: minX, y: minY, width: maxX - minX, height: maxY - minY }, { padding: FIT_MARGIN_WIDE, duration: 300 });
      };
      if (standIns().every((id) => id !== undefined)) {
        frame();
        return;
      }
      // The deepest level every hop is under: the longest common prefix of
      // the hops' ancestries. There, every hop is a child of the level or
      // folded into one — a stand-in either way.
      const chains = route.walk.nodes.map((id) => focusPath(doc, id));
      const common: string[] = [];
      for (let depth = 0; ; depth++) {
        const step = chains[0]?.[depth];
        if (step === undefined || !chains.every((chain) => chain[depth] === step)) break;
        common.push(step);
      }
      drillTo(common);
      // Post-materialize timer, the navigateToNode precedent: the rebuild
      // effect must run before the level's boxes exist to frame.
      window.setTimeout(frame, 80);
    },
    [routeView, flow, drillTo],
  );

  // The FACT refs the imperative reads answer from — a handle method runs
  // outside render, where the state variable may already be a step behind.
  const activePathIdsRef = useRef<string[]>(activePathIds);
  activePathIdsRef.current = activePathIds;

  /** The handle's `update`: a host's edit, landed the way an AI reply or an import does. */
  /** The handle's `update`, and whether the edit landed — a host's `onBeforeChange` may have refused it. */
  const applyEdit = useCallback(
    (
      edit: DiagramTemplate | ((current: DiagramTemplate) => DiagramTemplate),
      options: StudioUpdateOptions = {},
    ): { applied: boolean; report: ValidationReport } => {
      const next = typeof edit === "function" ? edit(templateRef.current) : edit;
      const report = validateTemplateReport(next, documentOptions(registry));
      const applied = applyTemplate(layoutIfUnpositioned(report.template, modeLayoutOptions(studioModeRef.current)), {
        fit: options.fit ?? false,
      });
      return { applied, report: { template: templateRef.current, issues: report.issues } };
    },
    [registry, applyTemplate],
  );
  const updateDocument = useCallback(
    (edit: DiagramTemplate | ((current: DiagramTemplate) => DiagramTemplate), options?: StudioUpdateOptions) =>
      applyEdit(edit, options).report,
    [applyEdit],
  );

  /** The handle's `select`: document ids to the canvas elements drawing them. */
  const selectElements = useCallback(
    (selection: Partial<StudioSelection>) => {
      const nodeIds = new Set([...(selection.nodes ?? []), ...(selection.zones ?? []).map(toZoneNodeId)]);
      const edgeIds = new Set(selection.edges ?? []);
      const edgeWanted = (id: string) =>
        edgeIds.has(id) || (isCollapsedEdgeId(id) && edgeIds.has(id.slice(COLLAPSED_EDGE_PREFIX.length)));
      setNodes((current) =>
        current.map((n) => (!!n.selected === nodeIds.has(n.id) ? n : { ...n, selected: nodeIds.has(n.id) })),
      );
      setEdges((current) =>
        current.map((e) => (!!e.selected === edgeWanted(e.id) ? e : { ...e, selected: edgeWanted(e.id) })),
      );
      // Mirrored now, so `getSelection` straight after agrees — the canvas
      // reports its own selection a tick later.
      setSelection(
        flow.getNodes().filter((n) => nodeIds.has(n.id)).map((n) => n.id),
        flow.getEdges().filter((e) => edgeWanted(e.id)).map((e) => e.id),
      );
    },
    [setNodes, setEdges, setSelection, flow],
  );

  // The three toolbar actions the handle offers are defined further down;
  // these carry the latest of each up to it.
  const exportAsRef = useRef<StudioHandle["exportAs"]>(async () => undefined);
  const importFileRef = useRef<StudioHandle["importFile"]>(() => {});
  const saveRef = useRef<StudioHandle["save"]>(async () => false);

  useImperativeHandle(
    handleRef,
    () => ({
      exportAs: (format, options) => exportAsRef.current(format, options),
      importFile: (file) => importFileRef.current(file),
      save: () => saveRef.current(),
      getTemplate: () => templateRef.current,
      update: updateDocument,
      getTaskState: (nodeId: string) => taskState(templateRef.current, nodeId),
      setTaskState: (nodeId: string, state: string) => {
        const current = templateRef.current;
        let next: DiagramTemplate;
        try {
          next = setTaskState(current, nodeId, state);
        } catch {
          return false; // no such task, or not a state of its own
        }
        return next === current || applyEdit(next).applied;
      },
      undo: doUndo,
      redo: doRedo,
      canUndo: hasUndo,
      canRedo: hasRedo,
      getSelection: () => documentSelection(selectionRef.current.nodes, selectionRef.current.edges),
      select: selectElements,
      fitView: (nodeIds?: readonly string[]) => {
        // React Flow frames what it can of a list and leaves the view alone
        // for none of it. Narrowed here first, so that rule is ours: boxes
        // that are drawn, shown and measured.
        const drawn = nodeIds?.length
          ? nodeIds.filter((id) => {
              const node = flow.getInternalNode(id);
              return !!node && !node.hidden && !!node.measured.width && !!node.measured.height;
            })
          : null;
        if (drawn && !drawn.length) return;
        void flow.fitView({
          padding: FIT_MARGIN,
          duration: 250,
          ...(drawn ? { nodes: drawn.map((id) => ({ id })) } : {}),
        });
      },
      getViewport: () => flow.getViewport(),
      setViewport: (viewport: StudioViewport, options?: { duration?: number }) => {
        void flow.setViewport(viewport, options?.duration ? { duration: options.duration } : undefined);
      },
      getFocus: () => focusStackRef.current,
      drillTo: drillToLevel,
      navigateTo: navigateToNode,
      getView: () => studioViewRef.current,
      setView: (next: StudioView) => setStudioView(studioViewOf(next) ?? "diagram"),
      getHierarchyShowAll: () => hierarchyAllRef.current,
      setHierarchyShowAll: (next: boolean) => setHierarchyAll(next === true),
      getLegendShown: () => legendShownRef.current,
      setLegendShown: (shown: boolean) => setLegendShown(shown !== false),
      getLegendFolded: () => [...legendFoldedRef.current],
      setLegendFolded: (sections: readonly LegendSection[]) => setLegendFolded(legendSections(sections)),
      getActivePaths: () => activePathIdsRef.current,
      setActivePaths,
      getPins: () => pinsRef.current,
      setPins,
      navigateToField,
      openFieldGrid: (nodeId: string, fieldId?: string) => setFieldGrid({ nodeId, ...(fieldId ? { fieldId } : {}) }),
      getCoverageKeys: () => coverageKeysRef.current,
      setCoverageKeys,
      openCoverage: (open = true) => setCoverageOpen(open),
      clearHighlights: () => clearHighlightsRef.current(),
      getUsageKeys: () => usageKeysRef.current,
      setUsageKeys,
      openKeyUsage: (open = true) => openUsagePanel(open),
      getAnalyses: () => (templateRef.current.analyses ?? []).map((a) => ({ ...a })),
      openAnalysis: (id: string) => {
        const a = templateRef.current.analyses?.find((x) => x.id === id);
        if (!a) return false;
        openSavedAnalysis(a);
        return true;
      },
    }),
    [
      updateDocument,
      doUndo,
      doRedo,
      hasUndo,
      hasRedo,
      selectElements,
      flow,
      drillToLevel,
      navigateToNode,
      setStudioView,
      setHierarchyAll,
      setLegendShown,
      setLegendFolded,
      setActivePaths,
      setPins,
      navigateToField,
      setCoverageKeys,
      setUsageKeys,
      openUsagePanel,
      openSavedAnalysis,
    ],
  );

  // Mirrors for a host rendering its own breadcrumbs or path list. Keyed by
  // content like the selection report, so a host passing a fresh callback
  // each render isn't told about a change that didn't happen.
  const lastFocusReported = useRef<string | null>(null);
  useEffect(() => {
    if (!onFocusChange) return;
    const key = focusStack.join("\u0000");
    if (key === lastFocusReported.current) return;
    lastFocusReported.current = key;
    onFocusChange(focusStack);
  }, [focusStack, onFocusChange]);
  const lastPathsReported = useRef<string | null>(null);
  useEffect(() => {
    if (!onActivePathsChange) return;
    const key = activePathIds.join("\u0000");
    if (key === lastPathsReported.current) return;
    lastPathsReported.current = key;
    onActivePathsChange(activePathIds);
  }, [activePathIds, onActivePathsChange]);
  const lastPinsReported = useRef<string | null>(null);
  useEffect(() => {
    if (!onPinsChange) return;
    const key = pins.map(fieldKey).join("\u0001");
    if (key === lastPinsReported.current) return;
    lastPinsReported.current = key;
    onPinsChange(pins.map((p) => ({ ...p })));
  }, [pins, onPinsChange]);
  const lastCoverageReported = useRef<string | null>(null);
  useEffect(() => {
    if (!onCoverageChange) return;
    const key = coverageKeys.map(fieldKey).join("\u0001");
    if (key === lastCoverageReported.current) return;
    lastCoverageReported.current = key;
    onCoverageChange(coverageKeys.map((k) => ({ ...k })));
  }, [coverageKeys, onCoverageChange]);
  const lastUsageReported = useRef<string | null>(null);
  useEffect(() => {
    if (!onKeyUsageChange) return;
    const key = usageKeys.join("\u0001");
    if (key === lastUsageReported.current) return;
    lastUsageReported.current = key;
    onKeyUsageChange([...usageKeys]);
  }, [usageKeys, onKeyUsageChange]);

  // Compare mode owns the whole canvas — entering it exits any drill.
  useEffect(() => {
    if (activeDiffBase && focusStackRef.current.length) drillTo([]);
  }, [activeDiffBase, drillTo]);

  // (The keyboard handler lives further down — it binds every command in this
  //  component, so it has to be declared after all of them.)

  /**
   * Where `error` has a home. Anything else has to say so for itself. A host
   * that switched the AI off (`controls.ai`) never sees its panel: a failed
   * save or export says so in the error bar instead.
   */
  const aiPanelVisible = panelOpen && !!generate && !readOnly && ui.ai;
  const pickedModel = pickedAiModel(aiModels, aiModel);
  const pickedModelId = pickedModel?.id;
  // A picker names the model itself; with none to show, the footnote does.
  const answeredBy = aiModels && aiModels.length > 1 ? undefined : (pickedModel?.label ?? aiLabel);

  /**
   * A finger or a stylus rather than a mouse.
   *
   * Read once — a device does not change category mid-session, and re-reading
   * it per render would rebuild the canvas's gesture config for nothing.
   */
  const coarsePointer = useMemo(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(pointer: coarse)").matches,
    [],
  );

  /** ⌘ or Ctrl, for the hints and tooltips that name a chord. */
  const modKey = isMac() ? "⌘" : "Ctrl+";
  const modKeyRef = useRef(modKey);
  modKeyRef.current = modKey;

  const handleVersionTagEditStarted = useCallback(() => setEditVersionTag(false), []);

  /**
   * Open the right-click menu on whatever is under the pointer.
   *
   * Right-clicking something that is not in the selection selects it first —
   * acting on a hidden selection while the user is pointing at something else
   * is how a context menu deletes the wrong thing.
   */
  const openContextMenu = useCallback(
    (event: React.MouseEvent, nodeId?: string, edgeId?: string) => {
      // Without the editor's menu the right-click is left to the browser.
      if (readOnly || activeDiffBase || !ui.contextMenu) return;
      event.preventDefault();
      setOpenMenu(null);
      if (nodeId && !selectionRef.current.nodes.includes(nodeId)) {
        setNodes((current) => current.map((n) => ({ ...n, selected: n.id === nodeId })));
        setEdges((current) => current.map((e) => ({ ...e, selected: false })));
      } else if (edgeId && !selectionRef.current.edges.includes(edgeId)) {
        setEdges((current) => current.map((e) => ({ ...e, selected: e.id === edgeId })));
        setNodes((current) => current.map((n) => ({ ...n, selected: false })));
      }
      const kind = edgeId ? "edge" : nodeId ? (isZoneNodeId(nodeId) ? "zone" : "node") : "pane";
      setContextMenu({
        ...clampMenu(event.clientX, event.clientY),
        kind,
        ...(edgeId ? { edgeId, at: flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }) } : {}),
      });
    },
    [readOnly, activeDiffBase, setNodes, setEdges, flow, ui.contextMenu],
  );

  /**
   * The field menu: a row was clicked. Not guarded on `readOnly` — pinning
   * and the grid are reading tools — only on compare mode, which owns the
   * canvas. Selects the row's node the way the node menu does, so the
   * inspector shows the node the items act on.
   */
  const openFieldMenu = useCallback(
    (ref: FieldRef, at: { clientX: number; clientY: number }) => {
      if (activeDiffBase || !ui.contextMenu) return;
      setOpenMenu(null);
      if (!selectionRef.current.nodes.includes(ref.nodeId)) {
        setNodes((current) => current.map((n) => ({ ...n, selected: n.id === ref.nodeId })));
        setEdges((current) => current.map((e) => ({ ...e, selected: false })));
      }
      setContextMenu({ ...clampMenu(at.clientX, at.clientY), kind: "field", ref });
    },
    [activeDiffBase, setNodes, setEdges, ui.contextMenu],
  );

  // Any click or Escape dismisses it, like every other menu here.
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
      }
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [contextMenu]);

  /** Set when a dismiss-click has to be eaten whole. See the menu effect. */
  const swallowClick = useRef(false);

  const closeContext = useCallback(() => setContextMenu(null), []);

  const toggleMenu = useCallback(
    (id: "files" | "insert" | "arrange" | "view" | "paths" | "analyses" | "checks" | "export" | "import") => {
      setToolsOpen(false);
      setOpenMenu((current) => (current === id ? null : id));
    },
    [],
  );

  /** Opening the tool tray closes whichever dropdown was up, and vice versa. */
  const openTools = useCallback((open: boolean) => {
    setToolsOpen(open);
    if (open) setOpenMenu(null);
  }, []);

  // Any open dropdown closes on a click outside its own wrapper. A single
  // document-level listener serves every menu, so no menu needs its own
  // outside-click plumbing and two can never be open in disagreement.
  //
  // The dismiss click is CONSUMED inside the editor: clicking a node to get
  // rid of an open menu should get rid of the menu, not also select the node
  // (or clear the selection, or start a drag). Outside the editor it is left
  // alone — the host's own UI has to keep working while a menu happens to be
  // open. Captured, so it lands before React Flow's own pointer handlers.
  useEffect(() => {
    if (!openMenu) return;
    const onDown = (event: Event) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".as-menu-wrap")) return;
      setOpenMenu(null);
      // Only a click on the CANVAS is consumed. Clicking another control —
      // the inspector's Delete, a toolbar button — is a deliberate second
      // action, and eating it would make the editor feel like it had missed
      // the press. Only the canvas has the "I clicked it to get rid of the
      // menu" problem, because a click there also selects or deselects.
      if (target?.closest(".react-flow")) {
        event.preventDefault();
        event.stopPropagation();
        // pointerdown and click are separate events, and the SELECTION lands
        // on the click — so the whole gesture has to be swallowed, or the
        // dismiss still acts on whatever was underneath. The flag lives on a
        // ref, and the listener that reads it OUTLIVES this effect: closing
        // the menu is a state change, so the cleanup runs before the click
        // ever arrives.
        swallowClick.current = true;
      }
    };
    // pointerdown AND mousedown: React Flow's drag/select plumbing comes from
    // d3-drag, which listens for mousedown, so stopping only the pointer event
    // leaves the selection happening anyway.
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("mousedown", onDown, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("mousedown", onDown, true);
    };
  }, [openMenu]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (!swallowClick.current) return;
      swallowClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // ── Export / import ───────────────────────────────────────────────────────

  // Derived in the theme workstream; dark until a light theme is passed.
  // Worked out when a picture is made, inside the editor: a host's `var()`
  // follows its own container, as it stands at that moment.
  const exportPalette = useCallback(() => paletteFromTheme(pictureTheme, rootRef.current ?? undefined), [pictureTheme]);

  /**
   * Run one exporter on what the screen shows and hand back what it made —
   * the menu's export and the `ref`'s `exportAs` are both this. Throws what
   * the exporter throws.
   */
  /**
   * The document a picture export starts from: the one given, dressed as the
   * screen shows it. A read-only viewer's own say on the assignees, and the
   * key to the notation: on screen by the host's say (`legend="symbols"`) or
   * a viewer's own toggle, it is in the picture; with no legend on screen at
   * all, the picture keeps the document's.
   */
  const pictureSource = useCallback(
    (doc: DiagramTemplate, wholeLineage = false): DiagramTemplate => {
      const own = readOnly
        ? {
            ...(assigneesOverride ? { assignees: assigneesOverride } : {}),
            ...(threatsOverride ? { threats: threatsOverride } : {}),
            ...(lineageOverride ? { lineage: lineageOverride } : {}),
            ...(shadeOverride ? { shade: shadeOverride === "off" ? undefined : shadeOverride } : {}),
            ...viewLevel,
          }
        : {};
      const dressed = Object.keys(own).length ? { ...doc, settings: { ...doc.settings, ...own } } : doc;
      // A column being traced is what the canvas draws of the lineage. A page
      // keeps it all, and opens on the trace (`ExportContext.trace`).
      const traced = new Set(wholeLineage ? [] : analysis.lineageLinks.map((l) => l.id));
      const viewed: DiagramTemplate = traced.size ? { ...dressed, settings: { ...dressed.settings, lineage: "show" }, lineage: (doc.lineage ?? []).filter((l) => traced.has(l.id)) } : dressed;
      // Whether the key is on, as `symbolsOn` says it, but of THIS document:
      // an `update()` just before the export may have turned it on or off.
      const on = legend === "symbols" || ((readOnly ? symbolsOverride : null) ?? symbolsShown(viewed.settings));
      return legend && on !== symbolsShown(viewed.settings) ? setLegendSymbols(viewed, on) : viewed;
    },
    [readOnly, assigneesOverride, threatsOverride, lineageOverride, shadeOverride, viewLevel, legend, symbolsOverride, analysis.lineageLinks],
  );

  /** The level on screen of a document, as a picture's address: what Ask the AI shows to choose from. */
  const pictureOf = useCallback(
    (doc: DiagramTemplate): string => {
      const whole = pictureSource(doc);
      const view = focusId ? scopedView(whole, focusId, { containerKinds: registry.containerKinds }) : whole;
      const svg = renderTemplateToSvg(view, registry, exportPalette(), {
        mode: studioMode,
        gradients,
        ...(hostRules.length ? { styleRules: hostRules } : {}),
        ...(view !== whole ? { wholeDocument: whole } : {}),
      });
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    },
    [pictureSource, focusId, registry, exportPalette, studioMode, gradients, hostRules],
  );

  const produceExport = useCallback(
    async (key: string): Promise<ExportResult | void> => {
      const exporter = registry.exporters[key];
      if (!exporter) throw new Error(`There is no "${key}" exporter`);
      // Export what is on screen. While scrubbing, that is the slice — asking
      // for a PNG of the March view and getting the finished architecture
      // would be the one thing nobody means. Ghost mode exports the whole
      // document because that is what it is showing — and so does an
      // exporter that carries its own timeline (`fullDocument`), which needs
      // the elements a hide-mode slice would strip.
      //
      // A picture draws what the screen shows, a read-only viewer's own say
      // on the assignees included; a document export never takes a view.
      // The document as it stands: `exportAs` straight after an `update()`
      // exports that edit, before the next render has seen it.
      const live = templateRef.current;
      const shown = exporter.fullDocument && !exporter.dressed ? live : pictureSource(live, key === "html");
      let subject =
        timelineActive && timelineFuture === "hide" && !exporter.fullDocument
          ? timelineView(shown, timelineAt, "hide").template
          : shown;
      // Same rule for drill focus: a picture exporter renders the level on
      // screen. Document exporters stay untouched — the drill never leaks
      // into a saved file. (A slice can have removed the focus node; fall
      // back to the whole picture rather than throwing mid-export.)
      if (focusId && !exporter.fullDocument && subject.nodes.some((n) => n.id === focusId)) {
        subject = scopedView(subject, focusId, { containerKinds: registry.containerKinds });
      }
      // A selection narrows a PICTURE export to what is selected — the
      // usual reason to select a subgraph and then reach for Export is to
      // put that part in a document. Descendants and internal wiring come
      // along, the same rule Copy uses, so a group exports as a group.
      // Document formats never narrow: "export → save to your database"
      // must not quietly become "save only what I had highlighted".
      if (exportSelectionOnly && !exporter.fullDocument && selectedDocNodeIds.length) {
        const fragment = copyFragment(subject, selectedDocNodeIds, { zones: selectedZoneIds });
        if (fragment.nodes.length) {
          subject = validateTemplate(
            {
              ...subject,
              // The zones the fragment actually references, so the backdrop
              // a selected node sits on comes with it and the regions it
              // has nothing to do with do not.
              zones: fragment.zones ?? [],
              nodes: fragment.nodes,
              edges: fragment.edges,
              meta: subject.meta,
            },
            documentOptions(registry),
          );
        }
      }
      // The mode goes with it, and its gradient setting: a picture exported
      // out of marketing mode has to come back dressed the way the screen
      // was dressing it.
      return await exporter.run({
        template: subject,
        registry,
        filename,
        palette: exportPalette(),
        mode: studioMode,
        gradients,
        // Style rules are judged on the whole document, as on screen — a
        // level, slice or selection has lost parents, lines and settings.
        ...(hostRules.length ? { styleRules: hostRules } : {}),
        ...(subject !== shown ? { wholeDocument: shown } : {}),
        ...(activeDiffBase ? { diffBase: activeDiffBase } : {}),
        // The way the screen draws the level, for a page that draws both —
        // and none of the hierarchy where the host has switched it off.
        view: hierarchyOn ? "hierarchy" : "diagram",
        ...(ui.hierarchy ? {} : { hierarchy: false }),
        ...(legendFoldedList.length ? { legendFolded: legendFoldedList } : {}),
        ...(analysis.state?.kind === "lineage" ? { trace: analysis.state.subject } : {}),
      });
    },
    [registry, template, filename, exportPalette, studioMode, gradients, timelineActive, timelineAt, timelineFuture, focusId, exportSelectionOnly, selectedDocNodeIds, selectedZoneIds, activeDiffBase, hostRules, pictureSource, hierarchyOn, ui.hierarchy, legendFoldedList, analysis.state],
  );

  const runDirectExport = useCallback(
    async (key: string) => {
      if (!registry.exporters[key]) return;
      try {
        const result = await produceExport(key);
        if (result) {
          download(result.blob, result.filename);
          showToast(`Exported ${result.filename}`);
        }
      } catch (err) {
        if (err instanceof NothingToExport) return showToast(err.message, undefined, 7000);
        setError(`Export failed: ${(err as Error).message}`);
        setPanelOpen(true);
      }
    },
    [registry, produceExport, showToast],
  );
  exportAsRef.current = async (format, options) => {
    const result = (await produceExport(format)) || undefined;
    if (result && options?.download !== false) download(result.blob, result.filename);
    return result;
  };

  // Some formats only mean something for some documents (a dictionary needs
  // tables, a change report a baseline). Asked once the menu is open: finding
  // the boundary maps of a large document is work.
  const exportMenuOpen = openMenu === "export";
  const exportRows = useMemo(
    () =>
      exportMenuOpen
        ? exportMenuRows(registry, (exporter) => {
            const subject = exporter.dressed ? pictureSource(template) : template;
            return exporter.available?.({ template: subject, registry, ...(activeDiffBase ? { diffBase: activeDiffBase } : {}) }) ?? true;
          })
        : [],
    [exportMenuOpen, registry, template, activeDiffBase, pictureSource],
  );

  const stateAxes = useMemo(() => templateStateAxes(template), [template]);

  const runExport = useCallback(
    async (key: string) => {
      setOpenMenu(null);
      // A multi-state document gets the "which states?" modal — but only for
      // the UNTOUCHED builtin snapshot exporters. A host that overrides
      // png/svg/pdf supplied its own pipeline, which the combo loop couldn't
      // honor; those keep the direct path they always had.
      if (
        (key === "png" || key === "svg" || key === "pdf") &&
        registry.exporters[key] === BUILTIN_EXPORTERS[key] &&
        countStateCombos(stateAxes) > 1
      ) {
        setPendingExport(key);
        return;
      }
      await runDirectExport(key);
    },
    [registry, stateAxes, runDirectExport],
  );

  const onExportStatesChoice = useCallback(
    async (choice: ExportStatesChoice) => {
      const format = pendingExport;
      setPendingExport(null);
      if (!format) return;
      if (choice.kind === "current") {
        await runDirectExport(format);
        return;
      }
      try {
        // A canvas draws only pictures that have loaded: a host's SVG icons first.
        await loadIconImages(registry);
        // Combos materialize from copies — the live document, its undo
        // history, and onChange never see the forced providers or slices.
        // Each starts from what the screen shows, as a single picture does:
        // the key to the notation included.
        const source = pictureSource(templateRef.current);
        // The dress, and the whole state a drilled level belongs to: a view
        // carries no settings, so the key and the style rules are read from it.
        const dress = (view: DiagramTemplate, whole: DiagramTemplate) => ({
          mode: studioMode,
          gradients,
          ...(hostRules.length ? { styleRules: hostRules } : {}),
          ...(view !== whole ? { wholeDocument: whole } : {}),
        });
        const result = await runStateExport({
          format,
          filename,
          axes: stateAxes,
          combos: choice.combos,
          pdfLayout: choice.pdfLayout,
          materialize: (combo) => {
            const whole = materializeCombo(source, combo);
            // While drilled in, each state pictures the focused level — but a
            // slice can have removed the focus node; fall back to the whole
            // picture rather than throwing mid-run.
            const view =
              focusId && whole.nodes.some((n) => n.id === focusId)
                ? scopedView(whole, focusId, { containerKinds: registry.containerKinds })
                : whole;
            return { view, whole };
          },
          renderSvg: ({ view, whole }) => renderTemplateToSvg(view, registry, exportPalette(), dress(view, whole)),
          renderCanvas: ({ view, whole }) => renderTemplateToCanvas(view, registry, 2, exportPalette(), dress(view, whole)),
        });
        download(result.blob, result.filename);
        showToast(
          choice.combos.length === 1
            ? `Exported ${result.filename}`
            : `Exported ${choice.combos.length} states → ${result.filename}`,
        );
      } catch (err) {
        setError(`Export failed: ${(err as Error).message}`);
        setPanelOpen(true);
      }
    },
    [pendingExport, runDirectExport, filename, stateAxes, registry, exportPalette, studioMode, gradients, showToast, focusId, pictureSource, hostRules],
  );

  /**
   * Put an imported document where the import was aimed (see `runImport`):
   * over this diagram, or into a new file the host makes — which takes the
   * toast and the notes along, since the host may remount this editor on it.
   * `name` names that file when the document has no title of its own.
   */
  const landImport = useCallback(
    (doc: DiagramTemplate, into: ImportTarget, name: string, report: ImportReport) => {
      setError("");
      if (into === "new" && onFileCreate) {
        const landed = { message: `${report.message} · in a new file`, notes: report.notes ?? [] };
        handOffImportReport(landed);
        // Said here too, for a host that keeps this editor across files.
        setImportNotes(landed.notes);
        showToast(landed.message);
        const title = typeof doc.meta?.title === "string" ? doc.meta.title.trim() : "";
        onFileCreate({ name: title || name, kind: "architecture", doc });
        return;
      }
      applyTemplate(doc);
      setImportNotes(report.notes ?? []);
      showToast(report.message);
    },
    [onFileCreate, applyTemplate, showToast],
  );
  /** As it is when what is to land has been arranged: see `applyNow`. */
  const landRef = useRef(landImport);
  landRef.current = landImport;

  /** A schema read from SQL or dbt: laid out, landed, its warnings in the notes bar. */
  const applySchemaImport = useCallback(
    (result: SchemaImport, source: string, into: ImportTarget) => {
      if (!result.template.nodes.some((n) => n.kind === "table")) {
        setError(`No tables could be read from ${source}`);
        setPanelOpen(true);
        return;
      }
      const notes = result.warnings.map((w) => (w.line ? `line ${w.line}: ${w.message}` : w.message));
      if (result.stats.skipped) notes.push(`${result.stats.skipped} other statement${result.stats.skipped === 1 ? "" : "s"} (settings, grants, sequences, functions…) skipped`);
      placeNew(
        result.template,
        (doc) =>
          landRef.current(doc, into, source.replace(/\.[^./]+$/, ""), {
            message:
              `Imported ${result.stats.tables} table${result.stats.tables === 1 ? "" : "s"} · ${result.stats.foreignKeys} key${result.stats.foreignKeys === 1 ? "" : "s"} from ${source}` +
              (result.warnings.length ? ` · ${result.warnings.length} note${result.warnings.length === 1 ? "" : "s"}` : ""),
            notes,
          }),
        { source, own: into === "new" },
      );
    },
    [placeNew],
  );

  const loadFile = useCallback(
    async (file: File, into: ImportTarget) => {
      try {
        const text = await file.text();
        const raw = JSON.parse(text);
        // A sequence diagram isn't this editor's to draw: the host opens it
        // in the one that does, as a new file, as the start screen has it.
        if (Array.isArray(raw?.participants) && !Array.isArray(raw.nodes)) {
          if (!onFileCreate) throw new Error("it is a sequence diagram, which this editor doesn't draw");
          const doc = parseLlmSequence(text);
          const landed = { message: `Loaded ${file.name} · in a new file${onLinkFile ? ` — ${copyNote(file.name)}` : ""}` };
          handOffImportReport(landed);
          showToast(landed.message);
          const title = typeof doc.meta?.title === "string" ? doc.meta.title.trim() : "";
          onFileCreate({ name: title || file.name.replace(/\.json$/i, ""), kind: "sequence", doc });
          return;
        }
        // A layout file re-dresses the CURRENT document — it carries no
        // architecture of its own, so it never opens as a new file.
        if (raw?.format === PRESENTATION_FORMAT) {
          const pres = validatePresentation(raw);
          const current = templateRef.current;
          const nodeIds = new Set(current.nodes.map((n) => n.id));
          const edgeIds = new Set(current.edges.map((e) => e.id));
          const records = [
            ...Object.keys(pres.nodes ?? {}).map((id) => nodeIds.has(id)),
            ...Object.keys(pres.edges ?? {}).map((id) => edgeIds.has(id)),
          ];
          const applied = records.filter(Boolean).length;
          const unmatched = records.length - applied;
          applyTemplate(mergeTemplate(current, pres, documentOptions(registry)), { fit: false });
          setError("");
          // A layout exported from a DIFFERENT diagram merges nothing; the
          // counts are what stop that reading as success.
          showToast(
            `Applied layout to ${applied} element${applied === 1 ? "" : "s"}` +
              (unmatched ? ` · ${unmatched} unmatched` : ""),
          );
          return;
        }
        // Accept both our template shape and a raw React Flow export.
        const isReactFlow = Array.isArray(raw?.nodes) && raw.nodes[0] && "position" in raw.nodes[0];
        const incoming: DiagramTemplate = isReactFlow
          ? fromReactFlow(raw.nodes, raw.edges ?? [], documentOptions(registry))
          : raw;
        // A content doc (or any never-placed JSON) lays itself out, exactly
        // like the welcome modal's paste path.
        placeNew(
          validateTemplate(incoming, documentOptions(registry)),
          (doc) =>
            landRef.current(
              doc,
              into,
              file.name.replace(/\.json$/i, ""),
              // With a way to edit the file itself on offer, say this isn't it.
              { message: `Loaded ${file.name}`, ...(onLinkFile ? { notes: [copyNote(file.name)] } : {}) },
            ),
          { source: file.name, own: into === "new" },
        );
      } catch (err) {
        setError(`Could not load ${file.name}: ${(err as Error).message}`);
        setPanelOpen(true);
      }
    },
    [registry, applyTemplate, showToast, placeNew, onLinkFile, onFileCreate],
  );

  /**
   * A whole directory, picked with `webkitdirectory`: every JSON, YAML and
   * Markdown file becomes one entry of a file map keyed by its path inside
   * the picked folder, and the folder format's importer takes it from there
   * — dialect detection, the tree walk, layout, the sidecar.
   */
  const loadFolder = useCallback(
    async (list: readonly File[], into: ImportTarget) => {
      // `webkitRelativePath` always begins with the picked directory's own
      // name; that segment is the root, not a folder inside it.
      const inside = (f: File) => {
        const rel = f.webkitRelativePath || f.name;
        return rel.includes("/") ? rel.slice(rel.indexOf("/") + 1) : rel;
      };
      // A dbt project's target/ (or the project, holding target/): the
      // manifest says what it builds, the catalog beside it what the
      // warehouse says. Manifests run large, so no size limit here.
      const manifestFile = list
        .filter((f) => /(^|\/)manifest\.json$/i.test(inside(f)) && !inside(f).includes(".better-diagrams"))
        .sort((a, b) => inside(a).length - inside(b).length)[0];
      if (manifestFile) {
        try {
          const manifest = JSON.parse(await manifestFile.text());
          if (isDbtManifest(manifest)) {
            const dir = inside(manifestFile).slice(0, -"manifest.json".length);
            const catalogFile = list.find((f) => inside(f) === `${dir}catalog.json`);
            const catalog = catalogFile ? JSON.parse(await catalogFile.text()) : undefined;
            applySchemaImport(importDbt({ manifest, ...(catalog ? { catalog } : {}) }), catalogFile ? "the dbt manifest and catalog" : "the dbt manifest", into);
            return;
          }
        } catch (err) {
          setError(`Could not read ${inside(manifestFile)}: ${(err as Error).message}`);
          setPanelOpen(true);
          return;
        }
      }
      const picked = list.filter(
        (f) => /\.(json|ya?ml|md)$/i.test(f.name) && f.size <= 5 * 1024 * 1024,
      );
      const files = new Map<string, string>();
      await Promise.all(
        picked.map(async (f) => {
          files.set(inside(f), await f.text());
        }),
      );
      if (!files.size) {
        setError("That folder has no JSON, YAML or Markdown files to import");
        setPanelOpen(true);
        return;
      }
      try {
        const result = importFolder(files, { validate: documentOptions(registry) });
        // An empty result is a wrong folder, not an empty diagram: replacing
        // the canvas with nothing would be the loudest possible answer to
        // the quietest mistake.
        if (!result.stats.nodes) {
          setError("Nothing in that folder reads as a diagram — pick the tree's root folder");
          setPanelOpen(true);
          return;
        }
        const notes = result.warnings.map(
          (w) => `${w.code}${w.path ? ` · ${w.path}` : ""}: ${w.message}`,
        );
        // Kinds the dialect draws with that this editor was not told about
        // render as plain cards — say so, since the fix is one prop.
        const unregistered = Object.keys(result.registry.nodeKinds ?? {}).filter(
          (kind) => !knowsKind(registry, kind),
        );
        if (unregistered.length) {
          notes.unshift(
            `${unregistered.length} node kind${unregistered.length === 1 ? "" : "s"} from the ${result.dialect} dialect (${unregistered.join(", ")}) are not in this editor's registry — pass the dialect's registry preset to the \`registry\` prop so they render as their own kinds.`,
          );
        }
        const top = list[0]?.webkitRelativePath?.split("/")[0] || "folder";
        landImport(result.template, into, top, {
          message:
            `Imported ${result.stats.nodes} node${result.stats.nodes === 1 ? "" : "s"} · ${result.stats.edges} edge${result.stats.edges === 1 ? "" : "s"} from ${top}` +
            (notes.length ? ` · ${notes.length} note${notes.length === 1 ? "" : "s"}` : ""),
          notes,
        });
      } catch (err) {
        setError(`Could not import that folder: ${(err as Error).message}`);
        setPanelOpen(true);
      }
    },
    [registry, applySchemaImport, landImport],
  );

  /**
   * Run an import where it belongs. Once this diagram holds more than one
   * top-level node it is work of its own, so — when the host can make
   * files — the import opens as a new file beside it. Otherwise it lands
   * here, asking first when that replaces anything: undoable, but a
   * mis-aimed drag or click over unsaved work is a shock worth one question.
   * A LAYOUT file only re-dresses what is here, so it always lands here and
   * never needs asking — and neither does an empty canvas.
   */
  const importsAsNewFile = useCallback(
    (doc: DiagramTemplate) => !!onFileCreate && doc.nodes.filter((n) => !n.parentId).length > 1,
    [onFileCreate],
  );
  const runImport = useCallback(
    (name: string, run: (into: ImportTarget) => void, own = importsAsNewFile(templateRef.current)) => {
      const layout = /\.layout\.json$/i.test(name);
      if (!layout && own) run("new");
      else if (!layout && templateRef.current.nodes.length > 0) setPendingReplace({ name, run: () => run("here") });
      else run("here");
    },
    [importsAsNewFile],
  );

  const reading = useReadIn({
    draws: "architecture",
    onFileCreate,
    showToast,
    setNotes: setImportNotes,
    arrange: () => modeLayoutOptions(studioModeRef.current),
    validate: documentOptions(registry),
    place: (doc, options, own) =>
      new Promise((resolve, reject) => {
        if (!placedNowhere(doc)) return resolve(doc);
        const quickly = () => resolve(placeQuickly(doc, options));
        runArrange({ do: "import", template: doc, options }, resolve, { failed: quickly, stopped: (why) => (why === "gone" && !own ? reject(new Error(LEFT_OUT)) : quickly()) });
      }),
    land: (one, source, report, own) => runImport(source, (into) => landRef.current(one.doc as DiagramTemplate, into, one.name, report), own),
  });
  readingRef.current = reading;
  const { bringIn } = reading;

  /** A spreadsheet's numbers, onto the boxes here. */
  const numbersInputRef = useRef<HTMLInputElement>(null);
  const numbersIn = useNumbersIn({
    template: () => templateRef.current,
    kinds: registry,
    apply: (next) => void applyTemplate(next, { fit: false }),
    done: (ids, count, left) => {
      setHotspotChoice(({ lowIsWorse: _low, together: _together, ...choice }) => (ids[0] ? { ...choice, number: ids[0] } : choice));
      setImportNotes(left.map((name) => `"${name}" can't be added: the diagram has something else of that name, or no room for another number`));
      if (ids.length) showToast(`${count} ${count === 1 ? "box has" : "boxes have"} new numbers${hotspotsOnRef.current ? "" : " — Hotspots ranks them"}`);
    },
  });
  const { offer: offerNumbers } = numbersIn;

  /** A file picked or dropped, whatever it is in. */
  const openText = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        // A table of numbers is for the boxes that are here, not another diagram.
        if (templateRef.current.nodes.length && !otherFormat(text, file.name) && isNumberTable(text) && offerNumbers(text, file.name)) return;
        // A .json is one of ours, broken or not; anything else is read as what it looks like.
        const other = otherFormat(text, file.name) !== null || (!/\.json$/i.test(file.name) && !/^\s*[[{]/.test(text));
        if (other) {
          // Where it goes is settled now: another file may be open by the time it is arranged.
          await bringIn(text, { source: file.name, file: file.name, own: importsAsNewFile(templateRef.current) });
          return;
        }
        // One that can't be read says so now, not after "Replace this diagram?".
        JSON.parse(text);
        runImport(file.name, (into) => void loadFile(file, into));
      } catch (err) {
        setError(`Could not load ${file.name}: ${(err as Error).message}`);
        setPanelOpen(true);
      }
    },
    [bringIn, runImport, importsAsNewFile, loadFile, offerNumbers],
  );

  /** Where Import puts what it reads, as its menu rows say it. */
  const importLanding = importsAsNewFile(template)
    ? "Opens as a new file"
    : template.nodes.length
      ? "Replaces this diagram"
      : "Opens here";

  /**
   * Open file…: the host's dialog when it has one — it links a diagram it
   * picks, and hands anything else back to read in — else the browser's.
   */
  const openFile = useCallback(() => {
    if (!onOpenFile) {
      fileInputRef.current?.click();
      return;
    }
    onOpenFile().then(
      (file) => {
        if (file) void openText(file);
      },
      (err: unknown) => {
        const message = `Could not open the file: ${(err as Error).message}`;
        showToast(message);
        onErrorRef.current?.(message);
      },
    );
  }, [onOpenFile, openText, showToast]);

  importFileRef.current = (file) => {
    if (!readOnly) void openText(file);
  };

  const onDrop = useCallback(
    (event: DragEvent) => {
      event.preventDefault();
      setDropActive(false);
      if (readOnly || !ui.import) return;
      const file = event.dataTransfer?.files?.[0];
      if (file) void openText(file);
    },
    [readOnly, openText, ui.import],
  );

  const onDragOver = useCallback(
    (event: DragEvent) => {
      if (readOnly || !ui.import) return;
      // Only react to an actual file drag, not to React Flow's internal drags.
      if (!Array.from(event.dataTransfer?.types ?? []).includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      setDropActive(true);
    },
    [readOnly, ui.import],
  );

  // ── Save ──────────────────────────────────────────────────────────────────

  /**
   * Save, once at a time.
   *
   * The button disables itself while a save is in flight, but ⌘S did not —
   * so a slow host got overlapping calls with different documents racing to
   * be last. A ref rather than the `saving` state because two presses in the
   * same tick both read the pre-render value.
   */
  /**
   * The save under way, if there is one, and the document it is saving: a
   * second ask for the same document joins it rather than starting another.
   */
  const savingRef = useRef<{ run: Promise<boolean>; doc: DiagramTemplate } | null>(null);
  /**
   * The document as it was when it was last saved, so the button can say
   * whether there is anything to save. Without it Save looks identical
   * before and after, and the only way to know whether your work is safe is
   * to press it again.
   *
   * Seeded with the document as first derived from the canvas — what Save
   * would hand over if pressed at mount — so the first edit after a load is
   * unsaved work. (The derived form rather than the host's `value`: the
   * canvas orders parents before children, so a document written child-first
   * differs byte-wise from its own round trip without anything having
   * changed.) It used to start empty, which read as "everything is saved"
   * for every edit made before the session's first save — a recoloured line
   * on a freshly opened diagram, say — and a reload then threw the change
   * away with the button never having said otherwise.
   */
  const [savedJson, setSavedJson] = useState<string>(() => JSON.stringify(template));
  const handleSave = useCallback((): Promise<boolean> => {
    if (!onSave) return Promise.resolve(false);
    // The document as it stands, not as the last render saw it: a host that
    // calls `update()` and then `save()` means the edit it just made.
    const doc = templateRef.current;
    const under = savingRef.current;
    if (under) {
      // The same document: that save's answer is this one's. An edit since
      // it began: save again once it is over, so what this call answers for
      // is the document it was asked to save, never an older one.
      return under.doc === doc ? under.run : under.run.then(() => saveRef.current());
    }
    setSaving(true);
    setError("");
    const run = (async () => {
      try {
        await onSave(doc);
        setSavedJson(JSON.stringify(doc));
        showToast("Saved");
        return true;
      } catch (err) {
        setError(`Save failed: ${(err as Error).message}`);
        setPanelOpen(true);
        return false;
      } finally {
        setSaving(false);
      }
    })();
    savingRef.current = { run, doc };
    // Let the next save through once this one is over: after it is stored,
    // because an `onSave` that throws at once settles `run` before the line
    // above, and clearing the ref inside it would leave a finished save there
    // to answer every later call.
    void run.then(() => {
      if (savingRef.current?.run === run) savingRef.current = null;
    });
    return run;
  }, [onSave, showToast]);
  saveRef.current = handleSave;

  /** Whether the document differs from what was last handed to `onSave` (or, before any save, to us). */
  const dirty = savedJson !== templateJson;

  // ── AI generation ─────────────────────────────────────────────────────────

  /**
   * Providers the document references — zone providers, node providers, edge
   * providers, and any node whose KIND belongs to a cloud pack (one
   * aws-lambda in the diagram makes the whole AWS pack first-class). Drives
   * which cloud packs count as "relevant": their kinds list un-demoted in the
   * kind picker, and their prompt sections ride along.
   */
  const referencedProviderSet = useMemo(
    () => referencedProviders(template, registry),
    [template, registry],
  );

  /** The diagramming methods whose elements or lines the document uses: listed first in the pickers, and taught by the prompts. */
  const usedMethodsKey = useMemo(() => referencedMethods(template).join(" "), [template]);
  const usedMethods = useMemo(() => usedMethodsKey.split(" ").filter(Boolean), [usedMethodsKey]);
  const usedMethodSet: ReadonlySet<string> = useMemo(() => new Set(usedMethods), [usedMethods]);

  const promptForClouds = useCallback(
    (clouds: readonly string[], opts?: PromptScopeOptions) =>
      promptForCloudSelection(registry, clouds, { ...opts, methods: opts?.methods ?? usedMethods }),
    [registry, usedMethods],
  );

  // The AI panel's prompt adapts to the document: the clouds it references
  // contribute their kind ids and component sections automatically.
  const referencedClouds = useMemo(
    () => CLOUD_PROVIDER_IDS.filter((p) => referencedProviderSet.has(p)),
    [referencedProviderSet],
  );
  const systemPrompt = useMemo(
    () => promptForClouds(referencedClouds),
    [promptForClouds, referencedClouds],
  );
  // Refine speaks the CONTENT form: the same vocabulary minus geometry, plus
  // "keep ids stable" — the model never sees coordinates it could mangle.
  const refineSystemPrompt = useMemo(
    () => promptForClouds(referencedClouds, { geometry: false }),
    [promptForClouds, referencedClouds],
  );
  // The Task flow preset's prompts: the same vocabulary, steered toward a
  // plan of tasks. No clouds — a work plan has no infrastructure to scope.
  const taskSystemPrompt = useMemo(() => promptForCloudSelection(registry, [], { focus: "tasks" }), [registry]);
  const taskSystemPromptContent = useMemo(
    () => promptForCloudSelection(registry, [], { focus: "tasks", geometry: false }),
    [registry],
  );

  // ── Welcome modal ─────────────────────────────────────────────────────────

  /** Zones count as content — a zones-only document is a started diagram. */
  const isBlankDoc = (doc: DiagramTemplate) =>
    !doc.nodes.length && !doc.edges.length && !doc.zones?.length;

  const zeroFiles = files !== undefined && files.length === 0;
  const [welcomeOpen, setWelcomeOpen] = useState(
    () =>
      welcome &&
      !readOnly &&
      !diffBase &&
      !welcomeSuppressed() &&
      (isBlankDoc(initialTemplate) || zeroFiles),
  );
  // The open decision above already read the hand-off latch — clear it so it
  // can't suppress a later, genuinely new blank file.
  useEffect(() => {
    clearWelcomeSuppression();
  }, []);

  // Close as soon as there is content (insert, AI generate, controlled swap);
  // dismissal is sticky per mount, so undoing back to blank doesn't re-open.
  useEffect(() => {
    if (!isBlankDoc(template) || readOnly || diffBase || !welcome) setWelcomeOpen(false);
  }, [template, readOnly, diffBase, welcome]);

  // Re-open when the workspace empties out, or when the host switches to a
  // NEW blank file, under a host that doesn't remount per file. The initial
  // decision is made once at mount, so on such a host "+ New file" used to
  // land on a bare canvas with none of the ways in the README promises.
  const prevFileCount = useRef(files?.length);
  const prevActiveFileId = useRef(activeFileId);
  useEffect(() => {
    if (!welcome || readOnly || diffBase) {
      prevFileCount.current = files?.length;
      prevActiveFileId.current = activeFileId;
      return;
    }
    const emptied = files?.length === 0 && prevFileCount.current !== 0;
    const switchedToBlank =
      activeFileId !== undefined &&
      activeFileId !== prevActiveFileId.current &&
      isBlankDoc(templateRef.current);
    if (emptied || switchedToBlank) setWelcomeOpen(true);
    prevFileCount.current = files?.length;
    prevActiveFileId.current = activeFileId;
  }, [files?.length, activeFileId, welcome, readOnly, diffBase]);

  const activeFile = files?.find((file) => file.id === activeFileId) ?? files?.[0];
  const welcomeName = zeroFiles ? "Untitled 1" : (activeFile?.name ?? filename);

  // Registry-aware, so a custom kind lints clean exactly where it inserts clean.
  const welcomeLint = useMemo(
    () =>
      buildArchitectureLint({
        kinds: registry.kindOrder,
        icons: registry.iconNames,
        providers: registry.providerOrder,
      }),
    [registry],
  );

  // The modal's AWS/Azure/GCP toggle — labels and colors from the registry,
  // skipping any cloud an extension deleted.
  const welcomeClouds = useMemo(() => cloudOptionsFor(registry), [registry]);
  const welcomeMethods = useMemo(() => methodOptionsFor(registry), [registry]);
  // …and the services behind each chip, so the copied schema can be narrowed
  // to the handful of resources the next diagram actually needs.
  const welcomeResources = useMemo(() => cloudResourceOptions(registry), [registry]);
  const welcomeUsedResources = useMemo(
    () => usedCloudResources(template, registry),
    [template, registry],
  );

  const parseWelcomeJson = useCallback(
    (text: string) => readArchitectureText(text, documentOptions(registry)),
    [registry],
  );

  const landWelcome = (incoming: DiagramTemplate, name: string) => {
    if (zeroFiles && onFileCreate) {
      onFileCreate({ name, kind: "architecture", doc: incoming });
    } else {
      applyTemplate(incoming);
      if (activeFile && onFileRename && name !== activeFile.name) {
        onFileRename(activeFile.id, name);
      }
    }
  };
  const landWelcomeRef = useRef(landWelcome);
  landWelcomeRef.current = landWelcome;
  const handleWelcomeInsert = useCallback(
    (doc: unknown, name: string) => {
      // The chosen name becomes the document's own title too — otherwise an
      // example doc's baked-in meta.title would win the title↔name sync and
      // stomp the name the user just typed.
      placeNew(withMetaTitle(doc as DiagramTemplate, name), (incoming) => landWelcomeRef.current(incoming, name), { source: name, own: !!zeroFiles && !!onFileCreate });
      setWelcomeOpen(false);
    },
    [zeroFiles, onFileCreate, placeNew],
  );

  /** The start screen's box held another format: read, it goes where a document typed there would. */
  const handleWelcomeText = useCallback(
    (text: string, name: string) => {
      // "Untitled 1" is nobody's name for it: what the text calls it is better.
      const typed = name !== welcomeName || !/^Untitled/.test(name) ? name : undefined;
      return readingRef.current!.bringIn(text, {
        source: "",
        own: !!zeroFiles && !!onFileCreate,
        ...(typed ? { name: typed } : {}),
        land: (one, _source, report) => {
          if (zeroFiles && onFileCreate) handOffImportReport(report);
          setImportNotes(report.notes ?? []);
          showToast(report.message);
          handleWelcomeInsert(one.doc, typed ?? one.name);
        },
        then: () => setWelcomeOpen(false),
      });
    },
    [welcomeName, zeroFiles, onFileCreate, showToast, handleWelcomeInsert],
  );

  /**
   * The picker chose "sequence" inside the architecture editor: this studio
   * cannot render that document, so the HOST gets a new file of the right
   * kind — unconditionally, not just on the zero-files path.
   */
  const handleWelcomeInsertOther = useCallback(
    (doc: unknown, name: string) => {
      const incoming = {
        ...(doc as Record<string, unknown>),
        meta: { ...((doc as { meta?: Record<string, unknown> })?.meta ?? {}), title: name },
      };
      onFileCreate?.({ name, kind: "sequence", doc: incoming });
      setWelcomeOpen(false);
    },
    [onFileCreate],
  );

  const sequencePromptForCopy = useMemo(() => buildSequencePrompt(), []);

  /**
   * The file name and the document's `meta.title` are ONE title with two
   * homes — the host's workspace label and the document itself (what exports
   * print, what the LLM writes). Renaming pushes the name into the active
   * document; the effect below pushes a document title (adopted, imported,
   * or AI-generated) back out to the host. Both directions converge on
   * equality, so they cannot ping-pong.
   */
  const renameFile = useCallback(
    (id: string, name: string) => {
      onFileRename?.(id, name);
      // Only the active document is in this editor's hands; a host that
      // stores the others can mirror the rename there (the example app does).
      if (id === activeFile?.id && name.trim()) {
        applyTemplate(withMetaTitle(templateRef.current, name.trim()), { fit: false });
      }
    },
    [onFileRename, activeFile?.id, applyTemplate],
  );

  const metaTitle = typeof template.meta?.title === "string" ? template.meta.title.trim() : "";
  /**
   * The last (title, name) pair the two homes agreed on, per file. The
   * reconciler below needs it as a tiebreaker: on a mismatch, WHICH side
   * moved since they last agreed decides the direction. Without it, a
   * host-side rename (another tab, the host's own UI) would be read as a
   * stale name and reverted by the document's title.
   */
  const titleSyncRef = useRef<{ fileId: string; title: string; name: string } | null>(null);
  useEffect(() => {
    if (!activeFile) return;
    // The LIVE document, not the render closure: when a host switches file
    // without remounting, `template` still derives from the previous file's
    // canvas for one render — long enough for this to rename the new file to
    // the old file's title, and then write that title into it.
    const liveTitle =
      typeof templateRef.current.meta?.title === "string"
        ? templateRef.current.meta.title.trim()
        : "";
    const name = activeFile.name;
    const prev = titleSyncRef.current;
    const record = () => {
      titleSyncRef.current = { fileId: activeFile.id, title: liveTitle, name };
    };

    // Mount, or a different file became active: the document names itself.
    if (!prev || prev.fileId !== activeFile.id) {
      if (liveTitle && liveTitle !== name) onFileRename?.(activeFile.id, liveTitle);
      record();
      return;
    }

    if (liveTitle !== prev.title) {
      // The document's title moved (edit, import, generation, undo) — push it
      // out. Ties (both moved) resolve this way too: the document is truth.
      if (liveTitle && liveTitle !== name) onFileRename?.(activeFile.id, liveTitle);
    } else if (name !== prev.name && name.trim() && name !== liveTitle) {
      // Only the NAME moved — an external rename. Adopt it as the title, the
      // same committed, undoable edit the ✎ affordance makes.
      applyTemplate(withMetaTitle(templateRef.current, name.trim()), { fit: false });
    }
    record();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metaTitle, activeFile?.id, activeFile?.name, onFileRename, applyTemplate]);

  const handleWelcomeDismiss = useCallback(
    (name: string, opts?: { preset?: "tasks" }) => {
      setWelcomeOpen(false);
      const tasks = opts?.preset === "tasks";
      // With no files at all, "manually" still needs a file to land in. The
      // latch keeps that brand-new blank file from greeting all over again,
      // and the node waits for the file to exist rather than landing in the
      // document that is about to be replaced. A task flow's file is born
      // holding its first task, since there is no studio yet to add one.
      if (zeroFiles && onFileCreate) {
        suppressNextWelcome();
        onFileCreate({
          name,
          kind: "architecture",
          ...(tasks
            ? {
                doc: validateTemplate(
                  {
                    version: 1,
                    meta: { title: name },
                    nodes: [{ id: "task-1", label: "First task", kind: TASK_KIND, x: 80, y: 80 }],
                    edges: [],
                  },
                  documentOptions(registry),
                ),
              }
            : {}),
        });
        return;
      }
      // The button says "Insert Node Manually", so insert one. It used to
      // just close the modal, leaving an empty canvas and a promise unkept —
      // and a first node is exactly what someone who picked "manually" is
      // about to make anyway. Under the Task flow preset, that's a task.
      if (!readOnly) addNode(tasks ? TASK_KIND : "service");
    },
    [zeroFiles, onFileCreate, readOnly, addNode, registry],
  );

  /**
   * One round trip to the host's generator, and the document the reply lands
   * as — shared by Generate and the Adjust with AI chat. Create replaces the
   * diagram; refine sends the content form and keeps the layout at home: the
   * reply is merged with the CURRENT document's presentation, so every
   * surviving element keeps its exact place and only genuinely new ones get
   * positions (stacked into their container, nothing else moves).
   */
  const askModel = useCallback(
    async (
      mode: "create" | "refine",
      input: string,
      { history, chat = false }: { history?: GenerateTurn[]; chat?: boolean },
      signal: AbortSignal,
    ) => {
      if (!generate) throw new Error("No generator");
      const rOpts = documentOptions(registry);
      const split = mode === "refine" ? splitTemplate(templateRef.current, rOpts) : null;
      // While drilled in, refine works INSIDE the focused component — the
      // whole content doc still travels (ids stay stable), the model is
      // just told where the user is looking.
      const focusNode =
        split && rfFocusRef.current
          ? templateRef.current.nodes.find((n) => n.id === rfFocusRef.current)
          : undefined;
      const focusScope = focusNode ? { id: focusNode.id, label: focusNode.label } : undefined;
      // A method asked for by name is taught too, before the document has any of it.
      const named = methodsNamedIn(input).filter((method) => !usedMethods.includes(method));
      const form = mode === "refine" ? { geometry: false } : {};
      const prompt = named.length
        ? promptForClouds(referencedClouds, { ...form, methods: [...usedMethods, ...named] })
        : mode === "refine"
          ? refineSystemPrompt
          : systemPrompt;
      const answer = generate(
        {
          mode,
          input: split
            ? buildRefineMessage(split.content, input, { focus: focusScope })
            : input,
          systemPrompt: chat ? `${prompt}\n\n${CHAT_REPLY_RULE}` : prompt,
          ...(split ? { current: split.content } : {}),
          ...(history?.length ? { history } : {}),
          ...(pickedModelId ? { model: pickedModelId } : {}),
        },
        signal,
      );
      const result = await untilStopped(answer, signal);
      // A host may hand back a document it has parsed: read again, as the text it came from is.
      const reply = typeof result === "string" ? result : JSON.stringify(result);
      // A kind the document already has is its own; one the model makes up is a mistake, repaired and reported.
      const report = parseLlmTemplateReport(reply, { ...rOpts, keepUnknown: false });
      // A reply cut off by max_tokens closes and validates cleanly, so the
      // parts that never arrived would land as deletions.
      if (report.truncated) {
        throw new Error("The reply was cut off before the diagram was complete, so nothing was changed. Try a smaller change.");
      }
      let next = report.template;
      const note = typeof result === "string" ? replyNote(result) : "";
      const lost = templateReplyLosses(reply, report, split?.content.nodes.map((n) => n.id));
      // How a new diagram is to be arranged can be chosen before there is
      // one: Directed flow picked on a blank canvas, then the chat asked to
      // draw. A reply that says nothing about arranging keeps that choice,
      // rather than dropping it with the document it replaces, and is
      // arranged by it: the choice was made to be used.
      let keptArrangement = false;
      if (!split) {
        const own = templateRef.current.settings;
        const said = next.settings?.arrange || next.settings?.layout || next.settings?.directed;
        if (!said && (own?.arrange || own?.layout || own?.directed)) {
          next = {
            ...next,
            settings: {
              ...next.settings,
              ...(own.arrange ? { arrange: own.arrange } : {}),
              ...(own.layout ? { layout: own.layout } : {}),
              ...(own.directed ? { directed: own.directed } : {}),
            },
          };
          keptArrangement = true;
        }
        // How the inside of a box is to look can be chosen beforehand too.
        const levels = {
          ...(own?.inferBoundary && next.settings?.inferBoundary === undefined ? { inferBoundary: true } : {}),
          ...(own?.boundaryView && !next.settings?.boundaryView ? { boundaryView: own.boundaryView } : {}),
        };
        if (Object.keys(levels).length) next = { ...next, settings: { ...next.settings, ...levels } };
      }
      const everywhere = { containerKinds: registry.containerKinds, ...modeLayoutOptions(studioMode), frames: "all" as const };
      /** The reply arranged; or as the model placed it, where it did, when that is called off. */
      const arranged = (job: ArrangeJob & { do: "tidy" | "best" }) =>
        new Promise<DiagramTemplate>((resolve, reject) => {
          signal.addEventListener("abort", dropArranging, { once: true });
          const over = () => signal.removeEventListener("abort", dropArranging);
          const settle = (doc: DiagramTemplate) => {
            over();
            resolve(doc);
          };
          const gone = () => {
            over();
            reject(signal.aborted ? new DOMException("Stopped", "AbortError") : new Error(LEFT_OUT));
          };
          const asPlaced = () => settle(placedNowhere(job.template) ? placeQuickly(job.template, everywhere) : job.template);
          const on = { failed: asPlaced, stopped: (why: CalledOff) => (why === "gone" ? gone() : asPlaced()) };
          if (job.do === "best") runArrange(job, (best) => settle(best?.template ?? job.template), on);
          else runArrange(job, settle, on);
        });
      if (split) {
        // Whatever geometry the model emitted anyway is stripped by the
        // split; the document's own presentation is the only layout source —
        // taken from the LIVE document, not the request-time snapshot, so a
        // node dragged while the model was thinking keeps its new place.
        next = mergeTemplate(
          splitTemplate(next, rOpts).content,
          splitTemplate(templateRef.current, rOpts).presentation,
          rOpts,
        );
      } else if (next.settings?.arrange === "context-map" && templateRef.current.settings?.arrange !== "context-map") {
        // A context map is read by which side of the middle box things stand
        // on, and its lines run level: that is worked out, not guessed at.
        next = await arranged({ do: "tidy", template: next, options: everywhere });
      } else if (keptArrangement && ((next.settings?.arrange ?? "auto") !== "auto" || next.settings?.layout)) {
        // Chosen before there was a diagram to arrange, so it is used as
        // chosen: the model's own placement doesn't get a say over a
        // directed flow, or a direction somebody picked.
        next = await arranged({ do: "tidy", template: next, options: everywhere });
      } else if ((next.settings?.arrange ?? "auto") === "auto") {
        // A generated diagram keeps the arrangement it arrived with unless the
        // auto-placer's is clearly better, so a model that places boxes well
        // keeps its choices and one that doesn't is no worse off.
        next = await arranged({ do: "best", template: next, options: everywhere });
      } else if (hasOverlaps(next, { containerKinds: registry.containerKinds })) {
        // Models are good at topology and bad at coordinates. Tidy only when
        // the output is actually a mess, so a well-placed generated diagram
        // keeps the arrangement it was given. A fresh generation has no
        // arrangement to protect on ANY level, so every frame is fair game.
        next = await arranged({ do: "tidy", template: next, options: everywhere });
      }
      // Count what the reply touched OUTSIDE the focused subtree before the
      // canvas re-materializes — a scoped refine that spilled over should
      // say so rather than change levels silently.
      let outsideChanges = 0;
      if (focusScope) {
        const inSubtree = (doc: DiagramTemplate, rootId: string) => {
          const ids = new Set([rootId]);
          let grew = true;
          while (grew) {
            grew = false;
            for (const n of doc.nodes) {
              if (!ids.has(n.id) && n.parentId && ids.has(n.parentId)) {
                ids.add(n.id);
                grew = true;
              }
            }
          }
          return ids;
        };
        const before = templateRef.current;
        const beforeIds = inSubtree(before, focusScope.id);
        const afterIds = inSubtree(next, focusScope.id);
        // A line with an end inside, before or after, is the inside's own.
        const within = (doc: DiagramTemplate, ids: ReadonlySet<string>) =>
          doc.edges.filter((e) => [e.source, e.target, e.sourcePart, e.targetPart].some((id) => id !== undefined && id !== focusScope.id && ids.has(id))).map((e) => e.id);
        const insideLines = new Set([...within(before, beforeIds), ...within(next, afterIds)]);
        const around = (doc: DiagramTemplate, ids: ReadonlySet<string>) => ({
          ...doc,
          nodes: doc.nodes.filter((n) => !ids.has(n.id)),
          edges: doc.edges.filter((e) => !insideLines.has(e.id)),
        });
        const outsideDiff = diffTemplates(around(before, beforeIds), around(next, afterIds));
        outsideChanges = outsideDiff.summary.added + outsideDiff.summary.removed + outsideDiff.summary.changed;
      }
      const focusRemoved = !!focusScope && !next.nodes.some((n) => n.id === focusScope.id);
      return { next, note, lost, outsideChanges, focusRemoved };
    },
    [generate, systemPrompt, refineSystemPrompt, promptForClouds, referencedClouds, usedMethods, registry, studioMode, pickedModelId, runArrange, dropArranging],
  );

  const say = useCallback((entry: Omit<ChatEntry, "id">) => setChat((list) => [...list, { ...entry, id: ++chatSeq.current }]), []);

  /**
   * The panel stays open over the canvas's left edge, so the result is fitted
   * into the part you can see: nothing a reply adds lands under the
   * conversation.
   */
  const fitBesidePanel = useCallback(() => {
    const covered = aiPanelRef.current?.offsetWidth ?? 0;
    window.setTimeout(
      () =>
        void flow.fitView({
          padding: { top: "48px", right: "48px", bottom: "48px", left: `${covered + 48}px` },
          duration: 300,
        }),
      50,
    );
  }, [flow]);

  /** Generate: a new diagram from a description, replacing this one. */
  const runGenerate = useCallback(async () => {
    const input = createInput;
    if (!generate || busy || !input.trim()) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError("");

    try {
      const { next, lost } = await askModel("create", input, {}, controller.signal);
      if (lost.length) {
        // Said where it can be answered: the panel stays, on the chat.
        applyNow(next, { fit: false });
        fitBesidePanel();
        const asked = input.trim();
        say({ role: "user", text: asked.length > ASKED_CHARS ? `${asked.slice(0, ASKED_CHARS).trimEnd()}…` : asked });
        say({ role: "assistant", text: "Drew the diagram.", lost });
        setCreateOpen(false);
      } else {
        applyNow(next);
        setPanelOpen(false);
      }
      showToast("Diagram generated");
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setError((err as Error).message || "Generation failed — try a shorter input.");
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }, [generate, busy, createInput, askModel, applyNow, showToast, say, fitBesidePanel]);

  /**
   * Adjust with AI: one chat turn. The instruction and the conversation so
   * far go to the model with the live document; the reply lands as one undo
   * step, and the chat says what the model said it did and what actually
   * changed. On an empty canvas there is nothing to adjust, so the first
   * message draws the diagram.
   */
  const sendChat = useCallback(async () => {
    const text = refineInput.trim();
    if (!generate || busy || !text) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    // Turns that landed, oldest first — a failed one said nothing the model
    // needs to remember.
    const history: GenerateTurn[] = chat
      .filter((entry) => !entry.failed)
      .slice(-CHAT_HISTORY_TURNS)
      .map((entry) => ({ role: entry.role, content: saidIn(entry) }));
    say({ role: "user", text });
    setRefineInput("");
    setBusy(true);
    setError("");

    const mode = isBlankDoc(templateRef.current) && !rfFocusRef.current ? "create" : "refine";
    try {
      const { next, note, lost, outsideChanges, focusRemoved } = await askModel(
        mode,
        text,
        { history, chat: true },
        controller.signal,
      );
      const changed = diffTemplates(templateRef.current, next).summary;
      const changes = changed.added + changed.removed + changed.changed;
      if (changes) {
        applyNow(next, { fit: false });
        fitBesidePanel();
      }
      say({
        role: "assistant",
        text: note || (changes ? "Done." : "I left the diagram as it was."),
        detail: [
          changes ? changeCount(changed) : note ? "No changes to the diagram" : "",
          focusRemoved ? "the focused element was removed — back to the overview" : "",
          outsideChanges ? `${outsideChanges} outside this level` : "",
        ]
          .filter(Boolean)
          .join(" · "),
        ...(lost.length ? { lost } : {}),
      });
    } catch (err) {
      if ((err as Error).name !== "AbortError") onErrorRef.current?.((err as Error).message || "The request failed.");
      say({
        role: "assistant",
        text:
          (err as Error).name === "AbortError"
            ? "Stopped. The diagram is unchanged."
            : (err as Error).message || "The request failed.",
        failed: true,
      });
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }, [generate, busy, refineInput, chat, askModel, applyNow, say, fitBesidePanel]);

  // The newest turn in view, as a chat keeps it.
  useEffect(() => {
    const thread = chatThreadRef.current;
    if (thread) thread.scrollTop = thread.scrollHeight;
  }, [chat.length, busy]);

  // Opening the panel on an empty canvas leads with Generate; on a diagram,
  // with the chat.
  useEffect(() => {
    if (panelOpen) setCreateOpen(isBlankDoc(templateRef.current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelOpen]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // ── Selection ─────────────────────────────────────────────────────────────

  const onSelectionChange = useCallback(
    (params: OnSelectionChangeParams) => {
      setSelection(params.nodes.map((n) => n.id), params.edges.map((e) => e.id));
    },
    [setSelection],
  );

  // Report the selection to the host in template terms: zone nodes drop their
  // canvas prefix, a collapse-rerouted edge resolves to the document edge it
  // stands in for (deduped — several hidden edges can share one stand-in),
  // a ghost resolves to the document element it projects, and the boundary
  // frame is nothing at all. Keyed by content, not array identity, so hosts
  // aren't re-rendered by the no-op selection events React Flow emits while
  // dragging.
  const lastReported = useRef("");
  useEffect(() => {
    if (!onHostSelectionChange) return;
    const selection = documentSelection(selectedNodeIds, selectedEdgeIds);
    const key = JSON.stringify(selection);
    if (key === lastReported.current) return;
    lastReported.current = key;
    onHostSelectionChange(selection);
  }, [selectedNodeIds, selectedEdgeIds, onHostSelectionChange]);

  const singleSelected =
    selectedNodeIds.length === 1 ? nodes.find((n) => n.id === selectedNodeIds[0]) : undefined;
  /**
   * The card the side arrows stand off: one selected box, under the Cursor
   * tool, on a canvas that edits. A frame, a note and a loose end have no
   * "next box of the same kind", and a ghost stands for something that lives
   * elsewhere.
   */
  const quickAddFrom =
    !readOnly &&
    tool === "cursor" &&
    singleSelected?.type === "shape" &&
    !isGhostNodeId(singleSelected.id) &&
    !(singleSelected.data as DiagramNodeData).ghost
      ? singleSelected
      : undefined;
  /** The box a level is of, while its frame is what is picked: the box itself, for the form that edits it. */
  const openedNode = useMemo((): Node | null => {
    if (!singleSelected || !isBoundaryNodeId(singleSelected.id)) return null;
    const box = template.nodes.find((n) => n.id === documentNodeOf(singleSelected.id));
    if (!box) return null;
    const { id, parentId: _parent, x, y, w, h, ...data } = box;
    return { ...singleSelected, id, position: { x, y }, width: w, height: h, measured: { width: w, height: h }, data };
  }, [singleSelected, template]);
  /** The selected document nodes and connections, as React Flow holds them. */
  const selectedDocNodes = useMemo(
    () => selectedDocNodeIds.map((id) => nodes.find((n) => n.id === id)).filter((n): n is Node => !!n),
    // The id list is rebuilt from the selection on every render; its content
    // is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nodes, selectedDocNodeIds.join("\u0000")],
  );
  const selectedEdges = useMemo(
    () => selectedEdgeIds.map((id) => edges.find((e) => e.id === id)).filter((e): e is Edge => !!e),
    [edges, selectedEdgeIds],
  );
  /**
   * Authoritative zone membership comes from the derived template. React
   * Flow's copy can lag by a frame after a zone is dragged, since the
   * reassignment happens during derivation.
   */
  const zoneIdOf = useCallback(
    (id: string): string | null => template.nodes.find((n) => n.id === id)?.zoneId ?? null,
    [template],
  );
  // Zones share React Flow's node array but need their own inspector.
  const selectedZoneNode = singleSelected && isZoneNodeId(singleSelected.id) ? singleSelected : undefined;
  const selectedNode = singleSelected && !isZoneNodeId(singleSelected.id) ? singleSelected : undefined;
  const inspectorAbout = `${selectedNodeIds.join()}|${selectedEdgeIds.join()}`;
  const selectedEdge = selectedEdgeIds.length === 1 ? edges.find((e) => e.id === selectedEdgeIds[0]) : undefined;

  /**
   * The lines a straighten would actually change: those carrying hand-drawn
   * waypoints, narrowed to the selection when there IS one. Selecting nothing
   * means "the whole canvas", the same scope Tidy uses — and the count is
   * what the Arrange item disables on and says out loud, so the menu never
   * offers an action that would do nothing.
   */
  const routedEdgeIds = useMemo(() => {
    const routed = edges.filter((e) => !!(e.data as DiagramEdgeData | undefined)?.points?.length);
    const inSelection = routed.filter((e) => selectedEdgeIds.includes(e.id));
    return (selectedEdgeIds.length ? inSelection : routed).map((e) => e.id);
  }, [edges, selectedEdgeIds]);
  /** What a node is called, for the bar that says what a line joins. */
  const nodeLabelOf = (id: string): string =>
    ((nodes.find((n) => n.id === id)?.data as DiagramNodeData | undefined)?.label ?? id);
  const nodeKindOf = (id: string): string | undefined =>
    (nodes.find((n) => n.id === id)?.data as DiagramNodeData | undefined)?.kind as string | undefined;

  /** What the collapsed inspector pill says the selection is. */
  const inspectorSummary = ((): string => {
    if (multiSelected) {
      const parts = [
        [selectedDocNodes.length, "node"],
        [selectedZoneIds.length, "zone"],
        [selectedEdges.length, "connection"],
      ] as const;
      return parts
        .filter(([n]) => n > 0)
        .map(([n, word]) => `${n} ${word}${n === 1 ? "" : "s"}`)
        .join(" · ");
    }
    if (selectedZoneNode) {
      return (selectedZoneNode.data as unknown as ZoneNodeData).zone.label || "Zone";
    }
    if (selectedNode) return (selectedNode.data as DiagramNodeData).label || "Node";
    if (selectedEdge) {
      const label = (selectedEdge.data as DiagramEdgeData | undefined)?.label;
      return label || `${nodeLabelOf(selectedEdge.source)} → ${nodeLabelOf(selectedEdge.target)}`;
    }
    if (selectedNodeIds.length > 1) return `${selectedNodeIds.length} elements`;
    return "";
  })();

  /**
   * Turn a connection round.
   *
   * Everything that describes an END travels with it — the anchor, the field
   * reference, the cardinality, the head glyph — because they describe the box
   * that end touches, not the position in the tuple. A route drawn for the old
   * direction is dropped: it bent toward where the line used to go.
   */
  const swapEdgeEnds = useCallback(
    (ids: readonly string[]) => {
      if (readOnly || !ids.length) return;
      const targets = new Set(ids);
      setEdges((current) =>
        current.map((e) => {
          if (!targets.has(e.id) || isBundleEdge(e)) return e;
          const d = (e.data ?? {}) as DiagramEdgeData;
          const next: DiagramEdgeData = { ...d };
          [next.sourcePart, next.targetPart] = [d.targetPart, d.sourcePart];
          [next.start, next.end] = [d.end, d.start];
          [next.startField, next.endField] = [d.endField, d.startField];
          [next.startLabel, next.endLabel] = [d.endLabel, d.startLabel];
          [next.startHead, next.endHead] = [d.endHead, d.startHead];
          // What an end wears stays on the box it is at, and so do words kept there.
          [next.startBadge, next.endBadge] = [d.endBadge, d.startBadge];
          if (d.labelAlign) next.labelAlign = d.labelAlign === "start" ? "end" : "start";
          delete next.points;
          for (const key of ["sourcePart", "targetPart", "start", "end", "startField", "endField", "startLabel", "endLabel", "startHead", "endHead", "startBadge", "endBadge"] as const) {
            if (next[key] === undefined) delete next[key];
          }
          // A method's kind of line reads from its source to its target, so that much of it turns round.
          const turned = relationTurned(d, next, kindsAt(e.target, e.source), registry.relationKinds);
          return { ...e, source: e.target, target: e.source, data: (turned as DiagramEdgeData | undefined) ?? next };
        }),
      );
      commitLater();
    },
    [readOnly, setEdges, commitLater, kindsAt, registry],
  );

  /**
   * Drop the hand-drawn bends from connections, so they route themselves
   * again. `ids` names which lines; omit it for every line on the canvas.
   *
   * ONE `setEdges` and ONE commit for the whole set, so ⌘Z puts every route
   * back in a single step. A per-edge loop only looked like one entry because
   * identical snapshots collapse (see history.ts) — that is a coincidence of
   * batching, not a promise, and it stops being true the moment a straighten
   * is bundled with anything else. Returns how many lines actually changed,
   * which is what the toast reports and what disables the menu item.
   */
  const clearEdgeRoutes = useCallback(
    (ids?: readonly string[]): number => {
      if (readOnly) return 0;
      const only = ids ? new Set(ids) : null;
      const drop = new Set(
        flow
          .getEdges()
          .filter((e) => (!only || only.has(e.id)) && !!(e.data as DiagramEdgeData | undefined)?.points?.length)
          .map((e) => e.id),
      );
      if (!drop.size) return 0;
      setEdges((current) =>
        current.map((e) => {
          if (!drop.has(e.id)) return e;
          const data = { ...(e.data as DiagramEdgeData) };
          delete data.points;
          return { ...e, data };
        }),
      );
      commitLater();
      return drop.size;
    },
    [readOnly, flow, setEdges, commitLater],
  );

  /** The group one end of a line is in and the other is not, by its id here: what it can run straight out of. */
  const leavesGroup = (edge: Edge, which: "start" | "end"): string | undefined => {
    const drawn = flow.getNodes();
    const framesOf = drawnFrames(
      drawn.map((n) => ({ id: n.id, parentId: n.parentId, outside: (n.data as DiagramNodeData).outside })),
      (id) => (drawn.some((n) => n.id === id) ? { x: 0, y: 0, width: 0, height: 0 } : undefined),
    );
    const [own, other] = which === "start" ? [edge.source, edge.target] : [edge.target, edge.source];
    return wayOut("bottom", own, other, framesOf)?.frame;
  };

  // The rows the selected edge's ends could attach to. Read off the canvas,
  // so a field added a moment ago is already offered.
  const edgeEndFields = (endId: string | undefined): readonly NodeField[] =>
    (endId ? (nodes.find((n) => n.id === endId)?.data as DiagramNodeData | undefined)?.fields : undefined) ?? [];

  // ── Zones ─────────────────────────────────────────────────────────────────

  const zones = template.zones ?? [];
  const scenarioProviders = useMemo(() => templateProviders(template), [template]);
  const scenario = useMemo(() => activeScenario(template), [template]);

  /** Providers actually in use right now, with how many zones show each. */
  const legendRows = useMemo(() => {
    const counts = new Map<string, number>();
    for (const zone of zones) counts.set(zone.provider, (counts.get(zone.provider) ?? 0) + 1);
    return [...counts.entries()].map(([id, count]) => ({
      id,
      count,
      def: providerDef(registry, id),
    }));
  }, [zones, registry]);
  /**
   * The relationship kinds the DRAWN lines carry, with how many of each —
   * a data model's key, so a solid rose line with a diamond reads as
   * "composition" rather than as someone's colour choice. Counted over the
   * canvas's own edges rather than the document's: a folded group's inner
   * wiring is not on screen, and a chip's summarising re-route carries no
   * kind, so the key says what the eye can check — and what the export's
   * key says, which counts the same way. Registry order first, then any
   * kind the document names that nobody registered.
   */
  const relationRows = useMemo(() => {
    const counts = new Map<string, number>();
    for (const edge of viewEdges) {
      const relation = (edge.data as DiagramEdgeData | undefined)?.relation;
      // What a branch of a mind map says, its place says.
      if (!relation || edge.hidden || isBranch(relation)) continue;
      counts.set(relation, (counts.get(relation) ?? 0) + 1);
    }
    const ids = [
      ...everyRelation(registry).filter((id) => counts.has(id)),
      ...[...counts.keys()].filter((id) => !everyRelation(registry).includes(id)),
    ];
    return ids.map((id) => ({ id, count: counts.get(id)!, def: relationDef(registry, id) }));
  }, [viewEdges, registry]);
  /** The teams of an organisation chart, each in the colour its people are drawn in. */
  const teamRows = useMemo(() => {
    if (!template.nodes.some((n) => n.team && isTopicKind(n.kind))) return [];
    const drawn = new Set(viewNodes.flatMap((n) => (n.hidden ? [] : [n.id])));
    return teamKey(template.nodes, (id) => drawn.has(id));
  }, [template.nodes, viewNodes]);
  /** Whether the legend has anything to say on this canvas: it is drawn only then. */
  const legendHasRows = !!(
    symbols ||
    legendRows.length ||
    teamRows.length ||
    relationRows.length ||
    activePaths.length ||
    transientPaths.length ||
    criticalPaths.length ||
    anyTasks ||
    ruleLegend.length
  );
  cornersRef.current = { taken: [...(versionTag ? [versionTagPosition] : []), ...(minimap ? ["bottom-right"] : [])], top: roadmapAxis ? RULER_BAND : 0 };
  // The first fit is the canvas's own, before there is a legend to measure:
  // once there is, it is put where no box is, and the picture fitted beside it
  // if there is nowhere. One that comes later finds its corner and leaves the
  // view as the reader has it.
  const legendMet = useRef(false);
  useEffect(() => {
    if (!legendOn || !legendHasRows) return;
    const timer = window.setTimeout(() => {
      const first = !legendMet.current;
      legendMet.current = true;
      if (!placeLegend(flow.getViewport()) && first) fitPicture(0);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [legendOn, legendHasRows, flow, placeLegend, fitPicture]);

  /** An edit to the plan's dates as a whole: one undo step, and a line saying what it did. */
  const editPlan = useCallback(
    (edit: (doc: DiagramTemplate) => DiagramTemplate, said: string) => {
      if (readOnly) return;
      const next = edit(templateRef.current);
      if (next === templateRef.current) return;
      applyTemplate(next, { fit: false });
      showToast(said);
    },
    [readOnly, applyTemplate, showToast],
  );
  const keepBaseline = useCallback(() => editPlan((doc) => setBaseline(doc, { today }), "Baseline set: these are the dates the plan is measured against"), [editPlan, today]);
  const dropBaseline = useCallback(() => editPlan(clearBaseline, "Baseline cleared"), [editPlan]);
  const moveLaterTasks = useCallback(() => {
    const { moved } = moveLaterWork(templateRef.current);
    editPlan((doc) => moveLaterWork(doc).doc, `Moved ${moved.length === 1 ? "1 later task" : `${moved.length} later tasks`} along`);
  }, [editPlan]);

  const patchZone = useCallback(
    (zoneId: string, patch: Partial<DiagramZone>, options?: PatchOptions) => {
      if (readOnly) return;
      // Geometry patches go through the document so members scale with the
      // box — including provider-hidden members, which aren't in the store.
      if (patch.w != null || patch.h != null) {
        const doc = templateRef.current;
        const zone = doc.zones?.find((z) => z.id === zoneId);
        if (!zone) return;
        const before = { x: zone.x, y: zone.y, w: zone.w, h: zone.h };
        const after = {
          x: patch.x ?? zone.x,
          y: patch.y ?? zone.y,
          w: patch.w ?? zone.w,
          h: patch.h ?? zone.h,
        };
        const scaled = scaleZoneMembers(doc, zoneId, before, after, {
          containerKinds: registry.containerKinds,
          annotationKinds: registry.annotationKinds,
        });
        const { x: _x, y: _y, w: _w, h: _h, ...rest } = patch;
        const next = Object.keys(rest).length
          ? {
              ...scaled,
              zones: (scaled.zones ?? []).map((z) => (z.id === zoneId ? { ...z, ...rest } : z)),
            }
          : scaled;
        const rf = materializeTemplate(next);
        commit(rf.nodes as Node[], rf.edges as Edge[], next);
        return;
      }
      setNodes((current) =>
        current.map((n) => {
          if (n.id !== toZoneNodeId(zoneId)) return n;
          const zone = { ...(n.data as unknown as ZoneNodeData).zone, ...patch };
          return {
            ...n,
            data: { ...n.data, zone } as unknown as Node["data"],
          };
        }),
      );
      commitLater(typingRunKey("zone", zoneId, patch, options?.continuous));
    },
    [readOnly, setNodes, commitLater, registry, materializeTemplate, commit],
  );

  // ── Selection commands (keyboard-first, all also reachable from the UI) ───

  const selectAll = useCallback(() => {
    // On a box's own level, what is the level's own: the frame is the box, and
    // what stands round it from other levels can be picked, but deleting all of
    // this one is not a wish to take the box's lines off the level above.
    const elsewhere = (id: string) => isGhostNodeId(id) || isBoundaryNodeId(id);
    // What a crowded side folds is not in sight, and nothing is taken that can't be seen.
    setNodes((current) => current.map((n) => ({ ...n, selected: n.selectable !== false && !n.hidden && !elsewhere(n.id) })));
    setEdges((current) => current.map((e) => ({ ...e, selected: e.selectable !== false && !e.hidden && !elsewhere(e.source) && !elsewhere(e.target) })));
  }, [setNodes, setEdges]);

  /**
   * After a rubber band, take the lines whose BOTH ends were caught.
   *
   * React Flow's marquee selects nodes only, so "select this subgraph and copy
   * it" came back without any of its wiring — and a fragment carries only the
   * edges wholly inside it, so the paste arrived unconnected. An edge between
   * two selected boxes is unambiguously part of what was selected.
   */
  const selectEnclosedEdges = useCallback(() => {
    const chosen = new Set(flow.getNodes().filter((n) => n.selected).map((n) => n.id));
    if (chosen.size < 2) return;
    setEdges((current) =>
      current.map((e) =>
        !e.selected && chosen.has(e.source) && chosen.has(e.target) ? { ...e, selected: true } : e,
      ),
    );
  }, [flow, setEdges]);

  /** Drop the selection without touching anything else. What Escape means. */
  const clearSelection = useCallback(() => {
    setNodes((current) => (current.some((n) => n.selected) ? current.map((n) => ({ ...n, selected: false })) : current));
    setEdges((current) => (current.some((e) => e.selected) ? current.map((e) => ({ ...e, selected: false })) : current));
    // Said here too, not left to the canvas's report of it: while the
    // hierarchy is up there is no canvas to report it.
    setSelection([], []);
  }, [setNodes, setEdges, setSelection]);

  // ── Growing a mind map or a fishbone: use-tree-editing.ts ───────────────
  const trees = useTreeEditing({
    readOnly,
    registry,
    templateRef,
    focusRef: rfFocusRef,
    dateRef: timelineAtRef,
    canvasRef,
    flow,
    setNodes,
    setEdges,
    applyTemplate,
    asFolded,
    foldInView: useCallback((id: string, folded: boolean) => setTopicOverrides((was) => new Map(was).set(id, folded)), []),
    setRenamingId,
    showToast,
    undoKey: `${isMac() ? "⌘" : "Ctrl+"}Z`,
  });
  treesRef.current = trees;

  // ── Filling the sides of a box's own level: use-level-adding.ts ─────────
  const levelAdd = useLevelAdding({
    readOnly,
    registry,
    template,
    focusId,
    active: !activeDiffBase && !canvasAway,
    pickRef: levelPickRef,
    templateRef,
    focusStackRef,
    dateRef: timelineAtRef,
    freshNode,
    applyTemplate,
    allows: (line) => hostEvents.current.isValidConnection?.(line, templateRef.current) !== false,
    drillTo,
    fit: () => window.setTimeout(() => fitPicture(250), 60),
    clearSelection,
    setRenamingId,
    showToast,
  });
  addMoreRef.current = levelAdd.addMore;
  /** What a name typed beside a level's frame asks for besides itself (InlineName's `onMore`). */
  // Something picked that a crowded side folds, found or just added, opens the side: it can't be worked on unseen.
  useEffect(() => {
    if (!focusId || !selectedNodeIds.length) return;
    const picked = new Set(selectedNodeIds);
    const folded = nodes.filter((n) => n.hidden && picked.has(n.id)).map((n) => n.id);
    if (!folded.length) return;
    const sides = levelSides(template, focusId, levelOptions);
    for (const id of folded) {
      const side = sides.get(id);
      if (side) openLevelSide(side, true);
    }
    // The canvas was set before the side grew: go to it once it has its place.
    window.setTimeout(() => {
      const put = flow.getInternalNode(folded[0]!);
      if (put && !put.hidden) showBox(flow, canvasRef.current, { ...put.internals.positionAbsolute, width: put.measured?.width ?? 170, height: put.measured?.height ?? 40 });
    }, 160);
  }, [nodes, selectedNodeIds, focusId, template, levelOptions, openLevelSide, flow]);
  const addMoreLike = useCallback((id: string, name: string, names: string[]) => {
    const data = flow.getNode(id)?.data as DiagramNodeData | undefined;
    addMoreRef.current(id, names.length ? names : [data?.outside ? levelSideText(data.outside, functionLevelRef.current).fresh : name], { open: !names.length, renamed: name });
  }, [flow]);
  /** What stands where round the frame of the level on screen, for the controls that say so. */
  const besideFrame = useMemo(
    () => (focusId ? levelSides(template, focusId, levelOptions) : null),
    [template, focusId, levelOptions],
  );
  /** What a method numbers its boxes, by the ids on screen. The same map until a number changes: a drag never changes one. */
  const numbersSig = useMemo(() => JSON.stringify([...methodNumbers(template, registry.containerKinds)]), [template, registry.containerKinds]);
  const numbers = useMemo(
    () => new Map((JSON.parse(numbersSig) as Array<[string, string]>).flatMap(([id, number]) => [[id, number], [`${GHOST_NODE_PREFIX}${id}`, number]] as const)),
    [numbersSig],
  );
  /** The sides this level has: above the frame too, for an IDEF0 function. */
  const sidesHere = useMemo(() => (focusId ? levelSidesOf(template, focusId, levelOptions) : []), [template, focusId, levelOptions]);
  levelSidesRef.current = sidesHere;
  const functionLevel = isFunctionLevel(template, focusId);
  functionLevelRef.current = functionLevel;
  /** A side's one arrow is asked for: what stands there is picked, which shows the lines it stands for. */
  const pickSide = (side: LevelSide, adding: boolean) => {
    setNodes((current) => current.map((n) => ({ ...n, selected: besideFrame?.get(n.id) === side || (adding && !!n.selected) })));
    if (!adding) setEdges((current) => current.map((e) => (e.selected ? { ...e, selected: false } : e)));
  };
  /** Who is joined to the box and not on its level, by name. */
  const absent = useMemo(() => {
    if (!focusId || readOnly) return null;
    const { hidden, above } = levelAbsentees(template, focusId, levelOptions);
    const nameOf = new Map(template.nodes.map((n) => [n.id, n.label.trim() || (kindDef(registry, n.kind)?.label ?? n.id)]));
    const named = (ids: readonly string[]) => ids.map((id) => ({ id, label: nameOf.get(id) ?? id }));
    return { hidden: named(hidden), above: named(above) };
  }, [template, focusId, readOnly, levelOptions, registry]);
  /** Put elements from elsewhere on the level on screen, or take them off it and no more. */
  const showHere = (ids: readonly string[], shown: boolean) => {
    const focus = rfFocusRef.current;
    if (readOnly || !focus || !ids.length) return;
    const kinds = { containerKinds: registry.containerKinds, includeHidden: rfIncludesHiddenRef.current };
    const next = ids.reduce((doc, id) => showOnLevel(doc, focus, id, shown, kinds), templateRef.current);
    if (!applyTemplate(next, { fit: shown, ...(shown ? { select: { nodes: ids.map((id) => `${GHOST_NODE_PREFIX}${id}`) } } : {}) }) || shown) return;
    const nameOf = (id: string) => next.nodes.find((n) => n.id === id)?.label.trim() || "It";
    showToast(`${ids.length === 1 ? nameOf(ids[0]!) : `${ids.length} elements`} hidden on this level only. “Not shown”, at the top, brings ${ids.length === 1 ? "it" : "them"} back`);
  };
  const filledSides = useMemo(() => new Set(besideFrame?.values()), [besideFrame]);
  /** Stand things on a side of the level, or in the frame: one undo step, however many. */
  const putOnSide = (viewIds: readonly string[], side: LevelSide | null) => {
    const focus = rfFocusRef.current;
    if (readOnly || !focus) return;
    const kinds = { containerKinds: registry.containerKinds, includeHidden: rfIncludesHiddenRef.current };
    applyTemplate(viewIds.reduce((doc, id) => setLevelSide(doc, focus, id, side, kinds), templateRef.current), { fit: true, select: { nodes: [...viewIds] } });
  };
  /** Of what is picked, what has a place on the level on screen: a child of its box, or a neighbour from elsewhere. */
  const placedHere = (() => {
    if (!focusId || !selectedNodeIds.length) return [];
    const own = new Set(template.nodes.filter((n) => n.parentId === focusId).map((n) => n.id));
    return selectedNodeIds.filter((id) => (isGhostNodeId(id) ? besideFrame?.has(id) : own.has(id)));
  })();
  /** Where several of them stand, moved together. */
  const placeSeveral = () => {
    const places = new Set(placedHere.map((id) => besideFrame?.get(id) ?? null));
    const fromElsewhere = placedHere.filter(isGhostNodeId);
    return (
      <InspectorSection caption="On this level">
        <LevelPlaceControl sides={sidesHere} value={places.size === 1 ? [...places][0] : undefined} inside={!fromElsewhere.length} onPick={(side) => putOnSide(placedHere, side)} />
        {fromElsewhere.length ? (
          <button type="button" className="as-btn" title="Leave them out of this level. Their lines, and every other level, stay as they are" onClick={() => showHere(fromElsewhere.map(ghostSourceId), false)}>
            Hide {fromElsewhere.length === 1 ? "1 neighbour" : `${fromElsewhere.length} neighbours`} on this level
          </button>
        ) : null}
      </InspectorSection>
    );
  };
  /** Bring out what was only drawn beside a box's frame, to the level the box is on. */
  const showAbove = (id: string) => {
    if (readOnly) return;
    const shown = showOnLevelAbove(templateRef.current, id, { containerKinds: registry.containerKinds });
    if (!shown || !applyTemplate(shown.template, { fit: true, select: { nodes: [shown.viewId] } })) return;
    const nameOf = (nodeId: string) => shown.template.nodes.find((n) => n.id === nodeId)?.label.trim() || "It";
    showToast(`${nameOf(id)} now shows on the level above, joined to ${nameOf(rfFocusRef.current ?? "")}`);
  };

  const cutSelection = useCallback(async () => {
    if (readOnly) return;
    const fragment = await copySelection();
    if (fragment) deleteSelection();
  }, [readOnly, copySelection, deleteSelection]);

  /**
   * Move the selection by a fixed step.
   *
   * Deliberately ours rather than React Flow's built-in arrow handling: RF
   * nudges the one FOCUSED node, which is not the same set as the selection
   * and cannot move a multi-selection at all. `disableKeyboardA11y` turns its
   * version off so the two can't both fire and double the distance.
   */
  const nudgeSelection = useCallback(
    (dx: number, dy: number) => {
      if (readOnly) return;
      const ids = new Set(selectedNodeIds);
      if (!ids.size) return;
      // A mark on a box's edge slides along it; moved with its box, it goes where the box goes.
      const slid = (n: Node, all: Node[]): Node => {
        const { attached } = n.data as DiagramNodeData;
        if (!attached) return { ...n, position: { x: n.position.x + dx, y: n.position.y + dy } };
        const at = ids.has(attached.to) ? null : slidAlong(n, all, dx, dy);
        return at ? { ...n, data: { ...n.data, attached: at } } : n;
      };
      setNodes((current) =>
        current.map((n) =>
          ids.has(n.id) && !isNodeLocked(n)
            ? slid(n, current)
            : n,
        ),
      );
      commitLater(undefined, [...ids]);
    },
    [readOnly, selectedNodeIds, setNodes, commitLater],
  );

  const toggleLockSelection = useCallback(() => {
    if (readOnly || !selectedNodeIds.length) return;
    // One press makes the whole selection agree rather than flipping each node
    // independently — a half-locked selection is not a state anyone wants.
    const anyUnlocked = selectedNodeIds.some((id) => {
      const node = flow.getNode(id);
      return node && !isNodeLocked(node);
    });
    // One write for every node, so the press is one undo entry.
    patchNodes(
      selectedNodeIds.filter((id) => !isZoneNodeId(id)),
      { locked: anyUnlocked || undefined },
    );
    for (const id of selectedNodeIds) {
      if (isZoneNodeId(id)) patchZone(fromZoneNodeId(id), { locked: anyUnlocked || undefined });
    }
  }, [readOnly, selectedNodeIds, flow, patchNodes, patchZone]);

  /**
   * Restack a selected ZONE.
   *
   * Only zones have a stored `z`. A node's z-index is DERIVED from its nesting
   * depth into fixed painting bands (zones < containers < edges < leaves), so
   * "bring to front" on a node would either do nothing or break the invariant
   * that a container renders behind its own children. Zones are where the
   * command means something, so that is where it applies.
   */
  const restackZones = useCallback(
    (mode: "front" | "back" | "forward" | "backward") => {
      if (readOnly) return;
      const zoneIds = selectedNodeIds.filter(isZoneNodeId).map(fromZoneNodeId);
      if (!zoneIds.length) return;
      const all = templateRef.current.zones ?? [];
      const zs = all.map((z) => z.z ?? 0);
      const top = Math.max(0, ...zs);
      const bottom = Math.min(0, ...zs);
      for (const id of zoneIds) {
        const current = all.find((z) => z.id === id)?.z ?? 0;
        if (mode === "front" || mode === "back") {
          patchZone(id, { z: mode === "front" ? top + 1 : bottom - 1 });
          continue;
        }
        // One step is a SWAP with the neighbour, not a ±1 on z. Incrementing
        // would only tie with the zone above — and `zoneAt` breaks a tie by
        // array order, so the press would appear to do nothing.
        const forward = mode === "forward";
        const neighbours = all
          .filter((z) => z.id !== id && (forward ? (z.z ?? 0) > current : (z.z ?? 0) < current))
          .sort((a, b) => (forward ? (a.z ?? 0) - (b.z ?? 0) : (b.z ?? 0) - (a.z ?? 0)));
        const swap = neighbours[0];
        if (!swap) continue;
        patchZone(id, { z: swap.z ?? 0 });
        patchZone(swap.id, { z: current });
      }
    },
    [readOnly, selectedNodeIds, patchZone],
  );

  /** Padding between a new group's frame and the nodes it was drawn around. */
  const GROUP_PAD = { side: 24, top: 48 };

  /**
   * Wrap the selection in a new container.
   *
   * Grouping is real nesting here, not a selection set: the new node becomes
   * the children's `parentId`, so it drags them, collapses them, and drills
   * into them. Positions go from absolute to parent-relative in the same pass,
   * which is what `parentId` means in this schema.
   */
  const groupSelection = useCallback(() => {
    if (readOnly) return;
    // What stands beside a level's frame is not in it, and can't be framed there.
    const picked = selectedDocNodeIds.filter((id) => !(flow.getNode(id)?.data as DiagramNodeData | undefined)?.outside);
    // A topic is where its map puts it, so a frame goes round the whole of the map.
    const maps = picked.flatMap((id) => treeHolding(templateRef.current, id) ?? []);
    const ids = [...new Set([...picked, ...maps.flatMap((tree) => [tree.root, ...tree.parent.keys()])])];
    if (ids.length < 1) return;

    const boxes = ids
      .map((id) => {
        const internal = flow.getInternalNode(id);
        if (!internal) return null;
        return {
          id,
          x: internal.internals.positionAbsolute.x,
          y: internal.internals.positionAbsolute.y,
          w: (internal.measured?.width as number) ?? 170,
          h: (internal.measured?.height as number) ?? 76,
        };
      })
      .filter((b): b is NonNullable<typeof b> => b !== null);
    if (!boxes.length) return;

    // Only top-level members are re-parented: a node whose own parent is also
    // in the selection already travels with it, and re-parenting it here would
    // flatten the nesting the user built.
    const chosen = new Set(ids);
    const roots = boxes.filter((b) => {
      const parent = flow.getNode(b.id)?.parentId;
      return !parent || !chosen.has(parent);
    });
    if (!roots.length) return;

    const minX = Math.min(...roots.map((b) => b.x)) - GROUP_PAD.side;
    const minY = Math.min(...roots.map((b) => b.y)) - GROUP_PAD.top;
    const maxX = Math.max(...roots.map((b) => b.x + b.w)) + GROUP_PAD.side;
    const maxY = Math.max(...roots.map((b) => b.y + b.h)) + GROUP_PAD.side;

    const groupId = nextId("group");
    const groupNode: Node = {
      id: groupId,
      type: "group",
      position: { x: minX, y: minY },
      width: maxX - minX,
      height: maxY - minY,
      style: { width: maxX - minX, height: maxY - minY },
      zIndex: 0,
      selected: true,
      data: {
        label: "New Group",
        kind: "group",
        icon: "none",
        description: "",
        fontSize: DEFAULT_FONT_SIZE,
        ...(timelineAtRef.current ? { date: timelineAtRef.current } : {}),
      } satisfies DiagramNodeData,
    };

    const rootIds = new Set(roots.map((b) => b.id));
    setNodes((current) => {
      const next = current.map((n) => {
        if (!rootIds.has(n.id)) return { ...n, selected: false };
        const box = roots.find((b) => b.id === n.id)!;
        return {
          ...n,
          parentId: groupId,
          // Absolute → parent-relative, which is what the child now stores.
          position: { x: box.x - minX, y: box.y - minY },
          selected: false,
        };
      });
      // React Flow requires a parent to appear before its children.
      return sortByDepth([...next, groupNode]);
    });
    pickAdded(groupId);
    commitLater();
    // Under the document's fold the new frame would close over its members —
    // the one thing a person wrapping a selection did not ask for. The
    // rebuild lifts the fold instead (see the rebuild effect); the toolbar
    // toggle restores it.
    showToast(
      `Grouped ${roots.length} node${roots.length === 1 ? "" : "s"}${
        documentFolds() ? " — group contents shown" : ""
      }`,
    );
  }, [readOnly, selectedNodeIds, flow, setNodes, pickAdded, commitLater, documentFolds, showToast]);

  /** Unwrap: children go back to the group's own parent, the frame is removed. */
  const ungroupSelection = useCallback(() => {
    if (readOnly) return;
    const groupIds = selectedDocNodeIds.filter((id) => {
      const node = flow.getNode(id);
      return node && kindDef(registry, (node.data as DiagramNodeData).kind).container;
    });
    if (!groupIds.length) return;

    // Through the document: a shut container's contents aren't on the canvas,
    // and what isn't there would read as deleted.
    const { template: next, freed } = ungroup(templateRef.current, groupIds, { containerKinds: registry.containerKinds });
    if (!applyTemplate(next, { fit: false, select: { nodes: freed } })) return;
    showToast(`Ungrouped ${groupIds.length} container${groupIds.length === 1 ? "" : "s"}`);
  }, [readOnly, selectedDocNodeIds, flow, registry, applyTemplate, showToast]);

  // ── Nesting: moving contents between C4 levels ────────────────────────────
  //
  // Both directions are pure document transforms (contract/nesting.ts) that
  // only change a node's KIND and geometry — which is enough, because "renders
  // inside the frame" versus "is a level deeper" is decided by nothing else.
  // They go through `applyTemplate` rather than `setNodes`: this changes which
  // nodes exist on the canvas, so the whole document is the honest unit, and
  // one undo entry covers the restructure. `fit: false` keeps the viewport
  // where the user left it.

  /** The dialog's subject, or null when it is closed. */
  const [pendingNest, setPendingNest] = useState<{
    id: string;
    label: string;
    count: number;
    mode: "nest" | "inline";
  } | null>(null);

  const runNesting = useCallback(
    (kind: string) => {
      const pending = pendingNest;
      setPendingNest(null);
      if (!pending || readOnly) return;
      const opts = { containerKinds: registry.containerKinds };
      const next =
        pending.mode === "nest"
          ? nestContents(templateRef.current, pending.id, {
              ...opts,
              kind,
              icon: kindDef(registry, kind).icon,
            })
          : inlineContents(templateRef.current, pending.id, opts);
      if (next === templateRef.current) return;
      applyTemplate(next, { fit: false });
      const nodes = `${pending.count} node${pending.count === 1 ? "" : "s"}`;
      showToast(
        pending.mode === "nest"
          ? `Nested ${nodes} a level deeper`
          : `Brought ${nodes} back to this level`,
      );
    },
    [pendingNest, readOnly, registry, applyTemplate, showToast],
  );

  /**
   * Draw a box open with what is in it on this canvas, or closed again as its
   * card. An element with a frame of its own goes both ways and opens empty,
   * to be filled; any other box opens as a group when it has something in it.
   * A group that isn't an element has no card to go back to: it asks which.
   */
  const toggleOpen = useCallback(
    (id: string) => {
      const node = templateRef.current.nodes.find((n) => n.id === id);
      if (!node || readOnly || node.locked) return;
      const opts = { containerKinds: registry.containerKinds };
      const count = templateRef.current.nodes.filter((n) => n.parentId === id && !n.outside).length;
      const name = node.label.trim() || kindDef(registry, node.kind).label;
      if (kindDef(registry, node.kind).container) {
        const closed = closeToCard(templateRef.current, id, opts);
        if (closed) {
          if (applyTemplate(closed.template, { fit: false, select: { nodes: [id] } })) showToast(`Closed ${name}${count ? `, with ${count} inside` : ""}`);
        } else if (count) setPendingNest({ id, label: node.label, count, mode: "nest" });
        return;
      }
      const opened = openInPlace(templateRef.current, id, opts);
      if (!opened) return;
      if (applyTemplate(opened.template, { fit: false, select: { nodes: [id] } })) showToast(count ? `Opened ${name}` : `Opened ${name}: drop its parts in it`);
    },
    [readOnly, registry, applyTemplate, showToast],
  );
  toggleOpenRef.current = toggleOpen;

  /** A chart's columns and rows, from its own names on the canvas and from the inspector. */
  const changeChartBands = useCallback(
    (chartId: string, which: "x" | "y", change: BandChange) => {
      const chart = templateRef.current.nodes.find((n) => n.id === chartId);
      if (readOnly || !chart || chart.locked) return;
      const next = changeBands(templateRef.current, chartId, which, change);
      if (next) applyTemplate(next, { fit: false, select: { nodes: [chartId] } });
    },
    [readOnly, applyTemplate],
  );
  changeChartBandsRef.current = changeChartBands;

  /** The four lanes of a Wardley map drawn before there were charts, and that map as a chart. */
  const lanesMap = useMemo(() => (readOnly ? undefined : wardleyLanes(template)), [readOnly, template]);
  const lanesToChart = useCallback(() => {
    const next = chartFromLanes(templateRef.current);
    if (!next) return;
    const had = new Set(templateRef.current.nodes.map((n) => n.id));
    if (applyTemplate(next, { select: { nodes: next.nodes.filter((n) => !had.has(n.id)).map((n) => n.id) } })) showToast("Now a chart: drag a component, or type how evolved and how visible it is");
  }, [applyTemplate, showToast]);

  /** What the selected box's menu can put on its edge: what can come up while a step runs, or a port. */
  const edgeMarks = (() => {
    const kind = selectedDocNodeIds.length === 1 ? (template.nodes.find((n) => n.id === selectedDocNodeIds[0])?.kind as string | undefined) : undefined;
    const events = !!kind && TAKES_MARKS.includes(cardKindOf(kind) ?? kind);
    const port = portOn(kind);
    return events || port ? { events, port } : null;
  })();

  // ── Keyboard ──────────────────────────────────────────────────────────────
  //
  // One window-level handler owns every binding, so precedence is readable top
  // to bottom instead of scattered across elements. Conventions follow
  // Excalidraw wherever this editor has the same concept; the three places
  // they could not, and why, are commented at the point of divergence.

  /** Any dialog is up, so the canvas is not what the keyboard is aimed at. */
  const modalOpen = welcomeOpen || reading.asking || numbersIn.asking || !!pendingReplace || !!pendingExport || !!pendingNest || !!fieldGrid || capacityOpen || htmlSettingsOpen || !!askingArrange || shortcutsOpen || !!linksFor;

  /** Whether a keystroke on `window` was meant for THIS editor — see keys.ts. */
  const ownsKeyboard = useCallback((): boolean => ownsKeyboardOf(rootRef.current, studioId), [studioId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();

      // Something on the way here already answered the key — a menu walking
      // its rows, a control of the host's own — and said so. Acting on it as
      // well moved the selected node while the arrows walked a menu. Chords
      // are exempt: a host can see one before any listener of the page does
      // (VS Code's webview listens first, and prevents the chords it handles
      // itself), and the editor may still be the one that has to act on it.
      if (event.defaultPrevented && !mod) return;

      // A dialog owns the keyboard while it is up. Without this, N inserts a
      // node behind the welcome modal, Delete removes the very group a Nesting
      // dialog is about to convert, and ⌘V pastes a fragment straight past the
      // paste box's own name field and lint. Escape still reaches the modal —
      // it registers its own capture listener — so this only silences the
      // shortcuts that would act on a canvas nobody can see.
      if (modalOpen) return;

      // A few chords belong to the application rather than to whatever has
      // focus, and are handled BEFORE the typing guard: "rename the node, hit
      // ⌘S" is the most natural sequence here, and standing down would hand
      // the key to the browser's Save-Page dialog.
      // (Excalidraw spends ⌘K on links; here search is both older and more
      //  valuable, so links take ⌘⇧K instead.)
      // Only while there is a search box to go to: with it hidden
      // (`controls.search`), ⌘K is the host page's key.
      if (mod && key === "k" && !event.shiftKey && searchInputRef.current) {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (mod && event.shiftKey && key === "k") {
        event.preventDefault();
        linkInputRef.current?.focus();
        linkInputRef.current?.select();
        return;
      }
      if (mod && event.shiftKey && key === "s" && onSaveFileAs) {
        event.preventDefault();
        onSaveFileAs();
        return;
      }
      if (mod && key === "s" && onSave) {
        event.preventDefault();
        void handleSave();
        return;
      }
      // The canvas is covered while a larger diagram is arranged. Saving isn't
      // held up by that: what there is gets saved.
      if (arranging) return;
      if (isTypingTarget(event.target, event)) return;

      // Everything below acts on the canvas, so it only applies while the
      // pointer or focus is actually in this editor. Two studios on one page
      // both answering Delete — or one answering it while the user is working
      // in the host's own UI — is the same class of bug as the modal case.
      if (!ownsKeyboard()) return;

      // The arrows on a slider, Enter on a button: the control with focus
      // answers these itself (see controlOwnsKey).
      if (controlOwnsKey(event.target, event)) return;

      // Compare shows a diff rather than the document, so shortcuts that would
      // edit what the user cannot see are blocked. Timeline mode is NOT in
      // this list: it shows the real canvas, and editing it is the point.
      // The hierarchy view is the same: a picture of the level, with the
      // selection the canvas had still held behind it.
      // Nor while an element is being chosen: there every click is an answer.
      const editing = !readOnly && !activeDiffBase && !hierarchyOnRef.current && !hotspotsOnRef.current && !levelPickRef.current;

      // ── Building in the hierarchy: what is picked there is the selection,
      //    and these keys act on it as the hierarchy reads it. ──
      if (hierarchyOnRef.current && !activeDiffBase && hierarchyBuildRef.current.handleKey(event, mod)) return;
      if (
        (activeDiffBase || hierarchyOnRef.current || hotspotsOnRef.current) &&
        (event.key === "Delete" ||
          event.key === "Backspace" ||
          (mod && ["c", "v", "d", "x", "g", "a"].includes(key)))
      ) {
        return;
      }

      // ── History. Not while read-only: the only steps in it are the host's
      //    own changes, and stepping one back sent the old document out
      //    through onChange from an editor that may not edit. ──
      if (mod && key === "z") {
        event.preventDefault();
        if (readOnly) return;
        if (event.shiftKey) redoStep();
        else undoStep();
        return;
      }
      if (mod && key === "y") {
        event.preventDefault();
        if (readOnly) return;
        redoStep();
        return;
      }

      // ── Clipboard ──
      if (mod && key === "c") {
        // With nothing selected there is no fragment to copy, so the browser's
        // own copy must be left alone — otherwise text selected anywhere else
        // on the host page cannot be copied while this editor is mounted.
        if (!selectedNodeIds.length && !selectedEdgeIds.length) return;
        // Otherwise suppress it: the native copy races the async clipboard
        // write in copySelection and lands the DOM text selection on the
        // clipboard instead of the fragment.
        event.preventDefault();
        void copySelection();
        return;
      }
      if (mod && key === "v") {
        event.preventDefault();
        void pasteClipboard();
        return;
      }
      if (mod && key === "x") {
        event.preventDefault();
        void cutSelection();
        return;
      }
      if (mod && key === "d") {
        event.preventDefault();
        void duplicateSelection();
        return;
      }
      if (mod && key === "a") {
        event.preventDefault();
        selectAll();
        return;
      }

      // ── Structure ──
      if (mod && key === "g") {
        event.preventDefault();
        if (event.shiftKey) ungroupSelection();
        else groupSelection();
        return;
      }
      // Lock and restack edit the document, so compare — which shows a diff
      // of it, not it — leaves them alone like the clipboard keys above.
      if (mod && event.shiftKey && key === "l") {
        event.preventDefault();
        if (editing) toggleLockSelection();
        return;
      }
      if (mod && event.shiftKey && key === "e" && ui.export) {
        event.preventDefault();
        void runExport("png");
        return;
      }
      // Only zones carry a stored z — see restackZones for why nodes cannot.
      if (mod && (event.key === "]" || event.key === "[")) {
        event.preventDefault();
        if (!editing) return;
        const forward = event.key === "]";
        restackZones(
          event.shiftKey ? (forward ? "front" : "back") : forward ? "forward" : "backward",
        );
        return;
      }

      // ── View ──
      if (mod && (event.key === "=" || event.key === "+")) {
        event.preventDefault();
        void flow.zoomIn({ duration: 120 });
        return;
      }
      if (mod && event.key === "-") {
        event.preventDefault();
        void flow.zoomOut({ duration: 120 });
        return;
      }
      if (mod && event.key === "0") {
        event.preventDefault();
        void flow.zoomTo(1, { duration: 120 });
        return;
      }
      if (mod && event.key === "'") {
        event.preventDefault();
        setSnapEnabled((on) => !on);
        return;
      }
      // Matched on `code`, not `key`: ⇧1 produces "!" on a US layout and
      // something else on most others, but the physical key is Digit1 everywhere.
      if (event.shiftKey && !mod && event.code === "Digit1") {
        event.preventDefault();
        fitPicture(300);
        return;
      }
      if (event.shiftKey && !mod && event.code === "Digit2") {
        event.preventDefault();
        const nodes = selectedNodeIds.map((id) => ({ id }));
        if (nodes.length) void flow.fitView({ nodes, padding: FIT_MARGIN_WIDE, duration: 300 });
        return;
      }
      if (event.key === "?" && ui.hints) {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }

      // ── Tools. Single letters, and above the read-only guard: which tool is
      //    active changes how you READ the canvas, not what is in it. ──
      if (!mod && !event.altKey) {
        const pick: Record<string, CanvasTool> = { v: "cursor", m: "select", h: "pan" };
        if (pick[key]) {
          event.preventDefault();
          setTool(pick[key]!);
          setToolsOpen(false);
          return;
        }
      }

      // ── A topic picked: Tab, Enter and the arrows grow and walk its map ──
      if (!activeDiffBase && !hierarchyOnRef.current && !hotspotsOnRef.current && !selectedEdgeIds.length && treesRef.current?.handleKey(event, selectedNodeIds, editing)) return;

      // ── Rename the selection in place — on the hierarchy's cell, too ──
      if (
        (editing || (hierarchyOnRef.current && !readOnly && !activeDiffBase)) &&
        !mod &&
        (event.key === "F2" || event.key === "Enter") &&
        selectedNodeIds.length === 1 &&
        !selectedEdgeIds.length
      ) {
        const id = selectedNodeIds[0]!;
        if (!isGhostNodeId(id)) {
          event.preventDefault();
          setRenamingId(id);
          return;
        }
      }

      // ── Build the hierarchy from the keyboard: ⌥ and an arrow adds a box
      //    above, below or beside the picked one, as its handles do. ──
      const hierarchyPlace = (
        { ArrowUp: "above", ArrowDown: "below", ArrowLeft: "left", ArrowRight: "right" } as Record<string, HierarchyAddPlace | undefined>
      )[event.key];
      if (
        hierarchyOnRef.current &&
        hierarchyPlace &&
        event.altKey &&
        !mod &&
        !readOnly &&
        !activeDiffBase &&
        selectedNodeIds.length === 1 &&
        !selectedEdgeIds.length
      ) {
        event.preventDefault();
        hierarchyBuildRef.current.add(selectedNodeIds[0]!, hierarchyPlace);
        return;
      }

      // ── Insert. Single letters, so they must not fire with a modifier. ──
      if (editing && !mod && !event.altKey) {
        const insert: Record<string, () => void> = {
          n: () => addNode("service"),
          g: () => addNode("group"),
          t: () => addNode("text"),
          z: () => addZone(),
          // What is inside the selected box, here or a level down.
          ...(selectedDocNodeIds.length === 1 ? { o: () => toggleOpen(selectedDocNodeIds[0]!) } : {}),
        };
        if (insert[key]) {
          event.preventDefault();
          insert[key]();
          return;
        }
      }

      // ── Arrows. Three-way contention, resolved by what is selected: ──
      //  * a selection  → nudge it (React Flow's own arrow handling is off,
      //                   see nudgeSelection);
      //  * nothing, but scrubbing → walk the timeline stop to stop.
      if (event.key.startsWith("Arrow")) {
        const step = event.shiftKey ? 10 : 1;
        const [dx, dy] =
          event.key === "ArrowLeft" ? [-step, 0]
          : event.key === "ArrowRight" ? [step, 0]
          : event.key === "ArrowUp" ? [0, -step]
          : [0, step];

        if (selectedNodeIds.length) {
          event.preventDefault();
          // Not while read-only, nor in compare, which draws the diff: the
          // selection it would move is not on screen.
          if (!editing) return;
          if (mod && event.shiftKey) {
            // ⌘⇧arrow aligns instead of moving, as Excalidraw does.
            alignSelection(
              event.key === "ArrowLeft" ? "left"
              : event.key === "ArrowRight" ? "right"
              : event.key === "ArrowUp" ? "top"
              : "bottom",
            );
          } else {
            nudgeSelection(dx, dy);
          }
          return;
        }
        if (
          timelineActive &&
          !selectedEdgeIds.length &&
          (event.key === "ArrowLeft" || event.key === "ArrowRight")
        ) {
          event.preventDefault();
          stepTimelineStop(event.key === "ArrowRight" ? 1 : -1);
          return;
        }
        return;
      }

      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        deleteSelection();
        return;
      }
      if (event.key === "Escape") {
        // One thing per press, outermost first. Closing every panel at once
        // meant dismissing the shortcuts sheet also threw away the timeline
        // cursor you had scrubbed to; and jumping straight to drill-out meant
        // Escape with a node selected left the level instead of doing the one
        // thing Escape means everywhere else.
        if (toolsOpen) {
          setToolsOpen(false);
          return;
        }
        if (openMenu !== null) {
          setOpenMenu(null);
          return;
        }
        if (levelPickRef.current) {
          levelAdd.leave();
          return;
        }
        if (coverageOpen) {
          setCoverageOpen(false);
          return;
        }
        if (usageOpen) {
          setUsageOpen(false);
          return;
        }
        if (analysis.state) {
          closeAnalysis();
          return;
        }
        // The references panel and the marks it came with are one thing: a
        // way out of the panel is a way out of the marks.
        if (refPanel) {
          closeRefPanel();
          return;
        }
        if (pathPanelOpen) {
          setPathPanelOpen(false);
          return;
        }
        if (panelOpen) {
          setPanelOpen(false);
          return;
        }
        // Back to the arrow, before dropping the selection: outermost first
        // puts a mode of the canvas inside the panels and outside the
        // selection, and a stuck tool is the likelier thing to be undoing.
        if (tool !== "cursor") {
          setTool("cursor");
          return;
        }
        // Row and table marks — a shown reference, a followed one, a search
        // hit — are a mode of the canvas too, and the one a reader most
        // wants a way out of: Escape lifts them before it touches the
        // selection they were left around.
        if (highlightFieldsRef.current.size) {
          setHighlightFields(NO_FIELDS);
          return;
        }
        if (selectedNodeIds.length || selectedEdgeIds.length) {
          clearSelection();
          return;
        }
        // What is left lighting or dimming the canvas — a lit path, a
        // person's focus, a task or tag filter: the panels that do it went
        // above, so this is the view state with no panel to close. It goes
        // before the timeline and the level, which have strips of their own
        // saying where the reader is.
        if (clearHighlightsRef.current()) return;
        if (timelineCursor !== null) {
          setTimelineCursor(null);
          return;
        }
        // In the hierarchy view: the ring a search left, then a fold, then the level.
        if (hierarchyOnRef.current && hierarchyMarkRef.current) {
          setHierarchyMark(null);
          return;
        }
        if (hierarchyOnRef.current && hierarchyBelowRef.current.length) {
          setHierarchyBelow(hierarchyBelowRef.current.slice(0, -1));
          return;
        }
        if (focusStackRef.current.length) drillOut();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui.hints, undoStep, redoStep, deleteSelection, onSave, onSaveFileAs, template, copySelection, pasteClipboard, duplicateSelection, cutSelection, selectAll, clearSelection, nudgeSelection, alignSelection, groupSelection, ungroupSelection, toggleLockSelection, restackZones, runExport, addNode, addZone, flow, readOnly, activeDiffBase, timelineActive, stepTimelineStop, selectedNodeIds, selectedEdgeIds, openMenu, panelOpen, pathPanelOpen, refPanel, closeRefPanel, coverageOpen, usageOpen, analysis.state, closeAnalysis, timelineCursor, drillOut, modalOpen, arranging, ownsKeyboard, handleSave, tool, toolsOpen, ui.export]);

  // ── Zone resize gesture ───────────────────────────────────────────────────
  //
  // Membership is captured at resize START: the per-frame derive re-judges
  // membership against the mid-drag box, so a shrink would strip the very
  // members the scale is meant to move, and a grow would enrol bystanders
  // that must not be scaled by after/before.
  const zoneScaleRef = useRef<{ zoneId: string; before: ZoneBox; memberIds: string[] } | null>(
    null,
  );

  const beginZoneResize = useCallback((zoneId: string, before: ZoneBox) => {
    const memberIds = templateRef.current.nodes
      .filter((n) => n.zoneId === zoneId && !n.parentId)
      .map((n) => n.id);
    zoneScaleRef.current = { zoneId, before, memberIds };
  }, []);

  const endZoneResize = useCallback(
    (zoneId: string, after: ZoneBox) => {
      const gesture = zoneScaleRef.current;
      zoneScaleRef.current = null;
      // Freshest store state, same reason commitLater defers.
      queueMicrotask(() => {
        const currentNodes = flow.getNodes();
        const currentEdges = flow.getEdges();
        const doc = deriveTemplate(currentNodes, currentEdges);
        if (!gesture || gesture.zoneId !== zoneId) {
          commit(currentNodes, currentEdges, doc);
          return;
        }
        const next = scaleZoneMembers(doc, zoneId, gesture.before, after, {
          memberIds: gesture.memberIds,
          containerKinds: registry.containerKinds,
          annotationKinds: registry.annotationKinds,
        });
        if (next === doc) {
          // Memberless zone — today's behavior, one plain commit.
          commit(currentNodes, currentEdges, doc);
          return;
        }
        const rf = materializeTemplate(next);
        commit(rf.nodes as Node[], rf.edges as Edge[], next);
      });
    },
    [flow, deriveTemplate, commit, registry, materializeTemplate],
  );

  // ── Slots ─────────────────────────────────────────────────────────────────

  /** How many field records the single selected node has — the grid's openers show it. */
  const selectedFieldCount = useMemo(() => {
    if (selectedNodeIds.length !== 1) return 0;
    const node = template.nodes.find((n) => n.id === documentNodeOf(selectedNodeIds[0]!));
    return node ? fieldRecords(node, template).length : 0;
  }, [selectedNodeIds, template]);

  const slotContext: StudioSlotContext = useMemo(
    () => ({
      template,
      registry,
      setTemplate: (next) => applyTemplate(next, { fit: false }),
      focus: focusStack,
      drillTo: drillToLevel,
      activePaths: activePathIds,
      setActivePaths,
      pins,
      setPins,
      coverageKeys,
      setCoverageKeys,
      usageKeys,
      setUsageKeys,
    }),
    [template, registry, applyTemplate, focusStack, drillToLevel, activePathIds, setActivePaths, pins, setPins, coverageKeys, setCoverageKeys, usageKeys, setUsageKeys],
  );
  const renderSlot = (slot: ArchitectureStudioProps["toolbarExtras"]) =>
    typeof slot === "function" ? slot(slotContext) : slot;

  // ── Render ────────────────────────────────────────────────────────────────

  // Direct-child counts, identity-stabilized on the parent LINKS rather than
  // the template object — a drag that changes only coordinates must not
  // re-render every memoized node card.
  const childCountsSig = useMemo(
    () => template.nodes.map((n) => `${n.id}→${n.parentId ?? ""}`).join("|"),
    [template],
  );
  const childCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const part of childCountsSig ? childCountsSig.split("|") : []) {
      const parent = part.slice(part.indexOf("→") + 1);
      if (parent) counts.set(parent, (counts.get(parent) ?? 0) + 1);
    }
    return counts;
  }, [childCountsSig]);

  // Which side each glyph's name stands on, stabilized like the counts above:
  // a drag changes the template on every frame and almost never this. Inside a
  // box they are the level's own lines, and the marks round it are on it too.
  const captionSig = useMemo(() => {
    if (!template.nodes.some((n) => isGlyphKind(n.kind as string))) return "";
    const shown = focusId ? levelShown(template, focusId) : template;
    return [...captionSides(shown)].map(([id, side]) => `${side}:${id}`).join("|");
  }, [template, focusId, levelShown]);
  const captionSideOf = useMemo(() => {
    const sides = new Map<string, CaptionSide>();
    for (const part of captionSig ? captionSig.split("|") : []) {
      const cut = part.indexOf(":");
      sides.set(part.slice(cut + 1), part.slice(0, cut) as CaptionSide);
    }
    return sides;
  }, [captionSig]);

  /**
   * The document tables a multi-selection stands for, for the menu's pin
   * items: ghosts resolved to their tables, frames and zones left out, and a
   * group holding children left out — a route runs between tables, and a
   * pin on the group around them would search from nothing.
   */
  const selectedTables = useMemo(() => {
    if (selectedNodeIds.length < 2) return [];
    const known = new Set(template.nodes.map((n) => n.id));
    const out: string[] = [];
    for (const raw of selectedNodeIds) {
      if (isZoneNodeId(raw) || isBoundaryNodeId(raw)) continue;
      const id = documentNodeOf(raw);
      if (!known.has(id) || out.includes(id) || (childCounts.get(id) ?? 0) > 0) continue;
      out.push(id);
    }
    return out;
  }, [selectedNodeIds, template, childCounts]);

  /**
   * The keys the node menu's "Show references" counts, for the one table it
   * is open on. Memoised on structure like the panel's own list: a large
   * model makes this a full pass over every table's data, and the menu
   * would otherwise pay it again on every re-render while it is open.
   */
  const menuRefSubject =
    contextMenu?.kind === "node" && selectedNodeIds.length === 1 && selectedFieldCount
      ? documentNodeOf(selectedNodeIds[0]!)
      : null;
  const menuRefs = useMemo(
    () => (menuRefSubject ? keyReferences(templateRef.current, { nodeId: menuRefSubject }) : null),
    // `structureSig` stands in for the template on purpose (see the routes memo).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [menuRefSubject, structureSig],
  );

  /**
   * What the selected node affords about nesting, or nothing. A container
   * with contents can push them a level deeper; a card that already has
   * contents can bring them back. A node with no children affords neither —
   * there is nothing to move either way.
   */
  const nesting = useMemo(() => {
    if (readOnly || !selectedNode || isGhostNodeId(selectedNode.id)) return null;
    const count = childCounts.get(selectedNode.id) ?? 0;
    const data = selectedNode.data as DiagramNodeData;
    // An element with a frame of its own opens and closes as itself, with nothing to ask.
    const own = !!(frameKindOf(data.kind) ?? cardKindOf(data.kind));
    if (!count && !own) return null;
    return {
      id: selectedNode.id,
      label: data.label,
      count,
      mode: kindDef(registry, data.kind).container ? ("nest" as const) : ("inline" as const),
      own,
    };
  }, [readOnly, selectedNode, childCounts, registry]);

  const focusContext = useMemo(
    () => (focusId ? { id: focusId, depth: focusStack.length } : null),
    [focusId, focusStack.length],
  );

  // The host's rows for the open right-click menu — asked while it is open,
  // against the selection the menu acts on.
  const hostMenuItems: StudioMenuItem[] =
    contextMenu && contextMenu.kind !== "field" && contextMenuItems
      ? (contextMenuItems({
          kind: contextMenu.kind,
          selection: documentSelection(selectedNodeIds, selectedEdgeIds),
          template,
        }) ?? [])
      : [];

  // While something is chosen for a level, whatever can't be steps back, and
  // the box it is chosen for stands out.
  const { pick: levelPick, choices: levelChoices } = levelAdd;
  const pickDims = useMemo(
    () => (levelPick && levelChoices ? keptOnCanvas(new Set([...levelChoices, levelPick.focus]), canvasReps) : null),
    [levelPick, levelChoices, canvasReps],
  );
  const canvasNodes = useMemo(
    () => (levelPick ? viewNodes.map((n) => (n.id === levelPick.focus ? { ...n, className: `${n.className ?? ""} as-node--pickfrom`.trim() } : n)) : viewNodes),
    [levelPick, viewNodes],
  );

  /** The frame of the level on screen while there is nothing in it. */
  const emptyFrame =
    focusId && !activeDiffBase && !nodes.some((n) => !isBoundaryNodeId(n.id) && !isGhostNodeId(n.id) && (n.data as DiagramNodeData).outside === undefined)
      ? nodes.find((n) => isBoundaryNodeId(n.id))
      : undefined;

  const studioContext = useMemo(
    () => ({
      registry,
      readOnly,
      mode: studioMode,
      tagFilter,
      showTeams,
      showAssignees: assigneesShown,
      showThreats: threatsShown,
      fitNames,
      gated: taskGraph?.gated,
      openLinks: setLinksFor,
      currentUser,
      fieldLabelOf,
      showLinks,
      requestCommit: commitLater,
      beginZoneResize,
      endZoneResize,
      navigateFile: onNavigateFile,
      focus: focusContext,
      drillInto,
      toggleOpen: (id: string) => toggleOpenRef.current(id),
      changeChartBands: (chartId: string, which: "x" | "y", change: BandChange) => changeChartBandsRef.current(chartId, which, change),
      addOnChart,
      navigateToNode,
      childCounts,
      captionSides: captionSideOf,
      numbers,
      renamingId,
      setRenamingId,
      addMoreLike: focusId && !readOnly ? addMoreLike : undefined,
      openLevelSide,
      topics: readOnly ? undefined : trees,
      foldTopic: trees.fold,
      showToast,
      // No menu to open leaves a row inert: a click selects its table and a
      // right-click is the browser's, as on any other part of the card.
      onFieldClick: ui.contextMenu ? openFieldMenu : undefined,
      pinnedFields,
      highlightFields: shownHighlights,
      dimmedIds: pickDims ?? dimmedIds,
      domainTint: analysis.tint,
      blockedIds,
      taskStates: sharedTaskStates,
      nodeDecorations,
      taskLabelOf,
      assigneeColorOf,
      personPreview,
      personFocus,
      overdueIds: taskGraph?.overdue,
      stretchDates,
      ruled: ruledByDate,
      reachedIds: taskGraph?.reached,
      rollups: taskGraph?.rollups,
      taskFilterIds,
      today,
      notation,
      sharedEnds,
      ruleStyles: ruleMatches.nodes,
      ruleEdgeStyles: ruleMatches.edges,
      resizeIcons,
    }),
    [resizeIcons, registry, readOnly, studioMode, tagFilter, showTeams, assigneesShown, threatsShown, fitNames, showLinks, commitLater, beginZoneResize, endZoneResize, onNavigateFile, focusContext, drillInto, navigateToNode, childCounts, captionSideOf, numbers, renamingId, addMoreLike, openLevelSide, trees, focusId, showToast, openFieldMenu, pinnedFields, shownHighlights, dimmedIds, pickDims, analysis.tint, blockedIds, sharedTaskStates, nodeDecorations, taskLabelOf, assigneeColorOf, personPreview, personFocus, taskGraph, stretchDates, ruledByDate, taskFilterIds, today, notation, sharedEnds, ruleMatches, currentUser, fieldLabelOf],
  );
  /** Right-clicked: a level's own frame alone, or nothing but elements from elsewhere. */
  const onlyFrame = selectedNodeIds.length === 1 && isBoundaryNodeId(selectedNodeIds[0]!);
  const onlyGhost = !!selectedNodeIds.length && !selectedEdgeIds.length && selectedNodeIds.every(isGhostNodeId);
  /** What the one line picked goes on to in the boxes it is drawn to, and how many more go the same way inside them. */
  const furtherIn = (() => {
    if (!selectedEdge) return null;
    const under = canvasStandIns(template, nodes, edges).lines.get(selectedEdge.id) ?? [];
    const line = isBundleEdge(selectedEdge) ? undefined : template.edges.find((e) => e.id === documentEdgeId(selectedEdge.id));
    if (!line && !under.length) return null;
    const boxes = [documentNodeOf(selectedEdge.source), documentNodeOf(selectedEdge.target)] as const;
    const nameOf = (id: string) => template.nodes.find((n) => n.id === id)?.label.trim() || id;
    // One that stands for several is where they all go; a line of its own, where that one does.
    const parts = new Map(
      (line ? [line] : under).flatMap((e) =>
        [e.sourcePart ?? e.source, e.targetPart ?? e.target].flatMap((id, i) =>
          id !== boxes[i] && template.nodes.some((n) => n.id === id) ? [[id, { id, name: nameOf(id), boxName: nameOf(boxes[i]!) }] as const] : [],
        ),
      ),
    );
    const more = line ? under.filter((e) => e.id !== line.id).length : 0;
    return parts.size || more ? { parts: [...parts.values()].slice(0, FURTHER_IN), more, count: under.length } : null;
  })();
  const rootStyle = { ...themeToStyle(theme), ...style };
  const modeClass = modeClassName(studioMode, gradients);

  // The Insert menu's task entry. A plan reaches for it every time, so once
  // the document holds a task it heads the menu; until then it sits with the
  // other building blocks.
  const insertTaskItem = (
    <button
      type="button"
      role="menuitem"
      className="as-menu__item"
      onClick={() => {
        addNode(TASK_KIND);
        setOpenMenu(null);
      }}
    >
      <div className="as-menu__label">Task</div>
      <div className="as-menu__hint">A ticket — summary, points, assignees, a done check</div>
    </button>
  );
  const insertMilestoneItem = (
    <button
      type="button"
      role="menuitem"
      className="as-menu__item"
      onClick={() => {
        addNode(MILESTONE_KIND);
        setOpenMenu(null);
      }}
    >
      <div className="as-menu__label">Milestone</div>
      <div className="as-menu__hint">A checkpoint — reached when everything feeding it is done</div>
    </button>
  );

  /** The steps an event can be put on the edge of, on this canvas. */
  const edgeHostsFor = (mark: string) =>
    nodes.flatMap((n) => {
      const { kind, label, attached } = n.data as DiagramNodeData;
      return !attached && !isGhostNodeId(n.id) && !isZoneNodeId(n.id) && canSitOn(mark, kind) ? [{ id: n.id, label: label || n.id }] : [];
    });
  /** The axes of the chart every one of these stands on, or undefined. */
  const chartUnder = (boxes: readonly Node[]): ChartAxes | undefined => {
    const parent = boxes[0]?.parentId;
    if (!parent || boxes.some((n) => n.parentId !== parent)) return undefined;
    const data = nodes.find((n) => n.id === parent)?.data as DiagramNodeData | undefined;
    return data && isChartKind(data.kind) ? data.axes : undefined;
  };
  /** The node inspector for one box: every setting, or the hierarchy's small form. */
  /** The author's own words for a kind of threat: offered again. */
  const threatTypes = useMemo(() => (anyThreats ? [...new Set(listThreats(template).map((t) => t.type))] : []), [anyThreats, template]);
  /** What threatens the one box or line picked: asked for in a threat model, and while its list is open. */
  const threatSection = (node: Node | null | undefined, edge: Edge | null | undefined) => {
    const data = (node?.data ?? edge?.data) as (DiagramNodeData & DiagramEdgeData) | undefined;
    if (!data || (edge && !node && isBundleEdge(edge)) || (node && kindDef(registry, data.kind).annotation)) return null;
    if (!data.threats && !anyThreats && analysis.state?.kind !== "threats" && !usedMethodSet.has("dfd") && !template.nodes.some((n) => n.trustBoundary)) return null;
    const id = (node ?? edge)!.id;
    return (
      <ThreatsEditor
        key={id}
        el={data}
        kind={node ? (data.kind as string) : "line"}
        known={threatTypes}
        onChange={(change, options) => (node ? patchNodes([id], change, options) : patchEdges([id], { threats: change.threats }, options))}
      />
    );
  };

  const nodeInspectorFor = (node: Node, compact = false) => (
    <NodeInspector
      nodes={[node]}
      compact={compact}
      linkRef={linkInputRef}
      registry={registry}
      zones={zones}
      zoneIdOf={zoneIdOf}
      relevantProviders={referencedProviderSet}
      relevantMethods={usedMethodSet}
      onPatch={patchNodes}
      editFieldId={editField?.nodeId === node.id ? editField.fieldId : undefined}
      onEditFieldFocused={() => setEditField(null)}
      hosts={edgeHostsFor((node.data as DiagramNodeData).kind)}
      onChart={chartUnder([node])}
      viewFieldsCount={selectedFieldCount}
      onViewFields={(nodeId) => setFieldGrid({ nodeId })}
      assigneeOptions={assigneeNames}
      taskStates={sharedTaskStates}
      planNote={taskGraph?.schedule ? workStatusText(taskGraph.schedule, { id: documentNodeId(node.id) ?? node.id, ...(node.data as DiagramNodeData) }) : undefined}
      onSetDiagramTaskStates={(states, ids) => {
        // The diagram's list, and the selection following it:
        // a list of its own would go on winning over it.
        let next = setTaskStates(templateRef.current, states);
        for (const id of ids) {
          if (next.nodes.some((n) => n.id === id)) next = setTaskStates(next, null, id);
        }
        applyTemplate(next, { fit: false });
      }}
      dataFields={inspectorDataFields}
      currentUser={currentUser}
      history={nodeHistory(node.id)}
      onShowMoment={showMoment}
      styledBy={ruleMatches.nodes.get(node.id)?.rules.map((id) => {
        const rule = ruleMatches.rules.find((r) => r.id === id);
        return rule?.label ?? id;
      })}
    />
  );

  return (
    <StudioContext.Provider value={studioContext}>
      <div
        ref={rootRef}
        className={`as-root${modeClass ? ` ${modeClass}` : ""}${className ? ` ${className}` : ""}`}
        data-mode={studioMode}
        data-color-scheme={colorSchemeOf(rootStyle)}
        style={rootStyle}
        onPointerDownCapture={() => claimKeyboard(studioId)}
      >
        {ui.toolbar ? (
        <div className="as-toolbar">
          {!ui.brand ? null : files?.length ? (
            <FileMenu
              files={files}
              activeFileId={activeFileId}
              open={openMenu === "files"}
              onToggle={() => toggleMenu("files")}
              onSelect={(id) => {
                setOpenMenu(null);
                onFileSelect?.(id);
              }}
              onCreate={onFileCreate}
              onRename={onFileRename ? renameFile : undefined}
              onDelete={onFileDelete}
              removedFiles={removedFiles}
              onFileRestore={onFileRestore}
              onSaveAs={onSaveFileAs}
            />
          ) : (
            <div className="as-brand">arch·studio</div>
          )}

          {generate && !readOnly && ui.ai ? (
            <button
              type="button"
              className={`as-btn ${panelOpen ? "as-btn--on" : "as-btn--primary"}`}
              onClick={() => setPanelOpen((open) => !open)}
            >
              <UiIcon name="sparkle" />
              AI
            </button>
          ) : null}

          {/* Left of Insert, and outside the read-only guard: picking a tool
              changes how you LOOK at the canvas, which a read-only viewer
              needs as much as an editor does. */}
          {ui.tools ? (
          <div className="as-toolbar__group">
            <ToolPicker
              active={tool}
              open={toolsOpen}
              onOpenChange={openTools}
              onSelect={setTool}
            />
          </div>
          ) : null}

          {!readOnly && (ui.insert || ui.arrange) ? (
            <div className="as-toolbar__group">
              {ui.insert ? (
              <ToolbarMenu
                label="Insert"
                title="Add elements to the diagram"
                open={openMenu === "insert"}
                onToggle={() => toggleMenu("insert")}
                menuClassName="as-menu--left"
              >
                {anyTasks ? insertTaskItem : null}
                {anyTasks ? insertMilestoneItem : null}
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  onClick={() => {
                    addNode("service");
                    setOpenMenu(null);
                  }}
                >
                  <div className="as-menu__label">Node</div>
                  <div className="as-menu__hint">A service box — retype it in the inspector</div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  onClick={() => {
                    addNode(ACTOR_KIND);
                    setOpenMenu(null);
                  }}
                >
                  <div className="as-menu__label">Actor</div>
                  <div className="as-menu__hint">Someone who uses the system — a figure with their name beside it</div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  onClick={() => {
                    addNode(ICON_KIND);
                    setOpenMenu(null);
                  }}
                >
                  <div className="as-menu__label">Icon</div>
                  <div className="as-menu__hint">A device, a building, anything that isn't a box — its icon alone, at any size</div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  onClick={() => {
                    addNode("table");
                    setOpenMenu(null);
                  }}
                >
                  <div className="as-menu__label">Table</div>
                  <div className="as-menu__hint">An entity with columns — for data models</div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  onClick={() => {
                    addNode("enum");
                    setOpenMenu(null);
                  }}
                >
                  <div className="as-menu__label">Enumeration</div>
                  <div className="as-menu__hint">A picklist or enum — its rows are the allowed values</div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  onClick={() => {
                    addNode("group");
                    setOpenMenu(null);
                  }}
                >
                  <div className="as-menu__label">Group</div>
                  <div className="as-menu__hint">A container other nodes nest inside</div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  onClick={() => {
                    addNode("text");
                    setOpenMenu(null);
                  }}
                >
                  <div className="as-menu__label">Text</div>
                  <div className="as-menu__hint">A free-floating annotation</div>
                </button>
                {anyTasks ? null : insertTaskItem}
                {anyTasks ? null : insertMilestoneItem}
                <div className="as-menu__sep" role="separator" />
                {(
                  [
                    ["llm", "LLM", "Frontier model, typically hosted"],
                    ["lm-medium", "Medium LM", "Self-hosted mid-size model"],
                    ["lm-small", "Small LM", "On-device or a few B params"],
                  ] as const
                ).map(([kind, label, hint]) => (
                  <button
                    key={kind}
                    type="button"
                    role="menuitem"
                    className="as-menu__item"
                    onClick={() => {
                      addNode(kind);
                      setOpenMenu(null);
                    }}
                  >
                    <div className="as-menu__label">{label}</div>
                    <div className="as-menu__hint">{hint}</div>
                  </button>
                ))}
                <div className="as-menu__sep" role="separator" />
                {/* A process: the flow chart's three shapes, then what a process
                    model, a state machine and a swimlane diagram add to them.
                    The rest (subprocess, document, timer event, the other two
                    gateways) are a retype away in the inspector. */}
                {(
                  [
                    ["terminator", "Start / End", "Flow-chart terminator (stadium)"],
                    ["decision", "Decision", "Flow-chart branch (diamond) — label its edges yes/no"],
                    ["io", "Input / Output", "Flow-chart I/O (parallelogram)"],
                    ["process", "Process step", "One step of a process, its words centred"],
                    ["state", "State", "A state of a state machine — drag a line back onto it for a loop"],
                    ["start", "Start event", "Where a process begins (a ring, its name under it)"],
                    ["end", "End event", "Where a process ends (a heavy ring)"],
                    ["exclusive", "Gateway", "Process-model split or join (diamond with ×) — retype it for + or ○"],
                    ["lane", "Swimlane", "A lane for one role — nest steps inside, and Tidy lays the lanes out"],
                  ] as const
                ).map(([kind, label, hint]) => (
                  <button
                    key={kind}
                    type="button"
                    role="menuitem"
                    className="as-menu__item"
                    onClick={() => {
                      addNode(kind);
                      setOpenMenu(null);
                    }}
                  >
                    <div className="as-menu__label">{label}</div>
                    <div className="as-menu__hint">{hint}</div>
                  </button>
                ))}
                <div className="as-menu__sep" role="separator" />
                {/* A chart: what is in it stands on its values. */}
                {CHART_STARTERS.map(({ use, label, hint, axes }) => (
                  <button
                    key={use}
                    type="button"
                    role="menuitem"
                    className="as-menu__item"
                    onClick={() => {
                      addChart(axes, `New ${label[0]!.toLowerCase()}${label.slice(1)}`);
                      setOpenMenu(null);
                    }}
                  >
                    <div className="as-menu__label">{label}</div>
                    <div className="as-menu__hint">{hint}</div>
                  </button>
                ))}
                <div className="as-menu__sep" role="separator" />
                {/* A map that grows from its middle, and places itself. */}
                {TREE_STARTERS.map(({ id, label, description }) => (
                  <button
                    key={id}
                    type="button"
                    role="menuitem"
                    className="as-menu__item"
                    onClick={() => {
                      trees.insert(id);
                      setOpenMenu(null);
                    }}
                  >
                    <div className="as-menu__label">{label}</div>
                    <div className="as-menu__hint">{description}</div>
                  </button>
                ))}
                <div className="as-menu__sep" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  onClick={() => {
                    addZone();
                    setOpenMenu(null);
                  }}
                >
                  <div className="as-menu__label">Zone</div>
                  <div className="as-menu__hint">A shaped infra background region</div>
                </button>
              </ToolbarMenu>
              ) : null}

              {ui.arrange ? (
              <ToolbarMenu
                label="Arrange"
                title="Layout, alignment, routing, and snapping"
                open={openMenu === "arrange"}
                onToggle={() => toggleMenu("arrange")}
                menuClassName="as-menu--left"
              >
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  onClick={() => {
                    tidy();
                    setOpenMenu(null);
                  }}
                >
                  <div className="as-menu__label">Tidy</div>
                  <div className="as-menu__hint">
                    {arrangeMode === "roadmap"
                      ? "Fit the time axis to the plan's dates"
                      : arrangeMode === "auto"
                        ? "Place everything the way that measures best, whatever shape that is"
                        : arrangeMode === "directed"
                          ? "Arrange as a flow: lines kept from crossing first, and running one way second"
                          : arrangeMode === "context-map"
                            ? "Set everything round the box in the middle again: sources left, interfaces right, technology below"
                          : `Arrange nodes within their zones and groups${arrangeMode === "untangle" ? ", untangling the lines" : ", left to right"}`}
                  </div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  onClick={() => {
                    polishNow();
                    setOpenMenu(null);
                  }}
                >
                  <div className="as-menu__label">Polish</div>
                  <div className="as-menu__hint">
                    Keep this arrangement: line up what's nearly in line, clear overlaps, route lines around what's in the way
                  </div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  disabled={selectedDiagramIds.length < 2}
                  title={selectedDiagramIds.length < 2 ? "Select at least two nodes" : undefined}
                  onClick={() => {
                    arrangeSelected();
                    setOpenMenu(null);
                  }}
                >
                  <div className="as-menu__label">Arrange selection</div>
                  <div className="as-menu__hint">Arrange only the selected boxes, around where they are now</div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  onClick={() => {
                    openAnalysis({ kind: "layout" });
                    setOpenMenu(null);
                  }}
                >
                  <div className="as-menu__label">Layout panel…</div>
                  <div className="as-menu__hint">A score for this picture, what's behind it, and other arrangements to compare</div>
                </button>
                {generate && ui.ai ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="as-menu__item"
                    disabled={template.nodes.length < 2}
                    onClick={() => {
                      setOpenMenu(null);
                      askArrange();
                    }}
                  >
                    <div className="as-menu__label">Ask the AI…</div>
                    <div className="as-menu__hint">It reads the names and says what should stand where. Choose between that and Best fit</div>
                  </button>
                ) : null}
                <div className="as-menu__sep" role="separator" />
                <label
                  className="as-menu__check"
                  title="Try the layouts that suit this diagram and keep the one that measures best. Any shape: a chain comes out long, a tree as wide as it branches, a hub round"
                >
                  <input
                    type="radio"
                    checked={arrangeMode === "auto"}
                    onChange={() => {
                      setArrangeMode("auto");
                      setOpenMenu(null);
                    }}
                  />
                  Best fit
                </label>
                {/* What Tidy optimises for. Unnamed radios, like the connector
                    picker below: checked state comes from the document, and
                    choosing one re-arranges the canvas in the same undoable
                    edit that stores the choice. */}
                <label
                  className="as-menu__check"
                  title="Left to right by proximity: each node one rank past what feeds it, rank-mates next to what they connect to — compact and quick"
                >
                  <input
                    type="radio"
                    checked={arrangeMode === "flow"}
                    onChange={() => {
                      setArrangeMode("flow");
                      setOpenMenu(null);
                    }}
                  />
                  Left to right
                </label>
                <label
                  className="as-menu__check"
                  title="Fewest crossing lines: ranks are re-ordered until lines stop crossing, a line that skips a rank gets a lane of its own, and nodes sit level with what they connect to"
                >
                  <input
                    type="radio"
                    checked={arrangeMode === "untangle"}
                    onChange={() => {
                      setArrangeMode("untangle");
                      setOpenMenu(null);
                    }}
                  />
                  Untangle lines
                </label>
                <label
                  className="as-menu__check"
                  title="For a flow: lines are kept from crossing first, and running one way second. A line that has to go round is given a side and a depth with the others, so they nest instead of piling up"
                >
                  <input
                    type="radio"
                    checked={arrangeMode === "directed"}
                    onChange={() => {
                      setArrangeMode("directed");
                      setOpenMenu(null);
                    }}
                  />
                  Directed flow
                </label>
                {/* What it gives up for what, and how it looks for it: only while it is the arrangement in use. */}
                {arrangeMode === "directed" ? (
                  <DirectedControls
                    className="as-menu__fields"
                    value={template.settings?.directed}
                    onChange={setDirectedPrefs}
                    // The way the flow runs is a layout choice, which keeps a
                    // directed flow directed (setLayoutPrefs).
                    direction={template.settings?.layout?.direction}
                    onDirection={(direction) => setLayoutPrefs({ direction })}
                  />
                ) : null}
                <label
                  className="as-menu__check"
                  title="One box in the middle: what feeds it on the left, the interfaces it offers and what they reach on the right, the technology it stands on below. Select a box first to put that one in the middle; drag a line's end to another side of it to move what is there"
                >
                  <input
                    type="radio"
                    checked={arrangeMode === "context-map"}
                    onChange={() => {
                      setArrangeMode("context-map", selectedDiagramIds.length === 1 ? selectedDiagramIds[0] : undefined);
                      setOpenMenu(null);
                    }}
                  />
                  Context map
                </label>
                {arrangeMode === "context-map" ? (
                  <ContextMapControls
                    className="as-menu__fields"
                    template={template}
                    frame={focusId}
                    containerKinds={registry.containerKinds}
                    onHub={(hub) => setArrangeMode("context-map", hub)}
                  />
                ) : null}
                {/* Offered once the plan has a date to go by. */}
                {arrangeMode === "roadmap" || hasRoadmapWork(template) ? (
                  <label
                    className="as-menu__check"
                    title="A roadmap: left to right is time. Tasks run from their start to their due date, milestones sit on theirs, and dragging a card sideways changes its dates"
                  >
                    <input
                      type="radio"
                      checked={arrangeMode === "roadmap"}
                      onChange={() => {
                        setArrangeMode("roadmap");
                        setOpenMenu(null);
                      }}
                    />
                    By date
                  </label>
                ) : null}
                <div className="as-menu__sep" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  disabled={!routedEdgeIds.length}
                  title={
                    routedEdgeIds.length
                      ? undefined
                      : selectedEdgeIds.length
                        ? "The selected connections have no hand-drawn bends"
                        : "No connection has hand-drawn bends"
                  }
                  onClick={() => {
                    const cleared = clearEdgeRoutes(routedEdgeIds);
                    setOpenMenu(null);
                    if (cleared) {
                      showToast(
                        `Cleared ${cleared} route${cleared === 1 ? "" : "s"} · ${modKey}Z to put ${cleared === 1 ? "it" : "them"} back`,
                      );
                    }
                  }}
                >
                  <div className="as-menu__label">
                    Clear routes
                    {routedEdgeIds.length ? ` (${routedEdgeIds.length})` : ""}
                  </div>
                  <div className="as-menu__hint">
                    {selectedEdgeIds.length
                      ? "Drop the bends on the selected lines and let them route themselves"
                      : "Drop every hand-drawn bend and let the lines route themselves"}
                  </div>
                </button>
                <div className="as-menu__sep" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  disabled={nesting?.mode !== "nest"}
                  title={
                    nesting?.mode === "nest"
                      ? undefined
                      : "Select a group that has something in it"
                  }
                  onClick={() => {
                    if (nesting?.mode === "nest") (nesting.own ? toggleOpen(nesting.id) : setPendingNest(nesting));
                    setOpenMenu(null);
                  }}
                >
                  <div className="as-menu__label">Nest contents a level deeper</div>
                  <div className="as-menu__hint">
                    The frame becomes one card; its contents move to their own C4 level
                  </div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  disabled={!junctions.length}
                  title={
                    junctions.length
                      ? undefined
                      : "No table whose key is two foreign keys — nothing spells a many-to-many"
                  }
                  onClick={() => {
                    collapseJunctionTables();
                    setOpenMenu(null);
                  }}
                >
                  <div className="as-menu__label">
                    Collapse junction tables{junctions.length ? ` (${junctions.length})` : ""}
                  </div>
                  <div className="as-menu__hint">
                    Each table keyed by two foreign keys becomes one many-to-many line named after it
                  </div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  disabled={nesting?.mode !== "inline"}
                  title={
                    nesting?.mode === "inline"
                      ? undefined
                      : "Select a card that has a level inside it"
                  }
                  onClick={() => {
                    if (nesting?.mode === "inline") (nesting.own ? toggleOpen(nesting.id) : setPendingNest(nesting));
                    setOpenMenu(null);
                  }}
                >
                  <div className="as-menu__label">Show contents inline</div>
                  <div className="as-menu__hint">
                    Bring a card's internals back onto this level, inside a frame
                  </div>
                </button>
                <div className="as-menu__sep" role="separator" />
                {(
                  [
                    ["left", "Align left", "alignLeft"],
                    ["centerX", "Align centre", "alignCenterX"],
                    ["right", "Align right", "alignRight"],
                    ["top", "Align top", "alignTop"],
                    ["centerY", "Align middle", "alignCenterY"],
                    ["bottom", "Align bottom", "alignBottom"],
                  ] as const
                ).map(([mode, label, icon]) => (
                  <button
                    key={mode}
                    type="button"
                    role="menuitem"
                    className="as-menu__item as-menu__item--lead"
                    disabled={selectedDiagramIds.length < 2}
                    title={selectedDiagramIds.length < 2 ? "Select at least two nodes" : undefined}
                    onClick={() => alignSelection(mode)}
                  >
                    <UiIcon name={icon} size={13} />
                    <span className="as-menu__label">{label}</span>
                  </button>
                ))}
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item as-menu__item--lead"
                  disabled={selectedDiagramIds.length < 3}
                  title={selectedDiagramIds.length < 3 ? "Select at least three nodes" : undefined}
                  onClick={() => distributeSelection("x")}
                >
                  <UiIcon name="distributeX" size={13} />
                  <span className="as-menu__label">Distribute horizontally</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item as-menu__item--lead"
                  disabled={selectedDiagramIds.length < 3}
                  title={selectedDiagramIds.length < 3 ? "Select at least three nodes" : undefined}
                  onClick={() => distributeSelection("y")}
                >
                  <UiIcon name="distributeY" size={13} />
                  <span className="as-menu__label">Distribute vertically</span>
                </button>
                <div className="as-menu__sep" role="separator" />
                {/* Unnamed radios: each is its own group, so two studios on
                    one page can't capture each other's dots. Checked state is
                    controlled from the document either way. */}
                <label
                  className="as-menu__check"
                  title="Smooth splines for the whole diagram (per-edge overrides win)"
                >
                  <input
                    type="radio"
                    checked={routing === "curved"}
                    onChange={() => setDefaultRouting("curved")}
                  />
                  Curved connectors
                </label>
                <label
                  className="as-menu__check"
                  title="Right-angle connectors for the whole diagram (per-edge overrides win)"
                >
                  <input
                    type="radio"
                    checked={routing === "orthogonal"}
                    onChange={() => setDefaultRouting("orthogonal")}
                  />
                  Right-angle connectors
                </label>
                <label
                  className="as-menu__check"
                  title="Direct point-to-point lines for the whole diagram (per-edge overrides win)"
                >
                  <input
                    type="radio"
                    checked={routing === "straight"}
                    onChange={() => setDefaultRouting("straight")}
                  />
                  Straight connectors
                </label>
                <label className="as-menu__check" title="Snap dragging to the grid">
                  <input
                    type="checkbox"
                    checked={snapEnabled}
                    onChange={() => setSnapEnabled((on) => !on)}
                  />
                  Snap to grid
                </label>
              </ToolbarMenu>
              ) : null}
            </div>
          ) : null}

          {/* Always present. It was gated on having something provider-,
              tag- or team-shaped to say, which meant a diagram with a version
              tag and no tags lost the menu — taking Keyboard shortcuts, the
              only route to the `?` sheet from the UI, with it. */}
          {ui.view ? (
            <div className="as-toolbar__group">
              <ToolbarMenu
                label={`View${tagFilter.length + (taskFilter ? 1 : 0) ? ` (${tagFilter.length + (taskFilter ? 1 : 0)})` : ""}`}
                title="Hidden nodes, team badges, tag and task filtering"
                active={tagFilter.length > 0 || showHidden || !!taskFilter || showCritical}
                open={openMenu === "view"}
                onToggle={() => toggleMenu("view")}
                menuClassName="as-menu--left"
              >
                {!readOnly && (hiddenCount > 0 || showHidden) ? (
                  <label
                    className="as-menu__check"
                    title="Show nodes hidden by the current provider selection, so they can still be edited"
                  >
                    <input
                      type="checkbox"
                      checked={showHidden}
                      onChange={() => setShowHidden((on) => !on)}
                    />
                    Show hidden nodes{hiddenCount ? ` (${hiddenCount})` : ""}
                  </label>
                ) : null}
                {/* How a relationship's ends draw their cardinality. Unnamed
                    radios, checked from the document; offered once a line
                    says something a notation could draw. */}
                {anyCardinality ? (
                  <>
                    <label
                      className="as-menu__check"
                      title="The crow's-foot symbol at each box and the multiplicity beside it"
                    >
                      <input type="radio" checked={notation === "both"} onChange={() => setNotation("both")} />
                      Symbols and numbers
                    </label>
                    <label
                      className="as-menu__check"
                      title="Crow's-foot symbols alone — one bar for exactly one, a ring for optional, three prongs for many"
                    >
                      <input
                        type="radio"
                        checked={notation === "crowsfoot"}
                        onChange={() => setNotation("crowsfoot")}
                      />
                      Crow's-foot symbols
                    </label>
                    <label
                      className="as-menu__check"
                      title="UML multiplicities as numbers, and the UML glyphs at the ends — a composition's filled diamond, a generalization's triangle"
                    >
                      <input type="radio" checked={notation === "uml"} onChange={() => setNotation("uml")} />
                      UML numbers
                    </label>
                    <div className="as-menu__sep" role="separator" />
                  </>
                ) : null}
                {/* Which C4 level the top canvas shows — what every drill
                    counts on from. Offered to an architecture that has a
                    level inside a box, or already says. Unnamed radios,
                    checked from the document, like the notation above. */}
                {!readOnly && top.level && (anyLevels || top.stated) ? (
                  <div role="group" aria-label="Top level">
                    <div className="as-menu__caption">Top level</div>
                    <label
                      className="as-menu__check"
                      title="Decided by what the top canvas holds: a database, a queue or a gateway makes it the container level; people, systems and plain boxes, the context level"
                    >
                      <input type="radio" checked={!top.stated} onChange={() => chooseTopLevel(null)} />
                      Automatic{top.stated ? "" : ` (${C4_LEVEL_NAMES[top.level].toLowerCase()})`}
                    </label>
                    {(["context", "container", "component"] as const).map((level) => (
                      <label
                        key={level}
                        className="as-menu__check"
                        title={
                          level === "context"
                            ? "C1: a system among the people who use it and the systems it talks to"
                            : level === "container"
                              ? "C2: the applications and data stores inside one system"
                              : "C3: the parts of one application"
                        }
                      >
                        <input
                          type="radio"
                          checked={top.stated && top.level === level}
                          onChange={() => chooseTopLevel(level)}
                        />
                        {C4_LEVEL_NAMES[level]}
                      </label>
                    ))}
                    <div className="as-menu__sep" role="separator" />
                  </div>
                ) : null}
                {/* How the inside of a box shows what is round it. The
                    document's setting for an editor, so every export has it;
                    a viewer's own view otherwise. Offered while there is an
                    inside to see. */}
                {anyInsides || focusId || (template.edges.length > 0 && (!readOnly || template.settings?.inferBoundary)) ? (
                  <div role="group" aria-label="Boundary map">
                    <div className="as-menu__caption" title="The inside of a box: what feeds it on the left, the APIs it serves on the right, the technology it runs on below">
                      Boundary map
                    </div>
                    {BOUNDARY_VIEWS.map((view) => (
                      <label key={view} className="as-menu__check" title={BOUNDARY_VIEW_TEXT[view].title}>
                        <input type="radio" checked={boundaryView === view} onChange={() => chooseBoundaryView(view)} />
                        <span className="as-menu__label">{BOUNDARY_VIEW_TEXT[view].name}</span>
                        <span className="as-menu__aside">{BOUNDARY_VIEW_TEXT[view].hint}</span>
                      </label>
                    ))}
                    <label
                      className="as-menu__check"
                      title="On: everything a box is joined to on the level above stands round it when you open it, and more can be added there. Off: its level shows what was put on it, and what has a line to something inside"
                    >
                      <input type="checkbox" checked={inferBoundary} onChange={(event) => chooseInferBoundary(event.target.checked)} />
                      <span className="as-menu__label">Infer from the level above</span>
                    </label>
                    <div className="as-menu__sep" role="separator" />
                  </div>
                ) : null}
                {anyTeams ? (
                  <label className="as-menu__check" title="Show each node's owning-team tag">
                    <input
                      type="checkbox"
                      checked={showTeams}
                      onChange={() => setShowTeams((on) => !on)}
                    />
                    Show team badges
                  </label>
                ) : null}
                {/* Offered while the document has a link to show — and while
                    it is off, so turning it back on never needs a link to
                    exist first. */}
                {anyLinks || !showLinks ? (
                  <label
                    className="as-menu__check"
                    title="Show the ↗ link button on nodes that carry a link — hiding it changes nothing in the document"
                  >
                    <input
                      type="checkbox"
                      checked={showLinks}
                      onChange={() => setShowLinks((on) => !on)}
                    />
                    Show link buttons
                  </label>
                ) : null}
                {/* The corner legend, for whoever is looking: a view, as its
                    folds are, and only the screen's. Offered while the
                    canvas has a legend to hide — and while it is hidden, so
                    there is always a way back. Not where the host said none
                    (`legend={false}`), nor where no legend is drawn (the
                    hierarchy, a compare). */}
                {legend && !canvasAway && !activeDiffBase && (legendHasRows || !legendShown) ? (
                  <label
                    className="as-menu__check"
                    title="The key in the corner of the canvas — hiding it changes nothing in the document, and a picture exported keeps its legend"
                  >
                    <input type="checkbox" checked={legendShown} onChange={() => setLegendShown(!legendShown)} />
                    Legend
                  </label>
                ) : null}
                {/* The key to the notation. The document's setting for an
                    editor, so it is in every picture exported; a viewer's
                    own view otherwise. Not offered where the host already
                    decided (no legend at all, or always with its key). */}
                {legend === true ? (
                  <label
                    className="as-menu__check"
                    title="Add a key to the legend: each kind of element with its shape and colour, and what the lines' styles and colours mean — on screen and in every picture exported"
                  >
                    <input type="checkbox" checked={symbolsOn} onChange={() => setSymbolsShown(!symbolsOn)} />
                    Symbol key
                  </label>
                ) : null}
                {/* The document's own say (settings.assignees) — a viewer's
                    tick is their view alone. Offered while some task names
                    its people, and while they are hidden, so there is a way
                    back. */}
                {anyAssignees || !assigneesShown ? (
                  <label
                    className="as-menu__check"
                    title="The names of the people assigned to each task, hanging under its card — on screen and in every export"
                  >
                    <input
                      type="checkbox"
                      checked={assigneesShown}
                      onChange={() => setAssigneeDisplay(assigneesShown ? "hide" : "show")}
                    />
                    Show assignees
                  </label>
                ) : null}
                {/* Likewise what threatens the boxes and lines (settings.threats). */}
                {anyThreats || !threatsShown ? (
                  <label
                    className="as-menu__check"
                    title="A mark on each box and line that says how many of its threats are open, and their list in an exported deck or page. Hidden, they stay in the document, and in the Threats panel"
                  >
                    <input type="checkbox" checked={threatsShown} onChange={() => setThreatDisplay(threatsShown ? "hide" : "show")} />
                    Show threats
                  </label>
                ) : null}
                {/* And which column is made from which (settings.lineage). */}
                {template.lineage?.length ? (
                  <label
                    className="as-menu__check"
                    title="A dashed line from each source column to the column made from it, on screen and in every export. Hidden, a column's own lineage still shows while it is traced"
                  >
                    <input type="checkbox" checked={lineageShown} onChange={() => setLineageDisplay(lineageShown ? "hide" : "show")} />
                    Show lineage
                  </label>
                ) : null}
                {/* The boxes shaded by a number they have (settings.shade): the one in use in Hotspots. */}
                {(() => {
                  const by = shade?.by ?? numberToShadeBy();
                  return by ? (
                    <label
                      className="as-menu__check"
                      title="Each box shaded by this number, the worse the darker, with a key — on screen and in every export. Hotspots, on the toolbar, chooses the number"
                    >
                      <input type="checkbox" checked={!!shade} onChange={() => setShade(shade ? undefined : { by })} />
                      Shade by {numberLabel(template, by, fieldLabelOf).toLowerCase()}
                    </label>
                  ) : null;
                })()}
                {/* A document setting (settings.nodeLabels), so an edit:
                    offered to whoever may make one. */}
                {!readOnly ? (
                  <label
                    className="as-menu__check"
                    title="Grow each box until its whole name shows, moving what is beside and below it along. Off: boxes keep their sizes and a long name ends in …"
                  >
                    <input
                      type="checkbox"
                      checked={fitNames}
                      onChange={() => setNodeLabels(fitNames ? "truncate" : "fit")}
                    />
                    Fit boxes to names
                  </label>
                ) : null}
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  onClick={() => {
                    setShortcutsOpen(true);
                    setOpenMenu(null);
                  }}
                >
                  <div className="as-menu__label">Keyboard shortcuts</div>
                  {ui.hints ? <div className="as-menu__hint">Or press ?</div> : null}
                </button>
                {!readOnly && !versionTag ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="as-menu__item"
                    onClick={() => {
                      // Create it and put the cursor in it, rather than
                      // writing a placeholder and leaving the user to find the
                      // corner chip that now says "v0.1". The ellipsis
                      // promises somewhere to type; this is that place.
                      patchVersionTag({ versionTag: "v0.1" });
                      setOpenMenu(null);
                      setEditVersionTag(true);
                    }}
                  >
                    <div className="as-menu__label">Set version tag…</div>
                    <div className="as-menu__hint">A revision notice pinned in a corner</div>
                  </button>
                ) : null}
                {allTags.length ? (
                  <>
                    <div className="as-menu__caption">Dim nodes and rows without tag</div>
                    {allTags.map((tag) => (
                      <label key={tag} className="as-menu__check">
                        <input
                          type="checkbox"
                          checked={tagFilter.includes(tag)}
                          onChange={() =>
                            setTagFilter((current) =>
                              current.includes(tag)
                                ? current.filter((t) => t !== tag)
                                : [...current, tag],
                            )
                          }
                        />
                        {tag}
                      </label>
                    ))}
                    {tagFilter.length ? (
                      <button
                        type="button"
                        className="as-menu__item"
                        onClick={() => {
                          setTagFilter([]);
                          setOpenMenu(null);
                        }}
                      >
                        <div className="as-menu__label">Clear filter</div>
                      </button>
                    ) : null}
                  </>
                ) : null}
                {anyTasks ? (
                  <>
                    {/* The plan's views: keep one kind of task bright, light the
                        chain that decides the finish, and set what each person
                        can take on. Views, except capacity — a document setting. */}
                    <div className="as-menu__caption">Tasks</div>
                    <label className="as-menu__check" title="Every task at full strength">
                      <input type="radio" checked={!taskFilter} onChange={() => setTaskFilter(null)} />
                      All tasks
                    </label>
                    {TASK_FILTERS.map(([kind, label, hint]) => (
                      <label key={kind} className="as-menu__check" title={hint}>
                        <input type="radio" checked={taskFilter === kind} onChange={() => setTaskFilter(kind)} />
                        {label}
                      </label>
                    ))}
                    <label className="as-menu__check" title={taskGraph?.schedule ? "Light the chain of tasks with no room to slip — what decides when the plan ends, by its dates" : "Light the chain of prerequisites with the most work left — what decides when the plan can finish, by its points"}>
                      <input type="checkbox" checked={showCritical} onChange={() => setShowCritical((on) => !on)} />
                      Show critical path
                    </label>
                    {!readOnly && taskGraph?.schedule ? (
                      <>
                        {taskGraph.inTheWay.length ? (
                          <button
                            type="button"
                            role="menuitem"
                            className="as-menu__item"
                            title="Give each task that starts before what it waits on is done the first dates that work"
                            onClick={() => {
                              setOpenMenu(null);
                              moveLaterTasks();
                            }}
                          >
                            <div className="as-menu__label">Move later work along</div>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          role="menuitem"
                          className="as-menu__item"
                          title="Keep the dates as they are now, to measure the plan against"
                          onClick={() => {
                            setOpenMenu(null);
                            keepBaseline();
                          }}
                        >
                          <div className="as-menu__label">{hasBaseline(template) ? "Set baseline again" : "Set baseline"}</div>
                        </button>
                      </>
                    ) : null}
                    {!readOnly && hasBaseline(template) ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="as-menu__item"
                        onClick={() => {
                          setOpenMenu(null);
                          dropBaseline();
                        }}
                      >
                        <div className="as-menu__label">Clear baseline</div>
                      </button>
                    ) : null}
                    {!readOnly ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="as-menu__item"
                        onClick={() => {
                          setCapacityOpen(true);
                          setOpenMenu(null);
                        }}
                      >
                        <div className="as-menu__label">Team capacity…</div>
                        <div className="as-menu__hint">Story points each person can take on</div>
                      </button>
                    ) : null}
                    <div className="as-menu__sep" role="separator" />
                  </>
                ) : null}
                {/* What can go wrong, listed. Offered wherever some could be
                    named; with the panel open, the inspector takes them. */}
                {anyThreats || (!readOnly && canBeThreatened) ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="as-menu__item"
                    onClick={() => {
                      if (analysis.state?.kind === "threats") closeAnalysis();
                      else openAnalysis({ kind: "threats", openOnly: false });
                      setOpenMenu(null);
                    }}
                  >
                    <div className="as-menu__label">{analysis.state?.kind === "threats" ? "Hide threats" : "Threats"}</div>
                    <div className="as-menu__hint">What can go wrong at each box and line, and what was done about it</div>
                  </button>
                ) : null}
                {anyTables ? (
                  <>
                    <div className="as-menu__caption">Keys</div>
                    <button
                      type="button"
                      role="menuitem"
                      className="as-menu__item"
                      onClick={() => {
                        setCoverageOpen((open) => !open);
                        setOpenMenu(null);
                      }}
                    >
                      <div className="as-menu__label">{coverageOpen ? "Hide key coverage" : "Key coverage"}</div>
                      <div className="as-menu__hint">How much of the model a set of keys reaches</div>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="as-menu__item"
                      onClick={() => {
                        openUsagePanel(!usageOpen);
                        setOpenMenu(null);
                      }}
                    >
                      <div className="as-menu__label">{usageOpen ? "Hide key usage" : "Key usage"}</div>
                      <div className="as-menu__hint">Which tables carry a field, and what share of the model</div>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="as-menu__item"
                      onClick={() => {
                        if (analysis.state?.kind === "governance") closeAnalysis();
                        else openAnalysis({ kind: "governance" });
                        setOpenMenu(null);
                      }}
                    >
                      <div className="as-menu__label">{analysis.state?.kind === "governance" ? "Hide governance" : "Governance"}</div>
                      <div className="as-menu__hint">Documented, owned, sensitive — and the data dictionary</div>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="as-menu__item"
                      onClick={() => {
                        if (analysis.state?.kind === "structure") closeAnalysis();
                        else openAnalysis({ kind: "structure", tab: "hubs", tint: false, domain: null });
                        setOpenMenu(null);
                      }}
                    >
                      <div className="as-menu__label">{analysis.state?.kind === "structure" ? "Hide model structure" : "Model structure"}</div>
                      <div className="as-menu__hint">Hubs, the keys holding it together, suggested domains</div>
                    </button>
                  </>
                ) : null}
              </ToolbarMenu>
            </div>
          ) : null}

          {/* The document-wide fold. A pressed button means every group with
              contents is drawn as a chip; pressing it again shows the
              contents. See `showGroupsToggle` for when it is offered. */}
          {showGroupsToggle && ui.view ? (
            <div className="as-toolbar__group">
              <button
                type="button"
                className={`as-btn${groupsShownFolded ? " as-btn--on" : ""}`}
                onClick={() => setGroupContents(groupsShownFolded ? "show" : "hide")}
                aria-pressed={groupsShownFolded}
                title={
                  (groupsShownFolded
                    ? "Every group's contents are folded away behind a chip — click to show them"
                    : "Fold every group's contents away behind a chip") +
                  (readOnly ? " (read-only: changes the view, not the document)" : "")
                }
              >
                <UiIcon name="group" />
                Fold groups
              </button>
            </div>
          ) : null}

          {/* The level as a hierarchy: each element as wide as everything that
              is only reached through it. A view, like Fold groups beside it —
              the document is not touched — and not offered while Compare has
              the canvas. The second button is the hierarchy's own: everything
              on the level, or only what shapes it. */}
          {ui.hierarchy && !activeDiffBase ? (
            <div className="as-toolbar__group">
              <button
                type="button"
                className={`as-btn${hierarchyOn ? " as-btn--on" : ""}`}
                onClick={() => setStudioView(hierarchyOn ? "diagram" : "hierarchy")}
                aria-pressed={hierarchyOn}
                title={
                  hierarchyOn
                    ? "Back to the diagram"
                    : "Draw this level as a hierarchy: each element as wide as everything that is only reached through it"
                }
              >
                <UiIcon name="hierarchy" />
                Hierarchy
              </button>
              {hierarchyOn ? (
                <button
                  type="button"
                  className={`as-btn${hierarchyAll ? " as-btn--on" : ""}`}
                  onClick={() => setHierarchyAll(!hierarchyAll)}
                  aria-pressed={hierarchyAll}
                  title={
                    hierarchyAll
                      ? "Every element and every line of this level is shown — click to show only what shapes the hierarchy"
                      : "Show every element and every line of this level: notes, what nothing connects to, and what was folded away"
                  }
                >
                  Show all
                </button>
              ) : null}
            </div>
          ) : null}

          {/* What to work on first: a number beside what relies on each element. */}
          {ui.hotspots && !activeDiffBase ? (
            <div className="as-toolbar__group">
              <button
                type="button"
                className={`as-btn${hotspotsOn ? " as-btn--on" : ""}`}
                onClick={() => setStudioView(hotspotsOn ? "diagram" : "hotspots")}
                aria-pressed={hotspotsOn}
                title={hotspotsOn ? "Back to the diagram" : "Where to start: rank this level by a number and by how much relies on each element"}
              >
                <UiIcon name="hotspots" />
                Hotspots
              </button>
            </div>
          ) : null}

          {/* Paths: light up a named flow. Offered only when the document
              names one — and not while comparing, when the diff overlay
              stands in for the canvas the glow would land on. The count says
              how many are lit. The rows are the same shape as the tag
              filter's, with the path's colour in front of its title so the
              menu doubles as a key. */}
          {paths.length && !activeDiffBase && !canvasAway && ui.paths ? (
            <div className="as-toolbar__group">
              <ToolbarMenu
                label={`Paths${activePaths.length ? ` (${activePaths.length})` : ""}`}
                title="Light up a flow through the diagram"
                active={activePaths.length > 0}
                open={openMenu === "paths"}
                onToggle={() => toggleMenu("paths")}
                menuClassName="as-menu--left"
              >
                <div className="as-menu__caption">Highlight a flow</div>
                {paths.map((path, i) => (
                  <label key={path.id} className="as-menu__check" title={path.description}>
                    <input
                      type="checkbox"
                      checked={activePathIds.includes(path.id)}
                      onChange={() =>
                        setActivePathIds((current) =>
                          current.includes(path.id)
                            ? current.filter((id) => id !== path.id)
                            : [...current, path.id],
                        )
                      }
                    />
                    <span
                      className="as-legend__swatch"
                      style={{ "--as-legend-color": `var(--as-edge-${pathColor(path, i)})` } as CSSProperties}
                    />
                    {path.title}
                  </label>
                ))}
                {activePaths.length < paths.length ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="as-menu__item"
                    onClick={() => {
                      setActivePathIds(paths.map((path) => path.id));
                      setOpenMenu(null);
                    }}
                  >
                    <div className="as-menu__label">Select all</div>
                  </button>
                ) : null}
                {activePaths.length ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="as-menu__item"
                    onClick={() => {
                      setActivePathIds([]);
                      setOpenMenu(null);
                    }}
                  >
                    <div className="as-menu__label">Clear</div>
                  </button>
                ) : null}
              </ToolbarMenu>
            </div>
          ) : null}

          {/* Saved analyses: questions kept with the model. Offered once there
              is one, or something to ask one about — not while comparing. */}
          {!activeDiffBase && !canvasAway && ui.analyses && (savedAnalyses.length || (!readOnly && anyTables)) ? (
            <div className="as-toolbar__group">
              <ToolbarMenu
                label={`Analyses${savedAnalyses.length ? ` (${savedAnalyses.length})` : ""}`}
                title="Save the open analysis, or open a saved one"
                open={openMenu === "analyses"}
                onToggle={() => toggleMenu("analyses")}
                menuClassName="as-menu--left"
              >
                <SavedAnalysesMenu
                  analyses={savedAnalyses}
                  readings={analysisReadings}
                  current={currentAnalysisKind ? ANALYSIS_KIND_LABEL[currentAnalysisKind] : null}
                  canEdit={!readOnly}
                  onSaveCurrent={() => currentAnalysisKind && saveAnalysis(currentAnalysisKind)}
                  onOpen={openSavedAnalysis}
                  onRename={(a) => {
                    setOpenMenu(null);
                    setAnalysisDialog({ mode: "rename", id: a.id, title: a.title, note: a.note ?? "" });
                  }}
                  onDelete={deleteSavedAnalysis}
                />
                {!readOnly ? (
                  <>
                    <div className="as-menu__caption">Lineage{template.lineage?.length ? ` · ${template.lineage.length} links` : ""}</div>
                    <button
                      type="button"
                      role="menuitem"
                      className="as-menu__item"
                      onClick={() => {
                        setOpenMenu(null);
                        lineageInputRef.current?.click();
                      }}
                    >
                      <div className="as-menu__label">Import lineage…</div>
                      <div className="as-menu__hint">OpenLineage events with column lineage (JSON or NDJSON)</div>
                    </button>
                    {template.lineage?.length ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="as-menu__item"
                        onClick={() => {
                          setOpenMenu(null);
                          applyTemplate({ ...templateRef.current, lineage: [] }, { fit: false });
                          showToast("Lineage removed — undo brings it back");
                        }}
                      >
                        <div className="as-menu__label">Remove lineage</div>
                      </button>
                    ) : null}
                  </>
                ) : null}
              </ToolbarMenu>
              <input
                ref={lineageInputRef}
                type="file"
                accept="application/json,.json,.ndjson,.jsonl"
                className="as-sr-only"
                aria-label="OpenLineage events"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void importLineage(file);
                  event.target.value = "";
                }}
              />
            </div>
          ) : null}

          {/* Global scenario control — drives every zone that offers the
              provider, for the "show me the all-AWS build" case. */}
          {scenarioProviders.length > 1 && !readOnly && ui.scenario ? (
            <div className="as-toolbar__group">
              <label className="as-scenario">
                <span className="as-scenario__label">Scenario</span>
                <select
                  className="as-select as-scenario__select"
                  value={scenario ?? "__mixed__"}
                  onChange={(event) => setScenario(event.target.value)}
                >
                  {scenario === null ? (
                    <option value="__mixed__" disabled>
                      Mixed
                    </option>
                  ) : null}
                  {scenarioProviders.map((p) => (
                    <option key={p} value={p}>
                      {providerDef(registry, p).label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : null}

          {!readOnly && ui.history ? (
            <div className="as-toolbar__group">
              <button
                type="button"
                className="as-btn as-btn--icon"
                onClick={undoStep}
                disabled={undoDisabled}
                title={`Undo (${modKey}Z)`}
                aria-label="Undo"
              >
                <UiIcon name="undo" />
              </button>
              <button
                type="button"
                className="as-btn as-btn--icon"
                onClick={redoStep}
                disabled={redoDisabled}
                title={`Redo (⇧${modKey}Z)`}
                aria-label="Redo"
              >
                <UiIcon name="redo" />
              </button>
            </div>
          ) : null}

          {ui.checks ? (
          <div className="as-toolbar__group">
            <ToolbarMenu
              label={findings.length ? `Checks (${findings.length})` : "Checks"}
              /* The one place a toolbar icon earns its keep: whether the
                 document is clean is readable without opening anything. */
              icon={findings.length ? "warning" : "shield"}
              title="Checks — architecture and data-model findings for this document"
              active={findings.some((f) => f.severity === "error")}
              open={openMenu === "checks"}
              onToggle={() => toggleMenu("checks")}
              menuClassName="as-menu--left"
            >
              {findings.length === 0 ? (
                <div className="as-menu__caption">All checks pass</div>
              ) : (
                [
                  <button
                    key="all"
                    type="button"
                    role="menuitem"
                    className="as-menu__item"
                    onClick={() => {
                      openAnalysis({ kind: "checks", severity: "all", query: "" });
                      setOpenMenu(null);
                    }}
                  >
                    <div className="as-menu__label">Show all {findings.length} in a panel</div>
                    <div className="as-menu__hint">Grouped by rule, filtered, ignored, fixed, downloaded</div>
                  </button>,
                  ...findings.slice(0, CHECKS_MENU_CAP).map((finding, i) => (
                  <button
                    key={`${finding.rule}:${i}`}
                    type="button"
                    role="menuitem"
                    className="as-menu__item"
                    onClick={() => {
                      jumpToFinding(finding);
                      setOpenMenu(null);
                    }}
                  >
                    <div className="as-menu__label">
                      <span className={`as-lint as-lint--${finding.severity}`} aria-hidden="true">
                        ●
                      </span>{" "}
                      {registry.lintRules[finding.rule]?.label ?? finding.rule}
                    </div>
                    <div className="as-menu__hint">{finding.message}</div>
                  </button>
                  )),
                  findings.length > CHECKS_MENU_CAP ? (
                    <div key="more" className="as-menu__caption">… and {findings.length - CHECKS_MENU_CAP} more in the panel</div>
                  ) : null,
                ]
              )}
            </ToolbarMenu>
          </div>
          ) : null}

          {renderSlot(toolbarExtras)}

          <div className="as-toolbar__group as-toolbar__spacer">
            {ui.search ? (
            <>
            <input
              ref={searchInputRef}
              className="as-input as-search"
              value={searchQuery}
              placeholder={`Search… (${modKey}K)`}
              aria-label="Search nodes and fields"
              onChange={(event) => {
                setSearchQuery(event.target.value);
                setSearchIndex(-1);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && searchMatches.length) {
                  // `searchIndex` is the match the canvas is CENTRED on, and
                  // -1 means "typed but not yet jumped" — so the first Enter
                  // lands on match 1 and the readout agrees with it. Advancing
                  // before jumping left the counter one ahead of the node the
                  // user was looking at.
                  const n = searchMatches.length;
                  const next =
                    searchIndex < 0
                      ? event.shiftKey
                        ? n - 1
                        : 0
                      : (searchIndex + (event.shiftKey ? -1 : 1) + n) % n;
                  setSearchIndex(next);
                  jumpToMatch(next);
                }
                if (event.key === "Escape") {
                  setSearchQuery("");
                  (event.target as HTMLInputElement).blur();
                }
                event.stopPropagation();
              }}
            />
            {searchQuery ? (
              <span
                className="as-search__count"
                aria-live="polite"
                title="Enter for the next match, ⇧Enter for the previous"
              >
                {searchMatches.length
                  ? `${(searchIndex < 0 ? 0 : searchIndex % searchMatches.length) + 1}/${searchMatches.length}`
                  : "0 matches"}
              </span>
            ) : null}
            {searchQuery && currentMatch?.kind === "field" ? (
              <span
                className="as-search__hit"
                title={`${currentMatch.field.nodeLabel} · ${currentMatch.field.name}${currentMatch.field.row ? "" : " — not drawn on the node; Enter opens the field grid"}`}
              >
                {currentMatch.field.nodeLabel} · {currentMatch.field.name}
                {currentMatch.field.row ? "" : " (not a row)"}
              </span>
            ) : null}
            </>
            ) : null}
            {ui.zoom && !hotspotsOn ? (
            <>
            {/* A readout you can act on: click resets to 100%, which is the
                one thing a percentage makes you want to do. ⌘0 does the same
                but is only discoverable from the shortcut sheet. */}
            <button
              type="button"
              className="as-zoom"
              onClick={() => (hierarchyOn ? hierarchyPane.current?.zoomTo(1) : void flow.zoomTo(1, { duration: 120 }))}
              title={`Reset zoom to 100% (${modKey}0)`}
              aria-label={`Zoom ${Math.round(zoom * 100)} percent — click to reset`}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              className="as-btn"
              onClick={() => (hierarchyOn ? hierarchyPane.current?.fit() : fitPicture(300))}
            >
              Fit
            </button>
            </>
            ) : null}

            {ui.export ? (
            <ToolbarMenu label="Export" open={openMenu === "export"} onToggle={() => toggleMenu("export")}>
              {/* The hierarchy is a way of looking at the level, not a second
                  document: every picture here is still of the diagram, and the
                  menu says so rather than hand back a picture nobody was
                  looking at. The interactive page draws both, and opens on
                  the hierarchy; the hierarchy deck is of the hierarchy. */}
              {hotspotsOn ? <div className="as-menu__caption">Of the diagram, not the ranking — Download CSV has that</div> : null}
              {hierarchyOn ? (
                <div className="as-menu__caption">
                  {(() => {
                    const ofIt = [
                      registry.exporters.html ? "Interactive HTML opens on the hierarchy" : "",
                      registry.exporters["pptx-hierarchy"] ? "“PowerPoint, as a hierarchy” is of it" : "",
                    ].filter(Boolean);
                    return ofIt.length ? `Pictures of the diagram — ${ofIt.join("; ")}` : "Of the diagram, not the hierarchy view";
                  })()}
                </div>
              ) : null}
              {selectedDocNodeIds.length ? (
                <label className="as-menu__check" title="Picture formats only — a saved document is never narrowed">
                  <input
                    type="checkbox"
                    checked={exportSelectionOnly}
                    onChange={() => setExportSelectionOnly((on) => !on)}
                  />
                  Selection only ({selectedDocNodeIds.length})
                </label>
              ) : null}
              {exportRows.map(({ key, exporter, heading }) => {
                return (
                  <Fragment key={key}>
                    {heading ? <div className="as-menu__caption">{heading}</div> : null}
                    <button
                      type="button"
                      role="menuitem"
                      className="as-menu__item"
                      onClick={() => void runExport(key)}
                    >
                      <div className="as-menu__label">{exporter.label}</div>
                      {exporter.hint ? <div className="as-menu__hint">{exporter.hint}</div> : null}
                    </button>
                    {/* The built-in page's settings, under it: document
                        settings, so they hold for every later export. A
                        host's own exporter under this key decides for itself. */}
                    {key === "html" && exporter === BUILTIN_EXPORTERS.html && !readOnly ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="as-menu__item"
                        onClick={() => {
                          setOpenMenu(null);
                          setHtmlSettingsOpen(true);
                        }}
                      >
                        <div className="as-menu__label">Page settings…</div>
                        <div className="as-menu__hint">{htmlSettingsSummary(template.settings, timeline.stops.length > 0)}</div>
                      </button>
                    ) : null}
                  </Fragment>
                );
              })}
            </ToolbarMenu>
            ) : null}

            {!readOnly && ui.import ? (
              <>
                <ToolbarMenu label="Import" open={openMenu === "import"} onToggle={() => toggleMenu("import")}>
                  <button
                    type="button"
                    role="menuitem"
                    className="as-menu__item"
                    onClick={() => {
                      setOpenMenu(null);
                      openFile();
                    }}
                  >
                    <div className="as-menu__label">Open file…</div>
                    <div className="as-menu__hint">
                      {onOpenFile
                        ? `A diagram .json is linked, so edits save to it. Mermaid, PlantUML, BPMN, DBML, Prisma, SQL, dbt, a CSV of tasks or of people, or a Markdown page ${importLanding.toLowerCase()}`
                        : `${importLanding}: ${OPENS_SAID}${onLinkFile ? ", read in as a copy" : ""}`}
                    </div>
                  </button>
                  {/* Beside Open file…, since it is the choice a diagram that
                      lives in a repo wants: Open file… reads a copy. */}
                  {onLinkFile ? (
                    <button
                      type="button"
                      role="menuitem"
                      className="as-menu__item"
                      onClick={() => {
                        setOpenMenu(null);
                        onLinkFile();
                      }}
                    >
                      <div className="as-menu__label">Link a file on disk…</div>
                      <div className="as-menu__hint">{LINK_FILE_HINT}</div>
                    </button>
                  ) : null}
                  {onNewFileOnDisk ? (
                    <button
                      type="button"
                      role="menuitem"
                      className="as-menu__item"
                      onClick={() => {
                        setOpenMenu(null);
                        onNewFileOnDisk();
                      }}
                    >
                      <div className="as-menu__label">New file on disk…</div>
                      <div className="as-menu__hint">{NEW_FILE_HINT}</div>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    role="menuitem"
                    className="as-menu__item"
                    onClick={() => {
                      setOpenMenu(null);
                      folderInputRef.current?.click();
                    }}
                  >
                    <div className="as-menu__label">Import folder…</div>
                    <div className="as-menu__hint">
                      {importLanding}: a data-model export, an unzipped Folder (.zip) export, or a dbt target/ folder
                    </div>
                  </button>
                </ToolbarMenu>
                {/* The pickers stay mounted outside the menu: a menu row
                    closes the menu as it clicks one, and the change event
                    still needs somewhere to land. */}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={OPENS}
                  className="as-sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void openText(file);
                    event.target.value = "";
                  }}
                />
                <input
                  ref={folderInputRef}
                  type="file"
                  className="as-sr-only"
                  // Not in React's typings, but every engine that can pick a
                  // directory honours it; the input degrades to a file picker
                  // elsewhere, and a lone JSON file still imports.
                  {...({ webkitdirectory: "", directory: "", multiple: true } as Record<string, unknown>)}
                  onChange={(event) => {
                    // Copied out before the input is reset: the FileList is
                    // the input's, and it is emptied along with the value.
                    const list = [...(event.target.files ?? [])];
                    if (list.length) {
                      const top = list[0]?.webkitRelativePath?.split("/")[0] || "folder";
                      runImport(`${top}/`, (into) => void loadFolder(list, into));
                    }
                    event.target.value = "";
                  }}
                />
                <input
                  ref={numbersInputRef}
                  type="file"
                  accept={NUMBER_FILES}
                  className="as-sr-only"
                  aria-label="Spreadsheet of numbers"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file) return;
                    void file.text().then((text) => {
                      if (!numbersIn.offer(text, file.name)) showToast(`${file.name} has no column of numbers beside one of names`);
                    });
                  }}
                />
              </>
            ) : null}

            {/* Offered only once something is dated — with no dates there is
                no timeline to scrub, and the button would be a dead end. */}
            {timeline.stops.length && !activeDiffBase && !canvasAway && ui.timeline ? (
              <button
                type="button"
                className={`as-btn${timelineActive ? " as-btn--on" : ""}`}
                onClick={() => (timelineActive ? setTimelineCursor(null) : enterTimeline())}
                aria-pressed={timelineActive}
                title={`Scrub through the ${timeline.stops.length} dated point${
                  timeline.stops.length === 1 ? "" : "s"
                } in this diagram`}
              >
                <UiIcon name="clock" />
                Timeline
              </button>
            ) : null}

            {/* The run history (events): offered once something recorded a change. */}
            {historyMoments.length && !activeDiffBase && !canvasAway && ui.timeline ? (
              <button
                type="button"
                className={`as-btn${historyAt !== null ? " as-btn--on" : ""}`}
                onClick={() => {
                  if (historyAt !== null) return setHistoryAt(null);
                  setTimelineCursor(null);
                  setHistoryAt(historyMoments.at(-1)!);
                }}
                aria-pressed={historyAt !== null}
                title={`Step through the ${historyMoments.length} recorded change${historyMoments.length === 1 ? "" : "s"} to this diagram's state — what each step looked like, and who changed it`}
              >
                <UiIcon name="clock" />
                History
              </button>
            ) : null}

            {!diffBase && ui.compare ? (
              <>
                <button
                  type="button"
                  className={`as-btn${activeDiffBase ? " as-btn--on" : ""}`}
                  onClick={() => compareInputRef.current?.click()}
                  title="Compare with a template file — added, removed, and changed vs that baseline"
                >
                  Compare
                </button>
                <input
                  ref={compareInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="as-sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void loadCompareFile(file);
                    event.target.value = "";
                  }}
                />
              </>
            ) : null}

            {onSave && !readOnly && ui.save ? (
              <button
                type="button"
                className={`as-btn as-btn--primary${dirty ? " as-btn--dirty" : ""}`}
                onClick={() => void handleSave()}
                disabled={saving}
                title={
                  saving
                    ? "Saving…"
                    : dirty
                      ? `Unsaved changes — Save (${modKey}S)`
                      : `Everything is saved (${modKey}S)`
                }
              >
                {/* The dot keeps its room when there is none, so that the first edit doesn't rewrap the toolbar and move the canvas under the pointer. */}
                {saving ? "Saving…" : dirty ? <>Save<span className="as-btn__dot"> •</span></> : "Save"}
              </button>
            ) : null}
          </div>
        </div>
        ) : null}

        {activeDiffBase && diff ? (
          <div className="as-diffbar" role="status">
            <span className="as-diffbar__chip as-diffbar__chip--added">+{diff.summary.added}</span>
            <span className="as-diffbar__chip as-diffbar__chip--removed">
              −{diff.summary.removed}
            </span>
            <span className="as-diffbar__chip as-diffbar__chip--changed">
              ~{diff.summary.changed}
            </span>
            {taskDiff ? (
              <span className="as-diffbar__tasks" title="What moved in the plan since the baseline">
                {[
                  taskDiff.added.length ? `+${taskDiff.added.length} task${taskDiff.added.length === 1 ? "" : "s"}` : "",
                  taskDiff.removed.length ? `−${taskDiff.removed.length} removed` : "",
                  taskDiff.closed.length ? `${taskDiff.closed.length} done` : "",
                  taskDiff.reopened.length ? `${taskDiff.reopened.length} reopened` : "",
                  taskDiff.scope ? `scope ${taskDiff.scope > 0 ? "+" : "−"}${Math.abs(taskDiff.scope)} pts` : "",
                ]
                  .filter(Boolean)
                  .join(" · ") || "No task changes"}
              </span>
            ) : null}
            <span className="as-diffbar__note">
              vs baseline — read-only view; the document is untouched
            </span>
            {anyTables ? (
              <button
                type="button"
                className={`as-btn${analysis.state?.kind === "changes" ? " as-btn--on" : ""}`}
                aria-pressed={analysis.state?.kind === "changes"}
                title="Column by column: what changed, and what it breaks"
                onClick={() => (analysis.state?.kind === "changes" ? closeAnalysis() : openAnalysis({ kind: "changes", impact: "all" }))}
              >
                Schema changes
              </button>
            ) : null}
            {!diffBase ? (
              <button type="button" className="as-btn" onClick={() => setCompareTemplate(null)}>
                Exit compare
              </button>
            ) : null}
          </div>
        ) : null}

        {timelineActive && !canvasAway ? (
          <TimelineScrubber
            timeline={timeline}
            at={timelineAt!}
            onScrub={setTimelineCursor}
            futureMode={timelineFuture}
            onFutureMode={setTimelineFuture}
            futureCount={timelineFutureCount}
            onExit={() => setTimelineCursor(null)}
            stampNotice={!readOnly}
          />
        ) : null}

        {historyAt !== null && historyMoments.length ? (
          <HistoryBar
            moments={historyMoments}
            at={historyAt}
            events={template.events ?? []}
            labelOf={(id) => template.nodes.find((n) => n.id === id)?.label ?? id}
            onAt={setHistoryAt}
            onExit={() => setHistoryAt(null)}
          />
        ) : null}

        {pins.length > 0 && !activeDiffBase ? (
          <PinStrip
            pins={pins}
            labelOf={fieldLabel}
            onJump={jumpToPin}
            onRemove={togglePin}
            onClear={() => setPins([])}
            pathsOpen={pathPanelOpen}
            onTogglePaths={togglePathPanel}
          />
        ) : null}

        {highlightBar ? <HighlightBar items={highlightItems} onClearAll={clearHighlights} /> : null}

        {(focusStack.length > 0 || (hierarchy?.below.length ?? 0) > 0) && !activeDiffBase ? (
          <Breadcrumbs
            path={[
              { id: null, label: String(template.meta?.title ?? "Overview") },
              ...focusStack.map((id) => ({
                id,
                label: template.nodes.find((n) => n.id === id)?.label ?? id,
              })),
              // The hierarchy view's folds: steps under the level, not levels.
              ...(hierarchy?.below ?? []).map((id) => ({
                id,
                label: `Under ${template.nodes.find((n) => n.id === id)?.label ?? id}`,
              })),
            ]}
            level={levelName}
            // Through `drillToLevel`, not the raw setter: every other way of
            // changing level fits the view to it, and on a big model a
            // breadcrumb that kept the previous zoom left you staring at a
            // handful of chips the size of a full stop.
            onNavigate={(index) => {
              if (index > focusStack.length) {
                setHierarchyBelow((hierarchy?.below ?? []).slice(0, index - focusStack.length));
                return;
              }
              setHierarchyBelow([]);
              drillToLevel(focusStack.slice(0, index));
            }}
            onExit={() => {
              setHierarchyBelow([]);
              drillToLevel([]);
            }}
          >
            {absent && !canvasAway && !activeDiffBase ? <LevelAbsent key={focusId} {...absent} onShow={(ids) => showHere(ids, true)} /> : null}
          </Breadcrumbs>
        ) : null}

        <div
          ref={canvasRef}
          className={`as-canvas as-canvas--tool-${tool}${dropActive ? " as-canvas--dropping" : ""}${activeDiffBase ? " as-canvas--diff" : ""}${hierarchyOn ? " as-canvas--hierarchy" : ""}${hotspotsOn ? " as-canvas--hotspots" : ""}${roadmapAxis ? " as-canvas--roadmap" : ""}`}
          onDrop={onDrop}
          onDragOver={onDragOver}
          onDragLeave={() => setDropActive(false)}
          // Capture, so the band is armed before React Flow's own pane
          // handler sees the press.
          onPointerDownCapture={onCanvasPointerDown}
          onPointerUpCapture={sweep.onPointerUpCapture}
          onPointerUp={(event) => {
            mergeBase.current = null;
            sweep.onPointerUp(event);
          }}
          // Bubble, not capture: React Flow's own toggle has run by now.
          onClick={sweep.onClick}
        >
          {refPanel && refView && !activeDiffBase ? (
            <ReferencePanel
              pin={refPanel}
              view={refView}
              labelOf={fieldLabel}
              nodeLabel={(id) => template.nodes.find((n) => n.id === id)?.label ?? id}
              onFollow={followLink}
              onNavigateField={navigateToField}
              onJump={jumpToRefSubject}
              onClose={closeRefPanel}
            />
          ) : pathPanelOpen && routeView && !activeDiffBase ? (
            <FieldPathPanel
              view={routeView}
              pins={pins}
              labelOf={fieldLabel}
              nodeLabel={(id) => template.nodes.find((n) => n.id === id)?.label ?? id}
              undirected={routeUndirected}
              onUndirectedChange={setRouteUndirected}
              mode={routeMode}
              onModeChange={setRouteMode}
              hoverRoute={hoverRoute}
              onHoverRoute={setHoverRoute}
              stickyRoute={stickyRoute}
              onPickRoute={pickRoute}
              routesExpanded={routesExpanded}
              onRoutesExpandedChange={setRoutesExpanded}
              hoverKey={hoverKey}
              onHoverKey={setHoverKey}
              stickyKey={stickyKey}
              onPickKey={pickKey}
              onNavigate={navigateToNode}
              onJumpToPin={jumpToPin}
              onClose={() => setPathPanelOpen(false)}
              sqlFor={(walk, opts) => routeSql(templateRef.current, walk, opts)}
              onCopySql={(text) => void copyText(text).then((ok) => showToast(ok ? "SQL copied" : "Could not copy — select the SQL instead"))}
              {...(!readOnly && pins.length >= 2 ? { onSave: () => saveAnalysis("paths") } : {})}
            />
          ) : aiPanelVisible ? (
            <div className="as-panel as-panel--ai" ref={aiPanelRef}>
              <div className="as-panel__head">
                <h2 className="as-panel__title">Adjust with AI</h2>
                <div className="as-panel__headactions">
                  {chat.length ? (
                    <button
                      type="button"
                      className="as-panel__exitlink"
                      onClick={() => setChat([])}
                      disabled={busy}
                      title="Start a new conversation — the diagram stays as it is"
                    >
                      New chat
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="as-btn as-btn--icon"
                    onClick={() => setPanelOpen(false)}
                    aria-label="Close panel"
                  >
                    <UiIcon name="close" />
                  </button>
                </div>
              </div>

              {focusId ? (
                <p className="as-panel__scopechip">
                  Adjusting inside: “
                  {template.nodes.find((n) => n.id === focusId)?.label ?? focusId}” ·{" "}
                  {levelName}
                </p>
              ) : null}

              <AiModelSelect models={aiModels} value={aiModel} onChange={onAiModelChange} disabled={busy} />

              <div className="as-chat" ref={chatThreadRef} role="log" aria-label="Conversation">
                {chat.length ? (
                  chat.map((entry) => (
                    <div
                      key={entry.id}
                      className={`as-chat__msg as-chat__msg--${entry.role}${entry.failed ? " as-chat__msg--failed" : ""}`}
                    >
                      <p className="as-chat__text">{entry.text}</p>
                      {entry.detail ? <p className="as-chat__detail">{entry.detail}</p> : null}
                      {entry.lost?.map((line) => (
                        <p key={line} className="as-chat__lost">
                          {line}
                        </p>
                      ))}
                    </div>
                  ))
                ) : (
                  <p className="as-chat__empty">
                    Ask for a change and the model edits the diagram in place — the layout you
                    arranged stays put. Each change is one undo step.
                  </p>
                )}
                {busy && chat.at(-1)?.role === "user" ? (
                  <div className="as-chat__msg as-chat__msg--assistant as-chat__msg--pending">Working on it…</div>
                ) : null}
              </div>

              <div className="as-chat__composer">
                <textarea
                  className="as-textarea as-chat__input"
                  rows={2}
                  value={refineInput}
                  aria-label="Message"
                  onChange={(event) => setRefineInput(event.target.value)}
                  placeholder={
                    focusId
                      ? '"add a cache between these" · "split the parser"'
                      : '"make the queue edges dotted" · "add a CDN"'
                  }
                  onKeyDown={(event) => {
                    // Enter sends, as a chat does; Shift+Enter is a new line.
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      void sendChat();
                    }
                  }}
                />
                {busy && chat.at(-1)?.role === "user" ? (
                  <button type="button" className="as-btn as-btn--outline" onClick={() => abortRef.current?.abort()}>
                    Stop
                  </button>
                ) : (
                  <button
                    type="button"
                    className="as-btn as-btn--primary"
                    onClick={() => void sendChat()}
                    disabled={busy || !refineInput.trim()}
                  >
                    Send
                  </button>
                )}
              </div>

              <details
                className="as-panel__section as-panel__create"
                open={createOpen}
                onToggle={(event) => setCreateOpen(event.currentTarget.open)}
              >
                <summary className="as-panel__label">New diagram from a description</summary>
                <div className="as-panel__createbody">
                  {focusId ? (
                    // Generate replaces the WHOLE document — the one thing nobody
                    // means while staring at one component's internals.
                    <p className="as-panel__scopednote">
                      Generate replaces the whole diagram —{" "}
                      <button type="button" className="as-panel__exitlink" onClick={() => drillTo([])}>
                        Exit focus
                      </button>{" "}
                      to use it.
                    </p>
                  ) : (
                    <>
                      <textarea
                        className="as-textarea"
                        value={createInput}
                        onChange={(event) => setCreateInput(event.target.value)}
                        placeholder="Paste requirements, source code, or plain English…"
                      />
                      <button
                        type="button"
                        className="as-btn as-btn--primary"
                        onClick={() => void runGenerate()}
                        disabled={busy || !createInput.trim()}
                      >
                        {busy && chat.at(-1)?.role !== "user" ? "Designing…" : "Generate diagram"}
                      </button>
                    </>
                  )}
                  {error ? <div className="as-error">{error}</div> : null}
                </div>
              </details>

              <p className="as-panel__foot">
                {answeredBy ? <>Answered by {answeredBy}. </> : null}
                The model is prompted with the schema generated from this editor&apos;s registry, and
                sees the diagram as it is when you send.
              </p>
            </div>
          ) : usageOpen && usageIndex && usageResult && !activeDiffBase ? (
            <KeyUsagePanel
              index={usageIndex}
              results={usageResults}
              query={usageQuery}
              onQueryChange={setUsageQuery}
              keysOnly={usageKeysOnly}
              onKeysOnlyChange={setUsageKeysOnly}
              inconsistentOnly={usageInconsistentOnly}
              onInconsistentOnlyChange={setUsageInconsistentOnly}
              variantFocus={usageVariant && usageKeys.includes(usageVariant.id) ? usageVariant : null}
              onVariantFocus={setUsageVariant}
              chosen={usageKeys}
              onToggle={toggleUsageKey}
              onClear={() => setUsageKeys([])}
              match={usageMatch}
              onMatchChange={setUsageMatch}
              includeTargets={usageTargets}
              onIncludeTargetsChange={setUsageTargets}
              coverage={usageResult}
              nodeLabel={(id) => template.nodes.find((n) => n.id === id)?.label ?? id}
              onHover={setUsageHover}
              onNavigate={(id, fields) => {
                navigateToNode(id);
                setHighlightFields(fields.length ? new Set(fields.map(fieldKey)) : NO_FIELDS);
              }}
              onClose={() => setUsageOpen(false)}
              {...(!readOnly && usageKeys.length ? { onSave: () => saveAnalysis("usage") } : {})}
            />
          ) : analysis.element && (!activeDiffBase || analysis.state?.kind === "changes") ? (
            analysis.element
          ) : null}

          {/* The Select tool's rubber band. Positioned and shown imperatively
              (see marquee.ts): it moves every frame, and this component is far
              too large to re-render sixty times a second for a rectangle. */}
          {banding ? <div ref={bandRef} className="as-marquee" hidden /> : null}

          {activeDiffBase && diff ? (
            <DiffCanvas base={activeDiffBase} current={template} diff={diff} controls={ui.canvasControls} />
          ) : hierarchyOn && hierarchy ? (
            <HierarchyCanvas
              view={hierarchy}
              {...(ui.hierarchy ? { onShowAllChange: setHierarchyAll } : {})}
              onInside={openHierarchyLevel}
              onBelow={openHierarchyBelow}
              {...(ui.hierarchy ? { onOpen: showInDiagram } : {})}
              onOutside={navigateToNode}
              {...(onHostNodeClick ? { onCellClick: onHostNodeClick } : {})}
              controls={ui.canvasControls}
              paneRef={hierarchyPane}
              onZoomChange={onHierarchyZoom}
              markedId={hierarchyMark ? (hierarchy.cellOf[hierarchyMark] ?? null) : null}
              onPaneClick={clearHierarchyMark}
              selectedId={hierarchyPick}
              selectedIds={selectedNodeIds}
              onSelect={hierarchyBuild.pick}
              {...(!readOnly
                ? {
                    onAdd: hierarchyBuild.add,
                    canAdd: hierarchyBuild.canAdd,
                    onInsert: hierarchyBuild.insert,
                    canInsert: hierarchyBuild.canInsert,
                    onRename: hierarchyBuild.rename,
                    onNameKey: hierarchyBuild.nameKey,
                    nextBox: hierarchyBuild.nextBox,
                    onNext: hierarchyBuild.next,
                    onAddFirst: hierarchyBuild.addFirst,
                    onConnect: hierarchyBuild.connect,
                    onMoveUnder: hierarchyBuild.moveUnder,
                    onReorder: hierarchyBuild.reorder,
                    onSelectLine: hierarchyBuild.pickLine,
                    selectedEdgeIds,
                  }
                : {})}
            />
          ) : hotspots ? (
            <HotspotsView
              key={focusId ?? ""}
              view={hotspots}
              arrows={hotspotChoice.arrows}
              // Which end is the bad one belongs to the number, so another number is read afresh.
              onNumber={(number) => setHotspotChoice(({ lowIsWorse: _low, together: _together, ...choice }) => ({ ...choice, number }))}
              onLowIsWorse={(lowIsWorse) => {
                setHotspotChoice((choice) => ({ ...choice, lowIsWorse }));
                reshade({ lowIsWorse });
              }}
              onTogether={(together) => {
                setHotspotChoice((choice) => ({ ...choice, together }));
                reshade({ together });
              }}
              {...(hotspots.number.counted ? {} : { shaded: { on: shade?.by === hotspots.number.id, onChange: (on: boolean) => (on ? reshade({}, true) : setShade(undefined)) } })}
              onArrows={(arrows) => setHotspotChoice((choice) => ({ ...choice, arrows }))}
              onOrder={(order) => setHotspotChoice((choice) => ({ ...choice, order }))}
              onShow={navigateToNode}
              onInside={openHierarchyLevel}
              {...(!readOnly
                ? {
                    onSetValue: (id: string, value: number | undefined) => void applyTemplate(setHotspotValue(templateRef.current, id, hotspots.number, value), { fit: false }),
                    onAddNumber: (name: string) => {
                      const added = addHotspotNumber(templateRef.current, name);
                      if (!added) {
                        showToast(`"${name.trim()}" can't be added as a number`);
                        return false;
                      }
                      if (added.template !== templateRef.current) applyTemplate(added.template, { fit: false });
                      setHotspotChoice(({ lowIsWorse: _low, together: _together, ...choice }) => ({ ...choice, number: added.id }));
                      return true;
                    },
                    ...(ui.import
                      ? { onBringNumbers: { pick: () => numbersInputRef.current?.click(), paste: (text: string) => numbersIn.offer(text, "what you pasted") } }
                      : {}),
                  }
                : {})}
              {...(ui.export ? { onDownload: () => download(new Blob([hotspotCsv(hotspots)], { type: "text/csv;charset=utf-8" }), `${filename}-hotspots.csv`) } : {})}
            />
          ) : (
          <ReactFlow
            nodes={canvasNodes}
            edges={displayEdges}
            onNodeMouseEnter={
              trackHover || onNodeHover
                ? (_, node) => {
                    if (trackHover && (edgesOnHover || dependencyEnds.has(node.id))) setHoveredNodeId(node.id);
                    const id = onNodeHover ? documentSelection([node.id], []).nodes[0] : undefined;
                    if (id !== undefined) onNodeHover!(id);
                  }
                : undefined
            }
            onNodeMouseLeave={
              trackHover || onNodeHover
                ? (_, node) => {
                    if (trackHover) setHoveredNodeId((current) => (current === node.id ? null : current));
                    if (onNodeHover && documentSelection([node.id], []).nodes.length) onNodeHover(null);
                  }
                : undefined
            }
            onMoveEnd={
              onViewportChange
                ? (_, viewport) => onViewportChange({ x: viewport.x, y: viewport.y, zoom: viewport.zoom })
                : undefined
            }
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onConnectStart={onConnectStart}
            onConnectEnd={onConnectEnd}
            onNodeDragStart={onNodeDragStart}
            onNodeDrag={onNodeDrag}
            onNodeDragStop={onNodeDragStop}
            onSelectionChange={onSelectionChange}
            // Only when the READOUT would change. Storing the raw zoom put a
            // state update — and a re-render of this whole component — on
            // every frame of every pan, for a number that shows two digits.
            onMove={(_, viewport) =>
              setZoom((current) =>
                Math.round(current * 100) === Math.round(viewport.zoom * 100)
                  ? current
                  : viewport.zoom,
              )
            }
            onPaneClick={(event) => {
              setOpenMenu(null);
              setContextMenu(null);
              // With ⇧ or ⌘/Ctrl held it is a miss while picking things, and
              // changes nothing: the selection is put back (line-sweep.ts,
              // `mergeBase`), so the marks stay as well.
              if (event.shiftKey || event.metaKey || event.ctrlKey) return;
              // A click on empty canvas is "done looking": it lifts the row
              // and table marks along with the menus. (Selection is cleared
              // by React Flow itself; the marks effect deliberately ignores
              // an EMPTY selection, since a drill empties it on the way.)
              setHighlightFields(NO_FIELDS);
            }}
            onNodeClick={
              levelPick
                ? (event, node) => {
                    if (!isZoneNodeId(node.id)) levelAdd.take(node.id, event.shiftKey);
                  }
                : onHostNodeClick
                ? (event, node) => {
                    const id = documentSelection([node.id], []).nodes[0];
                    if (id !== undefined) onHostNodeClick(id, event);
                  }
                : undefined
            }
            onNodeDoubleClick={
              onHostNodeDoubleClick
                ? (event, node) => {
                    const id = documentSelection([node.id], []).nodes[0];
                    if (id !== undefined) onHostNodeDoubleClick(id, event);
                  }
                : undefined
            }
            onEdgeClick={(event, edge) => {
              const side = levelCardSide(edge.source) ?? levelCardSide(edge.target);
              if (side) return pickSide(side, event.shiftKey);
              const id = onHostEdgeClick && documentSelection([], [edge.id]).edges[0];
              if (id !== undefined) onHostEdgeClick?.(id, event);
            }}
            onNodeContextMenu={(event, node) => openContextMenu(event, node.id)}
            onEdgeContextMenu={(event, edge) => openContextMenu(event, undefined, edge.id)}
            onPaneContextMenu={(event) => openContextMenu(event as React.MouseEvent)}
            nodeTypes={CANVAS_NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            // Manual mode makes React Flow honour each element's own zIndex.
            // In the default "basic" mode an edge touching a nested node
            // inherits that node's z (1000+), so splines ride over other
            // nodes — they must always travel under them (see EDGE_Z_INDEX).
            zIndexMode="manual"
            elevateEdgesOnSelect={false}
            defaultEdgeOptions={DEFAULT_EDGE_OPTIONS}
            connectionMode={ConnectionMode.Loose}
            // Only the Cursor tool moves and wires things. Under Select a drag
            // is a band and under Pan it is a pan, so leaving nodes draggable
            // would have every gesture start by shoving whatever it began on.
            nodesDraggable={!readOnly && tool === "cursor" && !levelPick}
            nodesConnectable={!readOnly && tool === "cursor" && !levelPick}
            elementsSelectable={!levelPick}
            // The component owns Delete/Backspace so it can cascade to children.
            deleteKeyCode={null}
            // …and the arrow keys, so they move the SELECTION rather than the
            // one focused node. React Flow's built-in nudge would otherwise
            // fire alongside ours and move a focused node twice per press.
            disableKeyboardA11y
            // Double-click means DRILL now (nodes.tsx) — pane zoom on the same
            // gesture would fight it, and React Flow's dblclick-zoom plumbing
            // swallows the event before node handlers see it on
            // non-draggable (readOnly) nodes.
            zoomOnDoubleClick={false}
            // Shift as well as ⌘/Ctrl. React Flow's default is the platform
            // modifier alone, but Shift+click is what Figma, Excalidraw and
            // draw.io all extend a selection with — and it was doing nothing
            // here, so the second click replaced the selection instead.
            multiSelectionKeyCode={["Meta", "Control", "Shift"]}
            // React Flow bands on ⇧+drag whatever `selectionOnDrag` says, and
            // under Select that would draw a second band over ours (and under
            // Pan, one where the user asked for a pan). Ours reads the
            // modifier itself, so ⇧ still means "add to the selection".
            selectionKeyCode={tool === "cursor" ? undefined : null}
            // On a COARSE pointer a one-finger drag has to pan: there is no
            // modifier to hold and no second button to pan with, so
            // rubber-band-on-drag left a touch user unable to move the canvas
            // at all. On a mouse, drag-to-select stays the default and pan
            // lives on the middle button, space, and the scroll wheel.
            //
            // Select hands the band to ours instead (marquee.ts), and Pan puts
            // the canvas back on the left button, which is the whole tool.
            selectionOnDrag={tool === "cursor" && !coarsePointer}
            panOnDrag={
              tool === "pan" || (tool === "cursor" && coarsePointer) ? true : [1, 2]
            }
            // Touch a box and it is in the selection. Requiring full
            // enclosure means a rubber band round "these four services" has to
            // clear every edge of every one of them, and misses whichever card
            // sticks out — which is not what a rubber band means anywhere else.
            selectionMode={SelectionMode.Partial}
            onSelectionEnd={selectEnclosedEdges}
            panOnScroll
            // A roadmap places cards by their dates, and any day must be reachable.
            snapToGrid={snapEnabled && arrangeMode !== "roadmap"}
            snapGrid={[12, 12]}
            selectNodesOnDrag={false}
            // A press that stays within a few pixels of where it landed is a
            // click, on a box and on bare canvas alike — the same reach the
            // Select tool's band and the ⇧+click run already allow. React
            // Flow's own limit is 1 pixel: a hand on a trackpad moves that
            // far while it clicks, so the click was taken for a drag that
            // went nowhere, and a ⌘+click picked nothing at all.
            nodeDragThreshold={DRAG_THRESHOLD}
            paneDragThreshold={DRAG_THRESHOLD}
            fitView
            fitViewOptions={{ padding: fitPaddingRef.current, maxZoom: FIT_MAX_ZOOM }}
            minZoom={FIT_MIN_ZOOM}
            maxZoom={2.5}
            proOptions={{ hideAttribution: false }}
          >
            <Background variant={BackgroundVariant.Dots} gap={24} size={1.2} color="var(--as-grid-dot)" />
            {/* The calendar under a plan laid out by date: on the top level
                only, where the canvas IS the axis. The ruler comes before the
                corner panels, so they paint over it. */}
            {roadmapAxis ? (
              <>
                <RoadmapBackdrop axis={roadmapAxis} today={today} unscheduledEdge={roadmapUnscheduled} />
                <RoadmapBaselines marks={roadmapBaselines} />
                <RoadmapRuler axis={roadmapAxis} today={today} unscheduledEdge={roadmapUnscheduled} />
              </>
            ) : null}
            <LineageOverlay links={lineageOnScreen} reps={canvasReps} />
            {quickAddFrom ? (
              <QuickAddHandles
                // Remounted per card, so a focused arrow does not carry over.
                key={quickAddFrom.id}
                nodeId={quickAddFrom.id}
                kindLabel={kindDef(registry, (quickAddFrom.data as DiagramNodeData).kind).label}
                // A task's assignee tabs hang one 16px row under its box, and a topic's fold mark stands off its outer side.
                hang={hasAssigneeStrip(quickAddFrom.data as DiagramNodeData) ? { bottom: 16 } : trees.foldSide(quickAddFrom.data as DiagramNodeData)}
                titles={trees.sideTitles(quickAddFrom.id)}
                // Zones don't apply on a drilled-in canvas (see onNodeDragStop).
                tint={containerInk(quickAddFrom, nodes, focusId ? [] : (template.zones ?? []), registry)}
                onAdd={(side) => quickAdd(quickAddFrom.id, side)}
              />
            ) : null}
            {focusId && !readOnly && tool === "cursor" && !levelPick && !activeDiffBase ? (
              <LevelAddControls
                key={`sides:${focusId}`}
                frameId={`${BOUNDARY_NODE_PREFIX}${focusId}`}
                filled={filledSides}
                sides={sidesHere}
                functions={functionLevel}
                onChoose={levelAdd.choose}
                onNew={levelAdd.addNew}
              />
            ) : null}
            {/* An empty level, said in the frame it is about: what feeds the box
                and what it offers can stand round it before anything is inside. */}
            {emptyFrame ? (
              <ViewportPortal>
                <div
                  className="as-focus-empty nopan"
                  role="status"
                  style={{ transform: `translate(${emptyFrame.position.x}px, ${emptyFrame.position.y}px)`, width: emptyFrame.width, height: emptyFrame.height }}
                >
                  <div className="as-focus-empty__card">
                    <p className="as-focus-empty__title">
                      “{template.nodes.find((n) => n.id === focusId)?.label ?? focusId}” has no
                      internals yet.
                    </p>
                    {/* The level this canvas IS, named as the breadcrumb bar names
                        it — "its next C4 level" read as C4 · Code one level down. */}
                    {readOnly ? null : (
                      <p className="as-focus-empty__hint">
                        Anything you add here sits inside it, at{" "}
                        <span className="as-focus-empty__level">{levelName}</span>.
                      </p>
                    )}
                    {absent?.above.length ? (
                      <p className="as-focus-empty__hint">
                        On the level above it is joined to {absent.above.length === 1 ? absent.above[0]!.label : `${absent.above.length} others`}.{" "}
                        <button type="button" className="as-panel__exitlink" onClick={() => showHere(absent.above.map(({ id }) => id), true)}>
                          Bring {absent.above.length === 1 ? "it" : "them"} in
                        </button>
                      </p>
                    ) : null}
                    {!readOnly ? (
                      <div className="as-focus-empty__actions">
                        <button
                          type="button"
                          className="as-btn as-btn--outline"
                          onClick={() => addNode("service")}
                        >
                          <UiIcon name="plus" />
                          Add node
                        </button>
                        {generate && ui.ai ? (
                          <button
                            type="button"
                            className="as-btn as-btn--primary"
                            onClick={() => setPanelOpen(true)}
                          >
                            <UiIcon name="sparkle" />
                            Draft with AI
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              </ViewportPortal>
            ) : null}
            {levelPick ? (
              <LevelPickBar
                side={levelPick.side}
                name={template.nodes.find((n) => n.id === levelPick.focus)?.label.trim() || "this box"}
                functions={isFunctionLevel(template, levelPick.focus)}
                taken={levelPick.taken.length}
                onNew={() => levelAdd.addNew(levelPick.side)}
                onLeave={levelAdd.leave}
              />
            ) : null}
            {/* Drawn in flow coordinates so the guide stays on the line it
                names at any zoom. */}
            {dragGuides ? (
              <ViewportPortal>
                <div
                  className={`as-align-guide as-align-guide--${dragGuides.axis}`}
                  style={
                    dragGuides.axis === "x"
                      ? {
                          transform: `translate(${dragGuides.at}px, ${dragGuides.from}px)`,
                          height: dragGuides.to - dragGuides.from,
                        }
                      : {
                          transform: `translate(${dragGuides.from}px, ${dragGuides.at}px)`,
                          width: dragGuides.to - dragGuides.from,
                        }
                  }
                />
              </ViewportPortal>
            ) : null}
            {/* The canvas's own fit button fits the boxes alone, and asks for it in a
                way that lands after anything set here. This one, in its place, fits
                the lines too. */}
            {ui.canvasControls ? (
            <Controls showInteractive={false} showFitView={false}>
              <ControlButton className="react-flow__controls-fitview" onClick={() => fitPicture(250)} title="Fit View" aria-label="Fit View">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 30" aria-hidden="true">
                  <path d="M3.692 4.63c0-.53.4-.938.939-.938h5.215V0H4.708C2.13 0 0 2.054 0 4.63v5.216h3.692V4.631zM27.354 0h-5.2v3.692h5.17c.53 0 .984.4.984.939v5.215H32V4.631A4.624 4.624 0 0027.354 0zm.954 24.83c0 .532-.4.94-.939.94h-5.215v3.768h5.215c2.577 0 4.631-2.13 4.631-4.707v-5.139h-3.692v5.139zm-23.677.94c-.531 0-.939-.4-.939-.94v-5.138H0v5.139c0 2.577 2.13 4.707 4.708 4.707h5.138V25.77H4.631z" />
                </svg>
              </ControlButton>
            </Controls>
            ) : null}
            {minimap ? (
              <SafeMiniMap
                pannable
                zoomable
                bgColor="var(--as-surface)"
                maskColor="color-mix(in srgb, var(--as-bg) 70%, transparent)"
                nodeColor={(node) =>
                  isZoneNodeId(node.id)
                    ? zoneInk(registry, (node.data as unknown as ZoneNodeData).zone)
                    : ((node.data as DiagramNodeData).topic?.color ?? kindDef(registry, (node.data as DiagramNodeData).kind).accent)
                }
              />
            ) : null}

            {/* Corner legend: the infra key, and the lit paths. One panel for
                both — React Flow stacks nothing, so a second top-right panel
                would sit on top of the first. Corner-anchored so it reads as
                a map key. */}
            {legendOn && legendHasRows ? (
              <Panel position={symbols ? "top-right" : legendAt} className={`as-legend${symbols ? " as-legend--keyed" : ""}`}>
                {/* The key to the notation leads: what each shape and colour
                    is, then what the lines mean. Its rows are this canvas's. */}
                {symbols ? (
                  <div className="as-legend__key">
                    {symbols.kinds.length ? (
                      <div role="list" aria-label="Elements">
                        {legendTitle("elements", "Elements")}
                        {legendFolded.has("elements") ? null : symbols.kinds.map((row) => {
                          const def = kindDef(registry, row.kind);
                          return (
                            <div key={row.kind} className="as-legend__row" role="listitem">
                              <KindSwatch kind={row.kind} def={def} iconPaths={iconArt(registry, def.icon)?.paths} iconImage={iconArt(registry, def.icon)?.image} />
                              <span className="as-legend__label">{def.label}</span>
                              {row.count > 1 ? <span className="as-legend__count">{row.count}</span> : null}
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                    {symbols.styles.length || symbols.colors.length || symbols.badges.length ? (
                      <div className={symbols.kinds.length ? "as-legend__section" : undefined} role="list" aria-label="Lines">
                        {legendTitle("lines", "Lines")}
                        {legendFolded.has("lines") ? null : symbols.styles.map((row) => (
                          <div key={`style-${row.style}`} className="as-legend__row" role="listitem">
                            <LineSwatch style={row.style} />
                            <LegendMeaning
                              value={row.label}
                              stated={row.stated}
                              placeholder={`What ${row.style} means`}
                              label={`Meaning of ${row.style} lines`}
                              {...(readOnly ? {} : { onCommit: (next: string) => setSymbolMeaning("style", row.style, next) })}
                            />
                            <span className="as-legend__count">{row.count}</span>
                          </div>
                        ))}
                        {legendFolded.has("lines") ? null : symbols.colors.map((row) => (
                          <div key={`color-${row.color}`} className="as-legend__row" role="listitem">
                            <LineSwatch color={row.color} />
                            <LegendMeaning
                              value={row.label}
                              stated={!!row.label}
                              placeholder={`What ${row.color} means`}
                              label={`Meaning of ${row.color} lines`}
                              {...(readOnly ? {} : { onCommit: (next: string) => setSymbolMeaning("color", row.color, next) })}
                            />
                            <span className="as-legend__count">{row.count}</span>
                          </div>
                        ))}
                        {legendFolded.has("lines") ? null : symbols.badges.map((row) => (
                          <div key={`badge-${row.text}`} className="as-legend__row" role="listitem">
                            <BadgeSwatch
                              badge={row.badge}
                              color={row.color}
                              width={Math.max(24, ...symbols.badges.map((b) => endBadgeSwatch(b.badge, 0, 0).w + 2))}
                            />
                            <LegendMeaning
                              value={row.label}
                              stated={!!row.label}
                              placeholder={`What ${row.text} means`}
                              label={`Meaning of the ${row.text} badge`}
                              {...(readOnly ? {} : { onCommit: (next: string) => setSymbolMeaning("badge", row.text, next) })}
                            />
                            <span className="as-legend__count">{row.count}</span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {legendRows.length ? (
                  <>
                    {legendTitle("infrastructure", "Infrastructure")}
                    {legendFolded.has("infrastructure") ? null : legendRows.map((row) => (
                      <div key={row.id} className="as-legend__row">
                        <span
                          className="as-legend__swatch"
                          style={{ "--as-legend-color": row.def.color } as CSSProperties}
                        />
                        {row.def.label}
                        {legendRows.length > 1 || row.count > 1 ? (
                          <span className="as-legend__count">{row.count}</span>
                        ) : null}
                      </div>
                    ))}
                    {template.nodes.length - visibility.nodes.size > 0 && !legendFolded.has("infrastructure") ? (
                      <p className="as-legend__hidden">
                        {template.nodes.length - visibility.nodes.size} node
                        {template.nodes.length - visibility.nodes.size === 1 ? "" : "s"} hidden by this
                        selection
                      </p>
                    ) : null}
                  </>
                ) : null}
                {teamRows.length ? (
                  <div className={legendRows.length ? "as-legend__section" : undefined} role="list" aria-label="Teams">
                    {legendTitle("teams", "Teams")}
                    {legendFolded.has("teams") ? null : teamRows.map((row) => (
                      <div key={row.team} className="as-legend__row" role="listitem">
                        <span className="as-legend__swatch" style={{ "--as-legend-color": row.color } as CSSProperties} />
                        <span className="as-legend__label">{row.team}</span>
                        {row.count > 1 ? <span className="as-legend__count">{row.count}</span> : null}
                      </div>
                    ))}
                  </div>
                ) : null}
                {relationRows.length ? (
                  <div className={legendRows.length || teamRows.length ? "as-legend__section" : undefined} role="list" aria-label="Relationships">
                    {legendTitle("relationships", "Relationships")}
                    {legendFolded.has("relationships") ? null : relationRows.map((row) => (
                      <div key={row.id} className="as-legend__row" role="listitem" title={row.def.description || undefined}>
                        <RelationSwatch def={row.def} />
                        {row.def.label}
                        {relationRows.length > 1 || row.count > 1 ? (
                          <span className="as-legend__count">{row.count}</span>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
                {activePaths.length ? (
                  <div className={legendRows.length || teamRows.length || relationRows.length ? "as-legend__section" : undefined}>
                    {legendTitle("paths", "Paths")}
                    {legendFolded.has("paths") ? null : activePaths.map((path) => (
                      <div key={path.id} className="as-legend__row">
                        <span
                          className="as-legend__swatch"
                          style={{ "--as-legend-color": `var(--as-edge-${path.color})` } as CSSProperties}
                        />
                        {path.title}
                      </div>
                    ))}
                  </div>
                ) : null}
                {transientPaths.length ? (
                  <div className={legendRows.length || teamRows.length || relationRows.length || activePaths.length ? "as-legend__section" : undefined}>
                    {legendTitle("routes", "Routes")}
                    {legendFolded.has("routes") ? null : transientPaths.map((path) => (
                      <div key={path.id} className="as-legend__row">
                        <span
                          className="as-legend__swatch"
                          style={{ "--as-legend-color": `var(--as-edge-${path.color})` } as CSSProperties}
                        />
                        <span className="as-legend__label">{path.title}</span>
                      </div>
                    ))}
                    {routeView && routeView.routes.length > ROUTE_CAP && !legendFolded.has("routes") ? (
                      <button
                        type="button"
                        className="as-legend__expand"
                        aria-expanded={routesExpanded}
                        onClick={() => setRoutesExpanded(!routesExpanded)}
                      >
                        {routesExpanded ? "Show fewer" : `Show all ${routeView.routes.length} routes`}
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {criticalWalk ? (
                  <div
                    className={legendRows.length || teamRows.length || relationRows.length || activePaths.length || transientPaths.length ? "as-legend__section" : undefined}
                    role="group"
                    aria-label="Critical path"
                  >
                    {legendTitle("critical", "Critical path")}
                    {legendFolded.has("critical") ? null : (
                      <div className="as-legend__row" title={criticalWalk.by === "dates" ? "The chain of tasks with no room to slip — what decides when the plan ends, by its dates" : "The chain of prerequisites with the most work left — what decides when the plan can finish. By points: give the tasks dates to go by those"}>
                        <span className="as-legend__swatch" style={{ "--as-legend-color": "var(--as-edge-amber)" } as CSSProperties} />
                        <span className="as-legend__label">
                          {criticalLength(criticalWalk)} · {criticalWalk.nodes.length} steps
                        </span>
                      </div>
                    )}
                  </div>
                ) : null}
                {taskGraph ? (
                  // The plan at a glance: how far it has come, and the tasks
                  // worth a look — each count a shortcut to the View filter.
                  <div
                    className={
                      legendRows.length || teamRows.length || relationRows.length || activePaths.length || transientPaths.length || criticalWalk
                        ? "as-legend__section"
                        : undefined
                    }
                    role="group"
                    aria-label="Plan"
                  >
                    {legendTitle("plan", "Plan")}
                    {planWords && !legendFolded.has("plan") ? (
                      // Are we late? A click lights the chain that decides it.
                      <button
                        type="button"
                        className={`as-legend__status as-legend__status--${planWords.tone}`}
                        aria-pressed={showCritical}
                        title={showCritical ? "Put out the critical path" : "Show what decides it"}
                        onClick={() => setShowCritical((on) => !on)}
                      >
                        <strong>{planWords.short}</strong> {planWords.line}
                      </button>
                    ) : null}
                    {planWords && !readOnly && taskGraph.inTheWay.length && !legendFolded.has("plan") ? (
                      <button type="button" className="as-legend__expand" title="Give each task that starts before what it waits on is done the first dates that work" onClick={moveLaterTasks}>
                        Move {taskGraph.inTheWay.length === 1 ? "1 later one" : `${taskGraph.inTheWay.length} later ones`} along
                      </button>
                    ) : null}
                    {taskGraph.plan.tasks && !legendFolded.has("plan") ? (
                      <div className="as-legend__plan" title={`${taskGraph.plan.done} of ${taskGraph.plan.tasks} tasks done`}>
                        <span className="as-legend__bar" aria-hidden="true">
                          <span style={{ width: `${Math.round(rollupFraction(taskGraph.plan) * 100)}%` }} />
                        </span>
                        <span className="as-legend__count">{rollupLabel(taskGraph.plan)}</span>
                      </div>
                    ) : null}
                    <div className="as-legend__states">
                      {/* The worth-a-look counts, and whichever filter is on —
                          kept here even at 0, or picked from the View menu, or
                          with the section folded, so the receded canvas always
                          has its way back. */}
                      {(
                        [
                          ["open", taskGraph.plan.tasks - taskGraph.plan.done, "open"],
                          ["ready", taskGraph.ready.size, "ready"],
                          ["started", taskGraph.doc.nodes.filter((n) => n.kind === TASK_KIND && !n.done && isStarted(n)).length, "in progress"],
                          ["blocked", taskGraph.blocked.size, "blocked"],
                          ["overdue", [...taskGraph.overdue].filter((id) => taskGraph.doc.nodes.some((n) => n.id === id && n.kind === TASK_KIND)).length, "overdue"],
                        ] as const
                      )
                        .filter(
                          ([kind, count]) =>
                            taskFilter === kind || (!legendFolded.has("plan") && count > 0 && kind !== "open" && kind !== "started"),
                        )
                        .map(([kind, count, label]) => (
                          <button
                            key={kind}
                            type="button"
                            className={`as-legend__state as-legend__state--${kind}${taskFilter === kind ? " as-legend__state--on" : ""}`}
                            aria-pressed={taskFilter === kind}
                            title={taskFilter === kind ? "Show every task" : `Show only the ${label} tasks`}
                            onClick={() => setTaskFilter(taskFilter === kind ? null : kind)}
                          >
                            {count} {label}
                            {taskFilter === kind ? (
                              <span className="as-legend__state-clear" aria-hidden="true">
                                ×
                              </span>
                            ) : null}
                          </button>
                        ))}
                    </div>
                  </div>
                ) : null}
                {peopleRows.length ? (
                  // Everyone on a task, each a toggle: pick one and their tasks
                  // stay bright while the rest recede. A view, so it works for
                  // a reader as well as an editor.
                  <div className="as-legend__section" role="group" aria-label="People">
                    {legendTitle("people", "People")}
                    {/* Folded, the person in focus stays: the way back to everyone. */}
                    {peopleRows.filter((row) => !legendFolded.has("people") || assigneeFilter === row.name).map((row) => {
                      const on = assigneeFilter === row.name;
                      // What they hold now: open points when the plan estimates,
                      // else open tasks — against their capacity, when set.
                      const load = taskGraph?.workload.get(row.name);
                      const byPoints = (taskGraph?.plan.points ?? 0) > 0;
                      const held = load ? (byPoints ? load.openPoints : load.openTasks) : row.tasks;
                      // Capacity is in points, so it's shown only beside points.
                      const count = byPoints && load?.capacity !== undefined ? `${held}/${load.capacity}` : String(held);
                      return (
                        <button
                          key={row.name}
                          type="button"
                          className={`as-legend__row as-legend__row--person${on ? " as-legend__row--on" : ""}`}
                          aria-pressed={on}
                          title={
                            on
                              ? "Show everyone's tasks"
                              : `Focus on ${row.name}'s tasks — ${row.done} of ${row.tasks} done${
                                  load ? ` · ${load.openPoints} open pts${load.capacity !== undefined ? ` of ${load.capacity} capacity` : ""}` : ""
                                }${load?.over ? " — over capacity" : ""}`
                          }
                          onClick={() => setAssigneeFilter(on ? null : row.name)}
                          onMouseEnter={() => setHoveredPerson(row.name)}
                          onMouseLeave={() => setHoveredPerson((current) => (current === row.name ? null : current))}
                        >
                          <span
                            className="as-legend__swatch as-legend__swatch--person"
                            style={{ "--as-legend-color": assigneeColorOf(row.name) } as CSSProperties}
                          />
                          <span className="as-legend__name">{row.name}</span>
                          <span className={`as-legend__count${load?.over ? " as-legend__count--over" : ""}`}>
                            {count}
                            {byPoints ? " pts" : ""}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
                {ruleLegend.length ? (
                  // The document's style rules that name themselves: what each
                  // looks like and how many it marks now, each a toggle that
                  // keeps what it marks bright. A view, for readers too.
                  <div
                    className={
                      legendRows.length || teamRows.length || relationRows.length || activePaths.length || transientPaths.length || criticalWalk || taskGraph || peopleRows.length
                        ? "as-legend__section"
                        : undefined
                    }
                    role="group"
                    aria-label={stylesTitle}
                  >
                    {legendTitle("styles", stylesTitle)}
                    {ruleLegend.filter((row) => !legendFolded.has("styles") || ruleFocus === row.id).map((row) => {
                      const on = ruleFocus === row.id;
                      return (
                        <button
                          key={row.id}
                          type="button"
                          className={`as-legend__row as-legend__row--rule${on ? " as-legend__row--on" : ""}`}
                          aria-pressed={on}
                          title={
                            on
                              ? "Show everything"
                              : `${row.description ? `${row.description} — ` : ""}keep only what this marks bright`
                          }
                          onClick={() => setRuleFocus(on ? null : row.id)}
                        >
                          <RuleSwatch entry={row} />
                          <span className="as-legend__name">{row.label}</span>
                          <span className="as-legend__count">{row.count}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </Panel>
            ) : null}

            {versionTag ? (
              <Panel position={versionTagPosition} className="as-version-panel">
                <VersionTagChip
                  tag={versionTag}
                  position={versionTagPosition}
                  readOnly={readOnly}
                  onCommit={patchVersionTag}
                  autoEdit={editVersionTag}
                  onAutoEditHandled={handleVersionTagEditStarted}
                />
              </Panel>
            ) : null}
          </ReactFlow>
          )}

          {/* The hierarchy's inspector: the picked box's main settings, and what
              building in the hierarchy does to it; "More" for the rest,
              remembered from box to box. Several boxes picked there: what
              can be done to them together. */}
          {hierarchyOn && hierarchy && selectedNode && !multiSelected && !readOnly && !activeDiffBase && ui.inspector && hierarchy.cellOf[selectedNode.id] === selectedNode.id ? (
            (() => {
              const id = selectedNode.id;
              const kind = (selectedNode.data as DiagramNodeData).kind as string;
              const row = hierarchyRowSiblings(hierarchy, id).map((c) => c.id);
              return (
                <InspectorBar about={inspectorAbout} collapsed={inspectorCollapsed} onToggle={toggleInspector} summary={inspectorSummary}>
                  {nodeInspectorFor(selectedNode, !hierarchyInspectorFull)}
                  <HierarchyBuildSection
                    frame={!!kindDef(registry, kind).container}
                    hasInside={contentTemplate.nodes.some((n) => n.parentId === id)}
                    rowSize={row.length}
                    full={hierarchyInspectorFull}
                    onOpenInside={() => hierarchyBuild.openInside(id)}
                    onDuplicate={() => hierarchyBuild.duplicate(id)}
                    onAddPerson={() => hierarchyBuild.addPerson(id)}
                    onGroupRow={() => hierarchyBuild.group(row)}
                    onDelete={deleteSelection}
                  />
                  <HierarchyInspectorSize full={hierarchyInspectorFull} onChange={setHierarchyInspectorFull} />
                </InspectorBar>
              );
            })()
          ) : null}
          {hierarchyOn &&
          hierarchy &&
          selectedNodeIds.length > 1 &&
          !selectedEdgeIds.length &&
          !readOnly &&
          !activeDiffBase &&
          ui.inspector &&
          selectedNodeIds.every((id) => hierarchy.cellOf[id] === id) ? (
            <InspectorBar about={inspectorAbout} collapsed={inspectorCollapsed} onToggle={toggleInspector} summary={inspectorSummary}>
              <HierarchyMultiSection count={selectedNodeIds.length} onGroup={() => hierarchyBuild.group(selectedNodeIds)} onDelete={deleteSelection} />
            </InspectorBar>
          ) : null}
          {/* More than one thing selected: the single-element inspector has
              nothing to show, and hiding the bar altogether took Delete and
              Duplicate with it — so selecting five nodes left the user with
              fewer controls than selecting one. */}
          {multiSelected && !readOnly && !activeDiffBase && !canvasAway && !levelPick && ui.inspector ? (
            <InspectorBar
              about={inspectorAbout}
              collapsed={inspectorCollapsed}
              onToggle={toggleInspector}
              summary={inspectorSummary}
            >
              <MultiInspector
                nodes={selectedDocNodes}
                onChart={chartUnder(selectedDocNodes)}
                edges={selectedEdges}
                zoneIds={selectedZoneIds}
                registry={registry}
                zones={zones}
                zoneIdOf={zoneIdOf}
                relevantProviders={referencedProviderSet}
                relevantMethods={usedMethodSet}
                fieldsOf={edgeEndFields}
                labelOf={nodeLabelOf}
                onNavigate={navigateToCanvasNode}
                onPatchNodes={patchNodes}
                onPatchEdges={patchEdges}
                onPatchZone={patchZone}
                onSwapEnds={swapEdgeEnds}
                leavesGroup={leavesGroup}
                onClearRoutes={(ids) => clearEdgeRoutes(ids)}
                onAlign={alignSelection}
                onDistribute={distributeSelection}
                onDuplicate={duplicateSelection}
                onDelete={deleteSelection}
                onGroup={groupSelection}
                kindOf={nodeKindOf}
                assigneeOptions={assigneeNames}
                taskStates={sharedTaskStates}
                dataFields={inspectorDataFields}
                currentUser={currentUser}
              />
              {placedHere.length > 1 ? placeSeveral() : null}
              {renderSlot(inspectorExtras)}
            </InspectorBar>
          ) : null}
          {/* Several neighbours from other levels, which no form here edits:
              where they stand, and the ways to take them off the level. */}
          {placedHere.length > 1 && !multiSelected && !selectedEdge && !selectedZoneNode && !readOnly && !activeDiffBase && !canvasAway && !levelPick && ui.inspector ? (
            <InspectorBar about={inspectorAbout} collapsed={inspectorCollapsed} onToggle={toggleInspector} summary={inspectorSummary}>
              <InspectorSection caption="Selection">
                <span className="as-inspector__count">{inspectorSummary}</span>
              </InspectorSection>
              {placeSeveral()}
              {renderSlot(inspectorExtras)}
              <button
                type="button"
                className="as-btn as-btn--danger"
                title={onlyGhost ? "Take away the lines that bring them onto this level. The elements themselves stay" : undefined}
                onClick={deleteSelection}
              >
                {onlyGhost ? "Disconnect" : "Delete"}
              </button>
            </InspectorBar>
          ) : null}

          {(selectedNode || selectedEdge || selectedZoneNode) && !multiSelected && !readOnly && !activeDiffBase && !canvasAway && !levelPick && ui.inspector ? (
            <InspectorBar
              about={inspectorAbout}
              collapsed={inspectorCollapsed}
              onToggle={toggleInspector}
              summary={inspectorSummary}
            >
              {selectedZoneNode ? (
                <ZoneInspector
                  zone={(selectedZoneNode.data as unknown as ZoneNodeData).zone}
                  registry={registry}
                  zones={zones}
                  onPatch={patchZone}
                  onRestack={restackZones}
                />
              ) : null}
              {selectedNode && isGhostNodeId(selectedNode.id) ? (
                // A ghost is a projection of an element on another level —
                // its edit form lives there, so this card only points the way.
                <InspectorSection caption="External">
                  <span className="as-inspector__ghostnote">
                    “{(selectedNode.data as DiagramNodeData).label}” lives outside this level.
                  </span>
                  <LevelPlaceControl sides={sidesHere} value={besideFrame?.get(selectedNode.id) ?? null} inside={false} onPick={(side) => putOnSide([selectedNode.id], side)} />
                  <button
                    type="button"
                    className="as-btn"
                    onClick={() => navigateToNode(ghostSourceId(selectedNode.id))}
                  >
                    Go to definition
                  </button>
                  <button type="button" className="as-btn" title="Leave it out of this level. Its lines, and every other level, stay as they are" onClick={() => showHere([ghostSourceId(selectedNode.id)], false)}>
                    Hide on this level
                  </button>
                </InspectorSection>
              ) : openedNode ? (
                // The frame is the box this level is of: its own form.
                nodeInspectorFor(openedNode)
              ) : selectedNode ? (
                <>
                  {nodeInspectorFor(selectedNode)}
                  {focusId && template.nodes.some((n) => n.id === selectedNode.id && n.parentId === focusId) ? (
                    <InspectorSection caption="On this level">
                      <LevelPlaceControl sides={sidesHere} value={besideFrame?.get(selectedNode.id) ?? null} inside onPick={(side) => putOnSide([selectedNode.id], side)} />
                      {besideFrame?.has(selectedNode.id) ? (
                        <button type="button" className="as-btn" title="It is drawn on this level only. This puts it on the level above too, joined to the box" onClick={() => showAbove(selectedNode.id)}>
                          Show on the level above
                        </button>
                      ) : null}
                    </InspectorSection>
                  ) : null}
                </>
              ) : null}
              {selectedEdge && isBundleEdge(selectedEdge) ? (
                <InspectorSection caption="Several arrows">
                  <span className="as-inspector__ghostnote">
                    {furtherIn?.count ? `${furtherIn.count} arrows` : "Several arrows"} further in, drawn as one here. Edit them where both ends show.
                  </span>
                </InspectorSection>
              ) : selectedEdge ? (
                <EdgeInspector
                  edges={[selectedEdge]}
                  kindOf={nodeKindOf}
                  fieldsOf={edgeEndFields}
                  labelOf={nodeLabelOf}
                  onNavigate={navigateToCanvasNode}
                  relevantProviders={[...referencedProviderSet]}
                  registry={registry}
                  onPatch={patchEdges}
                  onSwapEnds={swapEdgeEnds}
                  leavesGroup={leavesGroup}
                  onClearRoutes={(ids) => clearEdgeRoutes(ids)}
                />
              ) : null}
              {multiSelected ? null : threatSection(selectedNode, selectedEdge)}
              {furtherIn ? (
                <InspectorSection caption="Further in">
                  {furtherIn.parts.map(({ id, name, boxName }) => (
                    <button key={id} type="button" className="as-btn" title={`Inside ${boxName}, this arrow is drawn to ${name}. Go there`} onClick={() => navigateToNode(id)}>
                      {name}
                    </button>
                  ))}
                  {furtherIn.more ? <span className="as-inspector__ghostnote">{furtherIn.more === 1 ? "1 more arrow" : `${furtherIn.more} more arrows`} inside</span> : null}
                </InspectorSection>
              ) : null}
              {renderSlot(inspectorExtras)}
              {nesting ? (
                <button
                  type="button"
                  className="as-btn"
                  onClick={() => (nesting.own ? toggleOpen(nesting.id) : setPendingNest(nesting))}
                  title={
                    nesting.own
                      ? nesting.mode === "nest"
                        ? "Draw it as one box again; what is inside goes a level down (O)"
                        : "Draw it open here, with what is inside it in it (O)"
                      : nesting.mode === "nest"
                      ? `Move the ${nesting.count} nodes inside this frame to their own level`
                      : `Bring this card's ${nesting.count} internal nodes back to this level`
                  }
                >
                  {/* An ellipsis, not a caret: this opens a dialog, and the
                      caret would promise a dropdown. */}
                  {nesting.own ? (nesting.mode === "nest" ? "Close" : "Open in place") : nesting.mode === "nest" ? "Nest…" : "Inline…"}
                </button>
              ) : null}
              {(selectedNode && !isGhostNodeId(selectedNode.id) && !openedNode) || selectedZoneNode ? (
                <button
                  type="button"
                  className="as-btn as-btn--icon"
                  onClick={duplicateSelection}
                  aria-label="Duplicate with connections"
                  title={
                    selectedZoneNode
                      ? `Duplicate this zone with its member nodes and their connections (${modKey}D)`
                      : `Duplicate this node together with its direct connections (${modKey}D)`
                  }
                >
                  <UiIcon name="copy" />
                </button>
              ) : null}
              {openedNode || (selectedEdge && isBundleEdge(selectedEdge)) ? null : (
                <button
                  type="button"
                  className="as-btn as-btn--danger"
                  title={selectedNode && isGhostNodeId(selectedNode.id) ? "Take away the lines that bring it onto this level. The element itself stays" : undefined}
                  onClick={deleteSelection}
                >
                  {selectedNode && isGhostNodeId(selectedNode.id) ? "Disconnect" : "Delete"}
                </button>
              )}
            </InspectorBar>
          ) : null}

          {/* Failures have to be visible whether or not the AI panel exists.
              The panel is the only other home for `error`, and it only renders
              when the host passed `generate` — so without one, a rejected save
              flipped the button back to "Save" and said nothing at all. */}
          {coverageOpen && coverageResult && !activeDiffBase ? (
            <CoveragePanel
              coverage={coverageResult}
              gains={coverageGains}
              keys={coverageKeys}
              scope={coverageScope}
              root={
                selectedNode
                  ? { id: selectedNode.id, label: template.nodes.find((n) => n.id === selectedNode.id)?.label ?? selectedNode.id }
                  : null
              }
              labelOf={fieldLabel}
              nodeLabel={(id) => template.nodes.find((n) => n.id === id)?.label ?? id}
              smallest={smallest}
              onToggleKey={toggleCoverageKey}
              onScopeChange={setCoverageScope}
              onFindSmallest={findSmallestCover}
              onHoverKey={setCoverageHover}
              onClear={() => setCoverageKeys([])}
              onClose={() => setCoverageOpen(false)}
              {...(!readOnly && coverageKeys.length ? { onSave: () => saveAnalysis("coverage") } : {})}
            />
          ) : null}
          {offer && offers && !history.canUndo && !focusId && !hierarchyOn && !importNotes.length && !activeDiffBase ? (
            <div className="as-errorbar as-errorbar--notes as-errorbar--offer" role="status">
              <span className="as-errorbar__text">{offer.why} Arrange it?</span>
              <button type="button" className="as-errorbar__do" onClick={takeOffer} title="Move the boxes so everything can be read. One Undo takes it back">
                Arrange
              </button>
              <button type="button" className="as-btn as-btn--icon" onClick={leaveOffer} aria-label="Leave the arrangement as it is" title="Leave it">
                <UiIcon name="close" size={13} />
              </button>
            </div>
          ) : null}
          {crowd?.fold && !offer && !hierarchyOn && !hotspotsOn && !importNotes.length && !activeDiffBase ? (
            <div className="as-errorbar as-errorbar--notes as-errorbar--offer" role="status">
              <span className="as-errorbar__text">
                {crowd.boxes} boxes and {crowd.lines} lines: more than can be read at once. Fold “{template.nodes.find((n) => n.id === crowd.fold!.id)?.label || crowd.fold.id}”?
              </span>
              <button type="button" className="as-errorbar__do" onClick={foldBusiest} title={`Leaves ${crowd.fold.boxes} boxes and ${crowd.fold.lines} lines. Its ▸ opens it again`}>
                Fold
              </button>
              <button type="button" className="as-btn as-btn--icon" onClick={leaveCrowd} aria-label="Leave this level as it is" title="Leave it">
                <UiIcon name="close" size={13} />
              </button>
            </div>
          ) : offers && (over || gaps) && !hierarchyOn && !hotspotsOn && !activeDiffBase ? (
            <div className="as-errorbar as-errorbar--notes as-errorbar--offer" role="status">
              <span className="as-errorbar__text">
                {over ? `“${over.label}” opens over what is beside it. Arrange them again?` : "With the gaps closed, what is left can be drawn larger. Arrange it?"}
              </span>
              <button
                type="button"
                className="as-errorbar__do"
                onClick={closeGaps}
                title={`${over ? "Make room for it" : "Move the boxes closer together"}. One Undo takes it back`}
              >
                Arrange
              </button>
              <button
                type="button"
                className="as-btn as-btn--icon"
                onClick={() => (over ? setOver(null) : setGaps(false))}
                aria-label="Leave the boxes where they are"
                title="Leave it"
              >
                <UiIcon name="close" size={13} />
              </button>
            </div>
          ) : null}
          <ImportNotesBar notes={importNotes} onDismiss={() => setImportNotes([])} />
          {error && !aiPanelVisible ? (
            <div className="as-errorbar" role="alert">
              <span className="as-errorbar__text">{error}</span>
              <button
                type="button"
                className="as-btn as-btn--icon"
                onClick={() => setError("")}
                aria-label="Dismiss this error"
                title="Dismiss"
              >
                <UiIcon name="close" size={13} />
              </button>
            </div>
          ) : null}

          {arranging ? (
            <ArrangingVeil template={arranging.template} fresh={arranging.template !== askedRef.current?.template} onStop={stopArranging} />
          ) : null}

          <div className="as-status">
            {toast ? (
              <div
                className={`as-toast${toast.color ? " as-toast--tinted" : ""}`}
                style={toast.color ? ({ "--as-toast-color": toast.color } as CSSProperties) : undefined}
              >
                {toast.message}
                {toast.undo && !readOnly ? (
                  <button
                    type="button"
                    className="as-toast__undo"
                    onClick={() => {
                      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
                      toastTimer.current = null;
                      setToast(null);
                      undoStep();
                    }}
                    // Named for what it takes back, so it is told apart from the toolbar's Undo.
                    aria-label={`Undo: ${toast.message}`}
                    title={`Undo (${isMac() ? "⌘Z" : "Ctrl+Z"})`}
                  >
                    Undo
                  </button>
                ) : null}
              </div>
            ) : null}
            {hierarchyOn && ui.hints ? (
              <div className="as-hint">
                {!readOnly
                  ? "point at a box for its handles (⌥ arrows too) · drag a box onto another to hang it there, or along its row · drag an arrow onto a box to connect · + on a line sets one into it · "
                  : ""}
                ⊞ opens the level inside · ▾ shows what was folded away ·{" "}
                {ui.hierarchy ? "double-click a box to see it in the diagram · " : ""}Esc steps back
              </div>
            ) : !readOnly && ui.hints && !hotspotsOn ? (
              <div className="as-hint">
                drag from a node edge to connect · drop nodes into groups to nest · drag an edge label
                to slide it · {modKey}Z undo
              </div>
            ) : null}
          </div>
        </div>

        {welcomeOpen ? (
          <WelcomeModal
            kind="architecture"
            defaultName={welcomeName}
            showNameField={zeroFiles ? !!onFileCreate : !!(activeFile && onFileRename)}
            systemPrompt={systemPrompt}
            // Refine's content-form prompt doubles as the "elements only"
            // option in the copy button's hover menu.
            systemPromptContent={refineSystemPrompt}
            cloudProviders={welcomeClouds}
            promptForClouds={promptForClouds}
            cloudResources={welcomeResources}
            usedResources={welcomeUsedResources}
            initialClouds={referencedClouds}
            methods={welcomeMethods}
            initialMethods={usedMethods}
            parse={parseWelcomeJson}
            onInsert={handleWelcomeInsert}
            onInsertText={handleWelcomeText}
            parseOther={onFileCreate ? parseLlmSequence : undefined}
            onInsertOther={onFileCreate ? handleWelcomeInsertOther : undefined}
            systemPromptOther={sequencePromptForCopy}
            systemPromptTasks={taskSystemPrompt}
            systemPromptTasksContent={taskSystemPromptContent}
            onDismiss={handleWelcomeDismiss}
            onLinkFile={onLinkFile}
            onNewFileOnDisk={onNewFileOnDisk}
            onOpenPath={onOpenPath}
            lint={welcomeLint}
          />
        ) : null}

        {pendingExport ? (
          <ExportStatesModal
            format={pendingExport}
            axes={stateAxes}
            registry={registry}
            filename={filename}
            onCancel={() => setPendingExport(null)}
            onConfirm={(choice) => void onExportStatesChoice(choice)}
          />
        ) : null}

        {fieldGrid
          ? (() => {
              const node = template.nodes.find((n) => n.id === fieldGrid.nodeId);
              return node ? (
                <FieldGridModal
                  node={node}
                  doc={template}
                  initialFieldId={fieldGrid.fieldId}
                  filename={filename}
                  pins={pins.filter((p): p is FieldRef => !!p.fieldId)}
                  onTogglePin={togglePin}
                  onNavigate={(id, via) => {
                    setFieldGrid(null);
                    if (via) followReference(via.from, via.target);
                    else navigateToNode(id);
                  }}
                  {...(ui.export ? { onDownload: download } : {})}
                  onClose={() => setFieldGrid(null)}
                />
              ) : null;
            })()
          : null}

        {analysisDialog ? (
          <SaveAnalysisDialog
            heading={analysisDialog.mode === "save" ? "Save analysis" : "Rename analysis"}
            {...(analysisDialog.mode === "save" ? { headline: analysisDialog.headline } : {})}
            initialTitle={analysisDialog.title}
            initialNote={analysisDialog.mode === "rename" ? analysisDialog.note : ""}
            submitLabel={analysisDialog.mode === "save" ? "Save" : "Rename"}
            onSubmit={submitAnalysisDialog}
            onClose={() => setAnalysisDialog(null)}
          />
        ) : null}
        {pendingNest ? (
          <NestingModal
            subject={pendingNest}
            mode={pendingNest.mode}
            registry={registry}
            relevantProviders={referencedProviderSet}
            relevantMethods={usedMethodSet}
            onCancel={() => setPendingNest(null)}
            onConfirm={runNesting}
          />
        ) : null}
        {contextMenu ? (
          <div
            className="as-context"
            role="menu"
            aria-label="Actions"
            style={{ left: contextMenu.x, top: contextMenu.y }}
            onPointerDown={(event) => event.stopPropagation()}
          >
            {/* The host's rows lead: the menu scrolls past a dozen rows, and
                what a host added is what its user came for. */}
            {contextMenu.kind !== "field" && hostMenuItems.length ? (
              <>
                {hostMenuItems.map((item, index) => (
                  <ContextItem
                    key={`${index}:${item.label}`}
                    label={item.label}
                    hint={item.hint}
                    danger={item.danger}
                    disabled={item.disabled}
                    onPick={item.onSelect}
                    close={closeContext}
                  />
                ))}
                <hr className="as-context__rule" />
              </>
            ) : null}
            {contextMenu.kind === "field" ? (
              (() => {
                const { ref } = contextMenu;
                const node = template.nodes.find((n) => n.id === ref.nodeId);
                const record = node ? fieldRecords(node, template).find((f) => f.id === ref.fieldId) : undefined;
                const pinned = pins.some((p) => sameFieldRef(p, ref));
                // Rows are the source folder's when the document came from one.
                const editable = !readOnly && !template.meta?.folderFormat && !!record?.row;
                const targets = (record?.fk ?? []).filter((t) => t.nodeId);
                // What points at this row — a key's other direction.
                const referencers = referencesTo(template, ref);
                const referencingTables = [...new Set(referencers.map((r) => r.nodeId))].map(
                  (id) => template.nodes.find((n) => n.id === id)?.label ?? id,
                );
                return (
                  <>
                    <div className="as-context__caption">{fieldLabel(ref)}</div>
                    <ContextItem
                      label={pinned ? "Unpin" : "Pin for search"}
                      hint={pinned ? undefined : "Paths between pins"}
                      onPick={() => togglePin(ref)}
                      close={closeContext}
                    />
                    <ContextItem label="View all fields" onPick={() => setFieldGrid({ nodeId: ref.nodeId, fieldId: ref.fieldId })} close={closeContext} />
                    {targets.map((t) => (
                      <ContextItem
                        key={t.nodeId}
                        label={targets.length > 1 ? `Follow reference → ${t.label}` : "Follow reference"}
                        hint={targets.length > 1 ? undefined : t.label}
                        onPick={() => followReference(ref, t)}
                        close={closeContext}
                      />
                    ))}
                    {referencers.length ? (
                      <ContextItem
                        label={`Show references (${referencers.length})`}
                        hint={`${referencingTables.slice(0, 3).join(", ")}${referencingTables.length > 3 ? "…" : ""}`}
                        onPick={() => showReferences(ref)}
                        close={closeContext}
                      />
                    ) : null}
                    <ContextItem
                      label="Show impact"
                      hint="What depends on it"
                      onPick={() => openAnalysis({ kind: "impact", subject: { nodeId: ref.nodeId, fieldId: ref.fieldId }, direction: "dependents", maxDepth: null, via: "keys" })}
                      close={closeContext}
                    />
                    {lineageKeys.has(fieldKey(ref)) ? (
                      <ContextItem
                        label="Trace lineage"
                        hint="Where its values come from, and where they go"
                        onPick={() => openAnalysis({ kind: "lineage", subject: { nodeId: ref.nodeId, fieldId: ref.fieldId }, direction: "both", maxDepth: null })}
                        close={closeContext}
                      />
                    ) : null}
                    {editable ? <ContextItem label="Edit…" onPick={() => setEditField(ref)} close={closeContext} /> : null}
                    <hr className="as-context__rule" />
                    <ContextItem label="Copy name" onPick={() => void copyText(record?.name ?? ref.fieldId)} close={closeContext} />
                  </>
                );
              })()
            ) : contextMenu.kind === "pane" ? (
              <>
                <ContextItem label="Node" hint="N" onPick={() => addNode("service")} close={closeContext} />
                <ContextItem label="Group" hint="G" onPick={() => addNode("group")} close={closeContext} />
                <ContextItem label="Text note" hint="T" onPick={() => addNode("text")} close={closeContext} />
                <ContextItem label="Zone" hint="Z" onPick={addZone} close={closeContext} />
                <hr className="as-context__rule" />
                <ContextItem
                  label="Paste"
                  hint={`${modKey}V`}
                  onPick={() => void pasteClipboard()}
                  close={closeContext}
                />
                <ContextItem label="Select all" hint={`${modKey}A`} onPick={selectAll} close={closeContext} />
                <ContextItem label="Tidy" onPick={tidy} close={closeContext} />
              </>
            ) : (
              <>
                {(() => {
                  // A line's menu leads with what can be set into it: a real
                  // line between two boxes drawn on this canvas as themselves
                  // (not one lifted onto a folded frame or a ghost, nor a loop).
                  if (contextMenu.kind !== "edge" || !contextMenu.edgeId || isGhostEdgeId(contextMenu.edgeId)) return null;
                  const lineId = contextMenu.edgeId;
                  const line = template.edges.find((e) => e.id === lineId);
                  const drawn = edges.find((e) => e.id === lineId);
                  if (!line || !drawn || line.source === line.target) return null;
                  if (drawn.source !== line.source || drawn.target !== line.target) return null;
                  const ends = [line.source, line.target].map((id) => template.nodes.find((n) => n.id === id));
                  if (!ends[0] || !ends[1]) return null;
                  const at = contextMenu.at;
                  return (
                    <>
                      <div className="as-context__caption">Insert on this line</div>
                      {lineInsertChoices([ends[0], ends[1]], registry).map((choice) => (
                        <ContextItem
                          key={choice.kind}
                          label={choice.label}
                          hint={choice.hint}
                          onPick={() => insertIntoLine(lineId, choice.kind, at)}
                          close={closeContext}
                        />
                      ))}
                      <hr className="as-context__rule" />
                    </>
                  );
                })()}
                {(() => {
                  // A topic's menu leads with growing its map.
                  if (contextMenu.kind !== "node" || selectedDocNodeIds.length !== 1) return null;
                  const id = selectedDocNodeIds[0]!;
                  const tree = treeHolding(template, id);
                  if (!tree) return null;
                  const root = tree.root === id;
                  const word = treeWords(tree.style).one;
                  const people = tree.style === "org";
                  const main = tree.parent.get(id) === tree.root;
                  const under = tree.children.get(id)?.length ?? 0;
                  const folded = !!template.nodes.find((n) => n.id === id)?.collapsed;
                  return (
                    <>
                      <ContextItem label={people ? "Add somebody who reports to them" : root && tree.style === "fish" ? "Add a category" : `Add a ${word} under it`} hint="Tab" onPick={() => trees.add(id, "under")} close={closeContext} />
                      {root ? null : (
                        <>
                          <ContextItem label={people ? "Add somebody beside them" : main && tree.style === "fish" ? "Add a category after it" : `Add a ${word} after it`} hint="Enter" onPick={() => trees.add(id, "after")} close={closeContext} />
                          <ContextItem label={people ? "Put a manager over them" : `Put a ${word} over it`} hint={`${modKey}Enter`} onPick={() => trees.add(id, "over")} close={closeContext} />
                        </>
                      )}
                      {under ? <ContextItem label={folded ? "Unfold" : people ? "Fold away who reports to them" : "Fold away what is under it"} hint="/" onPick={() => trees.fold(id)} close={closeContext} /> : null}
                      {root && topicsOf(tree).some((t) => tree.parent.get(t) !== undefined && tree.children.get(t)?.length) ? (
                        <>
                          <ContextItem label={people ? "Fold to the first level" : "Fold to the main branches"} onPick={() => trees.foldTo(id, 1)} close={closeContext} />
                          <ContextItem label="Unfold everything" onPick={() => trees.foldTo(id, null)} close={closeContext} />
                        </>
                      ) : null}
                      {root && tree.style === "mind" && under > 1 ? (
                        <div className="as-context__chips" role="group" aria-label="Which side the branches are on">
                          <span className="as-context__chips-label">Branches</span>
                          {([["left", "Left"], ["both", "Both sides"], ["right", "Right"]] as const).map(([how, label]) => (
                            <button
                              key={how}
                              type="button"
                              role="menuitem"
                              className="as-context__chip"
                              onClick={() => {
                                trees.balance(id, how);
                                closeContext();
                              }}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      ) : null}
                      <ContextItem label="Copy as a list" hint="Indented" onPick={() => void trees.copyOutline(id)} close={closeContext} />
                      {root ? (
                        (["mind", "fish", "org"] as const).filter((style) => style !== tree.style).map((style) => (
                          <ContextItem key={style} label={`Turn into ${style === "org" ? "an" : "a"} ${treeWords(style).tree}`} onPick={() => trees.restyle(id, style)} close={closeContext} />
                        ))
                      ) : (
                        <>
                          <ContextItem label={people ? "Make it a chart of its own" : "Make it a map of its own"} onPick={() => trees.detach(id)} close={closeContext} />
                          {under ? <ContextItem label={people ? "Remove them, keep who reports to them" : "Remove it, keep what is under it"} onPick={() => trees.lift(id)} close={closeContext} /> : null}
                        </>
                      )}
                      <hr className="as-context__rule" />
                    </>
                  );
                })()}
                {onlyFrame || onlyGhost ? null : (
                  <>
                    <ContextItem
                      label="Copy"
                      hint={`${modKey}C`}
                      onPick={() => void copySelection()}
                      close={closeContext}
                    />
                    <ContextItem
                      label="Duplicate"
                      hint={`${modKey}D`}
                      onPick={() => void duplicateSelection()}
                      close={closeContext}
                    />
                  </>
                )}
                {contextMenu.kind === "node" && selectedNodeIds.length === 1 ? (
                  <ContextItem
                    label={pins.some((p) => !p.fieldId && p.nodeId === documentNodeOf(selectedNodeIds[0]!)) ? "Unpin table" : "Pin table for search"}
                    hint="Paths to and from it"
                    onPick={() => togglePin({ nodeId: documentNodeOf(selectedNodeIds[0]!) })}
                    close={closeContext}
                  />
                ) : null}
                {contextMenu.kind === "node" && selectedTables.length >= 2 ? (
                  <>
                    <ContextItem
                      label={
                        selectedTables.every((id) => pins.some((p) => !p.fieldId && p.nodeId === id))
                          ? `Unpin ${selectedTables.length} tables`
                          : `Pin ${selectedTables.length} tables for search`
                      }
                      hint="Paths between them"
                      onPick={() => toggleTablePins(selectedTables)}
                      close={closeContext}
                    />
                    <ContextItem
                      label={`Show paths between ${selectedTables.length} tables`}
                      hint="Pins just these and opens the panel"
                      onPick={() => showPathsBetween(selectedTables)}
                      close={closeContext}
                    />
                  </>
                ) : null}
                {contextMenu.kind === "node" && selectedNodeIds.some((id) => !isZoneNodeId(id) && !isBoundaryNodeId(id)) ? (
                  <ContextItem
                    label="Focus neighbourhood"
                    hint="What is within a join or two"
                    onPick={() =>
                      openAnalysis({
                        kind: "neighbourhood",
                        from: [...new Set(selectedNodeIds.filter((id) => !isZoneNodeId(id) && !isBoundaryNodeId(id)).map(documentNodeOf))],
                        depth: 1,
                        direction: "both",
                        keysOnly: false,
                      })
                    }
                    close={closeContext}
                  />
                ) : null}
                {contextMenu.kind === "node" && selectedNodeIds.length === 1 && !isZoneNodeId(selectedNodeIds[0]!) ? (
                  <ContextItem
                    label="Show impact"
                    hint="What depends on it, and what a delete reaches"
                    onPick={() =>
                      openAnalysis({ kind: "impact", subject: { nodeId: documentNodeOf(selectedNodeIds[0]!) }, direction: "dependents", maxDepth: null, via: "keys" })
                    }
                    close={closeContext}
                  />
                ) : null}
                {contextMenu.kind === "node" && selectedFieldCount ? (
                  <ContextItem
                    label="View all fields"
                    hint={String(selectedFieldCount)}
                    onPick={() => setFieldGrid({ nodeId: documentNodeOf(selectedNodeIds[0]!) })}
                    close={closeContext}
                  />
                ) : null}
                {contextMenu.kind === "node" && selectedFieldCount
                  ? (() => {
                      const subject = { nodeId: documentNodeOf(selectedNodeIds[0]!) };
                      // The count is every row the panel will list; the hint
                      // says which way they run, so "(0)" never opens a full panel.
                      const refs = menuRefs;
                      if (!refs) return null;
                      const pointing = refs.referencedBy.length;
                      const own = refs.carries.length;
                      const count = pointing + own;
                      return count ? (
                        <ContextItem
                          label={`Show references (${count})`}
                          hint={[pointing ? `${pointing} point${pointing === 1 ? "s" : ""} here` : "", own ? `${own} of its own` : ""].filter(Boolean).join(" · ")}
                          onPick={() => showReferences(subject)}
                          close={closeContext}
                        />
                      ) : null;
                    })()
                  : null}
                {contextMenu.kind !== "edge" ? (
                  <>
                    <ContextItem
                      label="Rename"
                      hint="F2"
                      disabled={selectedDocNodeIds.length !== 1 && !onlyFrame}
                      onPick={() => setRenamingId(selectedDocNodeIds[0] ?? (onlyFrame ? selectedNodeIds[0]! : null))}
                      close={closeContext}
                    />
                    {/* What a double-click does, for a box with nothing in it too. */}
                    {contextMenu.kind === "node" && selectedDocNodeIds.length === 1 && lanesMap?.some((lane) => lane.id === selectedDocNodeIds[0]) ? (
                      <ContextItem label="Turn into a chart" hint="Wardley map" onPick={lanesToChart} close={closeContext} />
                    ) : null}
                    {contextMenu.kind === "node" && selectedDocNodeIds.length === 1 && !isChartKind(template.nodes.find((n) => n.id === selectedDocNodeIds[0])?.kind) ? (
                      <ContextItem
                        label="Open its level"
                        hint={
                          childCounts.get(selectedDocNodeIds[0]!)
                            ? `${childCounts.get(selectedDocNodeIds[0]!)} inside`
                            : "Break it down"
                        }
                        onPick={() => drillInto(selectedDocNodeIds[0]!)}
                        close={closeContext}
                      />
                    ) : null}
                    {(() => {
                      if (contextMenu.kind !== "node" || selectedDocNodeIds.length !== 1) return null;
                      const box = template.nodes.find((n) => n.id === selectedDocNodeIds[0]);
                      if (!box || box.locked) return null;
                      const kind = box.kind as string;
                      const open = !!cardKindOf(kind);
                      if (!open && !frameKindOf(kind) && (kindDef(registry, kind).container || !childCounts.get(box.id))) return null;
                      return (
                        <ContextItem
                          label={open ? "Close to one box" : "Open in place"}
                          hint="O"
                          onPick={() => toggleOpen(box.id)}
                          close={closeContext}
                        />
                      );
                    })()}
                    {contextMenu.kind === "node" && selectedDocNodeIds.length === 1 && besideFrame?.has(selectedDocNodeIds[0]!) ? (
                      <ContextItem
                        label="Show on the level above"
                        onPick={() => showAbove(selectedDocNodeIds[0]!)}
                        close={closeContext}
                      />
                    ) : null}
                    {contextMenu.kind === "node" && selectedDocNodeIds.length === 1 && edgeMarks ? (
                      <>
                        <div className="as-context__chips" role="group" aria-label="Add on its edge">
                          <span className="as-context__chips-label">On its edge</span>
                          {edgeMarks.port ? (
                            <button
                              type="button"
                              role="menuitem"
                              className="as-context__chip as-context__chip--icon"
                              title="Where something else connects to it"
                              onClick={() => {
                                addOnEdge(selectedDocNodeIds[0]!, undefined, edgeMarks.port);
                                closeContext();
                              }}
                            >
                              Port
                            </button>
                          ) : null}
                          {(edgeMarks.events ? EDGE_EVENTS : []).map(({ icon, label, title }) => (
                            <button
                              key={icon}
                              type="button"
                              role="menuitem"
                              className="as-context__chip as-context__chip--icon"
                              title={title}
                              onClick={() => {
                                addOnEdge(selectedDocNodeIds[0]!, icon);
                                closeContext();
                              }}
                            >
                              <SvgIcon paths={BUILTIN_ICON_PATHS[icon]!} size={13} />
                              {label}
                            </button>
                          ))}
                        </div>
                        <hr className="as-context__rule" />
                      </>
                    ) : null}
                    <ContextItem
                      label="Group selection"
                      hint={`${modKey}G`}
                      disabled={selectedDocNodeIds.length < 1}
                      onPick={groupSelection}
                      close={closeContext}
                    />
                    <ContextItem
                      label="Lock / unlock"
                      hint={`⇧${modKey}L`}
                      onPick={toggleLockSelection}
                      close={closeContext}
                    />
                  </>
                ) : (
                  <>
                  {(() => {
                    // The end the pointer is nearer to, when a line leaves a group at both.
                    const line = selectedEdge;
                    const at = contextMenu.at;
                    if (!line || !at) return null;
                    const far = (id: string) => {
                      const n = flow.getInternalNode(id);
                      if (!n) return Infinity;
                      const { x, y } = n.internals.positionAbsolute;
                      return Math.hypot(at.x - x - (n.measured.width ?? 0) / 2, at.y - y - (n.measured.height ?? 0) / 2);
                    };
                    const which = (["start", "end"] as const)
                      .filter((end) => leavesGroup(line, end))
                      .sort((a, b) => far(a === "start" ? line.source : line.target) - far(b === "start" ? line.source : line.target))[0];
                    if (!which) return null;
                    const anchor = (line.data as DiagramEdgeData)[which];
                    return (
                      <WayOutRow
                        group={nodeLabelOf(leavesGroup(line, which)!)}
                        value={anchor?.through ? anchor.side : null}
                        onPick={(side) => {
                          patchEdges([line.id], endPatch(which, side ? `through-${side}` : (anchor?.side ?? "auto")));
                          closeContext();
                        }}
                      />
                    );
                  })()}
                  <ContextItem
                    label="Clear route"
                    hint={selectedEdgeIds.length > 1 ? `${selectedEdgeIds.length} lines` : undefined}
                    // Judged on the whole selection, not on `selectedEdge` —
                    // that is only set for a SINGLE selected edge, so with
                    // three bent lines picked the item greyed itself out while
                    // the action behind it would have straightened all three.
                    disabled={!routedEdgeIds.length}
                    onPick={() => clearEdgeRoutes(routedEdgeIds)}
                    close={closeContext}
                  />
                  </>
                )}
                <hr className="as-context__rule" />
                {onlyGhost && !readOnly ? (
                  <ContextItem label="Hide on this level" onPick={() => showHere(selectedNodeIds.map(ghostSourceId), false)} close={closeContext} />
                ) : null}
                {onlyFrame ? (
                  <ContextItem label="Go up a level" hint="Esc" onPick={drillOut} close={closeContext} />
                ) : (
                  <ContextItem label={onlyGhost ? "Disconnect" : "Delete"} danger hint="Del" onPick={deleteSelection} close={closeContext} />
                )}
              </>
            )}
          </div>
        ) : null}
        {askingArrange && generate ? (
          <AskArrangeModal
            template={askingArrange.from}
            scope={{ frame: focusId ?? null, containerKinds: registry.containerKinds }}
            options={layoutPanelOptions}
            bestFit={bestFitOf}
            generate={generate}
            {...(aiLabel ? { aiLabel } : {})}
            {...(aiModels ? { aiModels } : {})}
            {...(aiModel ? { aiModel } : {})}
            {...(onAiModelChange ? { onAiModelChange } : {})}
            picture={pictureOf}
            onPick={useAsked}
            onCancel={() => setAskingArrange(null)}
          />
        ) : null}
        {shortcutsOpen ? <ShortcutsModal onClose={() => setShortcutsOpen(false)} /> : null}
        {linksFor ? (
          <LinkChooser
            node={template.nodes.find((n) => n.id === linksFor)}
            onNavigateFile={onNavigateFile}
            onClose={() => setLinksFor(null)}
          />
        ) : null}
        {capacityOpen ? (
          <CapacityModal
            people={taskGraph ? taskWorkload(taskGraph.doc) : []}
            colorOf={assigneeColorOf}
            onClose={() => setCapacityOpen(false)}
            onSave={(capacity) => {
              setCapacityOpen(false);
              if (readOnly) return;
              const { capacity: _old, ...rest } = templateRef.current.settings ?? {};
              const settings = Object.keys(capacity).length ? { ...rest, capacity } : rest;
              applyTemplate(
                { ...templateRef.current, ...(Object.keys(settings).length ? { settings } : { settings: undefined }) },
                { fit: false },
              );
              showToast("Team capacity saved");
            }}
          />
        ) : null}
        {htmlSettingsOpen ? (
          <HtmlSettingsModal
            settings={template.settings}
            stops={timeline.stops}
            onSave={saveHtmlSettings}
            onClose={() => setHtmlSettingsOpen(false)}
          />
        ) : null}
        {reading.dialog}
        {numbersIn.dialog}
        {pendingReplace ? (
          <Modal
            title={`Replace this diagram with “${pendingReplace.name}”?`}
            onClose={() => setPendingReplace(null)}
          >
            <p className="as-modal__body">
              The {templateRef.current.nodes.length} element
              {templateRef.current.nodes.length === 1 ? "" : "s"} on the canvas{" "}
              {templateRef.current.nodes.length === 1 ? "is" : "are"} replaced. {modKeyRef.current}Z
              undoes it.
            </p>
            <div className="as-modal__actions">
              <button
                type="button"
                className="as-btn as-btn--outline"
                onClick={() => setPendingReplace(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="as-btn as-btn--danger"
                autoFocus
                onClick={() => {
                  const { run } = pendingReplace;
                  setPendingReplace(null);
                  run();
                }}
              >
                Replace
              </button>
            </div>
          </Modal>
        ) : null}
      </div>
    </StudioContext.Provider>
  );
}

export default ArchitectureStudio;

/**
 * A roadmap about to be arranged some other way. A task's width stops meaning
 * how long it runs, so every task goes back to a standard card, and the axis is
 * forgotten. Any other document comes back as it is.
 */
/** What a context map was made of, as a toast says it. */
function contextMapNote(template: DiagramTemplate, frame: string | null | undefined, containerKinds: readonly string[], level: string): string {
  // On a box's own level the box is the middle, unless something in it was named.
  const asked = template.settings?.contextMap?.hub;
  const box = frame ? template.nodes.find((n) => n.id === frame) : undefined;
  if (box && !template.nodes.some((n) => n.id === asked && n.parentId === frame)) return `Arranged${level} with ${box.label.trim() ? `“${box.label.trim()}”` : "its box"} in the middle`;
  const id = contextMapHub(template, { frame: frame ?? null, containerKinds });
  if (id === undefined) return `Arranged${level} as Best fit: a context map needs a line between two boxes`;
  const label = (template.nodes.find((n) => n.id === id) ?? template.zones?.find((z) => z.id === id))?.label.trim();
  return `Arranged${level} around ${label ? `“${label}”` : "the box with the most lines"}`;
}

function offRoadmap(template: DiagramTemplate): DiagramTemplate {
  if (!isRoadmap(template)) return template;
  const { roadmap: _axis, ...settings } = template.settings ?? {};
  return {
    ...template,
    nodes: template.nodes.map((n) => (n.kind === TASK_KIND ? { ...n, w: KIND_DEFAULT_SIZE.task!.w } : n)),
    settings,
  };
}
