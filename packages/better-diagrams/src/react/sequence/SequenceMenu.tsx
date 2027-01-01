/**
 * SequenceMenu.tsx — the sequence editor's right-click menu.
 *
 * What it offers depends on what was pressed: the bare canvas adds things
 * where it was pressed (a participant in that column gap, a message or a
 * note at that moment in time); a participant, a message, a note, a frame or
 * a bar offers what can be done to it. On one of several picked messages the
 * rows are for all of them, and say how many; what only makes sense for one
 * (its name, what goes next to it) is left out. The editor decides what each row does;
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
  endsParticipant,
  makesParticipant,
  type FragmentKind,
  type MessageStyle,
  type NoteSide,
  type SeqMessage,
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
  addReferenceHere: () => void;
  addNoteHere: () => void;
  rename: () => void;
  setMessageStyle: (style: MessageStyle) => void;
  reverseMessage: () => void;
  insertMessageBelow: () => void;
  addNoteBesideMessage: () => void;
  /** Have a participant made (`from`) or ended (`to`) by a message, or with `null` there throughout. */
  setLife: (participant: string, end: "from" | "to", message: string | null) => void;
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
  messageIds,
  alsoNodes,
  canAddMessage,
  canMoveColumn,
  actions,
  onClose,
}: {
  menu: SequenceMenuState;
  template: SequenceTemplate;
  /** The messages a message's rows are for: the pressed one, and any picked with it. */
  messageIds: readonly string[];
  /** Whether something that is no message is picked too, and so goes with Delete. */
  alsoNodes: boolean;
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

  const named = (id: string) => {
    const label = template.participants.find((p) => p.id === id)?.label.trim() || id;
    return label.length > 24 ? `${label.slice(0, 23)}…` : label;
  };
  /** Who a message could make or end, or does. */
  const endsOf = (m: SeqMessage | undefined): ReactNode[] => {
    if (!m) return [];
    const ends = [...new Set([m.to, m.from])].filter((id): id is string => id !== null);
    const life = (id: string) => template.participants.find((p) => p.id === id);
    const at = template.messages.indexOf(m);
    return [
      ...ends.flatMap((id) => {
        if (!makesParticipant(m, id)) return [];
        return [
          life(id)?.from === m.id
            ? item(`Have ${named(id)} from the start`, () => actions.setLife(id, "from", null))
            : item(`Make ${named(id)} here`, () => actions.setLife(id, "from", m.id)),
        ];
      }),
      ...ends.flatMap((id) => {
        if (!endsParticipant(m, id)) return [];
        const made = life(id)?.from;
        if (life(id)?.to === m.id) return [item(`Keep ${named(id)} to the end`, () => actions.setLife(id, "to", null))];
        if (made !== undefined && template.messages.findIndex((x) => x.id === made) >= at) return [];
        return [item(`End ${named(id)} here`, () => actions.setLife(id, "to", m.id))];
      }),
    ];
  };
  /** Taking back what a message made or ended, from the participant itself. */
  const lifeOf = (id: string | undefined): ReactNode[] => {
    const p = template.participants.find((x) => x.id === id);
    if (!p || (!p.from && !p.to)) return [];
    return [
      p.from ? item("Have it from the start", () => actions.setLife(p.id, "from", null)) : null,
      p.to ? item("Keep it to the end", () => actions.setLife(p.id, "to", null)) : null,
    ];
  };

  let rows: ReactNode[] = [];
  switch (menu.target) {
    case "pane":
      rows = [
        item("Add participant here", () => actions.addParticipantHere("service"), "N"),
        item("Add actor here", () => actions.addParticipantHere("actor"), "A"),
        item("Add message here", actions.addMessageHere, "M", { disabled: !canAddMessage }),
        item("Add reference here", actions.addReferenceHere, "R", { disabled: !hasParticipants }),
        item("Add note here", actions.addNoteHere, "T", { disabled: !hasParticipants }),
      ];
      break;
    case "participant":
      rows = [
        item("Rename", actions.rename, "↵"),
        item("Add message to itself here", actions.addSelfMessageHere),
        item("Add note here", actions.addNoteHere, "T"),
        ...lifeOf(menu.id),
        rule("r1"),
        item("Move left", () => actions.moveColumn(-1), "⌥←", { disabled: !canMoveColumn.left }),
        item("Move right", () => actions.moveColumn(1), "⌥→", { disabled: !canMoveColumn.right }),
        item("Duplicate", actions.duplicate, "⌘D"),
        item("Delete", actions.remove, "⌫", { danger: true }),
      ];
      break;
    case "message": {
      const messages = template.messages.filter((m) => messageIds.includes(m.id));
      const several = messages.length > 1;
      // One to itself has no other way round.
      const reversible = messages.filter((m) => m.from !== m.to).length;
      const style = messages[0]?.style;
      rows = [
        several ? null : item("Rename", actions.rename, "↵"),
        <Chips
          key="style"
          label="Style"
          options={MESSAGE_STYLES}
          current={messages.every((m) => m.style === style) ? style : undefined}
          onPick={actions.setMessageStyle}
          close={close}
        />,
        item(
          several && reversible ? `Reverse ${reversible} message${reversible === 1 ? "" : "s"}` : "Reverse direction",
          actions.reverseMessage,
          undefined,
          { disabled: !reversible },
        ),
        several ? null : item("Insert message below", actions.insertMessageBelow, "M"),
        several ? null : item("Add note beside", actions.addNoteBesideMessage, "T"),
        ...(several ? [] : endsOf(messages[0])),
        <Chips key="frame" label="Frame" options={FRAGMENT_KINDS} onPick={actions.wrapIn} close={close} />,
        rule("r1"),
        item(several ? `Duplicate ${messages.length} messages` : "Duplicate", actions.duplicate, "⌘D"),
        item(
          alsoNodes ? "Delete selection" : several ? `Delete ${messages.length} messages` : "Delete",
          actions.remove,
          "⌫",
          { danger: true },
        ),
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
