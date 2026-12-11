/**
 * json-text.ts — where things sit in a diagram's JSON TEXT, so a change to a
 * few elements rewrites only those elements, in the file's own indentation,
 * and a reviewer's diff shows exactly what an agent changed.
 *
 * A scanner, not a parse that throws its positions away: each top-level
 * key's value, and each element of the top-level arrays by id, as character
 * offsets. Text that isn't whole JSON yields what was found before it stopped.
 */

/** A stretch of the text: `text.slice(start, end)`. */
export interface TextSpan {
  start: number;
  end: number;
}

/** Where a document's parts sit in its text. */
export interface DocumentSpans {
  /** The root object, braces included. */
  root: TextSpan | null;
  /** Each top-level key's VALUE. */
  keys: Map<string, TextSpan>;
  /** Each top-level array's elements that carry an `id`, by array key then id. */
  elements: Map<string, Map<string, TextSpan>>;
}

export function documentSpans(text: string): DocumentSpans {
  const out: DocumentSpans = { root: null, keys: new Map(), elements: new Map() };
  let i = 0;
  const space = () => {
    while (i < text.length && /\s/.test(text[i]!)) i++;
  };
  const string = (): string => {
    let value = "";
    i++;
    while (i < text.length && text[i] !== '"') {
      if (text[i] === "\\") {
        const next = text[i + 1];
        if (next === "u") {
          value += String.fromCharCode(parseInt(text.slice(i + 2, i + 6), 16));
          i += 6;
          continue;
        }
        value += next === "n" ? "\n" : next === "t" ? "\t" : (next ?? "");
        i += 2;
        continue;
      }
      value += text[i++];
    }
    i++;
    return value;
  };
  /** Past the value at `i`; for an object, its string members by key. */
  const value = (): Map<string, string> | null => {
    space();
    const c = text[i];
    if (c === '"') {
      string();
      return null;
    }
    if (c === "{" || c === "[") {
      const object = c === "{";
      const strings = new Map<string, string>();
      i++;
      for (;;) {
        space();
        if (text[i] === (object ? "}" : "]")) {
          i++;
          break;
        }
        if (i >= text.length) throw new Error("unterminated");
        if (object) {
          const key = string();
          space();
          i++;
          space();
          if (text[i] === '"') strings.set(key, string());
          else value();
        } else value();
        space();
        if (text[i] === ",") i++;
      }
      return object ? strings : null;
    }
    while (i < text.length && !/[\s,\]}]/.test(text[i]!)) i++;
    return null;
  };
  try {
    space();
    if (text[i] !== "{") return out;
    const rootStart = i;
    i++;
    for (;;) {
      space();
      if (text[i] === "}") {
        out.root = { start: rootStart, end: i + 1 };
        break;
      }
      if (i >= text.length) break;
      const key = string();
      space();
      i++;
      space();
      const start = i;
      if (text[i] === "[") {
        const found = new Map<string, TextSpan>();
        i++;
        for (;;) {
          space();
          if (text[i] === "]") {
            i++;
            break;
          }
          if (i >= text.length) throw new Error("unterminated");
          const at = i;
          const strings = value();
          const id = strings?.get("id");
          if (id) found.set(id, { start: at, end: i });
          space();
          if (text[i] === ",") i++;
        }
        if (found.size) out.elements.set(key, found);
      } else value();
      out.keys.set(key, { start, end: i });
      space();
      if (text[i] === ",") i++;
    }
  } catch {
    // Not whole JSON: what was found before it stopped.
  }
  return out;
}

/** The whitespace a line starts with, for the line `at` is on. */
function lineIndent(text: string, at: number): string {
  const lineStart = text.lastIndexOf("\n", at - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart))![0];
}

/** The file's indent unit, read off its first indented line; two spaces when it has none. */
export function indentUnit(text: string): string {
  const m = /\n([ \t]+)\S/.exec(text);
  return m ? m[1]! : "  ";
}

/**
 * `value` written where `span` was, in the file's own manner: on one line if
 * the old value was on one line, else indented to sit where it sits.
 */
export function rewriteValue(text: string, span: TextSpan, value: unknown): string {
  const old = text.slice(span.start, span.end);
  const indent = lineIndent(text, span.start);
  const written = old.includes("\n")
    ? JSON.stringify(value, null, indentUnit(text)).replace(/\n/g, `\n${indent}`)
    : JSON.stringify(value);
  return text.slice(0, span.start) + written + text.slice(span.end);
}

/** `text` with a new top-level key appended to its root object, as the file indents. */
export function appendRootKey(text: string, root: TextSpan, key: string, value: unknown): string {
  const unit = indentUnit(text);
  const body = text.slice(root.start + 1, root.end - 1);
  const close = root.end - 1;
  const written = JSON.stringify(value, null, unit).replace(/\n/g, `\n${unit}`);
  const sep = body.trim() ? "," : "";
  // Keep whatever stood before the closing brace (its newline, its indent).
  const before = text.slice(0, close).replace(/\s*$/, "");
  return `${before}${sep}\n${unit}${JSON.stringify(key)}: ${written}\n${text.slice(close)}`;
}
