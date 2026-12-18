/**
 * @vitest-environment jsdom
 *
 * host-diagram.test.tsx — what the canvas says about the diagram itself:
 * the C4 level a drill has reached, the key to the notation in the legend,
 * and the things drawn as an icon on their own rather than as a box.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ArchitectureStudio } from "./ArchitectureStudio";
import { validateTemplate, type DiagramTemplate } from "../contract/schema";

afterEach(cleanup);

function mount(ui: React.ReactElement) {
  return render(ui, {
    container: Object.assign(document.body.appendChild(document.createElement("div")), {
      style: "width: 1200px; height: 800px",
    }),
  });
}

/** The last document `onChange` reported. */
const last = (onChange: ReturnType<typeof vi.fn>) => onChange.mock.calls.at(-1)?.[0] as DiagramTemplate;

const node = (id: string, label: string, kind: string, extra: Record<string, unknown> = {}) => ({
  id,
  label,
  kind,
  icon: "none",
  description: "",
  parentId: null,
  x: 0,
  y: 0,
  ...extra,
});

/** A system with its containers one drill down, and a container with a component in it. */
const model = (meta?: Record<string, unknown>, settings?: Record<string, unknown>) =>
  validateTemplate({
    version: 1,
    meta: { title: "Clinic", ...meta },
    ...(settings ? { settings } : {}),
    nodes: [
      node("user", "Patient", "actor", { x: 0, y: 100 }),
      node("booking", "Booking system", "system", { x: 300, y: 100 }),
      node("api", "Booking API", "service", { parentId: "booking", x: 0, y: 0 }),
      node("db", "Appointments", "database", { parentId: "booking", x: 300, y: 0 }),
      node("handler", "Slot handler", "service", { parentId: "api", x: 0, y: 0 }),
    ],
    edges: [
      { id: "e1", source: "user", target: "api", label: "books" },
      { id: "e2", source: "api", target: "db", label: "writes", color: "amber", style: "dashed" },
    ],
  });

async function drillInto(label: string) {
  fireEvent.doubleClick(await screen.findByText(label));
  await waitFor(() => expect(screen.getByRole("navigation", { name: "Diagram level" })).toBeInTheDocument(), { timeout: 2000 });
}
const pill = () => screen.getByRole("navigation", { name: "Diagram level" }).querySelector(".as-focusbar__level")!.textContent;

describe("the C4 level a drill has reached", () => {
  it("counts on from a context: inside the system is its containers", async () => {
    mount(<ArchitectureStudio defaultValue={model({ level: "context" })} welcome={false} />);
    await drillInto("Booking system");
    expect(pill()).toBe("C2 · Containers");
  });

  it("counts on from the level the document states: inside a container is its components", async () => {
    mount(<ArchitectureStudio defaultValue={model({ level: "container" })} welcome={false} />);
    await drillInto("Booking system");
    expect(pill()).toBe("C3 · Components");
  });

  it("reads the top canvas when the document doesn't say: a database on it makes it the container level", async () => {
    const doc = validateTemplate({
      version: 1,
      nodes: [
        node("api", "Orders API", "service", { x: 0, y: 0 }),
        node("db", "Orders", "database", { x: 300, y: 0 }),
        node("handler", "Order handler", "service", { parentId: "api" }),
      ],
      edges: [],
    });
    mount(<ArchitectureStudio defaultValue={doc} welcome={false} />);
    await drillInto("Orders API");
    expect(pill()).toBe("C3 · Components");
  });

  it("numbers the levels of a plan, which has no C4 level", async () => {
    const plan = validateTemplate({
      version: 1,
      nodes: [node("a", "Ship it", "task"), node("b", "Write it", "task", { x: 300 }), node("c", "A part", "task", { parentId: "a" })],
      edges: [],
    });
    mount(<ArchitectureStudio defaultValue={plan} welcome={false} />);
    await drillInto("Ship it");
    expect(pill()).toBe("Level 2");
  });

  it("is stated from the View menu, as one edit", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    mount(<ArchitectureStudio defaultValue={model()} onChange={onChange} welcome={false} />);
    await user.click(screen.getByRole("button", { name: /^View/ }));
    const group = screen.getByRole("group", { name: "Top level" });
    // Nothing stated yet: people and a system make it the context.
    expect(within(group).getByRole("radio", { name: /Automatic \(context\)/ })).toBeChecked();
    await user.click(within(group).getByRole("radio", { name: "Containers" }));
    expect(last(onChange).meta?.level).toBe("container");
    // The menu stays open on a choice, as its other radios do.
    await user.click(within(screen.getByRole("group", { name: "Top level" })).getByRole("radio", { name: /Automatic/ }));
    expect(last(onChange).meta?.level).toBeUndefined();
  });

  it("is not offered to a flat document, or to a viewer", async () => {
    const user = userEvent.setup();
    const flat = validateTemplate({ version: 1, nodes: [node("api", "API", "service")], edges: [] });
    const first = mount(<ArchitectureStudio defaultValue={flat} welcome={false} />);
    await user.click(screen.getByRole("button", { name: /^View/ }));
    expect(screen.queryByRole("group", { name: "Top level" })).toBeNull();
    first.unmount();
    mount(<ArchitectureStudio defaultValue={model({ level: "context" })} welcome={false} readOnly />);
    await user.click(screen.getByRole("button", { name: /^View/ }));
    expect(screen.queryByRole("group", { name: "Top level" })).toBeNull();
  });
});

