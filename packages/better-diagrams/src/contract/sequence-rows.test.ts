import { describe, expect, it } from "vitest";
import { EXAMPLE_SEQUENCE, toSequenceFlow, validateSequence, type SeqNote, type SequenceTemplate } from "./sequence";
import { FIRST_MSG_Y, FRAG_HEAD_H, ROW_HEIGHT, lifelineX, rowY } from "./sequence-layout";
import { dividerY, fragmentBox, fragmentRowsAt, sequenceRows } from "./sequence-rows";

const doc = (notes: Array<Partial<SeqNote>>, over: Partial<SequenceTemplate> = {}): SequenceTemplate =>
  validateSequence({
    participants: ["a", "b", "c"].map((id) => ({ id, label: id })),
    messages: [
      { id: "m1", from: "a", to: "b", label: "one" },
      { id: "m2", from: "b", to: "c", label: "two" },
      { id: "m3", from: "a", to: "b", label: "three" },
      { id: "m4", from: "b", to: "a", label: "four" },
    ],
    notes,
    ...over,
  });
const grid = [0, 1, 2, 3].map(rowY);

describe("where rows stand", () => {
  it("is the even grid without notes, and with ones that clash with nothing", () => {
    expect(sequenceRows(doc([])).y).toEqual(grid);
    // Right of the last lifeline, where nothing is ever written.
    expect(sequenceRows(doc([{ id: "n", text: "x", side: "right", participant: "c", at: "m1" }])).y).toEqual(grid);
    expect(sequenceRows(doc([{ id: "n", text: "x", side: "left", participant: "a", at: "m1" }])).y).toEqual(grid);
  });

  it("keeps the shipped example on the grid, but for the air between its two frames", () => {
    const rows = sequenceRows(EXAMPLE_SEQUENCE);
    const second = EXAMPLE_SEQUENCE.messages.findIndex((m) => m.id === EXAMPLE_SEQUENCE.fragments![1]!.from);
    expect(rows.y).toEqual(EXAMPLE_SEQUENCE.messages.map((_m, i) => rowY(i) + (i >= second ? 14 : 0)));
    expect(rows.notes.get("n1")!.y).toBe(rowY(3) - 16);
  });

  it("puts a note its own message runs under below that message, and moves the rest down by what is missing", () => {
    const rows = sequenceRows(doc([{ id: "n", text: "x", side: "over", participant: "b", at: "m1" }]));
    const note = rows.notes.get("n")!;
    expect(note.y).toBeGreaterThan(rows.y[0]!);
    expect(rows.y[0]).toBe(FIRST_MSG_Y);
    expect(rows.y[1]).toBeGreaterThan(note.y + note.h);
    // Every later row keeps its step from the one before.
    expect(rows.y[2]! - rows.y[1]!).toBe(ROW_HEIGHT);
    expect(rows.y[3]! - rows.y[2]!).toBe(ROW_HEIGHT);
  });

  it("keeps a note beside its message when only the next one runs under it, and moves that one", () => {
    // Beside b's lifeline: m1 ends there, m2 leaves from there to the right.
    const rows = sequenceRows(doc([{ id: "n", text: "x", side: "right", participant: "b", at: "m1" }]));
    const note = rows.notes.get("n")!;
    expect(note.y).toBe(rows.y[0]! - 16);
    expect(rows.y[1]).toBeGreaterThan(note.y + note.h);
    expect(rows.y[1]).toBeLessThan(rowY(2));
  });

  it("stacks two notes at the same place, where the second used to hide the first", () => {
    const rows = sequenceRows(doc(["n1", "n2"].map((id) => ({ id, text: id, side: "right" as const, participant: "c", at: "m1" }))));
    const [one, two] = [rows.notes.get("n1")!, rows.notes.get("n2")!];
    expect(two.y).toBeGreaterThanOrEqual(one.y + one.h);
  });

  it("gives a note over the head of the flow its room above the first row", () => {
    const rows = sequenceRows(doc([{ id: "n", text: "x", side: "over", participant: "a" }]));
    const note = rows.notes.get("n")!;
    expect(note.row).toBe(-1);
    expect(rows.y[0]).toBeGreaterThan(note.y + note.h);
  });

  it("stretches a note over both its participants, whatever its side says", () => {
    const rows = sequenceRows(doc([{ id: "n", text: "x", side: "left", participant: "c", across: "a", at: "m1" }]));
    const note = rows.notes.get("n")!;
    expect(note.x).toBeLessThan(lifelineX(0));
    expect(note.x + note.w).toBeGreaterThan(lifelineX(2));
  });

  it("ends the lifelines under a note that hangs from the last row", () => {
    const rows = sequenceRows(doc([{ id: "n", text: "x", side: "over", participant: "a", at: "m4" }]));
    const note = rows.notes.get("n")!;
    expect(rows.end).toBeGreaterThan(note.y + note.h);
    for (const p of toSequenceFlow(doc([{ id: "n", text: "x", side: "over", participant: "a", at: "m4" }])).nodes) {
      if (p.type === "participant") expect(p.data.lifeEnd).toBe(rows.end);
    }
  });
});

