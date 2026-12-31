/**
 * html-pipeline.ts — the interactive HTML export: the page's path list, its
 * search and relationship data, one pre-rendered view per drill level, and
 * the page itself.
 *
 * Kept out of exporters.ts so the editor bundle doesn't carry the page's
 * runtime: the HTML exporter imports this when it runs.
 */
import {
  EDGE_COLOR_HEX,
  ghostSourceId,
  GHOST_NODE_PREFIX,
  hiddenInline,
  isBoundaryNodeId,
  isGhostNodeId,
  type DiagramTemplate,
} from "../contract/schema";
import { templateTimeline } from "../contract/timeline";
import { boundaryMapIds, drillableIds, focusPath, scopedView } from "../contract/scope";
import { levelScenerySide } from "../contract/boundary-views";
// Imports `./registry-types`, not `./registry` — registry.ts imports
// BUILTIN_EXPORTERS from here, so depending on it directly would be a cycle.
import { closedKindsOf, registryFor, type ExportContext, type ExportResult, type ResolvedRegistry } from "./registry-types";
import { renderTemplateToSvg } from "./exporters";
import { emittedToSvg } from "./export-helpers";
import { hasHierarchy, hierarchyView, type HierarchyOptions } from "../contract/hierarchy";
import { actorKindsOf, emitHierarchy, hierarchyLeftOut } from "./hierarchy-picture";
import { DARK_EXPORT_PALETTE, drawnElements, paletteRecord, type ExportPalette, type PictureOptions } from "./draw";
import { drillDepth, levelLabelAt } from "../contract/c4";
import {
  buildMultiViewHtml,
  buildTimelineHtml,
  isLightHex,
  type HtmlPathEntry,
  type ViewEntry,
  levelHash,
} from "./html-export";
import { explorerDocument, explorerLevel, FINDINGS_CAP, type ExplorerLevel, type HtmlExplorerData } from "./html-explorer";
import { hasTasks, htmlTaskData } from "./html-tasks";
import { lintTemplate } from "../contract/lint";
import { storesFields } from "../contract/coverage";
import { governanceReport } from "../contract/dictionary";
import { hasThreats, listThreats } from "../contract/threats";
import { modelStructure, summarizeStructure } from "../contract/structure";
import { transientPathColors } from "./path-view";
import { DARK_THEME, LIGHT_THEME } from "./theme";
import { pathColor, resolvePath } from "../contract/paths";

// ─── Interactive HTML: paths ─────────────────────────────────────────────────

/**
 * The document's paths, resolved for the HTML player: members by the tag the
 * SVG backend stamps on their group, colours as hex from the export palette
 * so a light export glows in its light-theme hues.
 */
function htmlPathEntries(
  template: DiagramTemplate,
  palette: Partial<ExportPalette> | undefined,
): HtmlPathEntry[] {
  const edgeHex: Record<string, string> = { ...EDGE_COLOR_HEX, ...paletteRecord(palette?.edgeColors) };
  return (template.paths ?? []).map((path, i) => {
    const resolved = resolvePath(template, path);
    return {
      id: path.id,
      title: path.title,
      color: edgeHex[pathColor(path, i)] ?? EDGE_COLOR_HEX.slate,
      members: resolved.steps.map((step) => ({
        el: `${step.kind}:${step.id}`,
        step: step.index,
        steps: resolved.steps.length,
        ...(step.reversed ? { reversed: true } : {}),
      })),
    };
  });
}

/** The boxes with nothing inside that still have a level of their own: a boundary map, inferred or made. */
function mapOnlyIds(template: DiagramTemplate, registry: ResolvedRegistry): string[] {
  const inside = new Set(drillableIds(template));
  return boundaryMapIds(template, { containerKinds: registry.containerKinds, closedKinds: closedKindsOf(registry) }).filter((id) => !inside.has(id));
}

// ─── Interactive HTML: search and relationship analysis ──────────────────────

/**
 * What the interactive HTML page's search and relationship analysis read
 * (see html-explorer.ts): the document's structural slice, what each level's
 * SVG draws — the root, and one level per node that opens, exactly the levels
 * the page pre-renders — the drill stack that shows each nested node, and
 * the route colours in the export palette's hues. `maps` are the boxes that
 * open on a boundary map alone, when the caller has worked them out.
 */
