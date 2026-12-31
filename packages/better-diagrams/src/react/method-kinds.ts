/**
 * method-kinds.ts — the visual half of the diagramming methods' packs.
 *
 * contract/methods.ts owns WHICH elements a method has and what the prompt
 * says; this maps the same ids to NodeKindDef visuals. An element's one colour
 * is given there, because it is part of the notation (an event storm's event
 * is orange); the fill under it and the ink on it are mixed from it here, the
 * way the built-in kinds' are chosen by hand. Registered as built-ins in
 * registry.ts, after the clouds' — always valid data, surfaced by relevance.
 */
import { METHOD_KIND_SHAPES, METHOD_PACKS, METHOD_PACK_IDS } from "../contract/methods";
import { frameKindOf } from "../contract/open-frames";
import type { NodeKindDef } from "./registry-types";

const channels = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

/** `hex` with `share` of it left and the rest `into`. */
function mix(hex: string, into: string, share: number): string {
  const [a, b] = [channels(hex), channels(into)];
  return `#${a.map((v, i) => Math.round(v * share + b[i]! * (1 - share)).toString(16).padStart(2, "0")).join("")}`;
}

/** Every pack kind keyed by id, ready to merge after the clouds'. */
export const METHOD_NODE_KINDS: Record<string, NodeKindDef> = Object.fromEntries(
  METHOD_PACK_IDS.flatMap((id) =>
    METHOD_PACKS[id].kinds.flatMap((kind): Array<[string, NodeKindDef]> => {
      const look = {
        fill: mix(kind.accent, "#0b1220", 0.2),
        accent: kind.accent,
        text: mix(kind.accent, "#ffffff", 0.35),
        icon: kind.icon ?? "none",
        method: id,
      };
      const card: NodeKindDef = {
        ...look,
        label: kind.label,
        ...(kind.shape ? { shape: kind.shape } : {}),
        ...(kind.record ? { record: true } : {}),
        ...(kind.solidIcon ? { solidIcon: true } : {}),
        ...(kind.quiet ? { quiet: true } : {}),
      };
      // The same element drawn open, with its parts in it.
      const frame = frameKindOf(kind.id);
      const outline = frame ? METHOD_KIND_SHAPES[frame] : undefined;
      return [
        [kind.id, card],
        ...(frame ? [[frame, { ...look, label: `${kind.label}, open`, container: true, frameOf: kind.id, ...(outline ? { shape: outline } : {}) }] as [string, NodeKindDef]] : []),
      ];
    }),
  ),
);

/** Pack order, each pack's kinds in its own order. */
export const METHOD_KIND_ORDER: string[] = Object.keys(METHOD_NODE_KINDS);
