/**
 * lint.ts — architecture governance checks.
 *
 * A lint rule is a pure function over the document: no registry, no DOM, no
 * side effects. `lintTemplate` runs a rule table and returns findings sorted
 * most-severe first. The editor runs it on every committed edit and surfaces
 * the findings in the Checks menu; hosts add their own rules through the
 * registry exactly like exporters:
 *
 *   registry={{ lintRules: {
 *     "no-direct-db": {
 *       label: "Services must not skip the API layer",
 *       severity: "error",
 *       check: (t) => t.edges.filter(bad).map((e) => ({
 *         message: `…`, edgeIds: [e.id],
 *       })),
 *     },
 *     "missing-owner": null,   // remove a built-in
 *   } }}
 *
 * Built-in rules use the built-in kind vocabulary ("external", "database",
 * "queue", "group", "text") directly — the contract half has no registry, and
 * custom kinds are the host's own to lint.
 */
import { isTopicKind } from "./trees";
import { cardKindOf } from "./open-frames";
import { CONTAINER_KINDS, ICON_NAMES, PROCESS_KINDS, builtInKinds, ownVocabulary, type DiagramNode, type DiagramTemplate, type ValidateOptions } from "./schema";
import { nearestWord } from "./nearest";
import { documentNumbers } from "./numbers";
import { edgeFieldIds, type FieldRef } from "./fields";
import { dataModelLintRules } from "./data-model-lint";
import { taskLintRules } from "./task-lint";
import { TASK_KIND } from "./tasks";
import { methodLintRules } from "./method-lint";
import { methodOfKind } from "./methods";
import { ACTOR_KIND, ICON_KIND, c4LevelMismatches, type C4Options } from "./c4";
import { crowdedLevels, type CrowdedOptions } from "./crowded";

export type LintSeverity = "error" | "warning" | "info";

/** People and things on a diagram that are not software: nothing calls them, and no team owns them. */
const NOT_SOFTWARE: ReadonlySet<string> = new Set([ACTOR_KIND, ICON_KIND]);

/**
 * A fix for a finding, applied as one undoable edit: draw the reference a
 * column's name implies, to that table's key; give a column a tag; or put a
 * known kind or icon where a misspelt one stands, on every box that has it; or
 * change fields of the boxes and lines it names.
 */
export type LintFix =
  | { kind: "draw-reference"; label: string; from: FieldRef; to: string }
  | { kind: "tag-field"; label: string; field: FieldRef; tag: string }
  | { kind: "respell"; label: string; key: "kind" | "icon"; from: string; to: string }
  | LintEdit;

/**
 * A fix that is a change to boxes and lines, by id: each field given takes the
 * place of what is there, and null takes it away. `applyLintFix` makes it.
 */
export interface LintEdit {
  kind: "edit";
  /** What it does, as a button says it: "Turn it round". */
  label: string;
  nodes?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  edges?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  /** Fields of the document's settings, put or (null) taken away. */
  settings?: Readonly<Record<string, unknown>>;
  /**
   * A change of what is seen rather than something put right, such as folding
   * a group: offered to a person, and made with the rest (`applyLintFixes`)
   * only where it is asked for.
   */
  choice?: true;
}

/** One problem a rule found. The rule id and default severity are stamped on by `lintTemplate`. */
export interface LintIssue {
  message: string;
  /** Offending nodes — the editor selects and centres these on click. */
  nodeIds?: string[];
  edgeIds?: string[];
  /** Offending columns — the editor marks these rows when it goes to the finding. */
  fields?: FieldRef[];
  /** A fix the editor can apply as one undoable edit; the HTML export shows findings only. */
  fix?: LintFix;
  /** Overrides the rule's default severity for this one finding. */
  severity?: LintSeverity;
}

export interface LintRuleDef {
  /** Shown as the finding's heading in the Checks menu. */
  label: string;
  description?: string;
  severity: LintSeverity;
  check(template: DiagramTemplate): LintIssue[];
}

export interface LintFinding extends LintIssue {
  rule: string;
  severity: LintSeverity;
}

const SEVERITY_RANK: Record<LintSeverity, number> = { error: 0, warning: 1, info: 2 };

/** Kinds that are not architecture elements for linting purposes. */
const isAnnotation = (n: DiagramNode) => n.kind === "text";
const isContainer = (n: DiagramNode) => CONTAINER_KINDS.includes(n.kind as string);
/** The bare dot at the end of a dangling arrow — notation, not a component. */
const isPoint = (n: DiagramNode) => n.kind === "point";
/** A number about the step it is in: nothing calls it, and no team runs it. */
const isMetric = (n: DiagramNode) => n.kind === "metric";
/**
 * Flow-chart notation: a decision diamond, a start/end stadium, an I/O
 * parallelogram. They are steps in a procedure, not systems anyone owns or
 * deploys, so ownership and dependency rules have nothing to say about them.
 */
