/**
 * sequence-layout.ts — the coordinate model of a sequence diagram.
 *
 * Pure numeric helpers shared by the editor, the adapters, and the image
 * exporter, so a message row or a lifeline sits at the same y everywhere.
 *
 * The document stores NO coordinates: participant column = array order,
 * message time = array order. These helpers translate order to geometry
 * (`slotX`, `rowY`) and geometry back to order (`messageRowAt`) — the round
 * trip is exact, which is what makes the editor's inverse adapter total.
 * `rowY` is the even grid rows stand on; sequence-rows.ts says where they stand
 * once notes have the room they need.
 */

// ── Constants ────────────────────────────────────────────────────────────────

/** Left margin before the first participant column. */
export const MARGIN_X = 60;
/** Distance between participant column origins. */
export const COLUMN_SPACING = 200;
/** Participant header box. */
export const HEADER_W = 160;
export const HEADER_H = 48;
/** y of the first message row. */
export const FIRST_MSG_Y = 128;
/** Vertical distance between message rows. */
export const ROW_HEIGHT = 44;
/** Activation bar width, and how far a bar overhangs its first/last row. */
export const BAR_W = 12;
export const BAR_OVERHANG = 12;
export const MIN_BAR_H = 24;
/** Horizontal padding a fragment frame adds around its covered columns. */
export const FRAG_PAD_X = 24;
/** Height of a fragment's label tab row above its first covered message. */
export const FRAG_HEAD_H = 26;
/** Space below the last row before lifelines end. */
export const BOTTOM_PAD = 64;
/** Horizontal extent of a self-message loop to the right of the lifeline. */
export const SELF_LOOP_W = 56;
/** Radius of the dot a lost or found message ends or starts in. */
export const LOST_DOT_R = 4;
/** Half the width of the cross a participant ends at. */
export const CROSS_R = 7;
/** How far under the last message it sends a participant's cross stands. */
export const CROSS_DROP = 16;
/** The tab in a reference's corner, that says it is one. */
export const REF_TAB_W = 34;
export const REF_TAB_H = 17;
/** The words of a reference, and the height each line of them takes. */
export const REF_FONT = 12;
export const REF_LINE = 15;

// ── Order ↔ geometry ─────────────────────────────────────────────────────────

/** Left edge of the participant header in column `order`. */
export const slotX = (order: number): number => MARGIN_X + order * COLUMN_SPACING;

/** The lifeline's x — centre of the participant column. */
export const lifelineX = (order: number): number => slotX(order) + HEADER_W / 2;

/** y of message row `index` on the even grid: where it stands unless a note above it needs room (`sequenceRows`). */
export const rowY = (index: number): number => FIRST_MSG_Y + index * ROW_HEIGHT;

/** Whether an activation bar from `top` down `height` is on its lifeline at a message row's `y`. */
export const barCoversRow = (top: number, height: number, y: number): boolean => y >= top && y <= top + height;

/**
 * How far from its lifeline a message meets a participant: at the edge of an
 * activation bar that is on the lifeline at that row, else on the lifeline
 * itself. Run to the lifeline under a bar, an arrow ends in the middle of it.
 */
export const barReach = (onBar: boolean): number => (onBar ? BAR_W / 2 : 0);

/** Nearest of the rows standing at `rows` for a y; halfway between two, the lower one. */
export const messageRowAt = (y: number, rows: readonly number[]): number =>
  rows.reduce((best, at, i) => (Math.abs(at - y) <= Math.abs(rows[best]! - y) ? i : best), 0);

/** Column order for an x — exact inverse of `slotX` at column origins. */
export const columnAt = (x: number): number =>
  Math.max(0, Math.round((x - MARGIN_X) / COLUMN_SPACING));

/**
 * Stable ascending sort by a coordinate. `Array.prototype.sort` is stable, so
 * items already in coordinate order keep their relative order — applying this
 * twice equals applying it once, which the commit path relies on.
 */
export function orderByCoordinate<T>(items: readonly T[], coord: (item: T) => number): T[] {
  return [...items].sort((a, b) => coord(a) - coord(b));
}
