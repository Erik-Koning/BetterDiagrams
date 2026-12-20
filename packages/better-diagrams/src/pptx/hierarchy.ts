/**
 * hierarchy.ts — a diagram's hierarchy reading as a PowerPoint deck.
 *
 * The editor's Hierarchy view reads each level of a document as an org
 * chart: every element as wide as what can only be reached through it, a
 * faint arrow down to what is under it, the people who use it beside it, and
 * what is outside the level in grey rows round a frame of it. This deck is
 * that view, slide by slide, as the editor drills through it: the top level
 * first, then — depth first, in the order the view lays them out — the
 * inside of every cell that has one (its `⊞ N`), and what a level too big to
 * read folded away under a cell (its `▾ N`). A cell that opens a level links
 * to its slide, the level's frame leads back up, and an element outside the
 * level leads to the slide it is on.
 *
 * Each level is laid out by `hierarchyView` with the options the editor
 * gives it, and drawn by `emitHierarchy` — the interactive HTML page's
 * drawing of the same view, in the export palette's colours — so the slide
 * is what the screen shows. Its commands are read back by element: every
 * cell becomes one rounded rectangle in its colours holding its name (and
 * the `⊞ N` of a level inside, dimmer, after it), grouped with its icon and
 * its description; a person their figure over a name; every frame a dashed
 * rounded rectangle holding its own name; and every line an elbow connector
 * glued to the two cells it joins, its arrowheads PowerPoint's own line
 * ends. The speaker notes are the level's: what it is, what each cell on it
 * is, and what this reading of it left out.
 */
import type { DiagramTemplate } from "../contract/schema";
import { hierarchyView, type HierarchyCell, type HierarchyLink, type HierarchyOptions, type HierarchyView } from "../contract/hierarchy";
import { GHOST_EDGE_PREFIX, GHOST_NODE_PREFIX } from "../contract/schema";
import { DARK_EXPORT_PALETTE, type DrawCmd, type DrawTag, type Emitted, type ExportPalette } from "../react/draw";
import { actorKindsOf, emitHierarchy, hierarchyLeftOut } from "../react/hierarchy-picture";
import { kindDef, type ResolvedRegistry } from "../react/registry-types";
import { deckSize, fitFor, levelNotes, metaDescription, packDeck, titleDeckSlide, type DeckSlide } from "./assemble";
import { connectorFor } from "./connector";
import type { BuiltDeck, PptxOptions } from "./deck";
import { ASCENT, boxWidth, createKit, slideXml, titleEl, type El, type LevelTitle, type PathCmd, type SlideFit, type SlideLink, type TextCmd } from "./kit";
import type { Relationship } from "./package";
import { mapSegs, type Pt, type Seg } from "./path";
import { nearestSite, presetSites, prstGeomXml, roundRectAdj } from "./presets";
import { txBody, type Para } from "./text";
import { angle, esc } from "./xml";

/** One level of the hierarchy, as a slide. */
interface Level {
  /** The level asked for: the card whose inside it is (null for the top), and the folds stepped into. */
  focus: string | null;
  below: string[];
  view: HierarchyView;
  /** The names from the top down to this level, this level's last. */
  trail: string[];
  /** The level this one opens from. */
  parent: number | null;
}

/** The corner radii the view draws with (`.as-hier__cell`, `.as-hier__frame`). */
const CELL_RADIUS = 12;
const FRAME_RADIUS = 16;
/** A cell's padding and outline (`.as-hier__cell`): where its text column starts. */
const CELL_PAD = 13;
/** A cell taller than this has grown down beside a longer branch, and reads from its top. */
const TALL_CELL = 84;

const levelKey = (focus: string | null, below: readonly string[]) => [focus ?? "", ...below].join("\u0000");

/**
 * Every level of the hierarchy, the way the view drills: the top, then each
 * cell's inside and each fold, depth first in the order the view lays its
 * cells out.
 */
