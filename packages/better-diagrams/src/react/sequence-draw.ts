/**
 * sequence-draw.ts — the sequence-diagram image emitter.
 *
 * Same architecture as `emitTemplate`: one function turns the document into
 * backend-neutral draw commands, and the existing canvas/SVG backends replay
 * them — PNG, PDF, and SVG can never disagree with each other. No new DrawCmd
 * ops were needed; everything composes from path/poly/circle/text/grid.
 */
import {
  DARK_EXPORT_PALETTE,
  cardFill,
  makeSkin,
  paletteRecord,
  GRID,
  approxTextWidth,
  ellipsise,
  fileLinkPage,
  roundedRectPath,
  wrapText,
  type DrawCmd,
  type Emitted,
  type EmitOptions,
  type ExportPalette,
  type Skin,
} from "./draw";
import { resolveStudioMode } from "./theme";
import {
  activationBox,
  fragmentBox,
  participantOrder,
  type SeqMessage,
  type SequenceTemplate,
} from "../contract/sequence";
import {
  BAR_W,
  CROSS_R,
  FRAG_HEAD_H,
  HEADER_H,
  HEADER_W,
  LOST_DOT_R,
  MARGIN_X,
  REF_FONT,
  REF_LINE,
  REF_TAB_H,
  REF_TAB_W,
  SELF_LOOP_W,
  barCoversRow,
  barReach,
  lifelineX,
  slotX,
} from "../contract/sequence-layout";
import { MESSAGE_LINE, dividerY, madeInside, messageCount, messageNumbers, sequenceRows, type SequenceRows } from "../contract/sequence-rows";
import { endGlyphInset } from "../contract/geometry";
import { FILE_LINK_PREFIX, safeUrl } from "../contract/schema";
import { dateToDay, formatDiagramDate, isOverdue, laterDate, participantDates } from "../contract/timeline";

/**
 * Dates in an EXPORT always carry the year.
 *
 * On screen the year is dropped while it matches today's — a roadmap inside
 * one year should not repeat it on every row. An exported picture outlives
 * the calendar: opened next January, "Sep 30" no longer says which year, and
 * nothing in the file can tell you.
 */
const exportDate = (date: string) => formatDiagramDate(date, { year: "always" });
import { teamColor } from "./shapes";

const PAD = 48;

/** Accent per participant kind — ONE table for the editor and the exporter. */
export const SEQ_KIND_ACCENT: Record<string, string> = {
  actor: "#94a3b8",
  service: "#38bdf8",
  database: "#f59e0b",
  queue: "#a78bfa",
  external: "#64748b",
};

