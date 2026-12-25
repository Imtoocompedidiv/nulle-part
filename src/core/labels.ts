/**
 * Lettering. Every name proposes several positions; each position is priced
 * by what it would cover and by how well it reads, then names are settled in
 * order of importance and allowed to move while that helps.
 */
import { atan2, clamp, cos, hypot, sin, smoothstep } from "./math.ts";
import { SHEET_H, SHEET_W } from "./relief.ts";
import type { World } from "./world.ts";

export type Role = "town" | "village" | "hamlet" | "farm" | "hut" | "peak" | "spot" | "pass" | "alp" | "wood" | "lake" | "glacier" | "river" | "valley" | "contour";

export interface Glyph { text: string; x: number; y: number; angle: number }
export interface Label {
  role: Role;
  text: string;
  size: number;
  /** Straight labels: one glyph run at the baseline start. Curved labels: one entry per letter. */
  glyphs: Glyph[];
  /** Bounding boxes x0, y0, x1, y1 used for collisions. */
  boxes: number[][];
  place: number;
}

/** Width in metres of a text set in the given role at the given size. */
export type Measure = (text: string, role: Role, size: number) => number;

interface Option { glyphs: Glyph[]; boxes: number[][]; cost: number }
interface Job { role: Role; text: string; size: number; weight: number; place: number; options: Option[]; chosen: number }

const PIXEL = 12.5;

function inkMap(w: World): (x0: number, y0: number, x1: number, y1: number) => number {
  const nx = Math.ceil(SHEET_W / PIXEL), ny = Math.ceil(SHEET_H / PIXEL);
  const ink = new Float32Array(nx * ny);
  const mark = (x: number, y: number, v: number): void => {
    const i = Math.floor(x / PIXEL), j = Math.floor(y / PIXEL);
    if (i >= 0 && j >= 0 && i < nx && j < ny && ink[j * nx + i]! < v) ink[j * nx + i] = v;
  };
  const line = (p: Float32Array, v: number): void => {
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2]! - p[i]!, dy = p[i + 3]! - p[i + 1]!, steps = Math.ceil(hypot(dx, dy) / 9);
      for (let k = 0; k <= steps; k++) mark(p[i]! + (dx * k) / Math.max(1, steps), p[i + 1]! + (dy * k) / Math.max(1, steps), v);
    }
  };
  for (const r of w.rivers) line(r.points, 1.1);
  for (const l of w.lakes) for (const o of l.outline) line(o, 1.6);
  for (const e of w.ways) line(e.points, e.kind === "road" ? 3 : e.kind === "lane" ? 1.8 : 1.1);
  for (const b of w.buildings) for (const [u, v] of [[0, 0], [9, 0], [-9, 0], [0, 9], [0, -9]] as const) mark(b.x + u, b.y + v, 4);
  const d = w.details.rock;
  for (let i = 0; i < d.points.length; i += 2) mark(d.points[i]!, d.points[i + 1]!, 0.8);
  for (const p of w.places) if (p.kind === "peak" || p.kind === "pass" || p.kind === "hut") for (let v = -16; v <= 16; v += 8) for (let u = -16; u <= 16; u += 8) mark(p.x + u, p.y + v, 5);
  const sum = new Float64Array((nx + 1) * (ny + 1));
  for (let y = 0; y < ny; y++) for (let x = 0, row = 0; x < nx; x++) { row += ink[y * nx + x]!; sum[(y + 1) * (nx + 1) + x + 1] = sum[y * (nx + 1) + x + 1]! + row; }
  return (x0, y0, x1, y1) => {
    const a = clamp(Math.floor(x0 / PIXEL), 0, nx), b = clamp(Math.floor(y0 / PIXEL), 0, ny), c = clamp(Math.ceil(x1 / PIXEL), a, nx), e = clamp(Math.ceil(y1 / PIXEL), b, ny);
    const area = (c - a) * (e - b);
    if (area === 0) return 0;
    return (sum[e * (nx + 1) + c]! - sum[b * (nx + 1) + c]! - sum[e * (nx + 1) + a]! + sum[b * (nx + 1) + a]!) / area;
  };
}

