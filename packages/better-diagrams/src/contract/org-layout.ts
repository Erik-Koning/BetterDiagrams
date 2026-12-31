/**
 * org-layout.ts — where everybody in an organisation chart stands.
 *
 * A manager's reports stand in a row under them. Where that runs too wide to
 * read, there are two ways to take less room, and both are what organisation
 * charts have always done. A team with nobody under it hangs in columns off
 * one rail. And from some level down, people stand as an indented list under
 * their manager, each list as wide as a card.
 *
 * Which of these a chart is drawn in is the chart's to say, not a setting: the
 * plainest that shows on a screen at nearly its full size, and where none
 * does, the one that shows largest. Lines are right-angled and leave a manager
 * together, so a team reads as one bracket.
 */
import type { Laid, Size, Spot, Tree } from "./trees";

/** Between two cards in a row, between two teams, from one level to the next, and between cards in a column. */
const BESIDE = 20;
const TEAMS = 32;
const LEVEL = 48;
const STACK = 12;
/** From the left of a card to the rail of what hangs under it, and from there to the cards. */
const RAIL = 16;
const HANG = 18;
/** The most in one column before a team that hangs takes two, one each side of its rail. */
const COLUMN_MOST = 6;
/** What a chart is looked at on. */
const SCREEN = { w: 1440, h: 820 } as const;
/** As much of its full size as reads the same. */
const NEARLY = 0.9;

type Rect = Spot & Size;

/** A way of drawing a chart: teams of at least `hang` with nobody under them hang, and from `lists` down it is lists. */
interface Form {
  hang: number;
  /** The level whose people have everybody under them in a list. */
  lists: number;
  /** Whether a larger team in a list stands in two columns, one each side of the rail from its manager. */
  pairs?: boolean;
}
/** The fewest that are worth two columns. */
const PAIRS_FROM = 4;

/** Somebody and all under them, measured from the middle of the top of their card's row. */
interface Unit {
  spots: Map<string, Spot>;
  lines: Laid["lines"];
  /** What is taken, for the next to stand clear of. */
  taken: Rect[];
}

const shifted = (unit: Unit, dx: number): Unit =>
  dx === 0
    ? unit
    : {
        spots: new Map([...unit.spots].map(([id, p]) => [id, { x: p.x + dx, y: p.y }])),
        lines: new Map([...unit.lines].map(([id, l]) => [id, l.points ? { ...l, points: l.points.map(([x, y]): [number, number] => [x + dx, y]) } : l])),
        taken: unit.taken.map((r) => ({ ...r, x: r.x + dx })),
      };