const FLOWCHART_KINDS = new Set(PROCESS_KINDS);
const isFlowchart = (n: DiagramNode) => FLOWCHART_KINDS.has(n.kind as string);

/**
 * A work item (tasks.ts) is not a system either: it is held by assignees,
 * not owned by a team, and an unlinked one is an ordinary backlog entry.
 */
const isTask = (n: DiagramNode) => n.kind === TASK_KIND;

/**
 * An element of a method where standing alone is ordinary: a sticky note on an
 * event storm's wall, a team nobody works with yet.
 */
const isLoose = (n: DiagramNode) => !!methodOfKind(n.kind as string)?.loose;
/** Drawn with a method whose elements are not software: a claim, a goal, a function of a business. */
const isOtherMethod = (n: DiagramNode) => {
  const method = methodOfKind(n.kind as string);
  return !!method && !method.software;
};

const isLeaf = (n: DiagramNode) => !isAnnotation(n) && !isContainer(n) && !isPoint(n) && !isMetric(n) && !isLoose(n);
/** A real architecture element: something a team could own and operate. */
const isComponent = (n: DiagramNode) => isLeaf(n) && !isFlowchart(n) && !isTask(n) && !isOtherMethod(n);
const isSunset = (n: DiagramNode) => n.status === "deprecated" || n.status === "retired";

// The ignore tag lives in its own module so rule sets built outside this file
// (the data-model rules) share it without importing this one.
export { LINT_IGNORE_TAG, lintIgnored } from "./lint-ignore";
import { lintIgnored } from "./lint-ignore";
import { isBanded, isChartKind, scaleOf, valueProblem } from "./charts";

function nodeMap(template: DiagramTemplate): Map<string, DiagramNode> {
  return new Map(template.nodes.map((n) => [n.id, n]));
}

/**
 * The built-in rules: the architecture rules below, and the data-model rules
 * (data-model-lint.ts) with their defaults. Those consider tables only, so an
 * architecture document never hears from them.
 */
