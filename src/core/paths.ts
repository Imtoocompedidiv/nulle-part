/**
 * Roads and footpaths as least-cost paths. A road may not climb faster than
 * its gradient allows, so on a steep slope the cheapest way up is a hairpin.
 * Existing ways are cheaper to follow than new ones are to build, which makes
 * routes merge the way real networks do.
 */
import { MARGIN, SHEET_H, SHEET_W, type Ground } from "./relief.ts";
import type { Surface } from "./surface.ts";

export interface Way {
  kind: "road" | "lane" | "path";
  /** Metres from the north-west corner of the sheet. */
  points: Float32Array;
  cells: Int32Array;
}

interface Rules {
  grade: number;
  /** Weight of climbing beyond the grade. */
  steepness: number;
  reuse: number;
  bridge: number;
  rock: number;
  ice: number;
  /** Cost of a hairpin, in metres of flat way. */
  hairpin: number;
  /** How many of the 32 directions are tried. */
  fan: number;
}

export const ROAD: Rules = { grade: 0.085, steepness: 60, reuse: 0.12, bridge: 260, rock: 14, ice: 1e4, hairpin: 900, fan: 32 };
export const LANE: Rules = { grade: 0.12, steepness: 30, reuse: 0.15, bridge: 160, rock: 12, ice: 1e4, hairpin: 260, fan: 32 };
export const PATH: Rules = { grade: 0.3, steepness: 7, reuse: 0.35, bridge: 60, rock: 3.2, ice: 8, hairpin: 25, fan: 16 };

/** Steps to every coprime offset within three cells, 32 directions in all. */
const STEPS: { u: number; v: number; length: number; via: [number, number][] }[] = [];
for (let v = -3; v <= 3; v++) {
  for (let u = -3; u <= 3; u++) {
    const a = Math.abs(u), b = Math.abs(v), m = Math.max(a, b);
    if (m === 0 || (a !== 0 && b !== 0 && a % b === 0 && b > 1) || (a !== 0 && b !== 0 && b % a === 0 && a > 1)) continue;
    if ((a === 0 || b === 0) && m > 1) continue;
    const via: [number, number][] = [];
    for (let k = 1; k <= m; k++) via.push([Math.round((u * k) / m), Math.round((v * k) / m)]);
    STEPS.push({ u, v, length: Math.sqrt(a * a + b * b), via });
  }
}

STEPS.sort((a, b) => a.length - b.length);

/** What crossing each cell adds, worked out once per set of rules. */
interface Tolls { factor: Float32Array; bridge: Float32Array; side: Float32Array; steps: { u: number; v: number; length: number; jump: number; via: Int32Array }[] }

export class Network {
  /** 0 none, 1 path, 2 lane, 3 road. */
  readonly grade: Uint8Array;
  readonly ways: Way[] = [];
  private g: Ground;
  private s: Surface;
  private cost: Float32Array;
  private from: Int32Array;
  private stamp: Int32Array;
  private tolls = new Map<Rules, Tolls>();
  private run = 0;
  private heapKeys = new Float32Array(1 << 16);
  private heapItems = new Int32Array(1 << 16);
  private heapSize = 0;

  constructor(g: Ground, s: Surface) {
    const n = g.h.length;
    this.g = g; this.s = s;
    this.grade = new Uint8Array(n);
    this.cost = new Float32Array(n);
    this.from = new Int32Array(n);
    this.stamp = new Int32Array(n);
  }

