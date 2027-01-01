/**
 * sequence-lint.ts — what a reader of a sequence diagram would ask about, as
 * checks: the call nobody answers, the bar that never ends, the frames that
 * cut through each other.
 *
 * A finding names participants in `nodeIds` and messages in `edgeIds`, so what
 * lists the architecture checks lists these too. A sequence has no tags to be
 * excused by: `meta.lintIgnore` holds the rules that are switched off, each for
 * the whole diagram ("seq-unanswered") or for one thing ("seq-unanswered:m3").
 */
import type { LintSeverity } from "./lint";
import { fixInRounds } from "./lint-fix";
import { makesParticipant, type SeqActivation, type SeqFragment, type SeqMessage, type SeqParticipant, type SequenceTemplate } from "./sequence";

/** A change with one right answer: fields of the participants, bars and frames it names, null taking one away. */
export interface SequenceFix {
  kind: "edit";
  /** What it does, as a button says it: "Make it an opt". */
  label: string;
  participants?: Readonly<Record<string, Readonly<Partial<Record<keyof SeqParticipant, unknown>>>>>;
  activations?: Readonly<Record<string, Readonly<Partial<Record<keyof SeqActivation, unknown>>>>>;
  fragments?: Readonly<Record<string, Readonly<Partial<Record<keyof SeqFragment, unknown>>>>>;
}

export interface SequenceIssue {
  message: string;
  /** The participants it is about. */
  nodeIds?: string[];
  /** The messages it is about. */
  edgeIds?: string[];
  /** What to call the thing it is about when switching it off: a message, a bar, a frame or a participant. */
  about: string;
  fix?: SequenceFix;
}

export interface SequenceFinding extends SequenceIssue {
  rule: string;
  severity: LintSeverity;
}

export interface SequenceRuleDef {
  label: string;
  description?: string;
  severity: LintSeverity;
  check(template: SequenceTemplate): SequenceIssue[];
}

const quoted = (text: string, id: string) => `"${text.trim().replace(/\s+/g, " ") || id}"`;

function names(t: SequenceTemplate) {
  const people = new Map(t.participants.map((p) => [p.id, p]));
  const rows = new Map(t.messages.map((m, i) => [m.id, i]));
  const who = (id: string | null) => (id === null ? "outside" : (people.get(id)?.label.trim() || id));
  return {
    people,
    rows,
    who,
    /** A message, and between whom: two may say the same words. */
    said: (m: SeqMessage) => `${quoted(m.label, m.id)} (${who(m.from)} → ${who(m.to)})`,
  };
}

/** Everyone a reference is over: its two ends, and those between. */
function covered(t: SequenceTemplate, m: SeqMessage): string[] {
  const at = (id: string | null) => t.participants.findIndex((p) => p.id === id);
  const [a, b] = [at(m.from), at(m.to)];
  return t.participants.slice(Math.min(a, b), Math.max(a, b) + 1).map((p) => p.id);
}

