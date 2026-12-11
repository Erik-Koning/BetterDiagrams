/**
 * rule-style.ts — what a style rule's resolved look means on the canvas.
 *
 * The rules themselves live in `contract/style-rules.ts` and only ever
 * produce checked values (hex colours, clamped numbers, words from a list).
 * This turns one node's or line's resolved look into the custom properties
 * and classes the stylesheet draws from — every property an inline CSS
 * variable on the element it styles, so a rule can reach nothing else.
 */
import type { CSSProperties } from "react";
import type { ResolvedEdgeStyle, ResolvedNodeStyle, StyleRuleMatches } from "../contract/style-rules";
import { DEFAULT_RULE_FILL_OPACITY } from "../contract/style-rules";
import { EDGE_DASH } from "../contract/schema";

/**
 * A string that changes exactly when what the rules decide changes — what
 * the studio holds its matches by, so a drag (which re-derives the document
 * every frame) doesn't hand every card a new map.
 */
export function styleMatchesKey(m: StyleRuleMatches): string {
  if (!m.nodes.size && !m.edges.size && !m.rules.length) return "";
  return JSON.stringify([[...m.nodes], [...m.edges], [...m.counts], m.rules]);
}

/** The custom properties a node card draws its rule look from. */
export function nodeRuleVars(s: ResolvedNodeStyle | undefined): CSSProperties {
  if (!s) return {};
  const vars: Record<string, string | number> = {};
  if (s.accent) vars["--as-node-accent"] = s.accent;
  if (s.fill) {
    const strength = s.fillOpacity ?? DEFAULT_RULE_FILL_OPACITY;
    vars["--as-rule-fill"] = s.fill;
    // Twice: a percentage for the card's colour-mix, a number for a shape's fill-opacity.
    vars["--as-rule-fill-mix"] = `${Math.round(strength * 100)}%`;
    vars["--as-rule-fill-alpha"] = strength;
  }
  if (s.border) vars["--as-rule-border"] = s.border;
  if (s.borderStyle) vars["--as-rule-border-style"] = s.borderStyle === "none" ? "solid" : s.borderStyle;
  if (s.borderWidth !== undefined) vars["--as-rule-border-width"] = `${s.borderWidth}px`;
  if (s.ring) vars["--as-rule-ring"] = s.ring;
  if (s.text) vars["--as-rule-text"] = s.text;
  // A variable, not `opacity` inline: an inline value would outrank the
  // stylesheet's hover and selection, which bring a faded card back.
  if (s.opacity !== undefined) vars["--as-rule-dim"] = s.opacity;
  return vars as CSSProperties;
}

/** The classes that switch those properties on — each only when its property is set. */
export function nodeRuleClasses(s: ResolvedNodeStyle | undefined): string[] {
  if (!s) return [];
  return [
    "as-node--ruled",
    s.fill ? "as-node--rule-fill" : "",
    s.border || s.borderStyle || s.borderWidth !== undefined ? "as-node--rule-border" : "",
    s.borderStyle === "none" ? "as-node--rule-borderless" : "",
    s.borderStyle === "dashed" || s.borderStyle === "dotted" ? `as-node--rule-${s.borderStyle}` : "",
    s.ring ? "as-node--rule-ring" : "",
    s.ring && s.pulse ? "as-node--rule-pulse" : "",
    s.text ? "as-node--rule-text" : "",
    s.opacity !== undefined ? "as-node--rule-faded" : "",
    s.strike ? "as-node--rule-strike" : "",
  ].filter(Boolean);
}

/**
 * A frame's rule look, as overrides of the variables `.as-group` already
 * draws from: the ink, the wash, the outline's style and width. A ring, a
 * fade and the name's colour ride the same variables a card's do.
 */
export function groupRuleVars(s: ResolvedNodeStyle | undefined): CSSProperties {
  if (!s) return {};
  const vars: Record<string, string | number> = {};
  if (s.accent) vars["--as-node-accent"] = s.accent;
  const ink = s.border ?? s.accent;
  if (ink) vars["--as-group-ink"] = ink;
  if (s.fill) {
    vars["--as-group-fill"] = `color-mix(in srgb, ${s.fill} ${Math.round((s.fillOpacity ?? DEFAULT_RULE_FILL_OPACITY) * 100)}%, transparent)`;
  }
  if (s.borderStyle === "none") vars["--as-group-border-width"] = "0";
  else {
    if (s.borderStyle) vars["--as-group-outline"] = s.borderStyle;
    if (s.borderWidth !== undefined) vars["--as-group-border-width"] = `${s.borderWidth}px`;
  }
  if (s.ring) vars["--as-rule-ring"] = s.ring;
  if (s.text) vars["--as-rule-text"] = s.text;
  if (s.opacity !== undefined) vars["--as-rule-dim"] = s.opacity;
  return vars as CSSProperties;
}

/** The classes a frame wears for its rules. */
export function groupRuleClasses(s: ResolvedNodeStyle | undefined): string {
  if (!s) return "";
  return [
    " as-group--ruled",
    s.ring ? " as-node--rule-ring" : "",
    s.ring && s.pulse ? " as-node--rule-pulse" : "",
    s.text ? " as-node--rule-text" : "",
    s.opacity !== undefined ? " as-group--rule-faded" : "",
    s.strike ? " as-node--rule-strike" : "",
  ].join("");
}

/** How a line's stroke changes under its rules: inline, so it outranks the palette classes. */
export function edgeRuleStroke(s: ResolvedEdgeStyle | undefined): {
  color?: string;
  dash?: string;
  width?: number;
  opacity?: number;
  animated: boolean;
} {
  if (!s) return { animated: false };
  return {
    ...(s.color ? { color: s.color } : {}),
    ...(s.style ? { dash: EDGE_DASH[s.style].join(" ") || "none" } : {}),
    ...(s.width !== undefined ? { width: s.width } : {}),
    ...(s.opacity !== undefined ? { opacity: s.opacity } : {}),
    animated: !!s.animated,
  };
}
