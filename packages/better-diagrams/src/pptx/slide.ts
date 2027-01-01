/**
 * slide.ts — one level of the diagram as one slide of native shapes.
 *
 * The slide is built FROM the picture export, not beside it. `emitTemplate`
 * has already decided every colour (palette, per-kind accent, marketing or
 * technical dress, style rules, lifecycle dimming), every position and every
 * route; its commands are tagged with the element they belong to
 * (`node:<id>`, `edge:<id>`, `zone:<id>`). So each element's commands are
 * read back and split in two:
 *
 *   - its BODY becomes the native thing PowerPoint understands: a node is one
 *     preset shape with its name as its own text, an icon is custom geometry
 *     from the icon's strokes, a line is a connector glued to its two shapes,
 *     a group is a frame inside a real group with what it holds;
 *   - everything else it drew — an eyebrow, a date chip, a team pill, a
 *     record's rows, a gateway's cross — is converted command by command
 *     (a rectangle, chip, ellipse or straight line to PowerPoint's own
 *     preset, any other path to custom geometry, a circle to an ellipse, a
 *     text to a text box) and grouped with the body, so it lands exactly
 *     where the picture put it and moves with it.
 *
 * What the picture would have rasterised or that PowerPoint has no place for
 * — the dot grid, a picture icon's image, an interactive page's hit targets —
 * is left out.
 */
import type { DiagramEdge, DiagramNode, DiagramTemplate, ViewNode } from "../contract/schema";
import { CAPTION_FONT, isGlyphShape, isIconShape, laneBandRect, laneRuns, shapeInsets } from "../contract/shapes";
import { type Box } from "../contract/geometry";
import { lineEndMarks, type EndMarks } from "../contract/line-ends";
import { LANE_KINDS } from "../contract/schema";
import { zoneCornerRadius, zoneOutline } from "../contract/zones";
import { LEGEND_PAD, roundedRectPath, type DrawCmd, type Emitted } from "../react/draw";
import { kindDef, type ResolvedRegistry } from "../react/registry-types";
import { connectorFor } from "./connector";
import { aboutCut, ASCENT, createKit, isCut, LINE, linesIn, onLines, pieceOf, slideXml, titleEl, widthOf, type CircleCmd, type El, type LevelTitle, type PathCmd, type SlideFit, type SlideLink, type TextCmd } from "./kit";
import { mapSegs, parsePath, primitiveOf, segsBounds, type Pt, type Seg } from "./path";
import { nearestSite, nodePreset, presetSites, presetTextRect, prstGeomXml, roundRectAdj, type Preset } from "./presets";
import { txBody, type Para } from "./text";
import { EMU_PER_PT, parseColor } from "./xml";
import type { Relationship } from "./package";

export type { SlideFit, SlideLink } from "./kit";

/** One level, drawn: the view, the picture's commands, and its layout. */
export interface LevelPicture {
  view: DiagramTemplate;
  emitted: Emitted;
  geometry: {
    nodes: Array<{ node: DiagramNode; box: Box; chip: boolean }>;
    edges: Array<{ edge: DiagramEdge; geo: { path: string } }>;
  };
}

export interface SlideInput {
  picture: LevelPicture;
  fit: SlideFit;
  /** The slide's size, EMU. */
  size: { cx: number; cy: number };
  /** The small title naming the level: the path down to it, then itself. */
  title: LevelTitle;
  /** Node id → the slide it opens (a card's inside, a ghost's home level). */
  links: ReadonlyMap<string, SlideLink>;
  registry: ResolvedRegistry;
  palette: { bg: string; text: string; textDim: string; surface: string };
  marketing: boolean;
  /** The card corner and frame corner of this mode. */
  radius: number;
  groupRadius: number;
}

export interface BuiltSlide {
  xml: string;
  rels: Relationship[];
  /** Node id → the id of its one body shape: what connectors glue to. */
  nodeShapes: Map<string, number>;
  /** Edge id → its connector's shape id. */
  edgeShapes: Map<string, number>;
}

interface Body {
  id: number;
  preset: Preset;
  box: Box;
}

