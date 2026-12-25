/** Seeded randomness. Every stream is derived from the sheet's text seed and a label. */

function hashText(text: string, h: number): number {
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 0x5bd1e995);
    h ^= h >>> 15;
  }
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** sfc32, a small generator that passes PractRand. */
export class Random {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(seed: string, stream = "") {
    const text = seed.normalize("NFC") + "\u0000" + stream;
    this.a = hashText(text, 0x9e3779b9);
    this.b = hashText(text, 0x243f6a88);
    this.c = hashText(text, 0xb7e15162);
    this.d = 1;
    for (let i = 0; i < 16; i++) this.u32();
  }

  u32(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return t >>> 0;
  }

  /** Uniform in [0, 1). */
  next(): number { return this.u32() / 4294967296; }
  range(a: number, b: number): number { return a + (b - a) * this.next(); }
  int(n: number): number { return Math.floor(this.next() * n); }
  chance(p: number): boolean { return this.next() < p; }
  pick<T>(items: readonly T[]): T { return items[this.int(items.length)]!; }

  /** Draws from [value, weight] pairs. */
  weighted<T>(items: readonly (readonly [T, number])[]): T {
    let total = 0;
    for (const [, w] of items) total += w;
    let r = this.next() * total;
    for (const [v, w] of items) if ((r -= w) < 0) return v;
    return items[items.length - 1]![0];
  }

  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [items[i], items[j]] = [items[j]!, items[i]!];
    }
    return items;
  }
}

const GRAD = [1, 1, -1, 1, 1, -1, -1, -1, 1.4142135623730951, 0, -1.4142135623730951, 0, 0, 1.4142135623730951, 0, -1.4142135623730951];

/** Two-dimensional gradient noise in about [-1, 1]. */
export class Noise {
  private p = new Uint8Array(512);

  constructor(random: Random) {
    const order = random.shuffle(Array.from({ length: 256 }, (_, i) => i));
    for (let i = 0; i < 512; i++) this.p[i] = order[i & 255]!;
  }

  at(x: number, y: number): number {
    const p = this.p;
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = x - xi, fy = y - yi;
    const X = xi & 255, Y = yi & 255;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = p[X]! + Y, b = p[X + 1]! + Y;
    const g00 = (p[a]! & 7) * 2, g10 = (p[b]! & 7) * 2, g01 = (p[a + 1]! & 7) * 2, g11 = (p[b + 1]! & 7) * 2;
    const n00 = GRAD[g00]! * fx + GRAD[g00 + 1]! * fy;
    const n10 = GRAD[g10]! * (fx - 1) + GRAD[g10 + 1]! * fy;
    const n01 = GRAD[g01]! * fx + GRAD[g01 + 1]! * (fy - 1);
    const n11 = GRAD[g11]! * (fx - 1) + GRAD[g11 + 1]! * (fy - 1);
    const n0 = n00 + u * (n10 - n00);
    return n0 + v * (n01 + u * (n11 - n01) - n0);
  }

  fractal(x: number, y: number, octaves: number, gain = 0.5): number {
    let sum = 0, amplitude = 1, total = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amplitude * this.at(x + o * 17.17, y - o * 31.31);
      total += amplitude;
      amplitude *= gain;
      x *= 2.03; y *= 2.03;
    }
    return sum / total;
  }
}
