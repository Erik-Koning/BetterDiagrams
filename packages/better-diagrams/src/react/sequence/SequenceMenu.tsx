/**
 * SequenceMenu.tsx — the sequence editor's right-click menu.
 *
 * What it offers depends on what was pressed: the bare canvas adds things
 * where it was pressed (a participant in that column gap, a message or a
 * note at that moment in time); a participant, a message, a note, a frame or
 * a bar offers what can be done to it. The editor decides what each row does;
 * this only lays the rows out, so every row here is also a toolbar, inspector
 * or keyboard action and the menu is never the only way to do something.
 */
import type { CSSProperties, ReactNode } from "react";
import { ContextItem } from "../studio-inspectors";
import {
  FRAGMENT_KINDS,
  FRAG_ID_PREFIX,
  MESSAGE_STYLES,
  NOTE_ID_PREFIX,
  NOTE_SIDES,
  type FragmentKind,
  type MessageStyle,
  type NoteSide,
  type SequenceTemplate,
} from "../../contract/sequence";
import type { SequenceMenuTarget } from "./context";

export interface SequenceMenuState {
  /** Where the menu opens, in the viewport. */
  x: number;
  y: number;
  /** Where the press was, in flow space: what "here" means. */
  at: { x: number; y: number };
  target: SequenceMenuTarget;
  /** The canvas id pressed on (prefixed for a note, frame or bar); none for the canvas. */
  id?: string;
}

/** What the rows do. Each closes the menu after. */
export interface SequenceMenuActions {
  addParticipantHere: (kind: "service" | "actor") => void;
  addMessageHere: () => void;
  addSelfMessageHere: () => void;
  addNoteHere: () => void;
  rename: () => void;
  setMessageStyle: (style: MessageStyle) => void;
  reverseMessage: () => void;
  insertMessageBelow: () => void;
  addNoteBesideMessage: () => void;
  wrapIn: (kind: FragmentKind) => void;
  moveColumn: (delta: -1 | 1) => void;
  setNoteSide: (side: NoteSide) => void;
  setFragmentKind: (kind: FragmentKind) => void;
  duplicate: () => void;
  remove: () => void;
}

/** A row of small toggles: one choice out of a few, the current one marked. */
function Chips<T extends string>({
  label,
  options,
  current,
  onPick,
  close,
}: {
  label: string;
  options: readonly T[];
  current?: T;
  onPick: (value: T) => void;
  close: () => void;
}) {
  return (
    <div className="as-context__chips" role="group" aria-label={label}>
      <span className="as-context__chips-label">{label}</span>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          role="menuitemradio"
          aria-checked={option === current}
          className={`as-context__chip${option === current ? " as-context__chip--on" : ""}`}
          onClick={() => {
            onPick(option);
            close();
          }}
        >
          {option}
        </button>
      ))}
    </div>
  );
}

export function SequenceMenu({
  menu,
  template,
  canAddMessage,
  canMoveColumn,
  actions,
  onClose,
}: {
  menu: SequenceMenuState;
  template: SequenceTemplate;
  /** Two columns to send between. */
  canAddMessage: boolean;
  /** Whether the pressed column can go left (-1) and right (1). */
  canMoveColumn: { left: boolean; right: boolean };
  actions: SequenceMenuActions;
  onClose: () => void;
}) {
  const close = onClose;
  const item = (label: string, onPick: () => void, hint?: string, extra: { danger?: boolean; disabled?: boolean } = {}) => (
    <ContextItem key={label} label={label} hint={hint} onPick={onPick} close={close} {...extra} />
  );
  const rule = (key: string) => <hr key={key} className="as-context__rule" />;
  const hasParticipants = template.participants.length > 0;

  let rows: ReactNode[] = [];
  switch (menu.target) {
    case "pane":
      rows = [
        item("Add participant here", () => actions.addParticipantHere("service"), "N"),
        item("Add actor here", () => actions.addParticipantHere("actor"), "A"),
        item("Add message here", actions.addMessageHere, "M", { disabled: !canAddMessage }),
        item("Add note here", actions.addNoteHere, "T", { disabled: !hasParticipants }),
      ];
      break;
    case "participant":
      rows = [
        item("Rename", actions.rename, "↵"),
        item("Add message to itself here", actions.addSelfMessageHere),
        item("Add note here", actions.addNoteHere, "T"),
        rule("r1"),
        item("Move left", () => actions.moveColumn(-1), "⌥←", { disabled: !canMoveColumn.left }),
        item("Move right", () => actions.moveColumn(1), "⌥→", { disabled: !canMoveColumn.right }),
        item("Duplicate", actions.duplicate, "⌘D"),
        item("Delete", actions.remove, "⌫", { danger: true }),
      ];
      break;
    case "message": {
      const message = template.messages.find((m) => m.id === menu.id);
      rows = [
        item("Rename", actions.rename, "↵"),
        <Chips
          key="style"
          label="Style"
          options={MESSAGE_STYLES}
          current={message?.style}
          onPick={actions.setMessageStyle}
          close={close}
        />,
        item("Reverse direction", actions.reverseMessage, undefined, {
          disabled: !message || message.from === message.to,
        }),
        item("Insert message below", actions.insertMessageBelow, "M"),
        item("Add note beside", actions.addNoteBesideMessage, "T"),
        <Chips key="frame" label="Frame" options={FRAGMENT_KINDS} onPick={actions.wrapIn} close={close} />,
        rule("r1"),
        item("Duplicate", actions.duplicate, "⌘D"),
        item("Delete", actions.remove, "⌫", { danger: true }),
      ];
      break;
    }
    case "seqnote": {
      const note = (template.notes ?? []).find((n) => `${NOTE_ID_PREFIX}${n.id}` === menu.id);
      rows = [
        item("Edit text", actions.rename, "↵"),
        <Chips
          key="side"
          label="Side"
          options={NOTE_SIDES}
          current={note?.side}
          onPick={actions.setNoteSide}
          close={close}
        />,
        rule("r1"),
        item("Delete", actions.remove, "⌫", { danger: true }),
      ];
      break;
    }
    case "fragment": {
      const fragment = (template.fragments ?? []).find((f) => `${FRAG_ID_PREFIX}${f.id}` === menu.id);
      rows = [
        item("Edit guard", actions.rename, "↵"),
        <Chips
          key="kind"
          label="Kind"
          options={FRAGMENT_KINDS}
          current={fragment?.kind}
          onPick={actions.setFragmentKind}
          close={close}
        />,
        rule("r1"),
        item("Delete frame", actions.remove, "⌫", { danger: true }),
      ];
      break;
    }
    case "activation":
      // A bar stands on its lifeline: what the lifeline offers, it offers.
      rows = [
        item("Add message to itself here", actions.addSelfMessageHere),
        item("Add note here", actions.addNoteHere, "T"),
        rule("r1"),
        item("Delete bar", actions.remove, "⌫", { danger: true }),
      ];
      break;
    default:
      // Every kind of node on this canvas has its rows above; a new one
      // without any would open as an empty box.
      menu.target satisfies never;
  }

  return (
    <div
      className="as-context"
      role="menu"
      aria-label="Actions"
      style={{ left: menu.x, top: menu.y } as CSSProperties}
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
    >
      {rows}
    </div>
  );
}
