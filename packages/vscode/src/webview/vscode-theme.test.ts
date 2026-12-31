/**
 * The editor in VS Code's own colours: what is taken from a theme, and what
 * is moved so that it can be read. The colours are those of themes VS Code
 * comes with.
 */
import { describe, expect, it } from "vitest";
import { vsCodeTheme } from "./vscode-theme";

const THEMES: Record<string, Record<string, string>> = {
  "Dark Modern": { "editor-background": "#1f1f1f", "editorWidget-background": "#202020", "editor-foreground": "#cccccc", descriptionForeground: "#9d9d9d", "input-background": "#313131", "widget-border": "#313131", "panel-border": "#2b2b2b", "button-background": "#0078d4", "button-foreground": "#ffffff", focusBorder: "#0078d4", "textLink-foreground": "#4daafc", errorForeground: "#f85149" },
  "Light Modern": { "editor-background": "#ffffff", "editorWidget-background": "#f8f8f8", "editor-foreground": "#3b3b3b", descriptionForeground: "#3b3b3b", "input-background": "#ffffff", "widget-border": "#e5e5e5", "button-background": "#005fb8", "button-foreground": "#ffffff", errorForeground: "#f85149" },
  "Solarized Light": { "editor-background": "#fdf6e3", "editorWidget-background": "#eee8d5", "editor-foreground": "#657b83", descriptionForeground: "#717171", "input-background": "#ddd6c1", "panel-border": "#ddd6c1", "button-background": "#ac9d57", "button-foreground": "#ffffff", focusBorder: "#b49471", errorForeground: "#a1260d" },
  "Solarized Dark": { "editor-background": "#002b36", "editorWidget-background": "#00212b", "editor-foreground": "#839496", descriptionForeground: "rgba(204, 204, 204, 0.7)", "input-background": "#003847", "button-background": "#2aa19899", "button-foreground": "#ffffff", errorForeground: "#ffeaea" },
  Monokai: { "editor-background": "#272822", "editorWidget-background": "#1e1f1c", "editor-foreground": "#f8f8f2", descriptionForeground: "rgba(204, 204, 204, 0.7)", "input-background": "#414339", "panel-border": "#414339", "button-background": "#75715e", "button-foreground": "#ffffff", focusBorder: "#99947c", "textLink-foreground": "#3794ff", errorForeground: "#f48771" },
  Red: { "editor-background": "#390000", "editorWidget-background": "#300000", "editor-foreground": "#f8f8f8", descriptionForeground: "rgba(204, 204, 204, 0.7)", "input-background": "#580000", "button-background": "#833", "button-foreground": "#ffffff", focusBorder: "#ff6666aa", errorForeground: "#ffeaea" },
  "High Contrast": { "editor-background": "#000000", "editorWidget-background": "#0c141f", "editor-foreground": "#ffffff", descriptionForeground: "rgba(255, 255, 255, 0.7)", "input-background": "#000000", contrastBorder: "#6fc3df", focusBorder: "#f38518", errorForeground: "#f48771" },
  "High Contrast Light": { "editor-background": "#ffffff", "editorWidget-background": "#ffffff", "editor-foreground": "#292929", descriptionForeground: "rgba(41, 41, 41, 0.7)", "input-background": "#ffffff", contrastBorder: "#0f4a85", "button-background": "#0f4a85", "button-foreground": "#ffffff", errorForeground: "#b5200d" },
};
const themed = (name: string) => vsCodeTheme((variable) => THEMES[name]![variable] ?? "")!;

const channels = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
const luminance = (hex: string) => {
  const [r, g, b] = channels(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

describe("the editor in VS Code's own colours", () => {
  it("takes what a theme says where it can be read", () => {
    expect(themed("Dark Modern")).toMatchObject({ bg: "#1f1f1f", surface: "#202020", surface2: "#313131", text: "#cccccc", textDim: "#9d9d9d", border: "#313131" });
    expect(themed("Light Modern")).toMatchObject({ bg: "#ffffff", surface: "#f8f8f8", accent: "#005fb8", accentInk: "#ffffff", textDim: "#3b3b3b" });
    expect(themed("Monokai")).toMatchObject({ bg: "#272822", surface: "#1e1f1c", text: "#f8f8f2" });
  });

  it.each(Object.keys(THEMES))("can be read, in %s", (name) => {
    const t = themed(name);
    for (const under of [t.bg!, t.surface!, t.surface2!]) {
      expect(contrast(t.text!, under)).toBeGreaterThanOrEqual(6.9);
      expect(contrast(t.textDim!, under)).toBeGreaterThanOrEqual(4.45);
    }
    // Written with, and written on.
    expect(contrast(t.accent!, t.bg!)).toBeGreaterThanOrEqual(4.45);
    expect(contrast(t.accent!, t.surface!)).toBeGreaterThanOrEqual(4.45);
    expect(contrast(t.accentInk!, t.accent!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.danger!, t.surface!)).toBeGreaterThanOrEqual(4.45);
    // A field can be told from its panel, and an edge be seen.
    expect(contrast(t.surface2!, t.surface!)).toBeGreaterThan(1.05);
    expect(contrast(t.border!, t.surface!)).toBeGreaterThanOrEqual(1.2);
  });

  it("highlights in a colour where a theme's button is as good as grey, and keeps high contrast's borders", () => {
    const [r, , b] = channels(themed("Monokai").accent!) as [number, number, number];
    expect(b - r).toBeGreaterThan(0.3);
    // Lighter to be read, and as red as it was.
    const [red, green] = channels(themed("Red").accent!) as [number, number, number];
    expect(red - green).toBeGreaterThan(0.25);
    expect(themed("High Contrast")).toMatchObject({ border: "#6fc3df", accent: "#f38518" });
    expect(themed("High Contrast Light").border).toBe("#0f4a85");
  });

  it("lays a see-through colour on what it is over", () => {
    // 60% of #2aa198 on the panel, then as light as it must be.
    expect(themed("Solarized Dark").accent).toMatch(/^#[0-9a-f]{6}$/);
    expect(vsCodeTheme((name) => ({ "editor-background": "#ffffff", descriptionForeground: "rgba(0, 0, 0, 0.6)" })[name] ?? "")!.textDim).toBe("#666666");
  });

  it("says nothing where there is no theme, and leaves out what a theme doesn't say", () => {
    expect(vsCodeTheme(() => "")).toBeNull();
    const bare = vsCodeTheme((name) => (name === "editor-background" ? "#101010" : ""))!;
    expect(bare).not.toHaveProperty("accent");
    expect(bare).not.toHaveProperty("danger");
    expect(contrast(bare.text!, bare.bg!)).toBeGreaterThan(7);
  });
});
