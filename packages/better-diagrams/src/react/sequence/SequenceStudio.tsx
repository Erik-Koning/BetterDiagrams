/**
 * SequenceStudio.tsx — the sequence-diagram editor.
 *
 * Same UX language as ArchitectureStudio (React Flow canvas, toolbar
 * dropdowns, bottom-centre inspector, undo, save, exports, theming) over the
 * sequence schema — but with a much simpler state machine. Nothing in a
 * sequence diagram is ever hidden, so the document derives TOTALLY from the
 * canvas: no baseRef, no visibility carry-through, none of the machinery the
 * architecture editor needs. Every commit re-materializes the canvas from
 * the derived document, which is what snaps rows and columns back to the
 * grid after a drag.
 */
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type InputHTMLAttributes,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type Ref,
} from "react";
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  EdgeChangeset,
  NodeChangeset,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
} from "@xyflow/react";
import {
  ACT_ID_PREFIX,
  EMPTY_SEQUENCE,
  BRANCHING_FRAGMENTS,
  FRAGMENT_KINDS,
  FRAG_ID_PREFIX,
  MESSAGE_STYLES,
  NOTE_SIDES,
  NOTE_ID_PREFIX,
  PARTICIPANT_KINDS,
  buildSequencePrompt,
  buildSequenceRefineMessage,
  fromSequenceFlow,
  moveMessage,
  moveParticipant,
  parseLlmSequence,
  parseLlmSequenceReport,
  removeMessages,
  toSequenceFlow,
  validateSequence,
  validateSequenceReport,
  type FragmentKind,
  type MessageStyle,
  type NoteSide,
  type SeqActivation,
  type SeqFragment,
  type SeqMessage,
  type SeqNote,
  type SeqParticipant,
  type SeqRFEdge,
  type SeqRFNode,
  type SequenceTemplate,
} from "../../contract/sequence";
import {
  insertMessage,
  lifeChoices,
  messageSlotAt,
  noteAcrossAt,
  nudgeMessages,
  restyleMessage,
  retargetMessage,
  setLife,
  wrapMessages,
} from "../../contract/sequence-edit";
import {
  BAR_W,
  COLUMN_SPACING,
  HEADER_H,
  HEADER_W,
  MIN_BAR_H,
  ROW_HEIGHT,
  columnAt,
  messageRowAt,
} from "../../contract/sequence-layout";
import { activationRowsAt, fragmentRowsAt, sequenceRows } from "../../contract/sequence-rows";
import {
  DIAGRAM_SYSTEM_PROMPT,
  FILE_LINK_PREFIX,
  NODE_STATUSES,
  buildSystemPrompt,
  type NodeStatus,
  type VersionTagPosition,
} from "../../contract/schema";
import { OPENS, otherFormat } from "../read-in";
import { useReadIn } from "../use-read-in";
import { parseArchitectureText } from "../welcome-parse";
import type { AiModelOption, DiagramGenerator, GenerateTurn } from "../../contract/llm";
import { sequenceReplyLosses } from "../../contract/reply-losses";
import { AiModelSelect, pickedAiModel } from "../ai-model-select";
import type { DiagramTemplate } from "../../contract/schema";
import type { ExportResult } from "../registry-types";
import {
  openingCursor,
  sequenceTimeline,
  sequenceTimelineView,
  type DiagramDate,
  type SequenceTimelineView,
  type TimelineFutureMode,
} from "../../contract/timeline";
import {
  countStateCombos,
  materializeSequenceCombo,
  sequenceStateAxes,
} from "../../contract/states";
import { useHistory, type Snapshot } from "../history";
import {
  FileMenu,
  InspectorBar,
  InspectorSection,
  Modal,
  ShortcutsModal,
  TimelineScrubber,
  ToolbarMenu,
  VersionTagChip,
  handOffImportReport,
  ImportNotesBar,
  takeImportReport,
  type ImportReport,
  LINK_FILE_HINT,
  NEW_FILE_HINT,
  copyNote,
  type HostHistory,
  type StudioFile,
  type StudioFileInit,
} from "../chrome";
import { UiIcon } from "../ui-icons";
import { claimKeyboard, controlOwnsKey, isTypingTarget, ownsKeyboard as ownsKeyboardOf, releaseKeyboard } from "../keys";
import {
  WelcomeModal,
  clearWelcomeSuppression,
  suppressNextWelcome,
  welcomeSuppressed,
} from "../WelcomeModal";
import { SequenceContext, type SequenceContextValue, type SequenceMenuTarget } from "./context";
import { bringIntoView } from "./into-view";
import { showBox } from "../show-box";
import { CHECKS_MENU_CAP, ChecksPanel, fixDone, type ChecksState } from "../ChecksPanel";
import { SEQUENCE_LINT_RULES, applySequenceFix, ignoreSequenceFinding, lintSequence, type SequenceFinding, type SequenceRuleDef } from "../../contract/sequence-lint";
import { SequenceMenu, type SequenceMenuActions, type SequenceMenuState } from "./SequenceMenu";
import { CONTROLS_FIT, FIT_MARGIN, clampMenu } from "../studio-utils";
import { SEQUENCE_NODE_TYPES } from "./SequenceNodes";
import { SEQUENCE_EDGE_TYPES } from "./MessageEdge";
import {
  BUILTIN_SEQUENCE_EXPORTERS,
  renderSequenceToCanvas,
  renderSequenceToSvg,
} from "../sequence-exporters";
import { ExportStatesModal, type ExportStatesChoice } from "../ExportStatesModal";
import { runStateExport, type StateExportFormat } from "../state-export";
import { createRegistry } from "../create-registry";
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
} from "../theme";
import { STUDIO_CONTROLS, resolveControls, type StudioControlsInput } from "../controls";

// The base architecture prompt in its CONTENT form (elements, no geometry) —
// the "elements only" option of the welcome modal's cross-kind copy menu.
const ARCHITECTURE_CONTENT_PROMPT = buildSystemPrompt({ geometry: false });

/**
 * The canvas selection in DOCUMENT terms — ids bucketed by the template
 * section they live in, so a host can point straight at `participants`,
 * `messages`, `activations`, `fragments`, or `notes` (e.g. to highlight
 * those entries in a JSON view). Canvas id prefixes never leak through.
 */
export interface SequenceSelection {
  participants: string[];
  messages: string[];
  activations: string[];
  fragments: string[];
  notes: string[];
}

/**
 * What one delete would take with it, resolved BEFORE anything is applied so
 * the confirmation can name it. `cascaded` is the messages that go only
 * because a participant they touch is going — the part that used to vanish
 * without a word.
 */
interface DeletionPlan {
  participants: SeqParticipant[];
  messages: Set<string>;
  cascaded: string[];
  activations: Set<string>;
  fragments: Set<string>;
  notes: Set<string>;
}

/**
 * The sequence editor's imperative handle — the document API the
 * architecture editor's `StudioHandle` offers, for a sequence.
 */
export interface SequenceStudioHandle {
  /** The document as it stands now — what `onChange` last reported. */
  getTemplate: () => SequenceTemplate;
  /**
   * Edit the document from outside as ONE undo step: validated, redrawn and
   * reported through `onChange` like an edit on the canvas. Pass the next
   * document or a function of the current one (`removeMessages`,
   * `moveMessage` and `moveParticipant` fit). Returns it as applied.
   */
  update: (edit: SequenceTemplate | ((current: SequenceTemplate) => SequenceTemplate)) => SequenceTemplate;
  /** Step back through the undo history; false when there was nothing to undo, or the editor is read-only. */
  undo: () => boolean;
  /** Step forward again; false when there was nothing to redo, or the editor is read-only. */
  redo: () => boolean;
  canUndo: () => boolean;
  canRedo: () => boolean;

  // ── What the toolbar does, for a host with its own buttons ──
  /**
   * Run an exporter by its key (`"png"`, `"svg"`, `"json"`…) on what the
   * screen shows, as its Export menu row does. By default the file is
   * downloaded; `{ download: false }` hands it back instead (a blob and a
   * filename). Rejects when there is no such exporter or it fails. Works
   * whatever `controls` shows.
   */
  exportAs: (format: string, options?: { download?: boolean }) => Promise<ExportResult | undefined>;
  /** Read a sequence `.json` in, as Import does with a file picked there. Nothing in a read-only editor. */
  importFile: (file: File) => void;
  /**
   * Save now, as the Save button and ⌘S do. Resolves `true` once `onSave`
   * has taken the document, and `false` when it rejected (which is shown) or
   * there is no `onSave`.
   */
  save: () => Promise<boolean>;
}