function drawn(tree: Tree, size: (id: string) => Size, shut: (id: string) => boolean, form: Form): Unit {
  const reports = (id: string) => (shut(id) ? [] : (tree.children.get(id) ?? []));
  /** The teams of somebody, left to right: each a person with whoever is under them, or several who hang together. */
  const teamsOf = (id: string): string[][] => {
    const out: string[][] = [];
    let run: string[] = [];
    const close = () => {
      if (run.length >= form.hang) out.push(run);
      else out.push(...run.map((one) => [one]));
      run = [];
    };
    for (const c of reports(id)) {
      if (reports(c).length) {
        close();
        out.push([c]);
      } else run.push(c);
    }
    close();
    return out;
  };

  /** The top of each level of rows: under the tallest card of the one above. */
  const tops: number[] = [0];
  const tallest: number[] = [];
  const measure = (id: string, level: number) => {
    tallest[level] = Math.max(tallest[level] ?? 0, size(id).h);
    if (level >= form.lists) return;
    for (const team of teamsOf(id)) if (team.length === 1) measure(team[0]!, level + 1);
  };
  measure(tree.root, 0);
  for (let i = 1; i <= tallest.length; i += 1) tops[i] = tops[i - 1]! + tallest[i - 1]! + LEVEL;

  const paired = (id: string) => !!form.pairs && reports(id).length >= PAIRS_FROM && reports(id).every((c) => !reports(c).length);
  /** Everybody under somebody as a list, each a step in from who they report to. `x`, `y` are the corner of that card. */
  const list = (id: string, x: number, y: number, out: Unit): number => {
    const own = reports(id);
    let next = y + size(id).h + STACK;
    if (paired(id)) {
      // Down the left of the rail, then down the right of it.
      const rail = x + size(id).w / 2;
      const each = Math.ceil(own.length / 2);
      let foot = next;
      [own.slice(0, each), own.slice(each)].forEach((column, right) => {
        let at = next;
        for (const c of column) {
          const { w, h } = size(c);
          const spot = { x: right ? rail + HANG : rail - HANG - w, y: at };
          out.spots.set(c, spot);
          out.taken.push({ ...spot, w, h });
          out.lines.set(c, { start: "bottom", end: right ? "left" : "right", points: [[rail, at + h / 2]] });
          at += h + STACK;
        }
        foot = Math.max(foot, at);
      });
      return foot;
    }
    // Room on the left for a team's own left column; everybody in one list starts at one place.
    const step = RAIL + HANG + Math.max(0, ...own.filter(paired).map((c) => size(c).w / 2 + HANG));
    for (const c of own) {
      const { w, h } = size(c);
      const spot = { x: x + step, y: next };
      out.spots.set(c, spot);
      out.taken.push({ ...spot, w, h });
      out.lines.set(c, { start: "bottom", from: RAIL / size(id).w, end: "left", points: [[x + RAIL, next + h / 2]] });
      next = list(c, spot.x, next, out);
    }
    return next;
  };

  const lay = (id: string, level: number): Unit => {
    const own = size(id);
    const top = tops[level]!;
    const card = { x: -own.w / 2, y: top };
    const unit: Unit = { spots: new Map([[id, card]]), lines: new Map(), taken: [{ ...card, w: own.w, h: own.h }] };
    if (level >= form.lists) {
      list(id, card.x, top, unit);
      return unit;
    }
    const teams = teamsOf(id);
    if (!teams.length) return unit;
    const under = tops[level + 1]!;
    const bus = under - LEVEL / 2;
    const alone = teams.length === 1;

    /** Several who hang: their cards, and the rail each is on, from the middle of the first and the last rail. */
    const hung = (team: readonly string[]): { unit: Unit; rails: number[] } => {
      const out: Unit = { spots: new Map(), lines: new Map(), taken: [] };
      const w = Math.max(...team.map((c) => size(c).w));
      const columns = team.length <= COLUMN_MOST ? 1 : 2 * Math.ceil(team.length / (2 * COLUMN_MOST));
      const each = Math.ceil(team.length / columns);
      const pairs = Math.ceil(columns / 2);
      const step = 2 * (w + HANG) + BESIDE;
      const rails = Array.from({ length: pairs }, (_, i) => (i - (pairs - 1) / 2) * step);
      for (let col = 0; col < columns; col += 1) {
        const rail = rails[Math.floor(col / 2)]!;
        const left = columns > 1 && col % 2 === 0;
        let y = under;
        for (const c of team.slice(col * each, (col + 1) * each)) {
          const { w: cw, h } = size(c);
          const spot = { x: left ? rail - HANG - cw : rail + HANG, y };
          out.spots.set(c, spot);
          out.taken.push({ ...spot, w: cw, h });
          out.lines.set(c, { start: "bottom", end: left ? "right" : "left", points: [[rail, y + h / 2]] });
          y += h + STACK;
        }
        out.taken.push({ x: rail, y: bus, w: 0, h: y - bus });
      }
      return { unit: out, rails };
    };

    // One team that hangs in one column stands under its manager, on a rail from the left of the card.
    if (alone && teams[0]!.length > 1 && teams[0]!.length <= COLUMN_MOST) {
      const { unit: team } = hung(teams[0]!);
      const moved = shifted(team, card.x + RAIL);
      for (const [c, spot] of moved.spots) unit.spots.set(c, spot);
      for (const [c, line] of moved.lines) unit.lines.set(c, { ...line, from: RAIL / own.w });
      unit.taken.push(...moved.taken);
      return unit;
    }

    // Each team as near the last as it goes, in every row they both take.
    const placed: Array<{ unit: Unit; rails: number[] }> = [];
    for (const team of teams) {
      const next = team.length === 1 ? { unit: lay(team[0]!, level + 1), rails: [0] } : hung(team);
      const before = placed.flatMap((p) => p.unit.taken);
      let dx = 0;
      if (placed.length) {
        const single = team.length === 1 && !reports(team[0]!).length;
        const last = placed[placed.length - 1]!;
        const gap = single && last.unit.spots.size === 1 ? BESIDE : TEAMS;
        dx = Math.max(...last.rails.map((x) => x + 1 - next.rails[0]!));
        // Card by card: with a thousand people there are too many pairs to hand to `Math.max`.
        for (const a of before) for (const b of next.unit.taken) if (a.y < b.y + b.h + STACK && b.y < a.y + a.h + STACK) dx = Math.max(dx, a.x + a.w + gap - b.x);
      }
      placed.push({ unit: shifted(next.unit, dx), rails: next.rails.map((x) => x + dx) });
    }
    const [first, last] = [placed[0]!.rails[0]!, placed[placed.length - 1]!.rails.at(-1)!];
    const middle = (first + last) / 2;
    placed.forEach(({ unit: team, rails }, i) => {
      const { spots, lines, taken } = shifted(team, -middle);
      for (const [c, spot] of spots) unit.spots.set(c, spot);
      for (const [c, line] of lines) unit.lines.set(c, line);
      unit.taken.push(...taken);
      for (const c of teams[i]!) {
        // From the manager down to the bus, along it, and down to the card, or down the rail the card is on.
        const hangs = lines.get(c);
        const x = hangs ? hangs.points![0]![0] : rails[0]! - middle;
        const down: Array<[number, number]> = Math.abs(x) < 0.5 ? [] : [[0, bus], [x, bus]];
        unit.lines.set(c, hangs ? { ...hangs, points: [...down, hangs.points![0]!] } : { start: "bottom", end: "top", ...(down.length ? { points: down } : {}) });
      }
    });
    if (last > first) unit.taken.push({ x: first - middle, y: bus, w: last - first, h: 0 });
    return unit;
  };
  return lay(tree.root, 0);
}