function hierarchyLevels(template: DiagramTemplate, kinds: HierarchyOptions, rootName: string): Level[] {
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const labelOf = (id: string) => byId.get(id)?.label.trim() || id;
  const out: Level[] = [];
  const seen = new Set<string>();
  const walk = (focus: string | null, below: string[], trail: string[], parent: number | null) => {
    const view = hierarchyView(template, { ...kinds, focusId: focus, below });
    const key = levelKey(view.focusId, view.below);
    if (seen.has(key)) return;
    seen.add(key);
    const at = out.length;
    out.push({ focus: view.focusId, below: view.below, view, trail, parent });
    for (const cell of view.cells) {
      if (cell.role === "context" || cell.role === "boundary") continue;
      if (cell.inside) walk(cell.id, [], [...trail, labelOf(cell.id)], at);
      if (cell.below) walk(view.focusId, [...view.below, cell.id], [...trail, labelOf(cell.id)], at);
    }
  };
  walk(null, [], [rootName], null);
  return out;
}

/** What the tests read: each level slide's number, the level it is, and its map from cell and line to shape. */
export interface BuiltHierarchyDeck extends Omit<BuiltDeck, "slides"> {
  slides: Array<{ number: number; focus: string | null; below: string[]; view: HierarchyView; cellShapes: Map<string, number>; linkShapes: Map<string, number> }>;
}

export function buildHierarchyDeck(
  template: DiagramTemplate,
  registry: ResolvedRegistry,
  paletteOverride: Partial<ExportPalette> = {},
  options: PptxOptions = {},
): BuiltHierarchyDeck {
  const palette: ExportPalette = { ...DARK_EXPORT_PALETTE, ...paletteOverride };
  // The options the editor reads a level with (ArchitectureStudio's
  // `hierarchyKinds`): the registry's kinds, its people, and its fold.
  const kinds: HierarchyOptions = {
    containerKinds: registry.containerKinds,
    annotationKinds: registry.annotationKinds,
    pointKinds: registry.pointKinds,
    actorKinds: actorKindsOf(registry),
    showAll: options.hierarchy?.showAll === true,
  };
  const rootName = String(template.meta?.title ?? "").trim() || "Overview";
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const labelOf = (id: string) => byId.get(id)?.label.trim() || id;
  const levels = hierarchyLevels(template, kinds, rootName);
  const first = options.titleSlide === false ? 1 : 2;
  const slideAt = (i: number) => i + first;
  const indexOf = new Map(levels.map((l, i) => [levelKey(l.focus, l.below), i]));
  // The slide each element is drawn on as itself — where an outside element leads.
  const homeOf = new Map<string, number>();
  levels.forEach((l, i) => {
    for (const cell of l.view.cells) {
      if (cell.role !== "context" && cell.role !== "boundary" && !homeOf.has(cell.id)) homeOf.set(cell.id, i);
    }
  });

  const pictures = levels.map((l) => emitHierarchy(l.view, registry, palette, { document: template }));
  const size = deckSize(pictures);

  const built = levels.map((level, i) => {
    const view = level.view;
    const links = new Map<string, SlideLink>();
    for (const cell of view.cells) {
      if (cell.role === "boundary") {
        if (level.parent !== null) links.set(cell.id, { slide: slideAt(level.parent), tooltip: `Back to ${level.trail[level.trail.length - 2] ?? rootName}` });
      } else if (cell.role === "context") {
        const home = homeOf.get(cell.id);
        if (home !== undefined) links.set(cell.id, { slide: slideAt(home), tooltip: `Go to ${labelOf(cell.id)}` });
      } else if (cell.inside && indexOf.has(levelKey(cell.id, []))) {
        links.set(cell.id, { slide: slideAt(indexOf.get(levelKey(cell.id, []))!), tooltip: `Open ${labelOf(cell.id)}` });
      } else if (cell.below && indexOf.has(levelKey(view.focusId, [...view.below, cell.id]))) {
        links.set(cell.id, { slide: slideAt(indexOf.get(levelKey(view.focusId, [...view.below, cell.id]))!), tooltip: `Show the ${cell.below} under ${labelOf(cell.id)}` });
      }
    }
    const back = level.parent !== null ? { slide: slideAt(level.parent), tooltip: `Back to ${level.trail[level.trail.length - 2]}` } : undefined;
    const slide = buildHierarchySlide({
      view,
      emitted: pictures[i]!,
      fit: fitFor(pictures[i]!, size),
      size,
      title: { crumbs: level.trail.slice(0, -1), current: level.trail[level.trail.length - 1]!, ...(back ? { back } : {}) },
      links,
      registry,
      palette,
    });
    // The notes: what the level is, each cell that says what it is, and what
    // this reading of the level left out — as the view's own note says it.
    const own = level.below.length ? byId.get(level.below[level.below.length - 1]!)?.description : level.focus === null ? metaDescription(template.meta) : byId.get(level.focus)?.description;
    const cells = view.cells
      .filter((c) => c.role !== "context" && c.role !== "boundary")
      .map((c) => ({ name: c.label.trim() || kindDef(registry, c.kind).label, description: c.description }));
    const notes = levelNotes(own, cells);
    const leftOut = view.showAll ? null : hierarchyLeftOut(view);
    if (leftOut) notes.push(...(notes.length ? [{ text: "" }] : []), { text: `Showing what shapes the hierarchy — ${leftOut}.` });
    return { ...slide, notes, number: slideAt(i), focus: level.focus, below: level.below, view };
  });

  const slides: DeckSlide[] = built.map(({ xml, rels, notes }) => ({ xml, rels, notes }));
  if (first > 1) {
    slides.unshift(
      titleDeckSlide({
        size,
        palette,
        title: String(template.meta?.title ?? "").trim() || "Untitled diagram",
        subtitle: metaDescription(template.meta),
        facts: [
          "Hierarchy",
          ...(levels.length > 1 ? [`${levels.length} levels`] : []),
          ...(template.meta?.versionTag ? [String(template.meta.versionTag)] : []),
        ],
        contents: levels.map((l, i) => ({ label: l.trail[l.trail.length - 1]!, depth: l.trail.length - 1, slide: slideAt(i) })),
        first,
      }),
    );
  }
  return {
    bytes: packDeck(slides, size, palette, rootName),
    slides: built.map(({ number, focus, below, view, cellShapes, linkShapes }) => ({ number, focus, below, view, cellShapes, linkShapes })),
    size,
  };
}

