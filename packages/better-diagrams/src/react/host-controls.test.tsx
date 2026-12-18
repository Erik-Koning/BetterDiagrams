/**
 * @vitest-environment jsdom
 *
 * host-controls.test.tsx — what a host product decides about the editor it
 * embeds: its own light or dark, a theme for each, which of the editor's
 * controls it shows, and the toolbar's actions run from its own buttons.
 */
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ArchitectureStudio, type StudioHandle } from "./ArchitectureStudio";
import { SequenceStudio, type SequenceStudioHandle } from "./sequence/SequenceStudio";
import { DARK_THEME, LIGHT_THEME } from "./theme";
import { STUDIO_CONTROLS, resolveControls } from "./controls";
import { validateTemplate } from "../contract/schema";
import { EXAMPLE_SEQUENCE, validateSequence } from "../contract/sequence";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mount(ui: React.ReactElement) {
  return render(ui, {
    container: Object.assign(document.body.appendChild(document.createElement("div")), {
      style: "width: 1200px; height: 800px",
    }),
  });
}

const DIAGRAM = validateTemplate({
  version: 1,
  nodes: [
    { id: "a", label: "A", kind: "service", x: 0, y: 0 },
    { id: "b", label: "B", kind: "database", x: 300, y: 0 },
  ],
  edges: [{ id: "e", source: "a", target: "b" }],
});
const SEQUENCE = validateSequence(EXAMPLE_SEQUENCE);

const studios = {
  architecture: (props: Record<string, unknown>) => <ArchitectureStudio defaultValue={DIAGRAM} welcome={false} {...props} />,
  sequence: (props: Record<string, unknown>) => <SequenceStudio defaultValue={SEQUENCE} welcome={false} {...props} />,
};

const root = (container: HTMLElement) => container.querySelector(".as-root") as HTMLElement;
const token = (container: HTMLElement, name: string) => root(container).style.getPropertyValue(name);

/** A `matchMedia` whose answer to "does the system prefer dark?" the test changes. */
function stubSystem(dark: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    matches: dark,
    media: "(prefers-color-scheme: dark)",
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  };
  vi.stubGlobal(
    "matchMedia",
    vi.fn((media: string) => (media === query.media ? query : { matches: false, media, addEventListener() {}, removeEventListener() {} })),
  );
  return {
    asked: () => (window.matchMedia as unknown as ReturnType<typeof vi.fn>).mock.calls.some(([m]) => m === query.media),
    set(next: boolean) {
      query.matches = next;
      act(() => listeners.forEach((fn) => fn()));
    },
  };
}

describe.each(Object.entries(studios))("%s studio: the host's colour scheme", (_, studio) => {
  it("is the whole light or dark look from the mode alone", () => {
    const light = mount(studio({ colorScheme: "light" }));
    expect(root(light.container).getAttribute("data-color-scheme")).toBe("light");
    expect(token(light.container, "--as-bg")).toBe(LIGHT_THEME.bg);
    light.unmount();
    const dark = mount(studio({ colorScheme: "dark" }));
    expect(root(dark.container).getAttribute("data-color-scheme")).toBe("dark");
    expect(token(dark.container, "--as-bg")).toBe(DARK_THEME.bg);
  });

  it("flips when the host's mode does, with the host's own colours for each", () => {
    const theme = { light: { accent: "#0f62fe" }, dark: { accent: "#78a9ff" } };
    const view = mount(studio({ colorScheme: "light", theme }));
    expect(token(view.container, "--as-accent")).toBe("#0f62fe");
    expect(token(view.container, "--as-text")).toBe(LIGHT_THEME.text);
    view.rerender(studio({ colorScheme: "dark", theme }));
    expect(token(view.container, "--as-accent")).toBe("#78a9ff");
    expect(token(view.container, "--as-text")).toBe(DARK_THEME.text);
    expect(root(view.container).getAttribute("data-color-scheme")).toBe("dark");
  });

  it("never looks at the system setting unless it is asked to", () => {
    const system = stubSystem(false);
    mount(studio({}));
    mount(studio({ colorScheme: "dark" }));
    mount(studio({ theme: LIGHT_THEME }));
    expect(system.asked()).toBe(false);
  });

  it("follows the system setting, live, when asked", () => {
    const system = stubSystem(true);
    const { container } = mount(studio({ colorScheme: "system" }));
    expect(root(container).getAttribute("data-color-scheme")).toBe("dark");
    system.set(false);
    expect(root(container).getAttribute("data-color-scheme")).toBe("light");
    expect(token(container, "--as-bg")).toBe(LIGHT_THEME.bg);
  });

  it("changes nothing for a host that passes neither", () => {
    const { container } = mount(studio({ theme: { accent: "#f59e0b" } }));
    expect(root(container).getAttribute("data-color-scheme")).toBe("dark");
    expect(token(container, "--as-accent")).toBe("#f59e0b");
    // Only the host's token is set inline; the rest is the stylesheet's.
    expect(token(container, "--as-bg")).toBe("");
  });
});

