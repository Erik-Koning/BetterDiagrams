/**
 * method-lint.ts — what each diagramming method says a diagram of its own must
 * have, as checks: what a reviewer who knows the method would point at.
 *
 * Like the plan checks, they say nothing about a document that doesn't use the
 * method. Only rules a method is firm on are here; its advice is in the prompt
 * (`MethodPack.guide`).
 */
import type { LintIssue, LintRuleDef } from "./lint";
import { lintIgnored } from "./lint-ignore";
import { FUNCTION_KIND, DFD_PROCESS_KIND } from "./method-numbers";
import { methodOfKind } from "./methods";
import { CONTAINER_KINDS, type DiagramEdge, type DiagramNode, type DiagramTemplate } from "./schema";

const DFD_KINDS: ReadonlySet<string> = new Set([DFD_PROCESS_KIND, "dfd-store", "dfd-entity"]);

const nameOf = (n: DiagramNode) => `"${n.label.trim() || methodOfKind(n.kind as string)?.kinds.find((k) => k.id === n.kind)?.label || n.id}"`;

/** The box a node is a level inside of: its parent, past any frames. */
function boxOf(node: DiagramNode, byId: ReadonlyMap<string, DiagramNode>): string {
  const guard = new Set([node.id]);
  for (let at = node.parentId ?? null; at && !guard.has(at); at = byId.get(at)?.parentId ?? null) {
    guard.add(at);
    if (!CONTAINER_KINDS.includes(byId.get(at)?.kind as string)) return at;
  }
  return "";
}

/** The frames a node is in, on its own canvas. */
function framesOf(id: string, byId: ReadonlyMap<string, DiagramNode>): Set<string> {
  const out = new Set<string>();
  for (let at = byId.get(id)?.parentId ?? null; at && !out.has(at) && CONTAINER_KINDS.includes(byId.get(at)?.kind as string); at = byId.get(at)?.parentId ?? null) out.add(at);
  return out;
}

/** The lines at each node, by the box they are drawn to and by the part they go on to. */
function linesAt(t: DiagramTemplate): { into: Map<string, DiagramEdge[]>; from: Map<string, DiagramEdge[]> } {
  const into = new Map<string, DiagramEdge[]>();
  const from = new Map<string, DiagramEdge[]>();
  const add = (map: Map<string, DiagramEdge[]>, ids: Array<string | undefined>, e: DiagramEdge) => {
    for (const id of new Set(ids)) if (id) map.set(id, [...(map.get(id) ?? []), e]);
  };
  for (const e of t.edges) {
    // A line that points both ways, or no way, gives and takes at both ends.
    const either = e.direction === "both" || e.direction === "none";
    add(from, [e.source, e.sourcePart, ...(either ? [e.target, e.targetPart] : [])], e);
    add(into, [e.target, e.targetPart, ...(either ? [e.source, e.sourcePart] : [])], e);
  }
  return { into, from };
}

