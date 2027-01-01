/**
 * cloud-kinds.ts — the visual half of the cloud component packs.
 *
 * contract/cloud.ts owns WHICH components exist and what the prompt says;
 * this maps the same ids to NodeKindDef visuals: one palette per provider
 * (brand color on a dark fill, matching how the builtin kinds are styled),
 * its icon (`CLOUD_KIND_ICONS`), and the silhouette the contract gives the role
 * (`CLOUD_ROLE_SHAPES`). Registered as built-ins in registry.ts, after the
 * generic kinds — always valid data, surfaced in the UI by relevance.
 */
import {
  CLOUD_COMPONENTS,
  CLOUD_KIND_ICONS,
  CLOUD_PROVIDER_IDS,
  CLOUD_ROLE_SHAPES,
  type CloudProviderId,
} from "../contract/cloud";
import { frameKindOf } from "../contract/open-frames";
import type { IconName } from "../contract/schema";
import type { NodeKindDef } from "./registry-types";

/** Brand color on a dark fill — the same recipe the builtin kinds use. */
const PROVIDER_PALETTE: Record<CloudProviderId, { fill: string; accent: string; text: string }> = {
  aws: { fill: "#331f05", accent: "#ff9900", text: "#fed7aa" },
  azure: { fill: "#04223d", accent: "#2b9fe8", text: "#bfdbfe" },
  gcp: { fill: "#0a1f44", accent: "#4285f4", text: "#c7d7fd" },
};

function buildCloudKinds(): { kinds: Record<string, NodeKindDef>; order: string[] } {
  const kinds: Record<string, NodeKindDef> = {};
  const order: string[] = [];
  for (const provider of CLOUD_PROVIDER_IDS) {
    const palette = PROVIDER_PALETTE[provider];
    for (const component of CLOUD_COMPONENTS[provider]) {
      const look = { ...palette, icon: CLOUD_KIND_ICONS[component.id] as IconName, provider };
      kinds[component.id] = {
        label: component.label,
        ...look,
        ...(CLOUD_ROLE_SHAPES[component.role] ? { shape: CLOUD_ROLE_SHAPES[component.role] } : {}),
      };
      order.push(component.id);
      // A network or a cluster, drawn round what runs in it.
      const frame = frameKindOf(component.id);
      if (frame) {
        kinds[frame] = { ...look, label: `${component.label}, open`, container: true, frameOf: component.id };
        order.push(frame);
      }
    }
  }
  return { kinds, order };
}

const built = buildCloudKinds();

/** All cloud kinds keyed by id, ready to merge after BUILTIN_NODE_KINDS. */
export const CLOUD_NODE_KINDS: Record<string, NodeKindDef> = built.kinds;

/** Pack order: aws, then azure, then gcp — appended after the builtin order. */
export const CLOUD_KIND_ORDER: string[] = built.order;
