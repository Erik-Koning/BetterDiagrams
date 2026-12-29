/**
 * The inside of a box, in the real app: opened by a double-click, its frame
 * the box itself, and sources, interfaces and technology added round it.
 */
import { writeFile } from "node:fs/promises";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const SHOP = {
  version: 1,
  meta: { title: "Shop" },
  settings: { inferBoundary: true },
  nodes: [
    { id: "crm", label: "CRM", kind: "external", x: 0, y: 0 },
    { id: "orders", label: "Orders", kind: "service", x: 400, y: 0 },
    { id: "billing", label: "Billing", kind: "service", x: 800, y: 0 },
    { id: "store", label: "Order store", kind: "database", x: 400, y: 300 },
    { id: "search", label: "Search", kind: "service", parentId: "orders", x: 0, y: 0 },
    { id: "history", label: "History", kind: "service", parentId: "orders", x: 0, y: 120 },
  ],
  edges: [
    { id: "crm-orders", source: "crm", target: "orders", label: "Customers", endBadge: { text: "ACL" } },
    { id: "search-store", source: "search", target: "store", label: "" },
  ],
};

type Doc = {
  meta?: { views?: Record<string, { sides?: Record<string, string>; shown?: Record<string, boolean> }> };
  settings?: { inferBoundary?: boolean };
  nodes: Array<{ id: string; label: string; parentId?: string | null; outside?: string; kind: string }>;
  edges: Array<{ id: string; source: string; target: string; label: string; start?: object; points?: unknown; targetPart?: string }>;
};

