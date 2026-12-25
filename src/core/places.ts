/** Where people would live, what they would climb, and the ways between. */
import { atan2, clamp, cos, exp, hypot, sin, smoothstep } from "./math.ts";
import { inSheet, LANE, Network, PATH, ROAD } from "./paths.ts";
import { Random } from "./random.ts";
import { MARGIN, type Ground } from "./relief.ts";
import type { Surface } from "./surface.ts";
import type { River } from "./water.ts";

export type PlaceKind = "town" | "village" | "hamlet" | "farm" | "hut" | "peak" | "pass" | "lake" | "glacier" | "alp" | "wood" | "valley" | "ridge" | "slope";

export interface Place {
  id: number;
  kind: PlaceKind;
  cell: number;
  x: number;
  y: number;
  z: number;
  /** Relative standing among places of the same kind, larger first. */
  rank: number;
  name: string;
  /** Basin in which the name was coined. */
  basin: number;
  /** Prominence for summits, area for lakes and glaciers in m2. */
  size: number;
}

export interface Building { x: number; y: number; w: number; h: number; angle: number; church?: boolean }

export interface Settled {
  places: Place[];
  buildings: Building[];
  network: Network;
  basinOf: Int32Array;
}

export function settle(seed: string, g: Ground, s: Surface, rivers: River[], riverOf: Int32Array): Settled {
  const { nx, ny, dx, h, drainage: d } = g, n = nx * ny;
  const r = new Random(seed, "people");
  const places: Place[] = [];
  const at = (c: number): [number, number] => [((c % nx) + 0.5) * dx - MARGIN, (Math.floor(c / nx) + 0.5) * dx - MARGIN];
  const basinOf = basins(g);
  const add = (kind: PlaceKind, cell: number, rank: number, size = 0): Place => {
    const [x, y] = at(cell);
    const p: Place = { id: places.length, kind, cell, x, y, z: h[cell]! + (kind === "peak" ? s.ice[cell]! : 0), rank, name: "", basin: basinOf[cell]!, size };
    places.push(p);
    return p;
  };
  const clear = (x: number, y: number, kinds: PlaceKind[], distance: number): boolean =>
    !places.some((p) => kinds.includes(p.kind) && hypot(p.x - x, p.y - y) < distance);

  // How flat, sunny and watered each spot is, averaged over some 200 m.
  const flat = new Float32Array(n);
  let low = Infinity;
  for (let c = 0; c < n; c++) { flat[c] = exp(-(s.slope[c]! * s.slope[c]!) / 0.0256); if (h[c]! < low) low = h[c]!; }
  const room = blurField(blurField(flat, nx, ny, 5), nx, ny, 5);
  const water = new Float32Array(n);
  for (const river of rivers) river.cells.forEach((c, i) => { water[c] = Math.min(1, 0.25 + river.drains[i]! / 25); });
  for (let c = 0; c < n; c++) if (g.lakeOf[c]) water[c] = 0.6;
  const wet = blurField(blurField(water, nx, ny, 9), nx, ny, 9);
  const score = new Float32Array(n);
  for (let y = 4; y < ny - 4; y++) {
    for (let x = 4; x < nx - 4; x++) {
      const c = y * nx + x;
      if (g.lakeOf[c] || s.iceField[c]! > 0.4 || s.rock[c]! > 0.4 || d.area[c]! > 1.5e6) continue;
      const south = clamp((h[c - 3 * nx]! - h[c + 3 * nx]!) / (6 * dx), -0.3, 0.3);
      const height = (h[c]! - low) / Math.max(400, g.climate.treeLine - low);
      score[c] = (room[c]! + 0.05) * (0.35 + 1.6 * wet[c]!) * (1 + 1.2 * south) * (1.12 - smoothstep(0.2, 1.05, height)) * (h[c]! < g.climate.treeLine ? 1 : 0);
    }
  }
  const candidates = topCells(score, nx, ny, 9);
  const inhabited: PlaceKind[] = ["town", "village", "hamlet", "farm"];
  let towns = 0, villages = 0, hamlets = 0;
  const maxVillages = 6 + r.int(4), maxHamlets = 20 + r.int(10);
  for (const c of candidates) {
    const [x, y] = at(c);
    if (!inSheet(x, y, 420)) continue;
    const v = score[c]!;
    if (towns < 1 && inSheet(x, y, 1300) && clear(x, y, inhabited, 2500)) { add("town", c, 1 - towns); towns++; }
    else if (villages < maxVillages && v > 0.1 && clear(x, y, ["town", "village"], 2300)) { add("village", c, maxVillages - villages); villages++; }
    else if (hamlets < maxHamlets && v > 0.035 && clear(x, y, inhabited, 850)) { add("hamlet", c, maxHamlets - hamlets); hamlets++; }
  }

  findPeaks(g, s, r, add, at);
  findPasses(g, s, add, at, clear);

  // Lakes and glaciers.
  for (const lake of g.lakes) {
    const [x, y] = at(lake.cell);
    if (inSheet(x, y, 150)) add("lake", lake.cell, lake.area, lake.area);
  }
  for (const body of bodies(s.iceField, nx, 0.5)) {
    const area = body.length * dx * dx;
    if (area < 1.2e5) continue;
    let best = body[0]!, bv = -1;
    let cx = 0, cy = 0;
    for (const c of body) { cx += c % nx; cy += Math.floor(c / nx); }
    cx /= body.length; cy /= body.length;
    for (const c of body) {
      const v = s.ice[c]! - 0.35 * hypot((c % nx) - cx, Math.floor(c / nx) - cy);
      if (v > bv || bv === -1) { bv = v; best = c; }
    }
    const [x, y] = at(best);
    if (inSheet(x, y, 250)) add("glacier", best, area, area);
  }

  const network = new Network(g, s);
  layRoads(g, r, places, network, score, add, at, clear);
  layPaths(g, s, r, places, network, room, add, at, clear);

  // Quiet names: pastures above the trees, woods, slopes.
  const alpScore = new Float32Array(n);
  for (let c = 0; c < n; c++) {
    if (g.lakeOf[c] || s.rock[c]! > 0.3 || s.iceField[c]! > 0.3) continue;
    alpScore[c] = room[c]! * smoothstep(-420, -60, h[c]! - g.climate.treeLine) * (1 - smoothstep(250, 520, h[c]! - g.climate.treeLine)) + 0.05 * exp(-s.slope[c]! * 3);
  }
  let alps = 0;
  for (const c of topCells(alpScore, nx, ny, 8)) {
    const [x, y] = at(c);
    if (alps >= 34) break;
    if (inSheet(x, y, 300) && Math.abs(h[c]! - g.climate.treeLine) < 480 && clear(x, y, ["alp", "hut", "town", "village", "hamlet"], 1050)) { add("alp", c, 40 - alps); alps++; }
  }
  const woodScore = blurField(blurField(s.forest, nx, ny, 9), nx, ny, 9);
  let woods = 0;
  for (const c of topCells(woodScore, nx, ny, 14)) {
    const [x, y] = at(c);
    if (woods >= 16) break;
    if (inSheet(x, y, 350) && woodScore[c]! > 0.7 && clear(x, y, ["wood", "alp", "town", "village", "hamlet", "hut"], 1000)) { add("wood", c, 20 - woods); woods++; }
  }

  const buildings = raise(g, s, r, places, network, riverOf);
  return { places, buildings, network, basinOf };
}

