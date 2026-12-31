/**
 * The webview: one file's diagram in the studio the web app shows — the same
 * components, registry, validation and default view (example/src/documents.js)
 * — with VS Code holding the text. Edits go to the extension as whole
 * documents; the text comes back whenever it changes anywhere else. What the
 * web app keeps around the studio — its header's Copy schema, Edit JSON,
 * Derive sequence, examples and Settings › View — is in the extension's own
 * toolbar menu (host-tools.tsx); its AI and new files go through VS Code.
 */
import { USE_EXAMPLES } from "./examples";
import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArchitectureStudio,
  DARK_THEME,
  EMPTY_TEMPLATE,
  EXAMPLE_TEMPLATE,
  EXAMPLE_ZONED_TEMPLATE,
  LIGHT_THEME,
  SchemaCopyModal,
  SequenceStudio,
  WelcomeModal,
  buildSequencePrompt,
  parseLlmSequence,
  parseLlmTemplate,
  readsAsPlan,
  sequenceFromTemplate,
  templatePromptContext,
  themeToStyle,
  type DiagramGenerator,
  type DiagramTemplate,
  type HostHistory,
  type SequenceTemplate,
  type StudioFileInit,
  type Theme,
} from "@mosphere/better-diagrams";
import "@mosphere/better-diagrams/styles.css";
import { completeTheme, kindOf, lossOf, registry, studioTheme, validateDoc, type DocumentKind, type ViewMode } from "@app/documents.js";
import { VIEW_DEFAULTS, type AiChoice, type HostMessage, type TextRead, type ViewSettings, type WebviewMessage } from "../protocol";
import { HostTools } from "./host-tools";
import { isTextField, leaveHistoryToVsCode, removeVsCodeDefaultStyles, sendDownloadsToHost, sendLinksToHost, watchForInput } from "./shims";
import { vsCodeTheme } from "./vscode-theme";
import "./webview.css";

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };

const vscode = acquireVsCodeApi();
const send = (message: WebviewMessage) => vscode.postMessage(message);

/**
 * Typing goes to VS Code as one edit per pause, not one per key: every edit
 * is a step of its undo, and a label typed letter by letter took a ⌘Z per
 * letter to take back. While a text field has focus, the newest document
 * waits here, and goes once typing rests, focus leaves the field, the
 * selection changes, or before anything sent after it: another edit, an
 * undo, the editor going away.
 */
const TYPING_REST_MS = 400;
/** The fields a name on the canvas turns into while it is typed: they hold their own draft until they are left. */
const NAME_FIELDS = ".as-inline-name, .as-seq-inline, .as-hier__nextname";
let held: { doc: unknown } | null = null;
let resting: ReturnType<typeof setTimeout> | undefined;

/** Send the edit typing left waiting, if there is one. */
function sendHeld(): void {
  clearTimeout(resting);
  resting = undefined;
  if (!held) return;
  const { doc } = held;
  held = null;
  send({ type: "edit", doc });
}

/** A person's edit: held while they type in a field (unless `now`), else sent, after one that was. */
function sendEdit(doc: unknown, { now = false } = {}): void {
  if (!now && isTextField(document.activeElement)) {
    held = { doc };
    clearTimeout(resting);
    resting = setTimeout(sendHeld, TYPING_REST_MS);
    return;
  }
  sendHeld();
  send({ type: "edit", doc });
}

/**
 * The text changed in VS Code under an edit still waiting: it was typed into
 * a document that's no longer there, and sent it would write over the
 * change. The text wins, as it does for an edit already sent (sync.ts).
 */
function dropHeld(): void {
  clearTimeout(resting);
  resting = undefined;
  held = null;
}

/**
 * A shortcut for VS Code takes the typing with it, before VS Code acts on the
 * key: ⌘S straight after typing saved the file without its last letters,
 * which were still waiting here. On the document, in the capture phase, so it
 * runs before VS Code's own listener on the window. ⌘Z, ⌘Y and ⌘A are left to
 * the field (shims.ts), and a modifier pressed on its own is not a shortcut.
 */
document.addEventListener(
  "keydown",
  (event) => {
    if (!held || !(event.metaKey || event.ctrlKey)) return;
    const key = event.key.toLowerCase();
    if (["meta", "control", "shift", "alt", "z", "y", "a"].includes(key)) return;
    sendHeld();
  },
  true,
);
/**
 * ⌘S in a name being typed on the canvas keeps the name and then saves. The
 * name becomes an edit only once its field is left, a moment too late for the
 * save VS Code would start on the key itself, so the key is answered here and
 * the save is asked for behind the edit.
 */
