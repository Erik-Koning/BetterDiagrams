/**
 * build.ts — a diagram built up by an agent the way a person builds one in
 * the hierarchy view: by box id, a box beside another, a box below one, a
 * box hung under another, siblings put in order, a line, a group, an
 * indented outline, a box drawn open or closed, a box put inside another, a chart and what stands on it,
 * a mind map, a fishbone or an organisation chart, a plan's later work moved along and its dates kept as the baseline, what the checks
 * have one right answer for put right. Each
 * is the library's own edit (addSibling, addConnected, moveUnder,
 * reorderSiblings, connectBoxes, groupBoxes, addOutline, openInPlace,
 * closeToCard, putInside, putOnChart, changeBands, newTree, balanceTree, restyleTree, moveLaterWork, setBaseline), so what is added or moved gets a place on the canvas beside what it hangs from, and
 * nothing else moves but to make room.
 *
 * The operations go in all together or not at all: one that can't be done
 * leaves the file as it was, and the answer says which and why, so an agent
 * fixes it and sends the list again rather than finding half of it done.
 *
 * Pure: a host's build tool wraps it.
 */
import { addConnected } from "../contract/add-connected";
import { addSibling } from "../contract/add-sibling";
import { connectBoxes, groupBoxes, moveUnder, reorderSiblings } from "../contract/hierarchy-edit";
import { insertOnLine } from "../contract/insert-on-line";
import { LAYOUT_RULES } from "../contract/layout-lint";
import { lintTemplate } from "../contract/lint";
import { applyLintFixes } from "../contract/lint-fix";
import { SEQUENCE_LINT_RULES, applySequenceFixes, lintSequence } from "../contract/sequence-lint";
import type { SequenceTemplate } from "../contract/sequence";
import { closeToCard, openInPlace, putInside } from "../contract/nesting";
import { CHART_USES, bandNamed, isBanded, isChartKind, scaleOf, validateAt, validateAxes, valueProblem, type ChartAt, type ChartAxes } from "../contract/charts";
import { CHART_STARTERS, changeBands, putOnChart, roomForCharts, type BandChange } from "../contract/chart-edit";
import { isTopicKind, topicsOf, treesOf, type Tree, type TreeStyle } from "../contract/trees";
import { TREE_STARTERS, TREE_STYLE_NAMES, balanceTree, foldToLevel, foldTopics, newTree, restyleTree, treeHolding, treeStyleNamed } from "../contract/tree-edit";
import { roomForTrees } from "../contract/tree-room";
import { placeAdded } from "../contract/place-added";
import { cardKindOf } from "../contract/open-frames";
import { addOutline, parseOutline } from "../contract/outline";
import type { DiagramTemplate } from "../contract/schema";
import { dependencySidesPatch, isRoadmap, settleRoadmap } from "../contract/roadmap";
import { clearBaseline, hasBaseline, moveLaterWork, setBaseline } from "../contract/schedule";
import { MAX_TASK_LAG, TASK_DEPENDENCIES, dependencyOf, dependencyText, isTaskLink, isWorkItem, type TaskDependency } from "../contract/tasks";
import { isGlyphShape } from "../contract/shapes";
import { ownVocabulary, validateTemplate, type OwnVocabulary } from "../contract/schema";
import { plainJson } from "../disk/format";
import { isDiagram } from "../disk/store";
import { resolveRegistry } from "../react/registry";
import { iconArt, kindDef, relationDef } from "../react/registry-types";
import { modeLayoutOptions, type StudioMode } from "../react/theme";
import { checkDiagram, planWords, unplacedIds } from "./check";
import { count, errorsIn, listed, measure, type AgentHost } from "./host";

/** What the build tool can do, each by box id. */
export const BUILD_OPS = ["add_beside", "add_below", "move_under", "reorder", "connect", "insert_on_line", "group", "add_outline", "open", "close", "put_inside", "add_chart", "put_on_chart", "change_bands", "add_map", "change_map", "move_along", "set_baseline", "fix_checks"] as const;
export type BuildOpName = (typeof BUILD_OPS)[number];

export interface BuildRequest {
  /** The operations, in order: an array of them, or its JSON text. */
  ops: unknown;
  /** The editor's presentation, whose gaps new boxes keep, as its own adds do. */
  presentation?: StudioMode;
}

export interface BuildRefusal {
  /** Where it was in the list, from 1. */
  index: number;
  /** The operation, in a few words. */
  op: string;
  reason: string;
}

export interface BuildResult {
  /** Whether the operations went in: false when nothing was written because something was refused. */
  done: boolean;
  /** The new text, when everything applied and something changed. */
  text?: string;
  report: string;
  /** The boxes made, in the order they were. Empty when nothing was written. */
  created: string[];
  /** The boxes that were there and moved: placed beside what they now hang from, or moved along to make room. */
  moved: string[];
  refused: BuildRefusal[];
}

/** One operation's outcome: the document after it, what it did in words, and what it made and moved. */
interface Step {
  doc: DiagramTemplate;
  said: string;
  created: string[];
  moved: string[];
}

/** An operation the agent can fix: why it can't be done. */
class Refused extends Error {}

/** The registry's reading of kinds: what is a frame, a note, a point, a person, a glyph. */
function kindsOf(host: AgentHost) {
  const resolved = resolveRegistry(host.registry);
  const people = new Set(["actor", ...Object.entries(resolved.nodeKinds).filter(([, def]) => def.shape === "person").map(([kind]) => kind)]);
  /** A box a person adds as a step of the hierarchy: not a frame, a note, a point, a person or a glyph. */
  const plain = (kind: string) => {
    const def = kindDef(resolved, kind);
    return !def.container && !def.annotation && !isGlyphShape(def.shape) && !resolved.pointKinds.includes(kind) && !people.has(kind);
  };
  return { resolved, people: [...people], plain, known: new Set(Object.keys(resolved.nodeKinds)) };
}

/** A diagram read to be changed and written back. */
interface BuildingRead {
  doc: DiagramTemplate;
  own: OwnVocabulary;
  /** The boxes its file gives no position. */
  unplaced: ReadonlySet<string>;
}

/**
 * `doc` for its file again: a box that had no position there, and that nothing
 * has placed since, has none still. Written out at the 0,0 it is read at, it
 * couldn't be told from one somebody put there (`keepUnplaced`).
 */
