/**
 * left-out.ts — the levels of a diagram, and the lines a picture of one leaves
 * to the levels inside it. Said wherever a diagram is checked or drawn for
 * somebody who can't open the level: a line that was written and isn't there
 * would otherwise be taken for one that was lost.
 */
import { CONTAINER_KINDS, hiddenByCollapse, levelOnlyEdges, rollUpLines, visibleAnchor, visibleElements, type DiagramEdge, type DiagramTemplate } from "./schema";
import { boundaryMapIds, drillableIds, scopedView } from "./scope";

/**
 * The document's lines a picture of this doesn't draw, because one it does
 * draw runs the same way between the same two boxes and says it for them, each
 * with the line that does.
 */
export function linesLeftOut(template: DiagramTemplate, containerKinds: readonly string[] = CONTAINER_KINDS): Array<{ line: DiagramEdge; by: DiagramEdge }> {
  const visible = visibleElements(template);
  const hidden = hiddenByCollapse(template, { containerKinds });
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const drawn = (id: string) => visible.nodes.has(id) && !hidden.has(id);
  const levelOnly = levelOnlyEdges(template);
  const shown = template.edges.filter((e) => visible.edges.has(e.id) && !levelOnly.has(e.id));
  return rollUpLines(shown, (id) => visibleAnchor(id, byId, hidden)).flatMap(({ edge, source, target, under }) =>
    drawn(source) && drawn(target) ? under.map((line) => ({ line, by: edge })) : [],
  );
}

/** The boxes of a diagram that open on a level of their own. */
export function levelsOf(whole: DiagramTemplate, kinds: readonly string[] = CONTAINER_KINDS): string[] {
  const frames = new Set(kinds);
  const kindOf = new Map(whole.nodes.map((n) => [n.id, n.kind as string]));
  // A group's inside is drawn in place; a box's is a level of its own.
  return [...new Set([...drillableIds(whole).filter((id) => !frames.has(kindOf.get(id)!)), ...boundaryMapIds(whole, { containerKinds: [...kinds] })])];
}

/** How many lines a sentence names before it only counts them. */
const NAMED = 3;

/**
 * The lines `drawn`, a picture of `whole` or of one level of it, doesn't draw
 * because a line that is drawn runs the same way between the same two boxes.
 * Undefined when it draws them all.
 */
export function leftOutWords(whole: DiagramTemplate, drawn: DiagramTemplate = whole, kinds: readonly string[] = CONTAINER_KINDS): string | undefined {
  const left = linesLeftOut(drawn, kinds);
  if (!left.length) return undefined;
  const names = new Map(whole.nodes.map((n) => [n.id, n.label || n.id]));
  const ends = (e: DiagramEdge) => `${names.get(e.source) ?? e.source} → ${names.get(e.target) ?? e.target}`;
  const said = left.slice(0, NAMED).map(({ line, by }) => `${line.label ? `"${line.label}" (${ends(line)})` : ends(line)}${by.label && by.label !== line.label ? `, under "${by.label}"` : ""}`);
  const more = left.length - said.length;
  return (
    `${left.length === 1 ? "1 line" : `${left.length} lines`} ${left.length === 1 ? "isn't" : "aren't"} drawn here, because one that is runs the same way between the same two boxes and stands for ${left.length === 1 ? "it" : "them"}: ` +
    `${said.join("; ")}${more ? `; and ${more} more` : ""}.`
  );
}

/** The same for a whole file: what its top level leaves out, and how many the levels inside do. */
export function leftOutByLevel(whole: DiagramTemplate, kinds: readonly string[] = CONTAINER_KINDS): string[] {
  const top = leftOutWords(whole, whole, kinds);
  const names = new Map(whole.nodes.map((n) => [n.id, n.label || n.id]));
  const inside = levelsOf(whole, kinds).flatMap((id) => {
    const n = linesLeftOut(scopedView(whole, id, { containerKinds: kinds }), kinds).length;
    return n ? [`${names.get(id) ?? id} ${n}`] : [];
  });
  return [
    ...(top ? [`On the top level, ${top.charAt(0).toLowerCase()}${top.slice(1)} Nothing is lost: each shows on the level inside.`] : []),
    ...(inside.length ? [`Levels that leave lines to the ones inside them: ${inside.slice(0, 12).join(", ")}${inside.length > 12 ? `, and ${inside.length - 12} more` : ""}.`] : []),
  ];
}