  private push(cell: number, key: number): void {
    if (this.heapSize === this.heapKeys.length) {
      const keys = new Float32Array(2 * this.heapSize), items = new Int32Array(2 * this.heapSize);
      keys.set(this.heapKeys); items.set(this.heapItems);
      this.heapKeys = keys; this.heapItems = items;
    }
    const K = this.heapKeys, V = this.heapItems;
    let i = this.heapSize++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (K[p]! <= key) break;
      K[i] = K[p]!; V[i] = V[p]!;
      i = p;
    }
    K[i] = key; V[i] = cell;
  }

  private pop(): number {
    const K = this.heapKeys, V = this.heapItems, n = --this.heapSize;
    const top = V[0]!, key = K[n]!, cell = V[n]!;
    let i = 0;
    for (let c = 1; c < n; c = 2 * i + 1) {
      if (c + 1 < n && K[c + 1]! < K[c]!) c++;
      if (K[c]! >= key) break;
      K[i] = K[c]!; V[i] = V[c]!;
      i = c;
    }
    K[i] = key; V[i] = cell;
    return top;
  }

  private tollsOf(rules: Rules): Tolls {
    let t = this.tolls.get(rules);
    if (t) return t;
    const { g, s } = this, n = g.h.length, { nx } = g, area = g.drainage.area;
    const factor = new Float32Array(n), bridge = new Float32Array(n), side = new Float32Array(n);
    for (let c = 0; c < n; c++) {
      if (g.lakeOf[c]) { factor[c] = Infinity; continue; }
      factor[c] = (s.rock[c]! > 0.5 ? rules.rock : 0) + (s.iceField[c]! > 0.5 ? rules.ice : 0) + (area[c]! < 6e4 && rules !== PATH ? 0.04 : 0);
      bridge[c] = area[c]! > 1.5e6 ? rules.bridge * Math.min(3, Math.sqrt(area[c]! / 6e6)) : 0;
      side[c] = rules === PATH ? 0 : 0.5 * Math.max(0, s.slope[c]! - 0.25);
    }
    const steps = STEPS.slice(0, rules.fan).map((e) => ({ u: e.u, v: e.v, length: e.length, jump: e.v * nx + e.u, via: Int32Array.from(e.via, ([a, b]) => b * nx + a) }));
    t = { factor, bridge, side, steps };
    this.tolls.set(rules, t);
    return t;
  }

  /**
   * Cheapest way from `start` to `goal`, or to the first cell already served by
   * a way of at least `join` when no goal is given. Returns the cells or null.
   */
  find(start: number, goal: number, rules: Rules, join = 0, budget = Infinity): Int32Array | null {
    const { g, grade, cost, from, stamp } = this;
    const { nx, ny, dx, h } = g;
    const { factor: toll, bridge, side, steps } = this.tollsOf(rules), least = rules === PATH ? 1 : 2;
    const run = ++this.run;
    this.heapSize = 0;
    const gx = goal >= 0 ? goal % nx : 0, gy = goal >= 0 ? Math.floor(goal / nx) : 0;
    const guess = goal >= 0 ? rules.reuse * dx * 0.98 : 0;
    const done = -run;
    cost[start] = 0; from[start] = -1; stamp[start] = run;
    this.push(start, 0);
    let end = -1;
    while (this.heapSize > 0) {
      if (this.heapKeys[0]! > budget) break;
      const c = this.pop();
      if (stamp[c] === done) continue;
      stamp[c] = done;
      if (c === goal || (goal < 0 && c !== start && grade[c]! >= join)) { end = c; break; }
      const x = c % nx, y = (c - x) / nx, z = h[c]!, base = cost[c]!, prev = from[c]!;
      const ax = prev >= 0 ? x - (prev % nx) : 0, ay = prev >= 0 ? y - Math.floor(prev / nx) : 0;
      const al = Math.sqrt(ax * ax + ay * ay);
      const served = grade[c]! > 0;
      for (let k = 0; k < steps.length; k++) {
        const e = steps[k]!;
        const u = x + e.u, v = y + e.v;
        if (u < 2 || v < 2 || u >= nx - 2 || v >= ny - 2) continue;
        const j = c + e.jump;
        if (stamp[j] === done) continue;
        const length = e.length * dx, known = stamp[j] === run ? cost[j]! : Infinity;
        const climb = Math.abs(h[j]! - z) / length;
        const over = climb / rules.grade;
        let factor = 1 + 0.35 * over + (over > 1 ? rules.steepness * (over - 1) * (over - 1) : 0);
        // Most neighbours are already known by a cheaper way: do not look further.
        if (!served && base + factor * length >= known) continue;
        const via = e.via, m = via.length;
        let extra = 0, onWay = served;
        let tolls = 0;
        for (let i = 0; i < m; i++) {
          const q = c + via[i]!;
          tolls += toll[q]!; extra += bridge[q]!;
          if (grade[q]! < least) onWay = false;
        }
        if (tolls === Infinity) continue;
        if (onWay) { factor = Math.min(factor + tolls / m, rules.reuse * (1 + 0.35 * over)); extra = 0; }
        else { factor += tolls / m + side[j]!; extra /= m; }
        if (al > 0) {
          const turn = 1 - (ax * e.u + ay * e.v) / (al * e.length);
          // A carriageway cannot turn on the spot: a hairpin takes at least two bends, and room.
          if (rules !== PATH && turn > 1.45) continue;
          extra += rules === PATH ? turn * 7 + (turn > 1.25 ? rules.hairpin * (turn - 1.25) : 0) : turn * 26 + 0.5 * rules.hairpin * turn * turn;
        }
        const t = base + factor * length + extra;
        if (t >= known) continue;
        cost[j] = t; from[j] = c; stamp[j] = run;
        this.push(j, t + (goal >= 0 ? guess * Math.sqrt((u - gx) * (u - gx) + (v - gy) * (v - gy)) : 0));
      }
    }
    if (end < 0) return null;
    const cells: number[] = [];
    for (let c = end; c >= 0; c = from[c]!) cells.push(c);
    return Int32Array.from(cells.reverse());
  }

  /** Draws the parts of a route that are not already covered by an equal or better way. */
  lay(route: Int32Array, kind: Way["kind"]): void {
    const { nx, dx } = this.g;
    const rank = kind === "road" ? 3 : kind === "lane" ? 2 : 1;
    let part: number[] = [];
    const flush = (): void => {
      if (part.length > 1) {
        const points = new Float32Array(part.length * 2);
        part.forEach((c, i) => {
          points[2 * i] = ((c % nx) + 0.5) * dx - MARGIN;
          points[2 * i + 1] = (Math.floor(c / nx) + 0.5) * dx - MARGIN;
        });
        this.ways.push({ kind, points, cells: Int32Array.from(part) });
      }
      part = [];
    };
    for (let i = 0; i < route.length; i++) {
      const c = route[i]!;
      if (i > 0) {
        const p = route[i - 1]!;
        const covered = this.grade[p]! >= rank && this.grade[c]! >= rank && this.midway(p, c, rank);
        if (covered) flush();
        else { if (part.length === 0) part.push(p); part.push(c); }
      }
    }
    flush();
    for (let i = 0; i < route.length; i++) {
      const c = route[i]!;
      if (this.grade[c]! < rank) this.grade[c] = rank;
      if (i === 0) continue;
      const p = route[i - 1]!;
      const x = p % nx, y = Math.floor(p / nx), u = (c % nx) - x, v = Math.floor(c / nx) - y, m = Math.max(Math.abs(u), Math.abs(v));
      for (let k = 1; k < m; k++) {
        const j = (y + Math.round((v * k) / m)) * nx + x + Math.round((u * k) / m);
        if (this.grade[j]! < rank) this.grade[j] = rank;
      }
    }
  }

  private midway(p: number, c: number, rank: number): boolean {
    const { nx } = this.g;
    const x = p % nx, y = Math.floor(p / nx), u = (c % nx) - x, v = Math.floor(c / nx) - y, m = Math.max(Math.abs(u), Math.abs(v));
    for (let k = 1; k < m; k++) if (this.grade[(y + Math.round((v * k) / m)) * nx + x + Math.round((u * k) / m)]! < rank) return false;
    return true;
  }
}

