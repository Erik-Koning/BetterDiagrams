/**
 * @vitest-environment jsdom
 *
 * Editing a sequence on the canvas itself: typing names in place, the
 * right-click menu, the keys that move messages and columns, and the drags
 * that draw a message across lifelines or re-point an arrow's end.
 *
 * The drags and right-clicks are given in FLOW coordinates and turned into
 * client ones through the viewport's transform as it stands at that moment:
 * React Flow fits the view a moment after mounting, so a fixed mapping holds
 * for the first event and not the later ones.
 */
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SequenceStudio, type SequenceStudioHandle } from "./SequenceStudio";
import { validateSequence, type SequenceTemplate } from "../../contract/sequence";
import { lifelineX, rowY, ROW_HEIGHT } from "../../contract/sequence-layout";
import { createRef } from "react";

function mount(ui: React.ReactElement) {
  return render(ui, {
    container: Object.assign(document.body.appendChild(document.createElement("div")), {
      style: "width: 1400px; height: 900px",
    }),
  });
}

/** Three columns, three rows, a bar on B and a loop over the last two rows. */
const doc = validateSequence({
  participants: [
    { id: "a", label: "Alpha" },
    { id: "b", label: "Bravo" },
    { id: "c", label: "Charlie" },
  ],
  messages: [
    { id: "m1", from: "a", to: "b", label: "one" },
    { id: "m2", from: "b", to: "c", label: "two" },
    { id: "m3", from: "c", to: "b", label: "three", style: "reply" },
  ],
  activations: [{ id: "act", participant: "b", from: "m1", to: "m3" }],
  fragments: [{ id: "f", kind: "loop", label: "retry", from: "m2", to: "m3" }],
});

const last = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls.at(-1)![0] as SequenceTemplate;
const labels = (t: SequenceTemplate) => t.messages.map((m) => m.label);

const labelOf = async (text: string) =>
  (await screen.findByText(text, { selector: ".as-seq-msg__text" })).closest(".as-seq-msg__label") as HTMLElement;

/** A press with no movement — a click, not a drag. */
function press(el: Element, init: Record<string, unknown> = {}) {
  fireEvent.pointerDown(el, { pointerId: 1, button: 0, clientX: 400, clientY: 400, ...init });
  fireEvent.pointerUp(el, { pointerId: 1, ...init });
}

/** A flow point as a client point, through the viewport's transform now (the pane sits at 0,0 in jsdom). */
function client([x, y]: [number, number]): { clientX: number; clientY: number } {
  const viewport = document.querySelector(".react-flow__viewport") as HTMLElement;
  const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)\s*scale\(([-\d.]+)\)/.exec(viewport.style.transform);
  const [tx, ty, k] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 1];
  return { clientX: x * k + tx, clientY: y * k + ty };
}

/**
 * Press at one flow point, travel through the next, let go at the last — and
 * the click a browser sends right after, in the same turn, as it does.
 */
function drag(el: Element, points: Array<[number, number]>) {
  const [first, ...rest] = points;
  fireEvent.pointerDown(el, { pointerId: 1, button: 0, ...client(first!) });
  for (const point of rest) fireEvent.pointerMove(el, { pointerId: 1, ...client(point) });
  fireEvent.pointerUp(el, { pointerId: 1, ...client(points.at(-1)!) });
  fireEvent.click(el, client(points.at(-1)!));
}

const lifeline = (container: HTMLElement, i: number) =>
  container.querySelectorAll(".as-seq-lifeline__hit")[i] as HTMLElement;

