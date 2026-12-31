/**
 * @vitest-environment jsdom
 *
 * arranging.test.tsx — arranging a larger diagram in the background: what is
 * on screen meanwhile, what comes of it, and what doesn't. jsdom has no
 * workers, so one is played here that answers when a test tells it to.
 */
import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";
import { ArchitectureStudio, type StudioHandle } from "./ArchitectureStudio";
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
const mount = async (doc: DiagramTemplate) => {
  const ref = { current: null as StudioHandle | null };
  render(<ArchitectureStudio ref={(handle) => void (ref.current = handle)} defaultValue={doc} />);
  await screen.findByText("Part 1");
  const places = () => JSON.stringify(ref.current!.getTemplate().nodes.map((n) => [n.id, n.x, n.y]));
  return { studio: ref.current!, places, user: userEvent.setup() };
};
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

  it("says that an import was left out when something else is started before it is done", async () => {
    const { studio, user } = await mount(validateTemplate({ version: 1, nodes: [{ id: "n1", label: "Part 1", kind: "service" }], edges: [] }));
    await importFile(user, boxes(40, false), "forty.json");
    const replace = screen.queryByRole("button", { name: /^Replace/ });
    if (replace) await user.click(replace);
    const played = await worker();
    await tidy(user);
    expect(await screen.findByText(/^It wasn't brought in/)).toBeInTheDocument();
    played.answer();
    expect(studio.getTemplate().nodes).toHaveLength(1);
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
