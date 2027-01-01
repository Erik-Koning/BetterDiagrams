/**
 * vscode-theme.ts — VS Code's colour theme, as the diagram editor's own.
 *
 * VS Code hands a webview every colour of the theme in use as a CSS variable
 * (`--vscode-editor-background`). A diagram editor needs eight of them, and
 * needs more of them than a theme promises: a theme's button blue is made to
 * be written ON, and here it is also written WITH. So each is taken as it is
 * where it can be read, and moved toward black or white only as far as it
 * must be where it can't.
 *
 * Nothing here is what a picture is drawn in: a diagram sent to somebody else
 * is plain light or dark (the studio's `exportTheme`).
 */
import type { Theme } from "@mosphere/better-diagrams";

type Rgb = readonly [number, number, number];

/** A theme's colour, over what it lies on: VS Code writes `#rrggbb`, `#rrggbbaa` and `rgba(…)`. */
function read(value: string, over: Rgb = [0, 0, 0]): Rgb | null {
  const text = value.trim();
  const hex = /^#([\da-f]{6})([\da-f]{2})?$/i.exec(text) ?? /^#([\da-f]{3})$/i.exec(text);
  let [colour, alpha]: [Rgb | null, number] = [null, 1];
  if (hex) {
    const full = hex[1]!.length === 3 ? [...hex[1]!].map((c) => c + c).join("") : hex[1]!;
    colour = [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16)) as unknown as Rgb;
    if (hex[2]) alpha = Number.parseInt(hex[2], 16) / 255;
  } else {
    const parts = /^rgba?\(([^)]+)\)$/i.exec(text)?.[1]!.split(/[\s,/]+/).filter(Boolean).map(Number.parseFloat);
    if (parts && parts.length >= 3 && parts.every(Number.isFinite)) [colour, alpha] = [parts.slice(0, 3) as unknown as Rgb, parts[3] ?? 1];
  }
  // As good as absent: a theme writes "no border" this way.
  return colour && alpha > 0.02 ? mix(colour, over, alpha) : null;
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => a[i]! * t + b[i]! * (1 - t)) as unknown as Rgb;
const written = (c: Rgb) => `#${c.map((n) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0")).join("")}`;

const luminance = (c: Rgb) => {
  const [r, g, b] = c.map((n) => (n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4)) as unknown as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];
/** The one of the two that reads better on `under`. */
const best = (under: Rgb) => (contrast(WHITE, under) > contrast(BLACK, under) ? WHITE : BLACK);

/** `colour`, lighter or darker by `share` of the way there: as strong as it was, and the same hue. */
function shifted(colour: Rgb, to: Rgb, share: number): Rgb {
  const [hi, lo] = [Math.max(...colour) / 255, Math.min(...colour) / 255];
  const light = (hi + lo) / 2;
  const strength = hi === lo ? 0 : (hi - lo) / (1 - Math.abs(2 * light - 1));
  const now = light + ((to === WHITE ? 1 : 0) - light) * share;
  const reach = strength * (1 - Math.abs(2 * now - 1));
  return colour.map((c) => 255 * (hi === lo ? now : now - reach / 2 + ((c / 255 - lo) / (hi - lo)) * reach)) as unknown as Rgb;
}

/** `colour`, moved toward black or white until `reads` says it can be read on `under`. */
function readable(colour: Rgb, under: Rgb, reads: (c: Rgb) => boolean): Rgb {
  const to = best(under);
  for (let share = 0; share < 1; share += 0.04) {
    const moved = shifted(colour, to, share);
    if (reads(moved)) return moved;
  }
  return to;
}

/** Whether a colour says anything as a highlight: some themes' buttons are as good as grey. */
const colourful = (c: Rgb) => Math.max(...c) - Math.min(...c) >= 40;

/**
 * The tokens VS Code's theme decides, given how to read one of its variables
 * by its name without `--vscode-`. Null where there is no theme to read.
 */
export function vsCodeTheme(variable: (name: string) => string): Theme | null {
  const bg = read(variable("editor-background"));
  if (!bg) return null;
  const first = (names: readonly string[], over: Rgb) => {
    for (const name of names) {
      const found = read(variable(name), over);
      if (found) return found;
    }
    return null;
  };
  const surface = first(["editorWidget-background", "sideBar-background"], bg) ?? bg;
  const ink = first(["editor-foreground", "foreground"], surface) ?? best(bg);
  // Inputs and hovers: told from the panel they are on, whatever the theme gives them.
  const field = first(["input-background", "dropdown-background"], surface);
  const surface2 = field && contrast(field, surface) >= 1.06 ? field : mix(ink, surface, 0.08);
  const on = [bg, surface, surface2];
  const legible = (c: Rgb, least: number) => readable(c, surface, (m) => on.every((under) => contrast(m, under) >= least));
  const text = legible(ink, 7);
  const textDim = legible(first(["descriptionForeground"], surface) ?? mix(text, surface, 0.7), 4.5);
  // High contrast is a theme's own border; a hairline elsewhere, but one that can be seen.
  const line = first(["contrastBorder", "editorWidget-border", "widget-border", "panel-border", "input-border"], surface) ?? mix(text, surface, 0.18);
  const border = contrast(line, surface) >= 1.25 ? line : mix(text, surface, 0.2);

  // Written with, on a wash of itself, as well as written on.
  const strong = (c: Rgb) => readable(c, surface, (m) => contrast(m, mix(m, surface, 0.15)) >= 4.5 && contrast(m, bg) >= 4.5);
  const accents = ["button-background", "focusBorder", "textLink-foreground"].map((name) => read(variable(name), surface)).filter((c) => c !== null);
  const accent = accents.length ? strong(accents.find(colourful) ?? accents[0]!) : null;
  const wrong = read(variable("errorForeground"), surface);
  const label = read(variable("button-foreground"));
  const onAccent = accent && (label && contrast(label, accent) >= 4.5 ? label : best(accent));

  return {
    bg: written(bg),
    surface: written(surface),
    surface2: written(surface2),
    border: written(border),
    text: written(text),
    textDim: written(textDim),
    gridDot: written(mix(text, bg, 0.13)),
    ...(accent && onAccent ? { accent: written(accent), accentInk: written(onAccent) } : {}),
    ...(wrong ? { danger: written(strong(wrong)) } : {}),
  };
}
