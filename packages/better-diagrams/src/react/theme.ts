/**
 * theme.ts — the design tokens the stylesheet reads.
 *
 * Every visual constant in `styles.css` resolves through a `--as-*` custom
 * property, so a host app restyles the editor without a CSS override war:
 *
 *   <ArchitectureStudio theme={{ accent: "#f59e0b", radius: "2px" }} />
 *
 * Tokens are applied inline on the root element, so they win over the
 * stylesheet's `:where()` defaults without needing `!important`.
 */
import { useMemo, useSyncExternalStore, type CSSProperties } from "react";
import type { LayoutOptions } from "../contract/layout";
import { parseColorText } from "./color-format";

export interface Theme {
  /** Canvas backdrop. */
  bg?: string;
  /** Toolbar, panels, menus. */
  surface?: string;
  /** Inputs and hover states. */
  surface2?: string;
  /** Hairlines. */
  border?: string;
  /** Primary text. */
  text?: string;
  /** Secondary/meta text. */
  textDim?: string;
  /** Selection, focus rings, primary buttons. */
  accent?: string;
  /** Text drawn ON accent fills — primary buttons, sequence badges. */
  accentInk?: string;
  /** Destructive actions. */
  danger?: string;
  /** Compare-mode added elements. */
  diffAdded?: string;
  /** Compare-mode removed elements. */
  diffRemoved?: string;
  /** Compare-mode changed elements. */
  diffChanged?: string;
  /** The deprecated status text at rest (salmon). */
  warn?: string;
  /** The deprecated status text under cursor/selection (red). */
  warnStrong?: string;
  /** Past-due date chips on not-yet-active elements. */
  overdue?: string;
  /** The dark-status hazard ring's dark half. Rarely worth theming. */
  hazardInk?: string;
  /** The dark-status hazard ring's light half. */
  hazardTape?: string;
  /**
   * The colour a single found route is drawn in when the reader singles it
   * out — deliberately outside the edge palette, so it reads as a
   * highlighter rather than as one more path.
   */
  routeColor?: string;
  /** Per-edge-colour overrides, e.g. { sky: "#0284c7" } for light themes. */
  edgeColors?: Partial<Record<string, string>>;
  /** Per-participant-kind accent overrides for the sequence editor. */
  seqAccents?: Partial<Record<string, string>>;
  /**
   * Per-node-kind accent overrides, e.g. { service: "#0369a1" }. The registry's
   * accents are chosen for the dark canvas and land at 2.2–2.5:1 on a light
   * card; these are the light-legible counterparts, keyed by kind id. A kind
   * the theme doesn't name — a cloud pack's, a host's own — keeps its registry
   * accent, so an extension needs no theme entry to work.
   */
  nodeAccents?: Partial<Record<string, string>>;
  /**
   * Ink for the drop shadows under menus, modals and the inspector. 45% black
   * is right over a dark canvas and reads as soot on a white page, where
   * ~10–15% is conventional. Offsets and blur stay in the stylesheet.
   */
  shadowInk?: string;
  /**
   * How strongly a lit PATH glows: the halo's alpha (a plain number, 0-1)
   * and its blur radius (a length). A dark canvas wants a wide, soft halo
   * that reads as light being emitted; a light page has no darkness for a
   * glow to bloom into, so it gets a tighter, denser one. The hue itself
   * comes from `edgeColors`, so it re-resolves per theme on its own.
   */
  glowAlpha?: string;
  glowBlur?: string;
  /**
   * What the browser's OWN widgets should assume — the date input's calendar
   * glyph, `select` popups, scrollbars. Without it they render in the UA's
   * light scheme over the dark editor (a black calendar icon on #1e293b).
   */
  colorScheme?: "light" | "dark";
  /** Corner rounding for nodes and controls. */
  radius?: string;
  /** UI font stack. */
  font?: string;
  /** Monospace stack, used for labels and chips. */
  mono?: string;
  /** Background grid dot colour. */
  gridDot?: string;
  /**
   * A toolbar button at rest: its fill, its label and its outline. Absent, a
   * button is a ghost (no fill, no outline, `textDim` for its label), which is
   * the look this shipped with. A host whose own buttons are filled or
   * outlined sets these so the editor's sit beside them as one family; the
   * hover wash, the pressed toggle and the primary button keep deriving from
   * `text` and `accent`.
   */
  buttonBg?: string;
  buttonText?: string;
  buttonBorder?: string;
  /** Corner rounding for buttons, inputs and selects. */
  controlRadius?: string;
  /** The one height every toolbar and inspector control shares. */
  controlHeight?: string;
}

