/**
 * deck.ts — a diagram as a PowerPoint deck of native, editable shapes.
 *
 * One slide per level: the top canvas first, then the inside of every card
 * that has one, depth first — each card on a slide links (in a slideshow, a
 * click) to the slide of its inside, each drill slide's frame and title lead
 * back up, and a faded stand-in for an outside element leads to where it
 * lives. Every box is one PowerPoint shape with its name as its text, every
 * line a connector glued to the shapes it joins, every group a real group.
 * A title slide comes first (`titleSlide`), and each slide's speaker notes
 * say what the level is and what each box on it is.
 *
 * The same levels read as a hierarchy (`view: "hierarchy"`) are
 * hierarchy.ts's deck, and a sequence diagram is sequence.ts's; what every
 * deck shares — its slide size, title slide, notes and package — is
 * assemble.ts's.
 *
 * The OOXML is written here, by hand, as the PDF and ZIP writers are: no
 * dependency, and the same document exports the same bytes. The module is
 * loaded on demand (`import()` from the built-in exporters), so an editor that
 * never exports a deck never ships it.
 */
import { boundaryMapIds, scopedView } from "../contract/scope";
import { levelScenerySide } from "../contract/boundary-views";
import { cardParentIdsOf, levelResolver } from "../contract/layout-frames";
import { GHOST_NODE_PREFIX, BOUNDARY_NODE_PREFIX, type DiagramTemplate, type ViewNode } from "../contract/schema";
import type { SequenceTemplate } from "../contract/sequence";
import type { StyleRule } from "../contract/style-rules";
import { listThreats, threatName, threatState, THREAT_OPEN_COLOR, THREAT_SETTLED_COLOR, type ThreatEntry } from "../contract/threats";
import { DARK_EXPORT_PALETTE, drawnGeometry, emitOptions, emitTemplate, makeSkin, mix, type ExportPalette } from "../react/draw";
import { resolveStudioMode } from "../react/theme";
import { closedKindsOf, registryFor, type ResolvedRegistry } from "../react/registry-types";
import { deckSize, fitFor, levelNotes, metaDescription, packDeck, titleDeckSlide, type DeckSlide } from "./assemble";
import { buildHierarchyDeck } from "./hierarchy";
import { buildSequenceDeck } from "./sequence";
import { buildSlide, type BuiltSlide, type LevelPicture, type SlideLink } from "./slide";
import { tableSlides } from "./table";

/** How the deck is dressed — the picture exports' own settings, so a deck looks like the screen — and what it holds. */
export interface PptxOptions {
  /**
   * The dress, as the screen wears it: `"technical"` (the default) or
   * `"marketing"`. Anything else is technical, as for the picture exports.
   */
  mode?: "technical" | "marketing" | (string & {});
  /** Marketing's gradients (`true`, the default) or its flat coat. */
  gradients?: boolean;
  /** A host's own style rules, applied after the document's — as on the canvas. */
  styleRules?: readonly StyleRule[];
  /**
   * A title slide first (`true`, the default): the document's `meta.title`,
   * its `meta.description` (or `meta.subtitle`) under it, and a contents list
   * linking to every slide after it.
   */
  titleSlide?: boolean;
  /**
   * What the slides draw: the diagram (`"diagram"`, the default) — a slide
   * per level, the top canvas then each card's inside — or the same levels
   * read as a hierarchy (`"hierarchy"`), as the editor's Hierarchy view draws
   * them: cells as wide as what is reached through them, and elbow
   * connectors down to what is under them. Not read for a sequence diagram.
   */
  view?: "diagram" | "hierarchy";
  /** The hierarchy reading's own setting — what its "Show all" does on screen. */
  hierarchy?: {
    /** Leave nothing out and fold nothing: every element and line of each level. Default false. */
    showAll?: boolean;
  };
}

interface Level {
  /** The card whose inside this is; null for the top canvas. */
  focus: string | null;
  /** The cards above it, top first. */
  path: string[];
}

/**
 * Every box with a slide of its own: a card with something inside, a box or a
 * group with a boundary map, inferred or made, and one with something beside
 * it that only its own level shows. A group's inside is on the slide the group
 * is on, so without a map it has none.
 */
