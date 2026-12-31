/**
 * text.ts — DrawingML text bodies (`p:txBody`).
 *
 * Text is set in the theme's body font (`+mn-lt`, Arial) or a monospace
 * face for the picture's code-ish labels, at the size the picture drew it,
 * converted to points at the slide's scale. The picture measures text with a
 * fixed per-glyph estimate rather than a real font, and PowerPoint sets it in
 * whatever its fonts actually are — so a body that has room to wrap wraps,
 * and `normAutofit` lets PowerPoint shrink what its own font sets too wide.
 */
import { attrs, esc, solidFill, type Rgba } from "./xml";

export interface Run {
  text: string;
  /** Points. */
  size: number;
  bold?: boolean;
  color: Rgba | null;
  /** Extra opacity on top of the colour's own. */
  alpha?: number;
  font?: "sans" | "mono";
}

export interface Para {
  runs: Run[];
  align?: "l" | "ctr" | "r";
  /** Space before the paragraph, points. */
  spaceBefore?: number;
}

export interface BodyOptions {
  wrap: boolean;
  /** Insets in EMU. */
  inset: { l: number; t: number; r: number; b: number };
  anchor: "t" | "ctr" | "b";
  /** `norm`: shrink on overflow; `shape`: grow the box to its text; `none`. */
  autofit: "norm" | "shape" | "none";
  /** Text turned to read up the shape (a swimlane's name down its band). */
  vert?: "vert270";
}

/** Hundredths of a point, as `sz` wants them — PowerPoint takes 1pt to 4000pt. */
const sz = (pt: number) => Math.max(100, Math.min(400000, Math.round(pt * 100)));

/** Consolas ships with Office on both platforms; the pitch family lets a reader without it fall back to a fixed-width face. */
const MONO_FACE = "Consolas";

function runXml(run: Run): string {
  const rPr =
    `<a:rPr${attrs({ lang: "en-US", sz: sz(run.size), b: run.bold ? 1 : undefined, dirty: 0 })}>` +
    solidFill(run.color, run.alpha ?? 1) +
    (run.font === "mono"
      ? `<a:latin typeface="${MONO_FACE}" pitchFamily="49"/><a:cs typeface="${MONO_FACE}" pitchFamily="49"/>`
      : `<a:latin typeface="+mn-lt"/>`) +
    "</a:rPr>";
  // A hard line break inside a run is `<a:br>`, which carries its own run
  // properties so the line after it keeps the size.
  const lines = run.text.split(/\r?\n/);
  return lines
    .map((line, i) => (i ? `<a:br>${rPr}</a:br>` : "") + (line ? `<a:r>${rPr}<a:t>${esc(line)}</a:t></a:r>` : ""))
    .join("");
}

function paraXml(p: Para): string {
  const pPr =
    p.align || p.spaceBefore
      ? `<a:pPr${attrs({ algn: p.align })}>` +
        (p.spaceBefore ? `<a:spcBef><a:spcPts val="${Math.max(0, Math.min(158400, Math.round(p.spaceBefore * 100)))}"/></a:spcBef>` : "") +
        "</a:pPr>"
      : "";
  const size = p.runs[0]?.size ?? 12;
  return `<a:p>${pPr}${p.runs.map(runXml).join("")}<a:endParaRPr lang="en-US" sz="${sz(size)}" dirty="0"/></a:p>`;
}

/** The words of a table's cell: its insets and anchor are the cell's own. */
export const cellBody = (paras: readonly Para[]): string => `<a:txBody><a:bodyPr/><a:lstStyle/>${paras.map(paraXml).join("")}</a:txBody>`;

/** A whole `p:txBody`. An empty paragraph list still writes one paragraph: a shape with no text can be typed into. */
export function txBody(paras: readonly Para[], opts: BodyOptions): string {
  const bodyPr =
    `<a:bodyPr${attrs({
      vert: opts.vert,
      wrap: opts.wrap ? "square" : "none",
      lIns: Math.max(0, Math.round(opts.inset.l)),
      tIns: Math.max(0, Math.round(opts.inset.t)),
      rIns: Math.max(0, Math.round(opts.inset.r)),
      bIns: Math.max(0, Math.round(opts.inset.b)),
      rtlCol: 0,
      anchor: opts.anchor,
    })}>` +
    (opts.autofit === "norm" ? "<a:normAutofit/>" : opts.autofit === "shape" ? "<a:spAutoFit/>" : "<a:noAutofit/>") +
    "</a:bodyPr>";
  const body = paras.length ? paras.map(paraXml).join("") : '<a:p><a:endParaRPr lang="en-US" dirty="0"/></a:p>';
  return `<p:txBody>${bodyPr}<a:lstStyle/>${body}</p:txBody>`;
}
