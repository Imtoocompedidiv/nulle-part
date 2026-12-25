/** Streams as named stems, each running from its source to the river, lake or gap it empties into. */
import { hypot } from "./math.ts";
import { MARGIN, type Ground } from "./relief.ts";
import type { Surface } from "./surface.ts";

export interface River {
  id: number;
  /** x, y in metres from the north-west corner of the sheet, source first. */
  points: Float32Array;
  /** Drained area at each vertex, in km2. */
  drains: Float32Array;
  /** Grid cells followed, source first. */
  cells: Int32Array;
  /** Index of the river it joins, or -1. */
  into: number;
  name: string;
  /** Name of the valley it drains, for the larger rivers. */
  valley: string;
  length: number;
  /** 1 where the course runs under a lake and is not drawn. */
  under: Uint8Array;
}

export function traceRivers(g: Ground, s: Surface, least = 0.3): { rivers: River[]; riverOf: Int32Array } {
  const { nx, dx, drainage: d } = g, n = d.receiver.length;
  const wet = (c: number): boolean => d.area[c]! > least * 1e6 && s.iceField[c]! < 0.5;
  const main = new Int32Array(n).fill(-1);
  const px = new Float32Array(n), py = new Float32Array(n);
  const cells: number[] = [];
  for (let k = 0; k < n; k++) {
    const c = d.order[k]!;
    if (!wet(c)) continue;
    cells.push(c);
    px[c] = c % nx; py[c] = Math.floor(c / nx);
    const r = d.receiver[c]!;
    if (r >= 0 && (main[r] === -1 || d.area[main[r]!]! < d.area[c]!)) main[r] = c;
  }
  for (let pass = 0; pass < 5; pass++) {
    for (const c of cells) {
      const r = d.receiver[c]!, m = main[c]!;
      if (r < 0 || m < 0 || !wet(r)) continue;
      px[c] = 0.5 * px[c]! + 0.25 * (px[r]! + px[m]!);
      py[c] = 0.5 * py[c]! + 0.25 * (py[r]! + py[m]!);
    }
  }
  const riverOf = new Int32Array(n).fill(-1);
  const rivers: River[] = [];
  for (const mouth of cells) {
    const r = d.receiver[mouth]!;
    if (r >= 0 && main[r] === mouth && wet(r)) continue;
    const path: number[] = [];
    for (let c = mouth; c >= 0; c = main[c]!) path.push(c);
    path.reverse();
    if (path.length < 8) continue;
    const id = rivers.length;
    for (const c of path) riverOf[c] = id;
    const into = r >= 0 ? riverOf[r]! : -1;
    const joined = into >= 0 ? [...path, r] : path;
    const under = Uint8Array.from(joined, (c) => (g.lakeOf[c] ? 1 : 0));
    const points = new Float32Array(joined.length * 2), drains = new Float32Array(joined.length);
    let length = 0;
    joined.forEach((c, i) => {
      points[2 * i] = (px[c]! + 0.5) * dx - MARGIN;
      points[2 * i + 1] = (py[c]! + 0.5) * dx - MARGIN;
      drains[i] = d.area[Math.min(c, n - 1)]! / 1e6;
      if (i) length += hypot(points[2 * i]! - points[2 * i - 2]!, points[2 * i + 1]! - points[2 * i - 1]!);
    });
    drains[joined.length - 1] = drains[Math.max(0, path.length - 1)]!;
    rivers.push({ id, points, drains, cells: Int32Array.from(path), into, name: "", valley: "", length, under });
  }
  return { rivers, riverOf };
}
