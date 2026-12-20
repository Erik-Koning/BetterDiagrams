/**
 * xml.ts — the small vocabulary every part of the .pptx writer shares: XML
 * escaping, DrawingML colours, and units.
 *
 * Everything here returns strings. The writer builds each part as text rather
 * than through a DOM, for the reason the PDF and ZIP writers beside the
 * exporters are hand-rolled: it runs headless, needs no dependency, and the
 * bytes it produces are exactly the bytes asked for — no serializer choosing
 * attribute order or namespace prefixes behind our back, which is what keeps
 * the same document exporting the same file.
 */
import { parseColorText } from "../react/color-format";

// ─── Units ───────────────────────────────────────────────────────────────────

/** English Metric Units per inch — DrawingML's coordinate unit. */
export const EMU_PER_INCH = 914400;
/** One point (1/72 in) in EMU. */
export const EMU_PER_PT = 12700;
/** One CSS pixel at 96 dpi in EMU: what a diagram's coordinates are drawn in. */
export const EMU_PER_PX = 9525;

/** An EMU coordinate as the integer every DrawingML coordinate attribute wants. */
export const emu = (value: number): number => {
  const n = Math.round(value);
  // `-0` prints as "0" anyway; this keeps NaN from ever reaching a file.
  return Number.isFinite(n) ? n : 0;
};

/** DrawingML angles are 60000ths of a degree, clockwise, in [0, 21600000). */
export function angle(degrees: number): number {
  const a = Math.round(degrees * 60000) % 21600000;
  return a < 0 ? a + 21600000 : a;
}

// ─── Escaping ────────────────────────────────────────────────────────────────

/**
 * Text for an attribute value or element content. Characters XML 1.0 forbids
 * outright (C0 controls other than tab/newline/return, lone surrogates) are
 * dropped rather than escaped: there is no escape for them, and one in a
 * node's name would make PowerPoint refuse the whole slide.
 */
export function esc(text: string): string {
  return String(text)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** `name="value"` pairs, skipping undefined — attribute order is the call's. */
export function attrs(pairs: Record<string, string | number | boolean | undefined>): string {
  let out = "";
  for (const [key, value] of Object.entries(pairs)) {
    if (value === undefined || value === false) continue;
    out += ` ${key}="${value === true ? "1" : esc(String(value))}"`;
  }
  return out;
}

export const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

export const NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main";
export const NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
export const NS_P = "http://schemas.openxmlformats.org/presentationml/2006/main";
/** The three namespaces every PresentationML part declares on its root. */
export const PML_NS = `xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"`;

// ─── Colour ──────────────────────────────────────────────────────────────────

/** A colour DrawingML can write: six hex digits and an opacity, 0..1. */
export interface Rgba {
  hex: string;
  alpha: number;
}

/** The few names a host palette plausibly uses; anything else is parsed as a colour. */
const NAMED: Record<string, string> = {
  white: "ffffff",
  black: "000000",
  red: "ff0000",
  green: "008000",
  blue: "0000ff",
  gray: "808080",
  grey: "808080",
};

/**
 * Read a palette or document colour — `#rgb`, `#rrggbb`, `#rrggbbaa`,
 * `rgb()`, `rgba()`, `hsl()`, a basic name, or `transparent`. Null for
 * `transparent`, `none` and anything unreadable: the caller draws no paint
 * rather than a guessed one, which is what an SVG reader does with a colour
 * it cannot parse.
 */
export function parseColor(raw: string | undefined): Rgba | null {
  if (!raw) return null;
  const text = raw.trim().toLowerCase();
  if (!text || text === "transparent" || text === "none") return null;
  if (NAMED[text]) return { hex: NAMED[text]!, alpha: 1 };
  // `rgba(r, g, b, a)` with commas, which the colour field's parser reads
  // space-separated only.
  const rgba = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+%?)\s*)?\)$/.exec(text);
  if (rgba) {
    const byte = (v: string) => Math.max(0, Math.min(255, Math.round(Number(v)))).toString(16).padStart(2, "0");
    const a = rgba[4] === undefined ? 1 : rgba[4].endsWith("%") ? Number(rgba[4].slice(0, -1)) / 100 : Number(rgba[4]);
    return { hex: `${byte(rgba[1]!)}${byte(rgba[2]!)}${byte(rgba[3]!)}`, alpha: clamp01(a) };
  }
  const parsed = parseColorText(text);
  if (!parsed) return null;
  return { hex: parsed.hex.replace(/^#/, "").toLowerCase(), alpha: clamp01(parsed.alpha ?? 1) };
}

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1);

/**
 * `a` laid over `b` at `t` (0..1) — the arithmetic a translucent paint over
 * an opaque one comes to, so a card's wash over its base coat can be written
 * as the single opaque colour the eye sees.
 */
export function over(a: Rgba, b: Rgba, t: number): Rgba {
  const ch = (hex: string, i: number) => Number.parseInt(hex.slice(i, i + 2), 16);
  const mixed = [0, 2, 4]
    .map((i) => Math.round(ch(a.hex, i) * t + ch(b.hex, i) * (1 - t)).toString(16).padStart(2, "0"))
    .join("");
  return { hex: mixed, alpha: b.alpha };
}

/** `<a:srgbClr>` with its opacity, when it has one. */
export function srgb(color: Rgba, alpha = 1): string {
  const a = Math.round(color.alpha * alpha * 100000);
  return a >= 100000
    ? `<a:srgbClr val="${color.hex.toUpperCase()}"/>`
    : `<a:srgbClr val="${color.hex.toUpperCase()}"><a:alpha val="${Math.max(0, a)}"/></a:srgbClr>`;
}

/** `<a:solidFill>` of a colour, or `<a:noFill/>` when there is none to paint. */
export function solidFill(color: Rgba | null, alpha = 1): string {
  return color && color.alpha * alpha > 0 ? `<a:solidFill>${srgb(color, alpha)}</a:solidFill>` : "<a:noFill/>";
}
