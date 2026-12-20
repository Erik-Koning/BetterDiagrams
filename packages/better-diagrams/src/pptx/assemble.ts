/**
 * assemble.ts — what every deck shares, whatever its slides draw: one slide
 * size for the whole deck, each picture's place on its slide, the title
 * slide, the speaker notes, and the package the slides are zipped into.
 *
 * The diagram's deck (deck.ts), the hierarchy's (hierarchy.ts) and the
 * sequence diagram's (sequence.ts) each draw their slides from pictures and
 * hand them here as `DeckSlide`s — the slide's XML, its relationships and
 * its notes — in order, the title slide first when there is one.
 */
import { EDGE_COLOR_HEX } from "../contract/schema";
import { paletteRecord, type Emitted, type ExportPalette } from "../react/draw";
import { zipBytes, type ZipEntry } from "../react/zip";
import { BASE_CX, type SlideFit } from "./kit";
import {
  appPropsXml,
  contentTypesXml,
  corePropsXml,
  notesMasterRelsXml,
  notesMasterXml,
  notesSlideRelsXml,
  notesSlideXml,
  notesThemeColors,
  presentationRelsXml,
  presentationXml,
  presPropsXml,
  REL_TYPE,
  relsXml,
  rootRelsXml,
  slideLayoutRelsXml,
  slideLayoutXml,
  slideMasterRelsXml,
  slideMasterXml,
  tableStylesXml,
  themeXml,
  viewPropsXml,
  type NoteLine,
  type Relationship,
} from "./package";
import { buildTitleSlide } from "./title";
import { EMU_PER_INCH, EMU_PER_PT, EMU_PER_PX, parseColor, type Rgba } from "./xml";

/** PowerPoint's 16:9 slide, 13.333 × 7.5 in. */
export const BASE = { cx: BASE_CX, cy: 6858000 };
/** The largest slide PowerPoint allows: 56 in a side. */
const MAX_SIDE = 56 * EMU_PER_INCH;
/**
 * The smallest scale a level is drawn at: 10px of the picture's text is 8pt
 * on the slide. A level too big to fit the 16:9 slide at that scale gets a
 * bigger slide (every slide in a deck shares one size), never smaller text.
 */
const K_MIN = (8 * EMU_PER_PT) / 10;
/** And the largest — twice life size — so a level of three boxes isn't blown up to fill the slide. */
const K_MAX = 2 * EMU_PER_PX;

/** The slide's own margins, at the base size: an edge, and the title strip above the drawing. */
const MARGIN = 0.2 * EMU_PER_INCH;
const TITLE_STRIP = 0.5 * EMU_PER_INCH;

/**
 * One slide size for the deck: 16:9, as large as the largest picture needs
 * to keep its text at 8pt or more, capped at PowerPoint's 56in.
 */
export function deckSize(pictures: readonly Emitted[]): { cx: number; cy: number } {
  const need = (p: Emitted, u: number) => {
    const w = p.width * K_MIN + 2 * MARGIN * u;
    const h = p.height * K_MIN + (TITLE_STRIP + MARGIN) * u;
    return Math.max(w, (h * 16) / 9);
  };
  let cx = BASE.cx;
  for (let pass = 0; pass < 2; pass++) {
    const u = cx / BASE.cx;
    cx = Math.max(BASE.cx, ...pictures.map((p) => need(p, u)));
  }
  cx = Math.min(MAX_SIDE, Math.round(cx / 12700) * 12700);
  return { cx, cy: Math.round((cx * 9) / 16) };
}

/** Where a picture sits on its slide: centred under the title strip, as large as fits and at most twice life size. */
export function fitFor(p: Emitted, size: { cx: number; cy: number }): SlideFit {
  const u = size.cx / BASE.cx;
  const availW = size.cx - 2 * MARGIN * u;
  const availH = size.cy - (TITLE_STRIP + MARGIN) * u;
  const k = Math.min(availW / p.width, availH / p.height, K_MAX);
  return {
    k,
    px0: -p.originX,
    py0: -p.originY,
    ox: MARGIN * u + (availW - p.width * k) / 2,
    oy: TITLE_STRIP * u + (availH - p.height * k) / 2,
  };
}

/** A slide ready to be packed: its part, its relationships and its notes page (none when empty). */
export interface DeckSlide {
  xml: string;
  rels: Relationship[];
  notes: NoteLine[];
}

