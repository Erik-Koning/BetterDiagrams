/**
 * HotspotsView.tsx — the level as a ranking: a number each element has,
 * beside how much relies on it (`hotspotView` in the contract).
 *
 * A row per element: its name, a bar to the left for everything that relies
 * on it and a bar to the right for its number, out from one line, so the
 * element to start with is the one that is long both ways. The arcs beside
 * the names are who relies on whom. Point at a row, or tab to it, and what
 * would feel it lights up: its arcs, their rows, and the names in words.
 *
 * Rows and not columns, because the names have to be read. Presentational:
 * the studio derives the view and makes the edits.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { hotspotHeadline, hotspotValue, isHotspotNumberEditable, type HotspotArrows, type HotspotOrder, type HotspotRow, type HotspotView } from "../contract/hotspots";
import { numberText, togetherWord } from "../contract/numbers";
import type { PartsTogether } from "../contract/schema";
import { UiIcon } from "./ui-icons";

export interface HotspotsViewProps {
  view: HotspotView;
  /** How every line was said to be read. Absent, each was read by its kind. */
  arrows?: HotspotArrows | undefined;
  onNumber: (id: string) => void;
  onLowIsWorse: (low: boolean) => void;
  onArrows: (arrows: HotspotArrows | undefined) => void;
  onOrder: (order: HotspotOrder) => void;
  onTogether: (together: PartsTogether) => void;
  /** Whether the diagram is shaded by the number in use, and the switch for it. Absent, it can't be. */
  shaded?: { on: boolean; onChange: (on: boolean) => void };
  /** Back to the diagram, at this element. */
  onShow: (id: string) => void;
  /** The level inside this element. */
  onInside: (id: string) => void;
  /** Absent, the numbers are read-only. */
  onSetValue?: (id: string, value: number | undefined) => void;
  /** A new number to compare by; false when it couldn't be made. */
  onAddNumber?: (name: string) => boolean;
  /** Numbers from a spreadsheet: picked as a file, or pasted here. Absent, no button for it. */
  onBringNumbers?: { pick: () => void; paste: (text: string) => boolean };
  /** Absent, no Download button. */
  onDownload?: () => void;
}

const ROW = 34;
const GUTTER = 88;
/** Past this many arcs only the row pointed at shows its own: together they are a smudge. */
const ARCS_AT_REST = 60;
/** The rows drawn. The rest are lower than every one of them, and are counted. */
const ROW_CAP = 300;
const NAMES_SAID = 8;

const listOf = (ids: readonly string[], names: Record<string, string>) =>
  ids.slice(0, NAMES_SAID).map((id) => names[id] ?? id).join(", ") + (ids.length > NAMES_SAID ? ` and ${ids.length - NAMES_SAID} more` : "");

function arcPath(from: number, to: number): string {
  const [y1, y2] = [from * ROW + ROW / 2, to * ROW + ROW / 2];
  const out = Math.max(6, GUTTER - 10 - Math.min(GUTTER - 18, 14 + Math.abs(from - to) * 9));
  return `M${GUTTER - 4} ${y1}C${out} ${y1} ${out} ${y2} ${GUTTER - 9} ${y2}`;
}

/** What is typed, as a number: "1,200" and "12 " are; anything else isn't. */
function typedNumber(text: string): number | undefined | null {
  const plain = text.replace(/[\s,]/g, "");
  if (!plain) return undefined;
  const n = Number(plain);
  return Number.isFinite(n) ? n : null;
}

function ValueInput({ row, label, made, onSet }: { row: HotspotRow; label: string; /** What its parts make together, where the value is theirs. */ made: string | undefined; onSet: (value: number | undefined) => void }) {
  const stored = row.value === undefined || row.of !== undefined ? "" : String(row.value);
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? stored;
  const bad = typedNumber(text) === null;
  const commit = () => {
    if (draft === null) return;
    const next = typedNumber(draft);
    setDraft(null);
    if (next !== null && next !== (row.of === undefined ? row.value : undefined)) onSet(next);
  };
  return (
    <input
      className="as-hotspots__input"
      inputMode="decimal"
      value={text}
      placeholder={made ?? "–"}
      aria-label={`${label} of ${row.label}`}
      aria-invalid={bad || undefined}
      title={bad ? "Not a number" : made !== undefined ? "Its parts' together. Type one to give it its own" : undefined}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Escape" && draft !== null) {
          event.stopPropagation();
          setDraft(null);
        } else if (event.key === "Enter" || event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          commit();
          const all = [...(event.currentTarget.closest("table")?.querySelectorAll<HTMLInputElement>(".as-hotspots__input") ?? [])];
          all[all.indexOf(event.currentTarget) + (event.key === "ArrowUp" ? -1 : 1)]?.focus();
        }
      }}
    />
  );
}