/** Labels each cell with the outlet group it drains to. */
function basins(g: Ground): Int32Array {
  const { drainage: d, nx, outlets } = g;
  const out = new Int32Array(d.receiver.length).fill(-1);
  let group = -1, last = -10;
  for (const c of outlets) {
    const near = Math.max(Math.abs((c % nx) - (last % nx)), Math.abs(Math.floor(c / nx) - Math.floor(last / nx))) <= 1;
    if (last < 0 || !near) group++;
    if (out[c] === -1) out[c] = group;
    last = c;
  }
  for (const c of d.order) { const r = d.receiver[c]!; if (out[c] === -1 && r >= 0) out[c] = out[r]!; }
  return out;
}

export function blurField(f: Float32Array, nx: number, ny: number, r: number): Float32Array {
  const t = new Float32Array(f.length), out = new Float32Array(f.length), w = 1 / (2 * r + 1);
  for (let y = 0; y < ny; y++) {
    const o = y * nx;
    let s = 0;
    for (let k = -r; k <= r; k++) s += f[o + clamp(k, 0, nx - 1)]!;
    for (let x = 0; x < nx; x++) { t[o + x] = s * w; s += f[o + Math.min(nx - 1, x + r + 1)]! - f[o + Math.max(0, x - r)]!; }
  }
  for (let x = 0; x < nx; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += t[clamp(k, 0, ny - 1) * nx + x]!;
    for (let y = 0; y < ny; y++) { out[y * nx + x] = s * w; s += t[Math.min(ny - 1, y + r + 1) * nx + x]! - t[Math.max(0, y - r) * nx + x]!; }
  }
  return out;
}

