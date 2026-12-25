/** The table on which the sheet lies: panning, zooming, and a cache of tiles drawn by the worker. */
import { SHEET_H, SHEET_W, MARGIN } from "../core/relief.ts";
import { PAPER } from "../render/frame.ts";
import type { Lang } from "./words.ts";

const TILE = 512;
const KEEP = 110;
const MOST = 1.6;

export interface Overlay { x: number; y: number; route: Float32Array | null }

export class Table {
  readonly canvas: HTMLCanvasElement;
  /** Map metres at the centre of the canvas, and pixels per metre. */
  x = SHEET_W / 2;
  y = SHEET_H / 2;
  scale = 0.05;
  lang: Lang = "fr";
  overlay: Overlay | null = null;
  onMove: () => void = () => {};
  onPoint: (x: number, y: number) => void = () => {};
  onHover: (x: number, y: number) => void = () => {};
  private ctx: CanvasRenderingContext2D;
  private tiles = new Map<string, { image: ImageBitmap | null; used: number }>();
  /** Tile scales in device pixels per metre, half an octave apart. The first fits the opening view exactly. */
  private levels: number[] = [];
  private asked = 0;
  private build = 0;
  private request: (t: { key: string; x: number; y: number; scale: number; size: number; build: number; lang: Lang; far: boolean }) => void;
  private draft: HTMLCanvasElement | null = null;
  private dirty = false;
  private flight = 0;
  private clock = 0;

  constructor(canvas: HTMLCanvasElement, request: Table["request"]) {
    this.canvas = canvas;
    this.request = request;
    this.ctx = canvas.getContext("2d")!;
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.listen();
    this.resize();
  }

