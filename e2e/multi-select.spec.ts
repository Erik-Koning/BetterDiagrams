import { writeFile } from "node:fs/promises";
import { expect, test, type Studio } from "./fixtures";

/** Two cards with room between them, and one line joining them. */
const PAIR = {
  version: 1,
  meta: { title: "Pair" },
  nodes: [
    { id: "a", label: "Alpha", kind: "service", x: 40, y: 40, w: 170, h: 76 },
    { id: "b", label: "Beta", kind: "service", x: 460, y: 40, w: 170, h: 76 },
    { id: "c", label: "Gamma", kind: "database", x: 880, y: 40, w: 170, h: 76 },
  ],
  edges: [
    { id: "ab", source: "a", target: "b", label: "calls" },
    { id: "bc", source: "b", target: "c", label: "reads" },
  ],
};

async function importPair(studio: Studio, path: string) {
  await writeFile(path, JSON.stringify(PAIR));
  await studio.importFile(path);
  await expect(studio.nodeTitled("Alpha")).toBeVisible();
  // The import fits the view with a short tween (50ms after the load, 300ms
  // long); measure nothing until the cards have stopped moving, or a band
  // drawn around them lands elsewhere. The pause carries us past the start
  // of the tween — before it, two samples agree for the wrong reason.
  await studio.page.waitForTimeout(400);
  let last = await studio.node("a").boundingBox();
  await expect
    .poll(async () => {
      const now = await studio.node("a").boundingBox();
      const still = !!now && !!last && now.x === last.x && now.width === last.width;
      last = now;
      return still;
    })
    .toBe(true);
}