const RULES = {
  "seq-unanswered": {
    label: "Call that is never answered",
    description: "A synchronous call waits for its answer. Where the others here are answered, one that isn't is missing a reply, or is a message nobody waits for.",
    severity: "info",
    check(t) {
      const { people, said } = names(t);
      const open = new Map<string, SeqMessage[]>();
      const lane = (from: string | null, to: string | null) => `${from}\u0000${to}`;
      let answered = 0;
      for (const m of t.messages) {
        if (m.from === null || m.to === null || m.from === m.to || m.style === "ref") continue;
        // What makes a participant, or ends it, waits for nothing.
        const { from, to } = people.get(m.to) ?? {};
        if (from === m.id || to === m.id) continue;
        if (m.style === "reply") {
          if (open.get(lane(m.to, m.from))?.pop()) answered++;
        } else if (m.style === "sync" && people.get(m.to)?.kind !== "actor" && people.get(m.to)?.kind !== "queue") {
          open.set(lane(m.from, m.to), [...(open.get(lane(m.from, m.to)) ?? []), m]);
        }
      }
      if (!answered) return [];
      const rows = new Map(t.messages.map((m, i) => [m, i]));
      return [...open.values()]
        .flat()
        .sort((a, b) => rows.get(a)! - rows.get(b)!)
        .map((m) => ({ message: `Nothing answers ${said(m)}: add the reply, or make it asynchronous`, edgeIds: [m.id], about: m.id }));
    },
  },

  "seq-reply": {
    label: "Reply to nothing",
    description: "A reply goes back to somebody who called.",
    severity: "warning",
    check(t) {
      const { who, said } = names(t);
      const called = new Set<string>();
      return t.messages.flatMap((m) => {
        if (m.from === null || m.to === null || m.style === "ref") return [];
        if (m.style !== "reply") {
          called.add(`${m.from}\u0000${m.to}`);
          return [];
        }
        // A bar can be opened by one and answered for by another; only a pair that never spoke is wrong.
        if (m.from === m.to || called.has(`${m.to}\u0000${m.from}`)) return [];
        return [{ message: `${said(m)} is a reply, and ${who(m.to)} has asked ${who(m.from)} nothing`, edgeIds: [m.id], about: m.id }];
      });
    },
  },

  "seq-bar": {
    label: "Bar that never ends",
    description: "An activation bar with no end runs to the foot of the diagram, though its participant's part is over.",
    severity: "info",
    check(t) {
      const { rows, who, said } = names(t);
      return (t.activations ?? []).flatMap((bar) => {
        // One that ends takes its bar with it.
        if (bar.to !== undefined || t.participants.some((p) => p.id === bar.participant && p.to !== undefined)) return [];
        const from = rows.get(bar.from)!;
        const own = t.messages.filter((m, i) => i >= from && (m.from === bar.participant || m.to === bar.participant)).at(-1);
        if (!own || rows.get(own.id) === t.messages.length - 1) return [];
        return [
          {
            message: `${quoted(who(bar.participant), bar.participant)} is busy to the end of the diagram; the last it does is ${said(own)}`,
            nodeIds: [bar.participant],
            edgeIds: [own.id],
            about: bar.id,
            fix: { kind: "edit", label: "End its bar there", activations: { [bar.id]: { to: own.id } } },
          },
        ];
      });
    },
  },

  "seq-not-there": {
    label: "Message to somebody who isn't there",
    description: "A participant that is made part way is there from then on, and one that ends is there until then. A message to or from it before or after goes to nobody.",
    severity: "warning",
    check(t) {
      const { rows, said } = names(t);
      return t.participants.flatMap((p) => {
        if (p.from === undefined && p.to === undefined) return [];
        const [from, to] = [p.from === undefined ? 0 : rows.get(p.from)!, p.to === undefined ? t.messages.length : rows.get(p.to)!];
        const own = t.messages.filter((m) => m.style !== "ref" && (m.from === p.id || m.to === p.id));
        const [early, late] = [own.filter((m) => rows.get(m.id)! < from), own.filter((m) => rows.get(m.id)! > to)];
        const [first, last] = [early[0], late.at(-1)];
        const them = (list: SeqMessage[]) => (list.length === 1 ? said(list[0]!) : `${said(list[0]!)} and ${list.length - 1} more`);
        return [
          ...(first
            ? [
                {
                  message: `${quoted(p.label, p.id)} isn't made until ${said(t.messages[from]!)}, and has a part in ${them(early)} before that`,
                  nodeIds: [p.id],
                  edgeIds: early.map((m) => m.id),
                  about: `${p.id}/from`,
                  fix: makesParticipant(first, p.id)
                    ? ({ kind: "edit", label: "Make it there", participants: { [p.id]: { from: first.id } } } as const)
                    : ({ kind: "edit", label: "Have it from the start", participants: { [p.id]: { from: null } } } as const),
                },
              ]
            : []),
          ...(last
            ? [
                {
                  message: `${quoted(p.label, p.id)} ends at ${said(t.messages[to]!)}, and has a part in ${them(late)} after that`,
                  nodeIds: [p.id],
                  edgeIds: late.map((m) => m.id),
                  about: `${p.id}/to`,
                  fix: { kind: "edit", label: "End it after that", participants: { [p.id]: { to: last.id } } } as const,
                },
              ]
            : []),
        ];
      });
    },
  },

  "seq-unnamed-ref": {
    label: "Reference to nothing",
    description: "A reference stands for steps told in another diagram. Without its name, nobody can find them.",
    severity: "warning",
    check(t) {
      return t.messages.filter((m) => m.style === "ref" && !m.label.trim()).map((m) => ({ message: "A reference has no name, so it says nothing of what happens there", edgeIds: [m.id], about: m.id }));
    },
  },

  "seq-frames": {
    label: "Frames that cut through each other",
    description: "One frame is inside another, or beside it. Two that cross say that a message is in both and in neither.",
    severity: "warning",
    check(t) {
      const { rows } = names(t);
      const span = (f: SeqFragment) => [rows.get(f.from) ?? 0, rows.get(f.to) ?? 0] as const;
      const called = (f: SeqFragment) => `${f.kind}${f.label.trim() ? ` "${f.label.trim()}"` : ""}`;
      const frames = t.fragments ?? [];
      return frames.flatMap((a, i) =>
        frames.slice(i + 1).flatMap((b) => {
          const [first, second] = span(a)[0] <= span(b)[0] ? [a, b] : [b, a];
          const [[from, to], [start, end]] = [span(first), span(second)];
          if (!(from < start && start <= to && to < end)) return [];
          return [{ message: `The ${called(second)} begins inside the ${called(first)} and ends after it`, edgeIds: t.messages.slice(start, to + 1).map((m) => m.id), about: second.id }];
        }),
      );
    },
  },

  "seq-one-branch": {
    label: "Choice with one branch",
    description: "An alt says what happens in one case and what in another. With one branch it is an opt: it happens, or it doesn't.",
    severity: "info",
    check(t) {
      return (t.fragments ?? [])
        .filter((f) => f.kind === "alt" && !f.elses?.length)
        .map((f) => ({ message: `The alt${f.label.trim() ? ` "${f.label.trim()}"` : ""} has one branch`, edgeIds: [f.from], about: f.id, fix: { kind: "edit", label: "Make it an opt", fragments: { [f.id]: { kind: "opt" } } } }));
    },
  },

  "seq-silent": {
    label: "Takes no part",
    description: "A participant no message comes to or goes from.",
    severity: "warning",
    check(t) {
      if (!t.messages.length) return [];
      const heard = new Set(t.messages.flatMap((m) => (m.style === "ref" ? covered(t, m) : [m.from, m.to])));
      return t.participants.filter((p) => !heard.has(p.id)).map((p) => ({ message: `${quoted(p.label, p.id)} sends nothing and is sent nothing`, nodeIds: [p.id], about: p.id }));
    },
  },
} satisfies Record<string, SequenceRuleDef>;

