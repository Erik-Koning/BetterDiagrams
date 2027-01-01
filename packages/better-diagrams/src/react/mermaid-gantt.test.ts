/** A roadmap as a Mermaid Gantt chart: sections, bars, tags, and what the form can't hold. */
import { describe, expect, it } from "vitest";
import { validateTemplate } from "../contract/schema";
import { renderTemplateToMermaid } from "./exporters";

const plan = (arrange?: string) =>
  validateTemplate({
    version: 1,
    meta: { title: "Launch; #1" },
    settings: arrange ? { arrange } : {},
    nodes: [
      { id: "g", label: "Phase 1: build", kind: "group", x: 0, y: 0, w: 600, h: 300 },
      { id: "a", label: "Title page", kind: "task", parentId: "g", x: 0, y: 0, startDate: "2027-01-04", date: "2027-01-08", done: true },
      { id: "b", label: "Copy: draft; edit #2", kind: "task", parentId: "g", x: 0, y: 0, startDate: "2027-01-11", date: "2027-01-15", progress: 20 },
      { id: "later", label: "Someday", kind: "task", x: 0, y: 0 },
      { id: "live", label: "Live", kind: "milestone", x: 0, y: 0, date: "2027-01-18" },
    ],
    edges: [
      { id: "1", source: "a", target: "b" },
      { id: "2", source: "b", target: "live", dependency: "finish-finish", lag: 1 },
    ],
  });

describe("a roadmap in Mermaid", () => {
  it("is a gantt: a section a group, tags for how each stands, inclusive ends", () => {
    expect(renderTemplateToMermaid(plan("roadmap")).split("\n")).toEqual([
      "gantt",
      "    title Launch   1",
      "    dateFormat YYYY-MM-DD",
      "    axisFormat %b %e",
      "    inclusiveEndDates",
      // Not before the Monday after a Friday: there is no weekday to spare, so all of it is critical.
      "    Live :crit, milestone, w4, 2027-01-18, 0d",
      "    section Phase 1 – build",
      "    “Title page” :done, w1, 2027-01-04, 2027-01-08",
      "    Copy – draft, edit no. 2 :crit, active, w2, 2027-01-11, 2027-01-15",
      "    %% Someday: no date",
      "    %% “Title page” -> Copy – draft, edit no. 2",
      "    %% Copy – draft, edit no. 2 -> Live: finish to finish, +1 day",
      // What it takes to read it back as the same plan.
      "    %% box later: Someday",
      "    %% title: Launch; #1",
      "    %% label of section-phase-1-build: Phase 1: build",
      "    %% label of w1: Title page",
      "    %% label of w2: Copy: draft; edit #2",
      "    %% stage of w2: -",
      "    %% progress of w2: 20",
      "    %% kind of later: task",
    ]);
  });

  it("stays a flowchart when it isn't laid out by date", () => {
    expect(renderTemplateToMermaid(plan())).toMatch(/^flowchart/);
  });
});
