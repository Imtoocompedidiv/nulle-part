/**
 * The making of the ground: uplift against rivers, then ice, then water again.
 *
 * Rivers follow the stream power law dh/dt = U - K sqrt(A) S, solved with the
 * implicit scheme of Braun and Willett (2013), whose cost is linear in the
 * number of cells and which stays stable for steps of 100,000 years. Slopes
 * steeper than the rock can hold are brought back to its angle of repose.
 */
import { Drainage } from "./flow.ts";
import { clamp, cos, pow, sin, smoothstep, TAU } from "./math.ts";
import { Noise, Random } from "./random.ts";

/** The sheet covers 17.5 km by 12 km, as the 1:25,000 sheets of the Swiss national map do. */
export const SHEET_W = 17500;
export const SHEET_H = 12000;
/** Ground simulated beyond the frame so that the neatline cuts through real terrain. */
export const MARGIN = 1300;

export interface Climate {
  /** Snow line today and during the last glaciation, in metres. */
  snowLine: number;
  oldSnowLine: number;
  treeLine: number;
}

export interface Ground {
  nx: number;
  ny: number;
  /** Cell size in metres. */
  dx: number;
  /** Elevation of solid ground, lake beds included. */
  h: Float64Array;
  /** Rock strength in [0, 1]. */
  strength: Float32Array;
  drainage: Drainage;
  outlets: Int32Array;
  wander: Float32Array;
  /** Lake number per cell, 0 on land. */
  lakeOf: Int16Array;
  lakes: Lake[];
  climate: Climate;
}

export interface Lake {
  id: number;
  level: number;
  area: number;
  depth: number;
  /** Deepest cell. */
  cell: number;
}

export type Progress = (stage: string, fraction: number, h?: Float64Array, nx?: number, ny?: number) => void;

interface Setting {
  noise: Noise;
  rough: Noise;
  uplift(x: number, y: number): number;
  strength(x: number, y: number, z: number): number;
  outlets: { t: number; z: number; half: number }[];
  erodibility: number;
}

function makeSetting(seed: string): Setting {
  const r = new Random(seed, "tectonics");
  const noise = new Noise(r), rough = new Noise(r);
  const axis = r.range(0, TAU / 2), ax = cos(axis), ay = sin(axis);
  const stretch = r.range(1.3, 2.4);
  const contrast = r.range(0.55, 1);
  const uplift = (x: number, y: number): number => {
    const u = (x * ax + y * ay) / (7200 * stretch), v = (-x * ay + y * ax) / 7200;
    const broad = noise.fractal(u + 3.7, v - 1.2, 3);
    const ridge = 1 - Math.abs(noise.fractal(u * 1.7 + 11, v * 1.7 + 5, 2)) * 2;
    return clamp(1 + contrast * (1.5 * broad + 0.45 * ridge), 0.18, 2.2);
  };
  // Tilted beds of alternately hard and soft rock, strong in some countries and faint in others.
  const dip = r.range(0, TAU), dx = cos(dip), dy = sin(dip), pitch = r.range(0.08, 0.5);
  const bed = r.range(170, 420), banding = r.chance(0.65) ? r.range(0.5, 1) : r.range(0, 0.25);
  const strength = (x: number, y: number, z: number): number => {
    const mass = 0.5 + 0.75 * noise.fractal(x / 3100 + 40, y / 3100 + 9, 3);
    const s = (z + pitch * (x * dx + y * dy) + 160 * noise.at(x / 2600, y / 2600)) / bed;
    const saw = s - Math.floor(s);
    const beds = saw < 0.3 ? smoothstep(0, 0.06, saw) : 1 - smoothstep(0.3, 0.42, saw);
    return clamp(mass * (1 - 0.35 * banding) + banding * 0.55 * beds, 0, 1);
  };
  // Rivers leave through two to four gaps spread around the perimeter.
  const gaps = r.weighted([[2, 3], [3, 4], [4, 2]] as const);
  const start = r.next(), base = r.range(380, 900);
  const outlets = Array.from({ length: gaps }, (_, k) => ({
    t: (start + (k + r.range(-0.28, 0.28)) / gaps + 1) % 1,
    z: base + r.range(0, 420),
    half: 160,
  }));
  return { noise, rough, uplift, strength, outlets, erodibility: r.range(2.9e-6, 6.6e-6) };
}

