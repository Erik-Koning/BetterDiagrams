/**
 * sequence.ts — a sequence diagram as a PowerPoint slide of native shapes.
 *
 * Drawn from the sequence picture export (`emitSequence`), as the diagram's
 * slides are drawn from `emitTemplate`: every colour, position and dress is
 * the picture's, and its commands are tagged with the element they belong to
 * (`participant:<id>`, `activation:<id>`, `fragment:<id>`, `note:<id>`,
 * `message:<id>`). Each element is read back as what PowerPoint understands:
 *
 *   - a participant is a column, grouped: its lifeline (a dashed line), its
 *     activation bars, and its header — one rounded rectangle holding the
 *     kind eyebrow and the name, with an actor's figure and a team's pill
 *     beside them — so dragging the column moves all of it;
 *   - a message is an arrow (a connector) in its style: a sync call solid
 *     with PowerPoint's filled head, an async call dashed with its open head,
 *     a reply dotted with the open head; a message to itself an elbow out
 *     and back; a lost or found one ends or starts in its dot; its label,
 *     protocol and date text boxes where the picture set them;
 *   - a participant made part way has its column's header there, and one that
 *     ends has its cross, grouped with it;
 *   - a reference to another sequence is a rectangle holding its name, with
 *     `ref` in its corner;
 *   - a fragment is its frame, its operator tab and its guards, grouped;
 *   - a note is a snipped-corner rectangle holding its text.
 *
 * The picture draws no participant boxes along the bottom, and neither does
 * the slide.
 */
import type { SeqMessage, SequenceTemplate } from "../contract/sequence";
import { messageCount } from "../contract/sequence-rows";
import { DARK_EXPORT_PALETTE, emitOptions, makeSkin, type DrawCmd, type ExportPalette } from "../react/draw";
import { emitSequence } from "../react/sequence-draw";
import { resolveStudioMode } from "../react/theme";
import { deckSize, fitFor, levelNotes, metaDescription, packDeck, titleDeckSlide, type DeckSlide } from "./assemble";
import { connectorFor, polylineVertices } from "./connector";
import type { PptxOptions } from "./deck";
import { aboutCut, ASCENT, createKit, LINE, onOneLine, pieceOf, slideXml, titleEl, type El, type PathCmd, type TextCmd } from "./kit";
import { mapSegs, parsePath, segsBounds, type Pt, type Seg } from "./path";
import { prstGeomXml, roundRectAdj } from "./presets";
import { txBody, type Para } from "./text";
import { EMU_PER_PT, parseColor, type Rgba } from "./xml";

/** The first line of what a message says. */
const firstWords = (cmds: readonly DrawCmd[]) => cmds.find((c): c is TextCmd => c.op === "text");

/** What the tests read: the bytes, the slide's number, and its maps from element to shape. */
export interface BuiltSequenceDeck {
  bytes: Uint8Array<ArrayBuffer>;
  size: { cx: number; cy: number };
  number: number;
  /** Participant id → its header's shape. */
  participantShapes: Map<string, number>;
  /** Message id → its arrow's connector. */
  messageShapes: Map<string, number>;
}

/** PowerPoint's line end for each message style's head: a sync call's filled triangle, the others' open arrow. */
const HEAD: Record<string, string> = { sync: "triangle", async: "arrow", reply: "arrow" };

