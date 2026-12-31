/**
 * exporters.ts — the built-in export formats.
 *
 * Every exporter is a plain object with a `run(ctx)`, so the set is data, not
 * control flow: a host app adds Terraform or Structurizr output by registering
 * one more entry, and removes PDF by registering `pdf: null`.
 *
 * Image rendering lives in `draw.ts`: one emitter produces draw commands, and
 * the canvas/SVG backends translate them mechanically — the two outputs cannot
 * drift because neither contains a styling decision. Both wrappers here take
 * an optional `ExportPalette`, which is how light-mode exports work.
 */
import { toReactFlow, type DiagramTemplate } from "../contract/schema";
import { splitTemplate } from "../contract/presentation";
import { exportFolder } from "../contract/folder";
import { buildZip, type ZipEntry } from "./zip";
// Imports `./registry-types`, not `./registry` — registry.ts imports
// BUILTIN_EXPORTERS from here, so depending on it directly would be a cycle.
import type { ExportContext, ExporterDef, ResolvedRegistry } from "./registry-types";
import { NothingToExport, closedKindsOf, registryFor, registryValidateOptions } from "./registry-types";
import { emitOptions, emitTemplate, type ExportPalette, type PictureOptions } from "./draw";
import { storesFields } from "../contract/coverage";
import { schemaDiff } from "../contract/schema-diff";
import { NO_BOUNDARY_MAPS, boundaryTable } from "../contract/boundary-table";
import { loadIconImages } from "./svg-icon";
import { TEXT_FORMATS, type TextFormat, type TextFormatId } from "./text-formats";
import { buildSchemaReportHtml } from "./schema-report-html";
import {
  blobToUint8,
  buildSinglePageJpegPdf,
  canvasToBlob,
  emittedToCanvas,
  emittedToSvg,
  type RenderedCanvas,
} from "./export-helpers";

export { DARK_EXPORT_PALETTE, LIGHT_EXPORT_PALETTE, emitTemplate } from "./draw";
export type { ExportPalette, DrawCmd } from "./draw";
export type { RenderedCanvas } from "./export-helpers";

// ─── Canvas (PNG + PDF) ──────────────────────────────────────────────────────

/** Render a template to an offscreen canvas. Throws in a non-DOM environment. */
export function renderTemplateToCanvas(
  template: DiagramTemplate,
  registry: ResolvedRegistry,
  scale = 2,
  palette: Partial<ExportPalette> = {},
  /** The dress, as the host has it — see `PictureOptions` for the coercion. */
  opts: PictureOptions = {},
): RenderedCanvas {
  return emittedToCanvas(emitTemplate(template, registry, palette, emitOptions(opts)), scale);
}

// ─── SVG ─────────────────────────────────────────────────────────────────────

/** Vector export — opens in Figma/Illustrator and stays editable. */
export function renderTemplateToSvg(
  template: DiagramTemplate,
  registry: ResolvedRegistry,
  palette: Partial<ExportPalette> = {},
  opts: PictureOptions & { gridId?: string } = {},
): string {
  return emittedToSvg(emitTemplate(template, registry, palette, emitOptions(opts)), opts);
}

// ─── Text ────────────────────────────────────────────────────────────────────

export { renderTemplateToC4Puml } from "./c4-plantuml";
export { renderTemplateToPlantUml } from "./plantuml";
export { renderTemplateToMermaid } from "./mermaid";

// ─── The built-in registry ───────────────────────────────────────────────────

const json = (value: unknown) => new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });

/** A folder export's file map as archive entries, paths intact. */
function zipEntries(files: ReadonlyMap<string, string>): ZipEntry[] {
  const encoder = new TextEncoder();
  return [...files].map(([name, text]) => ({ name, data: encoder.encode(text) }));
}


const PPTX_TYPE = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** The Export menu's section for what a document specifies, as tables and reports rather than pictures. */
const SPECIFICATION = "Data & specification";

/** The boundary maps of a document as an Excel sheet, or null when it has none. The writer loads when a sheet is asked for, like the deck's. */
export async function boundarySheet(template: DiagramTemplate, registry: ResolvedRegistry, filename: string): Promise<Uint8Array<ArrayBuffer> | null> {
  // With the document's own frames among the kinds, which an open editor's registry has learned and an agent's hasn't.
  const known = registryFor(registry, template);
  const sections = boundaryTable(template, { containerKinds: known.containerKinds, closedKinds: closedKindsOf(known) });
  if (!sections.length) return null;
  const { boundaryXlsx } = await import("./boundary-xlsx");
  return boundaryXlsx(sections, known, `${String(template.meta?.title ?? filename)} — boundary maps`);
}

/** One of the text formats, whose writers load when one is asked for. */
function textExporter(id: TextFormatId): ExporterDef {
  const { label, hint, ending, type, whole, needs }: TextFormat = TEXT_FORMATS[id];
  return {
    label,
    hint,
    ...(whole ? { fullDocument: true } : {}),
    ...(needs ? { available: ({ template }) => needs.has(template) } : {}),
    async run({ template, registry, filename }: ExportContext) {
      const { writeText } = await import("./text-exports");
      return { blob: new Blob([writeText(id, template, filename, registry.containerKinds)], { type }), filename: `${filename}${ending}` };
    },
  };
}

