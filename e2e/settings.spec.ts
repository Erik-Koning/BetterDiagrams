/**
 * The app's Settings: a sheet down the side of the window that is never
 * taller than it, however much there is to list.
 */
import { writeFile } from "node:fs/promises";
import { expect, test, type Studio } from "./fixtures";

const DOC = {
  version: 1,
  meta: { title: "Shop" },
  nodes: [
    { id: "orders", label: "Orders", kind: "service", x: 0, y: 0 },
    { id: "cart", label: "Cart", kind: "service", parentId: "orders", x: 0, y: 0 },
  ],
  edges: [],
};

const openShop = async (studio: Studio, path: string) => {
  await studio.goto();
  await writeFile(path, JSON.stringify(DOC));
  await studio.importFile(path);
  await expect(studio.node("orders")).toBeVisible();
};

test.describe("the Settings sheet", () => {
  test("fits the window and scrolls to its last row, short or narrow", async ({ page, studio }) => {
    await studio.goto();
    const sheet = page.getByRole("dialog", { name: "Settings", exact: true });
    // Well short of the list in any font: it is some 20px shorter in Linux's than in macOS's.
    for (const size of [{ width: 1200, height: 380 }, { width: 375, height: 380 }]) {
      await page.setViewportSize(size);
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await expect(sheet).toBeVisible();
      await expect
        .poll(async () => {
          const box = (await sheet.boundingBox())!;
          return [box.y, box.x + box.width, box.height, box.x >= 0];
        })
        .toEqual([0, size.width, size.height, true]);
      const body = sheet.locator(".app__sheet-body");
      expect(await body.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
      expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);

      // The keys scroll it as it opens; the page behind stays where it is.
      await page.keyboard.press("End");
      await expect(sheet.locator(".app__dropdown-item").last()).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => [scrollY, document.documentElement.scrollHeight <= innerHeight])).toEqual([0, true]);
      // Its heading and its way out are still there.
      await sheet.getByRole("button", { name: "Close settings" }).click();
      await expect(sheet).toHaveCount(0);
    }
  });

  test("keeps the keys pressed in it, and gives the focus back", async ({ page, studio }, info) => {
    await openShop(studio, info.outputPath("shop.json"));
    await page.locator('.react-flow__node[data-id="orders"]').dblclick();
    const cart = page.locator('.react-flow__node[data-id="cart"]');
    await cart.click();
    await expect(cart).toHaveClass(/selected/);
    const button = page.getByRole("button", { name: "Settings", exact: true });
    await button.click();
    const sheet = page.getByRole("dialog", { name: "Settings", exact: true });
    await sheet.getByText("View", { exact: true }).click();
    await page.keyboard.press("Delete");
    await expect(cart).toBeVisible();
    // Escape puts away the sheet, and not the level behind it as well.
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(cart).toBeVisible();
    // A press on the diagram puts it away too.
    await button.click();
    await page.mouse.click(200, 500);
    await expect(sheet).toHaveCount(0);
  });

  test("shows a view setting on the diagram as it is ticked, and makes way for the JSON panel", async ({ page, studio }, info) => {
    await openShop(studio, info.outputPath("shop.json"));
    const sheet = page.getByRole("dialog", { name: "Settings", exact: true });
    await (await studio.setting("Marketing")).check();
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel("Gradients", { exact: true })).toBeVisible();
    await sheet.getByLabel("JSON", { exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.locator(".app__json")).toBeVisible();
  });
});
