/**
 * sequence-exporters.ts — the sequence document's built-in export formats:
 * images through the shared draw-command backends, plus the text formats of
 * text-formats.ts.
 */
import type { ExporterDef } from "./registry-types";
import { emitOptions, type ExportPalette, type PictureOptions } from "./draw";
import { emitSequence } from "./sequence-draw";
import {
  blobToUint8,
  buildSinglePageJpegPdf,
  canvasToBlob,
  emittedToCanvas,
  emittedToSvg,
  type RenderedCanvas,
} from "./export-helpers";
import type { SequenceTemplate } from "../contract/sequence";
import { sequenceTimeline } from "../contract/timeline";
import { SEQUENCE_TEXT_FORMATS, type SequenceTextFormatId } from "./text-formats";

// ─── Image wrappers ──────────────────────────────────────────────────────────

export function renderSequenceToCanvas(
  template: SequenceTemplate,
  scale = 2,
  palette: Partial<ExportPalette> = {},
  /** Loose, like the architecture wrappers: whatever the host threaded in. */
  opts: PictureOptions = {},
): RenderedCanvas {
  return emittedToCanvas(emitSequence(template, palette, emitOptions(opts)), scale);
}

export function renderSequenceToSvg(
  template: SequenceTemplate,
  palette: Partial<ExportPalette> = {},
  opts: PictureOptions = {},
): string {
  return emittedToSvg(emitSequence(template, palette, emitOptions(opts)));
}

export { renderSequenceToMermaid, renderSequenceToPlantUml } from "./sequence-text";

// ─── The exporter table ──────────────────────────────────────────────────────

/** One of the text formats, whose writers load when one is asked for. */
function textExporter(id: SequenceTextFormatId): ExporterDef<SequenceTemplate> {
  const { label, hint, ending, type } = SEQUENCE_TEXT_FORMATS[id];
  return {
    label,
    hint,
    async run({ template, filename }) {
      const { writeSequenceText } = await import("./text-exports");
      return { blob: new Blob([writeSequenceText(id, template, filename)], { type }), filename: `${filename}${ending}` };
    },
  };
}

export const BUILTIN_SEQUENCE_EXPORTERS: Record<string, ExporterDef<SequenceTemplate>> = {
  png: {
    label: "PNG image",
    hint: "Raster at 2x, matches the canvas exactly",
    async run({ template, filename, palette, mode, gradients }) {
      const { canvas } = renderSequenceToCanvas(template, 2, palette, { mode, gradients });
      return { blob: await canvasToBlob(canvas, "image/png"), filename: `${filename}.png` };
    },
  },
  pdf: {
    label: "PDF document",
    hint: "Single page, prints at a sane size",
    async run({ template, filename, palette, mode, gradients }) {
      const { canvas } = renderSequenceToCanvas(template, 2, palette, { mode, gradients });
      const jpeg = await blobToUint8(await canvasToBlob(canvas, "image/jpeg", 0.92));
      return {
        blob: buildSinglePageJpegPdf(jpeg, canvas.width, canvas.height),
        filename: `${filename}.pdf`,
      };
    },
  },
  svg: {
    label: "SVG vector",
    hint: "Editable in Figma / Illustrator",
    run({ template, filename, palette, mode, gradients }) {
      const svg = renderSequenceToSvg(template, palette, { mode, gradients });
      return { blob: new Blob([svg], { type: "image/svg+xml" }), filename: `${filename}.svg` };
    },
  },
  pptx: {
    label: "PowerPoint (.pptx)",
    hint: "Participants, lifelines and messages as native shapes, editable in PowerPoint",
    // The deck writer loads when a deck is asked for — see the architecture
    // editor's PowerPoint export.
    async run({ template, filename, palette, mode, gradients }) {
      const { renderSequenceToPptx } = await import("../pptx");
      return {
        blob: new Blob([renderSequenceToPptx(template, palette, { mode, gradients })], {
          type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        }),
        filename: `${filename}.pptx`,
      };
    },
  },
  html: {
    label: "Interactive HTML",
    hint: "Self-contained page with a timeline scrubber",
    fullDocument: true,
    // The page builder loads when an export asks for it — see the
    // architecture editor's HTML exporter.
    async run({ template, filename, palette, mode, gradients }) {
      const { buildTimelineHtml } = await import("./html-export");
      const page = buildTimelineHtml({
        svg: renderSequenceToSvg(template, palette, { mode, gradients }),
        title: String(template.meta?.title ?? filename),
        stops: sequenceTimeline(template).stops,
        palette,
      });
      return { blob: new Blob([page], { type: "text/html" }), filename: `${filename}.html` };
    },
  },
  json: {
    label: "Sequence JSON",
    hint: "The document itself — re-importable",
    // "Re-importable" is the whole point — a hide-mode slice would re-import
    // as a document with the future steps genuinely deleted.
    fullDocument: true,
    run({ template, filename }) {
      return {
        blob: new Blob([JSON.stringify(template, null, 2)], { type: "application/json" }),
        filename: `${filename}.sequence.json`,
      };
    },
  },
  mermaid: textExporter("mermaid"),
  markdown: textExporter("markdown"),
  plantuml: textExporter("plantuml"),
};
