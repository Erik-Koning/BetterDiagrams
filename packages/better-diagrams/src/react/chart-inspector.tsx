/**
 * chart-inspector.tsx — a chart's settings, and a box's values on one.
 *
 * Everything that can be done to a chart with the pointer can be done here
 * with the keyboard: name its axes and corners, add, name, order and remove
 * columns and rows, and type what a box is worth instead of dragging it there.
 */
import { useEffect, useState } from "react";
import { isBanded, scaleOf, validateAxes, valueProblem, type ChartAt, type ChartAxes, type ChartAxis, type ChartBand } from "../contract/charts";
import type { BandChange } from "../contract/chart-edit";
import { InspectorSection } from "./chrome";
import { ColorField } from "./color-field";
import { SearchSelect } from "./SearchSelect";
import { UiIcon } from "./ui-icons";

/** A field that says its piece when it is left, or on Enter: one edit, one undo step. */
function Field({ value, label, placeholder, narrow, onCommit }: { value: string; label: string; placeholder?: string; narrow?: boolean; onCommit: (next: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft.trim() !== value) onCommit(draft.trim());
    else setDraft(value);
  };
  return (
    <input
      className={`as-input as-chartfield${narrow ? " as-chartfield--narrow" : ""}`}
      value={draft}
      placeholder={placeholder ?? label}
      aria-label={label}
      title={label}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") setDraft(value);
      }}
    />
  );
}

const numeric = (words: string): number | undefined => (words.trim() === "" || !Number.isFinite(Number(words)) ? undefined : Number(words));
const CORNERS = ["Top left", "Top right", "Bottom left", "Bottom right"];

/** A list of columns, rows or stages: each named, moved along, coloured and removed. */
function Bands({ which, axis, onBands, onColor }: { which: "x" | "y"; axis: ChartAxis; onBands: (change: BandChange) => void; onColor: (index: number, color: string, continuous: boolean) => void }) {
  const bands = axis.bands ?? [];
  const banded = isBanded(axis);
  const one = !banded ? "stage" : which === "x" ? "column" : "row";
  const [open, setOpen] = useState(0);
  const at = Math.min(open, bands.length - 1);
  const band: ChartBand | undefined = bands[at];
  if (!bands.length) {
    return (
      <button type="button" className="as-btn" title={which === "x" ? "Named columns in place of a scale" : "Named rows in place of a scale"} onClick={() => onBands({ type: "add" })}>
        Make {which === "x" ? "columns" : "rows"}
      </button>
    );
  }
  return (
    <>
      <SearchSelect
        value={String(at)}
        options={bands.map((b, i) => ({ value: String(i), label: b.name }))}
        onChange={(value) => setOpen(Number(value))}
        aria-label={`Which ${one}`}
        title={`Which ${one} the controls beside it are for`}
      />
      <Field key={`${at}`} value={band!.name} label={`Name of the ${one}`} onCommit={(name) => onBands({ type: "rename", index: at, name })} />
      <button type="button" className="as-btn as-btn--icon" disabled={at === 0} aria-label={`Move the ${one} ${which === "x" ? "left" : "up"}`} title={`Move the ${one} ${which === "x" ? "left" : "up"}`} onClick={() => { onBands({ type: "move", index: at, to: at - 1 }); setOpen(at - 1); }}>
        {which === "x" ? "←" : "↑"}
      </button>
      <button type="button" className="as-btn as-btn--icon" disabled={at === bands.length - 1} aria-label={`Move the ${one} ${which === "x" ? "right" : "down"}`} title={`Move the ${one} ${which === "x" ? "right" : "down"}`} onClick={() => { onBands({ type: "move", index: at, to: at + 1 }); setOpen(at + 1); }}>
        {which === "x" ? "→" : "↓"}
      </button>
      {banded ? (
        <ColorField label={`Colour of the ${one}`} value={band!.color} fallback="#94a3b8" title={`Colour of the ${one}`} onColor={(color, { continuous }) => onColor(at, color, continuous)} />
      ) : null}
      {banded && band!.color ? (
        <button type="button" className="as-btn" title="Take the colour off" onClick={() => onBands({ type: "set", index: at, band: { color: undefined } })}>
          No colour
        </button>
      ) : null}
      {banded && which === "y" ? (
        <>
          <Field key={`line-${at}`} value={band!.line ?? ""} label="Line under it" placeholder="Line under it, by name" onCommit={(line) => onBands({ type: "set", index: at, band: { line: line || undefined } })} />
          <label className="as-check" title="Its boxes stand as high as their level says, and a curve joins them">
            <input type="checkbox" checked={!!band!.curve} onChange={(event) => onBands({ type: "set", index: at, band: { curve: event.target.checked || undefined } })} />
            Curve
          </label>
        </>
      ) : null}
      <button type="button" className="as-btn as-btn--icon" aria-label={`Add a ${one} after it`} title={`Add a ${one} after it`} onClick={() => { onBands({ type: "add", after: at }); setOpen(at + 1); }}>
        +
      </button>
      <button type="button" className="as-btn as-btn--icon" disabled={bands.length < 2} aria-label={`Remove the ${one}`} title={`Remove the ${one}; what stands in it goes to the one beside it`} onClick={() => { onBands({ type: "remove", index: at }); setOpen(Math.max(0, at - 1)); }}>
        <UiIcon name="close" />
      </button>
    </>
  );
}

