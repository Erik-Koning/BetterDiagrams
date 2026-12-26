/**
 * conditions.ts — the condition language a document's rules are written in:
 * `{ field, equals | in | gt | … }`, combined with `all`, `any` and `not`.
 * Style rules (style-rules.ts) choose what an element looks like with it;
 * gates (gates.ts) say when a task may start with it. Data, never code:
 * bounded in depth and size, with no regular expressions, so no condition
 * can be made to run for ever, and a path never walks through a prototype.
 *
 * Zero dependencies: everything that reads a document imports it, and it
 * imports nothing, so the modules above can't go round in a circle.
 */

/** How deep `all`/`any`/`not` may nest. */
export const MAX_CONDITION_DEPTH = 4;
/** How many tests one rule's condition may hold in all. */
export const MAX_CONDITION_TESTS = 24;
/** How many values an `in`/`notIn` list may hold. */
export const MAX_CONDITION_VALUES = 64;

const MAX_TEXT_VALUE_LENGTH = 200;
const MAX_FIELD_PATH_LENGTH = 120;
const MAX_FIELD_PATH_SEGMENTS = 8;

/** The word a comparison may use for today's date, `YYYY-MM-DD`. */
export const TODAY_TOKEN = "$today";
/**
 * The word a comparison may use for this moment, as a date-time — on its own
 * or shifted by a duration, `"$now-30m"`, `"$now+2h"` — so a rule can ask
 * "not heard from in half an hour" of a `data.updatedAt`.
 */
export const NOW_TOKEN = "$now";

/** What a condition reads the time from: today's date (`YYYY-MM-DD`) and this moment (ms since 1970). */
export interface Clock {
  today: string;
  now: number;
}

/** A duration — `90s`, `15m`, `2h`, `1d` — in ms, or null when it isn't one. */
export function parseDuration(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const m = /^\s*(\d+(?:\.\d+)?)\s*(s|m|h|d)\s*$/i.exec(raw);
  if (!m) return null;
  const unit = { s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[m[2]!.toLowerCase() as "s" | "m" | "h" | "d"];
  const ms = Number(m[1]) * unit;
  return Number.isFinite(ms) ? ms : null;
}

/** `$now`, `$now-30m` or `$now+2h` as a moment, else null. */
function nowBound(raw: string, now: number): number | null {
  if (raw === NOW_TOKEN) return now;
  const m = /^\$now\s*([+-])\s*(.+)$/.exec(raw);
  if (!m) return null;
  const by = parseDuration(m[2]);
  return by === null ? null : m[1] === "-" ? now - by : now + by;
}

/** A value written as a date-time — `2026-12-09T14:02:11Z` and the like — in ms; else NaN. */
export const dateTimeMs = (v: unknown): number =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) ? Date.parse(v) : NaN;

/** A value a condition compares against. */
export type StyleValue = string | number | boolean | null;

/**
 * One test of one field. Every operator given must hold (`gte` with `lt` is
 * a range). A field that holds a LIST — `tags`, `assignees`, an array in
 * `data` — passes `equals`, `in` and `contains` when any one item does.
 */
export interface StyleTest {
  /**
   * What to read: `data.<key>` (dots go deeper), a built-in field (`kind`,
   * `status`, `tags`, `priority`, …), a computed one (`COMPUTED_NODE_FIELDS`),
   * or on an edge `source.<field>` / `target.<field>`, and on a node
   * `parent.<field>`, to ask about the element next door.
   */
  field: string;
  /** Equal to. Loose between kinds: 3 equals "3", true equals "true", null equals a missing value. */
  equals?: StyleValue;
  /** Not equal to — a missing value is not equal to anything but null. */
  notEquals?: StyleValue;
  /** Equal to one of these. */
  in?: StyleValue[];
  /** Equal to none of these. */
  notIn?: StyleValue[];
  /** Has a value: not missing, null, "" or an empty list (false and 0 are values). */
  exists?: boolean;
  /** Numbers compare as numbers; other text compares as text, so `YYYY-MM-DD` dates order by date. `"$today"` is today's date. */
  gt?: number | string;
  /** At least — compared as `gt` is. */
  gte?: number | string;
  /** Less than — compared as `gt` is. */
  lt?: number | string;
  /** At most — compared as `gt` is. */
  lte?: number | string;
  /** A substring of the text (any case), or one item of a list. */
  contains?: StyleValue;
  /** The text begins with this (any case). */
  startsWith?: string;
}

