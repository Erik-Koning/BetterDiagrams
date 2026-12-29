/**
 * sequence-rows.ts — where a sequence's rows, notes, frames and bars stand.
 *
 * Rows stand on an even grid (`rowY`) until a note needs room. A note stays
 * beside its message while nothing is written there. Where the message, or a
 * frame's head, would run under it, the note goes below its row, and the rows
 * after it move down by what is missing, and no more: a document whose notes
 * clash with nothing is laid out exactly as if it had none.
 *
 * Frames that start at one message, one round another, need a line each for
 * their operator and guard, and so does a branch that opens with a frame. The
 * message moves down to make room for them.
 *
 * The canvas, the picture and the PowerPoint all read their rows from here, so
 * a message is at the same height everywhere. Pure: types are all it takes
 * from sequence.ts, which re-exports the boxes.
 */
import {
  BAR_OVERHANG,
  BAR_W,
  BOTTOM_PAD,
  FIRST_MSG_Y,
  FRAG_HEAD_H,
  FRAG_PAD_X,
  HEADER_H,
  HEADER_W,
  ROW_HEIGHT,
  SELF_LOOP_W,
  lifelineX,
  messageRowAt,
  slotX,
} from "./sequence-layout";
import type { SeqActivation, SeqFragment, SeqMessage, SeqNote, SequenceTemplate } from "./sequence";
import { approxTextWidth } from "./text";

export interface SeqBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A note's box, and the row it belongs to: -1 for one over the head of the flow. */
export interface SeqNoteBox extends SeqBox {
  row: number;
}

export interface SequenceRows {
  /** y of each message row, in message order. */
  y: readonly number[];
  /** Where the lifelines end. */
  end: number;
  /** Note id → where it stands. */
  notes: ReadonlyMap<string, SeqNoteBox>;
}

/** A note's card on the canvas, and how far beside its lifeline it stands. */
const NOTE_W = 168;
const NOTE_H = 56;
const NOTE_GAP_X = 24;
/** How far a note over two participants reaches past their lifelines. */
export const NOTE_ACROSS_PAD = 30;
/** How far above its row a note beside a message starts. */
const NOTE_RISE = 16;
/** Air between a note and whatever it would otherwise touch. */
const NOTE_AIR = 4;
/** The stub a lost or found message is drawn as. */
const LOST_STUB = 90;
/** A frame ends this far under its last row, and the row after it is this far under that. */
const FRAME_FOOT = ROW_HEIGHT / 2;
/** How far above its first message a branch's divider runs. */
const DIVIDER_RISE = 20;

type Span = readonly [from: number, to: number];

const meet = (a: Span, b: Span): boolean => a[0] < b[1] && b[0] < a[1];
const spanOf = (box: { x: number; w: number }): Span => [box.x, box.x + box.w];
const bottomOf = (box: SeqBox): number => box.y + box.h;

/** Column order per participant id. */
export function participantOrder(t: SequenceTemplate): Map<string, number> {
  return new Map(t.participants.map((p, i) => [p.id, i]));
}

/**
 * How many other fragments this one encloses — its nesting level from the
 * inside out, so an innermost frame is 0.
 *
 * Frames are separated by GROWING the outer ones rather than shrinking the
 * inner ones: a frame's natural box already hugs the columns its messages
 * touch, and pulling it inward would cross the lifelines it frames. Without
 * any separation a fragment wrapped around an existing one draws the
 * identical rectangle, with both operator tabs on the same corner.
 */
export function fragmentNestLevel(t: SequenceTemplate, frag: SeqFragment): number {
  const fragments = t.fragments ?? [];
  const order = t.messages.map((m) => m.id);
  const span = (f: SeqFragment): [number, number] => {
    const a = order.indexOf(f.from);
    const b = order.indexOf(f.to);
    return [Math.min(a, b), Math.max(a, b)];
  };
  const [lo, hi] = span(frag);
  if (lo < 0) return 0;
  const mine = fragments.findIndex((f) => f.id === frag.id);
  let level = 0;
  for (const [i, other] of fragments.entries()) {
    if (other.id === frag.id) continue;
    const [olo, ohi] = span(other);
    if (olo < 0) continue;
    if (lo > olo || hi < ohi) continue; // not inside this one
    // Identical spans can't nest — order them by declaration so two frames
    // over the same rows still separate instead of coinciding exactly.
    if (olo === lo && ohi === hi ? i > mine : true) level += 1;
  }
  return level;
}