/** With `overview`, only the main names, large enough to be read when the whole sheet is in sight. */
export function placeLabels(w: World, measure: Measure, overview = false): Label[] {
  const swell = overview ? 2.5 : 1;
  const ink = inkMap(w);
  const jobs: Job[] = [];
  const edge = (b: number[]): number => (b[0]! < 60 || b[1]! < 60 || b[2]! > SHEET_W - 60 || b[3]! > SHEET_H - 60 ? 1e4 : 0);

  const around = (x: number, y: number, text: string, role: Role, size: number, gap: number): Option[] => {
    const width = measure(text, role, size), cap = size * 0.68, out: Option[] = [];
    const spots: [number, number, number][] = [
      [gap, cap / 2, 0], [gap, -gap * 0.5, 0.25], [gap, cap + gap * 0.5, 0.45], [-gap - width, cap / 2, 0.6],
      [-width / 2, -gap - cap * 0.15, 0.5], [-width / 2, gap + cap, 0.75], [-gap - width, -gap * 0.5, 0.85], [-gap - width, cap + gap * 0.5, 1],
      [-width * 0.25, -gap - cap * 0.15, 0.7], [-width * 0.75, -gap - cap * 0.15, 0.8], [-width * 0.25, gap + cap, 0.9], [-width * 0.75, gap + cap, 1.05],
    ];
    for (const [u, v, taste] of spots) {
      const bx = x + u, by = y + v, box = [bx - 6, by - cap - 4, bx + width + 6, by + size * 0.2];
      out.push({ glyphs: [{ text, x: bx, y: by, angle: 0 }], boxes: [box], cost: taste + 2.6 * ink(box[0]!, box[1]!, box[2]!, box[3]!) + edge(box) });
    }
    return out;
  };
  const centred = (x: number, y: number, text: string, role: Role, size: number, wander: number): Option[] => {
    const width = measure(text, role, size), cap = size * 0.68, out: Option[] = [];
    for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) {
      const bx = x + u * wander - width / 2, by = y + v * wander * 0.8 + cap / 2, box = [bx - 6, by - cap - 4, bx + width + 6, by + size * 0.2];
      out.push({ glyphs: [{ text, x: bx, y: by, angle: 0 }], boxes: [box], cost: 0.12 * hypot(u, v) + 2.2 * ink(box[0]!, box[1]!, box[2]!, box[3]!) + edge(box) });
    }
    return out;
  };
  const add = (role: Role, text: string, size: number, weight: number, place: number, options: Option[]): void => {
    if (options.length) jobs.push({ role, text, size, weight, place, options, chosen: -1 });
  };

  if (overview) {
    const most = (kind: string, n: number): World["places"] => w.places.filter((p) => p.kind === kind && p.name).sort((a, b) => (kind === "peak" ? b.rank - a.rank : b.size - a.size)).slice(0, n);
    for (const p of most("town", 1)) add("town", p.name, 300, 100, p.id, around(p.x, p.y, p.name, "town", 300, 260));
    for (const p of most("village", 9)) add("village", p.name, 215, 90, p.id, around(p.x, p.y, p.name, "village", 215, 150));
    for (const p of most("lake", 5)) add("lake", p.name, 215, 85, p.id, around(p.x, p.y, p.name, "lake", 215, Math.sqrt(p.size) * 0.45).concat(centred(p.x, p.y, p.name, "lake", 215, 60)));
    for (const p of most("peak", 13)) { const text = `${p.name}  ${Math.round(p.z)}`; add("peak", text, 190, 60 + p.rank / 10, p.id, around(p.x, p.y, text, "peak", 190, 62)); }
    for (const p of most("glacier", 5)) add("glacier", p.name, 200, 55, p.id, centred(p.x, p.y, p.name, "glacier", 200, 150));
  } else for (const p of w.places) {
    const z = Math.round(p.z);
    switch (p.kind) {
      case "town": add("town", p.name, 168, 100, p.id, around(p.x, p.y, p.name, "town", 168, 210).concat(centred(p.x, p.y - 330, p.name, "town", 168, 90))); break;
      case "village": add("village", p.name, 112, 90, p.id, around(p.x, p.y, p.name, "village", 112, 130)); break;
      case "hamlet": if (p.rank >= 0) add("hamlet", p.name, 70, 60, p.id, around(p.x, p.y, p.name, "hamlet", 70, 62)); break;
      case "farm": add("farm", p.name, 52, 20, p.id, around(p.x, p.y, p.name, "farm", 52, 34)); break;
      case "hut": add("hut", `${p.name}  ${z}`, 60, 74, p.id, around(p.x, p.y, `${p.name}  ${z}`, "hut", 60, 34)); break;
      case "peak": {
        const major = p.rank > 90;
        if (p.rank > 62) add("peak", `${p.name}  ${z}`, major ? 84 : 68, major ? 85 : 58, p.id, around(p.x, p.y, `${p.name}  ${z}`, "peak", major ? 84 : 68, 26));
        else add("spot", String(z), 54, 25, p.id, around(p.x, p.y, String(z), "spot", 54, 20));
        break;
      }
      case "pass": add("pass", `${p.name}  ${z}`, 58, 50, p.id, around(p.x, p.y, `${p.name}  ${z}`, "pass", 58, 26)); break;
      case "alp": add("alp", p.name, 56, 30, p.id, centred(p.x, p.y, p.name, "alp", 56, 45)); break;
      case "wood": add("wood", p.name, 54, 15, p.id, centred(p.x, p.y, p.name, "wood", 54, 60)); break;
      case "lake": {
        const size = clamp(Math.sqrt(p.size) * 0.11, 56, 150);
        const width = measure(p.name, "lake", size);
        const fits = width < Math.sqrt(p.size) * 1.1;
        add("lake", p.name, size, 80, p.id, fits ? centred(p.x, p.y, p.name, "lake", size, 40) : around(p.x, p.y, p.name, "lake", size, Math.sqrt(p.size) * 0.42));
        break;
      }
      case "glacier": add("glacier", p.name, clamp(Math.sqrt(p.size) * 0.07, 56, 118), 70, p.id, centred(p.x, p.y, p.name, "glacier", clamp(Math.sqrt(p.size) * 0.07, 56, 118), 70)); break;
      default: break;
    }
  }

  // Names that follow a line.
  const along = (path: Float32Array, text: string, role: Role, size: number, spacing: number, offsets: number[], strides: number): Option[] => {
    const n = path.length / 2, acc = new Float64Array(n);
    for (let i = 1; i < n; i++) acc[i] = acc[i - 1]! + hypot(path[2 * i]! - path[2 * i - 2]!, path[2 * i + 1]! - path[2 * i - 1]!);
    const letters = [...text], widths = letters.map((ch) => measure(ch, role, size) + spacing);
    const width = widths.reduce((a, b) => a + b, 0), total = acc[n - 1]!;
    const out: Option[] = [];
    if (total < width + 80) return out;
    const point = (s: number): [number, number] => {
      let a = 0, b = n - 1;
      while (b - a > 1) { const m = (a + b) >> 1; if (acc[m]! <= s) a = m; else b = m; }
      const t = clamp((s - acc[a]!) / Math.max(1e-6, acc[b]! - acc[a]!), 0, 1);
      return [path[2 * a]! + (path[2 * b]! - path[2 * a]!) * t, path[2 * a + 1]! + (path[2 * b + 1]! - path[2 * a + 1]!) * t];
    };
    for (let k = 0; k <= strides; k++) {
      const start = 40 + ((total - width - 80) * k) / Math.max(1, strides);
      const [ax, ay] = point(start), [bx, by] = point(start + width);
      const forward = bx >= ax;
      for (const off of offsets) {
        const glyphs: Glyph[] = [], boxes: number[][] = [];
        let s = forward ? start : start + width, last = 0, bend = 0, cost = 0;
        letters.forEach((ch, i) => {
          const lw = widths[i]!, dir = forward ? 1 : -1;
          const [x0, y0] = point(s), [x1, y1] = point(s + dir * lw);
          const angle = atan2(y1 - y0, x1 - x0);
          if (i) { let d = Math.abs(angle - last); if (d > 3.1416) d = 6.2832 - d; bend += d * d; }
          last = angle;
          const x = x0 - sin(angle) * -off, y = y0 + cos(angle) * -off;
          glyphs.push({ text: ch, x, y, angle });
          const cx = x + (cos(angle) * lw) / 2 + sin(angle) * size * 0.3, cy = y + (sin(angle) * lw) / 2 - cos(angle) * size * 0.3, half = Math.max(size * 0.42, lw * 0.4);
          const box = [cx - half, cy - half, cx + half, cy + half];
          boxes.push(box);
          cost += ink(box[0]!, box[1]!, box[2]!, box[3]!) + (edge(box) ? 1e3 : 0);
          s += dir * lw;
        });
        out.push({ glyphs, boxes, cost: (2.2 * cost) / letters.length + 7 * bend + 0.9 * (1 - hypot(bx - ax, by - ay) / width) + (off < 0 ? 0.2 : 0) + 0.5 * Math.abs(k / strides - 0.5) });
      }
    }
    return out;
  };
  for (const r of w.rivers) {
    if (!r.name || r.length < (overview ? 6500 : 1100)) continue;
    const flow = r.drains[r.drains.length - 1]!;
    const size = clamp(48 + Math.sqrt(flow) * 4.2, 50, 92) * swell;
    const soft = smooth(r.points, 5);
    const options = along(soft, r.name, "river", size, size * 0.04, [size * 0.32, -size * 0.95], 14);
    add("river", r.name, size, 35 + Math.min(30, flow / 3), -1, options);
    if (r.length > 9000 && !overview) {
      const half = Math.floor(soft.length / 4) * 2;
      add("river", r.name, size, 34, -1, along(soft.slice(half), r.name, "river", size, size * 0.04, [size * 0.32, -size * 0.95], 14));
    }
    if (r.valley && !overview) {
      const wide = smooth(r.points, 60), text = r.valley.toUpperCase(), base = measure(text, "valley", 118);
      const spacing = clamp((r.length * 0.42 - base) / text.length, 16, 130);
      add("valley", text, 118, 66, -1, along(wide, text, "valley", 118, spacing, [330, 210, -300, -420], 8));
    }
  }

  settleJobs(jobs);
  const labels: Label[] = jobs.filter((j) => j.chosen >= 0).map((j) => ({ role: j.role, text: j.text, size: j.size, place: j.place, glyphs: j.options[j.chosen]!.glyphs, boxes: j.options[j.chosen]!.boxes }));
  return overview ? labels : labels.concat(contourNumbers(w, labels, ink, measure));
}

