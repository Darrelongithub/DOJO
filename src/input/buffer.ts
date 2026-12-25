/** Remembers recent inputs so an action pressed slightly early still counts. Gameplay consumes from it. */
export class InputBuffer<T extends { t: number }> {
  private items: T[] = [];
  constructor(private readonly windowMs = 150) {}

  push(item: T): void { this.items.push(item); }
  clear(): void { this.items = []; }

  /** Takes the oldest still-fresh match, or null. */
  consume(now: number, match: (item: T) => boolean): T | null {
    this.items = this.items.filter((i) => now - i.t <= this.windowMs);
    const i = this.items.findIndex(match);
    return i < 0 ? null : (this.items.splice(i, 1)[0] ?? null);
  }
}