document.addEventListener(
  "keydown",
  (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "s") return;
    const field = document.activeElement;
    if (!(field instanceof HTMLElement) || !field.matches(NAME_FIELDS)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    field.blur();
    // The studio hands the edit over once it has drawn it.
    requestAnimationFrame(() =>
      setTimeout(() => {
        sendHeld();
        send({ type: "save" });
      }),
    );
  },
  true,
);
document.addEventListener("focusout", sendHeld, true);
window.addEventListener("blur", sendHeld);
window.addEventListener("pagehide", sendHeld);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") sendHeld();
});

/** Undo or Redo through the extension, which steps VS Code's history once the edits sent before it are in. */
const step = (which: "undo" | "redo") => {
  sendHeld();
  send({ type: which });
};

/**
 * The toolbar's Undo and Redo, as ⌘Z and ⇧⌘Z already are: VS Code's history
 * of the text, so there is the one, and the change comes back as text. VS
 * Code can't say whether there's anything to step, so the buttons stay on.
 */
const VS_CODE_HISTORY: HostHistory = {
  undo: () => step("undo"),
  redo: () => step("redo"),
};

removeVsCodeDefaultStyles();
// ⌘Z with typing still waiting (a rename just committed) goes the toolbar's
// way, so the typing is in the text before the step: VS Code's own ⌘Z would
// step back what came before it.
leaveHistoryToVsCode((which) => {
  if (!held) return false;
  step(which);
  return true;
});
sendDownloadsToHost((filename, data) => send({ type: "export", filename, data }));
sendLinksToHost((url) => send({ type: "open", url }));
const touched = watchForInput();

/** Requests the extension answers later, by id: the AI panel's, and Open file…'s. */
let nextRequest = 1;
const generating = new Map<number, { resolve: (text: string) => void; reject: (error: Error) => void }>();
const opening = new Map<number, (file: File | null) => void>();

/**
 * The AI panel's generator: each request goes to the extension, which asks
 * one of VS Code's language models (the CSP keeps the webview off the
 * network). Stopping it in the panel stops the model.
 */
const generate: DiagramGenerator = (request, signal) =>
  new Promise<string>((resolve, reject) => {
    const id = nextRequest++;
    const stop = () => {
      generating.delete(id);
      send({ type: "cancel", id });
      reject(new DOMException("The request was stopped.", "AbortError"));
    };
    if (signal.aborted) return stop();
    signal.addEventListener("abort", stop, { once: true });
    const done = () => signal.removeEventListener("abort", stop);
    generating.set(id, {
      resolve: (text) => (done(), resolve(text)),
      reject: (error) => (done(), reject(error)),
    });
    send({ type: "generate", id, request });
  });

/** Import › Open file…: VS Code's dialog, which opens a diagram in its own tab and hands anything else back. */
const openFile = () =>
  new Promise<File | null>((resolve) => {
    const id = nextRequest++;
    opening.set(id, resolve);
    send({ type: "openFile", id });
  });

/** Bytes from the extension, whichever shape the transport delivered them in, as a copy a File can hold. */
function bytesOf(data: unknown): Uint8Array<ArrayBuffer> {
  if (data instanceof Uint8Array || data instanceof ArrayBuffer) return new Uint8Array(data);
  return Uint8Array.from(Object.values(data as Record<string, number>));
}

type Shown = { kind: "architecture"; doc: DiagramTemplate } | { kind: "sequence"; doc: SequenceTemplate };

/**
 * A text from the extension, read the way the web app reads a file from
 * disk; the extension hears what editing it would drop.
 */
function read(text: string, state: TextRead): { shown: Shown } | { problem: string } {
  if (state.state === "invalid") {
    send({ type: "loss", lines: [] });
    return { problem: state.reason };
  }
  if (state.state === "empty") {
    send({ type: "loss", lines: [] });
    return { shown: { kind: "architecture", doc: EMPTY_TEMPLATE } };
  }
  try {
    const raw: unknown = JSON.parse(text);
    const kind: DocumentKind = kindOf(raw);
    const doc = validateDoc(kind, raw);
    send({ type: "loss", lines: lossOf(kind, raw) });
    return { shown: { kind, doc } as Shown };
  } catch (error) {
    send({ type: "loss", lines: [] });
    return { problem: `It couldn't be read as a diagram (${(error as Error).message}).` };
  }
}

