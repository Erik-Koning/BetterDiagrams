/**
 * Style rules in the real app, where the stylesheet runs: a rule's wash,
 * outline, ring and fade actually paint (over marketing's own card, which
 * the example app opens in), a document's field in the inspector restyles
 * its card, the legend focuses, and the picture export carries the look.
 */
import { readFile, writeFile } from "node:fs/promises";
import { expect, test } from "./fixtures";

const task = (id: string, label: string, x: number, y: number, over: Record<string, unknown> = {}) => ({
  id, label, kind: "task", icon: "none", description: "", parentId: null, x, y, w: 220, h: 84, ...over,
});

const FACTORY = {
  version: 1,
  meta: { title: "Agent factory" },
  nodes: [
    task("api", "Payments API", 80, 120, { data: { status: "passed" } }),
    task("spec", "Write the spec", 480, 120, { data: { status: "passed", agentValidated: true } }),
    task("tests", "Integration tests", 880, 120, { data: { status: "queued" } }),
  ],
  edges: [
    { id: "api-spec", source: "api", target: "spec", label: "", style: "solid", color: "slate" },
    { id: "spec-tests", source: "spec", target: "tests", label: "", style: "solid", color: "slate" },
  ],
  settings: {
    dataFields: [{ key: "agentValidated", label: "Validated", type: "checkbox", kinds: ["task"] }],
    styleRules: [
      { id: "queued", label: "Queued", when: { field: "data.status", equals: "queued" }, style: { opacity: 0.5 } },
      {
        id: "needs-review",
        label: "Needs review",
        when: { all: [{ field: "data.status", equals: "passed" }, { field: "data.agentValidated", notEquals: true }] },
        style: { border: "#d97706", borderStyle: "dashed", borderWidth: 2, badge: "Needs review" },
      },
      { id: "validated", label: "Validated", when: { field: "data.agentValidated", equals: true }, style: { fill: "#16a34a", fillOpacity: 0.3, ring: "#16a34a", badge: "Validated" } },
      { id: "unverified", label: "Unverified handoff", target: "edge", when: { not: { field: "source.data.agentValidated", equals: true } }, style: { color: "#d97706", width: 4 } },
    ],
  },
};

test.describe("style rules", () => {
  test.beforeEach(async ({ studio }, testInfo) => {
    await studio.goto();
    const file = testInfo.outputPath("factory.json");
    await writeFile(file, JSON.stringify(FACTORY));
    await studio.importFile(file);
    await expect(studio.nodeTitled("Payments API")).toBeVisible();
  });

  const card = (studio: { node: (id: string) => import("@playwright/test").Locator }, id: string) => studio.node(id).locator(".as-node");
  /**
   * A computed colour as `#rrggbb`. A rule's colour reaches the card through
   * `color-mix()`, which the browser reports as `color(srgb …)`, not `rgb()`.
   */
  const hexOf = (locator: import("@playwright/test").Locator, property: string) =>
    locator.evaluate((el, prop) => {
      const value = getComputedStyle(el).getPropertyValue(prop);
      const srgb = /color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/.exec(value);
      const rgb = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(value);
      const parts = srgb ? srgb.slice(1).map((v) => Number(v) * 255) : rgb ? rgb.slice(1).map(Number) : [];
      return parts.length ? `#${parts.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}` : value;
    }, property);

  test("paint what the rules say, over the card's own look", async ({ studio }) => {
    const api = card(studio, "api");
    await expect(api).toHaveCSS("border-top-style", "dashed");
    await expect(api).toHaveCSS("border-top-width", "2px");
    await expect.poll(() => hexOf(api, "border-top-color")).toBe("#d97706");
    await expect(studio.node("api").getByText("Needs review")).toBeVisible();

    const spec = card(studio, "spec");
    await expect(spec).toHaveCSS("outline-style", "solid");
    await expect.poll(() => hexOf(spec, "outline-color")).toBe("#16a34a");
    // The wash is the rule's green, mixed into the card.
    const bg = await hexOf(spec, "background-color");
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(bg.slice(i, i + 2), 16));
    expect(g).toBeGreaterThan(r!);
    expect(g).toBeGreaterThan(b!);

    // A rule's fade is a fade — and comes back under the cursor.
    const tests = card(studio, "tests");
    await expect(tests).toHaveCSS("opacity", "0.5");
    await tests.hover();
    await expect(tests).toHaveCSS("opacity", "1");

    // The line from an unvalidated task wears the rule's colour.
    const line = studio.root.locator('.react-flow__edge[data-id="api-spec"] .as-edge__stroke');
    await expect(line).toHaveCSS("stroke", "rgb(217, 119, 6)");
    // Its width too, over marketing's own line width (the app opens in marketing).
    await expect(line).toHaveCSS("stroke-width", "4px");
  });

  test("ticking the document's own field restyles the card, its line and the legend", async ({ studio, page }) => {
    const legend = page.getByRole("group", { name: "Styles" });
    await expect(legend.getByRole("button", { name: /Validated/ })).toContainText("1");

    await studio.node("api").click();
    const data = page.getByRole("group", { name: "Data" });
    await data.getByLabel("Validated").check();

    await expect.poll(() => hexOf(card(studio, "api"), "outline-color")).toBe("#16a34a");
    await expect(card(studio, "api")).not.toHaveCSS("border-top-style", "dashed");
    await expect(legend.getByRole("button", { name: /Validated/ })).toContainText("2");
    await expect(studio.root.locator('.react-flow__edge[data-id="api-spec"] .as-edge__stroke')).not.toHaveCSS("stroke", "rgb(217, 119, 6)");
    await expect.poll(async () => (await studio.liveDoc()).nodes.find((n) => n.id === "api")?.data).toEqual({ status: "passed", agentValidated: true });
  });

  test("a legend row keeps what its rule marks bright", async ({ studio, page }) => {
    await page.getByRole("group", { name: "Styles" }).getByRole("button", { name: /Needs review/ }).click();
    await expect(card(studio, "spec")).toHaveClass(/as-node--dimmed/);
    await expect(card(studio, "api")).not.toHaveClass(/as-node--dimmed/);
    await expect(page.getByText("Style: Needs review")).toBeVisible();
  });

  test("the SVG export draws the same look and key", async ({ studio }) => {
    const download = await studio.download(() => studio.fromMenu("Export", /SVG/));
    const svg = await readFile(await download.path(), "utf8");
    expect(svg).toContain(">Needs review</text>");
    expect(svg).toContain(">STYLES</text>");
    expect(svg).toContain('stroke="#d97706"');
  });
});
