import { placeLabels } from "../core/labels.ts";
import { SHEET_H, SHEET_W } from "../core/relief.ts";
import { buildWorld, type World } from "../core/world.ts";
import { Sheet } from "../render/draw.ts";
import { drawFrame, PAPER } from "../render/frame.ts";
import { loadFonts, makeMeasure, SANS, SERIF } from "../render/type.ts";
import { WORDS, type Lang } from "./words.ts";

declare const self: DedicatedWorkerGlobalScope;

/** What the page keeps of a world: enough to walk in it and to list its places. */
export type LightWorld = Pick<World, "seed" | "title" | "sheet" | "climate" | "grid" | "ways" | "places" | "tongues" | "basins">;
export type ToWorker =
  | { kind: "build"; seed: string }
  | { kind: "tile"; key: string; size: number; scale: number; x: number; y: number; lang: Lang; build: number; far: boolean }
  | { kind: "export"; scale: number; lang: Lang; far: boolean }
  | { kind: "strip"; width: number; height: number; note: string; type: string };
export type FromWorker =
  | { kind: "progress"; stage: string; fraction: number; frame: Float32Array | null; nx: number; ny: number }
  | { kind: "ready"; world: LightWorld; ms: number; build: number }
  | { kind: "failed"; message: string }
  | { kind: "tile"; key: string; build: number; image: ImageBitmap }
  | { kind: "exported"; blob: Blob };

let sheet: Sheet | null = null;
let build = 0;
const fonts = loadFonts(import.meta.env.BASE_URL, self.fonts);
const send = (m: FromWorker, transfer: Transferable[] = []): void => self.postMessage(m, transfer);

function paint(size: [number, number], x: number, y: number, scale: number, lang: Lang, far: boolean): OffscreenCanvas {
  const canvas = new OffscreenCanvas(...size), c = canvas.getContext("2d")!;
  const view = { x, y, w: size[0] / scale, h: size[1] / scale };
  c.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
  if (x < SHEET_W && y < SHEET_H && x + view.w > 0 && y + view.h > 0) sheet!.drawMap(c, view, scale, far);
  drawFrame(c, sheet!.world, WORDS[lang], view);
  return canvas;
}

/** The full width of the sheet, as tall as asked, with its title on a plate. */
function strip(width: number, height: number, note: string): OffscreenCanvas {
  const { world } = sheet!, scale = width / SHEET_W, tall = height / scale;
  const town = world.places.find((p) => p.kind === "town");
  const y = Math.min(SHEET_H - tall, Math.max(0, (town?.y ?? SHEET_H / 2) - tall / 2));
  const canvas = paint([width, height], 0, y, scale, "en", true), c = canvas.getContext("2d")!;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.textBaseline = "alphabetic";
  c.font = `700 76px "${SERIF}"`;
  const title = c.measureText(world.title).width;
  c.font = `500 32px "${SANS}"`;
  const w = 72 + title + 34 + c.measureText(note).width, h = 112, x = 0, top = town && town.y - y < tall * 0.75 ? height - h : 0;
  c.fillStyle = "#fdfcf8";
  c.fillRect(x, top, w, h);
  c.fillStyle = "#1b1c1e";
  c.fillText(note, 36 + title + 34, top + 76);
  c.font = `700 76px "${SERIF}"`;
  c.fillText(world.title, 36, top + 76);
  c.lineWidth = 6;
  c.strokeStyle = "#1b1c1e";
  c.strokeRect(x, top, w, h);
  c.strokeRect(3, 3, width - 6, height - 6);
  return canvas;
}

self.onmessage = async (event: MessageEvent<ToWorker>) => {
  const m = event.data;
  if (m.kind === "build") {
    try {
      const t0 = performance.now();
      const world = buildWorld(m.seed, (stage, fraction, h, nx = 0, ny = 0) => {
        const frame = h ? Float32Array.from(h) : null;
        send({ kind: "progress", stage, fraction, frame, nx, ny }, frame ? [frame.buffer] : []);
      });
      await fonts;
      const measure = makeMeasure(new OffscreenCanvas(8, 8).getContext("2d")!);
      sheet = new Sheet(world, placeLabels(world, measure), placeLabels(world, measure, true), (w, h) => new OffscreenCanvas(w, h));
      const { seed, title, sheet: number, climate, grid, ways, places, tongues, basins } = world;
      send({ kind: "ready", build: ++build, ms: performance.now() - t0, world: { seed, title, sheet: number, climate, grid, ways, places, tongues, basins } });
    } catch (error) {
      send({ kind: "failed", message: String(error instanceof Error ? error.stack : error) });
    }
  } else if (m.kind === "tile" && sheet && m.build === build) {
    const image = paint([m.size, m.size], m.x, m.y, m.scale, m.lang, m.far).transferToImageBitmap();
    send({ kind: "tile", key: m.key, build, image }, [image]);
  } else if (m.kind === "strip" && sheet) {
    send({ kind: "exported", blob: await strip(m.width, m.height, m.note).convertToBlob({ type: m.type, quality: 0.9 }) });
  } else if (m.kind === "export" && sheet) {
    const canvas = paint([Math.round(PAPER.w * m.scale), Math.round(PAPER.h * m.scale)], PAPER.x, PAPER.y, m.scale, m.lang, m.far);
    send({ kind: "exported", blob: await canvas.convertToBlob({ type: "image/png" }) });
  }
};
