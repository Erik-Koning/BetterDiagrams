/**
 * @vitest-environment jsdom
 *
 * Working inside a box: its frame edited as the box it is, the sides round it
 * filled with what is new and what is already there, and the canvas kept up
 * with its contents.
 */
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Edge, Node } from "@xyflow/react";
import { ArchitectureStudio, type ArchitectureStudioProps, type StudioHandle } from "./ArchitectureStudio";
import { freeSpot } from "./studio-utils";
import { levelDrift } from "./use-level-adding";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";

const node = (id: string, kind: string, label: string, x: number, y: number, extra: object = {}) => ({ id, kind, label, icon: "none", description: "", parentId: null, x, y, w: 170, h: 76, ...extra });
const DOC: DiagramTemplate = validateTemplate({
  version: 1,
  meta: { title: "Shop" },
  settings: { inferBoundary: true },
  nodes: [
    node("crm", "external", "Leads", 0, 0),
    node("orders", "service", "Orders", 400, 0),
    node("db", "database", "Order store", 400, 260),
    node("mail", "external", "Mailer", 800, 0),
    node("cart", "service", "Cart", 28, 52, { parentId: "orders" }),
    node("price", "service", "Pricing", 28, 180, { parentId: "orders" }),
  ],
  edges: [
    { id: "leads", source: "crm", target: "orders", label: "contacts", style: "solid", color: "slate" },
    { id: "keeps", source: "orders", target: "db", label: "keeps", style: "solid", color: "slate" },
    { id: "asks", source: "cart", target: "price", label: "asks", style: "solid", color: "slate" },
  ],
});

/** ⌘-click: React Flow goes by the key being held, not by the click's own flags. */
function addClick(el: Element) {
  fireEvent.keyDown(window, { key: "Meta", metaKey: true });
  fireEvent.click(el, { metaKey: true });
  fireEvent.keyUp(window, { key: "Meta" });
}

