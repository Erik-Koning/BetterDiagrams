/**
 * import/mermaid-text.ts — what all of Mermaid's diagram types have in common:
 * the front matter over the diagram, comments, how words are quoted, coded
 * and marked up, and the classes and styles that colour it.
 *
 * Everything is blanked out where it stands rather than cut, so a line number
 * said about a diagram is the line it is on in the file.
 */
import { applyRemarks, readOfDiagram, readSettings, type RemarkedEdge, type RemarkedNode } from "../mermaid-remarks";
import { knownRelation, relationDressing } from "../relations";
import { ICON_NAMES, validateTemplate, type DiagramNode, type DiagramTemplate } from "../schema";
import type { StyleRuleInput } from "../style-rules";
import { cssColor } from "./css-colors";
import { Notes, UnreadableDiagram } from "./imported";
import { lookup } from "../lookup";

/** A diagram's text, opened up. */
export interface MermaidText {
  /** The word it starts with: "flowchart", "sequenceDiagram". */
  type: string;
  /** What else is on that line. */
  head: string;
  /** The line it starts on. */
  line: number;
  /** All of it, with the front matter, the header and the comments blanked out. */
  body: string;
  /** Its lines that have something on them, without a closing semicolon. */
  rows: ReadonlyArray<{ text: string; line: number; indent: number }>;
  comments: ReadonlyArray<{ text: string; line: number }>;
  title?: string;
  description?: string;
  notes: Notes;
}

const blank = (text: string) => text.replace(/[^\n]/g, " ");
/** How far in a line starts, a tab counted as four. */
const indentOf = (line: string) => [.../^[ \t]*/.exec(line)![0]].reduce((n, c) => n + (c === "\t" ? 4 : 1), 0);

/**
 * A row with its long gaps made short. What a row is told by has parts that
 * may be missing with any room between them, and tries every way of sharing a
 * gap out among those: a hundred spaces took seconds. How far in it starts stays.
 */
export const shortGaps = (row: string) => row.replace(/(?<=\S)[^\S\n]{5,}/g, "    ");

