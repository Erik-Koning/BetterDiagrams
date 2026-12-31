/**
 * operations.ts — a class's rows: what it has, and what it does.
 *
 * Both are `fields`, as UML lists both in one box. An operation is told by the
 * brackets in its name, so a file needs nothing more to say which is which.
 */
import type { NodeField } from "./schema";

/**
 * Whether a row is something a class does rather than something it has:
 * "+ total()", "renew(until: Date)". A bracket after a space is part of a
 * name ("price (USD)"), as a column may have one.
 */
export const isOperation = (field: Pick<NodeField, "name">): boolean => /[^\s(]\(.*\)/.test(field.name);

/**
 * The first operation in a list that has its attributes first and its
 * operations after them, where a thin rule parts the two as UML has it. Null
 * for a list of one or the other, and for one where they are mixed: the rows
 * are the author's to order.
 */
export function operationsFrom(fields: ReadonlyArray<Pick<NodeField, "name">> | undefined): number | null {
  const first = fields?.findIndex(isOperation) ?? -1;
  return first > 0 && fields!.slice(first).every(isOperation) ? first : null;
}
