/**
 * @vitest-environment jsdom
 *
 * The software-factory pieces on the canvas: a gate's speech bubble over the
 * blocked check (ticked by a person, cleared by its own condition), a node's
 * stacked links and the chooser they open, a metric's value line, the run
 * history (History mode and the inspector's list), an approval only a person
 * gives, and the guard that puts back an approval changed outside the editor.
 */
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ArchitectureStudio } from "./ArchitectureStudio";
import { clearWelcomeSuppression } from "./WelcomeModal";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";

vi.mock("./JsonCodeEditor", () => ({
  JsonCodeEditor: ({ value, ariaLabel }: { value: string; ariaLabel?: string }) => (
    <textarea aria-label={ariaLabel ?? "Diagram JSON"} value={value} readOnly />
  ),
}));

function mount(ui: React.ReactElement) {
  return render(ui, {
    container: Object.assign(document.body.appendChild(document.createElement("div")), {
      style: "width: 1200px; height: 800px",
    }),
  });
}

const rfNode = (container: HTMLElement, id: string) =>
  container.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)!;
const card = (container: HTMLElement, id: string) => rfNode(container, id).querySelector<HTMLElement>(".as-node")!;
const find = (t: DiagramTemplate | undefined, id: string) => t?.nodes.find((n) => n.id === id);

const factory = (): DiagramTemplate =>
  validateTemplate({
    version: 1,
    nodes: [
      {
        id: "build",
        label: "Build",
        kind: "task",
        x: 0,
        y: 0,
        data: { status: "running" },
        links: [
          { url: "https://example.com/pr/1", label: "PR #1", kind: "pr" },
          { url: "https://example.com/ci/1", label: "CI run", kind: "ci" },
          { url: "https://example.com/log/1", label: "Logs", kind: "log" },
          { url: "https://example.com/doc/1", label: "Spec", kind: "doc" },
        ],
      },
      {
        id: "review",
        label: "Review",
        kind: "task",
        x: 400,
        y: 0,
        gates: [
          { id: "creds", label: "Credentials issued" },
          { id: "ready", label: "Staging ready", until: { field: "data.stagingReady", equals: true } },
        ],
      },
      { id: "cost", label: "Cost", kind: "metric", x: 0, y: 300, data: { value: 12.4, unit: "$", target: 20 } },
    ],
    edges: [],
    settings: { dataFields: [{ key: "humanValidated", label: "Approved", type: "approval", kinds: ["task"] }] },
    events: [
      { at: "2026-12-08T09:00:00Z", node: "build", by: "agent:coder", set: { "data.status": "running" }, was: { "data.status": "queued" } },
    ],
  });

/** A host that keeps the document, as an app does: what the editor emits comes back as its value. */
function Host({ initial, onDoc, currentUser }: { initial: DiagramTemplate; onDoc: (t: DiagramTemplate) => void; currentUser?: string }) {
  const [doc, setDoc] = useState(initial);
  (Host as unknown as { set: (t: DiagramTemplate) => void }).set = setDoc;
  return (
    <ArchitectureStudio
      value={doc}
      currentUser={currentUser}
      onChange={(t) => {
        setDoc(t);
        onDoc(t);
      }}
    />
  );
}
const hostSet = (t: DiagramTemplate) => act(() => (Host as unknown as { set: (t: DiagramTemplate) => void }).set(t));

beforeEach(() => {
  clearWelcomeSuppression();
  document.body.innerHTML = "";
});