/** The first and last row of each fragment that has any. */
function fragmentRows(t: SequenceTemplate, index: Map<string, number>): Map<string, { from: number; to: number }> {
  const out = new Map<string, { from: number; to: number }>();
  for (const f of t.fragments ?? []) {
    const a = index.get(f.from);
    const b = index.get(f.to);
    if (a !== undefined && b !== undefined) out.set(f.id, { from: Math.min(a, b), to: Math.max(a, b) });
  }
  return out;
}

/**
 * How many frames inside this one start at its first message too. Their
 * operators stand under its own, a line each.
 */
export function headsUnder(t: SequenceTemplate, frag: SeqFragment): number {
  const rows = fragmentRows(t, indexOf(t));
  const own = rows.get(frag.id);
  if (!own) return 0;
  const all = t.fragments ?? [];
  const mine = all.findIndex((f) => f.id === frag.id);
  return all.filter((other, i) => {
    const o = rows.get(other.id);
    // One over the same rows is inside when it is declared later, as in `fragmentNestLevel`.
    return other.id !== frag.id && !!o && o.from === own.from && (o.to < own.to || (o.to === own.to && i > mine));
  }).length;
}

/** The line a branch's divider runs along: over its first message, and over the heads of the frames that start there. */
export function dividerY(t: SequenceTemplate, at: string, rows: SequenceRows): number | null {
  const index = indexOf(t);
  const row = index.get(at);
  if (row === undefined) return null;
  const starting = [...fragmentRows(t, index).values()].filter((f) => f.from === row).length;
  return rows.y[row]! - DIVIDER_RISE - starting * FRAG_HEAD_H;
}

/** What each row needs over the even grid, for the heads that stand above it. */
function headRoom(t: SequenceTemplate, index: Map<string, number>): number[] {
  const frames = [...fragmentRows(t, index).values()];
  const branches = new Set((t.fragments ?? []).flatMap((f) => (f.elses ?? []).map((e) => index.get(e.at))));
  return t.messages.map((_, i) => {
    const starting = frames.filter((f) => f.from === i).length;
    return starting ? (starting - 1 + (branches.has(i) ? 1 : 0)) * FRAG_HEAD_H : 0;
  });
}

/** How far each nesting level grows a fragment's frame sideways, in px. */
const FRAG_NEST_INSET = 10;

/** A frame's rows and columns: everything about its box that no note can change. */
interface FrameSpan {
  x: number;
  w: number;
  from: number;
  to: number;
}

/** The x-span is DERIVED from the participants the covered messages touch (never stored). */
function frameSpan(t: SequenceTemplate, frag: SeqFragment, order: Map<string, number>, index: Map<string, number>): FrameSpan {
  const from = index.get(frag.from) ?? 0;
  const to = index.get(frag.to) ?? from;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (let i = from; i <= to; i++) {
    const m = t.messages[i];
    for (const end of [m?.from, m?.to]) {
      const o = end != null ? order.get(end) : undefined;
      if (o !== undefined) {
        min = Math.min(min, o);
        max = Math.max(max, o);
      }
    }
  }
  // No resolvable endpoints (all lost/found): frame every column.
  if (!Number.isFinite(min)) {
    min = 0;
    max = Math.max(0, t.participants.length - 1);
  }
  // Inset per nesting level, so a frame wrapped around an existing one reads
  // as outside it instead of drawing the identical rectangle with its tab on
  // the same corner.
  const inset = fragmentNestLevel(t, frag) * FRAG_NEST_INSET;
  const x = slotX(min) - FRAG_PAD_X - inset;
  return { x, w: slotX(max) + HEADER_W + FRAG_PAD_X + inset - x, from, to };
}

const indexOf = (t: SequenceTemplate): Map<string, number> => new Map(t.messages.map((m, i) => [m.id, i]));

