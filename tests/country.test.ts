/** What must hold in any country, checked on the one grown from the seed given by SEED (42 by default). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fingerprint } from "../src/core/fingerprint.ts";
import { placeLabels } from "../src/core/labels.ts";
import { MARGIN, makeGround } from "../src/core/relief.ts";
import { Walker } from "../src/core/walk.ts";
import { buildWorld } from "../src/core/world.ts";

const seed = process.env.SEED ?? "42";
const world = buildWorld(seed);
const expected = JSON.parse(readFileSync(new URL("./fingerprints.json", import.meta.url), "utf8")) as Record<string, string>;

const median = (v: number[]): number => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]!; };
/** Slope of the least-squares line through the points. */
const fit = (x: number[], y: number[]): number => {
  const mx = x.reduce((a, b) => a + b, 0) / x.length, my = y.reduce((a, b) => a + b, 0) / y.length;
  return x.reduce((s, v, i) => s + (v - mx) * (y[i]! - my), 0) / x.reduce((s, v) => s + (v - mx) ** 2, 0);
};
const at = (h: ArrayLike<number>, nx: number, dx: number, x: number, y: number): number => {
  const gx = (x + MARGIN) / dx - 0.5, gy = (y + MARGIN) / dx - 0.5, i = Math.floor(gx), j = Math.floor(gy), u = gx - i, v = gy - j, c = j * nx + i;
  return (h[c]! * (1 - u) + h[c + 1]! * u) * (1 - v) + (h[c + nx]! * (1 - u) + h[c + nx + 1]! * u) * v;
};

test("the seed gives the country it always gave", { skip: !(seed in expected) && "no fingerprint on record for this seed" }, () => {
  assert.equal(fingerprint(world), expected[seed], `seed ${seed} no longer gives the same country`);
});

test("the ground obeys the laws of river networks", (t) => {
  const g = makeGround(seed), { nx, ny, drainage: d } = g, n = nx * ny;
  for (let c = 0; c < n; c++) {
    const r = d.receiver[c]!;
    if (r >= 0) assert.ok(d.level[r]! < d.level[c]!, `cell ${c} does not drain downhill`);
  }
  // Flint's law: slope falls as a power of drained area, with an exponent near 0.5.
  const bins: number[][] = Array.from({ length: 12 }, () => []);
  const from = Math.log10(2e5), to = Math.log10(3e7);
  for (let c = 0; c < n; c++) {
    let far = c;
    for (let k = 0; k < 8 && far >= 0; k++) far = d.receiver[far]!;
    if (far < 0 || g.lakeOf[c] || g.lakeOf[far]) continue;
    const b = Math.floor((12 * (Math.log10(d.area[c]!) - from)) / (to - from));
    if (b < 0 || b >= 12) continue;
    let run = 0;
    for (let q = c; q !== far; q = d.receiver[q]!) run += d.span(q, d.receiver[q]!);
    bins[b]!.push((d.level[c]! - d.level[far]!) / run);
  }
  const used = bins.map((b, i) => [i, b] as const).filter(([, b]) => b.length > 40);
  const concavity = -fit(used.map(([i]) => from + ((i + 0.5) * (to - from)) / 12), used.map(([, b]) => Math.log10(median(b))));
  // Hack's law: the longest stream grows as a power of basin area. Nature gives 0.5 to 0.6, this model a little less.
  const length = new Float64Array(n);
  for (let k = n - 1; k >= 0; k--) { const c = d.order[k]!, r = d.receiver[c]!; if (r >= 0) length[r] = Math.max(length[r]!, length[c]! + d.span(c, r)); }
  const xs: number[] = [], ys: number[] = [];
  for (let c = 0; c < n; c++) { const r = d.receiver[c]!; if (r >= 0 && d.area[c]! > 2e5 && d.area[r]! > 2 * d.area[c]!) { xs.push(Math.log10(d.area[c]!)); ys.push(Math.log10(length[c]!)); } }
  const hack = fit(xs, ys);
  t.diagnostic(`concavity ${concavity.toFixed(2)}, Hack exponent ${hack.toFixed(2)} over ${xs.length} basins`);
  assert.ok(concavity > 0.3 && concavity < 0.8, `concavity ${concavity}`);
  assert.ok(hack > 0.4 && hack < 0.7, `Hack exponent ${hack}`);
});

