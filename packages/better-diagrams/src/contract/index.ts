/**
 * contract/ — the portable half.
 *
 * Zero dependencies: no React, no @xyflow/react, no DOM. This is the half you
 * can copy into a backend, a Lambda, or an LLM pipeline and run as-is — it
 * defines the document, validates it, generates the system prompt that
 * produces it, and transforms it.
 *
 *   import { validateTemplate, buildSystemPrompt } from "@mosphere/better-diagrams/contract";
 *
 * The React Flow adapters live here too (`toReactFlow` / `fromReactFlow`), but
 * only as *structural* types — they describe the shape without importing the
 * library, so a server can produce React Flow state it never has to render.
 *
 * Exports are curated: every name here is a deliberate semver commitment.
 * Layout maths, pixel constants, and id plumbing stay module-private — if you
 * need one of them, open an issue rather than reaching into the source.
 */

// ── The document: vocabulary, schema, validation, migration ──────────────────
export {
  NODE_KINDS,
  CONTAINER_KINDS,
  ANNOTATION_KINDS,
  ICON_NAMES,
  EDGE_STYLES,
  EDGE_COLORS,
  PROVIDER_IDS,
  EDGE_DIRECTIONS,
  EDGE_ROUTINGS,
  EDGE_ANCHOR_SIDES,
  FIELD_KEYS,
  NODE_STATUSES,
  VERSION_TAG_POSITIONS,
  GROUP_CONTENTS,
  ARRANGE_MODES,
  LAYOUT_ALGORITHMS,
  LAYOUT_GAP_RANGE,
  LAYOUT_DIRECTIONS,
  LAYOUT_ENDS,
  LAYOUT_SHAPES,
  LAYOUT_SPACINGS,
  DIRECTED_METHODS,
  DIRECTED_PRIORITIES,
  NOTATIONS,
  HTML_LINES,
  HTML_TIMELINES,
  HTML_TIMELINE_DATES,
  HTML_LATER,
  HTML_LEGENDS,
  BOUNDARY_VIEWS,
  NODE_LABEL_MODES,
  ASSIGNEE_DISPLAYS,
  PARTS_TOGETHER,
  EDGE_COLOR_HEX,
  EDGE_DASH,
  KIND_DEFAULT_SIZE,
  EMPTY_TEMPLATE,
  EXAMPLE_TEMPLATE,
  EXAMPLE_ZONED_TEMPLATE,
  CURRENT_VERSION,
  MIGRATIONS,
  migrateTemplate,
  validateTemplate,
  ownVocabulary,
  visibleElements,
  assignZonesByGeometry,
  snapNodesIntoZones,
  scaleZoneMembers,
  setZoneProvider,
  setAllZoneProviders,
  templateProviders,
  activeScenario,
  absolutePosition,
  templateBounds,
  buildSystemPrompt,
  DIAGRAM_SYSTEM_PROMPT,
  parseLlmTemplate,
  safeUrl,
  FILE_LINK_PREFIX,
  toReactFlow,
  fromReactFlow,
  // Data-model rows: the metrics, the row→anchor maths, and the resolvers
  // both the canvas and the exporters route field-anchored edges through —
  // one edge's rows, and the document-wide pass that un-crosses them.
  FIELD_ROW_H,
  MAX_NODE_FIELDS,
  fieldListTop,
  fieldsBoxHeight,
  fieldRowT,
  fieldAnchors,
  uncrossFieldAnchors,
  lineEndSlots,
  withEndSlots,
  drawnFrames,
  // Node text layout and container frame styling — the vocabularies a host
  // building its own inspector needs, plus the height a wrapped label demands.
  NODE_TEXT_ALIGNS,
  NODE_TEXT_VALIGNS,
  NODE_OUTLINES,
  DEFAULT_CONTAINER_OPACITY,
  DEFAULT_FONT_SIZE,
  nodeTextWidth,
  wrappedTitleHeight,
  wrappedNodeHeight,
} from "./schema";
// The silhouettes a kind can draw as — what a wrapped card is measured inside.
export { NODE_SHAPES } from "./shapes";
export type { NodeShape } from "./shapes";
// Processes: the kinds a flow chart, a process model and a state machine are
// drawn with, and what a host drawing its own nodes has to agree with — a
// glyph's name hangs outside its box, on a side worked out from its lines, and
// a swimlane lies the way its own box does, its name in a band along one edge.
export { LANE_KINDS, PROCESS_KINDS, GATE_BUBBLE_ROOM, captionReach, hangAbove, hangBelow, hasOpenGate, isGlyphKind, processReads, type CaptionReach } from "./schema";
export { CAPTION_WIDTH, ICON_SHAPE_FILL, LANE_BAND, captionLines, captionSize, isGlyphShape, isIconShape, isPointedShape, laneBandRect, laneRuns } from "./shapes";
export { captionSides, type CaptionSide } from "./captions";
// What a step wears: marks along its foot, and the events on its edge.
export { NODE_MARKERS, markersShown, type NodeMarker } from "./markers";
export { attachedPoint, attachedSide, type AttachedTo } from "./attached";
export { canSitOn } from "./schema";
export { CAPTION_SIDES, LEVEL_SIDES, type LevelSide } from "./schema";
export { contextMapHub, contextMapLayout } from "./context-map";
export { hasLanes, laneLayout, lanesRun, type LaneOptions } from "./lanes";
// The one text measurement validation, the canvas and every exporter share.
// Public because a host drawing its own node bodies has to agree with it.
export { approxTextWidth, ellipsise, titleWidthBound, wrapText, wrappedLineCount } from "./text";
export type { TextFont } from "./text";
export type {
  NodeKind,
  IconName,
  EdgeStyle,
  EdgeColor,
  ProviderId,
  EdgeDirection,
  EdgeRouting,
  EdgeAnchor,
  EdgeAnchorSide,
  NodeField,
  FieldKey,
  FieldAnchorNode,
  UncrossNode,
  EndSlots,
  NodeStatus,
  NodeTextAlign,
  NodeTextVAlign,
  NodeOutline,
  VersionTagPosition,
  GroupContents,
  ArrangeMode,
  DirectedMethod,
  ContextMapPreferences,
  DirectedPreferences,
  DirectedPriority,
  LayoutAlgorithm,
  LayoutDirection,
  LayoutEnds,
  LayoutPreferences,
  LayoutShape,
  LayoutSpacing,
  RoadmapAxis,
  Notation,
  HtmlLines,
  HtmlTimeline,
  HtmlTimelineDate,
  HtmlLater,
  HtmlLegend,
  BoundaryView,
  EdgeHush,
  LevelCard,
  NodeLabelMode,
  AssigneeDisplay,
  DiagramNode,
  DiagramEdge,
  DiagramTemplate,
  DiagramSettings,
  ZoneBox,
  ScaleZoneOptions,
  Migration,
  PromptOptions,
  ValidateOptions,
  OwnVocabulary,
  Visibility,
  DiagramNodeData,
  ZoneNodeData,
  DiagramEdgeData,
  RFNode,
  RFEdge,
  RFNodeLike,
  RFEdgeLike,
} from "./schema";

