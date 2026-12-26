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

  test("builds beside a box from its hover handles: a sibling under the box above, which spans both", async ({ page, studio }, testInfo) => {
    const file = testInfo.outputPath("siblings.json");
    const box = (id: string, label: string, x: number, y: number) => ({ id, label, kind: "service", x, y, w: 170, h: 76 });
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        meta: { title: "Siblings" },
        nodes: [box("api", "Public API", 0, 120), box("orders", "Orders", 300, 0), box("billing", "Billing", 300, 240)],
        edges: [
          { id: "a-o", source: "api", target: "orders", label: "", style: "solid", color: "slate" },
          { id: "a-b", source: "api", target: "billing", label: "", style: "solid", color: "slate" },
        ],
      }),
    );
    await studio.goto();
    await studio.importFile(file);
    await expect(studio.nodeTitled("Orders")).toBeVisible();
    await studio.root.getByRole("button", { name: "Hierarchy" }).click();
    const canvas = page.getByTestId("hierarchy-canvas");
    const cell = (name: string) => canvas.locator(".as-hier__cell", { hasText: name });

    // Pointed at, not picked: its handles come up, and stay up while the
    // pointer crosses to one.
    await cell("Orders").hover();
    const right = page.getByRole("button", { name: /Add a box beside Orders, on its right/ });
    await expect(right).toBeVisible();
    await expect(page.getByRole("button", { name: /Add a box (above|below) Orders/ })).toHaveCount(2);
    // Grown in first: hover() tries again on one still growing, and scrolls the canvas from under its own pointer.
    await right.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
    await right.hover();
    // Where it will go, and what it will hang from.
    await expect(canvas.locator(".as-hier__ghostbar, .as-hier__ghost")).toBeVisible();
    await expect(canvas.locator(".as-hier__cell--feeding")).toHaveText(/Public API/);
    await right.click();

    const name = canvas.getByRole("textbox", { name: "Name" });
    await name.fill("Shipping");
    await name.press("Enter");
    const shipping = cell("Shipping");
    await expect(shipping).toBeVisible();
    // Between the two, on their row, under Public API spanning all three.
    const [api, orders, ship, billing] = await Promise.all(["Public API", "Orders", "Shipping", "Billing"].map((n) => cell(n).boundingBox()));
    expect(ship!.y).toBeCloseTo(orders!.y, 0);
    expect(orders!.x).toBeLessThan(ship!.x);
    expect(ship!.x).toBeLessThan(billing!.x);
    expect(api!.x).toBeLessThanOrEqual(orders!.x + 1);
    expect(api!.x + api!.width).toBeGreaterThanOrEqual(billing!.x + billing!.width - 1);

    // In the document: fed by what feeds Orders, and clear of every box.
    const doc = await studio.liveDoc();
    const fresh = doc.nodes.find((n) => n.label === "Shipping")!;
    expect(doc.edges.filter((e) => e.target === fresh.id).map((e) => e.source)).toEqual(["api"]);
    for (const a of doc.nodes) {
      for (const b of doc.nodes) {
        if (a.id >= b.id) continue;
        const apart = a.x + Number(a.w) <= b.x || b.x + Number(b.w) <= a.x || a.y + Number(a.h) <= b.y || b.y + Number(b.h) <= a.y;
        expect(apart, `${a.label} overlaps ${b.label}`).toBe(true);
      }
    }
  });
});

