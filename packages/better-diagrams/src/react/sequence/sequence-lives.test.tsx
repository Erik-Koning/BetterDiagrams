/**
 * @vitest-environment jsdom
 *
 * Made and ended part way, references to other sequences, and several picked
 * at once: the menu, the keys and the inspector.
 */
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createRef } from "react";
import { SequenceStudio, type SequenceStudioHandle } from "./SequenceStudio";
import { validateSequence, type SequenceTemplate } from "../../contract/sequence";

const DOC = validateSequence({
  participants: [{ id: "a", label: "Alpha" }, { id: "b", label: "Bravo" }, { id: "c", label: "Charlie" }],
  messages: [
    { id: "m1", from: "a", to: "b", label: "one" },
    { id: "m2", from: "b", to: "c", label: "two", tech: "HTTP" },
    { id: "m3", from: "c", to: "b", label: "three", style: "reply" },
    { id: "r", from: "a", to: "b", label: "Sign in", style: "ref", url: "file:Sign in" },
  ],
});

function open(doc: SequenceTemplate = DOC, props: Record<string, unknown> = {}) {
  const onChange = vi.fn();
  const ref = createRef<SequenceStudioHandle>();
  const view = render(<SequenceStudio ref={ref} defaultValue={doc} onChange={onChange} {...props} />, {
    container: Object.assign(document.body.appendChild(document.createElement("div")), { style: "width: 1400px; height: 900px" }),
  });
  const now = () => (onChange.mock.calls.at(-1)?.[0] as SequenceTemplate | undefined) ?? doc;
  return { ...view, now, onChange, studio: view.container.querySelector(".as-root") as HTMLElement };
}
const labelled = async (text: string) => (await screen.findByText(text, { selector: ".as-seq-msg__text, .as-seq-ref__text, .as-seq-ref *" })).closest(".as-seq-msg__label, .as-seq-ref") as HTMLElement;
const menuOn = async (el: Element) => {
  fireEvent.contextMenu(el, { clientX: 300, clientY: 300 });
  return screen.findByRole("menu");
};
const choose = (menu: HTMLElement, name: string | RegExp) => fireEvent.click(within(menu).getByRole("menuitem", { name }));
const who = (t: SequenceTemplate, id: string) => t.participants.find((p) => p.id === id)!;
const press = (el: Element, init: Record<string, unknown> = {}) => {
  fireEvent.pointerDown(el, { pointerId: 1, button: 0, clientX: 400, clientY: 400, ...init });
  fireEvent.pointerUp(el, { pointerId: 1, ...init });
  fireEvent.click(el, init);
};

describe("made and ended by a message", () => {
  it("from the message's menu, and back again", async () => {
    const { now } = open();
    choose(await menuOn(await labelled("two")), "Make Charlie here");
    expect(who(now(), "c").from).toBe("m2");
    choose(await menuOn(await labelled("three")), "End Charlie here");
    expect(who(now(), "c")).toMatchObject({ from: "m2", to: "m3" });
    choose(await menuOn(await labelled("two")), "Have Charlie from the start");
    expect(who(now(), "c")).not.toHaveProperty("from");
    expect(who(now(), "c").to).toBe("m3");
  });

  it("doesn't offer to end somebody before they are made", async () => {
    open(validateSequence({ ...DOC, participants: DOC.participants.map((p) => (p.id === "c" ? { ...p, from: "m2" } : p)) }));
    const menu = await menuOn(await labelled("two"));
    expect(within(menu).queryByRole("menuitem", { name: "End Charlie here" })).toBeNull();
    expect(within(menu).getByRole("menuitem", { name: "Have Charlie from the start" })).toBeInTheDocument();
  });
});

describe("a reference", () => {
  it("opens the diagram it names, where the host has it", async () => {
    const go = vi.fn();
    open(DOC, { onNavigateFile: go });
    fireEvent.click(await screen.findByRole("button", { name: /Sign in/ }));
    expect(go).toHaveBeenCalledWith("Sign in");
  });

  it("is added with a key, over everyone", async () => {
    const { now, studio } = open();
    await labelled("one");
    act(() => studio.focus());
    fireEvent.keyDown(studio, { key: "r" });
    await waitFor(() => expect(now().messages).toHaveLength(5));
    expect(now().messages.at(-1)).toMatchObject({ style: "ref", from: "a", to: "c", label: "Another sequence" });
  });
});

describe("the inspector", () => {
  it("keeps the space typed before a next word", async () => {
    const { now } = open();
    press(await labelled("one"));
    const tech = (await screen.findByLabelText("Message technology")) as HTMLInputElement;
    fireEvent.change(tech, { target: { value: "JSON " } });
    expect(tech.value).toBe("JSON ");
    fireEvent.change(tech, { target: { value: "JSON over HTTP" } });
    expect(tech.value).toBe("JSON over HTTP");
    await waitFor(() => expect(now().messages[0]!.tech).toBe("JSON over HTTP"));
  });

  it("sets several messages at once, says where they differ, and leaves the rest of each alone", async () => {
    const { now } = open();
    press(await labelled("one"));
    press(await labelled("three"), { shiftKey: true });
    const style = (await screen.findByLabelText("Message style")) as HTMLSelectElement;
    await waitFor(() => expect(style.selectedOptions[0]!.textContent).toBe("Mixed"));
    fireEvent.change(style, { target: { value: "async" } });
    expect(now().messages.map((m) => m.style)).toEqual(["async", "sync", "async", "ref"]);
    fireEvent.change(await screen.findByLabelText("Message technology"), { target: { value: "AMQP" } });
    expect(now().messages.map((m) => [m.label, m.tech])).toEqual([["one", "AMQP"], ["two", "HTTP"], ["three", "AMQP"], ["Sign in", undefined]]);
  });
});
