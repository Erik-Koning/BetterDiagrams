/**
 * use-case-layout.ts — a use case diagram's own arrangement.
 *
 * What makes one recognisable is where things stand, and every book draws it
 * the same way: whoever starts something on the left, the system as a frame in
 * the middle with its use cases in a column, whoever the system calls on at the
 * right. What a use case includes, and what extends it, stands to the right of
 * it. A general layout ranks by the arrows instead, and gets a different
 * picture each time: actors over the top, use cases in one long row.
 *
 * So the places are given, and what is worked out is the order: of the use
 * cases down their columns and of the actors beside them, for the fewest
 * crossings and the shortest lines.
 */
import { roomForWords } from "./arrange";
import { spread } from "./function-model";
import { cardParentIdsOf } from "./layout-frames";
import { settleLines } from "./route-lines";
import { captionReach, CONTAINER_KINDS, type DiagramEdge, type DiagramNode, type DiagramTemplate, type EdgeAnchorSide } from "./schema";

export const USE_CASE_KIND = "uml-usecase";

type Frames = "root" | "all" | { drill: string };
type Options = { frames?: Frames; fitText?: boolean; containerKinds?: readonly string[]; draft?: boolean };

/** From one use case to the next below it. */
const ROW_GAP = 30;
/** The same where a line between the two runs in the gap, with its words. */
const JOINED_GAP = 72;
/** From one column of use cases to the next: room for «include» on its line. */
const COLUMN_GAP = 120;
/** From an actor to the frame, where the lines fan out. */
const ACTOR_GAP = 120;
const ACTOR_ROW = 36;
const FRAME_TITLE = 56;
const FRAME_PAD = 36;
const SYSTEM_GAP = 56;
/** More in one column than this and it is set as two, each standing in the other's gaps. */
const COLUMN_MOST = 8;
/** The deepest a chain of includes goes to the right before it is folded back. */
const COLUMNS_MOST = 3;
/** Past this many use cases and actors the order is what the document says, and the actors' own. */
const ORDER_MOST = 60;

const isWords = (n: DiagramNode) => n.kind === "text" || n.kind === "note" || n.kind === "point";

interface System {
  /** The frame, or null for use cases that stand on the canvas itself. */
  frame: DiagramNode | null;
  cases: DiagramNode[];
  words: DiagramNode[];
  /** Actors somebody put in the frame: they stand at its left edge, in it. */
  within: DiagramNode[];
}

/** What a canvas holds, when it is a use case diagram this can arrange; undefined otherwise. */
export function useCasesOn(template: DiagramTemplate, frame: string | null, containerKinds: readonly string[] = CONTAINER_KINDS): { systems: System[]; others: DiagramNode[] } | undefined {
  const inside = (id: string | null) => template.nodes.filter((n) => (n.parentId ?? null) === id && !n.outside && !n.attached);
  const here = inside(frame);
  if (here.some((n) => n.locked) || (frame === null && template.zones?.length)) return undefined;
  const systems: System[] = [];
  const others: DiagramNode[] = [];
  const loose: System = { frame: null, cases: [], words: [], within: [] };
  for (const n of here) {
    if (n.kind === USE_CASE_KIND) loose.cases.push(n);
    else if (containerKinds.includes(n.kind as string)) {
      const held = inside(n.id);
      const cases = held.filter((m) => m.kind === USE_CASE_KIND);
      const words = held.filter(isWords);
      const within = held.filter((m) => m.kind === "actor");
      // A frame that holds anything else is a drawing of some other kind.
      if (!cases.length || cases.length + words.length + within.length !== held.length || held.some((m) => m.locked)) return undefined;
      systems.push({ frame: n, cases, words, within });
    } else others.push(n);
  }
  if (loose.cases.length) systems.push(loose);
  const cases = systems.flatMap((s) => s.cases);
  const plain = others.filter((n) => n.kind !== "actor" && !isWords(n));
  return cases.length >= 2 && cases.length > plain.length ? { systems, others } : undefined;
}

const framesOf = (template: DiagramTemplate, frames: Frames, containerKinds?: readonly string[]): Array<string | null> =>
  frames === "root" ? [null] : frames === "all" ? [null, ...cardParentIdsOf(template, containerKinds)] : [frames.drill];

