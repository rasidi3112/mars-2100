import { useEffect, useState } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { SiteId } from '../mission/sites';
import { useSmallScreen } from './earthData';
import { HEIGHT_SPANS, MARS_SITES, PHOTO_SPANS, WIDE_OFFSET } from './marsSites';

// Loads the maps of a landing site and answers one question for everything that stands on Mars:
// how high is the ground here?

export const MARS_MAPS = `${import.meta.env?.BASE_URL ?? '/'}textures/mars/`;

interface Grid { size: number; span: number; x: number; z: number; data: Float32Array }

export interface MarsGroundData {
  id: SiteId;
  photos: THREE.Texture[];
  globe: THREE.Texture;
  // Metres above the landing point at x east, z south (distances along the ground).
  height: (x: number, z: number) => number;
  // Boulders seen from orbit: x, z, width.
  boulders: Float32Array;
}

// The numbers were packed as differences between neighbours, low bytes first, then gzip.
async function unpack(url: string) {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`${response.status} ${url}`);
  const bytes = await response.arrayBuffer();
  // Some servers unpack gzip on the way; then the magic number is gone.
  const head = new Uint8Array(bytes, 0, 2);
  if (head[0] !== 0x1f || head[1] !== 0x8b) return new Uint8Array(bytes);
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

function decode(bytes: Uint8Array, size: number, low: number, step: number) {
  const count = size * size;
  const whole = new Int32Array(count);
  const out = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const z = bytes[i] | (bytes[count + i] << 8);
    const d = z & 1 ? -((z + 1) >> 1) : z >> 1;
    const col = i % size;
    let p = 0;
    if (i < size) p = col ? whole[i - 1] : 0;
    else if (!col) p = whole[i - size];
    else {
      const a = whole[i - 1];
      const b = whole[i - size];
      const c = whole[i - size - 1];
      p = c >= Math.max(a, b) ? Math.min(a, b) : c <= Math.min(a, b) ? Math.max(a, b) : a + b - c;
    }
    whole[i] = p + d;
    out[i] = low + whole[i] * step;
  }
  return out;
}

const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

function read(grid: Grid, x: number, z: number) {
  const { size, span, data } = grid;
  const u = Math.min(size - 1.001, Math.max(0, ((x - grid.x) / span + 0.5) * size - 0.5));
  const v = Math.min(size - 1.001, Math.max(0, ((z - grid.z) / span + 0.5) * size - 0.5));
  const i = Math.floor(u);
  const j = Math.floor(v);
  const fx = u - i;
  const fz = v - j;
  const k = j * size + i;
  return (data[k] * (1 - fx) + data[k + 1] * fx) * (1 - fz) + (data[k + size] * (1 - fx) + data[k + size + 1] * fx) * fz;
}

// 1 well inside a square, 0 at its edge.
const inside = (grid: Grid, x: number, z: number, ease: number) => smooth((1 - Math.max(Math.abs(x - grid.x), Math.abs(z - grid.z)) / (grid.span / 2)) / ease);

export function nestedHeight(grids: Grid[]) {
  return (x: number, z: number) => {
    let h = 0;
    // From the widest square inward; skip those that a finer one covers completely.
    let from = grids.length - 1;
    for (let i = 0; i < grids.length; i += 1) if (inside(grids[i], x, z, 0.16) >= 1) { from = i; break; }
    for (let i = from; i >= 0; i -= 1) {
      const w = inside(grids[i], x, z, i === grids.length - 1 ? 0.5 : 0.16);
      if (w > 0) h += (read(grids[i], x, z) - h) * w;
    }
    return h;
  };
}

const globes = new WeakMap<THREE.WebGLRenderer, Promise<{ color: THREE.Texture; relief: THREE.Texture }>>();
// The global Viking and MOLA maps, loaded once and shared by the globe and the landing.
export function loadGlobe(gl: THREE.WebGLRenderer, small: boolean) {
  const known = globes.get(gl);
  if (known) return known;
  const loader = new THREE.TextureLoader();
  const size = small || gl.capabilities.maxTextureSize < 4096 ? '2k' : '4k';
  const job = Promise.all([loader.loadAsync(`${MARS_MAPS}mars-color-${size}.jpg`), loader.loadAsync(`${MARS_MAPS}mars-normal-${size}.jpg`)]).then(([color, relief]) => {
    color.colorSpace = THREE.NoColorSpace; // read as numbers: brightness is turned into colour by the palette
    relief.colorSpace = THREE.NoColorSpace;
    color.anisotropy = relief.anisotropy = Math.min(small ? 4 : 8, gl.capabilities.getMaxAnisotropy());
    return { color, relief };
  });
  job.catch(() => globes.delete(gl));
  globes.set(gl, job);
  return job;
}

