import { describe, expect, it } from "vitest";
import { validateSequence, type SequenceTemplate } from "./sequence";
import {
  insertMessage,
  messageSlotAt,
  noteAcrossAt,
  nudgeMessages,
  retargetMessage,
  wrapMessages,
} from "./sequence-edit";
import { COLUMN_SPACING, FIRST_MSG_Y, ROW_HEIGHT, lifelineX, rowY } from "./sequence-layout";
import { NOTE_ACROSS_PAD } from "./sequence-rows";

/** Three columns, four rows, a loop over the middle two. */
const doc: SequenceTemplate = validateSequence({
  participants: [
    { id: "a", label: "A" },
    { id: "b", label: "B" },
    { id: "c", label: "C" },
  ],
  messages: [
    { id: "m1", from: "a", to: "b", label: "one" },
    { id: "m2", from: "b", to: "c", label: "two" },
    { id: "m3", from: "c", to: "b", label: "three" },
    { id: "m4", from: "b", to: "a", label: "four" },
  ],
  fragments: [{ id: "f", kind: "loop", label: "retry", from: "m2", to: "m3" }],
});

/** Its four rows, on the even grid: nothing in it needs room. */
const GRID = [0, 1, 2, 3].map(rowY);

const ids = (t: SequenceTemplate) => t.messages.map((m) => m.id);

describe("messageSlotAt", () => {
  it("puts a message drawn above the first row first", () => {
    expect(messageSlotAt(FIRST_MSG_Y - 30, GRID)).toBe(0);
  });

  it("puts one drawn between two rows after the upper one", () => {
    expect(messageSlotAt(rowY(1) + ROW_HEIGHT / 2, GRID)).toBe(2);
  });

  it("puts one drawn below the last row last", () => {
    expect(messageSlotAt(rowY(9), GRID)).toBe(4);
  });
});

describe("noteAcrossAt", () => {
  const over = (participant: string, across: string) => ({ id: "n", text: "", side: "over" as const, participant, across });
  const edge = (column: number) => lifelineX(column) - NOTE_ACROSS_PAD;

  it("stands where it stood when it hasn't moved, whichever way round it was said", () => {
    expect(noteAcrossAt(doc, over("a", "b"), edge(0))).toEqual({ participant: "a", across: "b" });
    expect(noteAcrossAt(doc, over("c", "b"), edge(1))).toEqual({ participant: "c", across: "b" });
  });

  it("moves along a column, as wide as it was", () => {
    expect(noteAcrossAt(doc, over("a", "b"), edge(0) + COLUMN_SPACING * 0.6)).toEqual({ participant: "b", across: "c" });
  });

  it("stays on the diagram", () => {
    expect(noteAcrossAt(doc, over("a", "b"), 9000)).toEqual({ participant: "b", across: "c" });
    expect(noteAcrossAt(doc, over("b", "c"), -9000)).toEqual({ participant: "a", across: "b" });
  });
});

describe("insertMessage", () => {
  it("lands inside a frame when put in between its first and last rows", () => {
    const next = insertMessage(doc, { id: "new", from: "a", to: "c", label: "x", style: "sync" }, 2);
    expect(ids(next)).toEqual(["m1", "m2", "new", "m3", "m4"]);
    expect(next.fragments![0]).toMatchObject({ from: "m2", to: "m3" });
  });

  it("stays outside a frame when put in just after it", () => {
    const next = insertMessage(doc, { id: "new", from: "a", to: "c", label: "x", style: "sync" }, 3);
    expect(ids(next)).toEqual(["m1", "m2", "m3", "new", "m4"]);
  });
});

describe("retargetMessage", () => {
  it("points the end at another participant", () => {
    const next = retargetMessage(doc, "m1", "to", "c");
    expect(next.messages[0]).toMatchObject({ from: "a", to: "c" });
  });

  it("makes a message to itself when both ends meet", () => {
    expect(retargetMessage(doc, "m1", "to", "a").messages[0]).toMatchObject({ from: "a", to: "a" });
  });

  it("refuses to leave both ends in the environment", () => {
    const lost = retargetMessage(doc, "m1", "to", null);
    expect(lost.messages[0]).toMatchObject({ from: "a", to: null });
    expect(retargetMessage(lost, "m1", "from", null)).toBe(lost);
  });

  it("changes nothing for an end already there, or a participant that is not here", () => {
    expect(retargetMessage(doc, "m1", "to", "b")).toBe(doc);
    expect(retargetMessage(doc, "m1", "to", "nobody")).toBe(doc);
    expect(retargetMessage(doc, "nothing", "to", "c")).toBe(doc);
  });
});

describe("nudgeMessages", () => {
  it("moves one message a row up or down", () => {
    expect(ids(nudgeMessages(doc, ["m4"], -1))).toEqual(["m1", "m2", "m4", "m3"]);
    expect(ids(nudgeMessages(doc, ["m1"], 1))).toEqual(["m2", "m1", "m3", "m4"]);
  });

  it("stops at the top and the bottom", () => {
    expect(nudgeMessages(doc, ["m1"], -1)).toBe(doc);
    expect(nudgeMessages(doc, ["m4"], 1)).toBe(doc);
  });

  it("moves several together, in their order, and holds a run stuck against the end", () => {
    expect(ids(nudgeMessages(doc, ["m2", "m4"], -1))).toEqual(["m2", "m1", "m4", "m3"]);
    expect(nudgeMessages(doc, ["m1", "m2"], -1)).toBe(doc);
    expect(ids(nudgeMessages(doc, ["m1", "m2"], 1))).toEqual(["m3", "m1", "m2", "m4"]);
  });

  it("takes a message out of the frame it leaves, as a drag does", () => {
    const next = nudgeMessages(doc, ["m2"], -1);
    expect(ids(next)).toEqual(["m2", "m1", "m3", "m4"]);
    expect(next.fragments![0]).toMatchObject({ from: "m3", to: "m3" });
  });
});

describe("wrapMessages", () => {
  it("frames the rows from the first picked to the last", () => {
    const result = wrapMessages(doc, ["m4", "m1"], "alt", "g");
    expect(result && "template" in result).toBe(true);
    if (!result || !("template" in result)) return;
    expect(result.template.fragments!.find((f) => f.id === "g")).toMatchObject({
      kind: "alt",
      from: "m1",
      to: "m4",
      label: "condition",
    });
  });

  it("refuses a frame that would cut across another", () => {
    const result = wrapMessages(doc, ["m1", "m2"], "opt", "g");
    expect(result).toEqual({ crossed: doc.fragments![0] });
  });

  it("does nothing without a message to frame", () => {
    expect(wrapMessages(doc, ["nothing"], "opt", "g")).toBeNull();
  });
});