describe("the key to the notation", () => {
  const SHOWN = { legend: { symbols: "show", lineColors: { amber: "Patient data" } } };
  const rows = (name: string) => within(screen.getByRole("list", { name })).getAllByRole("listitem").map((row) => row.textContent);

  it("is not in the legend unless the document asks", () => {
    mount(<ArchitectureStudio defaultValue={model()} welcome={false} />);
    expect(screen.queryByRole("list", { name: "Elements" })).toBeNull();
  });

  it("lists what this canvas draws: its kinds of element, and what its lines mean", async () => {
    mount(<ArchitectureStudio defaultValue={model({ level: "context" }, SHOWN)} welcome={false} />);
    // The top canvas: the actor and the system. What is inside the system is a drill away.
    await waitFor(() => expect(rows("Elements")).toEqual(["Actor", "System"]));
    await drillInto("Booking system");
    await waitFor(() => expect(rows("Elements")).toEqual(["Service", "Database"]));
    expect(rows("Lines")).toEqual(["Synchronous1", "Asynchronous1", "Patient data1"]);
  });

  it("is switched on from the View menu, in the document", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    mount(<ArchitectureStudio defaultValue={model()} onChange={onChange} welcome={false} />);
    await user.click(screen.getByRole("button", { name: /^View/ }));
    await user.click(screen.getByRole("checkbox", { name: "Symbol key" }));
    expect(last(onChange).settings?.legend).toEqual({ symbols: "show" });
    expect(await screen.findByRole("list", { name: "Elements" })).toBeInTheDocument();
  });

  it("is a viewer's own view in a read-only editor", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    mount(<ArchitectureStudio defaultValue={model()} onChange={onChange} welcome={false} readOnly />);
    await user.click(screen.getByRole("button", { name: /^View/ }));
    await user.click(screen.getByRole("checkbox", { name: "Symbol key" }));
    expect(await screen.findByRole("list", { name: "Elements" })).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("is the host's to force on, or to leave out with the whole legend", async () => {
    const user = userEvent.setup();
    const forced = mount(<ArchitectureStudio defaultValue={model()} welcome={false} legend="symbols" />);
    expect(await screen.findByRole("list", { name: "Elements" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^View/ }));
    // Decided by the host: there is nothing for the menu to offer.
    expect(screen.queryByRole("checkbox", { name: "Symbol key" })).toBeNull();
    forced.unmount();
    const { container } = mount(<ArchitectureStudio defaultValue={model(undefined, SHOWN)} welcome={false} legend={false} />);
    expect(container.querySelector(".as-legend")).toBeNull();
  });

  it("takes what a line means, typed into its row", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    mount(<ArchitectureStudio defaultValue={model({ level: "context" }, { legend: { symbols: "show" } })} onChange={onChange} welcome={false} />);
    await drillInto("Booking system");
    // The amber line has no meaning yet: its row asks for one.
    await user.click(await screen.findByRole("button", { name: /Meaning of amber lines/ }));
    await user.type(screen.getByRole("textbox", { name: "Meaning of amber lines" }), "Patient data{Enter}");
    expect(last(onChange).settings?.legend).toEqual({ symbols: "show", lineColors: { amber: "Patient data" } });
    // A style's own words replace the usual convention; emptied, the convention is back.
    await user.click(screen.getByRole("button", { name: /Meaning of dashed lines/ }));
    await user.type(screen.getByRole("textbox", { name: "Meaning of dashed lines" }), "Event{Enter}");
    expect(last(onChange).settings?.legend?.lineStyles).toEqual({ dashed: "Event" });
    await user.click(screen.getByRole("button", { name: /Meaning of dashed lines/ }));
    await user.clear(screen.getByRole("textbox", { name: "Meaning of dashed lines" }));
    await user.keyboard("{Enter}");
    expect(last(onChange).settings?.legend?.lineStyles).toBeUndefined();
    expect(screen.getByRole("button", { name: /Meaning of dashed lines: Asynchronous/ })).toBeInTheDocument();
  });

  it("is plain text to a viewer", async () => {
    mount(<ArchitectureStudio defaultValue={model({ level: "context" }, SHOWN)} welcome={false} readOnly />);
    await screen.findByRole("list", { name: "Elements" });
    expect(screen.queryByRole("button", { name: /Meaning of/ })).toBeNull();
  });
});

