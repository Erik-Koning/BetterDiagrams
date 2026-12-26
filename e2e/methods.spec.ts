/**
 * Diagramming methods in the real app: an IDEF0 model opened, added to and
 * drawn on by its own rules, and a method's kinds found in the picker.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const example = (name: string) => join(__dirname, "..", "templates", "examples", "methods", `${name}.json`);
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);
const box = async (page: Page, id: string) => (await node(page, id).boundingBox())!;
type Doc = { nodes: Array<{ id: string; label: string; kind: string; outside?: string; x: number }>; edges: Array<{ id: string; source: string; target: string; relation?: string; start?: { side: string }; end?: { side: string } }> };

test.describe("an IDEF0 model", () => {
  test.beforeEach(async ({ page, studio }) => {
    await studio.goto();
    await studio.importFile(example("idef0-order-fulfilment"));
    await expect(node(page, "fulfil")).toBeVisible();
  });

  test("is numbered, and opens with controls above and mechanisms below", async ({ page }, testInfo) => {
    await expect(node(page, "fulfil")).toContainText("A0");
    await page.screenshot({ path: testInfo.outputPath("context.png") });
    await node(page, "fulfil").dblclick();
    await expect(node(page, "boundary:fulfil")).toBeVisible();
    await expect(node(page, "check")).toContainText("A1");
    await expect(page.getByText("A0 · Decomposition")).toBeVisible();
    await expect(async () => {
      const [frame, terms, staff] = await Promise.all([box(page, "boundary:fulfil"), box(page, "ghost:terms"), box(page, "ghost:staff")]);
      expect(terms.y + terms.height).toBeLessThan(frame.y);
      expect(staff.y).toBeGreaterThan(frame.y + frame.height);
    }).toPass();
    // Each name on the side its own line doesn't use.
    await expect(node(page, "ghost:terms").locator(".as-node__caption--top")).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath("inside.png") });
  });

  test("takes a new control above the frame, joined as one", async ({ page, studio }) => {
    await node(page, "fulfil").dblclick();
    await expect(node(page, "boundary:fulfil")).toBeVisible();
    await page.waitForTimeout(500);
    await page.locator(".as-level-add--top .as-level-add__btn").hover();
    await page.locator(".as-level-add--top").getByRole("button", { name: "New control" }).first().click();
    await expect(page.getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
    await page.keyboard.type("Budget");
    await page.keyboard.press("Enter");
    await expect(async () => {
      const doc = (await studio.liveDoc()) as unknown as Doc;
      const budget = doc.nodes.find((n) => n.label === "Budget");
      expect(budget).toMatchObject({ outside: "top", kind: "idef0-boundary" });
      expect(doc.edges.find((e) => e.source === budget!.id)).toMatchObject({ target: "fulfil", relation: "idef0-control" });
    }).toPass();
  });
});

test("an event is named in place", async ({ page, studio }, testInfo) => {
  await studio.goto();
  const file = testInfo.outputPath("event.json");
  await writeFile(file, JSON.stringify({ version: 1, meta: { title: "Event" }, nodes: [{ id: "go", kind: "start", label: "Begin", x: 0, y: 0 }, { id: "s", kind: "service", label: "Shop", x: 300, y: 0 }], edges: [] }));
  await studio.importFile(file);
  await node(page, "go").click();
  await page.keyboard.press("F2");
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
  await page.keyboard.type("Order placed");
  await page.keyboard.press("Enter");
  await expect.poll(async () => ((await studio.liveDoc()) as unknown as Doc).nodes.find((n) => n.id === "go")!.label).toBe("Order placed");
});

test("a line drawn to the top of a function is a control", async ({ page, studio }, testInfo) => {
  await studio.goto();
  const file = testInfo.outputPath("two.json");
  await writeFile(file, JSON.stringify({ version: 1, meta: { title: "Two" }, nodes: [{ id: "a", kind: "idef0-function", label: "Plan", x: 0, y: 0 }, { id: "b", kind: "idef0-function", label: "Build", x: 400, y: 260 }], edges: [] }));
  await studio.importFile(file);
  await expect(node(page, "b")).toBeVisible();
  await page.waitForTimeout(500);
  await node(page, "a").hover();
  const from = (await node(page, "a").locator(".react-flow__handle-right").first().boundingBox())!;
  const to = (await node(page, "b").locator(".react-flow__handle-top").first().boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(async () => {
    const doc = (await studio.liveDoc()) as unknown as Doc;
    expect(doc.edges).toHaveLength(1);
    expect(doc.edges[0]).toMatchObject({ source: "a", target: "b", relation: "idef0-control", end: { side: "top" } });
  }).toPass();
});

test("a function added from another's side arrow is a function, joined as what that side means", async ({ page, studio }, testInfo) => {
  await studio.goto();
  const file = testInfo.outputPath("one.json");
  await writeFile(file, JSON.stringify({ version: 1, meta: { title: "One" }, nodes: [{ id: "a", kind: "idef0-function", label: "Plan", x: 0, y: 0 }], edges: [] }));
  await studio.importFile(file);
  await node(page, "a").click();
  await page.getByRole("button", { name: /^Add a connected .* to the right$/ }).click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Build");
  await page.keyboard.press("Enter");
  await expect(async () => {
    const doc = (await studio.liveDoc()) as unknown as Doc;
    const added = doc.nodes.find((n) => n.label === "Build")!;
    expect(added.kind).toBe("idef0-function");
    expect(doc.edges[0]).toMatchObject({ source: "a", target: added.id, relation: "idef0-input", start: { side: "right" }, end: { side: "left" } });
  }).toPass();
});

test("an arrow whose end is moved, dropped on another function or turned round says what its side means", async ({ page, studio }, testInfo) => {
  await studio.goto();
  const file = testInfo.outputPath("three.json");
  const f = (id: string, x: number, y: number) => ({ id, kind: "idef0-function", label: id, x, y });
  await writeFile(file, JSON.stringify({ version: 1, meta: { title: "Three" }, nodes: [f("a", 0, 0), f("b", 420, 260), f("c", 420, 0)], edges: [{ id: "e", source: "a", target: "b", relation: "idef0-control" }] }));
  await studio.importFile(file);
  await expect(node(page, "b")).toBeVisible();
  await page.waitForTimeout(500);
  const line = async (want: object) => expect(async () => expect(((await studio.liveDoc()) as unknown as Doc).edges.find((e) => e.id === "e")).toMatchObject(want)).toPass();
  const at = await page.locator('.react-flow__edge[data-id="e"] .as-edge__hit').evaluate((el: SVGPathElement) => {
    const p = el.getPointAtLength(el.getTotalLength() * 0.3).matrixTransform(el.getScreenCTM()!);
    return { x: p.x, y: p.y };
  });
  await page.mouse.click(at.x, at.y);
  await page.getByRole("button", { name: "Reverse this connection" }).click();
  await line({ source: "b", target: "a", relation: "idef0-control", start: { side: "right" }, end: { side: "top" } });
  await page.getByRole("button", { name: "Reverse this connection" }).click();
  await line({ source: "a", target: "b", relation: "idef0-control", end: { side: "top" } });
  const dragEnd = async (x: number, y: number) => {
    const grip = (await page.locator('.react-flow__edge[data-id="e"] .as-edge__endpoint').last().boundingBox())!;
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 10 });
    await page.mouse.up();
  };
  const [b, c] = [await box(page, "b"), await box(page, "c")];
  await dragEnd(b.x - 6, b.y + b.height / 2);
  await line({ target: "b", relation: "idef0-input", end: { side: "left" } });
  await dragEnd(c.x + c.width / 2, c.y + c.height / 2);
  await line({ target: "c", relation: "idef0-input", end: { side: "left" } });
});

test("a method's kinds are in the picker, under its name, and above the rest once it is used", async ({ page, studio }, testInfo) => {
  await studio.goto();
  await studio.importFile(example("ai-agents"));
  await expect(node(page, "lead")).toBeVisible();
  await node(page, "lead").click();
  await page.getByRole("button", { name: "Node kind" }).click();
  const list = page.getByRole("listbox", { name: "Node kind" });
  await expect(list.getByText("Diagram methods")).toBeVisible();
  await expect(list.getByRole("option", { name: "Guardrail, AI agents" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("picker.png") });
  await list.getByRole("option", { name: /^Agent,/ }).click();
  await expect(async () => {
    const doc = (await studio.liveDoc()) as unknown as Doc;
    expect(doc.nodes.find((n) => n.id === "lead")!.kind).toBe("ai-agent");
  }).toPass();
});
