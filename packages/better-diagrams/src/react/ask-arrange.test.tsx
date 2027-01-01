/**
 * @vitest-environment jsdom
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { DiagramGenerator, GenerateRequest } from "../contract/llm";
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

const box = (id: string, more: object = {}) => ({ id, label: id[0]!.toUpperCase() + id.slice(1), kind: "service", x: 0, y: 0, w: 180, h: 72, ...more });
const shop: DiagramTemplate = validateTemplate({
  version: 1,
  nodes: [box("app"), box("orders", { x: 400 }), box("ledger", { x: 800 })],
  edges: [
    { id: "a", source: "app", target: "orders" },
    { id: "b", source: "orders", target: "ledger" },
  ],
});
const at = (doc: DiagramTemplate, id: string) => doc.nodes.find((n) => n.id === id)!;

function open(generate: DiagramGenerator | undefined, more: Partial<ArchitectureStudioProps> = {}) {
  const onChange = vi.fn<(doc: DiagramTemplate) => void>();
  render(<ArchitectureStudio defaultValue={shop} onChange={onChange} {...(generate ? { generate, aiLabel: "Testy" } : {})} {...more} />);
  const last = () => onChange.mock.calls.at(-1)?.[0] ?? shop;
  return { last, onChange };
}
const openMenu = () => fireEvent.click(screen.getByRole("button", { name: /^Arrange/ }));
const openDialog = () => {
  openMenu();
  fireEvent.click(screen.getByRole("menuitem", { name: /Ask the AI/ }));
  return screen.getByRole("dialog", { name: "Ask the AI to arrange this" });
};
const DOWN = "# One under the other.\napp\norders\nledger";

describe("Arrange → Ask the AI", () => {
  it("is there only with a model to ask, and somebody who may edit", () => {
    open(undefined);
    openMenu();
    expect(screen.queryByRole("menuitem", { name: /Ask the AI/ })).toBeNull();
    cleanup();
    open(async () => DOWN, { controls: { ai: false } });
    openMenu();
    expect(screen.queryByRole("menuitem", { name: /Ask the AI/ })).toBeNull();
  });

  it("shows its arrangement beside Best fit, and changes nothing until one is chosen", async () => {
    const asked: GenerateRequest[] = [];
    const { last, onChange } = open(async (request) => {
      asked.push(request);
      return DOWN;
    });
    const dialog = openDialog();
    expect(within(dialog).getByRole("status")).toHaveTextContent("3 boxes, 2 lines) to Testy");
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "One column" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Ask" }));
    const own = await within(dialog).findByRole("button", { name: /Use the AI's arrangement/ });
    expect(asked[0]).toMatchObject({ mode: "arrange" });
    expect(asked[0]!.input).toContain("One column");
    expect(own).toHaveTextContent("One under the other.");
    expect(within(dialog).getByRole("button", { name: /Use Best fit/ })).toBeInTheDocument();
    expect(within(dialog).getAllByRole("img").every((img) => (img as HTMLImageElement).src.startsWith("data:image/svg+xml"))).toBe(true);
    onChange.mockClear();

    fireEvent.click(own);
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(at(last(), "orders").y).toBeGreaterThan(at(last(), "app").y));
    expect(at(last(), "ledger").y).toBeGreaterThan(at(last(), "orders").y);
    // One step back is where it was.
    fireEvent.click(screen.getAllByRole("button", { name: /^Undo/ })[0]!);
    await waitFor(() => expect(at(last(), "orders")).toMatchObject({ x: 400, y: 0 }));
  });

  it("says why there is no arrangement, and leaves the diagram as it is", async () => {
    const { onChange } = open(async () => "nowhere");
    onChange.mockClear();
    const dialog = openDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: "Ask" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/didn't fit this diagram, so nothing was changed.*nowhere/);
    expect(within(dialog).getByRole("button", { name: "Ask" })).toBeEnabled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("can be stopped, and asked again with something to change", async () => {
    let signal: AbortSignal | undefined;
    const replies = [new Promise<string>(() => {}), Promise.resolve(DOWN), Promise.resolve("# Across.\napp orders ledger")];
    const asked: GenerateRequest[] = [];
    open((request, s) => {
      signal = s;
      asked.push(request);
      return replies[asked.length - 1]!;
    });
    const dialog = openDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: "Ask" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Stop" }));
    expect(signal!.aborted).toBe(true);
    fireEvent.click(within(dialog).getByRole("button", { name: "Ask" }));
    await within(dialog).findByText("One under the other.");
    expect(within(dialog).getByRole("button", { name: "Ask again" })).toBeDisabled();
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Now across" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Ask again" }));
    await within(dialog).findByText("Across.");
    expect(asked[2]!.history).toHaveLength(2);
    expect(asked[2]!.input).toContain("Now across");
  });

  it("is offered in the Layout panel too", async () => {
    open(async () => DOWN);
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /Layout panel/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Ask the AI…" }));
    expect(screen.getByRole("dialog", { name: "Ask the AI to arrange this" })).toBeInTheDocument();
  });
});