describe("an icon on its own", () => {
  const doc = validateTemplate({
    version: 1,
    nodes: [
      node("user", "Patient", "actor", { x: 0, y: 0 }),
      node("kit", "Field laptop", "icon", { icon: "laptop", x: 300, y: 0, captionSide: "right" }),
      node("api", "API", "service", { icon: "box", x: 600, y: 0 }),
    ],
    edges: [],
  });
  const nodeEl = (container: HTMLElement, id: string) => container.querySelector(`.react-flow__node[data-id="${id}"]`) as HTMLElement;

  it("is drawn as its icon, as large as its box, with its name beside it and nothing of a card", () => {
    const { container } = mount(<ArchitectureStudio defaultValue={doc} welcome={false} />);
    const actor = nodeEl(container, "user");
    expect(actor.querySelector(".as-node--icon.as-node--glyph")).toBeInTheDocument();
    expect(actor.querySelector(".as-node__body")).toBeNull();
    // 48px box: the icon nearly fills it. An actor with no icon of its own wears its kind's.
    expect(actor.querySelector(".as-node__glyphicon svg")?.getAttribute("width")).toBe("44");
    expect(within(actor).getByText("Patient").closest(".as-node__caption")).toHaveClass("as-node__caption--bottom");
    // The side the document states.
    expect(within(nodeEl(container, "kit")).getByText("Field laptop").closest(".as-node__caption")).toHaveClass("as-node__caption--right");
    // A card is still a card.
    expect(nodeEl(container, "api").querySelector(".as-node__body")).toBeInTheDocument();
  });

  it("has its size and the side of its name in the inspector", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = mount(<ArchitectureStudio defaultValue={doc} onChange={onChange} welcome={false} />);
    fireEvent.click(nodeEl(container, "kit"));
    const sizes = await screen.findByRole("group", { name: "Icon size" });
    expect(within(sizes).getByRole("button", { name: /Medium icon/ })).toHaveAttribute("aria-pressed", "true");
    await user.click(within(sizes).getByRole("button", { name: /Large icon/ }));
    const resized = last(onChange).nodes.find((n) => n.id === "kit")!;
    // 72 across, and still centred where it was.
    expect([resized.w, resized.h, resized.x, resized.y]).toEqual([72, 72, 288, -12]);
    expect(screen.getByLabelText("Name position")).toBeInTheDocument();
  });

  it("offers neither to a card", async () => {
    const { container } = mount(<ArchitectureStudio defaultValue={doc} welcome={false} />);
    fireEvent.click(nodeEl(container, "api"));
    await screen.findByRole("region", { name: "Selection inspector" });
    expect(screen.queryByRole("group", { name: "Icon size" })).toBeNull();
    expect(screen.queryByLabelText("Name position")).toBeNull();
  });

  it("is on the Insert menu, as an actor and as an icon", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    mount(<ArchitectureStudio defaultValue={doc} onChange={onChange} welcome={false} />);
    await user.click(screen.getByRole("button", { name: /^Insert/ }));
    await user.click(screen.getByRole("menuitem", { name: /^Actor/ }));
    await waitFor(() => expect(last(onChange)?.nodes.filter((n) => n.kind === "actor")).toHaveLength(2));
    const added = last(onChange).nodes.at(-1)!;
    expect([added.kind, added.icon, added.w, added.h]).toEqual(["actor", "user", 48, 48]);
  });

  it("arrives at its own size, like any mark whose name stands beside it", async () => {
    // A new box is born wide enough for its name. A glyph carries its name
    // beside it, so the same fit made a new start event a 140px ellipse.
    const user = userEvent.setup();
    const onChange = vi.fn();
    const flow = validateTemplate({ version: 1, nodes: [node("step", "Check stock", "process")], edges: [] });
    mount(<ArchitectureStudio defaultValue={flow} onChange={onChange} welcome={false} />);
    await user.click(screen.getByRole("button", { name: /^Insert/ }));
    await user.click(screen.getAllByRole("menuitem").find((item) => /^Start event/.test(item.textContent ?? ""))!);
    await waitFor(() => expect(last(onChange)?.nodes.some((n) => n.kind === "start")).toBe(true));
    const start = last(onChange).nodes.find((n) => n.kind === "start")!;
    expect([start.w, start.h]).toEqual([36, 36]);
  });

  it("shows a host's own SVG icon as a picture", () => {
    const registry = { icons: { crest: '<svg viewBox="0 0 24 24"><rect width="24" height="24" fill="#0f766e"/></svg>' } };
    const own = { version: 1, nodes: [node("c", "Clinic", "icon", { icon: "crest" }), node("s", "Service", "service", { icon: "crest", x: 300 })], edges: [] };
    const { container } = mount(<ArchitectureStudio defaultValue={own as never} registry={registry} welcome={false} />);
    const pictures = [...container.querySelectorAll<HTMLImageElement>(".react-flow__node img")];
    expect(pictures).toHaveLength(2);
    expect(pictures.every((img) => img.src.startsWith("data:image/svg+xml"))).toBe(true);
    expect(nodeEl(container, "c").querySelector("img")?.getAttribute("width")).toBe("44");
  });
});
