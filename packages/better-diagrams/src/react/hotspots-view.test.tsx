// @vitest-environment jsdom
/** The Hotspots view in the studio: what it shows, what it may edit, and what it leaves alone. */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { validateTemplate } from "../contract/schema";
import { ArchitectureStudio } from "./ArchitectureStudio";

const DOC = validateTemplate({
  version: 1,
  nodes: [
    { id: "web", label: "Web", kind: "service", data: { incidents: 1 } },
    { id: "api", label: "API", kind: "service", data: { incidents: 4 } },
    { id: "db", label: "Store", kind: "database" },
  ],
  edges: [
    { id: "a", source: "web", target: "api" },
    { id: "b", source: "api", target: "db" },
  ],
});
afterEach(cleanup);
const region = () => screen.queryByRole("region", { name: "Hotspots" });
const press = (el: Element) => act(() => void fireEvent.click(el));
const names = () => [...document.querySelectorAll(".as-hotspots tbody .as-hotspots__label")].map((el) => el.textContent);

describe("the hotspots view", () => {
  it("is a press away and back, and choosing it or how it is read edits nothing", () => {
    const onChange = vi.fn();
    const onViewChange = vi.fn();
    render(<ArchitectureStudio defaultValue={DOC} welcome={false} onChange={onChange} onViewChange={onViewChange} />);
    onChange.mockClear();
    press(screen.getByRole("button", { name: "Hotspots" }));
    expect(onViewChange).toHaveBeenLastCalledWith("hotspots");
    expect(names()).toEqual(["API", "Web", "Store"]);
    press(screen.getByRole("button", { name: "Rely on it" }));
    expect(names()).toEqual(["Store", "API", "Web"]);
    act(() => void fireEvent.change(screen.getByRole("combobox", { name: /Compare by/ }), { target: { value: "lines" } }));
    // Counted, so there is nothing to type.
    expect(within(region()!).queryAllByRole("textbox")).toHaveLength(0);
    press(screen.getByRole("button", { name: "Hotspots" }));
    expect(region()).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("takes a number with a thousands separator, refuses words, and empties back to none", () => {
    const onChange = vi.fn();
    render(<ArchitectureStudio defaultValue={DOC} welcome={false} defaultView="hotspots" onChange={onChange} />);
    onChange.mockClear();
    const input = () => screen.getByRole("textbox", { name: "Incidents of Store" }) as HTMLInputElement;
    const type = (value: string) =>
      act(() => {
        fireEvent.focus(input());
        fireEvent.change(input(), { target: { value } });
        fireEvent.blur(input());
      });
    const stored = () => onChange.mock.calls.at(-1)![0].nodes.find((n: { id: string }) => n.id === "db").data;
    type("lots");
    expect(input().value).toBe("");
    expect(onChange).not.toHaveBeenCalled();
    type("1,200");
    expect(stored()).toEqual({ incidents: 1200 });
    type("");
    expect(stored()).toBeUndefined();
  });

  it("is read-only in a read-only editor, and its button is the host's to hide", () => {
    render(<ArchitectureStudio defaultValue={DOC} welcome={false} readOnly view="hotspots" controls={{ hotspots: false, export: false }} />);
    expect(region()).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Hotspots" })).toBeNull();
    expect(within(region()!).queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "New number" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Download CSV" })).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Start with API");
  });
});
