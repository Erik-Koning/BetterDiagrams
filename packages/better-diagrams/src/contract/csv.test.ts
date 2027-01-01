/** csv.test.ts — no cell of a table we write is a formula where it is opened, and none reads back changed. */
import { describe, expect, it } from "vitest";
import { csvText, guarded, unguarded } from "./csv";
import { importPeopleCsv, peopleCsv } from "./import/people-csv";
import { importTaskCsv, parseCsv } from "./import/task-csv";
import { validateTemplate } from "./schema";
import { tasksCsv } from "./task-report";
import { PERSON_KIND } from "./trees";

const FORMULAS = ["=1+1", '=HYPERLINK("https://example.com","open")', "+cmd|' /C calc'!A0", "-2+3", "@SUM(A1:A2)", "\t=1+1", "\r=1+1", "- first\n- second", "'=1+1", "''=1+1"];
const PLAIN = ["", "Orders", "-", "=", "-3", "+4.5", "-1,200.50", "-12%", "+1e6", "-.5", "a=b", "O'Brien", "'quoted'", "'-3", "2026-01-31"];

describe("cells a spreadsheet would run", () => {
  it.each(FORMULAS)("are text there: %j", (text) => {
    expect(guarded(text)).toBe(`'${text}`);
    expect(unguarded(guarded(text))).toBe(text);
  });

  it.each(PLAIN)("others are as they were: %j", (text) => {
    expect(unguarded(guarded(text))).toBe(text);
    if (text !== "'-3") expect(guarded(text)).toBe(text);
  });

  it("read back as they were written, whatever is in them", () => {
    const rows = [...FORMULAS, ...PLAIN, "a;=1+1", "a\t=1+1", 'say "=1"'].map((text, i) => [`row ${i}`, text]);
    const text = csvText(["Name", "=Said"], rows);
    expect(parseCsv(text)).toEqual([["Name", "=Said"], ...rows]);
    // Quoted, so that a spreadsheet that splits on semicolons doesn't make a cell of what is after one.
    expect(text).toContain('"a;=1+1"');
  });

  it("a person and a task of such a name come back with it", () => {
    const node = (id: string, label: string, kind: string) => ({ id, label, kind, x: 0, y: 0, w: 170, h: 76 });
    const people = validateTemplate({ version: 1, nodes: [node("a", "=1+1", PERSON_KIND), node("b", "@Ada", PERSON_KIND)], edges: [{ id: "e", source: "a", target: "b", relation: "org-line" }] });
    const sheet = peopleCsv(people);
    expect(sheet).toContain("'=1+1");
    expect(importPeopleCsv(sheet).doc.nodes.map((n) => n.label)).toEqual(expect.arrayContaining(["=1+1", "@Ada"]));
    const tasks = validateTemplate({ version: 1, nodes: [node("t", "=Fix(login)", "task"), node("u", "-verify the fix", "task")], edges: [] });
    const list = tasksCsv(tasks);
    expect(list).toContain("'=Fix(login)");
    expect(importTaskCsv(list).template.nodes.map((n) => n.label)).toEqual(expect.arrayContaining(["=Fix(login)", "-verify the fix"]));
  });
});