const TOKEN: Record<keyof Theme, string> = {
  bg: "--as-bg",
  surface: "--as-surface",
  surface2: "--as-surface-2",
  border: "--as-border",
  text: "--as-text",
  textDim: "--as-text-dim",
  accent: "--as-accent",
  accentInk: "--as-accent-ink",
  danger: "--as-danger",
  diffAdded: "--as-diff-added",
  diffRemoved: "--as-diff-removed",
  diffChanged: "--as-diff-changed",
  warn: "--as-warn",
  warnStrong: "--as-warn-strong",
  overdue: "--as-overdue",
  hazardInk: "--as-hazard-ink",
  hazardTape: "--as-hazard-tape",
  routeColor: "--as-route",
  edgeColors: "",
  seqAccents: "",
  nodeAccents: "",
  shadowInk: "--as-shadow-ink",
  glowAlpha: "--as-glow-alpha",
  glowBlur: "--as-glow-blur",
  colorScheme: "--as-color-scheme",
  radius: "--as-radius",
  font: "--as-font",
  mono: "--as-mono",
  gridDot: "--as-grid-dot",
  buttonBg: "--as-btn-bg",
  buttonText: "--as-btn-text",
  buttonBorder: "--as-btn-border",
  controlRadius: "--as-radius-md",
  controlHeight: "--as-control-h",
};

/**
 * The stylesheet's built-in look, spelled out as a Theme. Passing it is the
 * same as passing no theme — it exists so a host can start from it and
 * override a token or two, and so `paletteFromTheme` has the full dark set.
 */
export const DARK_THEME: Theme = {
  bg: "#0f172a",
  surface: "#0b1220",
  surface2: "#1e293b",
  border: "#334155",
  text: "#e2e8f0",
  textDim: "#94a3b8",
  accent: "#38bdf8",
  accentInk: "#04121f",
  danger: "#fb7185",
  gridDot: "#1e293b",
  shadowInk: "rgb(0 0 0 / 45%)",
  glowAlpha: "0.65",
  glowBlur: "18px",
  routeColor: "#ff2d95",
  colorScheme: "dark",
};

/**
 * A complete light theme:
 *
 *   <ArchitectureStudio theme={LIGHT_THEME} />
 *
 * Every token is overridden, so nothing from the dark defaults bleeds
 * through, and image exports follow automatically via `paletteFromTheme`.
 */
/*
 * Every ink here is one step darker than the obvious Tailwind-500 choice, for
 * one reason: this palette is used as TEXT on white, and a -500 hue is not.
 * The whole set was measured against the surface it actually lands on rather
 * than against white in the abstract, and the smallest ratio in it is 4.54:1
 * (the accent's own "on" state); most sit between 5 and 7.
 *
 * What that fixed, measured before: white on the sky-600 accent was 4.10:1 on
 * the AI and Save buttons, `.as-btn--on` 3.25, `.as-btn--danger` 3.71, the
 * toast 4.10, the amber shared by `diffChanged` and `overdue` 3.04, `warn`
 * 3.22 — and the plain toolbar button label, `textDim` on `surface2`, 4.34.
 * Every one of those was under AA on the editor's own primary controls.
 */
export const LIGHT_THEME: Theme = {
  bg: "#f8fafc",
  surface: "#ffffff",
  surface2: "#f1f5f9",
  border: "#e2e8f0",
  text: "#0f172a",
  // slate-600, not -500: every toolbar button's label is this on `surface2`,
  // which at #64748b was 4.34:1 — the whole toolbar just under AA. 6.92:1.
  textDim: "#475569",
  // sky-700, not -600: white on it is 5.93:1 (was 4.10), and the accent-on-
  // accent-tint "on" state that toolbar toggles use clears AA at 4.54:1.
  accent: "#0369a1",
  accentInk: "#ffffff",
  // rose-700: the danger button draws its own colour on a 15% wash of itself,
  // which is 4.82:1 here and was 3.71 at rose-600.
  danger: "#be123c",
  gridDot: "#e2e8f0",
  // Shadows on a white page are a suggestion, not the 45% black that reads
  // correctly over the dark canvas.
  shadowInk: "rgb(15 23 42 / 14%)",
  // A glow on white cannot bloom, so it is tighter and denser than the dark
  // one — the darker light-theme edge hues carry the rest.
  glowAlpha: "0.85",
  glowBlur: "12px",
  // A highlighter that still clears 3:1 on white.
  routeColor: "#c2007a",
  colorScheme: "light",
  // Darker warning/comparison hues — the dark-canvas values sit near 2:1
  // contrast on a light page.
  diffAdded: "#047857",
  diffRemoved: "#be123c",
  diffChanged: "#b45309",
  warn: "#c2410c",
  warnStrong: "#b91c1c",
  overdue: "#b45309",
  // The fixed edge/sequence palettes were picked for the dark canvas; these
  // are their light-legible counterparts (sky #38bdf8 on white is ~2.2:1).
  edgeColors: { slate: "#475569", sky: "#0369a1", emerald: "#047857", amber: "#b45309", rose: "#be123c", violet: "#6d28d9" },
  seqAccents: { actor: "#475569", service: "#0369a1", database: "#b45309", queue: "#6d28d9", external: "#334155" },
  // Node-kind accents. The registry's are dark-canvas values and stay the
  // fallback for anything not named here (cloud packs keep their brand hue);
  // these are their light counterparts, each at least 4.6:1 as text on the
  // card it tints. Fuchsia's three strengths stay a family — darker is
  // heavier — the way the dark set uses brightness for the same thing.
  nodeAccents: {
    service: "#0369a1",
    database: "#b45309",
    queue: "#6d28d9",
    gateway: "#047857",
    client: "#475569",
    external: "#52627a",
    actor: "#c2410c",
    icon: "#475569",
    system: "#1d4ed8",
    table: "#0f766e",
    enum: "#4d7c0f",
    group: "#475569",
    text: "#0369a1",
    decision: "#c2410c",
    terminator: "#15803d",
    io: "#1d4ed8",
    process: "#0e7490",
    subprocess: "#0e7490",
    document: "#475569",
    state: "#7e22ce",
    "state-frame": "#7e22ce",
    start: "#15803d",
    end: "#be123c",
    event: "#b45309",
    exclusive: "#c2410c",
    parallel: "#c2410c",
    inclusive: "#c2410c",
    lane: "#475569",
    chart: "#475569",
    task: "#4338ca",
    milestone: "#be123c",
    metric: "#0f766e",
    point: "#475569",
    "lm-small": "#a21caf",
    "lm-medium": "#86198f",
    llm: "#701a75",
  },
};

