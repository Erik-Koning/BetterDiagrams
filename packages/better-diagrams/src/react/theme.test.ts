/**
 * theme.test.ts — the host's light or dark, a theme per scheme, and a theme
 * read from configuration.
 */
import { describe, expect, it } from "vitest";
import {
  DARK_THEME,
  LIGHT_THEME,
  THEME_TOKENS,
  isThemeSet,
  mergeThemes,
  paletteFromTheme,
  parseTheme,
  resolveColorSchemeSetting,
  resolveTheme,
  themeColorToHex,
  themeJsonSchema,
  themeToStyle,
  type Theme,
} from "./theme";
import { DARK_EXPORT_PALETTE } from "./draw";

describe("resolveTheme", () => {
  it("passes a theme through untouched when no scheme is asked for", () => {
    const theme = { accent: "#f59e0b" };
    expect(resolveTheme(theme)).toBe(theme);
    expect(resolveTheme(undefined)).toBeUndefined();
  });

  it("is the scheme's whole preset when the host gives only its mode", () => {
    expect(resolveTheme(undefined, "light")).toBe(LIGHT_THEME);
    expect(resolveTheme(undefined, "dark")).toBe(DARK_THEME);
  });

  it("lays a plain theme over the preset of either scheme", () => {
    const light = resolveTheme({ accent: "#0f62fe" }, "light")!;
    expect(light.accent).toBe("#0f62fe");
    expect(light.bg).toBe(LIGHT_THEME.bg);
    expect(light.colorScheme).toBe("light");
    const dark = resolveTheme({ accent: "#0f62fe" }, "dark")!;
    expect(dark.accent).toBe("#0f62fe");
    expect(dark.bg).toBe(DARK_THEME.bg);
  });

  it("takes the matching half of a pair", () => {
    const set = { light: { accent: "#0f62fe" }, dark: { accent: "#78a9ff" } };
    expect(isThemeSet(set)).toBe(true);
    expect(isThemeSet({ accent: "#fff" })).toBe(false);
    expect(resolveTheme(set, "light")!.accent).toBe("#0f62fe");
    expect(resolveTheme(set, "dark")!.accent).toBe("#78a9ff");
    // With no scheme the stylesheet is dark, so the dark half is the one that applies.
    expect(resolveTheme(set)).toBe(set.dark);
    // A pair with one half leaves the other scheme as its preset.
    expect(resolveTheme({ light: { accent: "#0f62fe" } }, "dark")).toBe(DARK_THEME);
  });

  it("keeps the rest of a colour record when one entry is overridden", () => {
    const theme = resolveTheme({ edgeColors: { sky: "#0000ff" }, nodeAccents: { service: "#111111" } }, "light")!;
    expect(theme.edgeColors).toEqual({ ...LIGHT_THEME.edgeColors, sky: "#0000ff" });
    expect(theme.nodeAccents?.service).toBe("#111111");
    expect(theme.nodeAccents?.database).toBe(LIGHT_THEME.nodeAccents?.database);
    // The preset itself is never written to.
    expect(LIGHT_THEME.edgeColors?.sky).toBe("#0369a1");
  });

  it("reaches the stylesheet and the image exports as one theme", () => {
    const theme = resolveTheme({ accent: "#0f62fe" }, "light");
    expect((themeToStyle(theme) as Record<string, string>)["--as-color-scheme"]).toBe("light");
    expect(paletteFromTheme(theme)?.bg).toBe(LIGHT_THEME.bg);
  });
});

describe("mergeThemes", () => {
  it("lets later themes win and skips what is undefined", () => {
    expect(mergeThemes({ bg: "#000", text: "#fff" }, undefined, { bg: "#111", text: undefined })).toEqual({
      bg: "#111",
      text: "#fff",
    });
  });
});

describe("resolveColorSchemeSetting", () => {
  it("knows three values and treats anything else as none", () => {
    expect(resolveColorSchemeSetting("light")).toBe("light");
    expect(resolveColorSchemeSetting("dark")).toBe("dark");
    expect(resolveColorSchemeSetting("system")).toBe("system");
    expect(resolveColorSchemeSetting("auto")).toBeUndefined();
    expect(resolveColorSchemeSetting(undefined)).toBeUndefined();
  });
});