/** Everything about a chart that isn't where its boxes stand. */
export function ChartFields({ axes = validateAxes(undefined), onAxes, onBands }: { axes?: ChartAxes; onAxes: (next: ChartAxes, continuous?: boolean) => void; onBands: (which: "x" | "y", change: BandChange) => void }) {
  const set = (which: "x" | "y", patch: Partial<ChartAxis>) => onAxes(validateAxes({ ...axes, [which]: { ...axes[which], ...patch } }));
  const section = (which: "x" | "y") => {
    const axis = axes[which];
    const scale = !isBanded(axis);
    const names = which === "x" ? ["Left end", "Right end"] : ["Bottom end", "Top end"];
    return (
      <InspectorSection caption={which === "x" ? "Across" : "Up"}>
        <Field value={axis.label ?? ""} label={which === "x" ? "What runs across" : "What runs up"} onCommit={(label) => set(which, { label: label || undefined })} />
        {scale ? (
          <>
            <Field narrow value={axis.from ?? ""} label={names[0]} onCommit={(from) => set(which, { from: from || undefined })} />
            <Field narrow value={axis.to ?? ""} label={names[1]} onCommit={(to) => set(which, { to: to || undefined })} />
            <Field narrow value={axis.min === undefined ? "" : String(axis.min)} label="Lowest number" placeholder="0" onCommit={(v) => set(which, { min: numeric(v) })} />
            <Field narrow value={axis.max === undefined ? "" : String(axis.max)} label="Highest number" placeholder="1" onCommit={(v) => set(which, { max: numeric(v) })} />
          </>
        ) : null}
        <Bands
          which={which}
          axis={axis}
          onBands={(change) => onBands(which, change)}
          onColor={(index, color, continuous) => onAxes(validateAxes({ ...axes, [which]: { ...axis, bands: axis.bands!.map((b, i) => (i === index ? { ...b, color } : b)) } }), continuous)}
        />
      </InspectorSection>
    );
  };
  const bare = !axes.x.bands?.length && !axes.y.bands?.length;
  return (
    <>
      {section("x")}
      {section("y")}
      {bare ? (
        <InspectorSection caption="Corners">
          {CORNERS.map((corner, i) => (
            <Field
              key={corner}
              narrow
              value={axes.quadrants?.[i] ?? ""}
              label={corner}
              onCommit={(name) => onAxes(validateAxes({ ...axes, quadrants: CORNERS.map((_, j) => (j === i ? name : (axes.quadrants?.[j] ?? ""))) }))}
            />
          ))}
        </InspectorSection>
      ) : null}
    </>
  );
}

/** What boxes on a chart are worth. One, or several that share a chart. */
export function ChartValueFields({ axes, ats, onChange }: { axes: ChartAxes; ats: ReadonlyArray<ChartAt | undefined>; onChange: (patch: Partial<ChartAt>) => void }) {
  const one = (which: "x" | "y") => {
    const axis = axes[which];
    const values = ats.map((at) => at?.[which]);
    const mixed = values.some((v) => v !== values[0]);
    const name = axis.label ?? (which === "x" ? "Across" : "Up");
    if (isBanded(axis)) {
      return (
        <SearchSelect
          key={which}
          value={String(values[0] ?? "")}
          mixed={mixed}
          options={axis.bands!.map((b) => ({ value: b.name, label: b.name }))}
          onChange={(value) => onChange({ [which]: value })}
          aria-label={which === "x" ? "Column" : "Row"}
          title={which === "x" ? "Which column it is in" : "Which row it is in"}
        />
      );
    }
    const { min, max } = scaleOf(axis);
    const wrong = !mixed && valueProblem(axis, values[0]) === "outside";
    return (
      <label key={which} className={`as-chartvalue${wrong ? " as-chartvalue--wrong" : ""}`} title={`${name}, from ${axis.from ? `${axis.from} (${min})` : min} to ${axis.to ? `${axis.to} (${max})` : max}`}>
        <span>{name}</span>
        <Field
          narrow
          value={mixed ? "" : String(values[0] ?? "")}
          placeholder={mixed ? "Mixed" : `${min}–${max}`}
          label={name}
          onCommit={(words) => {
            const value = numeric(words);
            if (value !== undefined) onChange({ [which]: value });
          }}
        />
      </label>
    );
  };
  const curved = isBanded(axes.y) && ats.every((at) => axes.y.bands!.find((b) => b.name === at?.y)?.curve);
  const levels = ats.map((at) => at?.level ?? 0.5);
  return (
    <InspectorSection caption="On the chart">
      {one("x")}
      {one("y")}
      {curved ? (
        <label className="as-chartvalue" title="How high it stands in its row, from 0 at the foot to 1 at the top">
          <span>Level</span>
          <Field
            narrow
            value={levels.some((v) => v !== levels[0]) ? "" : String(levels[0])}
            label="Level"
            placeholder="0–1"
            onCommit={(words) => {
              const value = numeric(words);
              if (value !== undefined) onChange({ level: Math.min(1, Math.max(0, value)) });
            }}
          />
        </label>
      ) : null}
    </InspectorSection>
  );
}
