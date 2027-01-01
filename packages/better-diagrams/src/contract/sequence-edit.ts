/**
 * sequence-edit.ts — the sequence editor's document edits that are more than
 * a field patch: a message put in at a moment in time, an arrow's end moved
 * to another lifeline, a run of messages nudged up or down, a frame put
 * around some, a participant made or ended by one. Pure, like `moveMessage` and `removeMessages` beside them in
 * sequence.ts; each answers the document it was given when there is nothing
 * to do, so a caller can tell "no change" by identity.
 */
import {
  endsParticipant,
  makesParticipant,
  moveMessage,
  validateSequence,
  type FragmentKind,
  type SeqFragment,
  type SeqMessage,
  type SeqNote,
  type SequenceTemplate,
} from "./sequence";
import { COLUMN_SPACING, lifelineX } from "./sequence-layout";
import { NOTE_ACROSS_PAD, participantOrder } from "./sequence-rows";

/**
 * Where in time a message drawn at flow `y` goes, with the rows standing at
 * `rows`: after every row above it. Above the first row it is the first
 * message, below the last it is the last.
 */
export function messageSlotAt(y: number, rows: readonly number[]): number {
  return rows.filter((at) => at <= y).length;
}

/**
 * The two participants a note stretched over several stands over once its left
 * edge is let go at flow `x`: as many columns apart as before, and all of them
 * still on the diagram.
 */
export function noteAcrossAt(t: SequenceTemplate, note: SeqNote, x: number): Pick<SeqNote, "participant" | "across"> {
  const order = participantOrder(t);
  const a = order.get(note.participant) ?? 0;
  const b = order.get(note.across ?? note.participant) ?? a;
  const wide = Math.abs(b - a);
  const wanted = Math.round((x + NOTE_ACROSS_PAD - lifelineX(0)) / COLUMN_SPACING);
  const first = Math.max(0, Math.min(t.participants.length - 1 - wide, wanted));
  const [from, to] = a <= b ? [first, first + wide] : [first + wide, first];
  return { participant: t.participants[from]!.id, across: t.participants[to]!.id };
}

/**
 * Put a message in at `index` (clamped). A frame or bar whose rows run past
 * that point takes it in, because spans hang on message ids: put in between a
 * loop's first and last message, it is in the loop.
 */
export function insertMessage(t: SequenceTemplate, message: SeqMessage, index: number): SequenceTemplate {
  const messages = [...t.messages];
  messages.splice(Math.max(0, Math.min(messages.length, index)), 0, message);
  return validateSequence({ ...t, messages });
}

/**
 * Point one end of a message at another participant, or at the environment
 * (`null`: a lost or found message). Both ends in the environment is no
 * message, so that is refused; pointing an end where it already is changes
 * nothing. The same participant at both ends is a message to itself.
 */
export function retargetMessage(
  t: SequenceTemplate,
  id: string,
  end: "from" | "to",
  participant: string | null,
): SequenceTemplate {
  const message = t.messages.find((m) => m.id === id);
  if (!message || message[end] === participant) return t;
  const other = end === "from" ? message.to : message.from;
  if (participant === null && other === null) return t;
  if (participant !== null && !t.participants.some((p) => p.id === participant)) return t;
  return validateSequence({
    ...t,
    messages: t.messages.map((m) => (m.id === id ? { ...m, [end]: participant } : m)),
  });
}

/**
 * Move the messages `ids` one row up (`-1`) or down (`1`), keeping their order
 * among themselves. A message already at the top (or bottom), or held there
 * by a picked one above it that cannot move, stays. Each step goes through
 * `moveMessage`, so frames and bars keep the rows they frame, as a drag does.
 */
export function nudgeMessages(t: SequenceTemplate, ids: Iterable<string>, delta: -1 | 1): SequenceTemplate {
  const picked = new Set(ids);
  const order = t.messages.map((m) => m.id).filter((id) => picked.has(id));
  if (!order.length) return t;
  let current = t;
  if (delta < 0) {
    // Top down: each may move into the row above unless a picked one is stuck there.
    let floor = 0;
    for (const id of order) {
      const at = current.messages.findIndex((m) => m.id === id);
      if (at > floor) {
        current = moveMessage(current, id, at - 1);
        floor = at;
      } else {
        floor = at + 1;
      }
    }
  } else {
    let ceiling = t.messages.length - 1;
    for (const id of [...order].reverse()) {
      const at = current.messages.findIndex((m) => m.id === id);
      if (at < ceiling) {
        current = moveMessage(current, id, at + 1);
        ceiling = at;
      } else {
        ceiling = at - 1;
      }
    }
  }
  return current;
}

