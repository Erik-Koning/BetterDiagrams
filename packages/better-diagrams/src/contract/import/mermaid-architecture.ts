/**
 * import/mermaid-architecture.ts — Mermaid's `architecture-beta`: groups,
 * services with an icon each, and lines that say which side of a box they
 * leave by.
 */
import { counted, type ImportedDiagram } from "./imported";
import { iconOf, madeOf, mermaidWords, type MermaidText } from "./mermaid-text";
import { lookup } from "../lookup";

const SIDES: Readonly<Record<string, string>> = { L: "left", R: "right", T: "top", B: "bottom" };
/** The five icons that come with Mermaid, as the kind of thing each is. */
const KINDS: Readonly<Record<string, { kind: string; icon?: string }>> = { database: { kind: "database" }, disk: { kind: "database" }, server: { kind: "service", icon: "server" }, internet: { kind: "external", icon: "globe" }, cloud: { kind: "service", icon: "cloud" } };

/** Read an opened `architecture-beta`. */
export function readArchitecture(text: MermaidText): ImportedDiagram {
  const { notes } = text;
  const nodes = new Map<string, Record<string, unknown>>();
  const edges: Array<Record<string, unknown>> = [];
  let groups = 0;
  for (const { text: row, line } of text.rows) {
    let m = /^(group|service|junction)\s+([\w-]+)\s*(?:\(([^)]*)\))?\s*(?:\[([^\]]*)\])?\s*(?:in\s+([\w-]+))?$/.exec(row);
    if (m) {
      const [, what, id, icon = "", title, parent] = m;
      const known = lookup(KINDS, icon.trim());
      const named = icon && !known ? iconOf(icon.includes(":") ? icon : `x:${icon}`) : {};
      if (named.missing) notes.add(`There is no "${named.missing}" icon here`, line);
      if (what === "group") groups += 1;
      nodes.set(id!, {
        id,
        label: what === "junction" ? "" : mermaidWords(title ?? id!),
        kind: what === "group" ? "group" : what === "junction" ? "point" : (known?.kind ?? "service"),
        ...(what === "service" && (named.icon ?? known?.icon) ? { icon: named.icon ?? known?.icon } : {}),
        parentId: parent ?? null,
      });
      continue;
    }
    m = /^([\w-]+)(\{group\})?\s*:\s*([LRTB])\s*(<)?--(?:\[([^\]]*)\]--)?(>)?\s*([LRTB])\s*:\s*([\w-]+)(\{group\})?$/.exec(row);
    if (m) {
      const [, one, oneGroup, leaves, back, label, on, enters, other, otherGroup] = m;
      // "{group}" is the group the service is in, not the service.
      const placeOf = (id: string, group?: string) => (group && (nodes.get(id)?.parentId as string | null | undefined)) || id;
      const [from, to] = [placeOf(one!, oneGroup), placeOf(other!, otherGroup)];
      // An arrowhead at the first end alone is a line the other way.
      const flip = !!back && !on;
      const [source, target, start, end] = flip ? [to, from, enters, leaves] : [from, to, leaves, enters];
      edges.push({ id: `e${edges.length + 1}`, source, target, label: mermaidWords(label ?? ""), start: { side: SIDES[start!], auto: true }, end: { side: SIDES[end!], auto: true }, ...(back && on ? { direction: "both" } : back || on ? {} : { direction: "none" }) });
      continue;
    }
    if (/^align\s+(?:row|column)\b/.test(row)) notes.add("Which boxes stand in a row isn't brought in: Arrange lines them up", line);
    else if (/^title\b/.test(row)) text = { ...text, title: text.title ?? mermaidWords(row.slice(5)) };
    else notes.add(`Couldn't read "${row.slice(0, 60)}"`, line);
  }
  const doc = madeOf(text, { nodes: [...nodes.values()], edges });
  return { kind: "architecture", doc, what: "Mermaid architecture diagram", said: counted(["box", nodes.size - groups], ["group", groups], ["line", edges.length]), notes: notes.list };
}
