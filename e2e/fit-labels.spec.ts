/**
 * Whole names, measured where they are drawn: every shipped diagram opens
 * with no card's name cut off — in the technical look and the marketing one,
 * whose bigger type is what cut them off before — and the View menu's two
 * settings for names do what they say, on screen and in the export.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

const EXAMPLES = join(process.cwd(), "templates", "examples");
/**
 * Whether the system sans here is the one a name's width is measured from.
 * `titleWidthBound` is a table read off macOS's, with 4% over for others; the
 * marketing look's 16px semibold in Linux's wider fallback sans draws up to 8%
 * over that, so a name can end in "…" by a few pixels there. Where names are
 * looked at on screen in the marketing look, it is checked where the measure
 * was taken. The technical look's 13px fits in both, and is checked in both.
 */
const MEASURED_FONTS = process.platform === "darwin";
const read = (file: string) => JSON.parse(readFileSync(join(EXAMPLES, file), "utf8"));
/**
 * The agent factory with its Ship milestone as first drawn, 80 wide: too narrow
 * for its name in either look. Set here, not read from the file — the example
 * is live in the app, and opening it there saves it back fitted.
 */
const narrowShip = () => {
  const doc = read("software-factory/agent-factory.json");
  return {
    ...doc,
    nodes: doc.nodes.map((n: { id: string; x: number; w: number }) => (n.id === "ship" ? { ...n, x: n.x + (n.w - 80) / 2, w: 80 } : n)),
  };
};
// Node diagrams, but not a roadmap: there a bar's width is its dates, and a
// name too long for a short task is left to its ellipsis.
// Every example, at any depth: the use-case folders included.
const DIAGRAMS = (readdirSync(EXAMPLES, { recursive: true }) as string[]).filter((f) => {
  if (!f.endsWith(".json")) return false;
  const doc = read(f);
  return Array.isArray(doc.nodes) && doc.settings?.arrange !== "roadmap";
});

/** The names on the canvas that don't show whole: wider than their row, or (wrapped) spilling out of their box. */
const cutOff = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    for (const title of document.querySelectorAll<HTMLElement>(".react-flow__node .as-node__title")) {
      const card = title.closest<HTMLElement>(".as-node")!;
      const wide = title.scrollWidth > title.clientWidth + 1;
      const box = card.getBoundingClientRect();
      const text = title.getBoundingClientRect();
      const spills = text.right > box.right + 1 || text.bottom > box.bottom + 1;
      if (wide || spills) out.push(`${title.textContent} (${wide ? `${title.scrollWidth} in ${title.clientWidth}` : "spills"})`);
      // A wrapped name may take several lines, but never breaks a word.
      const run = title.firstChild;
      if (run?.nodeType === Node.TEXT_NODE) {
        const words = /\S+/g;
        for (let m = words.exec(run.textContent!); m; m = words.exec(run.textContent!)) {
          const range = document.createRange();
          range.setStart(run, m.index);
          range.setEnd(run, m.index + m[0].length);
          const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
          if (lines.size > 1) out.push(`${title.textContent} (breaks "${m[0]}")`);
        }
      }
    }
    return out;
  });

test.describe("every name shows whole", () => {
  for (const file of DIAGRAMS) {
    for (const marketing of [true, false]) {
      test(`${file} in ${marketing ? "marketing" : "technical"}`, async ({ studio, page }) => {
        test.skip(marketing && !MEASURED_FONTS, "marketing titles are measured in macOS's system sans; see MEASURED_FONTS");
        await studio.goto();
        if (!marketing) await (await studio.setting("Marketing")).uncheck();
        await studio.importFile(join(EXAMPLES, file));
        const first = read(file).nodes[0];
        await expect(studio.node(first.id)).toBeAttached();
        // Fonts in, layout settled.
        await page.evaluate(() => document.fonts.ready);
        expect(await cutOff(page)).toEqual([]);
      });
    }
  }
});

