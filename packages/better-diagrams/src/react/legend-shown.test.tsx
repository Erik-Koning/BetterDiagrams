/**
 * @vitest-environment jsdom
 *
 * The corner legend is hidden and brought back from the View menu's Legend
 * check, for an editor and a reader alike — and a host can hold that itself
 * (`legendShown`), start it somewhere (`defaultLegendShown`), hear of it, and
 * set it from the ref. Only the screen: the document is not touched, and a
 * picture exported keeps its legend.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRef } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ArchitectureStudio, type StudioHandle } from "./ArchitectureStudio";
import { clearWelcomeSuppression } from "./WelcomeModal";
import { validateTemplate } from "../contract/schema";
import type { ExportContext } from "./registry-types";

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

/** A plan with people on it: a legend with a Plan and a People section. */
const PLAN = validateTemplate({
  version: 1,
  nodes: [
    { id: "spec", label: "Spec", kind: "task", x: 0, y: 0, storyPoints: 2, assignees: ["Ana"], done: true },
    { id: "api", label: "API", kind: "task", x: 300, y: 0, storyPoints: 5, assignees: ["Ana"] },
    { id: "ui", label: "UI", kind: "task", x: 300, y: 200, storyPoints: 3, assignees: ["Ravi"] },
  ],
  edges: [{ id: "s-a", source: "spec", target: "api" }],
});

/** Two boxes and a line: nothing a legend would explain. */
const PLAIN = validateTemplate({
  version: 1,
  nodes: [
    { id: "a", label: "A", kind: "service", x: 0, y: 0 },
    { id: "b", label: "B", kind: "service", x: 300, y: 0 },
  ],
  edges: [{ id: "e", source: "a", target: "b" }],
});

const legend = () => document.querySelector(".as-legend");
const check = (name: string) => screen.queryByRole("checkbox", { name }) as HTMLInputElement | null;
/** Open the View menu, and be sure it is open: a check that is not offered is then really not there. */
const openView = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole("button", { name: /^View/ }));
  expect(screen.getByRole("menuitem", { name: /Keyboard shortcuts/ })).toBeInTheDocument();
};

beforeEach(() => clearWelcomeSuppression());

