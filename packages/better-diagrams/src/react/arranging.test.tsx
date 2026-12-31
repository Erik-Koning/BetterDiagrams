/**
 * @vitest-environment jsdom
 *
 * arranging.test.tsx — arranging a larger diagram in the background: what is
 * on screen meanwhile, what comes of it, and what doesn't. jsdom has no
 * workers, so one is played here that answers when a test tells it to.
 */
import { useState } from "react";
import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";
import { ArchitectureStudio, type ArchitectureStudioProps, type StudioHandle } from "./ArchitectureStudio";
import { doArrange, type ArrangeJob } from "./arrange-jobs";
import { useArranger } from "./use-arranger";

class PlayedWorker {
  static all: PlayedWorker[] = [];
  /** What starting one comes to: a worker, one the page's policy stops, or none at all. */
  static starts: "well" | "blocked" | "throws" = "well";
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { preventDefault?: () => void }) => void) | null = null;
  job: ArrangeJob | null = null;
  ended = false;
  constructor() {
    if (PlayedWorker.starts === "throws") throw new Error("Refused to create a worker");
    PlayedWorker.all.push(this);
  }
  postMessage(job: ArrangeJob) {
    // As a real one has it: what can't be copied can't be sent.
    this.job = structuredClone(job);
    if (PlayedWorker.starts === "blocked") queueMicrotask(() => this.onerror?.({}));
  }
  terminate() {
    this.ended = true;
  }
  answer(data?: unknown) {
    act(() => this.onmessage?.({ data: data ?? { result: doArrange(this.job!) } }));
  }
}
vi.mock("./arrange-worker?worker&inline", () => ({ default: PlayedWorker }));

const boxes = (count: number, placed = true): DiagramTemplate =>
  validateTemplate({
    version: 1,
    nodes: Array.from({ length: count }, (_, i) => ({ id: `n${i}`, label: `Part ${i}`, kind: "service", ...(placed ? { x: (i * 37) % 500, y: (i * 53) % 400 } : {}) })),
    edges: Array.from({ length: count - 1 }, (_, i) => ({ id: `e${i}`, source: `n${Math.floor(i / 3)}`, target: `n${i + 1}` })),
  });

const importFile = async (user: ReturnType<typeof userEvent.setup>, doc: DiagramTemplate, name: string) => {
  // What a file somebody wrote by hand says: nothing of where things stand.
  const text = JSON.stringify({ ...doc, nodes: doc.nodes.map(({ x: _x, y: _y, ...n }) => n) });
  await user.upload(document.querySelector<HTMLInputElement>('input[type="file"][accept*="json"]')!, new File([text], name, { type: "application/json" }));
};
const mount = async (doc: DiagramTemplate, props: Partial<ArchitectureStudioProps> = {}) => {
  const ref = { current: null as StudioHandle | null };
  const studio = (more: Partial<ArchitectureStudioProps> = {}) => <ArchitectureStudio ref={(handle) => void (ref.current = handle)} defaultValue={doc} {...props} {...more} />;
  const { rerender } = render(studio());
  if (doc.nodes.length) await screen.findByText("Part 1");
  const places = () => JSON.stringify(ref.current!.getTemplate().nodes.map((n) => [n.id, n.x, n.y]));
  return { studio: ref.current!, places, user: userEvent.setup(), change: (more: Partial<ArchitectureStudioProps>) => rerender(studio(more)) };
};
const spots = (doc: DiagramTemplate) => new Set(doc.nodes.map((n) => `${n.x},${n.y}`)).size;
const EMPTY: DiagramTemplate = { version: 1, nodes: [], edges: [] };
const tidy = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole("button", { name: "Arrange" }));
  await user.click(screen.getByRole("menuitem", { name: /^Tidy/ }));
};
const worker = async () => {
  await waitFor(() => expect(PlayedWorker.all.at(-1)?.job).toBeTruthy());
  return PlayedWorker.all.at(-1)!;
};
const veil = () => screen.queryByText(/^Arranging \d+ boxes/);