/** A test of one field, or `all` / `any` of several conditions, or `not` one. Nested at most `MAX_CONDITION_DEPTH` deep. */
export type StyleCondition =
  | StyleTest
  | { all: StyleCondition[] }
  | { any: StyleCondition[] }
  | { not: StyleCondition };

export const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Keys a path must never walk through: reading them reaches a prototype, not the document. */
export const FORBIDDEN_SEGMENTS = new Set(["__proto__", "prototype", "constructor"]);

/** A field path, checked: dotted, bounded, and never through a prototype key. */
function fieldPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const path = raw.trim();
  if (!path || path.length > MAX_FIELD_PATH_LENGTH) return null;
  const segments = path.split(".");
  if (segments.length > MAX_FIELD_PATH_SEGMENTS) return null;
  if (segments.some((s) => !s || FORBIDDEN_SEGMENTS.has(s))) return null;
  return path;
}

function styleValue(raw: unknown): StyleValue | undefined {
  if (raw === null) return null;
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : undefined;
  if (typeof raw === "string") return [...raw].slice(0, MAX_TEXT_VALUE_LENGTH).join("");
  return undefined;
}

function boundValue(raw: unknown): number | string | undefined {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : undefined;
  if (typeof raw === "string" && raw.trim()) return [...raw.trim()].slice(0, MAX_TEXT_VALUE_LENGTH).join("");
  return undefined;
}

const VALUE_OPS = ["equals", "notEquals", "contains"] as const;
const LIST_OPS = ["in", "notIn"] as const;
const BOUND_OPS = ["gt", "gte", "lt", "lte"] as const;
export const TEST_OPS: ReadonlySet<string> = new Set([...VALUE_OPS, ...LIST_OPS, ...BOUND_OPS, "exists", "startsWith"]);

const hasOwn = (r: Record<string, unknown>, key: string): boolean => Object.prototype.hasOwnProperty.call(r, key);

/**
 * The operators of one test, from an object that holds them (besides `skip`,
 * the `field` key). Null unless EVERY other key is an operator with a value
 * it takes: a test that lost a misspelt or malformed operator would match
 * more than its author meant.
 */