export function emitSequence(
  template: SequenceTemplate,
  paletteOverride: Partial<ExportPalette> = {},
  opts: EmitOptions = {},
): Emitted {
  const palette: ExportPalette = { ...DARK_EXPORT_PALETTE, ...paletteOverride };
  // The same dressing table the architecture emitter reads, so the two
  // editors' marketing exports are the one look rather than two.
  const skin = makeSkin(resolveStudioMode(opts.mode), palette, opts.gradients !== false);
  // Per-kind accents re-resolve through the palette, mirroring the editor's
  // --as-seq-* variables.
  const accents = { ...SEQ_KIND_ACCENT, ...paletteRecord(palette.seqAccents) };
  const t = template;
  const order = participantOrder(t);
  const columns = Math.max(1, t.participants.length);
  const rows = sequenceRows(t);

  // Note geometry is computed up front because it decides the image bounds —
  // a note LEFT of the first column extends past the margin, and a fixed
  // frame would clip its text off the edge.
  const noteBoxes = (t.notes ?? []).map((note) => {
    // Within the card the canvas draws: this one is only as large as its words.
    const box = rows.notes.get(note.id)!;
    const w = note.across ? box.w - 18 : 150;
    const ny = box.y + 2;
    const nx = note.across || note.side === "over" ? box.x + 9 : note.side === "left" ? box.x + box.w - w : box.x;
    const lines = wrapText(note.text, 10, "sans", w - 18, 3);
    return { note, nx, ny, w, lines, h: 14 + lines.length * 13 };
  });

  // Nor does a frame round other frames, which each make it a little wider.
  const frameBoxes = (t.fragments ?? []).map((frag) => fragmentBox(t, frag, rows));

  const minX = Math.min(MARGIN_X, ...noteBoxes.map((n) => n.nx - 10), ...frameBoxes.map((b) => b.x)) - PAD;
  const maxX =
    Math.max(
      slotX(columns - 1) + HEADER_W + SELF_LOOP_W,
      ...noteBoxes.map((n) => n.nx + n.w + 10),
      ...frameBoxes.map((b) => b.x + b.w),
    ) + PAD;
  const width = maxX - minX;
  const height = rows.end + PAD * 2;
  const cmds: DrawCmd[] = [];

  // Effective landing days for tagging, mirroring sequenceTimelineView: a
  // message is never earlier than either participant; bars, frames, and notes
  // inherit from what they anchor to.
  const pDate = participantDates(t);
  const mDate = new Map(
    t.messages.map((m) => [
      m.id,
      laterDate(
        m.date,
        laterDate(m.from ? pDate.get(m.from) : undefined, m.to ? pDate.get(m.to) : undefined),
      ),
    ]),
  );
  const dayOf = (date?: string) => (date ? dateToDay(date) : undefined);
  /** Stamp everything pushed since `start` as belonging to one element. */
  const stamp = (start: number, id: string, day?: number) => {
    for (let i = start; i < cmds.length; i++) cmds[i].tag ??= { id, ...(day !== undefined ? { day } : {}) };
  };
  /**
   * Message text, held back for the final pass — nothing may cover a label.
   * The same rule `emitTemplate` applies to a connection's name, and the same
   * rule the canvas applies by rendering every message label through
   * `EdgeLabelRenderer` (see MessageEdge). Emitted in one pass and MOVED
   * afterwards: each message's text is the contiguous tail of its commands,
   * so lifting it out costs one splice and keeps every tag with its command.
   */
  const labelCmds: DrawCmd[] = [];

  // Background + dot grid.
  cmds.push({ op: "path", d: `M ${minX} ${-PAD} h ${width} v ${height} h ${-width} Z`, fill: palette.bg });
  cmds.push({
    op: "grid",
    x: Math.floor(minX / GRID) * GRID,
    y: Math.floor(-PAD / GRID) * GRID,
    w: width + GRID,
    h: height + GRID,
    step: GRID,
    color: palette.gridDot,
  });

  // Lifelines first, then activation bars over them.
  t.participants.forEach((p, i) => {
    const lifeStart = cmds.length;
    const x = lifelineX(i);
    const { y, h, lifeEnd } = rows.heads.get(p.id)!;
    cmds.push({ op: "path", d: `M ${x} ${y + h} V ${lifeEnd}`, stroke: palette.border, strokeWidth: 1.2, dash: [6, 5] });
    stamp(lifeStart, `participant:${p.id}`, dayOf(pDate.get(p.id)));
  });
  // Where each bar is, for the messages: one that meets a bar stops at its edge.
  const bars: Array<{ participant: string; top: number; height: number }> = [];
  for (const act of t.activations ?? []) {
    const actStart = cmds.length;
    const box = activationBox(t, act, rows);
    bars.push({ participant: act.participant, top: box.y, height: box.h });
    const accent = accents[t.participants.find((p) => p.id === act.participant)?.kind ?? "service"];
    cmds.push({
      op: "path",
      d: roundedRectPath(box.x, box.y, BAR_W, box.h, 3),
      fill: palette.surface,
    });
    cmds.push({
      op: "path",
      d: roundedRectPath(box.x, box.y, BAR_W, box.h, 3),
      fill: accent,
      fillAlpha: 0.25,
      stroke: accent,
      strokeAlpha: 0.7,
      strokeWidth: 1.2,
    });
    stamp(actStart, `activation:${act.id}`, dayOf(laterDate(pDate.get(act.participant), mDate.get(act.from))));
  }

  // Participant headers (drawn after lifelines so they sit on top).
  t.participants.forEach((p, i) => {
    const headStart = cmds.length;
    const x = slotX(i);
    const top = rows.heads.get(p.id)!.y;
    const accent = accents[p.kind] ?? palette.textDim;
    // The same lifecycle conventions the architecture emitter applies — the
    // editor's participant headers carry them, and an export that dropped
    // them would be the canvas/export drift this file exists to prevent.
    const status = p.status;
    const statusDash =
      status === "proposed"
        ? [2, 3]
        : status === "planned"
          ? [6, 5]
          : status === "stubbed"
            ? [10, 4]
            : undefined;
    const dim =
      status === "deprecated"
        ? 0.55
        : status === "retired"
          ? 0.4
          : status === "dark"
            ? 0.65
            : status === "stubbed"
              ? 0.85
              : 1;
    const headRect = roundedRectPath(x, top, HEADER_W, HEADER_H, skin.radius);
    const paint = skin.card(accent, { x, y: top, width: HEADER_W, height: HEADER_H });
    cmds.push({
      op: "path",
      d: headRect,
      fill: palette.surface,
      ...(paint.shadow && dim >= 1 ? { shadow: paint.shadow } : {}),
    });
    cmds.push({
      op: "path",
      d: headRect,
      ...cardFill(paint, accent, 0.08, dim),
      stroke: paint.stroke,
      strokeAlpha: (skin.marketing ? 1 : 0.5) * dim,
      strokeWidth: paint.strokeWidth,
      ...(statusDash ? { dash: statusDash } : {}),
    });
    if (status === "dark") {
      // Black/white hazard tape, undimmed — the warning is the point.
      cmds.push({ op: "path", d: headRect, stroke: "#020617", strokeWidth: 2.5 });
      cmds.push({ op: "path", d: headRect, stroke: "#f8fafc", strokeWidth: 1.8, dash: [6, 6] });
    }
    if (p.kind === "actor") {
      // Small stick-figure glyph beside the label.
      const cx = x + 20;
      cmds.push({ op: "circle", cx, cy: top + 14, r: 5, fill: accent, stroke: palette.surface, strokeWidth: 1 });
      cmds.push({ op: "path", d: `M ${cx} ${top + 19} V ${top + 31} M ${cx - 7} ${top + 24} H ${cx + 7} M ${cx} ${top + 31} L ${cx - 6} ${top + 40} M ${cx} ${top + 31} L ${cx + 6} ${top + 40}`, stroke: accent, strokeWidth: 1.6, round: true });
    }
    const textX = p.kind === "actor" ? x + 36 : x + 12;
    const textW = HEADER_W - (textX - x) - 10;
    // The date rides on the kind eyebrow, exactly where the editor's header
    // puts its chip — the header box is fixed-height, so it cannot stack.
    // The eyebrow as coloured segments: the status token wears deprecated's
    // salmon, the date token wears overdue's amber, everything else the kind
    // accent. One mechanism instead of a branch per special case; the last
    // segment absorbs the ellipsis.
    // Marketing tucks the KIND away here too — the eyebrow keeps only what
    // the header does not already say (`.as-root--marketing .as-seq-head__kind`).
    const segments: Array<{ text: string; color: string }> = skin.marketing
      ? []
      : [{ text: p.kind.toUpperCase(), color: accent }];
    const sep = (text: string) => (segments.length ? ` · ${text}` : text);
    if (p.status) {
      segments.push({
        text: sep(p.status.toUpperCase()),
        color: p.status === "deprecated" ? (palette.warn ?? "#fa8072") : accent,
      });
    }
    if (p.date) {
      segments.push({
        text: sep(exportDate(p.date)),
        color: isOverdue(p.date, p.status) ? (palette.overdue ?? "#f59e0b") : accent,
      });
    }
    let segX = textX;
    segments.forEach((seg, si) => {
      const remaining = Math.max(0, textW - (segX - textX));
      const text = si === segments.length - 1 ? ellipsise(seg.text, 8, skin.chipFont, remaining) : seg.text;
      cmds.push({ op: "text", x: segX, y: top + 20, text, size: 8, font: skin.chipFont, ...(skin.marketing ? { weight: 600 } : {}), color: seg.color, alpha: 0.85 });
      segX += approxTextWidth(text, 8, skin.chipFont);
    });
    // With the eyebrow empty the name is the only line, so it centres in the
    // fixed header instead of sitting under a row that is not there.
    const nameY = top + (segments.length ? 36 : HEADER_H / 2 + 5);
    // 13 → 15, the step `.as-root--marketing .as-seq-head__label` takes. It
    // stops there rather than at the card title's 16 for the same reason it
    // does on screen: the header is a fixed box and 15 fills it exactly.
    const nameSize = skin.marketing ? 15 : 13;
    cmds.push({ op: "text", x: textX, y: nameY, text: ellipsise(p.label, nameSize, "sans", textW), size: nameSize, font: "sans", weight: 600, color: palette.text });
    if (p.team) {
      const c = teamColor(p.team);
      const pillW = approxTextWidth(p.team, 9, skin.chipFont) + 14;
      const px = x + HEADER_W - pillW - 6;
      const d = roundedRectPath(px, top + HEADER_H - 8, pillW, 16, 8);
      cmds.push({ op: "path", d, fill: palette.surface });
      cmds.push({ op: "path", d, fill: c, fillAlpha: 0.14, stroke: c, strokeAlpha: 0.55, strokeWidth: 1 });
      cmds.push({ op: "text", x: px + 7, y: top + HEADER_H + 3.5, text: p.team, size: 9, font: skin.chipFont, weight: 600, color: c });
    }
    stamp(headStart, `participant:${p.id}`, dayOf(pDate.get(p.id)));
  });

  // Frames next, over the bars: the order the canvas paints in (lifelines and
  // headers at zIndex 500, bars 600, frames 650, notes 700, messages 800).
  // Painted first, a frame lost its guard to any bar running through its top
  // left corner, and the shipped example's "[retry ×3]" read "[retry  3]".
  for (const frag of t.fragments ?? []) {
    const fragStart = cmds.length;
    const box = fragmentBox(t, frag, rows);
    const edge = { stroke: palette.border, strokeWidth: 1.2 };
    const frame = roundedRectPath(box.x, box.y, box.w, box.h, 6);
    const inside = madeInside(box, rows);
    // The other way round from the frame, so that the wash has a hole for each box made in it.
    const holes = inside.map(({ x, y, w, h }) => `M ${box.x + x} ${box.y + y} v ${h} h ${w} v ${-h} Z`).join(" ");
    cmds.push({ op: "path", d: holes ? `${frame} ${holes}` : frame, fill: palette.surface2, fillAlpha: 0.25, ...(holes ? {} : edge) });
    if (holes) cmds.push({ op: "path", d: frame, ...edge });
    // Pentagon operator tab.
    const tabW = approxTextWidth(frag.kind, 10, "mono") + 26;
    cmds.push({
      op: "path",
      d: `M ${box.x} ${box.y} h ${tabW} v ${FRAG_HEAD_H - 9} l -9 9 h ${-(tabW - 9)} Z`,
      fill: palette.surface2,
      stroke: palette.border,
      strokeWidth: 1,
    });
    cmds.push({ op: "text", x: box.x + 8, y: box.y + 14, text: frag.kind, size: 10, font: "mono", weight: 700, color: palette.text });
    // A guard runs on over whatever stands in its frame's corner, so it wears
    // a halo of the page: a bar's border through the letters reads as one more.
    const guard = (x: number, y: number, text: string) =>
      cmds.push({ op: "text", x, y, text: `[${text}]`, size: 10, font: "mono", color: palette.textDim, halo: { color: palette.bg, width: 3 } });
    if (frag.label) guard(box.x + tabW + 8, box.y + 14, frag.label);
    // Branch dividers.
    for (const branch of frag.elses ?? []) {
      const y = dividerY(t, branch.at, rows);
      if (y === null) continue;
      cmds.push({ op: "path", d: `M ${box.x} ${y} h ${box.w}`, stroke: palette.border, strokeWidth: 1, dash: [5, 4] });
      guard(box.x + 8, y + 13, branch.label || "else");
    }
    stamp(fragStart, `fragment:${frag.id}`, dayOf(laterDate(mDate.get(frag.from), mDate.get(frag.to))));
  }

  // The cross a participant ends at, over the foot of any bar it had.
  t.participants.forEach((p, i) => {
    const { lifeEnd, ended } = rows.heads.get(p.id)!;
    if (!ended) return;
    const start = cmds.length;
    const [x, r] = [lifelineX(i), CROSS_R];
    cmds.push({ op: "path", d: `M ${x - r} ${lifeEnd - r} L ${x + r} ${lifeEnd + r} M ${x + r} ${lifeEnd - r} L ${x - r} ${lifeEnd + r}`, stroke: palette.textDim, strokeWidth: 2, round: true });
    stamp(start, `ending:${p.id}`, dayOf(laterDate(pDate.get(p.id), mDate.get(p.to!))));
  });

  // Notes — BEFORE the messages, because that is the order the canvas paints
  // them in (a note node sits at zIndex 700, a message edge at 800). A note
  // drawn last covered the arrow running through it, which is the one thing
  // an export may not disagree with the screen about.
  for (const { note, nx, ny, w, lines, h } of noteBoxes) {
    const noteStart = cmds.length;
    // Dog-eared note card.
    cmds.push({
      op: "path",
      d: `M ${nx} ${ny} h ${w - 10} l 10 10 v ${h - 10} h ${-w} Z`,
      fill: palette.surface2,
      fillAlpha: 0.9,
      stroke: palette.border,
      strokeWidth: 1,
    });
    cmds.push({ op: "path", d: `M ${nx + w - 10} ${ny} v 10 h 10`, stroke: palette.border, strokeWidth: 1 });
    lines.forEach((line, li) =>
      cmds.push({ op: "text", x: nx + 9, y: ny + 16 + li * 13, text: line, size: 10, font: "sans", color: palette.textDim }),
    );
    stamp(noteStart, `note:${note.id}`, dayOf(pDate.get(note.participant)));
  }

  // Messages.
  const numbers = messageNumbers(t);
  t.messages.forEach((m, i) => {
    const msgStart = cmds.length;
    const y = rows.y[i]!;
    if (m.style === "ref") {
      const textStart = pushRef(cmds, palette, skin, rows, m, opts.links === true);
      stamp(msgStart, `message:${m.id}`, dayOf(mDate.get(m.id)));
      labelCmds.push(...cmds.splice(textStart));
      return;
    }
    const dash = m.style === "sync" ? undefined : m.style === "async" ? [7, 5] : [4, 4];
    const onBar = (participant: string | null) =>
      participant !== null && bars.some((bar) => bar.participant === participant && barCoversRow(bar.top, bar.height, y));
    const textStart = pushMessage(cmds, palette, skin, order, m, numbers.get(m.id), y, dash, onBar, rows);
    // Stamp BEFORE the splice, so the text carries this message's tag into the
    // final pass — the HTML player scrubs both runs as one element.
    stamp(msgStart, `message:${m.id}`, dayOf(mDate.get(m.id)));
    labelCmds.push(...cmds.splice(textStart));
  });

  // Then every message label, over all of it. A row drawn later must never
  // bury the row above it, and a note must never bury the arrow it annotates.
  // Only the diagram's own chrome (title, version tag) paints after this.
  cmds.push(...labelCmds);

  // Title + version tag, matching emitTemplate's corners.
  if (t.meta?.title) {
    cmds.push({ op: "text", x: minX + 10, y: -PAD + 24, text: String(t.meta.title), size: 15, font: "sans", weight: 700, color: palette.text });
    cmds.push({
      op: "text",
      x: minX + 10,
      y: -PAD + 40,
      text: `${t.participants.length} participants · ${messageCount(t)} messages`,
      size: 10,
      font: "mono",
      color: palette.textFaint,
    });
  }
  if (t.meta?.versionTag) {
    const tag = String(t.meta.versionTag);
    const pos = t.meta.versionTagPosition ?? "top-left";
    const pillW = approxTextWidth(tag, 10, "mono") + 20;
    const px = pos.endsWith("left") ? minX + 10 : minX + width - pillW - 10;
    const titleOffset = pos === "top-left" && t.meta?.title ? 40 : 0;
    const py = pos.startsWith("top") ? -PAD + 10 + titleOffset : -PAD + height - 30;
    cmds.push({ op: "path", d: roundedRectPath(px, py, pillW, 20, 10), fill: palette.surface, fillAlpha: 0.92, stroke: palette.border, strokeWidth: 1 });
    cmds.push({ op: "text", x: px + 10, y: py + 14, text: tag, size: 10, font: "mono", weight: 600, color: palette.textDim });
  }

  return { cmds, width, height, originX: -minX, originY: PAD };
}

