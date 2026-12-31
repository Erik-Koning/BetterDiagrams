/**
 * archimate-lint.ts — which relationship two ArchiMate elements can have.
 *
 * The standard gives a table of every pair of elements. What is here is the
 * reason behind it, by what an element IS: something that acts, something that
 * is done, something it is done to, a reason, or a plan. A rule is only as
 * strict as the table is for every pair it covers, derived relationships
 * counted, so what the standard allows is never reported. A pair the standard
 * refuses for a reason of its own may pass.
 */
import type { LintRuleDef } from "./lint";
import { lintIgnored } from "./lint-ignore";
import { nameOf, nodesById, turnedRound } from "./lint-parts";
import { METHOD_RELATION_KINDS, methodOfKind } from "./methods";
import { cardKindOf } from "./open-frames";

/** What an element is: acts, is done, is done to, a reason, a plan. Undefined for what may be any of them (a place, a plateau, a product). */
type Aspect = "active" | "behaviour" | "passive" | "motivation" | "strategy";

const MOTIVATION = new Set(["stakeholder", "driver", "assessment", "goal", "outcome", "principle", "requirement", "constraint", "meaning", "value"]);
const STRATEGY = new Set(["resource", "capability", "value-stream", "course-of-action"]);
const PASSIVE = new Set(["business-object", "contract", "representation", "data-object", "artifact", "material"]);
const BEHAVIOUR = new Set(["process", "function", "service", "event", "interaction", "work-package"]);
const ACTIVE = new Set(["role", "collaboration", "interface", "path", "business-actor", "application-component", "node", "device", "system-software", "communication-network", "equipment", "facility", "distribution-network"]);

/** An element's word without its pack and, for what every layer has, without its layer. */
function wordOf(kind: string): string {
  const word = (cardKindOf(kind) ?? kind).replace(/^archimate-/, "");
  const bare = word.replace(/^(business|application|technology|implementation)-/, "");
  return BEHAVIOUR.has(bare) || bare === "collaboration" || bare === "interface" || bare === "role" ? bare : word;
}

function aspectOf(word: string): Aspect | undefined {
  if (MOTIVATION.has(word)) return "motivation";
  if (STRATEGY.has(word)) return "strategy";
  if (PASSIVE.has(word)) return "passive";
  if (BEHAVIOUR.has(word)) return "behaviour";
  return ACTIVE.has(word) ? "active" : undefined;
}

const MADE = new Set(["artifact", "material"]);
const KIN: ReadonlyArray<ReadonlySet<string>> = [new Set(["contract", "business-object"]), new Set(["constraint", "requirement"]), new Set(["node", "device", "system-software"])];

/** Whether the standard may let a relationship run from one kind of element to another. */
export function archimateAllows(relation: string, fromKind: string, toKind: string): boolean {
  const [a, b] = [wordOf(fromKind), wordOf(toKind)];
  const [from, to] = [aspectOf(a), aspectOf(b)];
  if (!from || !to) return true;
  switch (relation.replace(/^archimate-/, "")) {
    case "composition":
    case "aggregation":
      return from === to;
    case "specialization":
      return a === b || KIN.some((kin) => kin.has(a) && kin.has(b));
    case "assignment":
      if (from === "strategy") return a === "resource" && to === "strategy";
      return from === "active" && (to === "active" || to === "behaviour" || MADE.has(b) || b === "stakeholder");
    case "access":
      return (from === "active" || from === "behaviour") && to === "passive";
    case "serving":
    case "triggering":
    case "flow":
      if (from === "strategy" || to === "strategy") return from === to;
      return (from === "active" || from === "behaviour") && (to === "active" || to === "behaviour");
    case "influence":
      return to === "motivation";
    case "realization":
      if (to === "motivation") return true;
      if (from === "motivation" || (from === "strategy" && to !== "strategy")) return false;
      if (from === "passive" && to !== "passive") return MADE.has(a);
      return to !== "passive" || from === "passive" || MADE.has(b);
    default:
      return true;
  }
}

/**
 * What to name instead. `archimateAllows` lets a realization pass wherever the
 * standard may have a reason for one; only the ones it is known for are offered.
 */
function worthOffering(relation: string, fromKind: string, toKind: string): boolean {
  if (!archimateAllows(relation, fromKind, toKind)) return false;
  const [a, b] = [wordOf(fromKind), wordOf(toKind)];
  return relation !== "archimate-realization" || aspectOf(b) === "motivation" || b === "service" || MADE.has(a) || (aspectOf(a) === "passive" && aspectOf(b) === "passive") || aspectOf(b) === "strategy";
}

const RELATIONS = ["composition", "aggregation", "assignment", "realization", "serving", "access", "influence", "triggering", "flow", "specialization"].map((r) => `archimate-${r}`);

export function archimateLintRules(): Record<string, LintRuleDef> {
  const called = (kind: string) => methodOfKind(kind)?.kinds.find((k) => k.id === (cardKindOf(kind) ?? kind))?.label.toLowerCase() ?? kind;
  const a = (word: string) => `${/^[aeiou]/.test(word) ? "an" : "a"} ${word}`;
  return {
    "archimate-relation": {
      label: "Relationship these elements can't have",
      description: "ArchiMate: each relationship runs between certain kinds of element. Only what no reading of the standard allows is reported.",
      severity: "warning",
      check(t) {
        if (!t.edges.some((e) => e.relation?.startsWith("archimate-"))) return [];
        const byId = nodesById(t);
        return t.edges.flatMap((e) => {
          const [from, to] = [byId.get(e.source), byId.get(e.target)];
          if (!e.relation?.startsWith("archimate-") || !from || !to || lintIgnored(from, "archimate-relation") || lintIgnored(to, "archimate-relation")) return [];
          const [k1, k2] = [from.kind as string, to.kind as string];
          if (archimateAllows(e.relation, k1, k2)) return [];
          const can = RELATIONS.filter((r) => worthOffering(r, k1, k2)).map((r) => METHOD_RELATION_KINDS[r]!.label.toLowerCase());
          const round = archimateAllows(e.relation, k2, k1);
          const relation = METHOD_RELATION_KINDS[e.relation]?.label.toLowerCase() ?? e.relation;
          return [
            {
              message: `${nameOf(from)} → ${nameOf(to)}: ArchiMate has no ${relation} from ${a(called(k1))} to ${a(called(k2))}${round ? ", only the other way round" : ""}. From one to the other it has ${[...can, "association"].join(", ")}`,
              nodeIds: [from.id, to.id],
              edgeIds: [e.id],
              ...(round ? { fix: turnedRound(e, "Turn it round") } : {}),
            },
          ];
        });
      },
    },
  };
}