test.describe("building the hierarchy by dragging", () => {
  const box = (id: string, label: string, x: number, y: number) => ({ id, label, kind: "service", x, y, w: 170, h: 76 });
  const line = (source: string, target: string) => ({ id: `${source}-${target}`, source, target, label: "", style: "solid", color: "slate" });
  /** An API over three services, the first with a database; left to right. */
  const DOC = {
    version: 1,
    meta: { title: "Drag to build" },
    nodes: [box("api", "Public API", 0, 120), box("orders", "Orders", 300, 0), box("ship", "Shipping", 300, 120), box("bill", "Billing", 300, 240), box("db", "Orders DB", 600, 0)],
    edges: [line("api", "orders"), line("api", "ship"), line("api", "bill"), line("orders", "db")],
  };
  const open = async (page: import("@playwright/test").Page, studio: import("./fixtures").Studio, file: string) => {
    await writeFile(file, JSON.stringify(DOC));
    await studio.goto();
    await studio.importFile(file);
    await expect(studio.nodeTitled("Orders")).toBeVisible();
    await studio.root.getByRole("button", { name: "Hierarchy" }).click();
    const canvas = page.getByTestId("hierarchy-canvas");
    await expect(canvas.locator(".as-hier__cell", { hasText: "Billing" })).toBeVisible();
    return canvas;
  };
  /** Press at the middle of `from`, move in steps to (x, y) inside `to`'s box, and let go. */
  const dragTo = async (page: import("@playwright/test").Page, from: { x: number; y: number }, to: { x: number; y: number }) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 12, from.y + 6, { steps: 3 });
    await page.mouse.move(to.x, to.y, { steps: 12 });
    await page.mouse.up();
  };
  const middle = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

  test("a box dropped on the middle of another hangs under it, its branch with it", async ({ page, studio }, testInfo) => {
    const canvas = await open(page, studio, testInfo.outputPath("move.json"));
    const orders = (await canvas.locator(".as-hier__cell", { hasText: /^Orders$/ }).boundingBox())!;
    const ship = (await canvas.locator(".as-hier__cell", { hasText: "Shipping" }).boundingBox())!;
    await dragTo(page, middle(orders), middle(ship));
    await expect.poll(async () => (await studio.liveDoc()).edges.map((e) => `${e.source}>${e.target}`).sort()).toEqual(
      ["api>bill", "api>ship", "orders>db", "ship>orders"],
    );
    // Drawn under Shipping now, and the database under it.
    const after = async (name: string | RegExp) => (await canvas.locator(".as-hier__cell", { hasText: name }).boundingBox())!;
    expect((await after(/^Orders$/)).y).toBeGreaterThan((await after("Shipping")).y);
    expect((await after("Orders DB")).y).toBeGreaterThan((await after(/^Orders$/)).y);
  });

  test("a box dragged along its row takes another place among its siblings", async ({ page, studio }, testInfo) => {
    const canvas = await open(page, studio, testInfo.outputPath("reorder.json"));
    const bill = (await canvas.locator(".as-hier__cell", { hasText: "Billing" }).boundingBox())!;
    const orders = (await canvas.locator(".as-hier__cell", { hasText: /^Orders$/ }).boundingBox())!;
    // Billing, from the end of the row to before Orders: just left of Orders' edge.
    await dragTo(page, middle(bill), { x: orders.x + 4, y: orders.y + orders.height / 2 });
    await expect.poll(async () => {
      const xs = await Promise.all(["Billing", "Orders", "Shipping"].map(async (n) => (await canvas.locator(".as-hier__cell", { hasText: new RegExp(`^${n}$`) }).boundingBox())!.x));
      return xs[0]! < xs[1]! && xs[1]! < xs[2]!;
    }).toBe(true);
    // The canvas reads them in that order too: down the column they share.
    const doc = await studio.liveDoc();
    const y = (id: string) => doc.nodes.find((n) => n.id === id)!.y;
    expect(y("bill")).toBeLessThan(y("orders"));
    expect(y("orders")).toBeLessThan(y("ship"));
  });

  test("a below handle dragged onto another box wires the two, rather than adding one", async ({ page, studio }, testInfo) => {
    const canvas = await open(page, studio, testInfo.outputPath("connect.json"));
    const ship = canvas.locator(".as-hier__cell", { hasText: "Shipping" });
    await ship.hover();
    const below = page.getByRole("button", { name: /Add a box below Shipping/ });
    await expect(below).toBeVisible();
    const db = (await canvas.locator(".as-hier__cell", { hasText: "Orders DB" }).boundingBox())!;
    const handle = (await below.boundingBox())!;
    const before = (await studio.liveDoc()).nodes.length;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + 20, handle.y + 30, { steps: 4 });
    // The line follows the pointer; the box it would reach is ringed.
    await page.mouse.move(db.x + db.width / 2, db.y + db.height / 2, { steps: 12 });
    await expect(canvas.locator(".as-hier__dragline")).toBeVisible();
    await expect(canvas.locator(".as-hier__cell--droptarget")).toHaveText(/Orders DB/);
    await page.mouse.up();
    await expect.poll(async () => (await studio.liveDoc()).edges.some((e) => e.source === "ship" && e.target === "db")).toBe(true);
    expect((await studio.liveDoc()).nodes.length).toBe(before);
  });
});

