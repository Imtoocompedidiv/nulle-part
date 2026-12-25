/** The printed margin: neatline, coordinates, title, signs, scale and language inset. */
import type { World } from "../core/world.ts";
import type { Tongue } from "../core/names.ts";
import { SHEET_H, SHEET_W } from "../core/relief.ts";
import type { Words } from "../app/words.ts";
import type { Ctx, View } from "./draw.ts";
import { SANS, SERIF } from "./type.ts";

/** Paper edges in the coordinates of the map. */
export const PAPER = { x: -900, y: -1500, w: SHEET_W + 1800, h: SHEET_H + 3700 };
const INK = "#1b1c1e";
const TINT: Record<Tongue, string> = { fra: "#c9d8e8", gsw: "#ecd9a8", ita: "#d3e2bf", roh: "#e9c7bb" };

export type FrameWorld = Pick<World, "title" | "sheet" | "seed" | "basins" | "tongues">;

export function drawFrame(c: Ctx, w: FrameWorld, t: Words, v: View): void {
  const inside = v.x >= 0 && v.y >= 0 && v.x + v.w <= SHEET_W && v.y + v.h <= SHEET_H;
  if (inside) return;
  c.save();
  // The margin only: the map keeps its own ink.
  c.beginPath();
  c.rect(PAPER.x, PAPER.y, PAPER.w, PAPER.h);
  c.rect(0, 0, SHEET_W, SHEET_H);
  c.clip("evenodd");
  c.fillStyle = "#fdfcf8";
  c.fillRect(PAPER.x, PAPER.y, PAPER.w, PAPER.h);
  c.fillStyle = c.strokeStyle = INK;
  c.textBaseline = "alphabetic";

  c.lineWidth = 5;
  c.strokeRect(-2, -2, SHEET_W + 4, SHEET_H + 4);
  c.lineWidth = 22;
  c.strokeRect(-150, -150, SHEET_W + 300, SHEET_H + 300);
  c.lineWidth = 4;
  c.beginPath();
  const east = 2000 + (w.sheet % 40) * 17, north = 1000 + Math.floor(w.sheet / 40) * 12;
  c.font = `500 78px "${SANS}"`;
  for (let k = 1; k * 1000 < SHEET_W; k++) {
    c.moveTo(k * 1000, -4); c.lineTo(k * 1000, -40); c.moveTo(k * 1000, SHEET_H + 4); c.lineTo(k * 1000, SHEET_H + 40);
    c.textAlign = "center";
    c.fillText(String(east + k), k * 1000, -58); c.fillText(String(east + k), k * 1000, SHEET_H + 112);
  }
  for (let k = 1; k * 1000 < SHEET_H; k++) {
    c.moveTo(-4, k * 1000); c.lineTo(-40, k * 1000); c.moveTo(SHEET_W + 4, k * 1000); c.lineTo(SHEET_W + 40, k * 1000);
    for (const [x, turn] of [[-58, -Math.PI / 2], [SHEET_W + 58, Math.PI / 2]] as const) {
      c.save(); c.translate(x, k * 1000); c.rotate(turn); c.fillText(String(north + 12 - k), 0, 0); c.restore();
    }
  }
  c.stroke();

  c.textAlign = "left";
  c.font = `700 760px "${SERIF}"`;
  c.fillText(w.title, -150, -470);
  c.textAlign = "right";
  c.font = `700 760px "${SANS}"`;
  c.fillText(String(w.sheet), SHEET_W + 150, -470);
  const number = c.measureText(String(w.sheet)).width;
  c.font = `500 210px "${SANS}"`;
  c.fillText(t.scale, SHEET_W + 150 - number - 260, -470);
  c.textAlign = "left";

  const top = SHEET_H + 620;
  scaleBar(c, t, -150, top);
  signs(c, t, 5700, top);
  languages(c, w, t, 13400, top);
  c.font = `400 118px "${SANS}"`;
  wrap(c, t.colophon.replace("{s}", w.seed), -150, SHEET_H + 1560, 4900, 160);
  c.restore();
}

function heading(c: Ctx, text: string, x: number, y: number): void {
  c.fillStyle = INK;
  c.font = `700 170px "${SERIF}"`;
  c.fillText(text, x, y);
}

function scaleBar(c: Ctx, t: Words, x: number, y: number): void {
  c.fillStyle = INK;
  c.font = `500 120px "${SANS}"`;
  c.textAlign = "center";
  for (let k = 0; k <= 4; k++) c.fillText(k === 4 ? "4 km" : String(k), x + 60 + k * 1000, y - 50);
  c.textAlign = "left";
  c.lineWidth = 8;
  c.strokeRect(x + 60, y, 4000, 90);
  for (let k = 0; k < 4; k++) c.fillRect(x + 60 + k * 1000, k % 2 ? y + 45 : y, 1000, 45);
  c.font = `400 140px "${SANS}"`;
  c.fillText(t.equidistance, x + 60, y + 330);
}

function signs(c: Ctx, t: Words, x: number, y: number): void {
  heading(c, t.legend, x, y - 40);
  c.font = `400 140px "${SANS}"`;
  const s = t.signs, columns: (keyof typeof s)[][] = [["road", "lane", "path", "forest"], ["peak", "pass", "hut", "church"], ["rock", "scree", "ice"]];
  columns.forEach((column, i) => column.forEach((k, j) => {
    const u = x + i * 2350, v = y + 230 + j * 260;
    sign(c, k, u, v);
    c.fillStyle = INK;
    c.font = `400 140px "${SANS}"`;
    c.fillText(s[k], u + 620, v + 46);
  }));
}

