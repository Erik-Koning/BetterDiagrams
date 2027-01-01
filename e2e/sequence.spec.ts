import { readFile, writeFile } from "node:fs/promises";
import { ARCH_FILE, SEQ_FILE, expect, test } from "./fixtures";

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
    await expect(name).toBeInViewport({ ratio: 0.99 });
  });

  test("offers a note's own actions on a right-click", async ({ page, studio }) => {
    await studio.goto();
    await studio.openFile(SEQ_FILE);
    await page.locator(".as-seq-note").first().click({ button: "right" });
    const menu = page.getByRole("menu", { name: "Actions" });
    await expect(menu.getByRole("menuitem", { name: /Edit text/ })).toBeVisible();
    await expect(menu.getByRole("menuitemradio")).toHaveCount(3);
  });

  test("⇧+click picks several messages, and the right-click menu acts on them all", async ({ page, studio }) => {
    await studio.goto();
    await studio.openFile(SEQ_FILE);
    const text = page.locator(".as-seq-msg__text");
    const picked = page.locator(".as-seq-msg__label--selected");
    const menu = page.getByRole("menu", { name: "Actions" });

    // React Flow takes a press with ⇧ held for a rubber band unless told not to; only a browser shows it.
    await text.nth(1).click();
    await text.nth(3).click({ modifiers: ["Shift"] });
    await text.nth(4).click({ modifiers: ["Shift"] });
    await expect(picked).toHaveCount(3);
    // ⌘/Ctrl takes one out, and adds it back.
    await text.nth(1).click({ modifiers: ["ControlOrMeta"] });
    await expect(picked).toHaveCount(2);
    await text.nth(1).click({ modifiers: ["ControlOrMeta"] });
    await expect(picked).toHaveCount(3);

    // A miss, on bare canvas with the key still held, loses none of them; one without it clears them.
    const bare = await page.evaluate(() => {
      for (let y = 200; y < 700; y += 12)
        for (let x = 300; x < 1100; x += 12) if (document.elementFromPoint(x, y)?.classList.contains("react-flow__pane")) return { x, y };
      return null;
    });
    for (const key of ["Shift", "ControlOrMeta"] as const) {
      await page.keyboard.down(key);
      await page.mouse.click(bare!.x, bare!.y);
      await page.keyboard.up(key);
      await page.waitForTimeout(200);
      await expect(picked).toHaveCount(3);
    }

    await text.nth(3).click({ button: "right" });
    await expect(menu.getByRole("menuitem", { name: "Reverse 3 messages" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: /Delete 3 messages/ })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: /Rename/ })).toHaveCount(0);
    await menu.getByRole("menuitemradio", { name: "async" }).click();

    await expect(picked).toHaveCount(3);
    await text.nth(3).click({ button: "right" });
    await expect(menu.getByRole("menuitemradio", { name: "async" })).toBeChecked();
    await page.keyboard.press("Escape");

    await text.nth(3).click({ button: "right" });
    await menu.getByRole("menuitem", { name: "Reverse 3 messages" }).click();
    await expect(picked).toHaveCount(3);

    // One edit each, so one undo each.
    await studio.undoButton.click();
    await expect(studio.undoButton).toBeEnabled();
    await studio.undoButton.click();
    await expect(studio.undoButton).toBeDisabled();
  });

  test("⇧+click adds a participant to the ones picked", async ({ page, studio }) => {
    await studio.goto();
    await studio.openFile(SEQ_FILE);
    const heads = page.locator(".as-seq-head");
    await heads.nth(0).click();
    await heads.nth(2).click({ modifiers: ["Shift"] });
    await expect(page.locator(".as-seq-head--selected")).toHaveCount(2);
    // On the lifeline as on the header.
    const third = (await heads.nth(3).boundingBox())!;
    await page.keyboard.down("Shift");
    await page.mouse.click(third.x + third.width / 2, third.y + third.height + 40);
    await page.keyboard.up("Shift");
    await expect(page.locator(".as-seq-head--selected")).toHaveCount(3);
  });

  // Where words end up on the page: jsdom gives every box no size.
  test("a note its message would run under stands clear of every message, and stays on its row when moved along", async ({ page, studio }, testInfo) => {
    // From the architecture editor, which hands it on to the one that draws it.
    await studio.goto();
    const file = testInfo.outputPath("noted.json");
    const people = ["Shop", "Orders", "Stock"].map((label) => ({ id: label.toLowerCase(), label, kind: "service" }));
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        meta: { title: "Noted" },
        participants: people,
        messages: [
          { id: "m1", from: "shop", to: "orders", label: "Place order", style: "sync", tech: "HTTPS" },
          { id: "m2", from: "orders", to: "stock", label: "Reserve", style: "sync" },
          { id: "m3", from: "stock", to: "orders", label: "Reserved", style: "reply" },
          { id: "m4", from: "orders", to: "shop", label: "Confirmed", style: "reply" },
        ],
        notes: [
          { id: "wide", text: "Both keep the order id", side: "over", participant: "shop", across: "orders", at: "m1" },
          { id: "next", text: "Held for ten minutes", side: "right", participant: "orders", at: "m2" },
        ],
      }),
    );
    await studio.importFile(file);
    const wide = page.locator('.react-flow__node[data-id="note:wide"]');
    await expect(wide).toBeVisible();
    const clear = async () => {
      await page.waitForTimeout(400);
      const over = await page.evaluate(() => {
        const box = (el: Element) => el.getBoundingClientRect();
        const words = [...document.querySelectorAll(".as-seq-msg__text")];
        return [...document.querySelectorAll(".as-seq-note")].flatMap((note) =>
          words.filter((w) => box(w).left < box(note).right && box(note).left < box(w).right && box(w).top < box(note).bottom && box(note).top < box(w).bottom).map((w) => `${note.textContent} over ${w.textContent}`),
        );
      });
      expect(over).toEqual([]);
    };
    await clear();
    // Opened whole, its last message included, though no box stands that low.
    await expect(page.locator(".as-seq-msg__text", { hasText: "Confirmed" })).toBeInViewport({ ratio: 0.99 });
    const [shop, orders, card] = await Promise.all([studio.participant("Shop").boundingBox(), studio.participant("Orders").boundingBox(), wide.boundingBox()]);
    // Each name starts left of its lifeline: the note reaches from before the first to past the second.
    expect(card!.x).toBeLessThan(shop!.x + shop!.width);
    expect(card!.x + card!.width).toBeGreaterThan(orders!.x + orders!.width);
    await page.screenshot({ path: testInfo.outputPath("noted.png") });

    // One column along, and hardly down: over the next two, by the same message.
    await page.mouse.move(card!.x + 20, card!.y + card!.height / 2);
    await page.mouse.down();
    await page.mouse.move(card!.x + 20 + (orders!.x - shop!.x), card!.y + card!.height / 2 + 3, { steps: 12 });
    await page.mouse.up();
    await expect(async () => {
      const doc = (await studio.liveDoc()) as unknown as { notes: Array<{ id: string }> };
      expect(doc.notes.find((n) => n.id === "wide")).toMatchObject({ participant: "orders", across: "stock", at: "m1", side: "over" });
    }).toPass();
    await clear();
  });

  test("a participant is made and ended by messages, from the menu, and Mermaid says so", async ({ page, studio }) => {
    await studio.goto();
    await studio.openFile(SEQ_FILE);
    const words = (text: string) => page.locator(".as-seq-msg__text", { hasText: text });
    const menu = page.getByRole("menu", { name: "Actions" });
    const gateway = page.locator(".as-seq-head", { hasText: "Payment Gateway" });
    const top = (await gateway.boundingBox())!.y;

    await words("Charge").click({ button: "right" });
    await menu.getByRole("menuitem", { name: "Make Payment Gateway here" }).click();
    await words("receipt").click({ button: "right" });
    await menu.getByRole("menuitem", { name: "End Payment Gateway here" }).click();
    await expect(async () => {
      const [box, making, api] = await Promise.all([gateway.boundingBox(), words("Charge").boundingBox(), page.locator(".as-seq-head", { hasText: "Order API" }).boundingBox()]);
      expect(box!.y).toBeGreaterThan(top + 100);
      // Level with the words of what makes it, which end before it.
      expect(making!.y).toBeLessThan(box!.y + box!.height);
      expect(making!.y + making!.height).toBeGreaterThan(box!.y - 10);
      expect(making!.x + making!.width).toBeLessThanOrEqual(box!.x);
      expect(making!.x).toBeGreaterThanOrEqual(api!.x + api!.width / 2);
    }).toPass();

    const text = await readFile((await (await studio.download(() => studio.fromMenu("Export", /^Mermaid/))).path())!, "utf8");
    expect(text).toMatch(/create participant pay as Payment Gateway\n\s+api--\)pay: Charge/);
    expect(text).toMatch(/destroy pay\n\s+pay-->>api: receipt/);

    // Chosen in the inspector too, and taken back there.
    await gateway.click();
    await studio.inspector.getByLabel("Made by").selectOption({ label: "from the start" });
    await expect.poll(async () => (await gateway.boundingBox())!.y).toBeLessThan(top + 60);
  });

  test("a reference opens the diagram it names", async ({ page, studio }) => {
    await studio.goto();
    await studio.openFile(SEQ_FILE);
    await page.locator(".as-seq-msg__text", { hasText: "Place order" }).click();
    await expect(page.locator(".as-seq-msg__label--selected")).toHaveCount(1);
    await expect(studio.inspector.getByLabel("Message label")).toHaveValue("Place order");
    await page.keyboard.press("r");
    await expect(page.getByLabel("Rename reference")).toBeFocused();
    await page.keyboard.type("How stock is kept");
    await page.keyboard.press("Enter");
    const link = studio.inspector.getByLabel("Where the other sequence is");
    await link.fill(`file:${ARCH_FILE}`);
    // After the picked message, over everyone.
    const doc = (await studio.liveDoc()) as unknown as { messages: Array<{ label: string; style: string; from: string; to: string }> };
    expect(doc.messages[1]).toMatchObject({ label: "How stock is kept", style: "ref", from: "user", to: "pay" });
    // Its ↗ is at the far end of a box over everyone: in sight first, or the canvas scrolls back from under the click.
    await page.getByRole("button", { name: "Fit", exact: true }).click();
    const open = page.locator(".as-seq-ref").getByRole("button", { name: `Open ${ARCH_FILE}` });
    await expect(async () => {
      const [canvas, at] = [await page.locator(".as-root .react-flow").boundingBox(), await open.boundingBox()];
      expect(at!.x + at!.width).toBeLessThan(canvas!.x + canvas!.width);
    }).toPass();
    await open.click();
    await expect(studio.fileButton).toHaveText(new RegExp(`^${ARCH_FILE}`));
  });

  test("one style and one technology for several messages, typed with its spaces", async ({ page, studio }) => {
    await studio.goto();
    await studio.openFile(SEQ_FILE);
    const text = page.locator(".as-seq-msg__text");
    await text.nth(0).click();
    await text.nth(4).click({ modifiers: ["Shift"] });
    const style = studio.inspector.getByLabel("Message style");
    await expect(style.locator("option:checked")).toHaveText("Mixed");
    await style.selectOption("async");
    await studio.inspector.getByLabel("Message technology").pressSequentially("JSON over HTTP");
    await expect(async () => {
      const doc = (await studio.liveDoc()) as unknown as { messages: Array<{ style: string; tech?: string }> };
      expect([0, 4].map((i) => [doc.messages[i]!.style, doc.messages[i]!.tech])).toEqual([["async", "JSON over HTTP"], ["async", "JSON over HTTP"]]);
      expect(doc.messages[1]).toMatchObject({ style: "sync", tech: "JSON/HTTPS" });
    }).toPass();
  });
});
