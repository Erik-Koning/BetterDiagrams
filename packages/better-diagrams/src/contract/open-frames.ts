/**
 * open-frames.ts — the kinds that can be drawn open.
 *
 * What is inside a box is a level of its own, one click down. A `group` is
 * the other way to say it: its children are drawn inside its frame. For most
 * boxes that is a choice of what the box IS, but some notations draw the same
 * element both ways: a UML node with its artifacts in it, a package, a block
 * with its parts, an application component with its functions, a state with
 * states of its own. Each of those
 * kinds has a frame of its own, the same element drawn open:
 *
 *     uml-node  ⇄  uml-node-frame
 *
 * A frame is a kind, as `group` and `lane` are (`CONTAINER_KINDS`), so every
 * layout, check and export knows what to do with one. What is inside is the
 * same boxes with the same `parentId` either way: opening and closing change
 * the parent's kind and where things stand, and nothing else (`nesting.ts`).
 *
 * Zero dependencies, and small: the exported page's bundle carries it.
 */

const LAYERED = ["process", "function", "service", "event", "collaboration", "interaction"];

/** Every kind that has a frame of its own. */
export const OPENING_KINDS: readonly string[] = /* @__PURE__ */ (() => [
  "state",
  "bpmn-subprocess",
  "uml-component",
  "uml-package",
  "uml-node",
  "sysml-block",
  ...[
    ...["stakeholder", "driver", "assessment", "goal", "outcome", "principle", "requirement", "constraint", "meaning", "value"],
    ...["resource", "capability", "value-stream", "course-of-action"],
    ...["role", "collaboration", "process", "function", "service", "event", "path", "location"],
    ...["business-actor", "business-role", "business-interface", "business-object", "contract", "representation", "product"],
    ...["application-component", "application-interface", "data-object"],
    ...["node", "device", "system-software", "technology-interface", "communication-network", "artifact"],
    ...["equipment", "facility", "distribution-network", "material"],
    ...["work-package", "deliverable", "implementation-event", "plateau", "gap"],
    ...["business", "application", "technology"].flatMap((layer) => LAYERED.map((what) => `${layer}-${what}`)),
  ].map((id) => `archimate-${id}`),
  // A network or a cluster, round what runs in it.
  ...["aws-vpc", "aws-subnet", "aws-eks", "aws-ecs"],
  ...["azure-vnet", "azure-subnet", "azure-aks", "azure-container-apps"],
  ...["gcp-vpc", "gcp-subnet", "gcp-gke"],
])();

const SUFFIX = "-frame";

/** The frame of every kind that has one of its own. */
export const OWN_FRAME_KINDS: readonly string[] = /* @__PURE__ */ OPENING_KINDS.map((kind) => `${kind}${SUFFIX}`);

/** The frame a kind is drawn as when it is open, if it has one of its own. */
export function frameKindOf(kind: string): string | undefined {
  return OPENING_KINDS.includes(kind) ? `${kind}${SUFFIX}` : undefined;
}

/** The outline a frame has when the document doesn't say: an element's own is solid, a group's dashed. */
export const defaultFrameOutline = (kind: string): "solid" | "dashed" => (cardKindOf(kind) || kind === "chart" ? "solid" : "dashed");

/** What an open frame's name is preceded by, where its outline doesn't say what it is: SysML's «block». */
export function frameKeyword(kind: string): string {
  return kind === "sysml-block-frame" ? "«block»" : "";
}

/** The kind an open frame is when it is closed; undefined for a frame that is nothing but a frame. */
export function cardKindOf(kind: string): string | undefined {
  return OWN_FRAME_KINDS.includes(kind) ? kind.slice(0, -SUFFIX.length) : undefined;
}
