/**
 * metric.ts — how a `metric` node reads its value: `data.value`, with
 * `data.unit` and an optional `data.target`, as one short line the canvas and
 * the picture exports set in large type under the metric's name.
 */

/** Units written before the number: "$12.40", not "12.40 $". */
const PREFIX_UNITS = new Set(["$", "€", "£", "¥", "₹"]);

/** A number, short: 12.4, 18.2k, 3.1M. */
export function metricNumber(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${+(n / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${+(n / 1e6).toFixed(1)}M`;
  if (abs >= 1e4) return `${+(n / 1e3).toFixed(1)}k`;
  return String(+n.toFixed(2));
}

/** What a metric shows: its value and unit as one string, and its target. Null when it has no value yet. */
export function metricText(data: Record<string, unknown> | undefined): { value: string; target?: string } | null {
  const raw = data?.value;
  if (raw === undefined || raw === null || raw === "" || typeof raw === "object") return null;
  const number = typeof raw === "number" ? metricNumber(raw) : String(raw).slice(0, 16);
  const unit = typeof data?.unit === "string" ? data.unit.trim().slice(0, 12) : "";
  // A number takes the unit, as the value does: "target $20", "target 60 min".
  const withUnit = (n: string) => (!unit ? n : PREFIX_UNITS.has(unit) ? `${unit}${n}` : unit === "%" ? `${n}%` : `${n} ${unit}`);
  const value = withUnit(number);
  const t = data?.target;
  const target = typeof t === "number" ? withUnit(metricNumber(t)) : typeof t === "string" && t.trim() ? t.trim().slice(0, 16) : undefined;
  return { value, ...(target ? { target } : {}) };
}
