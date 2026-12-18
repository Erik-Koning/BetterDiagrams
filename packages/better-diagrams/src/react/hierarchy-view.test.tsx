/**
 * @vitest-environment jsdom
 *
 * hierarchy-view.test.tsx — the level drawn as a hierarchy: the toolbar's
 * toggle, the two readings of a level, stepping in to what is a level down
 * or folded away, and that none of it edits the document.
 */
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ArchitectureStudio, type StudioHandle } from "./ArchitectureStudio";
import { HierarchyCanvas, actorKindsOf, hierarchyCellLines, hierarchyLeftOut, hierarchyLinkPath } from "./HierarchyCanvas";
import { createRegistry } from "./create-registry";
import { hierarchyView } from "../contract/hierarchy";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";
import { symbolsShown } from "../contract/legend";
import type { ExportContext } from "./registry-types";

afterEach(cleanup);

function mount(ui: React.ReactElement) {
  return render(ui, {
    container: Object.assign(document.body.appendChild(document.createElement("div")), {
      style: "width: 1200px; height: 800px",
    }),
  });
}

const node = (id: string, label: string, kind = "service", extra: Record<string, unknown> = {}) => ({ id, label, kind, x: 0, y: 0, ...extra });
const edge = (source: string, target: string) => ({ id: `${source}>${target}`, source, target });

/** A user, three layers, a card with a level of its own, a note and a stray box. */
const LAYERS: DiagramTemplate = validateTemplate({
  version: 1,
  meta: { title: "Layers" },
  nodes: [
    node("user", "User", "actor"),
    node("web", "Web App", "client", { icon: "window" }),
    node("api", "Public API"),
    node("store", "Store", "database"),
    node("rules", "Rules", "service", { parentId: "api" }),
    node("cache", "Cache", "database", { parentId: "api" }),
    node("note", "Reviewed in March", "text"),
    node("stray", "Old importer"),
  ],
  edges: [edge("user", "web"), edge("web", "api"), edge("api", "store"), edge("rules", "cache")],
});

/** Three services with thirty tables each: more than a level shows at once. */
const FAN: DiagramTemplate = validateTemplate({
  version: 1,
  nodes: [
    node("gw", "Gateway", "gateway"),
    ...[0, 1, 2].flatMap((s) => [node(`s${s}`, `Service ${s}`), ...Array.from({ length: 30 }, (_, t) => node(`s${s}t${t}`, `Table ${s}.${t}`, "database"))]),
  ],
  edges: [0, 1, 2].flatMap((s) => [edge("gw", `s${s}`), ...Array.from({ length: 30 }, (_, t) => edge(`s${s}`, `s${s}t${t}`))]),
});

const canvas = () => screen.queryByTestId("hierarchy-canvas");
/** The level's own cells: not what stands outside it, in grey. */
const cells = () => [...document.querySelectorAll(".as-hier__cell:not(.as-hier__cell--context) .as-hier__name")].map((el) => el.textContent);
const outside = () => [...document.querySelectorAll(".as-hier__cell--context .as-hier__name")].map((el) => el.textContent);
const toggle = () => screen.getByRole("button", { name: "Hierarchy" });
const press = (el: Element) => act(() => void fireEvent.click(el));
const key = (name: string) => act(() => void fireEvent.keyDown(window, { key: name }));

