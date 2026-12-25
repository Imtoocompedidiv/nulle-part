/** What lies on the ground: today's ice, bare rock, scree, forest, and the detailed elevation model that is drawn. */
import { atan2, clamp, cos, exp, smoothstep } from "./math.ts";
import { Noise, Random } from "./random.ts";
import { cubic, slopes, type Ground } from "./relief.ts";

export interface Surface {
  /** Ice thickness in metres, 25 m grid. */
  ice: Float32Array;
  /** Cover fields on the 25 m grid; the boundary of each cover runs where its field equals 0.5. */
  iceField: Float32Array;
  rock: Float32Array;
  scree: Float32Array;
  forest: Float32Array;
  slope: Float32Array;
  /** Visible surface on a 12.5 m grid: ground plus ice, lakes flattened. */
  fine: { nx: number; ny: number; dx: number; h: Float32Array };
}

function soften(f: Float32Array, nx: number, ny: number, passes: number): Float32Array {
  let a: Float32Array = f, b: Float32Array = new Float32Array(f.length);
  for (let p = 0; p < passes; p++) {
    for (let y = 0, c = 0; y < ny; y++) {
      const u = y > 0 ? -nx : 0, d = y < ny - 1 ? nx : 0;
      for (let x = 0; x < nx; x++, c++) {
        const l = x > 0 ? -1 : 0, r = x < nx - 1 ? 1 : 0;
        b[c] = 0.25 * a[c]! + 0.125 * (a[c + l]! + a[c + r]! + a[c + u]! + a[c + d]!) + 0.0625 * (a[c + u + l]! + a[c + u + r]! + a[c + d + l]! + a[c + d + r]!);
      }
    }
    [a, b] = [b, a === f ? new Float32Array(f.length) : a];
  }
  return a;
}

/** Glaciers of today: plastic ice about one bar of basal shear stress, fed above the snow line. */
function glaciers(g: Ground, slope: Float32Array, noise: Noise): { ice: Float32Array; field: Float32Array } {
  const { nx, ny, dx, h, drainage: d } = g;
  const n = nx * ny, line = g.climate.snowLine;
  const flux = new Float64Array(n);
  const localLine = new Float32Array(n);
  for (let c = 0; c < n; c++) {
    const x = c % nx, y = Math.floor(c / nx);
    // Shaded north faces keep snow some 150 m lower than south faces.
    const up = y > 0 ? c - nx : c, down = y < ny - 1 ? c + nx : c;
    const north = clamp((h[up]! - h[down]!) / (2 * dx), -0.7, 0.7);
    localLine[c] = line + 110 * north + 90 * noise.fractal(x / 60, y / 60, 2);
    flux[c] = clamp((h[c]! - localLine[c]!) / 420, -2.2, 1) * (slope[c]! > 1.05 ? 0.5 : 1);
  }
  for (let k = n - 1; k >= 0; k--) {
    const c = d.order[k]!, r = d.receiver[c]!;
    if (flux[c]! < 0) flux[c] = 0; else if (r >= 0) flux[r]! += flux[c]!;
  }
  const ice = new Float32Array(n);
  for (let c = 0; c < n; c++) {
    const q = flux[c]!;
    if (q < 60) continue;
    const thick = clamp(11 / Math.max(0.08, slope[c]!), 18, 120) * smoothstep(40, 420, q);
    const reach = Math.ceil(clamp(2 + Math.sqrt(q) * 0.16, 3, 15));
    const top = h[c]! + thick;
    const x = c % nx, y = (c - x) / nx;
    for (let v = Math.max(0, y - reach); v <= Math.min(ny - 1, y + reach); v++) {
      for (let u = Math.max(0, x - reach); u <= Math.min(nx - 1, x + reach); u++) {
        const e2 = ((u - x) * (u - x) + (v - y) * (v - y)) / (reach * reach);
        if (e2 > 1) continue;
        const j = v * nx + u;
        const t = Math.min(top - h[j]!, 1.25 * thick) * (1 - 0.6 * e2);
        if (t > ice[j]!) ice[j] = t;
      }
    }
  }
  const field = new Float32Array(n);
  for (let c = 0; c < n; c++) {
    const firn = smoothstep(-40, 60, h[c]! - localLine[c]!) * (1 - smoothstep(0.72, 0.95, slope[c]!));
    if (firn > 0.5 && ice[c]! < 12) ice[c] = 12 * firn;
    field[c] = Math.max(firn, smoothstep(0, 14, ice[c]!));
  }
  return { ice: soften(ice, nx, ny, 3), field: dropSpecks(soften(field, nx, ny, 2), nx, 60) };
}

