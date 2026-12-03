/**
 * @vitest-environment jsdom
 *
 * highlight-bar.test.tsx — whatever is lighting or dimming the canvas is
 * named in one strip, each with its own way off; Clear and Esc leave them
 * all; and the host can ask for the same through the ref.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ArchitectureStudio, type StudioHandle } from "./ArchitectureStudio";
import { nameList } from "./HighlightBar";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";

afterEach(cleanup);

function mount(ui: React.ReactElement) {
  return render(ui, {
    container: Object.assign(document.body.appendChild(document.createElement("div")), {
      style: "width: 1200px; height: 800px",
    }),
  });
}

const table = (id: string, label: string, fields: Array<{ id: string; name: string; key?: string }>, x: number, over: Record<string, unknown> = {}) => ({
  id, label, kind: "table", icon: "none", description: "", parentId: null, x, y: 100, w: 230, h: 120, fields, ...over,
});

const MODEL: DiagramTemplate = validateTemplate({
  version: 1,
  meta: { title: "Shop" },
  nodes: [
    table("users", "Users", [{ id: "id", name: "id", key: "pk" }], 100, { tags: ["core"] }),
    table("orders", "Orders", [{ id: "id", name: "id", key: "pk" }, { id: "user_id", name: "user_id", key: "fk" }], 500),
    table("items", "Items", [{ id: "id", name: "id", key: "pk" }, { id: "order_id", name: "order_id", key: "fk" }], 900),
  ],
  edges: [
    { id: "o-u", source: "orders", target: "users", label: "", style: "solid", color: "slate", startField: "user_id", endField: "id" },
    { id: "i-o", source: "items", target: "orders", label: "", style: "solid", color: "slate", startField: "order_id", endField: "id" },
  ],
  paths: [
    { id: "checkout", title: "Checkout", steps: ["users", "orders"] },
    { id: "fulfil", title: "Fulfilment", steps: ["orders", "items"] },
  ],
});

const strip = () => screen.queryByRole("toolbar", { name: "Highlighting" });
const chips = () => [...(strip()?.querySelectorAll("[data-highlight]") ?? [])].map((c) => c.getAttribute("data-highlight"));
const row = (container: HTMLElement, nodeId: string, fieldId: string) =>
  container.querySelector(`.react-flow__node[data-id="${nodeId}"] .as-node__field[data-field-id="${fieldId}"]`) as HTMLElement;
const escape = () => fireEvent.keyDown(window, { key: "Escape" });

describe("the Highlighting strip", () => {
  it("is absent on a plain canvas, and names each lit path with a way off", async () => {
    const ref = { current: null as StudioHandle | null };
    const onActivePathsChange = vi.fn();
    mount(<ArchitectureStudio ref={ref} defaultValue={MODEL} onActivePathsChange={onActivePathsChange} />);
    expect(strip()).not.toBeInTheDocument();
    expect(ref.current!.clearHighlights()).toBe(false);

    act(() => ref.current!.setActivePaths(["checkout", "fulfil"]));
    await waitFor(() => expect(chips()).toEqual(["path:checkout", "path:fulfil"]));
    expect(within(strip()!).getByText("Path: Checkout")).toBeInTheDocument();

    fireEvent.click(within(strip()!).getByRole("button", { name: "Stop highlighting: Path: Checkout" }));
    await waitFor(() => expect(chips()).toEqual(["path:fulfil"]));
    expect(onActivePathsChange).toHaveBeenLastCalledWith(["fulfil"]);

    fireEvent.click(within(strip()!).getByRole("button", { name: /^Clear/ }));
    await waitFor(() => expect(strip()).not.toBeInTheDocument());
    expect(onActivePathsChange).toHaveBeenLastCalledWith([]);
  });

  it("names a followed reference — marks no panel explains — and Clear lifts them", async () => {
    const { container } = mount(<ArchitectureStudio defaultValue={MODEL} />);
    fireEvent.click(row(container, "orders", "user_id"));
    fireEvent.click(within(await screen.findByRole("menu", { name: "Actions" })).getByRole("menuitem", { name: /Follow reference/ }));
    await waitFor(() => expect(chips()).toEqual(["marks"]));
    expect(within(strip()!).getByText("Marked: Orders · user_id and Users · id")).toBeInTheDocument();
    expect(row(container, "users", "id").classList.contains("as-node__field--match")).toBe(true);

    fireEvent.click(within(strip()!).getByRole("button", { name: /^Clear/ }));
    await waitFor(() => expect(strip()).not.toBeInTheDocument());
    expect(row(container, "users", "id").classList.contains("as-node__field--match")).toBe(false);
  });

  it("names the routes between the pins; its way off closes the panel and keeps the pins", async () => {
    const ref = { current: null as StudioHandle | null };
    mount(<ArchitectureStudio ref={ref} defaultValue={MODEL} />);
    act(() => ref.current!.setPins([{ nodeId: "users" }, { nodeId: "items" }]));
    // Pins alone light nothing: the pin strip is their label.
    expect(strip()).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Show paths" }));
    await waitFor(() => expect(chips()).toEqual(["routes"]));
    expect(within(strip()!).getByText("Paths between Users and Items")).toBeInTheDocument();

    fireEvent.click(within(strip()!).getByRole("button", { name: /Stop highlighting: Paths between/ }));
    await waitFor(() => expect(strip()).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Show paths" })).toHaveAttribute("aria-pressed", "false");
    expect(ref.current!.getPins()).toHaveLength(2);
  });

  it("Esc leaves the selection first, then every highlight with no panel of its own", async () => {
    const ref = { current: null as StudioHandle | null };
    mount(<ArchitectureStudio ref={ref} defaultValue={MODEL} />);
    act(() => {
      ref.current!.setActivePaths(["checkout"]);
      ref.current!.select({ nodes: ["users"] });
    });
    await waitFor(() => expect(chips()).toEqual(["path:checkout"]));
    await waitFor(() => expect(ref.current!.getSelection().nodes).toEqual(["users"]));

    escape();
    await waitFor(() => expect(ref.current!.getSelection().nodes).toEqual([]));
    expect(chips()).toEqual(["path:checkout"]);

    escape();
    await waitFor(() => expect(strip()).not.toBeInTheDocument());
    expect(ref.current!.getActivePaths()).toEqual([]);
  });

  it("highlightBar={false} hides the strip; the ref still clears what is lit", async () => {
    const ref = { current: null as StudioHandle | null };
    mount(<ArchitectureStudio ref={ref} defaultValue={MODEL} highlightBar={false} />);
    act(() => ref.current!.setActivePaths(["checkout"]));
    await waitFor(() => expect(ref.current!.getActivePaths()).toEqual(["checkout"]));
    expect(strip()).not.toBeInTheDocument();
    let cleared = false;
    act(() => {
      cleared = ref.current!.clearHighlights();
    });
    expect(cleared).toBe(true);
    await waitFor(() => expect(ref.current!.getActivePaths()).toEqual([]));
  });
});

describe("nameList", () => {
  it("keeps a chip short", () => {
    expect(nameList([])).toBe("");
    expect(nameList(["Users"])).toBe("Users");
    expect(nameList(["Users", "Orders"])).toBe("Users and Orders");
    expect(nameList(["Users", "Orders", "Items", "Logs"])).toBe("Users, Orders and 2 more");
  });
});
