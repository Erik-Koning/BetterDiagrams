/**
 * method-numbers.ts — the numbers that boxes go by in the methods that number
 * them: IDEF0's node numbers, and a data flow diagram's process numbers.
 */
import { CONTAINER_KINDS, type DiagramNode, type DiagramTemplate } from "./schema";

/** A function: the one box an IDEF0 diagram has. */
export const FUNCTION_KIND = "idef0-function";
/** A process of a data flow diagram. */
export const DFD_PROCESS_KIND = "dfd-process";

/**
 * The number each numbered box goes by, worked out from the order the document
 * lists them in, so none is ever stored or out of date: an IDEF0 function's
 * node number (A0 for the whole subject, A1 to A6 inside it, A11 inside A1),
 * and a data flow diagram's process number (0 for the whole system, 1, 2,
 * then 1.1 inside 1). A frame doesn't count as a level.
 */
export function methodNumbers(template: DiagramTemplate, containerKinds: readonly string[] = CONTAINER_KINDS): Map<string, string> {
  const out = new Map<string, string>();
  if (!template.nodes.some((n) => n.kind === FUNCTION_KIND || n.kind === DFD_PROCESS_KIND)) return out;
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  /** The box a node is a level inside of: its parent, past any frames. */
  const boxOf = (node: DiagramNode): string | null => {
    const guard = new Set([node.id]);
    let at = node.parentId ?? null;
    while (at && !guard.has(at)) {
      guard.add(at);
      const parent = byId.get(at);
      if (!parent) return null;
      if (!containerKinds.includes(parent.kind as string)) return at;
      at = parent.parentId ?? null;
    }
    return null;
  };
  const inside = new Map<string, string[]>();
  for (const node of template.nodes) {
    if (node.kind !== FUNCTION_KIND && node.kind !== DFD_PROCESS_KIND) continue;
    const parent = boxOf(node);
    // Numbered under a box of its own kind; anything else it is in starts again.
    const key = `${node.kind}:${parent !== null && byId.get(parent)!.kind === node.kind ? parent : ""}`;
    const list = inside.get(key);
    if (list) list.push(node.id);
    else inside.set(key, [node.id]);
  }
  const number = (kind: string, parent: string, prefix: string) => {
    const list = inside.get(`${kind}:${parent}`) ?? [];
    const whole = !parent && list.length === 1;
    list.forEach((id, i) => {
      if (out.has(id)) return;
      const own = kind === FUNCTION_KIND ? (whole ? "A0" : `${prefix || "A"}${i + 1}`) : whole ? "0" : `${prefix ? `${prefix}.` : ""}${i + 1}`;
      out.set(id, own);
      // Inside the whole, the count starts: A1, not A01; 1, not 0.1.
      number(kind, id, whole ? "" : own);
    });
  };
  number(FUNCTION_KIND, "", "");
  number(DFD_PROCESS_KIND, "", "");
  return out;
}

/**
 * What a method calls a canvas: IDEF0's A-0 for the context, then the number of
 * the function that is open; a data flow diagram's level 0 for the context,
 * then level 1. Undefined for a document of neither.
 */
export function methodLevelLabel(template: DiagramTemplate, focusId: string | null, depth: number, containerKinds?: readonly string[]): string | undefined {
  const count = (kind: string) => template.nodes.filter((n) => n.kind === kind).length;
  const [functions, processes] = [count(FUNCTION_KIND), count(DFD_PROCESS_KIND)];
  if (!functions && !processes) return undefined;
  const numbers = methodNumbers(template, containerKinds);
  if (functions >= processes) {
    const open = focusId === null ? undefined : numbers.get(focusId);
    if (open) return `${open} · Decomposition`;
    if (focusId !== null) return undefined;
    return [...numbers.values()].includes("A0") ? "A-0 · Context" : "A0 · Top level";
  }
  const whole = [...numbers.values()].includes("0");
  const level = depth + (whole ? 0 : 1);
  return level === 0 ? "Level 0 · Context" : `Level ${level} · Data flow`;
}
