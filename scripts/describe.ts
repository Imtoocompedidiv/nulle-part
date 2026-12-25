import { buildWorld } from "../src/core/world.ts";
const seed = process.argv[2] ?? "1";
let last = "", at = performance.now(); const t0 = at;
const w = buildWorld(seed, (s) => { if (s !== last) { const t = performance.now(); if (last) process.stdout.write(`${last} ${Math.round(t - at)}  `); last = s; at = t; } });
console.log(`${last} ${Math.round(performance.now() - at)} | total ${Math.round(performance.now() - t0)} ms`);
console.log(w.title, w.sheet, w.tongues.join(" "), "contours", w.contours.length, "pts", w.contours.reduce((a, c) => a + c.points.length / 2, 0), "rivers", w.rivers.length, "ways", w.ways.length, "buildings", w.buildings.length);
const kinds = [...new Set(w.places.map((p) => p.kind))];
for (const k of kinds) console.log(k.padEnd(8), w.places.filter((p) => p.kind === k).slice(0, 9).map((p) => `${p.name} (${Math.round(p.z)})`).join(", "));
console.log("rivers  ", w.rivers.filter((r) => r.name).slice(0, 9).map((r) => r.name).join(", "));