export function htmlExplorerData(
  template: DiagramTemplate,
  registry: ResolvedRegistry,
  palette: Partial<ExportPalette> = {},
  maps: readonly string[] = mapOnlyIds(template, registry),
): HtmlExplorerData {
  registry = registryFor(registry, template);
  const { containerKinds } = registry;
  const levels: Record<string, ExplorerLevel> = { "": explorerLevel(drawnElements(template, containerKinds)) };
  for (const focusId of [...drillableIds(template), ...maps]) {
    levels[focusId] = explorerLevel(drawnElements(scopedView(template, focusId, { containerKinds }), containerKinds));
  }
  const homes: Record<string, string[]> = {};
  for (const n of template.nodes) {
    const stack = focusPath(template, n.id);
    if (stack.length) homes[n.id] = stack;
  }
  const light = isLightHex(palette.bg ?? DARK_EXPORT_PALETTE.bg);
  // Checks run here, not in the page: a host's rules are functions.
  // Threats a document keeps to itself aren't named by its checks here either.
  const threatsTold = template.settings?.threats !== "hide";
  const findings = lintTemplate(template, registry.lintRules).filter((f) => threatsTold || !f.rule.startsWith("threat-"));
  const rules: NonNullable<HtmlExplorerData["rules"]> = {};
  for (const f of findings) {
    const def = registry.lintRules[f.rule];
    rules[f.rule] ??= { label: def?.label ?? f.rule, ...(def?.description ? { description: def.description } : {}) };
  }
  return {
    doc: explorerDocument(template),
    levels,
    homes,
    // Where the editor starts them with nothing lit: past the document's own
    // paths, so a route never wears a path's colour.
    routeColors: transientPathColors(10, [], (template.paths ?? []).length),
    edgeHex: { ...EDGE_COLOR_HEX, ...paletteRecord(palette.edgeColors) },
    routeColor: palette.routeColor ?? ((light ? LIGHT_THEME.routeColor : DARK_THEME.routeColor) as string),
    ...(template.nodes.some(storesFields) ? { governance: governanceReport(template) } : {}),
    ...(template.nodes.filter(storesFields).length >= 2 ? { structure: summarizeStructure(template, modelStructure(template)) } : {}),
    ...(threatsTold && hasThreats(template) ? { threats: listThreats(template) } : {}),
    ...(template.analyses?.length ? { analyses: template.analyses } : {}),
    ...(findings.length
      ? {
          // A fix acts on the document; the page cannot, so findings travel without one.
          findings: findings.slice(0, FINDINGS_CAP).map(({ fix: _fix, ...f }) => f),
          ...(findings.length > FINDINGS_CAP ? { findingsTruncated: findings.length - FINDINGS_CAP } : {}),
          rules,
        }
      : {}),
  };
}

// ─── Interactive HTML: the hierarchy ─────────────────────────────────────────

/** A level's hierarchy, as the page carries it: its pictures, and what a click on one of its cells opens. */
interface LevelHierarchy {
  /** The plain reading and, when that leaves something out, the Show all one — each an `<svg data-face>`. */
  svg: string;
  /** `data-el` → the level a click on it opens, for what the diagram's own clicks don't already cover. */
  drills: Record<string, string>;
  /** What the plain reading leaves out, in words; absent when it leaves nothing out. */
  leftOut?: string;
}

/**
 * Each level's hierarchy, drawn as the editor's Hierarchy view draws it, by
 * level key ("" the top). Nothing is folded away — a page can't open a fold,
 * and it scrolls — and a level the view has nothing to say about (no lines,
 * no groups) has none, as the editor's button is off there.
 */
export function htmlHierarchies(
  template: DiagramTemplate,
  registry: ResolvedRegistry,
  palette: Partial<ExportPalette> = {},
): Map<string, LevelHierarchy> {
  registry = registryFor(registry, template);
  const kinds: HierarchyOptions = {
    containerKinds: registry.containerKinds,
    annotationKinds: registry.annotationKinds,
    pointKinds: registry.pointKinds,
    actorKinds: actorKindsOf(registry),
    maxCells: Infinity,
  };
  const parents = new Set(drillableIds(template));
  /** The view that SHOWS a node — its parent's level, or the root. */
  const homeViewOf = (id: string) => focusPath(template, id).at(-1) ?? "";
  const out = new Map<string, LevelHierarchy>();
  ["", ...parents].forEach((key, i) => {
    const opts = { ...kinds, focusId: key || null };
    if (!hasHierarchy(template, opts)) return;
    const plain = hierarchyView(template, opts);
    const leftOut = hierarchyLeftOut(plain) ?? undefined;
    const picture = (view: typeof plain, face: string) =>
      emittedToSvg(emitHierarchy(view, registry, palette, { document: template }), { gridId: `as-hier-v${i}-${face}` }).replace(
        /^<svg /,
        `<svg data-face="${face}"${face === "hierarchy" && leftOut ? " data-all" : ""} role="img" aria-label="Hierarchy" `,
      );
    const drills: Record<string, string> = {};
    for (const cell of plain.cells) {
      if (cell.role === "context") drills[`node:${GHOST_NODE_PREFIX}${cell.id}`] = homeViewOf(cell.id);
      else if (cell.role === "boundary") drills[`node:${cell.id}`] = homeViewOf(key);
      else if (parents.has(cell.id)) drills[`node:${cell.id}`] = cell.id;
    }
    out.set(key, {
      svg: [picture(plain, "hierarchy"), ...(leftOut ? [picture(hierarchyView(template, { ...opts, showAll: true }), "hierarchy-all")] : [])].join("\n"),
      drills,
      ...(leftOut ? { leftOut } : {}),
    });
  });
  return out;
}

