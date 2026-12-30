import { describe, expect, it } from "vitest";
import { treesOf } from "../contract/trees";
import { importOutline } from "./exchange";
import { HOST as host } from "./host.fixture";

const LIST = "# School trip\n\n- Travel\n  - Coach\n- Food\n";
const made = (...args: Parameters<typeof importOutline> extends [unknown, ...infer Rest] ? Rest : never) => {
  const result = importOutline(host, ...args);
  if ("report" in result) throw new Error(result.report);
  return result;
};

describe("a list as a diagram", () => {
  it("is a mind map, its one top line the middle", () => {
    const { doc, said } = made("notes/trip.md", LIST);
    expect(said).toBe("a mind map of 4 topics");
    const [tree] = treesOf(doc.nodes, doc.edges);
    expect(tree).toMatchObject({ style: "mind", root: "school-trip" });
    expect(tree!.children.get("school-trip")).toEqual(["travel", "food"]);
  });

  it("takes the middle from the file's name, or what it is told, when the list has several top lines", () => {
    const several = "- New baker\n- Cold oven";
    expect(made("notes/bread-comes-out-flat.txt", several, { as: "fishbone" }).doc.nodes[0]!.label).toBe("Bread comes out flat");
    expect(made("x.md", several, { as: "fishbone", label: "Flat bread" }).doc.nodes[0]).toMatchObject({ label: "Flat bread", kind: "fish-cause" });
  });

  it("is boxes and lines when asked for those", () => {
    const { doc, said } = made("trip.md", LIST, { as: "boxes" });
    expect(said).toBe("4 boxes and 3 lines");
    expect(new Set(doc.nodes.map((n) => n.kind))).toEqual(new Set(["service"]));
  });

  it("says so when there is no list", () => {
    expect(importOutline(host, "empty.md", "\n---\n")).toEqual({ report: "empty.md has no list in it: one line per item, indented under the one it belongs to." });
  });
});