function open(props: Partial<ArchitectureStudioProps> = {}) {
  const onChange = vi.fn();
  const view = render(<ArchitectureStudio defaultValue={DOC} onChange={onChange} {...props} />, {
    container: Object.assign(document.body.appendChild(document.createElement("div")), { style: "width: 1200px; height: 800px" }),
  });
  const latest = () => onChange.mock.calls.at(-1)?.[0] as DiagramTemplate;
  const shown = (id: string) => view.container.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`);
  const into = async (id: string) => {
    fireEvent.doubleClick(shown(id)!.firstElementChild!.parentElement!.querySelector(".as-node")!);
    await waitFor(() => expect(shown(`boundary:${id}`)).toBeTruthy(), { timeout: 3000 });
  };
  const side = async (add: string, choice: string | RegExp) => {
    fireEvent.click(screen.getByRole("button", { name: add }));
    fireEvent.click(within(await screen.findByRole("group", { name: add })).getByRole("button", { name: choice }));
  };
  return { ...view, onChange, latest, shown, into, side };
}

describe("the sides of a box's own level", () => {
  it("adds something new there with its arrow, in one undo step, and more like it with ⇧Enter", async () => {
    const { into, side, latest, container } = open();
    await into("orders");
    await side("Add an API", "New API");
    await waitFor(() => expect(latest()?.nodes).toHaveLength(DOC.nodes.length + 1));
    const first = latest().nodes.at(-1)!;
    expect(latest().edges.at(-1)).toMatchObject({ source: "orders", target: first.id });
    const nameOf = (id: string) =>
      waitFor(() => {
        const input = container.querySelector<HTMLInputElement>(`[data-id="${id}"] input[aria-label="Name"]`);
        expect(input).toBeTruthy();
        return input!;
      });
    const name = await nameOf(first.id);
    fireEvent.change(name, { target: { value: "Order API" } });
    fireEvent.keyDown(name, { key: "Enter", shiftKey: true });
    await waitFor(() => expect(latest().nodes).toHaveLength(DOC.nodes.length + 2));
    const second = latest().nodes.at(-1)!;
    expect(latest().nodes.at(-2)).toMatchObject({ id: first.id, label: "Order API" });
    expect(second).toMatchObject({ label: "New API", outside: "right", icon: "plug" });
    expect(latest().edges.at(-1)).toMatchObject({ source: "orders", target: second.id });
    // A list pasted into the name: one for each line, its bullets left behind.
    fireEvent.paste(await nameOf(second.id), { clipboardData: { getData: () => "- Search API\r\n\n2. History API\nStock API\n" } });
    await waitFor(() => expect(latest().nodes).toHaveLength(DOC.nodes.length + 4));
    expect(latest().nodes.slice(-4).map((n) => n.label)).toEqual(["Order API", "Search API", "History API", "Stock API"]);
    expect(latest().edges).toHaveLength(DOC.edges.length + 4);
    for (let i = 0; i < 3; i += 1) fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(latest()).toMatchObject({ edges: DOC.edges }));
    expect(latest().nodes).toHaveLength(DOC.nodes.length);
  });

  it("draws the arrow of a source into the box, and none the host won't have", async () => {
    const isValidConnection = vi.fn((line: { source: string; target: string }) => line.target === "orders");
    const { into, side, latest } = open({ isValidConnection });
    await into("orders");
    await side("Add a source", "New source");
    await waitFor(() => expect(latest()?.edges).toHaveLength(DOC.edges.length + 1));
    expect(latest().edges.at(-1)).toMatchObject({ source: latest().nodes.at(-1)!.id, target: "orders" });
    await side("Add technology", "New technology");
    await waitFor(() => expect(latest().nodes).toHaveLength(DOC.nodes.length + 2));
    expect(latest().edges).toHaveLength(DOC.edges.length + 1);
  });

  it("pastes copies onto the same side, joined as the first is", async () => {
    const { into, side, latest } = open();
    await into("orders");
    for (const [choice, lines] of [["New API", 1], ["New API, no arrow", 0]] as const) {
      const before = latest() ?? DOC;
      await side("Add an API", choice);
      await waitFor(() => expect(latest()?.nodes).toHaveLength(before.nodes.length + 1));
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
      fireEvent.keyDown(window, { key: "c", metaKey: true });
      for (const n of [2, 3]) {
        fireEvent.keyDown(window, { key: "v", metaKey: true });
        await waitFor(() => expect(latest().nodes).toHaveLength(before.nodes.length + n));
      }
      expect(latest().nodes.slice(-3).every((n) => n.outside === "right" && n.parentId === "orders")).toBe(true);
      expect(latest().edges).toHaveLength(before.edges.length + lines * 3);
    }
  });

  it("adds something new there, named in place and joined to nothing when asked", async () => {
    const { into, side, latest, shown, container } = open();
    await into("orders");
    await side("Add an API", "New API, no arrow");
    await waitFor(() => expect(latest()?.nodes).toHaveLength(DOC.nodes.length + 1));
    const api = latest().nodes.at(-1)!;
    expect(api).toMatchObject({ label: "New API", kind: "service", icon: "plug", parentId: "orders", outside: "right" });
    expect(latest().edges).toEqual(DOC.edges);
    const name = await waitFor(() => {
      const input = container.querySelector<HTMLInputElement>(`[data-id="${api.id}"] input[aria-label="Name"]`);
      expect(input).toBeTruthy();
      return input!;
    });
    fireEvent.change(name, { target: { value: "Order API" } });
    fireEvent.keyDown(name, { key: "Enter" });
    await waitFor(() => expect(latest().nodes.at(-1)).toMatchObject({ label: "Order API", outside: "right" }));
    // The level above doesn't show it.
    fireEvent.click(screen.getByRole("button", { name: "Exit focus" }));
    await waitFor(() => expect(shown("orders")).toBeTruthy());
    expect(shown(api.id)).toBeNull();
  });

  it("says what each side is for only while nothing is there", async () => {
    const { into, container } = open();
    await into("orders");
    const says = () => [...container.querySelectorAll(".as-level-add__hint")].map((el) => el.textContent);
    await waitFor(() => expect(says()).toEqual(["APIs"]));
  });

  it("joins something chosen on the level above, in one undo step", async () => {
    const { into, side, latest, shown, onChange } = open();
    await into("orders");
    await side("Add an API", "Choose existing…");
    await screen.findByText("Choose what Orders serves");
    // Out on the level above, where everything is.
    await waitFor(() => expect(shown("mail")).toBeTruthy());
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(shown("orders")!);
    expect(await screen.findByText("That is Orders itself. Choose something else")).toBeInTheDocument();
    fireEvent.click(shown("mail")!);
    await waitFor(() => expect(shown("ghost:mail")).toBeTruthy());
    expect(shown("boundary:orders")).toBeTruthy();
    expect(screen.queryByText("Choose what Orders serves")).not.toBeInTheDocument();
    expect(latest().edges.at(-1)).toMatchObject({ source: "orders", target: "mail" });
    expect(latest().nodes).toEqual(DOC.nodes);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(latest().edges).toEqual(DOC.edges));
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
  });

  it("joins several with ⇧ held, and comes back with all of them", async () => {
    const { into, side, latest, shown } = open();
    await into("orders");
    await side("Add technology", "Choose existing…");
    await waitFor(() => expect(shown("mail")).toBeTruthy());
    fireEvent.click(shown("mail")!, { shiftKey: true });
    expect(await screen.findByText(/1 added/)).toBeInTheDocument();
    fireEvent.click(shown("crm")!, { shiftKey: true });
    expect(await screen.findByText(/2 added/)).toBeInTheDocument();
    expect(shown("boundary:orders")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(shown("ghost:mail")).toBeTruthy());
    expect(shown("ghost:mail")).toHaveClass("selected");
    expect(shown("ghost:crm")).toHaveClass("selected");
    expect(latest().edges.filter((e) => e.source === "orders").map((e) => e.target)).toEqual(["db", "mail"]);
    expect(latest().edges).toHaveLength(DOC.edges.length + 1);
  });

  it("goes back on Escape with nothing changed, and never draws a second line", async () => {
    const { into, side, shown, onChange } = open();
    await into("orders");
    await side("Add a source", "Choose existing…");
    await screen.findByText("Choose what feeds Orders");
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(shown("boundary:orders")).toBeTruthy());
    expect(onChange).not.toHaveBeenCalled();
    await side("Add a source", "Choose existing…");
    await waitFor(() => expect(shown("crm")).toBeTruthy());
    fireEvent.click(shown("crm")!);
    expect(await screen.findByText("Leads was already connected, so no second line was drawn")).toBeInTheDocument();
    for (const [doc] of onChange.mock.calls) expect(doc.edges).toEqual(DOC.edges);
  });

  it("asks the host before joining two things", async () => {
    const isValidConnection = vi.fn().mockReturnValue(false);
    const { into, side, shown, onChange } = open({ isValidConnection });
    await into("orders");
    await side("Add a source", "Choose existing…");
    await waitFor(() => expect(shown("mail")).toBeTruthy());
    fireEvent.click(shown("mail")!);
    expect(await screen.findByText("Those two can't be connected here")).toBeInTheDocument();
    expect(isValidConnection).toHaveBeenCalledWith({ source: "mail", target: "orders" }, expect.anything());
    expect(onChange).not.toHaveBeenCalled();
  });

  it("moves what is there between the sides, and out to the level above", async () => {
    const { into, side, latest, shown } = open();
    await into("orders");
    fireEvent.click(shown("ghost:db")!);
    const place = await screen.findByRole("group", { name: "Place on this level" });
    expect(within(place).getByRole("button", { name: "Below" })).toHaveAttribute("aria-pressed", "true");
    expect(within(place).queryByRole("button", { name: "Inside" })).toBeNull();
    fireEvent.click(within(place).getByRole("button", { name: "Left" }));
    await waitFor(() => expect(latest().meta?.views).toEqual({ orders: { sides: { "ghost:db": "left" } } }));

    await side("Add an API", "New API");
    await waitFor(() => expect(latest().nodes.at(-1)!.outside).toBe("right"));
    const id = latest().nodes.at(-1)!.id;
    fireEvent.click(await screen.findByRole("button", { name: "Show on the level above" }));
    await waitFor(() => expect(latest().edges.at(-1)).toMatchObject({ source: "orders", target: id }));
    expect(latest().nodes.find((n) => n.id === id)).toMatchObject({ parentId: null });
    expect(latest().nodes.find((n) => n.id === id)!.outside).toBeUndefined();
    await waitFor(() => expect(shown(`ghost:${id}`)).toBeTruthy());
  });

  it("moves several at once, in one undo step, and says where they stand only when they agree", async () => {
    const ref = { current: null as StudioHandle | null };
    const { into, latest, shown, onChange } = open({ ref: (handle: StudioHandle | null) => void (ref.current = handle) } as never);
    await into("orders");
    // Two from the level above, which have no form of their own to show.
    fireEvent.click(shown("ghost:db")!);
    addClick(shown("ghost:crm")!);
    const place = async () => screen.findByRole("group", { name: "Place on this level" });
    await screen.findByRole("button", { name: "Hide 2 neighbours on this level" });
    expect(within(await place()).queryByRole("button", { pressed: true })).toBeNull();
    // Neither has an inside to go to.
    expect(within(await place()).queryByRole("button", { name: "Inside" })).toBeNull();

    const before = onChange.mock.calls.length;
    fireEvent.click(within(await place()).getByRole("button", { name: "Right" }));
    await waitFor(() => expect(latest()?.meta?.views).toEqual({ orders: { sides: { "ghost:db": "right", "ghost:crm": "right" } } }));
    expect(onChange.mock.calls.length).toBe(before + 1);
    await waitFor(() => expect(shown("ghost:crm")!.className).toContain("selected"));
    expect(within(await place()).getByRole("button", { name: "Right" })).toHaveAttribute("aria-pressed", "true");

    act(() => void ref.current!.undo());
    await waitFor(() => expect(latest().meta?.views ?? {}).toEqual({}));
  });

  it("moves a box's own parts beside it and back in together", async () => {
    const { into, latest, shown } = open();
    await into("orders");
    fireEvent.click(shown("cart")!);
    addClick(shown("price")!);
    const sides = () => ["cart", "price"].map((id) => latest().nodes.find((n) => n.id === id)!.outside);
    fireEvent.click(within(await screen.findByRole("group", { name: "Place on this level" })).getByRole("button", { name: "Below" }));
    await waitFor(() => expect(sides()).toEqual(["bottom", "bottom"]));
    fireEvent.click(within(await screen.findByRole("group", { name: "Place on this level" })).getByRole("button", { name: "Inside" }));
    await waitFor(() => expect(sides()).toEqual([undefined, undefined]));
  });

  it("offers none of it to a viewer", async () => {
    const { into } = open({ readOnly: true });
    await into("orders");
    expect(screen.queryByRole("button", { name: "Add a source" })).toBeNull();
  });
});

describe("the ways to see a boundary map", () => {
  const choose = async (name: string) => {
    fireEvent.click(screen.getByRole("button", { name: /^View/ }));
    const group = await screen.findByRole("group", { name: "Boundary map" });
    fireEvent.click(within(group).getByRole("radio", { name: new RegExp(`^${name}`) }));
    fireEvent.keyDown(window, { key: "Escape" });
  };

  it("is offered to a reader once a box has something to see in it, and to an editor once there is anything to open, the map first", async () => {
    const flat = validateTemplate({ ...DOC, settings: undefined, nodes: DOC.nodes.filter((n) => !n.parentId), edges: DOC.edges.slice(0, 2) });
    const { unmount } = open({ defaultValue: flat, readOnly: true });
    fireEvent.click(screen.getByRole("button", { name: /^View/ }));
    await screen.findByRole("menu", { name: /view/i }).catch(() => null);
    expect(screen.queryByRole("group", { name: "Boundary map" })).toBeNull();
    unmount();
    const inferred = open({ defaultValue: { ...flat, settings: { inferBoundary: true } }, readOnly: true });
    fireEvent.click(screen.getByRole("button", { name: /^View/ }));
    await screen.findByRole("group", { name: "Boundary map" });
    inferred.unmount();
    open();
    fireEvent.click(screen.getByRole("button", { name: /^View/ }));
    const radios = within(await screen.findByRole("group", { name: "Boundary map" })).getAllByRole<HTMLInputElement>("radio");
    expect(radios.map((r) => [r.closest("label")!.querySelector(".as-menu__label")!.textContent, r.checked])).toEqual([["Map", true], ["Compact", false], ["Summary", false]]);
  });

  it("is the document's setting, one undo step, and gone again for the map", async () => {
    const { into, latest, shown, container } = open();
    await into("orders");
    expect(container.querySelector(".as-brief")).toBeNull();
    await choose("Compact");
    await waitFor(() => expect(shown("ghost:crm")!.querySelector(".as-brief")).toBeTruthy());
    expect(latest().settings).toEqual({ boundaryView: "focus", inferBoundary: true });
    // What the line said is under the name of what it goes to.
    expect(shown("ghost:crm")!.textContent).toBe("Leadscontacts");
    expect(shown("cart")!.querySelector(".as-brief")).toBeNull();
    await choose("Summary");
    await waitFor(() => expect(shown("boundary::left")).toBeTruthy());
    expect(shown("boundary::left")!.textContent).toBe("Sources1");
    expect(shown("boundary::right")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(shown("boundary::left")).toBeNull());
    expect(latest().settings).toEqual({ boundaryView: "focus", inferBoundary: true });
    await choose("Map");
    await waitFor(() => expect(container.querySelector(".as-brief")).toBeNull());
    expect(JSON.stringify(latest())).toBe(JSON.stringify(DOC));
  });

  it("is a viewer's own to choose, with the document left alone", async () => {
    const { into, onChange, shown } = open({ readOnly: true });
    await into("orders");
    await choose("Summary");
    await waitFor(() => expect(shown("boundary::left")).toBeTruthy());
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each(["focus", "summary"] as const)("adds, names, copies and deletes as the map does, as %s", async (boundaryView) => {
    const doc = validateTemplate({ ...DOC, settings: { ...DOC.settings, boundaryView } });
    const { into, side, latest, shown, container } = open({ defaultValue: doc });
    await into("orders");
    await side("Add an API", "New API");
    await waitFor(() => expect(latest()?.nodes).toHaveLength(DOC.nodes.length + 1));
    const id = latest().nodes.at(-1)!.id;
    const name = await waitFor(() => {
      const input = container.querySelector<HTMLInputElement>(`[data-id="${id}"] input[aria-label="Name"]`);
      expect(input).toBeTruthy();
      return input!;
    });
    fireEvent.change(name, { target: { value: "Order API" } });
    fireEvent.keyDown(name, { key: "Enter" });
    await waitFor(() => expect(latest().nodes.at(-1)).toMatchObject({ id, label: "Order API", outside: "right" }));
    // The size it has on the map is not the size it is drawn at here.
    expect(latest().nodes.at(-1)!.h).toBeGreaterThan(60);
    await waitFor(() => expect(shown(id)!.querySelector(".as-brief")).toBeTruthy());
    fireEvent.keyDown(window, { key: "c", metaKey: true });
    fireEvent.keyDown(window, { key: "v", metaKey: true });
    await waitFor(() => expect(latest().nodes).toHaveLength(DOC.nodes.length + 2));
    expect(latest().nodes.at(-1)).toMatchObject({ label: "Order API", outside: "right" });
    expect(latest().edges).toHaveLength(DOC.edges.length + 2);
    fireEvent.keyDown(window, { key: "Backspace" });
    await waitFor(() => expect(latest().nodes).toHaveLength(DOC.nodes.length + 1));
    expect(latest().meta?.views).toBeUndefined();
  });

  it("folds the rest of a crowded side, and opens it when it is pressed or something in it is wanted", async () => {
    const feeds = Array.from({ length: 30 }, (_, i) => node(`f${i}`, "service", `Feed ${i}`, 0, 0, { parentId: "orders", outside: "left" }));
    const doc = validateTemplate({ ...DOC, settings: { ...DOC.settings, boundaryView: "focus" }, nodes: [...DOC.nodes, ...feeds], edges: [...DOC.edges, ...feeds.map((f, i) => ({ id: `fe${i}`, source: f.id, target: "cart", label: "" }))] });
    const { into, side, container, shown, onChange, latest } = open({ defaultValue: doc });
    await into("orders");
    const rest = () => container.querySelector<HTMLButtonElement>(".as-brief--more")!;
    await waitFor(() => expect(rest()?.textContent).toContain("and 8 more"));
    expect(shown("f29")).toBeNull();
    fireEvent.click(rest());
    await waitFor(() => expect(shown("f29")).toBeTruthy());
    expect(rest().textContent).toBe("show fewer");
    fireEvent.click(rest());
    await waitFor(() => expect(shown("f29")).toBeNull());
    expect(onChange).not.toHaveBeenCalled();
    // ⌘A takes nothing that can't be seen.
    fireEvent.keyDown(window, { key: "a", metaKey: true });
    fireEvent.keyDown(window, { key: "Delete" });
    await waitFor(() => expect(latest()?.nodes.some((n) => n.id === "f0")).toBe(false));
    // Seven of the thirty; the eighth of the rest is a neighbour from the level above.
    expect(latest().nodes.filter((n) => n.outside)).toHaveLength(7);
    fireEvent.keyDown(window, { key: "z", metaKey: true });
    await waitFor(() => expect(latest().nodes.filter((n) => n.outside)).toHaveLength(30));
    await waitFor(() => expect(rest()?.textContent).toContain("and 8 more"));
    await side("Add a source", "New source");
    await waitFor(() => expect(shown(latest().nodes.at(-1)!.id)).toBeTruthy());
    expect(rest().textContent).toBe("show fewer");
  });

  it("never selects a side's card or its arrow", async () => {
    const { into, container, shown } = open({ defaultValue: validateTemplate({ ...DOC, settings: { ...DOC.settings, boundaryView: "summary" } }) });
    await into("orders");
    await waitFor(() => expect(shown("boundary::left")).toBeTruthy());
    fireEvent.keyDown(window, { key: "a", metaKey: true });
    const selected = () => [...container.querySelectorAll<HTMLElement>(".react-flow__node.selected")].map((el) => el.dataset.id);
    await waitFor(() => expect(selected()).toEqual(["cart", "price"]));
  });

  it("takes what is inside with ⌘A and Delete, and leaves the box joined on the level above", async () => {
    const { into, latest } = open();
    await into("orders");
    fireEvent.keyDown(window, { key: "a", metaKey: true });
    fireEvent.keyDown(window, { key: "Delete" });
    await waitFor(() => expect(latest()?.nodes.map((n) => n.id)).toEqual(["crm", "orders", "db", "mail"]));
    expect(latest().edges.map((e) => e.id)).toEqual(["leads", "keeps"]);
  });

  it("reads its lines out by the names at their ends", async () => {
    const { into, container } = open();
    await into("orders");
    const said = () => [...container.querySelectorAll(".react-flow__edge")].map((el) => el.getAttribute("aria-label"));
    await waitFor(() => expect(said()).toEqual(expect.arrayContaining(["Edge from Leads to Orders", "Edge from Orders to Order store"])));
  });

  it("draws in full a neighbour a tag filter finds, by its own tags or its rows', and dims the rest", async () => {
    const tagged = validateTemplate({
      ...DOC,
      nodes: DOC.nodes.map((n) => (n.id === "crm" ? { ...n, tags: ["pii"] } : n.id === "db" ? { ...n, kind: "table", fields: [{ id: "mail", name: "mail", type: "text", tags: ["pii"] }] } : n)),
      edges: [...DOC.edges, { id: "posts", source: "orders", target: "mail", label: "posts" }],
    });
    const { into, shown } = open({ defaultValue: tagged });
    await into("orders");
    const looks = () => ["crm", "db", "mail"].map((id) => shown(`ghost:${id}`)!.querySelector(".as-node")!.classList).map((c) => (c.contains("as-node--dimmed") ? "dimmed" : c.contains("as-ghost") ? "faint" : "full"));
    await waitFor(() => expect(looks()).toEqual(["faint", "faint", "faint"]));
    fireEvent.click(screen.getByRole("button", { name: /^View/ }));
    fireEvent.click(await screen.findByRole("checkbox", { name: /pii/ }));
    await waitFor(() => expect(looks()).toEqual(["full", "full", "dimmed"]));
  });

  it("opens, for a reader, a box with something round it or in it, and no other", async () => {
    const flat = validateTemplate({ ...DOC, nodes: DOC.nodes.filter((n) => !n.parentId), edges: DOC.edges.slice(0, 2) });
    const { into, shown } = open({ defaultValue: flat, readOnly: true });
    fireEvent.doubleClick(shown("mail")!.querySelector(".as-node")!);
    await new Promise((done) => setTimeout(done, 400));
    expect(shown("boundary:mail")).toBeNull();
    await into("orders");
    await waitFor(() => expect(shown("ghost:crm")).toBeTruthy());
    expect(await screen.findByText(/has no internals yet/)).toBeTruthy();
    expect(screen.queryByText(/Anything you add here/)).toBeNull();
  });
});

describe("the frame of a level", () => {
  it("is picked by its name and its edge, and edited as the box", async () => {
    const { into, latest, shown, container } = open();
    await into("orders");
    fireEvent.click(container.querySelector(".as-group__edge--right")!);
    const label = await screen.findByLabelText("Node label");
    expect(label).toHaveValue("Orders");
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Owning team…"), { target: { value: "Checkout" } });
    await waitFor(() => expect(latest()?.nodes.find((n) => n.id === "orders")?.team).toBe("Checkout"));
    // Still picked, for the next change.
    expect(shown("boundary:orders")).toHaveClass("selected");
    fireEvent.keyDown(window, { key: "Delete" });
    expect(await screen.findByText("Go out a level to delete Orders")).toBeInTheDocument();
    expect(latest().nodes).toHaveLength(DOC.nodes.length);
  });

  it("is named in place", async () => {
    const { into, latest, container } = open();
    await into("orders");
    fireEvent.doubleClick(container.querySelector(".as-group--boundary .as-group__label")!);
    const name = await screen.findByRole("textbox", { name: "Name" });
    fireEvent.change(name, { target: { value: "Ordering" } });
    fireEvent.keyDown(name, { key: "Enter" });
    await waitFor(() => expect(latest()?.nodes.find((n) => n.id === "orders")?.label).toBe("Ordering"));
    expect(latest().nodes.filter((n) => n.id !== "orders")).toEqual(DOC.nodes.filter((n) => n.id !== "orders"));
  });

  it("grows as things are added to it, and says nothing of that to the host", async () => {
    const { into, latest, shown, onChange } = open();
    await into("orders");
    const width = () => parseFloat(shown("boundary:orders")!.style.width) * parseFloat(shown("boundary:orders")!.style.height);
    const before = width();
    fireEvent.keyDown(window, { key: "n" });
    await waitFor(() => expect(latest()?.nodes).toHaveLength(DOC.nodes.length + 1));
    expect(latest().nodes.at(-1)).toMatchObject({ parentId: "orders" });
    await waitFor(() => expect(width()).toBeGreaterThan(before));
    await act(async () => new Promise((done) => window.setTimeout(done, 50)));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(latest().meta?.views).toBeUndefined();
  });

  it("holds the note about an empty box, beside whatever stands round it", async () => {
    const { into, side, shown } = open();
    await into("mail");
    expect(await screen.findByText(/has no internals yet/)).toBeInTheDocument();
    await side("Add technology", "New technology");
    await waitFor(() => expect(shown("boundary:mail")).toBeTruthy());
    expect(screen.getByText(/has no internals yet/)).toBeInTheDocument();
  });
});

describe("a line crossing a level", () => {
  it("is the line itself when it stands for one", async () => {
    const { into, latest, container } = open();
    await into("orders");
    await waitFor(() => expect(container.querySelector('.react-flow__edge[data-id="ghost:leads"]')).toBeTruthy());
    fireEvent.click(container.querySelector('.react-flow__edge[data-id="ghost:leads"]')!);
    fireEvent.change(await screen.findByLabelText("Edge label"), { target: { value: "new leads" } });
    await waitFor(() => expect(latest()?.edges.find((e) => e.id === "leads")?.label).toBe("new leads"));
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(container.querySelector('.react-flow__edge[data-id="ghost:leads"]')!);
    await screen.findByLabelText("Edge label");
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(latest().edges.map((e) => e.id)).toEqual(["keeps", "asks"]));
  });
});

describe("levelDrift", () => {
  const n = (id: string, x: number, extra: Partial<Node> = {}): Node => ({ id, position: { x, y: 0 }, width: 10, height: 10, data: {}, ...extra });
  const e = (id: string, data: object = {}): Edge => ({ id, source: "a", target: "b", data: { ...data } });
  const derived = { node: (x: Node) => x.id.startsWith("ghost:"), edge: (x: Edge) => x.id.startsWith("ghost:") };

  it("finds what the level places, and nothing it doesn't", () => {
    const now = { nodes: [n("a", 0), n("ghost:b", 5)], edges: [e("ghost:e", { label: "x", points: undefined })] };
    expect(levelDrift(now, { nodes: [n("a", 99), n("ghost:b", 5)], edges: [e("ghost:e", { label: "x" })] }, derived)).toBeNull();
    const drift = levelDrift(now, { nodes: [n("a", 99), n("ghost:b", 7)], edges: [e("ghost:e", { label: "y" })] }, derived);
    expect(drift).not.toBe("redraw");
    expect([...(drift as Exclude<typeof drift, "redraw" | null>).nodes.keys()]).toEqual(["ghost:b"]);
    expect([...(drift as Exclude<typeof drift, "redraw" | null>).edges.keys()]).toEqual(["ghost:e"]);
  });

  it("leaves the pointer what it holds, and draws again only once it lets go", () => {
    const held = { nodes: [n("ghost:b", 5, { dragging: true })], edges: [] };
    expect(levelDrift(held, { nodes: [n("ghost:b", 7)], edges: [] }, derived)).toBeNull();
    expect(levelDrift(held, { nodes: [n("ghost:b", 7), n("ghost:c", 1)], edges: [] }, derived)).toBeNull();
    expect(levelDrift({ nodes: [n("ghost:b", 5)], edges: [] }, { nodes: [n("ghost:c", 1)], edges: [] }, derived)).toBe("redraw");
  });
});

describe("a line straight out of its group", () => {
  const GROUPED = validateTemplate({
    version: 1,
    nodes: [
      node("g", "group", "Stack", 0, 0, { w: 240, h: 320 }),
      node("top", "service", "Top", 30, 50, { parentId: "g" }),
      node("low", "service", "Low", 30, 200, { parentId: "g" }),
      node("store", "database", "Store", 30, 500),
    ],
    edges: [
      { id: "out", source: "top", target: "store", label: "", style: "solid", color: "slate", points: [[-80, 200]] },
      { id: "in", source: "top", target: "low", label: "", style: "solid", color: "slate" },
    ],
  });

  it("is asked for by the end's menu, which takes away the corners that led it round", async () => {
    const { latest, container } = open({ defaultValue: GROUPED });
    await waitFor(() => expect(container.querySelector('.react-flow__edge[data-id="out"]')).toBeTruthy());
    fireEvent.click(container.querySelector('.react-flow__edge[data-id="out"]')!);
    fireEvent.click(await screen.findByRole("button", { name: /^Start anchor/ }));
    expect(screen.queryByRole("option", { name: /^end: straight/ })).toBeNull();
    fireEvent.click(await screen.findByRole("option", { name: "start: straight down, out of the group" }));
    await waitFor(() => expect(latest()?.edges[0]!.start).toEqual({ side: "bottom", through: true }));
    expect(latest().edges[0]!.points).toBeUndefined();
  });

  it("is asked for, and let go of, by the arrows of the right-click menu", async () => {
    const { latest, container } = open({ defaultValue: GROUPED });
    const menu = async (id: string) => {
      await waitFor(() => expect(container.querySelector(`.react-flow__edge[data-id="${id}"]`)).toBeTruthy());
      fireEvent.contextMenu(container.querySelector(`.react-flow__edge[data-id="${id}"]`)!, { clientX: 10, clientY: 10 });
      return screen.findByRole("menu");
    };
    expect(within(await menu("in")).queryByRole("group", { name: /^Straight out of/ })).toBeNull();
    fireEvent.click(within(await menu("out")).getByRole("menuitemcheckbox", { name: "Straight left" }));
    await waitFor(() => expect(latest()?.edges[0]!.start).toEqual({ side: "left", through: true }));
    const on = within(await menu("out")).getByRole("menuitemcheckbox", { name: "Straight left" });
    expect(on).toHaveAttribute("aria-checked", "true");
    fireEvent.click(on);
    await waitFor(() => expect(latest().edges[0]!.start).toEqual({ side: "left" }));
  });
});

describe("a level and the one above it", () => {
  const PLAIN = validateTemplate({ ...DOC, settings: undefined });
  const chip = () => screen.queryByRole("button", { name: /not shown$/ });
  const viewMenu = async () => {
    fireEvent.click(screen.getByRole("button", { name: /^View/ }));
    return within(await screen.findByRole("group", { name: "Boundary map" })).getByRole<HTMLInputElement>("checkbox", { name: "Infer from the level above" });
  };
  const pick = async (container: HTMLElement, id: string) => {
    await waitFor(() => expect(container.querySelector(`[data-id="${id}"]`)).toBeTruthy());
    fireEvent.click(container.querySelector(`[data-id="${id}"]`)!);
  };

  it("infers nothing until told to, by one setting and one undo step", async () => {
    const { into, latest, shown } = open({ defaultValue: PLAIN });
    await into("orders");
    expect(shown("ghost:crm")).toBeNull();
    expect(chip()!.textContent).toBe("2 not shown");
    const box = await viewMenu();
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    await waitFor(() => expect(shown("ghost:crm")).toBeTruthy());
    expect(latest().settings).toEqual({ inferBoundary: true });
    expect(chip()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(shown("ghost:crm")).toBeNull());
    expect(latest().settings).toBeUndefined();
  });

  it("offers a reader the sheet of the maps they see, by their own say on what those start from", async () => {
    const flat = validateTemplate({ version: 1, settings: { inferBoundary: true }, nodes: [{ id: "a", label: "A", kind: "service", x: 0, y: 0, w: 170, h: 76 }, { id: "b", label: "B", kind: "service", x: 400, y: 0, w: 170, h: 76 }], edges: [{ id: "ab", source: "a", target: "b", label: "asks", style: "solid", color: "slate" }] });
    open({ defaultValue: flat, readOnly: true });
    const files = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:sheet");
    const exportSheet = () => {
      fireEvent.click(screen.getByRole("button", { name: "Export" }));
      fireEvent.click(screen.getByRole("menuitem", { name: /^Boundary maps/ }));
    };
    exportSheet();
    await waitFor(() => expect(files).toHaveBeenCalledTimes(1));
    fireEvent.click(await viewMenu());
    exportSheet();
    expect(await screen.findByText(/no boundary maps, so there is nothing to export/)).toBeTruthy();
    expect(files).toHaveBeenCalledTimes(1);
    files.mockRestore();
  });

  it("brings in one of those left out, by name, or all", async () => {
    const { into, latest, shown } = open({ defaultValue: PLAIN });
    await into("orders");
    fireEvent.click(chip()!);
    fireEvent.click(within(screen.getByRole("group", { name: "On the level above" })).getByRole("button", { name: "Leads" }));
    await waitFor(() => expect(shown("ghost:crm")).toBeTruthy());
    expect(latest().meta!.views).toEqual({ orders: { shown: { "ghost:crm": true } } });
    expect(latest().edges).toEqual(PLAIN.edges);
    expect(chip()!.textContent).toBe("1 not shown");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(chip()!.textContent).toBe("2 not shown"));
    if (!screen.queryByRole("button", { name: "Show all" })) fireEvent.click(chip()!);
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    await waitFor(() => expect(shown("ghost:db")).toBeTruthy());
    expect(shown("ghost:crm")).toBeTruthy();
    expect(chip()).toBeNull();
  });

  it("hides one on this level alone, says so, and has it back", async () => {
    const { into, latest, shown, container } = open();
    await into("orders");
    await pick(container, "ghost:crm");
    fireEvent.click(await screen.findByRole("button", { name: "Hide on this level" }));
    await waitFor(() => expect(shown("ghost:crm")).toBeNull());
    expect(latest().edges).toEqual(DOC.edges);
    await screen.findByText(/^Leads hidden on this level only/);
    fireEvent.click(chip()!);
    fireEvent.click(within(screen.getByRole("group", { name: "Hidden here" })).getByRole("button", { name: "Leads" }));
    await waitFor(() => expect(shown("ghost:crm")).toBeTruthy());
    expect(latest().meta?.views).toBeUndefined();
  });

  it("says when a delete here goes for the level above too", async () => {
    const { into, latest, shown, container } = open();
    await into("orders");
    await pick(container, "ghost:crm");
    fireEvent.keyDown(window, { key: "Delete" });
    await waitFor(() => expect(shown("ghost:crm")).toBeNull());
    expect(latest().edges.some((e) => e.id === "leads")).toBe(false);
    await screen.findByText(/^Leads is no longer joined to Orders, on the level above too/);
  });

  it("has a reader's own say, and leaves the document as it was", async () => {
    let api: StudioHandle | null = null;
    const { into, onChange, shown } = open({ defaultValue: PLAIN, readOnly: true, ref: (h: StudioHandle | null) => void (api = h) } as Partial<ArchitectureStudioProps>);
    await into("orders");
    expect(chip()).toBeNull();
    const before = JSON.stringify(api!.getTemplate());
    fireEvent.click(await viewMenu());
    await waitFor(() => expect(shown("ghost:crm")).toBeTruthy());
    for (const name of ["Compact", "Summary", "Map"]) {
      fireEvent.click(within(screen.getByRole("group", { name: "Boundary map" })).getByRole("radio", { name: new RegExp(`^${name}`) }));
      await waitFor(() => expect(!!shown("boundary::left")).toBe(name === "Summary"));
      expect(JSON.stringify(api!.getTemplate())).toBe(before);
    }
    expect(onChange).not.toHaveBeenCalled();
  });

  it("edits, on the level above, a line drawn to something inside, and says where one deleted there went", async () => {
    const direct = validateTemplate({ ...DOC, edges: [{ ...DOC.edges[0]!, target: "cart" }, ...DOC.edges.slice(1)] });
    const { latest, container } = open({ defaultValue: direct });
    await pick(container, "collapsed:leads");
    expect(await screen.findByRole("button", { name: "Cart" })).toBeTruthy();
    fireEvent.change(await screen.findByLabelText("Edge label"), { target: { value: "sends" } });
    await waitFor(() => expect(latest()?.edges[0]).toMatchObject({ id: "leads", label: "sends", target: "orders", targetPart: "cart" }));
    fireEvent.change(screen.getByLabelText("Edge label"), { target: { value: "sends on" } });
    await waitFor(() => expect(latest().edges[0]).toMatchObject({ label: "sends on", targetPart: "cart" }));
    fireEvent.keyDown(window, { key: "Delete" });
    await waitFor(() => expect(latest().edges.some((e) => e.id === "leads")).toBe(false));
  });
});

describe("adding inside a box", () => {
  it("opens each ready to be named, clear of the ones before it", async () => {
    const bare = validateTemplate({ ...DOC, nodes: DOC.nodes.filter((n) => n.parentId !== "orders"), edges: DOC.edges.filter((e) => [e.source, e.target].every((id) => DOC.nodes.some((n) => n.id === id && n.parentId !== "orders"))) });
    const { into, latest } = open({ defaultValue: bare });
    await into("orders");
    fireEvent.click(await screen.findByRole("button", { name: "Add node" }));
    for (const [i, name] of ["Intake", "Tracking", "Returns"].entries()) {
      if (i) fireEvent.keyDown(window, { key: "n" });
      const input = await screen.findByRole("textbox", { name: "Name" });
      fireEvent.change(input, { target: { value: name } });
      fireEvent.keyDown(input, { key: "Enter" });
      await waitFor(() => expect(latest()?.nodes.some((n) => n.label === name)).toBe(true));
    }
    const inside = latest().nodes.filter((n) => n.parentId === "orders");
    expect(inside.map((n) => n.label)).toEqual(["Intake", "Tracking", "Returns"]);
    for (const a of inside) for (const b of inside) if (a !== b) expect(Math.abs(a.x - b.x) >= a.w || Math.abs(a.y - b.y) >= a.h).toBe(true);
  });

  it("finds the nearest room, and stays put when there is none near", () => {
    const want = { x: 0, y: 0, w: 100, h: 50 };
    expect(freeSpot(want, [])).toEqual({ x: 0, y: 0 });
    expect(freeSpot(want, [want])).toEqual({ x: 0, y: 90 });
    expect(freeSpot(want, [want, { ...want, y: 60 }])).toEqual({ x: 0, y: -90 });
    expect(freeSpot(want, [{ x: -5000, y: -5000, w: 10000, h: 10000 }])).toEqual({ x: 0, y: 0 });
  });
});

describe("what used to lose things on a level", () => {
  const nested = validateTemplate({
    ...DOC,
    zones: [{ id: "z1", label: "East", shape: "rect", x: -40, y: -40, w: 400, h: 300, providers: ["aws"], provider: "aws" }],
    nodes: [...DOC.nodes, node("core", "group", "Core", 260, 40, { parentId: "orders", w: 300, h: 200 }), node("in1", "service", "In one", 24, 48, { parentId: "core" })],
    edges: [...DOC.edges, { id: "uses", source: "cart", target: "in1", label: "uses", style: "solid", color: "slate" }],
  });

  it("ungroups a shut group and keeps what is in it", async () => {
    const { into, latest, shown, container } = open({ defaultValue: nested });
    await into("orders");
    await waitFor(() => expect(shown("core")).toBeTruthy());
    fireEvent.click(container.querySelector('[data-id="core"]')!);
    fireEvent.keyDown(window, { key: "g", metaKey: true, shiftKey: true });
    await waitFor(() => expect(latest()?.nodes.some((n) => n.id === "core")).toBe(false));
    expect(latest().nodes.find((n) => n.id === "in1")).toMatchObject({ parentId: "orders", label: "In one" });
    expect(latest().edges.map((e) => e.id)).toEqual(nested.edges.map((e) => e.id));
  });

  it("adds no zone there, and keeps those there are", async () => {
    const { into, onChange } = open({ defaultValue: nested });
    await into("orders");
    fireEvent.keyDown(window, { key: "z" });
    await screen.findByText(/^Zones go on the top level/);
    expect(onChange).not.toHaveBeenCalled();
  });
});