/** Whether any canvas a Tidy covers is a use case diagram. */
export function hasUseCases(template: DiagramTemplate, frames: Frames = "root", containerKinds?: readonly string[]): boolean {
  if (!template.nodes.some((n) => n.kind === USE_CASE_KIND)) return false;
  return framesOf(template, frames, containerKinds).some((frame) => !!useCasesOn(template, frame, containerKinds));
}

/** Whether what a document already has reads as one: everybody joined to a use case beside the lot, not over or under it. */
export function standsAsUseCases(template: DiagramTemplate, frames: Frames = "root", containerKinds?: readonly string[]): boolean {
  return framesOf(template, frames, containerKinds).every((frame) => {
    const found = useCasesOn(template, frame, containerKinds);
    if (!found) return true;
    const boxes = found.systems.flatMap((s) => (s.frame ? [s.frame] : s.cases));
    const [left, right] = [Math.min(...boxes.map((b) => b.x)), Math.max(...boxes.map((b) => b.x + b.w))];
    return found.others.every((n) => isWords(n) || n.x + n.w <= left || n.x >= right);
  });
}

/** Every canvas in scope set out: a use case diagram as one, any other as `otherwise` arranges it. */
export function arrangeUseCases(template: DiagramTemplate, options: Options, otherwise: (template: DiagramTemplate, frames: Frames) => DiagramTemplate): DiagramTemplate {
  return framesOf(template, options.frames ?? "root", options.containerKinds).reduce(
    (doc, frame) => (useCasesOn(doc, frame, options.containerKinds) ? useCaseLayout(doc, frame, options) : otherwise(doc, frame === null ? "root" : { drill: frame })),
    template,
  );
}