const ARCHITECTURE_RULES: Record<string, LintRuleDef> = {
  "no-orphans": {
    label: "Unconnected component",
    description: "A component nothing talks to is usually a mistake or leftover.",
    severity: "warning",
    check(t) {
      // Boxes in boxes and no lines at all (a capability map, an inventory) say what is part of what, not what talks to what.
      const nested = !t.edges.length;
      const connected = new Set(t.edges.flatMap((e) => [e.source, e.target, e.sourcePart, e.targetPart]));
      // Where a column comes from joins two tables as surely as a key does.
      for (const link of t.lineage ?? []) {
        connected.add(link.from.nodeId);
        connected.add(link.to.nodeId);
      }
      const parents = new Set(t.nodes.map((n) => n.parentId).filter(Boolean));
      // Drawn inside an open element, a part is joined to it: that is what the nesting says.
      const wholes = new Set(t.nodes.filter((n) => cardKindOf(n.kind as string)).map((n) => n.id));
      return t.nodes
        .filter(
          (n) =>
            isLeaf(n) &&
            !isTask(n) &&
            !connected.has(n.id) &&
            !parents.has(n.id) &&
            !(nested && n.parentId) &&
            !(n.parentId && wholes.has(n.parentId)) &&
            // On a chart, what a box says is its value.
            !n.at &&
            !lintIgnored(n, "no-orphans"),
        )
        .map((n) => ({ message: `"${n.label}" has no connections`, nodeIds: [n.id] }));
    },
  },

  "chart-values": {
    label: "Not on the chart",
    description: "A box in a chart whose value the chart doesn't have: a column nobody named, or a number past the end of the scale.",
    severity: "warning",
    check(t) {
      const charts = new Map(t.nodes.flatMap((n) => (isChartKind(n.kind) && n.axes ? [[n.id, n] as const] : [])));
      return t.nodes.flatMap((n) => {
        const chart = n.at && n.parentId ? charts.get(n.parentId) : undefined;
        if (!chart) return [];
        return (["x", "y"] as const).flatMap((which) => {
          const axis = chart.axes![which];
          const value = n.at![which];
          const problem = valueProblem(axis, value);
          if (problem !== "unknown" && problem !== "outside") return [];
          const where = isBanded(axis) ? `no ${which === "x" ? "column" : "row"} called "${value}"` : problem === "unknown" ? `no "${value}" on the scale ${which === "x" ? "across" : "up"}` : `${value} is off the scale ${which === "x" ? "across" : "up"}, ${scaleOf(axis).min} to ${scaleOf(axis).max}`;
          return [{ message: `"${n.label}": ${where}`, nodeIds: [n.id] }];
        });
      });
    },
  },

  "no-cycles": {
    label: "Synchronous cycle",
    description:
      "A cycle through solid (synchronous) edges is a latency and availability hazard — each hop waits on the next, back to itself.",
    severity: "warning",
    check(t) {
      const byId = new Map(t.nodes.map((n) => [n.id, n]));
      const adjacency = new Map<string, string[]>();
      for (const e of t.edges) {
        if ((e.style ?? "solid") !== "solid") continue;
        // A self-loop is a retry, not a distributed cycle — the schema prompt
        // asks for exactly this shape on a flow chart, so reporting it would
        // flag the editor's own advice.
        if (e.source === e.target) continue;
        // Only a one-way call is a hop that waits on the next one. "none" is a
        // plain association (no call at all) and "both" is a mutual link the
        // author drew deliberately as ONE edge, not a cycle we discovered.
        if ((e.direction ?? "forward") !== "forward") continue;
        // A key between two tables is not a call: a loop of foreign keys is an
        // ordinary data model, however the line happens to be drawn (one drawn
        // in the editor is solid until someone says otherwise).
        if (e.relation || edgeFieldIds(e).start !== undefined) continue;
        // A line between tasks is "finish this first", not a call — a loop of
        // them is a deadlocked plan, which the cards already show as Blocked.
        if (byId.get(e.source)?.kind === TASK_KIND || byId.get(e.target)?.kind === TASK_KIND) continue;
        // A person, or a thing that is not software, calls nothing: a customer
        // who uses a system that e-mails them back is a context diagram, not a
        // dependency loop.
        if ([e.source, e.target].some((id) => NOT_SOFTWARE.has(byId.get(id)?.kind as string))) continue;
        // Nor is a loop a fault in a method that is drawn with loops: data
        // that comes back, a cause that feeds itself, an agent that tries again.
        if ([e.source, e.target].some((id) => methodOfKind(byId.get(id)?.kind as string))) continue;
        // Or in a process: a way back to an earlier step, a state returned to.
        if ([e.source, e.target].some((id) => FLOWCHART_KINDS.has(byId.get(id)?.kind as string))) continue;
        // Numbered lines tell a story in order (C4's dynamic diagram): the reply comes after the request it answers.
        if (e.seq !== undefined) continue;
        if (byId.get(e.source) && lintIgnored(byId.get(e.source)!, "no-cycles")) continue;
        if (!adjacency.has(e.source)) adjacency.set(e.source, []);
        adjacency.get(e.source)!.push(e.target);
      }
      const seenCycles = new Set<string>();
      const issues: LintIssue[] = [];
      const state = new Map<string, "visiting" | "done">();
      const stack: string[] = [];

      const visit = (id: string) => {
        state.set(id, "visiting");
        stack.push(id);
        for (const next of adjacency.get(id) ?? []) {
          if (state.get(next) === "visiting") {
            const cycle = stack.slice(stack.indexOf(next));
            const key = [...cycle].sort().join("|");
            if (!seenCycles.has(key)) {
              seenCycles.add(key);
              const names = [...cycle, next].map((cid) => byId.get(cid)?.label ?? cid);
              issues.push({ message: `Cycle: ${names.join(" → ")}`, nodeIds: cycle });
            }
          } else if (!state.has(next)) {
            visit(next);
          }
        }
        stack.pop();
        state.set(id, "done");
      };
      for (const n of t.nodes) if (!state.has(n.id)) visit(n.id);
      return issues;
    },
  },

  "external-data-access": {
    label: "External system reaches a datastore",
    description:
      "Third parties should go through your services, never straight to a database or queue.",
    severity: "error",
    check(t) {
      const byId = nodeMap(t);
      const issues: LintIssue[] = [];
      for (const e of t.edges) {
        const s = byId.get(e.source);
        const target = byId.get(e.target);
        if (!s || !target) continue;
        const pair =
          s.kind === "external" && (target.kind === "database" || target.kind === "queue")
            ? [s, target]
            : target.kind === "external" && (s.kind === "database" || s.kind === "queue")
              ? [target, s]
              : null;
        if (pair && !pair.some((n) => lintIgnored(n, "external-data-access"))) {
          issues.push({
            message: `External "${pair[0].label}" reaches "${pair[1].label}" directly`,
            nodeIds: [pair[0].id, pair[1].id],
            edgeIds: [e.id],
          });
        }
      }
      return issues;
    },
  },

  "missing-owner": {
    label: "Unowned components",
    description:
      "Fires only once ownership is in use: if some nodes carry a team, the rest should too.",
    severity: "warning",
    check(t) {
      if (!t.nodes.some((n) => n.team)) return [];
      const unowned = t.nodes.filter(
        // An actor uses the system, and a truck or a building is not software:
        // no team owns or operates either. Nor does a team here own a system
        // that is somebody else's.
        (n) => isComponent(n) && !NOT_SOFTWARE.has(n.kind as string) && n.kind !== "external" && !n.team && !lintIgnored(n, "missing-owner"),
      );
      if (!unowned.length) return [];
      const names = unowned.map((n) => `"${n.label}"`).join(", ");
      return [
        {
          message: `${unowned.length} component${unowned.length === 1 ? " has" : "s have"} no owning team: ${names}`,
          nodeIds: unowned.map((n) => n.id),
        },
      ];
    },
  },

  "unlabeled-cross-team": {
    label: "Unlabeled cross-team dependency",
    description: "An edge between teams is a contract — say what it carries.",
    severity: "info",
    check(t) {
      const byId = nodeMap(t);
      const issues: LintIssue[] = [];
      for (const e of t.edges) {
        if (e.label) continue;
        const s = byId.get(e.source);
        const target = byId.get(e.target);
        if (
          s?.team &&
          target?.team &&
          s.team !== target.team &&
          // Who somebody reports to is all that line says.
          !(isTopicKind(s.kind) && isTopicKind(target.kind)) &&
          !lintIgnored(s, "unlabeled-cross-team") &&
          !lintIgnored(target, "unlabeled-cross-team")
        ) {
          issues.push({
            message: `Unlabeled edge between ${s.team}'s "${s.label}" and ${target.team}'s "${target.label}"`,
            nodeIds: [s.id, target.id],
            edgeIds: [e.id],
          });
        }
      }
      return issues;
    },
  },

  "deprecated-dependency": {
    label: "Dependency on a sunset component",
    description: "Active components should not build on what is being switched off.",
    severity: "warning",
    check(t) {
      const byId = nodeMap(t);
      const issues: LintIssue[] = [];
      for (const e of t.edges) {
        const s = byId.get(e.source);
        const target = byId.get(e.target);
        if (
          s &&
          target &&
          !isSunset(s) &&
          isSunset(target) &&
          !lintIgnored(s, "deprecated-dependency")
        ) {
          issues.push({
            message: `"${s.label}" depends on ${target.status} "${target.label}"`,
            nodeIds: [s.id, target.id],
            edgeIds: [e.id],
          });
        }
      }
      return issues;
    },
  },

  "unknown-word": unknownWordRule(),

  "shade-number": {
    label: "Shaded by a number nothing has",
    description: "settings.shade names the number the boxes are shaded by: a number in their data, a metric, or storyPoints. When no box has it, the picture is drawn without shades and without saying why.",
    severity: "warning",
    check(t) {
      const by = t.settings?.shade?.by;
      if (!by) return [];
      const { ids } = documentNumbers(t);
      if (ids.includes(by)) return [];
      const near = ids.length === 1 ? ids[0]! : nearestWord(by, ids);
      return [
        {
          message: `The boxes are to be shaded by "${by.replace(/^data\./, "")}", and none has that number${near ? `. Did you mean "${near.replace(/^data\./, "")}"?` : ""}`,
          fix: near
            ? { kind: "edit", label: `Shade by "${near.replace(/^data\./, "")}"`, settings: { shade: { ...t.settings!.shade, by: near } } }
            : { kind: "edit", label: "Turn the shading off", settings: { shade: null } },
        },
      ];
    },
  },

  "c4-level": c4LevelRule(),

  "crowded-level": crowdedLevelRule(),
};

