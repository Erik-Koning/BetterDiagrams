/**
 * color-format.ts — reading and writing a colour the way a person types it.
 *
 * The document stores one form, `#rrggbb`, with any opacity kept apart as a
 * 0..1 number (see `normalizeHexColor` in contract/schema.ts). The inspector's
 * colour field shows that colour as hex by default, or as RGB or HSL when
 * the reader switches it, and reads back whatever was typed. Everything
 * here is pure, so the field's behaviour is tested without a DOM.
 */

/** The ways the colour field can show a colour, hex first: the default. */
export const COLOR_FORMATS = ["hex", "rgb", "hsl"] as const;
export type ColorFormat = (typeof COLOR_FORMATS)[number];

/** What each format is called on its button. */
export const COLOR_FORMAT_LABEL: Record<ColorFormat, string> = { hex: "Hex", rgb: "RGB", hsl: "HSL" };

/** The format after this one, wrapping round: what the format button switches to. */
export function nextColorFormat(format: ColorFormat): ColorFormat {
  return COLOR_FORMATS[(COLOR_FORMATS.indexOf(format) + 1) % COLOR_FORMATS.length]!;
}

/** A colour read from text: canonical `#rrggbb`, and the alpha it carried, 0..1, if any. */
export interface ParsedColor {
  hex: string;
  alpha?: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const byte = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");

/**
 * Read a colour as typed into the hex box: `#rgb`, `#rgba`, `#rrggbb`,
 * `#rrggbbaa`, or `#rrggbb/NN` (NN a percent, the form the schema already
 * reads), with or without the `#`. A pasted `rgb(…)` or `hsl(…)` is read
 * too, so a colour copied from anywhere lands. Null when it isn't a colour.
 */
export function parseColorText(raw: string): ParsedColor | null {
  const text = raw.trim().toLowerCase();
  if (!text) return null;
  if (text.startsWith("rgb")) return parseRgbFunction(text);
  if (text.startsWith("hsl")) return parseHslFunction(text);

  const slash = /^#?([0-9a-f]{3}|[0-9a-f]{6})\s*\/\s*(\d{1,3}(?:\.\d+)?)%?$/.exec(text);
  const digits = slash ? slash[1]! : text.replace(/^#/, "");
  if (!/^[0-9a-f]+$/.test(digits)) return null;
  let hex: string;
  let alpha: number | undefined = slash ? clamp(Number(slash[2]), 0, 100) / 100 : undefined;
  if (digits.length === 3 || digits.length === 4) {
    hex = `#${[...digits.slice(0, 3)].map((c) => c + c).join("")}`;
    if (digits.length === 4 && !slash) alpha = Number.parseInt(digits[3]! + digits[3]!, 16) / 255;
  } else if (digits.length === 6 || digits.length === 8) {
    hex = `#${digits.slice(0, 6)}`;
    if (digits.length === 8 && !slash) alpha = Number.parseInt(digits.slice(6), 16) / 255;
  } else {
    return null;
  }
  return alpha === undefined ? { hex } : { hex, alpha: roundAlpha(alpha) };
}

/** An alpha kept to the hundredths a percentage box can show. */
function roundAlpha(alpha: number): number {
  return Math.round(clamp(alpha, 0, 1) * 100) / 100;
}

/** The numbers inside `name(…)`, split on commas, spaces or a slash; a `%` is kept on its number. */
function functionArgs(text: string): string[] | null {
  const m = /^[a-z]+a?\(([^)]*)\)$/.exec(text);
  if (!m) return null;
  return m[1]!.split(/[\s,/]+/).filter(Boolean);
}

/** An alpha argument: `0.5` or `50%`. */
function alphaArg(arg: string | undefined): number | undefined {
  if (arg === undefined) return undefined;
  const n = Number.parseFloat(arg);
  if (!Number.isFinite(n)) return undefined;
  return roundAlpha(arg.endsWith("%") ? n / 100 : n);
}

function parseRgbFunction(text: string): ParsedColor | null {
  const args = functionArgs(text);
  if (!args || args.length < 3 || args.length > 4) return null;
  const rgb = args.slice(0, 3).map((a) => {
    const n = Number.parseFloat(a);
    return a.endsWith("%") ? (n / 100) * 255 : n;
  });
  if (rgb.some((n) => !Number.isFinite(n))) return null;
  const alpha = alphaArg(args[3]);
  const hex = rgbToHex(rgb[0]!, rgb[1]!, rgb[2]!);
  return alpha === undefined ? { hex } : { hex, alpha };
}

function parseHslFunction(text: string): ParsedColor | null {
  const args = functionArgs(text);
  if (!args || args.length < 3 || args.length > 4) return null;
  const [h, s, l] = args.slice(0, 3).map((a) => Number.parseFloat(a));
  if (![h, s, l].every((n) => Number.isFinite(n))) return null;
  const alpha = alphaArg(args[3]);
  const hex = hslToHex(h!, s!, l!);
  return alpha === undefined ? { hex } : { hex, alpha };
}

/** `#rrggbb` → [r, g, b], each 0..255. */
export function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.replace(/^#/, "").slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** [r, g, b], each 0..255 (clamped and rounded) → `#rrggbb`. */
export function rgbToHex(r: number, g: number, b: number): string {
  return `#${byte(r)}${byte(g)}${byte(b)}`;
}

/** `#rrggbb` → [hue 0..359, saturation 0..100, lightness 0..100], rounded. */
export function hexToHsl(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0;
  let s = 0;
  if (d > 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [Math.round(h) % 360, Math.round(s * 100), Math.round(l * 100)];
}

/** Hue in degrees (any, wrapped), saturation and lightness 0..100 (clamped) → `#rrggbb`. */
export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 100) / 100;
  const lig = clamp(l, 0, 100) / 100;
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  const [r, g, b] =
    hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

/**
 * The three numbers a channelled format shows for a colour, with what each
 * box is called and the range it takes.
 */
export function colorChannels(
  hex: string,
  format: Exclude<ColorFormat, "hex">,
): Array<{ name: string; value: number; max: number }> {
  if (format === "rgb") {
    const [r, g, b] = hexToRgb(hex);
    return [
      { name: "Red", value: r, max: 255 },
      { name: "Green", value: g, max: 255 },
      { name: "Blue", value: b, max: 255 },
    ];
  }
  const [h, s, l] = hexToHsl(hex);
  return [
    { name: "Hue", value: h, max: 360 },
    { name: "Saturation", value: s, max: 100 },
    { name: "Lightness", value: l, max: 100 },
  ];
}

/** The colour with one channel of a format changed: `#rrggbb`. */
export function withChannel(hex: string, format: Exclude<ColorFormat, "hex">, index: number, value: number): string {
  const values = colorChannels(hex, format).map((c) => c.value);
  values[index] = value;
  return format === "rgb" ? rgbToHex(values[0]!, values[1]!, values[2]!) : hslToHex(values[0]!, values[1]!, values[2]!);
}

/** Opacity 0..1 as the whole percent the opacity box shows. */
export function alphaToPercent(alpha: number): number {
  return Math.round(clamp(alpha, 0, 1) * 100);
}

/** A typed percent (`"40"`, `"40%"`) as an opacity 0..1, or null when it isn't a number. */
export function parsePercent(text: string): number | null {
  const n = Number.parseFloat(text.trim().replace(/%$/, ""));
  if (!Number.isFinite(n)) return null;
  return clamp(Math.round(n), 0, 100) / 100;
}