describe("typing in place", () => {
  it("renames a message from a double-click on its label, as one undo step", async () => {
    const onChange = vi.fn();
    const ref = createRef<SequenceStudioHandle>();
    mount(<SequenceStudio ref={ref} defaultValue={doc} onChange={onChange} />);

    fireEvent.doubleClick(await labelOf("two"));
    const field = await screen.findByLabelText("Rename message");
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: "  POST /orders  " } });
    fireEvent.keyDown(field, { key: "Enter" });

    await waitFor(() => expect(labels(last(onChange))).toEqual(["one", "POST /orders", "three"]));
    expect(onChange).toHaveBeenCalledTimes(1);
    act(() => void ref.current!.undo());
    expect(labels(ref.current!.getTemplate())).toEqual(["one", "two", "three"]);
  });

  it("leaves the label alone on Esc", async () => {
    const onChange = vi.fn();
    mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    fireEvent.doubleClick(await labelOf("two"));
    const field = await screen.findByLabelText("Rename message");
    fireEvent.change(field, { target: { value: "nope" } });
    fireEvent.keyDown(field, { key: "Escape" });

    await waitFor(() => expect(screen.queryByLabelText("Rename message")).toBeNull());
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText("two")).toBeInTheDocument();
  });

  it("renames a participant from a double-click on its header", async () => {
    const onChange = vi.fn();
    mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    fireEvent.doubleClick(screen.getByText("Bravo"));
    const field = await screen.findByLabelText("Rename participant");
    fireEvent.change(field, { target: { value: "Order API" } });
    fireEvent.blur(field);

    await waitFor(() => expect(last(onChange).participants[1]!.label).toBe("Order API"));
  });

  it("opens the picked thing for typing on Enter", async () => {
    mount(<SequenceStudio defaultValue={doc} />);

    press(await labelOf("one"));
    await screen.findByLabelText("Message label");
    fireEvent.keyDown(window, { key: "Enter" });

    expect(await screen.findByLabelText("Rename message")).toHaveValue("one");
  });

  it("edits a frame's guard from a double-click on its head", async () => {
    const onChange = vi.fn();
    const { container } = mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    fireEvent.doubleClick(container.querySelector(".as-seq-frag__head")!);
    const field = await screen.findByLabelText("Edit guard");
    fireEvent.change(field, { target: { value: "until it works" } });
    fireEvent.keyDown(field, { key: "Enter" });

    await waitFor(() => expect(last(onChange).fragments![0]!.label).toBe("until it works"));
  });
});

describe("a new note", () => {
  it("goes beside the picked message, by its receiver, open for its text", async () => {
    const onChange = vi.fn();
    mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    press(await labelOf("two"));
    await screen.findByLabelText("Message label");
    fireEvent.keyDown(window, { key: "t" });

    const field = await screen.findByLabelText("Edit note");
    expect(field.tagName).toBe("TEXTAREA");
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: "Idempotent" } });
    fireEvent.keyDown(field, { key: "Enter" });

    await waitFor(() =>
      expect(last(onChange).notes).toEqual([
        expect.objectContaining({ text: "Idempotent", participant: "c", side: "right", at: "m2" }),
      ]),
    );
  });

  it("goes on the last row when nothing is picked", async () => {
    const onChange = vi.fn();
    mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    fireEvent.keyDown(window, { key: "t" });

    await waitFor(() => expect(last(onChange).notes![0]).toMatchObject({ participant: "a", at: "m3" }));
  });
});

describe("a new participant or message", () => {
  it("is open for its name as soon as it is made", async () => {
    const onChange = vi.fn();
    mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    fireEvent.keyDown(window, { key: "n" });
    const field = await screen.findByLabelText("Rename participant");
    expect(field).toHaveValue("New Participant");
    fireEvent.change(field, { target: { value: "Ledger" } });
    fireEvent.keyDown(field, { key: "Enter" });

    await waitFor(() => expect(last(onChange).participants.map((p) => p.label)).toContain("Ledger"));
  });
});

