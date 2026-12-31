/**
 * chrome.tsx — the shared editor chrome.
 *
 * Both editors (ArchitectureStudio and SequenceStudio) speak the same UI
 * language: toolbar dropdowns with one open-menu slot, a floating inspector
 * bar of captioned sections, and the corner version-tag chip. These live here
 * so the two stay pixel-identical without either importing the other.
 */
import { daysText, slipText } from "../contract/tasks";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { EDGE_COLOR_HEX, EDGE_DASH, VERSION_TAG_POSITIONS, type EdgeColor, type EdgeStyle, type VersionTagPosition } from "../contract/schema";
import type { NodeShape } from "../contract/shapes";
import { silhouettePath } from "./shapes";
import { edgeHeadPath, endGlyphInset } from "../contract/geometry";
import { endBadgeSwatch, type EndBadge } from "../contract/line-ends";
import type { RelationKindDef } from "../contract/relations";
import type { StyleLegendEntry } from "../contract/style-rules";
import { EndBadgeMark } from "./edges";
import { SvgIcon } from "./icons";
import { UiIcon, type UiIconName } from "./ui-icons";
import { isMac } from "./keys";
import {
  TIMELINE_FUTURE_MODES,
  dateToDay,
  dayToDate,
  formatDiagramDate,
  nearestStop,
  normalizeDate,
  type DiagramDate,
  type Timeline,
  type TimelineFutureMode,
} from "../contract/timeline";

/**
 * The BetterDiagrams mark — the repo's logo.svg redrawn in the editor's own
 * tokens: two nodes on the left converging along horizontal-tangent splines
 * into one vertically-centred node on the right, everything straddling a
 * rounded frame and clipping at its perimeter. Inline SVG rather than an
 * <img> so it recolours with the active theme; each token carries the dark
 * default as a fallback so the mark also renders outside `.as-root` (a host
 * page header, say). Strokes are a touch heavier than the standalone logo so
 * the mark still reads at toolbar size.
 */
export function BrandMark({ className }: { className?: string }) {
  // Two marks render per page (host chrome + welcome modal); the clip id must
  // not collide or one silently clips with the other's geometry.
  const clipId = `${useId()}-frame`;
  const accent = "var(--as-accent, #38bdf8)";
  const node = "var(--as-surface, #0b1220)";
  return (
    <svg className={className} viewBox="0 0 256 256" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={clipId}>
          <rect x="0" y="0" width="256" height="256" rx="58" />
        </clipPath>
      </defs>
      <rect x="0" y="0" width="256" height="256" rx="58" fill="var(--as-surface-2, #1e293b)" />
      <g clipPath={`url(#${clipId})`}>
        {/* Splines: horizontal tangents at both ends, like the canvas edges. */}
        <path
          d="M 68 76 C 128 76 128 121 190 121"
          fill="none"
          stroke={accent}
          strokeWidth="10"
          strokeLinecap="round"
        />
        <path
          d="M 68 180 C 128 180 128 135 190 135"
          fill="none"
          stroke={accent}
          strokeWidth="10"
          strokeLinecap="round"
        />
        {/* Left nodes: a vertical pair, slightly past the left perimeter. */}
        <rect x="-18" y="48" width="86" height="56" rx="14" fill={node} stroke={accent} strokeWidth="10" />
        <rect x="-18" y="152" width="86" height="56" rx="14" fill={node} stroke={accent} strokeWidth="10" />
        {/* Right node: vertically centred, slightly past the right perimeter. */}
        <rect x="188" y="100" width="86" height="56" rx="14" fill={node} stroke={accent} strokeWidth="10" />
      </g>
      {/* The frame outline sits on top, so the cut nodes end cleanly under it. */}
      <rect x="4" y="4" width="248" height="248" rx="54" fill="none" stroke="var(--as-border, #334155)" strokeWidth="8" />
    </svg>
  );
}

/**
 * The one toolbar dropdown. Every menu — Insert, Arrange, View, Export — is
 * this component, so they all share the same button styling, aria wiring,
 * and (via the parent's single `openMenu` slot + document listener) the same
 * open-one-close-the-rest and click-outside behaviour.
 *
 * A host adding its own menu through `toolbarExtras` gets the same look and
 * arrow keys; opening and closing it — on a click outside, on Escape — is
 * the host's, as `open` and `onToggle` are.
 */