/** Where a reference goes from a picture: a page, or for `file:Name` that diagram's own, exported beside this one. */
function pageOf(m: SeqMessage): { href: string; title: string; sameTab?: true } | undefined {
  const url = safeUrl(m.url);
  if (!url) return undefined;
  if (url.slice(0, FILE_LINK_PREFIX.length).toLowerCase() !== FILE_LINK_PREFIX) return { href: url, title: url };
  const name = url.slice(FILE_LINK_PREFIX.length).trim();
  const href = fileLinkPage(name);
  return href ? { href, title: `${name} — its page, exported beside this one`, sameTab: true } : undefined;
}

/**
 * A reference to another sequence: a box over the lifelines it is about, opaque,
 * for what happens to them there is told elsewhere; `ref` in its corner, and the
 * other's name in the middle. Returns where its words begin, as `pushMessage` does.
 */
function pushRef(cmds: DrawCmd[], palette: ExportPalette, skin: Skin, rows: SequenceRows, m: SeqMessage, links: boolean): number {
  const { x, y, w, h, lines } = rows.refs.get(m.id)!;
  const d = roundedRectPath(x, y, w, h, 4);
  cmds.push({ op: "path", d, fill: palette.surface });
  cmds.push({ op: "path", d, fill: palette.surface2, fillAlpha: 0.5, stroke: palette.border, strokeWidth: 1.4 });
  cmds.push({
    op: "path",
    d: `M ${x} ${y} h ${REF_TAB_W} v ${REF_TAB_H - 7} l -7 7 h ${-(REF_TAB_W - 7)} Z`,
    fill: palette.surface2,
    stroke: palette.border,
    strokeWidth: 1,
  });
  const words = cmds.length;
  cmds.push({ op: "text", x: x + 8, y: y + 12, text: "ref", size: 10, font: "mono", weight: 700, color: palette.text });
  lines.forEach((line, i) =>
    cmds.push({ op: "text", x: x + w / 2, y: y + REF_TAB_H + 11 + i * REF_LINE, text: line, size: REF_FONT, font: "sans", weight: 600, color: palette.text, anchor: "middle" }),
  );
  const link = links ? pageOf(m) : undefined;
  if (link) {
    cmds.push({ op: "text", x: x + w - 10, y: y + 13, text: "↗", size: 11, font: "sans", color: palette.textDim, anchor: "middle" });
    cmds.push({ op: "link", x, y, w, h, r: 4, ...link });
  }
  if (m.date) cmds.push({ op: "text", x: x + w - (link ? 22 : 8), y: y + 12, text: exportDate(m.date), size: 9, font: skin.chipFont, color: palette.textDim, alpha: 0.7, anchor: "end" });
  return words;
}