/** Best cell of every tile, best tiles first. */
function topCells(f: Float32Array, nx: number, ny: number, tile: number): number[] {
  const out: number[] = [];
  for (let y0 = 0; y0 < ny; y0 += tile) {
    for (let x0 = 0; x0 < nx; x0 += tile) {
      let best = -1, bv = 0;
      for (let y = y0; y < Math.min(ny, y0 + tile); y++) for (let x = x0; x < Math.min(nx, x0 + tile); x++) { const v = f[y * nx + x]!; if (v > bv) { bv = v; best = y * nx + x; } }
      if (best >= 0) out.push(best);
    }
  }
  return out.sort((a, b) => f[b]! - f[a]! || a - b);
}

function bodies(f: Float32Array, nx: number, level: number): number[][] {
  const seen = new Uint8Array(f.length), out: number[][] = [], stack: number[] = [];
  for (let i = 0; i < f.length; i++) {
    if (seen[i] || f[i]! < level) continue;
    const cells: number[] = [];
    stack.push(i); seen[i] = 1;
    while (stack.length) {
      const c = stack.pop()!; cells.push(c);
      const x = c % nx;
      for (const j of [x > 0 ? c - 1 : -1, x < nx - 1 ? c + 1 : -1, c - nx, c + nx]) if (j >= 0 && j < f.length && !seen[j] && f[j]! >= level) { seen[j] = 1; stack.push(j); }
    }
    out.push(cells);
  }
  return out;
}

type Add = (kind: PlaceKind, cell: number, rank: number, size?: number) => Place;
type At = (c: number) => [number, number];
type Clear = (x: number, y: number, kinds: PlaceKind[], distance: number) => boolean;

/** Summits ranked by prominence, found by flooding from the top down. */
function findPeaks(g: Ground, s: Surface, r: Random, add: Add, at: At): void {
  void r;
  const { nx, ny } = g, n = nx * ny;
  const z = Float32Array.from(g.h, (v, c) => v + s.ice[c]!);
  const order = Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => z[b]! - z[a]! || a - b);
  const parent = new Int32Array(n).fill(-1);
  const find = (c: number): number => { while (parent[c] !== c) { parent[c] = parent[parent[c]!]!; c = parent[c]!; } return c; };
  const peaks: { cell: number; prominence: number }[] = [];
  for (const c of order) {
    const x = c % nx, y = (c - x) / nx;
    parent[c] = c;
    for (let v = Math.max(0, y - 1); v <= Math.min(ny - 1, y + 1); v++) {
      for (let u = Math.max(0, x - 1); u <= Math.min(nx - 1, x + 1); u++) {
        const j = v * nx + u;
        if (parent[j] === -1 || j === c) continue;
        const a = find(c), b = find(j);
        if (a === b) continue;
        const [hi, lo] = z[a]! > z[b]! || (z[a] === z[b] && a < b) ? [a, b] : [b, a];
        const prominence = z[lo]! - z[c]!;
        if (prominence > 35) peaks.push({ cell: lo, prominence });
        parent[lo] = hi;
      }
    }
  }
  peaks.push({ cell: order[0]!, prominence: 9999 });
  peaks.sort((a, b) => b.prominence - a.prominence || a.cell - b.cell);
  const chosen: [number, number][] = [];
  let k = 0;
  for (const p of peaks) {
    const [x, y] = at(p.cell);
    if (!inSheet(x, y, 120) || chosen.some(([u, v]) => hypot(u - x, v - y) < 420)) continue;
    chosen.push([x, y]);
    add("peak", p.cell, 100 - k, p.prominence);
    if (++k >= 64) break;
  }
}

