/**
 * line-insert.ts — what a line's right-click menu offers to set into it.
 *
 * The first row is a box like the ones the line joins: a step between two
 * steps, a task between two tasks, a table between two tables (a junction
 * table, which is what a table set into a key usually is). A decision, a
 * gateway, a start or end, a note, a dot or a frame is not what anyone means
 * to repeat, so the other end's kind is used, then a step on a process and a
 * plain node anywhere else. A process line also offers a decision. Every
 * line offers a group and a junction: a dot other lines can leave from.
 */
import { isProcessKind, type NodeKind } from "../contract/schema";
import { isGlyphShape } from "../contract/shapes";
import { kindDef, type ResolvedRegistry } from "./registry-types";

export interface LineInsertChoice {
  kind: string;
  label: string;
  hint?: string;
}

/** Kinds that branch, end or mark a flow: set into a line, a copy of one is never what was meant. */
const NOT_REPEATED = new Set(["decision", "exclusive", "parallel", "inclusive", "terminator", "milestone", "bpmn-event-gateway", "bpmn-complex"]);

/** The rows of the menu, the likeliest first. */
export function lineInsertChoices(
  ends: readonly { kind: NodeKind }[],
  registry: ResolvedRegistry,
): LineInsertChoice[] {
  const plain = (kind: string) => {
    const def = kindDef(registry, kind);
    return (
      !!registry.nodeKinds[kind] &&
      !def.container &&
      !def.annotation &&
      !def.point &&
      !registry.pointKinds.includes(kind) &&
      !isGlyphShape(def.shape) &&
      !NOT_REPEATED.has(kind)
    );
  };
  const kinds = ends.map((e) => e.kind as string);
  const process = kinds.some(isProcessKind);
  const like = kinds.find(plain) ?? (process ? "process" : "service");
  const choices: LineInsertChoice[] = [{ kind: like, label: kindDef(registry, like).label }];
  if (process && like !== "decision" && registry.nodeKinds.decision) {
    choices.push({ kind: "decision", label: kindDef(registry, "decision").label, hint: "Branch here" });
  }
  if (registry.containerKinds.includes("group")) choices.push({ kind: "group", label: kindDef(registry, "group").label });
  const point = registry.pointKinds[0];
  if (point) choices.push({ kind: point, label: "Junction", hint: "A dot to branch from" });
  return choices;
}