// ── Zones ────────────────────────────────────────────────────────────────────
export { ZONE_SHAPES, ZONE_OUTLINES } from "./zones";
export type { DiagramZone, ZoneOutline, ZoneShape, ZonePoint } from "./zones";

// ── Relationship kinds (what a data model's lines mean, and how they dress) ─
export {
  RELATION_KINDS,
  RELATION_KIND_ORDER,
  FALLBACK_RELATION,
  relationDressing,
  resolveRelationKinds,
} from "./relations";
export type { RelationKindDef } from "./relations";
export { junctionTables, collapseJunctions } from "./junctions";
export type { JunctionTable } from "./junctions";

// ── Task graphs (work items, who holds them, what waits on what) ────────────
export {
  TASK_KIND,
  MILESTONE_KIND,
  DEPENDENCY_RELATION,
  isWorkItem,
  readsAsPlan,
  isTaskLink,
  prerequisites,
  workDone,
  blockedTasks,
  readyTasks,
  overdueWork,
  taskAssignees,
  taskWorkload,
  planProgress,
  taskRollups,
  rollupLabel,
  rollupFraction,
  taskDeadlocks,
  taskChanges,
} from "./tasks";
export type { TaskDocument, TaskAssignee, TaskWorkload, TaskRollup, TaskChanges, TaskDependency, WorkBaseline, PlanBaseline } from "./tasks";
export { TASK_DEPENDENCIES, TASK_DEPENDENCY_LABELS, dependencyOf, dependencyText, progressOf, isStarted } from "./tasks";
// When a plan ends, what decides it, and how far it is from what was agreed.
export {
  criticalPath,
  planSchedule,
  planStatus,
  planStatusWords,
  isDatedPlan,
  setBaseline,
  clearBaseline,
  hasBaseline,
  dateSlip,
  moveLaterWork,
  planLine,
  workStatusText,
} from "./schedule";
export type { CriticalPath, PlanSchedule, PlanStatus, PlanStatusWords, ScheduledWork, ScheduleOptions } from "./schedule";
// The states a task can be in: the default pair, a document's own, one task's own.
export {
  DEFAULT_TASK_STATES,
  MAX_TASK_STATES,
  MAX_TASK_STATE_LENGTH,
  normalizeTaskStates,
  taskStatesOf,
  taskState,
  isDoneState,
  setTaskState,
  setTaskStates,
  taskStateChanges,
  taskStateLabel,
} from "./task-states";
export type { TaskStateDocument, TaskStateNode, TaskStateChange } from "./task-states";
// A document's own look (`settings.styleRules`) and custom fields (`settings.dataFields`).
export {
  STYLE_RULE_TARGETS,
  STYLE_BORDER_STYLES,
  STYLE_LINE_STYLES,
  STYLE_COLOR_NAMES,
  COMPUTED_NODE_FIELDS,
  DATA_FIELD_TYPES,
  MAX_STYLE_RULES,
  MAX_CONDITION_DEPTH,
  MAX_CONDITION_TESTS,
  MAX_CONDITION_VALUES,
  MAX_DATA_FIELDS,
  MAX_RULE_BADGES,
  DEFAULT_RULE_FILL_OPACITY,
  TODAY_TOKEN,
  validateStyleRules,
  validateDataFields,
  styleRuleMatches,
  styleLegend,
  nodeMatches,
  dataFieldsFor,
  dataFieldLabel,
  ruleColor,
  ruleHex,
  styleRuleIssues,
  NODE_STYLE_KEYS,
  EDGE_STYLE_KEYS,
} from "./style-rules";
export type {
  StyleRule,
  StyleRuleInput,
  StyleRuleTarget,
  StyleCondition,
  StyleTest,
  StyleValue,
  NodeRuleStyle,
  EdgeRuleStyle,
  StyleBorderStyle,
  StyleLineStyle,
  DocumentDataField,
  RuleBadge,
  ResolvedNodeStyle,
  ResolvedEdgeStyle,
  StyleRuleMatches,
  StyleRuleOptions,
  StyleLegendEntry,
  StyleRuleDocument,
  StyleRuleNode,
  StyleRuleEdge,
  StyleRuleIssue,
  Clock,
} from "./style-rules";
export { NOW_TOKEN, parseDuration } from "./conditions";
export { badgeText, personOnlyKeys } from "./style-rules";
export { LINEAGE_DISPLAYS } from "./lineage-lines";
export type { LineageDisplay } from "./lineage-lines";
export { linesLeftOut, leftOutWords, leftOutByLevel, levelsOf } from "./left-out";
export { crowdedLevel, crowdedLevels, readsWhole, type CrowdedLevel, type CrowdedOptions } from "./crowded";
export { openGates, gatedWork, gateWatch, MAX_GATES } from "./gates";
export type { NodeGate, GatedNode } from "./gates";
export { STRIDE_THREATS, THREAT_DISPLAYS, THREAT_SEVERITIES, THREAT_STATUSES, MAX_THREATS, threatsOf, threatMark, listThreats, hasThreats, threatName, threatState, threatsCsv } from "./threats";
export type { Threat, ThreatDisplay, ThreatSeverity, ThreatStatus, ThreatEntry, ThreatMark, ThreatBearer, ThreatDocument } from "./threats";
export { stateEvents, stateAt, guardPersonFields, MAX_EVENTS } from "./events";
export type { StateEvent, StatefulNode, GuardedChange } from "./events";
export { applyStatePatch, applyStatePatchToText } from "./state-patch";
export type { StatePatch, NodeStatePatch, StatePatchResult, StatePatchOptions } from "./state-patch";
export { metricText } from "./metric";
export { LINK_KINDS, MAX_NODE_LINKS, DEFAULT_HEARTBEAT_AFTER } from "./schema";
export type { NodeLink, LinkKind, HeartbeatSettings } from "./schema";
export { taskLintRules } from "./task-lint";
export type { TaskLintOptions } from "./task-lint";
export { taskReportMarkdown, tasksCsv } from "./task-report";
export type { TaskReportOptions } from "./task-report";
// A plan laid out by date (`settings.arrange: "roadmap"`): positions follow the dates.
export { roadmapAxisOf, roadmapLayout, roadmapTicks, settleRoadmap } from "./roadmap";
export type { RoadmapLayoutOptions, RoadmapTick, RoadmapTickUnit } from "./roadmap";