/** Low points of the watershed between neighbouring valleys. */
function findPasses(g: Ground, s: Surface, add: Add, at: At, clear: Clear): void {
  const { nx, ny, h } = g;
  const found: { c: number; v: number }[] = [];
  for (let y = 8; y < ny - 8; y++) {
    for (let x = 8; x < nx - 8; x++) {
      const c = y * nx + x;
      if (g.drainage.area[c]! > 2e4 || s.rock[c]! > 0.75 || g.lakeOf[c]) continue;
      const z = h[c]!;
      for (const [u, v] of [[1, 0], [0, 1], [1, 1], [1, -1]] as const) {
        const k = 6, along = h[c + k * (v * nx + u)]! - z, back = h[c - k * (v * nx + u)]! - z;
        const p = h[c + k * (u * nx - v)]! - z, q = h[c - k * (u * nx - v)]! - z;
        if (along > 12 && back > 12 && p < -14 && q < -14) {
          let lowest = true;
          for (let m = -2; m <= 2 && lowest; m++) if (h[c + m * (v * nx + u)]! < z) lowest = false;
          if (lowest) found.push({ c, v: Math.min(along, back) + Math.min(-p, -q) });
        }
      }
    }
  }
  found.sort((a, b) => b.v - a.v || a.c - b.c);
  let k = 0;
  for (const f of found) {
    const [x, y] = at(f.c);
    if (inSheet(x, y, 200) && clear(x, y, ["pass"], 1500) && clear(x, y, ["peak"], 170)) { add("pass", f.c, 50 - k, f.v); if (++k >= 26) break; }
  }
}

function layRoads(g: Ground, r: Random, places: Place[], network: Network, score: Float32Array, add: Add, at: At, clear: Clear): void {
  const homes = places.filter((p) => p.kind === "town" || p.kind === "village");
  const { nx, ny } = g;
  const town = homes[0];
  if (!town) return;
  // The way out follows the valleys: aim for the gap in the hills of each basin.
  const gates = new Map<number, number>();
  for (const c of g.outlets) {
    const x = clamp(c % nx, 3, nx - 4), y = clamp(Math.floor(c / nx), 3, ny - 4);
    if (!g.lakeOf[y * nx + x]) gates.set(Math.round(x / 14) * 1000 + Math.round(y / 14), y * nx + x);
  }
  const doors: number[] = [];
  for (const c of gates.values()) if (!doors.some((o) => hypot((o % nx) - (c % nx), Math.floor(o / nx) - Math.floor(c / nx)) < 30)) doors.push(c);
  doors.sort((a, b) => hypot((a % nx) - (town.cell % nx), Math.floor(a / nx) - Math.floor(town.cell / nx)) - hypot((b % nx) - (town.cell % nx), Math.floor(b / nx) - Math.floor(town.cell / nx)));
  // The town square is where the road network starts.
  network.grade[town.cell] = 3;
  let open = false;
  for (const c of doors) {
    const route = open ? network.find(c, -1, ROAD, 3, 90000) : network.find(c, town.cell, ROAD);
    if (route) { network.lay(route, "road"); open = true; }
  }
  const near = (a: Place): number => hypot(a.x - town.x, a.y - town.y);
  for (const p of homes.slice(1).sort((a, b) => near(a) - near(b))) {
    const route = network.find(p.cell, -1, ROAD, 3);
    if (route) network.lay(route, "road");
  }
  for (const p of places.filter((q) => q.kind === "hamlet")) {
    const route = network.find(p.cell, -1, LANE, 2, 60000);
    if (route) network.lay(route, "lane");
    else p.rank = -1;
  }
  // Farms at the end of short tracks.
  let farms = 0;
  for (const c of topCells(score, nx, ny, 12)) {
    const [x, y] = at(c);
    if (farms >= 34) break;
    if (score[c]! < 0.012 || !inSheet(x, y, 200) || !r.chance(0.8) || !clear(x, y, ["town", "village", "hamlet", "farm"], 520)) continue;
    const route = network.find(c, -1, LANE, 2, 9000);
    if (route) { network.lay(route, "lane"); add("farm", c, 40 - farms); farms++; }
  }
}

