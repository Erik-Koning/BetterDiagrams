/**
 * LevelControls.tsx — what adds to a box's own level, and says where on it a
 * thing stands: a + on three sides of the frame, the bar shown while an
 * element is chosen on the level above, and the inspector's row of sides.
 *
 * Each + says what its side is for while there is nothing there, and offers
 * the two ways to fill it: something already in the diagram, or something new.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type SyntheticEvent } from "react";
import { NodeToolbar, Panel, Position, useConnectionStore, useNodesStore } from "@xyflow/react";
import { LEVEL_SIDE_NAMES } from "../contract/boundary-views";
import type { BoundaryView, LevelSide } from "../contract/schema";

/** The words for each side: what stands there, and what choosing for it asks. */
export const LEVEL_SIDE_TEXT: Record<LevelSide, { plural: string; add: string; fresh: string; choosing: (name: string) => string }> = {
  left: { plural: LEVEL_SIDE_NAMES.left, add: "Add a source", fresh: "New source", choosing: (name) => `Choose what feeds ${name}` },
  right: { plural: LEVEL_SIDE_NAMES.right, add: "Add an API", fresh: "New API", choosing: (name) => `Choose what ${name} serves` },
  bottom: { plural: LEVEL_SIDE_NAMES.bottom, add: "Add technology", fresh: "New technology", choosing: (name) => `Choose what ${name} runs on` },
  top: { plural: LEVEL_SIDE_NAMES.top, add: "Add a control", fresh: "New control", choosing: (name) => `Choose what governs ${name}` },
};

/** The same round an IDEF0 function, where each side is one kind of arrow. */
const FUNCTION_SIDE_TEXT: typeof LEVEL_SIDE_TEXT = {
  left: { plural: "Inputs", add: "Add an input", fresh: "New input", choosing: (name) => `Choose what ${name} turns into something else` },
  right: { plural: "Outputs", add: "Add an output", fresh: "New output", choosing: (name) => `Choose what takes what ${name} makes` },
  bottom: { plural: "Mechanisms", add: "Add a mechanism", fresh: "New mechanism", choosing: (name) => `Choose who or what does ${name}` },
  top: LEVEL_SIDE_TEXT.top,
};

export const levelSideText = (side: LevelSide, functions: boolean) => (functions ? FUNCTION_SIDE_TEXT : LEVEL_SIDE_TEXT)[side];

/** The ways to see a boundary map, as the View menu offers them. */
export const BOUNDARY_VIEW_TEXT: Record<BoundaryView, { name: string; hint: string; title: string }> = {
  map: { name: "Map", hint: "boxes, words on the lines", title: "Everything round the box as a box of its own, with what each line says on it: how it all relates" },
  focus: { name: "Compact", hint: "icons and names, close in", title: "Everything round the box as an icon and a name close to it, with what its line says underneath: the room goes to what is inside" },
  summary: { name: "Summary", hint: "one card a side", title: "Everything round the box listed on a card a side, joined by one arrow: point at a name, or at a box inside, to see its own lines, and click it to keep them" },
};

const POSITIONS: Record<LevelSide, Position> = { left: Position.Left, right: Position.Right, bottom: Position.Bottom, top: Position.Top };

const stop = (event: SyntheticEvent) => event.stopPropagation();

export function LevelAddControls({
  frameId,
  filled,
  sides,
  functions,
  onChoose,
  onNew,
}: {
  /** The frame's node on the canvas. */
  frameId: string;
  /** The sides something stands on already; the others say what they are for. */
  filled: ReadonlySet<LevelSide>;
  /** The sides this level has: `levelSidesOf`. */
  sides: readonly LevelSide[];
  /** Whether the frame is an IDEF0 function, which has its own words for them. */
  functions: boolean;
  onChoose: (side: LevelSide) => void;
  /** Something new, joined to the frame by an arrow or, asked for without, by none. */
  onNew: (side: LevelSide, joined: boolean) => void;
}) {
  const [open, setOpen] = useState<LevelSide | null>(null);
  // Out of the way while anything is dragged or a line is being drawn.
  const wiring = useConnectionStore((s) => s.connection.inProgress);
  const moving = useNodesStore((s) => s.nodes.some((n) => n.dragging || n.resizing));
  const busy = wiring || moving;
  const root = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (busy) setOpen(null);
  }, [busy]);
  // A press anywhere else puts the menu away, as a menu's does.
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node | null)) setOpen(null);
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [open]);
  if (busy) return null;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Enter and Space press the buttons; the editor's own keys stay out of it.
    event.stopPropagation();
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step) {
      event.preventDefault();
      const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      items[(at + step + items.length) % items.length]?.focus();
    }
    if (event.key === "Escape") {
      setOpen(null);
      event.currentTarget.querySelector<HTMLButtonElement>(".as-level-add__btn")?.focus();
    }
  };

  return (
    <>
      {sides.map((side) => {
        const text = levelSideText(side, functions);
        const isOpen = open === side;
        const pick = (act: (side: LevelSide) => void) => () => {
          setOpen(null);
          act(side);
        };
        return (
          <NodeToolbar
            key={side}
            nodeId={frameId}
            isVisible
            position={POSITIONS[side]}
            // By the frame's title, where no line comes in; under its left corner below.
            align="start"
            offset={10}
            className={`as-level-add as-level-add--${side} nopan nodrag`}
          >
            <div
              ref={isOpen ? root : undefined}
              className="as-level-add__box"
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse") setOpen(side);
              }}
              onPointerLeave={(event) => {
                if (event.pointerType === "mouse") setOpen((was) => (was === side ? null : was));
              }}
              onPointerDown={stop}
              onDoubleClick={stop}
              onKeyDown={onKeyDown}
            >
              <button
                type="button"
                className="as-quick-add__btn as-level-add__btn"
                aria-label={text.add}
                aria-haspopup="true"
                aria-expanded={isOpen}
                title={isOpen ? undefined : text.add}
                onClick={(event) => {
                  event.stopPropagation();
                  setOpen(side);
                }}
              >
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                  <path d="M8 3v10M3 8h10" />
                </svg>
              </button>
              {isOpen ? (
                <div className="as-level-add__menu" role="group" aria-label={text.add}>
                  <button type="button" className="as-level-add__item" onClick={pick(onChoose)}>
                    Choose existing…
                  </button>
                  <button type="button" className="as-level-add__item" onClick={pick((at) => onNew(at, true))}>
                    {text.fresh}
                  </button>
                  <button type="button" className="as-level-add__item" onClick={pick((at) => onNew(at, false))}>
                    {text.fresh}, no arrow
                  </button>
                </div>
              ) : filled.has(side) ? null : (
                <span className="as-level-add__hint" aria-hidden="true">
                  {text.plural}
                </span>
              )}
            </div>
          </NodeToolbar>
        );
      })}
    </>
  );
}

