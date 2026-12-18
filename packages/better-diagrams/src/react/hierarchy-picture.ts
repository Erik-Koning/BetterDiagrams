/**
 * hierarchy-picture.ts — a level's hierarchy, drawn without a browser.
 *
 * The hierarchy view (`HierarchyCanvas`) is a React Flow of HTML boxes; a
 * page with no React in it — the interactive HTML export — draws the same
 * view out of the commands every other picture is drawn with (draw.ts), so
 * its SVG backend, its fonts and its colours are the ones the diagram is
 * drawn in, and the page's search, paths and timeline find each element by
 * the tag the diagram gives it (`node:<id>`, `edge:<id>`).
 *
 * The sizes and paints are the stylesheet's (`.as-hier__*` in styles.css),
 * resolved against the export palette rather than CSS variables. The helpers
 * the canvas shares with it live here too, so the page builder never loads
 * the canvas.
 */
import { ACTOR_KIND } from "../contract/c4";
import type { HierarchyCell, HierarchyLink, HierarchyView } from "../contract/hierarchy";
import { GHOST_EDGE_PREFIX, GHOST_NODE_PREFIX, type DiagramTemplate } from "../contract/schema";
import { approxTextWidth, ellipsise, titleWidthBound, wrapText } from "../contract/text";
import { dateToDay, effectiveNodeDates, laterDate } from "../contract/timeline";
import { DARK_EXPORT_PALETTE, GRID, mix, paletteRecord, roundedRectPath, type DrawCmd, type DrawTag, type Emitted, type ExportPalette } from "./draw";
import { iconArt, kindDef, type IconArt, type ResolvedRegistry } from "./registry-types";

/** The kinds a registry draws as a person: who stands beside the hierarchy rather than in it. */
export function actorKindsOf(registry: ResolvedRegistry): string[] {
  const kinds = new Set<string>([ACTOR_KIND]);
  for (const [kind, def] of Object.entries(registry.nodeKinds)) if (def.shape === "person") kinds.add(kind);
  return [...kinds];
}

/** What a reading of a level left out, in words — or null when it left nothing out. */
export function hierarchyLeftOut(view: Pick<HierarchyView, "hidden">): string | null {
  const { notes, unconnected, folded, edges, outside = [] } = view.hidden;
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const parts: string[] = [];
  if (folded) parts.push(`${folded} folded away`);
  if (unconnected.length) parts.push(`${unconnected.length} not connected`);
  if (notes.length) parts.push(count(notes.length, "note", "notes"));
  if (edges.length) parts.push(count(edges.length, "line", "lines"));
  if (outside.length) parts.push(`${outside.length} more outside`);
  return parts.length ? parts.join(" · ") : null;
}