// ── Fields (rows plus what the data bag knows about them) ───────────────────
export {
  fieldKey,
  sameFieldRef,
  edgeFieldIds,
  dataFields,
  nameIndex,
  fieldRecords,
  fieldOutEdges,
  fieldInEdges,
  referencedKey,
  keyResolver,
  hasField,
  buildFieldIndex,
  searchFields,
  keyFields,
  edgeKeyOf,
  documentFieldRecords,
  tableProfile,
} from "./fields";
export { csvText } from "./csv";
export type {
  FieldRef,
  Pin,
  KeyInfo,
  FieldTarget,
  FieldRecord,
  FieldDocument,
  DataField,
  FieldIndex,
  FieldIndexEntry,
  FieldHit,
  ColumnProfile,
  TableProfile,
} from "./fields";

// ── Key coverage (how much of a model a set of keys reaches) ────────────────
export { keyCoverage, marginalGains, minimalKeyCover, storesFields } from "./coverage";
export type {
  CoverageScope,
  CoverageOptions,
  CoverageResult,
  KeyGain,
  MinimalCoverOptions,
  MinimalCoverResult,
} from "./coverage";

// ── Key usage (which tables carry a field, by name) ─────────────────────────
export { fieldUsage, searchFieldUsage, usageCoverage, usageHeadline, variantSummary, inconsistencySummary } from "./key-usage";
export type { FieldUsage, FieldUsageIndex, FieldUsageOptions, FieldVariant, UsageCoverage, UsageOptions } from "./key-usage";
// When two column types are the same type.
export { normalizeType, sameType, DEFAULT_TYPE_ALIASES } from "./type-families";
export type { TypeFamily } from "./type-families";
// Schema-quality checks (part of the built-in lint rules; tune with the factory).
export { dataModelLintRules, DEFAULT_REFERENCE_PATTERNS } from "./data-model-lint";
export type { DataModelLintOptions } from "./data-model-lint";
// What depends on a table or a key, and what a change would reach.
export { impactOf, impactChain, impactHeadline } from "./impact";
export type { ImpactOptions, ImpactNode, ImpactResult } from "./impact";
// What changed between two versions of a model, column by column.
export { schemaDiff, schemaDiffMarkdown } from "./schema-diff";
export type { SchemaDiff, SchemaDiffOptions, ColumnChange, ColumnAspect, ChangeImpact, FieldSnapshot } from "./schema-diff";
// The model as a document, and the governance numbers.
export { dataDictionary, dictionaryMarkdown, dictionaryCsv, governanceReport, DEFAULT_SENSITIVE_TAG } from "./dictionary";
export type { DictionaryTable, GovernanceReport } from "./dictionary";
// Hubs, bridges and suggested domains: the shape of a model.
export { modelStructure, summarizeStructure } from "./structure";
export type { ModelStructure, StructureOptions, StructureSummary, TableMetrics, Domain } from "./structure";
// Saved analyses: questions kept with the model, re-run after it changes.
export { validateAnalyses, analysisId, analysisDrift, ANALYSIS_KINDS, ANALYSIS_KIND_LABEL, MAX_ANALYSES } from "./analyses";
export type { SavedAnalysis, SavedAnalysisBody, SavedAnalysisKind, SavedAnalysisMeta } from "./analyses";
// Column lineage: which column is made from which (kept apart from edges).
export {
  validateLineage,
  MAX_LINEAGE,
  traceLineage,
  lineageChain,
  lineageHeadline,
  sensitiveLineage,
  importOpenLineage,
  parseOpenLineageEvents,
  mergeLineage,
} from "./lineage";
export type { LineageLink, LineageColumn, LineageTrace, OpenLineageImport, OpenLineageOptions } from "./lineage";
// Loading a schema: a SQL script or a dbt project, as an editable document.
export { buildTableModel } from "./import/table-model";
export type { TableSpec, ColumnSpec, ForeignKeySpec, SchemaImport, SchemaImportWarning, TableModelOptions } from "./import/table-model";
export { importSqlDdl, parseSqlDdl, looksLikeSqlDdl } from "./import/sql-ddl";
export type { ParsedDdl } from "./import/sql-ddl";
export { importDbt, isDbtManifest } from "./import/dbt";
export type { DbtArtifacts } from "./import/dbt";
// Columns that look personal but carry no sensitive tag.
export { sensitivityHints, DEFAULT_SENSITIVITY_RULES } from "./sensitivity";
export type { SensitivityHint, SensitivityRule } from "./sensitivity";
// A route between tables as the SQL that walks it.
export { routeSql, sqlTableName, SQL_DIALECTS } from "./route-sql";
export type { RouteSql, RouteSqlOptions, RouteSqlWarning, RouteSqlWarningKind, SqlDialect, HopMultiplicity } from "./route-sql";