beforeEach(() => {
  PlayedWorker.all = [];
  PlayedWorker.starts = "well";
  vi.stubGlobal("Worker", PlayedWorker);
});
afterEach(() => vi.unstubAllGlobals());

// Ahead of the tests of a page that lets no worker start: having found that once, it tries no more.
describe("useArranger", () => {
  const job = (template: DiagramTemplate): ArrangeJob & { do: "tidy" } => ({ do: "tidy", template, options: {} });

  it("tells whoever asked when a small diagram can't be arranged, as it does for a large one", () => {
    const { result } = renderHook(() => useArranger());
    const failed = vi.fn();
    const then = vi.fn();
    act(() => result.current.run(job({ version: 1, nodes: [null], edges: [] } as unknown as DiagramTemplate), then, { failed }));
    expect(failed).toHaveBeenCalledOnce();
    expect(then).not.toHaveBeenCalled();
  });

  it("leaves the worker of the job that took its place alone when a replaced one fails late", async () => {
    const { result } = renderHook(() => useArranger());
    const then = vi.fn();
    act(() => result.current.run(job(boxes(40)), vi.fn()));
    const first = await worker();
    act(() => result.current.run(job(boxes(41)), then));
    await waitFor(() => expect(PlayedWorker.all).toHaveLength(2));
    const second = await worker();
    await act(async () => first.onerror?.({}));
    expect(second.ended).toBe(false);
    second.answer();
    await waitFor(() => expect(then).toHaveBeenCalledOnce());
  });
});