function perimeterCells(nx: number, ny: number, gaps: Setting["outlets"], dx: number): { cells: Int32Array; z: Float64Array } {
  const length = 2 * (nx + ny);
  const cells: number[] = [], z: number[] = [];
  for (const g of gaps) {
    const half = Math.max(1, Math.round(g.half / dx));
    for (let k = -half; k <= half; k++) {
      let s = (Math.floor(g.t * length) + k + length) % length;
      let c: number;
      if (s < nx) c = s;
      else if ((s -= nx) < ny) c = s * nx + nx - 1;
      else if ((s -= ny) < nx) c = (ny - 1) * nx + (nx - 1 - s);
      else c = (ny - 1 - (s - nx)) * nx;
      cells.push(c); z.push(g.z);
    }
  }
  return { cells: Int32Array.from(cells), z: Float64Array.from(z) };
}

interface Level {
  nx: number; ny: number; dx: number;
  h: Float64Array;
  uplift: Float64Array;
  strength: Float32Array;
  wander: Float32Array;
  outlets: Int32Array;
  drainage: Drainage;
}

function makeLevel(set: Setting, seed: string, dx: number): Level {
  const nx = Math.round((SHEET_W + 2 * MARGIN) / dx), ny = Math.round((SHEET_H + 2 * MARGIN) / dx);
  const n = nx * ny;
  const r = new Random(seed, `wander ${dx}`);
  const wander = Float32Array.from({ length: n }, () => r.next());
  const uplift = new Float64Array(n);
  for (let y = 0, c = 0; y < ny; y++) for (let x = 0; x < nx; x++, c++) uplift[c] = set.uplift(x * dx, y * dx);
  const { cells, z } = perimeterCells(nx, ny, set.outlets, dx);
  const h = new Float64Array(n);
  cells.forEach((c, k) => { h[c] = z[k]!; });
  return { nx, ny, dx, h, uplift, strength: new Float32Array(n), wander, outlets: cells, drainage: new Drainage(nx, ny, dx) };
}

function updateStrength(l: Level, set: Setting): void {
  for (let y = 0, c = 0; y < l.ny; y++) for (let x = 0; x < l.nx; x++, c++) l.strength[c] = set.strength(x * l.dx, y * l.dx, l.h[c]!);
}

/** One implicit step. `repose` scales the angle of repose; `incise` false leaves channels alone. */
function step(l: Level, k0: number, dt: number, rate: number, repose: number): void {
  const { h, drainage: d, strength, uplift } = l;
  d.route(h, l.outlets, l.wander);
  d.accumulate();
  const { order, receiver, area, level } = d;
  for (let i = 0; i < order.length; i++) {
    const c = order[i]!, r = receiver[c]!;
    if (r < 0) continue;
    const span = d.span(c, r);
    const s = strength[c]!;
    let z = h[c]! + rate * uplift[c]! * dt;
    const below = h[r]!;
    // Under a lake the river carries no load to the bed.
    if (level[c]! - h[c]! < 0.5 || rate > 0) {
      if (z > below) {
        const f = (k0 * (1.75 - 1.4 * s) * dt * Math.sqrt(area[c]!)) / span;
        z = (z + f * below) / (1 + f);
      } else if (rate > 0) z = below + 0.001 * span;
    }
    const steepest = below + span * repose * (0.5 + 0.95 * s * s);
    h[c] = z > steepest ? steepest : z;
  }
}

function enlarge(from: Level, to: Level, bumps: Noise, amplitude: number): void {
  const ratio = to.dx / from.dx;
  for (let y = 0, c = 0; y < to.ny; y++) {
    for (let x = 0; x < to.nx; x++, c++) {
      const z = cubic(from.h, from.nx, from.ny, (x + 0.5) * ratio - 0.5, (y + 0.5) * ratio - 0.5);
      to.h[c] = z + amplitude * bumps.fractal((x * to.dx) / 260, (y * to.dx) / 260, 2);
    }
  }
}