// ── Paths (named flows the reader can light up) ──────────────────────────────
export { PATH_COLOR_CYCLE, pathColor, resolvePath } from "./paths";
export type { DiagramPath, PathGlow, ResolvedPath, ResolvedPathStep } from "./paths";
// Finding walks rather than resolving written ones: BFS, k-shortest, all
// simple routes, neighbourhoods — and the bridge back to a lit path.
export {
  shortestPath,
  shortestPaths,
  allSimplePaths,
  neighbourhood,
  walkToPath,
  walkLength,
  sameWalk,
  fieldPaths,
  between,
  enumerateRoutes,
  keyFrequency,
  reachableFrom,
} from "./graph";
export type {
  GraphDocument,
  GraphOptions,
  GraphWalk,
  FieldEndpoint,
  FieldPathOptions,
  FieldPathResult,
  BetweenOptions,
  BetweenResult,
  KeyUse,
  KeyFrequencyResult,
  ReachableResult,
} from "./graph";

// ── Folder format (directory tree ⇄ document) ───────────────────────────────
export {
  importFolder,
  exportFolder,
  detectDialect,
  buildFolderTree,
  treeFiles,
  genericDialect,
  dataModelDialect,
  createDataModelDialect,
  DATAMODEL_KINDS,
  dataModelRegistry,
  SIDECAR_DIR,
  LAYOUT_FILE,
  OVERRIDES_FILE,
  MANIFEST_FILE,
  OVERRIDES_FORMAT,
  FOLDER_FORMAT,
  AUTO_FOLD_NODES,
  parseFlatYaml,
  patchFlatYaml,
} from "./folder";
export type {
  Dialect,
  DialectRegistry,
  FolderExportOptions,
  FolderExportResult,
  FileMap,
  FolderEntry,
  FolderNode,
  FolderOverrides,
  FolderTree,
  FolderManifest,
  FolderImportOptions,
  FolderImportResult,
  ImportStats,
  ImportWarning,
  ImportWarningCode,
  NodeBaseline,
  NodeOverride,
  DataModelDialectOptions,
  EntitySchema,
  EntityField,
  ForeignKey,
  RelationshipKind,
} from "./folder";