/**
 * The fragment a new frame over `lo..hi` would cut across — one that opens
 * inside it and closes outside, or the other way round. Frames must nest or
 * stay apart: interleaved ones export as blocks neither Mermaid nor PlantUML
 * can parse.
 */
export function crossedFragment(t: SequenceTemplate, lo: number, hi: number): SeqFragment | undefined {
  const index = new Map(t.messages.map((m, i) => [m.id, i]));
  return (t.fragments ?? []).find((f) => {
    const a = index.get(f.from) ?? 0;
    const b = index.get(f.to) ?? a;
    const olo = Math.min(a, b);
    const ohi = Math.max(a, b);
    const disjoint = hi < olo || lo > ohi;
    const nested = (lo >= olo && hi <= ohi) || (olo >= lo && ohi <= hi);
    return !disjoint && !nested;
  });
}

/** What {@link wrapMessages} did: the document with the new frame, or the frame it would have crossed. */
export type WrapResult =
  | { template: SequenceTemplate; fragmentId: string }
  | { crossed: SeqFragment }
  | null;

/**
 * Put a frame of `kind` around the rows from the first of `ids` to the last.
 * `null` when none of them is a message here; `crossed` when the frame would
 * cut across an existing one.
 */
export function wrapMessages(
  t: SequenceTemplate,
  ids: Iterable<string>,
  kind: FragmentKind,
  fragmentId: string,
  label = kind === "loop" ? "each item" : kind === "par" ? "" : "condition",
): WrapResult {
  const index = new Map(t.messages.map((m, i) => [m.id, i]));
  const rows = [...new Set(ids)].flatMap((id) => {
    const at = index.get(id);
    return at === undefined ? [] : [at];
  });
  if (!rows.length) return null;
  const lo = Math.min(...rows);
  const hi = Math.max(...rows);
  const crossed = crossedFragment(t, lo, hi);
  if (crossed) return { crossed };
  const template = validateSequence({
    ...t,
    fragments: [
      ...(t.fragments ?? []),
      { id: fragmentId, kind, label, from: t.messages[lo]!.id, to: t.messages[hi]!.id },
    ],
  });
  return { template, fragmentId };
}

/** The messages that could make a participant, or end it, in order: what an editor offers to choose from. */
export function lifeChoices(t: SequenceTemplate, participant: string): { makes: SeqMessage[]; ends: SeqMessage[] } {
  const made = t.participants.find((p) => p.id === participant)?.from;
  const at = made === undefined ? -1 : t.messages.findIndex((m) => m.id === made);
  return {
    makes: t.messages.filter((m) => makesParticipant(m, participant)),
    ends: t.messages.filter((m, i) => i > at && endsParticipant(m, participant)),
  };
}

/**
 * Have a participant made by a message (`from`) or ended by one (`to`), or,
 * with `null`, there from the start or to the end. A message that can't do it,
 * or that does already, changes nothing.
 */
export function setLife(t: SequenceTemplate, participant: string, end: "from" | "to", message: string | null): SequenceTemplate {
  const p = t.participants.find((x) => x.id === participant);
  if (!p || (p[end] ?? null) === message) return t;
  const next = validateSequence({
    ...t,
    participants: t.participants.map((x) => {
      if (x.id !== participant) return x;
      const { [end]: _was, ...rest } = x;
      return message === null ? rest : { ...rest, [end]: message };
    }),
  });
  return message !== null && next.participants.find((x) => x.id === participant)?.[end] !== message ? t : next;
}

/**
 * Turn a message into a reference to another sequence, over the participants it
 * ran between, or a reference into a message. What only the one has, its
 * technology or its link, stays behind.
 */
export function restyleMessage(m: SeqMessage, style: SeqMessage["style"]): SeqMessage {
  if (m.style === style) return m;
  const { tech, url, ...rest } = m;
  return style === "ref" ? { ...rest, style } : { ...rest, style, ...(tech !== undefined ? { tech } : {}) };
}