/** Over the level above, while something on it is chosen to stand on a side of the box just left. */
export function LevelPickBar({
  side,
  name,
  functions,
  taken,
  onNew,
  onLeave,
}: {
  side: LevelSide;
  name: string;
  /** Whether that box is an IDEF0 function. */
  functions: boolean;
  /** How many have been chosen with ⇧ held, which goes on choosing. */
  taken: number;
  onNew: () => void;
  onLeave: () => void;
}) {
  const text = levelSideText(side, functions);
  return (
    <Panel position="top-center" className="as-level-pick nopan nodrag">
      <span role="status">
        {text.choosing(name)}
        <span className="as-level-pick__hint">{taken ? ` · ${taken} added` : " · click an element, or ⇧-click several"}</span>
      </span>
      <button type="button" className="as-btn as-btn--outline" onClick={onNew}>
        {text.fresh} instead
      </button>
      <button type="button" className={`as-btn${taken ? " as-btn--primary" : ""}`} onClick={onLeave}>
        {taken ? "Done" : "Cancel"}
      </button>
    </Panel>
  );
}

/** One element from elsewhere, by its id in the document. */
export interface AbsentElement {
  id: string;
  label: string;
}

/** The widest `.as-level-absent__menu` gets. */
const LIST_WIDTH = 320;

/**
 * Who is joined to the box of a level and not on the level: hidden from it, or
 * said only on the level above. One press each puts them on it.
 */
export function LevelAbsent({ hidden, above, onShow }: { hidden: readonly AbsentElement[]; above: readonly AbsentElement[]; onShow: (ids: string[]) => void }) {
  const [open, setOpen] = useState(false);
  /** Whether the list hangs from the button's right edge, where its left leaves it no room. */
  const [fromRight, setFromRight] = useState(false);
  const root = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node | null)) setOpen(false);
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [open]);
  const all = [...above, ...hidden];
  if (!all.length) return null;
  const list = (caption: string, items: readonly AbsentElement[]) =>
    items.length ? (
      <div role="group" aria-label={caption}>
        <div className="as-menu__caption">{caption}</div>
        {items.map(({ id, label }) => (
          <button key={id} type="button" className="as-level-add__item" title={`Show ${label} on this level`} onClick={() => onShow([id])}>
            {label}
          </button>
        ))}
      </div>
    ) : null;
  return (
    <div
      ref={root}
      className="as-level-absent"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key !== "Escape") return;
        setOpen(false);
        event.currentTarget.querySelector<HTMLButtonElement>("button")?.focus();
      }}
    >
      <button
        type="button"
        className="as-level-absent__btn"
        aria-haspopup="true"
        aria-expanded={open}
        title="Joined to this box, but not shown on its level"
        onClick={() => {
          const at = root.current?.getBoundingClientRect();
          const edge = root.current?.closest(".as-root")?.getBoundingClientRect().right;
          setFromRight(at !== undefined && edge !== undefined && at.left + LIST_WIDTH > edge);
          setOpen((was) => !was);
        }}
      >
        {all.length} not shown
      </button>
      {open ? (
        <div className={`as-level-absent__menu${fromRight ? " as-level-absent__menu--right" : ""}`}>
          {list("On the level above", above)}
          {list("Hidden here", hidden)}
          {all.length > 1 ? (
            <button
              type="button"
              className="as-btn as-btn--outline"
              onClick={() => {
                setOpen(false);
                onShow(all.map(({ id }) => id));
              }}
            >
              Show all
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

const PLACES: ReadonlyArray<{ side: LevelSide | null; label: string }> = [
  { side: null, label: "Inside" },
  { side: "left", label: "Left" },
  { side: "top", label: "Above" },
  { side: "right", label: "Right" },
  { side: "bottom", label: "Below" },
];

/**
 * Where what is selected stands on its level. `inside` is offered to a box's
 * own children alone; `value` is undefined for several that don't agree, and
 * no place is marked.
 */
export function LevelPlaceControl({ sides, value, inside, onPick }: { /** The sides this level has: `levelSidesOf`. */ sides: readonly LevelSide[]; value: LevelSide | null | undefined; inside: boolean; onPick: (side: LevelSide | null) => void }) {
  return (
    <div className="as-seg" role="group" aria-label="Place on this level">
      {PLACES.filter((place) => (place.side === null ? inside : sides.includes(place.side))).map((place) => (
        <button
          key={place.label}
          type="button"
          className={`as-btn${value === place.side ? " as-btn--on" : ""}`}
          aria-pressed={value === place.side}
          onClick={() => onPick(place.side)}
        >
          {place.label}
        </button>
      ))}
    </div>
  );
}
