/** Remembers recent inputs so an action pressed slightly early still counts. Items go stale `windowMs` after their `t`. */
export class InputBuffer<T extends { t: number }> {
  private items: T[] = [];

  push(item: T): void { this.items.push(item); }
  clear(): void { this.items = []; }
  find(match: (item: T) => boolean): T | undefined { return this.items.find(match); }
  remove(item: T): void { this.items = this.items.filter((i) => i !== item); }

  /** Takes the oldest still-fresh match, or null. */
  consume(now: number, windowMs: number, match: (item: T) => boolean): T | null {
    this.items = this.items.filter((i) => now - i.t <= windowMs);
    const hit = this.items.find(match);
    if (hit) this.remove(hit);
    return hit ?? null;
  }
}
