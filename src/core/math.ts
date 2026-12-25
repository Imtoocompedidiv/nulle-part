/**
 * Elementary functions built from IEEE 754 basic operations only.
 *
 * Math.sin, Math.exp and friends may differ in the last bits between browser
 * engines. A terrain amplifies such differences until rivers change valley, so
 * the same seed would give two countries. +, -, *, / and sqrt are exactly
 * specified, and everything below is made of them.
 */
export const PI = 3.141592653589793;
export const TAU = 6.283185307179586;
const HALF_PI = 1.5707963267948966;
const LN2 = 0.6931471805599453;

export function sin(x: number): number {
  x = x - TAU * Math.floor(x / TAU + 0.5);
  if (x > HALF_PI) x = PI - x;
  else if (x < -HALF_PI) x = -PI - x;
  const s = x * x;
  return x * (1 + s * (-1 / 6 + s * (1 / 120 + s * (-1 / 5040 + s * (1 / 362880 + s * (-1 / 39916800 + s / 6227020800))))));
}

export function cos(x: number): number {
  return sin(x + HALF_PI);
}

export function atan(x: number): number {
  if (x < 0) return -atan(-x);
  if (x > 1) return HALF_PI - atan(1 / x);
  // Two half-angle reductions bring the argument below 0.2.
  let k = 1;
  while (x > 0.2) {
    x = x / (1 + Math.sqrt(1 + x * x));
    k *= 2;
  }
  const s = x * x;
  return k * x * (1 + s * (-1 / 3 + s * (1 / 5 + s * (-1 / 7 + s * (1 / 9 + s * (-1 / 11 + s / 13))))));
}

export function atan2(y: number, x: number): number {
  if (x > 0) return atan(y / x);
  if (x < 0) return y >= 0 ? atan(y / x) + PI : atan(y / x) - PI;
  return y > 0 ? HALF_PI : y < 0 ? -HALF_PI : 0;
}

export function exp(x: number): number {
  if (x < -700) return 0;
  const n = Math.floor(x / LN2 + 0.5);
  const r = (x - n * LN2) / 8;
  let e = 1 + r * (1 + r * (1 / 2 + r * (1 / 6 + r * (1 / 24 + r * (1 / 120 + r / 720)))));
  e *= e; e *= e; e *= e;
  let p = 1;
  let b = n < 0 ? 0.5 : 2;
  for (let k = n < 0 ? -n : n; k > 0; k = Math.floor(k / 2)) {
    if (k % 2 === 1) p *= b;
    b *= b;
  }
  return e * p;
}

export function log(x: number): number {
  let n = 0;
  while (x > 1.5) { x /= 2; n++; }
  while (x < 0.75) { x *= 2; n--; }
  const t = (x - 1) / (x + 1);
  const s = t * t;
  let sum = 0;
  for (let k = 23; k >= 1; k -= 2) sum = 1 / k + s * sum;
  return 2 * t * sum + n * LN2;
}

export const pow = (x: number, y: number): number => (x <= 0 ? 0 : exp(y * log(x)));
export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const hypot = (x: number, y: number): number => Math.sqrt(x * x + y * y);
