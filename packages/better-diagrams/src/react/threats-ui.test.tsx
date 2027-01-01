/**
 * @vitest-environment jsdom
 *
 * Threats and column lineage in the editor: added and settled in the
 * inspector, listed in their panel, shown and hidden from the View menu.
 */
import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ArchitectureStudio } from "./ArchitectureStudio";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";

vi.mock("./JsonCodeEditor", () => ({
  JsonCodeEditor: () => <textarea aria-label="Diagram JSON" />,
}));

const example = (name: string) => validateTemplate(JSON.parse(readFileSync(resolve(process.cwd(), `../../templates/examples/methods/${name}.json`), "utf8")));
const till = (extra: object = {}) =>
  validateTemplate({
    version: 1,
    nodes: [{ id: "till", label: "Till", kind: "dfd-process", x: 0, y: 0, ...extra }, { id: "bank", label: "Bank", kind: "dfd-entity", x: 400, y: 0 }],
    edges: [{ id: "pay", source: "till", target: "bank", label: "Card details" }],
  } as never) as DiagramTemplate;

function mount(template: DiagramTemplate, props: Record<string, unknown> = {}) {
  const onChange = vi.fn();
  const { container } = render(<ArchitectureStudio defaultValue={template} onChange={onChange} {...props} />, {
    container: Object.assign(document.body.appendChild(document.createElement("div")), { style: "width: 1200px; height: 800px" }),
  });
  const node = (id: string) => container.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)!;
  const latest = () => onChange.mock.calls.at(-1)?.[0] as DiagramTemplate;
  return { container, node, latest, onChange };
}
const view = async (user: ReturnType<typeof userEvent.setup>, name: RegExp) => {
  await user.click(screen.getAllByRole("button", { name: /^View/ })[0]!);
  await user.click((screen.queryAllByRole("checkbox", { name })[0] ?? (await screen.findAllByRole("menuitem", { name }))[0])!);
};

describe("threats", () => {
  it("are added and settled in the inspector", async () => {
    const user = userEvent.setup();
    const studio = mount(till());
    await waitFor(() => expect(studio.node("till")).toBeTruthy());
    fireEvent.click(studio.node("till"));
    const field = await screen.findByLabelText("What could happen, for the new threat");
    await user.type(field, "Someone else uses it{Enter}");
    await waitFor(() => expect(studio.latest()?.nodes[0]!.threats).toEqual([{ type: "spoofing", text: "Someone else uses it" }]));
    expect(studio.node("till")).toHaveTextContent("1 threat open");
    // The next one asks about the next kind.
    expect(screen.getByLabelText("Kind of the new threat")).toHaveTextContent("Tampering");
  });

  it("only tagged become a list when one of them is changed, and its other tags stay", async () => {
    const user = userEvent.setup();
    const studio = mount(till({ tags: ["pci", "tampering"] }));
    await waitFor(() => expect(studio.node("till")).toBeTruthy());
    fireEvent.click(studio.node("till"));
    const row = await screen.findByRole("group", { name: "Tampering, open" });
    await user.type(within(row).getByLabelText("What could happen"), "x");
    await waitFor(() => expect(studio.latest()?.nodes[0]).toMatchObject({ tags: ["pci"], threats: [{ type: "tampering", text: "x" }] }));
  });

  it("are listed, the open ones first, in a panel of their own", async () => {
    const user = userEvent.setup();
    const studio = mount(example("dfd-threat-model"));
    await view(user, /^Threats/);
    const panel = await screen.findByRole("region", { name: "Threats" });
    const items = within(panel).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Open");
    expect(items.at(-1)).not.toHaveTextContent(/^Open/);
    await user.click(within(panel).getByLabelText("Only the open ones"));
    expect(within(panel).getAllByRole("listitem").length).toBeLessThan(items.length);
    expect(studio.onChange).not.toHaveBeenCalled();
  });

  it("leave the canvas from the View menu", async () => {
    const user = userEvent.setup();
    const studio = mount(till({ threats: [{ type: "tampering" }] }));
    await waitFor(() => expect(studio.node("till")).toHaveTextContent("1 threat open"));
    await view(user, /^Show threats/);
    await waitFor(() => expect(studio.latest()?.settings).toEqual({ threats: "hide" }));
    expect(studio.node("till")).not.toHaveTextContent("1 threat open");
  });

  it("leave a reader's canvas without a word being written", async () => {
    const user = userEvent.setup();
    const studio = mount(till({ threats: [{ type: "tampering" }] }), { readOnly: true });
    await waitFor(() => expect(studio.node("till")).toHaveTextContent("1 threat open"));
    await view(user, /^Show threats/);
    await waitFor(() => expect(studio.node("till")).not.toHaveTextContent("1 threat open"));
    expect(studio.onChange).not.toHaveBeenCalled();
  });
});

describe("column lineage", () => {
  it("is drawn on the canvas when the document asks, with its row in the legend", async () => {
    const studio = mount(example("data-lineage"));
    await waitFor(() => expect(studio.node("revenue")).toBeTruthy());
    expect(within(studio.container).getAllByText("Column lineage").length).toBeGreaterThan(0);
  });

  it("is switched from the View menu, which only a document with some has", async () => {
    const user = userEvent.setup();
    const studio = mount(example("data-lineage"));
    await waitFor(() => expect(studio.node("revenue")).toBeTruthy());
    await view(user, /^Show lineage/);
    await waitFor(() => expect(studio.latest()).toBeTruthy());
    expect(studio.latest().settings?.lineage).toBeUndefined();
    expect(studio.latest().lineage).toHaveLength(10);
  });
});
