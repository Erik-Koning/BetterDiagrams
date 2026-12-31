/**
 * context.ts — ambient state for the sequence renderers, mirroring the
 * architecture editor's StudioContext: React Flow instantiates the node/edge
 * components itself, so they can't receive these as props.
 */
import { createContext, useContext, type MouseEvent as ReactMouseEvent } from "react";
import type { SeqRFNode } from "../../contract/sequence";

/** What a right-click landed on, for the menu to offer what fits it: the bare canvas, a message, or a node by its type. */
export type SequenceMenuTarget = "pane" | "message" | SeqRFNode["type"];

export interface SequenceContextValue {
  readOnly: boolean;
  /** Number every message, from meta.autonumber. */
  autonumber: boolean;
  /**
   * Record the current canvas as a committed edit (microtask-deferred so the
   * triggering state update flushes first). Same contract as the
   * architecture editor's requestCommit.
   */
  requestCommit: () => void;
  /**
   * Re-anchor an activation bar or fragment node's span to the message rows
   * its box covers, rewrite its document object in `data`, and commit. The
   * gestures (press-drag creation, move, resize) all end here.
   */
  commitSpanGeometry: (nodeId: string) => void;
  /**
   * End a message-label drag at flow y `y`. Goes through the document's own
   * `moveMessage` rather than re-deriving order from the canvas, so a message
   * dragged out of a loop leaves the loop over the rows it still frames
   * instead of stretching the frame to follow it.
   */
  commitMessageOrder: (messageId: string, y: number) => void;
  /**
   * The canvas id being typed into in place — a participant's or message's
   * own id, or a note's or fragment's prefixed one — or null.
   */
  renamingId: string | null;
  setRenamingId: (id: string | null) => void;
  /** Keep what was typed into `id` in place: its name, label, guard or text. One undo step. */
  renameTo: (id: string, text: string) => void;
  /**
   * A press-drag across from participant `from`'s lifeline at flow `y`, let go
   * at flow `x`: a message to the lifeline let go by, put in at that moment.
   * On its own lifeline, or nowhere near one, it draws nothing.
   */
  drawMessage: (from: string, y: number, x: number) => void;
  /** One end of a message dragged to flow `x`: re-pointed at the lifeline there. Nowhere near one, it stays. */
  moveMessageEnd: (messageId: string, end: "from" | "to", x: number) => void;
  /** Opens the diagram a reference names, where the host has it (`file:Name`). */
  navigateFile?: (ref: string) => void;
  /** The right-click menu for what was pressed (its canvas id; none for the pane). */
  openContextMenu: (event: ReactMouseEvent, target: SequenceMenuTarget, id?: string) => void;
}

export const SequenceContext = createContext<SequenceContextValue>({
  readOnly: false,
  autonumber: false,
  requestCommit: () => {},
  commitSpanGeometry: () => {},
  commitMessageOrder: () => {},
  renamingId: null,
  setRenamingId: () => {},
  renameTo: () => {},
  drawMessage: () => {},
  moveMessageEnd: () => {},
  openContextMenu: () => {},
});

export const useSequence = (): SequenceContextValue => useContext(SequenceContext);
