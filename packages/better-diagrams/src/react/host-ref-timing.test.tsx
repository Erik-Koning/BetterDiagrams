/**
 * @vitest-environment jsdom
 *
 * host-ref-timing.test.tsx — what a host does through the `ref` in one
 * handler, before React renders again: each call starts from the one before
 * it, a save answers for the document it was asked to save, and an export
 * draws the document an `update()` just made. And `export: false` is no files
 * at all, not just no Export menu.
 */
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ArchitectureStudio, type StudioHandle } from "./ArchitectureStudio";
import { clearWelcomeSuppression } from "./WelcomeModal";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";
import { setLegendSymbols } from "../contract/legend";
import type { ExportContext } from "./registry-types";

vi.mock("./JsonCodeEditor", () => ({
  JsonCodeEditor: ({ value, ariaLabel }: { value: string; ariaLabel?: string }) => (
    <textarea aria-label={ariaLabel ?? "Diagram JSON"} value={value} readOnly />
  ),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeEach(() => clearWelcomeSuppression());

function mount(ui: React.ReactElement) {
  return render(ui, {
    container: Object.assign(document.body.appendChild(document.createElement("div")), {
      style: "width: 1200px; height: 800px",
    }),
  });
}

const PLAN = validateTemplate({
  version: 1,
  settings: { legend: { symbols: "show" } },
  nodes: [
    { id: "spec", label: "Spec", kind: "task", x: 0, y: 0, storyPoints: 2, assignees: ["Ana"], done: true },
    { id: "api", label: "API", kind: "task", x: 300, y: 0, storyPoints: 5, assignees: ["Ana"] },
  ],
  edges: [{ id: "s-a", source: "spec", target: "api" }],
});

const DIAGRAM = validateTemplate({
  version: 1,
  nodes: [
    { id: "a", label: "A", kind: "service", x: 0, y: 0 },
    { id: "b", label: "B", kind: "database", x: 300, y: 0 },
  ],
  edges: [{ id: "e", source: "a", target: "b" }],
});

describe("the ref, several calls in one handler", () => {
  it("folds the legend from what the call before left, and reads it back at once", async () => {
    const ref = createRef<StudioHandle>();
    const onFolded = vi.fn();
    mount(<ArchitectureStudio ref={ref} defaultValue={PLAN} welcome={false} defaultLegendFolded={["plan"]} onLegendFoldedChange={onFolded} />);
    await screen.findByRole("group", { name: "Plan" });
    let read: unknown;
    act(() => {
      ref.current!.setLegendFolded([]);
      ref.current!.setLegendFolded(["plan"]);
      read = ref.current!.getLegendFolded();
    });
    expect(read).toEqual(["plan"]);
    expect(ref.current!.getLegendFolded()).toEqual(["plan"]);
    expect(onFolded.mock.calls).toEqual([[[]], [["plan"]]]);
  });

  it("switches the view and back, ending where the last call said", () => {
    const ref = createRef<StudioHandle>();
    mount(<ArchitectureStudio ref={ref} defaultValue={DIAGRAM} welcome={false} />);
    act(() => {
      ref.current!.setView("hierarchy");
      ref.current!.setView("diagram");
    });
    expect(ref.current!.getView()).toBe("diagram");
    act(() => {
      ref.current!.setHierarchyShowAll(true);
      ref.current!.setHierarchyShowAll(false);
    });
    expect(ref.current!.getHierarchyShowAll()).toBe(false);
  });
});

describe("save() while a save is under way", () => {
  it("saves an edit made since it began, and answers for it — never with the older save's answer", async () => {
    const ref = createRef<StudioHandle>();
    let release!: () => void;
    const onSave = vi.fn((_: DiagramTemplate) => new Promise<void>((resolve) => (release = resolve)));
    mount(<ArchitectureStudio ref={ref} defaultValue={DIAGRAM} welcome={false} onSave={onSave} />);
    let first!: Promise<boolean>;
    let same!: Promise<boolean>;
    let second!: Promise<boolean>;
    await act(async () => {
      first = ref.current!.save();
      // The same document again: that save's answer is this one's.
      same = ref.current!.save();
      ref.current!.update((doc) => validateTemplate({ ...doc, nodes: [...doc.nodes, { id: "c", label: "C", kind: "queue", x: 600, y: 0 }] }));
      second = ref.current!.save();
      release();
      await first;
    });
    expect(same).toBe(first);
    // The second save starts once the first is over, and is held until released.
    await act(async () => {
      await Promise.resolve();
      release();
      expect(await second).toBe(true);
    });
    expect(onSave.mock.calls.map((call) => call[0].nodes.map((n) => n.id).join(","))).toEqual(["a,b", "a,b,c"]);
  });
});

describe("exportAs straight after an update()", () => {
  it("draws the key the update turned on, and leaves out one it turned off", async () => {
    const ref = createRef<StudioHandle>();
    let seen: ExportContext | undefined;
    mount(
      <ArchitectureStudio
        ref={ref}
        defaultValue={DIAGRAM}
        welcome={false}
        registry={{ exporters: { pic: { label: "Pic", run: (ctx) => void (seen = ctx) } } }}
      />,
    );
    await act(async () => {
      ref.current!.update((doc) => setLegendSymbols(doc, true));
      await ref.current!.exportAs("pic", { download: false });
    });
    expect(seen!.template.settings?.legend?.symbols).toBe("show");
    await act(async () => {
      ref.current!.update((doc) => setLegendSymbols(doc, false));
      await ref.current!.exportAs("pic", { download: false });
    });
    expect(seen!.template.settings?.legend?.symbols).toBeUndefined();
  });
});

describe("export: false", () => {
  const TABLES = validateTemplate({
    version: 1,
    nodes: [
      {
        id: "orders",
        label: "Orders",
        kind: "table",
        x: 0,
        y: 0,
        fields: [
          { id: "id", name: "id", type: "uuid", key: "pk" },
          { id: "total", name: "total", type: "numeric" },
        ],
      },
    ],
    edges: [],
  });

  it("offers no file anywhere: the fields grid has no Download CSV", async () => {
    const user = userEvent.setup();
    const ref = createRef<StudioHandle>();
    mount(<ArchitectureStudio ref={ref} defaultValue={TABLES} welcome={false} controls={{ export: false }} />);
    act(() => ref.current!.select({ nodes: ["orders"] }));
    await user.click(await screen.findByRole("button", { name: /fields/i }));
    // The grid is open — it can still be copied — but there is no file to take.
    await screen.findByRole("button", { name: /Copy TSV/ });
    expect(screen.queryByRole("button", { name: /Download CSV/ })).toBeNull();
  });

  it("still offers it with exporting on", async () => {
    const user = userEvent.setup();
    const ref = createRef<StudioHandle>();
    mount(<ArchitectureStudio ref={ref} defaultValue={TABLES} welcome={false} />);
    act(() => ref.current!.select({ nodes: ["orders"] }));
    await user.click(await screen.findByRole("button", { name: /fields/i }));
    expect(await screen.findByRole("button", { name: /Download CSV/ })).toBeTruthy();
  });
});
