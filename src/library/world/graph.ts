/** Shortest ways through a graph of map cells. */
export type Key = number | string;
export type Graph = Map<Key, Map<Key, number>>;

export interface Tree {
  readonly distances: Map<Key, number>;
  readonly previous: Map<Key, Key>;
}

/** Smallest first; equals leave in the order they came. */
class Queue {
  private readonly far: number[] = [];
  private readonly order: number[] = [];
  private readonly keys: Key[] = [];
  private count = 0;

  public get size(): number {
    return this.keys.length;
  }

  private before(a: number, b: number): boolean {
    return this.far[a] < this.far[b] || (this.far[a] === this.far[b] && this.order[a] < this.order[b]);
  }

  private swap(a: number, b: number): void {
    [this.far[a], this.far[b]] = [this.far[b], this.far[a]];
    [this.order[a], this.order[b]] = [this.order[b], this.order[a]];
    [this.keys[a], this.keys[b]] = [this.keys[b], this.keys[a]];
  }

  public push(distance: number, key: Key): void {
    let at = this.keys.length;
    this.far.push(distance);
    this.order.push(this.count);
    this.keys.push(key);
    this.count += 1;
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if (!this.before(at, parent)) break;
      this.swap(at, parent);
      at = parent;
    }
  }

  public pop(): [number, Key] {
    const last = this.keys.length - 1;
    this.swap(0, last);
    const top: [number, Key] = [this.far.pop() as number, this.keys.pop() as Key];
    this.order.pop();
    let at = 0;
    for (;;) {
      const left = at * 2 + 1;
      if (left >= last) break;
      const child = left + 1 < last && this.before(left + 1, left) ? left + 1 : left;
      if (!this.before(child, at)) break;
      this.swap(at, child);
      at = child;
    }
    return top;
  }
}

export function shortestTree(graph: Graph, start: Key): Tree {
  const distances = new Map<Key, number>([[start, 0]]);
  const previous = new Map<Key, Key>();
  const done = new Set<Key>();
  const queue = new Queue();
  queue.push(0, start);
  while (queue.size > 0) {
    const [far, key] = queue.pop();
    if (done.has(key)) continue;
    done.add(key);
    for (const [next, length] of graph.get(key) ?? []) {
      const candidate = far + length;
      if (candidate < (distances.get(next) ?? Infinity)) {
        distances.set(next, candidate);
        previous.set(next, key);
        queue.push(candidate, next);
      }
    }
  }
  return { distances, previous };
}

export function pathTo(previous: Map<Key, Key>, start: Key, end: Key): Key[] {
  const cells = [end];
  while (cells[cells.length - 1] !== start) cells.push(previous.get(cells[cells.length - 1]) as Key);
  return cells.reverse();
}