export const BUILTIN_EXPORTERS: Record<string, ExporterDef> = {
  png: {
    label: "PNG image",
    hint: "Raster snapshot at 2x",
    async run({ template, registry, filename, palette, mode, gradients, styleRules, wholeDocument }: ExportContext) {
      // A canvas draws only pictures that have loaded: a host's SVG icons first.
      await loadIconImages(registry);
      const { canvas } = renderTemplateToCanvas(template, registry, 2, palette, { mode, gradients, styleRules, wholeDocument });
      return { blob: await canvasToBlob(canvas, "image/png"), filename: `${filename}.png` };
    },
  },
  pdf: {
    label: "PDF document",
    hint: "Single page, sized to fit",
    async run({ template, registry, filename, palette, mode, gradients, styleRules, wholeDocument }: ExportContext) {
      // The PAGE is sized in CSS pixels, not backing-store pixels: the canvas
      // is rendered at 2x for sharpness, and handing those dimensions to the
      // PDF writer prints the diagram at twice its physical size (a 1036px
      // document came out as a 21-inch page).
      await loadIconImages(registry);
      const { canvas, width, height } = renderTemplateToCanvas(template, registry, 2, palette, { mode, gradients, styleRules, wholeDocument });
      const jpegBlob = await canvasToBlob(canvas, "image/jpeg", 0.92);
      const jpeg = await blobToUint8(jpegBlob);
      return {
        blob: buildSinglePageJpegPdf(jpeg, width, height),
        filename: `${filename}.pdf`,
      };
    },
  },
  svg: {
    label: "SVG vector",
    hint: "Editable in Figma or Illustrator",
    run({ template, registry, filename, palette, mode, gradients, styleRules, wholeDocument }: ExportContext) {
      return {
        blob: new Blob([renderTemplateToSvg(template, registry, palette, { mode, gradients, styleRules, wholeDocument })], { type: "image/svg+xml" }),
        filename: `${filename}.svg`,
      };
    },
  },
  pptx: {
    label: "PowerPoint (.pptx)",
    hint: "A slide per level — native shapes, connectors and groups, editable in PowerPoint",
    // A deck of every level, from the top canvas down through each card's
    // inside — so it takes the whole document, never the one level, slice
    // or selection on screen — dressed as the screen is, like a picture.
    fullDocument: true,
    dressed: true,
    // The OOXML writer loads when a deck is asked for, so an editor that
    // never exports one never ships it (the same split as the HTML page).
    async run({ template, registry, filename, palette, mode, gradients, styleRules }: ExportContext) {
      const { renderTemplateToPptx } = await import("../pptx");
      const bytes = renderTemplateToPptx(template, registry, palette, { mode, gradients, ...(styleRules?.length ? { styleRules } : {}) });
      return {
        blob: new Blob([bytes], { type: PPTX_TYPE }),
        filename: `${filename}.pptx`,
      };
    },
  },
  "pptx-hierarchy": {
    label: "PowerPoint, as a hierarchy (.pptx)",
    hint: "A slide per level of the Hierarchy view — cells and elbow connectors, editable in PowerPoint",
    // Every level of the hierarchy, as the Hierarchy view drills through
    // them — the whole document, like the diagram's deck.
    fullDocument: true,
    async run({ template, registry, filename, palette }: ExportContext) {
      const { renderTemplateToPptx } = await import("../pptx");
      return {
        blob: new Blob([renderTemplateToPptx(template, registry, palette, { view: "hierarchy" })], { type: PPTX_TYPE }),
        filename: `${filename}-hierarchy.pptx`,
      };
    },
  },
  html: {
    label: "Interactive HTML",
    hint: "Self-contained page — search, trace relationships, drill between levels, scrub the timeline",
    // The page carries its own scrubber, so it needs every element and every
    // date — a hide-mode slice would leave it nothing to scrub.
    fullDocument: true,
    // …and the dress the screen has: the key to the notation it shows.
    dressed: true,
    // The page builder — its runtime, panels and task player — loads when an
    // export asks for it, so an editor that never exports HTML never ships it.
    async run(ctx: ExportContext) {
      const { exportHtmlPage } = await import("./html-pipeline");
      return exportHtmlPage(ctx);
    },
  },
  "tasks-md": textExporter("tasks-md"),
  "tasks-csv": textExporter("tasks-csv"),
  "people-csv": textExporter("people-csv"),
  "threats-csv": textExporter("threats-csv"),
  "hotspots-csv": textExporter("hotspots-csv"),
  "dictionary-md": { ...textExporter("dictionary-md"), section: SPECIFICATION },
  "dictionary-csv": { ...textExporter("dictionary-csv"), section: SPECIFICATION },
  "schema-report": {
    label: "Schema change report (HTML)",
    hint: "What changed against the baseline, column by column, and what breaks",
    section: SPECIFICATION,
    fullDocument: true,
    available: ({ template, diffBase }) => !!diffBase && template.nodes.some(storesFields),
    run({ template, diffBase, filename, palette }: ExportContext) {
      if (!diffBase) throw new Error("Open Compare against a baseline first");
      const diff = schemaDiff(diffBase, template);
      const label = (id: string) => template.nodes.find((n) => n.id === id)?.label ?? diffBase.nodes.find((n) => n.id === id)?.label ?? id;
      const page = buildSchemaReportHtml({ diff, label, title: `${String(template.meta?.title ?? filename)} — schema changes`, palette });
      return { blob: new Blob([page], { type: "text/html" }), filename: `${filename}-schema-changes.html` };
    },
  },
  "boundary-xlsx": {
    label: "Boundary maps (.xlsx)",
    hint: "An Excel sheet — a section per box or group, its sources, APIs and technology as rows",
    section: SPECIFICATION,
    // Every map in the document, not the one on screen — and those a reader
    // sees: whether a map starts from the level above can be their own say.
    fullDocument: true,
    dressed: true,
    async run({ template, registry, filename }: ExportContext) {
      const sheet = await boundarySheet(template, registry, filename);
      if (!sheet) throw new NothingToExport(NO_BOUNDARY_MAPS);
      return { blob: new Blob([sheet], { type: XLSX_TYPE }), filename: `${filename}-boundary-maps.xlsx` };
    },
  },
  template: {
    label: "Template (.json)",
    hint: "The schema — save this to your database",
    // A round-trip document, per its own hint. Slicing it under a hide-mode
    // scrub would turn "export → save" into silent deletion of everything the
    // cursor was hiding — the picture formats show the slice, the persistence
    // formats never do.
    fullDocument: true,
    run({ template, filename }: ExportContext) {
      return { blob: json(template), filename: `${filename}.template.json` };
    },
  },
  content: {
    label: "Content (.json)",
    hint: "Architecture without layout — hand this to an AI",
    // Document-shaped: the whole point is that every element is in it.
    fullDocument: true,
    run({ template, registry, filename }: ExportContext) {
      const { content } = splitTemplate(template, registryValidateOptions(registry));
      return { blob: json(content), filename: `${filename}.content.json` };
    },
  },
  layout: {
    label: "Layout (.json)",
    hint: "Positions & routes — pairs with Content",
    fullDocument: true,
    run({ template, registry, filename }: ExportContext) {
      const { presentation } = splitTemplate(template, registryValidateOptions(registry));
      return { blob: json(presentation), filename: `${filename}.layout.json` };
    },
  },
  reactflow: {
    label: "React Flow (.json)",
    hint: "Nodes and edges for @xyflow/react",
    // Document-shaped like `template`: consumers rebuild state from it, so a
    // slice would propagate the same silent loss one hop downstream.
    fullDocument: true,
    run({ template, registry, filename }: ExportContext) {
      // Everything, in its expanded form. The defaults drop every node the
      // active provider hides, fold each collapsed group's contents away, and
      // replace edges into them with synthetic `collapsed:` stand-ins —
      // exactly the silent loss the flag above exists to prevent, one hop
      // downstream. A consumer rebuilding state from this file has to receive
      // the whole document, collapse flags and all, and unfold it itself.
      const rf = toReactFlow(template, {
        containerKinds: registry.containerKinds,
        annotationKinds: registry.annotationKinds,
        applyVisibility: false,
        applyCollapse: false,
      });
      return { blob: json(rf), filename: `${filename}.reactflow.json` };
    },
  },
  mermaid: textExporter("mermaid"),
  markdown: textExporter("markdown"),
  c4puml: textExporter("c4puml"),
  bpmn: textExporter("bpmn"),
  archimate: textExporter("archimate"),
  sql: textExporter("sql"),
  dbml: textExporter("dbml"),
  "folder-full": {
    label: "Folder (.zip)",
    hint: "One folder per node — node.json, edges.json, and the layout sidecar",
    fullDocument: true,
    run({ template, filename }: ExportContext) {
      const out = exportFolder(template, { mode: "full" });
      return { blob: buildZip(zipEntries(out.files)), filename: `${filename}-folder.zip` };
    },
  },
};

/**
 * Exporters that only mean something for a document that CAME from a folder
 * tree — opt-in, so a host that never imports one doesn't grow a menu entry
 * whose output is an empty overrides file. Register with
 * `registry={{ exporters: FOLDER_EXPORTERS }}`.
 */
export const FOLDER_EXPORTERS: Record<string, ExporterDef> = {
  "folder-sidecar": {
    label: "Folder sidecar (.zip)",
    hint: "Only .better-diagrams/ — layout & overrides beside the imported source tree",
    fullDocument: true,
    run({ template, filename }: ExportContext) {
      const out = exportFolder(template, { mode: "sidecar" });
      return { blob: buildZip(zipEntries(out.files)), filename: `${filename}-sidecar.zip` };
    },
  },
};