describe("hiding the legend", () => {
  it("hides the legend from the View menu, and brings it back", async () => {
    const user = userEvent.setup();
    const onShown = vi.fn();
    const onChange = vi.fn();
    mount(<ArchitectureStudio defaultValue={PLAN} welcome={false} onLegendShownChange={onShown} onChange={onChange} />);
    await screen.findByRole("group", { name: "Plan" });
    await openView(user);
    expect(check("Legend")!.checked).toBe(true);
    await user.click(check("Legend")!);
    expect(legend()).toBeNull();
    expect(check("Legend")!.checked).toBe(false);
    expect(onShown).toHaveBeenLastCalledWith(false);
    await user.click(check("Legend")!);
    expect(screen.getByRole("group", { name: "Plan" })).toBeInTheDocument();
    expect(onShown).toHaveBeenLastCalledWith(true);
    expect(onShown).toHaveBeenCalledTimes(2);
    // A view, not an edit.
    expect(onChange).not.toHaveBeenCalled();
  });

  it("hides for a reader too", async () => {
    const user = userEvent.setup();
    mount(<ArchitectureStudio defaultValue={PLAN} welcome={false} readOnly />);
    await screen.findByRole("group", { name: "People" });
    await openView(user);
    await user.click(check("Legend")!);
    expect(legend()).toBeNull();
  });

  it("starts where the host says, and is the host's to hold", async () => {
    const user = userEvent.setup();
    const first = mount(<ArchitectureStudio defaultValue={PLAN} welcome={false} defaultLegendShown={false} />);
    await screen.findByText("Spec");
    expect(legend()).toBeNull();
    // Hidden, and still offered: the way back.
    await openView(user);
    await user.click(check("Legend")!);
    expect(screen.getByRole("group", { name: "Plan" })).toBeInTheDocument();
    first.unmount();
    // Controlled: a click asks, and nothing changes until the host says so.
    const onShown = vi.fn();
    const { rerender } = mount(<ArchitectureStudio defaultValue={PLAN} welcome={false} legendShown onLegendShownChange={onShown} />);
    await screen.findByRole("group", { name: "Plan" });
    await openView(user);
    await user.click(check("Legend")!);
    expect(onShown).toHaveBeenLastCalledWith(false);
    expect(legend()).not.toBeNull();
    rerender(<ArchitectureStudio defaultValue={PLAN} welcome={false} legendShown={false} onLegendShownChange={onShown} />);
    expect(legend()).toBeNull();
  });

  it("is read and set from the ref, several calls in one handler", async () => {
    const ref = createRef<StudioHandle>();
    const onShown = vi.fn();
    mount(<ArchitectureStudio ref={ref} defaultValue={PLAN} welcome={false} onLegendShownChange={onShown} />);
    await screen.findByRole("group", { name: "Plan" });
    expect(ref.current!.getLegendShown()).toBe(true);
    let read: unknown;
    act(() => {
      ref.current!.setLegendShown(false);
      read = ref.current!.getLegendShown();
      // Asked for what it already is: nothing to tell the host.
      ref.current!.setLegendShown(false);
    });
    expect(read).toBe(false);
    await waitFor(() => expect(legend()).toBeNull());
    expect(onShown.mock.calls).toEqual([[false]]);
    act(() => ref.current!.setLegendShown(true));
    await screen.findByRole("group", { name: "Plan" });
    expect(ref.current!.getLegendShown()).toBe(true);
  });

  it("is offered only where there is a legend to hide", async () => {
    const user = userEvent.setup();
    // Nothing to explain: no legend, and no check for it.
    const plain = mount(<ArchitectureStudio defaultValue={PLAIN} welcome={false} />);
    await screen.findByText("A");
    await openView(user);
    expect(legend()).toBeNull();
    expect(check("Legend")).toBeNull();
    expect(check("Symbol key")).not.toBeNull();
    plain.unmount();
    // The host said no legend at all: nothing for the menu to bring back.
    const ref = createRef<StudioHandle>();
    const none = mount(<ArchitectureStudio ref={ref} defaultValue={PLAN} welcome={false} legend={false} />);
    await screen.findByText("Spec");
    await openView(user);
    expect(check("Legend")).toBeNull();
    act(() => ref.current!.setLegendShown(true));
    expect(legend()).toBeNull();
    none.unmount();
    // The hierarchy draws no legend, so there is none to hide there.
    mount(<ArchitectureStudio defaultValue={PLAN} welcome={false} defaultView="hierarchy" />);
    await openView(user);
    expect(check("Legend")).toBeNull();
  });

  it("comes back when the symbol key is asked for", async () => {
    const user = userEvent.setup();
    mount(<ArchitectureStudio defaultValue={PLAN} welcome={false} defaultLegendShown={false} />);
    await screen.findByText("Spec");
    await openView(user);
    await user.click(check("Symbol key")!);
    expect(await screen.findByRole("list", { name: "Elements" })).toBeInTheDocument();
    expect(check("Legend")!.checked).toBe(true);
    // Taking the key away again hides nothing else.
    await user.click(check("Symbol key")!);
    expect(screen.getByRole("group", { name: "Plan" })).toBeInTheDocument();
  });

  it("leaves the picture its legend: a reader's key is exported, hidden on screen or not", async () => {
    const user = userEvent.setup();
    const ref = createRef<StudioHandle>();
    let seen: ExportContext | undefined;
    mount(
      <ArchitectureStudio
        ref={ref}
        defaultValue={PLAN}
        welcome={false}
        readOnly
        registry={{ exporters: { picture: { label: "Picture", run: (ctx) => void (seen = ctx) } } }}
      />,
    );
    await screen.findByRole("group", { name: "Plan" });
    await openView(user);
    await user.click(check("Symbol key")!);
    await user.click(check("Legend")!);
    expect(legend()).toBeNull();
    await act(() => ref.current!.exportAs("picture", { download: false }));
    expect(seen!.template.settings?.legend).toEqual({ symbols: "show" });
  });
});
