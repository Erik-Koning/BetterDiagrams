/**
 * lint-fix.ts — a finding's fix, made. The editor's Fix button, an agent's
 * `fix_checks` and a host's own list of findings all make it here.
 */
import { referencedKey } from "./fields";
import type { LintFinding, LintFix } from "./lint";
import { RELATION_KINDS, relationDressing, type RelationKindDef } from "./relations";
import type { DiagramEdge, DiagramNode, DiagramTemplate } from "./schema";

export interface LintFixOptions {
  /** The icon a box gets with a kind put right, for a host with kinds of its own. */
  iconOf?: (kind: string) => string | undefined;
  /** Whether an icon is one the host can draw: a box keeps its own when it is. */
  hasIcon?: (icon: string | undefined) => boolean;
  /** How the host draws a reference from one table to another. */
  reference?: RelationKindDef;
  /** Whether `applyLintFixes` makes what is a choice (`LintEdit.choice`) too. It leaves them alone unless told. */
  choices?: boolean;
}

/** Fields put in place of what a box or a line has; null takes one away. */
function changed<T extends object>(it: T, fields: Readonly<Record<string, unknown>> | undefined): T {
  if (!fields) return it;
  const out = { ...it } as Record<string, unknown>;
  for (const [key, value] of Object.entries(fields)) {
    if (value === null || value === undefined) delete out[key];
    else out[key] = value;
  }
  return out as T;
}

/**
 * The document with a fix made. The same document when there is nothing left to
 * put right: the box or the line it was about is gone.
 */
export function applyLintFix(doc: DiagramTemplate, fix: LintFix, options: LintFixOptions = {}): DiagramTemplate {
  switch (fix.kind) {
    case "edit": {
      const [nodes, edges] = [fix.nodes ?? {}, fix.edges ?? {}];
      const [hasNode, hasEdge] = [doc.nodes.some((n) => Object.hasOwn(nodes, n.id)), doc.edges.some((e) => Object.hasOwn(edges, e.id))];
      if (!hasNode && !hasEdge && !fix.settings) return doc;
      return {
        ...doc,
        ...(fix.settings ? { settings: changed(doc.settings ?? {}, fix.settings) } : {}),
        ...(hasNode ? { nodes: doc.nodes.map((n) => changed<DiagramNode>(n, Object.hasOwn(nodes, n.id) ? nodes[n.id] : undefined)) } : {}),
        ...(hasEdge ? { edges: doc.edges.map((e) => changed<DiagramEdge>(e, Object.hasOwn(edges, e.id) ? edges[e.id] : undefined)) } : {}),
      };
    }
    case "tag-field": {
      const { nodeId, fieldId } = fix.field;
      if (!doc.nodes.some((n) => n.id === nodeId && n.fields?.some((f) => f.id === fieldId))) return doc;
      return {
        ...doc,
        nodes: doc.nodes.map((n) => (n.id === nodeId ? { ...n, fields: n.fields!.map((f) => (f.id === fieldId ? { ...f, tags: [...new Set([...(f.tags ?? []), fix.tag])] } : f)) } : n)),
      };
    }
    case "respell": {
      const { key, from, to } = fix;
      if (!doc.nodes.some((n) => n[key] === from)) return doc;
      const icon = key === "kind" ? options.iconOf?.(to) : to;
      return {
        ...doc,
        nodes: doc.nodes.map((n) => (n[key] === from ? ({ ...n, [key]: to, ...(icon !== undefined && (key === "icon" || !(options.hasIcon?.(n.icon) ?? true)) ? { icon } : {}) } as DiagramNode) : n)),
      };
    }
    case "draw-reference": {
      if (!doc.nodes.some((n) => n.id === fix.from.nodeId) || !doc.nodes.some((n) => n.id === fix.to)) return doc;
      const key = referencedKey(doc, { label: "", nodeId: fix.to });
      const base = `${fix.from.nodeId}::${fix.from.fieldId}::${fix.to}`;
      let id = base;
      for (let n = 2; doc.edges.some((e) => e.id === id); n++) id = `${base}-${n}`;
      const edge = {
        id,
        source: fix.from.nodeId,
        target: fix.to,
        label: "",
        ...relationDressing(options.reference ?? RELATION_KINDS.reference!),
        relation: "reference",
        startField: fix.from.fieldId,
        ...(key ? { endField: key.fieldId } : {}),
      } as DiagramEdge;
      return { ...doc, edges: [...doc.edges, edge] };
    }
  }
}

/**
 * Every fix the findings offer, made in turn. `check` is asked again after each
 * round, since one put right can bring out another; a fix that changes nothing,
 * or comes back, is left.
 */
export const applyLintFixes = (doc: DiagramTemplate, check: (doc: DiagramTemplate) => readonly LintFinding[], options: LintFixOptions = {}): { doc: DiagramTemplate; made: LintFinding[] } =>
  fixInRounds(doc, options.choices ? check : (now) => check(now).filter(({ fix }) => !(fix?.kind === "edit" && fix.choice)), (now, fix: LintFix) => applyLintFix(now, fix, options));

/** The same for any kind of document: what `check` finds, put right by `apply` until nothing more changes. */
export function fixInRounds<D, X, F extends { fix?: X }>(doc: D, check: (doc: D) => readonly F[], apply: (doc: D, fix: X) => D): { doc: D; made: F[] } {
  const made: F[] = [];
  const tried = new Set<string>();
  let now = doc;
  for (let round = 0; round < 5; round++) {
    let any = false;
    for (const finding of check(now)) {
      if (!finding.fix) continue;
      const key = JSON.stringify(finding.fix);
      if (tried.has(key)) continue;
      tried.add(key);
      const next = apply(now, finding.fix);
      if (next === now) continue;
      now = next;
      made.push(finding);
      any = true;
    }
    if (!any) break;
  }
  return { doc: now, made };
}