/** Clears patches under `least` cells, and holes too, so that outlines stay legible. */
function dropSpecks(f: Float32Array, nx: number, least: number): Float32Array {
  const n = f.length, seen = new Uint8Array(n), stack: number[] = [];
  for (let s = 0; s < n; s++) {
    if (seen[s]) continue;
    const inside = f[s]! >= 0.5;
    const cells: number[] = [];
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      cells.push(c);
      const x = c % nx;
      if (x > 0 && !seen[c - 1] && f[c - 1]! >= 0.5 === inside) { seen[c - 1] = 1; stack.push(c - 1); }
      if (x < nx - 1 && !seen[c + 1] && f[c + 1]! >= 0.5 === inside) { seen[c + 1] = 1; stack.push(c + 1); }
      if (c >= nx && !seen[c - nx] && f[c - nx]! >= 0.5 === inside) { seen[c - nx] = 1; stack.push(c - nx); }
      if (c < n - nx && !seen[c + nx] && f[c + nx]! >= 0.5 === inside) { seen[c + nx] = 1; stack.push(c + nx); }
    }
    if (cells.length < least) for (const c of cells) f[c] = inside ? 0.45 : 0.55;
  }
  return f;
}

export function makeSurface(seed: string, g: Ground): Surface {
  const { nx, ny, dx, h } = g, n = nx * ny;
  const noise = new Noise(new Random(seed, "cover"));
  const slope = slopes(h, nx, ny, dx);
  const { ice, field: iceField } = glaciers(g, slope, noise);

  const rough = new Float32Array(n);
  for (let c = 0; c < n; c++) {
    if (g.lakeOf[c]) continue;
    const x = c % nx, y = Math.floor(c / nx);
    const height = smoothstep(g.climate.treeLine - 500, g.climate.treeLine + 500, h[c]!);
    const v = slope[c]! + 0.16 * noise.fractal(x / 11, y / 11, 3) + 0.1 * (g.strength[c]! - 0.5);
    rough[c] = smoothstep(1.08 - 0.22 * height, 1.3 - 0.22 * height, v) * (1 - smoothstep(0.4, 0.6, iceField[c]!));
  }
  const rock = dropSpecks(soften(rough, nx, ny, 1), nx, 14);

  // Scree gathers under the cliffs that feed it.
  const fed = new Float32Array(n), d = g.drainage;
  for (let k = n - 1; k >= 0; k--) {
    const c = d.order[k]!, r = d.receiver[c]!;
    if (rock[c]! > 0.5) fed[c] = Math.min(1.3, fed[c]! + 0.35);
    else fed[c]! *= slope[c]! > 0.5 ? 0.86 : 0.55;
    if (r >= 0 && fed[c]! > fed[r]!) fed[r] = fed[c]!;
  }
  const spread = soften(fed, nx, ny, 2);
  const scree = new Float32Array(n);
  for (let c = 0; c < n; c++) {
    if (rock[c]! > 0.5 || iceField[c]! > 0.5 || g.lakeOf[c]) continue;
    const high = smoothstep(g.climate.treeLine - 200, g.climate.treeLine + 350, h[c]!);
    scree[c] = clamp(spread[c]! * 1.5 * (0.15 + high) * smoothstep(0.3, 0.55, slope[c]!), 0, 1);
  }

  const wood = new Float32Array(n);
  for (let c = 0; c < n; c++) {
    if (g.lakeOf[c]) continue;
    const x = c % nx, y = Math.floor(c / nx);
    const up = y > 0 ? c - nx : c, down = y < ny - 1 ? c + nx : c;
    const north = clamp((h[up]! - h[down]!) / (2 * dx), -0.7, 0.7);
    const line = g.climate.treeLine + 150 * noise.fractal(x / 34, y / 34, 3) - 60 * north;
    const s = slope[c]!;
    const patch = noise.fractal(x / 42 + 71, y / 42, 4);
    const v = 0.5 + 1.5 * patch + 1.1 * (s - 0.42) + 0.4 * north - 1.2 * scree[c]!;
    wood[c] = smoothstep(0.2, 0.8, v) * smoothstep(60, -90, h[c]! - line) * smoothstep(0.05, 0.16, s) * (1 - rock[c]!);
  }
  const forest = dropSpecks(soften(wood, nx, ny, 1), nx, 22);
  // Smoothing may have pushed trees onto the glaciers.
  for (let c = 0; c < forest.length; c++) forest[c] = Math.min(forest[c]!, 0.9 - iceField[c]!);

  return { ice, iceField, rock, scree, forest, slope, fine: refine(g, ice, slope, noise) };
}