test.describe("editing several things at once", () => {
  test("the inspector for a multi-selection carries the shared settings and writes them to all", async ({
    studio,
  }, testInfo) => {
    await studio.goto();
    await studio.focusEditor();
    await importPair(studio, testInfo.outputPath("pair.json"));
    await studio.page.keyboard.press("ControlOrMeta+a");
    // Nodes and connections together: the count is a tab strip, nodes first.
    const nodesTab = studio.inspector.getByRole("tab", { name: "3 nodes" });
    const edgesTab = studio.inspector.getByRole("tab", { name: "2 connections" });
    await expect(nodesTab).toHaveAttribute("aria-selected", "true");

    // Text styling reaches every node; the per-node fields are not offered.
    await expect(studio.inspector.getByLabel("Node label")).toHaveCount(0);
    // The pickers search: typing on the closed button opens it filtered.
    await studio.inspector.getByLabel("Text alignment", { exact: true }).press("c");
    await studio.page.keyboard.type("en");
    await studio.page.keyboard.press("Enter");
    await studio.inspector.getByLabel("Label size", { exact: true }).click();
    await studio.inspector.getByRole("option", { name: "16px" }).click();
    await expect
      .poll(async () => (await studio.liveDoc()).nodes.map((n) => [n.textAlign, n.fontSize]))
      .toEqual([["center", 16], ["center", 16], ["center", 16]]);

    // And the lines: where each end leaves from, the heads, the style.
    await edgesTab.click();
    await expect(edgesTab).toHaveAttribute("aria-selected", "true");
    await studio.inspector.getByLabel("Start anchor", { exact: true }).click();
    await studio.inspector.getByRole("option", { name: "start: right" }).click();
    await studio.inspector.getByLabel("End anchor", { exact: true }).click();
    await studio.inspector.getByRole("option", { name: "end: left" }).click();
    // Typed, as the node pickers are: "da" leaves dashed alone.
    await studio.inspector.getByLabel("Edge style", { exact: true }).press("d");
    await studio.page.keyboard.type("a");
    await studio.page.keyboard.press("Enter");
    await expect
      .poll(async () => (await studio.liveDoc()).edges.map((e) => [e.start, e.end, e.style]))
      .toEqual([
        [{ side: "right" }, { side: "left" }, "dashed"],
        [{ side: "right" }, { side: "left" }, "dashed"],
      ]);
  });

  test("resizing one node of a multi-selection resizes them all", async ({ studio }, testInfo) => {
    await studio.goto();
    // Fit (the focus gesture) re-tweens the view, so it goes BEFORE the
    // import's own settle — a band drawn while the cards move lands elsewhere.
    await studio.focusEditor();
    await importPair(studio, testInfo.outputPath("pair.json"));
    await studio.pickTool("Select");
    await studio.band(await studio.boxAround(["a", "b"]));
    await expect(studio.node("a")).toHaveClass(/selected/);
    await expect(studio.node("b")).toHaveClass(/selected/);
    // Resizing is a Cursor-tool gesture (the handles are hidden under
    // Select); the selection survives the switch.
    await studio.pickTool("Cursor");
    await expect(studio.node("b")).toHaveClass(/selected/);

    // Drag Alpha's bottom-right handle out; Beta follows it live.
    const handle = studio.node("a").locator(".react-flow__resize-control.bottom.right.handle");
    const box = (await handle.boundingBox())!;
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await studio.page.mouse.move(from.x, from.y);
    await studio.page.mouse.down();
    await studio.page.mouse.move(from.x + 80, from.y + 40, { steps: 10 });
    const mid = await Promise.all([studio.node("a").boundingBox(), studio.node("b").boundingBox()]);
    expect(mid[0]!.width).toBeGreaterThan(170);
    expect(mid[1]!.width).toBeCloseTo(mid[0]!.width, 0);
    await studio.page.mouse.up();

    await expect
      .poll(async () => {
        const doc = await studio.liveDoc();
        const a = doc.nodes.find((n) => n.id === "a")!;
        const b = doc.nodes.find((n) => n.id === "b")!;
        const c = doc.nodes.find((n) => n.id === "c")!;
        return { same: a.w === b.w && a.h === b.h, grown: (a.w as number) > 170 && (a.h as number) > 76, c: [c.w, c.h] };
      })
      .toEqual({ same: true, grown: true, c: [170, 76] });
  });

  test("a node outside the selection resizes alone, from the handles its hover brings up", async ({
    studio,
  }, testInfo) => {
    await studio.goto();
    await studio.focusEditor();
    await importPair(studio, testInfo.outputPath("pair.json"));
    await studio.pickTool("Select");
    await studio.band(await studio.boxAround(["a", "b"]));
    await studio.pickTool("Cursor");
    await expect(studio.selectedNodes).toHaveCount(2);

    // Gamma is not selected, so it has no handles — until the pointer rests
    // on it. Then its corner is there to take, with no click first.
    const gamma = studio.node("c");
    await expect(gamma.locator(".react-flow__resize-control")).toHaveCount(0);
    await gamma.hover();
    const handle = gamma.locator(".react-flow__resize-control.bottom.right.handle");
    await expect(handle).toBeVisible();
    // Hover-only: the corners are up, the selection outline's edge lines are not.
    await expect(gamma.locator(".react-flow__resize-control.line").first()).toBeHidden();

    const box = (await handle.boundingBox())!;
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await studio.page.mouse.move(from.x, from.y);
    await studio.page.mouse.down();
    // Pulled hard past the box's floor first: the handle stops, the pointer
    // does not, so the gesture is left running from well outside a node whose
    // handles are only up because it is hovered. They have to survive that —
    // unmounting the resizer here would strand the drag with no end, and the
    // size would never be committed.
    await studio.page.mouse.move(from.x - 300, from.y - 300, { steps: 10 });
    await expect(gamma.locator(".react-flow__resize-control.handle")).toHaveCount(4);
    await studio.page.mouse.move(from.x + 80, from.y + 40, { steps: 10 });
    await studio.page.mouse.up();

    // Gamma grew; the selection neither followed it nor changed.
    await expect
      .poll(async () => {
        const doc = await studio.liveDoc();
        const by = Object.fromEntries(doc.nodes.map((n) => [n.id, [n.w, n.h]]));
        return { grown: (by.c![0] as number) > 170 && (by.c![1] as number) > 76, a: by.a, b: by.b };
      })
      .toEqual({ grown: true, a: [170, 76], b: [170, 76] });
    await expect(studio.node("a")).toHaveClass(/selected/);
    await expect(studio.node("b")).toHaveClass(/selected/);
    await expect(gamma).not.toHaveClass(/selected/);

    // And once the pointer moves on, the handles go with it.
    await studio.page.mouse.move(5, 400);
    await expect(gamma.locator(".react-flow__resize-control")).toHaveCount(0);
  });
});

/**
 * A row of boxes along the top, and under it a stack of level lines between
 * two columns of anchors — for ⇧+click runs of each kind.
 */
