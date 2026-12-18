/**
 * @vitest-environment jsdom
 *
 * hierarchy-pick-cost.test.tsx — picking a box in the hierarchy is a
 * selection, not an edit: the level isn't laid out again for it. On a
 * document of thousands of elements one layout is a large part of a second.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

const layouts = { count: 0 };
vi.mock("../contract/hierarchy", async (importOriginal) => {
  const real = await importOriginal<typeof import("../contract/hierarchy")>();
  return {
    ...real,
    hierarchyView: (...args: Parameters<typeof real.hierarchyView>) => {
      layouts.count += 1;
      return real.hierarchyView(...args);
    },
  };
});

import { ArchitectureStudio } from "./ArchitectureStudio";
import { validateTemplate } from "../contract/schema";

afterEach(cleanup);

const node = (id: string, label: string, kind = "service") => ({ id, label, kind, x: 0, y: 0 });
const edge = (source: string, target: string) => ({ id: `${source}>${target}`, source, target });
const LAYERS = validateTemplate({
  version: 1,
  nodes: [node("web", "Web App", "client"), node("api", "Public API"), node("store", "Store", "database")],
  edges: [edge("web", "api"), edge("api", "store")],
});
const cell = (name: string) => [...document.querySelectorAll(".as-hier__cell")].find((el) => el.querySelector(".as-hier__name")?.textContent === name)!;

describe("picking in the hierarchy", () => {
  it("lays the level out once, not again for each pick", () => {
    render(<ArchitectureStudio defaultValue={LAYERS} welcome={false} defaultView="hierarchy" />, {
      container: Object.assign(document.body.appendChild(document.createElement("div")), { style: "width: 1200px; height: 800px" }),
    });
    layouts.count = 0;
    act(() => void fireEvent.click(cell("Public API")));
    act(() => void fireEvent.click(cell("Store")));
    expect(document.querySelector(".as-hier__cell--selected .as-hier__name")?.textContent).toBe("Store");
    expect(layouts.count).toBe(0);
  });
});
