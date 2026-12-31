/**
 * tools.ts — the agent tools on the files of one folder, for
 * `better-diagrams mcp`: what VS Code's tools do, under the same names (their
 * answers name each other), and what an agent with no other tools needs
 * besides — to read a diagram, write one, and look at it.
 *
 * Nothing outside the folder is read or written, and nothing in it but
 * diagrams: `.json` files that are one, or that aren't there yet. Importing
 * reads other files too, and exporting writes them, in the formats they are
 * in: never a hidden file, or one in a hidden folder (`.env`, `.git`).
 */
import { CHART_USES } from "../contract/charts";
import { TREE_STARTERS } from "../contract/tree-edit";
import { TASK_DEPENDENCIES } from "../contract/tasks";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { displayOf, isDir, isFile, isInside, lstatOrNull, realOrResolved, writeFileAtomic } from "../disk/files";
import { formatDiagram } from "../disk/format";
import { leaveNote, notedAt } from "../disk/notes";
import { scanFolder } from "../disk/scan";
import { isDiagram } from "../disk/store";
import { ARRANGE_MODES, LAYOUT_DIRECTIONS } from "../contract/schema";
import { ARRANGE_SCOPES, arrangeDiagram, arrangePlan, type ArrangeRequest } from "./arrange";
import { BUILD_OPS, buildDiagram } from "./build";
import { chatTools, type ChatOptions } from "./chat";
import { checkDiagram, fixDiagram, updateDiagramState } from "./check";
import { compareLayouts, optionLines, type LayoutOption } from "./compare";
import { committedAt, type DiagramHistory } from "./history";
import { listed, type AgentDocuments, type AgentHost } from "./host";
import type { McpContent, McpTool } from "./mcp";
import { CLOUDS, DIAGRAM_KINDS, methodsOf, schemaAnswer } from "./prompt";
import { NoRaster, fittedScale, svgToPng } from "./raster";
import { EXPORT_FORMATS, IMPORT_FORMATS, OUTLINE_STYLES, exportDiagram, formatFor, importReport, importSource, notForExport, planImport } from "./exchange";
import { fileNumbers } from "./numbers-in";
import { PICTURE_LOOKS, PICTURE_THEMES, drawDiagram } from "./render";

export interface FolderToolsOptions {
  /** The folder the tools work in. */
  root: string;
  /** Where notes of what has happened to a file are kept: `~/.better-diagrams`. */
  home: string;
  /** How the app reads a document: example/src/documents.js. */
  documents: AgentDocuments;
  /** What a client that shows a tool's page needs; without it the tools for one are left out. */
  chat?: ChatOptions;
}

/** The longer side of a picture handed to a model, in pixels: past it, one is scaled down before the model sees it. */
const PICTURE_SIDE = 2000;
/** A diagram is never megabytes: as the disk store has it. */
const MAX_BYTES = 5_000_000;
/** A database's dump or a dbt manifest may be. */
const MAX_SOURCE_BYTES = 100_000_000;

const ROWS =
  "Where everything goes, said as rows of box ids, like CSS grid-template-areas: boxes on one line stand side by side, a name repeated spans, a dot is an empty cell. Lines before any [frame] are the top level, where a group or zone is one name; [groupId] starts the rows inside that one. Example: \"web api\\ncore core\\n[core]\\norders billing\\n. ledger\". The sizes, gaps and lines are worked out for you. A frame without rows keeps its arrangement; a swimlane takes none (its pool's rows say the order of the lanes); a box left out goes beside what it's wired to. Put what is joined next to each other: a line between two boxes in one row runs behind any box between them. Aim for five or six boxes across the whole picture, counting those side by side inside groups.";
const UNTANGLE =
  "With rows: true keeps what your rows put over what, and where the groups stand, and puts the boxes side by side in the order that crosses fewest lines. Start a row with > to keep its order. Working out which of six boxes goes first is a sum: leave it to this unless the order says something.";
const FILE = { type: "string", description: "The diagram's path in the folder: docs/architecture.json" };
const text = (said: string): McpContent[] => [{ type: "text", text: said }];

export const MCP_INSTRUCTIONS = `Better Diagrams: architecture diagrams, data models, task flows and sequence diagrams, each a JSON file that people open and edit in the Better Diagrams editor.

To make one: get_better_diagrams_schema for the format, write_better_diagram (leave positions out), arrange_better_diagram, validate_better_diagram and fix what it reports, then render_better_diagram and look at the picture before you say it's done.

Where it has groups, or more than about a dozen boxes, you know better than a layout does what belongs together and what a reader should meet first. Say it as rows, and look at that beside the editor's own arrangements with compare_better_diagram_layouts; then arrange with the one that reads best.

To change one that is there: read_better_diagram first, since the person may have changed it. Add to it with build_better_diagram, or write it back with every id kept. Its arrangement is theirs: place only what you added.

The person sees and edits it with: npx @mosphere/better-diagrams <file>. That page updates by itself as the file changes, so they can keep it open while you work.`;

