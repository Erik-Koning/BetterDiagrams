/**
 * import/mermaid-shapes.ts — what a flow chart's shapes say a box is.
 *
 * Mermaid's flow chart has shapes and no kinds. A diamond is a decision and a
 * cylinder a database wherever they stand, but a plain rectangle is a step in
 * one chart and a service in another: what else is there says which. The
 * reader and the writer (`react/exporters.ts`) both go by this table, so a kind
 * the shape would lose is written as a class, and one it says isn't.
 */
import { lookup } from "../lookup";

/** What a box is drawn as, by the names this file gives the shapes. */
export type MermaidLook =
  | "box" | "round" | "stadium" | "sides" | "cylinder" | "circle" | "double-circle" | "diamond" | "hexagon" | "slanted" | "ellipse"
  | "paper" | "papers" | "person" | "words" | "remark" | "bar" | "small-circle" | "framed-circle" | "filled-circle" | "lying-cylinder"
  | "clock" | "by-hand" | "screen" | "bolt" | "store" | "browser" | "terminal" | "folder" | "picture";

/** The brackets a shape is written in, longest first. A closing one in a pair of its own is either's. */
export const BRACKETS: ReadonlyArray<readonly [open: string, close: string, look: MermaidLook]> = [
  ["(((", ")))", "double-circle"],
  ["((", "))", "circle"],
  ["([", "])", "stadium"],
  ["(-", "-)", "ellipse"],
  ["(", ")", "round"],
  ["[[", "]]", "sides"],
  ["[(", ")]", "cylinder"],
  ["[/", "/]", "slanted"],
  ["[/", "\\]", "by-hand"],
  ["[\\", "\\]", "slanted"],
  ["[\\", "/]", "by-hand"],
  ["[", "]", "box"],
  ["{{", "}}", "hexagon"],
  ["{", "}", "diamond"],
  [">", "]", "box"],
];

/** Mermaid's shapes by name (`A@{ shape: doc }`), and every other name each goes by. */
const NAMED: Readonly<Record<string, MermaidLook>> = /* @__PURE__ */ (() => {
  const looks: Partial<Record<MermaidLook, string>> = {
    box: "rect proc process rectangle odd notch-rect card notched-rectangle div-rect div-proc divided-process divided-rectangle lin-rect lin-proc lined-process lined-rectangle shaded-process st-rect processes procs stacked-rectangle tag-rect tag-proc tagged-process tagged-rectangle win-pane internal-storage window-pane tri extract triangle bang bow-rect bow-tie-rectangle stored-data",
    round: "rounded event",
    stadium: "stadium pill terminal",
    sides: "fr-rect framed-rectangle subproc subprocess subroutine",
    cylinder: "cyl cylinder database db lin-cyl disk lined-cylinder bucket",
    store: "datastore data-store",
    "lying-cylinder": "h-cyl das horizontal-cylinder",
    circle: "circle circ",
    "small-circle": "sm-circ small-circle start",
    "filled-circle": "f-circ filled-circle junction cross-circ crossed-circle summary",
    "double-circle": "dbl-circ double-circle",
    "framed-circle": "fr-circ framed-circle stop",
    diamond: "diam decision diamond question",
    hexagon: "hex hexagon prepare notch-pent loop-limit notched-pentagon",
    slanted: "lean-r in-out lean-right lean-l lean-left out-in sl-rect manual-input sloped-rectangle",
    "by-hand": "trap-b priority trapezoid trapezoid-bottom trap-t inv-trapezoid manual trapezoid-top flip-tri flipped-triangle manual-file",
    paper: "doc document lin-doc lined-document tag-doc tagged-document flag paper-tape",
    papers: "docs documents st-doc stacked-document",
    clock: "delay half-rounded-rectangle hourglass collate",
    screen: "curv-trap curved-trapezoid display",
    bolt: "bolt com-link lightning-bolt",
    bar: "fork join",
    person: "person",
    words: "text",
    remark: "brace brace-l comment brace-r braces",
    browser: "browser",
    terminal: "console",
    folder: "folder directory",
  };
  return Object.fromEntries(Object.entries(looks).flatMap(([look, names]) => names.split(" ").map((name) => [name, look as MermaidLook])));
})();