test("rivers run downhill and join rivers that exist", () => {
  const { nx, h, lakeOf } = world.grid;
  for (const r of world.rivers) {
    assert.ok(r.into < world.rivers.length && r.into !== r.id);
    for (let i = 1; i < r.drains.length; i++) assert.ok(r.drains[i]! >= r.drains[i - 1]!, `${r.name} loses water`);
    // Lake beds are part of the ground, so only the stretches in the open are compared.
    const open = [...r.cells].filter((c) => !lakeOf[c]).map((c) => h[c]!);
    if (open.length > 1) assert.ok(open[open.length - 1]! <= open[0]! + 1, `river ${r.id} ${r.name} ends higher than it starts`);
    assert.ok(r.cells.every((c) => c >= 0 && c < nx * world.grid.ny));
  }
});

test("contours lie at their height", (t) => {
  const { nx, dx, h } = world.fine, off: number[] = [];
  for (const c of world.contours) for (let i = 0; i + 3 < c.points.length; i += 20) {
    // Halfway between two vertices, where a simplified line strays most.
    const x = (c.points[i]! + c.points[i + 2]!) / 2, y = (c.points[i + 1]! + c.points[i + 3]!) / 2;
    if (x > 0 && y > 0 && x < 17500 && y < 12000) off.push(Math.abs(at(h, nx, dx, x, y) - c.z));
  }
  off.sort((a, b) => a - b);
  const p99 = off[Math.floor(0.99 * off.length)]!;
  t.diagnostic(`${off.length} points, median error ${median(off).toFixed(2)} m, 99th percentile ${p99.toFixed(2)} m`);
  assert.ok(p99 < 4, `99th percentile ${p99} m for an interval of ${world.interval} m`);
});

test("roads keep to a grade a bus can climb", (t) => {
  const { nx, dx, h } = world.grid, grades: { g: number; l: number }[] = [];
  for (const way of world.ways) {
    if (way.kind !== "road") continue;
    const p = way.knots;
    // Over 200 m or so: a single 25 m cell is rougher than a roadbed.
    for (let i = 0; i + 2 < p.length; i += 2) {
      let l = 0, j = i;
      while (j + 3 < p.length && l < 200) { l += Math.hypot(p[j + 2]! - p[j]!, p[j + 3]! - p[j + 1]!); j += 2; }
      if (l >= 200) grades.push({ l, g: Math.abs(at(h, nx, dx, p[j]!, p[j + 1]!) - at(h, nx, dx, p[i]!, p[i + 1]!)) / l });
    }
  }
  const steep = grades.filter((q) => q.g > 0.13).length / grades.length;
  t.diagnostic(`median grade ${(100 * median(grades.map((q) => q.g))).toFixed(1)} %, ${(100 * steep).toFixed(1)} % of the road above 13 %`);
  assert.ok(steep < 0.05, `${steep} of the road is steeper than 13 %`);
});

test("names never overlap and are never blank", () => {
  // No canvas here: half an em per letter is close enough to exercise the placement.
  for (const far of [false, true]) {
    const labels = placeLabels(world, (text, _role, size) => text.length * size * 0.5, far);
    assert.ok(labels.length > (far ? 10 : 150), `${labels.length} labels`);
    for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) for (const a of labels[i]!.boxes) for (const b of labels[j]!.boxes) {
      assert.ok(!(a[0]! < b[2]! && a[2]! > b[0]! && a[1]! < b[3]! && a[3]! > b[1]!), `${labels[i]!.text} touches ${labels[j]!.text}`);
    }
  }
  const names = world.places.filter((p) => p.rank >= 0).map((p) => p.name).filter(Boolean);
  assert.ok(names.every((s) => /^[\p{L}][\p{L}' -]+$/u.test(s)), names.find((s) => !/^[\p{L}][\p{L}' -]+$/u.test(s)));
});

test("every village has a signpost whose arms lead where they say", () => {
  const walker = new Walker(world);
  for (const p of world.places.filter((q) => ["town", "village"].includes(q.kind))) {
    const sign = walker.signpost(p.x, p.y);
    assert.ok(sign && sign.arms.length > 0, `${p.name} has no signpost`);
    for (const arm of sign.arms) {
      const end = arm.route.length;
      const place = world.places[arm.place]!;
      assert.ok(Math.hypot(arm.route[end - 2]! - place.x, arm.route[end - 1]! - place.y) < 60, `${place.name} is not where the arm leads`);
      assert.ok(arm.minutes > 5 && Number.isFinite(arm.minutes));
      assert.ok(Math.abs(arm.profile[1]! + arm.climb - arm.descent - arm.profile[arm.profile.length - 1]!) < 0.1, "climb and descent do not add up");
    }
  }
});
