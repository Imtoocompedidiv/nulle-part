/**
 * Relief shading in the manner of Eduard Imhof's "Cartographic Relief
 * Presentation": light from the north-west, warm lit slopes, cool shadows,
 * and air that thins with height, so summits are crisp and valleys pale.
 */
import { clamp, lerp, smoothstep } from "./math.ts";
import type { Surface } from "./surface.ts";

function boxBlur(f: Float32Array, nx: number, ny: number, r: number): Float32Array {
  const t = new Float32Array(f.length), out = new Float32Array(f.length);
  const w = 1 / (2 * r + 1);
  for (let y = 0; y < ny; y++) {
    const o = y * nx;
    let s = 0;
    for (let k = -r; k <= r; k++) s += f[o + clamp(k, 0, nx - 1)]!;
    for (let x = 0; x < nx; x++) {
      t[o + x] = s * w;
      s += f[o + Math.min(nx - 1, x + r + 1)]! - f[o + Math.max(0, x - r)]!;
    }
  }
  for (let x = 0; x < nx; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += t[clamp(k, 0, ny - 1) * nx + x]!;
    for (let y = 0; y < ny; y++) {
      out[y * nx + x] = s * w;
      s += t[Math.min(ny - 1, y + r + 1) * nx + x]! - t[Math.max(0, y - r) * nx + x]!;
    }
  }
  return out;
}

export function shadeRelief(s: Surface["fine"]): Uint8ClampedArray {
  const { nx, ny, dx, h } = s;
  const wide = boxBlur(boxBlur(h, nx, ny, 5), nx, ny, 5);
  const regional = boxBlur(boxBlur(h, nx, ny, 60), nx, ny, 60);
  let lo = Infinity, hi = -Infinity;
  for (const z of h) { if (z < lo) lo = z; if (z > hi) hi = z; }
  const out = new Uint8ClampedArray(nx * ny * 4);
  // Light from the north-west, 45 degrees above the horizon.
  const light = (f: Float32Array, c: number, l: number, r: number, u: number, d: number, gain: number): number => {
    const gx = (gain * (f[c + r]! - f[c + l]!)) / ((r - l) * dx), gy = (gain * (f[c + d]! - f[c + u]!)) / (((d - u) / nx) * dx);
    return (0.5 * gx + 0.5 * gy + 0.7071) / Math.sqrt(1 + gx * gx + gy * gy);
  };
  for (let y = 0, c = 0; y < ny; y++) {
    const u = y > 0 ? -nx : 0, d = y < ny - 1 ? nx : 0;
    for (let x = 0; x < nx; x++, c++) {
      const l = x > 0 ? -1 : 0, r = x < nx - 1 ? 1 : 0;
      const near = light(h, c, l, r, u, d, 0.9), far = light(wide, c, l, r, u, d, 1.15);
      const v = 0.55 * near + 0.45 * far;
      const z = (h[c]! - lo) / (hi - lo + 1);
      const relative = smoothstep(-450, 450, h[c]! - regional[c]!);
      const air = 0.42 + 0.33 * z + 0.4 * relative;
      const dark = clamp((0.7071 - v) * 1.16 * air, 0, 0.8);
      const sun = clamp((v - 0.7071) * 2.6 * (0.5 + 0.5 * air), 0, 1);
      const k = 4 * c;
      // Flat ground keeps the paper; shadow runs through violet grey into slate.
      const deep = dark * dark;
      out[k] = lerp(lerp(251, 255, sun), 78, dark + 0.12 * deep);
      out[k + 1] = lerp(lerp(250, 247, sun), 88, dark + 0.09 * deep);
      out[k + 2] = lerp(lerp(243, 212, sun), 108, dark);
      out[k + 3] = 255;
    }
  }
  return out;
}
