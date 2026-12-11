import { describe, expect, it } from "vitest";
import {
  COLOR_FORMATS,
  alphaToPercent,
  colorChannels,
  hexToHsl,
  hexToRgb,
  hslToHex,
  nextColorFormat,
  parseColorText,
  parsePercent,
  rgbToHex,
  withChannel,
} from "./color-format";

describe("parseColorText", () => {
  it("reads every hex form, with or without the #", () => {
    expect(parseColorText("#38BDF8")).toEqual({ hex: "#38bdf8" });
    expect(parseColorText("38bdf8")).toEqual({ hex: "#38bdf8" });
    expect(parseColorText(" #fd8 ")).toEqual({ hex: "#ffdd88" });
    expect(parseColorText("#38bdf880")).toEqual({ hex: "#38bdf8", alpha: 0.5 });
    expect(parseColorText("#fd88")).toEqual({ hex: "#ffdd88", alpha: 0.53 });
    expect(parseColorText("#38bdf8/40")).toEqual({ hex: "#38bdf8", alpha: 0.4 });
    expect(parseColorText("#38bdf8 / 40%")).toEqual({ hex: "#38bdf8", alpha: 0.4 });
  });

  it("reads a pasted rgb() or hsl()", () => {
    expect(parseColorText("rgb(56, 189, 248)")).toEqual({ hex: "#38bdf8" });
    expect(parseColorText("rgba(56, 189, 248, 0.25)")).toEqual({ hex: "#38bdf8", alpha: 0.25 });
    expect(parseColorText("rgb(56 189 248 / 50%)")).toEqual({ hex: "#38bdf8", alpha: 0.5 });
    expect(parseColorText("hsl(0, 100%, 50%)")).toEqual({ hex: "#ff0000" });
    expect(parseColorText("hsla(120 100% 25% / 0.3)")).toEqual({ hex: "#008000", alpha: 0.3 });
  });

  it("refuses what isn't a colour, half-typed hex included", () => {
    for (const text of ["", "#", "#38", "#38bdf", "#38bdf8f", "blue", "#gggggg", "rgb(1, 2)", "hsl(a, b, c)"]) {
      expect(parseColorText(text), text).toBeNull();
    }
  });
});

describe("conversions", () => {
  it("goes hex → rgb → hex unchanged", () => {
    for (const hex of ["#000000", "#ffffff", "#38bdf8", "#fde68a", "#8b5cf6"]) {
      expect(rgbToHex(...hexToRgb(hex))).toBe(hex);
    }
    expect(rgbToHex(300, -4, 12.6)).toBe("#ff000d");
  });

  it("reads HSL the way CSS writes it", () => {
    expect(hexToHsl("#ff0000")).toEqual([0, 100, 50]);
    expect(hexToHsl("#808080")).toEqual([0, 0, 50]);
    expect(hexToHsl("#38bdf8")).toEqual([198, 93, 60]);
    expect(hslToHex(198, 93, 60)).toBe("#3abff8");
    expect(hslToHex(-120, 100, 50)).toBe("#0000ff");
  });
});

describe("the field's formats", () => {
  it("starts at hex and cycles through RGB and HSL back to it", () => {
    expect(COLOR_FORMATS[0]).toBe("hex");
    expect(nextColorFormat("hex")).toBe("rgb");
    expect(nextColorFormat("rgb")).toBe("hsl");
    expect(nextColorFormat("hsl")).toBe("hex");
  });

  it("names a format's channels and changes one at a time", () => {
    expect(colorChannels("#38bdf8", "rgb").map((c) => [c.name, c.value, c.max])).toEqual([
      ["Red", 56, 255],
      ["Green", 189, 255],
      ["Blue", 248, 255],
    ]);
    expect(withChannel("#38bdf8", "rgb", 0, 255)).toBe("#ffbdf8");
    expect(colorChannels("#ff0000", "hsl").map((c) => c.value)).toEqual([0, 100, 50]);
    expect(withChannel("#ff0000", "hsl", 0, 120)).toBe("#00ff00");
  });

  it("shows opacity as a whole percent and reads one back", () => {
    expect(alphaToPercent(0.284)).toBe(28);
    expect(parsePercent("40")).toBe(0.4);
    expect(parsePercent("40%")).toBe(0.4);
    expect(parsePercent("140")).toBe(1);
    expect(parsePercent("")).toBeNull();
  });
});
