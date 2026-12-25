import { drawDetails, type Details } from "./details.ts";
import { isolines, regions, chaikin, simplify } from "./isolines.ts";
import { nameEverything, type Tongue } from "./names.ts";
import { clamp } from "./math.ts";
import { easeWay, type Way } from "./paths.ts";
import { settle, type Building, type Place } from "./places.ts";
import { makeGround, MARGIN, SHEET_H, SHEET_W, type Climate, type Lake, type Progress } from "./relief.ts";
import { shadeRelief } from "./shade.ts";
import { makeSurface } from "./surface.ts";
import { traceRivers, type River } from "./water.ts";

export type Cover = 0 | 1 | 2 | 3;
export interface Contour { z: number; index: boolean; /** 0 soil, 1 scree, 2 ice, 3 rock */ on: Cover; points: Float32Array }

/** Everything needed to draw and question a sheet. Plain data, so that it can cross from a worker. */
export interface World {
  seed: string;
  title: string;
  sheet: number;
  climate: Climate;
  interval: number;
  grid: { nx: number; ny: number; dx: number; h: Float32Array; slope: Float32Array; rock: Float32Array; scree: Float32Array; ice: Float32Array; forest: Float32Array; lakeOf: Int16Array };
  fine: { nx: number; ny: number; dx: number; h: Float32Array };
  relief: Uint8ClampedArray;
  lakes: { level: number; area: number; depth: number; outline: Float32Array[]; beds: { z: number; points: Float32Array }[] }[];
  forest: Float32Array[];
  ice: Float32Array[];
  contours: Contour[];
  rivers: River[];
  /** `points` is the eased line that is drawn, `knots` the route as it was found. */
  ways: { kind: Way["kind"]; points: Float32Array; knots: Float32Array }[];
  places: Place[];
  buildings: Building[];
  tongues: Tongue[];
  /** Which basin each 200 m square drains to. */
  basins: { nx: number; ny: number; of: Int8Array };
  details: Details;
}

