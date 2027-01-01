import { describe, expect, it } from "vitest";
import { leftOutByLevel, leftOutWords, levelsOf, linesLeftOut } from "./left-out";
import { validateTemplate, type DiagramTemplate } from "./schema";
import { scopedView } from "./scope";

const node = (id: string, extra: object = {}) => ({ id, label: id, kind: "service", ...extra });
const line = (id: string, source: string, target: string, label?: string) => ({ id, source, target, ...(label ? { label } : {}) });
const doc = (nodes: object[], edges: object[]) => validateTemplate({ version: 1, nodes, edges } as never) as DiagramTemplate;
const shop = () =>
  doc(
    [node("buyer", { kind: "actor" }), node("shop", { kind: "system" }), node("mail"), node("web", { parentId: "shop" }), node("api", { parentId: "shop" })],
    [line("a", "buyer", "shop", "buys from"), line("b", "buyer", "web", "opens"), line("c", "api", "mail", "sends with"), line("d", "shop", "mail", "mails through"), line("e", "web", "api", "calls")],
  );

describe("lines a level leaves to the ones inside it", () => {
  it("are those another line stands for, with the one that does", () => {
    expect(linesLeftOut(shop()).map(({ line: l, by }) => [l.id, by.id])).toEqual([["b", "a"], ["c", "d"]]);
  });

  it("are none where each line is drawn, on the level inside or in a flat diagram", () => {
    expect(linesLeftOut(scopedView(shop(), "shop"))).toEqual([]);
    expect(linesLeftOut(doc([node("a"), node("b")], [line("x", "a", "b"), line("y", "b", "a")]))).toEqual([]);
    expect(leftOutWords(doc([node("a")], []))).toBeUndefined();
  });

  it("are named for whoever can't open the level", () => {
    expect(leftOutWords(shop())).toBe(
      '2 lines aren\'t drawn here, because one that is runs the same way between the same two boxes and stands for them: "opens" (buyer → web), under "buys from"; "sends with" (api → mail), under "mails through".',
    );
    const [top] = leftOutByLevel(shop());
    expect(top).toMatch(/^On the top level, 2 lines aren't drawn here.*each shows on the level inside\.$/);
  });

  it("are counted level by level past the first", () => {
    const deep = doc(
      [node("org", { kind: "system" }), node("shop", { kind: "system", parentId: "org" }), node("bank", { parentId: "org" }), node("web", { parentId: "shop" })],
      [line("a", "shop", "bank"), line("b", "web", "bank")],
    );
    expect(levelsOf(deep).sort()).toEqual(["org", "shop"]);
    expect(leftOutByLevel(deep)).toEqual(["Levels that leave lines to the ones inside them: org 1."]);
  });
});