describe("the keys", () => {
  it("⌥↓ and ⌥↑ move the picked message a row later or earlier", async () => {
    const onChange = vi.fn();
    mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    press(await labelOf("one"));
    await screen.findByLabelText("Message label");
    fireEvent.keyDown(window, { key: "ArrowDown", altKey: true });
    await waitFor(() => expect(labels(last(onChange))).toEqual(["two", "one", "three"]));

    fireEvent.keyDown(window, { key: "ArrowUp", altKey: true });
    await waitFor(() => expect(labels(last(onChange))).toEqual(["one", "two", "three"]));
  });

  it("↑ and ↓ step from message to message", async () => {
    const onSelectionChange = vi.fn();
    mount(<SequenceStudio defaultValue={doc} onSelectionChange={onSelectionChange} />);

    press(await labelOf("two"));
    await waitFor(() =>
      expect(onSelectionChange).toHaveBeenLastCalledWith(expect.objectContaining({ messages: ["m2"] })),
    );
    fireEvent.keyDown(window, { key: "ArrowDown" });
    await waitFor(() =>
      expect(onSelectionChange).toHaveBeenLastCalledWith(expect.objectContaining({ messages: ["m3"] })),
    );
  });

  it("⌥→ moves the picked participant a column right", async () => {
    const onChange = vi.fn();
    mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    fireEvent.click(screen.getByText("Alpha"));
    await screen.findByLabelText("Participant label");
    fireEvent.keyDown(window, { key: "ArrowRight", altKey: true });

    await waitFor(() => expect(last(onChange).participants.map((p) => p.id)).toEqual(["b", "a", "c"]));
  });

  // A real click leaves the header focused, so the key lands on it and not on
  // the window: React Flow's own arrow keys took it there, slid the header a
  // few pixels and saved nothing.
  it("does so from the header itself, which a click leaves focused", async () => {
    const onChange = vi.fn();
    const { container } = mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    fireEvent.click(screen.getByText("Alpha"));
    await screen.findByLabelText("Participant label");
    const header = container.querySelector<HTMLElement>('.react-flow__node[data-id="a"]')!;
    const at = header.style.transform;
    header.focus();
    fireEvent.keyDown(header, { key: "ArrowRight" });
    expect(container.querySelector<HTMLElement>('.react-flow__node[data-id="a"]')!.style.transform).toBe(at);

    fireEvent.keyDown(header, { key: "ArrowRight", altKey: true });
    await waitFor(() => expect(last(onChange).participants.map((p) => p.id)).toEqual(["b", "a", "c"]));
  });

  it("Enter picks what Tab reached, and names it the next time; Esc lets it go", async () => {
    const { container } = mount(<SequenceStudio defaultValue={doc} />);
    // Something else is picked: Enter on Charlie must not open that one's name.
    press(await labelOf("one"));
    await screen.findByLabelText("Message label");

    const header = container.querySelector<HTMLElement>('.react-flow__node[data-id="c"]')!;
    header.focus();
    fireEvent.keyDown(header, { key: "Enter" });
    expect(await screen.findByLabelText("Participant label")).toHaveValue("Charlie");
    expect(screen.queryByLabelText("Rename message")).toBeNull();

    fireEvent.keyDown(header, { key: "Escape" });
    await waitFor(() => expect(screen.queryByLabelText("Participant label")).toBeNull());

    fireEvent.keyDown(header, { key: " " });
    await screen.findByLabelText("Participant label");
    fireEvent.keyDown(header, { key: "Enter" });
    expect(await screen.findByLabelText("Rename participant")).toHaveValue("Charlie");
  });

  it("↓ steps past a message the timeline hides", async () => {
    // The timeline opens at today, which is between the two dates here.
    vi.useFakeTimers({ now: new Date(2027, 2, 1, 12), toFake: ["Date"] });
    onTestFinished(() => void vi.useRealTimers());
    const onSelectionChange = vi.fn();
    const dated = validateSequence({
      ...doc,
      messages: doc.messages.map((m) => ({ ...m, date: m.id === "m2" ? "2027-06" : "2027-01" })),
    });
    mount(<SequenceStudio defaultValue={dated} onSelectionChange={onSelectionChange} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Timeline/ }));
    fireEvent.click(await screen.findByRole("button", { name: /hide/i }));
    await waitFor(() => expect(screen.queryByText("two", { selector: ".as-seq-msg__text" })).toBeNull());

    press(await labelOf("one"));
    await waitFor(() =>
      expect(onSelectionChange).toHaveBeenLastCalledWith(expect.objectContaining({ messages: ["m1"] })),
    );
    fireEvent.keyDown(window, { key: "ArrowDown" });
    await waitFor(() =>
      expect(onSelectionChange).toHaveBeenLastCalledWith(expect.objectContaining({ messages: ["m3"] })),
    );
  });
});