export function withUnplaced(doc: DiagramTemplate, { doc: was, unplaced }: BuildingRead): unknown {
  if (!unplaced.size) return doc;
  const before = new Map(was.nodes.map((n) => [n.id, n]));
  return {
    ...doc,
    nodes: doc.nodes.map((node) => {
      const then = unplaced.has(node.id) ? before.get(node.id) : undefined;
      if (!then || then.x !== node.x || then.y !== node.y) return node;
      const { x: _x, y: _y, ...rest } = node;
      return rest;
    }),
  };
}

/** The diagram in `text`, read as the editor reads it; a report instead when it can't be built on. */
export function readForBuilding(host: AgentHost, name: string, text: string): BuildingRead | { report: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return { report: `${name} isn't valid JSON (${(error as Error).message}). Repair it first: validate_better_diagram with fix: true.` };
  }
  if (!isDiagram(raw)) return { report: checkDiagram(host, name, text) };
  const kind = host.kindOf(raw);
  if (kind === "sequence") return { report: `${name} is a sequence diagram: it has no boxes to build a hierarchy of. fix_checks alone works on one.` };
  let doc: DiagramTemplate;
  let own: OwnVocabulary;
  try {
    // Written back afterwards, so a kind of the document's own is kept, as the repair keeps it.
    own = ownVocabulary(raw, host.VALIDATE);
    doc = host.validateDoc("architecture", raw, own.options);
  } catch (error) {
    return { report: `${name} couldn't be read as a diagram: ${(error as Error).message}` };
  }
  const loss = host.lossOf(kind, raw, own.options);
  if (loss.length) {
    // Building writes the document as it was read: what reading dropped would go from the file with it.
    return {
      report: [
        `Nothing was built in ${name}: the editor would repair or drop ${count(loss.length, "thing")} as it reads it, and writing it would make that permanent:`,
        ...loss.slice(0, 12).map((line) => `- ${line}`),
        "Fix them first (validate_better_diagram with fix: true repairs what it can), then build.",
      ].join("\n"),
    };
  }
  return { doc, own, unplaced: new Set(unplacedIds(doc, raw)) };
}

const jsonOf = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** The operations as given: an array, or its JSON text. */
function opsOf(ops: unknown): unknown[] {
  let list = ops;
  if (typeof ops === "string") {
    try {
      list = JSON.parse(ops);
    } catch (error) {
      throw new Refused(`ops isn't valid JSON: ${(error as Error).message}`);
    }
  }
  if (!Array.isArray(list) || !list.length) {
    throw new Refused('Give the operations as ops, a list: [{ "op": "add_below", "id": "<box>", "label": "<name>" }, …].');
  }
  return list;
}

/** What a map is called, to an agent: the ready-made ones, and the two styles they come in. */
const MAP_STYLES = TREE_STARTERS.map((s) => s.id);
const styleWord = (style: TreeStyle) => TREE_STYLE_NAMES[style];
const STYLE_WORDS = Object.values(TREE_STYLE_NAMES);

/** The topics that go where their map goes: all but the middles. */
const branchesIn = (doc: DiagramTemplate) => new Set(treesOf(doc.nodes, doc.edges).flatMap((tree) => [...tree.parent.keys()]));

/** A step, with what a map grew over moved out of its way. */
function applyOp(doc: DiagramTemplate, input: unknown, options: Parameters<typeof applyEdit>[2]): Step {
  const step = applyEdit(doc, input, options);
  const roomy = roomForTrees(doc, step.doc, { containerKinds: options.kinds.resolved.containerKinds });
  return roomy === step.doc ? step : { ...step, doc: roomy };
}

/** What a `fix_checks` puts right: every finding with a fix, or those of its rule, or about its box. */
function asked<D, F extends { rule: string; nodeIds?: string[]; edgeIds?: string[] }>(op: Record<string, unknown>, check: (doc: D) => readonly F[], rules: Readonly<Record<string, unknown>>): (doc: D) => F[] {
  const { rule, id } = op;
  if (rule !== undefined && (typeof rule !== "string" || !Object.hasOwn(rules, rule))) throw new Refused(`no check is called ${JSON.stringify(rule)}: validate_better_diagram names each one it finds`);
  return (doc) => check(doc).filter((f) => (rule === undefined || f.rule === rule) && (id === undefined || !!f.nodeIds?.includes(id as string) || !!f.edgeIds?.includes(id as string)));
}

const fixesSaid = (made: ReadonlyArray<{ rule: string; message: string; fix?: { label: string } }>) =>
  `put right ${count(made.length, "finding")}: ${made.slice(0, 12).map((f) => `${f.rule} (${f.message}): ${f.fix!.label.charAt(0).toLowerCase()}${f.fix!.label.slice(1)}`).join("; ")}${made.length > 12 ? `; and ${made.length - 12} more` : ""}`;

/** A sequence has rows, not boxes to build on: only its checks' fixes are made here. */
async function fixSequence(host: AgentHost, name: string, raw: unknown, ops: unknown[], format: (doc: unknown) => string | Promise<string>): Promise<BuildResult> {
  const none = (report: string): BuildResult => ({ done: false, report, created: [], moved: [], refused: [] });
  const loss = host.lossOf("sequence", raw);
  if (loss.length) return none([`Nothing was changed in ${name}: the editor would repair or drop ${count(loss.length, "thing")} as it reads it. Fix them first:`, ...loss.slice(0, 12).map((line) => `- ${line}`)].join("\n"));
  let doc = host.validateDoc("sequence", raw);
  const said: string[] = [];
  try {
    for (const op of ops) {
      const { doc: next, made } = applySequenceFixes(doc, asked(op as Record<string, unknown>, (t: SequenceTemplate) => lintSequence(t), SEQUENCE_LINT_RULES));
      if (!made.length) throw new Refused("no check here has a fix of its own to make");
      doc = next;
      said.push(fixesSaid(made));
    }
  } catch (error) {
    return none(`Nothing was changed in ${name}: ${(error as Error).message}.`);
  }
  return { done: true, text: await format(doc), report: [`In ${name}:`, ...said.map((line, i) => `${i + 1}. fix_checks: ${line}.`)].join("\n"), created: [], moved: [], refused: [] };
}