function testOps(r: Record<string, unknown>, skip?: string): Omit<StyleTest, "field"> | null {
  for (const key of Object.keys(r)) if (key !== skip && !TEST_OPS.has(key)) return null;
  const out: Omit<StyleTest, "field"> = {};
  for (const op of VALUE_OPS) {
    if (!hasOwn(r, op)) continue;
    const v = styleValue(r[op]);
    if (v === undefined) return null;
    out[op] = v;
  }
  for (const op of LIST_OPS) {
    if (!hasOwn(r, op)) continue;
    const list = Array.isArray(r[op]) ? (r[op] as unknown[]) : [r[op]];
    if (!list.length || list.length > MAX_CONDITION_VALUES) return null;
    const values = list.map(styleValue);
    if (values.some((v) => v === undefined)) return null;
    out[op] = values as StyleValue[];
  }
  for (const op of BOUND_OPS) {
    if (!hasOwn(r, op)) continue;
    const v = boundValue(r[op]);
    if (v === undefined) return null;
    out[op] = v;
  }
  if (hasOwn(r, "exists")) {
    if (typeof r.exists === "boolean") out.exists = r.exists;
    else if (r.exists === "true" || r.exists === "false") out.exists = r.exists === "true";
    else return null;
  }
  if (hasOwn(r, "startsWith")) {
    if (typeof r.startsWith !== "string" || !r.startsWith) return null;
    out.startsWith = [...r.startsWith].slice(0, MAX_TEXT_VALUE_LENGTH).join("");
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Coerce a condition — all of it or none of it. Any part that can't be read
 * (a misspelt operator, a path through a prototype key, a value of the wrong
 * shape, too deep, too many tests) makes the WHOLE condition unreadable, and
 * its rule is dropped: leaving the part out would quietly widen an `all` (or
 * a `not` of an `any`) to elements its author never meant to mark.
 *
 * Canonical forms pass through; two shorthands a model reaches for are
 * repaired into them: a LIST of conditions means `all`, and an object keyed
 * by field paths — `{ "data.agentValidated": true }`, or
 * `{ "data.score": { "lt": 0.5 } }` — means each of those holds.
 */
/** A condition as a document wrote it, checked — all of it or none of it (see `validateCondition`). */
export function readCondition(raw: unknown): StyleCondition | null {
  return validateCondition(raw, 1, { tests: MAX_CONDITION_TESTS });
}

export function validateCondition(raw: unknown, depth: number, budget: { tests: number }): StyleCondition | null {
  if (depth > MAX_CONDITION_DEPTH) return null;
  if (Array.isArray(raw)) return validateCondition({ all: raw }, depth, budget);
  if (!isRecord(raw)) return null;
  const keys = Object.keys(raw);

  for (const combinator of ["all", "any"] as const) {
    if (!hasOwn(raw, combinator)) continue;
    // `{ all: [...], "data.x": 1 }` — the stray key would be lost.
    if (keys.length !== 1) return null;
    const list = Array.isArray(raw[combinator]) ? (raw[combinator] as unknown[]) : [raw[combinator]];
    if (!list.length) return null;
    const parts: StyleCondition[] = [];
    for (const c of list) {
      const part = validateCondition(c, depth + 1, budget);
      if (!part) return null;
      parts.push(part);
    }
    // One part is that part: `all` of one condition says nothing more.
    return parts.length === 1 ? parts[0]! : combinator === "all" ? { all: parts } : { any: parts };
  }
  if (hasOwn(raw, "not")) {
    if (keys.length !== 1) return null;
    const inner = validateCondition(raw.not, depth + 1, budget);
    return inner ? { not: inner } : null;
  }
  if (hasOwn(raw, "field")) {
    const field = fieldPath(raw.field);
    const ops = field ? testOps(raw, "field") : null;
    if (!field || !ops || budget.tests <= 0) return null;
    budget.tests--;
    return { field, ...ops };
  }
  // The keyed shorthand: every key a field path, every value a value or an
  // object of operators.
  const tests: StyleCondition[] = [];
  for (const [key, value] of Object.entries(raw)) {
    const field = TEST_OPS.has(key) ? null : fieldPath(key);
    if (!field) return null;
    const v = isRecord(value) ? undefined : styleValue(value);
    const ops = isRecord(value) ? testOps(value) : v === undefined ? null : { equals: v };
    if (!ops || budget.tests <= 0) return null;
    budget.tests--;
    tests.push({ field, ...ops });
  }
  if (!tests.length) return null;
  return tests.length === 1 ? tests[0]! : { all: tests };
}

export const own = (obj: unknown, key: string): unknown =>
  isRecord(obj) && Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;

/**
 * Where an element sits is not what it is: a rule can't ask about geometry,
 * so dragging a box never restyles it (and the editor needn't re-judge the
 * rules for every frame of a drag).
 */
export const GEOMETRY_FIELDS: ReadonlySet<string> = new Set(["x", "y", "w", "h", "points", "labelT", "labelAlign", "start", "end"]);

export function walk(start: unknown, segments: readonly string[]): unknown {
  let at = start;
  for (const s of segments) {
    if (FORBIDDEN_SEGMENTS.has(s)) return undefined;
    at = own(at, s);
    if (at === undefined) return undefined;
  }
  return at;
}

/** Present: not missing, null, "" or an empty list. */
const present = (v: unknown): boolean =>
  v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && v.length === 0);

/** Equality as a rule means it: 3 is "3", true is "true", null is missing, text is exact. */
function looseEquals(actual: unknown, expected: StyleValue): boolean {
  if (expected === null) return actual === null || actual === undefined;
  if (actual === null || actual === undefined) return false;
  if (typeof actual === typeof expected) return actual === expected;
  if (typeof expected === "boolean") return String(actual).trim().toLowerCase() === String(expected);
  if (typeof actual === "boolean") return typeof expected === "string" && expected.trim().toLowerCase() === String(actual);
  const a = typeof actual === "number" ? actual : typeof actual === "string" && actual.trim() ? Number(actual) : NaN;
  const b = typeof expected === "number" ? expected : expected.trim() ? Number(expected) : NaN;
  return Number.isFinite(a) && Number.isFinite(b) && a === b;
}

const numeric = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() && Number.isFinite(Number(v))) return Number(v);
  return null;
};