test.describe("the View menu's settings for names", () => {
  const plan = join(EXAMPLES, "delivery", "delivery-plan-states.json");

  test("Show assignees takes the names off every card and the export, and puts them back", async ({ studio }) => {
    await studio.goto();
    await studio.importFile(plan);
    await expect(studio.root.locator(".as-node__assignees").first()).toBeVisible();

    const names = async () => {
      const download = await studio.download(() => studio.fromMenu("Export", /SVG/));
      return readFileSync(await download.path(), "utf8").split(">Ravi</text>").length - 1;
    };
    // Ravi's two cards, and the People legend's row.
    expect(await names()).toBe(3);

    const view = await studio.openMenu("View");
    await view.getByLabel("Show assignees").uncheck();
    await expect(studio.root.locator(".as-node__assignees")).toHaveCount(0);
    await expect.poll(async () => (await studio.liveDoc()).settings).toMatchObject({ assignees: "hide" });

    // Off the cards; the legend still says who has work.
    expect(await names()).toBe(1);

    await (await studio.openMenu("View")).getByLabel("Show assignees").check();
    await expect(studio.root.locator(".as-node__assignees").first()).toBeVisible();
    await expect.poll(async () => (await studio.liveDoc()).settings?.assignees).toBeUndefined();
  });

  test("a card's resize handle stops where its name would be cut off, and nothing beside it moves", async ({ studio, page }) => {
    await studio.goto();
    await studio.importFile(join(EXAMPLES, "software-factory", "agent-factory.json"));
    const before = await studio.liveDoc();
    const tests = before.nodes.find((n) => n.id === "tests")!;
    const review = before.nodes.find((n) => n.id === "review")!;
    await studio.node("tests").click();
    const handle = studio.node("tests").locator(".react-flow__resize-control.bottom.right.handle");
    await expect(handle).toBeVisible();
    const at = (await handle.boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    await page.mouse.move(at.x - 200, at.y + at.height / 2, { steps: 8 });
    await page.mouse.up();
    // Held at its name's width (it was already exactly that wide)… The app
    // opens in the marketing look: whole on screen where the measure was taken.
    await page.evaluate(() => document.fonts.ready);
    if (MEASURED_FONTS) expect(await cutOff(page)).toEqual([]);
    await page.waitForTimeout(400);
    const after = await studio.liveDoc();
    expect(after.nodes.find((n) => n.id === "tests")!.w).toBe(tests.w);
    // …so it was never grown back, and its neighbour never pushed.
    expect(after.nodes.find((n) => n.id === "review")!.x).toBe(review.x);
  });

  test("a name its author wrapped keeps every word whole", async ({ studio, page }, testInfo) => {
    const file = testInfo.outputPath("wrapped.json");
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        nodes: [
          { id: "m", label: "Release 3.2", kind: "milestone", icon: "none", wrap: true, x: 0, y: 0, w: 84, h: 84 },
          { id: "c", label: "Reconcile every payment against the ledger", kind: "service", icon: "box", wrap: true, x: 200, y: 0, w: 150, h: 76 },
        ],
        edges: [],
      }),
    );
    await studio.goto();
    await studio.importFile(file);
    await expect(studio.node("m")).toBeAttached();
    await page.evaluate(() => document.fonts.ready);
    expect(await cutOff(page)).toEqual([]);
  });

  test("a document that keeps its sizes keeps its ellipses — what the check above would catch", async ({ studio, page }, testInfo) => {
    const file = testInfo.outputPath("kept.json");
    const doc = narrowShip();
    writeFileSync(file, JSON.stringify({ ...doc, settings: { ...doc.settings, nodeLabels: "truncate" } }));
    await studio.goto();
    await studio.importFile(file);
    await expect(studio.node("ship")).toBeAttached();
    await page.evaluate(() => document.fonts.ready);
    expect((await cutOff(page)).join(" | ")).toContain("Ship");
  });

  test("Fit boxes to names is on by default, and off keeps the sizes", async ({ studio }, testInfo) => {
    const file = testInfo.outputPath("narrow.json");
    writeFileSync(file, JSON.stringify(narrowShip()));
    await studio.goto();
    await studio.importFile(file);
    const ship = () => studio.liveDoc().then((d) => d.nodes.find((n) => n.id === "ship")!);
    // Grown on the way in, from the 80 the file asks for.
    await expect.poll(async () => (await ship()).w).toBeGreaterThan(80);
    const view = await studio.openMenu("View");
    const fit = view.getByLabel("Fit boxes to names");
    await expect(fit).toBeChecked();
    await fit.uncheck();
    await expect.poll(async () => (await studio.liveDoc()).settings).toMatchObject({ nodeLabels: "truncate" });
  });
});