/** What the `unknown-word` check takes for known, beyond the built-in vocabulary: a registry's own. */
export type KnownWords = Pick<ValidateOptions, "knownKinds" | "knownIcons">;

/**
 * The `unknown-word` check: a kind or an icon nobody registered, once a word.
 * The document keeps it, since it may be another editor's; one a letter away
 * from a known word is more likely a slip, and has a fix.
 */
export function unknownWordRule(known: KnownWords = {}): LintRuleDef {
  return {
    label: "Kind or icon this editor doesn't have",
    description:
      "The word stays in the document as it is written, and the box is drawn as a plain card, or without its icon. Pick another for it, or register it if it is your own.",
    severity: "warning",
    check(t) {
      // Only what they are, not what they'd be read as: the document has been validated already.
      const { kinds, icons, options } = ownVocabulary(t, { knownKinds: known.knownKinds, knownIcons: known.knownIcons });
      const words = [...kinds.map((word) => ({ key: "kind" as const, word })), ...icons.map((word) => ({ key: "icon" as const, word }))];
      if (!words.length) return [];
      const vocabulary = { kind: [...builtInKinds(), ...(known.knownKinds ?? [])], icon: [...ICON_NAMES, ...(known.knownIcons ?? [])] };
      return words.flatMap(({ key, word }): LintIssue[] => {
        const nodes = t.nodes.filter((n) => n[key] === word && !lintIgnored(n, "unknown-word"));
        if (!nodes.length) return [];
        const near = nearestWord(word, vocabulary[key]);
        const drawnAs = key === "icon" ? "not drawn" : `drawn as a plain ${options.containerKinds?.includes(word) ? "frame" : options.annotationKinds?.includes(word) ? "note" : "card"}`;
        return [
          {
            message: `"${word}" isn't ${key === "kind" ? "a kind" : "an icon"} this editor has${near ? `. Did you mean "${near}"?` : `: ${drawnAs}`}`,
            nodeIds: nodes.map((n) => n.id),
            ...(near ? { fix: { kind: "respell" as const, label: `Change "${word}" to "${near}"${nodes.length > 1 ? ` on ${nodes.length} boxes` : ""}`, key, from: word, to: near } } : { severity: "info" as const }),
          },
        ];
      });
    },
  };
}

