/**
 * studio-shared.ts — the few definitions the architecture editor and its
 * inspectors (studio-inspectors.tsx) both read.
 */
import type { DiagramEdgeData, DiagramNodeData } from "../contract/schema";

/**
 * Which edge (or centreline) a selection lines up on. Named because three
 * places spell it — the keyboard chords, the Arrange menu and the multi-select
 * inspector — and a union repeated three times drifts.
 */
export type AlignMode = "left" | "centerX" | "right" | "top" | "centerY" | "bottom";
/**
 * Whether a canvas node is pinned.
 *
 * Zone nodes carry their document under `data.zone`, every other kind spreads
 * its fields onto `data` directly — so a bare `data.locked` reads `undefined`
 * for every zone, and a locked region could still be nudged with the arrows
 * while ⌘⇧L could only ever re-lock it.
 */
export function isNodeLocked(node: { data?: unknown } | undefined | null): boolean {
  const data = node?.data as { locked?: boolean; zone?: { locked?: boolean } } | undefined;
  return !!(data?.zone ? data.zone.locked : data?.locked);
}
/**
 * What an inspector writes: the fields to set, or a function of the element's
 * current data producing them — for edits like "add this tag to whatever
 * each node already has" that a fixed object cannot express across a
 * selection.
 */
export type NodePatch = Partial<DiagramNodeData> | ((data: DiagramNodeData) => Partial<DiagramNodeData>);
export type EdgePatch = Partial<DiagramEdgeData> | ((data: DiagramEdgeData) => Partial<DiagramEdgeData>);

/**
 * How an inspector write lands in undo. `continuous` marks one frame of a
 * drag — a slider, a colour picker swept across — so the frames of one drag
 * undo as the one change they were, the way a run of typing does. A click on
 * a swatch is a choice of its own and leaves it off.
 */
/**
 * A field of the host's own in the node inspector — see `dataFields`. It
 * edits `node.data[key]`; an emptied field removes the key.
 */
export interface StudioDataField {
  /** The key in the node's `data` bag. */
  key: string;
  label: string;
  /** What kind of input to show. Default "text". */
  /** "approval" stores who approved and when (`{ by, at }`) — see `DocumentDataField`. */
  type?: "text" | "number" | "checkbox" | "select" | "approval";
  /** Only a person in the editor may set it (an approval always is). */
  setBy?: "person";
  /** A select's choices: the stored value, or the value and what to call it. */
  options?: ReadonlyArray<string | { value: string; label: string }>;
  /** Show the field only on these node kinds. Default: every kind. */
  kinds?: readonly string[];
  placeholder?: string;
}

export interface PatchOptions {
  continuous?: boolean;
  /**
   * Names the field being typed in, for a patch written as a function — so
   * a run of keystrokes there undoes as one edit, as it does for a plain
   * patch of a typed field.
   */
  typing?: string;
}
