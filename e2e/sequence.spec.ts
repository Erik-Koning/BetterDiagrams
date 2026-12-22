import { readFile } from "node:fs/promises";
import { SEQ_FILE, expect, test } from "./fixtures";

test.describe("editing a sequence", () => {
  test("adds a participant, renames it, saves, and reloads", async ({ page, studio }) => {
    await studio.goto();
    await studio.openFile(SEQ_FILE);

    await studio.fromMenu("Insert", /^Participant /);
    // A new participant is open for its name: what is typed next names it.
    const name = page.getByLabel("Rename participant");
    await expect(name).toBeFocused();
    await expect(name).toHaveValue("New Participant");
    await page.keyboard.type("Stock");
    await page.keyboard.press("Enter");
    await expect(studio.participant("Stock")).toBeVisible();

    // The inspector, on the picked column, renames it as well.
    const label = studio.inspector.getByLabel("Participant label", { exact: true });
    await expect(label).toHaveValue("Stock");
    await label.fill("Inventory");
    await expect(studio.participant("Inventory")).toBeVisible();

    await studio.save();
    await page.reload();
    await expect(studio.fileButton).toHaveText(new RegExp(`^${SEQ_FILE}`));
    await expect(studio.participant("Inventory")).toBeVisible();
  });

  test("undo removes the added participant", async ({ page, studio }) => {
    await studio.goto();
    await studio.openFile(SEQ_FILE);
    await expect(studio.undoButton).toBeDisabled();

    await studio.fromMenu("Insert", /^Actor /);
    // Esc keeps the name it came with.
    await page.getByLabel("Rename participant").press("Escape");
    await expect(studio.participant("New Actor")).toBeVisible();

    await expect(studio.undoButton).toBeEnabled();
    await studio.undoButton.click();
    await expect(studio.participant("New Actor")).toHaveCount(0);
  });

  test("the live template panel counts participants and messages", async ({ page, studio }) => {
    await studio.goto();
    await studio.openFile(SEQ_FILE);

    const json = await studio.showJson();
    await expect(json).toContainText('"label": "Order API"');
    await expect(page.locator(".app__meta")).toHaveText(/5 participants · 9 messages/);
  });

  test("exports the sequence as Mermaid", async ({ studio }) => {
    await studio.goto();
    await studio.openFile(SEQ_FILE);

    const download = await studio.download(() => studio.fromMenu("Export", /^Mermaid/));
    const path = await download.path();
    expect(path).toBeTruthy();
    const text = await readFile(path!, "utf8");
    expect(text).toContain("sequenceDiagram");
    expect(text).toContain("Customer");
    expect(text).toContain("POST /orders");
  });

  test("draws a message across two lifelines, at the moment pressed", async ({ page, studio }) => {
    await studio.goto();
    await studio.openFile(SEQ_FILE);
    const before = await page.locator(".as-seq-msg__text").allTextContents();

    // From the first column's lifeline, between its first two messages, across to the third column.
    const heads = page.locator(".as-seq-head");
    const from = (await heads.nth(0).boundingBox())!;
    const to = (await heads.nth(2).boundingBox())!;
    const first = (await page.locator(".as-seq-msg__label").nth(0).boundingBox())!;
    const second = (await page.locator(".as-seq-msg__label").nth(1).boundingBox())!;
    const x = from.x + from.width / 2;
    const y = (first.y + first.height + second.y) / 2 + 6;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 12, y + 1);
    await page.mouse.move(to.x + to.width / 2 - 4, y + 2);
    await page.mouse.up();

    // Open for its label, and second in the flow.
    await expect(page.getByLabel("Rename message")).toBeFocused();
    await page.keyboard.type("Track visit");
    await page.keyboard.press("Enter");
    await expect(studio.message("Track visit")).toBeVisible();
    const after = await page.locator(".as-seq-msg__text").allTextContents();
    expect(after).toHaveLength(before.length + 1);
    expect(after[1]).toMatch(/Track visit$/);
  });

  test("adds a note from the right-click menu, inside a frame too", async ({ page, studio }) => {
    await studio.goto();
    await studio.openFile(SEQ_FILE);

    // A point inside a frame with no arrow, label, bar or note on it: the
    // frame is scenery, so the press there is the canvas's. (Before, the
    // frame's whole box took it, and no such point existed.)
    const frame = (await page.locator(".react-flow__node-fragment").first().boundingBox())!;
    const spot = await page.evaluate((box) => {
      for (let fy = 0.25; fy < 0.95; fy += 0.05) {
        for (let fx = 0.1; fx < 0.95; fx += 0.05) {
          const x = box.x + box.width * fx;
          const y = box.y + box.height * fy;
          if (document.elementFromPoint(x, y)?.classList.contains("react-flow__pane")) return { x, y };
        }
      }
      return null;
    }, frame);
    expect(spot).not.toBeNull();
    await page.mouse.click(spot!.x, spot!.y, { button: "right" });
    const menu = page.getByRole("menu", { name: "Actions" });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: /Delete frame/ })).toHaveCount(0);
    await menu.getByRole("menuitem", { name: /Add note here/ }).click();

    const text = page.getByLabel("Edit note");
    await expect(text).toBeFocused();
    await page.keyboard.type("Retried three times");
    await page.keyboard.press("Enter");
    await expect(page.locator(".as-seq-note", { hasText: "Retried three times" })).toBeVisible();
  });

  // The next two are about real focus and real layout, which the unit tests
  // have neither of: a click leaves the header focused, and React Flow's own
  // arrow keys used to take the key there.
  test("moves the participant just clicked with ⌥→, and only that", async ({ page, studio }) => {
    await studio.goto();
    await studio.openFile(SEQ_FILE);
    const order = () =>
      page.locator(".as-seq-head__label").evaluateAll((els) =>
        els
          .map((el) => ({ text: el.textContent, x: el.getBoundingClientRect().x }))
          .sort((a, b) => a.x - b.x)
          .map((el) => el.text),
      );
    const before = await order();

    const header = page.locator(".as-seq-head", { hasText: before[1]! });
    await header.click();
    await expect(studio.inspector.getByLabel("Participant label", { exact: true })).toHaveValue(before[1]!);
    const at = await header.boundingBox();
    await page.keyboard.press("ArrowRight");
    expect(await header.boundingBox()).toEqual(at);

    await page.keyboard.press("Alt+ArrowRight");
    await expect.poll(order).toEqual([before[0], before[2], before[1], ...before.slice(3)]);
  });

  test("brings a new participant into view, open for its name", async ({ page, studio }) => {
    await studio.goto();
    await studio.openFile(SEQ_FILE);
    // Close in on the first column, so the end of the row is off the canvas.
    const first = (await page.locator(".as-seq-head").first().boundingBox())!;
    await page.mouse.move(first.x, first.y);
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -240);
    await expect(page.locator(".as-seq-head").last()).not.toBeInViewport();

    await page.keyboard.press("n");
    const name = page.getByLabel("Rename participant");
    await expect(name).toBeFocused();
    await expect(name).toBeInViewport({ ratio: 1 });
  });

  test("offers a note's own actions on a right-click", async ({ page, studio }) => {
    await studio.goto();
    await studio.openFile(SEQ_FILE);
    await page.locator(".as-seq-note").first().click({ button: "right" });
    const menu = page.getByRole("menu", { name: "Actions" });
    await expect(menu.getByRole("menuitem", { name: /Edit text/ })).toBeVisible();
    await expect(menu.getByRole("menuitemradio")).toHaveCount(3);
  });
});