function openedIds(template: DiagramTemplate, registry: ResolvedRegistry): Set<string> {
  const { containerKinds } = registry;
  return new Set([
    ...cardParentIdsOf(template, containerKinds),
    ...template.nodes.flatMap((n) => (n.outside && n.parentId ? [n.parentId] : [])),
    ...boundaryMapIds(template, { containerKinds, closedKinds: closedKindsOf(registry) }),
  ]);
}

/** The most levels the contents lists with every map among them: past it, the maps are left to the boxes they open from. */
const CONTENTS_MAX = 42;

/**
 * The levels, as slides: the top canvas, then every box with a slide of its
 * own (`cards`), depth first in document order — each card's inside directly after the
 * slide it sits on, and the insides within it after that.
 */
function deckLevels(template: DiagramTemplate, cards: ReadonlySet<string>, containerKinds?: readonly string[]): Level[] {
  const levelOf = levelResolver(template, cardParentIdsOf(template, containerKinds));
  const under = new Map<string | null, string[]>();
  for (const n of template.nodes) {
    if (!cards.has(n.id)) continue;
    const home = levelOf(n.id);
    const list = under.get(home);
    if (list) list.push(n.id);
    else under.set(home, [n.id]);
  }
  const out: Level[] = [];
  const walk = (focus: string | null, path: string[], seen: Set<string>) => {
    out.push({ focus, path });
    for (const card of under.get(focus) ?? []) {
      if (seen.has(card)) continue;
      walk(card, focus === null ? path : [...path, focus], new Set([...seen, card]));
    }
  };
  walk(null, [], new Set());
  return out;
}

/**
 * The deck as `.pptx` bytes.
 *
 * @param template A validated architecture document (a sequence diagram is
 *   `renderSequenceToPptx`'s).
 * @param registry The resolved registry — kinds, icons, colours.
 * @param palette The export palette, as for the SVG and PNG exports: a light
 *   one gives a light deck.
 */
export function renderTemplateToPptx(
  template: DiagramTemplate,
  registry: ResolvedRegistry,
  palette: Partial<ExportPalette> = {},
  options: PptxOptions = {},
): Uint8Array<ArrayBuffer> {
  return (options.view === "hierarchy" ? buildHierarchyDeck : buildDeck)(template, registryFor(registry, template), palette, options).bytes;
}

/**
 * A sequence diagram as a `.pptx` deck: one slide of native shapes — the
 * participants as boxes holding their names, their lifelines dashed lines,
 * each message an arrow in its style (a sync call's filled head, an async
 * call's dashes and open head, a reply's dots), the activation bars,
 * fragments and notes — after the title slide.
 *
 * @param template A validated sequence document.
 * @param palette The export palette, as for the SVG and PNG exports.
 * @param options The dress and the title slide; `view`, `hierarchy` and
 *   `styleRules` are the architecture deck's and are not read.
 */
export function renderSequenceToPptx(
  template: SequenceTemplate,
  palette: Partial<ExportPalette> = {},
  options: PptxOptions = {},
): Uint8Array<ArrayBuffer> {
  return buildSequenceDeck(template, palette, options).bytes;
}

/** The threat list, on as many slides as it takes: the open ones first, as they are marked on the pictures. */
function threatSlides(threats: readonly ThreatEntry[], size: { cx: number; cy: number }, palette: ExportPalette, back: SlideLink): DeckSlide[] {
  const state = (t: ThreatEntry) => mix(t.status ? THREAT_SETTLED_COLOR : THREAT_OPEN_COLOR, palette.text, 0.62);
  return tableSlides({
    size,
    palette,
    title: "Threats",
    back,
    columns: [
      { head: "Status", share: 0.09 },
      { head: "Threat", share: 0.15 },
      { head: "Severity", share: 0.09 },
      { head: "Where", share: 0.2 },
      { head: "What could happen", share: 0.235 },
      { head: "What was done", share: 0.235 },
    ],
    rows: threats.map((t) => [
      { text: threatState(t), bold: true, color: state(t) },
      { text: threatName(t.type), bold: true },
      { text: t.severity ? t.severity.charAt(0).toUpperCase() + t.severity.slice(1) : "" },
      { text: t.where },
      { text: t.text ?? "" },
      { text: t.answer ?? "" },
    ]),
  });
}