export interface SequenceStudioProps {
  /** Controlled document. Provide with `onChange`. */
  value?: SequenceTemplate;
  /** Initial document for uncontrolled use. Defaults to an empty diagram. */
  defaultValue?: SequenceTemplate;
  /** Fires on every committed edit with the full, validated document. */
  onChange?: (template: SequenceTemplate) => void;
  /** Shows a Save button when provided. `⌘S` also triggers it. */
  onSave?: (template: SequenceTemplate) => void | Promise<void>;
  /**
   * Supply to enable the AI panel — the SAME generator function the
   * architecture editor takes (`createProxyGenerator` works unchanged; the
   * sequence system prompt travels with each request). Omit and no network
   * code runs.
   */
  generate?: DiagramGenerator;
  /** The models the AI panel can choose between, as the architecture editor takes them. */
  aiModels?: AiModelOption[];
  /** The chosen `id` in `aiModels`. With none, or one not listed, the first is used. */
  aiModel?: string;
  /** A different model was chosen. Keep it and pass it back as `aiModel`. */
  onAiModelChange?: (id: string) => void;
  readOnly?: boolean;
  /** Design tokens: one theme, or one per scheme — same contract as the architecture editor. */
  theme?: ThemeInput;
  /** What pictures are drawn in, when that isn't what the editor wears — same contract as the architecture editor. */
  exportTheme?: ThemeInput;
  /** The host's light or dark, or `"system"` — same contract as the architecture editor. */
  colorScheme?: ColorSchemeSetting;
  /**
   * Which of the editor's own controls to show — same contract as the
   * architecture editor. This editor has `toolbar`, `brand`, `ai`, `insert`,
   * `history`, `view`, `checks`, `timeline`, `zoom`, `export`, `import`, `save`,
   * `inspector`, `contextMenu`, `canvasControls` and `hints`; the other names
   * are the architecture editor's alone, and do nothing here.
   */
  controls?: StudioControlsInput;
  /**
   * Presentation mode — same contract as the architecture editor:
   * `"technical"` (default) or `"marketing"`. Restyles only; every capability
   * is identical in both.
   */
  mode?: StudioMode;
  /**
   * Marketing's gradient setting — the same contract as the architecture
   * editor's: default `true`; `false` paints participant headers flat, on
   * screen and in every picture export.
   */
  gradients?: boolean;
  /** Base name for exported files. */
  filename?: string;
  /**
   * Show the welcome/import modal over a brand-new document (or an empty
   * workspace) — same contract as the architecture editor. Defaults to true.
   */
  welcome?: boolean;
  /** Host workspace files — same contract as the architecture editor. */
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
  /** Follow a reference to another diagram (`file:Name`) — same contract as the architecture editor. */
  onNavigateFile?: (ref: string) => void;
  /** Deleted documents the host still holds, offered for recovery. */
  removedFiles?: StudioFile[];
  onFileRestore?: (id: string) => void;
  /** Link a diagram file elsewhere on disk — same contract as the architecture editor. */
  onLinkFile?: () => void;
  /** Open file… through the host's dialog, which links a diagram it picks — same contract as the architecture editor. */
  onOpenFile?: () => Promise<File | null>;
  /** Start a new diagram file on disk and edit it there — same contract as the architecture editor. */
  onNewFileOnDisk?: () => void;
  /** Open the diagram file at a path pasted into the welcome modal — same contract as the architecture editor. */
  onOpenPath?: (path: string) => Promise<void>;
  /** Save the open file somewhere the person picks — same contract as the architecture editor. */
  onSaveFileAs?: () => void;
  /** The host keeps the undo history — same contract as the architecture editor. */
  hostHistory?: HostHistory;
  /**
   * Fires with the {@link SequenceSelection} on mount (empty) and whenever it
   * changes — so a host that remounts the editor per file never holds a
   * selection from the previous document.
   */
  onSelectionChange?: (selection: SequenceSelection) => void;
  toolbarExtras?: ReactNode;
  /** Checks of the host's own, beside the built-in ones; null takes a built-in one away. */
  lintRules?: Readonly<Record<string, SequenceRuleDef | null>>;
  inspectorExtras?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/**
 * Inspector fields a person edits by TYPING: the architecture editor's
 * TYPED_FIELDS rule. Each keystroke commits, so a controlled host stays live,
 * but a run of them in one field undoes as one step; a pick from a list, a
 * swap, a branch added, stays a step of its own.
 */
const TYPED_FIELDS = new Set(["label", "description", "team", "tech", "text", "url"]);

/** The coalescing key for an inspector patch of element `id`, or nothing when it is not a typing run. */
function typingRunKey(id: string, patch: object): string | undefined {
  const keys = Object.keys(patch);
  return keys.length === 1 && TYPED_FIELDS.has(keys[0]!) ? `${id}:${keys[0]}` : undefined;
}

let idCounter = 0;
function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}`;
}

function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Per-node decorations the adapter can't know about (drag constraints). */
/** A message with an inspector's change made: a new style takes what only the old one had with it. */
function patchedMessage(m: SeqMessage, patch: Partial<SeqMessage>): SeqMessage {
  const { style, ...rest } = patch;
  const next = { ...m, ...rest };
  return style ? restyleMessage(next, style) : next;
}

/** "2 participants and 3 messages". */
function severalSummary({ participants, messages }: { participants: readonly unknown[]; messages: readonly unknown[] }): string {
  const count = (n: number, what: string) => (n ? [`${n} ${what}${n === 1 ? "" : "s"}`] : []);
  return [...count(participants.length, "participant"), ...count(messages.length, "message")].join(" and ");
}

/** What the collapsed inspector pill calls the selection. */
function seqSelectionSummary(node: Node | undefined, edge: Edge | undefined): string {
  if (node) {
    const data = node.data as {
      participant?: SeqParticipant;
      fragment?: SeqFragment;
      note?: SeqNote;
      activation?: SeqActivation;
    };
    if (data.participant) return data.participant.label || "Participant";
    if (data.fragment) return `${data.fragment.kind} [${data.fragment.label}]`;
    if (data.note) return data.note.text || "Note";
    if (data.activation) return `Activation on ${data.activation.participant}`;
    return "Selection";
  }
  if (edge) return (edge.data as { message?: SeqMessage }).message?.label || "Message";
  return "";
}

function decorate(nodes: SeqRFNode[]): Node[] {
  return nodes.map((n) =>
    n.type === "participant"
      ? // Participants only move sideways: the extent bounds the node RECT, so
        // the max edge is y + height.
        ({ ...n, extent: [[-1e6, n.position.y], [1e6, n.position.y + HEADER_H]] } as unknown as Node)
      : (n as unknown as Node),
  );
}

export const SequenceStudio = forwardRef<SequenceStudioHandle, SequenceStudioProps>(function SequenceStudio(props, ref) {
  return (
    <ReactFlowProvider>
      <SequenceInner {...props} handleRef={ref} />
    </ReactFlowProvider>
  );
});

/** The node or message the keyboard is on, when it is on one itself and not on something in it. */
function focusedOnCanvas(target: EventTarget | null): { id: string; node: boolean } | null {
  const el = target as (Element & { dataset?: DOMStringMap }) | null;
  const node = !!el?.classList?.contains("react-flow__node");
  const id = node || el?.classList?.contains("react-flow__edge") ? el?.dataset?.id : undefined;
  return id ? { id, node } : null;
}

function SequenceInner({
  value,
  defaultValue,
  onChange,
  onSave,
  generate,
  aiModels,
  aiModel,
  onAiModelChange,
  readOnly = false,
  theme: themeInput,
  exportTheme: exportThemeInput,
  colorScheme,
  controls,
  mode,
  gradients = true,
  filename = "sequence",
  welcome: welcomeProp = true,
  files,
  activeFileId,
  onFileSelect,
  onFileCreate,
  onFileRename,
  onFileDelete,
  onNavigateFile,
  removedFiles,
  onFileRestore,
  onLinkFile,
  onOpenFile,
  onNewFileOnDisk,
  onOpenPath,
  onSaveFileAs,
  hostHistory,
  onSelectionChange: onHostSelectionChange,
  toolbarExtras,
  lintRules,
  inspectorExtras,
  className,
  style,
  handleRef,
}: SequenceStudioProps & { handleRef: Ref<SequenceStudioHandle> }) {
  const flow = useReactFlow();
  // The theme to draw with, and which controls this host shows — as in the
  // architecture editor.
  const theme = useResolvedTheme(themeInput, colorScheme);
  const pictureTheme = useResolvedTheme(exportThemeInput ?? themeInput, colorScheme);
  const decidedControls = resolveControls(controls);
  const controlsKey = STUDIO_CONTROLS.map((key) => (decidedControls[key] ? "1" : "0")).join("");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ui = useMemo(() => decidedControls, [controlsKey]);
  const welcome = welcomeProp && ui.import;
  const registry = useMemo(() => createRegistry(), []);

  const initial = useMemo(
    () => validateSequence(value ?? defaultValue ?? EMPTY_SEQUENCE),
    // First mount only; later `value` changes go through the sync effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const initialRF = useMemo(() => toSequenceFlow(initial), [initial]);

  const [nodes, setNodes, changeNodes] = useNodesState(decorate(initialRF.nodes));
  const [edges, setEdges, changeEdges] = useEdgesState(initialRF.edges as unknown as Edge[]);
  /**
   * A click on bare canvas with ⇧ or ⌘/Ctrl held is a miss while picking
   * things, and changes nothing. React Flow clears the selection right after
   * `onPaneClick`, in the same turn: those changes are turned round, since
   * dropping them would leave its own record of the picks cleared.
   */
  const missedPick = useRef(false);
  const onNodesChange = useCallback(
    (changes: NodeChangeset<Node>) =>
      changeNodes(missedPick.current ? new NodeChangeset(changes.toArray().map((c) => (c.type === "select" ? { ...c, selected: true } : c))) : changes),
    [changeNodes],
  );
  const onEdgesChange = useCallback(
    (changes: EdgeChangeset<Edge>) =>
      changeEdges(missedPick.current ? new EdgeChangeset(changes.toArray().map((c) => (c.type === "select" ? { ...c, selected: true } : c))) : changes),
    [changeEdges],
  );
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<string[]>([]);
  const [openMenu, setOpenMenu] = useState<"files" | "insert" | "view" | "checks" | "export" | "import" | null>(null);
  /** The `?` shortcuts sheet — the same one the architecture editor shows. */
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [toast, setToast] = useState("");
  /**
   * The inspector bar folded to a pill. Kept above the bar so it survives the
   * bar unmounting between selections — see the architecture editor's note.
   */
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [panelOpen, setPanelOpen] = useState(false);
  const [checksPanel, setChecksPanel] = useState<ChecksState | null>(null);
  const [busy, setBusy] = useState(false);
  const [genError, setGenError] = useState("");
  /** What the last reply asked for that isn't in the picture, a sentence each. */
  const [genLost, setGenLost] = useState<string[]>([]);
  /** That exchange as turns, sent with the next refinement and forgotten once it is answered. */
  const lastLossRef = useRef<GenerateTurn[]>([]);
  const [createInput, setCreateInput] = useState("");
  const [refineInput, setRefineInput] = useState("");
  /** Scrub cursor, or null when the timeline is off. Pure view state. */
  const [timelineCursor, setTimelineCursor] = useState<DiagramDate | null>(null);
  const [timelineFuture, setTimelineFuture] = useState<TimelineFutureMode>("dim");
  /** A PNG/SVG/PDF export waiting on the states modal. Null = no modal open. */
  const [pendingExport, setPendingExport] = useState<StateExportFormat | null>(null);
  /** A delete that would take messages with it, waiting on a confirmation. */
  const [pendingDelete, setPendingDelete] = useState<DeletionPlan | null>(null);
  /**
   * The canvas id typed into in place — a participant's or a message's own id,
   * a note's or a frame's prefixed one. New things open this way, so what is
   * typed next names them.
   */
  const [renamingId, setRenamingId] = useState<string | null>(null);
  /** The right-click menu, while it is open. */
  const [menu, setMenu] = useState<SequenceMenuState | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const templateRef = useRef<SequenceTemplate>(initial);
  const metaRef = useRef<SequenceTemplate["meta"]>(initial.meta);
  const lastEmitted = useRef<string>(JSON.stringify(initial));
  const fileInputRef = useRef<HTMLInputElement>(null);

  const history = useHistory({
    nodes: decorate(initialRF.nodes),
    edges: initialRF.edges as unknown as Edge[],
    template: initial,
  });
  const {
    commit: commitHistory,
    reset: resetHistory,
    undo: undoHistory,
    redo: redoHistory,
    endRun: endHistoryRun,
    hasUndo,
    hasRedo,
  } = history;

  const [importNotes, setImportNotes] = useState<string[]>([]);
  const [dropActive, setDropActive] = useState(false);
  const showToast = useCallback((message: string) => {
    setToast(message);
    // Long enough to read: a sentence of advice needs longer than "Saved".
    window.setTimeout(() => setToast((cur) => (cur === message ? "" : cur)), Math.max(2200, message.length * 45));
  }, []);
  // An import that opened as a new file said so in the editor that read it,
  // which a host keyed per file has just unmounted; say it here.
  useEffect(() => {
    const report = takeImportReport();
    if (!report) return;
    showToast(report.message);
    setImportNotes(report.notes ?? []);
  }, [showToast]);

  /** Re-materialize the canvas from a validated document. The one write path. */
  const adopt = useCallback(
    (validated: SequenceTemplate, opts: { record?: boolean; emit?: boolean; reset?: boolean; coalesce?: string }) => {
      templateRef.current = validated;
      metaRef.current = validated.meta;
      const rf = toSequenceFlow(validated);
      const selN = new Set(flow.getNodes().filter((n) => n.selected).map((n) => n.id));
      const selE = new Set(flow.getEdges().filter((e) => e.selected).map((e) => e.id));
      const nn = decorate(rf.nodes).map((n) => ({ ...n, selected: selN.has(n.id) }));
      const ne = (rf.edges as unknown as Edge[]).map((e) => ({ ...e, selected: selE.has(e.id) }));
      setNodes(nn);
      setEdges(ne);
      const snapshot: Snapshot = { nodes: nn, edges: ne, template: validated };
      if (opts.reset) resetHistory(snapshot);
      else if (opts.record) commitHistory(snapshot, { coalesce: opts.coalesce });
      lastEmitted.current = JSON.stringify(validated);
      if (opts.emit) onChange?.(validated);
    },
    [flow, setNodes, setEdges, commitHistory, resetHistory, onChange],
  );

  /**
   * Derive the document from the live canvas and adopt it (undo + onChange).
   * `coalesce` names the field a run of typing is in, so the run undoes as
   * one step — see CommitOptions in history.ts.
   */
  const commit = useCallback((coalesce?: string) => {
    const next = fromSequenceFlow(
      flow.getNodes() as unknown as SeqRFNode[],
      flow.getEdges() as unknown as SeqRFEdge[],
      { meta: metaRef.current },
    );
    adopt(next, { record: true, emit: true, coalesce });
  }, [flow, adopt]);

  // Latest-closure trampoline so a queued microtask never runs a stale commit.
  const commitRef = useRef(commit);
  commitRef.current = commit;
  const commitQueued = useRef(false);
  /** The run the queued commit belongs to; edits that disagree make it nobody's. */
  const queuedRun = useRef<string | undefined>(undefined);
  const commitLater = useCallback((coalesce?: string) => {
    if (commitQueued.current) {
      // Two edits in one tick land as one commit, which only continues a
      // run of typing when both were that run.
      if (queuedRun.current !== coalesce) queuedRun.current = undefined;
      return;
    }
    commitQueued.current = true;
    queuedRun.current = coalesce;
    queueMicrotask(() => {
      commitQueued.current = false;
      const run = queuedRun.current;
      queuedRun.current = undefined;
      commitRef.current(run);
    });
  }, []);
  /** For the canvas's own gestures, which are never a run. */
  const requestCommit = useCallback(() => commitLater(), [commitLater]);

  const applyTemplate = useCallback(
    (incoming: unknown) => {
      adopt(validateSequence(incoming), { record: true, emit: true });
    },
    [adopt],
  );

  // Controlled mode: adopt external value changes, ignoring our own echoes.
  // Within one file a host's change is an edit and lands as one undo step,
  // so the person's own history survives it; a change of `activeFileId` is a
  // different document and starts the history afresh — the architecture
  // editor's rule.
  const historyFileRef = useRef(activeFileId);
  useEffect(() => {
    const fileChanged = activeFileId !== historyFileRef.current;
    historyFileRef.current = activeFileId;
    if (fileChanged) {
      // Said of the document that was here.
      setGenLost([]);
      lastLossRef.current = [];
    }
    const validated = value === undefined ? null : validateSequence(value);
    if (!validated || JSON.stringify(validated) === lastEmitted.current) {
      if (fileChanged) {
        resetHistory({ nodes: flow.getNodes(), edges: flow.getEdges(), template: templateRef.current });
      }
      return;
    }
    adopt(validated, fileChanged ? { reset: true } : { record: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, activeFileId]);

  // ── Gesture endings ───────────────────────────────────────────────────────

  /**
   * The whole sequence on screen. React Flow's own fit counts boxes, and a
   * message is a line: without the lifelines' length, a sequence with no bar
   * or frame under its last message opened on its headers, the rest below.
   */
  const fitAll = useCallback(
    (duration?: number) => {
      const shown = flow.getNodes();
      if (!shown.length) return;
      const box = flow.getNodesBounds(shown);
      const bottom = Math.max(box.y + box.height, sequenceRows(templateRef.current).end);
      void flow.fitBounds({ ...box, height: bottom - box.y }, { padding: FIT_MARGIN, ...(duration ? { duration } : {}) });
    },
    [flow],
  );

  /** Anchor a bar/fragment node to the message rows its box covers. */
  const commitSpanGeometry = useCallback(
    (nodeId: string) => {
      const node = flow.getNodes().find((n) => n.id === nodeId);
      if (!node) return;
      const rows = [...flow.getEdges()].sort(
        (a, b) => ((a.data?.y as number) ?? 0) - ((b.data?.y as number) ?? 0),
      );
      if (!rows.length) {
        setNodes((cur) => cur.filter((n) => n.id !== nodeId));
        showToast("Add a message first — bars anchor to message rows");
        return;
      }
      const isBar = nodeId.startsWith(ACT_ID_PREFIX);
      const { x, y } = node.position;
      const h = (node.height ?? Number(node.style?.height)) || MIN_BAR_H;
      const t = templateRef.current;
      const at = sequenceRows(t);
      // A bar's place is told from its participant's box, wherever that stands.
      const top = y + (isBar ? (at.heads.get(node.parentId ?? "")?.y ?? 0) : 0);
      const span = isBar
        ? activationRowsAt(t, (node.data as { activation: SeqActivation }).activation.participant, top, top + h, at)
        : fragmentRowsAt(t, (node.data as { fragment: SeqFragment }).fragment, { x, y, w: node.width ?? 0, h }, at);
      const fromIdx = Math.min(rows.length - 1, span.from);
      const toIdx = Math.max(fromIdx, Math.min(rows.length - 1, span.to));
      const fromId = (rows[fromIdx].data as { message: SeqMessage }).message.id;
      const toId = (rows[toIdx].data as { message: SeqMessage }).message.id;

      setNodes((cur) =>
        cur.map((n) => {
          if (n.id !== nodeId) return n;
          if (isBar) {
            const act = (n.data as { activation: SeqActivation }).activation;
            return { ...n, data: { ...n.data, activation: { ...act, from: fromId, to: toId } } };
          }
          const frag = (n.data as { fragment: SeqFragment }).fragment;
          return { ...n, data: { ...n.data, fragment: { ...frag, from: fromId, to: toId } } };
        }),
      );
      commitLater();
    },
    [flow, setNodes, showToast, commitLater],
  );

  /**
   * End a message-label drag on the row it landed on.
   *
   * Through `moveMessage`, not through the canvas: deriving order from the
   * edges' y meant dragging a loop's first message to the bottom dragged the
   * loop's top edge with it, swallowing every row in between. The document
   * move keeps each frame over the rows it framed.
   */
  const commitMessageOrder = useCallback(
    (messageId: string, y: number) => {
      const t = templateRef.current;
      if (!t.messages.some((m) => m.id === messageId)) return;
      const to = messageRowAt(y, sequenceRows(t).y);
      const next = moveMessage(t, messageId, to);
      // Same row after all: nothing to record, but the arrow is still sitting
      // wherever the pointer left it — re-materialize so it snaps back.
      if (next === t) adopt(t, {});
      else adopt(next, { record: true, emit: true });
    },
    [adopt],
  );

  /** Bars only move vertically along their own lifeline. */
  const onNodeDrag = useCallback(
    (_event: unknown, node: Node) => {
      if (node.type !== "activation") return;
      setNodes((cur) =>
        cur.map((n) =>
          n.id === node.id
            ? {
                ...n,
                position: {
                  x: (HEADER_W - BAR_W) / 2,
                  y: Math.max(HEADER_H, n.position.y),
                },
              }
            : n,
        ),
      );
    },
    [setNodes],
  );

  /**
   * The message a note pressed or let go at flow `y` sits beside — the row
   * under it, or the one a note below its message hangs from — or none above
   * the first row, where a note floats over the head of the flow.
   */
  const noteRowAt = useCallback((y: number): string | undefined => {
    const t = templateRef.current;
    const rows = sequenceRows(t).y;
    if (!rows.length || y < rows[0]! - ROW_HEIGHT / 2) return undefined;
    return t.messages[messageRowAt(y, rows)]!.id;
  }, []);

  const onNodeDragStop = useCallback(
    (_event: unknown, node: Node) => {
      if (readOnly) return;
      if (node.type === "participant") {
        // Past the halfway point and it swaps. Deriving column order from a
        // stable sort on x meant a header had to travel a FULL column past
        // its neighbour before anything moved — a 150px drag snapped back,
        // and an exact 200px one tied and stayed put.
        const t = templateRef.current;
        const target = Math.max(
          0,
          Math.min(t.participants.length - 1, columnAt(node.position.x)),
        );
        const next = moveParticipant(t, node.id, target);
        if (next === t) adopt(t, {});
        else adopt(next, { record: true, emit: true });
      } else if (node.type === "activation" || node.type === "fragment") {
        commitSpanGeometry(node.id);
      } else if (node.type === "seqnote") {
        // A dropped note re-reads its participant, side and row from where it
        // landed. The anchor used to be looked up by the note's ORIGINAL
        // participant, so a card dropped over another lifeline computed its
        // side against the column it came from and sprang back.
        const note = (node.data as { note: SeqNote }).note;
        const cx = node.position.x + ((node.width ?? 168) as number) / 2;
        const columns = flow.getNodes().filter((n) => n.type === "participant");
        const lifelineOf = (n: Node) => n.position.x + HEADER_W / 2;
        const landedOn = columns.reduce<Node | undefined>(
          (best, n) =>
            !best || Math.abs(cx - lifelineOf(n)) < Math.abs(cx - lifelineOf(best)) ? n : best,
          undefined,
        );
        const participant = landedOn?.id ?? note.participant;
        const lifeX = landedOn ? lifelineOf(landedOn) : cx;
        const side = Math.abs(cx - lifeX) < 50 ? "over" : cx < lifeX ? "left" : "right";
        // Dropped above the first row the note goes back to floating over the
        // head of the flow — clamping it onto message 1 made "above the first
        // row" a state the canvas could show but never reach.
        // A note keeps its place against its row — beside it, or hanging
        // under it — so one moved sideways alone stays on the row it was on.
        const { y: rowsAt, notes } = sequenceRows(templateRef.current);
        const stood = notes.get(note.id);
        const line = stood && stood.row >= 0 ? stood.y - rowsAt[stood.row]! : -16;
        const at = noteRowAt(node.position.y - line);
        const { at: _dropped, ...rest } = note;
        setNodes((cur) =>
          cur.map((n) =>
            n.id === node.id
              ? {
                  ...n,
                  data: {
                    ...n.data,
                    note: {
                      ...rest,
                      // Stretched over several, it still is, and "over" is what it says.
                      ...(note.across ? { ...noteAcrossAt(templateRef.current, note, node.position.x), side: "over" as const } : { participant, side }),
                      ...(at ? { at } : {}),
                    },
                  },
                }
              : n,
          ),
        );
        commitLater();
      }
    },
    [readOnly, flow, setNodes, adopt, commitLater, commitSpanGeometry, noteRowAt],
  );

  /** The selection as last reported, to tell a change from a repeat. */
  const selectionKey = useRef("");
  const onSelectionChange = useCallback(
    ({ nodes: selNodes, edges: selEdges }: { nodes: Node[]; edges: Edge[] }) => {
      const key = JSON.stringify([selNodes.map((n) => n.id), selEdges.map((e) => e.id)]);
      // Selecting something else ends any run of typing: the next keystroke
      // is a different edit and must undo on its own.
      if (key !== selectionKey.current) endHistoryRun();
      selectionKey.current = key;
      setSelectedNodeIds(selNodes.map((n) => n.id));
      setSelectedEdgeIds(selEdges.map((e) => e.id));
    },
    [endHistoryRun],
  );

  // Report the selection to the host in document terms — canvas node ids
  // bucket by their prefix (activation/fragment/note vs bare participant),
  // and every edge is a message. Keyed by content, not array identity, so
  // hosts aren't re-rendered by no-op selection events.
  const lastReported = useRef("");
  useEffect(() => {
    if (!onHostSelectionChange) return;
    const bucket = (prefix: string) =>
      selectedNodeIds.filter((id) => id.startsWith(prefix)).map((id) => id.slice(prefix.length));
    const selection: SequenceSelection = {
      participants: selectedNodeIds.filter(
        (id) =>
          !id.startsWith(ACT_ID_PREFIX) &&
          !id.startsWith(FRAG_ID_PREFIX) &&
          !id.startsWith(NOTE_ID_PREFIX),
      ),
      messages: selectedEdgeIds,
      activations: bucket(ACT_ID_PREFIX),
      fragments: bucket(FRAG_ID_PREFIX),
      notes: bucket(NOTE_ID_PREFIX),
    };
    const key = JSON.stringify(selection);
    if (key === lastReported.current) return;
    lastReported.current = key;
    onHostSelectionChange(selection);
  }, [selectedNodeIds, selectedEdgeIds, onHostSelectionChange]);

  // ── Document edits ────────────────────────────────────────────────────────

  /** Pick exactly these, as a click would: canvas node ids and message ids. */
  const selectOnly = useCallback(
    (nodeIds: readonly string[], edgeIds: readonly string[]) => {
      const n = new Set(nodeIds);
      const e = new Set(edgeIds);
      setNodes((cur) => cur.map((x) => (!!x.selected === n.has(x.id) ? x : { ...x, selected: n.has(x.id) })));
      setEdges((cur) => cur.map((x) => (!!x.selected === e.has(x.id) ? x : { ...x, selected: e.has(x.id) })));
    },
    [setNodes, setEdges],
  );
  /**
   * The lifelines left to right, in flow x, as the canvas has them now: the
   * ones on show, or with `all` also those the timeline hides, whose columns
   * stay empty until they join.
   */
  const lifelines = useCallback(
    (all = false) =>
      flow
        .getNodes()
        .filter((n) => n.type === "participant" && (all || !n.hidden))
        .map((n) => ({ id: n.id, x: n.position.x + HEADER_W / 2 }))
        .sort((a, b) => a.x - b.x),
    [flow],
  );

  /** The participant whose lifeline flow `x` is by: within half a column of it. */
  const lifelineAt = useCallback(
    (x: number): string | null => {
      let best: { id: string; x: number } | null = null;
      for (const line of lifelines()) {
        if (!best || Math.abs(line.x - x) < Math.abs(best.x - x)) best = line;
      }
      return best && Math.abs(best.x - x) <= COLUMN_SPACING / 2 ? best.id : null;
    },
    [lifelines],
  );

  /**
   * Pan to a message's label once it is drawn where it now goes. An edit has
   * React Flow measure the columns again, and the arrows are off the page
   * until it has: a frame or two, so look again for a few.
   */
  const showMessage = useCallback(
    (id: string) => {
      const look = (tries: number) =>
        requestAnimationFrame(() => {
          const labels = rootRef.current?.querySelectorAll<HTMLElement>("[data-message-id]") ?? [];
          const label = [...labels].find((el) => el.dataset.messageId === id);
          if (label) bringIntoView(label.querySelector(".as-seq-msg__text") ?? label, flow);
          else if (tries > 0) look(tries - 1);
        });
      look(10);
    },
    [flow],
  );

  const addParticipant = useCallback(
    (kind: SeqParticipant["kind"], index?: number) => {
      const t = templateRef.current;
      const id = nextId("p");
      const participants = [...t.participants];
      participants.splice(index ?? participants.length, 0, {
        id,
        label: kind === "actor" ? "New Actor" : "New Participant",
        kind,
        // Inserted while scrubbing: the new column belongs to the moment
        // being looked at, not to the beginning of the flow.
        ...(timelineAtRef.current ? { date: timelineAtRef.current } : {}),
      });
      applyTemplate({ ...t, participants });
      // Picked and open for its name, so what is typed next names it.
      selectOnly([id], []);
      setRenamingId(id);
    },
    [applyTemplate, selectOnly],
  );

  const selectedParticipantId = useMemo(() => {
    // From live canvas state, not a ref — a ref would go stale when
    // participants change without the selection changing (e.g. deletion).
    const participantIds = new Set(
      nodes.filter((n) => n.type === "participant").map((n) => n.id),
    );
    return (
      selectedNodeIds.find((nid) => participantIds.has(nid)) ??
      nodes.find((n) => n.type === "participant")?.id
    );
  }, [selectedNodeIds, nodes]);

  /** Put a new message in at `index`, picked and open for its label. */
  const putMessage = useCallback(
    (message: Omit<SeqMessage, "id" | "style" | "label"> & { label?: string; style?: MessageStyle }, index: number) => {
      const id = nextId("m");
      applyTemplate(
        insertMessage(
          templateRef.current,
          {
            id,
            label: "message",
            style: "sync",
            ...message,
            ...(timelineAtRef.current ? { date: timelineAtRef.current } : {}),
          },
          index,
        ),
      );
      selectOnly([], [id]);
      setRenamingId(id);
    },
    [applyTemplate, selectOnly],
  );

  const addMessage = useCallback(
    (self: boolean, place?: { index: number; from?: string; to?: string }) => {
      const t = templateRef.current;
      const index = new Map(t.messages.map((m, i) => [m.id, i]));
      // Where the user is looking: the last selected step, if any.
      const anchorIdx = selectedEdgeIds
        .map((id) => index.get(id))
        .filter((i): i is number => i !== undefined)
        .reduce<number | undefined>((max, i) => (max === undefined || i > max ? i : max), undefined);
      const anchor = anchorIdx !== undefined ? t.messages[anchorIdx] : undefined;
      const picked = t.participants.filter((p) => selectedNodeIds.includes(p.id));

      // Two columns selected ARE the answer to "between whom?"; one selected
      // message answers it too. Falling straight through to participants 0
      // and 1 ignored both, so `M` kept making the same Customer → Web App
      // row at the bottom of the diagram.
      let from: string | null | undefined = place?.from;
      let to: string | null | undefined = place?.to;
      if (from && (to || self)) {
        if (self) to = from;
      } else if (self) {
        from = to = picked[0]?.id ?? selectedParticipantId;
      } else if (picked.length >= 2) {
        from = picked[0].id;
        to = picked[1].id;
      } else if (anchor && anchor.from && anchor.to) {
        from = anchor.from;
        to = anchor.to;
      } else if (picked.length === 1) {
        from = picked[0].id;
        to = t.participants.find((p) => p.id !== from)?.id;
      } else {
        from = t.participants[0]?.id;
        to = t.participants[1]?.id;
      }
      if (!from || !to) return;
      putMessage(
        { from, to, label: self ? "do work" : "message" },
        place?.index ?? (anchorIdx !== undefined ? anchorIdx + 1 : t.messages.length),
      );
    },
    [putMessage, selectedEdgeIds, selectedNodeIds, selectedParticipantId],
  );

  /**
   * A row that stands for another sequence, picked and open for that one's
   * name: over the picked participants, or the picked message's, else over
   * everyone, which is what most of them are about.
   */
  const addReference = useCallback(
    (place?: { index: number; from: string; to: string }) => {
      const t = templateRef.current;
      if (!t.participants.length) return;
      const rows = new Map(t.messages.map((m, i) => [m.id, i]));
      const anchor = Math.max(-1, ...selectedEdgeIds.flatMap((id) => rows.get(id) ?? []));
      const picked = t.participants.filter((p) => selectedNodeIds.includes(p.id));
      const over = picked.length ? picked : t.participants;
      putMessage(
        { from: place?.from ?? over[0]!.id, to: place?.to ?? over[over.length - 1]!.id, label: "Another sequence", style: "ref" },
        place?.index ?? (anchor >= 0 ? anchor + 1 : t.messages.length),
      );
    },
    [putMessage, selectedEdgeIds, selectedNodeIds],
  );

  /**
   * A note, picked and open for its text. With no place given it goes beside
   * the picked message (by its receiver) or at the picked participant, on the
   * last picked row — else the last row, where the flow is being written.
   */
  const addNote = useCallback(
    (place?: { participant: string; side?: NoteSide; at?: string }) => {
      const t = templateRef.current;
      const messageIds = new Set(t.messages.map((m) => m.id));
      const pickedRows = t.messages.filter((m) => selectedEdgeIds.includes(m.id));
      const lastPicked = pickedRows[pickedRows.length - 1];
      const pickedColumn = t.participants.find((p) => selectedNodeIds.includes(p.id))?.id;
      const participant =
        place?.participant ?? pickedColumn ?? lastPicked?.to ?? lastPicked?.from ?? selectedParticipantId;
      if (!participant) return;
      const at = place ? place.at : (lastPicked?.id ?? t.messages[t.messages.length - 1]?.id);
      const id = nextId("n");
      applyTemplate({
        ...t,
        notes: [
          ...(t.notes ?? []),
          {
            id,
            text: "Note",
            side: place?.side ?? "right",
            participant,
            ...(at && messageIds.has(at) ? { at } : {}),
          },
        ],
      });
      selectOnly([`${NOTE_ID_PREFIX}${id}`], []);
      setRenamingId(`${NOTE_ID_PREFIX}${id}`);
    },
    [applyTemplate, selectOnly, selectedEdgeIds, selectedNodeIds, selectedParticipantId],
  );

  /** A frame of `kind` around the picked messages, picked and open for its guard. */
  const addFragment = useCallback(
    (kind: FragmentKind = "opt") => {
      const id = nextId("f");
      const result = wrapMessages(templateRef.current, selectedEdgeIds, kind, id);
      if (!result) return;
      // Frames must nest or stay apart: refused where it is asked for rather
      // than discovered at export time.
      if ("crossed" in result) {
        showToast(
          `That selection crosses the ${result.crossed.kind} fragment — fragments must nest or stay apart`,
        );
        return;
      }
      applyTemplate(result.template);
      selectOnly([`${FRAG_ID_PREFIX}${id}`], []);
      // A par's branches say what they are; the others want their condition.
      if (kind !== "par") setRenamingId(`${FRAG_ID_PREFIX}${id}`);
    },
    [applyTemplate, selectOnly, selectedEdgeIds, showToast],
  );

  /** Keep what was typed in place: a name, a label, a guard, a note's text. */
  const renameTo = useCallback(
    (canvasId: string, text: string) => {
      setRenamingId(null);
      if (readOnly) return;
      const t = templateRef.current;
      let next: SequenceTemplate | null = null;
      if (canvasId.startsWith(NOTE_ID_PREFIX)) {
        const id = canvasId.slice(NOTE_ID_PREFIX.length);
        next = { ...t, notes: (t.notes ?? []).map((n) => (n.id === id ? { ...n, text } : n)) };
      } else if (canvasId.startsWith(FRAG_ID_PREFIX)) {
        const id = canvasId.slice(FRAG_ID_PREFIX.length);
        next = { ...t, fragments: (t.fragments ?? []).map((f) => (f.id === id ? { ...f, label: text } : f)) };
      } else if (t.participants.some((p) => p.id === canvasId)) {
        next = { ...t, participants: t.participants.map((p) => (p.id === canvasId ? { ...p, label: text } : p)) };
      } else if (t.messages.some((m) => m.id === canvasId)) {
        next = { ...t, messages: t.messages.map((m) => (m.id === canvasId ? { ...m, label: text } : m)) };
      }
      if (next) applyTemplate(next);
    },
    [readOnly, applyTemplate],
  );

  /**
   * A press-drag across from `from`'s lifeline at flow `y`, let go at flow
   * `x`: a message to the lifeline it was let go by, put in at the moment
   * pressed. Let go on its own lifeline, or nowhere near one, it draws nothing.
   */
  const drawMessage = useCallback(
    (from: string, y: number, x: number) => {
      if (readOnly) return;
      const to = lifelineAt(x);
      if (!to || to === from) return;
      putMessage({ from, to }, messageSlotAt(y, sequenceRows(templateRef.current).y));
    },
    [readOnly, lifelineAt, putMessage],
  );

  /** One end of a message let go at flow `x`: re-pointed at the lifeline there. Nowhere near one, it stays. */
  const moveMessageEnd = useCallback(
    (messageId: string, end: "from" | "to", x: number) => {
      if (readOnly) return;
      const to = lifelineAt(x);
      if (!to) return;
      const t = templateRef.current;
      const next = retargetMessage(t, messageId, end, to);
      if (next !== t) applyTemplate(next);
    },
    [readOnly, lifelineAt, applyTemplate],
  );

  /** A drag from one header to another: a message between them, last in the flow. */
  const onConnect = useCallback(
    (conn: Connection) => {
      if (readOnly || !conn.source || !conn.target) return;
      putMessage({ from: conn.source, to: conn.target }, templateRef.current.messages.length);
    },
    [readOnly, putMessage],
  );

  /** Everything the current selection would actually take with it. */
  const deletionPlan = useCallback((): DeletionPlan => {
    const t = templateRef.current;
    const nodeIds = new Set(selectedNodeIds);
    const stripped = (prefix: string) =>
      new Set(
        selectedNodeIds.filter((id) => id.startsWith(prefix)).map((id) => id.slice(prefix.length)),
      );
    const participants = t.participants.filter((p) => nodeIds.has(p.id));
    const columns = new Set(participants.map((p) => p.id));
    const chosen = new Set(selectedEdgeIds);
    const messages = new Set<string>();
    const cascaded: string[] = [];
    for (const m of t.messages) {
      const touches =
        (m.from !== null && columns.has(m.from)) || (m.to !== null && columns.has(m.to));
      if (chosen.has(m.id)) messages.add(m.id);
      else if (touches) {
        messages.add(m.id);
        cascaded.push(m.id);
      }
    }
    return {
      participants,
      messages,
      cascaded,
      activations: stripped(ACT_ID_PREFIX),
      fragments: stripped(FRAG_ID_PREFIX),
      notes: stripped(NOTE_ID_PREFIX),
    };
  }, [selectedNodeIds, selectedEdgeIds]);

  const performDelete = useCallback(
    (plan: DeletionPlan) => {
      const t = templateRef.current;
      // Messages leave through `removeMessages`, which re-hangs every
      // fragment, bar and note onto the rows they still cover. Filtering the
      // array and letting validation drop whatever dangled deleted a loop the
      // user could still see the inside of, in the same undo step.
      const pruned = removeMessages(t, plan.messages);
      const gone = new Set(plan.participants.map((p) => p.id));
      applyTemplate({
        ...pruned,
        participants: pruned.participants.filter((p) => !gone.has(p.id)),
        activations: (pruned.activations ?? []).filter((a) => !plan.activations.has(a.id)),
        fragments: (pruned.fragments ?? []).filter((f) => !plan.fragments.has(f.id)),
        notes: (pruned.notes ?? []).filter((n) => !plan.notes.has(n.id)),
      });
      // Deleting a column silently took most of the diagram with it. Say what
      // went, so the undo that gets it back is an informed one.
      if (plan.cascaded.length) {
        const who = plan.participants.map((p) => p.label).join(", ");
        showToast(
          `Removed ${who} and ${plan.cascaded.length} message${plan.cascaded.length === 1 ? "" : "s"}`,
        );
      }
    },
    [applyTemplate, showToast],
  );

  const deleteSelection = useCallback(() => {
    if (readOnly) return;
    if (!selectedNodeIds.length && !selectedEdgeIds.length) return;
    const plan = deletionPlan();
    // A column that carries messages asks before it takes them.
    if (plan.participants.length && plan.cascaded.length) {
      setPendingDelete(plan);
      return;
    }
    performDelete(plan);
  }, [readOnly, selectedNodeIds, selectedEdgeIds, deletionPlan, performDelete]);

  /**
   * ⌘D — a copy of the selected messages (each directly under its original,
   * so it reads as the next step) or of the selected participants.
   */
  const duplicateSelection = useCallback(() => {
    if (readOnly) return;
    const t = templateRef.current;
    const index = new Map(t.messages.map((m, i) => [m.id, i]));
    const chosen = selectedEdgeIds.filter((id) => index.has(id));
    if (chosen.length) {
      const messages = [...t.messages];
      const created: string[] = [];
      for (const id of [...chosen].sort((a, b) => index.get(b)! - index.get(a)!)) {
        const copy = { ...t.messages[index.get(id)!], id: nextId("m") };
        created.push(copy.id);
        messages.splice(messages.findIndex((m) => m.id === id) + 1, 0, copy);
      }
      applyTemplate({ ...t, messages });
      selectOnly([], created);
      showToast(created.length === 1 ? "Duplicated message" : `Duplicated ${created.length} messages`);
      return;
    }
    const picked = t.participants.filter((p) => selectedNodeIds.includes(p.id));
    if (!picked.length) return;
    const participants = [...t.participants];
    for (const p of [...picked].reverse()) {
      const at = participants.findIndex((x) => x.id === p.id);
      participants.splice(at + 1, 0, { ...p, id: nextId("p"), label: `${p.label} copy` });
    }
    applyTemplate({ ...t, participants });
    showToast(picked.length === 1 ? "Duplicated participant" : `Duplicated ${picked.length} participants`);
  }, [readOnly, selectedEdgeIds, selectedNodeIds, applyTemplate, selectOnly, showToast]);

  // ── The right-click menu ──────────────────────────────────────────────────

  /**
   * Open the menu for what was pressed. Something pressed that is not in the
   * selection is picked first, alone — acting on a hidden selection while
   * pointing at something else is how a menu deletes the wrong thing (the
   * architecture editor's rule). With the menu turned off, or nothing to
   * edit, the right-click is left to the browser.
   */
  const openContextMenu = useCallback(
    (event: ReactMouseEvent, target: SequenceMenuTarget, id?: string) => {
      if (readOnly || !ui.contextMenu) return;
      event.preventDefault();
      event.stopPropagation();
      setOpenMenu(null);
      setRenamingId(null);
      if (target === "message" && id) {
        if (!selectedEdgeIds.includes(id)) selectOnly([], [id]);
      } else if (id && !selectedNodeIds.includes(id)) {
        selectOnly([id], []);
      }
      setMenu({
        ...clampMenu(event.clientX, event.clientY),
        at: flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }),
        target,
        ...(id ? { id } : {}),
      });
    },
    [readOnly, ui.contextMenu, selectedEdgeIds, selectedNodeIds, selectOnly, flow],
  );

  // Any press elsewhere, or Esc, puts it away, like every other menu here.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [menu]);

  /** The columns either side of flow `x`: the pair a message pressed there runs between, left to right. */
  const columnsAround = useCallback(
    (x: number): [string, string] | null => {
      const lines = lifelines();
      if (lines.length < 2) return null;
      const right = lines.findIndex((line) => line.x > x);
      const i = right <= 0 ? (right === 0 ? 0 : lines.length - 2) : right - 1;
      return [lines[i]!.id, lines[i + 1]!.id];
    },
    [lifelines],
  );

  /** Swap the pressed column one place left or right. */
  const moveColumn = useCallback(
    (id: string, delta: -1 | 1) => {
      const t = templateRef.current;
      const at = t.participants.findIndex((p) => p.id === id);
      if (at < 0) return;
      const next = moveParticipant(t, id, at + delta);
      if (next !== t) applyTemplate(next);
    },
    [applyTemplate],
  );

  /**
   * What a message's menu is for: every picked message when the pressed one is
   * among them, else that one alone (it is about to be the selection).
   */
  const menuMessageIds = useMemo((): readonly string[] => {
    if (menu?.target !== "message" || !menu.id) return [];
    return selectedEdgeIds.includes(menu.id) ? selectedEdgeIds : [menu.id];
  }, [menu, selectedEdgeIds]);

  const menuActions = useMemo((): SequenceMenuActions | null => {
    if (!menu) return null;
    const { at, id } = menu;
    // Read when a row is picked, not when the menu opened: the document may
    // have moved on in between (a host's edit), and a row must not undo it.
    const doc = () => templateRef.current;
    const message = () => doc().messages.find((m) => m.id === id);
    // The column pressed on: a participant's own, or the one a bar stands on.
    const column = () =>
      menu.target === "participant"
        ? id
        : menu.target === "activation"
          ? (doc().activations ?? []).find((a) => `${ACT_ID_PREFIX}${a.id}` === id)?.participant
          : undefined;
    // One edit however many there are, so one undo takes it back; none when nothing would change.
    const patchMessages = (patch: (m: SeqMessage) => SeqMessage) => {
      const t = doc();
      const messages = t.messages.map((m) => (menuMessageIds.includes(m.id) ? patch(m) : m));
      if (messages.some((m, i) => m !== t.messages[i])) applyTemplate({ ...t, messages });
    };
    return {
      addParticipantHere: (kind) =>
        addParticipant(kind, lifelines(true).filter((line) => line.x < at.x).length),
      addMessageHere: () => {
        const pair = columnsAround(at.x);
        if (pair) addMessage(false, { index: messageSlotAt(at.y, sequenceRows(doc()).y), from: pair[0], to: pair[1] });
      },
      addSelfMessageHere: () => {
        const from = column();
        if (from) addMessage(true, { index: messageSlotAt(at.y, sequenceRows(doc()).y), from });
      },
      addNoteHere: () => {
        // On a column (or a bar on it), beside it; on the canvas, beside the nearest one.
        const own = column();
        const line = own
          ? lifelines().find((l) => l.id === own)
          : lifelines().reduce<{ id: string; x: number } | undefined>(
              (best, l) => (!best || Math.abs(l.x - at.x) < Math.abs(best.x - at.x) ? l : best),
              undefined,
            );
        if (!line) return;
        // Pressed on the lifeline itself (or a bar on it), the usual place: right of it.
        const side = at.x < line.x - BAR_W ? "left" : "right";
        addNote({ participant: line.id, side, at: noteRowAt(at.y) });
      },
      rename: () => {
        if (id) setRenamingId(id);
      },
      setMessageStyle: (style: MessageStyle) => patchMessages((m) => restyleMessage(m, style)),
      addReferenceHere: () => {
        const pair = columnsAround(at.x);
        const only = lifelines()[0]?.id;
        const [from, to] = pair ?? [only, only];
        if (from && to) addReference({ index: messageSlotAt(at.y, sequenceRows(doc()).y), from, to });
      },
      setLife: (participant, end, message) => {
        const t = doc();
        const next = setLife(t, participant, end, message);
        if (next !== t) applyTemplate(next);
      },
      reverseMessage: () => patchMessages((m) => (m.from === m.to ? m : { ...m, from: m.to, to: m.from })),
      insertMessageBelow: () => {
        const m = message();
        if (!m) return;
        const index = doc().messages.indexOf(m) + 1;
        if (m.from && m.to) addMessage(false, { index, from: m.from, to: m.to });
        else addMessage(false, { index });
      },
      addNoteBesideMessage: () => {
        const m = message();
        const participant = m?.to ?? m?.from;
        if (m && participant) addNote({ participant, side: "right", at: m.id });
      },
      wrapIn: (kind: FragmentKind) => addFragment(kind),
      moveColumn: (delta) => {
        if (id) moveColumn(id, delta);
      },
      setNoteSide: (side: NoteSide) => {
        const t = doc();
        const noteId = id?.slice(NOTE_ID_PREFIX.length);
        applyTemplate({ ...t, notes: (t.notes ?? []).map((n) => (n.id === noteId ? { ...n, side } : n)) });
      },
      setFragmentKind: (kind: FragmentKind) => {
        const t = doc();
        const fragId = id?.slice(FRAG_ID_PREFIX.length);
        applyTemplate({
          ...t,
          fragments: (t.fragments ?? []).map((f) => {
            if (f.id !== fragId) return f;
            // A loop with an `else` in it is not exportable, so the branches
            // leave with the kind that could hold them — the inspector's rule.
            if (kind === "alt" || kind === "par") return { ...f, kind };
            const { elses: _gone, ...rest } = f;
            return { ...rest, kind };
          }),
        });
      },
      duplicate: duplicateSelection,
      remove: deleteSelection,
    };
  }, [
    menu,
    menuMessageIds,
    applyTemplate,
    addParticipant,
    addMessage,
    addReference,
    addNote,
    addFragment,
    lifelines,
    columnsAround,
    noteRowAt,
    moveColumn,
    duplicateSelection,
    deleteSelection,
  ]);

  // ── Timeline mode ─────────────────────────────────────────────────────────
  // Same contract as the architecture editor: the document's own dates are the
  // stops, and the scrubbed canvas is a separate read-only React Flow instance
  // — this editor's inverse adapter is TOTAL, so a filtered canvas would
  // derive a document with those participants and messages simply gone.
  //
  // Declared above the key handler on purpose: the handler names
  // `timelineActive` in its dependency array, which is evaluated during render.
  const template = templateRef.current;

  const rules = useMemo(
    () => Object.fromEntries(Object.entries({ ...SEQUENCE_LINT_RULES, ...lintRules }).filter((entry): entry is [string, SequenceRuleDef] => entry[1] !== null)),
    [lintRules],
  );
  const findings = useMemo(() => (ui.checks ? lintSequence(template, rules) : []), [template, rules, ui.checks]);
  /** Pick what a finding is about and bring it into view, at the zoom it is read at. */
  const jumpToFinding = useCallback(
    (finding: SequenceFinding) => {
      const t = templateRef.current;
      const messages = finding.edgeIds ?? [];
      selectOnly(messages.length ? [] : (finding.nodeIds ?? []), messages);
      const ids = new Set(messages.length ? t.messages.flatMap((m) => (messages.includes(m.id) ? [m.from, m.to] : [])) : finding.nodeIds);
      const box = flow.getNodesBounds(flow.getNodes().filter((n) => ids.has(n.id)));
      const rows = sequenceRows(t).y;
      const ys = t.messages.flatMap((m, i) => (messages.includes(m.id) ? [rows[i]!] : []));
      // A message is a line under its label; who it is between is up at the top, and may be far off.
      const row = (from: number, to: number) => ({ ...box, y: from - 40, height: to - from + 60 });
      const canvas = rootRef.current?.querySelector(".as-canvas");
      if (ys.length) showBox(flow, canvas, row(Math.min(...ys), Math.max(...ys)), row(ys[0]!, ys[0]!));
      else showBox(flow, canvas, box);
    },
    [flow, selectOnly],
  );
  const autonumber = template.meta?.autonumber === true;
  const versionTag = template.meta?.versionTag;
  const versionTagPosition: VersionTagPosition = template.meta?.versionTagPosition ?? "top-left";

  // ── Welcome modal ─────────────────────────────────────────────────────────
  // Same contract as the architecture editor's — see the notes there.

  const isBlankDoc = (doc: SequenceTemplate) => !doc.participants.length && !doc.messages.length;

  const zeroFiles = files !== undefined && files.length === 0;
  const [welcomeOpen, setWelcomeOpen] = useState(
    () => welcome && !readOnly && !welcomeSuppressed() && (isBlankDoc(initial) || zeroFiles),
  );
  // The open decision above already read the hand-off latch — clear it so it
  // can't suppress a later, genuinely new blank file.
  useEffect(() => {
    clearWelcomeSuppression();
  }, []);

  // Close as soon as there is content, or the host takes the way in away
  // (`readOnly`, or `controls.import` switched off while it is open).
  useEffect(() => {
    if (!isBlankDoc(template) || readOnly || !welcome) setWelcomeOpen(false);
  }, [template, readOnly, welcome]);

  const prevFileCount = useRef(files?.length);
  useEffect(() => {
    if (files?.length === 0 && prevFileCount.current !== 0 && welcome && !readOnly) {
      setWelcomeOpen(true);
    }
    prevFileCount.current = files?.length;
  }, [files?.length, welcome, readOnly]);

  const activeFile = files?.find((file) => file.id === activeFileId) ?? files?.[0];
  const welcomeName = zeroFiles ? "Untitled 1" : (activeFile?.name ?? filename);
  const sequencePrompt = useMemo(() => buildSequencePrompt(), []);

  const handleWelcomeInsert = useCallback(
    (doc: unknown, name: string) => {
      // The chosen name becomes the document's own title too — see the
      // architecture editor's title↔name sync.
      const incoming = {
        ...(doc as Record<string, unknown>),
        meta: { ...((doc as { meta?: Record<string, unknown> })?.meta ?? {}), title: name },
      };
      if (zeroFiles && onFileCreate) {
        onFileCreate({ name, kind: "sequence", doc: incoming });
      } else {
        applyTemplate(incoming);
        if (activeFile && onFileRename && name !== activeFile.name) {
          onFileRename(activeFile.id, name);
        }
      }
      setWelcomeOpen(false);
    },
    [zeroFiles, onFileCreate, applyTemplate, activeFile, onFileRename],
  );

  /**
   * The picker chose "architecture" inside the sequence editor: this studio
   * cannot render that document, so the HOST gets a new file of the right
   * kind — unconditionally, not just on the zero-files path.
   */
  const handleWelcomeInsertOther = useCallback(
    (doc: unknown, name: string) => {
      const incoming = {
        ...(doc as Record<string, unknown>),
        meta: { ...((doc as { meta?: Record<string, unknown> })?.meta ?? {}), title: name },
      };
      onFileCreate?.({ name, kind: "architecture", doc: incoming });
      setWelcomeOpen(false);
    },
    [onFileCreate],
  );


  const handleWelcomeDismiss = useCallback(
    (name: string) => {
      setWelcomeOpen(false);
      if (zeroFiles && onFileCreate) {
        suppressNextWelcome();
        onFileCreate({ name, kind: "sequence" });
      }
    },
    [zeroFiles, onFileCreate],
  );

  const timeline = useMemo(() => sequenceTimeline(template), [template]);
  const timelineActive = timelineCursor !== null && timeline.stops.length > 0;
  const timelineAt = timelineActive ? timelineCursor : null;

  /** What is dated after the cursor. Mode-independent, so it is asked once. */
  const timelineViewState: SequenceTimelineView | null = useMemo(
    () => (timelineAt ? sequenceTimelineView(template, timelineAt, "dim") : null),
    [template, timelineAt],
  );
  const timelineFutureIds = timelineViewState?.future ?? null;
  // The view already counted — re-summing the sets here was a second copy of
  // the same formula that had to stay in agreement by luck.
  const timelineFutureCount = timelineViewState?.futureCount ?? 0;

  /** Jump to the next real dated point in a direction. */
  const stepTimelineStop = useCallback(
    (direction: 1 | -1) => {
      setTimelineCursor((current) => {
        if (current === null) return current;
        const next =
          direction === 1
            ? timeline.stops.find((stop) => stop > current)
            : [...timeline.stops].reverse().find((stop) => stop < current);
        return next ?? current;
      });
    },
    [timeline.stops],
  );

  /**
   * The timeline as a DISPLAY pass over the canvas the editor already holds —
   * see the architecture editor's `applyTimelineView` for why this is not a
   * re-materialization. It matters more here: this editor's inverse adapter is
   * TOTAL, so a canvas missing a participant would derive a document without
   * it. Flagging a complete array cannot.
   *
   * Rows and columns keep their positions, so a hidden step leaves a gap where
   * it will land rather than renumbering the flow underneath the cursor — and
   * `data.y`, which is what message ORDER is read back from, is never touched.
   */
  const { nodes: viewNodes, edges: viewEdges } = useMemo(
    () => applySequenceTimelineView(nodes, edges, timelineFutureIds, timelineFuture),
    [nodes, edges, timelineFutureIds, timelineFuture],
  );

  const timelineAtRef = useRef<DiagramDate | null>(null);
  useEffect(() => {
    timelineAtRef.current = timelineAt;
  }, [timelineAt]);

  // Same guard as the architecture editor: when editing removes the last
  // dated element, the cursor leaves with the bar rather than lying in wait.
  useEffect(() => {
    if (timelineCursor !== null && !timeline.stops.length) setTimelineCursor(null);
  }, [timelineCursor, timeline.stops.length]);

  // ── Undo / redo / keyboard ────────────────────────────────────────────────

  const applySnapshot = useCallback(
    (snapshot: Snapshot | null) => {
      if (!snapshot) return;
      const template = snapshot.template as SequenceTemplate;
      templateRef.current = template;
      metaRef.current = template.meta;
      setNodes(snapshot.nodes);
      setEdges(snapshot.edges);
      lastEmitted.current = JSON.stringify(template);
      onChange?.(template);
    },
    [setNodes, setEdges, onChange],
  );

  // A read-only editor steps nowhere: the architecture editor's rule. Its
  // history holds only the host's changes, and undoing one would send the
  // old document out through onChange.
  const doUndo = useCallback(() => {
    if (readOnly) return false;
    const snapshot = undoHistory();
    applySnapshot(snapshot);
    return !!snapshot;
  }, [readOnly, applySnapshot, undoHistory]);
  const doRedo = useCallback(() => {
    if (readOnly) return false;
    const snapshot = redoHistory();
    applySnapshot(snapshot);
    return !!snapshot;
  }, [readOnly, applySnapshot, redoHistory]);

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
  // The three toolbar actions the handle offers are defined further down;
  // these carry the latest of each up to it.
  const exportAsRef = useRef<SequenceStudioHandle["exportAs"]>(async () => undefined);
  const importFileRef = useRef<SequenceStudioHandle["importFile"]>(() => {});
  const saveRef = useRef<SequenceStudioHandle["save"]>(async () => false);
  const undoDisabled = readOnly || (hostHistory ? hostHistory.canUndo === false : !history.canUndo);
  const redoDisabled = readOnly || (hostHistory ? hostHistory.canRedo === false : !history.canRedo);

  useImperativeHandle(
    handleRef,
    () => ({
      getTemplate: () => templateRef.current,
      update: (edit) => {
        applyTemplate(typeof edit === "function" ? edit(templateRef.current) : edit);
        return templateRef.current;
      },
      undo: doUndo,
      redo: doRedo,
      canUndo: hasUndo,
      canRedo: hasRedo,
      exportAs: (format, options) => exportAsRef.current(format, options),
      importFile: (file) => importFileRef.current(file),
      save: () => saveRef.current(),
    }),
    [applyTemplate, doUndo, doRedo, hasUndo, hasRedo],
  );

  const handleSave = useCallback(async (): Promise<boolean> => {
    if (!onSave) return false;
    setSaving(true);
    try {
      await onSave(templateRef.current);
      showToast("Saved");
      return true;
    } catch (err) {
      // This editor has no error panel: say it where it says everything else.
      showToast(`Save failed: ${(err as Error).message}`);
      return false;
    } finally {
      setSaving(false);
    }
  }, [onSave, showToast]);
  saveRef.current = handleSave;

  /** The component's outermost element — how it tells its own keys from the host's. */
  const rootRef = useRef<HTMLDivElement>(null);
  /** Identity for the keyboard claim, shared with the architecture editor (keys.ts). */
  const studioId = useMemo(() => Symbol("sequence-studio"), []);
  // The first editor on the page claims the keyboard, so a lone one works
  // before it has been touched.
  useEffect(() => {
    claimKeyboard(studioId, { ifFree: true });
    return () => releaseKeyboard(studioId);
  }, [studioId]);

  /** A dialog is up, so the canvas is not what the keyboard is aimed at. */
  /** `landImport`, declared further down with what it needs. */
  const landRef = useRef<(doc: SequenceTemplate, name: string, report: ImportReport) => void>(() => undefined);
  const reading = useReadIn({
    draws: "sequence",
    onFileCreate,
    showToast,
    setNotes: setImportNotes,
    arrange: () => modeLayoutOptions(mode),
    land: (one, _source, report) => landRef.current(one.doc as SequenceTemplate, one.name, report),
  });
  const { bringIn } = reading;
  const modalOpen = welcomeOpen || reading.asking || !!pendingExport || !!pendingDelete || shortcutsOpen;
  const modalOpenRef = useRef(modalOpen);
  modalOpenRef.current = modalOpen;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      // The architecture editor's guards, in its order — see its handler for
      // the reasoning behind each. Without them N, M and T inserted on the
      // canvas behind the delete-participant dialog, a second editor on the
      // page answered every key, and ⌘S from the field a message had just
      // been renamed in went to the browser's Save Page dialog.
      if (event.defaultPrevented && !mod) return;
      if (modalOpen) return;
      // Save belongs to the application, not to whatever has focus, so it
      // comes before the typing guard: see isGlobalChord in keys.ts.
      if (mod && event.shiftKey && event.key.toLowerCase() === "s" && onSaveFileAs) {
        event.preventDefault();
        onSaveFileAs();
        return;
      }
      if (mod && event.key.toLowerCase() === "s" && onSave) {
        event.preventDefault();
        void handleSave();
        return;
      }
      if (isTypingTarget(event.target, event)) return;
      if (!ownsKeyboardOf(rootRef.current, studioId)) return;
      if (controlOwnsKey(event.target, event)) return;
      // Arrows walk the plan stop to stop — but only with nothing selected, so
      // they stay available to whatever the user is editing.
      if (
        timelineActive &&
        !selectedNodeIds.length &&
        !selectedEdgeIds.length &&
        (event.key === "ArrowLeft" || event.key === "ArrowRight")
      ) {
        event.preventDefault();
        stepTimelineStop(event.key === "ArrowRight" ? 1 : -1);
        return;
      }
      // Not while read-only: see doUndo.
      if (mod && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (readOnly) return;
        if (event.shiftKey) redoStep();
        else undoStep();
        return;
      }
      if (mod && event.key.toLowerCase() === "y") {
        event.preventDefault();
        if (readOnly) return;
        redoStep();
        return;
      }

      // The conventions the architecture editor uses, for the commands that
      // exist here too. Anything sequence mode has no concept of (grouping,
      // zones, nudging a lifeline) is deliberately absent rather than bound to
      // a no-op — a shortcut that silently does nothing is worse than none.
      if (mod && event.key.toLowerCase() === "a") {
        event.preventDefault();
        setNodes((current) => current.map((n) => ({ ...n, selected: true })));
        setEdges((current) => current.map((e) => ({ ...e, selected: true })));
        return;
      }
      if (mod && event.key.toLowerCase() === "d") {
        event.preventDefault();
        duplicateSelection();
        return;
      }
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
      if (event.shiftKey && !mod && event.code === "Digit1") {
        event.preventDefault();
        fitAll(300);
        return;
      }
      if (event.key === "?" && ui.hints) {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      // Reached with Tab: Enter or Space picks it (⌘ adds it to what is picked),
      // and Esc lets it go, as React Flow does where its keys are on.
      const focused = focusedOnCanvas(event.target);
      const isPicked = !!focused && (focused.node ? selectedNodeIds : selectedEdgeIds).includes(focused.id);
      if (focused && !isPicked && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        selectOnly(
          [...(mod ? selectedNodeIds : []), ...(focused.node ? [focused.id] : [])],
          [...(mod ? selectedEdgeIds : []), ...(focused.node ? [] : [focused.id])],
        );
        return;
      }
      if (isPicked && event.key === "Escape") selectOnly([], []);

      // Type into what is picked, in place: a name, a label, a guard, a note.
      if (!readOnly && !mod && !event.altKey && (event.key === "Enter" || event.key === "F2")) {
        const only =
          selectedNodeIds.length + selectedEdgeIds.length === 1
            ? (selectedNodeIds[0] ?? selectedEdgeIds[0])
            : undefined;
        if (only && !only.startsWith(ACT_ID_PREFIX)) {
          event.preventDefault();
          setRenamingId(only);
          return;
        }
      }
      // ⌥↑ / ⌥↓ move the picked messages a row earlier or later; ⌥← / ⌥→
      // move a picked column. The arrow keys alone step from message to message.
      if (!readOnly && event.altKey && !mod && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
        if (selectedEdgeIds.length) {
          event.preventDefault();
          const t = templateRef.current;
          const up = event.key === "ArrowUp";
          const next = nudgeMessages(t, selectedEdgeIds, up ? -1 : 1);
          if (next !== t) {
            applyTemplate(next);
            const moved = next.messages.filter((m) => selectedEdgeIds.includes(m.id));
            showMessage(moved[up ? 0 : moved.length - 1]!.id);
          }
          return;
        }
      }
      if (!readOnly && event.altKey && !mod && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        const column = selectedNodeIds.length === 1 && !selectedEdgeIds.length ? selectedNodeIds[0] : undefined;
        if (column && templateRef.current.participants.some((p) => p.id === column)) {
          event.preventDefault();
          moveColumn(column, event.key === "ArrowLeft" ? -1 : 1);
          return;
        }
      }
      if (
        !mod &&
        !event.altKey &&
        !event.shiftKey &&
        (event.key === "ArrowUp" || event.key === "ArrowDown") &&
        selectedEdgeIds.length === 1 &&
        !selectedNodeIds.length
      ) {
        // Past the ones the timeline hides: there is nothing there to pick.
        const rows = templateRef.current.messages.filter((m) => !flow.getEdge(m.id)?.hidden);
        const at = rows.findIndex((m) => m.id === selectedEdgeIds[0]);
        const next = at < 0 ? undefined : rows[at + (event.key === "ArrowUp" ? -1 : 1)];
        if (at >= 0) event.preventDefault();
        if (next) {
          selectOnly([], [next.id]);
          showMessage(next.id);
        }
        return;
      }

      if (!readOnly && !mod && !event.altKey) {
        const insert: Record<string, () => void> = {
          n: () => addParticipant("service"),
          a: () => addParticipant("actor"),
          m: () => addMessage(false),
          r: () => addReference(),
          t: () => addNote(),
        };
        const run = insert[event.key.toLowerCase()];
        if (run) {
          event.preventDefault();
          run();
          return;
        }
      }

      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        deleteSelection();
        return;
      }
      if (event.key === "Escape") {
        // The `?` sheet promises "Esc — Close panels", and the AI panel is a
        // panel: leaving it out made the sheet lie about its own binding.
        setOpenMenu(null);
        setPanelOpen(false);
        setTimelineCursor(null);
        setShortcutsOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ui.hints, undoStep, redoStep, deleteSelection, duplicateSelection, handleSave, onSave, onSaveFileAs, timelineActive, stepTimelineStop, selectedNodeIds, selectedEdgeIds, readOnly, flow, fitAll, setNodes, setEdges, addParticipant, addMessage, addNote, modalOpen, studioId, applyTemplate, moveColumn, selectOnly, showMessage]);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (event: Event) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest(".as-menu-wrap")) setOpenMenu(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [openMenu]);

  const toggleMenu = useCallback(
    (id: "files" | "insert" | "view" | "checks" | "export" | "import") =>
      setOpenMenu((cur) => (cur === id ? null : id)),
    [],
  );

  // ── Export / import / meta ────────────────────────────────────────────────

  // Worked out when a picture is made, inside the editor: a host's `var()`
  // follows its own container, as it stands at that moment.
  const exportPalette = useCallback(() => paletteFromTheme(pictureTheme, rootRef.current ?? undefined), [pictureTheme]);
  /**
   * Run one exporter on what the screen shows and hand back what it made —
   * the menu's export and the `ref`'s `exportAs` are both this. Throws what
   * the exporter throws.
   */
  const produceExport = useCallback(
    async (key: string): Promise<ExportResult | void> => {
      const exporter = BUILTIN_SEQUENCE_EXPORTERS[key];
      if (!exporter) throw new Error(`There is no "${key}" exporter`);
      // Export what is on screen — while scrubbing with later steps hidden,
      // that is the slice, not the finished flow. Exporters that carry their
      // own timeline (`fullDocument`) get everything regardless.
      const subject =
        timelineActive && timelineFuture === "hide" && !exporter.fullDocument
          ? sequenceTimelineView(templateRef.current, timelineAt, "hide").template
          : templateRef.current;
      return await exporter.run({
        template: subject,
        registry,
        filename,
        palette: exportPalette(),
        // Picture formats dress the drawing the way the screen is dressing
        // it; the document formats ignore both.
        mode: resolveStudioMode(mode),
        gradients,
      });
    },
    [registry, filename, exportPalette, mode, gradients, timelineActive, timelineAt, timelineFuture],
  );
  exportAsRef.current = async (format, options) => {
    const result = (await produceExport(format)) || undefined;
    if (result && options?.download !== false) download(result.blob, result.filename);
    return result;
  };
  const runDirectExport = useCallback(
    async (key: string) => {
      if (!BUILTIN_SEQUENCE_EXPORTERS[key]) return;
      try {
        const result = await produceExport(key);
        if (result) {
          download(result.blob, result.filename);
          showToast(`Exported ${result.filename}`);
        }
      } catch (err) {
        // This editor has no error panel — surface it the way loadFile does,
        // rather than letting the rejection vanish unhandled.
        showToast(`Export failed: ${(err as Error).message}`);
      }
    },
    [produceExport, showToast],
  );

  const stateAxes = useMemo(() => sequenceStateAxes(template), [template]);

  const runExport = useCallback(
    async (key: string) => {
      setOpenMenu(null);
      // Dated documents get the "which states?" modal for the snapshot
      // formats — one picture per timeline stop. Sequences have no zone
      // axis, so the modal only ever shows dates.
      if ((key === "png" || key === "svg" || key === "pdf") && countStateCombos(stateAxes) > 1) {
        setPendingExport(key);
        return;
      }
      await runDirectExport(key);
    },
    [stateAxes, runDirectExport],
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
        const result = await runStateExport({
          format,
          filename,
          axes: stateAxes,
          combos: choice.combos,
          pdfLayout: choice.pdfLayout,
          materialize: (combo) => materializeSequenceCombo(templateRef.current, combo),
          renderSvg: (doc) => renderSequenceToSvg(doc, exportPalette(), { mode, gradients }),
          renderCanvas: (doc) => renderSequenceToCanvas(doc, 2, exportPalette(), { mode, gradients }),
        });
        download(result.blob, result.filename);
        showToast(
          choice.combos.length === 1
            ? `Exported ${result.filename}`
            : `Exported ${choice.combos.length} states → ${result.filename}`,
        );
      } catch (err) {
        showToast(`Export failed: ${(err as Error).message}`);
      }
    },
    [pendingExport, runDirectExport, filename, stateAxes, exportPalette, mode, gradients, showToast],
  );

  /**
   * Put an imported sequence diagram where it goes. Once this one has more
   * than one participant it is work of its own, so — when the host can make
   * files — the import opens as a new file beside it, as the architecture
   * editor's does. Otherwise it replaces this one (undoably).
   */
  const landImport = useCallback(
    (doc: SequenceTemplate, name: string, report: ImportReport) => {
      if (onFileCreate && templateRef.current.participants.length > 1) {
        const landed = { message: `${report.message} · in a new file`, notes: report.notes ?? [] };
        handOffImportReport(landed);
        setImportNotes(landed.notes);
        showToast(landed.message);
        const title = typeof doc.meta?.title === "string" ? doc.meta.title.trim() : "";
        onFileCreate({ name: title || name, kind: "sequence", doc });
        return;
      }
      applyTemplate(doc);
      setImportNotes(report.notes ?? []);
      showToast(report.message);
    },
    [applyTemplate, showToast, onFileCreate],
  );
  landRef.current = landImport;

  const loadFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        // A .json is one of ours, broken or not; anything else is read as what it looks like.
        if (otherFormat(text, file.name) || (!/\.json$/i.test(file.name) && !/^\s*[[{]/.test(text))) {
          await bringIn(text, { source: file.name, file: file.name });
          return;
        }
        const raw = JSON.parse(text);
        // With a way to edit the file itself on offer, say this isn't it.
        const notes = onLinkFile ? [copyNote(file.name)] : [];
        // An architecture diagram isn't this editor's to draw: the host opens
        // it in the one that does, as a new file, as the start screen has it.
        if (Array.isArray(raw?.nodes) && !Array.isArray(raw.participants)) {
          if (!onFileCreate) throw new Error("it is an architecture diagram, which this editor doesn't draw");
          const other = parseArchitectureText(text, {}, modeLayoutOptions(mode));
          const message = `Loaded ${file.name} · in a new file`;
          handOffImportReport({ message, notes });
          showToast(message);
          const title = typeof other.meta?.title === "string" ? other.meta.title.trim() : "";
          onFileCreate({ name: title || file.name.replace(/\.json$/i, ""), kind: "architecture", doc: other });
          return;
        }
        landImport(validateSequence(raw), file.name.replace(/\.json$/i, ""), { message: `Loaded ${file.name}`, notes });
      } catch (err) {
        showToast(`Could not load ${file.name}: ${(err as Error).message}`);
      }
    },
    [bringIn, landImport, showToast, onFileCreate, onLinkFile, mode],
  );
  importFileRef.current = (file) => {
    if (!readOnly) void loadFile(file);
  };

  /** ⌘V off the clipboard, of a sequence diagram as text: Mermaid, PlantUML, a page with some in it. */
  const pasteRef = useRef<(text: string) => boolean>(() => false);
  pasteRef.current = (text) => {
    const other = otherFormat(text);
    if (!other) return false;
    bringIn(text, { source: "the clipboard" }).catch((err: unknown) => showToast(`Couldn't read that as ${other.label}: ${(err as Error).message}`));
    return true;
  };
  useEffect(() => {
    if (readOnly || !ui.import) return;
    const onPaste = (event: ClipboardEvent) => {
      if (modalOpenRef.current || isTypingTarget(event.target) || !ownsKeyboardOf(rootRef.current, studioId)) return;
      if (pasteRef.current(event.clipboardData?.getData("text/plain") ?? "")) event.preventDefault();
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [readOnly, ui.import, studioId]);

  /** The start screen's box held another format: read, it goes where a document typed there would. */
  const handleWelcomeText = useCallback(
    (text: string, name: string) => {
      const typed = name !== welcomeName || !/^Untitled/.test(name) ? name : undefined;
      return bringIn(text, {
        source: "",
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
    [bringIn, welcomeName, zeroFiles, onFileCreate, showToast, handleWelcomeInsert],
  );

  const patchMeta = useCallback(
    (patch: Record<string, unknown>) => {
      applyTemplate({
        ...templateRef.current,
        meta: { ...templateRef.current.meta, ...patch },
      });
    },
    [applyTemplate],
  );

  /** One title, two homes — the mirror of the architecture editor's sync. */
  const renameFile = useCallback(
    (id: string, name: string) => {
      onFileRename?.(id, name);
      if (id === activeFile?.id && name.trim()) patchMeta({ title: name.trim() });
    },
    [onFileRename, activeFile?.id, patchMeta],
  );

  const metaTitle =
    typeof templateRef.current.meta?.title === "string" ? templateRef.current.meta.title.trim() : "";
  /** Where Import puts what it reads (see `loadFile`), as its menu row says it. */
  const participantCount = templateRef.current.participants.length;
  const importLanding =
    onFileCreate && participantCount > 1 ? "Opens as a new file" : participantCount ? "Replaces this diagram" : "Opens here";
  /** Open file…: the host's dialog when it has one (it links a diagram it picks), else the browser's. */
  const openFile = useCallback(() => {
    if (!onOpenFile) {
      fileInputRef.current?.click();
      return;
    }
    onOpenFile().then(
      (file) => {
        if (file) void loadFile(file);
      },
      (err: unknown) => showToast(`Could not open the file: ${(err as Error).message}`),
    );
  }, [onOpenFile, loadFile, showToast]);
  /** See the architecture editor's reconciler — which side moved decides. */
  const titleSyncRef = useRef<{ fileId: string; title: string; name: string } | null>(null);
  useEffect(() => {
    if (!activeFile) return;
    const name = activeFile.name;
    const prev = titleSyncRef.current;
    const record = () => {
      titleSyncRef.current = { fileId: activeFile.id, title: metaTitle, name };
    };

    if (!prev || prev.fileId !== activeFile.id) {
      if (metaTitle && metaTitle !== name) onFileRename?.(activeFile.id, metaTitle);
      record();
      return;
    }

    if (metaTitle !== prev.title) {
      if (metaTitle && metaTitle !== name) onFileRename?.(activeFile.id, metaTitle);
    } else if (name !== prev.name && name.trim() && name !== metaTitle) {
      patchMeta({ title: name.trim() });
    }
    record();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metaTitle, activeFile?.id, activeFile?.name, onFileRename, patchMeta]);

  const pickedModelId = pickedAiModel(aiModels, aiModel)?.id;

  const runGenerate = useCallback(
    async (mode: "create" | "refine") => {
      if (!generate || busy) return;
      const input = mode === "create" ? createInput : refineInput;
      if (!input.trim()) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setBusy(true);
      setGenError("");
      const before = mode === "refine" ? templateRef.current : null;
      // What the last reply lost is on screen, so "fix that" is a fair thing to ask next.
      const history = mode === "refine" ? lastLossRef.current : [];

      try {
        const result = await generate(
          {
            mode,
            input:
              mode === "refine" ? buildSequenceRefineMessage(templateRef.current, input) : input,
            systemPrompt: buildSequencePrompt(),
            // The generator contract is shared with the architecture editor;
            // the payload shape is identical, only the schema differs.
            ...(mode === "refine"
              ? { current: templateRef.current as unknown as DiagramTemplate }
              : {}),
            ...(history.length ? { history } : {}),
            ...(pickedModelId ? { model: pickedModelId } : {}),
          },
          controller.signal,
        );
        const report =
          typeof result === "string" ? parseLlmSequenceReport(result) : { ...validateSequenceReport(result), repairs: [], truncated: false };
        // Answered: only now, so a request that fails can be sent again with what it was about.
        setGenLost([]);
        lastLossRef.current = [];
        applyTemplate(report.sequence);
        if (mode === "refine") setRefineInput("");
        const lost = sequenceReplyLosses(result, report, before ? [...before.participants, ...before.messages].map((el) => el.id) : []);
        if (report.truncated) {
          // A cut-off reply looks EXACTLY like the model deleting the steps
          // that never arrived — and a refine merges that as a deletion. Say
          // so, and keep the panel open so the warning is read.
          setGenError(
            "The model's reply was cut off, so anything after the last step it managed to send is missing. Undo (⌘Z) and try a smaller request.",
          );
          showToast("Reply was cut off — the result is incomplete");
        } else {
          if (lost.length) {
            // Said where it can be answered: the panel stays open for it.
            setGenLost(lost);
            lastLossRef.current = [
              { role: "user", content: input },
              { role: "assistant", content: `Done.\n(From the editor, on this reply: ${lost.join(" ")})` },
            ];
          } else {
            setPanelOpen(false);
          }
          showToast(mode === "create" ? "Sequence generated" : "Refinement applied");
        }
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setGenError((err as Error).message || "Generation failed — try a shorter input.");
      } finally {
        setBusy(false);
        abortRef.current = null;
      }
    },
    [generate, busy, createInput, refineInput, applyTemplate, showToast, pickedModelId],
  );

  const context = useMemo<SequenceContextValue>(
    () => ({
      readOnly,
      autonumber,
      requestCommit,
      commitSpanGeometry,
      commitMessageOrder,
      renamingId,
      setRenamingId,
      renameTo,
      drawMessage,
      moveMessageEnd,
      ...(onNavigateFile ? { navigateFile: onNavigateFile } : {}),
      openContextMenu,
    }),
    [
      readOnly,
      autonumber,
      requestCommit,
      commitSpanGeometry,
      commitMessageOrder,
      renamingId,
      renameTo,
      drawMessage,
      moveMessageEnd,
      onNavigateFile,
      openContextMenu,
    ],
  );

  // ── Inspector helpers ─────────────────────────────────────────────────────

  /** `coalesce` is the typing run this edit is part of (typingRunKey), if any. */
  const patchNodeData = useCallback(
    (nodeId: string, dataPatch: Record<string, unknown>, coalesce?: string) => {
      setNodes((cur) =>
        cur.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, ...dataPatch } } : n)),
      );
      commitLater(coalesce);
    },
    [setNodes, commitLater],
  );

  const patchMessage = useCallback(
    (edgeId: string, patch: Partial<SeqMessage>) => {
      setEdges((cur) =>
        cur.map((e) =>
          e.id === edgeId ? { ...e, data: { ...e.data, message: patchedMessage((e.data as { message: SeqMessage }).message, patch) } } : e,
        ),
      );
      commitLater(typingRunKey(edgeId, patch));
    },
    [setEdges, commitLater],
  );

  /** Several participants, or several messages, picked: what they share is set for all of them. */
  const several = useMemo(() => {
    const chosen = new Set([...selectedNodeIds, ...selectedEdgeIds]);
    const participants = template.participants.filter((p) => chosen.has(p.id));
    const messages = template.messages.filter((m) => chosen.has(m.id));
    return participants.length + messages.length > 1 ? { participants, messages } : null;
  }, [template, selectedNodeIds, selectedEdgeIds]);
  const patchSeveral = useCallback(
    (family: "participants" | "messages", ids: ReadonlySet<string>, patch: (item: SeqParticipant & SeqMessage) => object, run?: string) => {
      const t = templateRef.current;
      const list = (t[family] as Array<SeqParticipant & SeqMessage>).map((x) => (ids.has(x.id) ? patch(x) : x));
      adopt(validateSequence({ ...t, [family]: list }), { record: true, emit: true, ...(run ? { coalesce: `several:${run}` } : {}) });
    },
    [adopt],
  );

  const singleNode =
    selectedNodeIds.length === 1 && !selectedEdgeIds.length
      ? nodes.find((n) => n.id === selectedNodeIds[0])
      : undefined;
  const singleEdge =
    selectedEdgeIds.length === 1 && !selectedNodeIds.length
      ? edges.find((e) => e.id === selectedEdgeIds[0])
      : undefined;

  const rootStyle = { ...themeToStyle(theme), ...style };
  const studioMode = resolveStudioMode(mode);
  const modeClass = modeClassName(studioMode, gradients);

  return (
    <SequenceContext.Provider value={context}>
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
            <div className="as-brand">seq·studio</div>
          )}

          {generate && !readOnly && ui.ai ? (
            <button
              type="button"
              className={`as-btn ${panelOpen ? "as-btn--on" : "as-btn--primary"}`}
              onClick={() => {
                setPanelOpen((open) => !open);
                setChecksPanel(null);
              }}
            >
              <UiIcon name="sparkle" />
              AI
            </button>
          ) : null}

          {!readOnly && ui.insert ? (
            <div className="as-toolbar__group">
              <ToolbarMenu
                label="Insert"
                title="Add participants, messages, notes, or fragments"
                open={openMenu === "insert"}
                onToggle={() => toggleMenu("insert")}
                menuClassName="as-menu--left"
              >
                <button type="button" role="menuitem" className="as-menu__item" onClick={() => { addParticipant("service"); setOpenMenu(null); }}>
                  <div className="as-menu__label">Participant</div>
                  <div className="as-menu__hint">A service column with its lifeline</div>
                </button>
                <button type="button" role="menuitem" className="as-menu__item" onClick={() => { addParticipant("actor"); setOpenMenu(null); }}>
                  <div className="as-menu__label">Actor</div>
                  <div className="as-menu__hint">A human participant</div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  disabled={template.participants.length < 2}
                  onClick={() => { addMessage(false); setOpenMenu(null); }}
                >
                  <div className="as-menu__label">Message</div>
                  <div className="as-menu__hint">Or drag between two lifeline headers</div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  disabled={!template.participants.length}
                  onClick={() => { addMessage(true); setOpenMenu(null); }}
                >
                  <div className="as-menu__label">Self-message</div>
                  <div className="as-menu__hint">A participant calling itself</div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  disabled={!template.participants.length}
                  onClick={() => { addReference(); setOpenMenu(null); }}
                >
                  <div className="as-menu__label">Reference</div>
                  <div className="as-menu__hint">Steps told in another sequence diagram</div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  disabled={!template.participants.length}
                  onClick={() => { addNote(); setOpenMenu(null); }}
                >
                  <div className="as-menu__label">Note</div>
                  <div className="as-menu__hint">Beside the selected message or participant</div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="as-menu__item"
                  disabled={!selectedEdgeIds.length}
                  title={selectedEdgeIds.length ? undefined : "Select one or more messages first"}
                  onClick={() => { addFragment("opt"); setOpenMenu(null); }}
                >
                  <div className="as-menu__label">Fragment around selection</div>
                  <div className="as-menu__hint">loop / alt / opt / par frame</div>
                </button>
              </ToolbarMenu>
            </div>
          ) : null}

          {!readOnly && ui.history ? (
            <div className="as-toolbar__group">
              <button type="button" className="as-btn as-btn--icon" onClick={undoStep} disabled={undoDisabled} title="Undo (⌘Z)" aria-label="Undo">
                <UiIcon name="undo" />
              </button>
              <button type="button" className="as-btn as-btn--icon" onClick={redoStep} disabled={redoDisabled} title="Redo (⇧⌘Z)" aria-label="Redo">
                <UiIcon name="redo" />
              </button>
            </div>
          ) : null}

          {ui.view ? (
          <div className="as-toolbar__group">
            <ToolbarMenu
              label="View"
              title="Numbering and the version tag"
              active={autonumber}
              open={openMenu === "view"}
              onToggle={() => toggleMenu("view")}
              menuClassName="as-menu--left"
            >
              <label className="as-menu__check" title="Number every message, Mermaid autonumber-style">
                <input
                  type="checkbox"
                  checked={autonumber}
                  disabled={readOnly}
                  onChange={() => patchMeta({ autonumber: autonumber ? undefined : true })}
                />
                Autonumber messages
              </label>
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
                  onClick={() => { patchMeta({ versionTag: "v0.1" }); setOpenMenu(null); }}
                >
                  <div className="as-menu__label">Set version tag…</div>
                  <div className="as-menu__hint">A revision notice pinned in a corner</div>
                </button>
              ) : null}
            </ToolbarMenu>
          </div>
          ) : null}

          {ui.checks ? (
          <div className="as-toolbar__group">
            <ToolbarMenu
              label={findings.length ? `Checks (${findings.length})` : "Checks"}
              icon={findings.length ? "warning" : "shield"}
              title="Checks: calls nobody answers, bars that never end, frames that cross"
              open={openMenu === "checks"}
              onToggle={() => toggleMenu("checks")}
              menuClassName="as-menu--left"
            >
              {findings.length === 0 ? (
                <div className="as-menu__caption">All checks pass</div>
              ) : (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    className="as-menu__item"
                    onClick={() => {
                      setChecksPanel({ kind: "checks", severity: "all", query: "" });
                      setPanelOpen(false);
                      setOpenMenu(null);
                    }}
                  >
                    <div className="as-menu__label">Show all {findings.length} in a panel</div>
                    <div className="as-menu__hint">Grouped by rule, filtered, ignored, fixed, downloaded</div>
                  </button>
                  {findings.slice(0, CHECKS_MENU_CAP).map((finding) => (
                    <button
                      key={`${finding.rule}:${finding.about}`}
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
                        {rules[finding.rule]?.label ?? finding.rule}
                      </div>
                      <div className="as-menu__hint">{finding.message}</div>
                    </button>
                  ))}
                  {findings.length > CHECKS_MENU_CAP ? <div className="as-menu__caption">… and {findings.length - CHECKS_MENU_CAP} more in the panel</div> : null}
                </>
              )}
            </ToolbarMenu>
          </div>
          ) : null}

          {toolbarExtras}

          <div className="as-toolbar__group as-toolbar__spacer">
            {/* Offered only once something is dated. */}
            {timeline.stops.length && ui.timeline ? (
              <button
                type="button"
                className={`as-btn${timelineActive ? " as-btn--on" : ""}`}
                onClick={() =>
                  setTimelineCursor(timelineActive ? null : openingCursor(timeline))
                }
                aria-pressed={timelineActive}
                title={`Scrub through the ${timeline.stops.length} dated point${
                  timeline.stops.length === 1 ? "" : "s"
                } in this flow`}
              >
                <UiIcon name="clock" />
                Timeline
              </button>
            ) : null}
            {ui.zoom ? (
            <>
            <span className="as-zoom as-zoom--static">{Math.round(zoom * 100)}%</span>
            <button type="button" className="as-btn" onClick={() => fitAll(300)}>
              Fit
            </button>
            </>
            ) : null}
            {ui.export ? (
            <ToolbarMenu label="Export" open={openMenu === "export"} onToggle={() => toggleMenu("export")}>
              {Object.entries(BUILTIN_SEQUENCE_EXPORTERS).map(([key, exporter]) => (
                <button key={key} type="button" role="menuitem" className="as-menu__item" onClick={() => void runExport(key)}>
                  <div className="as-menu__label">{exporter.label}</div>
                  {exporter.hint ? <div className="as-menu__hint">{exporter.hint}</div> : null}
                </button>
              ))}
            </ToolbarMenu>
            ) : null}
            {!readOnly && ui.import ? (
              <>
                {/* A menu only when there is a choice: with nothing to link,
                    Import is the one action, and opens the picker directly. */}
                {onLinkFile || onNewFileOnDisk || onOpenFile ? (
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
                          ? `A diagram .json is linked, so edits save to it. Mermaid, PlantUML or a Markdown page ${importLanding.toLowerCase()}`
                          : `${importLanding}: a sequence .json, Mermaid, PlantUML or a Markdown page, read in as a copy`}
                      </div>
                    </button>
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
                  </ToolbarMenu>
                ) : (
                  <button
                    type="button"
                    className="as-btn"
                    title={`${importLanding}: a sequence .json, Mermaid, PlantUML or a Markdown page`}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Import
                  </button>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={OPENS}
                  className="as-sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void loadFile(file);
                    event.target.value = "";
                  }}
                />
              </>
            ) : null}
            {onSave && !readOnly && ui.save ? (
              <button type="button" className="as-btn as-btn--primary" onClick={() => void handleSave()} disabled={saving} title="Save (⌘S)">
                {saving ? "Saving…" : "Save"}
              </button>
            ) : null}
          </div>
        </div>
        ) : null}

        {timelineActive ? (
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

        <div
          className={`as-canvas${dropActive ? " as-canvas--dropping" : ""}`}
          onDrop={(event) => {
            event.preventDefault();
            setDropActive(false);
            const file = event.dataTransfer?.files?.[0];
            if (file && !readOnly && ui.import) void loadFile(file);
          }}
          onDragOver={(event) => {
            if (readOnly || !ui.import || !event.dataTransfer?.types.includes("Files")) return;
            event.preventDefault();
            setDropActive(true);
          }}
          onDragLeave={() => setDropActive(false)}
        >
          <ImportNotesBar notes={importNotes} onDismiss={() => setImportNotes([])} />
          {checksPanel && ui.checks ? (
            <ChecksPanel
              state={checksPanel}
              findings={findings}
              ruleInfo={(rule) => rules[rule] ?? { label: rule }}
              nodeLabel={(id) => template.participants.find((p) => p.id === id)?.label ?? id}
              canEdit={!readOnly}
              ignoreTitle={(f) => `Not this one: ${f.rule} is kept for the others`}
              onChange={(patch) => setChecksPanel((now) => now && { ...now, ...patch })}
              onJump={jumpToFinding}
              onIgnore={(f) => {
                applyTemplate(ignoreSequenceFinding(templateRef.current, f));
                showToast(`Ignored: ${rules[f.rule]?.label ?? f.rule}`);
              }}
              onFix={(f) => {
                if (!f.fix) return;
                applyTemplate(applySequenceFix(templateRef.current, f.fix));
                showToast(fixDone(f.fix.label));
              }}
              onDownload={ui.export ? (csv) => download(new Blob([csv], { type: "text/csv" }), "checks.csv") : undefined}
              onClose={() => setChecksPanel(null)}
            />
          ) : null}
          {panelOpen && generate && !readOnly ? (
            <div className="as-panel">
              <div className="as-panel__head">
                <h2 className="as-panel__title">Generate sequence</h2>
                <button
                  type="button"
                  className="as-btn as-btn--icon"
                  onClick={() => setPanelOpen(false)}
                  aria-label="Close panel"
                >
                  <UiIcon name="close" />
                </button>
              </div>

              <AiModelSelect models={aiModels} value={aiModel} onChange={onAiModelChange} disabled={busy} />

              <textarea
                className="as-textarea"
                value={createInput}
                onChange={(event) => setCreateInput(event.target.value)}
                placeholder="Describe the sequence — who participates, how it flows, the steps in order, conditions and retries…"
              />
              <button
                type="button"
                className="as-btn as-btn--primary"
                onClick={() => void runGenerate("create")}
                disabled={busy || !createInput.trim()}
              >
                {busy ? "Working…" : "Generate sequence"}
              </button>

              <div className="as-panel__section">
                <h3 className="as-panel__label">Refine current sequence</h3>
                <input
                  className="as-input"
                  value={refineInput}
                  onChange={(event) => setRefineInput(event.target.value)}
                  placeholder={'"add a retry loop around the DB call" · "make the charge async"'}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void runGenerate("refine");
                  }}
                />
                <button
                  type="button"
                  className="as-btn as-btn--outline"
                  onClick={() => void runGenerate("refine")}
                  disabled={busy || !refineInput.trim()}
                >
                  {busy ? "Working…" : "Apply refinement"}
                </button>
              </div>

              {genError ? <div className="as-error">{genError}</div> : null}
              {genLost.length ? (
                <div role="status">
                  {genLost.map((line) => (
                    <p key={line} className="as-panel__lost">
                      {line}
                    </p>
                  ))}
                </div>
              ) : null}

              <p className="as-panel__foot">
                The model is prompted with the sequence schema; message order is time, and your
                description of the steps drives the ordering, activations, and fragments.
              </p>
            </div>
          ) : null}

          <ReactFlow
            nodes={viewNodes}
            edges={viewEdges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeDrag={onNodeDrag}
            onNodeDragStop={onNodeDragStop}
            onSelectionChange={onSelectionChange}
            onMove={(_, viewport) => setZoom(viewport.zoom)}
            onPaneClick={(event) => {
              setOpenMenu(null);
              if (!(event.shiftKey || event.metaKey || event.ctrlKey)) return;
              missedPick.current = true;
              queueMicrotask(() => (missedPick.current = false));
            }}
            onNodeContextMenu={(event, node) => openContextMenu(event, node.type as SeqRFNode["type"], node.id)}
            onEdgeContextMenu={(event, edge) => openContextMenu(event, "message", edge.id)}
            onPaneContextMenu={(event) => openContextMenu(event as ReactMouseEvent, "pane")}
            nodeTypes={SEQUENCE_NODE_TYPES}
            edgeTypes={SEQUENCE_EDGE_TYPES}
            connectionMode={ConnectionMode.Loose}
            nodesDraggable={!readOnly}
            nodesConnectable={!readOnly}
            elementsSelectable
            // A picked arrow stays at the depth it was drawn at.
            elevateEdgesOnSelect={false}
            // ⇧+click adds to the selection, as in the architecture editor; on
            // the bare canvas ⇧+drag still draws a band.
            multiSelectionKeyCode={["Meta", "Control", "Shift"]}
            onInit={() => fitAll()}
            minZoom={0.1}
            proOptions={{ hideAttribution: false }}
            deleteKeyCode={null}
            // The arrows are the editor's own (they step through messages and
            // move them and their columns). React Flow's slid the focused
            // header or note out of place, saved nothing, and kept the key.
            disableKeyboardA11y
            // …and with them went the pan to a header reached with Tab.
            onFocus={(event) => {
              const el = event.target;
              if (!focusedOnCanvas(el) || !el.matches(":focus-visible")) return;
              // Next frame: the browser has scrolled the canvas to it, and
              // React Flow is about to put that back.
              requestAnimationFrame(() => bringIntoView(el, flow));
            }}
            // A double-click types a new name in place; it does not zoom.
            zoomOnDoubleClick={false}
          >
            <Background variant={BackgroundVariant.Dots} gap={24} size={1.2} color="var(--as-grid-dot)" />
            {ui.canvasControls ? <Controls showInteractive={false} fitViewOptions={CONTROLS_FIT} /> : null}
            {versionTag ? (
              <Panel position={versionTagPosition} className="as-version-panel">
                <VersionTagChip
                  tag={versionTag}
                  position={versionTagPosition}
                  readOnly={readOnly}
                  onCommit={patchMeta}
                />
              </Panel>
            ) : null}
          </ReactFlow>

          {(singleNode || singleEdge || several) && !readOnly && ui.inspector ? (
            <InspectorBar
              collapsed={inspectorCollapsed}
              onToggle={() => setInspectorCollapsed((c) => !c)}
              summary={several ? severalSummary(several) : seqSelectionSummary(singleNode, singleEdge)}
            >
              {several ? <InspectorSection caption="Selected"><span className="as-inspector__caption">{severalSummary(several)}</span></InspectorSection> : null}
              {several?.participants.length ? (
                <ParticipantInspector
                  participants={several.participants}
                  onPatch={(patch) => patchSeveral("participants", new Set(several.participants.map((p) => p.id)), (p) => ({ ...p, ...patch }), typingRunKey("participants", patch))}
                />
              ) : null}
              {several?.messages.length ? (
                <MessageInspector
                  messages={several.messages}
                  participants={template.participants}
                  onPatch={(patch) => patchSeveral("messages", new Set(several.messages.map((m) => m.id)), (m) => patchedMessage(m, patch), typingRunKey("messages", patch))}
                />
              ) : null}
              {singleNode?.type === "participant" ? (
                <ParticipantInspector
                  participants={[(singleNode.data as { participant: SeqParticipant }).participant]}
                  life={lifeChoices(template, singleNode.id)}
                  onPatch={(patch) =>
                    patchNodeData(
                      singleNode.id,
                      {
                        participant: {
                          ...(singleNode.data as { participant: SeqParticipant }).participant,
                          ...patch,
                        },
                      },
                      typingRunKey(singleNode.id, patch),
                    )
                  }
                />
              ) : null}
              {singleNode?.type === "fragment" ? (
                <FragmentInspector
                  node={singleNode}
                  messages={template.messages}
                  onPatch={(patch, run) =>
                    patchNodeData(
                      singleNode.id,
                      {
                        fragment: {
                          ...(singleNode.data as { fragment: SeqFragment }).fragment,
                          ...patch,
                        },
                      },
                      run ? `${singleNode.id}:${run}` : typingRunKey(singleNode.id, patch),
                    )
                  }
                />
              ) : null}
              {singleNode?.type === "seqnote" ? (
                <NoteInspector
                  node={singleNode}
                  participants={template.participants}
                  onPatch={(patch) =>
                    patchNodeData(
                      singleNode.id,
                      { note: { ...(singleNode.data as { note: SeqNote }).note, ...patch } },
                      typingRunKey(singleNode.id, patch),
                    )
                  }
                />
              ) : null}
              {singleNode?.type === "activation" ? (
                <InspectorSection caption="Activation">
                  <span className="as-inspector__caption">
                    on{" "}
                    {(() => {
                      const on = (singleNode.data as { activation: SeqActivation }).activation.participant;
                      return template.participants.find((p) => p.id === on)?.label ?? on;
                    })()}
                  </span>
                </InspectorSection>
              ) : null}
              {singleEdge ? (
                <MessageInspector
                  messages={[(singleEdge.data as { message: SeqMessage }).message]}
                  participants={template.participants}
                  files={files?.filter((file) => file.id !== activeFileId)}
                  onOpen={onNavigateFile}
                  onPatch={(patch) => patchMessage(singleEdge.id, patch)}
                />
              ) : null}
              {inspectorExtras}
              <button type="button" className="as-btn as-btn--danger" onClick={deleteSelection}>
                Delete
              </button>
            </InspectorBar>
          ) : null}

          <div className="as-status">
            {toast ? <div className="as-toast">{toast}</div> : null}
            {/* Every one of these is an editing gesture, so read-only mode
                has nothing to say here. */}
            {!readOnly && ui.hints ? (
              <div className="as-hint">
                drag lifeline to lifeline for a message · down one for a bar · double-click to
                rename · right-click for more
              </div>
            ) : null}
          </div>
        </div>

        {welcomeOpen ? (
          <WelcomeModal
            kind="sequence"
            defaultName={welcomeName}
            showNameField={zeroFiles ? !!onFileCreate : !!(activeFile && onFileRename)}
            systemPrompt={sequencePrompt}
            parse={parseLlmSequence}
            onInsert={handleWelcomeInsert}
            onInsertText={handleWelcomeText}
            parseOther={
              onFileCreate
                ? (text) => parseArchitectureText(text, {}, modeLayoutOptions(studioMode))
                : undefined
            }
            onInsertOther={onFileCreate ? handleWelcomeInsertOther : undefined}
            // The sequence studio holds no architecture registry, so the
            // cross-kind copy is deliberately the base architecture prompt.
            systemPromptOther={DIAGRAM_SYSTEM_PROMPT}
            systemPromptOtherContent={ARCHITECTURE_CONTENT_PROMPT}
            onDismiss={handleWelcomeDismiss}
            onLinkFile={onLinkFile}
            onNewFileOnDisk={onNewFileOnDisk}
            onOpenPath={onOpenPath}
          />
        ) : null}

        {reading.dialog}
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

        {pendingDelete ? (
          <Modal
            title={`Delete ${pendingDelete.participants.map((p) => p.label).join(", ")}?`}
            onClose={() => setPendingDelete(null)}
          >
            <p className="as-modal__body">
              <strong>{pendingDelete.participants.map((p) => p.label).join(", ")}</strong>{" "}
              {pendingDelete.participants.length === 1 ? "is an endpoint of" : "are endpoints of"}{" "}
              <strong>
                {pendingDelete.cascaded.length} message
                {pendingDelete.cascaded.length === 1 ? "" : "s"}
              </strong>
              , which go too — along with anything anchored only to them. One ⌘Z brings it all
              back.
            </p>
            <div className="as-modal__actions">
              <button type="button" className="as-btn as-btn--outline" onClick={() => setPendingDelete(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="as-btn as-btn--danger"
                onClick={() => {
                  performDelete(pendingDelete);
                  setPendingDelete(null);
                }}
              >
                Delete participant
              </button>
            </div>
          </Modal>
        ) : null}

        {shortcutsOpen ? (
          <ShortcutsModal mode="sequence" onClose={() => setShortcutsOpen(false)} />
        ) : null}

        {menu && menuActions && !readOnly ? (
          <SequenceMenu
            menu={menu}
            template={template}
            messageIds={menuMessageIds}
            alsoNodes={selectedNodeIds.length > 0 && selectedEdgeIds.includes(menu.id ?? "")}
            canAddMessage={lifelines().length >= 2}
            canMoveColumn={(() => {
              const at = template.participants.findIndex((p) => p.id === menu.id);
              return { left: at > 0, right: at >= 0 && at < template.participants.length - 1 };
            })()}
            actions={menuActions}
            onClose={() => setMenu(null)}
          />
        ) : null}
      </div>
    </SequenceContext.Provider>
  );
}

/**
 * Flag the canvas for the scrub cursor. A pure map applied on the way INTO
 * React Flow, never written back into state — see the architecture editor's
 * `applyTimelineView`.
 *
 * Each family lives in the same node array under its own id prefix, so the
 * future sets, which are keyed by DOCUMENT id, are consulted through it.
 */
function applySequenceTimelineView(
  nodes: Node[],
  edges: Edge[],
  future: SequenceTimelineView["future"] | null,
  mode: TimelineFutureMode,
): { nodes: Node[]; edges: Edge[] } {
  if (!future) return { nodes, edges };

  const nodeIsFuture = (node: Node) => {
    switch (node.type) {
      case "participant":
        return future.participants.has(node.id);
      case "activation":
        return future.activations.has(node.id.slice(ACT_ID_PREFIX.length));
      case "fragment":
        return future.fragments.has(node.id.slice(FRAG_ID_PREFIX.length));
      case "seqnote":
        return future.notes.has(node.id.slice(NOTE_ID_PREFIX.length));
      default:
        return false;
    }
  };

  /** Until the message that ends it has landed, a participant is there to the end. */
  const lasting = (node: Node): Node => {
    const { participant, floor } = node.data as { participant?: SeqParticipant; floor?: number };
    return node.type === "participant" && participant?.to && future.messages.has(participant.to) ? { ...node, data: { ...node.data, lifeEnd: floor } } : node;
  };

  function mark<T extends { className?: string; hidden?: boolean; selected?: boolean }>(
    item: T,
    isFuture: boolean,
  ): T {
    if (!isFuture) return item;
    if (mode === "hide") return { ...item, hidden: true, selected: false };
    return { ...item, className: `${item.className ? `${item.className} ` : ""}as-future` };
  }

  return {
    nodes: nodes.map((n) => mark(lasting(n), nodeIsFuture(n))),
    edges: edges.map((e) => {
      const isFuture = future.messages.has(e.id);
      // The label renders through a portal, outside the edge's own group, so a
      // wrapper class alone would leave it bright — see SeqRFEdge.data.future.
      const flagged = isFuture ? { ...e, data: { ...e.data, future: true } } : e;
      return mark(flagged, isFuture);
    }),
  };
}

// ─── Inspectors ──────────────────────────────────────────────────────────────

/** A field read across what is picked: its value, and whether they all have it. */
function shared<D, T>(items: readonly D[], pick: (item: D) => T): { value: T; mixed: boolean } {
  const value = pick(items[0]!);
  return { value, mixed: items.some((item) => pick(item) !== value) };
}

/** A picker over several things says Mixed until one answer is picked for all of them. */
const MIXED = "\u0000mixed";
const mixedOption = (mixed: boolean) =>
  mixed ? (
    <option value={MIXED} disabled>
      Mixed
    </option>
  ) : null;

/**
 * A field whose text the document keeps trimmed. Each keystroke is an edit, so
 * the space before a next word came back gone: while what is typed is that same
 * text, it is shown as typed.
 */
function TypedInput({ value, onChange, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & { value: string; onChange: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  return (
    <input
      {...rest}
      value={draft.trim() === value ? draft : value}
      onChange={(event) => {
        setDraft(event.target.value);
        onChange(event.target.value);
      }}
      onBlur={() => setDraft(value)}
    />
  );
}

/** One participant's settings, or what several share. */
function ParticipantInspector({
  participants,
  life,
  onPatch,
}: {
  participants: readonly SeqParticipant[];
  /** The messages that could make or end the one: nothing to choose for several. */
  life?: { makes: SeqMessage[]; ends: SeqMessage[] };
  onPatch: (patch: Partial<SeqParticipant>) => void;
}) {
  const p = participants[0]!;
  const single = participants.length === 1;
  const kind = shared(participants, (x) => x.kind);
  const status = shared(participants, (x) => x.status ?? "active");
  const team = shared(participants, (x) => x.team ?? "");
  const date = shared(participants, (x) => x.date);
  return (
    <>
      <InspectorSection caption={single ? "Participant" : "Participants"}>
        {single ? (
          <input className="as-input as-inspector__name" value={p.label} onChange={(e) => onPatch({ label: e.target.value })} aria-label="Participant label" />
        ) : null}
        <select
          className="as-select"
          value={kind.mixed ? MIXED : kind.value}
          onChange={(e) => onPatch({ kind: e.target.value as SeqParticipant["kind"] })}
          aria-label="Participant kind"
        >
          {mixedOption(kind.mixed)}
          {PARTICIPANT_KINDS.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
        <select
          className="as-select"
          value={status.mixed ? MIXED : status.value}
          onChange={(e) => {
            const v = e.target.value as NodeStatus;
            onPatch({ status: v === "active" ? undefined : v });
          }}
          aria-label="Lifecycle status"
        >
          {mixedOption(status.mixed)}
          {NODE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </InspectorSection>
      {single ? (
        <InspectorSection caption="Info">
          <TypedInput
            className="as-input as-inspector__desc"
            value={p.description ?? ""}
            placeholder="Description…"
            onChange={(description) => onPatch({ description: description || undefined })}
            aria-label="Participant description"
          />
        </InspectorSection>
      ) : null}
      <InspectorSection caption="Team">
        <TypedInput
          className="as-input as-inspector__team"
          value={team.mixed ? "" : team.value}
          placeholder={team.mixed ? "Mixed" : "Owning team…"}
          onChange={(next) => onPatch({ team: next || undefined })}
          aria-label="Owning team"
        />
      </InspectorSection>
      {life && (life.makes.length || life.ends.length) ? (
        <InspectorSection caption="There">
          <select
            className="as-select as-inspector__life"
            value={p.from ?? ""}
            onChange={(e) => onPatch({ from: e.target.value || undefined })}
            aria-label="Made by"
            title="The message that makes it. Its box stands level with that message."
          >
            <option value="">from the start</option>
            {life.makes.map((m) => (
              <option key={m.id} value={m.id}>
                from: {m.label || m.id}
              </option>
            ))}
          </select>
          <select
            className="as-select as-inspector__life"
            value={p.to ?? ""}
            onChange={(e) => onPatch({ to: e.target.value || undefined })}
            aria-label="Ended by"
            title="The message that ends it. Its lifeline stops there, at a cross."
          >
            <option value="">to the end</option>
            {life.ends.map((m) => (
              <option key={m.id} value={m.id}>
                to: {m.label || m.id}
              </option>
            ))}
          </select>
        </InspectorSection>
      ) : null}
      <SeqDateSection
        date={date.mixed ? undefined : date.value}
        clearable={participants.some((x) => !!x.date)}
        what="Participant"
        label={date.mixed ? "Mixed — pick one date for all" : "When this participant joins the flow. Undated means always present."}
        onChange={(next) => onPatch({ date: next })}
      />
    </>
  );
}

/**
 * The date control, shared by the participant and message inspectors.
 *
 * A native `<input type="date">` because its value format IS the stored format
 * — mirrors the architecture editor's control exactly, so the two editors
 * behave identically for a field they share.
 */
function SeqDateSection({
  date,
  clearable = !!date,
  what,
  label,
  onChange,
}: {
  date?: string;
  /** Any of what is picked has a date: several that disagree show none. */
  clearable?: boolean;
  /** What carries the date — "Participant", "Message". Names the control. */
  what: string;
  label: string;
  onChange: (date: string | undefined) => void;
}) {
  return (
    <InspectorSection caption="Date">
      <input
        className="as-input as-inspector__date"
        type="date"
        value={date ?? ""}
        onChange={(e) => onChange(e.target.value || undefined)}
        // Not just "Date": the section's own caption is already that.
        aria-label={`${what} date`}
        title={label}
      />
      {clearable ? (
        <button
          type="button"
          className="as-btn as-btn--icon"
          onClick={() => onChange(undefined)}
          aria-label="Clear date"
          title="Clear the date — the element goes back to being always present"
        >
          <UiIcon name="close" size={13} />
        </button>
      ) : null}
    </InspectorSection>
  );
}

/**
 * The select value that means "no participant" — a lost or found message,
 * whose other end floats in the environment. `validateSequence` reads an
 * empty endpoint as exactly that null.
 */
const ENVIRONMENT = "";

/** One message's settings, or what several share. */
function MessageInspector({
  messages,
  participants,
  files,
  onOpen,
  onPatch,
}: {
  messages: readonly SeqMessage[];
  participants: SeqParticipant[];
  /** The workspace's other diagrams, to offer a reference. */
  files?: readonly StudioFile[];
  onOpen?: (ref: string) => void;
  onPatch: (patch: Partial<SeqMessage>) => void;
}) {
  const m = messages[0]!;
  const single = messages.length === 1;
  const names = useId();
  const style = shared(messages, (x) => x.style);
  const tech = shared(messages, (x) => x.tech ?? "");
  const date = shared(messages, (x) => x.date);
  const isRef = m.style === "ref";
  const endpoint = (value: string | null, other: string | null, label: string, apply: (end: string | null) => void) => (
    <select
      className="as-select"
      value={value ?? ENVIRONMENT}
      onChange={(e) => apply(e.target.value === ENVIRONMENT ? null : e.target.value)}
      aria-label={label}
    >
      {participants.map((p) => (
        <option key={p.id} value={p.id}>
          {p.label}
        </option>
      ))}
      {/* Both ends in the environment is not a message — validation drops it
          — so the option is offered only while the other end is a real
          participant. A reference is over lifelines, and has no outside. */}
      {isRef ? null : (
        <option value={ENVIRONMENT} disabled={other === null}>
          (environment)
        </option>
      )}
    </select>
  );
  return (
    <>
      {single ? (
        <InspectorSection caption={isRef ? "Reference" : "Message"}>
          <input
            className="as-input as-inspector__name"
            value={m.label}
            onChange={(e) => onPatch({ label: e.target.value })}
            aria-label={isRef ? "Name of the other sequence" : "Message label"}
          />
          {isRef ? (
            <>
              <TypedInput
                className="as-input as-inspector__url"
                value={m.url ?? ""}
                placeholder="file:Name or https://…"
                list={files?.length ? names : undefined}
                onChange={(url) => onPatch({ url: url || undefined })}
                aria-label="Where the other sequence is"
                title="file:Name opens that diagram of your workspace"
              />
              {files?.length ? (
                <datalist id={names}>
                  {files.map((file) => (
                    <option key={file.id} value={`${FILE_LINK_PREFIX}${file.name}`} />
                  ))}
                </datalist>
              ) : null}
              {m.url?.startsWith(FILE_LINK_PREFIX) && onOpen ? (
                <button type="button" className="as-btn as-btn--icon" onClick={() => onOpen(m.url!.slice(FILE_LINK_PREFIX.length))} title={`Open ${m.url.slice(FILE_LINK_PREFIX.length)}`} aria-label="Open the other sequence">
                  <UiIcon name="externalLink" />
                </button>
              ) : null}
            </>
          ) : null}
        </InspectorSection>
      ) : null}
      {single ? (
        <InspectorSection caption={isRef ? "Over" : "Ends"}>
          {endpoint(m.from, m.to, isRef ? "Reference from" : "Message from", (from) => onPatch({ from }))}
          <span className="as-inspector__caption">{isRef ? "to" : "→"}</span>
          {endpoint(m.to, m.from, isRef ? "Reference to" : "Message to", (to) => onPatch({ to }))}
          {isRef ? null : (
            <button
              type="button"
              className="as-btn as-btn--icon"
              disabled={m.from === m.to}
              onClick={() => onPatch({ from: m.to, to: m.from })}
              title="Swap direction"
              aria-label="Swap message direction"
            >
              <UiIcon name="swap" />
            </button>
          )}
        </InspectorSection>
      ) : null}
      <InspectorSection caption={single ? "Style" : "Messages"}>
        <select
          className="as-select"
          value={style.mixed ? MIXED : style.value}
          onChange={(e) => onPatch({ style: e.target.value as SeqMessage["style"] })}
          aria-label="Message style"
        >
          {mixedOption(style.mixed)}
          {MESSAGE_STYLES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        {messages.every((x) => x.style !== "ref") ? (
          <TypedInput
            className="as-input as-inspector__tech"
            value={tech.mixed ? "" : tech.value}
            placeholder={tech.mixed ? "Mixed" : "Tech: JSON/HTTPS"}
            onChange={(next) => onPatch({ tech: next || undefined })}
            aria-label="Message technology"
          />
        ) : null}
      </InspectorSection>
      <SeqDateSection
        date={date.mixed ? undefined : date.value}
        clearable={messages.some((x) => !!x.date)}
        what="Message"
        label={date.mixed ? "Mixed — pick one date for all" : "When this step enters the flow. It is never shown before either participant."}
        onChange={(next) => onPatch({ date: next })}
      />
    </>
  );
}

function FragmentInspector({
  node,
  messages,
  onPatch,
}: {
  node: Node;
  messages: SeqMessage[];
  /** `run` names a typing run the patch's own fields can't: one branch's guard, inside `elses`. */
  onPatch: (patch: Partial<SeqFragment>, run?: string) => void;
}) {
  const f = (node.data as { fragment: SeqFragment }).fragment;
  const branches = f.elses ?? [];
  const canBranch = BRANCHING_FRAGMENTS.includes(f.kind);
  const index = new Map(messages.map((m, i) => [m.id, i]));
  const fromIdx = index.get(f.from) ?? 0;
  const toIdx = index.get(f.to) ?? fromIdx;
  // First message strictly inside the span not already used by a branch.
  const usedAts = new Set(branches.map((e) => e.at));
  const nextBranchAt = messages
    .slice(fromIdx + 1, toIdx + 1)
    .find((m) => !usedAts.has(m.id))?.id;

  return (
    <>
      <InspectorSection caption="Fragment">
        <select
          className="as-select"
          value={f.kind}
          onChange={(e) => {
            const kind = e.target.value as SeqFragment["kind"];
            // A loop with an `else` in it is not exportable, so the branches
            // leave with the kind that could hold them.
            onPatch(
              BRANCHING_FRAGMENTS.includes(kind) ? { kind } : { kind, elses: undefined },
            );
          }}
          aria-label="Fragment kind"
        >
          {FRAGMENT_KINDS.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
        <input
          className="as-input as-inspector__name"
          value={f.label}
          placeholder="Guard, e.g. valid?"
          onChange={(e) => onPatch({ label: e.target.value })}
          aria-label="Fragment guard"
        />
      </InspectorSection>
      {canBranch ? (
        <InspectorSection caption="Branches">
          {branches.map((branch, i) => (
            <span
              key={branch.at}
              className="as-inspector__branch"
              // Inline, because the stylesheet has no rule for this row yet
              // and a branch guard that wrapped under its own − button would
              // be worse than no styling at all.
              style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
            >
              {/* Every branch was born "else" and could never be renamed —
                  for an `alt` the guard IS the point of the branch. */}
              <input
                className="as-input as-inspector__name"
                value={branch.label}
                placeholder={f.kind === "par" ? "and…" : "else…"}
                onChange={(e) =>
                  onPatch(
                    {
                      elses: branches.map((b, j) =>
                        j === i ? { ...b, label: e.target.value } : b,
                      ),
                    },
                    `else:${branch.at}`,
                  )
                }
                aria-label={`Branch ${i + 1} guard`}
              />
              {/* Each branch removable where it is — "− branch" only ever
                  took the last one, so the middle branch of three was stuck. */}
              <button
                type="button"
                className="as-btn as-btn--icon"
                onClick={() => {
                  const elses = branches.filter((_, j) => j !== i);
                  onPatch({ elses: elses.length ? elses : undefined });
                }}
                aria-label={`Remove branch ${i + 1}`}
                title="Remove this branch"
              >
                <UiIcon name="minus" size={13} />
              </button>
            </span>
          ))}
          <button
            type="button"
            className="as-btn"
            disabled={!nextBranchAt}
            title={
              nextBranchAt
                ? `Add ${f.kind === "par" ? "an and" : "an else"} branch`
                : "No free message row inside the span"
            }
            onClick={() =>
              onPatch({
                elses: [
                  ...branches,
                  { label: f.kind === "par" ? "and" : "else", at: nextBranchAt! },
                ],
              })
            }
          >
            + branch
          </button>
        </InspectorSection>
      ) : null}
    </>
  );
}

function NoteInspector({
  node,
  participants,
  onPatch,
}: {
  node: Node;
  participants: SeqParticipant[];
  onPatch: (patch: Partial<SeqNote>) => void;
}) {
  const n = (node.data as { note: SeqNote }).note;
  return (
    <>
      <InspectorSection caption="Note">
        {/* Several lines: a note is the one text on the canvas that runs on. */}
        <textarea
          className="as-input as-inspector__desc as-inspector__desc--multi"
          value={n.text}
          rows={2}
          onChange={(e) => onPatch({ text: e.target.value })}
          aria-label="Note text"
        />
      </InspectorSection>
      <InspectorSection caption="Where">
        <select
          className="as-select"
          value={n.across ? "over" : n.side}
          onChange={(e) => {
            const side = e.target.value as SeqNote["side"];
            // A note stretched over several columns (`across`) is drawn, and
            // read by the text exports, as "over" whatever its side says;
            // choosing a side means this column alone.
            onPatch(side === "over" ? { side } : { side, across: undefined });
          }}
          aria-label="Note side"
        >
          {NOTE_SIDES.map((s) => (
            <option key={s} value={s}>
              {s === "over" ? "over" : `${s} of`}
            </option>
          ))}
        </select>
        <select
          className="as-select"
          value={n.participant}
          onChange={(e) => onPatch({ participant: e.target.value, ...(e.target.value === n.across ? { across: undefined } : {}) })}
          aria-label="Note participant"
        >
          {participants.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        {(n.side === "over" || n.across) && participants.length > 1 ? (
          <select
            className="as-select"
            value={n.across ?? ""}
            onChange={(e) => onPatch(e.target.value ? { side: "over", across: e.target.value } : { across: undefined })}
            aria-label="Stretch the note to"
          >
            <option value="">alone</option>
            {participants
              .filter((p) => p.id !== n.participant)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  to {p.label}
                </option>
              ))}
          </select>
        ) : null}
      </InspectorSection>
    </>
  );
}

export default SequenceStudio;
