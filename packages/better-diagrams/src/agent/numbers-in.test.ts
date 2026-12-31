import { describe, expect, it } from "vitest";
import { validateTemplate } from "../contract/schema";
import { checkDiagram } from "./check";
import { exportDiagram, importDiagrams, importSource } from "./exchange";
import { HOST } from "./host.fixture";
import { fileNumbers } from "./numbers-in";

const box = (id: string, label: string, extra: object = {}) => ({ id, label, kind: "service", x: 0, y: 0, w: 180, h: 72, ...extra });
const text = JSON.stringify(validateTemplate({ version: 1, nodes: [box("pay", "Payments"), box("ledger", "Ledger", { parentId: "pay" }), box("shop", "Shop", { x: 400 })], edges: [{ id: "a", source: "shop", target: "pay" }] } as never));

describe("numbers onto a diagram's file", () => {
  it("are written when every row has its box, and the answer says where to start", async () => {
    const { text: next, report, done } = await fileNumbers(HOST, "shop.json", text, "Name,Incidents\nLedger,4\nShop,1\n", { source: "n.csv" });
    expect(done).toBe(true);
    expect(JSON.parse(next!).nodes.map((n: { data?: unknown }) => n.data)).toEqual([undefined, { incidents: 4 }, { incidents: 1 }]);
    expect(report).toContain("Incidents: 2 boxes, a new number (data.incidents)");
    expect(report).toContain("Hotspots: Start with Payments: incidents 4 across its parts");
    expect(checkDiagram(HOST, "shop.json", next!)).toContain("Hotspots: Start with Payments");
    expect(checkDiagram(HOST, "shop.json", text)).not.toContain("Hotspots:");
    // Again, and there is nothing to write.
    expect(await fileNumbers(HOST, "shop.json", next!, "Name,Incidents\nLedger,4\nShop,1\n", {}, () => next!)).toMatchObject({ done: true, columns: 1 });
  });
  it("change nothing while a row matches nothing, unless told to go ahead", async () => {
    const table = "Name,Incidents\nLedger,4\nLedgr,1\n";
    const held = await fileNumbers(HOST, "shop.json", text, table);
    expect(held).toMatchObject({ done: false, some: true });
    expect(held.text).toBeUndefined();
    expect(held.report).toMatch(/Nothing was changed[\s\S]*"Ledgr"[\s\S]*partial: true/);
    const rest = await fileNumbers(HOST, "shop.json", text, table, { partial: true });
    expect(rest.report).toMatch(/Left out:\n- No box here is called "Ledgr"/);
    expect(rest.text).toBeDefined();
  });
  it("say why when there is nothing to do with them", async () => {
    expect((await fileNumbers(HOST, "shop.json", text, "just words")).report).toContain("no column of numbers beside one of names");
    expect((await fileNumbers(HOST, "shop.json", text, "Name,N\nx,1\n")).report).toContain('No box here is called "x"');
    expect((await fileNumbers(HOST, "s.json", '{"version":1,"participants":[{"id":"a","label":"A"}],"messages":[]}', "Name,N\nx,1\n")).report).toContain("is a sequence diagram");
  });
  it("aren't made a diagram of", () => {
    expect(importDiagrams(HOST, "n.csv", "Service,Uptime\nPay,99\n")).toMatchObject({ report: expect.stringMatching(/table of numbers, not a diagram\. Say which diagram they are for, as into/) });
    expect(() => importSource({ text: "a", into: "x.json", as: "boxes" })).toThrow(/leave out to, pick, as and label/);
    expect(importSource({ text: "a", into: "x.json" })).toEqual({ text: "a" });
  });
});

describe("the ranking as a spreadsheet", () => {
  it("is of the top level, or of the inside of a box", async () => {
    const { text: next } = await fileNumbers(HOST, "shop.json", text, "Name,Incidents\nLedger,4\nShop,1\n");
    const csv = async (more: object = {}) => {
      const made = await exportDiagram(HOST, "shop.json", next!, { as: "hotspots-csv", ...more });
      if ("report" in made) throw new Error(made.report);
      return made;
    };
    const top = await csv();
    expect(String(top.data).split(/\r?\n/)[1]).toBe("1,Payments,4,1,1,Shop,,total of 1 part,pay");
    expect(top.notes.join()).toContain("give one's id as level.");
    expect(String((await csv({ level: "pay" })).data).split(/\r?\n/)[1]).toMatch(/^1,Ledger,4/);
    expect(await exportDiagram(HOST, "shop.json", text, { as: "hotspots-csv" })).toMatchObject({ report: expect.stringContaining("a number on a box") });
  });
});
