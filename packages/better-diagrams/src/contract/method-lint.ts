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
import { archimateLintRules } from "./archimate-lint";
import { flowLintRules } from "./flow-lint";
import { asRelation, boxOf, circlesIn, framesOf, nameOf, nodesById, turnedRound } from "./lint-parts";
import { methodOfKind } from "./methods";
import { cardKindOf } from "./open-frames";
import type { DiagramEdge, DiagramNode, DiagramTemplate } from "./schema";
import { threatName, threatsOf, type Threat } from "./threats";
import { treesOf } from "./trees";

const DFD_KINDS: ReadonlySet<string> = new Set([DFD_PROCESS_KIND, "dfd-store", "dfd-entity"]);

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

/** Lines that say "is a kind of", or "does what it says": round in a circle they say nothing. */
const KIND_OF: ReadonlySet<string> = new Set(["generalization", "uml-generalization", "uml-realization", "archimate-specialization"]);

/** What is to be said of each box and line with threats to its name. */
function threatened(t: DiagramTemplate, rule: string, say: (threats: Threat[]) => string | null): LintIssue[] {
  const byId = new Map(t.nodes.map((n) => [n.id, n]));
  const said = (threats: Threat[], name: () => string, at: Omit<LintIssue, "message">): LintIssue[] => {
    const words = threats.length ? say(threats) : null;
    return words ? [{ message: `${name()} ${words}`, ...at }] : [];
  };
  return [
    ...t.nodes.flatMap((n) => (lintIgnored(n, rule) ? [] : said(threatsOf(n), () => nameOf(n), { nodeIds: [n.id] }))),
    ...t.edges.flatMap((e) => {
      const [from, to] = [byId.get(e.source), byId.get(e.target)];
      if (!e.threats || !from || !to || lintIgnored(from, rule) || lintIgnored(to, rule)) return [];
      return said(e.threats, () => (e.label ? `"${e.label}" (${nameOf(from)} → ${nameOf(to)})` : `${nameOf(from)} → ${nameOf(to)}`), { nodeIds: [from.id, to.id], edgeIds: [e.id] });
    }),
  ];
}

/** What is wrong with "how many", written at a line's end: "5..2", "*..1", "0..0". Null for anything that isn't one, or is right. */
function countProblem(label: string | undefined): string | null {
  const found = /^\s*[[{(]?\s*(\d+|\*|n)\s*(?:\.\.+|…)\s*(\d+|\*|n)\s*[\]})]?\s*$/i.exec(label ?? "");
  if (!found) return null;
  const [least, most] = found.slice(1).map((x) => (/\d/.test(x!) ? Number(x) : Infinity)) as [number, number];
  if (least === Infinity) return "starts at many";
  if (most < least) return "ends before it starts";
  return most === 0 ? "is none at all" : null;
}