/** What the tests read: the bytes, and each level slide's number and its map from element to shape. */
export interface BuiltDeck {
  bytes: Uint8Array<ArrayBuffer>;
  slides: Array<Pick<BuiltSlide, "nodeShapes" | "edgeShapes"> & { focus: string | null; number: number }>;
  size: { cx: number; cy: number };
}

export function buildDeck(
  template: DiagramTemplate,
  registry: ResolvedRegistry,
  paletteOverride: Partial<ExportPalette> = {},
  options: PptxOptions = {},
): BuiltDeck {
  const palette: ExportPalette = { ...DARK_EXPORT_PALETTE, ...paletteOverride };
  const mode = resolveStudioMode(options.mode);
  const skin = makeSkin(mode, palette, options.gradients !== false);
  const containerKinds = registry.containerKinds;
  const cards = openedIds(template, registry);
  const levels = deckLevels(template, cards, containerKinds);
  // The levels' slides come after the title slide, when there is one.
  const first = options.titleSlide === false ? 1 : 2;
  const slideOf = new Map(levels.map((l, i) => [l.focus, i + first]));
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const levelOf = levelResolver(template, cardParentIdsOf(template, containerKinds));
  const rootName = String(template.meta?.title ?? "").trim() || "Overview";
  const labelOf = (id: string) => byId.get(id)?.label.trim() || id;

  // The `⊞ N` a card with an inside wears, as the canvas shows it: what says
  // "this opens" on a slide where the card is also a link.
  const drillCounts: Record<string, number> = {};
  for (const n of template.nodes) if (n.parentId && cards.has(n.parentId)) drillCounts[n.parentId] = (drillCounts[n.parentId] ?? 0) + 1;
  // One with only a map has a `⊞` alone, and the box itself is the link.
  const holds = new Set(template.nodes.map((n) => n.parentId));
  const mapOnly = new Set([...cards].filter((id) => !holds.has(id)));
  const mapLinks = Object.fromEntries([...mapOnly].map((id) => [id, ""]));

  // Each level drawn once, by the picture export's own emitter.
  const pictures: LevelPicture[] = levels.map((level) => {
    const view = level.focus === null ? template : scopedView(template, level.focus, { containerKinds });
    // The page's title block and version tag are the picture's chrome; the
    // slide has a title of its own.
    const bare = { ...view, meta: { ...view.meta, title: undefined, versionTag: undefined } };
    const emitted = emitTemplate(
      bare,
      registry,
      palette,
      emitOptions({
        mode,
        gradients: options.gradients,
        drillCounts,
        mapLinks,
        ...(options.styleRules?.length ? { styleRules: options.styleRules } : {}),
        ...(view !== template ? { wholeDocument: template } : {}),
      }),
    );
    return { view, emitted, geometry: drawnGeometry(view, registry) };
  });

  const size = deckSize(pictures.map((p) => p.emitted));

  const built = levels.map((level, i) => {
    const picture = pictures[i]!;
    const links = new Map<string, SlideLink>();
    for (const { node } of picture.geometry.nodes) {
      const id = node.id;
      if (levelScenerySide(id)) continue;
      if (id.startsWith(BOUNDARY_NODE_PREFIX)) {
        // The frame of a drill level: back to the level it sits on.
        const parentSlide = slideOf.get(level.path.length ? level.path[level.path.length - 1]! : null);
        if (parentSlide) links.set(id, { slide: parentSlide, tooltip: `Back to ${level.path.length ? labelOf(level.path[level.path.length - 1]!) : rootName}` });
      } else if (id.startsWith(GHOST_NODE_PREFIX)) {
        // A stand-in for something outside: to its inside if it has one,
        // else to the level where it lives.
        const real = id.slice(GHOST_NODE_PREFIX.length);
        const target = cards.has(real) ? slideOf.get(real) : slideOf.get(levelOf(real));
        if (target) links.set(id, { slide: target, tooltip: cards.has(real) ? `Open ${labelOf(real)}` : `Go to ${labelOf(real)}` });
      } else if (cards.has(id) && slideOf.has(id)) {
        links.set(id, { slide: slideOf.get(id)!, tooltip: `Open ${labelOf(id)}` });
      }
    }
    const crumbs = level.focus === null ? [] : [rootName, ...level.path.map(labelOf)];
    const backTo = level.focus === null ? undefined : slideOf.get(level.path.length ? level.path[level.path.length - 1]! : null);
    const slide = buildSlide({
      picture,
      fit: fitFor(picture.emitted, size),
      size,
      title: {
        crumbs,
        current: level.focus === null ? rootName : labelOf(level.focus),
        ...(backTo ? { back: { slide: backTo, tooltip: `Back to ${crumbs[crumbs.length - 1]}` } } : {}),
      },
      links,
      registry,
      palette,
      marketing: skin.marketing,
      radius: skin.radius,
      groupRadius: skin.groupRadius,
    });
    // The notes: what the level is, then what each box on it is. A stand-in
    // for something outside, or the frame of the level, is that thing's.
    const own = level.focus === null ? metaDescription(template.meta) : byId.get(level.focus)?.description;
    const boxes = picture.geometry.nodes
      .filter(({ node }) => !node.id.startsWith(GHOST_NODE_PREFIX) && !node.id.startsWith(BOUNDARY_NODE_PREFIX))
      .map(({ node }) => ({ name: node.label.trim() || node.id, description: node.description }));
    // A crowded side's name for the rest says there how many, and here who.
    for (const { node } of picture.geometry.nodes) {
      const { more } = node as ViewNode;
      if (more?.names.length) boxes.push({ name: `${node.label.charAt(0).toUpperCase()}${node.label.slice(1)}`, description: more.names.join(", ") });
    }
    return { ...slide, focus: level.focus, number: i + first, notes: levelNotes(own, boxes) };
  });

  const slides: DeckSlide[] = built.map(({ xml, rels, notes }) => ({ xml, rels, notes }));
  // What threatens it, as a list after the pictures that mark where.
  const threats = template.settings?.threats === "hide" ? [] : listThreats(template);
  const open = threats.filter((t) => !t.status).length;
  if (threats.length) slides.push(...threatSlides(threats, size, palette, { slide: first, tooltip: `Back to ${rootName}` }));
  if (first > 1) {
    const depthOf = (l: Level) => (l.focus === null ? 0 : l.path.length + 1);
    const maps = levels.filter((l) => l.focus !== null && mapOnly.has(l.focus)).length;
    const insides = levels.length - maps;
    const listed = levels.map((level, i) => ({ level, slide: i + first })).filter(({ level }) => levels.length <= CONTENTS_MAX || level.focus === null || !mapOnly.has(level.focus));
    slides.unshift(
      titleDeckSlide({
        size,
        palette,
        title: String(template.meta?.title ?? "").trim() || "Untitled diagram",
        subtitle: metaDescription(template.meta),
        facts: [
          ...(insides > 1 ? [`${insides} levels`] : []),
          ...(maps ? [`${maps} boundary map${maps === 1 ? "" : "s"}`] : []),
          ...(threats.length ? [open ? `${open} threat${open === 1 ? "" : "s"} open` : "Every threat settled"] : []),
          ...(template.meta?.versionTag ? [String(template.meta.versionTag)] : []),
        ],
        contents: [
          ...listed.map(({ level: l, slide }) => ({ label: l.focus === null ? rootName : labelOf(l.focus), depth: depthOf(l), slide })),
          ...(threats.length ? [{ label: "Threats", depth: 0, slide: levels.length + first }] : []),
        ],
        first,
      }),
    );
  }
  return {
    bytes: packDeck(slides, size, palette, rootName),
    slides: built.map(({ nodeShapes, edgeShapes, focus, number }) => ({ nodeShapes, edgeShapes, focus, number })),
    size,
  };
}