/** A link's path: straight, bent with its corners rounded, or bowed. */
export function hierarchyLinkPath(link: Pick<HierarchyLink, "points" | "curve">): string {
  const points = link.points;
  if (points.length < 2) return "";
  if (link.curve && points.length === 3) {
    return `M${points[0][0]},${points[0][1]} Q${points[1][0]},${points[1][1]} ${points[2][0]},${points[2][1]}`;
  }
  let path = `M${points[0][0]},${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i - 1];
    const [x, y] = points[i];
    const [nx, ny] = points[i + 1];
    const before = Math.hypot(x - px, y - py);
    const after = Math.hypot(nx - x, ny - y);
    const radius = Math.min(8, before / 2, after / 2);
    if (radius < 1) {
      path += ` L${x},${y}`;
      continue;
    }
    const ax = x + ((px - x) / before) * radius;
    const ay = y + ((py - y) / before) * radius;
    const bx = x + ((nx - x) / after) * radius;
    const by = y + ((ny - y) / after) * radius;
    path += ` L${ax},${ay} Q${x},${y} ${bx},${by}`;
  }
  const last = points[points.length - 1];
  return `${path} L${last[0]},${last[1]}`;
}

// What a cell's text is set in, from styles.css: `.as-hier__name`,
// `.as-hier__desc`, the gap between them, and the cell's padding and outline,
// plain and grown tall.
const NAME_SIZE = 13;
const NAME_LINE = NAME_SIZE * 1.35;
const DESC_SIZE = 11;
const DESC_LINE = DESC_SIZE * 1.3;
const TEXT_GAP = 2;
const CELL_INSET = 12 + 2;
const TALL_INSET = 22 + 2;
/** A cell this tall has grown down beside a longer branch, and reads from its top (`.as-hier__cell--tall`). */
const TALL_CELL = 84;

/**
 * How many lines a cell's name and its description wrap to: as many as the
 * cell's height holds, with a line kept back for a description it has. A name
 * too long for its cell wraps onto the lines there is room for and trails off
 * only on the last; the description takes what the name (as wide as it is
 * measured to be at `textWidth`) leaves.
 */
export function hierarchyCellLines(
  height: number,
  tall: boolean,
  name: string,
  description: string,
  textWidth: number,
): { name: number; desc: number } {
  const room = height - (tall ? TALL_INSET : CELL_INSET);
  const kept = description ? DESC_LINE + TEXT_GAP : 0;
  const most = Math.max(1, Math.floor((room - kept) / NAME_LINE));
  const needs = Math.max(1, Math.ceil(titleWidthBound(name, NAME_SIZE) / Math.max(1, textWidth)));
  const used = Math.min(most, needs);
  const desc = description ? Math.max(1, Math.floor((room - used * NAME_LINE - TEXT_GAP) / DESC_LINE)) : 0;
  return { name: most, desc };
}

// ─── The picture ─────────────────────────────────────────────────────────────

/** Room round the view, as the diagram's picture leaves room round its boxes. */
const HIER_PAD = 32;

export interface HierarchyPictureOptions {
  /**
   * The whole document the view was read from: the dates the page's timeline
   * scrubs each element by, resolved as the diagram resolves them (a member
   * lands no earlier than its frame, a line no earlier than its ends).
   */
  document?: DiagramTemplate;
  /** Pattern and gradient ids are built from it; each picture inlined in one page needs its own. */
  gridId?: string;
}

/** `color-mix(in srgb, a t, b)` where both are hex; the colour at alpha `t` where `a` isn't. */
function wash(accent: string, base: string, t: number): { fill: string; fillAlpha?: number } {
  return /^#[0-9a-f]{6}$/i.test(accent.trim()) ? { fill: mix(accent, base, t) } : { fill: accent, fillAlpha: t };
}
const ink = (accent: string, base: string, t: number) => (/^#[0-9a-f]{6}$/i.test(accent.trim()) ? mix(accent, base, t) : accent);

/**
 * A hierarchy view as draw commands: the frames, then the lines, then the
 * cells and the people, each element's commands tagged as the diagram tags
 * it — an element `node:<id>`, the level's frame `node:boundary:<id>`, an
 * element outside the level `node:ghost:<id>` (the diagram's ghost of it),
 * and a line that stands for one edge `edge:<id>` — so whatever the page does
 * to an element on the diagram it does to it here.
 */
export function emitHierarchy(
  view: HierarchyView,
  registry: ResolvedRegistry,
  paletteOverride: Partial<ExportPalette> = {},
  opts: HierarchyPictureOptions = {},
): Emitted {
  const palette: ExportPalette = { ...DARK_EXPORT_PALETTE, ...paletteOverride };
  const accents = paletteRecord(palette.nodeAccents);
  const accentOf = (cell: Pick<HierarchyCell, "color" | "kind">) =>
    cell.color || accents?.[cell.kind] || kindDef(registry, cell.kind).accent;

  // Landing days, for the page's timeline.
  const doc = opts.document;
  const nodeDates = doc ? effectiveNodeDates(doc) : new Map<string, string | undefined>();
  const edgeById = new Map((doc?.edges ?? []).map((e) => [e.id, e]));
  const nodeDay = (id: string) => {
    const date = nodeDates.get(id);
    return date ? dateToDay(date) : undefined;
  };
  const edgeDay = (id: string): number | undefined => {
    const e = edgeById.get(id);
    if (!e) return undefined;
    const date = laterDate(e.date, laterDate(nodeDates.get(e.source), nodeDates.get(e.target)));
    return date ? dateToDay(date) : undefined;
  };
  /** A line stands for several edges, and is there from the first of them. */
  const linkDay = (link: HierarchyLink): number | undefined => {
    const days = link.edgeIds.map(edgeDay);
    return days.length && days.every((d) => d !== undefined) ? Math.min(...(days as number[])) : undefined;
  };

  const cmds: DrawCmd[] = [];
  const stamp = (start: number, id: string, day?: number) => {
    const tag: DrawTag = { id, ...(day !== undefined ? { day } : {}) };
    for (let i = start; i < cmds.length; i++) cmds[i].tag ??= tag;
  };

  // The picture's extent: the view's, and anything drawn past it.
  let minX = 0;
  let minY = 0;
  let maxX = Math.max(1, view.width);
  let maxY = Math.max(1, view.height);
  for (const c of view.cells) {
    minX = Math.min(minX, c.x);
    minY = Math.min(minY, c.y);
    maxX = Math.max(maxX, c.x + c.w);
    maxY = Math.max(maxY, c.y + c.h);
  }
  for (const l of view.links) {
    for (const [x, y] of l.points) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  const width = Math.ceil(maxX - minX + HIER_PAD * 2);
  const height = Math.ceil(maxY - minY + HIER_PAD * 2);
  const left = minX - HIER_PAD;
  const top = minY - HIER_PAD;
  cmds.push({ op: "path", d: `M ${left} ${top} h ${width} v ${height} h ${-width} Z`, fill: palette.bg });
  cmds.push({
    op: "grid",
    x: Math.floor(left / GRID) * GRID,
    y: Math.floor(top / GRID) * GRID,
    w: width + GRID,
    h: height + GRID,
    step: GRID,
    color: palette.gridDot,
  });

  const icon = (art: IconArt, x: number, y: number, size: number, color: string, strokeWidth: number, alpha = 1) => {
    if (art.image) cmds.push({ op: "image", href: art.image, x, y, w: size, h: size, ...(alpha < 1 ? { alpha } : {}) });
    for (const d of art.paths ?? []) {
      cmds.push({
        op: "path",
        d,
        stroke: color,
        strokeWidth,
        ...(alpha < 1 ? { strokeAlpha: alpha } : {}),
        round: true,
        transform: { tx: x, ty: y, scale: size / 24 },
      });
    }
  };

  // ── Frames: the level's own under the groups, a group under those inside it.
  const frames = view.cells
    .filter((c) => c.role === "frame" || c.role === "boundary")
    .sort((a, b) => (a.role === "boundary" ? -1 : 0) - (b.role === "boundary" ? -1 : 0) || a.depth - b.depth);
  for (const frame of frames) {
    const start = cmds.length;
    const boundary = frame.role === "boundary";
    const accent = accentOf(frame);
    cmds.push({
      op: "path",
      d: roundedRectPath(frame.x + 0.5, frame.y + 0.5, frame.w - 1, frame.h - 1, 16),
      ...(boundary ? {} : { fill: accent, fillAlpha: 0.03 }),
      stroke: boundary ? ink(palette.textDim, palette.border, 0.24) : ink(accent, palette.border, 0.28),
      strokeWidth: 1,
      dash: [4, 3],
    });
    const span = boundary && frame.labelSpan ? frame.labelSpan : { x: 14, w: frame.w - 28 };
    const name = (frame.label.trim() || kindDef(registry, frame.kind).label).toUpperCase();
    if (span.w > 12) {
      cmds.push({
        op: "text",
        x: frame.x + span.x,
        y: frame.y + 8 + 11,
        text: ellipsise(name, 11, "sans", span.w),
        size: 11,
        font: "sans",
        weight: 600,
        color: palette.textDim,
      });
    }
    stamp(start, `node:${frame.id}`, boundary ? nodeDay(frame.id.slice(frame.id.indexOf(":") + 1)) : nodeDay(frame.id));
  }

  // ── Lines: faint, so the widths read first and the arrows second.
  const lineInk = palette.textDim;
  const headInk = ink(palette.textDim, palette.bg, 0.75);
  const LINE: Record<HierarchyLink["kind"], { alpha: number; dash?: number[] }> = {
    spine: { alpha: 0.5 },
    actor: { alpha: 0.65 },
    context: { alpha: 0.42, dash: [5, 3] },
    cross: { alpha: 0.38, dash: [4, 4] },
  };
  // The canvas's marker: a 10-unit arrow, 6.5 stroke widths across, its tip at the line's end.
  const HEAD = 0.8125;
  const head = (tip: [number, number], from: [number, number]) => {
    const angle = (Math.atan2(tip[1] - from[1], tip[0] - from[0]) * 180) / Math.PI;
    cmds.push({
      op: "poly",
      points: `${-7.5 * HEAD},${-3.5 * HEAD} ${0.5 * HEAD},0 ${-7.5 * HEAD},${3.5 * HEAD}`,
      fill: headInk,
      tx: tip[0],
      ty: tip[1],
      rotateDeg: Math.round(angle * 100) / 100,
    });
  };
  for (const link of view.links) {
    const d = hierarchyLinkPath(link);
    if (!d) continue;
    const start = cmds.length;
    const look = LINE[link.kind];
    cmds.push({ op: "path", d, stroke: lineInk, strokeAlpha: look.alpha, strokeWidth: 1.25, round: true, ...(look.dash ? { dash: look.dash } : {}) });
    const pts = link.points;
    if (link.heads !== "none") head(pts[pts.length - 1], pts[pts.length - 2]);
    if (link.heads === "both") head(pts[0], pts[1]);
    const one = link.edgeIds.length === 1 ? link.edgeIds[0] : null;
    const id = one ? `edge:${link.kind === "context" ? `${GHOST_EDGE_PREFIX}${one}` : one}` : `hlink:${link.id}`;
    stamp(start, id, linkDay(link));
  }

  // ── Cells and people.
  for (const cell of view.cells) {
    if (cell.role === "frame" || cell.role === "boundary") continue;
    const start = cmds.length;
    const def = kindDef(registry, cell.kind);
    const name = cell.label.trim() || def.label;
    const outside = cell.role === "context";
    const accent = outside ? palette.textDim : accentOf(cell);
    const hierInk = ink(accent, palette.text, 0.5);

    if (cell.role === "actor") {
      const art = iconArt(registry, cell.icon) ?? iconArt(registry, def.icon) ?? iconArt(registry, "user");
      const block = 34 + 5 + 12 * 1.3;
      const y0 = cell.y + (cell.h - block) / 2;
      // A transparent body, so the person can be pointed at and lit like a box.
      cmds.push({ op: "path", d: roundedRectPath(cell.x, cell.y, cell.w, cell.h, 12), fill: palette.bg, fillAlpha: 0 });
      if (art) icon(art, cell.x + (cell.w - 34) / 2, y0, 34, hierInk, 1.5);
      cmds.push({
        op: "text",
        x: cell.x + cell.w / 2,
        y: y0 + 34 + 5 + 12,
        text: ellipsise(name, 12, "sans", cell.w),
        size: 12,
        font: "sans",
        weight: 600,
        color: palette.text,
        anchor: "middle",
      });
      stamp(start, `node:${cell.id}`, nodeDay(cell.id));
      continue;
    }

    const status = cell.status ?? "";
    const faded = status === "deprecated" || status === "retired" ? 0.55 : 1;
    const dashed = cell.role === "loose" || status === "proposed" || status === "planned" || status === "stubbed";
    const body = outside
      ? { ...wash(palette.textDim, palette.surface, 0.05), stroke: ink(palette.textDim, palette.border, 0.22) }
      : cell.fillColor
        ? { ...wash(cell.fillColor, palette.surface, 0.16), stroke: ink(cell.fillColor, palette.border, 0.34) }
        : { ...wash(accent, palette.surface, cell.role === "loose" ? 0.03 : 0.06), stroke: ink(accent, palette.border, 0.2) };
    cmds.push({
      op: "path",
      d: roundedRectPath(cell.x + 0.5, cell.y + 0.5, cell.w - 1, cell.h - 1, 12),
      fill: body.fill,
      ...(body.fillAlpha !== undefined || faded < 1 ? { fillAlpha: (body.fillAlpha ?? 1) * faded } : {}),
      stroke: body.stroke,
      strokeWidth: 1,
      ...(faded < 1 ? { strokeAlpha: faded } : {}),
      ...(dashed ? { dash: [4, 3] } : {}),
    });

    // The head — icon, name, the ⊞ of a level inside — centred over the
    // description, the pair centred in the cell or, grown tall, read from its top.
    const art = iconArt(registry, cell.icon);
    const badge = cell.inside ? `⊞ ${cell.inside}` : "";
    const badgeW = badge ? approxTextWidth(badge, 11, "sans") + 12 : 0;
    const description = cell.description.trim();
    const tall = cell.h > TALL_CELL;
    const textWidth = cell.w - 26 - (art ? 26 : 0) - (badge ? badgeW + 8 : 0);
    const lines = hierarchyCellLines(cell.h, tall, name, description, textWidth);
    const nameLines = wrapText(name, NAME_SIZE, "sans", textWidth, lines.name, true);
    const descLines = description ? wrapText(description, DESC_SIZE, "sans", cell.w - 26, lines.desc, true) : [];
    const nameW = Math.min(textWidth, Math.max(...nameLines.map((l) => approxTextWidth(l, NAME_SIZE, "sans"))));
    const headH = Math.max(nameLines.length * NAME_LINE, art ? 18 : 0, badge ? 18 : 0);
    const block = headH + (descLines.length ? TEXT_GAP + descLines.length * DESC_LINE : 0);
    const y0 = tall ? cell.y + 1 + 16 : cell.y + (cell.h - block) / 2;
    const headW = (art ? 26 : 0) + nameW + (badge ? 8 + badgeW : 0);
    let x = cell.x + (cell.w - headW) / 2;
    const middle = y0 + headH / 2;
    if (art) {
      icon(art, x, middle - 9, 18, hierInk, 1.8, faded);
      x += 26;
    }
    const nameTop = middle - (nameLines.length * NAME_LINE) / 2;
    nameLines.forEach((line, i) =>
      cmds.push({
        op: "text",
        x: x + nameW / 2,
        y: nameTop + i * NAME_LINE + (NAME_LINE + NAME_SIZE * 0.7) / 2,
        text: line,
        size: NAME_SIZE,
        font: "sans",
        weight: outside ? 500 : 600,
        color: outside ? palette.textDim : palette.text,
        ...(faded < 1 ? { alpha: faded } : {}),
        anchor: "middle",
      }),
    );
    x += nameW;
    if (badge) {
      x += 8;
      cmds.push({
        op: "path",
        d: roundedRectPath(x, middle - 9, badgeW, 18, 6),
        fill: palette.surface2,
        stroke: palette.border,
        strokeWidth: 1,
      });
      cmds.push({ op: "text", x: x + badgeW / 2, y: middle + 4, text: badge, size: 11, font: "sans", color: palette.textDim, anchor: "middle" });
    }
    descLines.forEach((line, i) =>
      cmds.push({
        op: "text",
        x: cell.x + cell.w / 2,
        y: y0 + headH + TEXT_GAP + i * DESC_LINE + (DESC_LINE + DESC_SIZE * 0.7) / 2,
        text: line,
        size: DESC_SIZE,
        font: "sans",
        color: palette.textDim,
        ...(faded < 1 ? { alpha: faded } : {}),
        anchor: "middle",
      }),
    );
    stamp(start, outside ? `node:${GHOST_NODE_PREFIX}${cell.id}` : `node:${cell.id}`, nodeDay(cell.id));
  }

  return { cmds, width, height, originX: -left, originY: -top };
}