// ─── One level's slide ───────────────────────────────────────────────────────

interface HierarchySlideInput {
  view: HierarchyView;
  emitted: Emitted;
  fit: SlideFit;
  size: { cx: number; cy: number };
  title: LevelTitle;
  /** Cell id → the slide it opens. */
  links: ReadonlyMap<string, SlideLink>;
  registry: ResolvedRegistry;
  palette: ExportPalette;
}

interface BuiltHierarchySlide {
  xml: string;
  rels: Relationship[];
  /** Cell id → its one body shape: what connectors glue to. */
  cellShapes: Map<string, number>;
  /** Link id → its connector. */
  linkShapes: Map<string, number>;
}

/** The tag `emitHierarchy` stamps a cell's commands with. */
const cellTag = (cell: HierarchyCell) => (cell.role === "context" ? `node:${GHOST_NODE_PREFIX}${cell.id}` : `node:${cell.id}`);
/** …and a line's. */
const linkTag = (link: HierarchyLink) => {
  const one = link.edgeIds.length === 1 ? link.edgeIds[0] : null;
  return one ? `edge:${link.kind === "context" ? `${GHOST_EDGE_PREFIX}${one}` : one}` : `hlink:${link.id}`;
};

/** The picture's commands, element by element: each run stamped with one tag, under its id, in drawing order. */
function runsByTag(cmds: readonly DrawCmd[]): Map<string, DrawCmd[][]> {
  const out = new Map<string, DrawCmd[][]>();
  let current: DrawTag | undefined;
  let run: DrawCmd[] = [];
  for (const cmd of cmds) {
    if (!cmd.tag) {
      current = undefined;
      continue;
    }
    if (cmd.tag !== current) {
      current = cmd.tag;
      run = [];
      const list = out.get(cmd.tag.id);
      if (list) list.push(run);
      else out.set(cmd.tag.id, [run]);
    }
    run.push(cmd);
  }
  return out;
}