export function buildWorld(seed: string, progress: Progress = () => {}): World {
  const g = makeGround(seed, progress);
  const s = makeSurface(seed, g);
  progress("cover", 0.9);
  const { rivers, riverOf } = traceRivers(g, s);
  const settled = settle(seed, g, s, rivers, riverOf);
  progress("people", 0.95);
  const named = nameEverything(seed, settled.places, rivers, settled.basinOf);

  const { nx, ny, dx } = g;
  const metres = (p: Float32Array, cell: number): Float32Array => {
    const q = new Float32Array(p.length);
    for (let i = 0; i < p.length; i++) q[i] = (p[i]! + 0.5) * cell - MARGIN;
    return q;
  };
  const visible = (p: Float32Array): boolean => {
    for (let i = 0; i < p.length; i += 2) if (p[i]! > -60 && p[i]! < SHEET_W + 60 && p[i + 1]! > -60 && p[i + 1]! < SHEET_H + 60) return true;
    return false;
  };
  const cover = (f: Float32Array): Float32Array[] => regions(f, nx, ny, 0.5).map((p) => metres(chaikin(p, true, 2), dx)).filter(visible);

  const interval = 20;
  let lo = Infinity, hi = -Infinity;
  for (const z of s.fine.h) { if (z < lo) lo = z; if (z > hi) hi = z; }
  const levels: number[] = [];
  for (let z = Math.ceil(lo / interval) * interval; z < hi; z += interval) levels.push(z);
  const contours: Contour[] = [];
  const kind = (x: number, y: number): Cover => {
    const c = Math.min(ny - 1, Math.max(0, Math.round((y - 0.5) / 2))) * nx + Math.min(nx - 1, Math.max(0, Math.round((x - 0.5) / 2)));
    return s.iceField[c]! > 0.5 ? 2 : s.rock[c]! > 0.5 ? 3 : s.scree[c]! > 0.45 ? 1 : 0;
  };
  for (const line of isolines(s.fine.h, s.fine.nx, s.fine.ny, levels)) {
    if (line.points.length < 10) continue;
    const raw = line.points, n = raw.length / 2;
    const on = new Uint8Array(n);
    for (let i = 0; i < n; i++) on[i] = kind(raw[2 * i]!, raw[2 * i + 1]!);
    // Close the ring by repeating its first vertex, then cut where the ground changes.
    const total = line.closed ? n + 1 : n;
    let start = 0;
    for (let i = 1; i <= total; i++) {
      if (i < total && on[i % n] === on[start % n]) continue;
      const stop = Math.min(i, total - 1);
      if (stop > start) {
        const part = new Float32Array((stop - start + 1) * 2);
        for (let k = start; k <= stop; k++) { part[2 * (k - start)] = raw[2 * (k % n)]!; part[2 * (k - start) + 1] = raw[2 * (k % n) + 1]!; }
        const points = simplify(metres(chaikin(part, false, 1), s.fine.dx), 0.7);
        const index = line.level % (interval * 5) === 0;
        // Cliffs are left to the hachures; only every fifth contour crosses them.
        if (on[start % n] === 3 && !index) { start = i; continue; }
        // Short pieces, so that a map tile only strokes what crosses it.
        for (let k = 0; k + 2 < points.length; k += 96) {
          const piece = points.subarray(k, Math.min(points.length, k + 98));
          if (piece.length >= 4 && visible(piece)) contours.push({ z: line.level, index, on: on[start % n] as Cover, points: piece.slice() });
        }
      }
      start = i;
    }
  }

  const lakes = g.lakes.map((lake: Lake) => {
    const f = new Float32Array(nx * ny), bed = new Float32Array(nx * ny);
    // The shore is where the ground crosses the water level, not the edge of the grid cells.
    for (let c = 0; c < f.length; c++) { const d = lake.level - g.h[c]!, wet = g.lakeOf[c] === lake.id; f[c] = wet ? clamp(d, 0.4, 4) : clamp(d, -4, -0.4); bed[c] = wet ? d : -1; }
    const outline = regions(f, nx, ny, 0).map((p) => metres(chaikin(p, true, 3), dx));
    const step = lake.depth > 60 ? 20 : lake.depth > 15 ? 10 : 0;
    const depths: number[] = [];
    for (let z = step; step > 0 && z < lake.depth; z += step) depths.push(z);
    const beds = isolines(bed, nx, ny, depths).map((l) => ({ z: l.level, points: metres(chaikin(l.points, l.closed, 2), dx) }));
    return { level: lake.level, area: lake.area, depth: lake.depth, outline, beds };
  });

  const bx = Math.round(SHEET_W / 200), by = Math.round(SHEET_H / 200), of = new Int8Array(bx * by);
  for (let y = 0; y < by; y++) for (let x = 0; x < bx; x++) of[y * bx + x] = settled.basinOf[Math.floor((MARGIN + 200 * y + 100) / dx) * nx + Math.floor((MARGIN + 200 * x + 100) / dx)]!;
  progress("drawing", 0.98);
  return {
    details: drawDetails(seed, { nx, ny, dx, h: Float32Array.from(g.h), fine: s.fine, slope: s.slope, rock: s.rock, scree: s.scree, ice: s.iceField }),
    seed, title: named.title, sheet: named.sheet, climate: g.climate, interval,
    grid: { nx, ny, dx, h: Float32Array.from(g.h, (z, c) => z + s.ice[c]!), slope: s.slope, rock: s.rock, scree: s.scree, ice: s.iceField, forest: s.forest, lakeOf: g.lakeOf },
    fine: s.fine,
    relief: shadeRelief(s.fine),
    lakes: lakes.filter((l) => l.outline.some(visible)),
    forest: cover(s.forest),
    ice: cover(s.iceField),
    contours,
    rivers,
    ways: settled.network.ways.map((w) => ({ kind: w.kind, points: easeWay(w.points), knots: w.points })),
    places: settled.places,
    buildings: settled.buildings,
    basins: { nx: bx, ny: by, of },
    tongues: Array.from({ length: 4 }, (_, b) => named.tongueOf(b)),
  };
}