/** Catmull-Rom interpolation at a fractional cell position. */
export function cubic(h: ArrayLike<number>, nx: number, ny: number, x: number, y: number): number {
  x = clamp(x, 0, nx - 1.0001); y = clamp(y, 0, ny - 1.0001);
  const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi;
  const wu0 = u * (-0.5 + u * (1 - 0.5 * u)), wu1 = 1 + u * u * (-2.5 + 1.5 * u), wu2 = u * (0.5 + u * (2 - 1.5 * u)), wu3 = u * u * (-0.5 + 0.5 * u);
  const wv0 = v * (-0.5 + v * (1 - 0.5 * v)), wv1 = 1 + v * v * (-2.5 + 1.5 * v), wv2 = v * (0.5 + v * (2 - 1.5 * v)), wv3 = v * v * (-0.5 + 0.5 * v);
  const x0 = xi > 0 ? xi - 1 : 0, x2 = xi + 1 < nx ? xi + 1 : nx - 1, x3 = xi + 2 < nx ? xi + 2 : nx - 1;
  const y0 = (yi > 0 ? yi - 1 : 0) * nx, y1 = yi * nx, y2 = (yi + 1 < ny ? yi + 1 : ny - 1) * nx, y3 = (yi + 2 < ny ? yi + 2 : ny - 1) * nx;
  const row = (o: number): number => wu0 * h[o + x0]! + wu1 * h[o + xi]! + wu2 * h[o + x2]! + wu3 * h[o + x3]!;
  return wv0 * row(y0) + wv1 * row(y1) + wv2 * row(y2) + wv3 * row(y3);
}

/**
 * Glacial carving. Snow gained above the old snow line and lost below it is
 * routed down the valleys; the resulting flux sets the width and depth of the
 * trough. Tributaries carry less ice, dig less, and are left hanging.
 */
function carve(l: Level, snowLine: number, set: Setting): void {
  const { nx, ny, dx, h, drainage: d } = l;
  d.route(h, l.outlets, l.wander);
  const n = nx * ny;
  const flux = new Float64Array(n);
  for (let c = 0; c < n; c++) flux[c] = clamp((h[c]! - snowLine) / 700, -1.6, 1) * dx * dx * 1e-6;
  for (let k = n - 1; k >= 0; k--) {
    const c = d.order[k]!, r = d.receiver[c]!;
    if (flux[c]! < 0) flux[c] = 0;
    else if (r >= 0) flux[r]! += flux[c]!;
  }
  // Smooth centre lines, so that troughs sweep where the grid zigzags.
  const px = new Float64Array(n), py = new Float64Array(n), main = new Int32Array(n).fill(-1);
  const line: number[] = [];
  for (let k = 0; k < n; k++) {
    const c = d.order[k]!;
    px[c] = c % nx; py[c] = Math.floor(c / nx);
    if (flux[c]! < 0.12) continue;
    line.push(c);
    const r = d.receiver[c]!;
    if (r >= 0 && (main[r] === -1 || flux[main[r]!]! < flux[c]!)) main[r] = c;
  }
  const floor = Float64Array.from(h);
  for (let pass = 0; pass < 14; pass++) {
    for (const c of line) {
      const r = d.receiver[c]!, m = main[c]!;
      if (r < 0 || m < 0) continue;
      px[c] = 0.5 * px[c]! + 0.25 * (px[r]! + px[m]!);
      py[c] = 0.5 * py[c]! + 0.25 * (py[r]! + py[m]!);
      floor[c] = 0.5 * floor[c]! + 0.25 * (floor[r]! + floor[m]!);
    }
  }
  const out = Float64Array.from(h);
  for (const c of line) {
    const q = flux[c]!, half = 820 * pow(q / 40, 0.34), thick = 0.42 * half;
    const cx = px[c]!, cy = py[c]!;
    const basin = 0.5 + 0.9 * set.rough.fractal((cx * dx) / 1900, (cy * dx) / 1900, 2) + 0.5 * (1 - l.strength[c]!);
    const base = Math.min(floor[c]!, h[c]!) - thick * clamp(basin, 0, 1.1) * 0.42;
    const reach = Math.ceil((1.45 * half) / dx);
    const x0 = Math.max(0, Math.floor(cx) - reach), x1 = Math.min(nx - 1, Math.floor(cx) + reach + 1);
    const y0 = Math.max(0, Math.floor(cy) - reach), y1 = Math.min(ny - 1, Math.floor(cy) + reach + 1);
    const k2 = (dx * dx) / (half * half);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const t = ((x - cx) * (x - cx) + (y - cy) * (y - cy)) * k2;
        if (t > 2.1) continue;
        const z = base + thick * t * (0.25 + 0.95 * t);
        const j = y * nx + x;
        if (z < out[j]!) out[j] = z;
      }
    }
  }
  const fixed = new Set(l.outlets);
  for (let c = 0; c < n; c++) if (!fixed.has(c)) h[c] = out[c]!;
}