/**
 * One message row: line, arrowhead(s), label, tech, optional number badge.
 *
 * Returns the index at which this message's TEXT begins. Everything from
 * there down is words, and words paint in the final pass (see `labelCmds`),
 * so the run is kept contiguous at the tail on every branch — a caller lifts
 * it out with a single splice.
 */
function pushMessage(
  cmds: DrawCmd[],
  palette: ExportPalette,
  skin: Skin,
  order: Map<string, number>,
  m: SeqMessage,
  count: number | undefined,
  y: number,
  dash: number[] | undefined,
  /** Whether an activation bar is on that participant's lifeline at this row. */
  onBar: (participant: string | null) => boolean,
  rows: SequenceRows,
): number {
  const color = palette.textDim;
  const number = count === undefined ? "" : `${count}. `;
  const labelText = `${number}${m.label}`;

  const arrowAt = (x: number, dir: 1 | -1, open: boolean, at = y) => {
    if (open) {
      cmds.push({ op: "path", d: `M ${x - 9 * dir} ${at - 4.5} L ${x} ${at} L ${x - 9 * dir} ${at + 4.5}`, stroke: color, strokeWidth: 1.6, round: true });
    } else {
      // Drawn back from its point, like the chevron: the point is where the message arrives.
      cmds.push({ op: "poly", points: "-9,-4.5 0,0 -9,4.5", fill: color, tx: x, ty: at, rotateDeg: dir === 1 ? 0 : 180 });
    }
  };
  const open = m.style !== "sync";
  // A filled head takes over from the line short of its point: run to the
  // point, the line is wider than the point and shows past it.
  const stop = open ? 0 : endGlyphInset("arrow");

  // Self-message: a rectangular loop out to the right of the lifeline and back.
  if (m.from !== null && m.from === m.to) {
    const life = lifelineX(order.get(m.from) ?? 0);
    const bar = onBar(m.from);
    // It leaves and comes back where the participant is: a bar's edge, else the lifeline.
    const from = life + barReach(bar);
    const out = life + BAR_W / 2 + SELF_LOOP_W - 14 - from;
    cmds.push({
      op: "path",
      d: `M ${from} ${y - 10} h ${out} v 20 h ${-(out - stop)}`,
      stroke: color,
      strokeWidth: 1.6,
      dash,
    });
    // The head is on the line coming back, ten below the row. A chevron's point
    // sits a pixel off a bar, clear of its border; a filled head's touches it.
    arrowAt(from + (open && bar ? 1 : 0), -1, open, y + 10);
    // The words stay where a bar would leave them, bar or none.
    const x = life + BAR_W / 2;
    const selfTextStart = cmds.length;
    cmds.push({ op: "text", x: x + 12, y: y - 16, text: labelText, size: skin.labelSize, font: skin.labelFont, ...(skin.marketing ? { weight: 500 } : {}), color: skin.labelColor, knockout: { color: palette.bg, padX: 4, height: 15 } });
    const selfTech = m.tech && skin.edgeTech;
    if (selfTech) cmds.push({ op: "text", x: x + 12, y: y + 26, text: `[${m.tech}]`, size: 9, font: "mono", color: palette.textDim, alpha: 0.8 });
    if (m.date) {
      cmds.push({ op: "text", x: x + 12, y: y + (selfTech ? 37 : 26), text: exportDate(m.date), size: 9, font: skin.chipFont, color: palette.textDim, alpha: 0.7 });
    }
    return selfTextStart;
  }

  // Lost/found: a stub from/to a filled dot in the environment.
  const STUB = 90;
  const fromX = m.from !== null ? lifelineX(order.get(m.from) ?? 0) : null;
  const toX = m.to !== null ? lifelineX(order.get(m.to) ?? 0) : null;
  /** How far short of the lifeline it ends: at the box it makes, or a cross. */
  const stopAt = rows.stops.get(m.id);
  const x1 = fromX ?? (toX! > 0 ? toX! - STUB - (stopAt ?? 0) : toX! + STUB);
  const x2 = toX ?? (fromX! > 0 ? fromX! + STUB : fromX! - STUB);

  const dir = x2 > x1 ? 1 : -1;
  // The line leaves the edge of a bar its sender is in. The head's point is on
  // the lifeline, at the near edge of a bar that is on it, or at the near edge
  // of a lost message's dot.
  const start = x1 + barReach(onBar(m.from)) * dir;
  const toBar = onBar(m.to);
  // A chevron's point sits a pixel off a bar, as on a message to itself.
  const tip = x2 - (m.to === null ? LOST_DOT_R : (stopAt ?? barReach(toBar) + (open && toBar ? 1 : 0))) * dir;
  const end = open ? (m.to === null ? x2 : tip) : tip - stop * dir;
  cmds.push({ op: "path", d: `M ${start} ${y} H ${end}`, stroke: color, strokeWidth: 1.6, dash });
  arrowAt(tip, dir, open);
  if (m.from === null) cmds.push({ op: "circle", cx: x1, cy: y, r: LOST_DOT_R, fill: color });
  if (m.to === null) cmds.push({ op: "circle", cx: x2, cy: y, r: LOST_DOT_R, fill: color });

  // Words stand over the line there is: up to the box it makes, in lines when that is short.
  const making = stopAt === HEADER_W / 2;
  const midX = making ? (x1 + tip) / 2 : (x1 + x2) / 2;
  const textStart = cmds.length;
  const said = rows.lines.get(m.id) ?? [labelText];
  // Between two columns side by side there is nothing for a plate to keep off
  // the words, and it would bite into the sender's bar and the box's glow.
  const beside = making && fromX !== null && Math.abs((order.get(m.from!) ?? 0) - (order.get(m.to!) ?? 0)) === 1;
  if (labelText.trim()) {
    for (const [i, line] of said.entries()) cmds.push({ op: "text", x: midX, y: y - 6 - (said.length - 1 - i) * MESSAGE_LINE, text: line, size: skin.labelSize, font: skin.labelFont, ...(skin.marketing ? { weight: 500 } : {}), color: skin.labelColor, anchor: "middle", ...(beside ? {} : { knockout: { color: palette.bg, padX: 4, height: i ? MESSAGE_LINE - 1 : 15 } }) });
  }
  if (m.tech && skin.edgeTech) {
    cmds.push({ op: "text", x: midX, y: y + 13, text: `[${m.tech}]`, size: 9, font: "mono", color: palette.textDim, alpha: 0.8, anchor: "middle", knockout: { color: palette.bg, padX: 3, height: 11 } });
  }
  if (m.date) {
    cmds.push({ op: "text", x: midX, y: y + (m.tech ? 24 : 13), text: exportDate(m.date), size: 9, font: "mono", color: palette.textDim, alpha: 0.7, anchor: "middle", knockout: { color: palette.bg, padX: 3, height: 11 } });
  }
  return textStart;
}
