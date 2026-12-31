/**
 * Least-squares fit of `desired` under "each value at least the one before":
 * pool-adjacent-violators, weighted. This is what lets a column of boxes slide
 * toward the boxes they connect to without any two of them overlapping —
 * the order the crossing pass chose is a hard constraint, the wish to sit
 * level with a neighbour is a soft one.
 */
export function isotonic(desired: readonly number[], weights: readonly number[]): number[] {
  const blocks: Array<{ sum: number; weight: number; count: number }> = [];
  for (let i = 0; i < desired.length; i += 1) {
    blocks.push({ sum: desired[i]! * weights[i]!, weight: weights[i]!, count: 1 });
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1]!;
      const prev = blocks[blocks.length - 2]!;
      if (prev.sum / prev.weight <= last.sum / last.weight) break;
      blocks.pop();
      blocks.pop();
      blocks.push({
        sum: prev.sum + last.sum,
        weight: prev.weight + last.weight,
        count: prev.count + last.count,
      });
    }
  }
  const out: number[] = [];
  for (const block of blocks) {
    const value = block.sum / block.weight;
    for (let i = 0; i < block.count; i += 1) out.push(value);
  }
  return out;
}