/**
 * The `c4-level` check, with a registry's own kinds: its frames (a box in
 * one is on the same canvas, and still checked), notes and record kinds —
 * what the level pill counts with, so the two never disagree.
 */
export function c4LevelRule(opts: C4Options = {}): LintRuleDef {
  return {
    label: "Element on the wrong C4 level",
    description:
      "A document that states its top level (meta.level) as the system context keeps that canvas to people and whole systems: an application or a data store there belongs a level down, inside its system. Container and component canvases show the people and systems they talk to, so they aren't checked.",
    severity: "info",
    check(t) {
      const byId = nodeMap(t);
      return c4LevelMismatches(t, opts)
        .filter((m) => {
          const node = byId.get(m.nodeId);
          return node && !lintIgnored(node, "c4-level");
        })
        .map((m) => ({ message: m.message, nodeIds: [m.nodeId] }));
    },
  };
}

/**
 * The `crowded-level` check, with a registry's own frames: a level with more
 * on it than can be read at once, and its busiest group to fold.
 */
export function crowdedLevelRule(opts: Pick<CrowdedOptions, "containerKinds"> = {}): LintRuleDef {
  return {
    label: "Too much for one view",
    description:
      "Seen whole, the names on this level are too small to read, and its lines go round too many ways to follow in pieces. Folding a group leaves one box where its contents were, with its outside lines merged; opening it brings them back.",
    severity: "info",
    check(t) {
      const byId = nodeMap(t);
      const named = (id: string) => `"${byId.get(id)?.label.trim() || id}"`;
      return crowdedLevels(t, { ...opts, settled: (n) => lintIgnored(n, "crowded-level") }).map(({ level, boxes, lines, fold, hub }): LintIssue => ({
        message: `${boxes} boxes and ${lines} lines ${level === null ? "on the top level" : `inside ${named(level)}`}: more than can be read at once${fold ? "" : ". Put what belongs together in a group, or on a level inside a box"}`,
        nodeIds: [fold?.id ?? hub],
        ...(fold ? { fix: { kind: "edit" as const, label: `Fold ${named(fold.id)}, leaving ${fold.boxes} boxes and ${fold.lines} lines`, nodes: { [fold.id]: { collapsed: true } }, choice: true as const } } : {}),
      }));
    },
  };
}

export const BUILTIN_LINT_RULES: Record<string, LintRuleDef> = { ...ARCHITECTURE_RULES, ...dataModelLintRules(), ...taskLintRules(), ...methodLintRules() };

/** Run a rule table over a document. Findings come back most-severe first. */
export function lintTemplate(
  template: DiagramTemplate,
  rules: Record<string, LintRuleDef> = BUILTIN_LINT_RULES,
): LintFinding[] {
  const out: LintFinding[] = [];
  for (const [id, rule] of Object.entries(rules)) {
    for (const issue of rule.check(template)) {
      out.push({ ...issue, rule: id, severity: issue.severity ?? rule.severity });
    }
  }
  return out.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}