/** Where a frame over rows `from`..`to` ends: under the last of them, and under any note of theirs standing in it. */
function frameFoot(frame: FrameSpan, y: readonly number[], notes: Iterable<SeqNoteBox>): number {
  let foot = (y[frame.to] ?? FIRST_MSG_Y) + FRAME_FOOT;
  for (const note of notes) {
    if (note.row >= frame.from && note.row <= frame.to && meet(spanOf(frame), spanOf(note))) foot = Math.max(foot, bottomOf(note) + NOTE_AIR * 2);
  }
  return foot;
}

/** The columns a message is written over — its arrow, or its words where they are longer — and how far above and below its row. */
function messageInk(m: SeqMessage, number: string, order: Map<string, number>): { span: Span; head: number; foot: number } {
  const words = m.label || number ? approxTextWidth(`${number}${m.label}`, 11, "mono") + 8 : 0;
  // Under the line: the technology, then the date.
  const under = (m.tech ? 1 : 0) + (m.date ? 1 : 0);
  const at = (id: string | null): number | null => (id === null ? null : lifelineX(order.get(id) ?? 0));
  if (m.from !== null && m.from === m.to) {
    const life = at(m.from)!;
    return { span: [life, life + BAR_W / 2 + Math.max(SELF_LOOP_W, 12 + words)], head: 28, foot: [12, 30, 41][under]! };
  }
  const a = at(m.from) ?? at(m.to)! - LOST_STUB;
  const b = at(m.to) ?? at(m.from)! + LOST_STUB;
  const mid = (a + b) / 2;
  return { span: [Math.min(a, b, mid - words / 2), Math.max(a, b, mid + words / 2)], head: 20, foot: [8, 18, 29][under]! };
}

/** The columns a note covers. One stretched `across` to a second participant covers both, whatever its side says. */
function noteSpan(note: SeqNote, order: Map<string, number>): { x: number; w: number } {
  const life = lifelineX(order.get(note.participant) ?? 0);
  const other = note.across === undefined ? undefined : order.get(note.across);
  if (other !== undefined) {
    const far = lifelineX(other);
    return { x: Math.min(life, far) - NOTE_ACROSS_PAD, w: Math.abs(far - life) + NOTE_ACROSS_PAD * 2 };
  }
  if (note.side === "left") return { x: life - NOTE_W - NOTE_GAP_X, w: NOTE_W };
  return { x: note.side === "over" ? life - NOTE_W / 2 : life + NOTE_GAP_X, w: NOTE_W };
}