/** Rounds the corners of a way. Hairpins keep their loop. */
export function easeWay(p: Float32Array): Float32Array {
  const n = p.length / 2;
  if (n < 3) return p;
  const out: number[] = [p[0]!, p[1]!];
  for (let i = 1; i < n - 1; i++) {
    const ax = p[2 * i - 2]!, ay = p[2 * i - 1]!, bx = p[2 * i]!, by = p[2 * i + 1]!, cx = p[2 * i + 2]!, cy = p[2 * i + 3]!;
    const x0 = (ax + bx) / 2, y0 = (ay + by) / 2, x1 = (bx + cx) / 2, y1 = (by + cy) / 2;
    for (const t of [0, 0.25, 0.5, 0.75]) {
      const s = 1 - t;
      out.push(s * s * x0 + 2 * s * t * bx + t * t * x1, s * s * y0 + 2 * s * t * by + t * t * y1);
    }
  }
  out.push((p[2 * n - 4]! + p[2 * n - 2]!) / 2, (p[2 * n - 3]! + p[2 * n - 1]!) / 2, p[2 * n - 2]!, p[2 * n - 1]!);
  return Float32Array.from(out);
}

export const inSheet = (x: number, y: number, pad = 0): boolean => x >= pad && y >= pad && x <= SHEET_W - pad && y <= SHEET_H - pad;