const RUNS = {
  version: 1,
  meta: { title: "Runs" },
  nodes: [
    ...[1, 2, 3, 4, 5].map((i) => ({ id: `b${i}`, label: `Box ${i}`, kind: "service", x: 40 + (i - 1) * 260, y: 40, w: 170, h: 76 })),
    ...[1, 2, 3, 4].map((i) => ({ id: `p${i}`, label: `From ${i}`, kind: "service", x: 40, y: 220 + (i - 1) * 110, w: 170, h: 60 })),
    ...[1, 2, 3, 4].map((i) => ({ id: `q${i}`, label: `To ${i}`, kind: "service", x: 1080, y: 220 + (i - 1) * 110, w: 170, h: 60 })),
  ],
  edges: [1, 2, 3, 4].map((i) => ({ id: `e${i}`, source: `p${i}`, target: `q${i}` })),
};

/** A row of boxes, and under it a frame with a box inside — one of another kind to click. */
const FRAMED = {
  version: 1,
  meta: { title: "Framed" },
  nodes: [
    ...[1, 2, 3, 4].map((i) => ({ id: `b${i}`, label: `Box ${i}`, kind: "service", x: 40 + (i - 1) * 260, y: 40, w: 170, h: 76 })),
    { id: "frame", label: "Frame", kind: "group", x: 40, y: 200, w: 430, h: 200 },
    { id: "inside", label: "Inside", kind: "service", parentId: "frame", x: 24, y: 64, w: 170, h: 76 },
  ],
  edges: [{ id: "e1", source: "b1", target: "b2" }],
};