test.describe("typing, pasting and picking several in the hierarchy", () => {
  const box = (id: string, label: string, x: number, y: number) => ({ id, label, kind: "service", x, y, w: 170, h: 76 });
  const line = (source: string, target: string) => ({ id: `${source}-${target}`, source, target, label: "", style: "solid", color: "slate" });
  const DOC = {
    version: 1,
    meta: { title: "Type to build" },
    nodes: [box("api", "Public API", 0, 120), box("orders", "Orders", 300, 0), box("ship", "Shipping", 300, 120), box("bill", "Billing", 300, 240)],
    edges: [line("api", "orders"), line("api", "ship"), line("api", "bill")],
  };
  const open = async (page: import("@playwright/test").Page, studio: import("./fixtures").Studio, file: string) => {
    await writeFile(file, JSON.stringify(DOC));
    await studio.goto();
    await studio.importFile(file);
    await expect(studio.nodeTitled("Orders")).toBeVisible();
    await studio.root.getByRole("button", { name: "Hierarchy" }).click();
    const canvas = page.getByTestId("hierarchy-canvas");
    await expect(canvas.locator(".as-hier__cell", { hasText: "Billing" })).toBeVisible();
    return canvas;
  };
  const cell = (canvas: import("@playwright/test").Locator, name: string) => canvas.locator(".as-hier__cell", { hasText: new RegExp(`^${name}$`) });
  const idOf = async (studio: import("./fixtures").Studio, label: string) => (await studio.liveDoc()).nodes.find((n) => n.label === label)?.id;
  const feeds = async (studio: import("./fixtures").Studio, label: string) => {
    const doc = await studio.liveDoc();
    const id = doc.nodes.find((n) => n.label === label)?.id;
    return doc.edges.filter((e) => e.target === id).map((e) => doc.nodes.find((n) => n.id === e.source)?.label);
  };

  test("an outline typed box by box: Enter for the next, Tab a level in, Esc to stop", async ({ page, studio }, testInfo) => {
    const canvas = await open(page, studio, testInfo.outputPath("outline.json"));
    await cell(canvas, "Billing").click();
    await page.keyboard.press("Alt+ArrowRight");
    const name = page.getByRole("textbox", { name: "Name" });
    await expect(name).toBeFocused();
    await name.fill("Payments");
    await page.keyboard.press("Enter");
    // The next box waits, named before it is made.
    const next = page.getByRole("textbox", { name: /^Name of the next box/ });
    await expect(next).toBeFocused();
    await expect(next).toHaveAttribute("aria-label", "Name of the next box, beside Payments");
    await next.fill("Refunds");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(next).toHaveAttribute("aria-label", "Name of the next box, under Refunds");
    await next.fill("Chargebacks");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await expect(next).toHaveCount(0);
    await expect.poll(() => feeds(studio, "Chargebacks")).toEqual(["Refunds"]);
    expect(await feeds(studio, "Payments")).toEqual(["Public API"]);
    expect(await feeds(studio, "Refunds")).toEqual(["Public API"]);
    await expect(cell(canvas, "Chargebacks")).toBeVisible();
  });

  test("an indented list pasted under a picked box becomes its branch", async ({ page, studio }, testInfo) => {
    const canvas = await open(page, studio, testInfo.outputPath("paste.json"));
    await cell(canvas, "Shipping").click();
    // The paste event ⌘V fires, with the list on the clipboard.
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData("text/plain", "- Carriers\n  - UPS\n  - DHL\n- Tracking");
      window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
    });
    await expect.poll(() => feeds(studio, "UPS")).toEqual(["Carriers"]);
    expect(await feeds(studio, "DHL")).toEqual(["Carriers"]);
    expect(await feeds(studio, "Carriers")).toEqual(["Shipping"]);
    expect(await feeds(studio, "Tracking")).toEqual(["Shipping"]);
    await expect(cell(canvas, "DHL")).toBeVisible();
  });

  test("boxes picked with ⇧ drag together under another, and the toast takes it back", async ({ page, studio }, testInfo) => {
    const canvas = await open(page, studio, testInfo.outputPath("several.json"));
    await cell(canvas, "Orders").click();
    await cell(canvas, "Billing").click({ modifiers: ["Shift"] });
    await expect(canvas.locator(".as-hier__cell--selected")).toHaveCount(2);
    const from = (await cell(canvas, "Orders").boundingBox())!;
    const to = (await cell(canvas, "Shipping").boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2 + 6, { steps: 3 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
    await expect(canvas.locator(".as-hier__dragmore")).toHaveText(/and 1 more/);
    await page.mouse.up();
    await expect.poll(() => feeds(studio, "Orders")).toEqual(["Shipping"]);
    expect(await feeds(studio, "Billing")).toEqual(["Shipping"]);
    // On the canvas too: both now stand beside Shipping's other children, none overlapping.
    await studio.root.getByRole("button", { name: /^Undo: Moved 2 boxes under Shipping/ }).click();
    await expect.poll(() => feeds(studio, "Orders")).toEqual(["Public API"]);
    expect(await idOf(studio, "Billing")).toBe("bill");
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
