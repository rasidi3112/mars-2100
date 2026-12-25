import type { LandingSite } from '../mission/sites';
import { RIDGE } from '../mission/settlement';

// The ground the outpost stands on: the measured relief of the landing point, with two changes made
// for the game. The crew grades the building plots nearly level, and a low rocky ridge is added west
// of them, which gives one of the two habitat plots its shelter. Everything else is as HiRISE saw it.

const fract = (value: number) => value - Math.floor(value);
const hash2 = (ix: number, iz: number, seed: number) => fract(Math.sin(ix * 127.1 + iz * 311.7 + seed * 74.7) * 43758.5453);
const smooth = (t: number) => t * t * (3 - 2 * t);
export const smoothstep = (x: number, edge0: number, edge1: number) => smooth(Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0))));

export function valueNoise(x: number, z: number, scale: number, seed: number) {
  const gx = x / scale;
  const gz = z / scale;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const sx = smooth(gx - ix);
  const sz = smooth(gz - iz);
  const a = hash2(ix, iz, seed) + (hash2(ix + 1, iz, seed) - hash2(ix, iz, seed)) * sx;
  const b = hash2(ix, iz + 1, seed) + (hash2(ix + 1, iz + 1, seed) - hash2(ix, iz + 1, seed)) * sx;
  return (a + (b - a) * sz) * 2 - 1;
}

// Building plots: lander spots, habitat pads, solar field, water extractor, fission unit (x, z, radius).
const PLOTS: [number, number, number][] = [[3, -3, 27], [-13, 6, 10], [23, 1.5, 12], [13, -21, 11], [-34, -28, 7]];

export interface Terrain {
  site: LandingSite;
  height: (x: number, z: number) => number;
  slope: (x: number, z: number) => number;
}

export function createTerrain(site: LandingSite, measured: (x: number, z: number) => number): Terrain {
  // Each plot becomes a plane that keeps half of the ground's own tilt.
  const planes = PLOTS.map(([px, pz, radius]) => {
    let sum = 0;
    let sx = 0;
    let sz = 0;
    let n = 0;
    let rr = 0;
    for (let i = -4; i <= 4; i += 1) for (let j = -4; j <= 4; j += 1) {
      const x = (i / 4) * radius * 0.75;
      const z = (j / 4) * radius * 0.75;
      const h = measured(px + x, pz + z);
      sum += h; sx += h * x; sz += h * z; rr += x * x; n += 1;
    }
    return { px, pz, radius, level: sum / n, tiltX: (sx / rr) * 0.5, tiltZ: (sz / rr) * 0.5 };
  });
  const height = (x: number, z: number) => {
    let h = measured(x, z);
    if (x * x + z * z > 62 * 62) return h;
    for (const p of planes) {
      const d = Math.hypot(x - p.px, z - p.pz);
      if (d >= p.radius) continue;
      const w = 1 - smoothstep(d, p.radius * 0.6, p.radius);
      const flat = p.level + (x - p.px) * p.tiltX + (z - p.pz) * p.tiltZ + valueNoise(x, z, 5, 41) * 0.05;
      h += (flat - h) * w * 0.92;
    }
    const along = smoothstep(z, RIDGE.z0 - 6, RIDGE.z0 + 2) * (1 - smoothstep(z, RIDGE.z1 - 2, RIDGE.z1 + 6));
    if (along > 0) {
      const across = Math.exp(-(((x - RIDGE.x - valueNoise(x, z, 8, 51) * 1.4) / 3.3) ** 2));
      h += across * along * (2.5 + valueNoise(x, z, 6, 53) * 0.9 + valueNoise(x, z, 2.1, 57) * 0.4);
    }
    return h;
  };
  const slope = (x: number, z: number) => {
    const e = 0.7;
    return Math.hypot((height(x + e, z) - height(x - e, z)) / (2 * e), (height(x, z + e) - height(x, z - e)) / (2 * e));
  };
  return { site, height, slope };
}
