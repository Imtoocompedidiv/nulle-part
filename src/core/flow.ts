/**
 * Drainage. Priority-flood (Barnes, Lehman and Mulla, 2014) visits cells from
 * the outlets upwards, which gives three things at once: the level at which
 * each hollow would spill, a receiver for every cell, and an order in which
 * every receiver precedes its donors.
 */
export const DX = new Int8Array([1, 1, 0, -1, -1, -1, 0, 1]);
export const DY = new Int8Array([0, 1, 1, 1, 0, -1, -1, -1]);
export const SQRT2 = 1.4142135623730951;

export class Drainage {
  readonly nx: number;
  readonly ny: number;
  readonly dx: number;
  /** Water surface: terrain with every hollow filled up to its spill point. */
  readonly level: Float64Array;
  readonly receiver: Int32Array;
  readonly order: Int32Array;
  /** Drained area in square metres, including the cell itself. */
  readonly area: Float64Array;
  private rank: Int32Array;
  private next: Int32Array;

  constructor(nx: number, ny: number, dx: number) {
    const n = nx * ny;
    this.nx = nx; this.ny = ny; this.dx = dx;
    this.level = new Float64Array(n);
    this.receiver = new Int32Array(n);
    this.order = new Int32Array(n);
    this.area = new Float64Array(n);
    this.rank = new Int32Array(n);
    this.next = new Int32Array(n);
  }

  /**
   * @param wander one uniform number per cell. It serves the rho-8 rule of
   * Fairfield and Leymarie (1991), which keeps streams from locking onto the
   * eight directions of the grid, and gives flats a slightly uneven slope.
   *
   * The queue is a row of buckets ten centimetres of elevation apart, first in
   * first out within a bucket. Keys never decrease, so each operation is
   * constant time where a heap would need a logarithm.
   */
  route(h: Float64Array, outlets: Int32Array, wander: Float32Array): void {
    const { nx, ny, dx, level, receiver, order, rank, next } = this;
    const n = nx * ny;
    rank.fill(-1);
    receiver.fill(-1);
    let low = Infinity, high = -Infinity;
    for (let c = 0; c < n; c++) { if (h[c]! < low) low = h[c]!; if (h[c]! > high) high = h[c]!; }
    const buckets = Math.ceil((high - low) * 10) + 400;
    const head = new Int32Array(buckets).fill(-1), tail = new Int32Array(buckets);
    let size = 0, current = 0;
    const push = (cell: number, key: number): void => {
      let b = Math.floor((key - low) * 10);
      if (b < current) b = current; else if (b >= buckets) b = buckets - 1;
      next[cell] = -1;
      if (head[b] === -1) head[b] = cell; else next[tail[b]!] = cell;
      tail[b] = cell;
      size++;
    };

    const queued = -2;
    for (let k = 0; k < outlets.length; k++) {
      const c = outlets[k]!;
      if (rank[c] === queued) continue;
      rank[c] = queued;
      level[c] = h[c]!;
      push(c, h[c]!);
    }

    let count = 0;
    while (size > 0) {
      while (head[current] === -1) current++;
      const c = head[current]!;
      head[current] = next[c]!;
      size--;
      const x = c % nx, y = (c - x) / nx;
      const here = level[c]!;
      // Steepest descent among neighbours already visited.
      if (receiver[c] !== -1) {
        const diagonal = 1 / (2 - wander[c]!);
        let best = 0;
        for (let k = 0; k < 8; k++) {
          const u = x + DX[k]!, v = y + DY[k]!;
          if (u < 0 || v < 0 || u >= nx || v >= ny) continue;
          const j = v * nx + u;
          if (rank[j]! < 0) continue;
          const s = (here - level[j]!) * (k & 1 ? diagonal : 1);
          if (s > best) { best = s; receiver[c] = j; }
        }
      }
      rank[c] = count;
      order[count++] = c;
      const spill = here + dx * (0.0006 + 0.0022 * wander[c]!);
      for (let k = 0; k < 8; k++) {
        const u = x + DX[k]!, v = y + DY[k]!;
        if (u < 0 || v < 0 || u >= nx || v >= ny) continue;
        const j = v * nx + u;
        if (rank[j] !== -1) continue;
        rank[j] = queued;
        receiver[j] = c;
        level[j] = h[j]! > spill ? h[j]! : spill;
        push(j, level[j]!);
      }
    }
    if (count !== n) throw new Error(`drainage left ${n - count} cells unvisited`);
  }

  accumulate(): void {
    const { area, order, receiver, dx } = this;
    area.fill(dx * dx);
    for (let k = order.length - 1; k >= 0; k--) {
      const c = order[k]!, r = receiver[c]!;
      if (r >= 0) area[r]! += area[c]!;
    }
  }

  /** Distance from a cell to its receiver, in metres. */
  span(c: number, r: number): number {
    const d = c - r;
    return d === 1 || d === -1 || d === this.nx || d === -this.nx ? this.dx : this.dx * SQRT2;
  }
}