describe("a frame around rows with notes", () => {
  const framed = doc([{ id: "n", text: "x", side: "over", participant: "b", at: "m2" }], {
    fragments: [{ id: "f", kind: "loop", label: "again", from: "m1", to: "m2" }],
  });

  it("closes under a note that hangs from its last row, and the next row is clear of it", () => {
    const rows = sequenceRows(framed);
    const box = fragmentBox(framed, framed.fragments![0]!, rows);
    const note = rows.notes.get("n")!;
    expect(box.y + box.h).toBeGreaterThan(note.y + note.h);
    expect(rows.y[2]! - 20).toBeGreaterThanOrEqual(box.y + box.h);
  });

  it("reads back as the rows it is over, for every pair of them, with and without notes", () => {
    for (const notes of [[], framed.notes!, [{ id: "n", text: "x", side: "right" as const, participant: "b", at: "m3" }]]) {
      for (let from = 0; from < 4; from++) {
        for (let to = from; to < 4; to++) {
          const t = doc(notes, { fragments: [{ id: "f", kind: "opt", label: "", from: `m${from + 1}`, to: `m${to + 1}` }] });
          const rows = sequenceRows(t);
          expect(fragmentRowsAt(t, t.fragments![0]!, fragmentBox(t, t.fragments![0]!, rows), rows)).toEqual({ from, to });
        }
      }
    }
  });
});

describe("frames that start at one message", () => {
  const frame = (id: string, from: number, to: number, elses?: Array<{ label: string; at: string }>) => ({ id, kind: "alt" as const, label: id, from: `m${from}`, to: `m${to}`, ...(elses ? { elses } : {}) });
  const boxes = (t: SequenceTemplate) => {
    const rows = sequenceRows(t);
    return { rows, box: Object.fromEntries((t.fragments ?? []).map((f) => [f.id, fragmentBox(t, f, rows)])) };
  };

  it("have a line each for their words, the outer one's on top", () => {
    const { rows, box } = boxes(doc([], { fragments: [frame("inner", 2, 3), frame("outer", 2, 4), frame("same", 2, 4)] }));
    expect(box.outer!.y + FRAG_HEAD_H).toBe(box.same!.y);
    expect(box.same!.y + FRAG_HEAD_H).toBe(box.inner!.y);
    expect(box.inner!.y + FRAG_HEAD_H).toBe(rows.y[1]);
    // The message they start at moved down for them, and the one before it is clear of the outermost.
    expect(rows.y[1]).toBe(rowY(1) + 2 * FRAG_HEAD_H);
    expect(box.outer!.y).toBeGreaterThan(rows.y[0]!);
  });

  it("leave a branch's divider a line of its own over a frame that opens it", () => {
    const t = doc([], { fragments: [frame("outer", 1, 4, [{ label: "else", at: "m3" }]), frame("inner", 3, 4)] });
    const { rows, box } = boxes(t);
    const divider = dividerY(t, "m3", rows)!;
    expect(divider).toBeLessThan(box.inner!.y);
    expect(divider).toBeGreaterThan(rows.y[1]!);
    // With no frame there it runs where it always has.
    const plain = doc([], { fragments: [frame("outer", 1, 4, [{ label: "else", at: "m3" }])] });
    expect(dividerY(plain, "m3", sequenceRows(plain))).toBe(rowY(2) - 20);
  });

  it("read back as the rows they are over", () => {
    const t = doc([], { fragments: [frame("a", 2, 4), frame("b", 2, 3), frame("c", 2, 2)] });
    const { rows, box } = boxes(t);
    for (const f of t.fragments!) expect(fragmentRowsAt(t, f, box[f.id]!, rows), f.id).toEqual({ from: 1, to: Number(f.to.slice(1)) - 1 });
  });
});

describe("what a participant's node says", () => {
  it("still has the height of the diagram under the name it had", () => {
    const { nodes } = toSequenceFlow(validateSequence({ version: 1, participants: [{ id: "a", label: "A", kind: "service" }, { id: "b", label: "B", kind: "service" }], messages: [{ id: "m", from: "a", to: "b", label: "go", style: "sync" }] } as unknown as SequenceTemplate));
    const { data } = nodes.find((n) => n.id === "a")!;
    expect(data.diagramHeight).toBe(data.floor);
  });
});