// ── Auto-layout ──────────────────────────────────────────────────────────────
export { autoLayout, hasOverlaps, placeUnpositioned } from "./layout";
export { placeAdded, type PlaceAddedOptions, type PlaceAddedResult } from "./place-added";
export {
  arrangeBest,
  arrangeSelection,
  autoPlace,
  straightenLines,
  hasPlacement,
  layoutCandidates,
  polishLayout,
  type ArrangeOptions,
  type ArrangeResult,
  type ArrangeSource,
  type LayoutCandidate,
  type PolishOptions,
} from "./arrange";
// An arrangement said in rows of box ids, for whoever knows what belongs beside what.
export { SketchError, parseSketch, sketchLayout, type LayoutSketch, type SketchResult, type SketchRows } from "./sketch";
// Asking a model for those rows, through the host's own generator.
export {
  ARRANGE_PROMPT,
  arrangeAsSaid,
  arrangementBrief,
  askForArrangement,
  parseArrangement,
  readArrangement,
  type ArrangementAnswer,
  type ArrangementBrief,
  type ArrangementRequest,
  type ArrangementScope,
  type SaidArrangement,
} from "./ask-arrange";
export {
  buildScene,
  LAYOUT_LINT_RULES,
  LAYOUT_RULE_IDS,
  LAYOUT_RULES,
  lintLayout,
  type LayoutFinding,
  type LayoutReport,
  type LayoutRuleId,
  type LintLayoutOptions,
} from "./layout-lint";
export { directedCost, directedLayout, directedWeights, type DirectedOptions, type DirectedWeights } from "./directed";
export {
  layoutStability,
  measureFlow,
  type FlowAxis,
  type FlowMetrics,
  type LayoutStability,
  type MeasureFlowOptions,
} from "./directed/metrics";
export { rerouteAfterMove, restyleLines, settleLines, type SettleOptions } from "./route-lines";
export { routeOrthogonal } from "./route-orthogonal";
export type { LayoutOptions } from "./layout";

