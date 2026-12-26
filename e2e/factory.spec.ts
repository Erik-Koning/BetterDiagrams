/**
 * The software-factory examples in the real app: the examples menu lists them
 * under their use's own caption, a C1 step opens onto its C2 work and metrics,
 * a gate speaks from the blocked check, stacked links open a chooser, and the
 * run history steps the canvas back.
 */
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "./fixtures";
import { E2E_TEMPLATES_DIR } from "./templates-dir";

const REPO_EXAMPLES = join(process.cwd(), "templates", "examples");
const example = (path: string) => join(REPO_EXAMPLES, path);

test.describe("software-factory examples", () => {
  test.describe("from the templates folder", () => {
    // The disk store is off under e2e unless a spec asks for it.
    test.use({ diskTemplates: true });
    test("the examples menu groups them by use, and opens one from its subfolder", async ({
      studio,
      page,
    }) => {
      // The e2e server's examples folder is a temporary one: give it two uses.
      const uses = ["e2e-software-factory", "e2e-delivery"];
      for (const [use, file] of [
        [uses[0], "software-factory/agent-pipeline.json"],
        [uses[1], "delivery/incident-response.json"],
      ] as const) {
        mkdirSync(join(E2E_TEMPLATES_DIR, "examples", use), {
          recursive: true,
        });
        copyFileSync(
          example(file),
          join(E2E_TEMPLATES_DIR, "examples", use, file.split("/")[1]!),
        );
      }
      try {
        await studio.goto();
        await page.getByRole("button", { name: "Settings", exact: true }).click();
        const menu = page.getByRole("dialog", { name: "Settings", exact: true });
        await expect(
          menu.locator(".app__dropdown-subcaption", {
            hasText: /^e2e software factory$/i,
          }),
        ).toBeVisible();
        await expect(
          menu.locator(".app__dropdown-subcaption", {
            hasText: /^e2e delivery$/i,
          }),
        ).toBeVisible();
        await studio.openTemplate("agent-pipeline");
        await expect(studio.node("build")).toBeVisible();
      } finally {
        for (const use of uses)
          rmSync(join(E2E_TEMPLATES_DIR, "examples", use), {
            recursive: true,
            force: true,
          });
      }
    });
  });

  test("a C1 step opens onto its C2 work and metrics", async ({
    studio,
    page,
  }) => {
    await studio.goto();
    await studio.importFile(example("software-factory/agent-pipeline.json"));
    const build = studio.node("build");
    await expect(build).toBeVisible();
    // The C1 level is quiet: the metrics live inside, not on the card.
    await expect(
      page.locator('.react-flow__node[data-id="build-cost"]'),
    ).toHaveCount(0);
    await build
      .getByRole("button", { name: /Open Build the checkout — \d+ inside/ })
      .click();
    await expect(studio.node("schema")).toBeVisible();
    const cost = studio.node("build-cost");
    await expect(cost).toBeVisible();
    await expect(cost).toContainText("12.4");
    // A step retried twice says so on its card.
    await expect(studio.node("schema")).toContainText("Attempt 3");
  });

  test("a gate speaks from the blocked check, and links stack into a chooser", async ({
    studio,
    page,
  }) => {
    await studio.goto();
    await studio.importFile(example("software-factory/agent-pipeline.json"));
    const review = studio.node("review");
    const bubble = review.locator(".as-node__gatebubble");
    await expect(bubble).toContainText("Needs: Prod credentials issued");
    // The bubble sits above the card, not inside it.
    const [b, c] = await Promise.all([
      bubble.boundingBox(),
      review.locator(".as-node").boundingBox(),
    ]);
    expect(b!.y).toBeLessThan(c!.y);

    const stack = studio
      .node("build")
      .getByRole("button", { name: "3 links — choose one to open" });
    await expect(stack.locator(".as-node__linkstack")).toHaveCount(3);
    await stack.click();
    const dialog = page.getByRole("dialog", {
      name: /Links — Build the checkout/,
    });
    await expect(dialog.getByRole("link")).toHaveCount(3);
    await expect(dialog.getByRole("link").first()).toContainText("PR #412");
  });

  test("a gate's bubble grows into a panel above its card, with a verb for each gate and Undo", async ({ studio, page }) => {
    await studio.goto();
    await studio.importFile(example("delivery/incident-response.json"));
    const verify = studio.node("verify");
    await verify.locator(".as-node__gatebubble").click();
    const panel = verify.getByRole("group", { name: "What it waits on" });
    // A gate that opens by itself: what it watches, now — and no Confirm.
    await expect(panel).toContainText("Opens by itself · Error rate (%) now 3.4");
    await expect(panel.getByRole("button", { name: "Override" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Confirm", exact: true })).toHaveCount(0);
    // It rises from the corner: wholly above the card, never over it.
    const [p, c] = await Promise.all([panel.boundingBox(), verify.locator(".as-node").boundingBox()]);
    expect(p!.y + p!.height).toBeLessThanOrEqual(c!.y);
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);

    // A person's sign-off: Approve, then Undo opens it again.
    const status = studio.node("status");
    await status.locator(".as-node__gatebubble").click();
    const signoff = status.getByRole("group", { name: "What it waits on" });
    await signoff.getByRole("button", { name: "Approve", exact: true }).click();
    // Approved: gone from what it waits on, so its bubble has nothing left to say.
    await expect(signoff.getByRole("status")).toContainText("✓ Approved");
    await expect(signoff.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
    await signoff.getByRole("button", { name: "Undo" }).click();
    await expect(signoff.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    // Undone in the document too, and the history keeps no trace of it.
    const live = await studio.liveDoc();
    expect(live.nodes.find((n) => n.id === "status")?.gates?.[0]?.met).toBeUndefined();
    expect((live as { events?: unknown[] }).events).toHaveLength(6);
    await page.keyboard.press("Escape");

    // The blocked check opens it too, naming the task first.
    await studio.node("postmortem").locator(".as-task__check").click();
    const tasks = studio.node("postmortem").getByRole("group", { name: "What it waits on" });
    await expect(tasks).toContainText("A task first");
    await expect(tasks.getByRole("button", { name: "Verify error rate" })).toBeVisible();
  });

  test("the run history steps the canvas back to how it stood", async ({
    studio,
    page,
  }) => {
    await studio.goto();
    await studio.importFile(example("delivery/incident-response.json"));
    await page.getByRole("button", { name: "History", exact: true }).click();
    const bar = page.getByRole("region", { name: "Run history" });
    await expect(bar).toContainText("6 of 6");
    // Back to the first moment: the rollback hadn't started.
    for (let i = 0; i < 5; i++)
      await bar.getByRole("button", { name: "Earlier moment" }).click();
    await expect(bar).toContainText("1 of 6");
    await expect(bar).toContainText("Page on-call");
    await expect(studio.node("rollback")).not.toContainText("Try 2");
    await bar.getByRole("button", { name: "Back to now" }).click();
    await expect(bar).toHaveCount(0);
    await expect(studio.node("rollback")).toContainText("Try 2");
  });
});