/** Each operation, applied to the document as the ones before it left it. */
function applyEdit(doc: DiagramTemplate, input: unknown, options: { kinds: ReturnType<typeof kindsOf>; gaps: { rankGap?: number; nodeGap?: number }; own: OwnVocabulary }): Step {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Refused('each operation is an object with an "op"');
  const op = input as Record<string, unknown>;
  const name = op.op;
  if (typeof name !== "string" || !(BUILD_OPS as readonly string[]).includes(name)) {
    throw new Refused(`op is one of ${BUILD_OPS.join(", ")}, not ${JSON.stringify(name)}`);
  }
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const text = (key: string, required = false): string | undefined => {
    const value = op[key];
    if (value === undefined || value === null || value === "") {
      if (required) throw new Refused(`give ${key}`);
      return undefined;
    }
    if (typeof value !== "string") throw new Refused(`${key} is text, not ${JSON.stringify(value)}`);
    return value;
  };
  const box = (key: string): string => {
    const id = text(key, true)!;
    if (!byId.has(id)) throw new Refused(`no box has the id ${JSON.stringify(id)}`);
    return id;
  };
  const boxes = (key: string, least: number): string[] => {
    const value = op[key];
    const ids = Array.isArray(value)
      ? value
      : typeof value === "string"
        ? value.split(",").map((id) => id.trim()).filter(Boolean)
        : undefined;
    if (!ids || ids.some((id) => typeof id !== "string")) throw new Refused(`give ${key}, a list of box ids`);
    if (ids.length < least) throw new Refused(`give at least ${least} box ids as ${key}`);
    const missing = (ids as string[]).filter((id) => !byId.has(id));
    if (missing.length) throw new Refused(`no box has the id ${missing.map((id) => JSON.stringify(id)).join(", ")}`);
    if (new Set(ids).size !== ids.length) throw new Refused(`${key} names a box twice`);
    return ids as string[];
  };
  const freshId = (): string | undefined => {
    const id = text("newId");
    if (id !== undefined && byId.has(id)) throw new Refused(`the id ${JSON.stringify(id)} is taken`);
    if (id !== undefined && doc.edges.some((e) => e.id === id)) throw new Refused(`the id ${JSON.stringify(id)} is a line's`);
    return id;
  };
  const kindFor = (beside?: string): string => {
    const asked = text("kind");
    if (asked !== undefined) {
      if (!options.kinds.known.has(asked)) throw new Refused(`kind ${JSON.stringify(asked)} isn't one of the diagram's kinds (get_better_diagrams_schema lists them)`);
      return asked;
    }
    return usualKind(doc, options.kinds.plain, beside);
  };
  const { containerKinds } = options.kinds.resolved;
  const actorKinds = options.kinds.people;
  const gaps = options.gaps;
  const placedOf = (before: DiagramTemplate, after: DiagramTemplate) => {
    const was = new Map(before.nodes.map((n) => [n.id, n]));
    return after.nodes.filter((n) => {
      const b = was.get(n.id);
      return b && (b.x !== n.x || b.y !== n.y || b.w !== n.w || b.h !== n.h);
    }).map((n) => n.id);
  };
  // A map places its own topics: that they shifted as it grew is no news, and only a whole map moving is.
  const branches = branchesIn(doc);
  const along = (all: readonly string[]) => {
    const moved = all.filter((id) => !branches.has(id));
    return moved.length ? `; ${listed(moved)} moved along to make room` : "";
  };
  const topic = (id: string): Tree => {
    const tree = treeHolding(doc, id);
    if (!tree) throw new Refused(`${id} is a ${JSON.stringify(byId.get(id)!.kind)}, not a topic of a mind map, a fishbone or an organisation chart`);
    return tree;
  };
  const foldStep = (id: string, folded: boolean): Step => {
    const under = topicsOf(topic(id), id).length - 1;
    if (!under) throw new Refused(`${id} has nothing under it to ${folded ? "fold away" : "show"}`);
    if (!!byId.get(id)!.collapsed === folded) throw new Refused(`${id} is ${folded ? "folded" : "unfolded"} already`);
    return { doc: foldTopics(doc, [id], folded, { containerKinds }), said: folded ? `folded away the ${under} under ${id}` : `showed the ${under} under ${id}`, created: [], moved: [] };
  };

  switch (name as BuildOpName) {
    case "fix_checks": {
      const { resolved: registry } = options.kinds;
      const found = asked(op, (d: DiagramTemplate) => lintTemplate(d, registry.lintRules), registry.lintRules);
      const { doc: next, made } = applyLintFixes(doc, found, {
        iconOf: (kind) => kindDef(registry, kind).icon,
        hasIcon: (icon) => !!iconArt(registry, icon),
        reference: relationDef(registry, "reference"),
        // Asked for by name, what only changes the view is made too.
        choices: op.rule !== undefined || op.id !== undefined,
      });
      const offered = made.length ? undefined : found(doc).find((f) => f.fix);
      if (offered) throw new Refused(`nothing here needs putting right. ${offered.rule} only offers a change of what is seen: with the person's yes, give fix_checks that rule`);
      if (!made.length) throw new Refused("no check here has a fix of its own to make");
      const placed = settleRoadmap(next, { containerKinds });
      return { doc: placed, said: fixesSaid(made), created: [], moved: placedOf(doc, placed) };
    }
    case "move_along": {
      const { doc: next, moved } = moveLaterWork(doc);
      if (!moved.length) throw new Refused("nothing starts before what it waits on is done");
      const at = new Map(next.nodes.map((n) => [n.id, n]));
      const when = moved.map((id) => {
        const n = at.get(id)!;
        return `${id} ${n.startDate && n.startDate !== n.date ? `${n.startDate} to ${n.date}` : n.date ?? n.startDate}`;
      });
      const placed = settleRoadmap(next, { containerKinds });
      return { doc: placed, said: `gave ${count(moved.length, "piece")} of later work the first dates that work: ${when.join("; ")}`, created: [], moved: placedOf(doc, placed) };
    }
    case "set_baseline": {
      if (op.clear === true) {
        if (!hasBaseline(doc)) throw new Refused("there is no baseline to clear");
        return { doc: clearBaseline(doc), said: "cleared the baseline", created: [], moved: [] };
      }
      const next = setBaseline(doc);
      if (next === doc) throw new Refused("no task or milestone has a date to keep");
      return { doc: next, said: `kept the dates as they are as the baseline, which ends ${next.settings!.baseline!.finish}`, created: [], moved: [] };
    }
    case "add_beside":
    case "add_below": {
      const at = box("id");
      const label = text("label", true)!;
      const side = text("side");
      if (name === "add_beside" && side !== undefined && side !== "before" && side !== "after") throw new Refused(`side is before or after, not ${JSON.stringify(side)}`);
      const id = freshId();
      const node = { label, kind: kindFor(byId.get(at)!.kind as string), ...(id ? { id } : {}) };
      if (name === "add_beside") {
        const result = addSibling(doc, at, { side: (side as "before" | "after" | undefined) ?? "after", node, containerKinds, ...(gaps.nodeGap ? { nodeGap: gaps.nodeGap } : {}) });
        if (!result) throw new Refused(`no box has the id ${JSON.stringify(at)}`);
        const fed = result.edgeIds.map((id) => result.template.edges.find((e) => e.id === id)!.source);
        const how = fed.length ? `, fed by ${listed(fed)}` : ", another top box";
        return { doc: result.template, said: `added ${result.nodeId} ${result.side} ${at}${how}${along(result.moved)}`, created: [result.nodeId], moved: result.moved };
      }
      const result = addConnected(doc, at, { direction: "after", node, containerKinds, ...gaps });
      if (!result) throw new Refused(`no box has the id ${JSON.stringify(at)}`);
      return { doc: result.template, said: `added ${result.nodeId} under ${at}${along(result.moved)}`, created: [result.nodeId], moved: result.moved };
    }
    case "move_under": {
      const id = box("id");
      const parent = box("parent");
      if (id !== parent && isTopicKind(byId.get(id)!.kind) !== isTopicKind(byId.get(parent)!.kind)) {
        const [other, map] = isTopicKind(byId.get(id)!.kind) ? [parent, id] : [id, parent];
        throw new Refused(`${other} is a ${JSON.stringify(byId.get(other)!.kind)} and ${map} a topic of a map: only topics hang under topics. connect joins the two by a line`);
      }
      const result = moveUnder(doc, id, parent, { containerKinds, actorKinds, ...gaps });
      if (!result) {
        if (id === parent) throw new Refused("a box can't hang under itself");
        const branch = new Set<string>([id]);
        for (let grew = true; grew; ) {
          grew = false;
          for (const e of doc.edges) {
            if (e.secondary !== true && branch.has(e.source) && !branch.has(e.target)) {
              branch.add(e.target);
              grew = true;
            }
          }
        }
        if (branch.has(parent)) throw new Refused(`${parent} is under ${id} already, so ${id} can't hang under it: that would hang it under its own branch`);
        throw new Refused(`${id} hangs under ${parent} already, and under nothing else`);
      }
      const replaced = result.removed.length ? `, in place of ${listed(result.removed)}` : "";
      const placed = result.placed.length ? `; placed ${listed(result.placed)} with what else hangs under ${parent} on the canvas` : "; left where it is on the canvas";
      return { doc: result.template, said: `hung ${id} under ${parent} (line ${result.edgeId}${replaced})${placed}${along(result.moved)}`, created: [], moved: [...result.placed, ...result.moved] };
    }
    case "reorder": {
      const ids = boxes("ids", 2);
      const result = reorderSiblings(doc, ids, { containerKinds });
      if (!result) throw new Refused("they aren't all in the same frame: only boxes side by side in one frame can be put in order");
      return { doc: result.template, said: result.moved.length ? `put ${listed(ids)} in that order` : `${listed(ids)} stood in that order already`, created: [], moved: result.moved };
    }
    case "connect": {
      const from = box("from");
      const to = box("to");
      const label = text("label");
      const waits = waitOf(op, byId.get(from)!, byId.get(to)!);
      const result = connectBoxes(doc, from, to);
      // How one task waits on another can be said of a line that is there.
      const there = result || !waits ? undefined : doc.edges.find((e) => e.source === from && e.target === to && isTaskLink(e));
      if (!result && !there) throw new Refused(from === to ? "a box can't be connected to itself" : `a line runs from ${from} to ${to} already`);
      const id = result?.edgeId ?? there!.id;
      const next = result?.template ?? doc;
      const edges = next.edges.map((e) => {
        if (e.id !== id) return e;
        const { dependency: _kind, lag: _lag, ...rest } = e;
        return { ...(waits ? { ...rest, ...(isRoadmap(doc) ? dependencySidesPatch(e, dependencyOf(e), waits.dependency ?? "finish-start") : {}), ...waits } : e), ...(label ? { label } : {}) };
      });
      const how = waits ? `, ${dependencyText({ ...waits }) ?? "finish to start"}` : "";
      return { doc: { ...next, edges }, said: result ? `connected ${from} → ${to} (line ${id})${how}` : `line ${id} from ${from} to ${to} now waits${how.replace(",", "")}`, created: [], moved: [] };
    }
    case "insert_on_line": {
      const lineId = text("id");
      const [from, to] = lineId === undefined ? [box("from"), box("to")] : [];
      const lines = doc.edges.filter((e) => (lineId === undefined ? e.source === from && e.target === to : e.id === lineId));
      if (!lines.length) throw new Refused(lineId === undefined ? `no line runs from ${from} to ${to}` : `no line has the id ${JSON.stringify(lineId)}`);
      if (lines.length > 1) throw new Refused(`${count(lines.length, "line")} run from ${from} to ${to}: give one's id, ${listed(lines.map((e) => e.id))}`);
      const line = lines[0]!;
      const kind = kindFor(byId.get(line.target)?.kind as string | undefined);
      // A junction is a dot, with no name.
      const dot = options.kinds.resolved.pointKinds.includes(kind);
      const label = text("label", !dot) ?? "";
      const id = freshId();
      const result = insertOnLine(doc, line.id, { node: { label, kind, ...(dot ? { icon: "none" } : {}), ...(id ? { id } : {}) }, containerKinds, pointKinds: options.kinds.resolved.pointKinds, ...gaps });
      if (!result) throw new Refused(line.source === line.target ? `line ${line.id} runs from a box to itself` : `the ends of line ${line.id} are drawn on different levels, with no place between them`);
      return { doc: result.template, said: `set ${result.nodeId} between ${line.source} and ${line.target}${along(result.moved)}`, created: [result.nodeId], moved: result.moved };
    }
    case "group": {
      const ids = boxes("ids", 1);
      const label = text("label");
      const id = freshId();
      const result = groupBoxes(doc, ids, { containerKinds, ...(id ? { id } : {}), ...(label ? { label } : {}) });
      if (!result) {
        const branch = ids.find((id) => treeHolding(doc, id)?.parent.has(id));
        throw new Refused(branch ? `${branch} is a branch of a map, which goes where its map goes: group ${treeHolding(doc, branch)!.root}, the middle, to frame the whole map` : "they aren't all in the same frame: only boxes in one frame can be grouped");
      }
      const moved = placedOf(doc, result.template).filter((m) => !ids.includes(m));
      return { doc: result.template, said: `grouped ${listed(ids)} in ${result.groupId}${along(moved)}`, created: [result.groupId], moved };
    }
    case "open": {
      const id = box("id");
      const node = byId.get(id)!;
      if (isTopicKind(node.kind)) return foldStep(id, false);
      if (containerKinds.includes(node.kind as string)) throw new Refused(`${id} is drawn open already`);
      const result = openInPlace(doc, id, { containerKinds });
      if (!result) throw new Refused(`${id} has nothing in it, and a ${JSON.stringify(node.kind)} has no frame of its own to open empty`);
      const held = doc.nodes.filter((n) => n.parentId === id && !n.outside).length;
      return { doc: result.template, said: `drew ${id} open, with ${held ? `the ${count(held, "box", "boxes")} inside it` : "nothing in it yet"}${along(result.moved)}`, created: [], moved: result.moved };
    }
    case "close": {
      const id = box("id");
      const node = byId.get(id)!;
      if (isTopicKind(node.kind)) return foldStep(id, true);
      if (!containerKinds.includes(node.kind as string)) throw new Refused(`${id} is drawn closed already`);
      const kind = text("kind") !== undefined ? kindFor() : undefined;
      if (kind !== undefined && containerKinds.includes(kind)) throw new Refused(`kind ${JSON.stringify(kind)} is a frame: give the kind of box it becomes`);
      const result = closeToCard(doc, id, { containerKinds, ...(kind ? { kind, icon: kindDef(options.kinds.resolved, kind).icon } : {}) });
      if (!result) {
        throw new Refused(
          cardKindOf(node.kind as string) || kind ? `${id} can't be closed: there is nothing in it` : `${id} is a ${JSON.stringify(node.kind)}, which isn't one box: give the kind of box it becomes as kind`,
        );
      }
      const held = doc.nodes.filter((n) => n.parentId === id && !n.outside).length;
      return { doc: result.template, said: `drew ${id} as one box${held ? `, with the ${count(held, "box", "boxes")} in it one level down` : ""}${along(result.moved)}`, created: [], moved: result.moved };
    }
    case "put_inside": {
      const ids = boxes("ids", 1);
      const into = op.frame === undefined || op.frame === null || op.frame === "" ? null : box("frame");
      const result = putInside(doc, ids, into, { containerKinds });
      const left = ids.filter((id) => !result?.put.includes(id));
      if (!result || left.length) {
        const why = left.map((id) => {
          const n = byId.get(id)!;
          if ((n.parentId ?? null) === into) return `${id} is there already`;
          if (n.locked) return `${id} is locked`;
          const map = treeHolding(doc, id);
          if (map?.parent.has(id)) return `${id} is a branch of a map, which goes where its map goes: put ${map.root}, the middle, there`;
          if (n.attached) return `${id} sits on the edge of ${n.attached.to}, and goes where that goes`;
          return into ? `${into} can't hold ${id}` : `${id} can't go there`;
        });
        throw new Refused(why.join("; "));
      }
      const open = into === null || containerKinds.includes(byId.get(into)!.kind as string);
      return {
        doc: result.template,
        said: `put ${listed(ids)} ${into === null ? "on the top canvas" : open ? `in ${into}` : `inside ${into}, one level down`}${along(result.moved)}`,
        created: [],
        moved: [...result.put, ...result.moved],
      };
    }
    case "add_chart": {
      const label = text("label") ?? "";
      const said = op.axes ?? op.use;
      if (said === undefined) throw new Refused(`give axes: a ready-made chart (${CHART_USES.join(", ")}), or {"x":…,"y":…}, each a scale {"label","from","to"} or {"bands":["…","…"]}`);
      if (typeof said === "string" && !(CHART_USES as readonly string[]).includes(said)) throw new Refused(`no ready-made chart is called ${JSON.stringify(said)}: they are ${CHART_USES.join(", ")}`);
      const axes = said === "quadrant" ? CHART_STARTERS[0].axes : validateAxes(said);
      const frame = op.frame === undefined || op.frame === null || op.frame === "" ? null : box("frame");
      const asked = freshId();
      const id = asked ?? freeId(doc, "chart");
      const withIt = validateTemplate({ ...doc, nodes: [...doc.nodes, { id, label, kind: "chart", axes, ...(frame ? { parentId: frame } : {}) }] }, options.own.options);
      const placed = doc.nodes.length ? placeAdded(withIt, [id], { containerKinds }).template : withIt;
      const moved = placedOf(doc, placed);
      return { doc: placed, said: `added the chart ${id}, ${axisWords(axes)}${along(moved)}`, created: [id], moved };
    }
    case "put_on_chart": {
      const chartId = op.chart === undefined || op.chart === null || op.chart === "" ? undefined : box("chart");
      const existing = op.id === undefined || op.id === null || op.id === "" ? undefined : box("id");
      const chart = byId.get(chartId ?? byId.get(existing ?? "")?.parentId ?? "");
      if (!chart || !isChartKind(chart.kind)) throw new Refused(chartId ? `${chartId} is a ${JSON.stringify(byId.get(chartId)!.kind)}, not a chart` : existing ? `${existing} isn't on a chart: give chart, the one to put it on` : "give chart, the chart to put it on");
      const at = validateAt(op.at);
      if (!at) throw new Refused(`give at, what it is worth: ${valueWords(chart.axes!)}`);
      for (const which of ["x", "y"] as const) {
        const axis = chart.axes![which];
        const problem = at[which] === undefined ? null : valueProblem(axis, at[which]);
        if (problem === "unknown") throw new Refused(`${JSON.stringify(at[which])} isn't ${isBanded(axis) ? (which === "x" ? "a column" : "a row") : "a value"} of ${chart.id}: ${valueWords(chart.axes!)}`);
        if (problem === "outside") throw new Refused(`${at[which]} is off the scale of ${chart.id}, which runs from ${scaleOf(axis).min} to ${scaleOf(axis).max}`);
      }
      if (existing) {
        const next = putOnChart(doc, existing, chart.id, at, { containerKinds });
        if (!next) throw new Refused(byId.get(existing)!.locked ? `${existing} is locked` : `${existing} can't go on ${chart.id}`);
        const moved = placedOf(doc, next).filter((id) => id !== existing);
        return { doc: next, said: `put ${existing} on ${chart.id} at ${worthWords(next, existing)}${along(moved)}`, created: [], moved: [existing, ...moved] };
      }
      const label = text("label", true)!;
      const asked = freshId();
      const id = asked ?? freeId(doc, label);
      const banded = isBanded(chart.axes!.y);
      const row = banded ? chart.axes!.y.bands![Math.max(0, bandNamed(chart.axes!.y.bands, at.y))] : undefined;
      const kind = text("kind") !== undefined ? kindFor() : chart.axes!.use === "wardley" ? "wardley-component" : (!banded && !isBanded(chart.axes!.x)) || row?.curve ? "chart-point" : "chart-note";
      const withIt = roomForCharts(doc, validateTemplate({ ...doc, nodes: [...doc.nodes, { id, label, kind, parentId: chart.id, at }] }, options.own.options), { containerKinds });
      const moved = placedOf(doc, withIt).filter((m) => m !== chart.id);
      return { doc: withIt, said: `added ${id} to ${chart.id} at ${worthWords(withIt, id)}${along(moved)}`, created: [id], moved };
    }
    case "change_bands": {
      const chart = byId.get(box("chart"))!;
      if (!isChartKind(chart.kind)) throw new Refused(`${chart.id} is a ${JSON.stringify(chart.kind)}, not a chart`);
      const axis = text("axis", true);
      if (axis !== "x" && axis !== "y") throw new Refused(`axis is x (columns) or y (rows), not ${JSON.stringify(axis)}`);
      const bands = chart.axes![axis].bands ?? [];
      const named = (key: string): number => {
        const name = text(key, true)!;
        const i = bandNamed(bands, name);
        if (i < 0) throw new Refused(`${chart.id} has no ${axis === "x" ? "column" : "row"} called ${JSON.stringify(name)}${bands.length ? `: it has ${bands.map((b) => b.name).join(", ")}` : ""}`);
        return i;
      };
      const what = text("change", true);
      const after = () => (text("after") === undefined ? undefined : named("after"));
      let change: BandChange;
      if (what === "add") change = { type: "add", name: text("name", true)!, ...(after() === undefined ? {} : { after: after()! }) };
      else if (what === "rename") change = { type: "rename", index: named("band"), name: text("name", true)! };
      else if (what === "remove") change = { type: "remove", index: named("band") };
      else if (what === "move") {
        const from = named("band");
        const past = after();
        change = { type: "move", index: from, to: past === undefined ? 0 : past < from ? past + 1 : past };
      } else throw new Refused(`change is add, rename, move or remove, not ${JSON.stringify(what)}`);
      const next = changeBands(doc, chart.id, axis, change);
      if (!next) throw new Refused(what === "remove" ? "a chart keeps at least one" : "that changes nothing");
      const moved = placedOf(doc, next).filter((id) => id !== chart.id);
      return { doc: next, said: `${axis === "x" ? "columns" : "rows"} are now ${next.nodes.find((n) => n.id === chart.id)!.axes![axis].bands!.map((b) => b.name).join(", ")}${along(moved)}`, created: [], moved };
    }
    case "add_map": {
      const style = text("style") ?? "mind-map";
      const starter = TREE_STARTERS.find((s) => s.id === style);
      if (!starter) throw new Refused(`style is ${MAP_STYLES.join(", ")}, not ${JSON.stringify(style)}`);
      const outline = text("text");
      const items = outline === undefined ? [] : parseOutline(outline);
      if (outline !== undefined && !items.length) throw new Refused("the outline has no items: one line per topic, indented under the topic it belongs to");
      const label = text("label");
      if (!items.length && label === undefined) throw new Refused("give label, what is in the middle, or text, the whole map as an indented list");
      const frame = op.frame === undefined || op.frame === null || op.frame === "" ? null : box("frame");
      const id = freshId();
      // The usual categories, when none were given: a fishbone is asked along those.
      const branches = items.length || starter.style !== "fish" ? items : starter.items;
      const made = newTree(doc, starter.style, branches, { containerKinds, parentId: frame, ...(label === undefined ? {} : { label }), ...(id ? { id } : {}) });
      const placed = doc.nodes.length ? placeAdded(made.template, made.nodeIds, { containerKinds }).template : made.template;
      const moved = placedOf(doc, placed);
      const mains = treeHolding(placed, made.rootId)!.children.get(made.rootId)?.length ?? 0;
      return {
        doc: placed,
        said: `added the ${styleWord(starter.style)} ${made.rootId}${mains ? (starter.style === "org" ? `, with ${count(mains, "person", "people")} under the head and ${made.nodeIds.length} in all` : `, with ${count(mains, "main branch", "main branches")} and ${count(made.nodeIds.length, "topic")} in all`) : ""}${along(moved)}`,
        created: made.nodeIds,
        moved,
      };
    }
    case "change_map": {
      const id = box("id");
      const { root } = topic(id);
      const style = text("style");
      const sides = text("sides");
      const levels = op.levels;
      if (style === undefined && sides === undefined && (levels === undefined || levels === null)) throw new Refused("give style (mind-map, fishbone or org-chart), sides (both, left or right) or levels (how many to show, or all)");
      let next = doc;
      const did: string[] = [];
      if (style !== undefined) {
        const to = treeStyleNamed(style);
        if (!to) throw new Refused(`style is ${STYLE_WORDS.join(", ")}, not ${JSON.stringify(style)}`);
        const drawn = restyleTree(next, root, to, { containerKinds });
        if (drawn === next) throw new Refused(`${root} is ${style === "org-chart" ? "an" : "a"} ${style} already`);
        next = drawn;
        did.push(`drew ${root} as ${style === "org-chart" ? "an" : "a"} ${style}`);
      }
      if (sides !== undefined) {
        if (sides !== "both" && sides !== "left" && sides !== "right") throw new Refused(`sides is both, left or right, not ${JSON.stringify(sides)}`);
        if (treeHolding(next, root)!.style === "org") throw new Refused("an organisation chart runs down from its head: sides is for a mind map");
        if (treeHolding(next, root)!.style === "fish" && sides !== "both") throw new Refused("a fishbone has its categories on both sides of its spine: sides can only be both");
        next = balanceTree(next, root, sides, { containerKinds });
        did.push(sides === "both" ? `shared the main branches of ${root} out between both sides` : `put every main branch of ${root} on the ${sides}`);
      }
      if (levels !== undefined && levels !== null) {
        if (levels !== "all" && !(typeof levels === "number" && Number.isInteger(levels) && levels >= 1)) throw new Refused(`levels is a whole number from 1, or "all", not ${JSON.stringify(levels)}`);
        next = foldToLevel(next, root, levels === "all" ? null : (levels as number), { containerKinds });
        did.push(levels === "all" ? `unfolded all of ${root}` : `folded ${root} to ${count(levels as number, "level")}`);
      }
      return { doc: next, said: did.join(", "), created: [], moved: placedOf(doc, next) };
    }
    case "add_outline": {
      const outline = text("text", true)!;
      const items = parseOutline(outline);
      if (!items.length) throw new Refused("the outline has no items: one line per box, indented under the box it hangs from");
      const under = op.under === undefined || op.under === null || op.under === "" ? undefined : box("under");
      const frame = op.frame === undefined || op.frame === null || op.frame === "" ? undefined : box("frame");
      if (under && frame) throw new Refused("give under or frame, not both: the boxes go on the level of the box they hang under");
      const kind = text("kind");
      if (kind !== undefined && !options.kinds.known.has(kind)) throw new Refused(`kind ${JSON.stringify(kind)} isn't one of the diagram's kinds (get_better_diagrams_schema lists them)`);
      const result = addOutline(doc, items, { under, frame, containerKinds, actorKinds, ...(kind ? { kind } : {}), ...gaps });
      if (!result) throw new Refused("no place could be made for it without moving a locked box");
      const where = under ? ` under ${under}` : frame ? ` in ${frame}` : " at the top";
      return {
        doc: result.template,
        said: `added ${count(result.nodeIds.length, "box", "boxes")}${where} (${listed(result.nodeIds)}) and ${count(result.edgeIds.length, "line")}${along(result.moved)}`,
        created: result.nodeIds,
        moved: result.moved,
      };
    }
  }
}

