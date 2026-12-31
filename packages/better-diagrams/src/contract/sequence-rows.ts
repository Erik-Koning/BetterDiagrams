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
 * message moves down to make room for them. Two frames one after the other stand
 * a little apart.
 *
 * A participant that is made part way has its box level with the message that
 * makes it, which ends at the box; one that ends part way has a cross there. A
 * reference to another sequence is a box across its lifelines. All of them are in
 * the way of what comes after, as a note is.
 *
 * The canvas, the picture and the PowerPoint all read their rows from here, so
 * a message is at the same height everywhere. Pure: types are all it takes
 * from sequence.ts, which re-exports the boxes.
 */
import {
  BAR_OVERHANG,
  BAR_W,
  BOTTOM_PAD,
  CROSS_DROP,
  CROSS_R,
  FIRST_MSG_Y,
  FRAG_HEAD_H,
  FRAG_PAD_X,
  HEADER_H,
  HEADER_W,
  MIN_BAR_H,
  REF_FONT,
  REF_LINE,
  REF_TAB_H,
  ROW_HEIGHT,
  SELF_LOOP_W,
  lifelineX,
  messageRowAt,
  slotX,
} from "./sequence-layout";
import type { SeqActivation, SeqFragment, SeqMessage, SeqNote, SequenceTemplate } from "./sequence";
import { approxTextWidth, wrapText } from "./text";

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

/** A participant's box, and where its lifeline stops. Its `row` is that of the message that makes it: -1 at the top. */
export interface SeqHeadBox extends SeqNoteBox {
  lifeEnd: number;
  /** The lifeline stops at a cross, for the participant is gone. */
  ended: boolean;
}

/** A reference's box, and its name in the lines it is written in. */
export interface SeqRefBox extends SeqNoteBox {
  lines: readonly string[];
}