// ── Content/presentation split ───────────────────────────────────────────────
export {
  PRESENTATION_FORMAT,
  validatePresentation,
  splitTemplate,
  mergeTemplate,
} from "./presentation";
export type {
  DiagramPresentation,
  DiagramContent,
  NodePlacement,
  EdgeRoute,
  ViewRecord,
} from "./presentation";

// ── Scoped views (C4 drill-down) ─────────────────────────────────────────────
export { scopedView, liftScopedReactFlow, boundaryMapIds, drillableIds, focusPath, levelAbsentees, levelSides } from "./scope";
// What stands round a box on its own level, edited as pure functions: something
// new beside it, something already in the diagram joined to it, the side each
// stands on, and out to the level above.
export {
  addAlike,
  entersFrom,
  levelSideKind,
  levelSidesOf,
  addOutside,
  canJoinLevel,
  connectOnLevel,
  leaveLevel,
  setLevelSide,
  showOnLevel,
  showOnLevelAbove,
  LEVEL_SIDE_KIND,
  type AddAlikeOptions,
  type AddOutsideOptions,
  type ConnectOnLevelOptions,
  type ConnectOnLevelResult,
  type LevelEditOptions,
  type LevelEditResult,
} from "./level-edit";
export type { ScopedViewOptions } from "./scope";
export type { SurroundingFrame } from "./through";
// Moving contents BETWEEN levels — the edit the views above only display.
export { nestContents, inlineContents, openInPlace, putInside, closeToCard } from "./nesting";
export type { NestOptions, InlineOptions, OpenedOrClosed } from "./nesting";
export { OPENING_KINDS, cardKindOf, frameKindOf } from "./open-frames";
export { CHART_KIND, CHART_USES, isChartKind, valueProblem } from "./charts";
export type { ChartAt, ChartAxes, ChartAxis, ChartBand, ChartUse } from "./charts";
export { CHART_STARTERS, changeBands, chartFromLanes, putOnChart } from "./chart-edit";
export type { BandChange } from "./chart-edit";
export { isTopicKind, treesOf } from "./trees";
export type { Tree, TreeSide, TreeStyle } from "./trees";
export { TREE_STARTERS, addTopic, addTopics, balanceTree, foldTopics, moveTopics, newTree, outlineOf, restyleTree } from "./tree-edit";
export type { AddTopicResult, AddTopicsResult, MoveTopicsResult, NewTreeOptions, TopicPlace, TreeEditOptions } from "./tree-edit";
export {
  BOUNDARY_NODE_PREFIX,
  GHOST_NODE_PREFIX,
  GHOST_EDGE_PREFIX,
  isBoundaryNodeId,
  isGhostNodeId,
  isGhostEdgeId,
  ghostSourceId,
  validateViewRecords,
} from "./schema";

// ── Clipboard ────────────────────────────────────────────────────────────────
export {
  FRAGMENT_MARKER,
  copyFragment,
  pasteFragment,
  duplicateWithConnections,
  parseFragment,
} from "./clipboard";
export type { Fragment, PasteResult } from "./clipboard";

// ── LLM generation ───────────────────────────────────────────────────────────
export {
  createProxyGenerator,
  coerceGeneratorResult,
  buildRefineMessage,
  replyNote,
} from "./llm";
export type {
  AiModelOption,
  GenerateRequest,
  GenerateTurn,
  DiagramGenerator,
  ProxyGeneratorOptions,
} from "./llm";

// ── Editing the document ─────────────────────────────────────────────────────
// Pure edits that keep every reference consistent (contract/edit.ts), the
// validation repairs listed rather than applied silently, and the document as
// a JSON Schema for editors and other languages.
export {
  uniqueId,
  addNode,
  updateNode,
  renameNode,
  removeNodes,
  addEdge,
  updateEdge,
  removeEdges,
  addZone,
  updateZone,
  removeZones,
  removeElements,
} from "./edit";
export type { NodeInput, EdgeInput, ZoneInput, ElementUpdate, ElementIds, RemoveOptions } from "./edit";
export { validateTemplateReport, parseLlmTemplateReport, keepUnplaced, VALIDATION_ISSUE_CODES } from "./validation-report";
export type { ValidationIssue, ValidationIssueCode, ValidationReport, LlmTemplateReport, UnplacedTemplate } from "./validation-report";
export { diagramJsonSchema } from "./json-schema";
export type { JsonSchema, JsonSchemaOptions } from "./json-schema";

// ── JSON repair ──────────────────────────────────────────────────────────────
// The gentle healer behind parseLlmTemplate / parseLlmSequence, exported on
// its own for pipelines that parse model replies or pasted JSON themselves.
export { repairJsonText, parseLlmJsonReport } from "./json-repair";
export type { JsonRepairResult, JsonRepairOptions, JsonApproximation } from "./json-repair";

