/** Draws any rectangle of the sheet at any scale. Units are metres on the ground; 25 m is 1 mm on paper. */
import type { Strokes } from "../core/details.ts";
import type { Label } from "../core/labels.ts";
import { MARGIN, SHEET_H, SHEET_W } from "../core/relief.ts";
import type { World } from "../core/world.ts";
import { fontOf, STYLE } from "./type.ts";

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export interface View { x: number; y: number; w: number; h: number }

const INK = "#1b1c1e";
const PAPER = "#fdfcf8";

interface Box { x0: number; y0: number; x1: number; y1: number }
const boxOf = (p: Float32Array): Box => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) { const x = p[i]!, y = p[i + 1]!; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return { x0, y0, x1, y1 };
};
const hits = (b: Box, v: View, pad: number): boolean => b.x1 >= v.x - pad && b.x0 <= v.x + v.w + pad && b.y1 >= v.y - pad && b.y0 <= v.y + v.h + pad;

function trace(c: Ctx, p: Float32Array, closed = false): void {
  c.moveTo(p[0]!, p[1]!);
  for (let i = 2; i < p.length; i += 2) c.lineTo(p[i]!, p[i + 1]!);
  if (closed) c.closePath();
}

export class Sheet {
  readonly world: World;
  readonly labels: Label[];
  /** The few names shown when the whole sheet is in sight. */
  readonly overview: Label[];
  private relief: OffscreenCanvas | HTMLCanvasElement;
  private boxes = new Map<Float32Array, Box>();

  constructor(world: World, labels: Label[], overview: Label[], makeCanvas: (w: number, h: number) => OffscreenCanvas | HTMLCanvasElement) {
    this.world = world;
    this.labels = labels;
    this.overview = overview;
    const { nx, ny } = world.fine;
    this.relief = makeCanvas(nx, ny);
    const ctx = this.relief.getContext("2d") as Ctx;
    ctx.putImageData(new ImageData(world.relief as Uint8ClampedArray<ArrayBuffer>, nx, ny), 0, 0);
  }

  private box(p: Float32Array): Box {
    let b = this.boxes.get(p);
    if (!b) { b = boxOf(p); this.boxes.set(p, b); }
    return b;
  }

