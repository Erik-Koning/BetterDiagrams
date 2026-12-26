/**
 * A context map in the real app: one box in the middle with its sources,
 * interfaces and technology in their places, and the badges at the ends of
 * its lines.
 */
import { writeFile } from "node:fs/promises";
import { expect, test } from "./fixtures";

const S = { text: "S", shape: "circle", fill: "solid" };

/** Everything in a heap: only the lines say what is what. */
const HEAP = {
  version: 1,
  meta: { title: "Orders, in a heap" },
  nodes: [
    { id: "orders", label: "Orders", kind: "service", x: 0, y: 0 },
    { id: "crm", label: "CRM", kind: "external", x: 20, y: 200 },
    { id: "tills", label: "Tills", kind: "external", x: 40, y: 400 },
    { id: "returns", label: "Returns", kind: "service", x: 60, y: 600 },
    { id: "store", label: "Order store", kind: "database", x: 80, y: 800 },
  ],
  edges: [
    { id: "crm-orders", source: "crm", target: "orders", label: "Customers", startBadge: S, endBadge: { text: "ACL" } },
    { id: "tills-orders", source: "tills", target: "orders", label: "Sales", startBadge: S, endBadge: { text: "CF" } },
    { id: "orders-returns", source: "orders", target: "returns", label: "Lookup API", startBadge: { text: "OHS" } },
    { id: "orders-store", source: "orders", target: "store", label: "" },
  ],
};

type Doc = {
  settings?: { arrange?: string; contextMap?: { hub?: string } };
  nodes: Array<{ id: string; x: number; y: number; w: number; h: number }>;
  edges: Array<{ id: string; endBadge?: { text?: string; shape?: string } }>;
};

test.describe("a context map", () => {
  test.beforeEach(async ({ studio }, testInfo) => {
    await studio.goto();
    const file = testInfo.outputPath("heap.json");
    await writeFile(file, JSON.stringify(HEAP));
    await studio.importFile(file);
    await expect(studio.nodeTitled("Order store")).toBeVisible();
  });

  test("sets sources left, interfaces right and technology below, in one undo step", async ({ studio }) => {
    const menu = await studio.openMenu("Arrange");
    await menu.getByRole("radio", { name: "Context map" }).click();
    await expect.poll(async () => ((await studio.liveDoc()) as unknown as Doc).settings?.arrange).toBe("context-map");
    const doc = (await studio.liveDoc()) as unknown as Doc;
    const at = (id: string) => doc.nodes.find((n) => n.id === id)!;
    const hub = at("orders");
    for (const source of ["crm", "tills"]) expect(at(source).x + at(source).w).toBeLessThan(hub.x);
    expect(at("returns").x).toBeGreaterThan(hub.x + hub.w);
    expect(at("store").y).toBeGreaterThan(hub.y + hub.h);

    await studio.undoButton.click();
    const back = (await studio.liveDoc()) as unknown as Doc;
    expect(back.settings?.arrange).toBeUndefined();
    expect(back.nodes.find((n) => n.id === "returns")!.y).toBe(600);
  });

  test("draws a badge against its box, clear of the words, and the inspector changes it", async ({ page, studio }) => {
    const menu = await studio.openMenu("Arrange");
    await menu.getByRole("radio", { name: "Context map" }).click();
    await expect.poll(async () => ((await studio.liveDoc()) as unknown as Doc).settings?.arrange).toBe("context-map");
    await page.keyboard.press("Escape");

    const badge = page.locator(".as-edge__badgetext", { hasText: /^ACL$/ });
    await expect(badge).toBeVisible();
    // Measured one after another, so not while the view is still sliding to fit.
    await expect(async () => {
      const word = (await badge.boundingBox())!;
      const box = (await studio.nodeTitled("Orders").boundingBox())!;
      const label = (await page.getByText("Customers", { exact: true }).boundingBox())!;
      expect(word.x + word.width).toBeLessThanOrEqual(box.x + 1);
      expect(label.x + label.width).toBeLessThanOrEqual(word.x);
    }).toPass();

    await page.getByText("Customers", { exact: true }).click();
    const text = page.getByLabel("Badge text at the target end");
    await expect(text).toHaveValue("ACL");
    await text.fill("PL");
    await expect(page.locator(".as-edge__badgetext", { hasText: /^PL$/ })).toBeVisible();
    await expect.poll(async () => ((await studio.liveDoc()) as unknown as Doc).edges.find((e) => e.id === "crm-orders")!.endBadge?.text).toBe("PL");
  });
});
