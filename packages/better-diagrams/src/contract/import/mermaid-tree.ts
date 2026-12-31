/**
 * import/mermaid-tree.ts — the two types of Mermaid's whose indentation is the
 * drawing: `mindmap` and `ishikawa-beta`, read as a mind map and a fishbone.
 */
import { EMPTY_TEMPLATE } from "../schema";
import type { OutlineItem } from "../outline";
import { newTree } from "../tree-edit";
import { counted, type ImportedDiagram } from "./imported";
import { iconOf, madeOf, mermaidWords, readComments, type MermaidText } from "./mermaid-text";

/** An id, and its words in one of a mind map's shapes. */
const SHAPED = /^([^([{)"]*?)\s*(\(\(|\)\)|\{\{|\(|\)|\[)\s*("[\s\S]*"|[\s\S]*?)\s*(\)\)|\(\(|\}\}|\)|\(|\])$/;

interface Topic extends OutlineItem {
  children: Topic[];
  icon?: string;
}

/** Read an opened `mindmap` or `ishikawa-beta`; `orgchart` is for a text that isn't Mermaid's, which has no form for one. */
export function readTree(text: MermaidText): ImportedDiagram {
  const { notes } = text;
  const fish = text.type.startsWith("ishikawa");
  const org = text.type === "orgchart";
  const roots: Topic[] = [];
  const open: Array<{ indent: number; topic: Topic }> = [];
  const all: Topic[] = [];
  // Quoted words may run over several lines: they are one row.
  const rows: Array<{ text: string; line: number; indent: number }> = [];
  for (const row of text.rows) {
    const last = rows[rows.length - 1];
    if (last && (last.text.match(/"/g)?.length ?? 0) % 2) last.text += `<br/>${row.text}`;
    else rows.push({ ...row });
  }
  for (const { text: row, line, indent } of rows) {
    const last = open[open.length - 1]?.topic;
    if (/^::icon\(/.test(row)) {
      const { icon, missing } = iconOf(row.slice(7, -1));
      if (last && icon) last.icon = icon;
      else notes.add(`There is no "${missing ?? row.slice(7, -1)}" icon here`, line);
      continue;
    }
    if (/^:::/.test(row)) {
      notes.add("A topic's class isn't brought in: a branch has one colour here", line);
      continue;
    }
    const [bare] = row.split(":::");
    const m = SHAPED.exec(bare!);
    const topic: Topic = { label: mermaidWords(m ? m[3]! : bare!).replace(/\s*\n\s*/, org ? ", " : " ").replace(/\s*\n\s*/g, " "), children: [] };
    all.push(topic);
    while (open.length && open[open.length - 1]!.indent >= indent) open.pop();
    const under = open[open.length - 1]?.topic;
    // Everything hangs from the first line: one that is as far left as that goes under it too.
    if (under) under.children.push(topic);
    else if (roots.length) {
      roots[0]!.children.push(topic);
      open.push({ indent: -1, topic: roots[0]! });
    } else roots.push(topic);
    open.push({ indent, topic });
  }
  const made = roots.length ? newTree(EMPTY_TEMPLATE, org ? "org" : fish ? "fish" : "mind", roots) : { template: EMPTY_TEMPLATE, nodeIds: [] };
  // Topics are made in the order they are read: a parent, then what is under it.
  const inOrder: Topic[] = [];
  const walk = (t: Topic) => (inOrder.push(t), t.children.forEach(walk));
  roots.forEach(walk);
  const icons = new Map(made.nodeIds.flatMap((id, i) => (inOrder[i]?.icon ? [[id, inOrder[i]!.icon!] as const] : [])));
  const byName = new Map<string, string>();
  for (const n of [...made.template.nodes].reverse()) byName.set(n.label, n.id);
  const own = readComments(text, byName);
  const about = new Map(own.said.map((s) => [s.id, s.words]));
  const doc = madeOf(text, {
    nodes: made.template.nodes.map((n) => ({ ...n, ...(icons.has(n.id) ? { icon: icons.get(n.id) } : {}), ...(about.has(n.id) ? { description: about.get(n.id) } : {}) })),
    edges: [...made.template.edges, ...own.joined.map((j, i) => ({ id: `link-${i + 1}`, relation: fish || org ? undefined : "mind-link", ...j }))],
    ...(made.template.settings ? { settings: made.template.settings } : {}),
  });
  return { kind: "architecture", doc, what: fish ? "Mermaid fishbone" : "Mermaid mind map", said: counted([fish ? "cause" : "topic", all.length]), notes: notes.list };
}
