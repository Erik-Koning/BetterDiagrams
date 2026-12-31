/**
 * ChartFrame.tsx — a chart on the canvas: a frame whose boxes stand on values.
 *
 * What is drawn is `chartMarks`, the list a picture and a slide draw from too.
 * On top of it are the things only a canvas has: the names of columns and rows
 * can be changed where they are, a cell takes a new box where it is
 * double-clicked, and while a box is dragged the chart says what it would be
 * worth there.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type MutableRefObject, type ReactNode, type Ref } from "react";
import { useNodesStore } from "@xyflow/react";
import {
  chartArrow,
  chartHeads,
  chartMarks,
  chartPlan,
  isBanded,
  validateAxes,
  valuesAt,
  type ChartAt,
  type ChartAxes,
  type ChartBox,
  type ChartHead,
  type ChartPlan,
} from "../contract/charts";
import type { DiagramNodeData } from "../contract/schema";
import { useStudio } from "./context";

/** What the canvas shows of a chart's boxes, live: where they are now, and which one is in the hand. */
interface LiveBox extends ChartBox {
  dragging?: boolean;
}

/** The smallest a chart can be drawn and still hold what is in it. */
export function chartFloor(axes: ChartAxes | undefined, label: string, boxes: readonly ChartBox[]): { w: number; h: number } {
  const { w, h } = chartPlan({ label, w: 0, h: 0, axes }, boxes);
  return { w, h };
}

/** A chart's boxes as they are on the canvas this moment. */
export function useChartBoxes(id: string): LiveBox[] {
  const key = useNodesStore(
    useCallback(
      (state) => {
        const out: LiveBox[] = [];
        for (const n of state.nodes) {
          if (n.parentId !== id || n.hidden) continue;
          const data = n.data as DiagramNodeData;
          if (data.attached || data.outside !== undefined) continue;
          out.push({
            id: n.id,
            kind: data.kind as string,
            label: data.label,
            x: Math.round(n.position.x),
            y: Math.round(n.position.y),
            w: n.width ?? n.measured?.width ?? 0,
            h: n.height ?? n.measured?.height ?? 0,
            ...(data.at ? { at: data.at } : {}),
            ...(n.dragging ? { dragging: true } : {}),
          });
        }
        return JSON.stringify(out);
      },
      [id],
    ),
  );
  return useMemo(() => JSON.parse(key) as LiveBox[], [key]);
}

/** The middle of the one box being dragged onto this chart from outside it, in the chart's own measure: where it would stand if let go. */
function useIncoming(id: string): { x: number; y: number } | undefined {
  const key = useNodesStore(
    useCallback(
      (state) => {
        const inHand = state.nodes.filter((n) => n.dragging);
        if (!inHand.length) return "";
        const byId = new Map(state.nodes.map((n) => [n.id, n]));
        const corner = (n: (typeof state.nodes)[number]) => {
          let [x, y] = [n.position.x, n.position.y];
          for (let up = n.parentId ? byId.get(n.parentId) : undefined, d = 0; up && d < 100; up = up.parentId ? byId.get(up.parentId) : undefined, d++) {
            x += up.position.x;
            y += up.position.y;
          }
          return { x, y };
        };
        const held = new Set(inHand.map((n) => n.id));
        const [one, ...rest] = inHand.filter((n) => !n.parentId || !held.has(n.parentId));
        const chart = byId.get(id);
        if (!one || rest.length || one.id === id || one.parentId === id || !chart?.className?.includes("as-node--droptarget")) return "";
        const [at, from] = [corner(one), corner(chart)];
        return `${Math.round(at.x - from.x + (one.width ?? one.measured?.width ?? 0) / 2)},${Math.round(at.y - from.y + (one.height ?? one.measured?.height ?? 0) / 2)}`;
      },
      [id],
    ),
  );
  return useMemo(() => {
    if (!key) return undefined;
    const [x, y] = key.split(",").map(Number);
    return { x, y };
  }, [key]);
}

/** A value as a person says it: the band's name, or the number to two places. */
const said = (value: number | string | undefined) => (typeof value === "number" ? String(Math.round(value * 100) / 100) : (value ?? ""));

