/** cheapest.ts — the queue a search for the cheapest way takes its next step from. */

/** A queue that gives back the cheapest entry first. */
export class Cheapest {
  private readonly keys: number[] = [];
  private readonly costs: number[] = [];
  get size(): number {
    return this.keys.length;
  }
  push(key: number, cost: number): void {
    let i = this.keys.length;
    this.keys.push(key);
    this.costs.push(cost);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (this.costs[up]! <= cost) break;
      this.swap(i, up);
      i = up;
    }
  }
  pop(): { key: number; cost: number } {
    const key = this.keys[0]!;
    const cost = this.costs[0]!;
    const lastKey = this.keys.pop()!;
    const lastCost = this.costs.pop()!;
    if (this.keys.length) {
      this.keys[0] = lastKey;
      this.costs[0] = lastCost;
      for (let i = 0; ; ) {
        const left = 2 * i + 1;
        const right = left + 1;
        let least = i;
        if (left < this.keys.length && this.costs[left]! < this.costs[least]!) least = left;
        if (right < this.keys.length && this.costs[right]! < this.costs[least]!) least = right;
        if (least === i) break;
        this.swap(i, least);
        i = least;
      }
    }
    return { key, cost };
  }
  private swap(i: number, j: number): void {
    [this.keys[i], this.keys[j]] = [this.keys[j]!, this.keys[i]!];
    [this.costs[i], this.costs[j]] = [this.costs[j]!, this.costs[i]!];
  }
}