describe("resolveControls", () => {
  it("shows everything unless told otherwise", () => {
    for (const input of [undefined, null, true, {}, "none" as unknown as boolean]) {
      expect(Object.values(resolveControls(input)).every(Boolean)).toBe(true);
    }
    expect(Object.keys(resolveControls(undefined))).toEqual([...STUDIO_CONTROLS]);
  });

  it("hides everything for false, and only what is named for an object", () => {
    expect(Object.values(resolveControls(false)).some(Boolean)).toBe(false);
    const some = resolveControls({ export: false, import: false, save: true });
    expect(some.export).toBe(false);
    expect(some.import).toBe(false);
    expect(some.save).toBe(true);
    expect(some.toolbar).toBe(true);
  });

  it("answers the same object while nothing is hidden", () => {
    expect(resolveControls({})).toBe(resolveControls(undefined));
  });
});

describe.each(Object.entries(studios))("%s studio: the controls a host shows", (_, studio) => {
  it("shows them all by default", () => {
    const { container } = mount(studio({ onSave: vi.fn() }));
    expect(container.querySelector(".as-toolbar")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Export/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Import/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Save/ })).toBeInTheDocument();
    expect(container.querySelector(".react-flow__controls")).toBeInTheDocument();
  });

  it("leaves out the ones named false and keeps the rest", () => {
    const { container } = mount(
      studio({ onSave: vi.fn(), controls: { export: false, import: false, history: false, save: false, canvasControls: false, brand: false } }),
    );
    expect(screen.queryByRole("button", { name: /^Export/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Import/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
    expect(container.querySelector(".react-flow__controls")).toBeNull();
    expect(container.querySelector(".as-brand")).toBeNull();
    expect(screen.getByRole("button", { name: /^View/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fit" })).toBeInTheDocument();
  });

  it("is the canvas alone for controls={false}", () => {
    const { container } = mount(studio({ onSave: vi.fn(), controls: false }));
    expect(container.querySelector(".as-toolbar")).toBeNull();
    expect(container.querySelector(".react-flow__controls")).toBeNull();
    expect(container.querySelector(".react-flow")).toBeInTheDocument();
  });

  it("still saves on ⌘S when the host draws its own Save button", () => {
    const onSave = vi.fn();
    mount(studio({ onSave, controls: { save: false } }));
    fireEvent.keyDown(window, { key: "s", metaKey: true });
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

describe("architecture studio: what a control took with it", () => {
  it("hides the editor's menus one at a time", () => {
    mount(<ArchitectureStudio defaultValue={DIAGRAM} welcome={false} controls={{ insert: false, checks: false, search: false, zoom: false, tools: false }} />);
    expect(screen.queryByRole("button", { name: /^Insert/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Checks/ })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Search nodes and fields" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Fit" })).toBeNull();
    expect(screen.getByRole("button", { name: /^Arrange/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^View/ })).toBeInTheDocument();
  });

  it("does not open over a blank document when the host offers no import", () => {
    const blank = validateTemplate({ version: 1, nodes: [], edges: [] });
    const withImport = mount(<ArchitectureStudio defaultValue={blank} />);
    expect(withImport.container.querySelector(".as-welcome, [role='dialog']")).toBeInTheDocument();
    withImport.unmount();
    const without = mount(<ArchitectureStudio defaultValue={blank} controls={{ import: false }} />);
    expect(without.container.querySelector(".as-welcome, [role='dialog']")).toBeNull();
  });

  it("closes the sequence editor's welcome when the host takes import away", () => {
    const blank = validateSequence({ version: 1, participants: [], messages: [] });
    const { container, rerender } = mount(<SequenceStudio defaultValue={blank} />);
    expect(container.querySelector(".as-welcome, [role='dialog']")).toBeInTheDocument();
    rerender(<SequenceStudio defaultValue={blank} controls={{ import: false }} />);
    expect(container.querySelector(".as-welcome, [role='dialog']")).toBeNull();
  });

  it("leaves a right-click on a box to the browser without its menu", () => {
    const withMenu = mount(<ArchitectureStudio defaultValue={DIAGRAM} welcome={false} />);
    const click = (container: HTMLElement) => {
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      (container.querySelector(".react-flow__node") as HTMLElement).dispatchEvent(event);
      return event;
    };
    let event!: MouseEvent;
    act(() => void (event = click(withMenu.container)));
    expect(event.defaultPrevented).toBe(true);
    expect(withMenu.container.querySelector(".as-context")).toBeInTheDocument();
    withMenu.unmount();

    const without = mount(<ArchitectureStudio defaultValue={DIAGRAM} welcome={false} controls={{ contextMenu: false }} />);
    act(() => void (event = click(without.container)));
    expect(event.defaultPrevented).toBe(false);
    expect(without.container.querySelector(".as-context")).toBeNull();
  });
});

describe("StudioHandle: the toolbar's actions from a host's own buttons", () => {
  it("exports by format and hands the file back when asked not to download", async () => {
    const ref = createRef<StudioHandle>();
    mount(<ArchitectureStudio ref={ref} defaultValue={DIAGRAM} welcome={false} controls={false} filename="orders" />);
    const result = await act(() => ref.current!.exportAs("template", { download: false }));
    expect(result?.filename).toBe("orders.template.json");
    const doc = JSON.parse(await result!.blob.text());
    expect(doc.nodes.map((n: { id: string }) => n.id)).toEqual(["a", "b"]);
  });

  it("rejects a format nothing exports", async () => {
    const ref = createRef<StudioHandle>();
    mount(<ArchitectureStudio ref={ref} defaultValue={DIAGRAM} welcome={false} />);
    await expect(ref.current!.exportAs("nope")).rejects.toThrow('There is no "nope" exporter');
  });

  it("saves through onSave", async () => {
    const ref = createRef<StudioHandle>();
    const onSave = vi.fn();
    mount(<ArchitectureStudio ref={ref} defaultValue={DIAGRAM} welcome={false} controls={{ save: false }} onSave={onSave} />);
    await act(() => ref.current!.save());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0].nodes).toHaveLength(2);
  });

  it("reads a file in, into an empty diagram, without asking", async () => {
    const ref = createRef<StudioHandle>();
    const onChange = vi.fn();
    const blank = validateTemplate({ version: 1, nodes: [], edges: [] });
    mount(<ArchitectureStudio ref={ref} defaultValue={blank} welcome={false} controls={{ import: false }} onChange={onChange} />);
    const file = new File([JSON.stringify(DIAGRAM)], "orders.json", { type: "application/json" });
    await act(async () => {
      ref.current!.importFile(file);
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(ref.current!.getTemplate().nodes.map((n) => n.id)).toEqual(["a", "b"]);
  });
});

describe("a hidden control leaves nothing half-working behind", () => {
  const TABLES = validateTemplate({
    version: 1,
    nodes: [
      { id: "orders", label: "Orders", kind: "table", x: 0, y: 0, fields: [{ id: "id", name: "id", type: "uuid", key: "pk" }] },
    ],
    edges: [],
  });
  const row = (container: HTMLElement) => container.querySelector(".as-node__field") as HTMLElement;

  it("leaves a table's rows inert when there is no menu for them to open", () => {
    const withMenu = mount(<ArchitectureStudio defaultValue={TABLES} welcome={false} />);
    expect(row(withMenu.container).getAttribute("role")).toBe("button");
    withMenu.unmount();

    const without = mount(<ArchitectureStudio defaultValue={TABLES} welcome={false} controls={{ contextMenu: false }} />);
    const field = row(without.container);
    // Not a button that does nothing, and not held back from dragging the table.
    expect(field.getAttribute("role")).toBeNull();
    expect(field.className).not.toContain("nodrag");
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    act(() => void field.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(false);
    expect(without.container.querySelector(".as-context")).toBeNull();
  });

  it("shows no hint line and no shortcuts sheet with controls={false}, in either editor", () => {
    for (const studio of Object.values(studios)) {
      const shown = mount(studio({}));
      expect(shown.container.querySelector(".as-hint")).toBeInTheDocument();
      fireEvent.keyDown(window, { key: "?" });
      expect(shown.container.querySelector(".as-shortcuts")).toBeInTheDocument();
      shown.unmount();

      const bare = mount(studio({ controls: false }));
      expect(bare.container.querySelector(".as-hint")).toBeNull();
      fireEvent.keyDown(window, { key: "?" });
      expect(bare.container.querySelector(".as-shortcuts")).toBeNull();
      bare.unmount();
    }
  });

  it("leaves ⌘K to the host page when there is no search box to go to", () => {
    const press = () => {
      const event = new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true, cancelable: true });
      act(() => void window.dispatchEvent(event));
      return event.defaultPrevented;
    };
    const shown = mount(<ArchitectureStudio defaultValue={DIAGRAM} welcome={false} />);
    expect(press()).toBe(true);
    shown.unmount();
    mount(<ArchitectureStudio defaultValue={DIAGRAM} welcome={false} controls={{ search: false }} />);
    expect(press()).toBe(false);
  });

  it("never opens the AI panel a host switched off: a failed save says so in the error bar", async () => {
    const ref = createRef<StudioHandle>();
    const { container } = mount(
      <ArchitectureStudio
        ref={ref}
        defaultValue={DIAGRAM}
        welcome={false}
        controls={{ ai: false }}
        generate={async () => DIAGRAM}
        onSave={async () => {
          throw new Error("disk full");
        }}
      />,
    );
    expect(await act(() => ref.current!.save())).toBe(false);
    expect(container.querySelector(".as-panel--ai")).toBeNull();
    expect(container.querySelector(".as-errorbar")?.textContent).toContain("Save failed: disk full");
  });

  it("takes the zoom buttons off Compare's canvas too", () => {
    const base = validateTemplate({ version: 1, nodes: [{ id: "a", label: "A", kind: "service", x: 0, y: 0 }], edges: [] });
    const shown = mount(<ArchitectureStudio defaultValue={DIAGRAM} welcome={false} diffBase={base} />);
    expect(shown.container.querySelector(".react-flow__controls")).toBeInTheDocument();
    shown.unmount();
    const bare = mount(<ArchitectureStudio defaultValue={DIAGRAM} welcome={false} diffBase={base} controls={false} />);
    expect(bare.container.querySelector(".react-flow__controls")).toBeNull();
  });

  it("closes the welcome screen when the host takes import away while it is up", () => {
    const blank = validateTemplate({ version: 1, nodes: [], edges: [] });
    const { container, rerender } = mount(<ArchitectureStudio defaultValue={blank} />);
    expect(container.querySelector(".as-welcome, [role='dialog']")).toBeInTheDocument();
    rerender(<ArchitectureStudio defaultValue={blank} controls={{ import: false }} />);
    expect(container.querySelector(".as-welcome, [role='dialog']")).toBeNull();
  });
});

describe("the ref, straight after an edit", () => {
  const withC = (doc: typeof DIAGRAM) =>
    validateTemplate({ ...doc, nodes: [...doc.nodes, { id: "c", label: "C", kind: "queue", x: 600, y: 0 }] });

  it("saves and exports the document as it stands, not as the last render saw it", async () => {
    const ref = createRef<StudioHandle>();
    const onSave = vi.fn();
    mount(<ArchitectureStudio ref={ref} defaultValue={DIAGRAM} welcome={false} controls={false} onSave={onSave} />);
    let saved!: boolean;
    let exported!: Awaited<ReturnType<StudioHandle["exportAs"]>>;
    await act(async () => {
      ref.current!.update(withC);
      // Same tick: nothing has rendered since the update.
      const saving = ref.current!.save();
      const exporting = ref.current!.exportAs("template", { download: false });
      saved = await saving;
      exported = await exporting;
    });
    expect(saved).toBe(true);
    expect(onSave.mock.calls[0][0].nodes.map((n: { id: string }) => n.id)).toEqual(["a", "b", "c"]);
    expect(JSON.parse(await exported!.blob.text()).nodes.map((n: { id: string }) => n.id)).toEqual(["a", "b", "c"]);
  });

  it("says whether a save was taken", async () => {
    const ref = createRef<StudioHandle>();
    const none = mount(<ArchitectureStudio ref={ref} defaultValue={DIAGRAM} welcome={false} />);
    expect(await act(() => ref.current!.save())).toBe(false);
    none.unmount();

    let release!: () => void;
    const onSave = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
    mount(<ArchitectureStudio ref={ref} defaultValue={DIAGRAM} welcome={false} onSave={onSave} />);
    let first!: Promise<boolean>;
    let second!: Promise<boolean>;
    await act(async () => {
      first = ref.current!.save();
      // Asked again while the first is under way: one save, one answer.
      second = ref.current!.save();
      release();
      await first;
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(await first).toBe(true);
    expect(await second).toBe(true);
  });

  it("saves again after an onSave that threw at once", async () => {
    const ref = createRef<StudioHandle>();
    let calls = 0;
    // Not async: a host's validation that throws before anything is awaited.
    const onSave = (() => {
      calls += 1;
      if (calls === 1) throw new Error("not yet");
    }) as (t: unknown) => void;
    mount(<ArchitectureStudio ref={ref} defaultValue={DIAGRAM} welcome={false} onSave={onSave} />);
    expect(await act(() => ref.current!.save())).toBe(false);
    expect(await act(() => ref.current!.save())).toBe(true);
    expect(calls).toBe(2);
  });
});

describe("SequenceStudioHandle: the same three actions for a sequence", () => {
  it("exports, saves and reads a file in with the editor's own controls hidden", async () => {
    const ref = createRef<SequenceStudioHandle>();
    const onSave = vi.fn();
    mount(<SequenceStudio ref={ref} defaultValue={SEQUENCE} welcome={false} controls={false} filename="checkout" onSave={onSave} />);
    const result = await act(() => ref.current!.exportAs("json", { download: false }));
    expect(result?.filename).toMatch(/^checkout.*\.json$/);
    expect(JSON.parse(await result!.blob.text()).participants.length).toBe(SEQUENCE.participants.length);
    await expect(ref.current!.exportAs("nope")).rejects.toThrow('There is no "nope" exporter');
    expect(await act(() => ref.current!.save())).toBe(true);
    expect(onSave).toHaveBeenCalledTimes(1);

    const smaller = validateSequence({ ...SEQUENCE, participants: SEQUENCE.participants.slice(0, 1), messages: [] });
    await act(async () => {
      ref.current!.importFile(new File([JSON.stringify(smaller)], "one.json", { type: "application/json" }));
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(ref.current!.getTemplate().participants).toHaveLength(1);
  });

  it("shows a save the host refused, and answers false", async () => {
    const ref = createRef<SequenceStudioHandle>();
    const { container } = mount(
      <SequenceStudio
        ref={ref}
        defaultValue={SEQUENCE}
        welcome={false}
        onSave={async () => {
          throw new Error("offline");
        }}
      />,
    );
    expect(await act(() => ref.current!.save())).toBe(false);
    expect(container.querySelector(".as-toast")?.textContent).toContain("Save failed: offline");
  });
});