function blur(h: Float64Array, nx: number, ny: number, passes: number, weight: (c: number) => number): void {
  const t = new Float64Array(h.length);
  for (let p = 0; p < passes; p++) {
    for (let y = 0, c = 0; y < ny; y++) {
      const up = y > 0 ? -nx : 0, down = y < ny - 1 ? nx : 0;
      for (let x = 0; x < nx; x++, c++) {
        const l = x > 0 ? -1 : 0, r = x < nx - 1 ? 1 : 0;
        const mean = (h[c + l]! + h[c + r]! + h[c + up]! + h[c + down]!) * 0.2 + (h[c + up + l]! + h[c + up + r]! + h[c + down + l]! + h[c + down + r]!) * 0.05;
        t[c] = h[c]! + weight(c) * (mean - h[c]!);
      }
    }
    h.set(t);
  }
}

export function makeGround(seed: string, progress: Progress = () => {}): Ground {
  const set = makeSetting(seed);
  const r = new Random(seed, "climate");
  const rate = 1e-3;

  const coarse = makeLevel(set, seed, 100);
  for (let c = 0; c < coarse.h.length; c++) if (coarse.h[c] === 0) coarse.h[c] = 900 + 40 * set.rough.at((c % coarse.nx) / 9, Math.floor(c / coarse.nx) / 9);
  const steps = 64;
  for (let k = 0; k < steps; k++) {
    if (k % 4 === 0) updateStrength(coarse, set);
    step(coarse, set.erodibility, 1e5, rate, 1);
    if (k % 2 === 0) progress("rivers", 0.4 * (k / steps), coarse.h, coarse.nx, coarse.ny);
  }

  const middle = makeLevel(set, seed, 50);
  enlarge(coarse, middle, set.rough, 14);
  middle.outlets.forEach((c) => { middle.h[c] = Math.min(middle.h[c]!, 1300); });
  for (let k = 0; k < 10; k++) {
    if (k % 3 === 0) updateStrength(middle, set);
    step(middle, set.erodibility, 6e4, rate, 1.05);
    if (k % 2 === 0) progress("rivers", 0.4 + 0.2 * (k / 10), middle.h, middle.nx, middle.ny);
  }

  let top = 0;
  for (const z of middle.h) if (z > top) top = z;
  const low = Math.min(...Array.from(middle.outlets, (c) => middle.h[c]!));
  const oldSnowLine = low + (top - low) * r.range(0.3, 0.52);
  const snowLine = low + (top - low) * r.range(0.66, 1.02);
  progress("ice", 0.62);
  carve(middle, oldSnowLine, set);
  blur(middle.h, middle.nx, middle.ny, 1, () => 0.7);
  progress("ice", 0.68, middle.h, middle.nx, middle.ny);

  const fine = makeLevel(set, seed, 25);
  enlarge(middle, fine, set.rough, 7);
  updateStrength(fine, set);
  for (let k = 0; k < 3; k++) {
    step(fine, set.erodibility, 1.4e4, 0, 1.35);
    progress("water", 0.7 + 0.05 * k, fine.h, fine.nx, fine.ny);
  }
  // Soil creeps and rounds the gentle ground; bare rock keeps its edges.
  const steep = slopes(fine.h, fine.nx, fine.ny, fine.dx);
  blur(fine.h, fine.nx, fine.ny, 3, (c) => 0.85 * (1 - 0.75 * smoothstep(0.6, 1.1, steep[c]!)));

  const ground: Ground = {
    nx: fine.nx, ny: fine.ny, dx: fine.dx, h: fine.h, strength: fine.strength,
    drainage: fine.drainage, outlets: fine.outlets, wander: fine.wander,
    lakeOf: new Int16Array(fine.h.length), lakes: [],
    climate: { snowLine, oldSnowLine, treeLine: clamp(snowLine - r.range(620, 900), low + 500, 2350) },
  };
  settleLakes(ground, new Random(seed, "lakes"));
  progress("water", 0.88, fine.h, fine.nx, fine.ny);
  return ground;
}

