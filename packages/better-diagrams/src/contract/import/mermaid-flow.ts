/**
 * import/mermaid-flow.ts — a Mermaid flow chart, read as a diagram.
 *
 * Read a character at a time, as Mermaid does: a label may hold anything its
 * brackets don't close, a line may run on, and one statement may draw many
 * boxes and many lines (`a & b --> c --> d`).
 *
 * Unplaced: the caller lays it out, the way the chart says it reads.
 */
import type { EdgeColor, EdgeHead, EdgeStyle, LayoutDirection } from "../schema";
import { cssColor, nearestEdgeColor } from "./css-colors";
import { counted, DEEPEST, Ids, TOO_DEEP, UnreadableDiagram, type ImportedDiagram } from "./imported";
import { BRACKETS, kindsOf, lookNamed, type MermaidLook } from "./mermaid-shapes";
import { Looks, cssOf, iconOf, madeOf, mermaidWords, nameAndDescription, rulesOf, type MermaidText } from "./mermaid-text";
import { lookup } from "../lookup";

export const DIRECTIONS: Readonly<Record<string, LayoutDirection>> = { TB: "down", TD: "down", BT: "up", LR: "right", RL: "left" };

interface Box {
  id: string;
  label?: string;
  description?: string;
  look?: MermaidLook;
  icon?: string;
  url?: string;
  line: number;
}
interface Line {
  id?: string;
  source: string;
  target: string;
  label: string;
  style: EdgeStyle;
  color?: EdgeColor;
  direction?: "none" | "both";
  startHead?: EdgeHead;
  endHead?: EdgeHead;
  routing?: "straight" | "orthogonal" | "curved";
  line: number;
  hidden?: boolean;
}
interface Frame {
  id: string;
  title: string;
  parent: Frame | null;
  holds: Set<string>;
  collapsed?: boolean;
  line: number;
}

const WORD = /(?:[\p{L}\p{N}\p{M}_!#$%'*+.`?\\/]|:(?!::)|-(?![-.>])|=(?!=))+/uy;
// The end of a link, then how one starts that has its words in the middle of it.
const LINK = /\s*(?:([xo<]?)(--+|==+)([-=xo>])|([xo<]?)-?(\.+)-([xo>]?)|(~~~+))/y;
const OPENED = /\s*([xo<]?)(--|==|-\.)\s*/y;
const CLOSES: Readonly<Record<string, RegExp>> = {
  "--": /\s*--+([-xo>])/y,
  "==": /\s*==+([=xo>])/y,
  "-.": /\s*\.+-([xo>]?)/y,
};
const HEADS: Readonly<Record<string, EdgeHead>> = { x: "bar", o: "circle" };

/** `key: value` pairs, as `@{ … }` holds them: over one line or several, quoted or not. */
function pairs(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, key, quoted, bare] of text.matchAll(/([\w-]+)\s*:\s*(?:"((?:[^"\\]|\\.)*)"|([^,\n]*))/g)) out[key!] = (quoted ?? bare ?? "").trim();
  return out;
}

/** The most lines read of one diagram, which is far more than one can be read with. */
const MOST_LINES = 20_000;

