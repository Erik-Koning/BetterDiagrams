/** Made and ended part way, and references, in the picture every image export draws from. */
import { describe, expect, it } from "vitest";
import { validateSequence } from "../contract/sequence";
import type { DrawCmd } from "./draw";
import { emitSequence } from "./sequence-draw";

const T = validateSequence({
  meta: { title: "Resize", autonumber: true },
  participants: [{ id: "a", label: "Api" }, { id: "w", label: "Worker", from: "go", to: "done" }, { id: "s", label: "Store", from: "far", to: "far2" }],
  messages: [
    { id: "r", from: "a", to: "a", label: "Sign in", style: "ref", url: "https://example.com/sign-in" },
    { id: "go", from: "a", to: "w", label: "start one worker for this picture" },
    { id: "far", from: "a", to: "s", label: "open" },
    { id: "far2", from: "a", to: "s", label: "close" },
    { id: "done", from: "w", to: "a", label: "done", style: "reply" },
  ],
});
const drawn = (links = false) => emitSequence(T, {}, links ? { links: true } : {}).cmds;
const text = (cmds: readonly DrawCmd[], said: string) => cmds.find((c) => c.op === "text" && c.text.includes(said)) as Extract<DrawCmd, { op: "text" }>;

describe("a sequence's picture", () => {
  it("counts what is sent, and numbers it, without the reference", () => {
    expect(text(drawn(), "participants").text).toBe("3 participants · 4 messages");
    expect(text(drawn(), "1. start").text).toBeTruthy();
  });

  it("writes what makes a neighbour with no plate to cut into the bar beside it, and keeps one across a lifeline", () => {
    expect(text(drawn(), "1. start").knockout).toBeUndefined();
    expect(text(drawn(), "2. open").knockout).toBeDefined();
  });

  it("links a reference where links can be followed", () => {
    expect(drawn(true).some((c) => c.op === "link" && c.href === "https://example.com/sign-in")).toBe(true);
    expect(drawn().some((c) => c.op === "link")).toBe(false);
  });
});