export function slopes(h: ArrayLike<number>, nx: number, ny: number, dx: number): Float32Array {
  const out = new Float32Array(nx * ny);
  for (let y = 0, c = 0; y < ny; y++) {
    const a = y > 0 ? -nx : 0, b = y < ny - 1 ? nx : 0;
    for (let x = 0; x < nx; x++, c++) {
      const l = x > 0 ? -1 : 0, r = x < nx - 1 ? 1 : 0;
      const gx = (h[c + r]! - h[c + l]!) / ((r - l) * dx), gy = (h[c + b]! - h[c + a]!) / (((b - a) / nx) * dx);
      out[c] = Math.sqrt(gx * gx + gy * gy);
    }
  }
  return out;
}

/** Keeps the hollows worth a lake, silts up the others, then routes water for good. */
function settleLakes(g: Ground, r: Random): void {
  const { nx, ny, dx, h, drainage: d, lakeOf } = g;
  const n = nx * ny;
  d.route(h, g.outlets, g.wander);
  const seen = new Uint8Array(n);
  const stack: number[] = [];
  const kept: { cells: number[]; level: number; depth: number; cell: number }[] = [];
  for (let s = 0; s < n; s++) {
    if (seen[s] || d.level[s]! - h[s]! < 0.4) continue;
    const cells: number[] = [];
    let level = Infinity, depth = 0, cell = s;
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      cells.push(c);
      if (d.level[c]! < level) level = d.level[c]!;
      const x = c % nx, y = (c - x) / nx;
      for (let k = 0; k < 4; k++) {
        const u = x + (k === 0 ? 1 : k === 1 ? -1 : 0), v = y + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (u < 0 || v < 0 || u >= nx || v >= ny) continue;
        const j = v * nx + u;
        if (!seen[j] && d.level[j]! - h[j]! >= 0.4) { seen[j] = 1; stack.push(j); }
      }
    }
    for (const c of cells) if (level - h[c]! > depth) { depth = level - h[c]!; cell = c; }
    const area = cells.length * dx * dx;
    const survives = area > 14000 && depth > 3 && (area < 4e5 ? r.chance(0.8) : r.chance(0.62));
    if (survives) kept.push({ cells, level, depth, cell });
    else for (const c of cells) h[c] = d.level[c]!;
  }
  kept.sort((a, b) => b.cells.length - a.cells.length);
  for (const k of kept) {
    const id = g.lakes.length + 1;
    let count = 0;
    for (const c of k.cells) if (h[c]! < k.level - 0.3) { lakeOf[c] = id; count++; } else if (h[c]! < k.level + 0.6) h[c] = k.level + 0.6;
    g.lakes.push({ id, level: k.level, area: count * dx * dx, depth: k.depth, cell: k.cell });
  }
  d.route(h, g.outlets, g.wander);
  d.accumulate();
}