async function loadGround(id: SiteId, small: boolean, gl: THREE.WebGLRenderer): Promise<MarsGroundData> {
  const site = MARS_SITES[id];
  const base = `${MARS_MAPS}landing/${id}-`;
  const loader = new THREE.TextureLoader();
  const picture = async (level: number) => {
    const texture = await loader.loadAsync(`${base}photo-${level}-${small ? '1k' : '2k'}.webp`);
    texture.colorSpace = THREE.NoColorSpace;
    texture.format = THREE.RedFormat; // one channel: a quarter of the memory
    texture.flipY = false;
    texture.anisotropy = Math.min(small ? 4 : 16, gl.capabilities.getMaxAnisotropy());
    gl.initTexture(texture);
    return texture;
  };
  const [photos, grids, rocks, globe] = await Promise.all([
    Promise.all(PHOTO_SPANS.map((_, level) => picture(level))),
    Promise.all(site.height.map(async ([low, step, size], level): Promise<Grid> => ({
      size, span: HEIGHT_SPANS[level], x: level === 4 ? WIDE_OFFSET[0] : 0, z: level === 4 ? WIDE_OFFSET[1] : 0, data: decode(await unpack(`${base}height-${level}.bin`), size, low, step),
    }))),
    fetch(`${base}rocks.bin`).then((r) => (r.ok ? r.arrayBuffer() : new ArrayBuffer(0))),
    loadGlobe(gl, small),
  ]);
  const packed = new Int16Array(rocks);
  const boulders = new Float32Array(packed.length);
  for (let i = 0; i + 2 < packed.length; i += 3) { boulders[i] = packed[i] / 50; boulders[i + 1] = packed[i + 1] / 50; boulders[i + 2] = packed[i + 2] / 1000; }
  return { id, photos, globe: globe.color, height: nestedHeight(grids), boulders };
}

// Without the maps (offline, or a file that will not load) the landing goes on over a plain: flat,
// one colour, nothing made up.
function plainGround(id: SiteId): MarsGroundData {
  const dot = (value: number[], format: THREE.PixelFormat) => {
    const texture = new THREE.DataTexture(new Uint8Array(value), 1, 1, format);
    texture.needsUpdate = true;
    return texture;
  };
  return { id, photos: PHOTO_SPANS.map(() => dot([110], THREE.RedFormat)), globe: dot([140, 140, 140, 255], THREE.RGBAFormat), height: () => 0, boulders: new Float32Array(0) };
}

const kept = new Map<string, Promise<MarsGroundData>>();
function request(id: SiteId, small: boolean, gl: THREE.WebGLRenderer) {
  const key = `${id}:${small}`;
  const known = kept.get(key);
  if (known) { kept.delete(key); kept.set(key, known); return known; }
  const job = loadGround(id, small, gl);
  kept.set(key, job);
  job.catch(() => kept.delete(key));
  // Two sites stay in memory; the oldest makes room.
  for (const [old, data] of kept) {
    if (kept.size <= 2) break;
    if (old === key) continue;
    kept.delete(old);
    data.then((d) => d.photos.forEach((texture) => texture.dispose())).catch(() => {});
  }
  return job;
}

// The ground of a site: null until it has arrived. The next stage asks for the same one, so a site
// that is only being looked at is already on its way.
export function useMarsGround(id: SiteId | null) {
  const gl = useThree((state) => state.gl);
  const small = useSmallScreen();
  const [data, setData] = useState<MarsGroundData | null>(null);
  useEffect(() => {
    if (!id) return;
    let live = true;
    request(id, small, gl).then((got) => { if (live) setData(got); }).catch((error: unknown) => {
      console.warn('Landing-site maps not available, using a plain ground.', error);
      if (live) setData(plainGround(id));
    });
    return () => { live = false; };
  }, [id, small, gl]);
  return data && data.id === id ? data : null;
}