export const lookNamed = (name: string): MermaidLook | undefined => lookup(NAMED, name.trim().toLowerCase());

/** What a box in a flow chart is about, as far as its kind goes. */
export interface Drawn {
  look: MermaidLook;
  label: string;
  /** How many lines come in, and go out. */
  into: number;
  out: number;
}

const BEGINS = /^(?:start|begin|initial|init)\b/i;
const ENDS = /^(?:end|stop|done|finish(?:ed)?|exit|complete[d]?)\b/i;
/** A mark in a gateway's diamond, as BPMN has them. */
const MARKS: Readonly<Record<string, string>> = { X: "exclusive", "+": "parallel", O: "inclusive" };
export const GATEWAY_MARK: Readonly<Record<string, string>> = { exclusive: "X", parallel: "+", inclusive: "O" };

/** Whether these are the steps of something, and not the parts of it: there is a choice, a slanted box, a marked start. */
export function isProcedure(all: readonly Drawn[]): boolean {
  return all.some(
    (d) =>
      ["diamond", "slanted", "by-hand", "small-circle", "framed-circle", "bar", "paper", "papers"].includes(d.look) ||
      (["circle", "double-circle", "stadium", "round"].includes(d.look) && (!d.label.trim() || BEGINS.test(d.label) || (ENDS.test(d.label) && !d.out))),
  );
}

/** Whether they are the parts of a system: something is stored, somebody uses it. */
const isSystem = (all: readonly Drawn[]) => all.some((d) => ["cylinder", "store", "lying-cylinder", "sides", "stadium", "person", "browser", "terminal"].includes(d.look));

/** The kind each box is, by its shape and by what it stands among. */
export function kindsOf(all: readonly Drawn[]): (drawn: Drawn) => { kind: string; icon?: string; bare?: boolean } {
  const steps = isProcedure(all);
  const plain = steps || !isSystem(all) ? "process" : "service";
  return ({ look, label, into, out }) => {
    const said = label.trim();
    switch (look) {
      case "cylinder":
        return { kind: "database" };
      case "store":
        return { kind: "database" };
      case "lying-cylinder":
        return { kind: "queue" };
      case "diamond":
        return lookup(MARKS, said) ? { kind: lookup(MARKS, said)!, bare: true } : { kind: "decision" };
      case "bar":
        return { kind: "parallel" };
      case "slanted":
        return { kind: "io" };
      case "stadium":
        return { kind: steps ? "terminator" : "client" };
      case "sides":
        return { kind: steps ? "subprocess" : "queue" };
      case "small-circle":
        return { kind: "start" };
      case "framed-circle":
      case "double-circle":
        return { kind: out ? "event" : "end" };
      case "filled-circle":
        return { kind: "event" };
      case "circle":
        if (steps || !said) return { kind: BEGINS.test(said) || (!said && !into) ? "start" : (ENDS.test(said) || !said) && !out ? "end" : "event" };
        return { kind: plain };
      case "paper":
      case "papers":
        return { kind: "document" };
      case "person":
        return { kind: "actor" };
      case "browser":
        return { kind: steps ? plain : "client", icon: "window" };
      case "terminal":
        return { kind: steps ? plain : "client", icon: "terminal" };
      case "words":
        return { kind: into + out ? plain : "text" };
      case "remark":
        return { kind: into + out ? "bpmn-annotation" : "text" };
      case "clock":
        return { kind: "process", icon: "clock" };
      case "bolt":
        return { kind: "process", icon: "bolt" };
      case "folder":
        return { kind: plain, icon: "folder" };
      case "screen":
        return { kind: "io" };
      case "picture":
        return { kind: "icon" };
      default:
        return { kind: plain };
    }
  };
}