/** The id a requirement or a claim goes by: its "id" row, or what its label starts with ("R1.2 …", "G3: …"). */
function givenId(n: DiagramNode): string | undefined {
  const row = n.fields?.find((f) => /^(id|identifier|number)$/i.test(f.name.trim()));
  const said = row ? (row.type ?? "").trim() : (/^\s*([A-Z]{1,4}[-.]?\d+(?:\.\d+)*)\b/.exec(n.label)?.[1] ?? "");
  return said || undefined;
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
    ...flowLintRules(),
    ...archimateLintRules(),

    "uml-circle": {
      label: "A kind of itself",
      description: "Classes and elements: \"is a kind of\" goes one way. Round in a circle, each is a kind of itself.",
      severity: "warning",
      check(t) {
        const next = new Map<string, string[]>();
        for (const e of t.edges) if (KIND_OF.has(e.relation ?? "") && e.source !== e.target) next.set(e.source, [...(next.get(e.source) ?? []), e.target]);
        if (!next.size) return [];
        const byId = nodesById(t);
        return circlesIn(next)
          .filter((circle) => circle.every((id) => byId.has(id)) && !circle.some((id) => lintIgnored(byId.get(id)!, "uml-circle")))
          .map((circle) => ({
            message: `${[...circle, circle[0]!].map((id) => nameOf(byId.get(id)!)).join(" is a kind of ")}`,
            nodeIds: circle,
            edgeIds: t.edges.filter((e) => KIND_OF.has(e.relation ?? "") && circle.some((id, i) => e.source === id && e.target === circle[(i + 1) % circle.length])).map((e) => e.id),
          }));
      },
    },

    "uml-count": {
      label: "How many can't be right",
      description: "Classes, blocks and tables: a multiplicity runs from the least to the most, as in 0..1, 1..* and 2..5.",
      severity: "warning",
      check(t) {
        const byId = nodesById(t);
        return t.edges.flatMap((e) =>
          (["startLabel", "endLabel"] as const).flatMap((end): LintIssue[] => {
            const problem = countProblem(e[end]);
            const [from, to] = [byId.get(e.source), byId.get(e.target)];
            if (!problem || !from || !to || lintIgnored(from, "uml-count") || lintIgnored(to, "uml-count")) return [];
            const [, least, most] = /(\d+|\*|n)\s*(?:\.\.+|…)\s*(\d+|\*|n)/i.exec(e[end]!)!;
            return [
              {
                message: `"${e[end]!.trim()}" ${problem}, at ${nameOf(end === "startLabel" ? from : to)} on the line ${nameOf(from)} → ${nameOf(to)}`,
                nodeIds: [from.id, to.id],
                edgeIds: [e.id],
                ...(problem === "is none at all" ? {} : { fix: { kind: "edit" as const, label: `Make it ${most}..${least}`, edges: { [e.id]: { [end]: `${most}..${least}` } } } }),
              },
            ];
          }),
        );
      },
    },

    "uml-interface": {
      label: "Class and interface joined the wrong way",
      description: "UML: a class realizes an interface (dashed), an interface extends only interfaces, and neither line runs from an interface to a class.",
      severity: "warning",
      check(t) {
        const byId = nodesById(t);
        const is = (n: DiagramNode, what: string) => n.kind === `uml-${what}`;
        return t.edges.flatMap((e): LintIssue[] => {
          if (e.relation !== "uml-generalization" && e.relation !== "uml-realization") return [];
          const [from, to] = [byId.get(e.source), byId.get(e.target)];
          if (!from || !to || lintIgnored(from, "uml-interface") || lintIgnored(to, "uml-interface")) return [];
          const at = { nodeIds: [from.id, to.id], edgeIds: [e.id] };
          if (is(from, "class") && is(to, "interface") && e.relation === "uml-generalization") return [{ message: `${nameOf(from)} extends the interface ${nameOf(to)}: a class realizes one`, ...at, fix: asRelation(e, "uml-realization", "Make it a realization") }];
          if (is(from, "interface") && is(to, "interface") && e.relation === "uml-realization") return [{ message: `The interface ${nameOf(from)} realizes ${nameOf(to)}: one interface extends another`, ...at, fix: asRelation(e, "uml-generalization", "Make it a generalization") }];
          if (!is(from, "interface") || !is(to, "class")) return [];
          const round = turnedRound(e, "Turn it round, as a realization");
          const realization = asRelation(e, "uml-realization", "");
          return [{ message: `The interface ${nameOf(from)} ${e.relation === "uml-generalization" ? "extends" : "realizes"} the class ${nameOf(to)}: it is the class that realizes the interface`, ...at, fix: round.kind === "edit" && realization.kind === "edit" ? { ...round, edges: { [e.id]: { ...round.edges![e.id], ...realization.edges![e.id] } } } : round }];
        });
      },
    },

    "sysml-open": {
      label: "Requirement nothing answers",
      description: "SysML: once a model says what meets its requirements, each one is satisfied by a block, verified by a test, or broken down into others.",
      severity: "warning",
      check(t) {
        const answers = (e: DiagramEdge) => e.relation === "sysml-satisfy" || e.relation === "sysml-verify";
        if (!t.edges.some(answers)) return [];
        const parents = new Set(t.nodes.map((n) => n.parentId));
        // Broken down: another comes from it, is part of it, or makes it precise.
        const met = new Set(t.edges.flatMap((e) => (answers(e) || e.relation === "sysml-derive" || e.relation === "sysml-refine" ? [e.target, e.targetPart] : e.relation === "sysml-composition" ? [e.source, e.sourcePart] : [])));
        return t.nodes
          .filter((n) => cardKindOf(n.kind as string) === undefined && n.kind === "sysml-requirement" && !met.has(n.id) && !parents.has(n.id) && !lintIgnored(n, "sysml-open"))
          .map((n) => ({ message: `Nothing satisfies or verifies ${nameOf(n)}`, nodeIds: [n.id] }));
      },
    },

    "same-id": {
      label: "Two with one id",
      description: "Requirements and claims are spoken of by their ids, so no two share one.",
      severity: "warning",
      check(t) {
        const of = new Map<string, DiagramNode[]>();
        for (const n of t.nodes) {
          const pack = methodOfKind(n.kind as string)?.id;
          if (n.kind !== "sysml-requirement" && pack !== "gsn") continue;
          const id = lintIgnored(n, "same-id") ? undefined : givenId(n);
          if (id) of.set(`${pack} ${id.toLowerCase()}`, [...(of.get(`${pack} ${id.toLowerCase()}`) ?? []), n]);
        }
        return [...of.values()].filter((same) => same.length > 1).map((same) => ({ message: `${same.map(nameOf).join(" and ")} ${same.length === 2 ? "both" : "all"} go by ${givenId(same[0]!)}`, nodeIds: same.map((n) => n.id) }));
      },
    },

    "dfd-levels": {
      label: "Flow that stops at the outside",
      description: "Data flow diagrams: what goes into a process, or comes out of it, does so on the level inside as well.",
      severity: "warning",
      check(t) {
        const byId = nodesById(t);
        const opened = new Set<string>();
        for (const n of t.nodes) if (n.kind === DFD_PROCESS_KIND && boxOf(n, byId)) opened.add(boxOf(n, byId));
        const outer = [...opened].flatMap((id) => (byId.get(id)?.kind === DFD_PROCESS_KIND ? [byId.get(id)!] : []));
        return outer.flatMap((n): LintIssue[] => {
          if (lintIgnored(n, "dfd-levels")) return [];
          const at = t.edges.filter((e) => e.source === n.id || e.target === n.id);
          const loose = at.filter((e) => (e.source === n.id ? !e.sourcePart : !e.targetPart));
          // With none taken inside, the level is a sketch of its own rather than one flow short.
          if (!loose.length || loose.length === at.length) return [];
          const named = loose.map((e) => (e.label.trim() ? `"${e.label.trim()}"` : `the flow ${e.source === n.id ? "to" : "from"} ${nameOf(byId.get(e.source === n.id ? e.target : e.source) ?? n)}`));
          return [{ message: `Inside ${nameOf(n)}, nothing ${loose.every((e) => e.target === n.id) ? "takes" : loose.every((e) => e.source === n.id) ? "gives" : "takes or gives"} ${named.join(" or ")}`, nodeIds: [n.id], edgeIds: loose.map((e) => e.id) }];
        });
      },
    },

    "map-loose": {
      label: "Topic on no map",
      description: "Mind maps, fishbones and organisation charts: a topic that is under nothing, with nothing under it, beside a map it isn't part of.",
      severity: "warning",
      check(t) {
        const trees = treesOf(t.nodes, t.edges);
        const size = (tree: (typeof trees)[number]) => tree.parent.size;
        if (!trees.some((tree) => size(tree) > 0)) return [];
        const byId = nodesById(t);
        return trees
          .filter((tree) => size(tree) === 0 && trees.some((other) => size(other) > 0 && other.style === tree.style && boxOf(byId.get(other.root)!, byId) === boxOf(byId.get(tree.root)!, byId)))
          .map((tree) => byId.get(tree.root)!)
          .filter((n) => !lintIgnored(n, "map-loose"))
          .map((n) => ({ message: n.kind === "fish-cause" ? `${nameOf(n)} is the cause of nothing` : n.kind === "org-person" ? `${nameOf(n)} reports to nobody, and nobody reports to them` : `${nameOf(n)} is on no branch`, nodeIds: [n.id] }));
      },
    },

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

    "threat-open": {
      label: "Open threat",
      description: "Threat models: a threat nothing has been decided about yet. It is settled by saying what was done against it, or why it is accepted.",
      severity: "info",
      check: (t) =>
        threatened(t, "threat-open", (threats) => {
          const open = threats.filter((x) => !x.status);
          return open.length ? `has ${open.length === 1 ? "a threat" : `${open.length} threats`} open: ${open.map((x) => `${threatName(x.type).toLowerCase()}${x.severity ? ` (${x.severity})` : ""}`).join(", ")}` : null;
        }),
    },

    "threat-answer": {
      label: "Settled threat with no answer",
      description: "Threat models: a threat marked as mitigated or accepted that doesn't say what was done, or why it is lived with. Whoever reads the model next has to find out again.",
      severity: "info",
      check: (t) =>
        threatened(t, "threat-answer", (threats) => {
          const bare = threats.filter((x) => x.status && !x.answer);
          return bare.length ? `has ${bare.map((x) => `${threatName(x.type).toLowerCase()} ${x.status}`).join(", ")}, and doesn't say ${bare.every((x) => x.status === "accepted") ? "why" : "how"}` : null;
        }),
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