/**
 * The root's `data-color-scheme`, from its style (`themeToStyle` and the
 * host's own `style`): the scheme they set, else the stylesheet's dark. The
 * stylesheet turns it into a literal `color-scheme`, the one `light-dark()`
 * still works under once compiled.
 */
export function colorSchemeOf(rootStyle: CSSProperties): "light" | "dark" {
  return (rootStyle as Record<string, unknown>)["--as-color-scheme"] === "light" ? "light" : "dark";
}

/** Turn a Theme into inline CSS custom properties for the root element. */
export function themeToStyle(theme: Theme | undefined): CSSProperties {
  if (!theme) return {};
  const style: Record<string, string> = {};
  for (const [key, value] of Object.entries(theme)) {
    const token = TOKEN[key as keyof Theme];
    if (token && typeof value === "string") style[token] = value;
  }
  // A button's hover and pressed washes are `--as-hover` and
  // `--as-hover-strong` unless the theme fills its buttons: then the same two
  // washes are laid on that fill instead of replacing it.
  if (typeof theme.buttonBg === "string") {
    style["--as-btn-hover"] = `color-mix(in srgb, var(--as-text) 9%, ${theme.buttonBg})`;
    style["--as-btn-active"] = `color-mix(in srgb, var(--as-text) 15%, ${theme.buttonBg})`;
  }
  // The two record-valued tokens fan out to one custom property per entry —
  // `--as-edge-sky`, `--as-seq-database` — which is what lets fixed-hex
  // palettes re-resolve per theme without a second stylesheet.
  for (const [k, v] of Object.entries(theme.edgeColors ?? {})) {
    if (typeof v === "string") style[`--as-edge-${k}`] = v;
  }
  for (const [k, v] of Object.entries(theme.seqAccents ?? {})) {
    if (typeof v === "string") style[`--as-seq-${k}`] = v;
  }
  for (const [k, v] of Object.entries(theme.nodeAccents ?? {})) {
    if (typeof v === "string") style[`--as-node-${k}`] = v;
  }
  return style as CSSProperties;
}


const HEX6 = /^#[0-9a-f]{6}$/i;
/** `rgb()` or `hsl()` holding plain numbers only: what `parseColorText` reads exactly. */
const PLAIN_RGB_HSL = /^(?:rgba?|hsla?)\((?:[-+\d.%,/\s]|deg)*\)$/i;

/**
 * Ask the browser what a colour comes to in sRGB: a named colour, an
 * `oklch()`, a reference to a variable the page defines. `color-mix()` in
 * sRGB is the one computed value that is always written as plain channels.
 * `undefined` anywhere there is no browser to ask, when it says no, or when
 * the colour is fully transparent: no colour at all, which a picture can't
 * draw solid. Asked inside `scope` (the editor's root, where a host's own
 * variables are defined), else the page's body.
 */