const overlap = (a: number[], b: number[]): boolean => a[0]! < b[2]! && a[2]! > b[0]! && a[1]! < b[3]! && a[3]! > b[1]!;

function settleJobs(jobs: Job[]): void {
  jobs.sort((a, b) => b.weight - a.weight);
  const clash = (option: Option, self: Job): number => {
    let price = 0;
    for (const other of jobs) {
      if (other === self || other.chosen < 0) continue;
      for (const b of other.options[other.chosen]!.boxes) for (const a of option.boxes) if (overlap(a, b)) { price += 6 + other.weight * 0.2; }
    }
    return price;
  };
  const choose = (j: Job): void => {
    let best = -1, price = 6;
    j.options.forEach((o, i) => {
      if (o.cost >= price) return;
      const p = o.cost + clash(o, j);
      if (p < price) { price = p; best = i; }
    });
    j.chosen = best;
  };
  for (let pass = 0; pass < 3; pass++) for (const j of jobs) choose(j);
}

function smooth(p: Float32Array, passes: number): Float32Array {
  let a = p.slice(), n = p.length / 2;
  if (n > 400) { const q: number[] = []; for (let i = 0; i < n; i += 2) q.push(a[2 * i]!, a[2 * i + 1]!); q.push(a[2 * n - 2]!, a[2 * n - 1]!); a = Float32Array.from(q); n = a.length / 2; }
  for (let k = 0; k < passes; k++) {
    const b = a.slice();
    for (let i = 1; i < n - 1; i++) { b[2 * i] = 0.5 * a[2 * i]! + 0.25 * (a[2 * i - 2]! + a[2 * i + 2]!); b[2 * i + 1] = 0.5 * a[2 * i + 1]! + 0.25 * (a[2 * i - 1]! + a[2 * i + 3]!); }
    a = b;
  }
  return a;
}