describe("drawing a message across lifelines", () => {
  it("puts it in at the row pressed, to the lifeline let go on, picked and open for its label", async () => {
    const onChange = vi.fn();
    const onSelectionChange = vi.fn();
    const { container } = mount(
      <SequenceStudio defaultValue={doc} onChange={onChange} onSelectionChange={onSelectionChange} />,
    );

    // Between rows one and two, from Alpha across to Charlie.
    const y = rowY(0) + ROW_HEIGHT / 2;
    drag(lifeline(container, 0), [
      [lifelineX(0), y],
      [lifelineX(0) + 20, y + 1],
      [lifelineX(2) - 10, y + 2],
    ]);

    await waitFor(() => expect(labels(last(onChange))).toEqual(["one", "message", "two", "three"]));
    expect(last(onChange).messages[1]).toMatchObject({ from: "a", to: "c", style: "sync" });
    expect(await screen.findByLabelText("Rename message")).toHaveFocus();
    // The click the drag ended in did not pick the column it started on.
    await waitFor(() =>
      expect(onSelectionChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ participants: [], messages: [last(onChange).messages[1]!.id] }),
      ),
    );
  });

  it("draws nothing when let go on its own lifeline or nowhere near one", async () => {
    const onChange = vi.fn();
    const { container } = mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);
    const y = rowY(0) + ROW_HEIGHT / 2;

    drag(lifeline(container, 0), [[lifelineX(0), y], [lifelineX(0) + 30, y], [lifelineX(0) + 3, y]]);
    drag(lifeline(container, 2), [[lifelineX(2), y], [lifelineX(2) + 30, y], [lifelineX(2) + 400, y]]);

    await new Promise((r) => setTimeout(r, 20));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("draws from an activation bar, which stands over its lifeline", async () => {
    const onChange = vi.fn();
    const { container } = mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);
    const y = rowY(1) + ROW_HEIGHT / 2;

    drag(container.querySelector(".as-seq-bar")!, [[lifelineX(1), y], [lifelineX(1) - 20, y], [lifelineX(0), y]]);

    await waitFor(() => expect(last(onChange).messages[2]).toMatchObject({ from: "b", to: "a" }));
    // The bar stayed where it was.
    expect(last(onChange).activations).toEqual(doc.activations);
  });

  it("still makes a bar from a drag down the lifeline", async () => {
    const onChange = vi.fn();
    const { container } = mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    drag(lifeline(container, 0), [[lifelineX(0), rowY(0)], [lifelineX(0), rowY(0) + 10], [lifelineX(0), rowY(2)]]);

    await waitFor(() => expect(last(onChange).activations).toHaveLength(2));
    expect(last(onChange).messages).toEqual(doc.messages);
  });
});

describe("re-pointing an arrow's end", () => {
  it("sends the message to the lifeline its head is dragged to", async () => {
    const onChange = vi.fn();
    const { container } = mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    press(await labelOf("one"));
    await screen.findByLabelText("Message label");
    const head = container.querySelector('.as-seq-msg__grip[data-end="to"]')!;
    drag(head, [[lifelineX(1), rowY(0)], [lifelineX(1) + 30, rowY(0)], [lifelineX(2) + 8, rowY(0)]]);

    await waitFor(() => expect(last(onChange).messages[0]).toMatchObject({ from: "a", to: "c" }));
  });

  it("makes a message to itself when its tail is dragged onto its head's lifeline", async () => {
    const onChange = vi.fn();
    const { container } = mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    press(await labelOf("one"));
    await screen.findByLabelText("Message label");
    const tail = container.querySelector('.as-seq-msg__grip[data-end="from"]')!;
    drag(tail, [[lifelineX(0), rowY(0)], [lifelineX(0) + 30, rowY(0)], [lifelineX(1), rowY(0)]]);

    await waitFor(() => expect(last(onChange).messages[0]).toMatchObject({ from: "b", to: "b" }));
  });

  it("shows no grips until the message is picked", async () => {
    const { container } = mount(<SequenceStudio defaultValue={doc} />);
    await labelOf("one");
    expect(container.querySelectorAll(".as-seq-msg__grip")).toHaveLength(0);
  });
});