export function methodLintRules(): Record<string, LintRuleDef> {
  const about = (rule: string, kind: string, issue: (n: DiagramNode, t: ReturnType<typeof linesAt>, byId: ReadonlyMap<string, DiagramNode>) => string | null) => (t: DiagramTemplate): LintIssue[] => {
    const nodes = t.nodes.filter((n) => n.kind === kind && !lintIgnored(n, rule));
    if (!nodes.length) return [];
    const lines = linesAt(t);
    const byId = new Map(t.nodes.map((n) => [n.id, n]));
    return nodes.flatMap((n) => {
      const message = issue(n, lines, byId);
      return message ? [{ message, nodeIds: [n.id] }] : [];
    });
  };

  return {
    "idef0-arrows": {
      label: "Function without a control or an output",
      description: "IDEF0: every function has at least one control, which says how it is to be done, and at least one output.",
      severity: "warning",
      check: about("idef0-arrows", FUNCTION_KIND, (n, { into, from }) => {
        const control = (into.get(n.id) ?? []).some((e) => e.relation === "idef0-control");
        const output = (from.get(n.id) ?? []).length > 0;
        if (control && output) return null;
        return `${nameOf(n)} has no ${[control ? "" : "control", output ? "" : "output"].filter(Boolean).join(" and no ")}`;
      }),
    },

    "idef0-box-count": {
      label: "Too few or too many functions",
      description: "IDEF0: a function is broken down into three to six others. Fewer say little that it doesn't; more are too many to take in at once.",
      severity: "info",
      check(t) {
        if (!t.nodes.some((n) => n.kind === FUNCTION_KIND)) return [];
        const byId = new Map(t.nodes.map((n) => [n.id, n]));
        const inside = new Map<string, DiagramNode[]>();
        for (const n of t.nodes) {
          if (n.kind !== FUNCTION_KIND) continue;
          const box = boxOf(n, byId);
          inside.set(box, [...(inside.get(box) ?? []), n]);
        }
        return [...inside].flatMap(([box, list]) => {
          // The top canvas is the context, one box, or a whole diagram with none.
          if ((list.length >= 3 && list.length <= 6) || (!box && list.length === 1)) return [];
          const parent = byId.get(box);
          if (parent && lintIgnored(parent, "idef0-box-count")) return [];
          return [{ message: `${parent ? `${nameOf(parent)} is broken down into` : "The top level has"} ${list.length} function${list.length === 1 ? "" : "s"}: three to six is the rule`, nodeIds: parent ? [parent.id] : list.map((n) => n.id) }];
        });
      },
    },

    "dfd-flow": {
      label: "Data that moves by itself",
      description: "Data flow diagrams: data goes between stores and external entities only through a process.",
      severity: "warning",
      check(t) {
        const byId = new Map(t.nodes.map((n) => [n.id, n]));
        return t.edges.flatMap((e) => {
          const [from, to] = [byId.get(e.source), byId.get(e.target)];
          if (!from || !to || !DFD_KINDS.has(from.kind as string) || !DFD_KINDS.has(to.kind as string)) return [];
          if (from.kind === DFD_PROCESS_KIND || to.kind === DFD_PROCESS_KIND) return [];
          if (lintIgnored(from, "dfd-flow") || lintIgnored(to, "dfd-flow")) return [];
          return [{ message: `${nameOf(from)} → ${nameOf(to)} goes through no process`, nodeIds: [from.id, to.id], edgeIds: [e.id] }];
        });
      },
    },

    "dfd-process-balance": {
      label: "Process with nothing in, or nothing out",
      description: "Data flow diagrams: a process that makes data out of nothing, or takes it and gives nothing, is missing a flow.",
      severity: "warning",
      check: about("dfd-process-balance", DFD_PROCESS_KIND, (n, { into, from }) => {
        const [has, gives] = [into.has(n.id), from.has(n.id)];
        // Joined to nothing at all is another check's to say.
        if (has === gives) return null;
        return `${nameOf(n)} ${has ? "takes data in and gives none out" : "gives data out and takes none in"}`;
      }),
    },

    "dfd-boundary": {
      label: "Flow across a trust boundary",
      description: "Threat models: data that crosses a trust boundary is where an attack starts. Say in the line's technology how it is protected (\"mTLS\", \"signed\"). Every group counts until one is marked as a trust boundary; then only those that are.",
      severity: "info",
      check(t) {
        if (!t.nodes.some((n) => DFD_KINDS.has(n.kind as string))) return [];
        const byId = new Map(t.nodes.map((n) => [n.id, n]));
        const marked = t.nodes.some((n) => n.trustBoundary);
        const boundary = (id: string) => !marked || !!byId.get(id)?.trustBoundary;
        return t.edges.flatMap((e) => {
          const [from, to] = [byId.get(e.source), byId.get(e.target)];
          if (!from || !to || e.tech?.trim() || !DFD_KINDS.has(from.kind as string) || !DFD_KINDS.has(to.kind as string)) return [];
          if (lintIgnored(from, "dfd-boundary") || lintIgnored(to, "dfd-boundary")) return [];
          const [a, b] = [framesOf(from.id, byId), framesOf(to.id, byId)];
          const crossed = [...a].filter((id) => !b.has(id)).concat([...b].filter((id) => !a.has(id))).filter(boundary);
          if (!crossed.length) return [];
          return [{ message: `${nameOf(from)} → ${nameOf(to)} crosses ${crossed.map((id) => nameOf(byId.get(id)!)).join(" and ")}, and doesn't say how it is protected`, nodeIds: [from.id, to.id], edgeIds: [e.id] }];
        });
      },
    },

    "gsn-unsupported": {
      label: "Claim with nothing behind it",
      description: "GSN: every goal and strategy comes down to evidence. One left for later is tagged \"undeveloped\".",
      severity: "warning",
      check(t) {
        const claims = t.nodes.filter((n) => (n.kind === "gsn-goal" || n.kind === "gsn-strategy") && !lintIgnored(n, "gsn-unsupported") && !n.tags?.includes("undeveloped"));
        if (!claims.length) return [];
        const backed = new Set(t.edges.filter((e) => e.relation !== "gsn-in-context-of").map((e) => e.source));
        return claims.filter((n) => !backed.has(n.id)).map((n) => ({ message: `${nameOf(n)} has nothing under it: no evidence, and no goal it is argued from`, nodeIds: [n.id] }));
      },
    },

    "ft-gate-causes": {
      label: "Gate with fewer than two causes",
      description: "Fault and attack trees: a gate says how several causes combine. With one there is nothing to combine.",
      severity: "warning",
      check(t) {
        const causes = new Map<string, number>();
        for (const e of t.edges) causes.set(e.source, (causes.get(e.source) ?? 0) + 1);
        return t.nodes
          .filter((n) => (n.kind === "ft-and" || n.kind === "ft-or") && (causes.get(n.id) ?? 0) < 2 && !lintIgnored(n, "ft-gate-causes"))
          .map((n) => ({ message: `${n.kind === "ft-and" ? "An AND" : "An OR"} gate has ${causes.get(n.id) ? "one cause" : "no causes"} under it`, nodeIds: [n.id] }));
      },
    },
  };
}
