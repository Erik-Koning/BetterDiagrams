import { copyFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "./fixtures";

const APIS = ["CRM", "Billing", "Ledger", "Search", "Documents"];

/**
 * A user, an app, the layers under it, and a connector that is the one way in
 * to five APIs — plus a card with a level of its own, a note and a stray box.
 * Laid out left to right, the way a diagram of it usually is.
 */
const LAYERS = {
  version: 1,
  meta: { title: "Layers" },
  nodes: [
    { id: "user", label: "User", kind: "actor", x: 0, y: 200, w: 64, h: 64 },
    { id: "web", label: "Web App", kind: "client", icon: "window", x: 160, y: 190, w: 170, h: 76 },
    { id: "bff", label: "Backend for Frontend", kind: "service", x: 400, y: 190, w: 190, h: 76 },
    { id: "auth", label: "Auth", kind: "gateway", x: 660, y: 190, w: 170, h: 76 },
    { id: "ent", label: "Entitlements", kind: "service", x: 900, y: 190, w: 170, h: 76 },
    { id: "conn", label: "Connector API", kind: "service", x: 1140, y: 190, w: 170, h: 76 },
    ...APIS.map((name, i) => ({ id: name.toLowerCase(), label: `${name} API`, kind: "external", x: 1400, y: i * 100, w: 170, h: 76 })),
    { id: "rules", label: "Rules", kind: "service", parentId: "ent", x: 40, y: 40, w: 170, h: 76 },
    { id: "cache", label: "Grant cache", kind: "database", parentId: "ent", x: 300, y: 40, w: 170, h: 76 },
    { id: "note", label: "Reviewed in March", kind: "text", x: 400, y: 420, w: 200, h: 60 },
    { id: "stray", label: "Old importer", kind: "service", x: 700, y: 420, w: 170, h: 76 },
  ],
  edges: [
    { id: "e-user", source: "user", target: "web", label: "uses" },
    { id: "e-web", source: "web", target: "bff" },
    { id: "e-bff", source: "bff", target: "auth" },
    { id: "e-auth", source: "auth", target: "ent" },
    { id: "e-ent", source: "ent", target: "conn" },
    ...APIS.map((name) => ({ id: `e-${name.toLowerCase()}`, source: "conn", target: name.toLowerCase() })),
    { id: "e-rules", source: "rules", target: "cache" },
  ],
};

test.describe("the hierarchy view", () => {
  test("draws the level as layers as wide as what is under them, and back again", async ({ page, studio }, testInfo) => {
    await studio.goto();
    const file = testInfo.outputPath("layers.json");
    await writeFile(file, JSON.stringify(LAYERS));
    await studio.importFile(file);
    await expect(studio.nodeTitled("Connector API")).toBeVisible();
    const before = await studio.liveDoc();

    const toggle = studio.root.getByRole("button", { name: "Hierarchy" });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");

    const canvas = page.getByTestId("hierarchy-canvas");
    await expect(canvas).toBeVisible();
    const cell = (name: string) => canvas.locator(".as-hier__cell", { hasText: name });
    const box = async (name: string) => (await cell(name).boundingBox())!;
    await expect(cell("Connector API")).toBeVisible();

    // Every layer spans the five APIs the connector is the one way in to.
    const layers = await Promise.all(["Web App", "Backend for Frontend", "Auth", "Entitlements", "Connector API"].map(box));
    for (let i = 1; i < layers.length; i++) {
      expect(layers[i].y).toBeGreaterThan(layers[i - 1].y + layers[i - 1].height);
      expect(Math.abs(layers[i].x - layers[0].x)).toBeLessThan(1);
      expect(Math.abs(layers[i].width - layers[0].width)).toBeLessThan(1);
    }
    const apis = await Promise.all(APIS.map((name) => box(`${name} API`)));
    const conn = layers[4];
    for (const api of apis) {
      expect(api.y).toBeGreaterThan(conn.y + conn.height);
      expect(api.width).toBeLessThan(conn.width / 4);
    }
    expect(Math.abs(Math.min(...apis.map((a) => a.x)) - conn.x)).toBeLessThan(1);
    expect(Math.abs(Math.max(...apis.map((a) => a.x + a.width)) - (conn.x + conn.width))).toBeLessThan(1);

    // The user stands beside it; one line for each connection.
    const user = (await canvas.locator(".as-hier__actor", { hasText: "User" }).boundingBox())!;
    expect(user.x + user.width).toBeLessThan(layers[0].x);
    await expect(canvas.locator(".as-hier__link")).toHaveCount(10);

    // What doesn't shape the hierarchy is left out, and said to be.
    await expect(cell("Old importer")).toHaveCount(0);
    await expect(canvas.getByText("Reviewed in March")).toHaveCount(0);
    await expect(canvas.locator(".as-hier__note")).toContainText("1 not connected · 1 note");
    await page.screenshot({ path: testInfo.outputPath("hierarchy.png") });

    const showAll = studio.root.getByRole("button", { name: "Show all" }).first();
    await showAll.click();
    await expect(cell("Old importer")).toBeVisible();
    await expect(cell("Reviewed in March")).toBeVisible();
    await expect(canvas.locator(".as-hier__note")).toContainText("Showing everything");
    await page.screenshot({ path: testInfo.outputPath("hierarchy-all.png") });
    await canvas.getByRole("button", { name: "Show less" }).click();
    await expect(cell("Old importer")).toHaveCount(0);

    // A card's own level is a drill away here too, on the same breadcrumbs.
    await cell("Entitlements").getByRole("button", { name: /Open Entitlements/ }).click();
    await expect(cell("Rules")).toBeVisible();
    await expect(cell("Grant cache")).toBeVisible();
    const crumbs = page.getByRole("navigation", { name: "Diagram level" });
    await expect(crumbs).toContainText("Entitlements");
    // What it sits between, in grey round a frame of it: Auth sends in from above, the connector is below.
    const ghost = (name: string) => canvas.locator(".as-hier__cell--context", { hasText: name });
    await expect(ghost("Auth")).toBeVisible();
    await expect(ghost("Connector API")).toBeVisible();
    const frame = (await canvas.locator(".as-hier__frame--boundary").boundingBox())!;
    expect((await ghost("Auth").boundingBox())!.y + 1).toBeLessThan(frame.y);
    expect((await ghost("Connector API").boundingBox())!.y).toBeGreaterThan(frame.y + frame.height);
    await expect(canvas.locator(".as-hier__link--context")).toHaveCount(2);
    await page.screenshot({ path: testInfo.outputPath("hierarchy-inside.png") });
    await crumbs.getByRole("button", { name: "Layers" }).click();
    await expect(cell("Connector API")).toBeVisible();

    // Double-clicking a cell goes back to the diagram, at that element.
    await cell("Auth").dblclick();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(canvas).toHaveCount(0);
    await expect(studio.nodeTitled("Auth")).toBeVisible();

    // A view: the document is exactly what it was.
    expect(await studio.liveDoc()).toEqual(before);
  });
});

test.describe("finding things in the hierarchy view", () => {
  test("a search lands on the cell in the hierarchy, not on the diagram behind it", async ({ page, studio }, testInfo) => {
    await studio.goto();
    const file = testInfo.outputPath("layers.json");
    await writeFile(file, JSON.stringify(LAYERS));
    await studio.importFile(file);
    await studio.root.getByRole("button", { name: "Hierarchy" }).click();
    const canvas = page.getByTestId("hierarchy-canvas");
    await expect(canvas).toBeVisible();

    // Inside Entitlements: a level down, opened and ringed.
    const search = studio.root.getByRole("textbox", { name: "Search nodes and fields" });
    await search.fill("Grant cache");
    await search.press("Enter");
    const marked = canvas.locator(".as-hier__cell--marked");
    await expect(marked).toHaveText(/Grant cache/);
    await expect(page.getByRole("navigation", { name: "Diagram level" })).toContainText("Entitlements");

    // Left out of this reading: everything is shown so it can be.
    await search.fill("Old importer");
    await search.press("Enter");
    await expect(marked).toHaveText(/Old importer/);
    await expect(canvas.locator(".as-hier__note")).toContainText("Showing everything");
    await page.screenshot({ path: testInfo.outputPath("hierarchy-found.png") });

    await canvas.locator(".react-flow__pane").click({ position: { x: 20, y: 20 } });
    await expect(marked).toHaveCount(0);
  });
});

test.describe("editing from the hierarchy view", () => {
  test("adds a step below a picked one and sets one into a line, each placed in its lane when the diagram comes back", async ({ page, studio }, testInfo) => {
    await studio.goto();
    const file = testInfo.outputPath("bpmn-shipment.json");
    await copyFile(join(__dirname, "../templates/examples/bpmn-shipment.json"), file);
    await studio.importFile(file);
    await expect(studio.nodeTitled("Package goods")).toBeVisible();
    const before = await studio.liveDoc();

    await studio.root.getByRole("button", { name: "Hierarchy" }).click();
    const canvas = page.getByTestId("hierarchy-canvas");
    await canvas.locator(".as-hier__cell", { hasText: "Package goods" }).click();
    await expect(canvas.locator(".as-hier__cell--selected")).toHaveText(/Package goods/);

    // Below it: a step it leads to, open for its name.
    await page.getByRole("button", { name: /Add a box below Package goods/ }).click();
    const name = canvas.getByRole("textbox", { name: "Name" });
    await name.fill("Weigh package");
    await name.press("Enter");
    await expect(canvas.locator(".as-hier__cell", { hasText: "Weigh package" })).toBeVisible();

    // Into a line: Mode of delivery → Request quotes.
    await canvas.getByRole("button", { name: "Add a box on the line from Mode of delivery to Request quotes from carriers" }).focus();
    await page.keyboard.press("Enter");
    const name2 = canvas.getByRole("textbox", { name: "Name" });
    await name2.fill("Check carrier list");
    await name2.press("Enter");
    await expect(canvas.locator(".as-hier__cell", { hasText: "Check carrier list" })).toBeVisible();

    // Back to the diagram: each new step is in the lane of the step it was
    // added beside, clear of every other box in it, and wired as asked.
    await studio.root.getByRole("button", { name: "Hierarchy" }).click();
    await expect(studio.nodeTitled("Weigh package")).toBeVisible();
    await expect(studio.nodeTitled("Check carrier list")).toBeVisible();
    const after = await studio.liveDoc();
    const weigh = after.nodes.find((n) => n.label === "Weigh package")!;
    const check = after.nodes.find((n) => n.label === "Check carrier list")!;
    expect(weigh.parentId).toBe("worker");
    expect(check.parentId).toBe("clerk");
    const ends = after.edges.map((e) => `${e.source}>${e.target}`);
    expect(ends).toContain(`package>${weigh.id}`);
    expect(ends).toContain(`mode>${check.id}`);
    expect(ends).toContain(`${check.id}>quotes`);
    // Where each box is on the canvas: its place plus every frame round it.
    const byId = new Map(after.nodes.map((n) => [n.id, n]));
    const box = (id: string) => {
      let n = byId.get(id)!;
      const out = { x: n.x, y: n.y, w: Number(n.w), h: Number(n.h) };
      while (n.parentId) {
        n = byId.get(n.parentId as string)!;
        out.x += n.x;
        out.y += n.y;
      }
      return out;
    };
    for (const fresh of [weigh, check]) {
      const a = box(fresh.id);
      for (const other of after.nodes.filter((n) => n.parentId && n.kind !== "lane" && n.id !== fresh.id)) {
        const b = box(other.id);
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(apart, `${fresh.label} overlaps ${other.label || other.id}`).toBe(true);
      }
      // Inside its lane.
      const lane = box(fresh.parentId as string);
      expect(a.x >= lane.x && a.y >= lane.y && a.x + a.w <= lane.x + lane.w && a.y + a.h <= lane.y + lane.h).toBe(true);
    }
    expect(before.nodes.length + 2).toBe(after.nodes.length);
  });
});

test.describe("the hierarchy in the interactive HTML page", () => {
  test("exported while the hierarchy is up, the page opens on it, and its button switches back", async ({ page, studio }, testInfo) => {
    await studio.goto();
    const file = testInfo.outputPath("bpmn-shipment.json");
    await copyFile(join(__dirname, "../templates/examples/bpmn-shipment.json"), file);
    await studio.importFile(file);
    await expect(studio.nodeTitled("Package goods")).toBeVisible();
    await studio.root.getByRole("button", { name: "Hierarchy" }).click();
    await expect(page.getByTestId("hierarchy-canvas")).toBeVisible();

    const download = await studio.download(() => studio.fromMenu("Export", /^Interactive HTML/));
    const html = testInfo.outputPath("shipment.html");
    await download.saveAs(html);
    await page.goto(`file://${html}`);

    const button = page.locator("#bd-hier");
    await expect(button).toHaveAttribute("aria-pressed", "true");
    const hierarchy = page.locator('.bd-view:not([hidden]) svg[data-face="hierarchy"]');
    const diagram = page.locator('.bd-view:not([hidden]) svg[data-face="diagram"]');
    await expect(hierarchy).toBeVisible();
    await expect(diagram).toBeHidden();
    // The step the editor's hierarchy shows, drawn in the page's.
    await expect(hierarchy.locator(".bd-el", { hasText: "Package goods" })).toBeVisible();

    await button.click();
    await expect(diagram).toBeVisible();
    await expect(hierarchy).toBeHidden();
  });
});