/**
 * The kind a new box takes: the box it is added at's own, when that is a
 * plain box, else the kind the document's boxes mostly are — as the
 * hierarchy view's own adds choose it.
 */
function usualKind(doc: DiagramTemplate, plain: (kind: string) => boolean, beside?: string): string {
  if (beside && plain(beside)) return beside;
  const counts = new Map<string, number>();
  for (const n of doc.nodes) if (plain(n.kind as string)) counts.set(n.kind as string, (counts.get(n.kind as string) ?? 0) + 1);
  let best = "service";
  let most = 0;
  for (const [kind, n] of counts) {
    if (n > most) {
      best = kind;
      most = n;
    }
  }
  return best;
}

/** An id made from a name, that nothing in the document has. */
function freeId(doc: DiagramTemplate, name: string): string {
  const taken = new Set([...doc.nodes.map((n) => n.id), ...doc.edges.map((e) => e.id)]);
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "box";
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
  return id;
}

/** What a chart's values can be, for an agent choosing one. */
function valueWords(axes: ChartAxes): string {
  const one = (which: "x" | "y") => {
    const axis = axes[which];
    const { min, max } = scaleOf(axis);
    return isBanded(axis) ? `${which} is one of ${axis.bands!.map((b) => JSON.stringify(b.name)).join(", ")}` : `${which} is a number from ${min}${axis.from ? ` (${axis.from})` : ""} to ${max}${axis.to ? ` (${axis.to})` : ""}`;
  };
  return `${one("x")}; ${one("y")}`;
}