function sign(c: Ctx, k: keyof Words["signs"], x: number, y: number): void {
  c.save();
  c.translate(x, y);
  c.fillStyle = c.strokeStyle = INK;
  const line = (width: number, color: string): void => { c.lineWidth = width; c.strokeStyle = color; c.beginPath(); c.moveTo(0, 0); c.lineTo(480, 0); c.stroke(); };
  const patch = (fill: string, edge: string): void => { c.fillStyle = fill; c.fillRect(0, -75, 480, 150); c.lineWidth = 7; c.strokeStyle = edge; c.strokeRect(0, -75, 480, 150); };
  switch (k) {
    case "road": line(52, INK); line(36, "#f6cf5b"); break;
    case "lane": line(30, INK); line(16, "#fff"); break;
    case "path": c.setLineDash([66, 24]); line(9, INK); break;
    case "forest": patch("#d3e7ba", "rgba(74,112,52,0.7)"); break;
    case "ice": patch("#e4f1f8", "rgba(70,140,185,0.8)"); c.lineWidth = 7; c.strokeStyle = "rgba(58,132,184,0.8)"; c.beginPath(); for (const q of [-30, 20]) { c.moveTo(20, q); c.quadraticCurveTo(240, q + 40, 460, q); } c.stroke(); break;
    case "scree": c.fillStyle = "rgba(96,84,70,0.9)"; for (let i = 0; i < 90; i++) { const a = (i * 0.754877) % 1, b = (i * 0.56984) % 1; c.beginPath(); c.arc(a * 480, b * 150 - 75, 4 + 5 * ((i * 0.31) % 1), 0, 6.2832); c.fill(); } break;
    case "rock": c.fillStyle = "rgba(66,58,54,0.95)"; for (let i = 0; i < 26; i++) { const u = i * 18.6, l = 70 + 70 * ((i * 0.618) % 1), o = -75 + 24 * ((i * 0.37) % 1); c.beginPath(); c.moveTo(u, o); c.lineTo(u + 9, o); c.lineTo(u + 12, o + l); c.closePath(); c.fill(); } break;
    case "peak": c.translate(240, 0); c.beginPath(); c.moveTo(0, -62); c.lineTo(56, 36); c.lineTo(-56, 36); c.closePath(); c.fill(); break;
    case "pass": c.translate(240, 0); c.lineWidth = 16; c.beginPath(); c.arc(-56, 0, 56, -0.9, 0.9); c.moveTo(56 - 35, -44); c.arc(56, 0, 56, 4.04, 2.24, true); c.stroke(); break;
    case "hut": c.translate(240, 8); c.fillStyle = "#b3202a"; c.beginPath(); c.moveTo(-54, 42); c.lineTo(-54, -12); c.lineTo(0, -62); c.lineTo(54, -12); c.lineTo(54, 42); c.closePath(); c.fill(); break;
    case "church": c.translate(240, 30); c.fillRect(-44, -24, 88, 48); c.lineWidth = 14; c.beginPath(); c.moveTo(0, -20); c.lineTo(0, -120); c.moveTo(-30, -88); c.lineTo(30, -88); c.stroke(); break;
  }
  c.restore();
}

function languages(c: Ctx, w: FrameWorld, t: Words, x: number, y: number): void {
  heading(c, t.languages, x, y - 40);
  const { nx, ny, of } = w.basins, cell = 17, W = nx * cell, H = ny * cell, top = y + 60;
  const seen = new Map<Tongue, number>();
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const tongue = w.tongues[of[j * nx + i]!] ?? "fra";
      seen.set(tongue, (seen.get(tongue) ?? 0) + 1);
      c.fillStyle = TINT[tongue];
      c.fillRect(x + i * cell, top + j * cell, cell + 1, cell + 1);
    }
  }
  c.lineWidth = 7;
  c.strokeStyle = INK;
  c.beginPath();
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = w.tongues[of[j * nx + i]!];
    if (i + 1 < nx && w.tongues[of[j * nx + i + 1]!] !== a) { c.moveTo(x + (i + 1) * cell, top + j * cell); c.lineTo(x + (i + 1) * cell, top + (j + 1) * cell); }
    if (j + 1 < ny && w.tongues[of[(j + 1) * nx + i]!] !== a) { c.moveTo(x + i * cell, top + (j + 1) * cell); c.lineTo(x + (i + 1) * cell, top + (j + 1) * cell); }
  }
  c.stroke();
  c.strokeRect(x, top, W, H);
  c.font = `400 140px "${SANS}"`;
  [...seen].sort((a, b) => b[1] - a[1]).forEach(([tongue], i) => {
    const v = top + 90 + i * 230;
    c.fillStyle = TINT[tongue]; c.fillRect(x + W + 190, v - 70, 200, 120);
    c.lineWidth = 5; c.strokeRect(x + W + 190, v - 70, 200, 120);
    c.fillStyle = INK; c.fillText(t.tongue[tongue], x + W + 460, v + 35);
  });
}

function wrap(c: Ctx, text: string, x: number, y: number, width: number, leading: number): void {
  c.fillStyle = INK;
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (c.measureText(next).width > width && line) { c.fillText(line, x, y); y += leading; line = word; } else line = next;
  }
  c.fillText(line, x, y);
}