export function buildSequenceDeck(template: SequenceTemplate, paletteOverride: Partial<ExportPalette> = {}, options: PptxOptions = {}): BuiltSequenceDeck {
  const palette: ExportPalette = { ...DARK_EXPORT_PALETTE, ...paletteOverride };
  const mode = resolveStudioMode(options.mode);
  const skin = makeSkin(mode, palette, options.gradients !== false);
  // The picture's title and version tag are its chrome; the slide has a title of its own.
  const bare: SequenceTemplate = { ...template, meta: { ...template.meta, title: undefined, versionTag: undefined } };
  const emitted = emitSequence(bare, palette, emitOptions({ mode, gradients: options.gradients }));
  const size = deckSize([emitted]);
  const kit = createKit(fitFor(emitted, size), palette);
  const { X, Y, P, len, textPx, fillOf, lineOf, shadowOf, sp, group, runOf, textBox, decor } = kit;
  const rootName = String(template.meta?.title ?? "").trim() || "Sequence diagram";
  const first = options.titleSlide === false ? 1 : 2;

  // The commands, element by element, in drawing order: a message's words,
  // painted last, are gathered back to its line.
  const groups = new Map<string, DrawCmd[]>();
  for (const cmd of emitted.cmds) {
    if (!cmd.tag) continue;
    const list = groups.get(cmd.tag.id);
    if (list) list.push(cmd);
    else groups.set(cmd.tag.id, [cmd]);
  }
  const byKind = (prefix: string) => [...groups].filter(([id]) => id.startsWith(prefix)).map(([id, cmds]) => ({ id: id.slice(prefix.length), cmds }));
  const activationsOf = new Map<string, DrawCmd[][]>();
  const actById = new Map((template.activations ?? []).map((a) => [a.id, a]));
  for (const { id, cmds } of byKind("activation:")) {
    const who = actById.get(id)?.participant ?? "";
    const list = activationsOf.get(who);
    if (list) list.push(cmds);
    else activationsOf.set(who, [cmds]);
  }
  const labelOf = new Map(template.participants.map((p) => [p.id, p.label.trim() || p.id]));
  const boundsOf = (cmd: PathCmd) => {
    const b = segsBounds(parsePath(cmd.d)) ?? { x: 0, y: 0, w: 0, h: 0 };
    return { px: b, box: { x: X(b.x), y: Y(b.y), w: len(b.w), h: len(b.h) } };
  };

  // ── Participants: a column each — lifeline, bars, header ──
  const participantShapes = new Map<string, number>();
  const columns = template.participants.map((p) => {
    // Every lifeline is drawn before any header: a participant's first command is its lifeline.
    const [line, ...header] = groups.get(`participant:${p.id}`) ?? [];
    const lifeline = line ? [line] : [];
    const name = labelOf.get(p.id)!;
    const els: Array<El | null> = lifeline.map((c) => decor(c, `${name}: lifeline`));
    // An activation bar: its base coat and its tint, one shape.
    for (const cmds of activationsOf.get(p.id) ?? []) {
      const [base, paint] = cmds.filter((c): c is PathCmd => c.op === "path");
      if (!base) continue;
      const { px, box } = boundsOf(base);
      els.push(
        sp({
          name: `${name}: activation`,
          box,
          geom: prstGeomXml({ prst: "roundRect", adj: { adj: roundRectAdj(3, px.w, px.h) } }),
          fill: paint ? fillOf(paint, box, opaqueOf(base)) : fillOf(base, box),
          line: lineOf(paint ?? base),
        }),
      );
    }
    // The header: one shape holding the eyebrow and the name.
    const used = new Set<number>();
    const take = (i: number) => (used.add(i), header[i]);
    const base = header[0]?.op === "path" ? (take(0) as PathCmd) : undefined;
    const paint = base && header[1]?.op === "path" && (header[1] as PathCmd).d === base.d ? (take(1) as PathCmd) : undefined;
    const eyebrow = header.flatMap((c, i) => (c.op === "text" && c.size === 8 ? [i] : []));
    eyebrow.forEach((i) => used.add(i));
    const nameAt = header.findIndex((c, i) => !used.has(i) && c.op === "text" && (c.weight ?? 400) >= 600 && c.size >= 13 && pieceOf(c.text, p.label));
    const nameCmd = nameAt >= 0 ? (take(nameAt) as TextCmd) : undefined;
    const shape = base ? boundsOf(base) : null;
    // A header has one line for the name.
    const said = nameCmd && shape ? onOneLine(p.label, textPx(nameCmd.size), shape.px.x + shape.px.w - 10 - nameCmd.x) : p.label;
    const paras: Para[] = [];
    const brow = eyebrow.map((i) => header[i] as TextCmd);
    if (brow.length) paras.push({ runs: brow.map((t) => runOf(t)) });
    if (nameCmd) {
      const above = brow[0];
      const want = above ? nameCmd.y - above.y : 0;
      const natural = above ? textPx(above.size) * (LINE - ASCENT) + textPx(nameCmd.size) * ASCENT : 0;
      paras.push({ runs: [runOf(nameCmd, said)], spaceBefore: above ? len(Math.max(0, want - natural)) / EMU_PER_PT : 0 });
    }
    const firstText = brow[0] ?? nameCmd;
    if (shape) {
      const { px, box } = shape;
      const id = kit.newId();
      participantShapes.set(p.id, id);
      els.push(
        group(name, [
          sp({
            id,
            name,
            descr: aboutCut(said, p.label, p.description?.trim() || undefined),
            box,
            geom: prstGeomXml({ prst: "roundRect", adj: { adj: roundRectAdj(skin.radius, px.w, px.h) } }),
            fill: paint ? fillOf(paint, box, opaqueOf(base!)) : fillOf(base, box),
            line: lineOf(paint ?? base),
            effect: shadowOf(base),
            text: txBody(paras, {
              wrap: true,
              inset: {
                l: len(Math.max(0, (firstText?.x ?? px.x + 12) - px.x)),
                t: len(Math.max(0, firstText ? firstText.y - textPx(firstText.size) * ASCENT - px.y : 0)),
                r: len(10),
                b: 0,
              },
              anchor: "t",
              autofit: "norm",
            }),
          }),
          // An actor's figure, a team's pill, a dark one's hazard tape: as drawn.
          ...header.map((c, i) => (used.has(i) ? null : decor(c, `${name}: ${c.op === "text" ? c.text : "detail"}`))),
        ]),
      );
    }
    // The cross it ends at.
    for (const c of groups.get(`ending:${p.id}`) ?? []) els.push(decor(c, `${name}: ends`));
    return group(`Participant: ${name}`, els);
  });

  // ── Fragments: frame, operator tab, guards ──
  const fragments = byKind("fragment:").map(({ id, cmds }) => {
    const frag = template.fragments?.find((f) => f.id === id);
    const title = frag ? `${frag.kind}${frag.label ? ` [${frag.label}]` : ""}` : "Fragment";
    return group(`Fragment: ${title}`, cmds.map((c) => decor(c, c.op === "text" ? `${title}: ${c.text}` : `${title}: frame`)));
  });

  // ── Notes: a dog-eared card holding its words ──
  const notes = byKind("note:").map(({ id, cmds }) => {
    const note = template.notes?.find((n) => n.id === id);
    const card = cmds[0]?.op === "path" ? (cmds[0] as PathCmd) : undefined;
    if (!card) return group("Note", cmds.map((c) => decor(c, "Note")));
    const { px, box } = boundsOf(card);
    const lines = cmds.filter((c): c is TextCmd => c.op === "text");
    const head = lines[0];
    const text = lines.map((l) => l.text).join(" ");
    const fold = cmds.slice(1).filter((c): c is PathCmd => c.op === "path");
    // One shape, not a group: the card as drawn and its fold, two paths of
    // one custom geometry — a reader that skips custom geometry inside a
    // group (Quick Look) still draws it, and it moves as one.
    return sp({
      name: "Note",
      descr: note?.text,
      box,
      geom: kit.custGeom([{ segs: mapSegs(parsePath(card.d), P), fill: true }, ...fold.map((f) => ({ segs: mapSegs(parsePath(f.d), P), fill: false }))], box),
      fill: fillOf(card, box),
      line: lineOf(card),
      text: txBody(head ? [{ runs: [runOf(head, text)] }] : [], {
        wrap: true,
        inset: { l: len(Math.max(0, head ? head.x - px.x : 9)), t: len(Math.max(0, head ? head.y - textPx(head.size) * ASCENT - px.y : 4)), r: len(8), b: 0 },
        anchor: "t",
        autofit: "norm",
      }),
    });
  });

  // ── References: a rectangle holding the other sequence's name ──
  const reference = (m: SeqMessage, cmds: DrawCmd[]): El | null => {
    const [coat, paint, tab] = cmds.filter((c): c is PathCmd => c.op === "path");
    if (!coat || !paint) return null;
    const { px, box } = boundsOf(coat);
    const said = cmds.filter((c): c is TextCmd => c.op === "text");
    const words = said.filter((c) => c.anchor === "middle");
    const name = m.label.trim();
    const head = words[0];
    return group(`Reference: ${name || m.id}`, [
      sp({
        name: name || "Reference",
        descr: m.url,
        box,
        geom: prstGeomXml({ prst: "roundRect", adj: { adj: roundRectAdj(4, px.w, px.h) } }),
        fill: fillOf(paint, box, opaqueOf(coat)),
        line: lineOf(paint),
        text: txBody(head ? [{ align: "ctr", runs: [runOf(head, words.map((w) => w.text).join(" "))] }] : [], {
          wrap: true,
          inset: { l: len(10), t: len(Math.max(0, head ? head.y - textPx(head.size) * ASCENT - px.y : 0)), r: len(10), b: 0 },
          anchor: "t",
          autofit: "norm",
        }),
      }),
      tab ? decor(tab, "ref") : null,
      ...said.filter((c) => c.anchor !== "middle").map((c) => decor(c, `Reference: ${c.text}`)),
    ]);
  };

  // ── Messages: an arrow each, in its style, with its words ──
  const messageShapes = new Map<string, number>();
  const msgById = new Map(template.messages.map((m) => [m.id, m]));
  const messages = byKind("message:").map(({ id, cmds }) => {
    const m = msgById.get(id);
    if (m?.style === "ref") return reference(m, cmds);
    const lineAt = cmds.findIndex((c) => c.op === "path");
    const line = lineAt >= 0 ? (cmds[lineAt] as PathCmd) : undefined;
    const label = m?.label.trim() || "";
    const from = m?.from ? labelOf.get(m.from) ?? m.from : "found";
    const to = m?.to ? labelOf.get(m.to) ?? m.to : "lost";
    const els: Array<El | null> = [];
    const used = new Set<number>([lineAt]);
    // The head the picture drew, replaced by PowerPoint's own line end with
    // its point where the picture's point is.
    const headAt = cmds.findIndex((c, i) => i > lineAt && (c.op === "poly" || (c.op === "path" && !c.fill)));
    let tip: Pt | null = null;
    if (headAt >= 0) {
      const h = cmds[headAt]!;
      used.add(headAt);
      if (h.op === "poly") tip = { x: h.tx, y: h.ty };
      else if (h.op === "path") tip = polylineVertices(parsePath(h.d))?.[1] ?? null;
    }
    if (line) {
      const vertices = polylineVertices(parsePath(line.d)) ?? [];
      if (tip && vertices.length >= 2) vertices[vertices.length - 1] = tip;
      const route: Seg[] = vertices.length >= 2 ? [{ op: "M", p: vertices[0]! }, ...vertices.slice(1).map((p): Seg => ({ op: "L", p }))] : parsePath(line.d);
      const g = connectorFor(mapSegs(route, P));
      const cid = kit.newId();
      messageShapes.set(id, cid);
      const head = HEAD[m?.style ?? "sync"] ?? "triangle";
      els.push({
        xml: kit.lineXml({
          id: cid,
          name: `${from} → ${to}`,
          descr: label,
          g,
          line: lineOf(line, 1, `<a:headEnd type="none"/><a:tailEnd type="${head}" w="lg" len="lg"/>`),
        }),
        box: segsBounds(mapSegs(route, P)),
      });
    }
    // Its words are one box to type in, in however many lines they are written.
    const words = cmds.flatMap((c, i) => (c.op === "text" && c.anchor === "middle" && c.size === firstWords(cmds)?.size && !c.alpha ? [i] : []));
    if (words.length > 1) {
      words.forEach((i) => used.add(i));
      els.push(textBox(words.map((i) => cmds[i] as TextCmd), `Message: ${label}`, undefined, true));
    }
    cmds.forEach((c, i) => {
      if (!used.has(i)) els.push(decor(c, c.op === "text" ? `Message: ${c.text}` : c.op === "circle" ? (m?.from === null ? "Found" : "Lost") : "Message"));
    });
    return group(`Message: ${label || `${from} → ${to}`}`, els);
  });

  const tree: Array<El | null> = [...columns, ...fragments, ...notes, ...messages, titleEl(kit, { crumbs: [], current: rootName }, size, palette)];
  const sequenceSlide: DeckSlide = {
    xml: slideXml(rootName, kit.bg, tree),
    rels: kit.rels,
    notes: levelNotes(
      metaDescription(template.meta),
      template.participants.map((p) => ({ name: labelOf.get(p.id)!, description: p.description })),
    ),
  };
  const slides: DeckSlide[] = [sequenceSlide];
  if (first > 1) {
    slides.unshift(
      titleDeckSlide({
        size,
        palette,
        title: String(template.meta?.title ?? "").trim() || "Untitled sequence diagram",
        subtitle: metaDescription(template.meta),
        facts: [
          `${template.participants.length} participant${template.participants.length === 1 ? "" : "s"}`,
          `${messageCount(template)} message${messageCount(template) === 1 ? "" : "s"}`,
          ...(template.meta?.versionTag ? [String(template.meta.versionTag)] : []),
        ],
        contents: [{ label: rootName, depth: 0, slide: first }],
        first,
      }),
    );
  }
  return { bytes: packDeck(slides, size, palette, rootName), size, number: first, participantShapes, messageShapes };
}

/** A base coat's colour when it is opaque — what a translucent tint over it composites to. */
function opaqueOf(base: PathCmd): Rgba | null {
  const coat = base.gradient ? null : parseColor(base.fill);
  return coat && coat.alpha * (base.fillAlpha ?? 1) >= 1 ? coat : null;
}