export function buildSlide(input: SlideInput): BuiltSlide {
  const { picture, fit, registry, palette } = input;
  const { emitted, geometry } = picture;
  const kit = createKit(fit, palette);
  const { rels, newId, X, Y, P, len, textPx, pt, rectOf, fillOf, lineOf, shadowOf, sp, group, custGeom, runOf, alignOf, textBox, decor, ellipse, iconEl } = kit;

  // ── The commands, by the element they belong to ──
  const byTag = new Map<string, DrawCmd[]>();
  const chromeBefore: DrawCmd[] = [];
  const chromeAfter: DrawCmd[] = [];
  let tagged = false;
  emitted.cmds.forEach((cmd, i) => {
    if (cmd.tag) {
      tagged = true;
      const list = byTag.get(cmd.tag.id);
      if (list) list.push(cmd);
      else byTag.set(cmd.tag.id, [cmd]);
    } else if (i > 0 && cmd.op !== "grid") {
      // The first command is the page's background: the slide's own.
      (tagged ? chromeAfter : chromeBefore).push(cmd);
    }
  });

  const nodeShapes = new Map<string, number>();
  const edgeShapes = new Map<string, number>();
  const bodies = new Map<string, Body>();
  // Every body's id, preset and box first: a connector is written before the
  // cards of its level (lines run under cards), and it has to know the shape
  // it glues to — and which of that shape's sites is nearest its end.
  for (const { node, box, chip } of geometry.nodes) {
    const id = newId();
    nodeShapes.set(node.id, id);
    const def = kindDef(registry, node.kind);
    let preset: Preset;
    let glueBox: Box = box;
    if ((node as ViewNode).brief) {
      preset = { prst: "roundRect", adj: { adj: roundRectAdj(8, box.width, box.height) } };
    } else if (def.point) {
      const dot = (byTag.get(`node:${node.id}`) ?? []).find((c): c is CircleCmd => c.op === "circle");
      preset = { prst: "ellipse" };
      if (dot) glueBox = { x: dot.cx - dot.r, y: dot.cy - dot.r, width: dot.r * 2, height: dot.r * 2 };
    } else if (def.annotation) {
      preset = node.plain ? { prst: "rect" } : { prst: "roundRect", adj: { adj: roundRectAdj(input.radius, box.width, box.height) } };
    } else if (def.container) {
      preset = chip
        ? { prst: "roundRect", adj: { adj: roundRectAdj(input.marketing ? input.radius : 9, box.width, box.height) } }
        : LANE_KINDS.includes(node.kind as string)
          ? { prst: "rect" }
          : def.frameOf && def.shape
            ? nodePreset(node.kind as string, def.shape, box.width, box.height, input.groupRadius)
            : { prst: "roundRect", adj: { adj: roundRectAdj(input.groupRadius, box.width, box.height) } };
    } else {
      preset = nodePreset(node.kind as string, def.shape, box.width, box.height, input.radius);
    }
    bodies.set(node.id, { id, preset, box: glueBox });
  }

  // ── Nodes ──
  const nodeEl = (node: DiagramNode, boxPx: Box, chip: boolean): { body: El | null; extras: Array<El | null> } => {
    const def = kindDef(registry, node.kind);
    const cmds = byTag.get(`node:${node.id}`) ?? [];
    const used = new Set<number>();
    const id = nodeShapes.get(node.id)!;
    const link = input.links.get(node.id);
    const box = rectOf(boxPx);
    const name = node.label.trim() || def.label;
    const descr = node.description?.trim() || undefined;
    const take = (i: number) => {
      used.add(i);
      return cmds[i];
    };
    const rest = (): Array<El | null> =>
      cmds.map((c, i) => (used.has(i) ? null : decor(c, `${name}: ${c.op === "text" ? c.text : "detail"}`, link)));

    // Base coat, then the paint on it — both on the same outline.
    const bodyPaint = () => {
      const base = cmds[0]?.op === "path" ? (take(0) as PathCmd) : undefined;
      const paint = base && cmds[1]?.op === "path" && (cmds[1] as PathCmd).d === base.d ? (take(1) as PathCmd) : undefined;
      const coat = base ? (base.gradient ? null : parseColor(base.fill)) : null;
      const opaque = coat && coat.alpha * (base?.fillAlpha ?? 1) >= 1 ? coat : null;
      return {
        fill: paint ? fillOf(paint, box, opaque) : fillOf(base, box),
        line: lineOf(paint ?? base),
        effect: shadowOf(base),
      };
    };
    /** The icon: its strokes (and the chip behind them, on a card). */
    const icon = (withChip: boolean): Array<El | null> => {
      const strokes: PathCmd[] = [];
      let firstAt = -1;
      cmds.forEach((c, i) => {
        if (used.has(i)) return;
        if ((c.op === "path" && c.transform) || c.op === "image") {
          if (firstAt < 0) firstAt = i;
          used.add(i);
          if (c.op === "path") strokes.push(c);
        }
      });
      const out: Array<El | null> = [];
      if (withChip && firstAt > 0 && !used.has(firstAt - 1) && cmds[firstAt - 1]?.op === "path") {
        const chipCmd = take(firstAt - 1) as PathCmd;
        const world = segsBounds(parsePath(chipCmd.d));
        if (world) {
          const chipBox = { x: X(world.x), y: Y(world.y), w: len(world.w), h: len(world.h) };
          out.push(
            sp({
              name: `${name}: icon tile`,
              link,
              box: chipBox,
              geom: prstGeomXml({ prst: "roundRect", adj: { adj: roundRectAdj(input.marketing ? 11 : 7, world.w, world.h) } }),
              fill: fillOf(chipCmd, chipBox),
              line: chipCmd.stroke ? lineOf({ ...chipCmd, strokeWidth: chipCmd.strokeWidth ?? 1 }) : "<a:ln><a:noFill/></a:ln>",
            }),
          );
        }
      }
      out.push(iconEl(strokes, `${name}: icon`, link));
      return out;
    };
    const preset = bodies.get(node.id)!.preset;
    const outline = preset.outline && cmds[0]?.op === "path" ? (cmds[0] as PathCmd) : undefined;
    /**
     * The node's one shape. `text` insets are px from the BOX; the preset's
     * own text rectangle is taken off them, since that is what PowerPoint
     * measures a body's insets from.
     */
    const bodySp = (
      paint: { fill: string; line: string; effect?: string },
      text: { paras: Para[]; inset: { l: number; t: number; r: number; b: number }; anchor: "t" | "ctr" },
      { txBox = false, about = descr, wrap = true }: { txBox?: boolean; about?: string; wrap?: boolean } = {},
    ): El => {
      const rect = presetTextRect(preset, boxPx.width, boxPx.height);
      const inset = {
        l: len(Math.max(0, text.inset.l - rect.l)),
        t: len(Math.max(0, text.inset.t - rect.t)),
        r: len(Math.max(0, text.inset.r - rect.r)),
        b: len(Math.max(0, text.inset.b - rect.b)),
      };
      return sp({
        id,
        name,
        descr: about,
        link,
        txBox,
        box,
        geom: outline ? custGeom([{ segs: mapSegs(parsePath(outline.d), P), fill: true }], box, true) : prstGeomXml(preset),
        ...paint,
        text: txBody(text.paras, { wrap, inset, anchor: text.anchor, autofit: "norm" }),
      });
    };

    // An icon and a name (contract/brief.ts): a shape to hold on to and to press, the words set where the picture has them.
    if ((node as ViewNode).brief) {
      if (cmds[0]?.op === "path") take(0);
      const said = cmds.flatMap((c, i) => (c.op === "text" && c.weight === 600 ? [i] : []));
      said.forEach((i) => used.add(i));
      const words = textBox(said.map((i) => cmds[i] as TextCmd), `${name}: name`, link);
      const body = bodySp({ fill: "<a:noFill/>", line: "<a:ln><a:noFill/></a:ln>" }, { paras: [], inset: { l: 0, t: 0, r: 0, b: 0 }, anchor: "ctr" });
      return { body, extras: [...rest(), words] };
    }

    // A dangling arrow's free end: the dot.
    if (def.point) {
      const dot = cmds.findIndex((c) => c.op === "circle");
      // With no dot drawn, the line's own badge stands there: nothing to see, but
      // still a shape, for the connector to hold on to.
      const c = dot >= 0 ? (take(dot) as CircleCmd) : { op: "circle" as const, cx: boxPx.x + boxPx.width / 2, cy: boxPx.y + boxPx.height / 2, r: 3.5, fill: "none" };
      return { body: ellipse(c, name, link, id), extras: rest() };
    }

    // A note: a text box, boxed or plain, holding its sentence.
    if (def.annotation) {
      const paints = cmds.flatMap((c, i) => (c.op === "path" && i < 3 && !cmds.slice(0, i).some((p) => p.op === "text") ? [i] : []));
      const fills = paints.map((i) => take(i) as PathCmd);
      const coat = fills.find((f) => f.fill && !f.stroke);
      const tint = fills.find((f) => f !== coat && f.fill && !f.stroke) ?? fills.find((f) => f.fill && f.stroke);
      const outline = fills.find((f) => f.stroke);
      const under = coat ? parseColor(coat.fill) : null;
      const fill = tint ? fillOf(tint, box, under && (coat?.fillAlpha ?? 1) >= 1 ? under : null) : coat ? fillOf(coat, box) : "<a:noFill/>";
      const lines = cmds.flatMap((c, i) => (c.op === "text" && !used.has(i) && pieceOf(c.text, node.label) ? [i] : []));
      const descLines = cmds.flatMap((c, i) => (c.op === "text" && !used.has(i) && !lines.includes(i) && node.description && pieceOf(c.text, node.description) ? [i] : []));
      const head = lines.length ? (cmds[lines[0]!] as TextCmd) : null;
      const sub = descLines.length ? (cmds[descLines[0]!] as TextCmd) : null;
      [...lines, ...descLines].forEach((i) => used.add(i));
      const paras: Para[] = [];
      if (head) paras.push({ runs: [runOf(head, node.label)] });
      if (sub && node.description) paras.push({ runs: [runOf(sub, node.description)], spaceBefore: 2 });
      const pad = node.plain ? 4 : 9;
      const top = head ? head.y - textPx(head.size) * ASCENT - boxPx.y : node.plain ? 0 : 6;
      const body = bodySp(
        { fill, line: outline ? lineOf(outline) : "<a:ln><a:noFill/></a:ln>", effect: shadowOf(coat ?? fills[0]) },
        { paras, inset: { l: pad, t: Math.max(0, top), r: pad, b: 2 }, anchor: "t" },
        { txBox: true },
      );
      return { body, extras: rest() };
    }

    const shape = def.shape;
    // A folded group: a small card saying so.
    if (def.container && chip) {
      const paint = bodyPaint();
      const labelAt = cmds.findIndex((c, i) => !used.has(i) && c.op === "text" && c.weight === 600 && pieceOf(c.text.replace(/^▸\s*/, ""), node.label));
      const label = labelAt >= 0 ? (take(labelAt) as TextCmd) : null;
      // One line, with a badge or a date after it: cut where the picture cut it.
      const whole = `▸ ${node.label}`;
      const said = label && isCut(label.text, whole) ? onLines(label.text, 1, textPx(label.size), boxPx.width - 18, label.font === "mono" ? "mono" : "sans-bold") : whole;
      const body = bodySp(
        paint,
        { paras: label ? [{ runs: [runOf(label, said)] }] : [], inset: { l: 10, t: 0, r: 8, b: 0 }, anchor: "ctr" },
        { about: aboutCut(said, whole, descr)?.replace(/^▸ /, "") },
      );
      return { body, extras: rest() };
    }

    // A glyph: the mark, its icon, and its name hung beside it.
    if (isGlyphShape(shape)) {
      let paint: { fill: string; line: string; effect?: string };
      if (isIconShape(shape)) {
        // Unpainted: the icon is the mark. Its box stays, to be glued to.
        if (cmds[0]?.op === "path") take(0);
        paint = { fill: "<a:noFill/>", line: "<a:ln><a:noFill/></a:ln>" };
      } else {
        paint = bodyPaint();
      }
      const iconEls = icon(false);
      const caption = cmds.flatMap((c, i) => (!used.has(i) && c.op === "text" && c.weight === 500 && c.size === CAPTION_FONT && pieceOf(c.text, node.label) ? [i] : []));
      caption.forEach((i) => used.add(i));
      const captionEl = textBox(caption.map((i) => cmds[i] as TextCmd).map((c) => ({ ...c, halo: undefined })), `${name}: name`, link);
      const body = bodySp(paint, { paras: [], inset: { l: 0, t: 0, r: 0, b: 0 }, anchor: "ctr" });
      return { body, extras: [...rest(), ...iconEls, captionEl] };
    }

    // A card: one shape, its name and description its own text. A topic out along a branch is set lighter.
    const titleWeight = ((node as ViewNode).topic?.level ?? 0) > 1 ? 500 : 600;
    const paint = bodyPaint();
    const iconEls = icon(true);
    const titleAt = cmds.flatMap((c, i) => (!used.has(i) && c.op === "text" && c.weight === titleWeight && pieceOf(c.text, node.label) ? [i] : []));
    const titleCmds = titleAt.map((i) => cmds[i] as TextCmd).filter((c, _i, all) => c.size === all[0]!.size);
    titleCmds.forEach((c) => used.add(cmds.indexOf(c)));
    const afterTitle = titleAt.length ? Math.max(...titleAt) : -1;
    const descAt = node.description
      ? cmds.flatMap((c, i) => (i > afterTitle && !used.has(i) && c.op === "text" && !c.weight && pieceOf(c.text, node.description!) ? [i] : []))
      : [];
    descAt.forEach((i) => used.add(i));
    const title = titleCmds[0];
    const desc = descAt.length ? (cmds[descAt[0]!] as TextCmd) : undefined;
    const lastTitle = titleCmds[titleCmds.length - 1];

    // The text column the picture set the words in: past the icon tile, in
    // from the far side, clear of the silhouette's own insets.
    const inline = shapeInsets(shape ?? "card", Math.max(0, boxPx.width - 1.5), Math.max(0, boxPx.height - 1.5)).inline;
    const chipEl = iconEls.length > 1 ? iconEls[0] : null;
    const chipRight = chipEl?.box ? fit.px0 + (chipEl.box.x + chipEl.box.w - fit.ox) / fit.k : null;
    const textLeft = chipRight !== null ? chipRight + (input.marketing ? 12 : 10) : boxPx.x + inline + 14;
    const textRight = boxPx.x + boxPx.width - 10 - inline;
    const firstText = title ?? desc;
    const align = firstText ? alignOf(firstText) : "l";
    // Centred words have their middle where the picture has it, the same room either side.
    const reach = firstText && align === "ctr" ? Math.min(firstText.x - textLeft, textRight - firstText.x) : 0;
    const [from, to] = reach > 0 ? [firstText!.x - reach, firstText!.x + reach] : [textLeft, textRight];
    // A name with a date, a row or a pill under it takes the lines there are down to that, and no more.
    // The rule over a table's rows is beneath too; one through the words, which strikes them out, is not.
    const ruleAt = (c: DrawCmd) => {
      const line = c.op === "path" && !c.transform ? primitiveOf(c.d) : null;
      return line?.kind === "line" && line.y1 === line.y2 ? line.y1 : -Infinity;
    };
    const floorUnder = (first?: TextCmd, last = first) =>
      first && last
        ? Math.min(
            ...cmds.flatMap((c, i) =>
              c.op === "text" ? (!titleAt.includes(i) && !descAt.includes(i) && c.y > first.y ? [c.y - c.size * ASCENT] : []) : ruleAt(c) > last.y ? [ruleAt(c) - textPx(first.size) * (LINE - ASCENT)] : [],
            ),
          )
        : Infinity;
    const floor = floorUnder(title, lastTitle);
    /** The lines of a text there is room for, its first at `y`: the last of them stands clear of what is beneath. */
    const roomFor = (y: number, size: number, bottom = floor) => (Number.isFinite(bottom) ? 1 + Math.max(0, Math.floor((bottom - y) / (textPx(size) * LINE))) : Infinity);
    // A line of the description is worth more than another of the name.
    // With no other words in the box, its text keeps to its own middle: the
    // slide's font may set it in fewer lines than the picture measured.
    const alone = !cmds.some((c, i) => c.op === "text" && !titleAt.includes(i) && !descAt.includes(i));
    const under = boxPx.y + boxPx.height - 4;
    // A name the picture cut has the rest of its box, which is all of it where it stands in the middle.
    const room = !title || !lastTitle!.text.endsWith("…") ? Infinity : alone ? Math.floor((boxPx.height - 8) / (textPx(title.size) * LINE)) : roomFor(title.y, title.size, under);
    const nameLines = title ? Math.max(titleCmds.length, Math.min(room, roomFor(title.y, title.size)) - (desc ? 1 : 0)) : 1;
    const oneLine = !!title && nameLines === 1;
    // A centred one, with no more text of its own, is told not to wrap, and says
    // what the picture says: PowerPoint's diamond has half its width for words, and the picture's more.
    const unwrapped = oneLine && align === "ctr" && !desc;
    const own = presetTextRect(preset, boxPx.width, boxPx.height);
    const column = Math.min(to, boxPx.x + boxPx.width - own.r) - Math.max(from, boxPx.x + own.l);
    // A break in a name the picture set on one line is a space there, and here.
    const label = titleCmds.length > 1 ? node.label : node.label.replace(/\s+/g, " ");
    const said = unwrapped ? (isCut(title.text, label) ? title.text : label) : title && Number.isFinite(nameLines) ? onLines(label, nameLines, textPx(title.size), column) : label;
    const paras: Para[] = [];
    if (node.label.trim()) {
      paras.push({
        runs: [title ? runOf(title, said) : { text: node.label, size: pt(13), bold: true, color: parseColor(palette.text), font: "sans" }],
        align,
      });
    }
    if (desc && node.description) {
      // The gap the picture left from the title's last baseline to the
      // description's first, less what PowerPoint's own line pitch gives.
      const titlePx = lastTitle ? textPx(lastTitle.size) : 0;
      const want = lastTitle ? desc.y - lastTitle.y : 0;
      const natural = titlePx * (LINE - ASCENT) + textPx(desc.size) * ASCENT;
      // From where the slide's own lines of the name leave off. One the picture had no room for has none here: the notes have it whole.
      const from = title && lastTitle ? title.y + (linesIn(said, titlePx, column, "sans-bold") - 1) * titlePx * LINE + Math.max(want, natural) : desc.y;
      const drawn = descAt.map((i) => (cmds[i] as TextCmd).text);
      // A requirement says its text under its rows: what stands beneath is beneath the text, not the name.
      const lines = Math.min(roomFor(from, desc.size, floorUnder(title && desc, cmds[descAt.at(-1)!] as TextCmd)), drawn.at(-1)!.endsWith("…") ? roomFor(from, desc.size, under) : Infinity);
      paras.push({ runs: [runOf(desc, Number.isFinite(lines) ? onLines(node.description, lines, textPx(desc.size), column, desc.font === "mono" ? "mono" : "sans") : node.description)], align, spaceBefore: lastTitle ? len(Math.max(0, want - natural)) / EMU_PER_PT : 0 });
    }
    const lastText = desc ? (cmds[descAt[descAt.length - 1]!] as TextCmd) : lastTitle;
    const top = firstText ? firstText.y - textPx(firstText.size) * ASCENT - boxPx.y : 0;
    const upright = { t: Math.max(0, top), b: 2 };
    if (alone && lastText) {
      const middle = (top + lastText.y + textPx(lastText.size) * (LINE - ASCENT) - boxPx.y) / 2;
      const half = Math.max(0, Math.min(middle, boxPx.height - middle));
      upright.t = middle - half;
      upright.b = boxPx.height - middle - half;
    }
    const body = bodySp(
      paint,
      {
        paras,
        inset: { l: from - boxPx.x, r: boxPx.x + boxPx.width - to, ...upright },
        anchor: alone || !firstText ? "ctr" : "t",
      },
      { about: aboutCut(said, label, descr), wrap: !unwrapped },
    );
    return { body, extras: [...iconEls, ...rest()] };
  };

  // ── Frames: a container, its furniture, and what it holds ──
  const frameEl = (node: DiagramNode, boxPx: Box): { frame: Array<El | null> } => {
    const cmds = byTag.get(`node:${node.id}`) ?? [];
    const id = nodeShapes.get(node.id)!;
    const link = input.links.get(node.id);
    const box = rectOf(boxPx);
    const name = node.label.trim() || kindDef(registry, node.kind).label;
    const used = new Set<number>();
    const out: Array<El | null> = [];
    if (LANE_KINDS.includes(node.kind as string)) {
      // A swimlane: the band, its name read along the band, and the outline.
      const [wash, bandCmd, outline] = [0, 1, 2].map((i) => (cmds[i]?.op === "path" ? (used.add(i), cmds[i] as PathCmd) : undefined));
      const band = laneBandRect({ x: boxPx.x, y: boxPx.y, w: boxPx.width, h: boxPx.height });
      const bandBox = rectOf({ x: band.x, y: band.y, width: band.w, height: band.h });
      const labelAt = cmds.findIndex((c, i) => !used.has(i) && c.op === "text" && pieceOf(c.text, node.label));
      const label = labelAt >= 0 ? (used.add(labelAt), cmds[labelAt] as TextCmd) : null;
      const across = laneRuns({ w: boxPx.width, h: boxPx.height }) === "across";
      const said = label && isCut(label.text, node.label) ? onLines(label.text, 1, textPx(label.size), (across ? band.h : band.w) - 8) : node.label;
      out.push(sp({ id, name, descr: aboutCut(said, node.label, node.description?.trim() || undefined), link, box, geom: prstGeomXml(bodies.get(node.id)!.preset), fill: fillOf(wash, box), line: lineOf(outline) }));
      out.push(
        sp({
          name: `${name}: name band`,
          link,
          box: bandBox,
          geom: prstGeomXml({ prst: "rect" }),
          fill: fillOf(bandCmd, bandBox),
          line: lineOf(bandCmd),
          text: txBody(label ? [{ runs: [runOf(label, said)], align: "ctr" }] : [], {
            wrap: true,
            inset: { l: len(2), t: len(2), r: len(2), b: len(2) },
            anchor: "ctr",
            autofit: "norm",
            ...(across ? { vert: "vert270" as const } : {}),
          }),
        }),
      );
    } else {
      const preset = bodies.get(node.id)!.preset;
      const frameCmd = cmds[0]?.op === "path" ? (used.add(0), cmds[0] as PathCmd) : undefined;
      out.push(
        sp({
          id,
          name,
          descr: node.description?.trim() || undefined,
          link,
          box,
          geom: preset.outline && frameCmd ? custGeom([{ segs: mapSegs(parsePath(frameCmd.d), P), fill: true }], box, true) : prstGeomXml(preset),
          fill: fillOf(frameCmd, box),
          line: lineOf(frameCmd),
        }),
      );
      // PowerPoint's cube has its own edges; the icon in an open element's corner is one shape.
      if (preset.prst === "cube" && cmds[1]?.op === "path") used.add(1);
      const strokes = cmds.flatMap((c, i) => (c.op === "path" && c.transform ? [i] : []));
      strokes.forEach((i) => used.add(i));
      if (strokes.length) out.push(iconEl(strokes.map((i) => cmds[i] as PathCmd), `${name}: icon`, link));
    }
    cmds.forEach((c, i) => {
      if (!used.has(i)) out.push(decor(c, `${name}: ${c.op === "text" ? c.text : "detail"}`, link));
    });
    return { frame: out };
  };

  // ── Connectors ──
  // The ends PowerPoint has too. It has no hollow one, and a filled triangle or
  // diamond says something else than a hollow one does; its diamond and its dot
  // are centred on the end of the line, half of each behind the box.
  const HEAD_TYPE: Record<string, string> = { arrow: "triangle", open: "arrow" };
  /** Ends the line's own connector would show through, running on to the box: the page is painted inside them. */
  const HOLLOW = ["triangle", "diamond", "circle"];
  const labelLayer: Array<El | null> = [];
  const edgeEl = (edge: DiagramEdge, geo: { path: string }): Array<El | null> => {
    const cmds = byTag.get(`edge:${edge.id}`) ?? [];
    const used = new Set<number>();
    const strokeAt = cmds.findIndex((c) => c.op === "path");
    const stroke = strokeAt >= 0 ? (used.add(strokeAt), cmds[strokeAt] as PathCmd) : undefined;
    // The end glyphs follow the stroke, end first: the ones PowerPoint draws
    // itself are taken; a crow's foot or a tee stays as drawn.
    const marks = lineEndMarks(edge, picture.view.settings?.notation);
    // The emitter draws the end's glyph first, then the start's; each one
    // PowerPoint can draw as a line end is taken, the rest stay as drawn.
    let cursor = strokeAt + 1;
    const hollow = new Set<number>();
    const lineEnd = (tag: "headEnd" | "tailEnd", { head, badge }: EndMarks): string => {
      if (!head) return `<a:${tag} type="none"/>`;
      const at = cursor++;
      // Behind a badge the head stands off the box, where a line end can't be.
      const mapped = badge ? undefined : HEAD_TYPE[head];
      if (HOLLOW.includes(head)) hollow.add(at);
      if (!mapped) return `<a:${tag} type="none"/>`;
      if (cmds[at]?.op === "path") used.add(at);
      return `<a:${tag} type="${mapped}" w="lg" len="lg"/>`;
    };
    // PowerPoint's head is the line's START, its tail the end.
    const tailXml = lineEnd("tailEnd", marks.end);
    const headXml = lineEnd("headEnd", marks.start);

    const route = mapSegs(parsePath(geo.path), P);
    const g = connectorFor(route);
    const glue = (nodeId: string, at: Pt | undefined, tag: "stCxn" | "endCxn") => {
      const body = bodies.get(nodeId);
      if (!body || !at) return "";
      const { box } = body;
      const fx = box.width ? (at.x - X(box.x)) / len(box.width) : 0.5;
      const fy = box.height ? (at.y - Y(box.y)) / len(box.height) : 0.5;
      const sites = presetSites(body.preset.prst, box.width, box.height, body.preset.adj);
      return `<a:${tag} id="${body.id}" idx="${nearestSite(sites, fx, fy, box.height ? box.width / box.height : 1)}"/>`;
    };
    const first = route.find((s) => s.op === "M") as Extract<Seg, { op: "M" }> | undefined;
    const lastSeg = [...route].reverse().find((s) => s.op !== "Z") as Exclude<Seg, { op: "Z" }> | undefined;
    const id = newId();
    edgeShapes.set(edge.id, id);
    const label = (nid: string) => geometry.nodes.find((n) => n.node.id === nid)?.node.label.trim() || nid;
    const xml = kit.lineXml({
      id,
      name: `${label(edge.source)} → ${label(edge.target)}`,
      descr: edge.label,
      glue: glue(edge.source, first?.p, "stCxn") + glue(edge.target, lastSeg?.p, "endCxn"),
      g,
      line: lineOf(stroke ?? { stroke: "#64748b", strokeWidth: 1.8 }, 1, headXml + tailXml),
    });
    const routeBox = segsBounds(route);
    const els: Array<El | null> = [{ xml, box: routeBox }];

    // A badge and its word move as one.
    const badges: Array<El | null> = [];
    cmds.forEach((c, i) => {
      if (c.op !== "path" || c.part !== "badge") return;
      used.add(i);
      const word = cmds[i + 1];
      const said = word?.op === "text" && word.part === "badge" ? word : undefined;
      if (said) used.add(i + 1);
      const name = said ? `Badge: ${said.text}` : "Badge";
      badges.push(group(name, [decor(c, name), said ? decor(said, name) : null]));
    });

    // The words: the label's lines as one box, everything else as drawn.
    const labelLines = edge.label
      ? cmds.flatMap((c, i) => (!used.has(i) && c.op === "text" && pieceOf(c.text, edge.label) ? [i] : []))
      : [];
    const sameRun = labelLines.filter((i) => {
      const c = cmds[i] as TextCmd;
      const head = cmds[labelLines[0]!] as TextCmd;
      return c.x === head.x && c.size === head.size;
    });
    sameRun.forEach((i) => used.add(i));
    labelLayer.push(textBox(sameRun.map((i) => cmds[i] as TextCmd), `Label: ${edge.label}`));
    cmds.forEach((c, i) => {
      if (used.has(i)) return;
      const el = decor(hollow.has(i) ? { ...(c as PathCmd), fill: palette.bg } : c, c.op === "text" ? `Label: ${c.text}` : "Line end", undefined);
      if (c.op === "text" || c.op === "circle") labelLayer.push(el);
      else els.push(el);
    });
    els.push(...badges);
    return els;
  };

  // ── The tree: zones, frames with their members, connectors, cards, words ──
  const placed = new Map(geometry.nodes.map((n) => [n.node.id, n]));
  const isOpenFrame = (n: { node: DiagramNode; chip: boolean }) => !!kindDef(registry, n.node.kind).container && !n.chip && !(n.node as ViewNode).brief;
  /** The open frames holding a node on this slide, outermost first. */
  const framesOf = (id: string): string[] => {
    const chain: string[] = [];
    const guard = new Set<string>();
    let cursor = placed.get(id)?.node.parentId ?? null;
    while (cursor && !guard.has(cursor)) {
      guard.add(cursor);
      const p = placed.get(cursor);
      if (p && isOpenFrame(p)) chain.unshift(cursor);
      cursor = p?.node.parentId ?? null;
    }
    return chain;
  };
  /** Where a line belongs: inside the innermost frame holding both its ends, or on the slide. */
  const homeOf = (edge: DiagramEdge): string | null => {
    const a = framesOf(edge.source);
    const b = framesOf(edge.target);
    let home: string | null = null;
    for (let i = 0; i < Math.min(a.length, b.length) && a[i] === b[i]; i++) home = a[i]!;
    return home;
  };
  const edgesByHome = new Map<string | null, Array<{ edge: DiagramEdge; geo: { path: string } }>>();
  for (const e of geometry.edges) {
    const home = homeOf(e.edge);
    const list = edgesByHome.get(home);
    if (list) list.push(e);
    else edgesByHome.set(home, [e]);
  }
  const childrenOf = new Map<string | null, Array<{ node: DiagramNode; box: Box; chip: boolean }>>();
  for (const n of geometry.nodes) {
    const frames = framesOf(n.node.id);
    const parent = frames.length ? frames[frames.length - 1]! : null;
    const list = childrenOf.get(parent);
    if (list) list.push(n);
    else childrenOf.set(parent, [n]);
  }

  /** The contents of one level of nesting: frames (each a group), its lines, then its cards. */
  const level = (frameId: string | null): Array<El | null> => {
    const members = childrenOf.get(frameId) ?? [];
    const out: Array<El | null> = [];
    for (const m of members.filter(isOpenFrame)) {
      const { frame } = frameEl(m.node, m.box);
      out.push(group(m.node.label.trim() || "Group", [...frame, ...level(m.node.id)]));
    }
    for (const e of edgesByHome.get(frameId) ?? []) out.push(...edgeEl(e.edge, e.geo));
    for (const m of members.filter((n) => !isOpenFrame(n))) {
      const { body, extras } = nodeEl(m.node, m.box, m.chip);
      out.push(group(m.node.label.trim() || kindDef(registry, m.node.kind).label, [body, ...extras]));
    }
    return out;
  };

  const zones: Array<El | null> = [];
  for (const zone of picture.view.zones ?? []) {
    const cmds = byTag.get(`zone:${zone.id}`) ?? [];
    const hasRegion = zone.outline !== "none" || zone.fill !== false;
    const region = hasRegion && cmds[0]?.op === "path" ? (cmds[0] as PathCmd) : undefined;
    const parts: Array<El | null> = [];
    if (region) {
      const box = rectOf({ x: zone.x, y: zone.y, width: zone.w, height: zone.h });
      // The zone's own outline: an ellipse, a polygon traced as drawn, or a
      // rectangle at its shape's corner.
      const geom =
        zone.shape === "ellipse"
          ? prstGeomXml({ prst: "ellipse" })
          : zoneOutline(zone)
            ? custGeom([{ segs: mapSegs(parsePath(region.d), P), fill: true }], box)
            : prstGeomXml({ prst: "roundRect", adj: { adj: roundRectAdj(zoneCornerRadius(zone.shape), zone.w, zone.h) } });
      parts.push(sp({ name: zone.label || "Zone", box, geom, fill: fillOf(region, box), line: lineOf(region) }));
    }
    cmds.forEach((c, i) => {
      if (c === region && i === 0) return;
      parts.push(decor(c, `${zone.label}: ${c.op === "text" ? "label" : "header"}`));
    });
    zones.push(group(`Zone: ${zone.label}`, parts));
  }

  // The legend's card is as wide as its words are in the picture, and the slide may set those larger:
  // it opens to the right by what the longest lacks, and the figures down its far side go with it.
  const card = chromeAfter.flatMap((c) => (c.op === "path" && !c.transform ? [primitiveOf(c.d)] : [])).find((p) => p?.kind === "rect");
  const lacks = (c: DrawCmd) =>
    card?.kind === "rect" && c.op === "text" && alignOf(c) === "l" ? c.x + widthOf(c.text, textPx(c.size), c.font === "mono" ? "mono" : (c.weight ?? 400) >= 600 ? "sans-bold" : "sans") + LEGEND_PAD - card.x - card.w : 0;
  // Never past the slide's own edge, nor half the picture's margin from it.
  const edge = fit.px0 + (input.size.cx - fit.ox / 2 - fit.ox) / fit.k;
  const more = card?.kind === "rect" ? Math.max(0, Math.min(edge - card.x - card.w, Math.max(0, ...chromeAfter.map(lacks)))) : 0;
  const legend = chromeAfter.map((c): DrawCmd => {
    if (!more || card?.kind !== "rect") return c;
    if (c.op === "text") return alignOf(c) === "r" ? { ...c, x: c.x + more } : c;
    const rect = c.op === "path" && !c.transform ? primitiveOf(c.d) : null;
    return c.op === "path" && rect?.kind === "rect" && rect.x === card.x && rect.w === card.w ? { ...c, d: roundedRectPath(rect.x, rect.y, rect.w + more, rect.h, rect.tl) } : c;
  });

  const tree: Array<El | null> = [
    group("Calendar", chromeBefore.map((c) => decor(c, "Calendar"))),
    ...zones,
    ...level(null),
    ...labelLayer,
    // Column lineage runs over the tables: a line and its head a link, and one group of them all to move or delete.
    group("Column lineage", [...byTag].flatMap(([id, cmds]) => (id.startsWith("lineage:") ? [group("Lineage", cmds.map((c, i) => decor(c, i ? "Head" : "Line")))] : []))),
    group("Legend", legend.map((c) => decor(c, c.op === "text" ? `Legend: ${c.text}` : "Legend"))),
    titleEl(kit, input.title, input.size, palette),
  ];

  const name = [...input.title.crumbs, input.title.current].join(" › ");
  return { xml: slideXml(name, kit.bg, tree), rels, nodeShapes, edgeShapes };
}
