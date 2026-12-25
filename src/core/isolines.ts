/** Marching squares with segment chaining. Coordinates come out in cell units, cell centres on integers. */
export interface Isoline {
  level: number;
  /** x0, y0, x1, y1, ... */
  points: Float32Array;
  closed: boolean;
}

export function isolines(f: ArrayLike<number>, nx: number, ny: number, levels: readonly number[]): Isoline[] {
  const out: Isoline[] = [];
  const count = levels.length;
  if (count === 0) return out;
  // Bucket the squares crossed by each level.
  const sizes = new Int32Array(count + 1);
  const first = (v: number): number => {
    let a = 0, b = count;
    while (a < b) { const m = (a + b) >> 1; if (levels[m]! <= v) a = m + 1; else b = m; }
    return a;
  };
  const visit = (fn: (k: number, c: number) => void): void => {
    for (let y = 0; y < ny - 1; y++) {
      for (let x = 0; x < nx - 1; x++) {
        const c = y * nx + x;
        const a = f[c]!, b = f[c + 1]!, d = f[c + nx]!, e = f[c + nx + 1]!;
        const lo = Math.min(a, b, d, e), hi = Math.max(a, b, d, e);
        if (lo === hi) continue;
        for (let k = first(lo); k < count && levels[k]! <= hi; k++) fn(k, c);
      }
    }
  };
  visit((k) => { sizes[k + 1]!++; });
  for (let k = 0; k < count; k++) sizes[k + 1]! += sizes[k]!;
  const cells = new Int32Array(sizes[count]!), fill = sizes.slice();
  visit((k, c) => { cells[fill[k]!++] = c; });

  // An edge is named by its upper or left cell: 2c for horizontal, 2c + 1 for vertical.
  const link = new Int32Array(nx * ny * 4).fill(-1);
  const join = (e: number, g: number): void => {
    if (link[2 * e] === -1) link[2 * e] = g; else link[2 * e + 1] = g;
    if (link[2 * g] === -1) link[2 * g] = e; else link[2 * g + 1] = e;
  };
  for (let k = 0; k < count; k++) {
    const level = levels[k]!;
    const edges: number[] = [];
    for (let i = sizes[k]!; i < sizes[k + 1]!; i++) {
      const c = cells[i]!;
      const a = f[c]!, b = f[c + 1]!, d = f[c + nx]!, e = f[c + nx + 1]!;
      const code = (a >= level ? 1 : 0) | (b >= level ? 2 : 0) | (e >= level ? 4 : 0) | (d >= level ? 8 : 0);
      const top = 2 * c, left = 2 * c + 1, bottom = 2 * (c + nx), right = 2 * (c + 1) + 1;
      const add = (p: number, q: number): void => { join(p, q); edges.push(p, q); };
      switch (code) {
        case 1: case 14: add(top, left); break;
        case 2: case 13: add(top, right); break;
        case 4: case 11: add(right, bottom); break;
        case 8: case 7: add(left, bottom); break;
        case 3: case 12: add(left, right); break;
        case 6: case 9: add(top, bottom); break;
        case 5: case 10: {
          const high = (a + b + d + e) / 4 >= level;
          if ((code === 5) === high) { add(top, right); add(left, bottom); } else { add(top, left); add(right, bottom); }
          break;
        }
      }
    }
    const trace = (start: number, closed: boolean): void => {
      const pts: number[] = [];
      let e = start, from = -1;
      for (;;) {
        const c = e >> 1;
        const x = c % nx, y = (c - x) / nx;
        const other = e & 1 ? c + nx : c + 1;
        const t = (level - f[c]!) / (f[other]! - f[c]!);
        if (e & 1) pts.push(x, y + t); else pts.push(x + t, y);
        const p = link[2 * e]!, q = link[2 * e + 1]!;
        link[2 * e] = -1; link[2 * e + 1] = -1;
        const next = p !== from && p !== -1 ? p : q !== from ? q : -1;
        from = e;
        if (next === -1 || (link[2 * next] === -1 && link[2 * next + 1] === -1)) break;
        e = next;
      }
      if (pts.length >= 4) out.push({ level, points: Float32Array.from(pts), closed });
    };
    for (const e of edges) if (link[2 * e] !== -1 && link[2 * e + 1] === -1) trace(e, false);
    for (const e of edges) if (link[2 * e] !== -1) trace(e, true);
  }
  return out;
}

/** Closed outlines of the region where f is at least `level`, including along the border of the grid. */
export function regions(f: ArrayLike<number>, nx: number, ny: number, level: number): Float32Array[] {
  const w = nx + 2, h = ny + 2;
  const g = new Float32Array(w * h).fill(level - 1);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) g[(y + 1) * w + x + 1] = f[y * nx + x]!;
  return isolines(g, w, h, [level]).map((l) => {
    const p = l.points;
    for (let i = 0; i < p.length; i++) p[i]! -= 1;
    return p;
  });
}

/** Corner cutting. Keeps the ends of open lines in place. */
export function chaikin(p: Float32Array, closed: boolean, passes = 1): Float32Array {
  for (let k = 0; k < passes; k++) {
    const n = p.length / 2;
    if (n < 3) return p;
    const q: number[] = [];
    if (!closed) q.push(p[0]!, p[1]!);
    const last = closed ? n : n - 1;
    for (let i = 0; i < last; i++) {
      const j = (i + 1) % n;
      const ax = p[2 * i]!, ay = p[2 * i + 1]!, bx = p[2 * j]!, by = p[2 * j + 1]!;
      if (closed || i > 0) q.push(0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by);
      if (closed || i < last - 1) q.push(0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by);
    }
    if (!closed) q.push(p[2 * n - 2]!, p[2 * n - 1]!);
    p = Float32Array.from(q);
  }
  return p;
}

/** Douglas-Peucker simplification. */
export function simplify(p: Float32Array, tolerance: number): Float32Array {
  const n = p.length / 2;
  if (n < 3) return p;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [0, n - 1];
  while (stack.length) {
    const b = stack.pop()!, a = stack.pop()!;
    const ax = p[2 * a]!, ay = p[2 * a + 1]!, dx = p[2 * b]! - ax, dy = p[2 * b + 1]! - ay;
    const len = Math.sqrt(dx * dx + dy * dy);
    let worst = tolerance, at = -1;
    for (let i = a + 1; i < b; i++) {
      const ex = p[2 * i]! - ax, ey = p[2 * i + 1]! - ay;
      const d = len > 1e-9 ? Math.abs(ex * dy - ey * dx) / len : Math.sqrt(ex * ex + ey * ey);
      if (d > worst) { worst = d; at = i; }
    }
    if (at >= 0) { keep[at] = 1; stack.push(a, at, at, b); }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(p[2 * i]!, p[2 * i + 1]!);
  return Float32Array.from(out);
}