function probeColor(value: string, scope?: Element): string | undefined {
  if (typeof document === "undefined" || !document.body || typeof getComputedStyle !== "function") return undefined;
  if (typeof CSS === "undefined" || typeof CSS.supports !== "function") return undefined;
  const mixed = `color-mix(in srgb, ${value} 100%, transparent)`;
  if (!CSS.supports("color", mixed)) return undefined;
  const probe = document.createElement("span");
  // A colour that turns out invalid once its variables are followed inherits
  // instead, and what it inherits here is not written as `color(srgb …)`.
  probe.style.cssText = "position:absolute;width:0;height:0;visibility:hidden;pointer-events:none";
  probe.style.color = mixed;
  (scope?.isConnected ? scope : document.body).appendChild(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  const m = /^color\(srgb\s+([-+\d.e]+)\s+([-+\d.e]+)\s+([-+\d.e]+)(?:\s*\/\s*([-+\d.e]+))?/i.exec(computed);
  if (!m) return undefined;
  if (m[4] !== undefined && Number(m[4]) === 0) return undefined;
  const channels = [m[1], m[2], m[3]].map((c) => Math.min(255, Math.max(0, Math.round(Number(c) * 255))));
  if (channels.some((c) => !Number.isFinite(c))) return undefined;
  return `#${channels.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * A theme colour as `#rrggbb`, the one form the picture exports can mix and
 * measure (see `mix` in draw.ts). A hex of any length, `rgb()` and `hsl()`
 * are read here; anything else — a named colour, `oklch()`, a `var()` — is
 * the browser's to say, where there is one. Any alpha is dropped: a picture
 * draws its theme colours solid — except none at all: a fully transparent
 * colour (`transparent`, `#0000`, `rgb(… / 0)`) is `undefined`, as is one
 * that can't be worked out. A `var()` is followed from `scope` (the editor's
 * root) when given, else from the page's body.
 */
export function themeColorToHex(value: string, scope?: Element): string | undefined {
  const v = value.trim();
  if (HEX6.test(v)) return v;
  if (v.startsWith("#") || PLAIN_RGB_HSL.test(v)) {
    const parsed = parseColorText(v);
    if (parsed) return parsed.alpha === 0 ? undefined : parsed.hex;
  }
  return probeColor(v, scope);
}

/**
 * Derive an export palette from a Theme, so exported images match the editor.
 * Falls back to the dark defaults for any token the theme doesn't override.
 * A colour the theme sets that can't be worked out (a `var()` the page doesn't
 * define, `transparent`) is its scheme's preset colour instead — the light
 * preset's for a light theme, never a dark page under light cards.
 *
 * Every colour goes in as `#rrggbb` where that can be worked out
 * (`themeColorToHex`), because a picture has no CSS engine: `#fff` and
 * `rgb(255 255 255)` must mix and measure exactly as `#ffffff` does. One that
 * can't be worked out is passed on as written, which every picture format
 * still draws flat — except a `var()`, which means nothing outside the page
 * and is left to the default instead.
 */
export function paletteFromTheme(theme: Theme | undefined, scope?: Element): Record<string, string> | undefined {
  if (!theme) return undefined;
  const preset: Theme = theme.colorScheme === "light" ? LIGHT_THEME : DARK_THEME;
  const out: Record<string, string> = {};
  const colour = (value: unknown): string | undefined => {
    if (typeof value !== "string" || !value.trim()) return undefined;
    const hex = themeColorToHex(value, scope);
    if (hex) return hex;
    // Passed on as written where a picture can still draw it flat; never a
    // `var()`, which means nothing outside the page, nor a see-through colour.
    return /var\s*\(|transparent/i.test(value) || parseColorText(value)?.alpha === 0 ? undefined : value;
  };
  const set = (key: string, value: unknown) => {
    const c = colour(value) ?? (value === undefined ? undefined : colour(preset[key as keyof Theme]));
    if (c) out[key] = c;
  };
  set("bg", theme.bg);
  set("surface", theme.surface);
  set("surface2", theme.surface2);
  set("text", theme.text);
  set("textDim", theme.textDim);
  // The exporters draw a third text tier the theme doesn't distinguish. The
  // built-in dark's dim text keeps the built-in dark's faint tier, so
  // `colorScheme="dark"` exports exactly what no theme at all does.
  if (theme.textDim !== DARK_THEME.textDim) set("textFaint", theme.textDim);
  set("border", theme.border);
  set("gridDot", theme.gridDot);
  set("accentInk", theme.accentInk);
  set("warn", theme.warn);
  set("overdue", theme.overdue);
  set("routeColor", theme.routeColor);
  // Record-valued entries ride through as JSON — ExportPalette is a string
  // map, and the emitters parse these keys back out.
  const record = (key: string, colours: Partial<Record<string, string>> | undefined) => {
    if (!colours) return;
    const entries: Array<[string, string]> = [];
    const fallback = preset[key as keyof Theme] as Partial<Record<string, string>> | undefined;
    for (const [name, value] of Object.entries(colours)) {
      const c = colour(value) ?? colour(fallback?.[name]);
      if (c) entries.push([name, c]);
    }
    out[key] = JSON.stringify(Object.fromEntries(entries));
  };
  record("edgeColors", theme.edgeColors);
  record("seqAccents", theme.seqAccents);
  record("nodeAccents", theme.nodeAccents);
  return Object.keys(out).length ? out : undefined;
}

// ─── The host's light or dark ────────────────────────────────────────────────

/** Light or dark: the two looks a complete theme can be for. */
export type ColorScheme = "light" | "dark";

/**
 * What a host passes as `colorScheme`: its own mode, or `"system"` to follow
 * the operating system's (`prefers-color-scheme`, live). The editor never
 * looks at the system setting unless it is asked to.
 */
export type ColorSchemeSetting = ColorScheme | "system";

/**
 * A theme for each scheme, for a host that has both:
 *
 *   <ArchitectureStudio colorScheme={mode} theme={{ light: { accent: "#0f62fe" }, dark: { accent: "#78a9ff" } }} />
 *
 * Each half is a partial `Theme` laid over the preset for its scheme.
 */
export interface ThemeSet {
  light?: Theme;
  dark?: Theme;
}

/** What the `theme` prop takes: one theme, or one per scheme. */
export type ThemeInput = Theme | ThemeSet;

/** Whether a `theme` is a pair, one per scheme, rather than one theme. */
export function isThemeSet(theme: ThemeInput | null | undefined): theme is ThemeSet {
  return !!theme && typeof theme === "object" && ("light" in theme || "dark" in theme);
}

const RECORD_TOKENS = ["edgeColors", "seqAccents", "nodeAccents"] as const;

/**
 * Lay themes over each other, later ones winning. The three record tokens
 * merge per entry, so a host that renames one edge colour keeps the other
 * five of the theme underneath.
 */
export function mergeThemes(...themes: Array<Theme | undefined>): Theme {
  const out: Theme = {};
  for (const theme of themes) {
    if (!theme) continue;
    for (const [key, value] of Object.entries(theme)) {
      // `null` is JSON's way of saying "not set": it must not blank the token underneath.
      if (value === undefined || value === null) continue;
      if ((RECORD_TOKENS as readonly string[]).includes(key)) {
        const k = key as (typeof RECORD_TOKENS)[number];
        out[k] = { ...out[k], ...(value as Record<string, string>) };
      } else {
        (out as Record<string, unknown>)[key] = value;
      }
    }
  }
  return out;
}

/**
 * Coerce whatever a host passed as `colorScheme`. Anything but the three
 * known values is `undefined` — no scheme asked for — so the prop can be
 * threaded straight from a query string or a saved preference.
 */
export function resolveColorSchemeSetting(setting: unknown): ColorSchemeSetting | undefined {
  return setting === "light" || setting === "dark" || setting === "system" ? setting : undefined;
}

/**
 * The theme the editor draws with, from what the host passed.
 *
 * With a scheme, the result is COMPLETE: that scheme's preset (`LIGHT_THEME`
 * or `DARK_THEME`) with the host's tokens over it — the matching half of a
 * `ThemeSet`, or the whole of a plain `Theme`, which then applies in both
 * schemes. So `colorScheme="light"` alone is the light editor, and
 * `theme={{ accent }}` beside it changes one colour of it.
 *
 * With no scheme the theme is passed through as it always was: the
 * stylesheet's dark look with the host's tokens over it (a set's `dark` half).
 */
export function resolveTheme(theme: ThemeInput | undefined, scheme?: ColorScheme): Theme | undefined {
  if (!scheme) return isThemeSet(theme) ? theme.dark : theme;
  const own = isThemeSet(theme) ? theme[scheme] : theme;
  const base = scheme === "light" ? LIGHT_THEME : DARK_THEME;
  return own ? mergeThemes(base, own) : base;
}

const DARK_QUERY = "(prefers-color-scheme: dark)";

function systemQuery(): MediaQueryList | undefined {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(DARK_QUERY)
    : undefined;
}

function subscribeSystem(onChange: () => void): () => void {
  const query = systemQuery();
  if (!query) return () => {};
  // Safari before 14 has only the deprecated pair.
  if (typeof query.addEventListener === "function") {
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }
  query.addListener(onChange);
  return () => query.removeListener(onChange);
}

const subscribeNothing = () => () => {};
const systemScheme = (): ColorScheme => (systemQuery()?.matches ? "dark" : "light");
const noScheme = (): ColorScheme | undefined => undefined;

/**
 * The scheme a `colorScheme` setting comes to right now: itself, or for
 * `"system"` what the operating system prefers, re-rendering when that
 * changes. `undefined` when the host asked for none.
 */
export function useColorScheme(setting: ColorSchemeSetting | undefined): ColorScheme | undefined {
  const resolved = resolveColorSchemeSetting(setting);
  const system = resolved === "system";
  const fromSystem = useSyncExternalStore(
    system ? subscribeSystem : subscribeNothing,
    system ? systemScheme : noScheme,
    // On the server nothing is known of the reader's system; light is what a
    // page with no preference renders as.
    system ? (): ColorScheme | undefined => "light" : noScheme,
  );
  return system ? fromSystem : resolved;
}

/**
 * `resolveTheme` for a component: the `theme` and `colorScheme` props in, the
 * theme to draw with out, stable while neither changed.
 */
export function useResolvedTheme(
  theme: ThemeInput | undefined,
  colorScheme: ColorSchemeSetting | undefined,
): Theme | undefined {
  const scheme = useColorScheme(colorScheme);
  return useMemo(() => resolveTheme(theme, scheme), [theme, scheme]);
}

// ─── A theme from JSON ───────────────────────────────────────────────────────

/** What kind of value each token takes — what `parseTheme` checks it as. */
type TokenKind = "color" | "length" | "number" | "font" | "scheme" | "colors";

const TOKEN_KINDS: Record<keyof Theme, TokenKind> = {
  bg: "color",
  surface: "color",
  surface2: "color",
  border: "color",
  text: "color",
  textDim: "color",
  accent: "color",
  accentInk: "color",
  danger: "color",
  diffAdded: "color",
  diffRemoved: "color",
  diffChanged: "color",
  warn: "color",
  warnStrong: "color",
  overdue: "color",
  hazardInk: "color",
  hazardTape: "color",
  routeColor: "color",
  edgeColors: "colors",
  seqAccents: "colors",
  nodeAccents: "colors",
  shadowInk: "color",
  glowAlpha: "number",
  glowBlur: "length",
  colorScheme: "scheme",
  radius: "length",
  font: "font",
  mono: "font",
  gridDot: "color",
  buttonBg: "color",
  buttonText: "color",
  buttonBorder: "color",
  controlRadius: "length",
  controlHeight: "length",
};

/** Every token a theme can set, in the order the type lists them. */
export const THEME_TOKENS = Object.keys(TOKEN_KINDS) as ReadonlyArray<keyof Theme>;

const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const COLOR_FUNCTION =
  /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark|var)\([-#\w\s.,%/+()]*\)$/i;
const COLOR_KEYWORD = /^[a-z]{3,24}$/i;
const VAR_REFERENCE = /^var\(\s*--[\w-]+\s*(?:,([\s\S]*))?\)$/i;
const PLAIN_NUMBER = /^(?:\d+\.?\d*|\.\d+)$/;
const LENGTH = /^(?:\d+\.?\d*|\.\d+)(?:px|rem|em|%|vw|vh|vmin|vmax|ch|ex|pt)$/;
const FONT_STACK = /^[-\w\s.,'"]{1,300}$/;
/** A name that can end a custom property: `--as-node-payment_gateway`. */
const RECORD_KEY = /^[a-z0-9_][a-z0-9_-]{0,63}$/i;

/** CSS's named and system colours: the only bare words that are a colour. */
const NAMED_COLORS: ReadonlySet<string> = new Set(
  (
    "transparent currentcolor aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue " +
    "blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue " +
    "darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid " +
    "darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink " +
    "deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold " +
    "goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush " +
    "lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey " +
    "lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime " +
    "limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen " +
    "mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin " +
    "navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise " +
    "palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue " +
    "saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow " +
    "springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen " +
    "accentcolor accentcolortext activetext buttonborder buttonface buttontext canvas canvastext field fieldtext " +
    "graytext highlight highlighttext linktext mark marktext selecteditem selecteditemtext visitedtext"
  ).split(" "),
);

/** Every bracket closed in order and every quote paired: one value can't swallow the next in a `style` attribute. */
function balanced(value: string): boolean {
  let depth = 0;
  for (const ch of value) {
    if (ch === "(") depth += 1;
    else if (ch === ")" && --depth < 0) return false;
  }
  if (depth !== 0) return false;
  return (value.split('"').length - 1) % 2 === 0 && (value.split("'").length - 1) % 2 === 0;
}

/** A CSS colour and nothing else: a hex, a named colour, or a colour function. */
function isColor(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 160) return false;
  const v = value.trim();
  // A colour never needs to fetch anything; a `url()` in a custom property
  // would, wherever the stylesheet drew with it.
  if (/url\s*\(/i.test(v)) return false;
  if (HEX_COLOR.test(v)) return true;
  if (COLOR_KEYWORD.test(v)) return NAMED_COLORS.has(v.toLowerCase());
  if (!COLOR_FUNCTION.test(v) || !balanced(v)) return false;
  if (/^var\(/i.test(v)) {
    // A reference to the host's own variable, whose fallback, if it gives
    // one, is a colour by these same rules — not a gradient, not an image.
    const reference = VAR_REFERENCE.exec(v);
    return !!reference && (reference[1] === undefined || isColor(reference[1]));
  }
  // What stands inside the brackets is the browser's to judge, where there
  // is one — except through a `var()`, which it can't follow from here.
  if (!/var\s*\(/i.test(v) && typeof CSS !== "undefined" && typeof CSS.supports === "function") {
    return CSS.supports("color", v);
  }
  return true;
}

/** A length that is not negative: `8px`, `0.5rem`, `0`, or a bare number of pixels. */
function asLength(value: unknown): string | undefined {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? `${value}px` : undefined;
  if (typeof value !== "string") return undefined;
  const v = value.trim();
  if (PLAIN_NUMBER.test(v)) return Number(v) === 0 ? "0" : `${v}px`;
  return LENGTH.test(v) ? v : undefined;
}

/** One thing `parseTheme` left out, and why. */
export interface ThemeIssue {
  /** Where: `accent`, `edgeColors.sky`, `light.bg`. */
  path: string;
  message: string;
}

function parseOneTheme(input: Record<string, unknown>, prefix: string, issues: ThemeIssue[]): Theme {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    const path = `${prefix}${key}`;
    const kind = (TOKEN_KINDS as Record<string, TokenKind | undefined>)[key];
    if (!kind || !Object.hasOwn(TOKEN_KINDS, key)) {
      issues.push({ path, message: "not a theme token" });
      continue;
    }
    if (value === null || value === undefined) continue;
    if (kind === "colors") {
      if (typeof value !== "object" || Array.isArray(value)) {
        issues.push({ path, message: "expected an object of colours by name" });
        continue;
      }
      const record: Record<string, string> = {};
      for (const [name, colour] of Object.entries(value as Record<string, unknown>)) {
        if (!RECORD_KEY.test(name)) issues.push({ path: `${path}.${name}`, message: "not a usable name" });
        else if (!isColor(colour)) issues.push({ path: `${path}.${name}`, message: "not a CSS colour" });
        else record[name] = colour.trim();
      }
      out[key] = record;
    } else if (kind === "color") {
      if (isColor(value)) out[key] = value.trim();
      else issues.push({ path, message: "not a CSS colour" });
    } else if (kind === "length") {
      const length = asLength(value);
      if (length !== undefined) out[key] = length;
      else issues.push({ path, message: "not a length such as 8px or 0.5rem" });
    } else if (kind === "number") {
      const n = typeof value === "string" ? (PLAIN_NUMBER.test(value.trim()) ? Number(value) : Number.NaN) : value;
      if (typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1) out[key] = String(n);
      else issues.push({ path, message: "not a number from 0 to 1" });
    } else if (kind === "font") {
      if (typeof value === "string" && FONT_STACK.test(value) && balanced(value)) out[key] = value.trim();
      else issues.push({ path, message: "not a font stack" });
    } else if (value === "light" || value === "dark") {
      out[key] = value;
    } else {
      issues.push({ path, message: 'expected "light" or "dark"' });
    }
  }
  return out as Theme;
}

/**
 * A theme from configuration: JSON text, or the object it parses to. A plain
 * theme, or a `{ light, dark }` pair.
 *
 * What a host stores as a colour scheme is not code, so it is checked as
 * data: only theme tokens are kept, each only when its value is what the
 * token takes (a CSS colour, a length, a font stack). Everything left out is
 * listed in `issues`, so a settings page can say what was wrong; `theme` is
 * always safe to pass on.
 */
export function parseTheme(input: unknown): { theme: ThemeInput; issues: ThemeIssue[] } {
  const issues: ThemeIssue[] = [];
  let value = input;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch (err) {
      return { theme: {}, issues: [{ path: "", message: `not JSON: ${(err as Error).message}` }] };
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { theme: {}, issues: [{ path: "", message: "expected an object of theme tokens" }] };
  }
  const record = value as Record<string, unknown>;
  if (!("light" in record) && !("dark" in record)) return { theme: parseOneTheme(record, "", issues), issues };
  const set: ThemeSet = {};
  for (const [key, half] of Object.entries(record)) {
    if (key !== "light" && key !== "dark") {
      issues.push({ path: key, message: 'beside "light" or "dark", only the other belongs' });
    } else if (half === null || half === undefined) {
      continue;
    } else if (typeof half !== "object" || Array.isArray(half)) {
      issues.push({ path: key, message: "expected an object of theme tokens" });
    } else {
      set[key] = parseOneTheme(half as Record<string, unknown>, `${key}.`, issues);
    }
  }
  return { theme: set, issues };
}

/**
 * A JSON Schema (draft-07) for what `parseTheme` reads, for a host that keeps
 * colour schemes in a settings file and wants its editor to check them. It
 * checks the names and the kind of each value; what a colour or a length may
 * be is `parseTheme`'s to judge. (`parseTheme` also reads a `null` as "not
 * set", which the schema marks: a settings file shouldn't hold one.)
 */
export function themeJsonSchema(): Record<string, unknown> {
  const color = { type: "string", description: "A CSS colour: #0f62fe, rgb(15 98 254), oklch(60% 0.2 260)." };
  const properties: Record<string, unknown> = {};
  for (const key of THEME_TOKENS) {
    const kind = TOKEN_KINDS[key];
    properties[key] =
      kind === "color"
        ? color
        : kind === "colors"
          ? { type: "object", additionalProperties: color }
          : kind === "length"
            ? { type: ["string", "number"], description: "A length: 8px, 0.5rem. A bare number is pixels." }
            : kind === "number"
              ? { type: ["number", "string"], description: "A number from 0 to 1." }
              : kind === "font"
                ? { type: "string", description: "A CSS font stack." }
                : { enum: ["light", "dark"] };
  }
  const theme = { type: "object", properties, additionalProperties: false };
  return {
    $schema: "http://json-schema.org/draft-07/schema#",
    title: "Better Diagrams theme",
    definitions: { theme },
    anyOf: [
      { $ref: "#/definitions/theme" },
      {
        type: "object",
        properties: { light: { $ref: "#/definitions/theme" }, dark: { $ref: "#/definitions/theme" } },
        additionalProperties: false,
        minProperties: 1,
      },
    ],
  };
}

// ─── Presentation mode ───────────────────────────────────────────────────────

/**
 * How the editor DRESSES the document. The document, the registry, the
 * tools, and every capability are identical in both; only the stylesheet's
 * reading of them changes.
 *
 *   technical  the dense, exact rendering this shipped with: every eyebrow,
 *              type, and tech label on screen, 8px corners, flat surfaces.
 *   marketing  the same diagram for a slide or a landing page: bigger icons,
 *              larger and rounder type, a soft per-kind gradient on every
 *              card, more air between ranks when tidied, and the labels a
 *              reader would find redundant (a card's kind eyebrow under its
 *              icon, a column's type, an edge's technology) tucked away.
 *
 * Applied as a class on the root (`as-root--marketing`) so a host can also
 * reach it from its own CSS. Technical adds no class at all — an existing
 * host stylesheet keeps matching exactly what it matched before.
 *
 * Marketing has one setting of its own, `gradients` (see `modeClassName`):
 * off, every fade it paints becomes a flat coat, on screen and in every
 * picture export alike.
 */
export type StudioMode = "technical" | "marketing";

export const STUDIO_MODES: readonly StudioMode[] = ["technical", "marketing"];

export const DEFAULT_STUDIO_MODE: StudioMode = "technical";

/**
 * Coerce whatever a host passed into a mode. An unknown string — a typo, a
 * value from a future version — falls back to technical rather than crashing
 * or half-applying a look, so `mode` can be threaded straight from a query
 * string or a saved preference.
 */
export function resolveStudioMode(mode: unknown): StudioMode {
  return mode === "marketing" ? "marketing" : DEFAULT_STUDIO_MODE;
}

/**
 * The root class(es) that select a mode's stylesheet block; empty for
 * technical.
 *
 * `gradients` is marketing's one sub-setting: `false` adds
 * `as-root--no-gradients`, and the stylesheet paints every fade the mode
 * draws — the card, the icon chip, a silhouette's SVG def, a collapsed
 * group's chip, a sequence header — as one flat coat at the fade's own
 * midpoint instead. Shadows, type, corners and spacing are untouched. It is
 * meaningless in technical, which never had a gradient to switch off, so
 * technical still adds no class at all.
 */
export function modeClassName(mode: StudioMode | undefined, gradients = true): string {
  if (resolveStudioMode(mode) !== "marketing") return "";
  return gradients ? "as-root--marketing" : "as-root--marketing as-root--no-gradients";
}

/**
 * The auto-layout spacing a mode tidies with. Marketing spreads ranks and
 * rank-mates further apart than the dense technical defaults (which are the
 * layout module's own, so passing this for technical changes nothing) — a
 * presentation diagram wants air, a working one wants everything on screen.
 *
 * The result feeds `autoLayout`'s options and is a no-op for technical, so a
 * caller can spread it unconditionally.
 */
export function modeLayoutOptions(
  mode: StudioMode | undefined,
): Pick<LayoutOptions, "rankGap" | "nodeGap" | "padding" | "headerGap"> {
  return resolveStudioMode(mode) === "marketing"
    ? { rankGap: 140, nodeGap: 48, padding: 40, headerGap: 66 }
    : {};
}
