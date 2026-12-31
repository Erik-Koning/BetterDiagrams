/**
 * lookup.ts — what a table has for a word that came out of somebody's file.
 *
 * Only its own entries: written as `TABLE[word]`, a file that says
 * "constructor" or "toString" would get what every object has by that name.
 */
export const lookup = <T>(table: Readonly<Record<string, T>>, word: string | undefined): T | undefined => (word !== undefined && Object.hasOwn(table, word) ? table[word] : undefined);