test.describe("⇧+click runs", () => {
  async function importRuns(studio: Studio, path: string, doc: object = RUNS) {
    await writeFile(path, JSON.stringify(doc));
    await studio.importFile(path);
    await expect(studio.nodeTitled("Box 1")).toBeVisible();
    await studio.page.waitForTimeout(400);
    let last = await studio.node("b1").boundingBox();
    await expect
      .poll(async () => {
        const now = await studio.node("b1").boundingBox();
        const still = !!now && !!last && now.x === last.x && now.width === last.width;
        last = now;
        return still;
      })
      .toBe(true);
  }

  const line = (studio: Studio, id: string) => studio.page.locator(`.react-flow__edge[data-id="${id}"]`);
  /** A point ON the drawn line, part way along it. */
  async function onLine(studio: Studio, id: string, along = 0.5) {
    const box = (await line(studio, id).locator(".as-edge__hit").boundingBox())!;
    return { x: box.x + box.width * along, y: box.y + box.height / 2 };
  }
  async function centre(studio: Studio, id: string) {
    const box = (await studio.node(id).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  async function clickWith(studio: Studio, at: { x: number; y: number }, modifier?: "Shift" | "ControlOrMeta") {
    if (modifier) await studio.page.keyboard.down(modifier);
    await studio.page.mouse.click(at.x, at.y);
    if (modifier) await studio.page.keyboard.up(modifier);
  }
  const selectedLines = (studio: Studio) =>
    studio.page.locator(".react-flow__edge.selected").evaluateAll((els) => els.map((el) => el.getAttribute("data-id")).sort());
  const selectedBoxes = (studio: Studio) =>
    studio.selectedNodes.evaluateAll((els) => els.map((el) => el.getAttribute("data-id")).sort());

  for (const tool of ["Cursor", "Select"] as const) {
    test(`a click on a line and ⇧+click on another takes every line between; ⌘+click starts a run of boxes (${tool})`, async ({
      studio,
    }, testInfo) => {
      await studio.goto();
      await studio.focusEditor();
      await importRuns(studio, testInfo.outputPath("runs.json"));
      if (tool !== "Cursor") await studio.pickTool(tool);

      // Bottom line first, so the inspector the selection brings up never
      // sits over the next target.
      await clickWith(studio, await onLine(studio, "e4", 0.4));
      await expect.poll(() => selectedLines(studio)).toEqual(["e4"]);

      await clickWith(studio, await onLine(studio, "e1", 0.6), "Shift");
      await expect.poll(() => selectedLines(studio)).toEqual(["e1", "e2", "e3", "e4"]);
      // Lines only: the run crossed no box, and would not have taken one.
      await expect.poll(() => selectedBoxes(studio)).toEqual([]);

      // ⌘+click a box: a new run, of boxes; the lines stay.
      await clickWith(studio, await centre(studio, "b1"), "ControlOrMeta");
      await expect.poll(() => selectedBoxes(studio)).toEqual(["b1"]);
      await clickWith(studio, await centre(studio, "b4"), "Shift");
      await expect.poll(() => selectedBoxes(studio)).toEqual(["b1", "b2", "b3", "b4"]);
      await expect.poll(() => selectedLines(studio)).toEqual(["e1", "e2", "e3", "e4"]);

      // ⇧ never takes out; ⌘ does.
      await clickWith(studio, await centre(studio, "b4"), "Shift");
      await expect.poll(() => selectedBoxes(studio)).toEqual(["b1", "b2", "b3", "b4"]);
      await clickWith(studio, await centre(studio, "b4"), "ControlOrMeta");
      await expect.poll(() => selectedBoxes(studio)).toEqual(["b1", "b2", "b3"]);
    });
  }

  /** A ⇧+click whose pointer moves a little between press and release, as a hand on a trackpad does. */
  async function shiftDriftClick(studio: Studio, at: { x: number; y: number }, drift = 2) {
    const { mouse, keyboard } = studio.page;
    await keyboard.down("Shift");
    await mouse.move(at.x, at.y);
    await mouse.down();
    await mouse.move(at.x + drift, at.y + 1);
    await mouse.up();
    await keyboard.up("Shift");
  }

  for (const tool of ["Cursor", "Select"] as const) {
    test(`a ⇧+click still runs when the pointer drifts a pixel or two (${tool})`, async ({ studio }, testInfo) => {
      await studio.goto();
      await studio.focusEditor();
      await importRuns(studio, testInfo.outputPath("runs.json"));
      if (tool !== "Cursor") await studio.pickTool(tool);

      // Under the Cursor tool ⇧ is React Flow's band key, and its band starts
      // on the first pixel moved: this used to replace the selection.
      await clickWith(studio, await onLine(studio, "e4", 0.4));
      await shiftDriftClick(studio, await onLine(studio, "e1", 0.6));
      await expect.poll(() => selectedLines(studio)).toEqual(["e1", "e2", "e3", "e4"]);
      await expect.poll(() => selectedBoxes(studio)).toEqual([]);

      await clickWith(studio, await centre(studio, "b1"), "ControlOrMeta");
      await shiftDriftClick(studio, await centre(studio, "b4"));
      await expect.poll(() => selectedBoxes(studio)).toEqual(["b1", "b2", "b3", "b4"]);
      await expect.poll(() => selectedLines(studio)).toEqual(["e1", "e2", "e3", "e4"]);
      // It was a click: no band box is left drawn round the catch.
      await expect(studio.page.locator(".react-flow__nodesselection-rect")).toHaveCount(0);
    });
  }

  test("a ⇧ band that starts on a box keeps the selection under the Cursor tool", async ({ studio }, testInfo) => {
    await studio.goto();
    await studio.focusEditor();
    await importRuns(studio, testInfo.outputPath("runs.json"));

    await clickWith(studio, await onLine(studio, "e4", 0.4));
    await expect.poll(() => selectedLines(studio)).toEqual(["e4"]);
    const from = await centre(studio, "b1");
    const to = await centre(studio, "b2");
    await studio.band({ x1: from.x, y1: from.y, x2: to.x, y2: to.y }, "Shift");
    // Kept, as a ⇧ band from bare canvas keeps it — this one used to drop it.
    await expect.poll(() => selectedLines(studio)).toEqual(["e4"]);
  });

  /** What a click at this point lands on: the bare canvas, or the element it is in. */
  const under = (studio: Studio, at: { x: number; y: number }) =>
    studio.page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      if (el?.classList.contains("react-flow__pane")) return "canvas";
      return el?.closest(".react-flow__node, .react-flow__edge")?.getAttribute("data-id") ?? "something else";
    }, at);

  for (const tool of ["Cursor", "Select", "Pan"] as const) {
    test(`a ⇧ or ⌘ click on bare canvas changes nothing, and a ⇧+click on a frame takes the frame in (${tool})`, async ({
      studio,
    }, testInfo) => {
      await studio.goto();
      await studio.focusEditor();
      await importRuns(studio, testInfo.outputPath("framed.json"), FRAMED);
      if (tool !== "Cursor") await studio.pickTool(tool);

      await clickWith(studio, await centre(studio, "b1"), "ControlOrMeta");
      await clickWith(studio, await centre(studio, "b2"), "ControlOrMeta");
      await expect.poll(() => selectedBoxes(studio)).toEqual(["b1", "b2"]);
      await expect(studio.inspector).toContainText("2 nodes");

      // Level with the frame: one point on its floor, clear of the box in
      // it, and one out past its edge. Read with the inspector already up.
      const frame = (await studio.node("frame").boundingBox())!;
      const onFrame = { x: frame.x + frame.width - 40, y: frame.y + frame.height / 2 };
      const bare = { x: (await centre(studio, "b4")).x, y: onFrame.y };
      expect(await under(studio, onFrame)).toBe("frame");
      expect(await under(studio, bare)).toBe("canvas");

      // Nothing is let go and nothing taken in: on the canvas, and in the
      // editor's own record of the selection, which the inspector reads.
      // This used to empty one or the other, depending on the tool. ⇧ twice,
      // as a double-click is.
      for (const modifier of ["Shift", "Shift", "ControlOrMeta"] as const) {
        await clickWith(studio, bare, modifier);
        await expect.poll(() => selectedBoxes(studio)).toEqual(["b1", "b2"]);
        await expect.poll(() => selectedLines(studio)).toEqual([]);
        await expect(studio.inspector).toContainText("2 nodes");
      }

      // …and the run from "b2" is still going.
      await clickWith(studio, await centre(studio, "b4"), "Shift");
      await expect.poll(() => selectedBoxes(studio)).toEqual(["b1", "b2", "b3", "b4"]);

      // A frame after boxes is another kind. It goes in, on its own; a second
      // ⇧+click leaves it in; ⌘+click takes it out.
      await clickWith(studio, onFrame, "Shift");
      await expect.poll(() => selectedBoxes(studio)).toEqual(["b1", "b2", "b3", "b4", "frame"]);
      await clickWith(studio, onFrame, "Shift");
      await expect.poll(() => selectedBoxes(studio)).toEqual(["b1", "b2", "b3", "b4", "frame"]);
      await clickWith(studio, onFrame, "ControlOrMeta");
      await expect.poll(() => selectedBoxes(studio)).toEqual(["b1", "b2", "b3", "b4"]);
      await expect(studio.inspector).toContainText("4 nodes");
    });
  }

  test("a drifting ⇧+click on bare canvas puts the selection back, lines and all", async ({ studio }, testInfo) => {
    await studio.goto();
    await studio.focusEditor();
    await importRuns(studio, testInfo.outputPath("runs.json"));

    // Two boxes a line joins: a band's end adds the lines between selected
    // boxes, which a click must not.
    await clickWith(studio, await centre(studio, "p1"));
    await clickWith(studio, await centre(studio, "q1"), "ControlOrMeta");
    await expect.poll(() => selectedBoxes(studio)).toEqual(["p1", "q1"]);
    const below = await centre(studio, "b3");
    await shiftDriftClick(studio, { x: below.x, y: below.y + 80 });
    await expect.poll(() => selectedBoxes(studio)).toEqual(["p1", "q1"]);
    await expect.poll(() => selectedLines(studio)).toEqual([]);
  });

  for (const tool of ["Cursor", "Select"] as const) {
    test(`a click on a line's words is a click on the line (${tool})`, async ({ studio }, testInfo) => {
      await studio.goto();
      await studio.focusEditor();
      const labelled = { ...RUNS, edges: RUNS.edges.map((edge, i) => ({ ...edge, label: `calls ${i + 1}` })) };
      await importRuns(studio, testInfo.outputPath("labelled.json"), labelled);
      if (tool !== "Cursor") await studio.pickTool(tool);

      // The words are drawn in a layer of their own, above the boxes and
      // outside the line's element.
      const words = async (id: string) => {
        const box = (await studio.page.locator(`.as-edge__labellayer[data-edge-id="${id}"] .as-edge__label`).boundingBox())!;
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      };
      for (const id of ["e1", "e2", "e3", "e4"]) expect(await under(studio, await words(id))).toBe("something else");

      await clickWith(studio, await words("e4"));
      await expect.poll(() => selectedLines(studio)).toEqual(["e4"]);
      await clickWith(studio, await words("e1"), "Shift");
      await expect.poll(() => selectedLines(studio)).toEqual(["e1", "e2", "e3", "e4"]);
      // ⇧ on the words of a line already in leaves it in — clicked, or
      // drifted into React Flow's band.
      await clickWith(studio, await words("e2"), "Shift");
      await expect.poll(() => selectedLines(studio)).toEqual(["e1", "e2", "e3", "e4"]);
      await shiftDriftClick(studio, await words("e3"));
      await expect.poll(() => selectedLines(studio)).toEqual(["e1", "e2", "e3", "e4"]);
      await expect.poll(() => selectedBoxes(studio)).toEqual([]);
    });
  }
});

