import { expect, test as base } from "@playwright/test";
import { ARCHITECTURE, Webview, json } from "./webview";

/**
 * The library's line and resize gestures, in the webview: what the browser app
 * does, VS Code gets — as edits to the file, undone through VS Code's history.
 */
const test = base.extend<{ webview: Webview }>({
  webview: async ({ page }, use) => {
    const webview = new Webview(page);
    await use(webview);
    expect(webview.errors).toEqual([]);
  },
});

type Doc = {
  nodes: Array<{ id: string; kind: string; x: number; y: number; w: number; h: number }>;
  edges: Array<{ id: string; source: string; target: string; label?: string }>;
};

test.describe("lines and sides in the VS Code webview", () => {
  test("a box set into a line reaches VS Code as one edit, and ⌘Z is VS Code's undo", async ({ webview, page }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    await expect(webview.nodeTitled("Orders API")).toBeVisible();

    const line = page.locator('.react-flow__edge[data-id="e1"]');
    const box = (await line.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: "right" });
    await expect(page.getByText("Insert on this line")).toBeVisible();
    const before = (await webview.posted("edit")).length;
    await page.getByRole("menuitem", { name: /^Service/ }).click();

    await expect.poll(async () => (await webview.posted("edit")).length).toBe(before + 1);
    await page.waitForTimeout(300);
    const edits = await webview.posted("edit");
    expect(edits).toHaveLength(before + 1);
    const doc = edits.at(-1)!.doc as Doc;
    const fresh = doc.nodes.find((n) => !["web", "api", "db"].includes(n.id))!;
    expect(fresh.kind).toBe("service");
    expect(doc.edges.find((e) => e.id === "e1")).toMatchObject({ source: "web", target: fresh.id, label: "REST" });
    expect(doc.edges.some((e) => e.source === fresh.id && e.target === "api")).toBe(true);
    // No room between Storefront and the API: the API and the database moved along.
    const api = doc.nodes.find((n) => n.id === "api")!;
    expect(fresh.x).toBeGreaterThan(170);
    expect(api.x).toBeGreaterThanOrEqual(fresh.x + fresh.w);
    expect(doc.nodes.find((n) => n.id === "db")!.x).toBeGreaterThan(640);

    // Its name is open for typing; leave it, then undo. ⌘Z goes to VS Code's
    // own listener (its history holds the insert as the one edit above), and
    // the studio takes no step back of its own.
    await page.keyboard.press("Escape");
    await page.locator(".react-flow__pane").click({ position: { x: 40, y: 600 } });
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => webview.forwardedChords()).toEqual(["z"]);
    await page.waitForTimeout(300);
    expect(await webview.posted("edit")).toHaveLength(before + 1);
    await expect(page.locator(`.react-flow__node[data-id="${fresh.id}"]`)).toBeVisible();
  });

  test("a selected box's side resizes from inside its border, and its dot still starts a line", async ({ webview, page }) => {
    await webview.open();
    await webview.init(json(ARCHITECTURE));
    const api = page.locator('.react-flow__node[data-id="api"]');
    await expect(api).toBeVisible();
    let r = (await api.boundingBox())!;
    await page.mouse.click(r.x + 30, r.y + 14);

    // 4px inside the right side, a quarter of the way down: the side, not the box.
    const before = (await webview.posted("edit")).length;
    await page.mouse.move(r.x + r.width - 4, r.y + r.height * 0.25);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(r.x + r.width - 4 + i * 10, r.y + r.height * 0.25);
    await page.mouse.up();
    await expect.poll(async () => (await webview.posted("edit")).length).toBeGreaterThan(before);
    const resized = (await webview.posted("edit")).at(-1)!.doc as Doc;
    const was = ARCHITECTURE.nodes.find((n) => n.id === "api")!;
    const now = resized.nodes.find((n) => n.id === "api")!;
    expect(now.w).toBeGreaterThan(170 + 30);
    expect(now.x).toBe(was.x);

    // The right side's midpoint is still the connect dot: a drag from it to the database draws a line.
    r = (await api.boundingBox())!;
    const db = (await page.locator('.react-flow__node[data-id="db"]').boundingBox())!;
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.move(r.x + r.width, r.y + r.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) {
      await page.mouse.move(
        r.x + r.width + ((db.x + db.width / 2 - r.x - r.width) * i) / 8,
        r.y + r.height / 2 + ((db.y + db.height / 2 - r.y - r.height / 2) * i) / 8,
      );
    }
    await page.mouse.up();
    await expect
      .poll(async () => ((await webview.posted("edit")).at(-1)!.doc as Doc).edges.filter((e) => e.source === "api" && e.target === "db").length)
      .toBe(2);
    const last = (await webview.posted("edit")).at(-1)!.doc as Doc;
    expect(last.nodes.find((n) => n.id === "api")!.w).toBe(now.w);
  });
});