describe("the hierarchy view", () => {
  it("is a press away, shows a cell for each element that shapes the level, and edits nothing", () => {
    const onChange = vi.fn();
    const onViewChange = vi.fn();
    mount(<ArchitectureStudio defaultValue={LAYERS} welcome={false} onChange={onChange} onViewChange={onViewChange} />);
    expect(canvas()).toBeNull();
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
    onChange.mockClear();

    press(toggle());
    expect(canvas()).not.toBeNull();
    expect(toggle().getAttribute("aria-pressed")).toBe("true");
    expect(onViewChange).toHaveBeenLastCalledWith("hierarchy");
    expect(cells().sort()).toEqual(["Public API", "Store", "Web App"]);
    expect(document.querySelector(".as-hier__actor")?.textContent).toBe("User");
    // One line for each connection of the level.
    expect(document.querySelectorAll(".as-hier__link")).toHaveLength(3);
    // The diagram's own canvas stands down while the hierarchy has the room.
    expect(document.querySelector(".as-canvas--hierarchy")).not.toBeNull();

    press(toggle());
    expect(canvas()).toBeNull();
    expect(onViewChange).toHaveBeenLastCalledWith("diagram");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("says what a reading left out, and shows it when asked", () => {
    mount(<ArchitectureStudio defaultValue={LAYERS} welcome={false} defaultView="hierarchy" />);
    expect(canvas()).not.toBeNull();
    const note = document.querySelector(".as-hier__note")!;
    expect(note.textContent).toContain("1 not connected · 1 note");

    const showAll = screen.getAllByRole("button", { name: "Show all" });
    // On the toolbar beside the toggle, and on the note that says what is left out.
    expect(showAll).toHaveLength(2);
    press(showAll[0]);
    expect(cells()).toContain("Old importer");
    expect(cells()).toContain("Reviewed in March");
    expect(document.querySelectorAll(".as-hier__cell--loose")).toHaveLength(2);
    expect(document.querySelector(".as-hier__note")!.textContent).toContain("Showing everything on this level");

    press(screen.getByRole("button", { name: "Show less" }));
    expect(cells()).not.toContain("Old importer");
  });

  it("opens a card's own level from its badge, on the breadcrumbs the diagram uses, and Escape steps back", () => {
    const handle = createRef<StudioHandle>();
    mount(<ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} defaultView="hierarchy" />);
    press(screen.getByRole("button", { name: /Open Public API — 2 inside/ }));
    expect(handle.current!.getFocus()).toEqual(["api"]);
    expect(cells().sort()).toEqual(["Cache", "Rules"]);
    // What the card is between, in grey round a frame of it.
    expect(outside().sort()).toEqual(["Store", "Web App"]);
    expect(document.querySelector(".as-hier__frame--boundary")?.textContent).toBe("Public API");
    const crumbs = screen.getByRole("navigation", { name: "Diagram level" });
    expect(within(crumbs).getByText("Public API")).toBeTruthy();

    key("Escape");
    expect(handle.current!.getFocus()).toEqual([]);
    expect(cells()).toContain("Public API");
    // The view outlives the drill: still the hierarchy.
    expect(handle.current!.getView()).toBe("hierarchy");
  });

  it("folds a level too big to read, and steps into a fold and back out", () => {
    mount(<ArchitectureStudio defaultValue={FAN} welcome={false} defaultView="hierarchy" />);
    expect(cells().sort()).toEqual(["Gateway", "Service 0", "Service 1", "Service 2"]);
    expect(document.querySelector(".as-hier__note")!.textContent).toContain("90 folded away");

    press(screen.getByRole("button", { name: /Show what is under Service 1 — 30 more/ }));
    expect(cells()).toHaveLength(31);
    expect(cells()).toContain("Table 1.7");
    expect(cells()).not.toContain("Gateway");
    expect(outside()).toEqual(["Gateway"]);
    const crumbs = screen.getByRole("navigation", { name: "Diagram level" });
    expect(within(crumbs).getByText("Under Service 1")).toBeTruthy();

    key("Escape");
    expect(cells().sort()).toEqual(["Gateway", "Service 0", "Service 1", "Service 2"]);
    expect(screen.queryByRole("navigation", { name: "Diagram level" })).toBeNull();
  });

  it("finds an element in the hierarchy: into the fold it is under, and rings it until Escape", () => {
    const handle = createRef<StudioHandle>();
    mount(<ArchitectureStudio ref={handle} defaultValue={FAN} welcome={false} defaultView="hierarchy" />);
    act(() => handle.current!.navigateTo("s2t11"));
    expect(cells()).toContain("Table 2.11");
    expect(cells()).not.toContain("Gateway");
    expect(document.querySelector(".as-hier__cell--marked")?.textContent).toContain("Table 2.11");
    expect(handle.current!.getView()).toBe("hierarchy");
    key("Escape");
    expect(document.querySelector(".as-hier__cell--marked")).toBeNull();
    key("Escape");
    expect(cells().sort()).toEqual(["Gateway", "Service 0", "Service 1", "Service 2"]);
  });

  it("finds what this reading left out by showing everything, and what is a level down by opening it", () => {
    const handle = createRef<StudioHandle>();
    mount(<ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} defaultView="hierarchy" />);
    act(() => handle.current!.navigateTo("stray"));
    expect(document.querySelector(".as-hier__cell--marked")?.textContent).toContain("Old importer");
    expect(screen.getAllByRole("button", { name: "Show all" })[0].getAttribute("aria-pressed")).toBe("true");
    act(() => handle.current!.navigateTo("cache"));
    expect(handle.current!.getFocus()).toEqual(["api"]);
    expect(document.querySelector(".as-hier__cell--marked")?.textContent).toContain("Cache");
  });

  it("finds a search hit in the hierarchy rather than on the diagram behind it", () => {
    mount(<ArchitectureStudio defaultValue={FAN} welcome={false} defaultView="hierarchy" />);
    const search = screen.getByRole("textbox", { name: "Search nodes and fields" });
    act(() => void fireEvent.change(search, { target: { value: "Table 0.3" } }));
    act(() => void fireEvent.keyDown(search, { key: "Enter" }));
    expect(document.querySelector(".as-hier__cell--marked")?.textContent).toContain("Table 0.3");
  });

  it("puts away the controls that act on the diagram's own canvas", () => {
    const planned = validateTemplate({
      ...LAYERS,
      nodes: LAYERS.nodes.map((n) => (n.id === "store" ? { ...n, date: "2026-03-01" } : n)),
      paths: [{ id: "p", title: "Sign in", steps: ["web", "api", "store"] }],
    });
    mount(<ArchitectureStudio defaultValue={planned} welcome={false} />);
    expect(screen.queryByRole("button", { name: /^Paths/ })).not.toBeNull();
    expect(screen.queryByRole("button", { name: /Timeline/ })).not.toBeNull();
    press(toggle());
    expect(screen.queryByRole("button", { name: /^Paths/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Timeline/ })).toBeNull();
    press(toggle());
    expect(screen.queryByRole("button", { name: /^Paths/ })).not.toBeNull();
  });

  it("goes to an element outside the level that is double-clicked, in the hierarchy", () => {
    const handle = createRef<StudioHandle>();
    mount(<ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} defaultView="hierarchy" />);
    act(() => handle.current!.drillTo(["api"]));
    const web = [...document.querySelectorAll(".as-hier__cell--context")].find((el) => el.textContent?.includes("Web App"))!;
    expect(web.getAttribute("title")).toMatch(/Outside this level — this sends into it/);
    act(() => void fireEvent.doubleClick(web));
    expect(handle.current!.getFocus()).toEqual([]);
    expect(handle.current!.getView()).toBe("hierarchy");
    expect(document.querySelector(".as-hier__cell--marked")?.textContent).toContain("Web App");
  });

  it("goes back to the diagram at an element that is double-clicked", () => {
    const handle = createRef<StudioHandle>();
    mount(<ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} defaultView="hierarchy" />);
    const store = [...document.querySelectorAll(".as-hier__cell")].find((el) => el.textContent?.includes("Store"))!;
    act(() => void fireEvent.doubleClick(store));
    expect(handle.current!.getView()).toBe("diagram");
    expect(canvas()).toBeNull();
  });

  it("is the host's to set: a controlled view, the ref, and no toggle when its control is off", () => {
    const handle = createRef<StudioHandle>();
    const onViewChange = vi.fn();
    const { rerender } = mount(<ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} view="hierarchy" onViewChange={onViewChange} />);
    expect(canvas()).not.toBeNull();
    // Controlled: the press asks, and the view stays until the host answers.
    press(toggle());
    expect(onViewChange).toHaveBeenCalledWith("diagram");
    expect(canvas()).not.toBeNull();
    rerender(<ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} view="diagram" onViewChange={onViewChange} />);
    expect(canvas()).toBeNull();
    expect(handle.current!.getView()).toBe("diagram");
    cleanup();

    mount(<ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} controls={{ hierarchy: false }} />);
    expect(screen.queryByRole("button", { name: "Hierarchy" })).toBeNull();
    // Its own control: the View menu beside it stays.
    expect(screen.getByRole("button", { name: "View", exact: true } as never)).toBeTruthy();
    act(() => handle.current!.setView("hierarchy"));
    expect(handle.current!.getView()).toBe("hierarchy");
    expect(canvas()).not.toBeNull();
    // The reader can't change the reading or leave it: no Show all, and a double-click stays put.
    expect(screen.queryByRole("button", { name: "Show all" })).toBeNull();
    expect(document.querySelector(".as-hier__note")!.textContent).toContain("1 not connected · 1 note");
    const store = [...document.querySelectorAll(".as-hier__cell")].find((el) => el.textContent?.includes("Store"))!;
    act(() => void fireEvent.doubleClick(store));
    expect(handle.current!.getView()).toBe("hierarchy");
    cleanup();

    // The View controls off leave the Hierarchy button where it is.
    mount(<ArchitectureStudio defaultValue={LAYERS} welcome={false} controls={{ view: false }} />);
    expect(screen.queryByRole("button", { name: "View", exact: true } as never)).toBeNull();
    expect(toggle()).toBeTruthy();
  });

  it("lets the host start in Show all, hold it, and hear when it changes", () => {
    const handle = createRef<StudioHandle>();
    const onShowAll = vi.fn();
    mount(
      <ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} defaultView="hierarchy" defaultHierarchyShowAll onHierarchyShowAllChange={onShowAll} />,
    );
    expect(cells()).toContain("Old importer");
    expect(handle.current!.getHierarchyShowAll()).toBe(true);
    press(screen.getByRole("button", { name: "Show less" }));
    expect(onShowAll).toHaveBeenLastCalledWith(false);
    expect(cells()).not.toContain("Old importer");
    act(() => handle.current!.setHierarchyShowAll(true));
    expect(onShowAll).toHaveBeenLastCalledWith(true);
    expect(cells()).toContain("Old importer");
    cleanup();

    // Controlled: a press asks, and the reading stays until the host answers.
    onShowAll.mockClear();
    const held = (showAll: boolean) => (
      <ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} defaultView="hierarchy" hierarchyShowAll={showAll} onHierarchyShowAllChange={onShowAll} />
    );
    const { rerender } = mount(held(false));
    press(screen.getAllByRole("button", { name: "Show all" })[0]);
    expect(onShowAll).toHaveBeenCalledWith(true);
    expect(cells()).not.toContain("Old importer");
    rerender(held(true));
    expect(cells()).toContain("Old importer");
    expect(handle.current!.getHierarchyShowAll()).toBe(true);
    // A search that finds an element left out asks for everything, too.
    rerender(held(false));
    onShowAll.mockClear();
    act(() => handle.current!.navigateTo("stray"));
    expect(onShowAll).toHaveBeenCalledWith(true);
  });

  it("folds at the host's threshold, or never", () => {
    const { rerender } = mount(<ArchitectureStudio defaultValue={FAN} welcome={false} defaultView="hierarchy" hierarchyMaxCells={Infinity} />);
    expect(cells()).toHaveLength(94);
    expect(document.querySelector(".as-hier__note")).toBeNull();
    // Every branch folds alike, so all ninety tables go behind their services' ▾.
    rerender(<ArchitectureStudio defaultValue={FAN} welcome={false} defaultView="hierarchy" hierarchyMaxCells={93} />);
    expect(cells()).toHaveLength(4);
    expect(document.querySelector(".as-hier__note")!.textContent).toContain("90 folded away");
  });

  it("gives way to Compare, which has the canvas while it is on", () => {
    mount(<ArchitectureStudio defaultValue={LAYERS} welcome={false} defaultView="hierarchy" diffBase={LAYERS} />);
    expect(canvas()).toBeNull();
    expect(screen.queryByRole("button", { name: "Hierarchy" })).toBeNull();
  });

  it("doesn't let a key edit what the view isn't showing", () => {
    const handle = createRef<StudioHandle>();
    const onChange = vi.fn();
    mount(<ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} onChange={onChange} />);
    act(() => handle.current!.select({ nodes: ["store"] }));
    act(() => handle.current!.setView("hierarchy"));
    onChange.mockClear();
    // The pointer is over the editor, so the key is the editor's to answer.
    act(() => void fireEvent.pointerMove(document.querySelector(".as-root")!));
    key("Delete");
    key("Backspace");
    expect(onChange).not.toHaveBeenCalled();
    expect(handle.current!.getTemplate().nodes.some((n) => n.id === "store")).toBe(true);
  });
});