/** A document's own words about itself: `meta.description`, else `meta.subtitle`. */
export function metaDescription(meta: Record<string, unknown> | undefined): string | undefined {
  for (const key of ["description", "subtitle"]) {
    const value = meta?.[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

/**
 * A level's notes: its own description, then each box on it that says what
 * it is — name, then description — in the order the slide draws them.
 */
export function levelNotes(own: string | undefined, boxes: ReadonlyArray<{ name: string; description?: string }>): NoteLine[] {
  const lines: NoteLine[] = [];
  if (own?.trim()) lines.push({ text: own.trim() });
  const described = boxes.filter((b) => b.description?.trim());
  if (described.length && lines.length) lines.push({ text: "" });
  for (const b of described) lines.push({ name: b.name, text: b.description!.trim() });
  return lines;
}

/** The title slide, as a deck slide: its notes are the document's description, for the presenter view. */
export function titleDeckSlide(input: {
  size: { cx: number; cy: number };
  palette: ExportPalette;
  title: string;
  subtitle?: string;
  facts: string[];
  contents: Array<{ label: string; depth: number; slide: number }>;
  first: number;
}): DeckSlide {
  const built = buildTitleSlide({ ...input, accent: themeColors(input.palette).accents[0] });
  return { ...built, notes: input.subtitle ? [{ text: input.subtitle }] : [] };
}

/** The deck as `.pptx` bytes: every slide, its notes page, and every part around them. */
export function packDeck(slides: readonly DeckSlide[], size: { cx: number; cy: number }, palette: ExportPalette, title: string): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const entries: ZipEntry[] = [];
  const add = (name: string, text: string) => entries.push({ name, data: encoder.encode(text) });
  const count = slides.length;
  // A notes page for each slide that has something to say, numbered in slide order.
  const notesOf = new Map<number, number>();
  slides.forEach((s, i) => {
    if (s.notes.length) notesOf.set(i + 1, notesOf.size + 1);
  });
  const notes = notesOf.size;
  const theme = themeColors(palette);
  add("[Content_Types].xml", contentTypesXml(count, notes));
  add("_rels/.rels", rootRelsXml());
  add("docProps/core.xml", corePropsXml(title));
  add("docProps/app.xml", appPropsXml(count, notes));
  add("ppt/presentation.xml", presentationXml(count, size, notes > 0));
  add("ppt/_rels/presentation.xml.rels", presentationRelsXml(count, notes > 0));
  add("ppt/presProps.xml", presPropsXml());
  add("ppt/viewProps.xml", viewPropsXml());
  add("ppt/tableStyles.xml", tableStylesXml());
  add("ppt/theme/theme1.xml", themeXml(theme));
  add("ppt/slideMasters/slideMaster1.xml", slideMasterXml(isDark(palette)));
  add("ppt/slideMasters/_rels/slideMaster1.xml.rels", slideMasterRelsXml());
  add("ppt/slideLayouts/slideLayout1.xml", slideLayoutXml());
  add("ppt/slideLayouts/_rels/slideLayout1.xml.rels", slideLayoutRelsXml());
  slides.forEach((slide, i) => {
    const n = notesOf.get(i + 1);
    const rels = n ? [...slide.rels, { id: `rId${slide.rels.length + 1}`, type: REL_TYPE.notesSlide, target: `../notesSlides/notesSlide${n}.xml` }] : slide.rels;
    add(`ppt/slides/slide${i + 1}.xml`, slide.xml);
    add(`ppt/slides/_rels/slide${i + 1}.xml.rels`, relsXml(rels));
  });
  if (notes) {
    add("ppt/notesMasters/notesMaster1.xml", notesMasterXml());
    add("ppt/notesMasters/_rels/notesMaster1.xml.rels", notesMasterRelsXml());
    add("ppt/theme/theme2.xml", themeXml(notesThemeColors(theme.accents)));
    for (const [slide, n] of notesOf) {
      add(`ppt/notesSlides/notesSlide${n}.xml`, notesSlideXml(slides[slide - 1]!.notes));
      add(`ppt/notesSlides/_rels/notesSlide${n}.xml.rels`, notesSlideRelsXml(slide));
    }
  }
  return zipBytes(entries);
}

const GREY: Rgba = { hex: "64748b", alpha: 1 };

export function isDark(palette: ExportPalette): boolean {
  const c = parseColor(palette.bg);
  if (!c) return true;
  const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(c.hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b <= 0.5;
}

/**
 * The theme's colours, from the palette: a shape a reader adds to the deck
 * comes out on its page in its ink, and the accents are the line colours.
 */
export function themeColors(palette: ExportPalette) {
  const c = (v: string | undefined) => parseColor(v) ?? GREY;
  const edges = { ...EDGE_COLOR_HEX, ...paletteRecord(palette.edgeColors) } as Record<string, string>;
  const dark = isDark(palette);
  const page = c(palette.bg);
  const ink = c(palette.text);
  return {
    // A dark deck's colour map makes dk1 the background (see `clrMap`).
    dark1: dark ? page : ink,
    light1: dark ? ink : page,
    dark2: dark ? c(palette.surface2) : c(palette.textDim),
    light2: dark ? c(palette.textDim) : c(palette.surface2),
    accents: [c(edges.sky), c(edges.emerald), c(edges.amber), c(edges.rose), c(edges.violet), c(edges.slate)] as [Rgba, Rgba, Rgba, Rgba, Rgba, Rgba],
    hlink: c(edges.sky),
  };
}