describe("arranging in the background", () => {
  it("is not for a small diagram, which is arranged in the click", async () => {
    const { places, user } = await mount(boxes(8));
    const before = places();
    await tidy(user);
    expect(places()).not.toBe(before);
    expect(PlayedWorker.all).toHaveLength(0);
  });

  it("says what it is doing, and then the diagram is what it would have been", async () => {
    const doc = boxes(40);
    const { places, user } = await mount(doc);
    const before = places();
    await tidy(user);
    expect(veil()).toHaveTextContent("Arranging 40 boxes and 39 lines…");
    expect(places()).toBe(before);
    const played = await worker();
    const here = doArrange(played.job!) as DiagramTemplate;
    played.answer();
    await waitFor(() => expect(veil()).toBeNull());
    expect(places()).toBe(JSON.stringify(here.nodes.map((n) => [n.id, n.x, n.y])));
    expect(screen.getByText("Tidied")).toBeInTheDocument();
  });

  it.each([
    ["Stop", async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole("button", { name: "Stop" }))],
    ["Escape", async (user: ReturnType<typeof userEvent.setup>) => user.keyboard("{Escape}")],
  ])("leaves the diagram as it was on %s, and ends the work", async (_, stop) => {
    const { places, user } = await mount(boxes(40));
    const before = places();
    await tidy(user);
    const played = await worker();
    await stop(user);
    expect(veil()).toBeNull();
    expect(played.ended).toBe(true);
    played.answer();
    expect(places()).toBe(before);
  });

  it("doesn't put an arrangement of what the diagram was over what it has become", async () => {
    const { studio, user } = await mount(boxes(40));
    await tidy(user);
    const played = await worker();
    act(() => void studio.update((now) => ({ ...now, nodes: now.nodes.map((n) => (n.id === "n5" ? { ...n, label: "Renamed meanwhile", x: 1234 } : n)) })));
    played.answer();
    expect(await screen.findByText(/changed while it was being arranged/)).toBeInTheDocument();
    expect(studio.getTemplate().nodes.find((n) => n.id === "n5")).toMatchObject({ label: "Renamed meanwhile", x: 1234 });
  });

  it("keeps the first of two choices made one after the other, and shows both at once", async () => {
    const { studio, user } = await mount(boxes(40));
    await user.click(screen.getByRole("button", { name: "Arrange" }));
    await user.click(screen.getByRole("menuitem", { name: /Layout panel/ }));
    const panel = await screen.findByRole("region", { name: "Layout" });
    const choice = (group: string, name: string) => within(within(panel).getByRole("group", { name: group })).getByRole("button", { name });
    await user.click(choice("Direction", "Top to bottom"));
    await user.click(choice("Spacing", "Airy"));
    expect(choice("Direction", "Top to bottom")).toHaveAttribute("aria-pressed", "true");
    expect(choice("Spacing", "Airy")).toHaveAttribute("aria-pressed", "true");
    const played = await waitFor(() => {
      const last = PlayedWorker.all.filter((w) => w.job?.do === "tidy" && !w.ended).at(-1);
      expect(last).toBeTruthy();
      return last!;
    });
    played.answer();
    await waitFor(() => expect(studio.getTemplate().settings?.layout).toMatchObject({ direction: "down", spacing: "airy" }));
  });

  it("starts a second choice from what the diagram has become, and not from what the first one was asked of", async () => {
    const { studio, user } = await mount(boxes(40));
    await user.click(screen.getByRole("button", { name: "Arrange" }));
    await user.click(screen.getByRole("menuitem", { name: /Layout panel/ }));
    const panel = await screen.findByRole("region", { name: "Layout" });
    const choice = (group: string, name: string) => within(within(panel).getByRole("group", { name: group })).getByRole("button", { name });
    await user.click(choice("Direction", "Top to bottom"));
    act(() => void studio.update((now) => ({ ...now, nodes: now.nodes.map((n) => (n.id === "n5" ? { ...n, label: "Renamed meanwhile" } : n)) })));
    await user.click(choice("Spacing", "Airy"));
    const played = await waitFor(() => {
      const last = PlayedWorker.all.filter((w) => w.job?.do === "tidy" && !w.ended).at(-1);
      expect(last).toBeTruthy();
      return last!;
    });
    played.answer();
    await waitFor(() => expect(studio.getTemplate().settings?.layout).toMatchObject({ spacing: "airy" }));
    expect(studio.getTemplate().nodes.find((n) => n.id === "n5")!.label).toBe("Renamed meanwhile");
  });

  it("works out the panel's other arrangements there too", async () => {
    const { user } = await mount(boxes(40));
    await user.click(screen.getByRole("button", { name: "Arrange" }));
    await user.click(screen.getByRole("menuitem", { name: /Layout panel/ }));
    const panel = await screen.findByRole("region", { name: "Layout" });
    expect(within(panel).getByText("Trying other arrangements…")).toBeInTheDocument();
    const played = await worker();
    expect(played.job!.do).toBe("compare");
    played.answer();
    expect(await within(panel).findByTitle(/Use this arrangement: Best fit/)).toBeInTheDocument();
    expect(within(panel).queryByText("Trying other arrangements…")).toBeNull();
    // Only a list of pictures: the canvas can be worked on all the while.
    expect(veil()).toBeNull();
  });

  it("brings an import in without the best arrangement when somebody won't wait for it", async () => {
    const { studio, user } = await mount(validateTemplate({ version: 1, nodes: [{ id: "n1", label: "Part 1", kind: "service" }], edges: [] }));
    await importFile(user, boxes(40, false), "forty.json");
    const replace = screen.queryByRole("button", { name: /^Replace/ });
    if (replace) await user.click(replace);
    await worker();
    await user.click(screen.getByRole("button", { name: "Skip" }));
    const { nodes } = studio.getTemplate();
    expect(nodes).toHaveLength(40);
    expect(new Set(nodes.map((n) => `${n.x},${n.y}`)).size).toBe(40);
    expect(veil()).toBeNull();
  });

  it("brings an import in all the same when something else is started before it is done", async () => {
    const { studio, user } = await mount(validateTemplate({ version: 1, nodes: [{ id: "n1", label: "Part 1", kind: "service" }], edges: [] }));
    await importFile(user, boxes(40, false), "forty.json");
    const replace = screen.queryByRole("button", { name: /^Replace/ });
    if (replace) await user.click(replace);
    const played = await worker();
    await tidy(user);
    expect(studio.getTemplate().nodes).toHaveLength(40);
    expect(spots(studio.getTemplate())).toBe(40);
    // What was asked of the diagram that was there isn't put over it.
    played.answer();
    expect(studio.getTemplate().nodes).toHaveLength(40);
  });

  it("makes a file of each of two imports, one straight after the other", async () => {
    const onFileCreate = vi.fn();
    const { user } = await mount(boxes(3), { onFileCreate });
    await importFile(user, boxes(40, false), "first.json");
    await worker();
    await importFile(user, boxes(41, false), "second.json");
    await waitFor(() => expect(PlayedWorker.all.at(-1)!.job!.template.nodes).toHaveLength(41));
    PlayedWorker.all.at(-1)!.answer();
    await waitFor(() => expect(onFileCreate.mock.calls.map(([file]) => file.name)).toEqual(["first", "second"]));
    expect(spots(onFileCreate.mock.calls[0]![0].doc)).toBe(40);
  });

  describe("in an editor kept, or not, from one file to the next", () => {
    interface Held { id: string; name: string; doc: DiagramTemplate }
    const host = { files: [] as Held[], open: (_id: string) => {} };
    const doc = (id: string) => host.files.find((f) => f.id === id)!.doc;
    const Workspace = ({ keyed, ...props }: { keyed: boolean } & Partial<ArchitectureStudioProps>) => {
      const [files, setFiles] = useState<Held[]>([
        { id: "a", name: "A", doc: boxes(3) },
        { id: "b", name: "B", doc: { ...boxes(5), nodes: boxes(5).nodes.map((n) => ({ ...n, label: `Other ${n.id}` })) } },
      ]);
      const [open, setOpen] = useState("a");
      Object.assign(host, { files, open: setOpen });
      return (
        <ArchitectureStudio
          key={keyed ? open : "one"}
          value={files.find((f) => f.id === open)!.doc}
          onChange={(next) => setFiles((all) => all.map((f) => (f.id === open ? { ...f, doc: next } : f)))}
          files={files.map(({ id, name }) => ({ id, name }))}
          activeFileId={open}
          onFileSelect={setOpen}
          onFileCreate={(init) => {
            const id = init!.name!;
            setFiles((all) => [...all, { id, name: id, doc: init!.doc as DiagramTemplate }]);
            setOpen(id);
          }}
          welcome={false}
          {...props}
        />
      );
    };
    const chart = (count: number) => ["flowchart TD", ...Array.from({ length: count - 1 }, (_, i) => `  n${Math.floor(i / 3)}[Part ${Math.floor(i / 3)}] --> n${i + 1}[Part ${i + 1}]`)].join("\n");
    const upload = (user: ReturnType<typeof userEvent.setup>, text: string, name: string) =>
      user.upload(document.querySelector<HTMLInputElement>('input[type="file"][accept*="json"]')!, new File([text], name));
    const start = async (props: { keyed: boolean } & Partial<ArchitectureStudioProps>) => {
      render(<Workspace {...props} />);
      await screen.findByText("Part 1");
      return userEvent.setup();
    };

    it.each([true, false])("makes a file of each of two in another format (a new editor for each: %s)", async (keyed) => {
      const user = await start({ keyed });
      await upload(user, chart(40), "first.mmd");
      await worker();
      await upload(user, chart(41), "second.mmd");
      await waitFor(() => expect(host.files).toHaveLength(4));
      expect(host.files.slice(2).map((f) => [f.id, f.doc.nodes.length, spots(f.doc)])).toEqual([["First", 40, 40], ["Second", 41, 41]]);
      expect(screen.queryByText(/wasn't brought in/)).toBeNull();
    });

    it("leaves a paste out when the file it was pasted into is closed: it is nobody else's", async () => {
      const user = await start({ keyed: false });
      Object.defineProperty(navigator, "clipboard", { value: { readText: async () => chart(40) }, configurable: true });
      await user.click(document.querySelector<HTMLElement>(".react-flow__pane")!);
      await user.keyboard("{Control>}v{/Control}");
      await worker();
      act(() => host.open("b"));
      await screen.findByText(/It wasn't brought in/);
      expect(doc("a").nodes).toHaveLength(3);
      expect(doc("b").nodes).toHaveLength(5);
    });

    const slow = () => {
      const model = { answer: (_text: string) => {} };
      return { model, generate: () => new Promise<string>((resolve) => (model.answer = resolve)) };
    };
    const askFor = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(screen.getByRole("button", { name: "AI" }));
      await user.click(screen.getByPlaceholderText(/Paste requirements/));
      await user.paste("some parts");
      await user.click(screen.getByRole("button", { name: /^(Generate|Replace)/ }));
    };
    const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)));

    it("never lands an AI's reply in the file opened while it was thinking", async () => {
      const { model, generate } = slow();
      const user = await start({ keyed: false, generate });
      await askFor(user);
      act(() => host.open("b"));
      await screen.findByText("Other n1");
      model.answer(JSON.stringify(boxes(4)));
      await settled();
      expect(doc("b").nodes.map((n) => n.label)).toEqual(["Other n0", "Other n1", "Other n2", "Other n3", "Other n4"]);
      expect(doc("a").nodes).toHaveLength(3);
      // Nor is the next one kept waiting.
      expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    });

    it("leaves the diagram as it was when it is stopped, though the host's model answers all the same", async () => {
      const { model, generate } = slow();
      const user = await start({ keyed: false, generate });
      await user.click(screen.getByRole("button", { name: "AI" }));
      await user.type(screen.getByRole("textbox", { name: "Message" }), "Rename them{Enter}");
      await user.click(screen.getByRole("button", { name: "Stop" }));
      expect(await screen.findByText("Stopped. The diagram is unchanged.")).toBeInTheDocument();
      model.answer(JSON.stringify(boxes(4)));
      await settled();
      expect(doc("a").nodes).toHaveLength(3);
    });
  });

  it("says so when an import takes the place of a choice still being arranged", async () => {
    const { user } = await mount(boxes(40), { onFileCreate: vi.fn() });
    await tidy(user);
    await worker();
    await importFile(user, boxes(41, false), "beside.json");
    expect(await screen.findByText(/given up/)).toBeInTheDocument();
  });

  it("says why when the host can't take what was imported", async () => {
    const onFileCreate = vi.fn(() => {
      throw new Error("quota exceeded");
    });
    const { user } = await mount(boxes(3), { onFileCreate });
    await importFile(user, boxes(40, false), "forty.json");
    (await worker()).answer();
    expect(await screen.findByText("Could not load forty.json: quota exceeded")).toBeInTheDocument();
  });

  it("hands the result to the host as it is by then, not as it was at the click", async () => {
    const before = vi.fn();
    const after = vi.fn();
    const { user, change } = await mount(boxes(40), { onChange: before });
    before.mockClear();
    await tidy(user);
    const played = await worker();
    change({ onChange: after });
    played.answer();
    await waitFor(() => expect(after).toHaveBeenCalledOnce());
    expect(before).not.toHaveBeenCalled();
  });

  it("changes nothing in a diagram that can only be read by the time it is done", async () => {
    const { places, user, change } = await mount(boxes(40));
    const before = places();
    await tidy(user);
    const played = await worker();
    change({ readOnly: true });
    expect(veil()).toBeNull();
    played.answer();
    expect(places()).toBe(before);
  });

  it("saves what there is meanwhile", async () => {
    const onSave = vi.fn();
    const { user } = await mount(boxes(40), { onSave });
    await tidy(user);
    await worker();
    await user.keyboard("{Control>}s{/Control}");
    expect(onSave).toHaveBeenCalledOnce();
    expect(veil()).toBeInTheDocument();
  });

  describe("a choice in the panel that is still being arranged", () => {
    const choose = async () => {
      const mounted = await mount(boxes(40));
      const { user } = mounted;
      await user.click(screen.getByRole("button", { name: "Arrange" }));
      await user.click(screen.getByRole("menuitem", { name: /Layout panel/ }));
      const panel = await screen.findByRole("region", { name: "Layout" });
      const compared = await waitFor(() => {
        const one = PlayedWorker.all.find((w) => w.job?.do === "compare");
        expect(one).toBeTruthy();
        return one!;
      });
      compared.answer();
      const card = await within(panel).findByTitle(/Use this arrangement: Best fit/);
      await user.click(within(within(panel).getByRole("group", { name: "Spacing" })).getByRole("button", { name: "Airy" }));
      return { ...mounted, panel, card };
    };
    const tidying = () =>
      waitFor(() => {
        const last = PlayedWorker.all.filter((w) => w.job?.do === "tidy" && !w.ended).at(-1);
        expect(last).toBeTruthy();
        return last!;
      });

    it("is kept by a card picked after it", async () => {
      const { studio, user, card } = await choose();
      await tidying();
      await user.click(card);
      (await tidying()).answer();
      await waitFor(() => expect(studio.getTemplate().settings?.layout).toMatchObject({ spacing: "airy" }));
    });

    it("isn't given up for a polish", async () => {
      const { studio, user, panel } = await choose();
      const played = await tidying();
      await user.click(within(panel).getByRole("button", { name: /^Polish/ }));
      expect(played.ended).toBe(false);
      expect(screen.getByText(/^Still arranging/)).toBeInTheDocument();
      played.answer();
      await waitFor(() => expect(studio.getTemplate().settings?.layout).toMatchObject({ spacing: "airy" }));
    });
  });

  describe("an AI's reply", () => {
    const ask = async () => {
      const text = JSON.stringify({ ...boxes(40, false), nodes: boxes(40, false).nodes.map(({ x: _x, y: _y, ...n }) => n) });
      const mounted = await mount(EMPTY, { generate: async () => text, welcome: false });
      const { user } = mounted;
      await user.click(screen.getByRole("button", { name: "AI" }));
      await user.click(screen.getByPlaceholderText(/Paste requirements/));
      await user.paste("forty parts");
      await user.click(screen.getByRole("button", { name: "Generate diagram" }));
      await worker();
      return mounted;
    };

    it("without places has each box in one of its own when somebody won't wait", async () => {
      const { studio, user } = await ask();
      await user.click(await screen.findByRole("button", { name: "Skip" }));
      await waitFor(() => expect(studio.getTemplate().nodes).toHaveLength(40));
      expect(spots(studio.getTemplate())).toBe(40);
    });

    it("isn't lost when something else is started before it is arranged", async () => {
      const { studio, user } = await ask();
      await tidy(user);
      await waitFor(() => expect(studio.getTemplate().nodes).toHaveLength(40));
    });
  });

  it("says so when it can't be done, and changes nothing", async () => {
    const { places, user } = await mount(boxes(40));
    const before = places();
    await tidy(user);
    (await worker()).answer({ error: "no room" });
    expect(await screen.findByText("This diagram couldn't be arranged: no room")).toBeInTheDocument();
    expect(places()).toBe(before);
  });

  it.each(["blocked", "throws"] as const)("is done on the page where a worker is %s", async (starts) => {
    PlayedWorker.starts = starts;
    const { places, user } = await mount(boxes(40));
    const before = places();
    await tidy(user);
    await waitFor(() => expect(places()).not.toBe(before));
    expect(veil()).toBeNull();
  });
});