/** Open up one Mermaid diagram. */
export function openMermaid(source: string): MermaidText {
  const notes = new Notes();
  let text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  let title: string | undefined;
  let description: string | undefined;
  const front = /^\s*---[ \t]*\n([\s\S]*?)\n[ \t]*---[ \t]*(?=\n|$)/.exec(text);
  if (front) {
    const named = /^title:[ \t]*(.+)$/m.exec(front[1]!)?.[1]?.trim();
    if (named) title = mermaidWords(named.replace(/^'(.*)'$/, "$1"));
    text = blank(front[0]) + text.slice(front[0].length);
  }
  text = text.replace(/%%\{[\s\S]*?\}%%/g, blank);
  const comments: Array<{ text: string; line: number }> = [];
  let lines = text.split("\n").map((line, i) => {
    const said = /^\s*%%(.*)$/.exec(line);
    if (!said) return shortGaps(line);
    comments.push({ text: said[1]!.trim(), line: i + 1 });
    return "";
  });
  const at = lines.findIndex((line) => line.trim());
  if (at < 0) throw new UnreadableDiagram("there is no diagram here");
  const [, type = "", rest = ""] = /^\s*([\w-]+)[ \t]*:?(.*)$/.exec(lines[at]!) ?? [];
  if (!type) throw new UnreadableDiagram("it doesn't start with a kind of diagram", at + 1);
  // "graph LR; A --> B": what follows the first semicolon is the diagram's.
  const semi = rest.indexOf(";");
  const head = (semi < 0 ? rest : rest.slice(0, semi)).trim();
  lines[at] = semi < 0 ? "" : " ".repeat(lines[at]!.length - rest.length + semi + 1) + rest.slice(semi + 1);

  // The words a screen reader says, which every type may have.
  text = lines
    .join("\n")
    .replace(/^[ \t]*accDescr[ \t]*\{([^}]*)\}/gm, (all: string, said: string) => ((description = said.replace(/\s+/g, " ").trim()), blank(all)))
    .replace(/^[ \t]*accDescr[ \t]*:[ \t]*(.*)$/gm, (all: string, said: string) => ((description = said.trim()), blank(all)))
    .replace(/^[ \t]*accTitle[ \t]*:[ \t]*(.*)$/gm, (all: string, said: string) => ((title ??= mermaidWords(said.replace(/\\(?=n)/g, "#92;"))), blank(all)));
  lines = text.split("\n");
  const rows = lines.flatMap((line, i) => {
    // A closing semicolon is the statement's, unless it is a character code's: "#9829;".
    const said = line.trim().replace(/(?<![#&]\w{1,8});+$/, "").trim();
    return said ? [{ text: said, line: i + 1, indent: indentOf(line) }] : [];
  });
  return { type, head, line: at + 1, body: text, rows, comments, notes, ...(title ? { title } : {}), ...(description ? { description } : {}) };
}

/** What the document is called and says of itself, as its `meta`. */
export function metaOf(text: Pick<MermaidText, "title" | "description">): { meta?: { title?: string; description?: string } } {
  const { title, description } = text;
  return title || description ? { meta: { ...(title ? { title } : {}), ...(description ? { description } : {}) } } : {};
}

// ─── Words ───────────────────────────────────────────────────────────────────

const CODES: Readonly<Record<string, string>> = { quot: '"', amp: "&", lt: "<", gt: ">", nbsp: " ", apos: "'", infin: "∞", hearts: "♥", copy: "©", reg: "®", trade: "™", hellip: "…", ndash: "–", mdash: "—", bull: "•", middot: "·", larr: "←", rarr: "→", uarr: "↑", darr: "↓", harr: "↔", times: "×", divide: "÷", deg: "°", euro: "€", pound: "£", yen: "¥", ne: "≠", le: "≤", ge: "≥", check: "✓", semi: ";", colon: ":", num: "#" };
const character = (code: string): string | undefined => {
  if (!/^\d+$|^x[0-9a-f]+$/i.test(code)) return lookup(CODES, code.toLowerCase());
  const n = /^x/i.test(code) ? Number.parseInt(code.slice(1), 16) : Number(code);
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : undefined;
};
/** "#quot;", "#35;" and HTML's "&amp;" as the characters they stand for. */
export const decodeCodes = (text: string): string =>
  text.replace(/&(#?)([a-z]\w*|x[0-9a-f]+|\d+);/gi, (all, _hash, code: string) => character(code) ?? all).replace(/#(\w+);/g, (all, code: string) => character(code) ?? all);

/** PlantUML's own backslash: two of them are one, and stand for no new line with what follows. */
export const unslashed = (raw: string): string => raw.replace(/\\\\/g, "#92;");

const TAGS = /<\/?(?:b|i|u|s|em|strong|small|big|sub|sup|span|div|p|font|code|center|mark|del|ins|h[1-6]|ul|ol|li|a|img)(?:\s[^>]*)?\/?>/gi;

/** Words as they are meant to be read: unquoted, decoded, with their markup taken off and `<br/>` as a new line. */
export function mermaidWords(raw: string): string {
  let text = raw.trim();
  let markdown = false;
  if (text.length > 1 && text.startsWith('"') && text.endsWith('"')) text = text.slice(1, -1).trim();
  if (text.length > 1 && text.startsWith("`") && text.endsWith("`")) {
    text = text.slice(1, -1);
    markdown = true;
  }
  text = text.replace(/<br\s*\/?>/gi, "\n").replace(/\\n/g, "\n").replace(/<\/(?:p|div|li|h[1-6])>/gi, "\n").replace(TAGS, "");
  // An icon from a font stands before the words: `iconOf` reads it.
  text = text.replace(/\bfa[bsrldk]?:fa-[\w-]+[ \t]*/g, "");
  if (markdown) text = text.replace(/\*\*(.+?)\*\*/g, "$1").replace(/__(.+?)__/g, "$1").replace(/\*(.+?)\*/g, "$1").replace(/(^|\W)_(.+?)_(?=\W|$)/g, "$1$2");
  return decodeCodes(text)
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .trim();
}

/** A box's name and what it says under it: this package writes the second as `<br/><small>…</small>`, as many people do. */
export function nameAndDescription(raw: string): { label: string; description?: string } {
  const small = /^([\s\S]*?)<br\s*\/?>\s*<(small|i|em|sub)>([\s\S]*)<\/\2>\s*("?)\s*$/i.exec(raw.trim());
  if (small) return { label: mermaidWords(small[1]! + small[4]!), description: mermaidWords(small[3]!).replace(/\n+/g, " ") };
  return { label: mermaidWords(raw) };
}

const FONT_ICONS: Readonly<Record<string, string>> = {
  cog: "gear", cogs: "gear", gears: "gear", envelope: "mail", "envelope-o": "mail", file: "doc", "file-alt": "doc", "file-text": "doc", book: "doc", lightbulb: "sparkle", "lightbulb-o": "sparkle", magic: "sparkle", star: "sparkle", laptop: "window", desktop: "window", mobile: "mobile", "mobile-alt": "mobile", phone: "mobile", tablet: "mobile", "shield-alt": "shield", unlock: "lock", refresh: "sync", sync: "sync", "sync-alt": "sync", repeat: "sync", microchip: "cpu", "credit-card": "card", "shopping-cart": "cart", "shopping-basket": "cart", "exclamation-triangle": "warning", "triangle-exclamation": "warning", ban: "warning", "check-circle": "check", "calendar-alt": "calendar", "chart-bar": "chart", "chart-line": "chart", "bar-chart": "chart", "code-branch": "branch", cubes: "box", cube: "box", "balance-scale": "balance", map: "pin", "map-marker": "pin", "map-marker-alt": "pin", "user-circle": "user", "user-group": "users", network: "share", "share-alt": "share", th: "grid", stream: "activity", wifi: "globe", bug: "warning", hospital: "building", university: "bank",
};
/** The icon here that is nearest to one a font has, where there is one: "fa:fa-user", "fa fa-database", "logos:aws". */
export function iconOf(raw: string): { icon?: string; missing?: string } {
  const named = /\bfa[bsrldk]?[: ]\s*fa-([\w-]+)/.exec(raw)?.[1] ?? /^\s*[\w-]+:([\w-]+)\s*$/.exec(raw)?.[1];
  if (!named) return {};
  const icon = (ICON_NAMES as readonly string[]).includes(named) ? named : lookup(FONT_ICONS, named);
  return icon ? { icon } : { missing: named };
}

// ─── Classes and styles ──────────────────────────────────────────────────────

type Css = Readonly<Record<string, string>>;

/** "fill:#f9f,stroke:#333,stroke-dasharray: 5 5": a comma inside brackets, or after a backslash, is part of a value. */
export function cssOf(text: string): Css {
  const out: Record<string, string> = {};
  for (const part of text.replace(/;+\s*$/, "").split(/(?<!\\)[,;](?![^(]*\))/)) {
    const at = part.indexOf(":");
    if (at > 0) out[part.slice(0, at).trim().toLowerCase()] = part.slice(at + 1).replace(/\\,/g, ",").trim();
  }
  return out;
}

const dashed = (css: Css) => !!css["stroke-dasharray"] && !/^0(\s|,|$)/.test(css["stroke-dasharray"]);

/**
 * The classes and styles of a diagram. A class is a tag on its boxes and, when
 * it is given a look, a style rule for that tag: the same thing said the way
 * this package says it, so the colour goes on following the class. A style
 * given to one box is that box's own colours.
 */
export class Looks {
  readonly #defs = new Map<string, Css>();
  readonly #classes = new Map<string, Set<string>>();
  readonly #own = new Map<string, Css>();

  /** Take a statement that is about looks; false for any other. */
  take(statement: string): boolean {
    let said = /^classDef\s+(\S+(?:\s*,\s*\S+)*?)\s+([\s\S]+)$/.exec(statement);
    if (said) {
      const css = cssOf(said[2]!);
      for (const name of said[1]!.split(",")) this.#defs.set(name.trim(), { ...this.#defs.get(name.trim()), ...css });
      return true;
    }
    said = /^(?:class|cssClass)\s+("[^"]*"|[^"{[<]+?)\s+([^\s{["<]+)$/.exec(statement);
    if (said) {
      for (const id of said[1]!.replace(/"/g, "").split(",")) for (const name of said[2]!.split(",")) this.wear(id.trim(), name.trim());
      return true;
    }
    said = /^style\s+(\S+(?:\s*,\s*[^\s:]+(?=[\s,]))*)\s+([\s\S]+)$/.exec(statement);
    if (said) {
      const css = cssOf(said[2]!);
      for (const id of said[1]!.split(",")) this.#own.set(id.trim(), { ...this.#own.get(id.trim()), ...css });
      return true;
    }
    return false;
  }

  /** A box is given a class. */
  wear(id: string, name: string): void {
    if (!name) return;
    const had = this.#classes.get(id) ?? new Set<string>();
    had.add(name);
    this.#classes.set(id, had);
  }

  /** What a box wears, as fields of it. */
  fieldsOf(id: string): Partial<DiagramNode> {
    const css = this.#own.get(id);
    const tags = [...(this.#classes.get(id) ?? [])].filter((name) => name !== "default");
    const fill = css && cssColor(css.fill ?? css.background ?? css["background-color"]);
    const stroke = css && cssColor(css.stroke ?? css["border-color"]);
    return { ...(tags.length ? { tags } : {}), ...(fill ? { fillColor: fill } : {}), ...(stroke ? { color: stroke } : {}) };
  }

  /** The classes that were given a look, as style rules. */
  rules(): StyleRuleInput[] {
    const worn = new Set([...this.#classes.values()].flatMap((names) => [...names]));
    return [...this.#defs].flatMap(([name, css]) => {
      if (name !== "default" && !worn.has(name)) return [];
      const fill = cssColor(css.fill ?? css.background ?? css["background-color"]);
      const stroke = cssColor(css.stroke ?? css["border-color"]);
      const ink = cssColor(css.color);
      const width = Number.parseFloat(css["stroke-width"] ?? "");
      const style = {
        ...(fill ? { fill, fillOpacity: 1 } : {}),
        ...(stroke ? { border: stroke } : {}),
        ...(dashed(css) ? { borderStyle: "dashed" as const } : {}),
        ...(width > 1 ? { borderWidth: Math.min(width, 6) } : {}),
        // Words are given a colour only over a ground that was: alone, it is one theme's.
        ...(ink && fill ? { text: ink } : {}),
      };
      if (!Object.keys(style).length) return [];
      return [name === "default" ? { style } : { label: name.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase()), when: { field: "tags", contains: name }, style }];
    });
  }
}

/** `settings` with a diagram's style rules, when it has any. */
export const rulesOf = (looks: Looks): { styleRules?: StyleRuleInput[] } => {
  const styleRules = looks.rules();
  return styleRules.length ? { styleRules } : {};
};

/** A reader's boxes and lines as a document, with what this package's own comments add to them. */
export function madeOf(text: Pick<MermaidText, "title" | "description" | "comments" | "notes">, { nodes, edges = [], settings }: { nodes: unknown[]; edges?: unknown[]; settings?: object }): DiagramTemplate {
  const inside = applyRemarks(text.comments, nodes as RemarkedNode[], edges as RemarkedEdge[], (relation) => {
    const kind = knownRelation(relation);
    const { startLabel: _s, endLabel: _e, ...dress } = kind ? relationDressing(kind) : {};
    return dress;
  });
  for (const { label, names, line } of inside) text.notes.add(`${label} has more inside it, in a diagram of its own: ${names}`, line);
  const said = { ...settings, ...readSettings(text.comments) };
  return validateTemplate({ version: 1, ...metaOf({ ...text, ...readOfDiagram(text.comments) }), nodes, edges, ...(Object.keys(said).length ? { settings: said } : {}) } as unknown as DiagramTemplate);
}

// ─── The comments this package writes ────────────────────────────────────────

/**
 * What a form of Mermaid's has no place for goes out as a comment under the
 * diagram (`react/mermaid-charts.ts`): "Name: what it says" and
 * "This -> That: why". Read back only where the names are the diagram's own.
 */
export function readComments(
  text: Pick<MermaidText, "comments">,
  names: ReadonlyMap<string, string>,
): { said: Array<{ id: string; words: string; line: number }>; joined: Array<{ source: string; target: string; label: string }>; left: Array<{ text: string; line: number }> } {
  // A form that won't have a quote or a colon in a name has changed it in one place and not in the other.
  const letters = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const byLetters = new Map([...names].map(([name, id]) => [letters(name), id]));
  const known = (name: string) => names.get(name) ?? (letters(name) ? byLetters.get(letters(name)) : undefined);
  const said: Array<{ id: string; words: string; line: number }> = [];
  const joined: Array<{ source: string; target: string; label: string }> = [];
  const left: Array<{ text: string; line: number }> = [];
  for (const comment of text.comments) {
    const arrow = /^(.+?) -> (.+)$/.exec(comment.text);
    const from = arrow && known(arrow[1]!);
    if (from) {
      // A name may have a colon in it: the longest one that is somebody's.
      const parts = arrow[2]!.split(": ");
      const n = [...parts.keys()].reverse().find((i) => known(parts.slice(0, i + 1).join(": ")));
      if (n !== undefined) {
        joined.push({ source: from, target: known(parts.slice(0, n + 1).join(": "))!, label: parts.slice(n + 1).join(": ") });
        continue;
      }
    }
    const parts = comment.text.split(": ");
    const n = [...parts.keys()].slice(0, -1).reverse().find((i) => known(parts.slice(0, i + 1).join(": ")));
    if (n === undefined) left.push(comment);
    else said.push({ id: known(parts.slice(0, n + 1).join(": "))!, words: parts.slice(n + 1).join(": "), line: comment.line });
  }
  return { said, joined, left };
}