  private resize(): void {
    const r = this.canvas.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round(r.width * d));
    this.canvas.height = Math.max(1, Math.round(r.height * d));
    const levels: number[] = [];
    for (let s = this.home; levels.length === 0 || s < MOST * 1.3; s *= Math.SQRT2) levels.push(s * d);
    if (levels[0] !== this.levels[0]) { this.levels = levels; this.forget(); }
    this.clampView();
    this.redraw();
  }

  get ratio(): number { return this.canvas.width / Math.max(1, this.canvas.getBoundingClientRect().width); }
  private get least(): number { return 0.94 * Math.min(this.canvas.width / PAPER.w, this.canvas.height / PAPER.h) / this.ratio; }

  /** Opening scale: the whole sheet, or its full height where that would be too small to read. */
  private get home(): number { const c = this.canvas; return c.width < 0.8 * c.height ? (0.98 * c.height) / this.ratio / PAPER.h : this.least; }

  private clampView(): void {
    this.scale = Math.min(MOST, Math.max(this.least, this.scale));
    this.x = Math.min(PAPER.x + PAPER.w, Math.max(PAPER.x, this.x));
    this.y = Math.min(PAPER.y + PAPER.h, Math.max(PAPER.y, this.y));
  }

  /** Back to the opening view, centred on `x` where the sheet is wider than the screen. */
  open(x = SHEET_W / 2): void { this.fit(); if (this.home > this.least) { this.scale = this.home; this.x = x; this.redraw(); } }

  fit(): void { cancelAnimationFrame(this.flight); this.scale = this.least; this.x = PAPER.x + PAPER.w / 2; this.y = PAPER.y + PAPER.h / 2; this.redraw(); }

  zoom(factor: number, cx = this.canvas.clientWidth / 2, cy = this.canvas.clientHeight / 2): void {
    const [mx, my] = this.toMap(cx, cy), before = this.scale;
    this.scale *= factor;
    this.clampView();
    if (this.scale !== before) { this.x = mx - (cx - this.canvas.clientWidth / 2) / this.scale; this.y = my - (cy - this.canvas.clientHeight / 2) / this.scale; }
    this.clampView();
    this.redraw();
  }

  pan(dx: number, dy: number): void { this.x -= dx / this.scale; this.y -= dy / this.scale; this.clampView(); this.redraw(); }

  /** Settles on the scale of a tile level, so that the lettering stays sharp. */
  flyTo(x: number, y: number, about = Math.max(this.scale, 0.34)): void {
    const scale = Math.min(MOST, (this.levels.find((l) => l / this.ratio >= about * 0.99) ?? about) / this.ratio);
    cancelAnimationFrame(this.flight);
    const from = { x: this.x, y: this.y, s: this.scale };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { this.x = x; this.y = y; this.scale = scale; this.clampView(); this.redraw(); return; }
    const t0 = performance.now(), length = 650;
    const frame = (now: number): void => {
      const t = Math.min(1, (now - t0) / length), e = t * t * (3 - 2 * t);
      this.scale = from.s * Math.pow(scale / from.s, e);
      this.x = from.x + (x - from.x) * e; this.y = from.y + (y - from.y) * e;
      this.clampView(); this.redraw();
      if (t < 1) this.flight = requestAnimationFrame(frame);
    };
    this.flight = requestAnimationFrame(frame);
  }

  toMap(cx: number, cy: number): [number, number] { return [this.x + (cx - this.canvas.clientWidth / 2) / this.scale, this.y + (cy - this.canvas.clientHeight / 2) / this.scale]; }
  toScreen(x: number, y: number): [number, number] { return [(x - this.x) * this.scale + this.canvas.clientWidth / 2, (y - this.y) * this.scale + this.canvas.clientHeight / 2]; }

  /** Shows the ground while it is being made. */
  showDraft(h: Float32Array, nx: number, ny: number): void {
    const image = new ImageData(nx, ny), d = image.data, dx = (SHEET_W + 2 * MARGIN) / nx;
    for (let y = 0, c = 0; y < ny; y++) for (let x = 0; x < nx; x++, c++) {
      const l = x ? c - 1 : c, r = x < nx - 1 ? c + 1 : c, u = y ? c - nx : c, b = y < ny - 1 ? c + nx : c;
      const gx = (h[r]! - h[l]!) / (2 * dx), gy = (h[b]! - h[u]!) / (2 * dx);
      const s = Math.max(0, (0.5 * gx + 0.5 * gy + 0.7071) / Math.sqrt(1 + gx * gx + gy * gy));
      const v = Math.min(1, s / 0.9);
      d[4 * c] = 84 + 169 * v; d[4 * c + 1] = 92 + 160 * v; d[4 * c + 2] = 112 + 132 * v; d[4 * c + 3] = 255;
    }
    this.draft ??= document.createElement("canvas");
    this.draft.width = nx; this.draft.height = ny;
    this.draft.getContext("2d")!.putImageData(image, 0, 0);
    this.redraw();
  }

  begin(): void { this.forget(); this.build = -1; this.overlay = null; this.open(); }
  finish(build: number, x: number): void { this.build = build; this.draft = null; if (Math.abs(this.scale - this.home) < 1e-6) this.open(x); this.redraw(); }
  relabel(lang: Lang): void { this.lang = lang; this.forget(); this.redraw(); }
  private forget(): void { for (const t of this.tiles.values()) t.image?.close(); this.tiles.clear(); this.asked = 0; }

  accept(key: string, build: number, image: ImageBitmap): void {
    const slot = this.tiles.get(key);
    if (build !== this.build || !slot || !key.endsWith(this.lang)) { image.close(); return; }
    this.asked = Math.max(0, this.asked - 1);
    slot.image = image;
    this.redraw();
  }

  redraw(): void {
    if (this.dirty) return;
    this.dirty = true;
    requestAnimationFrame(() => { this.dirty = false; this.paint(); this.onMove(); });
  }

  /** True once every tile of the current view has arrived. */
  get settled(): boolean { return this.build > 0 && this.asked === 0; }

  private paint(): void {
    const c = this.ctx, W = this.canvas.width, H = this.canvas.height, d = this.ratio, s = this.scale * d;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = "#c9cdc6";
    c.fillRect(0, 0, W, H);
    const ox = W / 2 - this.x * s, oy = H / 2 - this.y * s;
    c.setTransform(s, 0, 0, s, ox, oy);
    c.fillStyle = "rgba(40,44,40,0.22)";
    c.fillRect(PAPER.x + 60, PAPER.y + 90, PAPER.w, PAPER.h);
    c.fillStyle = "#fdfcf8";
    c.fillRect(PAPER.x, PAPER.y, PAPER.w, PAPER.h);
    if (this.build < 0 && this.draft) {
      c.save();
      c.beginPath(); c.rect(0, 0, SHEET_W, SHEET_H); c.clip();
      c.imageSmoothingQuality = "high";
      c.drawImage(this.draft, -MARGIN, -MARGIN, SHEET_W + 2 * MARGIN, SHEET_H + 2 * MARGIN);
      c.restore();
      c.lineWidth = 22; c.strokeStyle = "#1b1c1e"; c.strokeRect(-150, -150, SHEET_W + 300, SHEET_H + 300);
      return;
    }
    if (this.build <= 0) return;
    const levels = this.levels;
    let level = levels.findIndex((l) => l >= s * 0.98);
    if (level < 0) level = levels.length - 1;
    const x0 = Math.max(PAPER.x, this.x - W / 2 / s), x1 = Math.min(PAPER.x + PAPER.w, this.x + W / 2 / s), y0 = Math.max(PAPER.y, this.y - H / 2 / s), y1 = Math.min(PAPER.y + PAPER.h, this.y + H / 2 / s);
    this.clock++;
    const missing: { key: string; i: number; j: number; far: number }[] = [];
    for (let k = 0; k <= level; k++) {
      const span = TILE / levels[k]!;
      for (let j = Math.floor((y0 - PAPER.y) / span); j * span + PAPER.y < y1; j++) for (let i = Math.floor((x0 - PAPER.x) / span); i * span + PAPER.x < x1; i++) {
        const key = `${k}/${i}/${j}/${this.lang}`, slot = this.tiles.get(key), x = PAPER.x + i * span, y = PAPER.y + j * span;
        if (slot) slot.used = this.clock;
        if (slot?.image) {
          // Whole device pixels, so that no seam shows between tiles.
          const u = Math.round(ox + x * s), v = Math.round(oy + y * s), u1 = Math.round(ox + (x + span) * s), v1 = Math.round(oy + (y + span) * s);
          c.setTransform(1, 0, 0, 1, 0, 0);
          c.save();
          c.beginPath(); c.rect(ox + PAPER.x * s, oy + PAPER.y * s, PAPER.w * s, PAPER.h * s); c.clip();
          c.imageSmoothingQuality = "high";
          c.drawImage(slot.image, u, v, u1 - u, v1 - v);
          c.restore();
        } else if (!slot && (k === level || k === 0)) missing.push({ key, i, j, far: Math.hypot(x + span / 2 - this.x, y + span / 2 - this.y) + (k === 0 ? -1e6 : 0) });
      }
    }
    missing.sort((a, b) => a.far - b.far);
    for (const m of missing) {
      if (this.asked >= 3) break;
      const k = Number(m.key.split("/")[0]), span = TILE / levels[k]!;
      this.tiles.set(m.key, { image: null, used: this.clock });
      this.asked++;
      this.request({ key: m.key, x: PAPER.x + m.i * span, y: PAPER.y + m.j * span, scale: levels[k]!, size: TILE, build: this.build, lang: this.lang, far: levels[k]! / d < 0.1 });
    }
    if (this.tiles.size > KEEP) for (const [key, t] of [...this.tiles].sort((a, b) => a[1].used - b[1].used).slice(0, this.tiles.size - KEEP)) if (t.image && t.used < this.clock) { t.image.close(); this.tiles.delete(key); }
    this.paintOverlay(c, s, ox, oy);
  }

  private paintOverlay(c: CanvasRenderingContext2D, s: number, ox: number, oy: number): void {
    const o = this.overlay;
    if (!o) return;
    c.setTransform(s, 0, 0, s, ox, oy);
    const px = this.ratio / s;
    if (o.route) {
      c.beginPath();
      c.moveTo(o.route[0]!, o.route[1]!);
      for (let i = 2; i < o.route.length; i += 2) c.lineTo(o.route[i]!, o.route[i + 1]!);
      c.lineJoin = c.lineCap = "round";
      c.lineWidth = 8 * px; c.strokeStyle = "rgba(255,255,255,0.85)"; c.stroke();
      c.lineWidth = 4 * px; c.strokeStyle = "#c4161c"; c.stroke();
    }
    c.beginPath(); c.arc(o.x, o.y, 6 * px, 0, 6.2832);
    c.fillStyle = "#c4161c"; c.fill(); c.lineWidth = 2 * px; c.strokeStyle = "#fff"; c.stroke();
  }

  private listen(): void {
    const el = this.canvas, held = new Map<number, { x: number; y: number }>();
    let travelled = 0, spread = 0;
    const local = (e: { clientX: number; clientY: number }): [number, number] => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    el.addEventListener("pointerdown", (e) => { el.setPointerCapture(e.pointerId); held.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (held.size === 1) travelled = 0; spread = 0; cancelAnimationFrame(this.flight); });
    el.addEventListener("pointermove", (e) => {
      const p = held.get(e.pointerId);
      if (!p) { const [x, y] = local(e); this.onHover(...this.toMap(x, y)); return; }
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      travelled += Math.abs(dx) + Math.abs(dy);
      p.x = e.clientX; p.y = e.clientY;
      if (held.size === 1) { if (travelled > 4) { el.classList.add("held"); this.pan(dx, dy); } } else {
        const [a, b] = [...held.values()] as [{ x: number; y: number }, { x: number; y: number }];
        const now = Math.hypot(a.x - b.x, a.y - b.y), [cx, cy] = local({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
        this.pan(dx / 2, dy / 2);
        if (spread) this.zoom(now / spread, cx, cy);
        spread = now;
      }
    });
    const release = (e: PointerEvent): void => {
      if (!held.delete(e.pointerId)) return;
      spread = 0;
      if (held.size === 0) { el.classList.remove("held"); if (travelled <= 4 && e.type === "pointerup") { const [x, y] = local(e); this.onPoint(...this.toMap(x, y)); } }
    };
    el.addEventListener("pointerup", release);
    el.addEventListener("pointercancel", release);
    el.addEventListener("wheel", (e) => { e.preventDefault(); cancelAnimationFrame(this.flight); const [x, y] = local(e); this.zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0016)), x, y); }, { passive: false });
    el.addEventListener("keydown", (e) => {
      const step = 90;
      const act: Record<string, () => void> = {
        ArrowLeft: () => this.pan(step, 0), ArrowRight: () => this.pan(-step, 0), ArrowUp: () => this.pan(0, step), ArrowDown: () => this.pan(0, -step),
        "+": () => this.zoom(Math.SQRT2), "=": () => this.zoom(Math.SQRT2), "-": () => this.zoom(Math.SQRT1_2), "0": () => this.fit(), Enter: () => this.onPoint(this.x, this.y),
      };
      if (act[e.key] && !e.ctrlKey && !e.metaKey) { e.preventDefault(); act[e.key]!(); }
    });
  }
}
