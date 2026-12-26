import { readFile, writeFile } from "node:fs/promises";
import { expect, test } from "./fixtures";

const box = (id: string, label: string, more: object = {}) => ({ id, label, kind: "service", x: 0, y: 0, ...more });
const DOC = {
  version: 1,
  meta: { title: "Shop" },
  nodes: [
    box("web", "Web shop"),
    box("search", "Search", { x: 300, y: -120 }),
    box("orders", "Orders", { x: 300, y: 120 }),
    box("tokens", "Token service", { x: 600, y: 120 }),
    box("vault", "Vault", { parentId: "tokens" }),
  ],
  edges: [
    { id: "a", source: "web", target: "search" },
    { id: "b", source: "web", target: "orders" },
    { id: "c", source: "orders", target: "tokens" },
  ],
};

test("a number typed into the ranking says where to start, and is an edit like any other", async ({ page, studio }, testInfo) => {
  await studio.goto();
  const file = testInfo.outputPath("shop.json");
  await writeFile(file, JSON.stringify(DOC));
  await studio.importFile(file);
  await expect(studio.node("tokens")).toBeVisible();

  await page.getByRole("button", { name: "Hotspots", exact: true }).click();
  const view = page.getByRole("region", { name: "Hotspots" });
  await expect(view.getByRole("status")).toContainText("Most rides on");

  // A number of its own, filled in down the column. The rows stand still until it is done.
  await view.getByRole("button", { name: "New number" }).click();
  await page.keyboard.type("Incidents");
  await page.keyboard.press("Enter");
  await expect(view.getByRole("status")).toContainText("Type a number for each element");
  const of = (name: string) => view.getByRole("textbox", { name: `Incidents of ${name}` });
  await of("Web shop").fill("1");
  await of("Search").fill("12");
  const order = () => view.locator("tbody .as-hotspots__label").allTextContents();
  const typing = await order();
  await of("Orders").fill("2");
  await of("Token service").fill("9");
  expect(await order()).toEqual(typing);
  await of("Token service").blur();
  await expect(view.getByRole("status")).toContainText("Start with Token service: incidents 9, and 2 of the 3 others rely on it. Search has the most (12), but only 1 relies on it.");
  expect(await order()).toEqual(["Token service", "Search", "Orders", "Web shop"]);
  const incidents = async (id: string) => ((await studio.liveDoc()).nodes.find((n) => n.id === id) as { data?: Record<string, unknown> }).data?.incidents;
  await expect.poll(() => incidents("tokens")).toBe(9);
  await expect.poll(async () => (await studio.liveDoc()).nodes.find((n) => n.id === "tokens")).toMatchObject({ x: 600, y: 120 });

  // What relies on it, in words and lit.
  await view.getByRole("button", { name: /Token service/ }).first().hover();
  await expect(view).toContainText("Token service is relied on by Orders, and through it by Web shop.");
  await expect(view.locator('tr[data-id="search"]')).toHaveClass(/--dim/);

  // Nothing behind the ranking is deleted by a key meant for it; undo takes one number back.
  await page.keyboard.press("Delete");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => incidents("tokens")).toBeUndefined();
  expect((await studio.liveDoc()).nodes).toHaveLength(5);

  // The table to take away, and the element in the diagram.
  const download = await studio.download(() => view.getByRole("button", { name: "Download CSV" }).click());
  const csv = testInfo.outputPath("hotspots.csv");
  await download.saveAs(csv);
  expect(await readFile(csv, "utf8")).toContain("Search,12,1,1,Web shop,");
  await view.getByRole("button", { name: "Show Token service in the diagram" }).click();
  await expect(view).toHaveCount(0);
  await expect(studio.node("tokens")).toHaveClass(/selected/);
  await expect(studio.node("tokens")).toBeInViewport();
});

test("the inside of a box is ranked by opening it, and Esc comes back out", async ({ page, studio }, testInfo) => {
  await studio.goto();
  const file = testInfo.outputPath("shop.json");
  await writeFile(file, JSON.stringify(DOC));
  await studio.importFile(file);
  await expect(studio.node("tokens")).toBeVisible();
  await page.getByRole("button", { name: "Hotspots", exact: true }).click();
  await page.getByRole("button", { name: "Rank what is inside Token service" }).click();
  await expect(page.locator(".as-hotspots tbody .as-hotspots__label")).toHaveText(["Vault"]);
  await page.keyboard.press("Escape");
  await expect(page.locator(".as-hotspots tbody tr")).toHaveCount(4);
});

test("a task waiting on another ranks last and says so, whole, beside a long name", async ({ page, studio }, testInfo) => {
  await studio.goto();
  const file = testInfo.outputPath("plan.json");
  const task = (id: string, label: string, x: number, points: number, more: object = {}) => ({ id, label, kind: "task", x, y: 0, data: { points }, ...more });
  await writeFile(
    file,
    JSON.stringify({
      version: 1,
      meta: { title: "Plan" },
      nodes: [
        task("schema", "Agree the schema", 0, 3),
        task("move", "Move every customer record over to the new billing database", 300, 13),
        task("ship", "Ship", 600, 8),
      ],
      edges: [
        { id: "a", source: "schema", target: "move" },
        { id: "b", source: "move", target: "ship" },
      ],
    }),
  );
  await studio.importFile(file);
  await expect(studio.node("ship")).toBeVisible();
  await page.getByRole("button", { name: "Hotspots", exact: true }).click();
  const view = page.getByRole("region", { name: "Hotspots" });
  await expect(view.locator("tbody .as-hotspots__label").first()).toHaveText("Agree the schema");
  const waits = view.locator(".as-hotspots__waits");
  await expect(waits).toHaveCount(2);
  const clipped = await waits.evaluateAll((els) =>
    els.filter((el) => {
      const [own, cell, name] = [el, el.closest("th")!, el.previousElementSibling!].map((e) => e.getBoundingClientRect());
      return el.scrollWidth > el.clientWidth + 1 || own!.right > cell!.right || own!.left < name!.right;
    }).length,
  );
  expect(clipped).toBe(0);
  await page.screenshot({ path: testInfo.outputPath("waiting.png") });
});