/** A level's diagram beside its hierarchy: the diagram first (what the page reads its size and its rows from), marked as the other face. */
const withHierarchy = (svg: string, hierarchy: LevelHierarchy | undefined) =>
  hierarchy ? `${svg.replace(/^<svg /, '<svg data-face="diagram" ')}\n${hierarchy.svg}` : svg;

/**
 * One `ViewEntry` per drill level: the root, every node with children, and
 * every other with a boundary map (`maps`), each pre-rendered through the SAME
 * pipeline as the canvas. Click targets: a node with children opens its level,
 * a ghost visits its home level, and the boundary frame steps out one level. A
 * node with only a map keeps its click, which says what it is: its `⊞` opens
 * it, and a double-click, as on the canvas.
 */
function buildDrillViews(
  template: DiagramTemplate,
  registry: ResolvedRegistry,
  palette: Partial<ExportPalette> = {},
  dress: PictureOptions = {},
  hierarchies: ReadonlyMap<string, LevelHierarchy> = new Map(),
  maps: readonly string[] = [],
): ViewEntry[] {
  const parents = drillableIds(template);
  const parentSet = new Set(parents);
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const drillHidden = hiddenInline(template, registry.containerKinds);
  const rootLabel = String(template.meta?.title ?? "Overview");
  const labelOf = (id: string) => byId.get(id)?.label ?? id;
  /** The view that SHOWS a node — its parent's level, or the root. */
  const homeViewOf = (id: string) => focusPath(template, id).at(-1) ?? "";

  const crumbFor = (id: string) => [
    { key: "", label: rootLabel },
    ...[...focusPath(template, id), id].map((step) => ({ key: step, label: labelOf(step) })),
  ];

  const mapSet = new Set(maps);
  const mapLinks = Object.fromEntries(maps.map((id) => [id, levelHash([...focusPath(template, id), id])]));
  const opensOn = (nodes: DiagramTemplate["nodes"]) => Object.fromEntries(nodes.flatMap((n) => (mapSet.has(n.id) ? [[`node:${n.id}`, n.id]] : [])));

  const rootDrills: Record<string, string> = {};
  for (const p of parents) {
    // Drill-hidden parents have no box on the root canvas; everything else
    // (cards, frames, chips) is stamped `node:<id>` and clickable.
    if (!drillHidden.has(p)) rootDrills[`node:${p}`] = p;
  }

  const views: ViewEntry[] = [
    {
      key: "",
      crumb: [{ key: "", label: rootLabel }],
      levelLabel: levelLabelAt(template, 0, registry),
      parent: null,
      svg: withHierarchy(renderTemplateToSvg(template, registry, palette, { ...dress, mapLinks, gridId: "as-grid-v0" }), hierarchies.get("")),
      drills: { ...hierarchies.get("")?.drills, ...rootDrills },
      opens: opensOn(template.nodes),
    },
  ];

  [...parents, ...maps].forEach((focusId, i) => {
    const view = scopedView(template, focusId, { containerKinds: registry.containerKinds });
    const drills: Record<string, string> = {};
    for (const n of view.nodes) {
      if (levelScenerySide(n.id)) continue;
      if (isBoundaryNodeId(n.id)) {
        drills[`node:${n.id}`] = homeViewOf(focusId);
      } else if (isGhostNodeId(n.id)) {
        drills[`node:${n.id}`] = homeViewOf(ghostSourceId(n.id));
      } else if (parentSet.has(n.id)) {
        drills[`node:${n.id}`] = n.id;
      }
    }
    views.push({
      key: focusId,
      crumb: crumbFor(focusId),
      levelLabel: levelLabelAt(template, drillDepth(template, focusId, registry), registry, focusId),
      parent: homeViewOf(focusId),
      svg: withHierarchy(
        renderTemplateToSvg(view, registry, palette, {
          ...dress,
          mapLinks,
          // A level's view has lost its settings, its children's parent and
          // its lines out: style rules are judged on the whole document, as
          // the canvas judges them.
          wholeDocument: template,
          gridId: `as-grid-v${i + 1}`,
        }),
        hierarchies.get(focusId),
      ),
      drills: { ...hierarchies.get(focusId)?.drills, ...drills },
      opens: opensOn(view.nodes),
    });
  });
  return views;
}

