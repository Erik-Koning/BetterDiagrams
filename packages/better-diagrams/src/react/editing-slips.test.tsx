/**
 * @vitest-environment jsdom
 *
 * Edits that did more than was asked: a nudge that pushed what stands beside
 * a chart drawn closed, a key that acted behind a dialog, a word that took as
 * many undos as it has letters, a frame that took one topic out of its map.
 */
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";
import { ArchitectureStudio, type ArchitectureStudioProps } from "./ArchitectureStudio";

beforeAll(() => {
  // jsdom has neither, and React Flow measures with them.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Object.defineProperty(globalThis, "DOMMatrixReadOnly", { value: class { m22 = 1; }, configurable: true });
});
afterEach(cleanup);

const make = (nodes: object[], edges: object[] = [], more: object = {}) => validateTemplate({ version: 1, nodes, edges, ...more } as unknown as DiagramTemplate);
const box = (id: string, x: number, y: number, more: object = {}) => ({ id, label: id, kind: "service", x, y, w: 170, h: 76, ...more });
const wait = (ms = 60) => act(() => new Promise<void>((done) => setTimeout(done, ms)));

function open(doc: DiagramTemplate, more: Partial<ArchitectureStudioProps> = {}) {
  const onChange = vi.fn<(doc: DiagramTemplate) => void>();
  const { container } = render(<ArchitectureStudio defaultValue={doc} onChange={onChange} {...more} />);
  const node = (id: string) => container.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)!;
  const pick = async (id: string) => {
    await waitFor(() => expect(node(id)).toBeTruthy());
    fireEvent.click(node(id));
    await waitFor(() => expect(node(id).className).toContain("selected"));
  };
  return { container, node, pick, onChange, last: () => onChange.mock.calls.at(-1)?.[0] ?? doc };
}
const places = (doc: DiagramTemplate) => Object.fromEntries(doc.nodes.map((n) => [n.id, [n.x, n.y, n.w, n.h]]));

describe("a chart drawn closed", () => {
  const chart = { id: "c", label: "Chart", kind: "chart", x: 0, y: 0, w: 640, h: 480, axes: { x: { title: "X" }, y: { title: "Y" } } };
  const around = [chart, { id: "p", label: "Point", kind: "chart-point", parentId: "c", at: { x: 0.5, y: 0.5 } }, box("right", 700, 80), box("under", 60, 540), box("far", 1000, 540)];
  it.each([
    ["by the document's fold", { settings: { groupContents: "hide" } }],
    ["by its own", {}],
  ])("%s pushes nothing away when something else is nudged", async (how, more) => {
    const doc = make(around.map((n) => (n === chart && how === "by its own" ? { ...n, collapsed: true } : n)), [], more);
    const { node, pick, last, onChange } = open(doc);
    const before = places(doc);
    await pick("far");
    for (let i = 0; i < 3; i += 1) {
      fireEvent.keyDown(node("far"), { key: "ArrowRight" });
      await wait(400);
    }
    expect(onChange).toHaveBeenCalled();
    const { far, ...rest } = places(last());
    const { far: wasFar, ...restBefore } = before;
    expect(rest).toEqual(restBefore);
    expect(far![0]).toBeGreaterThan(wasFar![0]!);
  });
});

describe("a key pressed while a dialog is up", () => {
  const doc = make([box("app", 0, 0), box("orders", 400, 0)], [{ id: "a", source: "app", target: "orders" }]);
  const press = (key: string) => fireEvent.keyDown(document.body, { key });
  it("does nothing behind the shortcuts", async () => {
    const { pick, onChange } = open(doc);
    await pick("app");
    press("?");
    const sheet = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    press("Delete");
    press("n");
    await wait();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(sheet, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).toBeNull();
    press("Delete");
    await waitFor(() => expect(onChange).toHaveBeenCalled());
  });
  it("does nothing behind Ask the AI", async () => {
    const { pick, onChange } = open(doc, { generate: async () => "app\norders", aiLabel: "Testy" });
    await pick("app");
    fireEvent.click(screen.getByRole("button", { name: /^Arrange/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Ask the AI/ }));
    screen.getByRole("dialog", { name: "Ask the AI to arrange this" });
    press("Delete");
    press("n");
    await wait();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("what could happen, typed into a threat", () => {
  const threats = [{ type: "tampering", text: "" }];
  const doc = make([box("app", 0, 0, { threats }), box("orders", 400, 0)], [{ id: "a", source: "app", target: "orders", threats }]);
  it("is taken back as the one edit it was", async () => {
    const { container, pick, last } = open(doc);
    await pick("app");
    const field = () => within(container).getByRole("textbox", { name: "What could happen" }) as HTMLInputElement;
    for (const text of ["O", "Or", "Ord", "Order"]) {
      fireEvent.change(field(), { target: { value: text } });
      await wait(30);
    }
    const said = () => last().nodes.find((n) => n.id === "app")!.threats;
    await waitFor(() => expect(said()).toMatchObject([{ text: "Order" }]));
    act(() => field().blur());
    fireEvent.keyDown(document.body, { key: "z", metaKey: true });
    await waitFor(() => expect(said()?.[0]?.text ?? "").toBe(""));
  });
});

describe("grouping one topic of a map", () => {
  it("frames the whole map, with nothing left behind", async () => {
    const doc = make(
      [{ id: "root", label: "Trip", kind: "mind-topic" }, { id: "a", label: "Food", kind: "mind-topic" }, { id: "b", label: "Beds", kind: "mind-topic", collapsed: true }, { id: "c", label: "Tent", kind: "mind-topic" }],
      [["root", "a"], ["root", "b"], ["b", "c"]].map(([source, target]) => ({ id: `${source}-${target}`, source, target, relation: "mind-branch" })),
    );
    const { pick, last, onChange } = open(doc);
    await pick("a");
    fireEvent.keyDown(document.body, { key: "g", metaKey: true });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    await wait(100);
    const after = last();
    const frame = after.nodes.find((n) => n.kind === "group")!;
    expect(Object.fromEntries(after.nodes.filter((n) => n !== frame).map((n) => [n.id, n.parentId]))).toEqual({ root: frame.id, a: frame.id, b: frame.id, c: frame.id });
    for (const n of after.nodes) if (n !== frame && n.id !== "c") expect(n.x >= 0 && n.y >= 0 && n.x + n.w <= frame.w && n.y + n.h <= frame.h).toBe(true);
  });
});