describe("the button tokens", () => {
  it("become the custom properties the stylesheet's buttons read", () => {
    const style = themeToStyle({
      buttonBg: "#ffffff",
      buttonText: "#161616",
      buttonBorder: "#8d8d8d",
      controlRadius: "0",
      controlHeight: "32px",
    }) as Record<string, string>;
    expect(style).toEqual({
      "--as-btn-bg": "#ffffff",
      "--as-btn-text": "#161616",
      "--as-btn-border": "#8d8d8d",
      "--as-radius-md": "0",
      "--as-control-h": "32px",
      // The hover and pressed washes, laid on the fill rather than replacing it.
      "--as-btn-hover": "color-mix(in srgb, var(--as-text) 9%, #ffffff)",
      "--as-btn-active": "color-mix(in srgb, var(--as-text) 15%, #ffffff)",
    });
  });

  it("leave a ghost button's hover to --as-hover, which a host stylesheet may have set", () => {
    const style = themeToStyle({ buttonText: "#161616", accent: "#0f62fe" }) as Record<string, string>;
    expect(Object.keys(style).filter((key) => key.startsWith("--as-btn-h") || key.startsWith("--as-btn-a"))).toEqual([]);
  });
});

describe("a theme's colours in a picture export", () => {
  it("are #rrggbb whatever form the theme wrote them in", () => {
    expect(themeColorToHex("#ffffff")).toBe("#ffffff");
    expect(themeColorToHex("#fff")).toBe("#ffffff");
    expect(themeColorToHex("#0f62fe80")).toBe("#0f62fe");
    expect(themeColorToHex("rgb(255 255 255)")).toBe("#ffffff");
    expect(themeColorToHex("rgba(15, 98, 254, 0.5)")).toBe("#0f62fe");
    expect(themeColorToHex("hsl(0 0% 100%)")).toBe("#ffffff");
    // A word that happens to be hex digits is not read as a hex.
    expect(themeColorToHex("beige")).toBeUndefined();
    const palette = paletteFromTheme({ bg: "#fff", surface: "rgb(255 255 255)", text: "hsl(222 47% 11%)" })!;
    expect(palette).toMatchObject({ bg: "#ffffff", surface: "#ffffff" });
    expect(palette.text).toMatch(/^#[0-9a-f]{6}$/);
    expect(JSON.parse(paletteFromTheme({ nodeAccents: { service: "#06c", queue: "rgb(109 40 217)" } })!.nodeAccents!)).toEqual({
      service: "#0066cc",
      queue: "#6d28d9",
    });
  });

  it("are the scheme's own preset where a page variable can't be followed, which means nothing in a file", () => {
    const palette = paletteFromTheme({ bg: "var(--host-bg)", text: "#161616", edgeColors: { sky: "var(--host-blue)", rose: "#be123c" } })!;
    // No scheme said: the dark preset, what the exporters draw with no theme at all.
    expect(palette.bg).toBe(DARK_THEME.bg);
    expect(palette.text).toBe("#161616");
    // The preset has no line colours of its own: the drawer's stands.
    expect(JSON.parse(palette.edgeColors!)).toEqual({ rose: "#be123c" });
    // A light theme's: never a dark page under light cards.
    const light = paletteFromTheme(resolveTheme({ bg: "var(--host-bg)" }, "light"))!;
    expect(light.bg).toBe(LIGHT_THEME.bg);
    expect(light.surface).toBe(LIGHT_THEME.surface);
  });

  it("are the preset's where the theme's colour is see-through: a picture can't draw no colour solid", () => {
    expect(themeColorToHex("rgb(255 255 255 / 0)")).toBeUndefined();
    expect(themeColorToHex("#0000")).toBeUndefined();
    const palette = paletteFromTheme(resolveTheme({ border: "transparent", surface: "#ffffff00" }, "light"))!;
    expect(palette.border).toBe(LIGHT_THEME.border);
    expect(palette.surface).toBe(LIGHT_THEME.surface);
  });

  it("are the same for colorScheme dark as for no theme at all", () => {
    // Every colour of the picture, laid over the default the exporters start from.
    // (A route's highlighter, unset, is the dark preset's: html-pipeline.ts.)
    const none = { ...DARK_EXPORT_PALETTE, routeColor: DARK_THEME.routeColor };
    expect({ ...DARK_EXPORT_PALETTE, ...paletteFromTheme(resolveTheme(undefined, "dark")) }).toEqual(none);
    // The built-in dark's faint text is its own tier, not its dim text again.
    expect(paletteFromTheme(resolveTheme(undefined, "dark"))!.textFaint).toBeUndefined();
    expect(paletteFromTheme(resolveTheme({ accent: "#78a9ff" }, "dark"))!.textFaint).toBeUndefined();
    expect(paletteFromTheme(LIGHT_THEME)!.textFaint).toBe(LIGHT_THEME.textDim);
  });
});

describe("a token set to null", () => {
  it("is not set: the preset underneath shows through", () => {
    const theme = resolveTheme({ bg: null, accent: "#0f62fe" } as unknown as Theme, "light")!;
    expect(theme.bg).toBe(LIGHT_THEME.bg);
    expect(theme.accent).toBe("#0f62fe");
    expect(mergeThemes({ edgeColors: { sky: "#0369a1" } }, { edgeColors: null } as unknown as Theme).edgeColors).toEqual({ sky: "#0369a1" });
  });
});

describe("parseTheme, on values that only look right", () => {
  const issuesOf = (input: unknown) => parseTheme(input).issues.map((issue) => issue.path);

  it("refuses a word that is not a colour, and a bracket or quote left open", () => {
    expect(issuesOf({ bg: "banana" })).toEqual(["bg"]);
    expect(issuesOf({ bg: "initial" })).toEqual(["bg"]);
    expect(issuesOf({ bg: "rgb(((0)" })).toEqual(["bg"]);
    expect(issuesOf({ bg: "rgb(0 0 0))" })).toEqual(["bg"]);
    expect(issuesOf({ font: '"Inter' })).toEqual(["font"]);
    expect(issuesOf({ bg: "rebeccapurple", text: "CanvasText", border: "transparent", accent: "currentColor" })).toEqual([]);
  });

  it("takes a host variable whose fallback is a colour, and no other kind of fallback", () => {
    expect(issuesOf({ bg: "var(--host-bg)", text: "var(--host-ink, #161616)", accent: "var(--a, var(--b, rgb(15 98 254)))" })).toEqual([]);
    expect(issuesOf({ bg: "var(--x, linear-gradient(red, blue))" })).toEqual(["bg"]);
    expect(issuesOf({ bg: "var(--x, -moz-element(#root))" })).toEqual(["bg"]);
    expect(issuesOf({ bg: "var(host-bg)" })).toEqual(["bg"]);
  });

  it("reads a length strictly: no negative, no stray text, a bare number as pixels", () => {
    expect(parseTheme({ radius: "8", controlRadius: "1vw", controlHeight: 32, glowBlur: "0" }).theme).toEqual({
      radius: "8px",
      controlRadius: "1vw",
      controlHeight: "32px",
      glowBlur: "0",
    });
    expect(issuesOf({ radius: "-5px" })).toEqual(["radius"]);
    expect(issuesOf({ controlHeight: -4 })).toEqual(["controlHeight"]);
    expect(issuesOf({ radius: "8px; color: red" })).toEqual(["radius"]);
  });

  it("reads a number strictly", () => {
    expect(issuesOf({ glowAlpha: "" })).toEqual(["glowAlpha"]);
    expect(issuesOf({ glowAlpha: " " })).toEqual(["glowAlpha"]);
    expect(issuesOf({ glowAlpha: "0x1" })).toEqual(["glowAlpha"]);
    expect(parseTheme({ glowAlpha: ".5" }).theme).toEqual({ glowAlpha: "0.5" });
  });

  it("takes a colour for any kind a registry can name", () => {
    const { theme, issues } = parseTheme({ nodeAccents: { payment_gateway: "#0f62fe", "lm-small": "#a21caf" } });
    expect(issues).toEqual([]);
    expect(theme).toEqual({ nodeAccents: { payment_gateway: "#0f62fe", "lm-small": "#a21caf" } });
  });
});

describe("parseTheme", () => {
  it("reads a theme from JSON text", () => {
    const { theme, issues } = parseTheme('{"bg":"#ffffff","accent":"rgb(15 98 254)","radius":4,"glowAlpha":0.5}');
    expect(issues).toEqual([]);
    expect(theme).toEqual({ bg: "#ffffff", accent: "rgb(15 98 254)", radius: "4px", glowAlpha: "0.5" });
  });

  it("reads a pair, a half at a time", () => {
    const { theme, issues } = parseTheme({
      light: { text: "#161616", edgeColors: { sky: "#0f62fe" } },
      dark: { text: "#f4f4f4", colorScheme: "dark" },
    });
    expect(issues).toEqual([]);
    expect(theme).toEqual({
      light: { text: "#161616", edgeColors: { sky: "#0f62fe" } },
      dark: { text: "#f4f4f4", colorScheme: "dark" },
    });
  });

  it("leaves out what is not a token or not a value for it, and says so", () => {
    const { theme, issues } = parseTheme({
      bg: "url(https://example.test/x.png)",
      text: "red; background: blue",
      accent: "#12",
      radius: "calc(1px)",
      font: "Inter; }",
      glowAlpha: 4,
      colorScheme: "sepia",
      edgeColors: { sky: "#0f62fe", "bad key": "#fff", rose: "javascript:alert(1)" },
      nodeAccents: "#fff",
      banana: "#fff",
      __proto__: "#fff",
      surface: "oklch(98% 0.01 250)",
    });
    expect(theme).toEqual({ edgeColors: { sky: "#0f62fe" }, surface: "oklch(98% 0.01 250)" });
    expect(issues.map((i) => i.path).sort()).toEqual(
      [
        "accent",
        "banana",
        "bg",
        "colorScheme",
        "edgeColors.bad key",
        "edgeColors.rose",
        "font",
        "glowAlpha",
        "nodeAccents",
        "radius",
        "text",
      ].sort(),
    );
  });

  it("answers an empty theme for what is not an object at all", () => {
    expect(parseTheme("{not json").theme).toEqual({});
    expect(parseTheme("{not json").issues[0]?.message).toMatch(/^not JSON/);
    expect(parseTheme(["#fff"]).issues).toHaveLength(1);
    expect(parseTheme(null).theme).toEqual({});
  });

  it("refuses anything beside the two halves of a pair", () => {
    const { theme, issues } = parseTheme({ light: { bg: "#fff" }, accent: "#000" });
    expect(theme).toEqual({ light: { bg: "#fff" } });
    expect(issues).toEqual([{ path: "accent", message: 'beside "light" or "dark", only the other belongs' }]);
  });

  it("accepts every token the built-in themes set", () => {
    expect(parseTheme(LIGHT_THEME)).toEqual({ theme: LIGHT_THEME, issues: [] });
    expect(parseTheme(DARK_THEME)).toEqual({ theme: DARK_THEME, issues: [] });
  });
});

describe("themeJsonSchema", () => {
  it("lists every token, for one theme or a pair", () => {
    const schema = themeJsonSchema() as {
      definitions: { theme: { properties: Record<string, unknown>; additionalProperties: boolean } };
      anyOf: unknown[];
    };
    expect(Object.keys(schema.definitions.theme.properties)).toEqual([...THEME_TOKENS]);
    expect(schema.definitions.theme.additionalProperties).toBe(false);
    expect(schema.anyOf).toHaveLength(2);
    // Plain data: a host can write it to a file as it is.
    expect(JSON.parse(JSON.stringify(schema))).toEqual(schema);
  });
});