/** Doubles the resolution and gives rock the ribs and gullies that a 25 m cell cannot hold. */
function refine(g: Ground, ice: Float32Array, slope: Float32Array, noise: Noise): Surface["fine"] {
  const nx = g.nx * 2, ny = g.ny * 2, dx = g.dx / 2;
  const h = new Float32Array(nx * ny);
  const across = new Float32Array(nx * ny);
  for (let y = 0, c = 0; y < ny; y++) for (let x = 0; x < nx; x++, c++) across[c] = noise.at(x / 4.3 + 13, y / 4.3 + 7) + 0.6 * noise.at(x / 9.1, y / 9.1 + 31);
  const top = new Float64Array(g.h.length);
  for (let c = 0; c < top.length; c++) {
    const id = g.lakeOf[c]!;
    top[c] = id ? Math.min(g.h[c]!, g.lakes[id - 1]!.level - 0.4) : g.h[c]! + ice[c]!;
  }
  for (let y = 0, c = 0; y < ny; y++) {
    const gy = (y + 0.5) / 2 - 0.5, cy = clamp(Math.floor(gy + 0.5), 0, g.ny - 1);
    for (let x = 0; x < nx; x++, c++) {
      const gx = (x + 0.5) / 2 - 0.5, cx = clamp(Math.floor(gx + 0.5), 0, g.nx - 1);
      const j = cy * g.nx + cx;
      const z = cubic(top, g.nx, g.ny, gx, gy);
      const s = slope[j]!, bare = smoothstep(0.7, 1.25, s) * exp(-ice[j]! / 8);
      let detail = 0.5 * across[c]! * smoothstep(0.03, 0.2, s);
      if (bare > 0.02) {
        // Noise smeared along the fall line leaves ribs and gullies running down the face.
        const l = cx > 0 ? 1 : 0, r = cx < g.nx - 1 ? 1 : 0, u = cy > 0 ? g.nx : 0, d = cy < g.ny - 1 ? g.nx : 0;
        const ex = top[j + r]! - top[j - l]!, ey = top[j + d]! - top[j - u]!, len = Math.sqrt(ex * ex + ey * ey) + 1e-6;
        let sum = 0;
        for (let k = -5; k <= 5; k++) {
          const u2 = clamp(Math.floor(x + (k * ex) / len + 0.5), 0, nx - 1), v2 = clamp(Math.floor(y + (k * ey) / len + 0.5), 0, ny - 1);
          sum += across[v2 * nx + u2]!;
        }
        detail += bare * 1.45 * sum;
      }
      h[c] = z + detail;
    }
  }
  // Lakes: water is flat, and land beside it stays above it.
  for (let y = 0; y < g.ny; y++) {
    for (let x = 0; x < g.nx; x++) {
      const id = g.lakeOf[y * g.nx + x]!;
      if (!id) continue;
      const level = g.lakes[id - 1]!.level;
      for (let v = 2 * y; v < 2 * y + 2; v++) for (let u = 2 * x; u < 2 * x + 2; u++) if (h[v * nx + u]! < level) h[v * nx + u] = level;
    }
  }
  return { nx, ny, dx, h };
}

/** Direction the slope faces, in radians, 0 to the east and growing clockwise on the map. */
export function aspect(gx: number, gy: number): number {
  return atan2(-gy, -gx);
}

/** Share of light from the north-west received by a slope, 0 to 1. */
export function lit(gx: number, gy: number): number {
  const length = Math.sqrt(gx * gx + gy * gy + 1e-9);
  return 0.5 + 0.5 * ((gx + gy) / length) * cos(0.7853981633974483);
}