export interface SequenceRows {
  /** y of each message row, in message order. */
  y: readonly number[];
  /** Where the lifelines end that nothing ends sooner. */
  end: number;
  /** Note id → where it stands. */
  notes: ReadonlyMap<string, SeqNoteBox>;
  /** Participant id → its box, at the top or part way down, and the end of its lifeline. */
  heads: ReadonlyMap<string, SeqHeadBox>;
  /** Message id → the box of a reference to another sequence. */
  refs: ReadonlyMap<string, SeqRefBox>;
  /** Message id → its words, where the box it makes leaves them less than one line. */
  lines: ReadonlyMap<string, readonly string[]>;
  /** Message id → how far short of its receiver's lifeline it ends: at the box it makes, or the cross that ends it. */
  stops: ReadonlyMap<string, number>;
  /** How far further up than an arrow's words each row reaches: over the box it makes, or that it is. */
  rise: readonly number[];
  /** Everything among the rows that has a height of its own: notes, boxes made part way, crosses, references. */
  blocks: readonly SeqNoteBox[];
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
/** Air between a frame's foot and the head of the one after it. */
const FRAME_GAP = 10;
/** Air between the feet of two frames, one round the other, that end at one message. */
const FOOT_STEP = 8;
/** Air over a box that stands on a row, under a frame's operator or a divider. */
const BOX_AIR = 2;
/** How far a team's pill hangs under a participant's box. */
const PILL_HANG = 8;
/** The lines a message's words may take beside the box it makes, and the height of one. */
const LINES = 3;
export const MESSAGE_LINE = 14;

type Span = readonly [from: number, to: number];

const meet = (a: Span, b: Span): boolean => a[0] < b[1] && b[0] < a[1];
const spanOf = (box: { x: number; w: number }): Span => [box.x, box.x + box.w];
const bottomOf = (box: SeqBox): number => box.y + box.h;

/** How many messages a sequence has. A reference to another sequence isn't one. */
export const messageCount = (t: SequenceTemplate): number => t.messages.filter((m) => m.style !== "ref").length;

/** What each message is numbered when the diagram numbers them. A reference isn't one of them: nothing is sent. */
export function messageNumbers(t: SequenceTemplate): ReadonlyMap<string, number> {
  const out = new Map<string, number>();
  if (t.meta?.autonumber === true) for (const m of t.messages) if (m.style !== "ref") out.set(m.id, out.size + 1);
  return out;
}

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

/** How many frames inside this one end at its last message too. Each of them ends a little above the one round it. */
function feetUnder(t: SequenceTemplate, frag: SeqFragment, index: Map<string, number>): number {
  const rows = fragmentRows(t, index);
  const own = rows.get(frag.id);
  if (!own) return 0;
  const all = t.fragments ?? [];
  const mine = all.findIndex((f) => f.id === frag.id);
  return all.filter((other, i) => {
    const o = rows.get(other.id);
    return other.id !== frag.id && !!o && o.to === own.to && (o.from > own.from || (o.from === own.from && i > mine));
  }).length;
}

/** The line a branch's divider runs along: over its first message, and over the heads of the frames that start there. */
export function dividerY(t: SequenceTemplate, at: string, rows: SequenceRows): number | null {
  const index = indexOf(t);
  const row = index.get(at);
  if (row === undefined) return null;
  const starting = [...fragmentRows(t, index).values()].filter((f) => f.from === row).length;
  return rows.y[row]! - rows.rise[row]! - DIVIDER_RISE - starting * FRAG_HEAD_H;
}

/** What each row needs over the even grid, for the heads that stand above it. */
function headRoom(t: SequenceTemplate, index: Map<string, number>, rise: readonly number[]): number[] {
  const frames = [...fragmentRows(t, index).values()];
  const branches = new Set((t.fragments ?? []).flatMap((f) => (f.elses ?? []).map((e) => index.get(e.at))));
  return t.messages.map((_, i) => {
    const starting = frames.filter((f) => f.from === i).length;
    const heads = starting ? (starting - 1 + (branches.has(i) ? 1 : 0)) * FRAG_HEAD_H : 0;
    return starting || branches.has(i) ? heads + rise[i]! : 0;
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
  /** How many frames inside it end where it does. */
  under: number;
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
  return { x, w: slotX(max) + HEADER_W + FRAG_PAD_X + inset - x, from, to, under: feetUnder(t, frag, index) };
}

const indexOf = (t: SequenceTemplate): Map<string, number> => new Map(t.messages.map((m, i) => [m.id, i]));

/** Where a frame over rows `from`..`to` ends: under the last of them, and under any note or box of theirs standing in it. */
function frameFoot(frame: FrameSpan, y: readonly number[], blocks: Iterable<SeqNoteBox>): number {
  let foot = (y[frame.to] ?? FIRST_MSG_Y) + FRAME_FOOT;
  for (const block of blocks) {
    if (block.row >= frame.from && block.row <= frame.to && meet(spanOf(frame), spanOf(block))) foot = Math.max(foot, bottomOf(block) + NOTE_AIR * 2);
  }
  return foot + frame.under * FOOT_STEP;
}

/** The columns a message is written over — its arrow, or its words where they are longer — and how far above and below its row. */
interface Ink {
  span: Span;
  head: number;
  foot: number;
}

/** Which rows make a participant, and which end one: message index → participant ids. */
function lives(t: SequenceTemplate, index: Map<string, number>): { made: Map<number, string>; ended: Map<number, string[]> } {
  const made = new Map<number, string>();
  const ended = new Map<number, string[]>();
  for (const p of t.participants) {
    const from = p.from === undefined ? undefined : index.get(p.from);
    const to = p.to === undefined ? undefined : index.get(p.to);
    if (from !== undefined) made.set(from, p.id);
    if (to !== undefined) ended.set(to, [...(ended.get(to) ?? []), p.id]);
  }
  return { made, ended };
}

/** A reference's box over the lifelines it covers, on a row at 0, and its name in lines. */
function refBox(m: SeqMessage, order: Map<string, number>): { x: number; w: number; h: number; lines: string[] } {
  const [a, b] = [order.get(m.from ?? m.to!) ?? 0, order.get(m.to ?? m.from!) ?? 0];
  const x = slotX(Math.min(a, b));
  const w = slotX(Math.max(a, b)) + HEADER_W - x;
  const lines = wrapText(m.label.trim(), REF_FONT, "sans", w - 24, 2);
  return { x, w, h: REF_TAB_H + Math.max(1, lines.length) * REF_LINE + 8, lines };
}

/** What the message that makes a participant is written over: up to its box, in as many lines as that takes. */
function makingInk(m: SeqMessage, number: string, order: Map<string, number>): Ink & { lines: string[] } {
  const to = lifelineX(order.get(m.to!) ?? 0);
  const from = m.from === null ? to - LOST_STUB - HEADER_W / 2 : lifelineX(order.get(m.from) ?? 0);
  const edge = to + (from < to ? -1 : 1) * (HEADER_W / 2);
  const lines = wrapText(`${number}${m.label}`.trim(), 11, "mono", Math.abs(edge - from) - 16, LINES, true);
  const under = (m.tech ? 1 : 0) + (m.date ? 1 : 0);
  return { span: [Math.min(from, edge), Math.max(from, edge)], head: 20 + MESSAGE_LINE * Math.max(0, lines.length - 1), foot: [8, 18, 29][under]!, lines };
}

function messageInk(m: SeqMessage, number: string, order: Map<string, number>): Ink {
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

/** Where every row, box and note of a sequence stands. */
export function sequenceRows(t: SequenceTemplate): SequenceRows {
  const order = participantOrder(t);
  const index = indexOf(t);
  const { made, ended } = lives(t, index);
  const teamed = new Set(t.participants.flatMap((p) => (p.team ? [p.id] : [])));
  const notesOf = new Map<number, SeqNote[]>();
  for (const note of t.notes ?? []) {
    const row = note.at === undefined ? -1 : (index.get(note.at) ?? 0);
    notesOf.set(row, [...(notesOf.get(row) ?? []), note]);
  }
  const frames = (t.fragments ?? []).map((frag) => {
    const span = frameSpan(t, frag, order, index);
    // Its operator tab and guard, along the top; a branch's guard, along its divider.
    const tab = approxTextWidth(frag.kind, 10, "mono") + 34;
    const heads = new Map<number, Span>([[span.from, [span.x, span.x + tab + (frag.label ? approxTextWidth(`[${frag.label}]`, 10, "mono") : 0)]]]);
    for (const branch of frag.elses ?? []) {
      const at = index.get(branch.at);
      if (at !== undefined) heads.set(at, [span.x, span.x + 8 + approxTextWidth(`[${branch.label || "else"}]`, 10, "mono")]);
    }
    return { ...span, heads };
  });

  const placed = new Map<string, SeqNoteBox>();
  const refs = new Map<string, SeqRefBox>();
  const lines = new Map<string, readonly string[]>();
  const stops = new Map<string, number>();
  /** Boxes made and lifelines ended among the rows, by participant. */
  const madeAt = new Map<string, SeqNoteBox>();
  const endAt = new Map<string, number>();
  const blocks: SeqNoteBox[] = [];
  const y: number[] = [];
  /** Stand a note at `top`, or under whatever is there already. */
  const put = (note: SeqNote, row: number, top: number) => {
    const box = { ...noteSpan(note, order), y: top, h: NOTE_H, row };
    for (let moved = true; moved; ) {
      moved = false;
      for (const other of blocks) {
        if (!meet(spanOf(box), spanOf(other)) || box.y >= bottomOf(other) + NOTE_AIR || bottomOf(box) + NOTE_AIR <= other.y) continue;
        box.y = bottomOf(other) + NOTE_AIR;
        moved = true;
      }
    }
    placed.set(note.id, box);
    blocks.push(box);
  };

  for (const note of notesOf.get(-1) ?? []) put(note, -1, HEADER_H + NOTE_RISE);

  const numbers = messageNumbers(t);
  const boxes = new Map(t.messages.flatMap((m, i) => (m.style === "ref" ? [[i, refBox(m, order)] as const] : [])));
  const rise = t.messages.map((_, i) => (made.has(i) ? HEADER_H / 2 : boxes.has(i) ? boxes.get(i)!.h / 2 : 0) + (made.has(i) || boxes.has(i) ? BOX_AIR : 0));
  const room = headRoom(t, index, rise);
  let above: Ink | undefined;
  t.messages.forEach((m, i) => {
    let at = (i ? y[i - 1]! + ROW_HEIGHT : FIRST_MSG_Y) + room[i]!;
    const number = numbers.has(m.id) ? `${numbers.get(m.id)}. ` : "";
    const ref = boxes.get(i);
    const maker = made.has(i) ? makingInk(m, number, order) : undefined;
    const ink: Ink = ref ? { span: spanOf(ref), head: ref.h / 2, foot: ref.h / 2 } : (maker ?? messageInk(m, number, order));
    // The box this row makes, as wide as any participant's.
    const box: Span | undefined = maker ? [lifelineX(order.get(m.to!) ?? 0) - HEADER_W / 2, lifelineX(order.get(m.to!) ?? 0) + HEADER_W / 2] : undefined;
    for (const block of blocks) {
      if (meet(ink.span, spanOf(block))) at = Math.max(at, bottomOf(block) + NOTE_AIR + ink.head);
      if (box && meet(box, spanOf(block))) at = Math.max(at, bottomOf(block) + NOTE_AIR + HEADER_H / 2);
    }
    if (above && (ref || maker)) {
      if (meet(above.span, ink.span)) at = Math.max(at, y[i - 1]! + above.foot + NOTE_AIR + ink.head);
      if (box && meet(above.span, box)) at = Math.max(at, y[i - 1]! + above.foot + NOTE_AIR + HEADER_H / 2);
    }
    const starting = frames.filter((frame) => frame.from === i);
    for (const frame of frames) {
      if (frame.heads.has(i)) {
        for (const block of blocks) if (meet(spanOf(frame), spanOf(block))) at = Math.max(at, bottomOf(block) + NOTE_AIR + FRAG_HEAD_H + room[i]!);
      }
      if (frame.to === i - 1) {
        const foot = frameFoot(frame, y, blocks);
        at = Math.max(at, foot + FRAME_FOOT + room[i]!);
        if (starting.some((next) => meet(spanOf(next), spanOf(frame)))) at = Math.max(at, foot + FRAME_GAP + FRAG_HEAD_H + room[i]!);
      }
    }
    y.push(at);

    if (ref) {
      const { h, ...rest } = ref;
      const stands = { ...rest, y: at - h / 2, h, row: i };
      refs.set(m.id, stands);
      blocks.push(stands);
    }
    if (maker && box) {
      const stands = { x: box[0], y: at - HEADER_H / 2, w: HEADER_W, h: HEADER_H, row: i };
      madeAt.set(m.to!, stands);
      blocks.push(teamed.has(m.to!) ? { ...stands, h: HEADER_H + PILL_HANG } : stands);
      stops.set(m.id, HEADER_W / 2);
      if (maker.lines.length > 1) lines.set(m.id, maker.lines);
    }
    for (const gone of ended.get(i) ?? []) {
      // It ends where it is told to; having the last word, once that is said.
      const told = m.to === gone && m.from !== gone;
      const cross = at + (told ? 0 : m.from === m.to ? CROSS_DROP + 8 : CROSS_DROP);
      endAt.set(gone, cross);
      if (told) stops.set(m.id, CROSS_R + 1);
      blocks.push({ x: lifelineX(order.get(gone) ?? 0) - CROSS_R, y: cross - CROSS_R, w: CROSS_R * 2, h: CROSS_R * 2, row: i });
    }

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
  const end = Math.max(last, ...blocks.map((block) => bottomOf(block) + NOTE_AIR)) + BOTTOM_PAD;
  const heads = new Map(
    t.participants.map((p, i): [string, SeqHeadBox] => {
      const stands = madeAt.get(p.id) ?? { x: slotX(i), y: 0, w: HEADER_W, h: HEADER_H, row: -1 };
      const stop = endAt.get(p.id);
      return [p.id, { ...stands, lifeEnd: stop ?? end, ended: stop !== undefined }];
    }),
  );
  return { y, end, notes: placed, heads, refs, lines, stops, rise, blocks };
}

/** A fragment's frame box: the columns its messages touch, its message rows and the label tab above them. */
export function fragmentBox(t: SequenceTemplate, frag: SeqFragment, rows: SequenceRows = sequenceRows(t)): SeqBox {
  const frame = frameSpan(t, frag, participantOrder(t), indexOf(t));
  const y = (rows.y[frame.from] ?? FIRST_MSG_Y) - (rows.rise[frame.from] ?? 0) - FRAG_HEAD_H * (1 + headsUnder(t, frag));
  return { x: frame.x, y, w: frame.w, h: frameFoot(frame, rows.y, rows.blocks) - y };
}

/** The boxes made part way that stand in a frame, from its corner: a frame's wash leaves them clear. */
export function madeInside(box: SeqBox, rows: SequenceRows): SeqBox[] {
  return [...rows.heads.values()]
    .filter((h) => h.row >= 0 && meet(spanOf(h), spanOf(box)) && h.y < bottomOf(box) && box.y < bottomOf(h))
    .map((h) => ({ x: h.x - box.x, y: h.y - box.y, w: h.w, h: h.h }));
}

/**
 * The rows this frame, let go at `box`, is over: the exact inverse of
 * {@link fragmentBox}, so letting one go where it was changes nothing.
 */
export function fragmentRowsAt(t: SequenceTemplate, frag: SeqFragment, box: SeqBox, rows: SequenceRows = sequenceRows(t)): { from: number; to: number } {
  const own = frameSpan(t, frag, participantOrder(t), indexOf(t));
  const from = messageRowAt(
    box.y + FRAG_HEAD_H * (1 + headsUnder(t, frag)),
    rows.y.map((y, i) => y - rows.rise[i]!),
  );
  // Only where it ends now are there others known to end with it.
  const feet = rows.y.slice(from).map((_y, i) => frameFoot({ x: box.x, w: box.w, from, to: from + i, under: from + i === own.to ? own.under : 0 }, rows.y, rows.blocks));
  return { from, to: from + messageRowAt(bottomOf(box), feet) };
}

/** Where a bar on this participant's lifeline starts and ends, for each row it could: never over its box, never past its cross. */
function barReachAt(t: SequenceTemplate, participant: string, rows: SequenceRows): { top: (row: number) => number; bottom: (row: number) => number; from: number; to: number } {
  const head = rows.heads.get(participant);
  const own = t.participants.find((p) => p.id === participant);
  const index = indexOf(t);
  const box = head && head.row >= 0 ? bottomOf(head) : Number.NEGATIVE_INFINITY;
  const stop = head?.ended ? head.lifeEnd : Number.POSITIVE_INFINITY;
  return {
    top: (row) => Math.max((rows.y[row] ?? FIRST_MSG_Y) - BAR_OVERHANG, box),
    bottom: (row) => Math.min((rows.y[row] ?? FIRST_MSG_Y) + BAR_OVERHANG, stop),
    from: Math.max(0, head?.row ?? 0),
    to: own?.to === undefined ? rows.y.length - 1 : (index.get(own.to) ?? rows.y.length - 1),
  };
}

/** An activation bar's absolute box, derived from its anchored message rows. */
export function activationBox(t: SequenceTemplate, act: SeqActivation, rows: SequenceRows = sequenceRows(t)): SeqBox {
  const order = participantOrder(t).get(act.participant) ?? 0;
  const index = indexOf(t);
  const fromIdx = index.get(act.from) ?? 0;
  const toIdx = act.to !== undefined ? (index.get(act.to) ?? fromIdx) : undefined;
  const reach = barReachAt(t, act.participant, rows);
  const head = rows.heads.get(act.participant);
  const top = reach.top(fromIdx);
  const bottom = toIdx !== undefined ? reach.bottom(toIdx) : head?.ended ? head.lifeEnd : rows.end - ROW_HEIGHT / 2;
  return { x: lifelineX(order) - BAR_W / 2, y: top, w: BAR_W, h: Math.max(MIN_BAR_H / 2, bottom - top) };
}

/**
 * The rows a bar let go from `top` to `bottom` on this lifeline runs between:
 * the inverse of {@link activationBox}, and never before the participant is
 * made or after it is gone.
 */
export function activationRowsAt(t: SequenceTemplate, participant: string, top: number, bottom: number, rows: SequenceRows = sequenceRows(t)): { from: number; to: number } {
  const reach = barReachAt(t, participant, rows);
  const nearest = (first: number, wanted: number, at: (row: number) => number): number => {
    let best = first;
    for (let row = first; row <= reach.to; row++) if (Math.abs(at(row) - wanted) <= Math.abs(at(best) - wanted)) best = row;
    return best;
  };
  const from = nearest(reach.from, top, reach.top);
  return { from, to: nearest(from, bottom, reach.bottom) };
}