/** Heights along the index contours, set so that the top of the figures points uphill. */
function contourNumbers(w: World, labels: Label[], ink: ReturnType<typeof inkMap>, measure: Measure): Label[] {
  const out: Label[] = [], size = 42;
  const spots: { x: number; y: number; angle: number; z: number; score: number }[] = [];
  const { nx, ny, h } = w.fine, dx = w.fine.dx, margin = 1300;
  const at = (x: number, y: number): number => h[clamp(Math.floor((y + margin) / dx), 0, ny - 1) * nx + clamp(Math.floor((x + margin) / dx), 0, nx - 1)]!;
  for (const c of w.contours) {
    if (!c.index || c.points.length < 40) continue;
    const p = c.points, m = Math.floor(p.length / 4) * 2, a = Math.max(0, m - 8), b = Math.min(p.length - 2, m + 8);
    const x = p[m]!, y = p[m + 1]!, chord = hypot(p[b]! - p[a]!, p[b + 1]! - p[a + 1]!);
    let length = 0;
    for (let i = a; i < b; i += 2) length += hypot(p[i + 2]! - p[i]!, p[i + 3]! - p[i + 1]!);
    if (x < 200 || y < 200 || x > SHEET_W - 200 || y > SHEET_H - 200 || chord / length < 0.97) continue;
    let angle = atan2(p[b + 1]! - p[a + 1]!, p[b]! - p[a]!);
    const uphill = at(x + sin(angle) * 30, y - cos(angle) * 30) - at(x - sin(angle) * 30, y + cos(angle) * 30);
    if (uphill < 0) angle += 3.141592653589793;
    const cover = ink(x - 50, y - 30, x + 50, y + 30), steep = Math.abs(uphill) / 60;
    if (cover > 0.12 || steep > 0.7) continue;
    spots.push({ x, y, angle, z: c.z, score: smoothstep(0.7, 0.3, steep) + 0.5 * chord / 100 });
  }
  spots.sort((a, b) => b.score - a.score || a.x - b.x);
  for (const s of spots) {
    if (out.length >= 110) break;
    const text = String(s.z), width = measure(text, "contour", size), half = width / 2 + 8;
    const box = [s.x - half, s.y - half * 0.8, s.x + half, s.y + half * 0.8];
    if (out.some((l) => hypot(l.glyphs[0]!.x - s.x, l.glyphs[0]!.y - s.y) < 850) || labels.some((l) => l.boxes.some((b) => overlap(b, box)))) continue;
    const c = cos(s.angle), k = sin(s.angle);
    out.push({ role: "contour", text, size, place: -1, boxes: [box], glyphs: [{ text, angle: s.angle, x: s.x - (c * width) / 2 - k * size * 0.32 * 1, y: s.y - (k * width) / 2 + c * size * 0.32 }] });
  }
  return out;
}