/** The interactive HTML page for a document — what the "Interactive HTML" exporter downloads. */
export function exportHtmlPage({ template, registry, filename, palette, mode, gradients, styleRules, view, hierarchy, legendFolded, trace }: ExportContext): ExportResult {
  const title = String(template.meta?.title ?? filename);
  const stops = templateTimeline(template).stops;
  const paths = htmlPathEntries(template, palette);
  const maps = mapOnlyIds(template, registry);
  const explorer = { ...htmlExplorerData(template, registry, palette, maps), ...(trace ? { trace } : {}) };
  // A task graph comes alive in the page: checks toggle, the People legend
  // previews and focuses, and checks can be saved back into the file.
  const tasks = hasTasks(template)
    ? htmlTaskData(template, explorer.levels, {
        fileName: `${filename}.html`,
        containerKinds: registry.containerKinds,
        inks: {
          faint: palette?.textFaint ?? DARK_EXPORT_PALETTE.textFaint,
          warn: palette?.warn ?? DARK_EXPORT_PALETTE.warn ?? "#fa8072",
        },
      })
    : undefined;
  // What a reader of the canvas can press, the page's reader can too: a
  // card's ↗ follows its link, and a `⊞ N` says a node opens a level —
  // counted on the whole document, since a level's view drops what is
  // nested deeper than its own children.
  const drillCounts: Record<string, number> = Object.create(null);
  for (const n of template.nodes) if (n.parentId) drillCounts[n.parentId] = (drillCounts[n.parentId] ?? 0) + 1;
  // Rows are drawn as targets too, so the page can pin, mark and open
  // them — and a task's states as parts, so the page can change them; and
  // each line names its ends and the legend its box, so the page can show a
  // node's lines on hover and keep the legend in view.
  const dress = {
    mode,
    gradients,
    ...(styleRules?.length ? { styleRules } : {}),
    fieldHits: true,
    viewerHooks: true,
    links: true,
    drillCounts,
    ...(tasks ? { taskHits: true } : {}),
  };
  // How the page opens is the document's to say (its `settings.html*`); the
  // reader can change each from the page's ⋯ menu.
  const settings = template.settings ?? {};
  const opening = {
    dockLegend: true,
    hoverLines: true,
    allLines: settings.htmlLines !== "hover" && settings.htmlLines !== "structure",
    strictLines: settings.htmlLines === "hover",
    hideTimeline: settings.htmlTimeline === "hide",
    timelineDate: settings.htmlTimelineDate,
    hideLater: settings.htmlLater === "hide",
    hideLegend: settings.htmlLegend === "hide",
    // Folded as the screen had them.
    ...(legendFolded?.length ? { legendFolded } : {}),
  };
  // Each level drawn the editor's other way too, unless the host has
  // switched the hierarchy off; the page opens on the way the screen was.
  const hierarchies = hierarchy === false ? new Map<string, LevelHierarchy>() : htmlHierarchies(template, registry, palette);
  const leftOut: Record<string, string> = {};
  for (const [key, h] of hierarchies) if (h.leftOut) leftOut[key] = h.leftOut;
  const hierarchyOpening = hierarchies.size ? { hierarchy: { open: view === "hierarchy", leftOut } } : {};
  // Any nesting makes the page multi-view: one pre-rendered SVG per level,
  // clickable in place, and so does a boundary map. A flat document without
  // one keeps the single-view page.
  const page = drillableIds(template).length || maps.length
    ? buildMultiViewHtml({
        views: buildDrillViews(template, registry, palette, dress, hierarchies, maps),
        title,
        stops,
        palette,
        paths,
        explorer,
        tasks,
        ...opening,
        ...hierarchyOpening,
      })
    : buildTimelineHtml({
        svg: withHierarchy(renderTemplateToSvg(template, registry, palette, dress), hierarchies.get("")),
        title,
        stops,
        palette,
        paths,
        explorer,
        tasks,
        ...opening,
        ...hierarchyOpening,
      });
  return { blob: new Blob([page], { type: "text/html" }), filename: `${filename}.html` };
}
