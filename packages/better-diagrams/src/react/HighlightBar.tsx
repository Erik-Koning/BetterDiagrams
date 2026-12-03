/**
 * HighlightBar.tsx — the strip that says what is lighting or dimming the canvas.
 *
 * A dozen things can change which boxes stand out: a lit path, the routes
 * between the pins, a shown or followed reference, key coverage, key usage,
 * a neighbourhood, an impact, a lineage trace, one person's focus, a task or
 * tag filter. Each has its own way in, and — before this strip — its own
 * place to say so: a count on a toolbar button, a legend the host may have
 * turned off, a sidebar, or nowhere at all. A reader who came back to a
 * half-dimmed canvas had to work out which of them it was before they could
 * leave it.
 *
 * So there is one place. While any of them is on, the strip names each one
 * as a chip with its own way off, and offers the way out of all of them —
 * the same thing `Esc` does once the panels and the selection are settled.
 * Pure presentational: what is on is the studio's view state.
 *
 * Only what STAYS on is listed. A row hovered in a panel lights the canvas
 * for as long as the pointer is there and needs no way out; listing it would
 * make the strip, and the canvas under it, jump on every pointer move.
 */
import type { CSSProperties } from "react";

/** One thing lighting or dimming the canvas. */
export interface HighlightItem {
  /** Stable per kind (and per path, for lit paths) — the React key. */
  id: string;
  /** What the chip says: "Path: Checkout", "Paths between Users and Orders". */
  label: string;
  /** The longer story, as the chip's tooltip. */
  hint?: string;
  /** The colour the canvas draws it in — a lit path's glow, a person's swatch. */
  color?: string;
  /** Turn this one off. */
  onClear: () => void;
}

export interface HighlightBarProps {
  items: readonly HighlightItem[];
  /** Turn every one of them off — what `Esc` comes to. */
  onClearAll: () => void;
}

export function HighlightBar({ items, onClearAll }: HighlightBarProps) {
  if (!items.length) return null;
  return (
    <div className="as-pinstrip as-highlightbar" role="toolbar" aria-label="Highlighting">
      <span className="as-pinstrip__caption" title="What is lit or kept bright on the canvas — everything else steps back">
        Highlighting
      </span>
      <div className="as-pinstrip__chips">
        {items.map((item) => (
          <span key={item.id} className="as-pinstrip__chip" data-highlight={item.id}>
            <span className="as-chip as-chip--on as-pinstrip__jump as-highlightbar__label" title={item.hint ?? item.label}>
              {item.color ? (
                <span className="as-legend__swatch" style={{ "--as-legend-color": item.color } as CSSProperties} />
              ) : null}
              <span className="as-highlightbar__text">{item.label}</span>
            </span>
            <button
              type="button"
              className="as-chip as-chip--on as-pinstrip__x"
              aria-label={`Stop highlighting: ${item.label}`}
              title="Stop highlighting this"
              onClick={item.onClear}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <button
        type="button"
        className="as-btn"
        title="Back to the plain diagram. Esc does the same once any open panel is closed and nothing is selected"
        onClick={onClearAll}
      >
        {items.length > 1 ? "Clear all" : "Clear"}
        <kbd className="as-highlightbar__kbd">Esc</kbd>
      </button>
    </div>
  );
}

/** "Users", "Users and Orders", "Users, Orders and 2 more" — a short list a chip can carry. */
export function nameList(names: readonly string[], max = 2): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length <= max) return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `${names.slice(0, max).join(", ")} and ${names.length - max} more`;
}
