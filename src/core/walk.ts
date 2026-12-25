/**
 * Walking times as printed on Swiss signposts. The polynomial and its linear
 * continuation beyond 40 percent are those of swisstopo's own map viewer
 * (geoadmin/web-mapviewer, geoadmin-elevation-profile, src/utils.ts).
 */
import { easeWay } from "./paths.ts";
import { MARGIN } from "./relief.ts";
import type { World } from "./world.ts";

const C = [14.271, 3.6991, 2.5922, -1.4384, 0.32105, 0.81542, -0.090261, -0.20757, 0.010192, 0.028588, -0.00057466, -0.0021842, 1.5176e-5, 8.6894e-5, -1.3584e-7, -1.4026e-6];

/** Minutes needed to walk `distance` metres on the flat while gaining `climb` metres. */
export function walkingMinutes(distance: number, climb: number): number {
  if (distance <= 0) return 0;
  const s = (climb * 10) / distance;
  let perKm = 0;
  if (s > -4 && s < 4) for (let i = C.length - 1; i >= 0; i--) perKm = perKm * s + C[i]!;
  else perKm = s > 0 ? 17 * s : -9 * s;
  return (distance * perKm) / 1000;
}

export interface Arm {
  place: number;
  minutes: number;
  /** Bearing of the first steps, radians clockwise from east. */
  bearing: number;
  mountain: boolean;
  route: Float32Array;
  /** Distance and height pairs along the route. */
  profile: Float32Array;
  climb: number;
  descent: number;
}
export interface Signpost { x: number; y: number; z: number; name: string; arms: Arm[] }

interface Node { x: number; y: number; z: number; next: { to: number; length: number; path: boolean }[] }

export class Walker {
  private nodes: Node[] = [];
  private world: World;
  private near = new Map<number, number[]>();