function buildHierarchySlide(input: HierarchySlideInput): BuiltHierarchySlide {
  const { view, registry, palette } = input;
  const kit = createKit(input.fit, palette);
  const { P, len, textPx, rectOf, fillOf, lineOf, sp, group, runOf, textBox, iconEl } = kit;
  const runs = runsByTag(input.emitted.cmds);
  const take = (tag: string): DrawCmd[] => runs.get(tag)?.shift() ?? [];
  const nameOf = (cell: HierarchyCell) => cell.label.trim() || kindDef(registry, cell.kind).label;

  // Every cell's shape id first: the connectors are written before the cells
  // (lines run under them), and each glues to the cell at either end.
  const cellShapes = new Map<string, number>();
  for (const cell of view.cells) cellShapes.set(cell.id, kit.newId());
  const cellById = new Map(view.cells.map((c) => [c.id, c]));
  const boxOf = (cell: HierarchyCell) => rectOf({ x: cell.x, y: cell.y, width: cell.w, height: cell.h });
  const geomOf = (cell: HierarchyCell, radius: number) => prstGeomXml({ prst: "roundRect", adj: { adj: roundRectAdj(radius, cell.w, cell.h) } });

  // ── Frames: the level's own first, a group under the groups inside it ──
  const frames = view.cells
    .filter((c) => c.role === "frame" || c.role === "boundary")
    .sort((a, b) => (a.role === "boundary" ? -1 : 0) - (b.role === "boundary" ? -1 : 0) || a.depth - b.depth);
  const frameEls = frames.map((frame) => {
    const cmds = take(cellTag(frame));
    const outline = cmds.find((c): c is PathCmd => c.op === "path");
    const label = cmds.find((c): c is TextCmd => c.op === "text");
    const paras: Para[] = label ? [{ runs: [runOf(label)] }] : [];
    // The name written along the top, where the picture wrote it — clear of
    // the lines crossing in, on a level's own frame.
    const inset = label
      ? { l: len(label.x - frame.x), t: len(Math.max(0, label.y - textPx(label.size) * ASCENT - frame.y)), r: 0, b: 0 }
      : { l: 0, t: 0, r: 0, b: 0 };
    return sp({
      id: cellShapes.get(frame.id),
      name: nameOf(frame),
      descr: frame.description.trim() || undefined,
      link: input.links.get(frame.id),
      box: boxOf(frame),
      geom: geomOf(frame, FRAME_RADIUS),
      fill: fillOf(outline, boxOf(frame)),
      line: lineOf(outline),
      text: txBody(paras, { wrap: false, inset, anchor: "t", autofit: "none" }),
    });
  });

  // ── Lines: elbow connectors, glued at both ends ──
  const linkShapes = new Map<string, number>();
  const glue = (cellId: string, at: Pt | undefined, tag: "stCxn" | "endCxn") => {
    const cell = cellById.get(cellId);
    const id = cellShapes.get(cellId);
    if (!cell || id === undefined || !at) return "";
    const box = boxOf(cell);
    const fx = box.w ? (at.x - box.x) / box.w : 0.5;
    const fy = box.h ? (at.y - box.y) / box.h : 0.5;
    const adj = { adj: roundRectAdj(cell.role === "frame" || cell.role === "boundary" ? FRAME_RADIUS : CELL_RADIUS, cell.w, cell.h) };
    return `<a:${tag} id="${id}" idx="${nearestSite(presetSites("roundRect", cell.w, cell.h, adj), fx, fy, cell.h ? cell.w / cell.h : 1)}"/>`;
  };
  const lineEls: El[] = [];
  for (const link of view.links) {
    if (link.points.length < 2) continue;
    const cmds = take(linkTag(link));
    const stroke = cmds.find((c): c is PathCmd => c.op === "path");
    const pts = link.points.map(([x, y]) => ({ x, y }));
    // The route the view drew: a polyline through its corners, or a bow
    // through one control point (the quadratic, as the cubic it equals).
    const route: Seg[] =
      link.curve && pts.length === 3
        ? [
            { op: "M", p: pts[0]! },
            {
              op: "C",
              c1: { x: pts[0]!.x + (2 / 3) * (pts[1]!.x - pts[0]!.x), y: pts[0]!.y + (2 / 3) * (pts[1]!.y - pts[0]!.y) },
              c2: { x: pts[2]!.x + (2 / 3) * (pts[1]!.x - pts[2]!.x), y: pts[2]!.y + (2 / 3) * (pts[1]!.y - pts[2]!.y) },
              p: pts[2]!,
            },
          ]
        : [{ op: "M", p: pts[0]! }, ...pts.slice(1).map((p): Seg => ({ op: "L", p }))];
    const slideRoute = mapSegs(route, P);
    const g = connectorFor(slideRoute, { elbow: true });
    const id = kit.newId();
    linkShapes.set(link.id, id);
    // PowerPoint's head is the line's start, its tail the end.
    const head = (on: boolean, tag: "headEnd" | "tailEnd") => (on ? `<a:${tag} type="triangle" w="med" len="med"/>` : `<a:${tag} type="none"/>`);
    const ends = head(link.heads === "both", "headEnd") + head(link.heads !== "none", "tailEnd");
    const geom =
      g.prst === null
        ? kit.custGeom([{ segs: g.custom!, fill: false }], { x: g.x, y: g.y, w: g.w, h: g.h })
        : prstGeomXml({ prst: g.prst, ...(g.adj ? { adj: g.adj } : {}) });
    const from = cellById.get(link.from);
    const to = cellById.get(link.to);
    const firstPt = slideRoute[0]!.op === "M" ? (slideRoute[0] as Extract<Seg, { op: "M" }>).p : undefined;
    const lastSeg = slideRoute[slideRoute.length - 1] as Exclude<Seg, { op: "Z" }>;
    lineEls.push({
      xml:
        `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}" name="${esc(`${from ? nameOf(from) : link.from} → ${to ? nameOf(to) : link.to}`)}"${link.label ? ` descr="${esc(link.label)}"` : ""}/>` +
        `<p:cNvCxnSpPr>${glue(link.from, firstPt, "stCxn")}${glue(link.to, lastSeg.p, "endCxn")}</p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr>` +
        `<p:spPr><a:xfrm${g.rot ? ` rot="${angle(g.rot)}"` : ""}${g.flipH ? ' flipH="1"' : ""}${g.flipV ? ' flipV="1"' : ""}>` +
        `<a:off x="${g.x}" y="${g.y}"/><a:ext cx="${Math.max(0, g.w)}" cy="${Math.max(0, g.h)}"/></a:xfrm>` +
        geom +
        lineOf(stroke ?? { stroke: palette.textDim, strokeWidth: 1.25, strokeAlpha: 0.5 }, 1, ends) +
        "</p:spPr></p:cxnSp>",
      box: null,
    });
  }

  // ── Cells and people ──
  const cellEls = view.cells
    .filter((c) => c.role !== "frame" && c.role !== "boundary")
    .map((cell) => group(nameOf(cell), cellEl(cell, take(cellTag(cell)))));

  function cellEl(cell: HierarchyCell, cmds: DrawCmd[]): Array<El | null> {
    const name = nameOf(cell);
    const link = input.links.get(cell.id);
    const box = boxOf(cell);
    const body = cmds[0]?.op === "path" ? (cmds[0] as PathCmd) : undefined;
    const strokes = cmds.filter((c): c is PathCmd => c.op === "path" && !!c.transform);
    const texts = cmds.filter((c): c is TextCmd => c.op === "text");
    const descr = cell.description.trim() || undefined;

    if (cell.role === "actor") {
      // A person: the figure, and the name under it in the cell's own box.
      const label = texts[0];
      const paras: Para[] = [{ runs: [label ? runOf(label, name) : { text: name, size: 12, bold: true, color: null }], align: "ctr" }];
      const top = label ? label.y - textPx(label.size) * ASCENT - cell.y : 0;
      return [
        sp({
          id: cellShapes.get(cell.id),
          name,
          descr,
          link,
          box,
          geom: geomOf(cell, CELL_RADIUS),
          fill: "<a:noFill/>",
          line: "<a:ln><a:noFill/></a:ln>",
          text: txBody(paras, { wrap: true, inset: { l: 0, t: len(Math.max(0, top)), r: 0, b: 0 }, anchor: "t", autofit: "norm" }),
        }),
        iconEl(strokes, `${name}: icon`, link),
      ];
    }

    // A cell: its head — icon, name, the `⊞ N` of a level inside — over its
    // description. The name and its badge are the cell's own text, one
    // centred line as the picture centres them, the badge's count a dimmer
    // run after the name; the icon hangs to the left of the width PowerPoint
    // will need for them. The frame is the whole cell, with no insets: a
    // reader that isn't PowerPoint (Quick Look) moves centred text off centre
    // by its inset. A name too long to leave the icon its room reads from
    // just past the icon instead, left-aligned — which every reader sets
    // where it is told.
    const badgeText = texts.find((t) => t.text.startsWith("⊞"));
    const nameLines = texts.filter((t) => t !== badgeText && t.size === 13);
    const descLines = texts.filter((t) => t !== badgeText && t.size !== 13);
    const head = nameLines[0];
    const desc = descLines[0];
    const iconT = strokes[0]?.transform;
    const nameText = nameLines.map((l) => l.text).join(" ");
    const badgeRun = badgeText ? `  ${badgeText.text}` : "";
    const headW = head
      ? boxWidth(nameText, textPx(head.size), "sans", (head.weight ?? 400) >= 600) + (badgeText ? boxWidth(badgeRun, textPx(badgeText.size), "sans", false) : 0)
      : 0;
    const centre = cell.x + cell.w / 2;
    const clear = !iconT || centre - headW / 2 - 26 >= cell.x + CELL_PAD;
    const inset = clear ? { l: 0, r: 0 } : { l: CELL_PAD + 24, r: CELL_PAD / 2 };
    const extras: Array<El | null> = [];
    if (iconT) {
      const iconX = clear ? centre - headW / 2 - 26 : cell.x + CELL_PAD;
      const dx = iconX - iconT.tx;
      extras.push(iconEl(strokes.map((c) => ({ ...c, transform: { ...(c.transform ?? iconT), tx: (c.transform ?? iconT).tx + dx } })), `${name}: icon`, link));
    }
    // The description, a text box under the name where the picture set it.
    if (desc) extras.push(textBox(descLines, `${name}: description`, link));
    const paras: Para[] = head ? [{ runs: [runOf(head, nameText), ...(badgeText ? [runOf(badgeText, badgeRun)] : [])], align: clear ? "ctr" : "l" }] : [];
    // Read from the top when it has a description under it or has grown
    // tall; otherwise the name sits in the middle, wherever PowerPoint wraps it.
    const fromTop = !!head && (!!desc || cell.h > TALL_CELL);
    const top = fromTop ? head!.y - textPx(head!.size) * ASCENT - cell.y : 0;
    return [
      sp({
        id: cellShapes.get(cell.id),
        name,
        descr,
        link,
        box,
        geom: geomOf(cell, CELL_RADIUS),
        fill: fillOf(body, box),
        line: lineOf(body),
        text: txBody(paras, {
          wrap: true,
          inset: { l: len(inset.l), t: len(Math.max(0, top)), r: len(inset.r), b: 0 },
          anchor: fromTop ? "t" : "ctr",
          autofit: "norm",
        }),
      }),
      ...extras,
    ];
  }

  const tree: Array<El | null> = [...frameEls, ...lineEls, ...cellEls, titleEl(kit, input.title, input.size, palette)];
  const name = [...input.title.crumbs, input.title.current].join(" › ");
  return { xml: slideXml(name, kit.bg, tree), rels: kit.rels, cellShapes, linkShapes };
}