const axisWords = (axes: ChartAxes): string => valueWords(axes).replace("x is", "whose x is").replace("; y is", " and y is");

/** How a line between two tasks is asked to wait: its kind and its days, checked. Undefined when nothing is said. */
function waitOf(op: Record<string, unknown>, from: { id: string; kind: string }, to: { id: string; kind: string }): { dependency?: TaskDependency; lag?: number } | undefined {
  if (op.dependency === undefined && op.lag === undefined) return undefined;
  const other = [from, to].find((n) => !isWorkItem(n));
  if (other) throw new Refused(`dependency and lag are for lines between tasks and milestones, and ${other.id} is a ${other.kind}`);
  if (op.dependency !== undefined && !(TASK_DEPENDENCIES as readonly unknown[]).includes(op.dependency)) throw new Refused(`dependency is one of ${TASK_DEPENDENCIES.join(", ")}, not ${JSON.stringify(op.dependency)}`);
  if (op.lag !== undefined && (typeof op.lag !== "number" || !Number.isInteger(op.lag) || Math.abs(op.lag) > MAX_TASK_LAG)) throw new Refused(`lag is a whole number of days, not ${JSON.stringify(op.lag)}`);
  return { ...(op.dependency && op.dependency !== "finish-start" ? { dependency: op.dependency as TaskDependency } : {}), ...(op.lag ? { lag: op.lag as number } : {}) };
}

