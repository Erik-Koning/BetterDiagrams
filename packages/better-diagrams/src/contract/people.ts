/**
 * people.ts — how somebody in an organisation chart is written on one line:
 * "Ana Ruiz, Head of Operations", "Ana Ruiz (Head of Operations)", or
 * "Vacant, Line cook" for a post nobody is in yet. Lists, pasted text and a
 * name typed on the canvas are all read by this, and a copied list written.
 */

/** What stands where a name would, for a post nobody is in. */
const NOBODY = /^(?:vacan(?:t|cy)|open(?: (?:role|post|position|seat))?|to (?:be )?(?:hired?|recruit(?:ed)?|appointed?)|tb[hacd]|new hire|hiring|unfilled|empty)$/i;
/** What follows a comma in a name and is part of it. */
const OF_NAME = /^(?:jr|sr|junior|senior|i{2,3}|iv|v|ph\.? ?d|m\.? ?d|esq|mba|cpa|cfa|dds|rn|p\.? ?eng|obe|mbe|cbe)\.?$/i;

export interface PersonWords {
  label: string;
  /** Their job. */
  description?: string;
  /** Set for a post nobody is in. */
  status?: "planned";
}

/** Whether a name is of a post nobody is in: "Vacant", "TBH". */
export const vacant = (name: string) => NOBODY.test(name.trim());

/**
 * A name as it is said: "Ruiz, Ana" is "Ana Ruiz", and "King, Jr., Martin" is
 * "Martin King, Jr.". What comes after a name for good stays after it, so
 * "Sam Lee, PhD" is what it was.
 */
export function spokenName(name: string): string {
  const [first = "", ...rest] = name.replace(/\s+/g, " ").split(",").map((part) => part.trim()).filter(Boolean);
  const own = rest.filter((part) => !OF_NAME.test(part));
  if (own.length > 1) return name.trim();
  return [own.length ? `${own[0]} ${first}` : first, ...rest.filter((part) => OF_NAME.test(part))].join(", ");
}

/** A name, a job, or both from one line. A line with nothing between the two is a name. */
export function readPerson(line: string): PersonWords {
  const text = line.replace(/\s+/g, " ").trim();
  const made = (name: string, job: string): PersonWords => {
    // "Line cook (vacant)": the post is named first.
    if (vacant(job) && !vacant(name)) return { label: "Vacant", description: name, status: "planned" };
    return { label: vacant(name) ? "Vacant" : name, ...(job ? { description: job } : {}), ...(vacant(name) ? { status: "planned" as const } : {}) };
  };
  const bracket = /^(.+?)\s*[([]([^()[\]]+)[)\]]$/.exec(text);
  if (bracket) return made(bracket[1]!.replace(/[,:–—-]\s*$/, "").trim(), bracket[2]!.trim());
  for (const mark of [/\s+[–—|]\s+/g, /\s+-\s+/g, /:\s+/g, /,\s*/g]) {
    for (const found of text.matchAll(mark)) {
      const [name, job] = [text.slice(0, found.index).trim(), text.slice(found.index + found[0].length).trim()];
      if (!name || !job) continue;
      // "Sam Hale, Jr., Host": the first comma is the name's own.
      if (OF_NAME.test(job.split(/[,\s]/)[0]!) && (/^[^,]*$/.test(job) ? OF_NAME.test(job) : true)) continue;
      return made(name, job);
    }
  }
  return made(text, "");
}

/** The same line, written. */
export function writePerson(person: { label: string; description?: string }): string {
  const flat = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
  const [name, job] = [flat(person.label), flat(person.description)];
  if (!job) return name;
  const line = `${name}, ${job}`;
  const back = readPerson(line);
  return back.label === name && back.description === job ? line : `${name} (${job.replace(/[()[\]]/g, "")})`;
}
