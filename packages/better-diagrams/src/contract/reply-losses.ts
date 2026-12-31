/**
 * reply-losses.ts — what a model's reply asked for that isn't in the picture,
 * in the words the AI panel uses.
 *
 * Validation repairs a reply rather than refusing it, so a line to a box the
 * model misspelt simply isn't drawn, and its note says it is. The report
 * (validation-report.ts, sequence.ts) lists every repair, each at its path;
 * a person watching the canvas wants to hear of fewer: what was left out, and
 * what is drawn as something else. A key that was dropped, or a default used
 * for a bad colour, isn't told.
 *
 * Nor is a line that went because this very turn removed the box at its end:
 * asked to delete a box, a model often leaves the box's lines in its reply,
 * and dropping those is what was asked for.
 */
import { parseLlmJsonReport } from "./json-repair";
import type { LlmSequenceReport } from "./sequence";
import type { LlmTemplateReport, ValidationIssue } from "./validation-report";

type Obj = Record<string, unknown>;

const given = (v: unknown) => v !== undefined && v !== null && v !== "";
const quoted = (v: unknown) => (typeof v === "string" ? `"${v}"` : JSON.stringify(v));

/** `"a"`, `"a" or "b"`, `"a", "b" or 3 others`: after "there's no". */
function names(values: readonly unknown[]): string {
  const all = [...new Set(values.map(quoted))];
  const shown = all.length > 3 ? [...all.slice(0, 2), `${all.length - 2} others`] : all;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} or ${shown.at(-1)}` : (shown[0] ?? "");
}
const count = (n: number, one: string) => `${n} ${n === 1 ? one : one === "box" ? "boxes" : `${one}s`}`;

/** The value a JSON Pointer names. */
function at(doc: unknown, path: string): unknown {
  let value = doc;
  for (const key of path.split("/").slice(1)) value = (value as Obj | undefined)?.[key.replace(/~1/g, "/").replace(/~0/g, "~")];
  return value;
}

/** The issues whose path is `list`'s elements, or one key of them, and what stands there in the reply. */
const found = (issues: readonly ValidationIssue[], raw: unknown, list: string, key = "") =>
  issues.flatMap(({ code, path }) => (new RegExp(`^/${list}/\\d+${key ? `/${key}` : ""}$`).test(path) ? [{ code, value: at(raw, path) }] : []));

/** The ends of the elements left out for naming something that isn't there, without those left out for what this turn removed. */
function strays(left: ReadonlyArray<{ code: string; value: unknown }>, refs: readonly string[], here: ReadonlySet<string>, before: ReadonlySet<string>): unknown[][] {
  return left
    .filter(({ code }) => code === "missing-reference")
    .map(({ value }) => refs.map((ref) => (value as Obj)[ref]).filter((id) => given(id) && !here.has(String(id).trim())))
    .filter((ends) => !ends.length || !ends.every((id) => before.has(String(id).trim())));
}

const drawnAs = (what: string, values: unknown[], as: string, word: string) =>
  values.length ? [`${count(values.length, what)} drawn as ${as}: there's no ${word} ${names(values)}.`] : [];
const unread = (what: string, n: number) => (n ? [`${count(n, what)} left out: the reply gave ${n === 1 ? "it" : "them"} no id.`] : []);

/** A reply is a model's text, or the document a host read from one. */
const documentIn = (reply: unknown) => (typeof reply === "string" ? parseLlmJsonReport(reply).value : reply);

/**
 * What `reply` asked of an architecture diagram that isn't drawn: a sentence
 * each, none when all of it is. `before` is the ids of the boxes the
 * diagram had when it was asked.
 */
export function templateReplyLosses(reply: unknown, { issues, template }: LlmTemplateReport, before: Iterable<string> = []): string[] {
  if (!issues.length) return [];
  const raw = documentIn(reply);
  const here = new Set(template.nodes.map((n) => n.id));
  const had = new Set(before);
  const lines = strays(found(issues, raw, "edges"), ["source", "target"], here, had);
  const ends = lines.flat();
  const kinds = found(issues, raw, "nodes", "kind").map((f) => f.value);
  const parents = found(issues, raw, "nodes", "parentId").filter((f) => f.code === "missing-reference" && !had.has(String(f.value).trim()));
  const inside = found(issues, raw, "nodes", "parentId").filter((f) => f.code === "parent-cycle").length;
  return [
    ...(lines.length
      ? [
          `${count(lines.length, "line")} left out: ${
            ends.length ? `there's no box ${names(ends)} for ${lines.length === 1 ? "it" : "them"} to join` : `${lines.length === 1 ? "it has" : "they have"} an end missing`
          }.`,
        ]
      : []),
    ...unread("box", found(issues, raw, "nodes").length),
    ...unread("zone", found(issues, raw, "zones").length),
    ...drawnAs("box", kinds, "a plain service", "kind"),
    ...(parents.length ? [`${count(parents.length, "box")} left at the top level: there's no ${names(parents.map((f) => f.value))} to put ${parents.length === 1 ? "it" : "them"} in.`] : []),
    ...(inside ? [`${count(inside, "box")} left at the top level: ${inside === 1 ? "it was" : "they were"} put inside ${inside === 1 ? "itself" : "themselves"}.`] : []),
  ];
}

/** Likewise for a sequence. `before` is the ids of its participants and messages when it was asked. */
export function sequenceReplyLosses(reply: unknown, { issues, sequence }: LlmSequenceReport, before: Iterable<string> = []): string[] {
  if (!issues.length) return [];
  const raw = documentIn(reply);
  const had = new Set(before);
  const people = new Set(sequence.participants.map((p) => p.id));
  const steps = new Set(sequence.messages.map((m) => m.id));
  const left = found(issues, raw, "messages");
  const messages = strays(left, ["from", "to"], people, had);
  const ends = messages.flat();
  const nowhere = left.filter((f) => f.code === "dropped").length;
  /** An activation, a frame or a note points at a participant and at messages. */
  const hung = (list: string, what: string, refs: readonly string[]) => {
    const n = strays(found(issues, raw, list), refs, new Set([...people, ...steps]), had).length;
    return n ? [`${count(n, what)} left out: what ${n === 1 ? "it belongs" : "they belong"} to isn't there.`] : [];
  };
  const values = (list: string, key: string) => found(issues, raw, list, key).map((f) => f.value);
  const lives = [values("participants", "from").length, values("participants", "to").length] as const;
  return [
    ...(messages.length
      ? [`${count(messages.length, "message")} left out: there's no participant ${names(ends)} for ${messages.length === 1 ? "it" : "them"} to join.`]
      : []),
    ...(nowhere ? [`${count(nowhere, "message")} left out: ${nowhere === 1 ? "it has" : "they have"} no participant at either end.`] : []),
    ...drawnAs("participant", values("participants", "kind"), "a service", "kind"),
    ...(lives[0] ? [`${count(lives[0], "participant")} there from the start: the message said to make ${lives[0] === 1 ? "it isn't one it is sent" : "them isn't one they are sent"}.`] : []),
    ...(lives[1] ? [`${count(lives[1], "participant")} there to the end: the message said to end ${lives[1] === 1 ? "it isn't one of its own" : "them isn't one of their own"}.`] : []),
    ...drawnAs("message", values("messages", "style"), "a call", "style"),
    ...hung("activations", "activation", ["participant", "from"]),
    ...hung("fragments", "frame", ["from", "to"]),
    ...drawnAs("frame", values("fragments", "kind"), "an opt", "kind"),
    ...hung("notes", "note", ["participant"]),
  ];
}
