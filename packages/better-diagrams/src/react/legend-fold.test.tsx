/**
 * @vitest-environment jsdom
 *
 * The corner legend's sections fold down to their titles: a click on a title
 * hides the rows under it and another brings them back, for an editor and a
 * reader alike — and a host can hold the folds itself (`legendFolded`), start
 * them somewhere (`defaultLegendFolded`), hear of them, and set them from the
 * ref. A filter that is on stays in view, folded or not: it is the way back.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRef } from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ArchitectureStudio, type StudioHandle } from "./ArchitectureStudio";
import { clearWelcomeSuppression } from "./WelcomeModal";
import { validateTemplate } from "../contract/schema";
import { LEGEND_SECTIONS, legendSections } from "./legend-sections";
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

/** A plan with people on it, and the key to its notation asked for. */
const PLAN = validateTemplate({
  version: 1,
  settings: { legend: { symbols: "show" } },
  nodes: [
    { id: "spec", label: "Spec", kind: "task", x: 0, y: 0, storyPoints: 2, assignees: ["Ana"], done: true },
    { id: "api", label: "API", kind: "task", x: 300, y: 0, storyPoints: 5, assignees: ["Ana"] },
    { id: "ui", label: "UI", kind: "task", x: 300, y: 200, storyPoints: 3, assignees: ["Ravi"], date: "2020-01-01" },
  ],
  edges: [{ id: "s-a", source: "spec", target: "api" }],
});

const fold = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}$`, "i") });
const plan = () => screen.getByRole("group", { name: "Plan" });
/** A section's rows that can be pressed: everything in it but its title. */
const rowsOf = (name: string) =>
  within(screen.getByRole("group", { name }))
    .queryAllByRole("button")
    .filter((b) => b.hasAttribute("aria-pressed"))
    .map((b) => b.textContent);

beforeEach(() => clearWelcomeSuppression());

describe("folding the legend", () => {
  it("folds a section down to its title with a click on the title, and opens it with another", async () => {
    const user = userEvent.setup();
    const onFolded = vi.fn();
    mount(<ArchitectureStudio defaultValue={PLAN} welcome={false} onLegendFoldedChange={onFolded} />);
    await screen.findByRole("group", { name: "Plan" });
    expect(plan().textContent).toContain("1 overdue");
    expect(fold("Plan").getAttribute("aria-expanded")).toBe("true");
    await user.click(fold("Plan"));
    expect(fold("Plan").getAttribute("aria-expanded")).toBe("false");
    expect(plan().textContent).toBe("Plan");
    expect(onFolded).toHaveBeenLastCalledWith(["plan"]);
    // The key folds the same way, and the list comes back in the legend's order.
    await user.click(fold("Elements"));
    expect(within(screen.getByRole("list", { name: "Elements" })).queryAllByRole("listitem")).toEqual([]);
    expect(onFolded).toHaveBeenLastCalledWith(["elements", "plan"]);
    await user.click(fold("Plan"));
    expect(plan().textContent).toContain("1 overdue");
    expect(onFolded).toHaveBeenLastCalledWith(["elements"]);
  });

  it("folds for a reader too: a view, not an edit", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    mount(<ArchitectureStudio defaultValue={PLAN} welcome={false} readOnly onChange={onChange} />);
    await screen.findByRole("group", { name: "People" });
    expect(rowsOf("People")).toHaveLength(2);
    await user.click(fold("People"));
    expect(rowsOf("People")).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps the filter that is on in view, folded: the way back to everything", async () => {
    const user = userEvent.setup();
    mount(<ArchitectureStudio defaultValue={PLAN} welcome={false} />);
    await screen.findByRole("group", { name: "Plan" });
    await user.click(within(plan()).getByRole("button", { name: /1 overdue/ }));
    await user.click(within(screen.getByRole("group", { name: "People" })).getByRole("button", { name: /Ana/ }));
    await user.click(fold("Plan"));
    await user.click(fold("People"));
    // Only what is on: the overdue filter, and Ana — each still a way back.
    expect(rowsOf("Plan")).toEqual(["1 overdue×"]);
    expect(rowsOf("People")).toEqual([expect.stringMatching(/^Ana/)]);
    await user.click(within(plan()).getByRole("button", { name: /1 overdue/ }));
    expect(rowsOf("Plan")).toEqual([]);
  });

  it("starts from the host's folds, and is the host's to hold", async () => {
    const user = userEvent.setup();
    const first = mount(<ArchitectureStudio defaultValue={PLAN} welcome={false} defaultLegendFolded={["plan", "nonsense" as never]} />);
    await screen.findByRole("group", { name: "Plan" });
    expect(fold("Plan").getAttribute("aria-expanded")).toBe("false");
    expect(fold("People").getAttribute("aria-expanded")).toBe("true");
    first.unmount();
    // Controlled: a click asks, and nothing folds until the host says so.
    const onFolded = vi.fn();
    const { rerender } = mount(<ArchitectureStudio defaultValue={PLAN} welcome={false} legendFolded={[]} onLegendFoldedChange={onFolded} />);
    await screen.findByRole("group", { name: "Plan" });
    await user.click(fold("Plan"));
    expect(onFolded).toHaveBeenLastCalledWith(["plan"]);
    expect(fold("Plan").getAttribute("aria-expanded")).toBe("true");
    rerender(<ArchitectureStudio defaultValue={PLAN} welcome={false} legendFolded={["plan"]} onLegendFoldedChange={onFolded} />);
    expect(fold("Plan").getAttribute("aria-expanded")).toBe("false");
  });

  it("is read and set from the ref", async () => {
    const ref = createRef<StudioHandle>();
    mount(<ArchitectureStudio ref={ref} defaultValue={PLAN} welcome={false} />);
    await screen.findByRole("group", { name: "Plan" });
    expect(ref.current!.getLegendFolded()).toEqual([]);
    act(() => ref.current!.setLegendFolded(["people", "plan"]));
    await waitFor(() => expect(fold("Plan").getAttribute("aria-expanded")).toBe("false"));
    expect(ref.current!.getLegendFolded()).toEqual(["plan", "people"]);
  });

  it("tells an exporter what the screen has folded, for the page to open that way", async () => {
    const user = userEvent.setup();
    const ref = createRef<StudioHandle>();
    let seen: ExportContext | undefined;
    mount(
      <ArchitectureStudio
        ref={ref}
        defaultValue={PLAN}
        welcome={false}
        registry={{ exporters: { page: { label: "Page", fullDocument: true, run: (ctx) => void (seen = ctx) } } }}
      />,
    );
    await screen.findByRole("group", { name: "Plan" });
    await act(() => ref.current!.exportAs("page", { download: false }));
    expect(seen!.legendFolded).toBeUndefined();
    await user.click(fold("Plan"));
    await act(() => ref.current!.exportAs("page", { download: false }));
    expect(seen!.legendFolded).toEqual(["plan"]);
  });
});

describe("legendSections", () => {
  it("keeps the sections it knows, once each, in the legend's order", () => {
    expect(legendSections(["people", "plan", "people", "bogus", 3])).toEqual(["plan", "people"]);
    expect(legendSections(undefined)).toEqual([]);
    expect(legendSections([...LEGEND_SECTIONS].reverse())).toEqual([...LEGEND_SECTIONS]);
  });
});