/** What the two are for, said the same to every agent. */
export const IMPORT_DESCRIPTION = `Makes a new diagram from a file or a text in another format: ${IMPORT_FORMATS}. Use it rather than redrawing one by hand: it keeps names, links, groups, colours and the kind of each box, places everything, and lists by line what couldn't be brought. A Markdown file may hold several diagrams, and an ArchiMate model several views: each becomes a file. Never writes over a file. With into it does something else: a table of numbers (CSV: a row for each box, by its id or name, and columns such as incidents, cost or coverage) goes onto the boxes of the diagram you name, to rank and shade them by; when a row matches nothing it says which and changes nothing, unless partial is true.`;
export const EXPORT_DESCRIPTION =
  "Writes a diagram in another format: mermaid (the type that suits the diagram: flow chart, ER, class, state, Gantt, mind map, quadrant, journey or sequence), markdown (a page with a Mermaid diagram for each level), plantuml (likewise the type that suits it: classes, entities, states, use cases, components, a mind map, a WBS for an organisation chart, a sequence, and C4 for a system), bpmn (a process, with its drawing), archimate (an ArchiMate model in The Open Group's exchange file, for Archi and other tools that keep models), sql or dbml (a data model's tables and keys), tasks-csv, tasks-md, people-csv (who reports to whom), threats-csv (what threatens each box and line, and what was decided), hotspots-csv (every box by the number it has, the worst first, with what relies on it), dictionary-md, dictionary-csv, boundary-xlsx (an Excel sheet of what each box and group is connected to outside it: sources, APIs, technology), pptx (a deck with a slide per level) or html (an interactive page). Without to, answers with the text, to paste into a README or a pull request. Mermaid, PlantUML, BPMN and the ArchiMate file carry, in comments, attributes or a property, what the format has no words for, so import_better_diagram gives the same diagram back: leave those lines in.";