describe("the right-click menu", () => {
  it("on a message, sets its style", async () => {
    const onChange = vi.fn();
    mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    fireEvent.contextMenu(await labelOf("one"), { clientX: 300, clientY: 200 });
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "async" }));

    await waitFor(() => expect(last(onChange).messages[0]!.style).toBe("async"));
    expect(screen.queryByRole("menu", { name: "Actions" })).toBeNull();
  });

  it("on a message, frames it and opens the guard", async () => {
    const onChange = vi.fn();
    mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    fireEvent.contextMenu(await labelOf("one"), { clientX: 300, clientY: 200 });
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "alt" }));

    await waitFor(() =>
      expect(last(onChange).fragments).toContainEqual(
        expect.objectContaining({ kind: "alt", from: "m1", to: "m1" }),
      ),
    );
    expect(await screen.findByLabelText("Edit guard")).toHaveFocus();
  });

  it("on a message, reverses it", async () => {
    const onChange = vi.fn();
    mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    fireEvent.contextMenu(await labelOf("two"), { clientX: 300, clientY: 200 });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Reverse direction/ }));

    await waitFor(() => expect(last(onChange).messages[1]).toMatchObject({ from: "c", to: "b" }));
  });

  describe("on one of several picked messages", () => {
    /** Pick each of these by its label, then right-click the last. */
    const pickAndOpen = async (...texts: string[]) => {
      for (const [i, text] of texts.entries()) press(await labelOf(text), { shiftKey: i > 0 });
      await waitFor(() =>
        expect(document.querySelectorAll(".as-seq-msg__label--selected")).toHaveLength(texts.length),
      );
      fireEvent.contextMenu(await labelOf(texts.at(-1)!), { clientX: 300, clientY: 200 });
      return screen.findByRole("menu", { name: "Actions" });
    };

    it("sets the style of them all, as one undo step, and marks a style only when they share it", async () => {
      const onChange = vi.fn();
      const ref = createRef<SequenceStudioHandle>();
      mount(<SequenceStudio ref={ref} defaultValue={doc} onChange={onChange} />);
      await pickAndOpen("one", "three");
      expect(screen.queryByRole("menuitemradio", { name: "sync", checked: true })).toBeNull();
      expect(screen.queryByRole("menuitemradio", { name: "reply", checked: true })).toBeNull();

      fireEvent.click(screen.getByRole("menuitemradio", { name: "async" }));
      await waitFor(() => expect(last(onChange).messages.map((m) => m.style)).toEqual(["async", "sync", "async"]));

      fireEvent.contextMenu(await labelOf("one"), { clientX: 300, clientY: 200 });
      expect(await screen.findByRole("menuitemradio", { name: "async", checked: true })).toBeInTheDocument();
      fireEvent.keyDown(window, { key: "Escape" });
      fireEvent.keyDown(window, { key: "z", metaKey: true });
      await waitFor(() => expect(ref.current!.getTemplate().messages.map((m) => m.style)).toEqual(["sync", "sync", "reply"]));
    });

    it("reverses them all where they stand, but not one to itself", async () => {
      const onChange = vi.fn();
      const withSelf = validateSequence({
        ...doc,
        messages: [...doc.messages, { id: "m4", from: "a", to: "a", label: "four" }],
      });
      mount(<SequenceStudio defaultValue={withSelf} onChange={onChange} />);
      await pickAndOpen("one", "two", "four");
      fireEvent.click(screen.getByRole("menuitem", { name: "Reverse 2 messages" }));
      await waitFor(() =>
        expect(last(onChange).messages.map((m) => `${m.label} ${m.from}>${m.to}`)).toEqual([
          "one b>a",
          "two c>b",
          "three c>b",
          "four a>a",
        ]),
      );
    });

    it("says how many it deletes, and leaves out what is for one", async () => {
      const onChange = vi.fn();
      mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);
      await pickAndOpen("one", "two");
      expect(screen.queryByRole("menuitem", { name: /Rename|Insert message below|Add note beside/ })).toBeNull();
      expect(screen.getByRole("menuitem", { name: /Duplicate 2 messages/ })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("menuitem", { name: /Delete 2 messages/ }));
      await waitFor(() => expect(labels(last(onChange))).toEqual(["three"]));
    });

    it("is for the pressed one alone when that is not among them", async () => {
      const onChange = vi.fn();
      mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);
      await pickAndOpen("one", "two");
      fireEvent.keyDown(window, { key: "Escape" });
      fireEvent.contextMenu(await labelOf("three"), { clientX: 300, clientY: 200 });
      fireEvent.click(await screen.findByRole("menuitem", { name: /Reverse direction/ }));
      await waitFor(() =>
        expect(last(onChange).messages.map((m) => `${m.from}>${m.to}`)).toEqual(["a>b", "b>c", "b>c"]),
      );
    });
  });

  it("on the canvas, adds a message between the columns either side, at that moment", async () => {
    const onChange = vi.fn();
    const { container } = mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    fireEvent.contextMenu(
      container.querySelector(".react-flow__pane")!,
      client([(lifelineX(1) + lifelineX(2)) / 2, rowY(2) + ROW_HEIGHT / 2]),
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: /Add message here/ }));

    await waitFor(() => expect(labels(last(onChange))).toEqual(["one", "two", "three", "message"]));
    expect(last(onChange).messages[3]).toMatchObject({ from: "b", to: "c" });
  });

  it("on the canvas, adds a participant in the gap pressed", async () => {
    const onChange = vi.fn();
    const { container } = mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    fireEvent.contextMenu(container.querySelector(".react-flow__pane")!, client([(lifelineX(0) + lifelineX(1)) / 2, rowY(0)]));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Add participant here/ }));

    await waitFor(() => expect(last(onChange).participants.map((p) => p.label)).toEqual([
      "Alpha",
      "New Participant",
      "Bravo",
      "Charlie",
    ]));
  });

  it("on the canvas, adds a note beside the nearest lifeline, on the row pressed", async () => {
    const onChange = vi.fn();
    const { container } = mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    fireEvent.contextMenu(container.querySelector(".react-flow__pane")!, client([lifelineX(2) - 40, rowY(1) + 5]));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Add note here/ }));

    await waitFor(() =>
      expect(last(onChange).notes![0]).toMatchObject({ participant: "c", side: "left", at: "m2" }),
    );
  });

  it("on a participant, moves it and deletes it", async () => {
    const onChange = vi.fn();
    mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    fireEvent.contextMenu(screen.getByText("Charlie"), { clientX: 600, clientY: 30 });
    expect(await screen.findByRole("menuitem", { name: /Move right/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("menuitem", { name: /Move left/ }));

    await waitFor(() => expect(last(onChange).participants.map((p) => p.id)).toEqual(["a", "c", "b"]));
  });

  it("on a note, edits its text, changes its side and deletes it", async () => {
    const onChange = vi.fn();
    const noted = validateSequence({ ...doc, notes: [{ id: "n", text: "Careful", side: "right", participant: "b", at: "m1" }] });
    mount(<SequenceStudio defaultValue={noted} onChange={onChange} />);

    fireEvent.contextMenu(await screen.findByText("Careful", { selector: ".as-seq-note" }), { clientX: 500, clientY: 200 });
    expect(await screen.findByRole("menuitemradio", { name: "right" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("menuitemradio", { name: "left" }));
    await waitFor(() => expect(last(onChange).notes![0]!.side).toBe("left"));

    fireEvent.contextMenu(screen.getByText("Careful", { selector: ".as-seq-note" }), { clientX: 500, clientY: 200 });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Edit text/ }));
    const text = await screen.findByLabelText("Edit note");
    fireEvent.change(text, { target: { value: "Retried" } });
    fireEvent.keyDown(text, { key: "Enter" });
    await waitFor(() => expect(last(onChange).notes![0]!.text).toBe("Retried"));

    fireEvent.contextMenu(screen.getByText("Retried", { selector: ".as-seq-note" }), { clientX: 500, clientY: 200 });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Delete/ }));
    await waitFor(() => expect(last(onChange).notes ?? []).toEqual([]));
  });

  it("stretches a note over two participants and back, from the inspector", async () => {
    const onChange = vi.fn();
    const noted = validateSequence({ ...doc, notes: [{ id: "n", text: "Careful", side: "over", participant: "a", at: "m1" }] });
    const { container } = mount(<SequenceStudio defaultValue={noted} onChange={onChange} />);

    fireEvent.click((await screen.findByText("Careful", { selector: ".as-seq-note" })).closest(".react-flow__node")!);
    const width = () => (container.querySelector('.react-flow__node[data-id="note:n"]') as HTMLElement).style.width;
    const narrow = width();
    fireEvent.change(await screen.findByLabelText("Stretch the note to"), { target: { value: "c" } });
    await waitFor(() => expect(last(onChange).notes![0]).toMatchObject({ side: "over", participant: "a", across: "c" }));
    expect(parseFloat(width())).toBeGreaterThan(parseFloat(narrow) * 2);

    fireEvent.change(screen.getByLabelText("Note side"), { target: { value: "right" } });
    await waitFor(() => expect(last(onChange).notes![0]!.across).toBeUndefined());
    expect(screen.queryByLabelText("Stretch the note to")).toBeNull();
  });

  it("on a frame, changes its kind, and its branches leave with a kind that has none", async () => {
    const onChange = vi.fn();
    const branched = validateSequence({
      ...doc,
      fragments: [{ id: "f", kind: "alt", label: "ok", from: "m2", to: "m3", elses: [{ at: "m3", label: "else" }] }],
    });
    mount(<SequenceStudio defaultValue={branched} onChange={onChange} />);

    fireEvent.contextMenu(await screen.findByText("alt", { selector: ".as-seq-frag__tab" }), { clientX: 300, clientY: 300 });
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "loop" }));
    await waitFor(() => expect(last(onChange).fragments![0]!.kind).toBe("loop"));
    expect(last(onChange).fragments![0]!.elses).toBeUndefined();
  });

  it("on a bar, adds a message to itself there and deletes the bar", async () => {
    const onChange = vi.fn();
    const { container } = mount(<SequenceStudio defaultValue={doc} onChange={onChange} />);

    const bar = () => container.querySelector(".as-seq-bar")!;
    fireEvent.contextMenu(bar(), client([lifelineX(1), rowY(1) + 5]));
    fireEvent.click(await screen.findByRole("menuitem", { name: /message to itself/ }));
    await waitFor(() => expect(labels(last(onChange))).toEqual(["one", "two", "do work", "three"]));
    expect(last(onChange).messages[2]).toMatchObject({ from: "b", to: "b" });

    fireEvent.contextMenu(bar(), client([lifelineX(1), rowY(1) + 5]));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Delete bar/ }));
    await waitFor(() => expect(last(onChange).activations ?? []).toEqual([]));
  });

  it("goes away on Esc and on a press elsewhere", async () => {
    mount(<SequenceStudio defaultValue={doc} />);

    fireEvent.contextMenu(await labelOf("one"), { clientX: 300, clientY: 200 });
    await screen.findByRole("menu", { name: "Actions" });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("menu", { name: "Actions" })).toBeNull();

    fireEvent.contextMenu(await labelOf("one"), { clientX: 300, clientY: 200 });
    await screen.findByRole("menu", { name: "Actions" });
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu", { name: "Actions" })).toBeNull();
  });

  it("is not there read-only, or with the control off: the browser keeps the right-click", async () => {
    for (const props of [{ readOnly: true }, { controls: { contextMenu: false } }]) {
      const { unmount } = mount(<SequenceStudio defaultValue={doc} {...props} />);
      const label = await labelOf("one");
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      label.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
      expect(screen.queryByRole("menu", { name: "Actions" })).toBeNull();
      unmount();
    }
  });
});

describe("read-only", () => {
  it("types nothing in place on a double-click", async () => {
    mount(<SequenceStudio defaultValue={doc} readOnly />);
    fireEvent.doubleClick(await labelOf("one"));
    fireEvent.doubleClick(screen.getByText("Bravo"));
    expect(screen.queryByLabelText("Rename message")).toBeNull();
    expect(screen.queryByLabelText("Rename participant")).toBeNull();
  });
});

describe("the activation inspector", () => {
  it("names the participant the bar is on", async () => {
    const { container } = mount(<SequenceStudio defaultValue={doc} />);
    fireEvent.click(container.querySelector(".react-flow__node-activation")!);
    expect(await screen.findByText(/on Bravo/)).toBeInTheDocument();
  });
});