  /**
   * `scale` is in pixels per metre. The context must already map view.x, view.y to its origin at that scale.
   * `far` generalises: fewer contours, wider roads and rivers, and only the main names.
   */
  drawMap(c: Ctx, v: View, scale: number, far = false): void {
    const w = this.world;
    c.save();
    c.beginPath();
    c.rect(0, 0, SHEET_W, SHEET_H);
    c.clip();
    c.lineJoin = "round";
    c.lineCap = "round";
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = "high";
    c.fillStyle = PAPER;
    c.fillRect(v.x, v.y, v.w, v.h);
    c.drawImage(this.relief, -MARGIN, -MARGIN, w.fine.nx * w.fine.dx, w.fine.ny * w.fine.dx);

    // Forest lets the shading through.
    c.globalCompositeOperation = "multiply";
    c.beginPath();
    for (const p of w.forest) if (hits(this.box(p), v, 5)) trace(c, p, true);
    c.fillStyle = "#cde3b2";
    c.fill("evenodd");
    c.globalCompositeOperation = "source-over";
    c.lineWidth = 2.6;
    c.strokeStyle = "rgba(74,112,52,0.6)";
    c.stroke();

    c.beginPath();
    for (const p of w.ice) if (hits(this.box(p), v, 5)) trace(c, p, true);
    c.fillStyle = "rgba(233,245,251,0.6)";
    c.fill("evenodd");
    c.lineWidth = 3;
    c.strokeStyle = "rgba(70,140,185,0.75)";
    c.stroke();

    const s = w.details.scree;
    c.fillStyle = "rgba(96,84,70,0.8)";
    // Rasterising cost grows faster than path size, so long paths are filled in batches.
    let batch = 0;
    c.beginPath();
    for (let i = 0; i < s.length && !far; i += 3) {
      const x = s[i]!, y = s[i + 1]!;
      if (x < v.x - 4 || y < v.y - 4 || x > v.x + v.w + 4 || y > v.y + v.h + 4) continue;
      const r = s[i + 2]!;
      if (scale < 0.25) c.rect(x - r, y - r, 2 * r, 2 * r);
      else { c.moveTo(x + r, y); c.arc(x, y, r, 0, 6.2832); }
      if (++batch % 256 === 0) { c.fill(); c.beginPath(); }
    }
    c.fill();

    for (const [on, thin, thick] of [[0, "rgba(168,106,48,0.62)", "rgba(156,92,36,0.9)"], [1, "rgba(92,84,78,0.5)", "rgba(70,62,58,0.8)"], [3, "", "rgba(60,52,48,0.85)"], [2, "rgba(58,132,184,0.7)", "rgba(40,112,168,0.95)"]] as const) {
      for (const index of far ? [true] : [false, true]) {
        c.lineWidth = far ? 9 : index ? 4.4 : 2.3;
        c.strokeStyle = index ? thick : thin;
        c.beginPath();
        let count = 0;
        for (const line of w.contours) {
          if (line.on !== on || line.index !== index || !hits(this.box(line.points), v, 4)) continue;
          trace(c, line.points);
          if (++count % 24 === 0) { c.stroke(); c.beginPath(); }
        }
        c.stroke();
      }
    }
    this.strokes(c, w.details.rock, v, far ? "rgba(66,58,54,0.5)" : "rgba(66,58,54,0.88)", true, far ? 2 : 1);
    if (!far) this.strokes(c, w.details.crevasses, v, "rgba(52,126,180,0.85)", false);

    for (const lake of w.lakes) {
      c.beginPath();
      for (const p of lake.outline) if (hits(this.box(p), v, 10)) trace(c, p, true);
      c.fillStyle = "#c4e0f1";
      c.fill("evenodd");
      c.lineWidth = far ? 14 : 4.5;
      c.strokeStyle = "#2c7db4";
      c.stroke();
      c.beginPath();
      for (const b of lake.beds) if (hits(this.box(b.points), v, 5)) trace(c, b.points);
      c.lineWidth = 2;
      c.strokeStyle = "rgba(44,125,180,0.55)";
      c.stroke();
    }
    c.strokeStyle = "#2c7db4";
    for (const r of w.rivers) {
      if (!hits(this.box(r.points), v, 20)) continue;
      // Widen downstream, a run of equal width at a time.
      const n = r.drains.length;
      let i = 0;
      while (i < n - 1) {
        if (r.under[i] && r.under[i + 1]) { i++; continue; }
        const width = riverWidth(r.drains[i]!);
        let j = i + 1;
        while (j < n - 1 && !(r.under[j] && r.under[j + 1]) && Math.abs(riverWidth(r.drains[j]!) - width) < 0.8) j++;
        c.beginPath();
        c.moveTo(r.points[2 * i]!, r.points[2 * i + 1]!);
        for (let k = i + 1; k <= j; k++) c.lineTo(r.points[2 * k]!, r.points[2 * k + 1]!);
        if (far && width < 6) { i = j; continue; }
        c.lineWidth = far ? 4 + width * 1.5 : width;
        c.stroke();
        i = j;
      }
    }

    // Kilometre grid, kept faint.
    c.beginPath();
    for (let x = 1000; x < SHEET_W; x += 1000) if (x > v.x - 5 && x < v.x + v.w + 5) { c.moveTo(x, v.y); c.lineTo(x, v.y + v.h); }
    for (let y = 1000; y < SHEET_H; y += 1000) if (y > v.y - 5 && y < v.y + v.h + 5) { c.moveTo(v.x, y); c.lineTo(v.x + v.w, y); }
    c.lineWidth = 1.6;
    c.strokeStyle = "rgba(27,28,30,0.28)";
    if (!far) c.stroke();

    const ways = (kind: "road" | "lane" | "path"): void => {
      c.beginPath();
      for (const e of w.ways) if (e.kind === kind && hits(this.box(e.points), v, 20)) trace(c, e.points);
    };
    c.lineCap = "butt";
    ways("path");
    c.setLineDash([26, 9]);
    c.lineWidth = 3.4;
    c.strokeStyle = INK;
    if (!far) c.stroke();
    c.setLineDash([]);
    c.lineCap = "round";
    ways("lane");
    if (far) { c.lineWidth = 11; c.strokeStyle = "rgba(27,28,30,0.55)"; c.stroke(); } else {
      c.lineWidth = 11; c.strokeStyle = INK; c.stroke();
      c.lineWidth = 6; c.strokeStyle = "#ffffff"; c.stroke();
    }
    ways("road");
    c.lineWidth = far ? 44 : 21; c.strokeStyle = far ? "#6d5a22" : INK; c.stroke();
    c.lineWidth = far ? 25 : 14.5; c.strokeStyle = "#f6cf5b"; c.stroke();

    c.fillStyle = INK;
    c.beginPath();
    const grow = far ? 0.85 : 0.5;
    for (const b of w.buildings) {
      if (b.x < v.x - 40 || b.y < v.y - 40 || b.x > v.x + v.w + 40 || b.y > v.y + v.h + 40) continue;
      const u = Math.cos(b.angle) * grow, t = Math.sin(b.angle) * grow;
      const ax = u * b.w, ay = t * b.w, bx = -t * b.h, by = u * b.h;
      c.moveTo(b.x + ax + bx, b.y + ay + by); c.lineTo(b.x - ax + bx, b.y - ay + by); c.lineTo(b.x - ax - bx, b.y - ay - by); c.lineTo(b.x + ax - bx, b.y + ay - by); c.closePath();
      if (b.church) { c.moveTo(b.x + ax + 9, b.y + ay); c.arc(b.x + ax, b.y + ay, 9, 0, 6.2832); }
    }
    c.fill();
    c.beginPath();
    if (!far) for (const b of w.buildings) if (b.church) { c.moveTo(b.x, b.y - 12); c.lineTo(b.x, b.y - 42); c.moveTo(b.x - 9, b.y - 32); c.lineTo(b.x + 9, b.y - 32); }
    c.lineWidth = 4;
    c.strokeStyle = INK;
    c.stroke();

    if (far) for (const l of this.overview) {
      const p = w.places[l.place];
      if (p?.kind !== "peak") continue;
      c.beginPath(); c.moveTo(p.x, p.y - 44); c.lineTo(p.x + 39, p.y + 24); c.lineTo(p.x - 39, p.y + 24); c.closePath(); c.fill();
    } else for (const p of w.places) {
      if (p.x < v.x - 60 || p.y < v.y - 60 || p.x > v.x + v.w + 60 || p.y > v.y + v.h + 60) continue;
      c.fillStyle = INK;
      c.beginPath();
      if (p.kind === "peak" && p.rank > 62) { c.moveTo(p.x, p.y - 15); c.lineTo(p.x + 13, p.y + 8); c.lineTo(p.x - 13, p.y + 8); c.closePath(); c.fill(); }
      else if (p.kind === "peak") { c.arc(p.x, p.y, 6, 0, 6.2832); c.fill(); }
      else if (p.kind === "pass") {
        c.lineWidth = 4;
        c.arc(p.x - 13, p.y, 13, -0.9, 0.9); c.moveTo(p.x + 13 - 8, p.y - 10); c.arc(p.x + 13, p.y, 13, 4.04, 2.24, true); c.stroke();
      } else if (p.kind === "hut") {
        c.fillStyle = "#b3202a";
        c.moveTo(p.x - 13, p.y + 10); c.lineTo(p.x - 13, p.y - 3); c.lineTo(p.x, p.y - 15); c.lineTo(p.x + 13, p.y - 3); c.lineTo(p.x + 13, p.y + 10); c.closePath(); c.fill();
      }
    }
    this.lettering(c, v, far ? this.overview : this.labels);
    c.restore();
  }

