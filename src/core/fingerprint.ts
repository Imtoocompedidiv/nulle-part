import type { World } from "./world.ts";

/** A short hash of a country: its ground, its ways and its names. Equal on every engine for a given seed. */
export function fingerprint(w: Pick<World, "grid" | "ways" | "places">): string {
  let a = 0x811c9dc5, b = 0x1b873593;
  const eat = (v: number): void => { a = Math.imul(a ^ v, 0x01000193); b = Math.imul(b ^ (v + (a >>> 15)), 0x85ebca6b); };
  const bits = new DataView(new ArrayBuffer(4));
  const real = (v: number): void => { bits.setFloat32(0, v); eat(bits.getInt32(0)); };
  for (const z of w.grid.h) real(z);
  for (const way of w.ways) for (const v of way.points) real(v);
  for (const p of w.places) { real(p.x); real(p.y); for (let i = 0; i < p.name.length; i++) eat(p.name.charCodeAt(i)); }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}