export const SEQUENCE_LINT_RULES: Readonly<Record<string, SequenceRuleDef>> = RULES;

/** What a sequence says is meant: rule names, each alone or with what it is excused for. */
export function sequenceIgnores(t: Pick<SequenceTemplate, "meta">): string[] {
  const list = t.meta?.lintIgnore;
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
}

const RANK: Record<LintSeverity, number> = { error: 0, warning: 1, info: 2 };

/** A sequence's findings, most severe first, without those it says are meant. */
export function lintSequence(t: SequenceTemplate, rules: Readonly<Record<string, SequenceRuleDef>> = SEQUENCE_LINT_RULES): SequenceFinding[] {
  const ignored = new Set(sequenceIgnores(t).map((x) => x.trim()));
  return Object.entries(rules)
    .flatMap(([rule, def]) => (ignored.has(rule) || ignored.has("lint-ignore") ? [] : def.check(t).filter((issue) => !ignored.has(`${rule}:${issue.about}`)).map((issue) => ({ ...issue, rule, severity: def.severity }))))
    .sort((a, b) => RANK[a.severity] - RANK[b.severity]);
}

/** The sequence with a finding's fix made; the same one when what it was about is gone. */
export function applySequenceFix(t: SequenceTemplate, fix: SequenceFix): SequenceTemplate {
  const put = <T extends { id: string }>(list: T[] | undefined, changes: Readonly<Record<string, object>> | undefined): T[] | undefined => {
    if (!list || !changes || !list.some((x) => Object.hasOwn(changes, x.id))) return list;
    return list.map((x) => (Object.hasOwn(changes, x.id) ? (Object.fromEntries(Object.entries({ ...x, ...changes[x.id] }).filter(([, v]) => v !== null)) as T) : x));
  };
  const [participants, activations, fragments] = [put(t.participants, fix.participants)!, put(t.activations, fix.activations), put(t.fragments, fix.fragments)];
  if (participants === t.participants && activations === t.activations && fragments === t.fragments) return t;
  return { ...t, participants, ...(activations ? { activations } : {}), ...(fragments ? { fragments } : {}) };
}

/** The sequence with every fix its findings offer made. */
export const applySequenceFixes = (t: SequenceTemplate, check: (t: SequenceTemplate) => readonly SequenceFinding[] = lintSequence): { doc: SequenceTemplate; made: SequenceFinding[] } => fixInRounds(t, check, applySequenceFix);

/** The sequence with a finding switched off: that one thing, or the rule for all of it. */
export function ignoreSequenceFinding(t: SequenceTemplate, finding: Pick<SequenceFinding, "rule" | "about">, all = false): SequenceTemplate {
  const entry = all ? finding.rule : `${finding.rule}:${finding.about}`;
  const list = sequenceIgnores(t);
  if (list.includes(entry)) return t;
  return { ...t, meta: { ...t.meta, lintIgnore: [...list, entry] } };
}