/** What VS Code's colour theme makes of the editor: light or dark, and its colours. */
interface WindowLook {
  mode: ViewMode;
  colours: Theme | null;
}

/** Light or dark, from the class VS Code puts on the body for its colour theme. */
function vsCodeMode(): ViewMode {
  const classes = document.body.classList;
  if (classes.contains("vscode-light") || classes.contains("vscode-high-contrast-light")) return "light";
  if (classes.contains("vscode-dark") || classes.contains("vscode-high-contrast")) return "dark";
  return "light";
}

function vsCodeLook(): WindowLook {
  const style = getComputedStyle(document.documentElement);
  return { mode: vsCodeMode(), colours: vsCodeTheme((name) => style.getPropertyValue(`--vscode-${name}`)) };
}

/** Kept up with: a change of theme rewrites the body's class and the root's variables. */
function useVsCodeLook(): WindowLook {
  const [look, setLook] = useState(vsCodeLook);
  useEffect(() => {
    const observer = new MutationObserver(() => {
      const now = vsCodeLook();
      setLook((was) => (JSON.stringify(was) === JSON.stringify(now) ? was : now));
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    return () => observer.disconnect();
  }, []);
  return look;
}

/** How long the accent's colour well rests before the setting is written: it fires while dragging. */
const ACCENT_PAUSE_MS = 250;

function Editor() {
  const [shown, setShown] = useState<Shown | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [fileReadOnly, setFileReadOnly] = useState(false);
  const [ownReadOnly, setOwnReadOnly] = useState(false);
  const [filename, setFilename] = useState("diagram");
  /** Who is editing, as the extension found them: what an approval records. */
  const [user, setUser] = useState<string | undefined>(undefined);
  const [view, setView] = useState<ViewSettings>(VIEW_DEFAULTS);
  const [aiLabel, setAiLabel] = useState<string | null>(null);
  const [aiModels, setAiModels] = useState<AiChoice[]>([]);
  const [aiModel, setAiModel] = useState<string | undefined>(undefined);
  const [schemaOpen, setSchemaOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const vsCode = useVsCodeLook();
  const mode = view.theme === "auto" ? vsCode.mode : view.theme;
  const colours = view.theme === "auto" ? vsCode.colours : null;
  const accentTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const show = (text: string, state: TextRead) => {
      const next = read(text, state);
      if ("problem" in next) {
        // The last good picture stays up, read-only, under the reason.
        setProblem(next.problem);
        return;
      }
      setProblem(null);
      setShown(next.shown);
    };
    const onMessage = (event: MessageEvent<HostMessage>) => {
      const message = event.data;
      switch (message.type) {
        case "init":
          dropHeld();
          setFileReadOnly(message.readOnly);
          setFilename(message.filename);
          setUser(message.user);
          setView(message.view);
          show(message.text, message.read);
          return;
        case "text":
          dropHeld();
          show(message.text, message.read);
          return;
        case "view":
          // An accent still being dragged here is newer than the setting coming back.
          setView((current) => (accentTimer.current ? { ...message.view, accent: current.accent } : message.view));
          return;
        case "ai":
          setAiLabel(message.label);
          setAiModels(message.models ?? []);
          setAiModel(message.model);
          return;
        case "generated": {
          const waiting = generating.get(message.id);
          generating.delete(message.id);
          if (message.text !== undefined) waiting?.resolve(message.text);
          else waiting?.reject(new Error(message.error ?? "The model didn't answer."));
          return;
        }
        case "opened": {
          const resolve = opening.get(message.id);
          opening.delete(message.id);
          resolve?.(message.file ? new File([bytesOf(message.file.data)], message.file.name) : null);
          return;
        }
      }
    };
    window.addEventListener("message", onMessage);
    send({ type: "ready" });
    return () => {
      window.removeEventListener("message", onMessage);
      sendHeld();
    };
  }, []);

  const onChange = useCallback((doc: DiagramTemplate | SequenceTemplate) => {
    if (!touched()) return;
    // Shown at once, held or not: the studio's fields read the document back.
    setShown((current) => (current ? ({ ...current, doc } as Shown) : current));
    sendEdit(doc);
  }, []);
  /** A whole new document from the menu — an example, an edited JSON — as one edit. */
  const replace = useCallback((next: Shown) => {
    setShown(next);
    sendEdit(next.doc, { now: true });
  }, []);
  const onNavigateFile = useCallback((ref: string) => send({ type: "navigate", ref }), []);
  /**
   * A new file, as the web app opens one: with a document (an import, the
   * welcome modal's other kind) it's written beside this one where the
   * person picks; without one it's VS Code's New Diagram File.
   */
  const onFileCreate = useCallback((init?: StudioFileInit) => {
    if (init?.doc) send({ type: "create", doc: init.doc, name: init.name });
    else send({ type: "newFile" });
  }, []);
  const onNewFileOnDisk = useCallback(() => send({ type: "newFile" }), []);
  /** The selection, for the extension to light in the JSON beside the canvas, as the web app's panel does. */
  const onSelectionChange = useCallback((selection: object) => {
    // What was typed into the last thing selected is its own step.
    sendHeld();
    send({ type: "selection", selection: selection as Record<string, string[]> });
  }, []);

  /** Shown at once; written to VS Code's settings, which every other diagram editor then follows. */
  const changeView = useCallback((change: Partial<ViewSettings>) => {
    setView((current) => ({ ...current, ...change }));
    clearTimeout(accentTimer.current);
    accentTimer.current = undefined;
    if (Object.keys(change).length === 1 && "accent" in change) {
      accentTimer.current = setTimeout(() => {
        accentTimer.current = undefined;
        send({ type: "setView", view: change });
      }, ACCENT_PAUSE_MS);
      return;
    }
    send({ type: "setView", view: change });
  }, []);

  /** Shown at once; written to VS Code's settings, which every other diagram editor then follows. */
  const onAiModelChange = useCallback((id: string) => {
    setAiModel(id);
    send({ type: "setAiModel", id });
  }, []);
  const shownAiLabel = aiModels.find((model) => model.id === aiModel)?.label ?? aiLabel;

  const accent = view.accent || undefined;
  // Memoised, as App.jsx does: the studio derives its export palette and more from it.
  const own = useMemo(() => (accent ? { ...colours, accent, accentInk: completeTheme(mode, undefined).accentInk } : colours), [mode, accent, colours]);
  const theme = useMemo(() => ({ ...studioTheme(mode, accent), ...own }), [mode, accent, own]);
  // A picture goes to other people: plain light or dark, whatever this window wears.
  const exportTheme = useMemo(() => completeTheme(mode, accent), [mode, accent]);
  // A complete token set for what sits outside the studio — our two lines, the
  // modals. Not on an ancestor of the studio: there it would reach into its tokens.
  const chrome = useMemo(() => themeToStyle({ ...completeTheme(mode, accent), ...own }), [mode, accent, own]);
  const canEdit = !fileReadOnly && problem === null;
  const readOnly = !canEdit || ownReadOnly;
  const title = (shown?.doc.meta?.title as string | undefined)?.trim() || filename;
  const architecture = shown?.kind === "architecture" ? shown.doc : null;
  const isPlan = useMemo(() => !!architecture && readsAsPlan(architecture), [architecture]);
  // Read from the document when a modal opens, so the copy describes what's on the canvas.
  const promptCtx = useMemo(
    () => ((schemaOpen || editOpen) && architecture ? templatePromptContext(architecture, registry) : null),
    [schemaOpen, editOpen, architecture],
  );

  const copySchema = useCallback(() => {
    if (shown?.kind !== "sequence") {
      setSchemaOpen(true);
      return;
    }
    send({
      type: "copy",
      text: buildSequencePrompt(),
      note: "Copied the sequence schema. Paste it into your AI agent to have it write this kind of diagram.",
    });
  }, [shown?.kind]);
  const deriveSequence = useCallback(() => {
    if (!architecture) return;
    send({ type: "create", doc: sequenceFromTemplate(architecture), name: `${title} — sequence` });
  }, [architecture, title]);

  const tools = shown ? (
    <HostTools
      kind={shown.kind}
      view={view}
      vsCodeMode={vsCode.mode}
      themeAccent={colours?.accent ?? (mode === "light" ? LIGHT_THEME.accent : DARK_THEME.accent) ?? "#3b82f6"}
      onView={changeView}
      readOnly={ownReadOnly}
      onReadOnly={setOwnReadOnly}
      canEdit={canEdit}
      aiLabel={shownAiLabel}
      onCopySchema={copySchema}
      onEditJson={() => setEditOpen(true)}
      onDeriveSequence={deriveSequence}
      onExample={(which) =>
        replace({
          kind: "architecture",
          doc:
            which === "zoned"
              ? EXAMPLE_ZONED_TEMPLATE
              : which === "plain"
                ? EXAMPLE_TEMPLATE
                : (USE_EXAMPLES.find((example) => example.key === which)?.doc ?? EXAMPLE_TEMPLATE),
        })
      }
    />
  ) : null;
  const ai = shownAiLabel && view.ai ? { generate, aiLabel: shownAiLabel, aiModels, aiModel, onAiModelChange } : {};
  const shared = {
    currentUser: user,
    readOnly,
    theme,
    exportTheme,
    mode: view.presentation,
    gradients: view.gradients,
    filename,
    hostHistory: VS_CODE_HISTORY,
    onFileCreate,
    onNavigateFile,
    onSelectionChange,
    toolbarExtras: tools,
    ...ai,
  };

  return (
    <div className="bd-vscode" data-theme={mode}>
      {problem ? (
        <div className="bd-vscode__problem" role="status" style={chrome}>
          <strong>This file isn't a diagram right now.</strong> {problem}{" "}
          <span>{shown ? "The picture is from before, and can't be edited until the JSON is fixed." : ""}</span>
        </div>
      ) : null}
      {!shown ? (
        problem ? (
          <div className="bd-vscode__nothing" style={chrome}>
            Fix the JSON (Better Diagrams: Show JSON) and the diagram appears here.
          </div>
        ) : null
      ) : (
        <div className="bd-vscode__editor">
          {shown.kind === "sequence" ? (
            <SequenceStudio key="sequence" value={shown.doc} onChange={onChange} {...shared} />
          ) : (
            <ArchitectureStudio
              key="architecture"
              value={shown.doc}
              onChange={onChange}
              registry={registry}
              minimap={view.minimap}
              edgesOnHover={view.linesOnHover ? (view.keepGroupLines ? "structure" : true) : false}
              onOpenFile={openFile}
              onNewFileOnDisk={onNewFileOnDisk}
              {...shared}
            />
          )}
        </div>
      )}

      {schemaOpen && promptCtx ? (
        // Library modals read --as-* tokens, which live on the studio roots: this carries a set.
        <div style={{ display: "contents", ...chrome }}>
          <SchemaCopyModal
            subtitle={`For “${title}”. Architecture teaches only the clouds you tick — none, for a provider-neutral schema. Task flow teaches a plan of tasks.`}
            clouds={promptCtx.cloudOptions}
            resources={promptCtx.cloudResources}
            initialClouds={promptCtx.referencedClouds}
            usedResources={promptCtx.usedResources}
            methods={promptCtx.methodOptions}
            initialMethods={promptCtx.referencedMethods}
            buildPrompt={(scope, { geometry }) => promptCtx.promptForClouds(scope.clouds, { components: scope.components, methods: scope.methods, geometry })}
            buildTaskPrompt={({ geometry }) => promptCtx.promptForClouds([], { geometry, focus: "tasks" })}
            initialFocus={isPlan ? "tasks" : "architecture"}
            copy={(text) => {
              send({ type: "copy", text, note: "Copied the schema. Paste it into your AI agent to have it write this diagram." });
              return true;
            }}
            onClose={() => setSchemaOpen(false)}
          />
        </div>
      ) : null}

      {editOpen && shown ? (
        <div style={{ display: "contents", ...chrome }}>
          <WelcomeModal
            kind={shown.kind}
            // It edits THIS file: a paste must not retype it, so the picker is pinned.
            lockKind
            defaultName={title}
            showNameField={false}
            systemPrompt={promptCtx ? promptCtx.systemPrompt : buildSequencePrompt()}
            systemPromptTasks={promptCtx?.promptForClouds([], { focus: "tasks" })}
            systemPromptTasksContent={promptCtx?.promptForClouds([], { focus: "tasks", geometry: false })}
            initialPreset={isPlan ? "tasks" : undefined}
            cloudProviders={promptCtx?.cloudOptions}
            promptForClouds={promptCtx?.promptForClouds}
            cloudResources={promptCtx?.cloudResources}
            usedResources={promptCtx?.usedResources}
            methods={promptCtx?.methodOptions}
            initialMethods={promptCtx?.referencedMethods}
            initialClouds={promptCtx?.referencedClouds}
            initialText={JSON.stringify(shown.doc, null, 2)}
            parse={(text) => (shown.kind === "sequence" ? parseLlmSequence(text) : parseLlmTemplate(text))}
            onInsert={(doc) => {
              replace({ kind: shown.kind, doc } as Shown);
              setEditOpen(false);
            }}
            onDismiss={() => setEditOpen(false)}
          />
        </div>
      ) : null}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Editor />
  </StrictMode>,
);