describe("editing from the hierarchy", () => {
  const cell = (name: string) => [...document.querySelectorAll(".as-hier__cell")].find((el) => el.querySelector(".as-hier__name")?.textContent === name)!;
  const picked = () => document.querySelector(".as-hier__cell--selected .as-hier__name")?.textContent ?? null;
  const studio = (props: Partial<React.ComponentProps<typeof ArchitectureStudio>> = {}) => {
    const handle = createRef<StudioHandle>();
    const onChange = vi.fn();
    mount(<ArchitectureStudio ref={handle} defaultValue={LAYERS} welcome={false} defaultView="hierarchy" onChange={onChange} {...props} />);
    onChange.mockClear();
    return { handle, onChange, doc: () => handle.current!.getTemplate() };
  };

  it("picks a box with one press — the editor's selection — and Escape drops it", () => {
    const { handle } = studio();
    press(cell("Public API"));
    expect(picked()).toBe("Public API");
    expect(handle.current!.getSelection().nodes).toEqual(["api"]);
    press(cell("Store"));
    expect(picked()).toBe("Store");
    key("Escape");
    expect(picked()).toBeNull();
    expect(handle.current!.getSelection().nodes).toEqual([]);
  });

  it("adds a box below a picked one, wired from it, picked and open for its name — and one ⌘Z takes it back", async () => {
    const { handle, onChange, doc } = studio();
    press(cell("Store"));
    press(screen.getByRole("button", { name: /Add a box below Store/ }));
    const added = doc().nodes.find((n) => !LAYERS.nodes.some((m) => m.id === n.id))!;
    expect(added).toBeDefined();
    expect(doc().edges.some((e) => e.source === "store" && e.target === added.id)).toBe(true);
    expect(onChange).toHaveBeenCalled();
    expect(handle.current!.getSelection().nodes).toEqual([added.id]);

    const field = screen.getByRole("textbox", { name: "Name" });
    act(() => void fireEvent.change(field, { target: { value: "Archive" } }));
    act(() => void fireEvent.keyDown(field, { key: "Enter" }));
    expect(doc().nodes.find((n) => n.id === added.id)?.label).toBe("Archive");
    expect(cells()).toContain("Archive");

    act(() => void fireEvent.keyDown(window, { key: "z", metaKey: true }));
    act(() => void fireEvent.keyDown(window, { key: "z", metaKey: true }));
    expect(doc().nodes.some((n) => n.id === added.id)).toBe(false);
    expect(handle.current!.getSelection().nodes).toEqual([]);
  });

  it("adds a box above a picked one: one that leads into it", () => {
    const { doc } = studio();
    press(cell("Store"));
    press(screen.getByRole("button", { name: /Add a box above Store/ }));
    const added = doc().nodes.find((n) => !LAYERS.nodes.some((m) => m.id === n.id))!;
    expect(doc().edges.some((e) => e.source === added.id && e.target === "store")).toBe(true);
  });

  it("shows a box it adds that the fold or level would hide, and opens it for its name", () => {
    const fan = (more: Partial<React.ComponentProps<typeof ArchitectureStudio>> = {}) => {
      const handle = createRef<StudioHandle>();
      mount(<ArchitectureStudio ref={handle} defaultValue={FAN} welcome={false} defaultView="hierarchy" {...more} />);
      const added = () => handle.current!.getTemplate().nodes.find((n) => !FAN.nodes.some((m) => m.id === n.id))!;
      return { added };
    };
    /** The name field open on the new box, drawn as one of the level's own cells — not in grey outside it. */
    const expectNaming = (label: string) => {
      const field = screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement;
      expect(field.value).toBe(label);
      const drawn = field.closest(".as-hier__cell");
      expect(drawn).not.toBeNull();
      expect(drawn!.classList.contains("as-hier__cell--context")).toBe(false);
    };
    // Above a box inside a fold: the new box leads into it from outside the fold.
    const inFold = fan();
    press(screen.getByRole("button", { name: /Show what is under Service 1 — 30 more/ }));
    press(cell("Table 1.7"));
    press(screen.getByRole("button", { name: /Add a box above Table 1.7/ }));
    expectNaming(inFold.added().label);
    cleanup();
    // Below a box whose level is folded: it would be folded away with the rest.
    const below = fan();
    press(cell("Service 0"));
    press(screen.getByRole("button", { name: /Add a box below Service 0/ }));
    expectNaming(below.added().label);
  });

  it("offers no + on a line into a card's inside, which no box can go into from here", () => {
    const carded = validateTemplate({
      version: 1,
      nodes: [node("a", "A"), node("c", "Card"), node("x", "X", "service", { parentId: "c" }), node("b", "B")],
      edges: [edge("a", "x"), edge("a", "b")],
    });
    mount(<ArchitectureStudio defaultValue={carded} welcome={false} defaultView="hierarchy" />);
    expect(screen.queryByRole("button", { name: "Add a box on the line from A to Card" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add a box on the line from A to B" })).toBeTruthy();
  });

  it("sets a box into a line from the + on it", () => {
    const { doc } = studio();
    press(screen.getByRole("button", { name: "Add a box on the line from Public API to Store" }));
    const added = doc().nodes.find((n) => !LAYERS.nodes.some((m) => m.id === n.id))!;
    expect(added.kind).toBe("service");
    const ends = doc().edges.map((e) => `${e.source}>${e.target}`);
    expect(ends).toContain(`api>${added.id}`);
    expect(ends).toContain(`${added.id}>store`);
    expect(ends).not.toContain("api>store");
    expect(screen.getByRole("textbox", { name: "Name" })).toBeTruthy();
  });

  it("renames the picked box with F2, as on the canvas", () => {
    const { doc } = studio();
    press(cell("Store"));
    key("F2");
    const field = screen.getByRole("textbox", { name: "Name" });
    act(() => void fireEvent.change(field, { target: { value: "Ledger" } }));
    act(() => void fireEvent.keyDown(field, { key: "Enter" }));
    expect(doc().nodes.find((n) => n.id === "store")?.label).toBe("Ledger");
  });

  it("only picks, read-only: no box to add and no line to set one into", () => {
    const { onChange } = studio({ readOnly: true });
    press(cell("Store"));
    expect(picked()).toBe("Store");
    expect(screen.queryByRole("button", { name: /Add a box/ })).toBeNull();
    key("F2");
    expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("exporting from the hierarchy", () => {
  /** Two exporters of the whole document: a page that draws it, and a file that stores it. */
  function exporting(props: Partial<React.ComponentProps<typeof ArchitectureStudio>> = {}) {
    const seen: Record<string, ExportContext> = {};
    const run = (key: string) => (ctx: ExportContext) => void (seen[key] = ctx);
    const ref = createRef<StudioHandle>();
    mount(
      <ArchitectureStudio
        ref={ref}
        defaultValue={LAYERS}
        registry={{
          exporters: {
            page: { label: "Page", fullDocument: true, dressed: true, run: run("page") },
            file: { label: "File", fullDocument: true, run: run("file") },
          },
        }}
        {...props}
      />,
    );
    return { ref, seen };
  }

  it("tells an exporter which way the screen draws the level", async () => {
    const { ref, seen } = exporting();
    await act(() => ref.current!.exportAs("page", { download: false }));
    expect(seen.page!.view).toBe("diagram");
    await press(toggle());
    await act(() => ref.current!.exportAs("page", { download: false }));
    expect(seen.page!.view).toBe("hierarchy");
    expect(seen.page!.hierarchy).toBeUndefined();
  });

  it("says the hierarchy is off where the host has switched it off", async () => {
    const { ref, seen } = exporting({ controls: { hierarchy: false } });
    await act(() => ref.current!.exportAs("page", { download: false }));
    expect(seen.page!.hierarchy).toBe(false);
  });

  it("dresses a page of the whole document as the screen is dressed, and never a stored file", async () => {
    const { ref, seen } = exporting({ legend: "symbols" });
    await act(() => ref.current!.exportAs("page", { download: false }));
    await act(() => ref.current!.exportAs("file", { download: false }));
    expect(symbolsShown(seen.page!.template.settings)).toBe(true);
    expect(symbolsShown(seen.file!.template.settings)).toBe(false);
  });
});

describe("HierarchyCanvas on its own", () => {
  it("draws a view with the built-in registry, with nothing to press where nothing was asked for", () => {
    mount(<HierarchyCanvas view={hierarchyView(LAYERS)} />);
    expect(cells().sort()).toEqual(["Public API", "Store", "Web App"]);
    // No way in was given, so no badge offers one.
    expect(screen.queryByRole("button", { name: /Open Public API/ })).toBeNull();
    expect(document.querySelector(".as-hier__cell--pressable")).toBeNull();
    expect(document.querySelector(".as-hier__notebtn")).toBeNull();
    // Nor a box to add, a line to set one into, or a pick.
    press(document.querySelector(".as-hier__cell")!);
    expect(screen.queryByRole("button", { name: /Add a box/ })).toBeNull();
    expect(document.querySelector(".as-hier__cell--selected")).toBeNull();
  });

  it("draws a group as a frame with its name, under what it holds", () => {
    const grouped = validateTemplate({
      version: 1,
      nodes: [node("core", "Core", "group", { w: 500, h: 300 }), node("a", "A", "service", { parentId: "core" }), node("b", "B", "service", { parentId: "core" })],
      edges: [edge("a", "b")],
    });
    mount(<HierarchyCanvas view={hierarchyView(grouped)} />);
    expect(document.querySelector(".as-hier__framename")?.textContent).toBe("Core");
    expect(cells().sort()).toEqual(["A", "B"]);
  });

  it("opens a cell's name where the host says, and hands back the name typed", () => {
    const onRename = vi.fn();
    const onRenamingChange = vi.fn();
    mount(<HierarchyCanvas view={hierarchyView(LAYERS)} onRename={onRename} renamingId="store" onRenamingChange={onRenamingChange} />);
    const field = screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement;
    expect(field.value).toBe("Store");
    act(() => void fireEvent.change(field, { target: { value: "Orders store" } }));
    act(() => void fireEvent.keyDown(field, { key: "Enter" }));
    expect(onRename).toHaveBeenCalledWith("store", "Orders store");
    expect(onRenamingChange).toHaveBeenCalledWith(null);
  });

  it("says so when a level has nothing to lay out", () => {
    mount(<HierarchyCanvas view={hierarchyView(validateTemplate({ version: 1, nodes: [], edges: [] }))} />);
    expect(document.querySelector(".as-hier__empty")?.textContent).toContain("Nothing on this level");
  });
});

describe("the hierarchy view's helpers", () => {
  it("takes a registry's person-shaped kinds for people", () => {
    expect(actorKindsOf(createRegistry())).toEqual(["actor"]);
    const custom = createRegistry({
      nodeKinds: { auditor: { label: "Auditor", fill: "#000000", accent: "#ffffff", text: "#ffffff", icon: "user", shape: "person" } },
    });
    expect(actorKindsOf(custom).sort()).toEqual(["actor", "auditor"]);
  });

  it("draws a line straight, bent with rounded corners, or bowed", () => {
    expect(hierarchyLinkPath({ points: [[10, 0], [10, 28]] })).toBe("M10,0 L10,28");
    const bent = hierarchyLinkPath({ points: [[0, 10], [20, 10], [20, 50], [40, 50]] });
    expect(bent.startsWith("M0,10 L12,10 Q20,10 20,18")).toBe(true);
    expect(bent.endsWith("L40,50")).toBe(true);
    expect(hierarchyLinkPath({ points: [[0, 0], [30, 10], [60, 0]], curve: true })).toBe("M0,0 Q30,10 60,0");
    expect(hierarchyLinkPath({ points: [[0, 0]] })).toBe("");
  });

  it("wraps a name onto the lines its cell is tall enough for, keeping one for a description", () => {
    // A plain cell (56 high) holds two lines of name, or one and a line of description.
    expect(hierarchyCellLines(56, false, "Check if extra insurance is necessary", "", 200).name).toBe(2);
    expect(hierarchyCellLines(56, false, "Check if extra insurance is necessary", "Ask the carrier", 200)).toEqual({ name: 1, desc: 1 });
    // A cell grown tall gives the name its lines and the description what the name leaves.
    const tall = hierarchyCellLines(250, true, "Assign a carrier and prepare paperwork", "Pick the cheapest quote and print the forms", 120);
    expect(tall.name).toBeGreaterThan(5);
    expect(tall.desc).toBeGreaterThan(3);
    expect(hierarchyCellLines(250, true, "A very long name ".repeat(20), "d", 120).desc).toBeGreaterThanOrEqual(1);
    // Never less than a line, however little room there is.
    expect(hierarchyCellLines(10, false, "x", "", 50)).toEqual({ name: 1, desc: 0 });
  });

  it("puts what was left out into words, and nothing when nothing was", () => {
    expect(hierarchyLeftOut({ hidden: { notes: [], unconnected: [], folded: 0, edges: [], outside: [] } })).toBeNull();
    expect(hierarchyLeftOut({ hidden: { notes: ["n"], unconnected: ["a", "b"], folded: 12, edges: ["e"], outside: [] } })).toBe(
      "12 folded away · 2 not connected · 1 note · 1 line",
    );
  });
});
