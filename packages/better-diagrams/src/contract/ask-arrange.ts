/**
 * ask-arrange.ts — asking a model where everything goes.
 *
 * A layout knows what is joined to what. It doesn't know which box the reader
 * should meet first, or that three of them are the same sort of thing. A model
 * that reads the names does, and is hopeless with coordinates: so it is asked
 * for rows of ids (sketch.ts), and the engine does the rest: a row of six is
 * put in the order that crosses fewest lines (tiers.ts), which is a sum, and
 * one that language models get wrong.
 *
 * The question goes through the host's own `generate`, like every other: what
 * is sent is a list of the boxes, groups and lines on the level on screen, and
 * what comes back is text. An answer that doesn't fit the diagram goes back
 * once, with what is wrong with it.
 */
import { canvasModel, type ArrangeOptions, type Cluster } from "./arrange";
import { cardParentIdsOf } from "./layout-frames";
import type { DiagramGenerator, GenerateTurn } from "./llm";
import { lintLayout } from "./layout-lint";
import { SketchError, parseSketch, sketchLayout, type LayoutSketch } from "./sketch";
import { CONTAINER_KINDS, LANE_KINDS, type DiagramNode, type DiagramTemplate } from "./schema";
import { DEPENDENCY_RELATION } from "./tasks";
import { rowsUntangled, type RowsInOrder } from "./tiers";
import { hasTrees, treesOf } from "./trees";

export const ARRANGE_PROMPT = `You arrange diagrams so that a person can read them. You are given a diagram's boxes, groups and lines. You answer with where everything goes, as rows of ids. The editor works out the sizes, the gaps and the routes of the lines.

THE FORMAT
One line of text is one row. The ids on a line stand side by side in that order, with spaces between them. A dot is an empty cell. An id repeated in neighbouring cells spans them; the cells of one id must make one rectangle.
The first rows are the canvas itself, where a whole group is one id. A line with [groupId] starts the rows inside that group. A zone is a group too, and so is any box that is listed with boxes in it.
Example, of a canvas with a phone app, a group "core" and two outside services:
# The app at the top, what it calls below it, outside services down the right.
app app mail
core core mail
core core bank
[core]
orders billing
. ledger

WHAT READS WELL
- Say what the diagram is about: who or what starts it stands at the top or the left, and what it relies on further down or to the right.
- Put what is joined next to each other. A line between two boxes in one row runs behind any box between them, so join neighbours, or put them in different rows.
- Let lines run straight down or straight across: stand a box under the one it answers to.
- Keep things of one sort together: the databases, the outside services, the clients.
- Make the whole picture about the shape of a screen. Aim for no more than five or six boxes across, counting the ones side by side inside groups, and put a group's boxes in two or three rows rather than one long one.
- Where the boxes of a row stand in no particular order, the editor may change places among them, so that fewer lines cross. Start the row with > where its order, left to right, is to stay as you give it: the person asked for it, or it says something.
- A note goes beside what it is about. A box marked large takes the room of several: give it a row to itself, or repeat its id.

THE RULES
- Use every id exactly once in the rows of the place it is listed under ("On the canvas", or "In [groupId]"), written as it is given, and nowhere else. Repeating it to span cells counts as once.
- Give rows for the canvas and for every group that is listed with its boxes.
- Where lanes are listed, the rows of what holds them say their order, one lane a row, and the lanes themselves take no rows.

YOUR ANSWER
The first line is # and one plain sentence for the person looking at it, saying how it is laid out. Then the rows. Nothing else: no JSON, no code fence, no explanation.`;

export interface ArrangementScope {
  /** The box whose inside is on screen; absent or null is the top level. */
  frame?: string | null;
  containerKinds?: readonly string[];
}

export interface ArrangementBrief {
  /** The level on screen, as a list a model reads. */
  text: string;
  /** How many things there are to place, and how many lines between them. */
  boxes: number;
  lines: number;
  /** What an id that can't stand in a row (it has a space in it, or a bracket) is called instead. */
  names: ReadonlyMap<string, string>;
}

