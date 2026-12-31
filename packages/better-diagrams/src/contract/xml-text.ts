/**
 * xml-text.ts — reading an XML file without a browser: the command line and an
 * extension's host have no `DOMParser`.
 *
 * Elements, attributes, text and entities, with the line each element is on.
 * No namespaces are resolved: a name is given without its prefix, and with it.
 */
import { lookup } from "./lookup";

export interface XmlElement {
  /** Without its prefix: `task` of `bpmn:task`. */
  name: string;
  prefix: string;
  attrs: Readonly<Record<string, string>>;
  children: XmlElement[];
  text: string;
  line: number;
}

const NAMED: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string): string =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex: string | undefined, dec: string | undefined, name: string | undefined) => {
    if (name) return lookup(NAMED, name) ?? all;
    const code = hex ? Number.parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });

/** What XML has no way to say, not even as an entity: control characters, half of a pair, and two that are no character. A file with one of them opens nowhere. */
// eslint-disable-next-line no-control-regex
const UNSAYABLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
export const sayable = (s: string): string => s.replace(UNSAYABLE, "");

export const escapeXml = (s: string): string =>
  sayable(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/\r?\n/g, "&#10;");

export class XmlProblem extends Error {
  constructor(
    message: string,
    readonly line: number,
  ) {
    super(message);
    this.name = "XmlProblem";
  }
}

/** What runs from one mark to another, and what to call one that doesn't. */
const RUNS = [
  ["<!--", "-->", "A comment"],
  ["<?", "?>", "An instruction"],
  ["<![CDATA[", "]]>", "A CDATA section"],
] as const;
const DOCTYPE = /<!DOCTYPE[^[>]*(?:\[[\s\S]*?\]\s*)?>/iy;
/** One tag, whole. No "<" in it outside of quotes, so that one never closed ends at the next. */
const TAG = /<(\/)?([^\s/><]+)((?:\s(?:"[^"]*"|'[^']*'|[^"'/><]|\/(?!>))*)?)(\/)?>/y;
const ATTRIBUTE = /(?<=^|[\s"'])([^\s="']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
/** Deeper than anybody draws, and short of where what walks the tree runs out of room. */
const DEEPEST = 1000;

/** The root element of an XML text. Throws `XmlProblem` for one that doesn't close what it opens. */
export function parseXml(source: string): XmlElement {
  const root: XmlElement = { name: "", prefix: "", attrs: {}, children: [], text: "", line: 1 };
  const open = [root];
  let at = 0;
  let line = 1;
  const upTo = (to: number) => {
    for (; at < to; at++) if (source[at] === "\n") line++;
  };
  /** The text before `to`, which belongs to what is open. */
  const textTo = (to: number) => {
    open[open.length - 1]!.text += decode(source.slice(at, to));
    upTo(to);
  };
  const matchAt = (re: RegExp, i: number) => {
    re.lastIndex = i;
    return re.exec(source);
  };
  // From one "<" to the next, reading each part once however long the file is.
  for (let next = source.indexOf("<"); next >= 0; next = source.indexOf("<", Math.max(at, next + 1))) {
    const run = RUNS.find(([start]) => source.slice(next, next + start.length).toUpperCase() === start);
    if (run) {
      const [start, end, called] = run;
      textTo(next);
      const closes = source.indexOf(end, next + start.length);
      if (closes < 0) throw new XmlProblem(`${called} is never closed`, line);
      if (start === "<![CDATA[") open[open.length - 1]!.text += source.slice(next + start.length, closes);
      upTo(closes + end.length);
      continue;
    }
    if (source.slice(next, next + 9).toUpperCase() === "<!DOCTYPE") {
      const said = matchAt(DOCTYPE, next);
      textTo(next);
      if (!said) throw new XmlProblem("The DOCTYPE is never closed", line);
      upTo(next + said[0].length);
      continue;
    }
    const m = matchAt(TAG, next);
    // A "<" that starts nothing is text.
    if (!m) continue;
    textTo(next);
    const top = open[open.length - 1]!;
    const [all, closes, name = "", attrs = "", alone] = m;
    if (closes) {
      if (open.length < 2 || `${top.prefix ? `${top.prefix}:` : ""}${top.name}` !== name) throw new XmlProblem(`</${name}> closes nothing that is open`, line);
      open.pop();
    } else {
      const found: Record<string, string> = {};
      for (const a of attrs.matchAll(ATTRIBUTE)) found[a[1]!] = decode(a[2] ?? a[3] ?? "");
      const cut = name.indexOf(":");
      const el: XmlElement = { name: name.slice(cut + 1), prefix: cut < 0 ? "" : name.slice(0, cut), attrs: found, children: [], text: "", line };
      top.children.push(el);
      if (!alone) open.push(el);
      if (open.length > DEEPEST) throw new XmlProblem(`<${name}> is more than ${DEEPEST} elements deep`, line);
    }
    upTo(next + all.length);
  }
  if (open.length > 1) throw new XmlProblem(`<${open[open.length - 1]!.name}> is never closed`, open[open.length - 1]!.line);
  if (!root.children.length) throw new XmlProblem("There is no XML in this", 1);
  return root.children[0]!;
}

/** Everything of one name inside an element, however deep. */
export function* allNamed(el: XmlElement, name: string): Generator<XmlElement> {
  for (const c of el.children) {
    if (c.name === name) yield c;
    yield* allNamed(c, name);
  }
}