/** While a box is dragged: the column and row it is over, or lines from it to each scale with the value there. */
function Reading({ axes, plan, point, at }: { axes: ChartAxes; plan: ChartPlan; point: { x: number; y: number }; at: ChartAt }) {
  const { plot, cols, rows } = plan;
  const [xBands, yBands] = [isBanded(axes.x), isBanded(axes.y)];
  const col = cols.find((c) => c.name === at.x);
  const row = rows.find((r) => r.name === at.y);
  const cell = {
    x: xBands && col ? col.from : plot.x,
    y: yBands && row ? row.from : plot.y,
    w: xBands && col ? col.size : plot.w,
    h: yBands && row ? row.size : plot.h,
  };
  const pill = (x: number, y: number, words: string) => {
    const w = 14 + words.length * 6.6;
    return (
      <g transform={`translate(${Math.round(x - w / 2)} ${Math.round(y - 9)})`}>
        <rect className="as-chart__pill" width={w} height={18} rx={9} />
        <text className="as-chart__pilltext" x={w / 2} y={12.5} textAnchor="middle">
          {words}
        </text>
      </g>
    );
  };
  return (
    <g className="as-chart__reading">
      {xBands || yBands ? <rect className="as-chart__cell" x={cell.x} y={cell.y} width={cell.w} height={cell.h} /> : null}
      {xBands ? null : <line className="as-chart__cross" x1={point.x} y1={point.y} x2={point.x} y2={plot.y + plot.h} />}
      {yBands ? null : <line className="as-chart__cross" x1={plot.x} y1={point.y} x2={point.x} y2={point.y} />}
      {xBands ? null : pill(point.x, plot.y + plot.h, said(at.x))}
      {yBands ? null : pill(plot.x, point.y, said(at.y))}
    </g>
  );
}

/** One name of a column or a row being changed, laid over where it is written. */
function HeadField({ head, onDone }: { head: ChartHead; onDone: (name: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const finish = (name: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(name);
  };
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const w = Math.max(90, Math.min(head.w - 8, 220));
  return (
    <input
      ref={ref}
      className="as-chart__headfield nodrag nopan"
      style={{ left: head.x + (head.axis === "x" ? (head.w - w) / 2 : 4), top: head.y + head.h / 2 - 13, width: w }}
      defaultValue={head.name}
      aria-label={head.axis === "x" ? "Column name" : "Row name"}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") finish(event.currentTarget.value);
        else if (event.key === "Escape") finish(null);
      }}
      onBlur={(event) => finish(event.currentTarget.value)}
    />
  );
}