const extent = (unit: Unit): Size => {
  let [left, top, right, foot] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of unit.taken) [left, top, right, foot] = [Math.min(left, r.x), Math.min(top, r.y), Math.max(right, r.x + r.w), Math.max(foot, r.y + r.h)];
  return { w: right - left, h: foot - top };
};

/** The most levels tried for where the lists begin: a chart has no more, unless it is a chain. */
const LEVELS_TRIED = 12;
/** The levels lists may begin at, from the lowest up: some of them, evenly, where there are very many. */
function listsFrom(deep: number): number[] {
  const all = Array.from({ length: Math.max(0, deep - 2) }, (_, i) => deep - 2 - i);
  return all.length <= LEVELS_TRIED ? all : Array.from({ length: LEVELS_TRIED }, (_, i) => all[Math.round((i * (all.length - 1)) / (LEVELS_TRIED - 1))]!);
}

export function layOrg(tree: Tree, root: Spot & Size, size: (id: string) => Size, shut: (id: string) => boolean): Laid {
  let deep = 0;
  const walk = (id: string, level: number) => {
    deep = Math.max(deep, level);
    if (!shut(id)) tree.children.get(id)?.forEach((c) => walk(c, level + 1));
  };
  walk(tree.root, 0);
  // The plainest first: small teams in rows, no team in a row, then lists from lower levels up.
  const forms: Form[] = [{ hang: 4, lists: Infinity }, { hang: 2, lists: Infinity }, ...listsFrom(deep).flatMap((lists) => [{ hang: 2, lists, pairs: true }, { hang: 2, lists }])];
  let best: { unit: Unit; shows: number } | undefined;
  for (const form of forms) {
    const unit = drawn(tree, size, shut, form);
    const { w, h } = extent(unit);
    const shows = Math.min(1, SCREEN.w / w, SCREEN.h / h);
    if (!best || shows > best.shows * 1.02) best = { unit, shows };
    if (shows >= NEARLY) break;
  }
  const { unit } = best!;
  const [dx, dy] = [root.x + root.w / 2, root.y];
  const places = new Map([...unit.spots].map(([id, p]) => [id, { x: Math.round(p.x + dx), y: Math.round(p.y + dy) }]));
  places.set(tree.root, { x: root.x, y: root.y });
  // What is folded away is under who it is folded into, for the day it is shown.
  const stow = (id: string) => {
    for (const c of tree.children.get(id) ?? []) {
      if (!places.has(c)) places.set(c, { x: places.get(id)!.x, y: places.get(id)!.y + size(id).h + LEVEL });
      stow(c);
    }
  };
  stow(tree.root);
  const lines: Laid["lines"] = new Map([...unit.lines].map(([id, l]) => [id, l.points ? { ...l, points: l.points.map(([x, y]): [number, number] => [Math.round(x + dx), Math.round(y + dy)]) } : l]));
  for (const id of tree.parent.keys()) if (!lines.has(id)) lines.set(id, { start: "bottom", end: "top" });
  return { places, lines };
}