/** Read an opened `flowchart` or `graph`. */
export function readFlow(text: MermaidText): ImportedDiagram {
  const { body, notes } = text;
  const boxes = new Map<string, Box>();
  const lines: Line[] = [];
  const frames = new Map<string, Frame>();
  const looks = new Looks();
  const linkCss: Array<{ which: number[] | "all"; css: Record<string, string> }> = [];
  const edgeAttrs = new Map<string, Record<string, string>>();
  let open: Frame | null = null;
  const claimed = new Set<string>();
  let pos = 0;

  const starts: number[] = [0];
  for (let i = body.indexOf("\n"); i >= 0; i = body.indexOf("\n", i + 1)) starts.push(i + 1);
  const lineAt = (at: number) => {
    let [lo, hi] = [0, starts.length - 1];
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid]! <= at) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  const take = (re: RegExp): RegExpExecArray | null => {
    re.lastIndex = pos;
    const m = re.exec(body);
    if (m) pos = re.lastIndex;
    return m;
  };
  const restOfLine = () => {
    const end = body.indexOf("\n", pos);
    return body.slice(pos, end < 0 ? body.length : end);
  };
  const skipLine = () => {
    const end = body.indexOf("\n", pos);
    pos = end < 0 ? body.length : end;
  };
  /** The statement from here to its semicolon or the end of the line, one inside brackets or quotes let be. */
  const statement = () => {
    const said = /^(?:"[^"]*"|\([^)]*\)|#\w+;|[^;"(\n]|["(])*/.exec(restOfLine())![0];
    pos += said.length;
    return said.trim();
  };
  const touch = (id: string, at: number): Box => {
    let box = boxes.get(id);
    if (!box) boxes.set(id, (box = { id, line: lineAt(at) }));
    open?.holds.add(id);
    return box;
  };
  const relabel = (box: Box, raw: string) => {
    const { label, description } = nameAndDescription(raw);
    box.label = label;
    if (description) box.description = description;
    const { icon, missing } = iconOf(raw);
    if (icon) box.icon = icon;
    if (missing) notes.add(`There is no "${missing}" icon here, so ${label || box.id} has none`, box.line);
  };

  /** What `@{` opens, up to the brace that closes it. */
  const attributes = (): Record<string, string> | undefined => {
    const end = /(?:"(?:[^"\\]|\\.)*"|[^"}])*\}/y;
    end.lastIndex = pos + 2;
    const m = end.exec(body);
    if (!m) return undefined;
    pos = end.lastIndex;
    return pairs(m[0].slice(0, -1));
  };

  /** One box: its id, and its shape and words when they are said here. */
  const vertex = (): string | undefined => {
    const at = pos;
    const id = take(WORD)?.[0];
    if (!id) return undefined;
    if (body.startsWith("@{", pos)) {
      const attrs = attributes();
      if (!attrs) return undefined;
      const edge = lines.find((l) => l.id === id);
      if (edge && !boxes.has(id)) {
        edgeAttrs.set(id, attrs);
        return "";
      }
      if (attrs.view && frames.has(id) && !boxes.has(id)) {
        frames.get(id)!.collapsed = attrs.view === "collapsed";
        return "";
      }
      const box = touch(id, at);
      if (attrs.label !== undefined) relabel(box, attrs.label);
      if (attrs.shape) {
        const look = lookNamed(attrs.shape);
        if (look) box.look = look;
        else notes.add(`There is no "${attrs.shape}" shape here, so ${box.label ?? id} is a plain box`, lineAt(at));
      }
      if (attrs.icon) {
        box.look = "picture";
        const { icon } = iconOf(attrs.icon);
        if (icon) box.icon = icon;
        else notes.add(`There is no "${attrs.icon}" icon here`, lineAt(at));
      }
      if (attrs.img) {
        box.look = "picture";
        box.icon ??= "image";
        notes.add("A picture from the web isn't brought in: its place is kept, with its name", lineAt(at));
      }
    } else {
      const shape = brackets();
      if (shape === null) return undefined;
      const box = touch(id, at);
      if (shape) {
        box.look = shape.look;
        relabel(box, shape.words);
      }
    }
    for (let worn = take(/:::([\w-]+)/y); worn; worn = take(/:::([\w-]+)/y)) looks.wear(id, worn[1]!);
    return id;
  };
  /** The words in a shape's brackets; undefined when there are none here, null when they don't close. */
  const brackets = (): { look: MermaidLook; words: string } | undefined | null => {
    const from = pos;
    const lineEnd = body.indexOf("\n", from);
    // "[/" closes with "/]" or "\]", and is another shape for each: the one that comes first.
    const ends = (left: string, right: string) => {
      const end = body.indexOf(right, from + left.length);
      return end < 0 || (lineEnd >= 0 && end > lineEnd) ? Number.POSITIVE_INFINITY : end;
    };
    const near = BRACKETS.filter(([left]) => body.startsWith(left, from)).sort(([a, x], [b, y]) => b.length - a.length || (a === b ? ends(a, x) - ends(b, y) : 0));
    const opened = near.length > 0;
    for (const [left, right, look] of near) {
      const quoted = new RegExp(`\\s*("[^"]*")\\s*`, "y");
      quoted.lastIndex = from + left.length;
      const words = quoted.exec(body);
      if (words && body.startsWith(right, quoted.lastIndex)) {
        pos = quoted.lastIndex + right.length;
        return { look, words: words[1]! };
      }
      if (words) continue;
      const end = ends(left, right);
      if (!Number.isFinite(end)) continue;
      // "((a)" closes at the last bracket of a run: "f(x))" is a round box's "f(x)".
      let to = end;
      while (body.startsWith(right, to + 1) && right.length === 1 && right === ")") to += 1;
      pos = to + right.length;
      return { look, words: body.slice(from + left.length, to) };
    }
    return opened ? null : undefined;
  };
  /** One or several boxes with "&" between them. */
  const group = (): string[] | undefined => {
    const ids: string[] = [];
    do {
      take(/\s*/y);
      const id = vertex();
      if (id === undefined) return undefined;
      if (id) ids.push(id);
    } while (take(/[ \t]*&/y));
    return ids;
  };
  /** A link and its words, wherever they stand. */
  const link = (): Omit<Line, "source" | "target" | "line"> | undefined => {
    const from = pos;
    // Another statement may start on the next line: a link that opens it belongs to this one.
    const id = take(/\s*([^\s"@&|;[\](){}]+)@(?=[<xo]?(?:--|==|-\.|~~))/y)?.[1];
    const whole = take(LINK);
    let [first, stroke, last] = whole ? (whole[7] ? ["", "~", ""] : [whole[1] || whole[4] || "", whole[2] ?? "-.", whole[3] || whole[6] || ""]) : ["", "", ""];
    let label = "";
    if (whole && !(whole[2] && whole[3] === whole[2][0] && whole[2].length === 1)) {
      take(/\s*/y);
      const piped = take(/\|(?:\s*("[^"]*")\s*|([^|]*))\|/y);
      if (piped) label = piped[1] ?? piped[2]!;
    } else {
      pos = whole ? from : pos;
      const begun = take(OPENED);
      if (!begun) {
        pos = from;
        return undefined;
      }
      [first, stroke] = [begun[1]!, begun[2]!];
      const closing = CLOSES[stroke]!;
      const wordsAt = pos;
      const quoted = take(/"[^"]*"/y)?.[0];
      let end: RegExpExecArray | null = null;
      if (quoted !== undefined) end = take(closing);
      else {
        const limit = body.indexOf("\n", pos);
        for (let i = pos; i <= (limit < 0 ? body.length : limit) && !end; i++) {
          closing.lastIndex = i;
          end = closing.exec(body);
          if (end) [pos, label] = [closing.lastIndex, body.slice(wordsAt, i)];
        }
      }
      if (!end) {
        pos = from;
        return undefined;
      }
      if (quoted !== undefined) label = quoted;
      last = end[1] ?? "";
    }
    const style: EdgeStyle = stroke!.startsWith("-.") || stroke!.startsWith(".") ? "dashed" : "solid";
    const same = first && (first === last || (first === "<" && last === ">"));
    const head = HEADS[last!];
    return {
      ...(id ? { id } : {}),
      label: mermaidWords(label),
      style,
      ...(stroke === "~" ? { hidden: true } : {}),
      ...(last === ">" ? (first === "<" ? { direction: "both" as const } : {}) : { direction: "none" as const }),
      ...(head ? { endHead: head, ...(same ? { startHead: head } : {}) } : {}),
    };
  };

  const chain = (): boolean => {
    let left = group();
    if (!left) return false;
    for (;;) {
      const at = pos;
      const how = link();
      if (!how) return true;
      const right = group();
      if (!right?.length || !left.length) {
        notes.add("A line goes nowhere, so it was left out", lineAt(at));
        return !!right;
      }
      // "a & b --> c & d" is a line for each pair: a few rows of names can ask for a million.
      if (lines.length + left.length * right.length > MOST_LINES) notes.add(`More than ${MOST_LINES.toLocaleString("en-US")} lines, so the rest were left out`, lineAt(at));
      else for (const source of left) for (const target of right) lines.push({ ...how, source, target, line: lineAt(at) });
      left = right;
    }
  };

  const close = () => {
    if (!open) return;
    for (const id of open.holds) if (claimed.has(id)) open.holds.delete(id);
    for (const id of open.holds) claimed.add(id);
    const { id, parent }: Frame = open;
    open = parent;
    parent?.holds.add(id);
    claimed.delete(id);
  };
  const isOpen = (id: string): boolean => {
    for (let at = open; at; at = at.parent) if (at.id === id) return true;
    return false;
  };

  while (pos < body.length) {
    if (take(/[\s;]+/y)) continue;
    const at = pos;
    const word = /^(subgraph|end|direction|classDef|class|style|linkStyle|click|title)(?![\w-])/.exec(restOfLine())?.[1];
    // "class" and "style" are ids too, when a shape or a link follows.
    if (word && !/^\w+\s*(?:[([{>]|@\{|:::|[-=.<~]{2})/.test(restOfLine())) {
      if (word === "end") {
        pos += 3;
        if (open) close();
        else notes.add("There is an \"end\" with nothing to end", lineAt(at));
        continue;
      }
      const said = statement();
      if (word === "subgraph") {
        const named = said.slice(8).trim();
        const m = /^("[^"]*"|[^\s[]+)\s*\[\s*([\s\S]*?)\s*\]$/.exec(named);
        const name = m ? m[1]! : named;
        let id = mermaidWords(name) || `group-${frames.size + 1}`;
        let deep = 0;
        for (let up = open; up; up = up.parent) deep += 1;
        if (deep >= DEEPEST) throw new UnreadableDiagram(TOO_DEEP, lineAt(at));
        // One inside another of its name is one of its own: a group can't be in itself.
        for (let n = 2, base = id; isOpen(id); n++) id = `${base}-${n}`;
        // Opened again, it still has what it held the first time.
        for (const held of frames.get(id)?.holds ?? []) claimed.delete(held);
        const frame: Frame = frames.get(id) ?? { id, title: mermaidWords(m ? m[2]! : name), parent: open, holds: new Set(), line: lineAt(at) };
        if (m) frame.title = mermaidWords(m[2]!);
        frame.parent = open;
        frames.set(id, frame);
        open = frame;
      } else if (word === "direction") {
        const way = lookup(DIRECTIONS, said.slice(9).trim());
        if (open && way && way !== (lookup(DIRECTIONS, text.head) ?? "down")) notes.add("A group that reads another way than the chart is laid out with it", lineAt(at));
      } else if (word === "linkStyle") {
        const m = /^linkStyle\s+(default|[\d,\s]+?)\s+(?:interpolate\s+\w+\s*)?([a-z-]+\s*:[\s\S]*)$/i.exec(said);
        if (m) linkCss.push({ which: m[1] === "default" ? "all" : m[1]!.split(",").map(Number), css: cssOf(m[2]!) });
      } else if (word === "click") {
        const m = /^click\s+(\S+)\s+(?:href\s+)?"([^"]*)"/.exec(said);
        const box = m && touchable(m[1]!);
        if (box && m) box.url = m[2]!;
        else if (!m) notes.add("What a click calls in a web page isn't brought in", lineAt(at));
      } else if (word === "title") {
        text = { ...text, title: text.title ?? mermaidWords(said.slice(5)) };
      } else if (!looks.take(said)) notes.add(`Couldn't read "${said.slice(0, 60)}"`, lineAt(at));
      continue;
    }
    const good = chain();
    take(/[ \t]*/y);
    if (!good || (pos < body.length && !/[;\n]/.test(body[pos]!))) {
      if (!good) pos = Math.max(pos, at);
      notes.add(`Couldn't read "${restOfLine().trim().slice(0, 60) || body.slice(at, pos).trim().slice(0, 60)}"`, lineAt(pos));
      skipLine();
    }
  }
  function touchable(id: string): Box | undefined {
    return boxes.get(id) ?? (frames.has(id) ? undefined : touch(id, pos));
  }
  while (open) {
    notes.add(`The group "${open.title}" is never ended`, open.line);
    close();
  }

  // A line to a group's name is a line to the group, not to a box of that name.
  for (const id of frames.keys()) boxes.delete(id);
  const parentOf = new Map<string, string>();
  const within = (id: string | undefined, of: string): boolean => {
    for (let at = id; at !== undefined; at = parentOf.get(at)) if (at === of) return true;
    return false;
  };
  for (const frame of frames.values()) for (const id of frame.holds) if (!within(frame.id, id)) parentOf.set(id, frame.id);
  for (const { which, css } of linkCss) {
    const color = cssColor(css.stroke);
    const broken = !!css["stroke-dasharray"];
    for (const i of which === "all" ? lines.keys() : which) {
      const line = lines[i];
      if (!line) continue;
      if (color) line.color = nearestEdgeColor(color);
      if (broken) line.style = "dashed";
    }
  }
  const shown = lines.filter((l) => !l.hidden);
  const drawn = new Map(
    [...boxes.values()].map((box) => [
      box.id,
      { look: box.look ?? ("box" as const), label: box.label ?? box.id, into: shown.filter((l) => l.target === box.id && l.source !== box.id).length, out: shown.filter((l) => l.source === box.id && l.target !== box.id).length },
    ]),
  );
  const kindOf = kindsOf([...drawn.values()]);

  // "1: asks", "2: answers": the order a story is told in.
  const told = shown.map((l) => /^(\d+):\s*([\s\S]*)$/.exec(l.label));
  const numbers = told.flatMap((m) => (m ? [Number(m[1])] : []));
  const isStory = numbers.length > 1 && numbers.length === shown.filter((l) => l.label).length && new Set(numbers).size === numbers.length;

  const nodes = [
    ...[...frames.values()].map((f) => ({ id: f.id, label: f.title, kind: "group", parentId: parentOf.get(f.id) ?? null, ...looks.fieldsOf(f.id), ...(f.collapsed ? { collapsed: true } : {}) })),
    ...[...boxes.values()].map((box) => {
      const as = kindOf(drawn.get(box.id)!);
      const { kind } = as;
      const { look, label } = drawn.get(box.id)!;
      return {
        id: box.id,
        label: as.bare || (kind === "text" && look === "words" && !label) ? "" : label,
        kind,
        parentId: parentOf.get(box.id) ?? null,
        ...(box.icon ?? as.icon ? { icon: box.icon ?? as.icon } : {}),
        ...(box.description ? { description: box.description } : {}),
        ...(box.url ? { url: box.url } : {}),
        ...looks.fieldsOf(box.id),
      };
    }),
  ];
  const curves: Readonly<Record<string, Line["routing"]>> = { linear: "straight", step: "orthogonal", stepAfter: "orthogonal", stepBefore: "orthogonal" };
  const ids = new Ids();
  const edges = shown.map(({ line: _line, hidden: _hidden, ...l }, i) => {
    const curve = l.id ? edgeAttrs.get(l.id)?.curve : undefined;
    return {
      ...l,
      id: ids.take(l.id ?? `${l.source}-${l.target}-${i + 1}`),
      ...(isStory && told[i] ? { label: told[i]![2]!, seq: Number(told[i]![1]) } : {}),
      ...(curve ? { routing: curves[curve] ?? "curved" } : {}),
    };
  });
  const doc = madeOf(text, { nodes, edges, settings: { layout: { direction: lookup(DIRECTIONS, text.head.split(/\s/)[0]) ?? "down" }, ...rulesOf(looks) } });
  return { kind: "architecture", doc, what: "Mermaid flow chart", said: counted(["box", boxes.size], ["group", frames.size], ["line", shown.length]), notes: notes.list };
}
