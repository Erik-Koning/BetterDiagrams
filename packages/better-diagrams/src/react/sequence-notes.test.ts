/**
 * No note may cover a word. Checked on what is drawn — the picture's own
 * commands — and not on the numbers the layout works from.
 */
import { describe, expect, it } from "vitest";
import { validateSequence, type SequenceTemplate } from "../contract/sequence";
import { approxTextWidth } from "../contract/text";
import { emitSequence } from "./sequence-draw";

/** A small repeatable generator: the same documents on every run. */
function random(seed: number) {
  let state = seed;
  return (n: number) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return Math.floor((state / 0x7fffffff) * n) % n;
  };
}

const LABELS = ["", "ok", "Place order", "POST /orders/{id}/confirm", "a much longer message than its arrow is"];
const some = (seed: number): SequenceTemplate => {
  const pick = random(seed);
  const people = 2 + pick(3);
  const id = () => `p${pick(people)}`;
  const count = 1 + pick(7);
  return validateSequence({
    meta: { autonumber: pick(2) === 0 },
    participants: Array.from({ length: people }, (_, i) => ({ id: `p${i}`, label: `P${i}` })),
    messages: Array.from({ length: count }, (_, i) => {
      const lost = pick(9);
      return { id: `m${i}`, from: lost === 0 ? null : id(), to: lost === 1 ? null : id(), label: LABELS[pick(LABELS.length)], style: "sync", ...(pick(4) === 0 ? { tech: "gRPC" } : {}), ...(pick(6) === 0 ? { date: "2027-01-05" } : {}) };
    }),
    fragments: pick(2) ? [{ id: "f", kind: "alt", label: "card valid", from: `m${pick(count)}`, to: `m${count - 1}`, elses: [{ label: "declined", at: `m${count - 1}` }] }] : [],
    notes: Array.from({ length: 1 + pick(4) }, (_, i) => ({ id: `n${i}`, text: "Idempotent by order id, so a retry is safe to send again", side: ["left", "right", "over"][pick(3)], participant: id(), ...(pick(4) === 0 ? { across: id() } : {}), ...(pick(5) ? { at: `m${pick(count)}` } : {}) })),
  });
};

/** Every note card and every word that is not a note's, as boxes on the page. */
function drawn(t: SequenceTemplate) {
  const cards: Array<{ id: string; x: number; y: number; r: number; b: number }> = [];
  const words: Array<{ id: string; text: string; x: number; y: number; r: number; b: number }> = [];
  for (const cmd of emitSequence(t).cmds) {
    const id = cmd.tag?.id ?? "";
    if (id.startsWith("note:") && cmd.op === "path" && cmd.fill) {
      const [x, y, across, down] = cmd.d.match(/M (\S+) (\S+) h (\S+) l 10 10 v (\S+)/)!.slice(1).map(Number) as [number, number, number, number];
      cards.push({ id, x, y, r: x + across + 10, b: y + down + 10 });
    } else if (cmd.op === "text" && /^(message|fragment):/.test(id) && cmd.text.trim()) {
      const w = approxTextWidth(cmd.text, cmd.size, cmd.font);
      const x = cmd.anchor === "middle" ? cmd.x - w / 2 : cmd.x;
      words.push({ id, text: cmd.text, x, y: cmd.y - cmd.size * 0.8, r: x + w, b: cmd.y + 2 });
    }
  }
  return { cards, words };
}
const covers = (a: { x: number; y: number; r: number; b: number }, b: { x: number; y: number; r: number; b: number }) => a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;

describe("notes on a drawn sequence", () => {
  it("cover no message, no guard and no other note, in 1500 made-up sequences", () => {
    const clashes: string[] = [];
    for (let seed = 1; seed <= 1500; seed++) {
      const { cards, words } = drawn(some(seed));
      for (const [i, card] of cards.entries()) {
        for (const word of words) if (covers(card, word)) clashes.push(`${seed}: ${card.id} over ${word.id} "${word.text}"`);
        for (const other of cards.slice(i + 1)) if (covers(card, other)) clashes.push(`${seed}: ${card.id} over ${other.id}`);
      }
    }
    expect(clashes.slice(0, 5)).toEqual([]);
  });
});
