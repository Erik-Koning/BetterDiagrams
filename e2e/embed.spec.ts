/**
 * The editor embedded in a host product (`example/embed.html`): the host's
 * own light or dark, the controls it shows, its own buttons through the
 * `ref`, and what the canvas says about the diagram — the C4 level, the key
 * to the notation, and the icons that stand on their own.
 */
import { expect, test } from "@playwright/test";

const root = ".as-root";

test.describe("embedded in a host product", () => {
  test("follows the host's mode, not the system's", async ({ browser }) => {
    // A reader whose system is dark, on a host page that is light.
    const context = await browser.newContext({ colorScheme: "dark" });
    const page = await context.newPage();
    await page.goto("/embed.html?mode=light");
    await expect(page.locator(root)).toHaveAttribute("data-color-scheme", "light");
    // The canvas as well: React Flow's own would follow the system, and paint its ground.
    const canvas = page.locator(".react-flow");
    await expect(canvas).toHaveCSS("color-scheme", "light");
    await expect(canvas).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");

    await page.getByLabel("Host mode").selectOption("dark");
    await expect(page.locator(root)).toHaveAttribute("data-color-scheme", "dark");
    // The host's own colours for that scheme, not the editor's preset.
    await expect(page.locator(root)).toHaveCSS("--as-accent", "#78a9ff");

    // Told to, it follows the system — and changes with it.
    await page.getByLabel("Host mode").selectOption("system");
    await expect(page.locator(root)).toHaveAttribute("data-color-scheme", "dark");
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator(root)).toHaveAttribute("data-color-scheme", "light");
    await context.close();
  });

  test("keeps its canvas under a host page's resets", async ({ page }) => {
    await page.goto("/embed.html?chrome=all");
    const zoomIn = page.locator(".react-flow__controls-zoomin");
    await expect(zoomIn).toBeVisible();
    // Within the canvas: the reset takes the page's own margin as well.
    const measure = async () => {
      const canvas = (await page.locator(".react-flow").boundingBox())!;
      const within = (box: { x: number; y: number; width: number; height: number } | null) => ({
        left: box!.x - canvas.x,
        bottom: canvas.y + canvas.height - box!.y - box!.height,
        width: box!.width,
        height: box!.height,
      });
      return {
        controls: within(await page.locator(".react-flow__controls").boundingBox()),
        button: within(await zoomIn.boundingBox()),
        icon: within(await zoomIn.locator("svg").boundingBox()),
      };
    };
    const before = await measure();
    expect(before.controls.left).toBe(15);
    expect(before.icon.width).toBe(12);

    // React Flow's sheet is in a cascade layer, so these would beat it.
    await page.addStyleTag({
      content: `* { margin: 0; padding: 0; border-width: 0 }
        button { padding: 0.6em 1.2em }
        svg { overflow: hidden; max-width: 100% }`,
    });
    expect(await measure()).toEqual(before);
    await expect(page.locator(".react-flow__edges svg").first()).toHaveCSS("overflow", "visible");
  });

  test("shows the controls the host chose, down to none", async ({ page }) => {
    await page.goto("/embed.html?chrome=some");
    const toolbar = page.locator(".as-toolbar");
    await expect(toolbar.getByRole("button", { name: /^Insert/ })).toBeVisible();
    await expect(toolbar.getByRole("button", { name: /^Export/ })).toBeHidden();
    await expect(toolbar.getByRole("button", { name: /^Import/ })).toBeHidden();
    await expect(toolbar.getByRole("button", { name: /^Save/ })).toBeHidden();

    await page.getByLabel("Editor controls").selectOption("all");
    await expect(toolbar.getByRole("button", { name: /^Export/ })).toBeVisible();
    await expect(toolbar.getByRole("button", { name: /^Save/ })).toBeVisible();

    await page.getByLabel("Editor controls").selectOption("none");
    await expect(toolbar).toBeHidden();
    await expect(page.locator(".react-flow__controls")).toBeHidden();
    // The diagram is still there, and still the host's to drive.
    await expect(page.locator('.react-flow__node[data-id="booking"]')).toBeVisible();
  });

  test("runs the editor's export and save from the host's own buttons", async ({ page }) => {
    await page.goto("/embed.html?chrome=none");
    await expect(page.locator('.react-flow__node[data-id="booking"]')).toBeVisible();
    await page.getByRole("button", { name: "Export PNG" }).click();
    await expect(page.getByRole("status")).toHaveText(/clinic-booking\.png · \d+ kB, ready to upload/);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("Saved by the host");
  });

  test("names the level a drill has reached from the level the document states", async ({ page }) => {
    await page.goto("/embed.html?chrome=all");
    await page.locator('.react-flow__node[data-id="booking"]').dblclick();
    const bar = page.getByRole("navigation", { name: "Diagram level" });
    // The top canvas is the context (meta.level), so inside the system are its containers.
    await expect(bar.locator(".as-focusbar__level")).toHaveText("C2 · Containers");
    await expect(bar.getByText("Booking system")).toBeVisible();
  });

  test("explains the canvas in the legend: its elements, and what its lines mean", async ({ page }) => {
    await page.goto("/embed.html?chrome=all");
    const elements = page.getByRole("list", { name: "Elements" });
    await expect(elements.getByRole("listitem")).toHaveText(["External2", "Actor2", "Icon", "System"]);
    const lines = page.getByRole("list", { name: "Lines" });
    await expect(lines.getByRole("listitem").filter({ hasText: "Patient data" })).toBeVisible();
    await expect(lines.getByRole("listitem").filter({ hasText: "Notifications" })).toBeVisible();

    // Drilled in, the key is that level's.
    await page.locator('.react-flow__node[data-id="booking"]').dblclick();
    await expect(page.getByRole("list", { name: "Elements" }).getByRole("listitem")).toHaveText(["Service", "Database", "Queue", "Client"]);
  });

  test("the legend does not sit on the picture", async ({ page }) => {
    await page.goto("/embed.html?chrome=all");
    const legend = await page.locator(".as-legend").boundingBox();
    expect(legend).not.toBeNull();
    for (const id of ["records", "sms", "booking", "patient"]) {
      const box = await page.locator(`.react-flow__node[data-id="${id}"]`).boundingBox();
      expect(box, id).not.toBeNull();
      const apart = box!.x + box!.width <= legend!.x || box!.y >= legend!.y + legend!.height || box!.y + box!.height <= legend!.y;
      expect(apart, `${id} is clear of the legend`).toBe(true);
    }
  });

  test("draws an actor and an icon as the icon alone, at the size and with the name the document gives", async ({ page }) => {
    await page.goto("/embed.html?chrome=all");
    const patient = page.locator('.react-flow__node[data-id="patient"]');
    await expect(patient.locator(".as-node--icon")).toBeVisible();
    await expect(patient.locator(".as-node__body")).toHaveCount(0);
    await expect(patient.locator(".as-node__caption")).toHaveText("Patient");

    const clinic = page.locator('.react-flow__node[data-id="clinic"]');
    await expect(clinic.locator(".as-node__caption--right")).toHaveText("Riverside clinic");

    // The icon is the size of its box, whatever the zoom: 64 beside 48.
    const size = async (id: string) => {
      const icon = await page.locator(`.react-flow__node[data-id="${id}"] .as-node__glyphicon svg`).boundingBox();
      return icon!.width;
    };
    expect((await size("patient")) / (await size("clinic"))).toBeCloseTo(64 / 48, 1);

    // The inspector scales it and moves its name.
    await clinic.click();
    await page.getByRole("group", { name: "Icon size" }).getByRole("button", { name: /Extra large icon/ }).click();
    expect((await size("clinic")) / (await size("patient"))).toBeCloseTo(96 / 64, 1);
  });

  test("shows the host's own SVG icon as a picture", async ({ page }) => {
    await page.goto("/embed.html?chrome=all");
    const picture = page.locator('.react-flow__node[data-id="records"] img');
    await expect(picture).toBeVisible();
    expect(await picture.getAttribute("src")).toMatch(/^data:image\/svg\+xml/);
    // It loaded: a broken picture has no natural size.
    expect(await picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  });
});
