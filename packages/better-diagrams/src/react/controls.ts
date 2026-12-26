/**
 * controls.ts — which of the editor's own controls a host shows.
 *
 * An editor embedded in another product rarely wants all of the toolbar: the
 * host has its own Save, files come from its own store, and export may not be
 * something its readers are allowed to do. `controls` switches each piece
 * off by name:
 *
 *   <ArchitectureStudio controls={{ import: false, export: false, compare: false }} />
 *   <ArchitectureStudio controls={false} />   // the canvas alone; drive it through the `ref`
 *
 * Everything is on unless it is named `false`, so a control added in a later
 * version appears without the host asking, exactly as it would have with no
 * `controls` at all. What a control did stays reachable from the keyboard and
 * the `ref` — hiding the Undo buttons does not take ⌘Z away — except where a
 * host that hides a control usually means the capability:
 *
 *   - `export: false` also switches off ⇧⌘E;
 *   - `import: false` also refuses a file dropped on the canvas, and the
 *     welcome modal (a way in for a pasted or picked file) doesn't open;
 *   - `ai: false` never opens the AI panel, a failed generation's included;
 *   - `search: false` leaves ⌘K to the host page;
 *   - `contextMenu: false` leaves every right-click to the browser;
 *   - `hints: false` leaves `?` to the page (View ▸ Keyboard shortcuts still
 *     opens the sheet, with `view` on).
 *
 * The `ref`'s `exportAs`, `importFile` and `save` work whatever is shown: a
 * host that drives the editor through them has its own buttons. Copy and
 * paste are editing, not export and import: a selection still copies as JSON,
 * and diagram JSON on the clipboard still pastes. `readOnly` is what stops a
 * paste.
 *
 * Two things on the canvas have props of their own and are not listed here:
 * the minimap (`minimap`) and the legend (`legend`).
 *
 * `readOnly` is a different question. It says the document can't be edited,
 * and hides the editing controls because they would do nothing; `controls`
 * says what this host offers, in an editor that still edits.
 */

export interface StudioControls {
  /** The whole bar above the canvas. `false` wins over every entry below that sits in it. */
  toolbar?: boolean;
  /** The brand mark, or the file selector that takes its place when `files` is passed. */
  brand?: boolean;
  /** The AI button. Shown only with `generate`, as ever. */
  ai?: boolean;
  /** The tool picker: select, pan, connect and the rest. */
  tools?: boolean;
  /** The Insert menu. */
  insert?: boolean;
  /** The Arrange menu. */
  arrange?: boolean;
  /** The View menu, and the Fold groups toggle beside it. */
  view?: boolean;
  /**
   * The Hierarchy button, and Show all beside it while the hierarchy is up.
   * Off, the reader can't switch views; a host still can, with the `view`
   * prop or `setView` on the ref.
   */
  hierarchy?: boolean;
  /** The Hotspots button. A host's `view="hotspots"` still shows it. */
  hotspots?: boolean;
  /** The Paths menu. */
  paths?: boolean;
  /** The Analyses menu. */
  analyses?: boolean;
  /** The provider picker a multi-cloud document gets. */
  scenario?: boolean;
  /** The Undo and Redo buttons. ⌘Z and ⇧⌘Z still work. */
  history?: boolean;
  /** The Checks menu. */
  checks?: boolean;
  /** The search box. */
  search?: boolean;
  /** The zoom readout and the Fit button. */
  zoom?: boolean;
  /** The Export menu, and exporting at all: ⇧⌘E does nothing either. */
  export?: boolean;
  /** The Import menu, and importing at all: a file dropped on the canvas is refused. */
  import?: boolean;
  /** The Timeline and History buttons. */
  timeline?: boolean;
  /** The Compare button. A `diffBase` from the host still shows its comparison. */
  compare?: boolean;
  /** The Save button. ⌘S still calls `onSave`. */
  save?: boolean;
  /** The inspector that opens over the canvas for whatever is selected. */
  inspector?: boolean;
  /** The editor's right-click menu. Off, a right-click on a box or a line is the browser's own. */
  contextMenu?: boolean;
  /** The zoom buttons in the canvas's bottom-left corner, in Compare's view of the canvas too. */
  canvasControls?: boolean;
  /** The line of gesture hints under the canvas, and `?` for the shortcuts sheet (View ▸ Keyboard shortcuts still opens it). */
  hints?: boolean;
}

/** What the `controls` prop takes: every control at once, or each by name. */
export type StudioControlsInput = boolean | StudioControls;

/** Every control by name, each one decided. */
export type ResolvedControls = Readonly<Required<StudioControls>>;

/** Every control there is, in the order the toolbar lays them out. */
export const STUDIO_CONTROLS = [
  "toolbar",
  "brand",
  "ai",
  "tools",
  "insert",
  "arrange",
  "view",
  "hierarchy",
  "hotspots",
  "paths",
  "analyses",
  "scenario",
  "history",
  "checks",
  "search",
  "zoom",
  "export",
  "import",
  "timeline",
  "compare",
  "save",
  "inspector",
  "contextMenu",
  "canvasControls",
  "hints",
] as const satisfies ReadonlyArray<keyof StudioControls>;

function all(on: boolean): ResolvedControls {
  return Object.fromEntries(STUDIO_CONTROLS.map((key) => [key, on])) as unknown as ResolvedControls;
}

const ALL_ON = all(true);
const ALL_OFF = all(false);

/**
 * The `controls` prop, decided for every control: on unless it says `false`.
 * A value that is neither a boolean nor an object — a typo, a setting from a
 * later version — shows everything, so a mistake never hides the editor.
 */
export function resolveControls(input: StudioControlsInput | null | undefined): ResolvedControls {
  if (input === false) return ALL_OFF;
  if (!input || typeof input !== "object") return ALL_ON;
  const record = input as Record<string, unknown>;
  if (STUDIO_CONTROLS.every((key) => record[key] !== false)) return ALL_ON;
  return Object.fromEntries(STUDIO_CONTROLS.map((key) => [key, record[key] !== false])) as unknown as ResolvedControls;
}