/** Double-click a box, and wait for the view to come to rest on its level. */
const open = async (page: Page, id: string) => {
  await page.locator(`.react-flow__node[data-id="${id}"]`).dblclick();
  await atRest(frameOf(page, id));
};
const atRest = async (locator: Locator) => {
  let was = "";
  let still = 0;
  await expect(async () => {
    const now = JSON.stringify(await locator.boundingBox());
    still = now === was ? still + 1 : 0;
    was = now;
    expect(still).toBeGreaterThanOrEqual(3);
  }).toPass({ intervals: [100] });
};
const frameOf = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="boundary:${id}"]`);
const box = async (locator: Locator) => (await locator.boundingBox())!;
const add = async (page: Page, side: "left" | "right" | "bottom", what: string | RegExp) => {
  // It moves with the view, which may still be settling round what was last added.
  await atRest(page.locator(`.as-level-add--${side} .as-level-add__btn`));
  await page.locator(`.as-level-add--${side} .as-level-add__btn`).hover();
  await page.locator(`.as-level-add--${side}`).getByRole("button", { name: what }).last().click();
};

test.describe("the inside of a box", () => {
  test.beforeEach(async ({ studio }, testInfo) => {
    await studio.goto();
    const file = testInfo.outputPath("shop.json");
    await writeFile(file, JSON.stringify(SHOP));
    await studio.importFile(file);
    await expect(studio.nodeTitled("Order store")).toBeVisible();
  });

  const live = async (studio: { liveDoc(): Promise<unknown> }) => (await studio.liveDoc()) as Doc;

  test("stands sources left and technology below, clear of the frame", async ({ page }) => {
    await open(page, "orders");
    const frame = frameOf(page, "orders");
    await expect(frame).toBeVisible();
    await expect(async () => {
      const [round, crm, store] = await Promise.all([box(frame), box(page.locator('[data-id="ghost:crm"]')), box(page.locator('[data-id="ghost:store"]'))]);
      expect(crm.x + crm.width).toBeLessThan(round.x);
      expect(store.y).toBeGreaterThan(round.y + round.height);
    }).toPass();
  });

  test("opens an empty box, and what is added there is inside it", async ({ page, studio }) => {
    await open(page, "billing");
    await expect(page.getByRole("navigation", { name: "Diagram level" })).toContainText("Billing");
    await page.getByRole("button", { name: "Add node" }).click();
    await expect.poll(async () => (await live(studio)).nodes.filter((n) => n.parentId === "billing").length).toBe(1);
  });

  test("adds APIs with their arrows one after another, and copies of one that has none", async ({ page, studio }) => {
    const apis = async () => {
      const doc = await live(studio);
      return doc.nodes.filter((n) => n.outside === "right").map((n) => `${n.label}: ${doc.edges.filter((e) => e.source === "orders" && e.target === n.id).length}`);
    };
    await open(page, "orders");
    await add(page, "right", /^New API$/);
    await page.keyboard.type("Lookup API");
    await page.keyboard.press("Shift+Enter");
    await expect(studio.nodeTitled("Lookup API")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("New API");
    await page.keyboard.type("Refund API");
    await page.keyboard.press("Enter");
    await expect.poll(apis).toEqual(["Lookup API: 1", "Refund API: 1"]);

    await add(page, "right", /no arrow/);
    await page.keyboard.type("Plain API");
    await page.keyboard.press("Enter");
    await expect(studio.nodeTitled("Plain API")).toBeVisible();
    await page.keyboard.press("ControlOrMeta+c");
    await page.keyboard.press("ControlOrMeta+v");
    await expect(studio.nodeTitled("Plain API")).toHaveCount(2);
    await page.keyboard.press("ControlOrMeta+v");
    await expect.poll(apis).toEqual(["Lookup API: 1", "Refund API: 1", "Plain API: 0", "Plain API: 0", "Plain API: 0"]);
    // All of them beside the frame, and none on another.
    await expect(async () => {
      const [round, ...all] = await Promise.all([box(frameOf(page, "orders")), ...(await page.locator(".react-flow__node").filter({ hasText: / API/ }).all()).map(box)]);
      expect(all).toHaveLength(5);
      for (const [i, a] of all.entries()) {
        expect(a.x).toBeGreaterThan(round.x + round.width);
        for (const b of all.slice(i + 1)) expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
      }
    }).toPass();
  });

  test("a line from the top of the stack runs straight down behind it, and turns outside", async ({ page, studio }) => {
    await open(page, "orders");
    const line = page.locator('.react-flow__edge[data-id="ghost:search-store"] .as-edge__stroke').first();
    // Where it is as it passes the lower box, in the middle of the box and at its foot.
    const across = () =>
      line.evaluate((path: SVGPathElement) => {
        const under = document.querySelector('.react-flow__node[data-id="history"]')!.getBoundingClientRect();
        const at = path.getScreenCTM()!;
        const points = Array.from({ length: 200 }, (_, i) => path.getPointAtLength((path.getTotalLength() * i) / 199).matrixTransform(at));
        const beside = points.filter((p) => p.y > under.top && p.y < under.bottom).map((p) => p.x);
        return { spread: Math.max(...beside) - Math.min(...beside), within: beside.every((x) => x > under.left && x < under.right), n: beside.length };
      });
    await expect(async () => {
      const seen = await across();
      expect(seen.n).toBeGreaterThan(3);
      expect(seen.spread).toBeLessThan(1);
      expect(seen.within).toBe(true);
    }).toPass();
    // Nothing of it is in the document: it is worked out where it is drawn.
    const kept = (await live(studio)).edges.find((e) => e.id === "search-store")!;
    expect(kept.start).toBeUndefined();
    expect(kept.points).toBeUndefined();
  });

  test("adds an API joined to nothing, named as it is made, on this level alone", async ({ page, studio }) => {
    await open(page, "orders");
    await add(page, "right", /no arrow/);
    await page.keyboard.type("Lookup API");
    await page.keyboard.press("Enter");
    await expect(studio.nodeTitled("Lookup API")).toBeVisible();
    await expect.poll(async () => (await live(studio)).nodes.find((n) => n.label === "Lookup API")).toMatchObject({ parentId: "orders", outside: "right" });
    expect((await live(studio)).edges).toHaveLength(2);
    await page.getByRole("button", { name: "Exit focus" }).click();
    await expect(studio.nodeTitled("Billing")).toBeVisible();
    await expect(studio.nodeTitled("Lookup API")).toHaveCount(0);
  });

  test("goes out a level to choose something, and comes back with it connected", async ({ page, studio }) => {
    await open(page, "orders");
    await add(page, "right", /Choose existing/);
    await expect(page.locator(".as-level-pick")).toContainText("Orders");
    await page.keyboard.press("Escape");
    await atRest(frameOf(page, "orders"));
    await expect(page.locator('[data-id="ghost:billing"]')).toHaveCount(0);

    await add(page, "right", /Choose existing/);
    await page.locator('.react-flow__node[data-id="billing"]').click();
    await expect(page.locator('[data-id="ghost:billing"]')).toBeVisible();
    await expect.poll(async () => (await live(studio)).edges.map((e) => `${e.source}→${e.target}`)).toContain("orders→billing");
    await expect(async () => {
      const [round, billing] = await Promise.all([box(frameOf(page, "orders")), box(page.locator('[data-id="ghost:billing"]'))]);
      expect(billing.x).toBeGreaterThan(round.x + round.width);
    }).toPass();
  });

  test("the frame is the box: renamed by its title, and one undo puts it back", async ({ page, studio }) => {
    await open(page, "orders");
    await frameOf(page, "orders").getByText("Orders", { exact: true }).dblclick();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("Order desk");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await live(studio)).nodes.find((n) => n.id === "orders")!.label).toBe("Order desk");
    await studio.undoButton.click();
    await expect.poll(async () => (await live(studio)).nodes.find((n) => n.id === "orders")!.label).toBe("Orders");
  });

  test("the frame grows as something inside is dragged, and what is beside it makes way", async ({ page }) => {
    await open(page, "orders");
    const frame = frameOf(page, "orders");
    const history = page.locator('.react-flow__node[data-id="history"]');
    await expect(history).toBeVisible();
    const [was, card] = await Promise.all([box(frame), box(history)]);
    await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2);
    await page.mouse.down();
    await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2 + 60, { steps: 6 });
    await expect(async () => {
      const [now, store] = await Promise.all([box(frame), box(page.locator('[data-id="ghost:store"]'))]);
      expect(now.y + now.height).toBeGreaterThan(was.y + was.height + 40);
      expect(store.y).toBeGreaterThan(now.y + now.height);
    }).toPass();
    await page.mouse.up();
  });

  test("is seen as a map, brought into focus, or summed up, from the View menu", async ({ page, studio }) => {
    await open(page, "orders");
    const crm = page.locator('.react-flow__node[data-id="ghost:crm"]');
    const line = page.locator('.react-flow__edge[data-id="ghost:crm-orders"]');
    const frame = frameOf(page, "orders");
    const choose = async (name: string) => {
      await page.getByRole("button", { name: /^View/ }).click();
      await page.getByRole("group", { name: "Boundary map" }).getByRole("radio", { name: new RegExp(`^${name}`) }).click();
      await page.keyboard.press("Escape");
      await atRest(frame);
    };
    /** How much of the way across the frame takes, of all there is from the source to its far side. */
    const share = async () => {
      const [round, source] = await Promise.all([box(frame), box(crm)]);
      return round.width / (round.x + round.width - source.x);
    };
    const before = await share();

    await choose("Compact");
    await expect(crm).toContainText("Customers");
    expect(await share()).toBeGreaterThan(before);
    await expect(line).not.toHaveClass(/as-edge--dormant/);

    await choose("Summary");
    const card = page.locator('.react-flow__node[data-id="boundary::left"]');
    await expect(card).toContainText("Sources");
    const [round, row] = await Promise.all([box(card), box(crm)]);
    expect(row.x).toBeGreaterThan(round.x);
    expect(row.y + row.height).toBeLessThan(round.y + round.height);
    // Its own line shows while it is pointed at.
    await expect(line).toHaveClass(/as-edge--dormant/);
    await crm.hover();
    await expect(line).not.toHaveClass(/as-edge--dormant/);

    // Dragged onto the card across the frame, something changes sides, and nothing is kept of where it was let go.
    await add(page, "right", "New API");
    await page.keyboard.type("Orders API");
    await page.keyboard.press("Enter");
    const api = async () => (await live(studio)).nodes.find((n) => n.label === "Orders API");
    await expect.poll(async () => (await api())?.outside).toBe("right");
    const own = page.locator(`.react-flow__node[data-id="${(await api())!.id}"]`);
    await atRest(own);
    const [from, to] = [await box(own), await box(crm)];
    await page.mouse.move(from.x + 20, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + 20, to.y + 60, { steps: 12 });
    await page.mouse.up();
    await expect.poll(async () => (await api())?.outside).toBe("left");
    expect((await live(studio)).meta?.views).toBeUndefined();
  });

  test("the arrow for a side picks what stands there, and one of its lines after it", async ({ page }) => {
    await page.getByRole("button", { name: /^View/ }).click();
    await page.getByRole("group", { name: "Boundary map" }).getByRole("radio", { name: /^Summary/ }).click();
    await page.keyboard.press("Escape");
    await open(page, "orders");
    const crm = page.locator('.react-flow__node[data-id="ghost:crm"]');
    const line = page.locator('.react-flow__edge[data-id="ghost:crm-orders"]');
    const press = async (id: string) => {
      const at = await page.locator(`.react-flow__edge[data-id="${id}"] path`).first().evaluate((path: SVGPathElement) => {
        const p = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM()!);
        return { x: p.x, y: p.y };
      });
      await page.mouse.click(at.x, at.y);
    };
    await press("ghost::left");
    await expect(crm).toHaveClass(/selected/);
    await expect(line).not.toHaveClass(/as-edge--dormant/);
    await press("ghost:crm-orders");
    await expect(line).toHaveClass(/selected/);
    await expect(page.getByLabel("Edge label")).toHaveValue("Customers");
  });

  test("two neighbours picked together change sides from the inspector, clear of each other, and one undo puts them back", async ({ page, studio }) => {
    await open(page, "orders");
    const crm = page.locator('.react-flow__node[data-id="ghost:crm"]');
    const store = page.locator('.react-flow__node[data-id="ghost:store"]');
    await crm.click();
    await store.click({ modifiers: ["ControlOrMeta"] });
    const place = page.getByRole("group", { name: "Place on this level" });
    await place.getByRole("button", { name: "Right" }).click();
    await expect.poll(async () => (await live(studio)).meta?.views?.orders?.sides).toEqual({ "ghost:crm": "right", "ghost:store": "right" });
    await atRest(frameOf(page, "orders"));
    const [frame, a, b] = [await box(frameOf(page, "orders")), await box(crm), await box(store)];
    for (const side of [a, b]) expect(side.x).toBeGreaterThan(frame.x + frame.width);
    expect(a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
    await studio.undoButton.click();
    await expect.poll(async () => (await live(studio)).meta?.views?.orders?.sides ?? {}).toEqual({});
  });

  test("a box under where its properties come up still opens on a double-click", async ({ page }) => {
    const low = page.locator('.react-flow__node[data-id="store"]');
    const pane = await box(page.locator(".react-flow__pane"));
    const at = await box(low);
    // The canvas moved, by its background, until the box is where the panel will be.
    const down = pane.y + pane.height - 60 - at.y - at.height / 2;
    await page.mouse.move(pane.x + 30, pane.y + 60);
    await page.mouse.wheel(0, -down);
    await atRest(low);
    const now = await box(low);
    await page.mouse.dblclick(now.x + now.width / 2, now.y + now.height / 2);
    await expect(frameOf(page, "store")).toBeVisible();
  });
});

test.describe("a level inferred from the one above it", () => {
  test.beforeEach(async ({ studio }, testInfo) => {
    await studio.goto();
    const file = testInfo.outputPath("plain.json");
    await writeFile(file, JSON.stringify({ ...SHOP, settings: undefined }));
    await studio.importFile(file);
    await expect(studio.nodeTitled("Order store")).toBeVisible();
  });

  const crm = (page: Page) => page.locator('.react-flow__node[data-id="ghost:crm"]');

  test("is off until turned on, and then drawn from C1 with nothing written but the setting", async ({ page, studio }) => {
    const before = (await studio.liveDoc()) as Doc;
    await open(page, "orders");
    // What has a line to something inside is there either way.
    await expect(page.locator('.react-flow__node[data-id="ghost:store"]')).toBeVisible();
    await expect(crm(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "1 not shown" })).toBeVisible();
    await page.getByRole("button", { name: /^View/ }).click();
    const infer = page.getByRole("checkbox", { name: "Infer from the level above" });
    await expect(infer).not.toBeChecked();
    await infer.click();
    await page.keyboard.press("Escape");
    await expect(crm(page)).toBeVisible();
    await expect(page.getByRole("button", { name: /not shown/ })).toHaveCount(0);
    await expect.poll(async () => (await studio.liveDoc()) as Doc).toEqual({ ...before, settings: { ...before.settings, inferBoundary: true } });
  });

  test("keeps its controls clear of the arrows, and on a narrow screen", async ({ page }) => {
    await page.setViewportSize({ width: 420, height: 800 });
    await open(page, "orders");
    await atRest(page.locator(".as-level-add--bottom .as-level-add__btn"));
    // Below the frame's own width is where its lines go down.
    const [plus, frame] = [await box(page.locator(".as-level-add--bottom .as-level-add__btn")), await box(frameOf(page, "orders"))];
    expect(plus.x + plus.width).toBeLessThanOrEqual(frame.x);

    await page.getByRole("button", { name: "1 not shown" }).click();
    const list = await box(page.locator(".as-level-absent__menu"));
    const studioBox = await box(page.locator(".as-root").first());
    expect(list.x).toBeGreaterThanOrEqual(studioBox.x);
    expect(list.x + list.width).toBeLessThanOrEqual(studioBox.x + studioBox.width);
  });

  test("keeps C1 as it was while detail is drawn inside, and hides one here alone", async ({ page, studio }) => {
    await open(page, "orders");
    await page.getByRole("button", { name: "1 not shown" }).click();
    await page.getByRole("button", { name: "CRM", exact: true }).click();
    await expect(crm(page)).toBeVisible();
    await atRest(crm(page));

    // C1's own arrow taken by its end and let go on a part.
    const arrow = page.locator('.react-flow__edge[data-id="ghost:crm-orders"]');
    const point = (t: number) =>
      arrow.locator("path").first().evaluate((path: SVGPathElement, at) => {
        const p = path.getPointAtLength(path.getTotalLength() * at).matrixTransform(path.getScreenCTM()!);
        return { x: p.x, y: p.y };
      }, t);
    const middle = await point(0.4);
    await page.mouse.click(middle.x, middle.y);
    await expect(arrow).toHaveClass(/selected/);
    const [end, search] = [await point(1), await box(page.locator('.react-flow__node[data-id="search"]'))];
    await page.mouse.move(end.x, end.y);
    await page.mouse.down();
    await page.mouse.move(search.x + search.width / 2, search.y + search.height / 2, { steps: 8 });
    await page.mouse.up();
    const line = async () => ((await studio.liveDoc()) as Doc).edges.find((e) => e.id === "crm-orders");
    await expect.poll(line).toMatchObject({ source: "crm", target: "orders", targetPart: "search", label: "Customers" });

    await crm(page).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Hide on this level" }).click();
    await expect(crm(page)).toHaveCount(0);
    expect(await line()).toMatchObject({ source: "crm", target: "orders", targetPart: "search" });

    await page.getByRole("button", { name: "Exit focus" }).click();
    await expect(page.locator('.react-flow__node[data-id="crm"]')).toBeVisible();
    await expect(page.locator('.react-flow__edge[data-id="crm-orders"]')).toHaveCount(1);
    await expect(page.locator(".react-flow__edge")).toHaveCount(2);
  });
});
