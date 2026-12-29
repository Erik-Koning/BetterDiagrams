/**
 * render.ts — a diagram file as the picture the editor shows, for an agent to
 * look at what it made: a layout score says two boxes overlap, and nothing
 * about whether the diagram says what it should.
 *
 * The editor's own SVG export, with the app's registry and the view the app
 * opens in. Pure, and no DOM: raster.ts makes a PNG of it.
 */
import { arrangeBest } from "../contract/arrange";
import { autoLayout } from "../contract/layout";
import type { DiagramTemplate } from "../contract/schema";
import { boundaryMapIds, drillableIds, scopedView } from "../contract/scope";
import type { SequenceTemplate } from "../contract/sequence";
import { ownVocabulary } from "../contract/schema";
import { isDiagram } from "../disk/store";
import { emitOptions, emitTemplate } from "../react/draw";
import { emittedToSvg } from "../react/export-helpers";
import { resolveRegistry } from "../react/registry";
import { emitSequence } from "../react/sequence-draw";
import { DARK_THEME, LIGHT_THEME, modeLayoutOptions, paletteFromTheme, type StudioMode } from "../react/theme";
import { checkDiagram, placementOf } from "./check";
import { containerKinds, count, listed, type AgentHost } from "./host";

export const PICTURE_THEMES = ["light", "dark"] as const;
export type PictureTheme = (typeof PICTURE_THEMES)[number];
export const PICTURE_LOOKS = ["marketing", "technical"] as const satisfies readonly StudioMode[];

export interface PictureRequest {
  /** Default light, as the app opens. */
  theme?: PictureTheme;
  /** The editor's presentation. Default marketing, as the app opens. */
  look?: StudioMode;
  /** The id of a box to draw the inside of. Default: the top level. */
  level?: string;
  /** What this picture's own ids start with, for one that shares a page with others. */
  idPrefix?: string;
}

export interface Picture {
  svg: string;
  /** In CSS pixels. */
  width: number;
  height: number;
  /** What an agent should know about the picture: what isn't in it, and what was laid out to draw it. */
  notes: string[];
}

/** The picture of the diagram in `text`, the file `name`; a report instead when it can't be drawn. */
export function drawDiagram(host: AgentHost, name: string, text: string, request: PictureRequest = {}): Picture | { report: string } {
  const look = request.look ?? "marketing";
  // The app's marketing look has its gradients off (documents.js, DEFAULT_VIEW).
  const dress = { mode: look, gradients: false };
  const palette = paletteFromTheme(request.theme === "dark" ? DARK_THEME : LIGHT_THEME);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { report: checkDiagram(host, name, text) };
  }
  if (!isDiagram(raw)) return { report: checkDiagram(host, name, text) };
  const kind = host.kindOf(raw);
  const notes: string[] = [];
  const ids = request.idPrefix ? { gridId: request.idPrefix } : {};
  try {
    if (kind === "sequence") {
      if (request.level) return { report: `${name} is a sequence diagram: it has no levels to draw.` };
      const seq: SequenceTemplate = host.validateDoc("sequence", raw);
      const drawn = emitSequence(seq, palette, emitOptions(dress));
      return { svg: emittedToSvg(drawn, ids), width: drawn.width, height: drawn.height, notes };
    }
    const own = ownVocabulary(raw, host.VALIDATE);
    const registry = resolveRegistry(host.registry);
    const kinds = containerKinds(host, own);
    let whole: DiagramTemplate = host.validateDoc("architecture", raw, own.options);
    const { unplaced, none } = placementOf(whole, raw);
    if (none) {
      const options = { containerKinds: kinds, frames: "all" as const, ...modeLayoutOptions(look) };
      whole = (whole.settings?.arrange ?? "auto") === "auto" ? arrangeBest(whole, options).template : autoLayout(whole, options);
      notes.push("Nothing in the file has a position, so this is drawn as the arrange tool would lay it out. The file wasn't changed.");
    } else if (unplaced.length) {
      notes.push(`${listed(unplaced)} ${unplaced.length === 1 ? "has" : "have"} no position in the file, so ${unplaced.length === 1 ? "it is" : "they are"} drawn at the top left, over whatever is there.`);
    }
    // A group's inside is drawn in place; a box's is a level of its own.
    const frames = new Set(kinds);
    const kindOf = new Map(whole.nodes.map((n) => [n.id, n.kind as string]));
    const open = [...new Set([...drillableIds(whole).filter((id) => !frames.has(kindOf.get(id)!)), ...boundaryMapIds(whole, { containerKinds: kinds })])];
    const { level } = request;
    if (level !== undefined && !kindOf.has(level)) {
      return { report: `No box in ${name} has the id ${level}.${open.length ? ` The ones with an inside to draw: ${listed(open, 24)}.` : " None of its boxes has an inside to draw."}` };
    }
    const drawn = level === undefined ? whole : scopedView(whole, level, { containerKinds: kinds });
    if (level === undefined && open.length) {
      notes.push(`This is the top level. ${count(open.length, "box has an inside", "boxes have an inside")} of ${open.length === 1 ? "its" : "their"} own, drawn by giving its id as level: ${listed(open, 24)}.`);
    }
    // Style rules and the key are judged on the whole document, as on screen.
    const picture = emitTemplate(drawn, registry, palette, emitOptions({ ...dress, ...(drawn === whole ? {} : { wholeDocument: whole }) }));
    return { svg: emittedToSvg(picture, ids), width: picture.width, height: picture.height, notes };
  } catch (error) {
    return { report: `${name} couldn't be drawn: ${(error as Error).message}` };
  }
}