  constructor(world: World) {
    this.world = world;
    const key = new Map<number, number>();
    const cell = (x: number, y: number): number => Math.floor((x + MARGIN) / world.grid.dx) * 10000 + Math.floor((y + MARGIN) / world.grid.dx);
    const knots = new Set<number>();
    for (const { knots: p } of world.ways) for (let i = 0; i < p.length; i += 2) knots.add(cell(p[i]!, p[i + 1]!));
    const node = (x: number, y: number): number => {
      const k = cell(x, y);
      let id = key.get(k);
      if (id === undefined) {
        id = this.nodes.length;
        key.set(k, id);
        this.nodes.push({ x, y, z: this.height(x, y), next: [] });
        const b = this.bucket(x, y);
        const list = this.near.get(b);
        if (list) list.push(id); else this.near.set(b, [id]);
      }
      return id;
    };
    for (const way of world.ways) {
      const p = way.knots;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const x0 = p[i]!, y0 = p[i + 1]!, u = p[i + 2]! - x0, v = p[i + 3]! - y0, { dx } = world.grid;
        const steps = Math.round(Math.max(Math.abs(u), Math.abs(v)) / dx), path = way.kind === "path";
        // A way may meet this one between two knots: such a cell becomes a junction.
        let a = node(x0, y0), last = 0;
        for (let k = 1; k <= steps; k++) {
          const x = k === steps ? x0 + u : x0 + Math.round((u * k) / steps / dx) * dx, y = k === steps ? y0 + v : y0 + Math.round((v * k) / steps / dx) * dx;
          if (k < steps && !knots.has(cell(x, y))) continue;
          const b = node(x, y), length = (Math.hypot(u, v) * (k - last)) / steps;
          if (a !== b) { this.nodes[a]!.next.push({ to: b, length, path }); this.nodes[b]!.next.push({ to: a, length, path }); }
          a = b; last = k;
        }
      }
    }
  }

  private bucket(x: number, y: number): number { return Math.floor((x + MARGIN) / 250) * 1000 + Math.floor((y + MARGIN) / 250); }

  height(x: number, y: number): number {
    const { nx, ny, dx, h } = this.world.grid;
    const gx = Math.min(nx - 1.001, Math.max(0, (x + MARGIN) / dx - 0.5)), gy = Math.min(ny - 1.001, Math.max(0, (y + MARGIN) / dx - 0.5));
    const i = Math.floor(gx), j = Math.floor(gy), u = gx - i, v = gy - j, c = j * nx + i;
    return (h[c]! * (1 - u) + h[c + 1]! * u) * (1 - v) + (h[c + nx]! * (1 - u) + h[c + nx + 1]! * u) * v;
  }

  private closest(x: number, y: number, reach: number): number {
    let best = -1, bd = reach;
    const r = Math.ceil(reach / 250);
    const bx = Math.floor((x + MARGIN) / 250), by = Math.floor((y + MARGIN) / 250);
    for (let i = bx - r; i <= bx + r; i++) for (let j = by - r; j <= by + r; j++) for (const id of this.near.get(i * 1000 + j) ?? []) {
      const d = Math.hypot(this.nodes[id]!.x - x, this.nodes[id]!.y - y);
      if (d < bd) { bd = d; best = id; }
    }
    return best;
  }

  /** The signpost one would find on the nearest way, or null when nothing passes within a kilometre. */
  signpost(x: number, y: number): Signpost | null {
    const start = this.closest(x, y, 1000);
    if (start < 0) return null;
    const n = this.nodes.length, time = new Float64Array(n).fill(Infinity), from = new Int32Array(n).fill(-1), done = new Uint8Array(n);
    const rough = new Uint8Array(n);
    time[start] = 0;
    const heap: [number, number][] = [[0, start]];
    while (heap.length) {
      const [t, c] = popMin(heap);
      if (done[c]) continue;
      done[c] = 1;
      if (t > 600) break;
      const a = this.nodes[c]!;
      for (const e of a.next) {
        const b = this.nodes[e.to]!, u = t + walkingMinutes(e.length, b.z - a.z);
        if (u < time[e.to]!) { time[e.to] = u; from[e.to] = c; rough[e.to] = rough[c]! | (e.path ? 1 : 0); pushMin(heap, [u, e.to]); }
      }
    }
    const here = this.nodes[start]!;
    const options: { arm: Arm; worth: number }[] = [];
    let name = "", nd = 420;
    for (const p of this.world.places) {
      if (!["town", "village", "hamlet", "hut", "pass", "peak"].includes(p.kind) || p.rank < 0) continue;
      const away = Math.hypot(p.x - here.x, p.y - here.y);
      if (away < nd) { nd = away; name = p.name; }
      const goal = this.closest(p.x, p.y, 45);
      if (goal < 0 || goal === start || !Number.isFinite(time[goal]!) || time[goal]! < 9) continue;
      const cells: number[] = [];
      for (let c = goal; c >= 0; c = from[c]!) cells.push(c);
      cells.reverse();
      const route = new Float32Array(cells.length * 2), profile = new Float32Array(cells.length * 2);
      let d = 0, climb = 0, descent = 0;
      cells.forEach((c, i) => {
        const q = this.nodes[c]!;
        if (i) { const o = this.nodes[cells[i - 1]!]!; d += Math.hypot(q.x - o.x, q.y - o.y); const up = q.z - o.z; if (up > 0) climb += up; else descent -= up; }
        route[2 * i] = q.x; route[2 * i + 1] = q.y; profile[2 * i] = d; profile[2 * i + 1] = q.z;
      });
      const ahead = this.nodes[cells[Math.min(cells.length - 1, 5)]!]!;
      const weight = { town: 2.4, village: 1.7, hut: 1.6, pass: 1.2, peak: 1, hamlet: 0.8 }[p.kind as "town"] ?? 1;
      options.push({
        arm: { place: p.id, minutes: time[goal]!, bearing: Math.atan2(ahead.y - here.y, ahead.x - here.x), mountain: rough[goal] === 1, route: easeWay(route), profile, climb, descent },
        worth: weight / (1 + time[goal]! / 95),
      });
    }
    options.sort((a, b) => b.worth - a.worth);
    // Prefer destinations that lie on different sides; where the way only goes one way, name more of them.
    const arms: Arm[] = [];
    for (const { arm } of options) {
      const same = arms.filter((o) => Math.cos(o.bearing - arm.bearing) > 0.8).length;
      if (same < 2) arms.push(arm);
      if (arms.length === 5) break;
    }
    for (const { arm } of options) if (arms.length < 3 && !arms.includes(arm)) arms.push(arm);
    arms.sort((a, b) => a.minutes - b.minutes);
    return { x: here.x, y: here.y, z: here.z, name, arms };
  }
}

function pushMin(h: [number, number][], v: [number, number]): void {
  let i = h.length;
  h.push(v);
  while (i > 0) { const p = (i - 1) >> 1; if (h[p]![0] <= v[0]) break; h[i] = h[p]!; i = p; }
  h[i] = v;
}
function popMin(h: [number, number][]): [number, number] {
  const top = h[0]!, v = h.pop()!, n = h.length;
  if (n) {
    let i = 0;
    for (let c = 1; c < n; c = 2 * i + 1) { if (c + 1 < n && h[c + 1]![0] < h[c]![0]) c++; if (h[c]![0] >= v[0]) break; h[i] = h[c]!; i = c; }
    h[i] = v;
  }
  return top;
}