// ── Lint ─────────────────────────────────────────────────────────────────────
export { BUILTIN_LINT_RULES, lintTemplate, LINT_IGNORE_TAG, lintIgnored, unknownWordRule } from "./lint";
export type { KnownWords, LintSeverity, LintIssue, LintRuleDef, LintFinding, LintFix, LintEdit } from "./lint";
export { applyLintFix, applyLintFixes } from "./lint-fix";
export type { LintFixOptions } from "./lint-fix";
export { SEQUENCE_LINT_RULES, applySequenceFix, applySequenceFixes, ignoreSequenceFinding, lintSequence } from "./sequence-lint";
export type { SequenceFinding, SequenceFix, SequenceIssue, SequenceRuleDef } from "./sequence-lint";

// C4: which level a canvas shows — `meta.level`, else what the canvas holds —
// and the two kinds a context diagram is made of.
export {
  ACTOR_KIND,
  ICON_KIND,
  SYSTEM_KIND,
  C4_LEVEL_NAMES,
  asC4Level,
  topLevel,
  levelAt,
  levelLabelAt,
  drillDepth,
  setTopLevel,
  c4LevelMismatches,
} from "./c4";
export type { C4Options, C4LevelMismatch } from "./c4";

// ── Diagramming methods ──────────────────────────────────────────────────────
// The catalogue of what can be drawn, the packs of kinds and line kinds behind
// the notations the built-in kinds don't cover, and how a method is found in a
// document or in a request.
export {
  METHODS,
  METHOD_FAMILIES,
  METHOD_FAMILY_NAMES,
  METHOD_PACKS,
  METHOD_PACK_IDS,
  buildMethodPromptSections,
  mainMethod,
  methodOfKind,
  methodOfRelation,
  methodRelationFor,
  methodsNamedIn,
  referencedMethods,
} from "./methods";
export type { MethodDef, MethodFamily, MethodKindDef, MethodPack, MethodPackId, MethodRelationDef } from "./methods";
export { methodNumbers } from "./method-numbers";
// The prompt for any of them in one call, clouds and methods included.
export { buildDiagramPrompt, DIAGRAM_PROMPT_TYPES } from "./diagram-prompt";
export type { DiagramPromptOptions, DiagramPromptType } from "./diagram-prompt";
export { CLOUD_PROVIDER_IDS } from "./cloud";
export type { CloudProviderId } from "./cloud";
export { methodLintRules } from "./method-lint";
export { knownRelation, relationChange, relationTurned, sidesMeant } from "./relations";
export type { RelationDressing, RelationEnds } from "./relations";
export { C4_LEVELS } from "./schema";
export type { C4Level } from "./schema";

// What a line wears at its ends: badges, and words kept at one end.
export { END_BADGE_FILLS, END_BADGE_SHAPES, LABEL_ALIGNS, MAX_END_BADGE_TEXT, endBadgeSize, validateEndBadge } from "./line-ends";
export type { EndBadge, EndBadgeFill, EndBadgeShape, LabelAlign } from "./line-ends";

// The key to a diagram's own notation: its kinds of element, and what its
// lines' styles, colours and badges mean.
export {
  DEFAULT_LINE_STYLE_MEANINGS,
  MAX_LEGEND_MEANING,
  symbolKey,
  symbolKeySize,
  symbolsShown,
  setLegendSymbols,
  setLegendMeaning,
} from "./legend";
export type { SymbolKey, SymbolKeyKind, SymbolKeyStyle, SymbolKeyColor, SymbolKeyBadge, SymbolKeyOptions } from "./legend";
export { LEGEND_SYMBOLS } from "./schema";
export type { LegendSettings, LegendSymbols } from "./schema";