export function folderTools({ root: folder, home, documents, chat }: FolderToolsOptions): McpTool[] {
  const root = realOrResolved(folder);
  const host: AgentHost = {
    ...documents,
    says: { confirm: "arrange_better_diagram answers with what to ask them", undo: false },
  };

  /** The text of each file as this agent last had it from read or write: it may write over that text, and no other. */
  const known = new Map<string, string>();

  /** A path held to the folder: through a link on the way, too. */
  const within = (file: unknown, what = "file"): { path: string; name: string } => {
    if (typeof file !== "string" || !file.trim()) throw new Error(`Give the path as ${what}.`);
    const asked = isAbsolute(file) ? file : join(root, file);
    let there = resolve(asked);
    const missing: string[] = [];
    // The part of it that exists says where it really is.
    while (!lstatOrNull(there) && dirname(there) !== there) {
      missing.unshift(there.slice(dirname(there).length).replace(/^[/\\]/, ""));
      there = dirname(there);
    }
    if (!existsSync(there)) throw new Error(`${file} goes through a link to something that isn't there.`);
    const path = join(realOrResolved(there), ...missing);
    if (!isInside(path, root)) throw new Error(`${file} is outside ${displayOf(root)}, the folder these tools work in.`);
    return { path, name: relative(root, path).split(sep).join("/") };
  };
  const notHidden = (there: { path: string; name: string }) => {
    if (there.name.split("/").some((part) => part.startsWith("."))) throw new Error(`${there.name} is hidden, or in a hidden folder: these tools leave those alone.`);
    return there;
  };
  /** The path of a file in another format. */
  const foreign = (file: unknown, what?: string): { path: string; name: string } => notHidden(within(file, what));
  /** A diagram's path. One that is there may be anywhere in the folder; a new one isn't put where programs keep their settings. */
  const locate = (file: unknown, what?: string): { path: string; name: string } => {
    const there = within(file, what);
    if (!there.path.endsWith(".json")) throw new Error(`${String(file)} isn't a .json file: a diagram is one.`);
    return isFile(there.path) ? there : notHidden(there);
  };

  const read = (path: string, name: string, most = MAX_BYTES): string => {
    if (!isFile(path)) throw new Error(`There's no file at ${name}.${name.endsWith(".json") ? " read_better_diagram without a file lists the diagrams in the folder." : ""}`);
    const said = readFileSync(path, "utf8");
    if (said.length > most) throw new Error(`${name} is too large to be a diagram.`);
    return said;
  };

  /** Written whole, unless something else has written to it since `from` was read. */
  const save = (path: string, name: string, from: string, next: string) => {
    if (read(path, name) !== from) throw new Error(`${name} changed while this was being worked out, so it wasn't written. Try again.`);
    writeFileAtomic(path, next);
  };

  const historyOf = async (path: string): Promise<DiagramHistory> => {
    const personEditedAt = notedAt(home, "edited", path);
    const arrangedAt = notedAt(home, "arranged", path);
    const committed = await committedAt(path);
    return { ...(personEditedAt ? { personEditedAt } : {}), ...(arrangedAt ? { arrangedAt } : {}), ...(committed ? { committedAt: committed } : {}) };
  };

  const format = (path: string) => (doc: unknown) => formatDiagram(path, doc);

  const diagramsIn = () => {
    const { files, truncated } = scanFolder(root);
    const rows = files.flatMap((file) => {
      try {
        const doc = JSON.parse(readFileSync(join(root, file), "utf8"));
        if (!isDiagram(doc)) return [];
        const title = typeof doc.meta?.title === "string" ? `: ${doc.meta.title}` : "";
        const size = Array.isArray(doc.participants) ? `sequence, ${doc.participants.length} participants` : `${doc.nodes.length} boxes`;
        return [`- ${file}${title} (${size})`];
      } catch {
        return []; // Not JSON, or not to be read: not a diagram to offer.
      }
    });
    if (!rows.length) return `There are no diagrams in ${displayOf(root)} yet.`;
    return [`The diagrams in ${displayOf(root)}:`, ...rows, ...(truncated ? ["There are more JSON files than were looked at."] : [])].join("\n");
  };

  const strings = (value: unknown, name: string): string[] | undefined => {
    if (value === undefined || value === null) return undefined;
    const list = typeof value === "string" ? value.split(",").map((word) => word.trim()).filter(Boolean) : value;
    if (!Array.isArray(list) || list.some((word) => typeof word !== "string")) throw new Error(`${name} is a list of strings.`);
    return list as string[];
  };
  const oneOf = <T extends string>(value: unknown, allowed: readonly T[], name: string): T | undefined => {
    if (value === undefined || value === null) return undefined;
    if (!allowed.includes(value as T)) throw new Error(`${name} is one of ${allowed.join(", ")}, not ${JSON.stringify(value)}.`);
    return value as T;
  };

  const rowsOf = (value: unknown): { rows?: string } => {
    if (value === undefined || value === null || value === "") return {};
    // A model asked for rows may well send them as a list of lines.
    const said = Array.isArray(value) && value.every((line) => typeof line === "string") ? value.join("\n") : value;
    if (typeof said !== "string") throw new Error("rows is text: box ids, a row a line.");
    return { rows: said };
  };

  /** What to ask arrange_better_diagram for to get an option. */
  const askFor = ({ pick }: LayoutOption) => {
    if (!pick) return "Leave it as it is.";
    if (pick.rows) return `arrange_better_diagram with these rows${pick.untangle ? " and untangle: true" : ""}.`;
    return `arrange_better_diagram with ${Object.entries(pick).map(([key, value]) => `${key} "${value}"`).join(", ")}.`;
  };

  const pngOf = async (picture: { svg: string; width: number; height: number }, scale: number): Promise<McpContent> => {
    const png = await svgToPng(picture.svg, { width: picture.width, height: picture.height, scale });
    return { type: "image", data: Buffer.from(png).toString("base64"), mimeType: "image/png" };
  };

  /**
   * `next` with the places `was`, the file it replaces, gives the boxes that
   * `next` leaves without one: an agent writes what a diagram says, and the
   * arrangement it doesn't mention is kept. A box that moved to another
   * parent has no place there yet.
   */
  const keepPlaces = (next: unknown, was: unknown): string[] => {
    const nodes = (doc: unknown) => ((doc as { nodes?: unknown } | null)?.nodes ?? []) as Array<Record<string, unknown> | null>;
    if (!Array.isArray(nodes(next)) || !Array.isArray(nodes(was))) return [];
    const before = new Map(nodes(was).flatMap((n) => (n && typeof n.id === "string" ? [[n.id, n] as const] : [])));
    const kept: string[] = [];
    for (const n of nodes(next)) {
      if (!n || typeof n !== "object" || n.x !== undefined || n.y !== undefined) continue;
      const old = before.get(n.id as string);
      if (!old || typeof old.x !== "number" || typeof old.y !== "number" || (old.parentId ?? null) !== (n.parentId ?? null)) continue;
      n.x = old.x;
      n.y = old.y;
      for (const side of ["w", "h"]) if (n[side] === undefined && old[side] !== undefined) n[side] = old[side];
      kept.push(n.id as string);
    }
    return kept;
  };

  const tools: McpTool[] = [
    {
      name: "get_better_diagrams_schema",
      title: "Better Diagrams format",
      description:
        "Returns the Better Diagrams document format: the prompt the editor gives its own AI, naming every key, node kind, icon and rule a diagram's JSON may use. Read it before writing a diagram. To change an existing one, pass its path as file: the format is then tailored to its kind and to the clouds and methods it uses.",
      inputSchema: {
        type: "object",
        properties: {
          kind: {
            type: "string",
            enum: DIAGRAM_KINDS,
            description: "architecture (components and connections, data models, processes), tasks (a plan of tasks and their prerequisites) or sequence (messages between participants over time). Default: the file's kind, else architecture.",
          },
          clouds: { type: "array", items: { type: "string", enum: CLOUDS }, description: "Clouds whose component kinds (aws-lambda, azure-functions…) the diagram may use. Default: the ones the file already uses, else none." },
          methods: {
            type: "array",
            items: { type: "string", enum: methodsOf(host).map((method) => method.id) },
            description: "Diagramming methods whose elements and lines the diagram may use. bpmn draws a process to the BPMN standard; dfd also covers STRIDE threat models. Default: the ones the file already uses, else none.",
          },
          geometry: { type: "boolean", description: "false to leave out positions and sizes, for arrange_better_diagram to work out. Default true." },
          file: { type: "string", description: "An existing diagram in the folder to tailor the format to." },
        },
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async run(args) {
        const known = methodsOf(host).map((method) => method.id);
        let existing: unknown;
        if (args.file !== undefined) {
          const { path, name } = locate(args.file);
          try {
            existing = JSON.parse(read(path, name));
          } catch (error) {
            // Not JSON (yet): the format, untailored, is still the answer. No file at all is a mistake to say.
            if (!(error instanceof SyntaxError)) throw error;
          }
        }
        const methods = strings(args.methods, "methods");
        methods?.forEach((method) => oneOf(method, known, "methods"));
        const clouds = strings(args.clouds, "clouds");
        clouds?.forEach((cloud) => oneOf(cloud, CLOUDS, "clouds"));
        return text(schemaAnswer(host, { kind: oneOf(args.kind, DIAGRAM_KINDS, "kind"), clouds, methods, geometry: args.geometry !== false, existing }));
      },
    },
    {
      name: "read_better_diagram",
      title: "Read a diagram, or list them",
      description: "Returns a diagram's JSON as it is on disk now. Without file, lists the diagrams in the folder. Read a diagram again before you write it: the person may have changed it in the editor.",
      inputSchema: { type: "object", properties: { file: { ...FILE, description: `${FILE.description}. Leave out to list the diagrams there are.` } } },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async run(args) {
        if (args.file === undefined) return text(diagramsIn());
        const { path, name } = locate(args.file);
        const said = read(path, name);
        let doc: unknown;
        try {
          doc = JSON.parse(said);
        } catch {
          // A diagram someone broke: read, so that it can be mended. Anything else isn't this tool's to show.
          if (!/"(nodes|participants)"\s*:/.test(said)) throw new Error(`${name} isn't a diagram.`);
        }
        if (doc !== undefined && !isDiagram(doc)) throw new Error(checkDiagram(host, name, said));
        known.set(path, said);
        return text(said);
      },
    },
    {
      name: "write_better_diagram",
      title: "Write a diagram",
      description:
        "Writes a whole diagram to a .json file in the folder, new or existing, in the repo's own JSON formatting, and answers with the same check validate_better_diagram makes. A box you leave without x and y keeps the place it has in the file, so write what the diagram says and leave its arrangement alone. An existing diagram is written over only when you have read it since it last changed. For adding boxes to an existing diagram, build_better_diagram is shorter and places them.",
      inputSchema: {
        type: "object",
        properties: { file: FILE, diagram: { type: "object", description: "The whole document, in the format get_better_diagrams_schema gives." } },
        required: ["file", "diagram"],
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      async run(args) {
        const { path, name } = locate(args.file);
        let doc = args.diagram;
        if (typeof doc === "string") {
          try {
            doc = JSON.parse(doc);
          } catch (error) {
            throw new Error(`diagram isn't valid JSON: ${(error as Error).message}. Nothing was written.`);
          }
        }
        if (!isDiagram(doc)) throw new Error(`Nothing was written: ${checkDiagram(host, "the diagram", JSON.stringify(doc ?? null))}`);
        let kept: string[] = [];
        const was = existsSync(path) ? read(path, name) : undefined;
        if (was !== undefined && was.trim()) {
          let before: unknown;
          try {
            before = JSON.parse(was);
          } catch {
            // Broken JSON: written over only once it has been read, like the rest.
          }
          if (before !== undefined && !isDiagram(before)) throw new Error(`${name} is there already and isn't a diagram, so it wasn't written over.`);
          if (known.get(path) !== was) {
            throw new Error(
              known.has(path)
                ? `${name} has changed since you read it, so it wasn't written over. Read it again with read_better_diagram and make your change to that.`
                : `${name} is there already, so it wasn't written over. Read it first with read_better_diagram, or give another name.`,
            );
          }
          kept = keepPlaces(doc, before);
        }
        const next = await formatDiagram(path, doc);
        if (was === undefined) {
          mkdirSync(dirname(path), { recursive: true });
          writeFileAtomic(path, next);
        } else save(path, name, was, next);
        known.set(path, next);
        const said = [was === undefined ? `Wrote ${name}, a new file.` : `Wrote ${name}.`];
        if (kept.length) said.push(`Kept the place of ${listed(kept)}, which you gave none.`);
        return text(`${said.join(" ")}\n\n${checkDiagram(host, name, next, await historyOf(path))}`);
      },
    },
    {
      name: "validate_better_diagram",
      title: "Check a diagram",
      description:
        "Checks a diagram the way the editor reads it: what it would repair or drop on opening (unknown keys, values outside the vocabulary, lines to nothing), its Checks (unconnected components, cycles…), how its layout measures (a score out of 100, overlapping boxes, lines through boxes, boxes without a position), how new it is, and what of it to arrange. Call it after changing a diagram and fix what it reports. With fix: true it also repairs the file and writes it back.",
      inputSchema: {
        type: "object",
        properties: { file: FILE, fix: { type: "boolean", description: "Repair the file as the editor reads it (damaged JSON healed, what validation repairs repaired) and write it back. Answers what changed." } },
        required: ["file"],
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      async run(args) {
        const { path, name } = locate(args.file);
        const said = read(path, name);
        const history = await historyOf(path);
        if (args.fix !== true) return text(checkDiagram(host, name, said, history));
        const repaired = await fixDiagram(host, name, said, format(path));
        if (repaired.text !== undefined) save(path, name, said, repaired.text);
        return text(`${repaired.report}\n\n${checkDiagram(host, name, repaired.text ?? said, history)}`);
      },
    },
    {
      name: "render_better_diagram",
      title: "Look at a diagram",
      description:
        "Returns a picture of a diagram as the editor draws it. Look at it after making or changing one: check that the names read, that the lines say what you meant, and that nothing covers anything. A box with an inside is a level of its own: give its id as level to see it.",
      inputSchema: {
        type: "object",
        properties: {
          file: FILE,
          level: { type: "string", description: "The id of a box to draw the inside of. Default: the top level." },
          theme: { type: "string", enum: PICTURE_THEMES, description: "Default light." },
          look: { type: "string", enum: PICTURE_LOOKS, description: "marketing (cards, as the editor opens) or technical (denser, every label shown). Default marketing." },
        },
        required: ["file"],
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async run(args) {
        const { path, name } = locate(args.file);
        if (args.level !== undefined && typeof args.level !== "string") throw new Error("level is a box's id.");
        const picture = drawDiagram(host, name, read(path, name), {
          level: args.level || undefined,
          theme: oneOf(args.theme, PICTURE_THEMES, "theme"),
          look: oneOf(args.look, PICTURE_LOOKS, "look"),
        });
        if ("report" in picture) throw new Error(picture.report);
        const scale = fittedScale(picture, 2, PICTURE_SIDE);
        try {
          const image = await pngOf(picture, scale);
          const small = scale < 0.75 ? ["It is large, so its smaller words may not read at this size: draw one level at a time, and go by validate_better_diagram for the rest."] : [];
          return [image, ...(picture.notes.length || small.length ? text([...picture.notes, ...small].join("\n")) : [])];
        } catch (error) {
          if (!(error instanceof NoRaster)) throw error;
          throw new Error(`${error.message}\nWithout a picture, go by validate_better_diagram: its layout score and what it lists as wrong.`);
        }
      },
    },
    {
      name: "arrange_better_diagram",
      title: "Arrange a diagram",
      description:
        'Lays out an architecture diagram or task flow with the editor\'s own arrangements and writes it back; answers with what moved and the layout score before and after. scope "all" lays out the whole diagram (Best fit, which keeps the placement it has where that already measures well, or the arrangement mode names, or the rows you give). scope "new" places only the boxes in ids, and any the file gives no position, beside what they\'re wired to; nothing else moves. scope "polish" keeps the arrangement and fixes it by the smallest moves. Without scope, it chooses by how new the diagram is. Arrange only as far as the arrangement is yours: "all" for a diagram you made for this request, "new" or "polish" for one that was there before. Not for sequence diagrams.',
      inputSchema: {
        type: "object",
        properties: {
          file: FILE,
          scope: { type: "string", enum: ARRANGE_SCOPES, description: "Default: all for a new diagram, else new when there's something to place, else polish." },
          ids: { type: "array", items: { type: "string" }, description: "For scope new: the ids of the boxes you added." },
          mode: {
            type: "string",
            enum: ARRANGE_MODES,
            description: "For scope all: auto (Best fit), flow (left to right), untangle (fewest crossings), directed (a process or pipeline, running one way), roadmap (tasks by date) or context-map (one box in the middle, its sources left, its interfaces right). It's recorded in the diagram. Default: the diagram's own, else Best fit.",
          },
          direction: { type: "string", enum: LAYOUT_DIRECTIONS, description: "For scope all: the way the picture reads." },
          rows: { type: "string", description: ROWS },
          untangle: { type: "boolean", description: UNTANGLE },
          confirmed: { type: "boolean", description: "true once the person has said yes to having all of their diagram arranged again. Only after you have asked them." },
        },
        required: ["file"],
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      async run(args) {
        const { path, name } = locate(args.file);
        const said = read(path, name);
        const ids = strings(args.ids, "ids");
        const request: ArrangeRequest = {
          scope: oneOf(args.scope, ARRANGE_SCOPES, "scope"),
          mode: oneOf(args.mode, ARRANGE_MODES, "mode"),
          direction: oneOf(args.direction, LAYOUT_DIRECTIONS, "direction"),
          ...rowsOf(args.rows),
          ...(args.untangle === true ? { untangle: true } : {}),
          ...(ids ? { ids } : {}),
          history: await historyOf(path),
          presentation: "marketing",
        };
        const plan = arrangePlan(host, said, request);
        if (plan?.ask && args.confirmed !== true) {
          return text(
            `${name} wasn't arranged. ${plan.ask}\nAsk the person whether they want that. If they say yes, call this again with confirmed: true. ` +
              'Otherwise, scope "new" with the ids of the boxes you added places just those, and scope "polish" clears overlaps by the smallest moves.',
          );
        }
        const result = await arrangeDiagram(host, name, said, request, format(path));
        if (result.text !== undefined) {
          save(path, name, said, result.text);
          leaveNote(home, "arranged", path);
        }
        return text(result.report);
      },
    },
    {
      name: "compare_better_diagram_layouts",
      title: "Compare arrangements of a diagram",
      description:
        "Returns one picture of an architecture diagram or task flow arranged up to four ways, lettered, with how each measures and what to ask arrange_better_diagram for to get it: the rows you give, those rows untangled, the diagram as it stands, and the best of the editor's own arrangements. Changes nothing. Look at it and choose by eye: which one shows what belongs together, reads in order, and keeps its words clear. The score finds what is wrong with a picture, not which one says it best.",
      inputSchema: {
        type: "object",
        properties: { file: FILE, rows: { type: "string", description: ROWS }, theme: { type: "string", enum: PICTURE_THEMES, description: "Default light." } },
        required: ["file"],
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async run(args) {
        const { path, name } = locate(args.file);
        const sheet = await compareLayouts(host, name, read(path, name), { ...rowsOf(args.rows), theme: oneOf(args.theme, PICTURE_THEMES, "theme") });
        if ("report" in sheet) throw new Error(sheet.report);
        const lines = text(optionLines(sheet.options, askFor).join("\n"));
        try {
          return [await pngOf(sheet, fittedScale(sheet, 2, PICTURE_SIDE)), ...lines];
        } catch (error) {
          if (!(error instanceof NoRaster)) throw error;
          return [...lines, ...text(`${error.message}\nWithout a picture, go by the scores above.`)];
        }
      },
    },
    {
      name: "build_better_diagram",
      title: "Add to a diagram",
      description:
        "Adds to or reshapes an existing architecture diagram or task flow by box id, places each new or moved box beside what it hangs from, and leaves the rest of the person's arrangement alone. Prefer it to rewriting the file. A line runs from what uses to what is used, so a box hangs under the boxes that lead to it. Operations: add_beside (a sibling, fed by what feeds id), add_below (a new box id leads to), move_under (hang id under parent, its branch with it), reorder (sibling boxes in the order of ids), connect (a line from from to to), insert_on_line (a new box set into the line from from to to, which then runs through it), group (frame ids in a new group), add_outline (an indented list, one box per line, each under the one it's indented under), open (draw a box open, with what is inside it on this canvas), close (draw it as one box again, what is inside it a level down), put_inside (move the boxes ids into the box frame, drawn open or closed), add_chart (a frame whose boxes stand on values: a quadrant, a Wardley map, a journey map, a service blueprint, or axes of its own), put_on_chart (a new box, or the one with id, worth at on a chart), change_bands (add, rename, move or remove a chart's columns or rows, its boxes going along), add_map (a mind map, a fishbone or an organisation chart from an indented list, which places itself), change_map (draw a map in another style, move its branches to one side, or fold it to a number of levels). In a map, add_below, add_beside, move_under, reorder and add_outline grow and change its branches, and open and close unfold and fold what is under a topic. In an organisation chart a line or a label is \"Name, Job\", and \"Vacant, Job\" is a post nobody is in. fix_checks makes the change each check offers (what validate_better_diagram ends with \"Fix:\"), all of them, or one rule's, or one box's; it alone works on a sequence diagram too. In a plan with dates, move_along gives each task that starts before what it waits on is done the first dates that work, set_baseline keeps the dates as they are to measure slips against, and connect takes how one task waits on another (dependency, lag). They apply all together or not at all: when one can't be done nothing is written, and the answer says which and why. A later one may name a box an earlier one made: give it newId.",
      inputSchema: {
        type: "object",
        properties: {
          file: FILE,
          ops: {
            type: "array",
            description: "The operations, applied in order.",
            items: {
              type: "object",
              properties: {
                op: { type: "string", enum: BUILD_OPS },
                id: { type: "string", description: "add_beside, add_below: the box to add beside or below. move_under: the box to move. open, close: the box to draw open or closed, or the topic to unfold or fold. change_map: any topic of the map. insert_on_line: the line's id, where from and to have more than one between them. fix_checks: only what is found about this box or line." },
                label: { type: "string", description: "add_beside, add_below, insert_on_line: the new box's name (required). connect: the line's words. group: the group's name. add_chart: its title. put_on_chart: the new box's name. add_map: what is in the middle (a fishbone's problem, who heads an organisation chart); without it, the list's one top line is." },
                kind: { type: "string", description: "add_beside, add_below, insert_on_line, add_outline: the new boxes' kind (see get_better_diagrams_schema). Default: the kind of the box they're added at (the line's end), or most of the diagram's. close: what a plain group becomes, such as system; an element drawn open goes back to its own kind." },
                newId: { type: "string", description: "add_beside, add_below, insert_on_line, group, add_chart, put_on_chart, add_map (its middle): the new box's id, for a later operation to name. Default: made from its label." },
                side: { type: "string", enum: ["before", "after"], description: "add_beside: before or after the box. Default after." },
                parent: { type: "string", description: "move_under: the box to hang it under." },
                ids: { type: "array", items: { type: "string" }, description: "reorder: sibling boxes in their new order. group: the boxes to frame, all in one frame. put_inside: the boxes to move." },
                from: { type: "string", description: "connect, insert_on_line: the box the line leads from (the one that uses)." },
                to: { type: "string", description: "connect, insert_on_line: the box the line leads to (the one used)." },
                text: { type: "string", description: "add_outline: the indented list, one box per line. add_map: the map as an indented list, one topic per line (\"Ana Ruiz, Head of Operations\" in an organisation chart); a fishbone without one starts with its style's usual categories." },
                under: { type: "string", description: "add_outline: the box its top lines hang under. Default: they're new top boxes." },
                frame: { type: "string", description: "add_outline without under: the group or box whose inside the new top boxes go in. Default: the top of the diagram. put_inside: the box to move them into. Default: the top canvas. add_chart, add_map: the box to put it in. Default: the top canvas." },
                axes: { type: ["string", "object"], description: `add_chart: ${CHART_USES.join(", ")}, or { "use"?, "x", "y", "quadrants"? }, each of x and y a scale { "label"?, "from"?, "to"?, "min"?, "max"? } or named columns or rows { "bands": ["…"] }. With "use": "journey" or "blueprint", give x's bands: the stages.` },
                chart: { type: "string", description: "put_on_chart, change_bands: the chart. put_on_chart leaves it out for a box that is on one already." },
                at: { type: "object", description: "put_on_chart: what the box is worth, { \"x\", \"y\", \"level\"? }: a number on a scale (0 to 1 unless the axis says otherwise, y going up), a column's or row's name on bands, and in a row with a curve a level from 0 to 1. What it leaves out stays as it was." },
                axis: { type: "string", enum: ["x", "y"], description: "change_bands: x for columns, y for rows." },
                change: { type: "string", enum: ["add", "rename", "move", "remove"], description: "change_bands: what to do." },
                band: { type: "string", description: "change_bands: the column or row to rename, move or remove, by name." },
                name: { type: "string", description: "change_bands: the new name, for add and rename." },
                after: { type: "string", description: "change_bands: the column or row it goes after, for add and move. Default: add at the end, move to the start." },
                style: { type: "string", enum: TREE_STARTERS.map((s) => s.id), description: "add_map: mind-map, fishbone (people, process, equipment, materials, measurement, environment), fishbone-service (policy, process, people, place), fishbone-support (surroundings, suppliers, systems, skills) or org-chart. Default mind-map. change_map: mind-map, fishbone or org-chart." },
                sides: { type: "string", enum: ["both", "left", "right"], description: "change_map: where a mind map's main branches go." },
                dependency: { type: "string", enum: TASK_DEPENDENCIES, description: "connect, between tasks: how the later one waits. finish-start: it starts once the other is done (the default). start-start: once the other has started. finish-finish: it is done no sooner than the other. start-finish: it is done no sooner than the other starts." },
                lag: { type: "integer", description: "connect, between tasks: days that pass between the two; negative lets them overlap. Given for a line that is there already, dependency and lag change how it waits." },
                clear: { type: "boolean", description: "set_baseline: true takes the baseline off instead." },
                levels: { type: ["integer", "string"], description: "change_map: how many levels to show, the rest folded away, or \"all\"." },
                rule: { type: "string", description: "fix_checks: only that check's findings, by the name validate_better_diagram gives it. Default: every finding with a fix." },
              },
              required: ["op"],
            },
          },
        },
        required: ["file", "ops"],
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      async run(args) {
        const { path, name } = locate(args.file);
        if (args.ops === undefined) throw new Error('Give the operations as ops: [{ "op": "add_below", "id": "<box>", "label": "<name>" }, …].');
        const said = read(path, name);
        const result = await buildDiagram(host, name, said, { ops: args.ops, presentation: "marketing" }, format(path));
        if (result.text !== undefined) save(path, name, said, result.text);
        return text(result.report);
      },
    },
    {
      name: "update_better_diagram_state",
      title: "Report progress on a diagram",
      description:
        "Reports progress on a diagram's elements without rewriting it: values in data (status, attempts…), a task's stage, done or progress (0 to 100), a gate's met, links to add. Only the nodes named change, and each change joins the diagram's history. \"increment\" is for counters, \"expect\" refuses the change if someone moved the node on, and \"heartbeat\": [ids] says a step is still running. A person's approval (humanValidated) or a person-only gate is never an agent's to set.",
      inputSchema: {
        type: "object",
        properties: {
          file: FILE,
          patch: {
            type: "object",
            description:
              '{ "by": "agent:<name>", "note"?: "why", "nodes": { "<id>": { "expect"?: { "stage": "build" }, "stage"?: "review", "done"?: true, "progress"?: 60, "data"?: { "status": "passed" }, "increment"?: { "attempts": 1 }, "gates"?: { "<gate id>": { "met": true } }, "links"?: { "add": [{ "url": "https://…", "label": "PR #412", "kind": "pr" }] } } }, "heartbeat"?: ["<id>"] }',
          },
        },
        required: ["file", "patch"],
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      async run(args) {
        const { path, name } = locate(args.file);
        let { patch } = args;
        if (patch === undefined) throw new Error('Give the change as patch: { "nodes": { "<id>": { "data": { … } } } }.');
        if (typeof patch === "string") {
          try {
            patch = JSON.parse(patch);
          } catch (error) {
            throw new Error(`patch isn't valid JSON: ${(error as Error).message}`);
          }
        }
        const said = read(path, name);
        const result = updateDiagramState(name, said, patch);
        if (result.text !== undefined) save(path, name, said, result.text);
        return text(result.report);
      },
    },
    {
      name: "import_better_diagram",
      title: "Make a diagram from another format",
      description: IMPORT_DESCRIPTION,
      inputSchema: {
        type: "object",
        properties: {
          file: { type: "string", description: "The file to read, by its path in the folder: docs/flow.mmd, README.md, db/schema.sql. Or give text." },
          text: { type: "string", description: "The source itself, instead of file: a Mermaid diagram, SQL, an indented list, a table." },
          to: { type: "string", description: "The .json to write. Default: beside file, under its name. Needed with text. Several diagrams of one file each add their own name to it." },
          pick: { type: "integer", description: "Only the nth diagram of a Markdown file, or view of a model. Default: all of them, a file each." },
          as: { type: "string", enum: OUTLINE_STYLES, description: "Read it as an indented list, or Markdown's headings and bullets, and draw it as this. Without it, a list is a mind-map." },
          label: { type: "string", description: "For a list: what is in the middle, or the problem." },
          into: { type: "string", description: "For a table of numbers: the diagram .json whose boxes they are about. It is changed; nothing else is written." },
          partial: { type: "boolean", description: "With into: true to bring in what matches, though some rows or cells of the table do not. Default false." },
        },
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      async run(args) {
        const given = importSource(args);
        const from = "file" in given ? foreign(given.file) : undefined;
        if (args.into !== undefined) {
          const { path, name } = locate(args.into, "into");
          const said = read(path, name);
          const table = from ? read(from.path, from.name, MAX_SOURCE_BYTES) : (given as { text: string }).text;
          const result = await fileNumbers(host, name, said, table, { ...(from ? { source: from.name } : {}), partial: args.partial === true }, (doc) => formatDiagram(path, doc));
          if (result.text !== undefined) save(path, name, said, result.text);
          return text(result.report);
        }
        const plan = planImport(host, args, from ? read(from.path, from.name, MAX_SOURCE_BYTES) : (given as { text: string }).text, {
          ...(from ? { from: from.name } : {}),
          ...(args.to === undefined ? {} : { to: locate(args.to, "to").name }),
        });
        const outs = plan.planned.map((d) => locate(d.to));
        const there = outs.filter((out) => lstatOrNull(out.path));
        if (there.length) throw new Error(`Nothing was written: ${there.map((out) => out.name).join(", ")} ${there.length === 1 ? "is" : "are"} there already. Name another place as to.`);
        for (const [i, { path }] of outs.entries()) {
          const next = await formatDiagram(path, plan.planned[i]!.doc);
          mkdirSync(dirname(path), { recursive: true });
          writeFileAtomic(path, next);
          known.set(path, next);
        }
        const said = importReport(plan);
        const [only] = outs;
        if (outs.length === 1 && only) said.push("", checkDiagram(host, only.name, readFileSync(only.path, "utf8"), await historyOf(only.path)));
        return text(said.join("\n"));
      },
    },
    {
      name: "export_better_diagram",
      title: "A diagram in another format",
      description: EXPORT_DESCRIPTION,
      inputSchema: {
        type: "object",
        properties: {
          file: FILE,
          as: { type: "string", enum: EXPORT_FORMATS, description: "The format. Default: what the ending of to asks for." },
          to: { type: "string", description: "The file to write, by its path in the folder. Without it the answer is the text itself; pptx, html and boundary-xlsx need it." },
          replace: { type: "boolean", description: "true to write over a file that is there already." },
          level: { type: "string", description: "For mermaid, plantuml and hotspots-csv: the id of a box to write the inside of. Default: the top level." },
          theme: { type: "string", enum: PICTURE_THEMES, description: "For pptx and html. Default light." },
          look: { type: "string", enum: PICTURE_LOOKS, description: "For pptx and html. Default marketing." },
        },
        required: ["file"],
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      async run(args) {
        const { path, name } = locate(args.file);
        const to = args.to === undefined ? undefined : foreign(args.to, "to");
        const as = oneOf(args.as, EXPORT_FORMATS, "as") ?? (to && formatFor(to.name));
        if (!as) throw new Error(`Say the format, as one of ${EXPORT_FORMATS.join(", ")}.${to && /\.(png|svg)$/i.test(to.name) ? " A picture is render_better_diagram's to make." : ""}`);
        if (args.level !== undefined && typeof args.level !== "string") throw new Error("level is a box's id.");
        const refused = to && notForExport(to.name, as);
        if (refused) throw new Error(refused);
        const made = await exportDiagram(host, name, read(path, name), { as, level: args.level || undefined, theme: oneOf(args.theme, PICTURE_THEMES, "theme"), look: oneOf(args.look, PICTURE_LOOKS, "look") });
        if ("report" in made) throw new Error(made.report);
        const notes = made.notes.length ? text(made.notes.join("\n")) : [];
        if (!to) {
          if (as === "html" || typeof made.data !== "string") throw new Error(`${made.label} isn't for reading here: give a file to write, as to.`);
          return [...text(made.data), ...notes];
        }
        if (lstatOrNull(to.path) && args.replace !== true) throw new Error(`${to.name} is there already, so it wasn't written over. Name another, or give replace: true if it is yours to replace.`);
        mkdirSync(dirname(to.path), { recursive: true });
        writeFileAtomic(to.path, made.data);
        return [...text(`Wrote ${to.name}: ${name} as ${made.label}.`), ...notes];
      },
    },
    ...(chat ? chatTools({ locate, read }, host, chat) : []),
  ];

  // One at a time: two changes to a file at once would each be worked out from the file without the other.
  let last: Promise<unknown> = Promise.resolve();
  return tools.map((tool) => ({
    ...tool,
    run(given) {
      // Some models write null for what they leave out.
      const args = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== null));
      const turn = last.then(() => tool.run(args));
      last = turn.catch(() => {});
      return turn;
    },
  }));
}

/** Whether a folder can be served: there, and not the whole disk, where an app that starts servers may start one. */
export const servable = (folder: string): boolean => isDir(folder) && dirname(resolve(folder)) !== resolve(folder);