function layPaths(g: Ground, s: Surface, r: Random, places: Place[], network: Network, room: Float32Array, add: Add, at: At, clear: Clear): void {
  const { nx, ny, h } = g, n = nx * ny;
  // Huts stand high, on a shoulder with a view, within reach of ice or summits.
  const shelter = new Float32Array(n);
  const mean = blurField(Float32Array.from(h), nx, ny, 12);
  const line = g.climate.treeLine;
  for (let c = 0; c < n; c++) {
    if (g.lakeOf[c] || s.rock[c]! > 0.35 || s.iceField[c]! > 0.35) continue;
    shelter[c] = smoothstep(150, 420, h[c]! - line) * (1 - smoothstep(900, 1300, h[c]! - line)) * (0.25 + room[c]!) * (1 + 1.4 * smoothstep(0, 45, h[c]! - mean[c]!)) * exp(-s.slope[c]!);
  }
  let huts = 0;
  const maxHuts = 4 + r.int(4);
  for (const c of topCells(shelter, nx, ny, 10)) {
    if (huts >= maxHuts) break;
    const [x, y] = at(c);
    if (inSheet(x, y, 450) && shelter[c]! > 0.05 && clear(x, y, ["hut"], 3000) && clear(x, y, ["peak", "pass"], 380)) {
      const route = network.find(c, -1, PATH, 2, 60000);
      if (route) { network.lay(route, "path"); add("hut", c, 10 - huts); huts++; }
    }
  }
  for (const p of places.filter((q) => q.kind === "pass").slice(0, 16)) {
    // Down both sides, so that a pass is something one crosses.
    const x = p.cell % nx, y = Math.floor(p.cell / nx);
    const route = network.find(p.cell, -1, PATH, 1, 24000);
    if (!route || route.length < 2) continue;
    network.lay(route, "path");
    const away = route[Math.min(route.length - 1, 4)]!;
    const ux = x - (away % nx), uy = y - Math.floor(away / nx), len = hypot(ux, uy) || 1;
    let best = -1, bz = Infinity;
    for (let a = -8; a <= 8; a++) {
      const u = Math.round(x + (ux / len) * 16 - (uy / len) * a), v = Math.round(y + (uy / len) * 16 + (ux / len) * a);
      if (u < 3 || v < 3 || u >= nx - 3 || v >= ny - 3) continue;
      const j = v * nx + u;
      if (h[j]! < bz && !g.lakeOf[j]) { bz = h[j]!; best = j; }
    }
    if (best < 0) continue;
    const down = network.find(best, -1, PATH, 1, 24000);
    const link = network.find(p.cell, best, PATH, 1, 24000);
    if (down && link) { network.lay(link, "path"); network.lay(down, "path"); }
  }
  let climbed = 0;
  for (const p of places.filter((q) => q.kind === "peak").slice(0, 26)) {
    if (climbed >= 14) break;
    const route = network.find(p.cell, -1, PATH, 1, 16000);
    if (route) { network.lay(route, "path"); climbed++; }
  }
}