/** What a box on a chart is worth, in words. */
function worthWords(doc: DiagramTemplate, id: string): string {
  const at: ChartAt = doc.nodes.find((n) => n.id === id)?.at ?? {};
  return [at.x, at.y, ...(at.level === undefined ? [] : [`level ${at.level}`])].join(", ");
}

/** An operation in a few words, for the answer. */
function opName(input: unknown): string {
  if (!input || typeof input !== "object") return JSON.stringify(input);
  const op = input as Record<string, unknown>;
  const s = (key: string) => (typeof op[key] === "string" ? (op[key] as string) : "?");
  switch (op.op) {
    case "add_beside":
      return `add_beside ${s("id")}`;
    case "add_below":
      return `add_below ${s("id")}`;
    case "move_under":
      return `move_under ${s("id")} → ${s("parent")}`;
    case "connect":
      return `connect ${s("from")} → ${s("to")}`;
    case "insert_on_line":
      return `insert_on_line ${typeof op.id === "string" && op.id ? op.id : `${s("from")} → ${s("to")}`}`;
    case "open":
    case "close":
      return `${op.op} ${s("id")}`;
    case "put_inside":
      return `put_inside ${Array.isArray(op.ids) ? op.ids.join(", ") : s("ids")}${typeof op.frame === "string" && op.frame ? ` → ${op.frame}` : ""}`;
    case "add_chart":
      return `add_chart ${typeof op.label === "string" ? JSON.stringify(op.label) : "?"}`;
    case "put_on_chart":
      return `put_on_chart ${typeof op.id === "string" ? op.id : typeof op.label === "string" ? JSON.stringify(op.label) : "?"}`;
    case "change_bands":
      return `change_bands ${s("chart")} ${s("change")}`;
    case "add_map":
      return `add_map ${typeof op.label === "string" ? JSON.stringify(op.label) : typeof op.style === "string" ? op.style : "mind-map"}`;
    case "change_map":
      return `change_map ${s("id")}`;
    case "reorder":
    case "group":
      return `${op.op} ${Array.isArray(op.ids) ? op.ids.join(", ") : s("ids")}`;
    case "add_outline":
      return `add_outline${typeof op.under === "string" ? ` under ${op.under}` : typeof op.frame === "string" ? ` in ${op.frame}` : ""}`;
    default:
      return typeof op.op === "string" ? op.op : "an operation with no op";
  }
}