export function ToolbarMenu({
  label,
  icon,
  title,
  active = false,
  open,
  onToggle,
  menuClassName,
  children,
}: {
  label: string;
  /**
   * An optional leading icon. Only worth spending where it carries something
   * the label cannot — the Checks menu swaps a shield for a warning triangle
   * to say, without being opened, whether the document is clean.
   */
  icon?: UiIconName;
  title?: string;
  /** Highlight the button even while closed (an active filter, say). */
  active?: boolean;
  open: boolean;
  onToggle: () => void;
  menuClassName?: string;
  children: ReactNode;
}) {
  const menuRef = useRef<HTMLDivElement>(null);

  /**
   * The arrow-key model a `role="menu"` promises.
   *
   * Announcing a menu and then answering only Tab is the worst of both: a
   * screen-reader user is told to expect Arrow/Home/End, and a sighted
   * keyboard user has to Tab through every row of every menu to reach the
   * toolbar button after it.
   */
  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => menuKeyNav(menuRef, event);

  // Opening moves focus to the first row, so the arrows have somewhere to go.
  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>(MENU_ITEM)?.focus({ preventScroll: true });
  }, [open]);

  /**
   * As tall as the editor has room for below the button, where the stylesheet
   * alone can only guess (340px, so a short embed doesn't clip its last rows).
   * In a full window that guess hid most of the Arrange menu, Directed flow
   * and its choices included, behind a scroll nobody knew to try. Measured as
   * the menu opens; with no layout to measure (a test's DOM) the guess stands.
   */
  const [room, setRoom] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!open) {
      setRoom(null);
      return;
    }
    const menu = menuRef.current;
    const editor = menu?.closest(".as-root")?.getBoundingClientRect();
    const top = menu?.getBoundingClientRect().top ?? 0;
    if (!editor || editor.height <= 0) return;
    const bottom = Math.min(editor.bottom, window.innerHeight);
    setRoom(Math.max(160, Math.floor(bottom - top - 8)));
  }, [open]);

  return (
    <div className="as-menu-wrap">
      <button
        type="button"
        className={`as-btn${active || open ? " as-btn--on" : ""}`}
        onClick={onToggle}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" || open) return;
          event.preventDefault();
          onToggle();
        }}
        aria-expanded={open}
        aria-haspopup="menu"
        title={title}
      >
        {icon ? <UiIcon name={icon} size={14} /> : null}
        {label}
        <UiIcon name="chevronDown" size={13} className="as-btn__caret" />
      </button>
      {open ? (
        <div
          ref={menuRef}
          className={`as-menu${menuClassName ? ` ${menuClassName}` : ""}`}
          role="menu"
          style={room === null ? undefined : { maxHeight: room }}
          onKeyDown={onMenuKeyDown}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

/** The rows arrow keys walk: real menu items and the checkboxes among them. */
const MENU_ITEM = '[role="menuitem"], .as-menu__item, .as-menu__check input';

/** Shared by every dropdown here, so they all answer the arrows alike. */
function menuKeyNav(
  menuRef: { current: HTMLDivElement | null },
  event: React.KeyboardEvent<HTMLDivElement>,
) {
  // A control inside the menu that uses these keys keeps them: the arrows
  // step the Arrange menu's Priority slider and change its Method, and
  // walking to the next row from under them jumped focus out of the control
  // mid-adjustment. The menu's own tick boxes and radios are rows, and walk.
  const target = event.target as HTMLElement;
  if (target.tagName === "SELECT" || target.tagName === "TEXTAREA") return;
  if (target.tagName === "INPUT" && !["checkbox", "radio"].includes((target as HTMLInputElement).type)) return;
  const items = [...(menuRef.current?.querySelectorAll<HTMLElement>(MENU_ITEM) ?? [])].filter(
    (el) => !el.hasAttribute("disabled"),
  );
  if (!items.length) return;
  const at = items.indexOf(document.activeElement as HTMLElement);
  const go = (i: number) => {
    event.preventDefault();
    items[(i + items.length) % items.length]?.focus();
  };
  if (event.key === "ArrowDown") go(at + 1);
  else if (event.key === "ArrowUp") go(at <= 0 ? items.length - 1 : at - 1);
  else if (event.key === "Home") go(0);
  else if (event.key === "End") go(items.length - 1);
}

/**
 * A canvas tool — what a press and a drag on the canvas MEAN.
 *
 * Three modes rather than one overloaded gesture: the arrow you already had,
 * a dedicated rubber band, and a hand. Each is a whole gesture vocabulary, so
 * they live in a tray rather than as three more buttons on an already busy bar.
 */
export type CanvasTool = "cursor" | "select" | "pan";

export interface CanvasToolDef {
  id: CanvasTool;
  label: string;
  hint: string;
  /** The single key that picks it, shown on the row and owned by the studio. */
  shortcut: string;
  paths: readonly string[];
}

export const CANVAS_TOOLS: readonly CanvasToolDef[] = [
  {
    id: "cursor",
    label: "Cursor",
    hint: "Click to select, drag a box to move it · ⇧ or ⌘ adds to the selection",
    shortcut: "V",
    paths: ["M5 3l14 7-6.2 1.8L11 18z"],
  },
  {
    id: "select",
    label: "Select",
    hint: "Drag anywhere — over the boxes too — to highlight · ⇧ or ⌘ adds to the selection",
    shortcut: "M",
    paths: [
      "M3 8V6a3 3 0 0 1 3-3h2",
      "M16 3h2a3 3 0 0 1 3 3v2",
      "M21 16v2a3 3 0 0 1-3 3h-2",
      "M8 21H6a3 3 0 0 1-3-3v-2",
      "M11 3h2",
      "M11 21h2",
      "M3 11v2",
      "M21 11v2",
    ],
  },
  {
    id: "pan",
    label: "Pan",
    hint: "Drag to move the canvas — nothing on it can be moved by accident",
    shortcut: "H",
    paths: [
      "M12 3v18",
      "M3 12h18",
      "M9 6l3-3 3 3",
      "M9 18l3 3 3-3",
      "M6 9l-3 3 3 3",
      "M18 9l3 3-3 3",
    ],
  },
];

/**
 * The tool tray. Opens on hover, unlike every other menu on the bar.
 *
 * A tool is picked mid-gesture — you reach for the rubber band because of what
 * is in front of you right now — and a click-to-open, click-to-pick tray puts
 * two presses in the way of a mode switch that should cost one. Hovering opens
 * it; the click that picks a tool is the only one the user has to spend.
 *
 * Hover is a mouse affordance only: a tap synthesises `pointerenter` on the
 * very control it is about to press, which would open the tray under the
 * finger. Touch, pen and the keyboard get the ordinary click/Arrow-down open.
 */
export function ToolPicker({
  tools = CANVAS_TOOLS,
  active,
  open,
  onOpenChange,
  onSelect,
}: {
  tools?: readonly CanvasToolDef[];
  active: CanvasTool;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (tool: CanvasTool) => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const grace = useRef(0);
  /** Hover must not steal focus; a deliberate open must hand it to the list. */
  const focusOnOpen = useRef(false);
  const current = tools.find((tool) => tool.id === active) ?? tools[0]!;

  const cancelGrace = () => {
    if (grace.current) window.clearTimeout(grace.current);
    grace.current = 0;
  };
  useEffect(() => cancelGrace, []);

  useEffect(() => {
    if (!open || !focusOnOpen.current) return;
    menuRef.current?.querySelector<HTMLElement>(MENU_ITEM)?.focus({ preventScroll: true });
  }, [open]);

  // A press anywhere else closes it. Deliberately NOT the shared dismiss
  // effect the other dropdowns use: that one eats the press when it lands on
  // the canvas, and a tray that opened by itself on the way past must never
  // cost the user the click they were actually going for.
  useEffect(() => {
    if (!open) return;
    const onDown = (event: Event) => {
      if ((event.target as HTMLElement | null)?.closest(".as-toolpicker")) return;
      cancelGrace();
      onOpenChange(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open, onOpenChange]);

  return (
    <div
      className="as-toolpicker"
      onPointerEnter={(event) => {
        if (event.pointerType !== "mouse") return;
        cancelGrace();
        focusOnOpen.current = false;
        onOpenChange(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== "mouse") return;
        cancelGrace();
        // The button and the tray below it are two boxes with a gap between
        // them; a pointer crossing that gap must not close what it is
        // travelling towards.
        grace.current = window.setTimeout(() => onOpenChange(false), 180);
      }}
    >
      <button
        type="button"
        className={`as-btn as-btn--tool${open || active !== "cursor" ? " as-btn--on" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title={`${current.label} — ${current.hint} (${current.shortcut})`}
        onClick={() => {
          cancelGrace();
          focusOnOpen.current = true;
          onOpenChange(!open);
        }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" || open) return;
          event.preventDefault();
          focusOnOpen.current = true;
          onOpenChange(true);
        }}
      >
        <SvgIcon paths={current.paths} size={15} />
        {current.label}
        <UiIcon name="chevronDown" size={13} className="as-btn__caret" />
      </button>
      {open ? (
        <div
          ref={menuRef}
          className="as-menu as-menu--left as-menu--tools"
          role="menu"
          aria-label="Canvas tools"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              cancelGrace();
              onOpenChange(false);
              return;
            }
            menuKeyNav(menuRef, event);
          }}
        >
          {tools.map((tool) => (
            <button
              key={tool.id}
              type="button"
              role="menuitemradio"
              aria-checked={tool.id === active}
              className={`as-menu__item as-tool${tool.id === active ? " as-tool--on" : ""}`}
              onClick={() => {
                cancelGrace();
                onSelect(tool.id);
                onOpenChange(false);
              }}
            >
              <SvgIcon paths={tool.paths} size={17} className="as-tool__icon" />
              <span className="as-tool__text">
                <span className="as-menu__label">{tool.label}</span>
                <span className="as-menu__hint">{tool.hint}</span>
              </span>
              <kbd className="as-tool__key">{tool.shortcut}</kbd>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The revision notice pinned in a canvas corner. Document data, not view
 * state — it saves with the diagram and appears in exports. Click to edit
 * the label or move it to another corner; clearing the label removes it.
 */
export function VersionTagChip({
  tag,
  position,
  readOnly,
  onCommit,
  autoEdit,
  onAutoEditHandled,
}: {
  tag: string;
  position: VersionTagPosition;
  readOnly: boolean;
  onCommit: (patch: { versionTag?: string; versionTagPosition?: VersionTagPosition }) => void;
  /**
   * Open straight into the editor. "Set version tag…" creates the tag and
   * hands it here rather than leaving a placeholder in a corner for the user
   * to find — the ellipsis promises somewhere to type.
   */
  autoEdit?: boolean;
  onAutoEditHandled?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(tag);
  useEffect(() => setDraft(tag), [tag]);
  useEffect(() => {
    if (!autoEdit || readOnly) return;
    setEditing(true);
    onAutoEditHandled?.();
  }, [autoEdit, readOnly, onAutoEditHandled]);

  if (!editing || readOnly) {
    return (
      <button
        type="button"
        className={`as-version-tag${readOnly ? " as-version-tag--static" : ""}`}
        onClick={readOnly ? undefined : () => setEditing(true)}
        title={readOnly ? undefined : "Edit the version tag"}
      >
        {tag}
      </button>
    );
  }
  const commit = () => {
    onCommit({ versionTag: draft.trim() || undefined });
    setEditing(false);
  };
  return (
    <span className="as-version-tag as-version-tag--editing">
      <input
        className="as-input as-version-tag__input"
        value={draft}
        autoFocus
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
          if (event.key === "Escape") {
            setDraft(tag);
            setEditing(false);
          }
          event.stopPropagation();
        }}
        aria-label="Version tag"
      />
      <select
        className="as-select as-version-tag__corner"
        value={position}
        onChange={(event) => onCommit({ versionTagPosition: event.target.value as VersionTagPosition })}
        aria-label="Version tag corner"
        title="Which corner the tag sits in"
      >
        {VERSION_TAG_POSITIONS.map((p) => (
          <option key={p} value={p}>
            {p}
          </option>
        ))}
      </select>
      <button type="button" className="as-btn as-btn--icon" onClick={commit} aria-label="Done editing version tag">
        <UiIcon name="check" />
      </button>
    </span>
  );
}

// ─── Dates ───────────────────────────────────────────────────────────────────

/**
 * The little outlined chip showing when an element lands.
 *
 * One component for every surface that carries a date — architecture nodes,
 * group labels, annotations, zone headers, sequence participants — so the
 * abbreviation rule ("Mar 14", and the year only once it stops being this
 * year) is decided in exactly one place. The `title` always spells the full
 * date out, because the abbreviation deliberately drops information.
 */
export function DateChip({
  date,
  start,
  inline = false,
  prefix,
  overdue = false,
  slip = 0,
  year,
}: {
  date?: DiagramDate;
  /** When a task's work starts: the chip reads as the range, start to `date`. */
  start?: DiagramDate;
  /** Flow beside a label instead of stacking under it. */
  inline?: boolean;
  /** Wording for the tooltip, e.g. "Due". Defaults to a bare date. */
  prefix?: string;
  /**
   * The date is past but the element hasn't become active — the one moment
   * this chip needs to be louder than grey. Compute with `isOverdue`.
   */
  overdue?: boolean;
  /** Days past the date it was agreed at (`dateSlip`), or before it; said after the date. */
  slip?: number;
  /** "never" where the year is said elsewhere and the chip has no room for it. The tooltip always has it. */
  year?: "auto" | "never";
}) {
  if (!date) return null;
  const full = formatDiagramDate(date, { year: "always" });
  const ranged = !!start && start <= date;
  const label = `${ranged ? `Starts ${formatDiagramDate(start, { year: "always" })} · ` : ""}${prefix ? `${prefix} ${full}` : full}`;
  const told = slip ? `${label} · ${daysText(slip)} ${slip > 0 ? "after" : "before"} the baseline` : label;
  return (
    <span
      className={`as-date${inline ? " as-date--inline" : ""}${overdue ? " as-date--overdue" : ""}`}
      title={overdue ? `${told} — overdue` : told}
    >
      {ranged ? `${formatDiagramDate(start, { year })} – ${formatDiagramDate(date, { year })}` : formatDiagramDate(date, { year })}
      {slip ? <span className={`as-date__slip${slip > 0 ? " as-date__slip--late" : ""}`}> {slipText(slip)}</span> : null}
    </span>
  );
}

/**
 * The timeline scrubber bar, shared by both editors.
 *
 * The cursor is a DATE, not a stop index — scrubbing is continuous over days,
 * so "what did this look like on the 20th of April" is answerable even though
 * nothing is dated then. The stops still matter: each gets a tick, and the
 * handle SNAPS to one whenever it comes within a few pixels, so landing
 * exactly on a real date stays effortless while the space between them stays
 * reachable.
 *
 * Snapping is specified in pixels and converted to days against the measured
 * track, so the pull feels identical whether the plan spans a month or a
 * decade — a fixed day threshold would be unusably sticky on one and useless
 * on the other.
 *
 * A real `<input type="range">` under a transparent layer does the dragging:
 * pointer capture, arrow keys, Home/End, and screen-reader announcement all
 * come free, and none of it has to be re-implemented.
 */

/** How close, in pixels, the handle must come to a stop before it snaps. */
const SNAP_PX = 11;
/** How close the pointer must come to a tick before it previews landing there. */
const HOVER_PX = 14;

export function TimelineScrubber({
  timeline,
  at,
  onScrub,
  futureMode,
  onFutureMode,
  futureCount,
  onExit,
  /** Shown in the hanging tab: new elements will be stamped with the cursor. */
  stampNotice,
}: {
  timeline: Timeline;
  /** The cursor. May sit between stops, or outside them entirely. */
  at: DiagramDate;
  onScrub: (date: DiagramDate) => void;
  futureMode: TimelineFutureMode;
  onFutureMode: (mode: TimelineFutureMode) => void;
  /** Elements still ahead of the cursor, for the "N ahead" readout. */
  futureCount: number;
  onExit: () => void;
  stampNotice?: boolean;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [hoverStop, setHoverStop] = useState<DiagramDate | null>(null);
  const [picking, setPicking] = useState(false);

  const stops = timeline.stops;
  const cursorDay = dateToDay(at);
  // The domain always contains the cursor: a date typed into the picker may
  // sit outside the plan entirely, and the handle still has to represent it.
  const minDay = Math.min(cursorDay, stops.length ? dateToDay(stops[0]) : cursorDay);
  const maxDay = Math.max(cursorDay, stops.length ? dateToDay(stops[stops.length - 1]) : cursorDay);
  const span = Math.max(1, maxDay - minDay);
  const percentOf = (day: number) => ((day - minDay) / span) * 100;

  /** Pixel threshold → days, measured against the track as it is right now. */
  const daysFor = (px: number) => {
    const width = trackRef.current?.offsetWidth ?? 0;
    return width > 0 ? (px * span) / width : 0;
  };

  const scrubTo = (day: number) => {
    const raw = dayToDate(day);
    onScrub(nearestStop(timeline, raw, daysFor(SNAP_PX)) ?? raw);
  };

  /** Step to the next real stop in a direction — what the arrows are for. */
  const stepStop = (direction: 1 | -1) => {
    const next =
      direction === 1
        ? stops.find((s) => dateToDay(s) > cursorDay)
        : [...stops].reverse().find((s) => dateToDay(s) < cursorDay);
    if (next) onScrub(next);
  };

  const prevStop = stops.some((s) => dateToDay(s) < cursorDay);
  const nextStop = stops.some((s) => dateToDay(s) > cursorDay);
  const onStop = stops.includes(at);

  return (
    <div className="as-timeline" role="group" aria-label="Timeline scrubber">
      <span className="as-timeline__caption">Timeline</span>

      <button
        type="button"
        className="as-btn as-btn--icon"
        onClick={() => stepStop(-1)}
        disabled={!prevStop}
        title="Previous dated point"
        aria-label="Previous dated point"
      >
        <UiIcon name="chevronLeft" />
      </button>

      <div
        className="as-timeline__track"
        ref={trackRef}
        onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (rect.width <= 0) return;
          const day = minDay + ((event.clientX - rect.left) / rect.width) * span;
          setHoverStop(nearestStop(timeline, dayToDate(day), daysFor(HOVER_PX)));
        }}
        onPointerLeave={() => setHoverStop(null)}
      >
        <div className="as-timeline__rail" />
        <div className="as-timeline__buffer" style={{ width: `${percentOf(cursorDay)}%` }} />
        {stops.map((stop) => (
          <div
            key={stop}
            className={`as-timeline__tick${dateToDay(stop) <= cursorDay ? " as-timeline__tick--past" : ""}${
              hoverStop === stop ? " as-timeline__tick--hot" : ""
            }`}
            style={{ left: `${percentOf(dateToDay(stop))}%` }}
            title={formatDiagramDate(stop, { year: "always" })}
          />
        ))}
        {/* Where the handle would land if released here. Its twin is the
            `--ghosting` class below, which fades the real handle so the two
            read as one move rather than two dots. */}
        {hoverStop && hoverStop !== at ? (
          <div
            className="as-timeline__ghostdot"
            style={{ left: `${percentOf(dateToDay(hoverStop))}%` }}
            aria-hidden="true"
          />
        ) : null}
        <input
          className={`as-timeline__range${hoverStop && hoverStop !== at ? " as-timeline__range--ghosting" : ""}`}
          type="range"
          min={minDay}
          max={maxDay}
          step={1}
          value={cursorDay}
          onChange={(event) => scrubTo(Number(event.target.value))}
          // The editors bind arrow keys globally; the slider must keep them.
          onKeyDown={(event) => event.stopPropagation()}
          aria-label="Scrub to a date"
          aria-valuetext={formatDiagramDate(at, { year: "always" })}
        />
      </div>

      {picking ? (
        <input
          className="as-input as-timeline__picker"
          type="date"
          value={at}
          autoFocus
          onChange={(event) => {
            const next = normalizeDate(event.target.value);
            if (next) onScrub(next);
          }}
          onBlur={() => setPicking(false)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === "Escape") setPicking(false);
            event.stopPropagation();
          }}
          aria-label="Jump to a date"
        />
      ) : (
        <button
          type="button"
          className={`as-timeline__date${onStop ? " as-timeline__date--onstop" : ""}`}
          onClick={() => setPicking(true)}
          title="Jump to a specific date"
        >
          {formatDiagramDate(at, { year: "always" })}
        </button>
      )}

      <button
        type="button"
        className="as-btn as-btn--icon"
        onClick={() => stepStop(1)}
        disabled={!nextStop}
        title="Next dated point"
        aria-label="Next dated point"
      >
        <UiIcon name="chevronRight" />
      </button>

      <span className="as-timeline__ahead">
        {futureCount === 0 ? "all here" : `${futureCount} ahead`}
      </span>

      <span className="as-zone__toggle" role="group" aria-label="How to treat later elements">
        {TIMELINE_FUTURE_MODES.map((mode) => (
          <button
            key={mode}
            type="button"
            className={`as-zone__seg${futureMode === mode ? " as-zone__seg--on" : ""}`}
            style={futureMode === mode ? { background: "var(--as-accent)" } : undefined}
            aria-pressed={futureMode === mode}
            onClick={() => onFutureMode(mode)}
            title={
              mode === "dim"
                ? "Show what is still to come, greyed out"
                : "Leave out everything that has not landed yet"
            }
          >
            {mode === "dim" ? "Ghost later" : "Hide later"}
          </button>
        ))}
      </span>

      <button type="button" className="as-btn" onClick={onExit}>
        Exit timeline
      </button>

      {/* Hangs off the bottom edge of the bar — rounded only where it leaves
          the bar, so it reads as part of it rather than a floating chip. */}
      {/* Visually informative, aurally decorative: the slider's aria-valuetext
          is the one announcer per scrub tick — this repeating the date (and
          the date button doing so too) made every drag a triple broadcast. */}
      {stampNotice ? (
        <span className="as-timeline__stamp">
          New elements dated {formatDiagramDate(at, { year: "always" })}
        </span>
      ) : null}
    </div>
  );
}

// ─── Files ───────────────────────────────────────────────────────────────────

/** One document in the host's workspace. The editor never stores these. */
export interface StudioFile {
  id: string;
  name: string;
  /** Badge shown in the menu — e.g. "arch" / "seq". The host decides. */
  kind?: string;
  /**
   * True when the document has nothing in it. Deleting an empty file happens
   * immediately; anything else asks first. Absent counts as NOT empty, so the
   * safe path (confirm) is the default when a host doesn't compute this.
   */
  empty?: boolean;
}

/**
 * Optional seed for `onFileCreate`. The "＋ New file" menu item passes nothing;
 * the welcome modal passes a name and (when JSON was inserted) a validated
 * document, so a host can create the file already filled in. Every field is
 * optional and the whole argument may be absent — zero-arg hosts keep working.
 */
export interface StudioFileInit {
  name?: string;
  /** "architecture" | "sequence" — absent means "same kind as the active file". */
  kind?: string;
  /** A validated template/sequence document to seed the file with. */
  doc?: unknown;
}

/**
 * The document's undo history, kept by the host rather than the editor: for
 * a host whose file already has an undo of its own (a code editor's text,
 * say), where the editor's history would be a second one over the same edits.
 * The host steps it and hands the editor the result as a new `value`.
 */
export interface HostHistory {
  /** Step the host's history back. The editor shows the result when `value` changes. */
  undo: () => void;
  /** Step it forward again. */
  redo: () => void;
  /** `false` disables the Undo button. Absent, it stays enabled: only the host knows. */
  canUndo?: boolean;
  /** `false` disables the Redo button. Absent, it stays enabled. */
  canRedo?: boolean;
}

/** The Import menu's word on Link a file on disk…, in both editors. */
export const LINK_FILE_HINT = "Edit a diagram .json where it lives: edits save to it, and its changes reload here";

/** …and on New file on disk…, its twin for a file that isn't there yet. */
export const NEW_FILE_HINT = "Make a diagram .json where it belongs and edit it there. Picking an existing one links it";

/**
 * Said after Open file… read a diagram in while the host also offers Link a
 * file on disk…: the two look alike, and only one edits the file.
 */
export const copyNote = (name: string): string =>
  `${name} was read in as a copy: edits here don't go back to it. To edit the file where it lives, use Import → Link a file on disk….`;

/** What an import says once it has landed: its toast, and any notes for the notes bar. */
export interface ImportReport {
  message: string;
  notes?: string[];
}

let importReport: (ImportReport & { until: number }) | null = null;

/**
 * Hand an import's report to the editor that mounts next. An import that
 * opens as a new file goes through `onFileCreate`, and a host that keys the
 * editor per file (the example app does) remounts it on the new file — the
 * editor that read the import is gone before its toast could show.
 * Time-boxed like the welcome latch, so it can't surface on a much later
 * mount.
 */
export function handOffImportReport(report: ImportReport): void {
  importReport = { ...report, until: Date.now() + 1000 };
}

/** The report handed off just now, if any — taken, so only one editor shows it. */
export function takeImportReport(): ImportReport | null {
  const report = importReport;
  importReport = null;
  return report && Date.now() < report.until ? { message: report.message, notes: report.notes } : null;
}

/** What an import couldn't bring, or brought another way, over the canvas until it is dismissed. */
export function ImportNotesBar({ notes, onDismiss }: { notes: readonly string[]; onDismiss: () => void }) {
  if (!notes.length) return null;
  return (
    <div className="as-errorbar as-errorbar--notes" role="status">
      <div className="as-errorbar__text">
        <strong>
          {notes.length} import note{notes.length === 1 ? "" : "s"}
        </strong>
        <ul className="as-errorbar__list">
          {notes.map((note, i) => (
            <li key={i}>{note}</li>
          ))}
        </ul>
      </div>
      <button type="button" className="as-btn as-btn--icon" onClick={onDismiss} aria-label="Dismiss import notes" title="Dismiss">
        <UiIcon name="close" size={13} />
      </button>
    </div>
  );
}

/**
 * A window-centred dialog over a dimmed canvas. Escape and a backdrop click
 * both dismiss, so nothing can trap the user behind it.
 */
export function Modal({
  title,
  onClose,
  children,
  cardClassName,
  hideTitle,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Extra class on the card — e.g. the welcome modal's wide variant. */
  cardClassName?: string;
  /** Skip the visible heading; `title` still labels the dialog for AT. */
  hideTitle?: boolean;
}) {
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // stopImmediatePropagation, not stopPropagation: two dialogs each
        // register one of these, and one Escape used to close both — so
        // dismissing the shortcuts sheet also threw away the welcome modal's
        // pasted JSON, and created a file on the way out.
        event.stopImmediatePropagation();
        event.stopPropagation();
        onClose();
        return;
      }
      // Keep Tab inside the dialog. `aria-modal` hides the page behind it
      // from assistive technology but does nothing to the tab ring, so
      // tabbing walked out into the toolbar under the dimmed backdrop —
      // where every control still worked.
      if (event.key !== "Tab") return;
      const card = cardRef.current;
      if (!card) return;
      const focusable = [...card.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => !el.hasAttribute("disabled") && el.tabIndex !== -1 && el.offsetParent !== null,
      );
      if (!focusable.length) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      if (event.shiftKey && (active === first || !card.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !card.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  // Focus lands in the dialog on open and goes back where it came from on
  // close. Without it a keyboard user had to Tab in from wherever they were,
  // and a screen reader announced nothing at all.
  useEffect(() => {
    const returnTo = document.activeElement as HTMLElement | null;
    const card = cardRef.current;
    const target =
      card?.querySelector<HTMLElement>("[autofocus]") ??
      card?.querySelector<HTMLElement>(FOCUSABLE) ??
      card;
    target?.focus({ preventScroll: true });
    return () => {
      if (returnTo && document.contains(returnTo)) returnTo.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div className="as-modal" onPointerDown={onClose}>
      <div
        ref={cardRef}
        className={`as-modal__card${cardClassName ? ` ${cardClassName}` : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {hideTitle ? null : <h2 className="as-modal__title">{title}</h2>}
        {children}
      </div>
    </div>
  );
}

/** What counts as a tab stop inside a dialog. */
const FOCUSABLE =
  'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/**
 * The `?` sheet: every binding the editor answers to, in one place.
 *
 * Written as data rather than markup so the same list can be asserted against
 * in tests — a shortcut that stops working should also stop being advertised.
 * `mod` renders as ⌘ on a Mac and Ctrl elsewhere, decided once here rather
 * than by each row.
 */
export type ShortcutGroup = {
  title: string;
  items: ReadonlyArray<[keys: string, description: string]>;
};

export const SHORTCUT_GROUPS: Record<"architecture" | "sequence", ReadonlyArray<ShortcutGroup>> = {
  architecture: [
    {
      title: "Essentials",
      items: [
        ["mod+Z", "Undo"],
        ["mod+⇧+Z / mod+Y", "Redo"],
        ["mod+S", "Save"],
        ["⇧+mod+S", "Save as… (when the host offers it)"],
        ["mod+A", "Select all"],
        ["F2 / Enter", "Rename the selection"],
        ["Double-click", "Open a box or group · edit a note, a line's words or a small icon's name"],
        ["Delete", "Delete selection (cascades into groups)"],
        ["Esc", "Close a panel · drop the selection · clear highlighting · leave a level"],
        ["?", "This sheet"],
      ],
    },
    {
      title: "Tools",
      items: [
        ["V", "Cursor — click to select, drag a box to move it"],
        ["M", "Select — drag anywhere to rubber-band"],
        ["H", "Pan — drag to move the canvas"],
        ["mod+click", "Add to the selection, or take out"],
        ["⇧+click", "Add it, and every one of its kind between the last click and this one"],
        ["⇧/mod+drag", "Rubber-band into the existing selection"],
      ],
    },
    {
      title: "Clipboard",
      items: [
        ["mod+C", "Copy"],
        ["mod+V", "Paste"],
        ["mod+X", "Cut"],
        ["mod+D", "Duplicate, keeping connections"],
        ["Alt+drag", "Drag a copy, leaving the original"],
      ],
    },
    {
      title: "Insert",
      items: [
        ["N", "Node"],
        ["G", "Group"],
        ["T", "Text note"],
        ["Z", "Zone"],
      ],
    },
    {
      title: "Mind maps, fishbones and organisation charts",
      items: [
        ["Tab", "Add a topic under the picked one"],
        ["Enter / ⇧+Enter", "Add one after it, or before it"],
        ["mod+Enter", "Put one over it"],
        ["⇧+Tab", "Move it out a level"],
        ["←↑→↓", "Walk the map"],
        ["Alt+↑ / Alt+↓", "Move it up or down among its neighbours (people: ← and → too)"],
        ["/", "Fold away what is under it, or show it"],
        ["Drag", "Onto a topic to go under it, between two to go there"],
        ["mod+V", "Paste an indented list as topics"],
      ],
    },
    {
      title: "Arrange",
      items: [
        ["←↑→↓", "Nudge 1px"],
        ["⇧+←↑→↓", "Nudge 10px"],
        ["mod+⇧+←↑→↓", "Align selection"],
        ["mod+G", "Group selection into a container"],
        ["mod+⇧+G", "Ungroup"],
        ["O", "Open a box in place, or close it again"],
        ["mod+⇧+L", "Lock / unlock"],
        ["mod+] / mod+[", "Zone forward / backward"],
        ["mod+⇧+] / mod+⇧+[", "Zone to front / to back"],
      ],
    },
    {
      title: "View",
      items: [
        ["mod+= / mod+-", "Zoom in / out"],
        ["mod+0", "Reset zoom"],
        ["⇧+1", "Zoom to fit"],
        ["⇧+2", "Zoom to selection"],
        ["mod+'", "Snap to grid"],
        ["mod+K", "Search (⇧Enter for the previous match)"],
        ["mod+⇧+K", "Edit the selected node's link"],
        ["mod+⇧+E", "Export PNG"],
        ["Space+drag", "Pan"],
      ],
    },
  ],
  // Sequence mode has no grouping, no zones and no free placement, so those
  // rows are absent rather than listed against a no-op.
  sequence: [
    {
      title: "Essentials",
      items: [
        ["mod+Z", "Undo"],
        ["mod+⇧+Z", "Redo"],
        ["mod+S", "Save"],
        ["⇧+mod+S", "Save as… (when the host offers it)"],
        ["mod+A", "Select all"],
        ["Delete", "Delete selection"],
        ["Esc", "Close panels"],
        ["?", "This sheet"],
      ],
    },
    {
      title: "Insert",
      items: [
        ["N", "Participant"],
        ["A", "Actor"],
        ["M", "Message"],
        ["R", "Reference to another sequence"],
        ["T", "Note"],
      ],
    },
    {
      title: "Edit",
      items: [
        ["↵ / F2", "Rename in place"],
        ["mod+D", "Duplicate"],
        ["↑/↓", "Previous / next message"],
        ["⌥+↑ / ⌥+↓", "Move messages earlier / later"],
        ["⌥+← / ⌥+→", "Move a participant left / right"],
      ],
    },
    {
      title: "View",
      items: [
        ["mod+= / mod+-", "Zoom in / out"],
        ["mod+0", "Reset zoom"],
        ["⇧+1", "Zoom to fit"],
        ["←/→", "Step the timeline"],
        ["Space+drag", "Pan"],
      ],
    },
  ],
};

export function ShortcutsModal({
  mode = "architecture",
  onClose,
}: {
  mode?: "architecture" | "sequence";
  onClose: () => void;
}) {
  const render = (combo: string) =>
    combo.split(" / ").map((part) => part.replace(/mod/g, isMac() ? "⌘" : "Ctrl").replace(/\+/g, " "));

  return (
    <Modal title="Keyboard shortcuts" onClose={onClose} cardClassName="as-modal__card--shortcuts">
      <div className="as-shortcuts">
        {SHORTCUT_GROUPS[mode].map((group) => (
          <section key={group.title} className="as-shortcuts__group">
            <h3 className="as-shortcuts__caption">{group.title}</h3>
            <dl className="as-shortcuts__list">
              {group.items.map(([combo, description]) => (
                <div key={combo} className="as-shortcuts__row">
                  <dt className="as-shortcuts__keys">
                    {render(combo).map((part, i) => (
                      <kbd key={i} className="as-kbd">
                        {part}
                      </kbd>
                    ))}
                  </dt>
                  <dd className="as-shortcuts__desc">{description}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}

/**
 * The file selector that replaces the brand when a host supplies `files`.
 * Switching, creating, rename, delete, and restore all call back into the
 * host — the editor owns none of the storage. Slots into the editor's single
 * open-menu system like every other toolbar dropdown.
 *
 * Deleting a file that still has content opens a confirmation first; the
 * host's removed-files list (if any) is reachable from the menu footer, so a
 * mistaken delete is recoverable rather than final.
 */
export function FileMenu({
  files,
  activeFileId,
  open,
  onToggle,
  onSelect,
  onCreate,
  onRename,
  onDelete,
  removedFiles,
  onFileRestore,
  onSaveAs,
}: {
  files: StudioFile[];
  activeFileId?: string;
  open: boolean;
  onToggle: () => void;
  onSelect?: (id: string) => void;
  onCreate?: (init?: StudioFileInit) => void;
  onRename?: (id: string, name: string) => void;
  onDelete?: (id: string) => void;
  /** Recently deleted documents the host still holds, newest first. */
  removedFiles?: StudioFile[];
  onFileRestore?: (id: string) => void;
  /** Save the active file somewhere the host lets the person pick. */
  onSaveAs?: () => void;
}) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [pendingDelete, setPendingDelete] = useState<StudioFile | null>(null);
  const [showRemoved, setShowRemoved] = useState(false);
  const active = files.find((f) => f.id === activeFileId) ?? files[0];

  const commitRename = (id: string) => {
    const name = draft.trim();
    if (name) onRename?.(id, name);
    setRenaming(null);
  };

  /** Empty files go quietly; anything with content asks first. */
  const requestDelete = (file: StudioFile) => {
    if (file.empty === true) {
      onDelete?.(file.id);
      return;
    }
    onToggle();
    setPendingDelete(file);
  };

  return (
    <div className="as-menu-wrap">
      <button
        type="button"
        className={`as-btn as-filemenu__button${open ? " as-btn--on" : ""}`}
        onClick={onToggle}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Files — switch, create, rename, delete"
      >
        <UiIcon name="file" size={14} />
        <span className="as-filemenu__name">{active?.name ?? "Untitled"}</span>
        <UiIcon name="chevronDown" size={13} className="as-btn__caret" />
      </button>
      {open ? (
        <div className="as-menu as-menu--left" role="menu">
          {files.map((file) =>
            renaming === file.id ? (
              <div key={file.id} className="as-filemenu__row as-filemenu__row--editing">
                <input
                  className="as-input as-filemenu__rename"
                  value={draft}
                  autoFocus
                  onChange={(event) => setDraft(event.target.value)}
                  onBlur={() => commitRename(file.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") commitRename(file.id);
                    if (event.key === "Escape") setRenaming(null);
                    event.stopPropagation();
                  }}
                  aria-label="File name"
                />
              </div>
            ) : (
              <div
                key={file.id}
                className={`as-filemenu__row${file.id === activeFileId ? " as-filemenu__row--active" : ""}`}
              >
                <button
                  type="button"
                  role="menuitem"
                  className="as-filemenu__select"
                  onClick={() => onSelect?.(file.id)}
                  title={`Open ${file.name}`}
                >
                  <span className="as-filemenu__label">{file.name}</span>
                  {file.kind ? <span className="as-filemenu__kind">{file.kind}</span> : null}
                </button>
                {onRename ? (
                  // A dedicated affordance: a double-click can't work here,
                  // because the first click selects and closes the menu.
                  <button
                    type="button"
                    className="as-btn as-btn--icon as-filemenu__rename-btn"
                    onClick={() => {
                      setDraft(file.name);
                      setRenaming(file.id);
                    }}
                    aria-label={`Rename ${file.name}`}
                    title={`Rename ${file.name}`}
                  >
                    <UiIcon name="pencil" size={13} />
                  </button>
                ) : null}
                {/* Deleting the last file is allowed — the editor greets the
                    resulting empty workspace with the welcome modal. */}
                {onDelete ? (
                  <button
                    type="button"
                    className="as-btn as-btn--icon as-filemenu__delete"
                    onClick={() => requestDelete(file)}
                    aria-label={`Delete ${file.name}`}
                    title={`Delete ${file.name}`}
                  >
                    <UiIcon name="close" size={13} />
                  </button>
                ) : null}
              </div>
            ),
          )}
          {onCreate ? (
            // Wrapped so the click event doesn't leak into the init argument.
            <button
              type="button"
              role="menuitem"
              className="as-menu__item as-menu__item--lead"
              onClick={() => onCreate()}
            >
              <UiIcon name="plus" size={13} />
              <span className="as-menu__label">New file</span>
            </button>
          ) : null}
          {onSaveAs ? (
            <button
              type="button"
              role="menuitem"
              className="as-menu__item as-tool"
              onClick={() => {
                onToggle();
                onSaveAs();
              }}
            >
              <UiIcon name="download" size={13} className="as-tool__icon" />
              <span className="as-tool__text">
                <span className="as-menu__label">Save as…</span>
                <span className="as-menu__hint">
                  {active ? `${active.name}, ` : ""}to a folder you pick — edits keep saving there ({isMac() ? "⇧⌘S" : "Ctrl+Shift+S"})
                </span>
              </span>
            </button>
          ) : null}
          {removedFiles?.length && onFileRestore ? (
            <button
              type="button"
              role="menuitem"
              className="as-menu__item as-tool"
              onClick={() => {
                onToggle();
                setShowRemoved(true);
              }}
            >
              <UiIcon name="trash" size={13} className="as-tool__icon" />
              <span className="as-tool__text">
                <span className="as-menu__label">Recently removed…</span>
                <span className="as-menu__hint">
                  {removedFiles.length} recoverable file{removedFiles.length === 1 ? "" : "s"}
                </span>
              </span>
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Modals live outside the dropdown — it closes when they open. */}
      {pendingDelete ? (
        <Modal title={`Delete ${pendingDelete.name}?`} onClose={() => setPendingDelete(null)}>
          <p className="as-modal__body">
            <strong>{pendingDelete.name}</strong> still has content. You can restore it
            afterwards from <em>Recently removed</em>.
          </p>
          <div className="as-modal__actions">
            <button type="button" className="as-btn as-btn--outline" onClick={() => setPendingDelete(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="as-btn as-btn--danger"
              onClick={() => {
                onDelete?.(pendingDelete.id);
                setPendingDelete(null);
              }}
            >
              Delete file
            </button>
          </div>
        </Modal>
      ) : null}

      {showRemoved ? (
        <Modal title="Recently removed" onClose={() => setShowRemoved(false)}>
          {removedFiles?.length ? (
            <div className="as-modal__list">
              {removedFiles.map((file) => (
                <div key={file.id} className="as-modal__row">
                  <span className="as-filemenu__label">{file.name}</span>
                  {file.kind ? <span className="as-filemenu__kind">{file.kind}</span> : null}
                  <button
                    type="button"
                    className="as-btn"
                    onClick={() => onFileRestore?.(file.id)}
                    aria-label={`Restore ${file.name}`}
                  >
                    Restore
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="as-modal__body">Everything has been restored.</p>
          )}
          <div className="as-modal__actions">
            <button type="button" className="as-btn as-btn--outline" onClick={() => setShowRemoved(false)}>
              Close
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

/**
 * A captioned cluster in the floating inspector bar. Related controls sit
 * behind one tiny uppercase caption and a hairline divider, so the bar reads
 * as labelled sections instead of an unbroken run of inputs.
 */
/**
 * A style rule's sample in the Styles legend: for a node rule, a small card
 * in the rule's wash, outline and ring; for a line rule, its stroke.
 */
export function RuleSwatch({ entry }: { entry: StyleLegendEntry }) {
  const s = entry.swatch;
  if (entry.target === "edge") {
    const dash = s.borderStyle === "dashed" || s.borderStyle === "dotted" ? EDGE_DASH[s.borderStyle].join(" ") : undefined;
    return (
      <svg className="as-legend__line" width="32" height="12" viewBox="0 0 32 12" aria-hidden="true">
        <path
          d="M 1 6 H 31"
          fill="none"
          stroke={s.border ?? "var(--as-edge-slate)"}
          strokeWidth="1.8"
          strokeDasharray={dash}
          opacity={s.opacity}
        />
      </svg>
    );
  }
  // A rule that only hangs a badge shows as one: a pill in the badge's colour.
  if (!s.fill && !s.border && !s.ring && s.badgeColor) {
    return (
      <span
        className="as-legend__swatch as-legend__swatch--badge"
        style={{ "--as-legend-border": s.badgeColor } as CSSProperties}
        aria-hidden="true"
      />
    );
  }
  const vars: Record<string, string | number> = {};
  if (s.fill) vars["--as-legend-fill"] = s.fill;
  if (s.fillOpacity !== undefined) vars["--as-legend-fill-share"] = `${s.fillOpacity * 100}%`;
  if (s.border) vars["--as-legend-border"] = s.border;
  if (s.borderStyle && s.borderStyle !== "none") vars["--as-legend-border-style"] = s.borderStyle;
  if (s.borderStyle === "none") vars["--as-legend-border-width"] = "0";
  if (s.ring) {
    vars["--as-legend-ring"] = s.ring;
    vars["--as-legend-ring-width"] = "1.5px";
  }
  if (s.opacity !== undefined) vars["--as-legend-opacity"] = Math.max(0.35, s.opacity);
  return <span className="as-legend__swatch as-legend__swatch--rule" style={vars as CSSProperties} aria-hidden="true" />;
}

/**
 * A legend row's sample of a relationship kind's line: its dash, its colour
 * and its end glyphs, drawn through the same head-path maths the canvas
 * draws the real line with, so the key IS the thing it explains. Colour
 * comes through the theme's `--as-edge-*` variables, exactly as the line's.
 */
export function RelationSwatch({ def }: { def: RelationKindDef }) {
  const ink = `var(--as-edge-${def.color})`;
  const dash = EDGE_DASH[def.style]?.join(" ") || undefined;
  const heads = [
    def.startHead ? edgeHeadPath(def.startHead, { x: 1, y: 6 }, Math.PI) : null,
    def.endHead ? edgeHeadPath(def.endHead, { x: 31, y: 6 }, 0) : null,
  ];
  return (
    <svg className="as-legend__line" width="32" height="12" viewBox="0 0 32 12" aria-hidden="true">
      <path
        d={`M ${1 + endGlyphInset(def.startHead)} 6 H ${31 - endGlyphInset(def.endHead)}`}
        fill="none"
        stroke={ink}
        strokeWidth="1.8"
        strokeDasharray={dash}
      />
      {heads.map((glyph, i) =>
        glyph ? (
          <path
            key={i}
            d={glyph.d}
            fill={glyph.filled ? ink : "var(--as-surface)"}
            stroke={glyph.filled ? undefined : ink}
            strokeWidth={glyph.filled ? undefined : 1.5}
          />
        ) : null,
      )}
    </svg>
  );
}

/**
 * The key's sample of a kind of element: the kind's own silhouette in its
 * own colour — a cylinder for a data store, a figure for a person — or, for
 * a plain card, a small card holding the kind's icon, which is what tells
 * one card from another on the canvas too. A frame is drawn as its outline.
 * The colour comes through the theme's `--as-node-<kind>` variable, as a
 * node's does, with the registry's as the fallback.
 */
export function KindSwatch({
  kind,
  def,
  iconPaths,
  iconImage,
}: {
  kind: string;
  def: { accent: string; shape?: NodeShape; container?: boolean };
  iconPaths?: readonly string[];
  /** The kind's icon when it is a picture (a host's own SVG) rather than paths. */
  iconImage?: string;
}) {
  const ink = `var(--as-node-${kind}, ${def.accent})`;
  // A kind that IS its icon (a person, a device): the icon, with no card round it.
  if (def.shape === "icon") {
    return (
      <span className="as-legend__kind as-legend__kind--icon" aria-hidden="true">
        <SvgIcon paths={iconPaths} image={iconImage} size={14} color={ink} />
      </span>
    );
  }
  const frame = (children: ReactNode) => (
    <svg className="as-legend__kind" width="18" height="14" viewBox="0 0 18 14" aria-hidden="true">
      {children}
    </svg>
  );
  if (def.container) {
    return frame(<rect x="1" y="1.5" width="16" height="11" rx="2.5" fill="none" stroke={ink} strokeWidth="1.2" strokeDasharray="3 2" />);
  }
  if (def.shape) {
    const outline = silhouettePath(def.shape, 1.5, 1, 15, 12, { radius: 2.5 });
    return frame(
      <>
        {outline.open ? (
          <path d={outline.open} fill="none" stroke={ink} strokeWidth="1.2" />
        ) : (
          <path d={outline.body} fill={ink} fillOpacity="0.22" stroke={ink} strokeWidth={Math.min(1.6, outline.weight ?? 1.2)} strokeLinejoin="round" />
        )}
        {outline.detail ? <path d={outline.detail} fill="none" stroke={ink} strokeWidth="1" /> : null}
        {outline.mark ? (
          <path d={outline.mark.d} fill={outline.mark.fill ? ink : "none"} stroke={outline.mark.fill ? "none" : ink} strokeWidth="1" />
        ) : null}
      </>,
    );
  }
  return frame(
    <>
      <rect x="1" y="1" width="16" height="12" rx="2.5" fill={ink} fillOpacity="0.14" stroke={ink} strokeWidth="1.2" />
      {iconImage ? <image href={iconImage} x="5" y="3" width="8" height="8" /> : null}
      {!iconImage && iconPaths?.length ? (
        <g transform="translate(5 3) scale(0.3333)" fill="none" stroke={ink} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          {iconPaths.map((d, i) => (
            <path key={i} d={d} />
          ))}
        </g>
      ) : null}
    </>,
  );
}

/** The key's sample of a line: a stroke in a style, or in a colour. */
export function LineSwatch({ style = "solid", color = "slate" }: { style?: EdgeStyle; color?: string }) {
  return (
    <svg className="as-legend__line" width="24" height="12" viewBox="0 0 24 12" aria-hidden="true">
      <path
        d="M 1 6 H 23"
        fill="none"
        stroke={`var(--as-edge-${color}, var(--as-edge-slate))`}
        strokeWidth="1.8"
        strokeLinecap={style === "dotted" ? "round" : undefined}
        // The canvas's own dashes, drawn tighter: at a line's real pitch a
        // 22px sample holds one dash and a half, which reads as a broken line.
        strokeDasharray={style === "dashed" ? "5 3" : style === "dotted" ? "1 3.5" : undefined}
      />
    </svg>
  );
}

/** The key's sample of a badge at a line's end, `width` wide so that a column of them lines up. */
export function BadgeSwatch({ badge, color, width }: { badge: EndBadge; color: string; width: number }) {
  return (
    <svg className="as-legend__line" width={width} height="16" viewBox={`0 0 ${width} 16`} aria-hidden="true">
      <EndBadgeMark at={endBadgeSwatch(badge, 1, 1)} color={EDGE_COLOR_HEX[color as EdgeColor] ?? EDGE_COLOR_HEX.slate} colorClass={`as-edge--c-${color}`} />
    </svg>
  );
}

/**
 * What a line's style or colour means, in the key: text that turns into a
 * field when it is clicked, in an editor. Enter or leaving the field keeps
 * what was typed, Escape leaves it as it was, and emptying it takes the
 * document's own word back.
 */
export function LegendMeaning({
  value,
  stated,
  placeholder,
  label,
  onCommit,
}: {
  /** What the row says now. */
  value: string;
  /** Whether those are the document's own words — else the field opens empty. */
  stated: boolean;
  /** What an empty field asks for: "What amber means". */
  placeholder: string;
  /** The button's name for assistive tech: "Meaning of dashed lines". */
  label: string;
  /** Absent in a read-only editor: the meaning is then plain text. */
  onCommit?: (next: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  if (!onCommit) return <span className="as-legend__label">{value}</span>;
  if (draft === null) {
    return (
      <button
        type="button"
        className={`as-legend__meaning${value ? "" : " as-legend__meaning--empty"}`}
        onClick={() => setDraft(stated ? value : "")}
        title="Click to say what this means in this diagram"
        aria-label={`${label}: ${value || "not said"}. Edit`}
      >
        {value || placeholder}
      </button>
    );
  }
  const keep = () => {
    onCommit(draft);
    setDraft(null);
  };
  return (
    <input
      className="as-legend__input"
      value={draft}
      autoFocus
      maxLength={60}
      placeholder={placeholder}
      aria-label={label}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={keep}
      onKeyDown={(event) => {
        if (event.key === "Enter") keep();
        if (event.key === "Escape") setDraft(null);
        // The canvas's own shortcuts are not for a field being typed in.
        event.stopPropagation();
      }}
    />
  );
}

/**
 * A legend section's title, and the way to fold the section down to it: a
 * click hides the rows under it, another brings them back. The chevron points
 * down while they show and right while they're folded, as a tree's does.
 */
export function LegendTitle({ children, folded, onToggle }: { children: string; folded: boolean; onToggle: () => void }) {
  return (
    <p className={`as-legend__title${folded ? " as-legend__title--folded" : ""}`}>
      <button
        type="button"
        className="as-legend__fold"
        aria-expanded={!folded}
        title={folded ? `Show the ${children.toLowerCase()} rows` : `Fold ${children.toLowerCase()} down to its title`}
        onClick={onToggle}
      >
        <span>{children}</span>
        <svg className="as-legend__chevron" viewBox="0 0 10 10" width="9" height="9" aria-hidden="true">
          <path d="M2 3.5 L5 6.5 L8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </p>
  );
}

export function InspectorSection({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <span className="as-inspector__section" role="group" aria-label={caption}>
      <span className="as-inspector__caption">{caption}</span>
      {children}
    </span>
  );
}

/**
 * The floating bar that holds a selection's inspector, with a way to get it
 * out of the way. Collapsed, it shrinks to a pill naming the selection and
 * the button that opens it again — the controls are gone, but the reader can
 * still see what is selected and that the bar exists.
 *
 * The collapsed flag lives with the CALLER, not here: the bar unmounts when
 * nothing is selected and remounts for the next click, and a bar that sprang
 * open on every reselection would make collapsing it pointless. Held in the
 * studio, it follows the reader from node to node until they open it.
 */
export function InspectorBar({
  collapsed,
  onToggle,
  summary,
  about = "",
  children,
}: {
  collapsed: boolean;
  onToggle: () => void;
  /** Which things are selected, by id: with another, the bar can grow under the pointer as one just opened does. */
  about?: string;
  /** What is selected, for the collapsed pill — a label, or a count. */
  summary: string;
  children: ReactNode;
}) {
  const bar = useRef<HTMLDivElement>(null);
  // The second click of a double-click is the box's, whether the first one opened the bar or only changed it (`as-inspector-arrives`).
  useEffect(() => {
    for (const arriving of bar.current?.getAnimations?.() ?? []) {
      arriving.cancel();
      arriving.play();
    }
  }, [about]);
  return (
    <div
      ref={bar}
      className={`as-inspector${collapsed ? " as-inspector--collapsed" : ""}`}
      role="region"
      aria-label="Selection inspector"
    >
      {collapsed ? (
        <span className="as-inspector__summary" title={summary}>
          {summary}
        </span>
      ) : (
        children
      )}
      <button
        type="button"
        className="as-btn as-btn--icon as-inspector__toggle"
        onClick={onToggle}
        aria-expanded={!collapsed}
        aria-label={collapsed ? "Expand inspector" : "Collapse inspector"}
        title={collapsed ? "Show the selection's controls" : "Collapse to a label"}
      >
        <UiIcon name={collapsed ? "chevronUp" : "chevronDown"} size={13} />
      </button>
    </div>
  );
}

// ─── Drill breadcrumbs ───────────────────────────────────────────────────────

/**
 * C4 level names by drill depth alone, for a document whose top canvas is
 * its context. The editor asks `levelLabelAt` (contract/c4.ts) instead, which
 * counts from the level the top canvas really shows; this stays for a host
 * that has only a depth.
 */
const LEVEL_LABELS = ["C1 · Context", "C2 · Containers", "C3 · Components", "C4 · Code"];

export function levelLabel(depth: number): string {
  return depth < LEVEL_LABELS.length ? LEVEL_LABELS[depth] : "C4+ · Code";
}

export interface BreadcrumbEntry {
  /** null marks the root crumb (no focus). */
  id: string | null;
  label: string;
}

/**
 * The drill-in bar: where you are (root ▸ … ▸ focus), how deep in C4 terms,
 * and the way out. Same chrome contract as the compare bar and the timeline
 * scrubber — a mode is active, so the bar says so and carries its own exit.
 */
export function Breadcrumbs({
  path,
  level,
  onNavigate,
  onExit,
  children,
}: {
  /** [0] is the root entry; the last entry is the current focus. */
  path: BreadcrumbEntry[];
  /**
   * What the level pill says — `levelLabelAt` for this document and depth.
   * Absent, the depth alone names it, as if the top canvas were the context.
   */
  level?: string;
  /** Clicking crumb `i` drills to that level (`i === 0` exits to the root). */
  onNavigate: (index: number) => void;
  onExit: () => void;
  /** What else there is to say of the level, after its name. */
  children?: ReactNode;
}) {
  const depth = path.length - 1;
  return (
    <nav className="as-focusbar" aria-label="Diagram level">
      {path.map((entry, i) => (
        <span key={`${entry.id ?? "root"}-${i}`} className="as-focusbar__crumbwrap">
          {i > 0 ? (
            <span className="as-focusbar__sep" aria-hidden="true">
              ›
            </span>
          ) : null}
          <button
            type="button"
            className={`as-focusbar__crumb${i === path.length - 1 ? " as-focusbar__crumb--here" : ""}`}
            onClick={() => onNavigate(i)}
            disabled={i === path.length - 1}
            title={i === path.length - 1 ? undefined : `Back to ${entry.label}`}
          >
            {entry.label}
          </button>
        </span>
      ))}
      <span
        className="as-focusbar__level"
        title="The level this canvas shows — each drill-in is one level of decomposition. View ▸ Top level says what the top canvas is."
      >
        {level ?? levelLabel(depth)}
      </span>
      {children}
      <span className="as-focusbar__spacer" />
      <button type="button" className="as-btn" onClick={onExit}>
        Exit focus
      </button>
    </nav>
  );
}