function raise(g: Ground, s: Surface, r: Random, places: Place[], network: Network, riverOf: Int32Array): Building[] {
  const { nx, ny, dx } = g;
  const out: Building[] = [];
  const taken = new Set<number>();
  const free = (x: number, y: number, gap: number): boolean => {
    const u = Math.floor(x / 9), v = Math.floor(y / 9), k = Math.ceil(gap / 9);
    for (let j = -k; j <= k; j++) for (let i = -k; i <= k; i++) if (taken.has((v + j) * 100003 + u + i)) return false;
    return true;
  };
  const put = (x: number, y: number, w: number, d: number, angle: number, gap: number, church = false): boolean => {
    const u = Math.floor((x + MARGIN) / dx), v = Math.floor((y + MARGIN) / dx);
    if (u < 1 || v < 1 || u >= nx - 1 || v >= ny - 1) return false;
    const c = v * nx + u;
    if (g.lakeOf[c] || s.slope[c]! > 0.55 || s.iceField[c]! > 0.4 || (riverOf[c]! >= 0 && g.drainage.area[c]! > 1e6) || !free(x, y, gap)) return false;
    taken.add(Math.floor(y / 9) * 100003 + Math.floor(x / 9));
    out.push(church ? { x, y, w, h: d, angle, church } : { x, y, w, h: d, angle });
    return true;
  };
  // Houses line up on the ways that run through the settlement.
  const near = (px: number, py: number, radius: number): { x: number; y: number; angle: number }[] => {
    const spots: { x: number; y: number; angle: number }[] = [];
    for (const way of network.ways) {
      if (way.kind === "path") continue;
      const q = way.points;
      for (let i = 0; i + 3 < q.length; i += 2) {
        const ax = q[i]!, ay = q[i + 1]!, bx = q[i + 2]!, by = q[i + 3]!, len = hypot(bx - ax, by - ay);
        for (let t = 0; t < len; t += 11) {
          const x = ax + ((bx - ax) * t) / len, y = ay + ((by - ay) * t) / len;
          if (hypot(x - px, y - py) < radius) spots.push({ x, y, angle: atan2(by - ay, bx - ax) });
        }
      }
    }
    return spots;
  };
  for (const p of places) {
    const plan = p.kind === "town" ? [230, 620, 6] : p.kind === "village" ? [70 + r.int(50), 330, 4] : p.kind === "hamlet" ? [9 + r.int(12), 150, 2] : p.kind === "farm" ? [2 + r.int(2), 60, 1] : p.kind === "hut" ? [1, 1, 1] : null;
    if (!plan || p.rank < 0) continue;
    const [target, radius, rows] = plan as [number, number, number];
    if (p.kind === "town" || p.kind === "village") put(p.x + r.range(-25, 25), p.y + r.range(-25, 25), 24, 13, r.range(-0.3, 0.3), 9, true);
    const spots = r.shuffle(near(p.x, p.y, radius));
    let built = 0;
    if (p.kind === "farm" || p.kind === "hut" || spots.length === 0) {
      for (let k = 0; k < 12 && built < target; k++) if (put(p.x + r.range(-26, 26) * (k > 0 ? 1 : 0), p.y + r.range(-26, 26) * (k > 0 ? 1 : 0), r.range(13, 20), r.range(10, 14), r.range(0, 3), 18)) built++;
      continue;
    }
    for (let pass = 0; pass < rows && built < target; pass++) {
      for (const q of spots) {
        if (built >= target) break;
        const reach = hypot(q.x - p.x, q.y - p.y) / radius;
        if (r.next() < reach * 0.95) continue;
        const side = r.chance(0.5) ? 1 : -1, back = 19 + pass * r.range(20, 30);
        const x = q.x - sin(q.angle) * side * back, y = q.y + cos(q.angle) * side * back;
        const big = p.kind === "town" && r.chance(0.16);
        if (put(x, y, big ? r.range(24, 42) : r.range(11, 19), big ? r.range(14, 22) : r.range(9, 13), q.angle + (r.chance(0.12) ? 0.4 : 0), p.kind === "town" ? 10 : 12)) built++;
      }
    }
  }
  return out;
}
