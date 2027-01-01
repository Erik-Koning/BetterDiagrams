/**
 * Arranging a diagram large enough to be a wait: it is done off the page's own
 * thread, so the page keeps moving, says what it is doing and can be stopped.
 */
import { writeFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/** Six groups of parts that call each other every which way, all where somebody dropped them. */
const SYSTEM = (() => {
  let seed = 7;
  const next = (below: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % below;
  const [groups, each] = [6, 12];
  const box = { icon: "none", description: "" };
  return {
    version: 1,
    meta: { title: "A large system" },
    nodes: [
      ...Array.from({ length: groups }, (_, g) => ({ ...box, id: `g${g}`, label: `Area ${g}`, kind: "group", parentId: null, x: (g % 3) * 760, y: Math.floor(g / 3) * 520, w: 720, h: 480 })),
      ...Array.from({ length: groups * each }, (_, i) => ({ ...box, id: `n${i}`, label: `Part ${i}`, kind: "service", parentId: `g${i % groups}`, x: 24 + next(520), y: 60 + next(330), w: 150, h: 64 })),
    ],
    edges: Array.from({ length: 95 }, (_, e) => {
      const a = next(groups * each);
      return { id: `e${e}`, source: `n${a}`, target: `n${(a + 1 + next(groups * each - 1)) % (groups * each)}`, label: "", style: "solid", color: "slate" };
    }),
  };
})();

/** From the toolbar: a diagram this untidy is offered an Arrange button of its own as well. */
const tidy = async (page: Page) => {
  await page.locator(".as-toolbar").getByRole("button", { name: "Arrange", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Tidy/ }).click();
};

test.describe("arranging a large diagram", () => {
  test.beforeEach(async ({ studio }, testInfo) => {
    await studio.goto();
    const file = testInfo.outputPath("system.json");
    await writeFile(file, JSON.stringify(SYSTEM));
    await studio.importFile(file);
    await expect(studio.nodeTitled("Part 1")).toBeAttached();
  });

  const placesOf = (doc: unknown) => JSON.stringify((doc as { nodes: Array<{ id: string; x: number; y: number }> }).nodes.map((n) => [n.id, n.x, n.y]));

  test("shows it at work, keeps the page moving, and lands as one step to undo", async ({ page, studio }) => {
    const before = placesOf(await studio.liveDoc());
    // The longest the page goes without drawing, from the click on.
    await page.evaluate(() => {
      const seen = ((window as unknown as { __gaps: number[] }).__gaps = [] as number[]);
      let last = performance.now();
      const tick = (now: number) => {
        seen.push(now - last);
        last = now;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await tidy(page);
    const said = page.getByRole("status").filter({ hasText: "Arranging 78 boxes and 95 lines…" });
    await expect(said).toBeVisible();
    // The mark is of boxes that are on their way somewhere.
    const first = page.locator(".as-arranging__box--low");
    const [here, there] = [await first.boundingBox(), await (await page.waitForTimeout(700), first.boundingBox())];
    if (await said.isVisible()) expect(there).not.toEqual(here);
    const during = await page.evaluate(() => (window as unknown as { __gaps: number[] }).__gaps.slice(2, -1));

    await expect(said).toBeHidden({ timeout: 25_000 });
    await expect(studio.toast).toContainText("Tidied");
    expect(placesOf(await studio.liveDoc())).not.toBe(before);
    // On the page's own thread the wait is one gap as long as the arranging.
    expect(Math.max(...during)).toBeLessThan(1000);

    await studio.undoButton.click();
    expect(placesOf(await studio.liveDoc())).toBe(before);
  });

  test("Esc leaves everything where it was", async ({ page, studio }) => {
    const before = placesOf(await studio.liveDoc());
    await tidy(page);
    const stop = page.getByRole("button", { name: "Stop", exact: true });
    await expect(stop).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(stop).toBeHidden();
    // Longer than a worker nobody ended would have needed to answer in.
    await page.waitForTimeout(1500);
    expect(placesOf(await studio.liveDoc())).toBe(before);
  });
});

test("a large diagram pasted on the start screen is placed in the background too", async ({ page, studio }) => {
  await studio.goto();
  const bare = { ...SYSTEM, nodes: SYSTEM.nodes.map(({ x: _x, y: _y, w: _w, h: _h, ...node }) => node) };
  await studio.newFile();
  const box = page.getByRole("dialog").getByRole("textbox").last();
  await box.fill(JSON.stringify(bare));
  await page.getByRole("button", { name: "Insert diagram" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Arranging 78 boxes and 95 lines…" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Skip" })).toBeVisible();
  await expect(studio.nodeTitled("Part 1")).toBeAttached({ timeout: 25_000 });
  const places = ((await studio.liveDoc()) as unknown as { nodes: Array<{ parentId: string | null; x: number; y: number }> }).nodes;
  expect(new Set(places.map((n) => `${n.parentId}:${n.x},${n.y}`)).size).toBe(places.length);
});