  private strokes(c: Ctx, s: Strokes, v: View, ink: string, taper: boolean, every = 1): void {
    c.strokeStyle = ink;
    c.fillStyle = ink;
    c.beginPath();
    let batch = 0;
    const { points: p, starts, widths } = s;
    for (let i = 0; i < widths.length; i += every) {
      const a = starts[i]!, b = starts[i + 1]!;
      const x = p[2 * a]!, y = p[2 * a + 1]!;
      if (x < v.x - 90 || y < v.y - 90 || x > v.x + v.w + 90 || y > v.y + v.h + 90) continue;
      const w = widths[i]! / 2, n = b - a;
      // A closed sliver: down one side, back up the other.
      const side = (k: number, sign: number): void => {
        const j = a + k, q = Math.max(a, j - 1), r = Math.min(b - 1, j + 1);
        const dx = p[2 * r]! - p[2 * q]!, dy = p[2 * r + 1]! - p[2 * q + 1]!, l = Math.sqrt(dx * dx + dy * dy) || 1;
        const t = k / (n - 1), half = w * (taper ? 1.05 - 0.85 * t : 1 - Math.abs(2 * t - 1) * 0.75);
        const X = p[2 * j]! - (dy / l) * half * sign, Y = p[2 * j + 1]! + (dx / l) * half * sign;
        if (k === 0 && sign === 1) c.moveTo(X, Y); else c.lineTo(X, Y);
      };
      for (let k = 0; k < n; k++) side(k, 1);
      for (let k = n - 1; k >= 0; k--) side(k, -1);
      c.closePath();
      if (++batch % 128 === 0) { c.fill(); c.beginPath(); }
    }
    c.fill();
  }

  private lettering(c: Ctx, v: View, labels: Label[]): void {
    c.textBaseline = "alphabetic";
    c.textAlign = "left";
    const shown = labels.filter((l) => l.boxes.some((b) => b[2]! >= v.x - 40 && b[0]! <= v.x + v.w + 40 && b[3]! >= v.y - 40 && b[1]! <= v.y + v.h + 40));
    for (const halo of [true, false]) {
      for (const l of shown) {
        const st = STYLE[l.role];
        if (halo && !st.halo) continue;
        c.font = fontOf(l.role, l.size);
        c.fillStyle = st.ink;
        c.strokeStyle = l.role === "contour" ? "rgba(250,247,238,0.92)" : "rgba(253,252,248,0.78)";
        c.lineWidth = l.size * st.halo;
        for (const g of l.glyphs) {
          c.save();
          c.translate(g.x, g.y);
          if (g.angle) c.rotate(g.angle);
          if (halo) c.strokeText(g.text, 0, 0); else c.fillText(g.text, 0, 0);
          c.restore();
        }
      }
    }
  }
}

/** Drawn width in metres of a stream draining `km2`. */
export const riverWidth = (km2: number): number => Math.min(34, 2.6 + 2.1 * Math.sqrt(km2));