/** Set one canvas out as a use case diagram. A canvas that isn't one comes back as it is. */
export function useCaseLayout(given: DiagramTemplate, frame: string | null, options: Options = {}): DiagramTemplate {
  if (!useCasesOn(given, frame, options.containerKinds)) return given;
  const template = roomForWords(given, { fitText: options.fitText, containerKinds: options.containerKinds, frames: frame === null ? "root" : { drill: frame } });
  const { systems, others } = useCasesOn(template, frame, options.containerKinds)!;
  const cases = new Map(systems.flatMap((s) => s.cases).map((n) => [n.id, n]));
  const beside = new Map([...others, ...systems.flatMap((s) => s.within)].map((n) => [n.id, n]));
  const within = new Set(systems.flatMap((s) => s.within.map((n) => n.id)));

  // ── Who stands on which side ──
  const links = template.edges.filter((e) => e.source !== e.target);
  const starts = new Map<string, Set<string>>();
  const called = new Map<string, Set<string>>();
  const note = (map: Map<string, Set<string>>, who: string, what: string) => map.set(who, (map.get(who) ?? new Set()).add(what));
  for (const e of links) {
    if (beside.has(e.source) && cases.has(e.target)) note(starts, e.source, e.target);
    if (cases.has(e.source) && beside.has(e.target)) note(called, e.target, e.source);
  }
  const sideOf = new Map<string, "left" | "right">();
  for (const id of beside.keys()) {
    const [s, c] = [starts.get(id)?.size ?? 0, called.get(id)?.size ?? 0];
    if (s || c) sideOf.set(id, s >= c ? "left" : "right");
  }
  // Every line written from the use case says which end was written first, and nothing about who starts it.
  if (sideOf.size && ![...sideOf.values()].includes("left")) for (const id of sideOf.keys()) sideOf.set(id, "left");
  for (const id of within) sideOf.set(id, "left");
  // Somebody joined only to another actor, as a more general one is, stands with them.
  for (let more = true; more; ) {
    more = false;
    for (const e of links) {
      if (!beside.has(e.source) || !beside.has(e.target)) continue;
      const [a, b] = [sideOf.get(e.source), sideOf.get(e.target)];
      if (!a === !b) continue;
      sideOf.set(a ? e.target : e.source, (a ?? b)!);
      more = true;
    }
  }
  const doneBy = new Map<string, string[]>();
  for (const map of [starts, called]) for (const [who, what] of map) for (const id of what) doneBy.set(id, [...(doneBy.get(id) ?? []), who]);
  const has = (id: string, side: "left" | "right") => (doneBy.get(id) ?? []).some((who) => sideOf.get(who) === side);

  // ── Which column each use case is in ──
  /** From the one a reader comes to first to the one it leads to: what includes, then what is included; what is extended, then what extends it. */
  const leads = links.flatMap((e): Array<[string, string]> => {
    if (!cases.has(e.source) || !cases.has(e.target)) return [];
    return [e.relation === "uml-extend" || e.relation === "uml-generalization" ? [e.target, e.source] : [e.source, e.target]];
  });
  const column = new Map<string, number>();
  const led = new Set(leads.map(([, to]) => to));
  for (const id of cases.keys()) if (has(id, "left") || (!led.has(id) && !has(id, "right"))) column.set(id, 0);
  const rightOnly = [...cases.keys()].filter((id) => !column.has(id) && has(id, "right"));
  for (let step = 0; step < COLUMNS_MOST; step += 1) {
    for (const [from, to] of leads) {
      const at = column.get(from);
      if (at === step && !column.has(to)) column.set(to, Math.min(step + 1, COLUMNS_MOST - 1));
    }
  }
  const deepest = Math.max(0, ...column.values());
  // Done for somebody on the right only: the column nearest them, if there is one, or enough of them to make one.
  for (const id of rightOnly) column.set(id, deepest || rightOnly.length > 1 || column.size > COLUMN_MOST ? Math.max(1, deepest) : 0);
  for (const id of cases.keys()) if (!column.has(id)) column.set(id, 0);
  for (const s of systems) {
    // No gap in the columns, and none the first of nothing.
    const used = [...new Set(s.cases.map((n) => column.get(n.id)!))].sort((a, b) => a - b);
    for (const n of s.cases) column.set(n.id, used.indexOf(column.get(n.id)!));
  }

  // ── In what order ──
  const joined = new Set(leads.map(([a, b]) => [a, b].sort().join("\n")));
  const areJoined = (a: string, b: string) => joined.has([a, b].sort().join("\n"));
  const wide = Math.max(...[...cases.values()].map((n) => n.w));
  const columnsOf = systems.map((s) => {
    const count = Math.max(...s.cases.map((n) => column.get(n.id)!)) + 1;
    return Array.from({ length: count }, (_, c) => s.cases.filter((n) => column.get(n.id) === c).map((n) => n.id));
  });
  const sides = { left: [...sideOf].filter(([id, s]) => s === "left" && !within.has(id)).map(([id]) => id), right: [...sideOf].filter(([, s]) => s === "right").map(([id]) => id) };

  const insideOf = systems.map((s) => s.within.map((n) => n.id));

  type Box = { x: number; y: number; w: number; h: number };
  interface Plan {
    at: Map<string, Box>;
    frames: Box[];
  }
  /** Down one side: each level with the middle of what they do, as near as those beside them allow. */
  const besideThose = (ids: readonly string[], at: ReadonlyMap<string, Box>, middle: number): Array<{ id: string; n: DiagramNode; y: number }> => {
    const wants = ids.map((id) => {
      const n = beside.get(id)!;
      const ys = [...(starts.get(id) ?? []), ...(called.get(id) ?? [])].flatMap((c) => (at.has(c) ? [at.get(c)!.y + at.get(c)!.h / 2] : []));
      const reach = captionReach(n);
      return { id, n, want: ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : undefined, half: (n.h + reach.top + reach.bottom + ACTOR_ROW) / 2 };
    });
    // Somebody who does nothing here stands by whoever is before them.
    wants.forEach((w, i) => (w.want ??= wants[i - 1]?.want ?? wants.slice(i + 1).find((o) => o.want !== undefined)?.want ?? middle));
    const spots = spread(wants.map((w) => ({ want: w.want!, half: w.half })));
    return wants.map(({ id, n }, i) => ({ id, n, y: spots[i]! - n.h / 2 }));
  };
  const place = (): Plan => {
    const at = new Map<string, Box>();
    const frames: Box[] = [];
    let top = 0;
    let right = 0;
    systems.forEach((s, k) => {
      const framed = s.frame !== null;
      const [padX, padTop, padFoot] = framed ? [FRAME_PAD, FRAME_TITLE, FRAME_PAD] : [0, 0, 0];
      const lead = Math.max(0, ...s.within.map((n) => n.w));
      let x = padX + (lead && lead + ACTOR_GAP);
      const strips = columnsOf[k]!.map((ids) => {
        const two = ids.length > COLUMN_MOST;
        let y = 0;
        const slots = ids.map((id, i) => {
          const n = cases.get(id)!;
          const before = ids[i - 1];
          // Set as two, each goes half as far down: the one beside it is in the other column.
          if (before !== undefined) y += two ? (cases.get(before)!.h + ROW_GAP) / 2 : cases.get(before)!.h + (areJoined(before, id) ? JOINED_GAP : ROW_GAP);
          return { id, x: x + (two && i % 2 ? wide + COLUMN_GAP / 2 : 0) + (wide - n.w) / 2, y };
        });
        x += (two ? wide * 2 + COLUMN_GAP / 2 : wide) + COLUMN_GAP;
        return { slots, tall: Math.max(0, ...slots.map((slot) => slot.y + cases.get(slot.id)!.h)) };
      });
      const tall = Math.max(...strips.map((strip) => strip.tall));
      strips.forEach((strip, c) => {
        // The first column is in the middle of the frame; each after it is level with what leads to it.
        const middles = strip.slots.map((slot) => slot.y + cases.get(slot.id)!.h / 2);
        const wants = strip.slots.map((slot) => {
          const from = c === 0 ? [] : leads.flatMap(([a, b]) => (a === slot.id ? [b] : b === slot.id ? [a] : [])).flatMap((id) => (at.has(id) && column.get(id)! < c ? [at.get(id)!.y + at.get(id)!.h / 2 - top - padTop] : []));
          return from.length ? from.reduce((a, b) => a + b, 0) / from.length : undefined;
        });
        const known = wants.flatMap((want, i) => (want === undefined ? [] : [want - middles[i]!]));
        const level = known.length ? known.reduce((a, b) => a + b, 0) / known.length : (tall - strip.tall) / 2;
        const off = Math.min(Math.max(0, level), tall - strip.tall);
        for (const slot of strip.slots) {
          const n = cases.get(slot.id)!;
          at.set(slot.id, { x: slot.x, y: top + padTop + off + slot.y, w: n.w, h: n.h });
        }
      });
      let foot = tall;
      for (const { id, n, y } of besideThose(insideOf[k]!, at, top + padTop + tall / 2)) {
        at.set(id, { x: padX + (lead - n.w) / 2, y, w: n.w, h: n.h });
      }
      // Nobody over the frame's title, nor under its foot.
      const inside = s.within.map((n) => at.get(n.id)!);
      const over = Math.max(0, top + padTop - Math.min(...inside.map((b) => b.y)));
      if (over) for (const id of [...s.within, ...s.cases].map((n) => n.id)) at.set(id, { ...at.get(id)!, y: at.get(id)!.y + over });
      foot = Math.max(tall + over, ...s.within.map((n) => at.get(n.id)!.y + n.h + captionReach(n).bottom - top - padTop));
      const under = foot;
      let wordsX = padX;
      for (const n of s.words) {
        at.set(n.id, { x: wordsX, y: top + padTop + under + ROW_GAP, w: n.w, h: n.h });
        wordsX += n.w + ROW_GAP;
        foot = Math.max(foot, under + ROW_GAP + n.h);
      }
      const box = { x: 0, y: top, w: Math.max(x - COLUMN_GAP + padX, wordsX - ROW_GAP + padX), h: padTop + foot + padFoot };
      frames.push(box);
      right = Math.max(right, box.w);
      top += box.h + SYSTEM_GAP;
    });
    // The frames share their edges: one under another, they are one block.
    for (const [k, box] of frames.entries()) if (systems[k]!.frame) box.w = right;
    for (const side of ["left", "right"] as const) {
      const room = Math.max(0, ...sides[side].map((id) => beside.get(id)!.w / 2));
      for (const { id, n, y } of besideThose(sides[side], at, (top - SYSTEM_GAP) / 2)) {
        const middle = side === "left" ? -ACTOR_GAP - room : right + ACTOR_GAP + room;
        at.set(id, { x: middle - n.w / 2, y, w: n.w, h: n.h });
      }
    }
    return { at, frames };
  };

  /**
   * Set as two, the use cases of a column stand in each other's gaps, so a line
   * past one of them runs level through the gap it finds in front of it: to one
   * in the second from the left, and from one in the first on to the right.
   */
  const gapOf = (e: DiagramEdge, at: ReadonlyMap<string, Box>): { id: string; x1: number; x2: number; y: number } | undefined => {
    for (const [id, other] of [[e.target, e.source], [e.source, e.target]] as const) {
      const list = columnsOf.flat().find((l) => l.length > COLUMN_MOST && l.includes(id));
      const [box, away] = [at.get(id), at.get(other)];
      if (!list || list.includes(other) || !box || !away) continue;
      const second = list.indexOf(id) % 2 === 1;
      const left = middleOf(box) - wide / 2 + (second ? -1 : 1) * (wide + COLUMN_GAP / 2);
      if (second ? middleOf(away) < left : middleOf(away) > left + wide) return { id, x1: left, x2: left + wide, y: box.y + box.h / 2 };
    }
    return undefined;
  };
  const middleOf = (b: Box) => b.x + b.w / 2;

  const drawn = links.filter((e) => (cases.has(e.source) || sideOf.has(e.source)) && (cases.has(e.target) || sideOf.has(e.target)));
  /** What an order costs to read: crossings first, then lines that run past what stands between, then how far they reach. */
  const costOf = ({ at }: Plan): number => {
    const lines = drawn.map((e) => {
      let [a, b] = [at.get(e.source)!, at.get(e.target)!];
      if (a.x + a.w / 2 > b.x + b.w / 2) [a, b] = [b, a];
      const stacked = Math.abs(a.x + a.w / 2 - b.x - b.w / 2) < 1;
      const gap = stacked ? undefined : gapOf(e, at);
      // Through a gap it is level, and what fans out is the rest of it.
      const near = gap !== undefined && at.get(gap.id) === a;
      return { e, stacked, x1: near ? gap.x2 : a.x + a.w, y1: a.y + a.h / 2, x2: stacked ? b.x + b.w : gap && !near ? gap.x1 : b.x, y2: b.y + b.h / 2 };
    });
    let cost = 0;
    for (const [i, p] of lines.entries()) {
      cost += Math.abs(p.y1 - p.y2) / 100;
      // The more general of two stands over the other, its arrow pointing up.
      if (p.e.relation === "uml-generalization" && p.stacked && at.get(p.e.target)!.y > at.get(p.e.source)!.y) cost += 6;
      if (p.stacked) {
        const [lo, hi] = [Math.min(p.y1, p.y2), Math.max(p.y1, p.y2)];
        for (const [id, box] of at) if (id !== p.e.source && id !== p.e.target && Math.abs(box.x + box.w - p.x1) < box.w && box.y + box.h / 2 > lo && box.y + box.h / 2 < hi) cost += 25;
        continue;
      }
      for (const [id, box] of at) {
        if (id === p.e.source || id === p.e.target || box.x + box.w <= p.x1 || box.x >= p.x2) continue;
        const y = p.y1 + ((box.x + box.w / 2 - p.x1) / (p.x2 - p.x1)) * (p.y2 - p.y1);
        if (y > box.y - 4 && y < box.y + box.h + 4) cost += 25;
      }
      for (const q of lines.slice(i + 1)) {
        if (q.stacked || p.e.source === q.e.source || p.e.target === q.e.target || p.e.source === q.e.target || p.e.target === q.e.source) continue;
        const [from, to] = [Math.max(p.x1, q.x1), Math.min(p.x2, q.x2)];
        if (from >= to) continue;
        const yAt = (l: typeof p, x: number) => l.y1 + ((x - l.x1) / (l.x2 - l.x1)) * (l.y2 - l.y1);
        if ((yAt(p, from) - yAt(q, from)) * (yAt(p, to) - yAt(q, to)) < 0) cost += 20;
      }
    }
    return cost;
  };

  const columnLists = new Set(columnsOf.flat());
  const lists = [...columnsOf.flat(), sides.left, sides.right, ...insideOf].filter((list) => list.length > 1);
  // The more general of two actors first, so that it stands over the other.
  for (const side of [sides.left, sides.right]) {
    for (const e of links) {
      const [special, general] = [side.indexOf(e.source), side.indexOf(e.target)];
      if (e.relation === "uml-generalization" && special >= 0 && general > special) side.splice(special, 0, ...side.splice(general, 1));
    }
  }
  // Beside whoever does them first: the order most documents are already near.
  const rank = new Map(sides.left.map((id, i) => [id, i]));
  for (const list of columnsOf.flat()) {
    const mean = (id: string) => {
      const ranks = (doneBy.get(id) ?? []).flatMap((who) => (rank.has(who) ? [rank.get(who)!] : []));
      return ranks.length ? ranks.reduce((a, b) => a + b, 0) / ranks.length : sides.left.length;
    };
    const was = new Map(list.map((id, i) => [id, i]));
    list.sort((a, b) => mean(a) - mean(b) || was.get(a)! - was.get(b)!);
    if (list.length <= COLUMN_MOST) continue;
    // Set as two, those with a line on to the right stand in the second, with nothing in its way.
    const onward = (id: string) => leads.some(([from, to]) => from === id && column.get(to)! > column.get(id)!) || has(id, "right");
    const [first, second] = [list.filter((id) => !onward(id)), list.filter(onward)];
    while (first.length < Math.ceil(list.length / 2)) first.push(second.shift()!);
    while (second.length < Math.floor(list.length / 2)) second.push(first.pop()!);
    list.splice(0, list.length, ...first.flatMap((id, i) => (second[i] ? [id, second[i]] : [id])));
  }
  let plan = place();
  if (cases.size + sideOf.size <= ORDER_MOST) {
    let cost = costOf(plan);
    for (let round = 0; round < 6; round += 1) {
      const began = cost;
      for (const list of lists) {
        for (const id of [...list]) {
          const from = list.indexOf(id);
          let best = from;
          for (let to = 0; to < list.length; to += 1) {
            if (to === from) continue;
            list.splice(list.indexOf(id), 1);
            list.splice(to, 0, id);
            const tried = place();
            const costs = costOf(tried);
            // Plainly less, or it stays: the order somebody wrote is worth keeping.
            if (costs < cost - 0.01) [cost, best, plan] = [costs, to, tried];
          }
          list.splice(list.indexOf(id), 1);
          list.splice(best, 0, id);
        }
        // Set as two, moving one puts every one after it in the other column, so there they change places as well.
        if (list.length <= COLUMN_MOST || !columnLists.has(list)) continue;
        for (let i = 0; i < list.length; i += 1) {
          for (let j = i + 1; j < list.length; j += 1) {
            [list[i], list[j]] = [list[j]!, list[i]!];
            const tried = place();
            const costs = costOf(tried);
            if (costs < cost - 0.01) [cost, plan] = [costs, tried];
            else [list[i], list[j]] = [list[j]!, list[i]!];
          }
        }
      }
      if (cost >= began - 0.01) break;
    }
  }

  // ── What is joined to nothing: under the rest ──
  const { at, frames } = plan;
  let foot = Math.max(...frames.map((f) => f.y + f.h), ...[...at.values()].map((b) => b.y + b.h + 24));
  let nextX = Math.min(...[...at.values()].map((b) => b.x), 0);
  for (const n of others) {
    if (at.has(n.id)) continue;
    at.set(n.id, { x: nextX, y: foot + 32, w: n.w, h: n.h });
    nextX += n.w + 32;
  }

  // ── Onto the canvas ──
  const reach = (id: string) => {
    const n = beside.get(id);
    return n ? captionReach(n) : { left: 0, top: 0 };
  };
  const boxes = [...[...at].map(([id, b]) => ({ x: b.x - reach(id).left, y: b.y - reach(id).top })), ...frames.filter((_, k) => systems[k]!.frame)];
  const shift = { x: (frame === null ? 40 : 32) - Math.min(...boxes.map((b) => b.x)), y: (frame === null ? 40 : 56) - Math.min(...boxes.map((b) => b.y)) };
  const home = new Map<string, Box>();
  systems.forEach((s, k) => {
    if (!s.frame) return;
    for (const n of [...s.cases, ...s.words, ...s.within]) home.set(n.id, frames[k]!);
    at.set(s.frame.id, frames[k]!);
  });
  const nodes = template.nodes.map((n) => {
    const p = at.get(n.id);
    if (!p) return n;
    const within = home.get(n.id);
    return {
      ...n,
      x: Math.round(within ? p.x - within.x : p.x + shift.x),
      y: Math.round(within ? p.y - within.y : p.y + shift.y),
      ...(systems.some((s) => s.frame?.id === n.id) ? { w: Math.round(p.w), h: Math.round(p.h) } : {}),
    } as DiagramNode;
  });

  // ── The sides each line meets ──
  // Lines that share a gap run side by side in it, in the order they come to it.
  const through = new Map<string, Array<{ e: DiagramEdge; from: number }>>();
  for (const e of links) {
    const gap = gapOf(e, at);
    if (gap) through.set(gap.id, [...(through.get(gap.id) ?? []), { e, from: at.get(gap.id === e.source ? e.target : e.source)!.y }]);
  }
  for (const list of through.values()) list.sort((a, b) => a.from - b.from);
  const ours = new Map(links.map((e) => [e.id, e]));
  const held = new Set<string>();
  const facing = (e: DiagramEdge): [EdgeAnchorSide, EdgeAnchorSide] | undefined => {
    const [a, b] = [at.get(e.source), at.get(e.target)];
    if (!a || !b) return undefined;
    if (Math.abs(middleOf(a) - middleOf(b)) < 1) {
      // One over the other: straight between them, or round the outside of what is between.
      const [over, under] = a.y < b.y ? [a, b] : [b, a];
      const between = [...at].some(([id, box]) => id !== e.source && id !== e.target && !systems.some((s) => s.frame?.id === id) && box.x < middleOf(a) && box.x + box.w > middleOf(a) && box.y > over.y && box.y < under.y);
      if (!between) return over === a ? ["bottom", "top"] : ["top", "bottom"];
      return sideOf.get(e.source) === "left" && sideOf.has(e.target) ? ["left", "left"] : ["right", "right"];
    }
    return middleOf(a) < middleOf(b) ? ["right", "left"] : ["left", "right"];
  };
  const edges = template.edges.map((e): DiagramEdge => {
    if (!ours.has(e.id)) return e;
    const chosen = (end: DiagramEdge["start"]) => end && !end.auto;
    // Drawn by hand, or its ends put where they are: it stays as somebody has it.
    if (chosen(e.start) || chosen(e.end)) return e;
    const way = facing(e);
    if (!way) return e;
    const { points: _points, labelT: _labelT, ...rest } = e;
    held.add(e.id);
    const gap = gapOf(e, at);
    if (gap) {
      const sharing = through.get(gap.id)!;
      const y = Math.round(gap.y + shift.y + (sharing.findIndex((l) => l.e === e) - (sharing.length - 1) / 2) * Math.min(7, (ROW_GAP - 10) / sharing.length));
      const points = [-14, wide * 0.3, wide * 0.7, wide + 14].map((dx): [number, number] => [Math.round(gap.x1 + shift.x + dx), y]);
      return { ...rest, start: { side: way[0] }, end: { side: way[1] }, points: way[0] === "right" ? points : points.reverse() };
    }
    return { ...rest, start: { side: way[0] }, end: { side: way[1] } };
  });
  const settled = settleLines({ ...template, nodes, edges }, { containerKinds: options.containerKinds, frames: frame === null ? "root" : { drill: frame }, keepSides: true, ...(options.draft ? { draft: true } : {}) });
  // Theirs again to choose, the next time.
  return { ...settled, edges: settled.edges.map((e) => (held.has(e.id) ? { ...e, ...(e.start ? { start: { ...e.start, auto: true } } : {}), ...(e.end ? { end: { ...e.end, auto: true } } : {}) } : e)) };
}
