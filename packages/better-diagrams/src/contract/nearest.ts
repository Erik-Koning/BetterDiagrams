/**
 * nearest.ts — "did you mean": the known word closest to one that isn't.
 */

/** The edits between two words, up to 2; 3 means "more than that". */
export function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const next = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = prev[j]!;
      prev[j] = next;
    }
  }
  return prev[b.length]!;
}

/** The known word within two edits of `value`, or null. A short word has to be closer: "api" is not a misspelt "ai". */
export function nearestWord(value: string, known: Iterable<string>, within = value.length < 5 ? 1 : 2): string | null {
  let best: string | null = null;
  let bestDistance = within + 1;
  for (const candidate of known) {
    const distance = editDistance(value.toLowerCase(), candidate.toLowerCase());
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }
  return best;
}