export const ChartFrame = memo(function ChartFrame({
  id,
  data,
  width,
  height,
  className,
  style,
  hostRef,
  still,
  children,
}: {
  id: string;
  data: DiagramNodeData;
  width: number;
  height: number;
  className: string;
  style: CSSProperties;
  hostRef: Ref<HTMLDivElement>;
  /** Shown and not changed here: a reader's, or a stand-in for a chart on another level. */
  still: boolean;
  /** What goes on its title bar. */
  children: ReactNode;
}) {
  const { changeChartBands, addOnChart } = useStudio();
  const axes = useMemo(() => data.axes ?? validateAxes(undefined), [data.axes]);
  const boxes = useChartBoxes(id);
  const [naming, setNaming] = useState<{ axis: "x" | "y"; index: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const incoming = useIncoming(id);

  const { plan, marks, heads, held } = useMemo(() => {
    const frame = { label: data.label, w: width, h: height, axes };
    // The box in the hand is worth where it is now, so a curve through it follows.
    const inHand = boxes.filter((b) => b.dragging);
    let live = boxes;
    let held: { point: { x: number; y: number }; at: ChartAt } | undefined;
    if (inHand.length) {
      const still = chartPlan(frame, boxes);
      const { plot } = still;
      live = boxes.map((b) => (b.dragging ? { ...b, at: valuesAt(axes, still, { x: b.x + b.w / 2, y: b.y + b.h / 2 }) } : b));
      const [one] = inHand;
      const point = { x: one.x + one.w / 2, y: one.y + one.h / 2 };
      const over = point.x >= plot.x && point.x <= plot.x + plot.w && point.y >= plot.y && point.y <= plot.y + plot.h;
      if (inHand.length === 1 && over) held = { point, at: valuesAt(axes, still, point) };
    }
    const plan = chartPlan(frame, live);
    if (incoming && !held) {
      const { plot } = plan;
      const over = incoming.x >= plot.x && incoming.x <= plot.x + plot.w && incoming.y >= plot.y && incoming.y <= plot.y + plot.h;
      if (over) held = { point: incoming, at: valuesAt(axes, plan, incoming) };
    }
    return { plan, marks: chartMarks(axes, plan), heads: chartHeads(axes, plan), held };
  }, [axes, boxes, incoming, data.label, width, height]);

  /** Where a pointer is in the chart's own measure, whatever the zoom. */
  const pointOf = (event: ReactMouseEvent) => {
    const box = root.current?.getBoundingClientRect();
    if (!box?.width) return null;
    return { x: ((event.clientX - box.left) / box.width) * width, y: ((event.clientY - box.top) / box.height) * height };
  };
  const onDoubleClick = (event: ReactMouseEvent) => {
    event.stopPropagation();
    if (still) return;
    const p = pointOf(event);
    if (!p) return;
    const head = heads.find((h) => p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h);
    if (head) return setNaming({ axis: head.axis, index: head.index });
    const { plot } = plan;
    if (p.x < plot.x || p.x > plot.x + plot.w || p.y < plot.y || p.y > plot.y + plot.h) return;
    addOnChart(id, valuesAt(axes, plan, p), p);
  };
  const named = naming && heads.find((h) => h.axis === naming.axis && h.index === naming.index);
  const adders = still ? [] : (["x", "y"] as const).filter((axis) => isBanded(axes[axis]));

  return (
    <div
      ref={(el) => {
        (root as MutableRefObject<HTMLDivElement | null>).current = el;
        if (typeof hostRef === "function") hostRef(el);
        else if (hostRef) (hostRef as { current: HTMLDivElement | null }).current = el;
      }}
      className={`as-group as-chart${className}`}
      style={style}
      onDoubleClick={onDoubleClick}
    >
      <svg className="as-chart__marks" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={chartWords(data.label, axes)}>
        {marks.map((mark, i) => {
          if (mark.kind === "area") {
            return <rect key={i} className={`as-chart__area as-chart__area--${mark.color ? "own" : mark.tone}`} x={mark.x} y={mark.y} width={mark.w} height={mark.h} {...(mark.color ? { style: { fill: mark.color } } : {})} />;
          }
          if (mark.kind === "line") {
            return (
              <g key={i} className={`as-chart__line as-chart__line--${mark.tone}`}>
                <line x1={mark.x1} y1={mark.y1} x2={mark.x2} y2={mark.y2} {...(mark.dash ? { strokeDasharray: mark.dash.join(" ") } : {})} />
                {mark.arrow ? <path d={chartArrow(mark.x1, mark.y1, mark.x2, mark.y2)} /> : null}
              </g>
            );
          }
          if (mark.kind === "curve") return <path key={i} className="as-chart__curve" d={mark.d} {...(mark.color ? { style: { stroke: mark.color } } : {})} />;
          return (
            <text
              key={i}
              className={`as-chart__text as-chart__text--${mark.tone}`}
              x={mark.x}
              y={mark.y}
              fontSize={mark.size}
              fontWeight={mark.weight}
              textAnchor={mark.anchor}
              {...(mark.rotateDeg === undefined ? {} : { transform: `rotate(${mark.rotateDeg} ${mark.x} ${mark.y})` })}
              {...(mark.color ? { style: { fill: `color-mix(in srgb, ${mark.color} 55%, var(--as-text))` } } : {})}
            >
              {mark.text}
            </text>
          );
        })}
        {[...plan.marks].map(([boxId, at]) => {
          const box = boxes.find((b) => b.id === boxId);
          return box && !box.dragging ? (
            <g key={boxId} className="as-chart__lead">
              <line x1={box.x + box.w / 2} y1={box.y + box.h / 2} x2={at.x} y2={at.y} />
              <circle cx={at.x} cy={at.y} r={2.5} />
            </g>
          ) : null;
        })}
        {held ? <Reading axes={axes} plan={plan} {...held} /> : null}
      </svg>
      <div className="as-group__label as-chart__title" style={{ height: Math.max(20, plan.strips.title) }}>
        {children}
      </div>
      {adders.map((axis) => {
        const last = heads.filter((h) => h.axis === axis).pop();
        if (!last) return null;
        const place = axis === "x" ? { left: last.x + last.w - 24, top: last.y + last.h / 2 - 9 } : { left: last.x + last.w - 24, top: last.y + last.h - 22 };
        const words = axis === "x" ? "Add a column" : "Add a row";
        return (
          <button
            key={axis}
            type="button"
            className="as-chart__add nodrag nopan"
            style={place}
            title={words}
            aria-label={words}
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              changeChartBands(id, axis, { type: "add" });
              setNaming({ axis, index: heads.filter((h) => h.axis === axis).length });
            }}
          >
            +
          </button>
        );
      })}
      {named ? (
        <HeadField
          key={`${named.axis}${named.index}`}
          head={named}
          onDone={(name) => {
            setNaming(null);
            if (name?.trim() && name.trim() !== named.name) changeChartBands(id, named.axis, { type: "rename", index: named.index, name });
          }}
        />
      ) : null}
    </div>
  );
});

/** What a chart is, in words, for a reader who can't see it. */
export function chartWords(label: string, axes: ChartAxes): string {
  const one = (axis: ChartAxes["x"], fallback: string) =>
    axis.bands?.length ? `${axis.label ? `${axis.label}: ` : ""}${axis.bands.map((b) => b.name).join(", ")}` : `${axis.label ?? fallback}${axis.from || axis.to ? ` from ${axis.from ?? "low"} to ${axis.to ?? "high"}` : ""}`;
  return `${label.trim() || "Chart"}. Across: ${one(axes.x, "a scale")}. Up: ${one(axes.y, "a scale")}.`;
}