describe("gates", () => {
  /** The factory, with a person-only sign-off on a milestone and a task the review waits on. */
  const gatedFactory = (): DiagramTemplate => {
    const doc = factory();
    return validateTemplate({
      ...doc,
      nodes: [
        ...doc.nodes,
        { id: "ship", label: "Ship", kind: "milestone", x: 800, y: 0, gates: [{ id: "rm", label: "Release manager sign-off", setBy: "person" }] },
      ],
      edges: [{ id: "build-review", source: "build", target: "review" }],
    });
  };
  const panelOf = (container: HTMLElement, id: string) => within(card(container, id)).getByRole("group", { name: "What it waits on" });

  it("speak from the blocked check, and grow into a panel where a gate is confirmed — by whom, with Undo", async () => {
    let last: DiagramTemplate | undefined;
    const { container } = mount(<Host initial={gatedFactory()} onDoc={(t) => (last = t)} currentUser="Ana" />);
    const review = card(container, "review");
    const bubble = within(review).getByRole("button", { name: /Needs: Credentials issued/ });
    expect(bubble.textContent).toContain("+1");
    expect(review.className).toContain("as-node--blocked");
    fireEvent.click(bubble);
    const panel = panelOf(container, "review");
    // The bubble became the panel: one thing, not two.
    expect(within(review).queryByRole("button", { name: /Needs:/ })).toBeNull();
    // No checkbox: an act, with its verb.
    expect(within(panel).queryByRole("checkbox")).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(find(last, "review")?.gates?.find((g) => g.id === "creds")?.met).toBe(true));
    expect(last?.events?.at(-1)).toMatchObject({ node: "review", by: "person:Ana", set: { "gates.creds.met": true } });
    const done = within(panelOf(container, "review")).getByRole("status");
    expect(done.textContent).toContain("✓ Confirmed by Ana · just now");
    // Undo: open again, and the history keeps no trace of a change taken back.
    const eventsBefore = (last?.events ?? []).length;
    fireEvent.click(within(done).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(find(last, "review")?.gates?.find((g) => g.id === "creds")?.met).toBeUndefined());
    expect(last?.events ?? []).toHaveLength(eventsBefore - 1);
    expect(within(panelOf(container, "review")).getByRole("button", { name: "Confirm" })).toBeTruthy();
  });

  it("the panel takes the focus when it opens, and gives it back when Escape closes it", async () => {
    const { container } = mount(<Host initial={gatedFactory()} onDoc={() => {}} />);
    const bubble = within(card(container, "review")).getByRole("button", { name: /Needs:/ });
    bubble.focus();
    fireEvent.click(bubble);
    const panel = panelOf(container, "review");
    await waitFor(() => expect(document.activeElement).toBe(panel));
    fireEvent.keyDown(panel, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(within(card(container, "review")).getByRole("button", { name: /Needs:/ })));
    // Opened from the check, Escape goes back to the check.
    const check = within(card(container, "review")).getByRole("checkbox", { name: /Review/ });
    check.focus();
    fireEvent.click(check);
    await waitFor(() => expect(document.activeElement).toBe(panelOf(container, "review")));
    fireEvent.keyDown(panelOf(container, "review"), { key: "Escape" });
    // The review also has a bubble (open gates): the focus lands there, next to the check.
    await waitFor(() => expect(document.activeElement?.closest(".as-node__gates, .as-task__check")).toBeTruthy());
  });

  it("a gate that opens by itself says what it watches, and a person may override it", async () => {
    let last: DiagramTemplate | undefined;
    const { container } = mount(<Host initial={gatedFactory()} onDoc={(t) => (last = t)} />);
    fireEvent.click(within(card(container, "review")).getByRole("button", { name: /Needs:/ }));
    const panel = panelOf(container, "review");
    expect(panel.textContent).toContain("Opens by itself · Staging ready not reported yet");
    fireEvent.click(within(panel).getByRole("button", { name: "Override" }));
    await waitFor(() => expect(find(last, "review")?.gates?.find((g) => g.id === "ready")?.met).toBe(true));
    expect(within(panelOf(container, "review")).getByRole("status").textContent).toContain("✓ Overridden");
  });

  it("a person's sign-off is approved, not confirmed", async () => {
    let last: DiagramTemplate | undefined;
    const { container } = mount(<Host initial={gatedFactory()} onDoc={(t) => (last = t)} currentUser="Ravi" />);
    fireEvent.click(within(card(container, "ship")).getByRole("button", { name: /Needs: Release manager sign-off/ }));
    fireEvent.click(within(panelOf(container, "ship")).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(find(last, "ship")?.gates?.[0]?.met).toBe(true));
    expect(within(panelOf(container, "ship")).getByRole("status").textContent).toContain("✓ Approved by Ravi");
  });

  it("the blocked check opens the same panel, naming the tasks first; Escape closes it", async () => {
    const { container } = mount(<Host initial={gatedFactory()} onDoc={() => {}} />);
    const check = within(card(container, "review")).getByRole("checkbox", { name: /Review/ });
    expect(check.getAttribute("aria-haspopup")).toBe("true");
    fireEvent.click(check);
    const panel = panelOf(container, "review");
    expect(within(panel).getByText("A task first")).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Build" })).toBeTruthy();
    // Escape where a person presses it: on the check that opened it, which keeps its keys from the canvas.
    fireEvent.keyDown(check, { key: "Escape" });
    await waitFor(() => expect(within(card(container, "review")).queryByRole("group", { name: "What it waits on" })).toBeNull());
    // Pressed again, it toggles: open, then closed.
    fireEvent.click(check);
    expect(panelOf(container, "review")).toBeTruthy();
    fireEvent.pointerDown(check);
    fireEvent.click(check);
    await waitFor(() => expect(within(card(container, "review")).queryByRole("group", { name: "What it waits on" })).toBeNull());
  });

  it("a reader who can't edit sees what it waits on, without the buttons", () => {
    const { container } = mount(<ArchitectureStudio value={gatedFactory()} readOnly />);
    fireEvent.click(within(card(container, "ship")).getByRole("button", { name: /Needs:/ }));
    const panel = panelOf(container, "ship");
    expect(panel.textContent).toContain("Waits for a person's approval");
    expect(within(panel).queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("an automatic gate clears by itself when its condition holds", async () => {
    const doc = factory();
    const { container } = mount(<Host initial={doc} onDoc={() => {}} />);
    const met = {
      ...doc,
      nodes: doc.nodes.map((n) =>
        n.id === "review"
          ? { ...n, data: { stagingReady: true }, gates: n.gates!.map((g) => (g.id === "creds" ? { ...g, met: true as const } : g)) }
          : n,
      ),
    };
    hostSet(met);
    await waitFor(() => expect(card(container, "review").querySelector(".as-node__gatebubble")).toBeNull());
    expect(card(container, "review").className).not.toContain("as-node--blocked");
  });
});

describe("links", () => {
  it("stack at most three icons, and open a chooser listing them all", async () => {
    const { container } = mount(<Host initial={factory()} onDoc={() => {}} />);
    const stack = within(card(container, "build")).getByRole("button", { name: "4 links — choose one to open" });
    expect(stack.querySelectorAll(".as-node__linkstack")).toHaveLength(3);
    fireEvent.click(stack);
    const dialog = await screen.findByRole("dialog", { name: /Links — Build/ });
    const items = within(dialog).getAllByRole("link");
    expect(items.map((a) => a.textContent)).toEqual([
      expect.stringContaining("PR #1"),
      expect.stringContaining("CI run"),
      expect.stringContaining("Logs"),
      expect.stringContaining("Spec"),
    ]);
    expect(items[0]!.getAttribute("href")).toBe("https://example.com/pr/1");
    expect(items[0]!.getAttribute("rel")).toBe("noopener noreferrer");
  });
});

describe("metrics", () => {
  it("show their value, unit and target on the card", () => {
    const { container } = mount(<Host initial={factory()} onDoc={() => {}} />);
    const text = card(container, "cost").textContent ?? "";
    expect(text).toContain("12.4");
    expect(text).toContain("$");
    expect(text).toContain("20");
  });
});

describe("run history", () => {
  it("steps the canvas back to how it stood, and back to now", async () => {
    const doc = factory();
    const { container } = mount(<Host initial={doc} onDoc={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /History/, pressed: false }));
    const bar = await screen.findByRole("region", { name: "Run history" });
    expect(bar.textContent).toContain("Build: status → running");
    expect(within(bar).getByText("1 of 1")).toBeTruthy();
    fireEvent.click(within(bar).getByRole("button", { name: "Back to now" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Run history" })).toBeNull());
    expect(rfNode(container, "build")).toBeTruthy();
  });
});

describe("approvals", () => {
  it("a person approves in the inspector, as themselves", async () => {
    let last: DiagramTemplate | undefined;
    const { container } = mount(<Host initial={factory()} onDoc={(t) => (last = t)} currentUser="Ana" />);
    fireEvent.click(rfNode(container, "review"));
    const approve = await screen.findByRole("button", { name: /Approve/ });
    fireEvent.click(approve);
    await waitFor(() => expect(find(last, "review")?.data?.humanValidated).toMatchObject({ by: "Ana" }));
    expect(last?.events?.at(-1)).toMatchObject({ node: "review", by: "person:Ana" });
  });

  it("an approval changed outside the editor is put back, and the person told", async () => {
    let last: DiagramTemplate | undefined;
    const doc = factory();
    mount(<Host initial={doc} onDoc={(t) => (last = t)} />);
    // An agent writes an approval into the file.
    hostSet({
      ...doc,
      nodes: doc.nodes.map((n) => (n.id === "review" ? { ...n, data: { humanValidated: { by: "bot", at: "2026-12-09T00:00:00Z" } } } : n)),
    });
    await waitFor(() => expect(screen.getByText(/Only a person approves, here in the editor/)).toBeTruthy());
    expect(find(last, "review")?.data?.humanValidated).toBeUndefined();
  });
});