// A level as a hierarchy: each element as wide as everything that is only
// reached through it. Derived from any document; nothing is authored for it.
export { HIERARCHY_METRICS, HIERARCHY_MAX_CELLS, hierarchyView, hasHierarchy } from "./hierarchy";
export type {
  HierarchyOptions,
  HierarchyMetrics,
  HierarchyView,
  HierarchyCell,
  HierarchyLink,
  HierarchyRole,
  HierarchyLinkKind,
} from "./hierarchy";
// What to work on first: a number each element has, beside how much relies on it.
export {
  addHotspotNumber,
  hotspotCsv,
  hotspotHeadline,
  hotspotValue,
  hotspotView,
  isHotspotNumberEditable,
  setHotspotValue,
  setHotspotValues,
} from "./hotspots";
// The numbers themselves, a box's own or its parts' together; a spreadsheet of them read in; and the boxes shaded by one.
export { documentNumbers, hasNumbers, type DocumentNumbers, type NumberDocument, type NumberKinds } from "./numbers";
export { applyNumbers, isNumberTable, numbersAllRead, numbersNotes, readNumbers, type NumbersColumn, type NumbersRead } from "./import/numbers-csv";
export { SHADE_COLOR, shadeLegend, shadeMarks, withShade, type ShadeMark, type ShadeMarks, type ShadeStep } from "./shade";
export type { HotspotArrows, HotspotNumber, HotspotOptions, HotspotOrder, HotspotRow, HotspotView } from "./hotspots";
// Building a level as a hierarchy, the view's own edits as pure functions: a
// box out from another along the flow, a box beside one fed by what feeds
// it, a line between two, a box hung under another with its branch, siblings
// put in order, boxes framed in a group, and an indented outline built as
// boxes. Each places what it makes or moves on the canvas too.
export { addConnected, type AddConnectedOptions, type AddConnectedResult, type ConnectedSide } from "./add-connected";
export { addSibling, siblingFeeds, type AddSiblingOptions, type AddSiblingResult } from "./add-sibling";
export {
  connectBoxes,
  moveUnder,
  reorderSiblings,
  groupBoxes,
  type ConnectBoxesResult,
  type MoveUnderOptions,
  type MoveUnderResult,
  type ReorderSiblingsOptions,
  type ReorderSiblingsResult,
  type GroupBoxesOptions,
  type GroupBoxesResult,
} from "./hierarchy-edit";
export { parseOutline, addOutline, type OutlineItem, type AddOutlineOptions, type AddOutlineResult } from "./outline";

// ── Diff ─────────────────────────────────────────────────────────────────────
export {
  POSITIONAL_FIELDS,
  VIEW_FIELDS,
  DEFAULT_DIFF_IGNORE,
  diffTemplates,
  diffSequences,
  nodeMoves,
} from "./diff";
export type {
  NodeMove,
  DiffState,
  ChangedEntry,
  CollectionDiff,
  TemplateDiff,
  SequenceDiff,
} from "./diff";

// ── Sequence diagrams ────────────────────────────────────────────────────────
export {
  SEQ_CURRENT_VERSION,
  SEQ_MIGRATIONS,
  migrateSequence,
  PARTICIPANT_KINDS,
  MESSAGE_STYLES,
  FRAGMENT_KINDS,
  NOTE_SIDES,
  EMPTY_SEQUENCE,
  EXAMPLE_SEQUENCE,
  validateSequence,
  validateSequenceReport,
  sequenceFromTemplate,
  removeMessages,
  moveMessage,
  moveParticipant,
  buildSequencePrompt,
  parseLlmSequence,
  parseLlmSequenceReport,
  buildSequenceRefineMessage,
  toSequenceFlow,
  fromSequenceFlow,
} from "./sequence";
export type {
  ParticipantKind,
  MessageStyle,
  FragmentKind,
  NoteSide,
  SeqParticipant,
  SeqMessage,
  SeqActivation,
  SeqFragment,
  SeqNote,
  SequenceTemplate,
  SequenceValidationReport,
  LlmSequenceReport,
  SeqRFNode,
  SeqRFEdge,
} from "./sequence";

// ── Timeline ─────────────────────────────────────────────────────────────────
export {
  normalizeDate,
  formatDiagramDate,
  TIMELINE_FUTURE_MODES,
  EMPTY_TIMELINE,
  buildTimeline,
  timelineStop,
  effectiveNodeDates,
  timelineView,
  templateTimeline,
  sequenceTimelineView,
  sequenceTimeline,
  PRE_ACTIVE_STATUSES,
  isOverdue,
} from "./timeline";
export type {
  DiagramDate,
  FormatDateOptions,
  TimelineFutureMode,
  Timeline,
  TimelineFuture,
  TimelineView,
  SequenceTimelineView,
} from "./timeline";

// ── Visual states (zone providers × timeline stops) ──────────────────────────
export {
  templateStateAxes,
  sequenceStateAxes,
  countStateCombos,
  enumerateStateCombos,
  comboLabel,
  comboSlug,
  materializeCombo,
  materializeSequenceCombo,
} from "./states";
export type { ZoneAxis, StateAxes, StateCombo, StateSelection } from "./states";
export type { NodeBrief } from "./brief";