/** Where every row and note of a sequence stands. */
export function sequenceRows(t: SequenceTemplate): SequenceRows {
  const order = participantOrder(t);
  const index = indexOf(t);
  const notesOf = new Map<number, SeqNote[]>();
  for (const note of t.notes ?? []) {
    const row = note.at === undefined ? -1 : (index.get(note.at) ?? 0);
    notesOf.set(row, [...(notesOf.get(row) ?? []), note]);
  }
  const frames = notesOf.size
    ? (t.fragments ?? []).map((frag) => {
        const span = frameSpan(t, frag, order, index);
        // Its operator tab and guard, along the top; a branch's guard, along its divider.
        const tab = approxTextWidth(frag.kind, 10, "mono") + 34;
        const heads = new Map<number, Span>([[span.from, [span.x, span.x + tab + (frag.label ? approxTextWidth(`[${frag.label}]`, 10, "mono") : 0)]]]);
        for (const branch of frag.elses ?? []) {
          const at = index.get(branch.at);
          if (at !== undefined) heads.set(at, [span.x, span.x + 8 + approxTextWidth(`[${branch.label || "else"}]`, 10, "mono")]);
        }
        return { ...span, heads };
      })
    : [];

  const placed = new Map<string, SeqNoteBox>();
  const y: number[] = [];
  /** Stand a note at `top`, or under whichever notes are there already. */
  const put = (note: SeqNote, row: number, top: number) => {
    const box = { ...noteSpan(note, order), y: top, h: NOTE_H, row };
    for (let moved = true; moved; ) {
      moved = false;
      for (const other of placed.values()) {
        if (!meet(spanOf(box), spanOf(other)) || box.y >= bottomOf(other) + NOTE_AIR || bottomOf(box) + NOTE_AIR <= other.y) continue;
        box.y = bottomOf(other) + NOTE_AIR;
        moved = true;
      }
    }
    placed.set(note.id, box);
  };

  for (const note of notesOf.get(-1) ?? []) put(note, -1, HEADER_H + NOTE_RISE);

  const autonumber = t.meta?.autonumber === true;
  const room = headRoom(t, index);
  let above: ReturnType<typeof messageInk> | undefined;
  t.messages.forEach((m, i) => {
    let at = (i ? y[i - 1]! + ROW_HEIGHT : FIRST_MSG_Y) + room[i]!;
    // Without a note there is nothing to make room for, and the grid is the answer.
    if (!notesOf.size) {
      y.push(at);
      return;
    }
    const ink = messageInk(m, autonumber ? `${i + 1}. ` : "", order);
    for (const note of placed.values()) {
      if (meet(ink.span, spanOf(note))) at = Math.max(at, bottomOf(note) + NOTE_AIR + ink.head);
    }
    for (const frame of frames) {
      if (frame.heads.has(i)) {
        for (const note of placed.values()) if (meet(spanOf(frame), spanOf(note))) at = Math.max(at, bottomOf(note) + NOTE_AIR + FRAG_HEAD_H + room[i]!);
      }
      if (frame.to === i - 1) at = Math.max(at, frameFoot(frame, y, placed.values()) + FRAME_FOOT + room[i]!);
    }
    y.push(at);

    for (const note of notesOf.get(i) ?? []) {
      const span = spanOf(noteSpan(note, order));
      const written =
        meet(ink.span, span) ||
        (!!above && meet(above.span, span) && y[i - 1]! + above.foot > at - NOTE_RISE) ||
        frames.some((frame) => frame.heads.has(i) && meet(frame.heads.get(i)!, span));
      put(note, i, written ? at + ink.foot + NOTE_AIR : at - NOTE_RISE);
    }
    above = ink;
  });

  const last = (y.at(-1) ?? FIRST_MSG_Y) + ROW_HEIGHT;
  return { y, end: Math.max(last, ...[...placed.values()].map((note) => bottomOf(note) + NOTE_AIR)) + BOTTOM_PAD, notes: placed };
}

/** A fragment's frame box: the columns its messages touch, its message rows and the label tab above them. */
export function fragmentBox(t: SequenceTemplate, frag: SeqFragment, rows: SequenceRows = sequenceRows(t)): SeqBox {
  const frame = frameSpan(t, frag, participantOrder(t), indexOf(t));
  const y = (rows.y[frame.from] ?? FIRST_MSG_Y) - FRAG_HEAD_H * (1 + headsUnder(t, frag));
  return { x: frame.x, y, w: frame.w, h: frameFoot(frame, rows.y, rows.notes.values()) - y };
}

/**
 * The rows a frame let go at `box` is over: the exact inverse of
 * {@link fragmentBox}, so letting one go where it was changes nothing. `under`
 * is how many heads stood under its own ({@link headsUnder}).
 */
export function fragmentRowsAt(box: SeqBox, rows: SequenceRows, under = 0): { from: number; to: number } {
  const from = messageRowAt(box.y + FRAG_HEAD_H * (1 + under), rows.y);
  const feet = rows.y.slice(from).map((_y, i) => frameFoot({ x: box.x, w: box.w, from, to: from + i }, rows.y, rows.notes.values()));
  return { from, to: from + messageRowAt(bottomOf(box), feet) };
}

/** An activation bar's absolute box, derived from its anchored message rows. */
export function activationBox(t: SequenceTemplate, act: SeqActivation, rows: SequenceRows = sequenceRows(t)): SeqBox {
  const order = participantOrder(t).get(act.participant) ?? 0;
  const index = indexOf(t);
  const fromIdx = index.get(act.from) ?? 0;
  const toIdx = act.to !== undefined ? (index.get(act.to) ?? fromIdx) : undefined;
  const top = (rows.y[fromIdx] ?? FIRST_MSG_Y) - BAR_OVERHANG;
  const bottom = toIdx !== undefined ? (rows.y[toIdx] ?? FIRST_MSG_Y) + BAR_OVERHANG : rows.end - ROW_HEIGHT / 2;
  return { x: lifelineX(order) - BAR_W / 2, y: top, w: BAR_W, h: bottom - top };
}
