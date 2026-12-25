import type { Role } from "../core/labels.ts";

export const SANS = "Alegreya Sans", SERIF = "Alegreya";

interface Style { font: string; weight: number; italic: boolean; ink: string; halo: number }

const BLACK = "#1b1c1e", BLUE = "#175f93";
export const STYLE: Record<Role, Style> = {
  town: { font: SANS, weight: 700, italic: false, ink: BLACK, halo: 0.16 },
  village: { font: SANS, weight: 700, italic: false, ink: BLACK, halo: 0.16 },
  hamlet: { font: SANS, weight: 500, italic: false, ink: BLACK, halo: 0.18 },
  farm: { font: SANS, weight: 400, italic: false, ink: BLACK, halo: 0.18 },
  hut: { font: SANS, weight: 500, italic: false, ink: BLACK, halo: 0.2 },
  peak: { font: SANS, weight: 500, italic: true, ink: BLACK, halo: 0.2 },
  spot: { font: SANS, weight: 400, italic: false, ink: BLACK, halo: 0.2 },
  pass: { font: SANS, weight: 400, italic: true, ink: BLACK, halo: 0.2 },
  alp: { font: SANS, weight: 400, italic: true, ink: "#2b2a28", halo: 0.18 },
  wood: { font: SANS, weight: 400, italic: true, ink: "#2c4a1d", halo: 0.16 },
  lake: { font: SERIF, weight: 500, italic: true, ink: BLUE, halo: 0 },
  glacier: { font: SERIF, weight: 500, italic: true, ink: BLUE, halo: 0.16 },
  river: { font: SERIF, weight: 500, italic: true, ink: BLUE, halo: 0.16 },
  valley: { font: SERIF, weight: 500, italic: true, ink: "#33312e", halo: 0.1 },
  contour: { font: SANS, weight: 500, italic: false, ink: "#96602c", halo: 0.3 },
};

export const fontOf = (role: Role, size: number): string => {
  const s = STYLE[role];
  return `${s.italic ? "italic " : ""}${s.weight} ${size}px "${s.font}"`;
};

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Text widths in metres, from a canvas set at a comfortable size. */
export function makeMeasure(ctx: Ctx): (text: string, role: Role, size: number) => number {
  const cache = new Map<string, number>();
  return (text, role, size) => {
    const key = role + text;
    let w = cache.get(key);
    if (w === undefined) { ctx.font = fontOf(role, 100); w = ctx.measureText(text).width / 100; cache.set(key, w); }
    return w * size;
  };
}

export async function loadFonts(base: string, into: FontFaceSet): Promise<void> {
  const faces: [string, string, string, string][] = [
    [SANS, "400", "normal", "sans-400"], [SANS, "500", "normal", "sans-500"], [SANS, "700", "normal", "sans-700"],
    [SANS, "400", "italic", "sans-400i"], [SANS, "500", "italic", "sans-500i"],
    [SERIF, "500", "italic", "serif-500i"], [SERIF, "400", "normal", "serif-400"], [SERIF, "700", "normal", "serif-700"],
  ];
  await Promise.all(faces.map(async ([family, weight, style, file]) => {
    const face = new FontFace(family, `url(${base}fonts/${file}.woff2)`, { weight, style });
    into.add(await face.load());
  }));
}