export function HotspotsView({ view, arrows, onNumber, onLowIsWorse, onArrows, onOrder, onTogether, shaded, onShow, onInside, onSetValue, onAddNumber, onBringNumbers, onDownload }: HotspotsViewProps) {
  const { number } = view;
  const [pointed, setPointed] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  // While numbers are being typed the rows stand still: filling a column in
  // that reorders under the hand is not possible.
  const [held, setHeld] = useState<readonly string[] | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const adding = naming !== null;
  useEffect(() => {
    if (adding) nameRef.current?.focus();
  }, [adding]);

  const all = useMemo(() => {
    if (!held) return view.rows;
    const at = new Map(held.map((id, i) => [id, i]));
    return [...view.rows].sort((a, b) => (at.get(a.id) ?? Infinity) - (at.get(b.id) ?? Infinity));
  }, [view.rows, held]);
  const rows = all.slice(0, ROW_CAP);
  const at = useMemo(() => new Map(all.slice(0, ROW_CAP).map((r, i) => [r.id, i])), [all]);
  const active = all.find((r) => r.id === pointed) ?? all.find((r) => r.id === picked);
  const felt = useMemo(() => (active ? new Set([active.id, ...active.reach]) : null), [active]);
  const links = view.links.filter((l) => at.has(l.from) && at.has(l.to));

  const editable = !!onSetValue && isHotspotNumberEditable(number);
  const missing = view.rows.filter((r) => r.value === undefined).length;
  const made = view.rows.filter((r) => r.of !== undefined).length;
  const headline = hotspotHeadline(view);
  const name = number.label;
  const barOf = (value: number | undefined) => (value === undefined || view.maxValue <= 0 ? 0 : (Math.max(0, value) / view.maxValue) * 100);
  const through = active ? active.reach.slice(active.direct.length) : [];
  const notes = [
    missing && missing < view.rows.length ? `${missing} of ${view.rows.length} ${missing === 1 ? "has" : "have"} no number yet` : "",
    made ? `${made} without one of ${made === 1 ? "its" : "their"} own ${made === 1 ? "shows its" : "show their"} parts' ${togetherWord(view.together)}` : "",
    view.finished ? `${view.finished} finished left out` : "",
    all.length > ROW_CAP ? `the first ${ROW_CAP} of ${all.length} shown` : "",
  ].filter(Boolean);

  const heading = (order: HotspotOrder, text: string, title: string) => (
    <button type="button" className={`as-hotspots__sort${view.order === order ? " as-hotspots__sort--on" : ""}`} title={title} onClick={() => onOrder(order)}>
      {text}
      {view.order === order ? <span aria-hidden> ↓</span> : null}
    </button>
  );
  const sorted = (order: HotspotOrder) => (view.order === order ? ("descending" as const) : undefined);

  const submitName = () => {
    if (naming?.trim() && onAddNumber?.(naming)) setNaming(null);
  };

  return (
    <div
      className="as-hotspots"
      role="region"
      aria-label="Hotspots"
      onPaste={(event) => {
        // A table, not a value: several cells copied from a spreadsheet.
        const text = event.clipboardData.getData("text/plain");
        if (/[\n\t]./.test(text.trim()) && onBringNumbers?.paste(text)) event.preventDefault();
      }}
    >
      <div className="as-hotspots__bar">
        <label className="as-hotspots__field">
          Compare by
          <select className="as-select" value={number.id} onChange={(event) => onNumber(event.target.value)}>
            {[false, true].map((counted) => {
              const some = view.numbers.filter((n) => !!n.counted === counted);
              return some.length ? (
                <optgroup key={String(counted)} label={counted ? "Counted from the diagram" : "In this diagram"}>
                  {some.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.label}
                      {counted ? "" : ` (${n.count} of ${view.rows.length})`}
                    </option>
                  ))}
                </optgroup>
              ) : null;
            })}
          </select>
        </label>
        {onAddNumber ? (
          adding ? (
            <span className="as-hotspots__field">
              <input
                ref={nameRef}
                className="as-input"
                value={naming}
                placeholder="Incidents, complexity, cost…"
                aria-label="Name of the new number"
                onChange={(event) => setNaming(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") submitName();
                  if (event.key === "Escape") {
                    event.stopPropagation();
                    setNaming(null);
                  }
                }}
              />
              <button type="button" className="as-btn as-btn--primary" disabled={!naming.trim()} onClick={submitName}>
                Add
              </button>
              <button type="button" className="as-btn" onClick={() => setNaming(null)}>
                Cancel
              </button>
            </span>
          ) : (
            <button type="button" className="as-btn" title="Give every element a number of your own, typed here and kept in the diagram" onClick={() => setNaming("")}>
              <UiIcon name="plus" />
              New number
            </button>
          )
        ) : null}
        <label className="as-hotspots__field" title="Which end of the scale is the bad one: a low test coverage is worse, a high incident count is">
          Worse when
          <select className="as-select" value={view.lowIsWorse ? "low" : "high"} onChange={(event) => onLowIsWorse(event.target.value === "low")}>
            <option value="high">high</option>
            <option value="low">low</option>
          </select>
        </label>
        {made ? (
          <label className="as-hotspots__field" title="What an element with no number of its own shows: its parts' numbers added up, or their average, for a share or an age">
            Its parts are
            <select className="as-select" value={view.together} onChange={(event) => onTogether(event.target.value as PartsTogether)}>
              <option value="total">added up</option>
              <option value="average">averaged</option>
            </select>
          </label>
        ) : null}
        {view.arrows || arrows ? (
          <label className="as-hotspots__field" title="Who relies on whom: “Orders → Database” says Orders uses the database, “Design → Build” says Build comes after Design">
            An arrow points to
            <select className="as-select" value={arrows ?? ""} onChange={(event) => onArrows((event.target.value || undefined) as HotspotArrows | undefined)}>
              <option value="">
                {arrows ? "read by kind" : view.arrows === "mixed" ? "read by kind (some of each)" : view.arrows === "feeds" ? "what comes next (read by kind)" : "what it uses (read by kind)"}
              </option>
              <option value="uses">what it uses</option>
              <option value="feeds">what comes next</option>
            </select>
          </label>
        ) : null}
        {shaded ? (
          <label className="as-hotspots__field as-check" title={`Shade each box of the diagram by its ${name}, the worse the darker, with a key: on the canvas and in every picture`}>
            <input type="checkbox" checked={shaded.on} onChange={(event) => shaded.onChange(event.target.checked)} />
            Shade the diagram
          </label>
        ) : null}
        <span className="as-hotspots__field">
          {onBringNumbers ? (
            <button type="button" className="as-btn" title="Numbers from a spreadsheet: a row for each element, by its id or name. You see what matches before anything changes. A copied table can be pasted here too" onClick={onBringNumbers.pick}>
              From a CSV…
            </button>
          ) : null}
          {onDownload ? (
            <button type="button" className="as-btn" disabled={!view.rows.length} onClick={onDownload}>
              Download CSV
            </button>
          ) : null}
        </span>
      </div>

      <p className="as-hotspots__headline" role="status">
        {!view.rows.length
          ? "Nothing on this level to compare."
          : (headline ?? (editable && missing ? `Type a number for each element to see where to start with ${name}.` : "Nothing here stands out by this number."))}
        {notes.length ? <span className="as-hotspots__notes"> {notes.join(" · ")}</span> : null}
      </p>
      <div className="as-hotspots__why">
        {active ? (
          <>
            <span>
              <strong>{active.label}</strong>{" "}
              {active.reach.length ? `is relied on by ${listOf(active.direct, view.names)}` : "has nothing relying on it"}
              {through.length ? `, and through ${active.direct.length === 1 ? "it" : "them"} by ${listOf(through, view.names)}` : ""}.
              {active.waitsOn ? ` It can't be started yet${active.waitsOn.length ? `: it waits on ${listOf(active.waitsOn, view.names)}` : ""}.` : ""}
            </span>
          </>
        ) : view.rows.length ? (
          <span>Point at a row to see what relies on it.</span>
        ) : null}
      </div>

      {rows.length ? (
        <div className="as-hotspots__scroll">
          <table className={`as-hotspots__table${made ? " as-hotspots__table--made" : ""}`}>
            <thead>
              <tr>
                <th className="as-hotspots__arcshead" aria-hidden />
                <th scope="col" aria-sort={sorted("both")}>
                  {heading("both", "Where to start", "Order by the number and what relies on it together, with what can't be started yet after what can")}
                </th>
                <th scope="col" className="as-hotspots__reachhead" aria-sort={sorted("reach")}>
                  {heading("reach", "Rely on it", "Order by how many others rely on it, near or far")}
                </th>
                <th scope="col" aria-sort={sorted("number")}>
                  {heading("number", name, `Order by ${name} alone, the ${view.lowIsWorse ? "lowest" : "highest"} first`)}
                </th>
                <th className="as-hotspots__acts" aria-hidden />
              </tr>
            </thead>
            <tbody
              onPointerLeave={() => setPointed(null)}
              onFocus={(event) => {
                if ((event.target as HTMLElement).matches(".as-hotspots__input")) setHeld((current) => current ?? view.rows.map((r) => r.id));
              }}
              onBlur={(event) => {
                if (!(event.relatedTarget as HTMLElement | null)?.matches?.(".as-hotspots__input")) setHeld(null);
              }}
            >
              {rows.map((row, i) => (
                <tr
                  key={row.id}
                  data-id={row.id}
                  className={`as-hotspots__row${active?.id === row.id ? " as-hotspots__row--on" : ""}${felt && !felt.has(row.id) ? " as-hotspots__row--dim" : ""}`}
                  onPointerEnter={() => setPointed(row.id)}
                  onFocus={() => setPointed(row.id)}
                >
                  {i === 0 ? (
                    <td className="as-hotspots__arcs" rowSpan={rows.length} aria-hidden>
                      <svg width={GUTTER} height={rows.length * ROW}>
                        {links.map((l) => {
                          const lit = !!felt && felt.has(l.from) && felt.has(l.to);
                          if (!lit && links.length > ARCS_AT_REST) return null;
                          return (
                            <g key={`${l.from} ${l.to}`} className={`as-hotspots__arc${lit ? " as-hotspots__arc--on" : ""}`}>
                              <path d={arcPath(at.get(l.from)!, at.get(l.to)!)} />
                              <path className="as-hotspots__tip" d={`M${GUTTER - 3} ${at.get(l.to)! * ROW + ROW / 2}l-7 -3.5v7z`} />
                            </g>
                          );
                        })}
                      </svg>
                    </td>
                  ) : null}
                  <th scope="row" className="as-hotspots__name">
                    <button type="button" aria-pressed={picked === row.id} title={`${row.label} — click to keep it lit`} onClick={() => setPicked((id) => (id === row.id ? null : row.id))}>
                      <span className="as-hotspots__rank">{row.rank ?? "–"}</span>
                      <span className="as-hotspots__label">{row.label}</span>
                      {row.waitsOn ? <span className="as-hotspots__waits">waiting</span> : null}
                    </button>
                  </th>
                  <td className="as-hotspots__reach">
                    <span className="as-hotspots__count">{row.reach.length}</span>
                    <span className="as-hotspots__track">
                      <span className="as-hotspots__fill" style={{ width: `${view.maxReach ? (row.reach.length / view.maxReach) * 100 : 0}%` }} />
                    </span>
                  </td>
                  <td className="as-hotspots__number">
                    <span className="as-hotspots__track">
                      <span className="as-hotspots__fill" style={{ width: `${barOf(row.value)}%` }} />
                    </span>
                    {editable ? (
                      <ValueInput row={row} label={name} made={row.of === undefined ? undefined : numberText(row.value!, number.unit)} onSet={(value) => onSetValue(row.id, value)} />
                    ) : (
                      <span className="as-hotspots__count">{row.value === undefined ? "–" : hotspotValue(number, row.value)}</span>
                    )}
                    {row.of !== undefined ? (
                      <span className="as-hotspots__of" title={`The ${togetherWord(view.together)} of the ${row.of} ${row.of === 1 ? "part" : "parts"} inside that ${row.of === 1 ? "has" : "have"} one`}>
                        {togetherWord(view.together)} of {row.of}
                      </span>
                    ) : null}
                  </td>
                  <td className="as-hotspots__acts">
                    <button type="button" className="as-btn" title={`Show ${row.label} in the diagram`} aria-label={`Show ${row.label} in the diagram`} onClick={() => onShow(row.id)}>
                      Show
                    </button>
                    {row.parts ? (
                      <button type="button" className="as-btn" title={`Rank what is inside ${row.label}`} aria-label={`Rank what is inside ${row.label}`} onClick={() => onInside(row.id)}>
                        ⊞ {row.parts}
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
