/**
 * @vitest-environment jsdom
 *
 * The interactive HTML export's hierarchy, driven the way a reader drives the
 * file (the page runs its own scripts in an iframe, as in
 * html-viewer-page.test.ts): each level drawn a second way, one button in the
 * bar switching every level, a click on a cell going where the diagram's
 * click on that element goes, and the page's search marking it there too.
 */
import { afterEach, describe, expect, it } from "vitest";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";
import { BUILTIN_EXPORTERS } from "./exporters";
import { createRegistry } from "./create-registry";
import type { ExportContext } from "./registry-types";
import migrationJson from "../../../../templates/examples/architecture/platform-migration.json";

const registry = createRegistry();
const migration = validateTemplate(migrationJson);

const node = (id: string, kind = "service", extra: Record<string, unknown> = {}) => ({ id, label: id.toUpperCase(), kind, x: 0, y: 0, ...extra });
/** A → B at the top, with a stray box; inside G, which nothing touches, one box and no lines. */
const SMALL: DiagramTemplate = validateTemplate({
  version: 1,
  meta: { title: "Small" },
  nodes: [node("a"), node("b"), node("stray"), node("g"), node("y", "service", { parentId: "g" })],
  edges: [{ id: "ab", source: "a", target: "b" }],
});

const frames: HTMLIFrameElement[] = [];
afterEach(() => {
  for (const f of frames.splice(0)) f.remove();
  localStorage.clear();
});

async function openPage(template: DiagramTemplate, extra: Partial<ExportContext> = {}) {
  const html = await (await BUILTIN_EXPORTERS.html.run({ template, registry, filename: "page", ...extra }))!.blob.text();
  const frame = document.createElement("iframe");
  document.body.append(frame);
  frames.push(frame);
  const win = frame.contentWindow! as Window & typeof globalThis;
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(html);
  doc.close();
  const $ = <T extends Element = HTMLElement>(sel: string) => doc.querySelector(sel) as T | null;
  const view = () => $(".bd-view:not([hidden])")?.getAttribute("data-view") ?? "";
  const body = () => doc.body.classList;
  /** An element in the hierarchy of the level on show. */
  const cell = (el: string) =>
    [...doc.querySelectorAll('.bd-view:not([hidden]) svg[data-face="hierarchy"] [data-el]')].find((g) => g.getAttribute("data-el") === el)!;
  const click = (target: Element, init: MouseEventInit = {}) => target.dispatchEvent(new win.MouseEvent("click", { bubbles: true, ...init }));
  return { html, win, doc, $, view, body, cell, click };
}

describe("the hierarchy in the page", () => {
  it("draws each level a second way after its diagram, and one button switches every level", async () => {
    const p = await openPage(migration);
    const parents = new Set(migration.nodes.map((n) => n.parentId));
    for (const section of p.doc.querySelectorAll("section[data-view]")) {
      const key = section.getAttribute("data-view")!;
      // A box with only a boundary map holds nothing to put in order.
      if (key && !parents.has(key)) {
        expect(section.querySelectorAll('svg[data-face="hierarchy"]')).toHaveLength(0);
        continue;
      }
      const faces = [...section.querySelectorAll("svg")].map((svg) => svg.getAttribute("data-face"));
      // The diagram first: what the page reads its size and its rows from.
      expect(faces[0]).toBe("diagram");
      expect(faces).toContain("hierarchy");
    }
    const button = p.$<HTMLButtonElement>("#bd-hier")!;
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(p.body().contains("bd-hier-on")).toBe(false);
    p.click(button);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(p.body().contains("bd-hier-on")).toBe(true);
    // The level's legend is the diagram's: it steps aside.
    expect(p.body().contains("bd-hier-here")).toBe(true);
    p.click(button);
    expect(p.body().contains("bd-hier-on")).toBe(false);
  });

  it("goes where the diagram goes: into a cell's level, and out through its frame and what stands outside it", async () => {
    const p = await openPage(migration, { view: "hierarchy" });
    expect(p.$("#bd-hier")!.getAttribute("aria-pressed")).toBe("true");
    p.click(p.cell("node:orders"));
    expect(p.view()).toBe("orders");
    // Still the hierarchy, on the level opened.
    expect(p.body().contains("bd-hier-here")).toBe(true);
    p.click(p.cell("node:ghost:gateway"));
    expect(p.view()).toBe("");
    p.click(p.cell("node:orders"));
    p.click(p.cell("node:boundary:orders"));
    expect(p.view()).toBe("");
  });

  it("offers Show all where the plain reading leaves something out, and says what", async () => {
    const p = await openPage(SMALL);
    const all = p.$<HTMLButtonElement>("#bd-hierall")!;
    expect(all.hidden).toBe(true);
    p.click(p.$("#bd-hier")!);
    expect(all.hidden).toBe(false);
    expect(all.title).toMatch(/^Show what this reading leaves out: .*not connected/);
    expect(p.doc.querySelector('svg[data-face="hierarchy"][data-all]')).not.toBeNull();
    p.click(all);
    expect(all.getAttribute("aria-pressed")).toBe("true");
    expect(p.body().contains("bd-hier-all")).toBe(true);
    // The Show all reading has the stray box; the plain one hasn't.
    const strays = [...p.doc.querySelectorAll('[data-el="node:stray"]')].map((g) => g.closest("svg")!.getAttribute("data-face"));
    expect(strays).toEqual(["diagram", "hierarchy-all"]);
  });

  it("keeps the diagram on a level with nothing to draw as a hierarchy, and the button says so", async () => {
    const p = await openPage(SMALL);
    const button = p.$<HTMLButtonElement>("#bd-hier")!;
    p.click(button);
    p.doc.dispatchEvent(new p.win.CustomEvent("bd:show", { detail: "g" }));
    expect(p.view()).toBe("g");
    expect(p.doc.querySelector('section[data-view="g"] svg[data-face]')).toBeNull();
    expect(button.disabled).toBe(true);
    expect(button.title).toMatch(/Nothing on this level/);
    expect(p.body().contains("bd-hier-here")).toBe(false);
  });

  it("marks a search's match in the hierarchy as well as in the diagram", async () => {
    const p = await openPage(migration, { view: "hierarchy" });
    const input = p.$<HTMLInputElement>("#bd-search")!;
    input.value = "payments";
    input.dispatchEvent(new p.win.Event("input", { bubbles: true }));
    input.dispatchEvent(new p.win.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    const ringed = [...p.doc.querySelectorAll(".bd-x-ring")].map((r) => [r.closest("svg")!.getAttribute("data-face"), r.parentElement!.getAttribute("data-el")]);
    expect(ringed).toEqual([
      ["diagram", "node:payments"],
      ["hierarchy", "node:payments"],
    ]);
  });

  it("leaves the hierarchy out when the host has switched it off", async () => {
    const p = await openPage(migration, { hierarchy: false });
    expect(p.$("#bd-hier")).toBeNull();
    expect(p.html).not.toContain("data-face=");
  });
});