/**
 * Apply `request.ops` to the diagram in `text`, the file `name`, all of them
 * or none, and write it in the repo's formatting (`format`). Answers what
 * each did — or, when any can't be done, which and why, with the file left
 * as it was — and the new text when anything changed.
 */
export async function buildDiagram(
  host: AgentHost,
  name: string,
  text: string,
  request: BuildRequest,
  format: (doc: unknown) => string | Promise<string> = plainJson,
): Promise<BuildResult> {
  const none = (report: string, refused: BuildRefusal[] = []): BuildResult => ({ done: false, report, created: [], moved: [], refused });
  let ops: unknown[];
  try {
    ops = opsOf(request.ops);
  } catch (error) {
    return none(`Nothing was built in ${name}: ${(error as Error).message}`);
  }
  if (ops.every((op) => (op as { op?: unknown } | null)?.op === "fix_checks")) {
    const raw = jsonOf(text);
    if (isDiagram(raw) && host.kindOf(raw) === "sequence") return fixSequence(host, name, raw, ops, format);
  }
  const read = readForBuilding(host, name, text);
  if ("report" in read) return none(read.report);
  const original = read.doc;
  const kinds = kindsOf(host);
  const { rankGap, nodeGap } = modeLayoutOptions(request.presentation);
  const gaps = { ...(rankGap ? { rankGap } : {}), ...(nodeGap ? { nodeGap } : {}) };

  let doc = original;
  const done: string[] = [];
  const refused: BuildRefusal[] = [];
  const created: string[] = [];
  const moved = new Set<string>();
  ops.forEach((input, i) => {
    try {
      const step = applyOp(doc, input, { kinds, gaps, own: read.own });
      doc = step.doc;
      done.push(`${i + 1}. ${opName(input)}: ${step.said}.`);
      created.push(...step.created);
      for (const id of step.moved) moved.add(id);
    } catch (error) {
      // An id taken, or anything else an edit throws on, is the agent's to fix too.
      refused.push({ index: i + 1, op: opName(input), reason: (error as Error).message });
    }
  });

  if (refused.length) {
    const lines = [
      `Nothing was changed in ${name}: the operations go in all together or not at all, and ${refused.length} of ${ops.length} ${refused.length === 1 ? "was" : "were"} refused. ` +
        `Fix ${refused.length === 1 ? "it" : "them"} and send the whole list again:`,
      ...refused.map((r) => `- ${r.index} (${r.op}): ${r.reason}.`),
    ];
    const fine = done.map((line) => line.replace(/:.*$/, ""));
    if (fine.length) lines.push(`The others would have gone in: ${fine.join("; ")}. A refusal can follow from one before it, when a later operation names a box an earlier one would have made.`);
    return none(lines.join("\n"), refused);
  }

  // As the editor reads it: a new box grown to show its whole name, and the room it takes made.
  const result = host.validateDoc("architecture", doc, read.own.options);
  const fresh = new Set(created);
  const was = new Map(original.nodes.map((n) => [n.id, n]));
  for (const n of result.nodes) {
    const before = was.get(n.id);
    if (before && !fresh.has(n.id) && (before.x !== n.x || before.y !== n.y)) moved.add(n.id);
  }
  const branches = branchesIn(result);
  const asked = new Set(ops.flatMap((op) => (op as { id?: unknown }).id ?? []));
  const movedIds = [...moved].filter((id) => !fresh.has(id) && (!branches.has(id) || asked.has(id)) && result.nodes.some((n) => n.id === id));
  const before = measure(host, original, read.own);
  const after = measure(host, result, read.own);
  const lines = [`Built in ${name}:`, ...done];
  const plan = planWords(result);
  if (plan && plan !== planWords(original)) lines.push(plan);
  if (created.length) lines.push(`New boxes: ${listed(created, 24)}.`);
  lines.push(movedIds.length ? `Moved on the canvas: ${listed(movedIds, 24)}.` : "Nothing that was there moved.");
  lines.push(`Layout score ${before.score} → ${after.score}.`);
  const left = errorsIn(after).filter((f) => !errorsIn(before).some((b) => b.message === f.message));
  if (left.length) {
    lines.push("Wrong in the picture since:");
    for (const finding of left.slice(0, 6)) lines.push(`- ${LAYOUT_RULES[finding.rule]?.label ?? finding.rule}: ${finding.message}`);
    if (left.length > 6) lines.push(`- …and ${left.length - 6} more`);
    lines.push('arrange_better_diagram with scope "polish" clears that by the smallest moves, keeping the arrangement.');
  }
  const written = await format(withUnplaced(result, read));
  if (written === text) return { done: true, report: lines.join("\n"), created, moved: movedIds, refused };
  if (host.says.undo) lines.push("The person can take it all back with one Undo.");
  return { done: true, text: written, report: lines.join("\n"), created, moved: movedIds, refused };
}