/** -1, 0, 1 — or null when the two can't be ordered (a boolean, a missing value, text against a number). */
function order(actual: unknown, bound: number | string, clock: Clock): number | null {
  // A moment against a moment: by the time each names, however written.
  const moment = typeof bound === "string" ? (nowBound(bound, clock.now) ?? dateTimeMs(bound)) : NaN;
  const at = dateTimeMs(actual);
  if (Number.isFinite(moment) && Number.isFinite(at)) return at === moment ? 0 : at < moment ? -1 : 1;
  const b = bound === TODAY_TOKEN ? clock.today : bound;
  const an = numeric(actual);
  const bn = numeric(b);
  if (an !== null && bn !== null) return an === bn ? 0 : an < bn ? -1 : 1;
  if (typeof actual === "string" && typeof b === "string" && an === null && bn === null) {
    return actual === b ? 0 : actual < b ? -1 : 1;
  }
  return null;
}

function passes(value: unknown, t: StyleTest, clock: Clock): boolean {
  const items: unknown[] = Array.isArray(value) ? value : [value];
  if (t.exists !== undefined && present(value) !== t.exists) return false;
  if (t.equals !== undefined && !(Array.isArray(value) && t.equals === null ? value.length === 0 : items.some((v) => looseEquals(v, t.equals!)))) return false;
  if (t.notEquals !== undefined && items.some((v) => looseEquals(v, t.notEquals!))) return false;
  if (t.in && !items.some((v) => t.in!.some((x) => looseEquals(v, x)))) return false;
  if (t.notIn && items.some((v) => t.notIn!.some((x) => looseEquals(v, x)))) return false;
  if (t.contains !== undefined) {
    const want = t.contains;
    const hit = Array.isArray(value)
      ? value.some((v) =>
          typeof v === "string" && typeof want === "string" ? v.toLowerCase() === want.toLowerCase() : looseEquals(v, want),
        )
      : typeof value === "string" && want !== null
        ? value.toLowerCase().includes(String(want).toLowerCase())
        : false;
    if (!hit) return false;
  }
  if (t.startsWith !== undefined) {
    const prefix = t.startsWith.toLowerCase();
    const hit = items.some((v) => (typeof v === "string" || typeof v === "number") && String(v).toLowerCase().startsWith(prefix));
    if (!hit) return false;
  }
  for (const op of BOUND_OPS) {
    const bound = t[op];
    if (bound === undefined) continue;
    const hit = items.some((v) => {
      const o = order(v, bound, clock);
      if (o === null) return false;
      return op === "gt" ? o > 0 : op === "gte" ? o >= 0 : op === "lt" ? o < 0 : o <= 0;
    });
    if (!hit) return false;
  }
  return true;
}

/** Whether a condition holds, reading each field it names with `read`. */
export function holds(condition: StyleCondition, read: (path: string) => unknown, clock: Clock): boolean {
  if ("all" in condition) return condition.all.every((c) => holds(c, read, clock));
  if ("any" in condition) return condition.any.some((c) => holds(c, read, clock));
  if ("not" in condition) return !holds(condition.not, read, clock);
  return passes(read(condition.field), condition, clock);
}