/** An id a row can hold: one word, and not a dot, a [frame], a # comment or a > mark. */
const fits = (id: string) => /^[^\s[\]#>][^\s[\]]*$/.test(id) && !/^\.+$/.test(id);
const oneLine = (text: string, most: number) => {
  const said = text.replace(/\s+/g, " ").trim();
  return said.length > most ? `${said.slice(0, most - 1).trimEnd()}…` : said;
};
/** Past this in either direction a box is said to be large: it takes the room of several. */
const LARGE = 420;

/** What there is to arrange on one level, for a model to read. */
export function arrangementBrief(template: DiagramTemplate, scope: ArrangementScope = {}): ArrangementBrief {
  const { frame = null, containerKinds = CONTAINER_KINDS } = scope;
  const model = canvasModel(template, frame, containerKinds);
  const under = new Set(hasTrees(template.nodes) ? treesOf(template.nodes, template.edges).flatMap((tree) => [...tree.parent.keys()]) : []);
  // An event on a step's edge, a box on a chart and a topic of a tree go where what they belong to goes.
  const own = (n: DiagramNode | undefined) => !n || (!n.attached && !n.at && !under.has(n.id));
  const taken = new Set(template.nodes.map((n) => n.id));
  const names = new Map<string, string>();
  const nameOf = (id: string): string => {
    if (fits(id)) return id;
    let name = names.get(id);
    for (let i = names.size + 1; !name; i += 1) if (!taken.has(`box-${i}`)) name = `box-${i}`;
    taken.add(name);
    names.set(id, name);
    return name;
  };
  const kindOf = (cluster: Cluster | undefined, n: DiagramNode | undefined) => (cluster?.kind === "zone" ? "zone" : ((n?.kind as string | undefined) ?? "box"));
  const isLane = (n: DiagramNode | undefined) => LANE_KINDS.includes(n?.kind as string);

  const parts: string[] = [];
  const homes = new Map<string, string>();
  let boxes = 0;
  const list = (cluster: Cluster, title: string) => {
    const inner: Array<() => void> = [];
    const lines: string[] = [];
    for (const m of cluster.members) {
      if (!own(m.node)) continue;
      const id = m.node?.id ?? m.cluster!.zone!.id;
      const label = oneLine(m.node?.label ?? m.cluster!.zone!.label, 80);
      const folded = !!m.node?.collapsed;
      const held = folded ? 0 : (m.cluster?.members.filter((x) => own(x.node)).length ?? 0);
      const size = m.node && !m.cluster && (m.node.w > LARGE || m.node.h > LARGE) ? `, large: ${Math.round(m.node.w)} by ${Math.round(m.node.h)}` : "";
      const said = m.node?.description ? `: ${oneLine(m.node.description, 100)}` : "";
      boxes += 1;
      homes.set(m.id, nameOf(id));
      lines.push(`- ${nameOf(id)} = ${label || id} (${kindOf(m.cluster, m.node)}${size}${held ? `, holds ${held}` : ""}${m.pinned ? ", locked where it is" : ""})${said}`);
      if (m.cluster && held) inner.push(() => list(m.cluster!, isLane(m.node) ? `In the lane ${nameOf(id)}, which takes no rows:` : `In [${nameOf(id)}]:`));
    }
    parts.push([title, ...lines].join("\n"));
    for (const next of inner) next();
  };
  list(model.root, "On the canvas:");

  const parentOf = new Map(template.nodes.map((n) => [n.id, n.parentId]));
  /** What an end is drawn to here: a box on this level, or the one on it that holds it. */
  const drawnAs = (id: string): string | undefined => {
    const guard = new Set<string>();
    for (let at: string | null | undefined = id; at && !guard.has(at); at = parentOf.get(at)) {
      const home = homes.get(model.leadOf(at));
      if (home) return home;
      guard.add(at);
    }
    return undefined;
  };
  const wires = new Map<string, string>();
  for (const e of template.edges) {
    if (e.relation === DEPENDENCY_RELATION) continue;
    const [a, b] = [drawnAs(e.source), drawnAs(e.target)];
    if (!a || !b || a === b) continue;
    const arrow = `${a} ${e.direction === "both" ? "<->" : e.direction === "none" ? "--" : "->"} ${b}`;
    const label = oneLine(e.label ?? "", 40);
    if (!wires.get(arrow)) wires.set(arrow, label);
  }
  const heading = oneLine(frame ? (template.nodes.find((n) => n.id === frame)?.label ?? frame) : (template.meta?.title ?? ""), 120);
  return {
    text: [
      ...(heading ? [frame ? `The inside of "${heading}".` : `"${heading}".`] : []),
      ...parts,
      wires.size ? ["The lines:", ...[...wires].map(([arrow, label]) => `- ${arrow}${label ? `: ${label}` : ""}`)].join("\n") : "There are no lines.",
    ].join("\n\n"),
    boxes,
    lines: wires.size,
    names,
  };
}

/** An arrangement as it was said, to use on the document as it is by then. */
export interface SaidArrangement {
  sketch: LayoutSketch;
  /** The rows whose order is to stay. */
  ordered: RowsInOrder;
}

export interface ArrangementAnswer extends SaidArrangement {
  /** The document arranged that way. */
  template: DiagramTemplate;
  /** The rows as they were written. */
  rows: string;
  /** What the model says of it, in a sentence. Empty when it said nothing. */
  idea: string;
  /** Boxes the rows leave out, placed beside what they're wired to; and ones that stayed because they are locked. */
  left: string[];
  locked: string[];
}

/** The rows in a reply, whatever they came wrapped in, and the sentence over them. */
export function rowsInReply(reply: string): { rows: string; idea: string } {
  const fenced = [...reply.matchAll(/```[^\n]*\n([\s\S]*?)(?:```|$)/g)].map((m) => m[1]!).sort((a, b) => b.length - a.length)[0];
  const lines = (fenced ?? reply).split(/\r?\n/).map((line) => line.trim());
  const comment = lines.find((line) => line.startsWith("#")) ?? reply.split(/\r?\n/).find((line) => line.trim().startsWith("#")) ?? "";
  return {
    rows: lines.filter((line) => line && !line.startsWith("#")).join("\n"),
    idea: comment.replace(/^[\s#]+/, "").trim(),
  };
}

/** Rows are used as they were written, unless changing places in them is plainly better: by a tenth, and by a crossing. */
const PLAINLY_BETTER = 0.9;
const A_CROSSING = 6;

/** Rows as text, with a `>` before each one whose order is to stay: `parseSketch`, and which those are. */
export function parseArrangement(text: string): SaidArrangement {
  const ordered: Record<string, number[]> = {};
  let frame = "";
  let at = 0;
  const plain = text.split(/\r?\n/).map((line) => {
    const said = line.trim();
    if (!said || said.startsWith("#")) return line;
    const head = /^\[\s*(.*?)\s*\]$/.exec(said);
    if (head) {
      [frame, at] = [head[1]!, 0];
      return line;
    }
    if (said.startsWith(">")) (ordered[frame] ??= []).push(at);
    at += 1;
    return said.replace(/^>\s*/, "");
  });
  return { sketch: parseSketch(plain.join("\n")), ordered };
}

/**
 * The document arranged as was said: what stands over what is kept, and in a
 * row whose order nobody asked for, boxes change places where that keeps lines
 * from crossing. Without `frame`, every canvas the rows draw. Throws a
 * `SketchError` for rows that don't fit the document.
 */
export function arrangeAsSaid(
  template: DiagramTemplate,
  said: SaidArrangement,
  scope: ArrangementScope = {},
  options: ArrangeOptions = {},
): Pick<ArrangementAnswer, "template" | "left" | "locked"> {
  const { sketch, ordered } = said;
  const { frame, containerKinds = CONTAINER_KINDS } = scope;
  const all = { ...options, containerKinds };
  const drawn = sketchLayout(template, sketch, all);
  let doc = drawn.template;
  for (const canvas of frame === undefined ? [null, ...cardParentIdsOf(template, containerKinds)] : [frame]) {
    const untangled = rowsUntangled(doc, sketch, canvas, ordered, all);
    if (!untangled) continue;
    const { cost } = lintLayout(doc, { containerKinds, frames: canvas === null ? "root" : { drill: canvas } });
    if (untangled.cost < Math.min(cost * PLAINLY_BETTER, cost - A_CROSSING)) doc = untangled.template;
  }
  return { ...drawn, template: doc };
}

/**
 * The document arranged as a reply says. Throws a `SketchError`, with
 * everything that is wrong, for one that doesn't fit the level it is of.
 * `keepOrder` is for an answer to somebody who asked for something: every row
 * of the canvas stays in the order it was given, marked or not.
 */
export function readArrangement(
  reply: string,
  template: DiagramTemplate,
  scope: ArrangementScope = {},
  options: ArrangeOptions & { keepOrder?: boolean } = {},
): ArrangementAnswer {
  const { frame = null } = scope;
  const { keepOrder = false, ...how } = options;
  const { rows, idea } = rowsInReply(reply);
  const { names } = arrangementBrief(template, scope);
  const idOf = new Map([...names].map(([id, name]) => [name, id]));
  const own = (name: string) => idOf.get(name) ?? name;
  // The first rows are the level that was asked about, wherever in the document that is.
  const frameOf = (key: string) => (key === "" ? (frame ?? "") : own(key));
  const said = parseArrangement(rows);
  const sketch: Record<string, LayoutSketch[string]> = {};
  const ordered: Record<string, readonly number[]> = {};
  for (const [key, grid] of Object.entries(said.sketch)) {
    const at = frameOf(key);
    if (sketch[at]) throw new SketchError([`[${key}] is there twice: give a frame one grid.`]);
    sketch[at] = grid.map((row) => row.map((id) => (id === null ? null : own(id))));
    ordered[at] = keepOrder && key === "" ? grid.map((_, r) => r) : (said.ordered[key] ?? []);
  }
  return { ...arrangeAsSaid(template, { sketch, ordered }, { ...scope, frame }, how), sketch, ordered, rows, idea };
}

export interface ArrangementRequest extends ArrangementScope {
  /** What the person wants of it, in their words. */
  wish?: string;
  /** What was asked and answered before, oldest first: the wishes and the rows, never the diagram. */
  history?: GenerateTurn[];
  /** The model picked in the panel. */
  model?: string;
  /** Spacing and the like, as the document's own arrangement has it. */
  options?: ArrangeOptions;
}

/** What is said when nobody said anything. */
const PLAIN_WISH = "Arrange it so that it reads well.";
/** How often a model may put right rows that don't fit. */
const CORRECTIONS = 1;

/**
 * Ask the host's model where everything on a level goes, and arrange it so.
 * `history` in the answer is what to send with the next question about it.
 */
export async function askForArrangement(
  generate: DiagramGenerator,
  template: DiagramTemplate,
  request: ArrangementRequest,
  signal: AbortSignal,
): Promise<ArrangementAnswer & { history: GenerateTurn[] }> {
  const { wish, history = [], model, options, ...scope } = request;
  const brief = arrangementBrief(template, scope);
  const asked = wish?.trim() || PLAIN_WISH;
  let turns = [...history];
  let input = `${brief.text}\n\n${asked}`;
  for (let correction = 0; ; correction += 1) {
    const reply = await generate({ mode: "arrange", input, systemPrompt: ARRANGE_PROMPT, ...(turns.length ? { history: turns } : {}), ...(model ? { model } : {}) }, signal);
    signal.throwIfAborted?.();
    // A route that reads every reply as a diagram has nothing here to read.
    if (typeof reply !== "string") throw new Error("The model answered with a diagram instead of an arrangement, so nothing was changed.");
    try {
      const answer = readArrangement(reply, template, scope, { ...options, keepOrder: !!wish?.trim() });
      return { ...answer, history: [...history, { role: "user", content: asked }, { role: "assistant", content: answer.rows }] };
    } catch (error) {
      if (!(error instanceof SketchError)) throw error;
      if (correction >= CORRECTIONS) throw new Error(`The answer didn't fit this diagram, so nothing was changed. ${error.problems[0]}`);
      turns = [...history, { role: "user", content: asked }, { role: "assistant", content: rowsInReply(reply).rows || "(no rows)" }];
      input = [brief.text, asked, "Your rows don't fit the diagram:", ...error.problems.slice(0, 12).map((p) => `- ${p}`), "Give the whole arrangement again, corrected."].join("\n\n");
    }
  }
}
