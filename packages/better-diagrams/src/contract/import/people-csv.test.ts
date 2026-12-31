import { describe, expect, it } from "vitest";
import { foldedTopics, treesOf } from "../trees";
import { diagramFormatOf } from "./format-of";
import { importPeopleCsv, looksLikePeopleCsv, peopleCsv } from "./people-csv";
import { readDiagrams } from "./read";

const CSV = `Employee ID,Full Name,Job Title,Department,Manager,Work Email,Start Date,Dotted line manager
100,"Quist, Ada",Managing director,,,ada@bakery.example,2015-02-01,
101,Omar Haddad,Head baker,Bakery,Ada Quist,omar@bakery.example,2016-05-01,
102,Kit Moss,Baker,Bakery,Omar Haddad,kit@bakery.example,2019-05-01,
104,,Night baker,Bakery,Omar Haddad,,,
105,Grace Lim,Shop manager,Shop,"Quist, Ada",grace@bakery.example,2018-01-01,
107,Noor Aziz,Counter,Shop,105,noor@bakery.example,2021-01-01,Omar Haddad
`;
const boss = (doc: { edges: Array<{ source: string; target: string; relation?: string }> }, id: string) => doc.edges.find((e) => e.target === id && e.relation === "org-line")?.source;
const messages = (notes: ReadonlyArray<{ line?: number; message: string }>) => notes.map((n) => `${n.line ?? ""} ${n.message}`.trim());

describe("a table of people", () => {
  it("is told from a table of tasks by its columns, whatever they are called", () => {
    for (const header of ["Name,Manager", "name,title,reports_to", "firstName,lastName,managerEmail", "Employee,Supervisor Name,Position", "Full name\tReports to\tTeam", "Worker,Line Manager ID"]) expect(looksLikePeopleCsv(`${header}\na,b,c\n`), header).toBe(true);
    for (const header of ["Issue key,Summary,Assignee,Status", "Name,Status,Owner", "Task Name,Predecessors", "name,email"]) expect(looksLikePeopleCsv(`${header}\na,b,c,d\n`), header).toBe(false);
    expect(diagramFormatOf(CSV, "staff.csv")).toBe("people");
    expect(diagramFormatOf(CSV)).toBe("people");
    expect(diagramFormatOf("Summary,Status\nA,Done\n", "tasks.csv")).toBe("tasks");
    expect(readDiagrams(CSV, { name: "staff-list.csv" }).diagrams[0]).toMatchObject({ what: "people list", said: "6 people and 3 managers", doc: { meta: { title: "Staff list" } } });
  });

  it("keeps a name as it is written: what comes after it, and what is in brackets in it", () => {
    const { doc, notes } = importPeopleCsv('Name,Title,Manager\n"Sam Lee, PhD",Head,\n"King, Jr., Martin",Analyst,"Sam Lee, PhD"\nAna (Annie) Ruiz,Engineer,Sam Lee PhD\n"Ruiz, Bo",Designer,Ana (Annie) Ruiz\nVacant,Night baker,"Ruiz, Bo"\n');
    expect(doc.nodes.map((n) => [n.label, n.description, n.status ?? ""])).toEqual([["Sam Lee, PhD", "Head", ""], ["Martin King, Jr.", "Analyst", ""], ["Ana (Annie) Ruiz", "Engineer", ""], ["Bo Ruiz", "Designer", ""], ["Vacant", "Night baker", "planned"]]);
    expect(doc.edges).toHaveLength(4);
    expect(notes).toEqual([]);
    // Out as a table and in again, everybody is who they were.
    expect(importPeopleCsv(peopleCsv(doc)).doc.nodes.map((n) => n.label)).toEqual(doc.nodes.map((n) => n.label));
  });

  it("finds a manager by name, whichever way round, by number and by email", () => {
    const { doc, notes } = importPeopleCsv(CSV);
    expect(doc.nodes.map((n) => [n.label, n.description, n.team ?? "", n.status ?? ""])).toEqual([
      ["Ada Quist", "Managing director", "", ""],
      ["Omar Haddad", "Head baker", "Bakery", ""],
      ["Kit Moss", "Baker", "Bakery", ""],
      ["Vacant", "Night baker", "Bakery", "planned"],
      ["Grace Lim", "Shop manager", "Shop", ""],
      ["Noor Aziz", "Counter", "Shop", ""],
    ]);
    expect(["omar-haddad", "kit-moss", "grace-lim", "noor-aziz"].map((id) => boss(doc, id))).toEqual(["ada-quist", "omar-haddad", "ada-quist", "grace-lim"]);
    expect(doc.edges.find((e) => e.relation === "org-dotted")).toMatchObject({ source: "omar-haddad", target: "noor-aziz" });
    expect(messages(notes)).toEqual(["a column a chart has no place for: Start Date"]);
    expect(treesOf(doc.nodes, doc.edges)).toHaveLength(1);
    expect(importPeopleCsv("first name,last name,manager email,email\nAna,Ruiz,,ana@x.example\nBo,Lee,ANA@x.example,\n").doc.edges).toHaveLength(1);
  });

  it("says who isn't there, and undoes a ring", () => {
    const { doc, notes } = importPeopleCsv("Name,Manager\nAna,Bo\nBo,Ana\nCara,Dan\nEve,Dan\nFinn,Finn\nGia,N/A\nHugo,Ana\nHugo,Bo\nIvy,Hugo\n");
    expect([boss(doc, "ana"), boss(doc, "bo"), boss(doc, "cara"), boss(doc, "finn"), boss(doc, "gia")]).toEqual([undefined, "ana", undefined, undefined, undefined]);
    expect(messages(notes)).toEqual([
      '10 2 people are called "Hugo": the first of them was taken for the manager',
      "2 Ana, Bo report to each other in a ring: Ana was put at the top of it",
      `4 "Dan" isn't in the list, so the 2 who report to them stand at the top`,
    ]);
  });

  it("writes everybody out again, and reads that the same", () => {
    const { doc } = importPeopleCsv(CSV);
    const out = peopleCsv(doc);
    expect(out.split("\r\n")[0]).toBe("ID,Name,Job title,Team,Manager,Manager ID,Also reports to,Email,Status");
    expect(out).toContain("107,Noor Aziz,Counter,Shop,Grace Lim,105,101,noor@bakery.example,");
    const back = importPeopleCsv(out);
    expect(back.notes).toEqual([]);
    expect(peopleCsv(back.doc)).toBe(out);
  });

  it("opens a list of hundreds at the levels that can be read", () => {
    const rows = Array.from({ length: 400 }, (_, i) => `${i + 1},Person ${i + 1},${i ? Math.floor((i - 1) / 7) + 1 : ""}`);
    const { doc, notes } = importPeopleCsv(`id,name,manager id\n${rows.join("\n")}\n`);
    const shown = doc.nodes.length - foldedTopics(doc.nodes, doc.edges).size;
    expect(doc.nodes).toHaveLength(400);
    expect(shown).toBe(57);
    expect(messages(notes)).toEqual(["all 400 people are too many to read at once, so it opens at 2 levels under the top: unfold anybody to see who reports to them"]);
  });

  it("says what is missing from a table that isn't one", () => {
    expect(() => importPeopleCsv("Name,Phone\nAna,1\n")).toThrow(/no column that says who each person reports to/);
    expect(() => importPeopleCsv("Name,Manager\n,\n")).toThrow(/nobody in it/);
  });
});
