/** The draughtsman's work: rock hachures, scree stipple and crevasses. */
import { clamp, smoothstep } from "./math.ts";
import { Random } from "./random.ts";
import { MARGIN, SHEET_H, SHEET_W } from "./relief.ts";
import { regions } from "./isolines.ts";

interface Fields {
  nx: number; ny: number; dx: number;
  h: Float32Array; fine: { nx: number; ny: number; dx: number; h: Float32Array }; slope: Float32Array; rock: Float32Array; scree: Float32Array; ice: Float32Array;
}

/** Tapered strokes: each holds `count` points, thickest at the first. */
export interface Strokes { points: Float32Array; starts: Int32Array; widths: Float32Array }

export interface Details {
  rock: Strokes;
  /** x, y, radius triples. */
  scree: Float32Array;
  crevasses: Strokes;
}

export function drawDetails(seed: string, f: Fields): Details {
  const r = new Random(seed, "pen");
  const { nx, ny, dx } = f;
  const sample = (a: Float32Array, x: number, y: number): number => {
    const gx = clamp((x + MARGIN) / dx - 0.5, 0, nx - 1.001), gy = clamp((y + MARGIN) / dx - 0.5, 0, ny - 1.001);
    const i = Math.floor(gx), j = Math.floor(gy), u = gx - i, v = gy - j, c = j * nx + i;
    return (a[c]! * (1 - u) + a[c + 1]! * u) * (1 - v) + (a[c + nx]! * (1 - u) + a[c + nx + 1]! * u) * v;
  };
  const gradient = (x: number, y: number, e = 18): [number, number] => [(sample(f.h, x + e, y) - sample(f.h, x - e, y)) / (2 * e), (sample(f.h, x, y + e) - sample(f.h, x, y - e)) / (2 * e)];

  const F = f.fine;
  const height = (x: number, y: number): number => {
    const gx = clamp((x + MARGIN) / F.dx - 0.5, 0, F.nx - 1.001), gy = clamp((y + MARGIN) / F.dx - 0.5, 0, F.ny - 1.001);
    const i = Math.floor(gx), j = Math.floor(gy), u = gx - i, v = gy - j, c = j * F.nx + i;
    return (F.h[c]! * (1 - u) + F.h[c + 1]! * u) * (1 - v) + (F.h[c + F.nx]! * (1 - u) + F.h[c + F.nx + 1]! * u) * v;
  };

  const pack = (list: { p: number[]; w: number }[]): Strokes => {
    const starts = new Int32Array(list.length + 1), widths = new Float32Array(list.length);
    let total = 0;
    list.forEach((s, i) => { starts[i] = total; total += s.p.length / 2; widths[i] = s.w; });
    starts[list.length] = total;
    const points = new Float32Array(total * 2);
    let k = 0;
    for (const s of list) for (const v of s.p) points[k++] = v;
    return { points, starts, widths };
  };

  // Hachures run down the fall line, dense and heavy on the shaded side.
  const strokes: { p: number[]; w: number }[] = [];
  const grain = 6, gw = Math.ceil(SHEET_W / grain), gh = Math.ceil(SHEET_H / grain);
  const taken = new Uint8Array(gw * gh);
  const slot = (x: number, y: number): number => (x < 0 || y < 0 || x >= SHEET_W || y >= SHEET_H ? -1 : Math.floor(y / grain) * gw + Math.floor(x / grain));
  const pitch = 14;
  for (let y0 = 0; y0 < SHEET_H; y0 += pitch) {
    for (let x0 = 0; x0 < SHEET_W; x0 += pitch) {
      const u1 = r.next(), u2 = r.next(), u3 = r.next(), u4 = r.next();
      const x = x0 + u1 * pitch, y = y0 + u2 * pitch;
      const rock = sample(f.rock, x, y);
      if (rock < 0.5) continue;
      const [gx, gy] = gradient(x, y);
      const len = Math.sqrt(gx * gx + gy * gy);
      if (len < 0.2) continue;
      // Light on the flank of the nearest rib: +1 turned to the north-west, -1 turned away.
      const fx = (height(x + 13, y) - height(x - 13, y)) / 26, fy = (height(x, y + 13) - height(x, y - 13)) / 26;
      const steep = Math.sqrt(fx * fx + fy * fy) + 1e-6;
      const light = clamp(0.35 * ((gx + gy) / len) * 0.7071 + 0.9 * ((fx + fy) / steep) * 0.7071, -1, 1);
      // Convex across the slope means the crest of a rib, which the pen follows.
      const tx = -gy / len, ty = gx / len;
      const crest = clamp((2 * height(x, y) - height(x + 22 * tx, y + 22 * ty) - height(x - 22 * tx, y - 22 * ty)) / 9, -1, 1);
      if (u3 > 0.4 - 0.42 * light + 0.3 * Math.max(0, crest)) continue;
      const reach = (22 + 60 * u4) * (1 - 0.3 * light + 0.5 * Math.max(0, crest)), width = (2.5 - 1.5 * light + 1.3 * Math.max(0, crest)) * (0.65 + 0.7 * u1) * smoothstep(0.45, 0.8, rock + 0.15);
      const p = [x, y];
      let px = x, py = y, dirx = gx / len, diry = gy / len, travelled = 0;
      const own: number[] = [];
      while (travelled < reach) {
        const [hx, hy] = gradient(px, py, 12);
        const l = Math.sqrt(hx * hx + hy * hy);
        if (l < 0.15) break;
        const nxd = hx / l, nyd = hy / l;
        if (nxd * dirx + nyd * diry < 0.75) break;
        dirx = nxd; diry = nyd;
        px -= dirx * 7; py -= diry * 7; travelled += 7;
        const s = slot(px, py);
        if (s < 0 || taken[s] || sample(f.rock, px, py) < 0.42) break;
        own.push(s);
        p.push(px, py);
      }
      if (p.length < 6) continue;
      const s0 = slot(x, y);
      if (s0 >= 0) taken[s0] = 1;
      for (const s of own) taken[s] = 1;
      strokes.push({ p, w: width });
    }
  }
  // The upper brink of a cliff is drawn as one firm line.
  for (const ring of regions(f.rock, nx, ny, 0.5)) {
    let run: number[] = [];
    const flush = (): void => { if (run.length >= 8) strokes.push({ p: run, w: 3.1 }); run = []; };
    for (let i = 0; i < ring.length; i += 2) {
      const x = (ring[i]! + 0.5) * dx - MARGIN, y = (ring[i + 1]! + 0.5) * dx - MARGIN;
      const [gx, gy] = gradient(x, y);
      const rx = sample(f.rock, x + 14, y) - sample(f.rock, x - 14, y), ry = sample(f.rock, x, y + 14) - sample(f.rock, x, y - 14);
      const upper = gx * rx + gy * ry < 0, inside = x > -20 && y > -20 && x < SHEET_W + 20 && y < SHEET_H + 20;
      if (upper && inside) { run.push(x + r.range(-3, 3), y + r.range(-3, 3)); if (run.length > 26) flush(); } else flush();
    }
    flush();
  }

  const dots: number[] = [];
  for (let y0 = 0; y0 < SHEET_H; y0 += 11) {
    for (let x0 = 0; x0 < SHEET_W; x0 += 11) {
      const u1 = r.next(), u2 = r.next(), u3 = r.next();
      const x = x0 + u1 * 11, y = y0 + u2 * 11, v = sample(f.scree, x, y);
      if (v < 0.22 || u3 > v * 0.85) continue;
      dots.push(x, y, 0.9 + 1.5 * v * u3);
    }
  }

  const cracks: { p: number[]; w: number }[] = [];
  for (let y0 = 0; y0 < SHEET_H; y0 += 34) {
    for (let x0 = 0; x0 < SHEET_W; x0 += 34) {
      const u1 = r.next(), u2 = r.next(), u3 = r.next();
      const x = x0 + u1 * 34, y = y0 + u2 * 34;
      if (sample(f.ice, x, y) < 0.75) continue;
      const [gx, gy] = gradient(x, y, 30), l = Math.sqrt(gx * gx + gy * gy);
      if (u3 > smoothstep(0.28, 0.6, l) * 0.8) continue;
      const half = 12 + 22 * u1, bend = 5 * (u2 - 0.5), tx = -gy / l, ty = gx / l;
      cracks.push({ p: [x - tx * half, y - ty * half, x - (gx / l) * bend, y - (gy / l) * bend, x + tx * half, y + ty * half], w: 1.7 });
    }
  }
  return { rock: pack(strokes), scree: Float32Array.from(dots), crevasses: pack(cracks) };
}
