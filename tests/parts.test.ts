import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { Drainage } from "../src/core/flow.ts";
import { isolines, regions } from "../src/core/isolines.ts";
import { atan2, cos, exp, hypot, log, pow, sin } from "../src/core/math.ts";
import { Random } from "../src/core/random.ts";
import { walkingMinutes } from "../src/core/walk.ts";

test("the arithmetic agrees with the platform's to eight digits", () => {
  const r = new Random("math", "test");
  const near = (a: number, b: number, what: string): void => assert.ok(Math.abs(a - b) <= 1e-8 * Math.max(1, Math.abs(b)), `${what}: ${a} against ${b}`);
  for (let i = 0; i < 20000; i++) {
    const x = r.range(-20, 20), y = r.range(-20, 20), p = r.range(1e-6, 500);
    near(sin(x), Math.sin(x), `sin ${x}`);
    near(cos(x), Math.cos(x), `cos ${x}`);
    near(atan2(y, x), Math.atan2(y, x), `atan2 ${y} ${x}`);
    near(exp(x), Math.exp(x), `exp ${x}`);
    near(log(p), Math.log(p), `log ${p}`);
    near(pow(p, x / 10), Math.pow(p, x / 10), `pow ${p} ${x / 10}`);
    near(hypot(x, y), Math.hypot(x, y), `hypot ${x} ${y}`);
  }
});

test("the country is grown without functions whose last digit depends on the engine", () => {
  // ECMAScript fixes + - * / and sqrt to the last bit, and leaves the rest to each engine.
  const folder = new URL("../src/core/", import.meta.url);
  for (const file of readdirSync(folder)) {
    if (file === "walk.ts") continue; // signposts are computed after the country, and only shown
    const code = readFileSync(new URL(file, folder), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    const loose = code.match(/Math\.(a?sinh?|a?cosh?|a?tanh?|atan2|exp|expm1|log|log2|log10|log1p|pow|hypot|cbrt|random)\b|[\w)\]] \*\* /g);
    assert.equal(loose, null, `${file} uses ${loose}`);
  }
});

test("water finds the lowest way out of a bowl", () => {
  const nx = 9, ny = 9, h = new Float64Array(81).fill(10);
  for (let y = 1; y < 8; y++) for (let x = 1; x < 8; x++) h[y * nx + x] = 2;
  h[4 * nx + 8] = 5; // the notch
  const d = new Drainage(nx, ny, 25), rim: number[] = [];
  for (let c = 0; c < 81; c++) if (c % nx === 0 || c % nx === 8 || c < nx || c >= 72) rim.push(c);
  d.route(h, Int32Array.from(rim), new Float32Array(81).fill(0.5));
  d.accumulate();
  assert.ok(Math.abs(d.level[4 * nx + 4]! - 5) < 1, "the bowl fills to its notch");
  assert.ok(d.area[4 * nx + 8]! >= 49 * 625, "and all its water leaves there");
});

test("a cone gives one closed ring per level, and a region closes along the border", () => {
  const n = 41, f = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) f[y * n + x] = 20 - Math.hypot(x - 20, y - 20);
  const lines = isolines(f, n, n, [5, 10, 15]);
  assert.equal(lines.length, 3);
  for (const l of lines) {
    assert.ok(l.closed);
    for (let i = 0; i < l.points.length; i += 2) assert.ok(Math.abs(Math.hypot(l.points[i]! - 20, l.points[i + 1]! - 20) - (20 - l.level)) < 0.1);
  }
  assert.equal(regions(new Float32Array(25).fill(1), 5, 5, 0.5).length, 1);
});

test("walking times follow the Swiss formula", () => {
  assert.ok(Math.abs(walkingMinutes(1000, 0) - 14.271) < 1e-9, "4.2 km/h on the flat");
  assert.ok(walkingMinutes(1000, 100) > walkingMinutes(1000, 0));
  assert.ok(walkingMinutes(1000, -80) < walkingMinutes(1000, 0), "a gentle descent is faster than the flat");
  assert.ok(walkingMinutes(1000, -350) > walkingMinutes(1000, -80), "a steep one is not");
  // The polynomial hands over to the straight lines at 40 percent.
  for (const s of [400, -400]) assert.ok(Math.abs(walkingMinutes(1000, s * 0.9999) - walkingMinutes(1000, s * 1.0001)) < 1.5, `jump at ${s / 10} %`);
});
