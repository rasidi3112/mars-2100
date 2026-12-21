import { useEffect, useMemo, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { LaunchSiteId } from '../mission/launchSites';

// Real Earth imagery.
// The globe, built by scripts/build-earth-textures.py from NASA GIBS layers: Blue Marble (day),
// Black Marble 2016 (night lights) and one day of VIIRS true colour reduced to a cloud map.
// The launch sites, built by scripts/build-launch-sites.py: Sentinel-2 cloudless 2016 by EOX
// around each pad, Blue Marble beyond it, and SRTM elevation.

export const EARTH_BASE = `${import.meta.env?.BASE_URL ?? '/'}textures/earth/`;

// Mean Earth radius in metres. The launch scene is drawn at real scale: 1 unit = 1 m.
export const EARTH_METRES = 6371000;

export function useSmallScreen() {
  const gl = useThree((state) => state.gl);
  return useMemo(() => gl.capabilities.maxTextureSize < 4096 || window.matchMedia('(max-width: 800px), (max-height: 500px)').matches, [gl]);
}

function solidTexture(r: number, g: number, b: number) {
  const texture = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

type Loaded<K extends string> = Partial<Record<K, THREE.Texture>>;

// Loads a set of named textures. Each one replaces its flat stand-in as soon as it arrives;
// a failed download simply leaves the stand-in in place. `done` turns true when every file has
// either loaded or failed.
function useTextureSet<K extends string>(files: Record<K, string>, fallback: Record<K, [number, number, number]>, linear: NoInfer<K>[] = []) {
  const gl = useThree((state) => state.gl);
  const key = JSON.stringify(files);
  const placeholders = useMemo(() => {
    const out = {} as Record<K, THREE.Texture>;
    (Object.keys(fallback) as K[]).forEach((name) => { const [r, g, b] = fallback[name]; out[name] = solidTexture(r, g, b); });
    return out;
    // The stand-ins never change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [loaded, setLoaded] = useState<Loaded<K>>({});
  const [done, setDone] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const mine: THREE.Texture[] = [];
    const loader = new THREE.TextureLoader();
    const names = Object.keys(files) as K[];
    let pending = names.length;
    const finish = () => { pending -= 1; if (pending === 0 && !cancelled) setDone(true); };
    names.forEach((name) => {
      loader.loadAsync(EARTH_BASE + files[name]).then((texture) => {
        if (cancelled) { texture.dispose(); return; }
        mine.push(texture);
        texture.colorSpace = linear.includes(name) ? THREE.NoColorSpace : THREE.SRGBColorSpace;
        texture.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
        texture.wrapS = THREE.RepeatWrapping;
        setLoaded((current) => ({ ...current, [name]: texture }));
        finish();
      }).catch(finish);
    });
    return () => { cancelled = true; mine.forEach((texture) => texture.dispose()); setLoaded({}); setDone(false); };
    // `key` stands for `files`, and `linear` is a constant list at every call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, key]);
  useEffect(() => () => { Object.values<THREE.Texture>(placeholders).forEach((texture) => texture.dispose()); }, [placeholders]);
  const maps = useMemo(() => {
    const out = {} as Record<K, THREE.Texture>;
    (Object.keys(placeholders) as K[]).forEach((name) => { out[name] = loaded[name] ?? placeholders[name]; });
    return out;
  }, [loaded, placeholders]);
  return { maps, done };
}

// ---------- launch sites ----------

// Half-widths in metres of the maps centred on each pad. They must match scripts/build-launch-sites.py.
export const MAP_SPANS = { near: 12288, mid: 98304, region: 500000, height: 61440 } as const;

export interface LaunchMaps {
  near: THREE.Texture;
  mid: THREE.Texture;
  region: THREE.Texture;
  cover: THREE.Texture;
  height: THREE.DataTexture;
  // The highest ground in and around each square of a coarse grid: where the view ray is above
  // it, the shader can take one long step.
  peaks: THREE.DataTexture;
  // Read from the elevation: the level of the pad, the highest ground above it, and the steepest
  // slope up to it as seen from the pad (in metres and metres per metre).
  padElevation: number;
  relief: number;
  skyline: number;
  // Plant cover as plain numbers (0..1, row 0 = north), for planting trees.
  plants: { size: number; data: Float32Array };
}

async function readPixels(url: string): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  // No colour management: these files hold numbers, not a picture.
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('No 2D canvas');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return { width: canvas.width, height: canvas.height, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
}

export const PEAK_CELLS = 128;

// Elevation in metres, stored as red * 256 + green - 1000.
async function loadHeight(url: string) {
  const { width: size, data } = await readPixels(url);
  const metres = new Float32Array(size * size);
  for (let i = 0; i < metres.length; i += 1) metres[i] = data[i * 4] * 256 + data[i * 4 + 1] - 1000;
  const step = (MAP_SPANS.height * 2) / size;
  const middle: number[] = [];
  let relief = 0;
  let skyline = 0;
  const centre = (size - 1) / 2;
  const around = Math.ceil(400 / step);
  for (let y = Math.floor(centre) - around; y <= centre + around; y += 1) for (let x = Math.floor(centre) - around; x <= centre + around; x += 1) middle.push(metres[y * size + x]);
  middle.sort((a, b) => a - b);
  const padElevation = middle[middle.length >> 1];
  const half = new Uint16Array(size * size);
  const cell = size / PEAK_CELLS;
  const highest = new Float32Array(PEAK_CELLS * PEAK_CELLS);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const value = metres[y * size + x];
      // Texture rows run from the south, picture rows from the north.
      half[(size - 1 - y) * size + x] = THREE.DataUtils.toHalfFloat(value);
      const above = value - padElevation;
      const box = Math.floor((size - 1 - y) / cell) * PEAK_CELLS + Math.floor(x / cell);
      if (above > highest[box]) highest[box] = above;
      if (above <= 0) continue;
      const distance = Math.hypot(x - centre, y - centre) * step;
      if (distance < 1200) continue;
      if (above > relief) relief = above;
      const slope = (above - (distance * distance) / (2 * EARTH_METRES)) / distance;
      if (slope > skyline) skyline = slope;
    }
  }
  const texture = new THREE.DataTexture(half, size, size, THREE.RedFormat, THREE.HalfFloatType);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  const spread = new Uint16Array(PEAK_CELLS * PEAK_CELLS);
  for (let y = 0; y < PEAK_CELLS; y += 1) {
    for (let x = 0; x < PEAK_CELLS; x += 1) {
      let top = 0;
      for (let j = Math.max(0, y - 1); j <= Math.min(PEAK_CELLS - 1, y + 1); j += 1) for (let i = Math.max(0, x - 1); i <= Math.min(PEAK_CELLS - 1, x + 1); i += 1) top = Math.max(top, highest[j * PEAK_CELLS + i]);
      spread[y * PEAK_CELLS + x] = THREE.DataUtils.toHalfFloat(top);
    }
  }
  const peaks = new THREE.DataTexture(spread, PEAK_CELLS, PEAK_CELLS, THREE.RedFormat, THREE.HalfFloatType);
  peaks.needsUpdate = true; // nearest neighbour: each square keeps its own number
  // Low coastal bumps are not worth stepping rays over.
  const flat = relief < 90;
  return { texture, peaks, padElevation, relief: flat ? 0 : relief + 5, skyline: flat ? 0 : skyline + 0.004 };
}

async function loadPlants(url: string) {
  const { width: size, data } = await readPixels(url);
  const plants = new Float32Array(size * size);
  for (let i = 0; i < plants.length; i += 1) plants[i] = data[i * 4 + 1] > 90 ? -1 : data[i * 4] / 255; // -1 = water
  return { size, data: plants };
}

async function loadLaunchMaps(id: LaunchSiteId, small: boolean, gl: THREE.WebGLRenderer): Promise<LaunchMaps> {
  const base = `${EARTH_BASE}sites/${id}-`;
  const loader = new THREE.TextureLoader();
  const sharp = Math.min(small ? 4 : 16, gl.capabilities.getMaxAnisotropy());
  const picture = async (name: string, colour = true) => {
    const texture = await loader.loadAsync(`${base}${name}.webp`);
    texture.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.anisotropy = sharp;
    gl.initTexture(texture); // upload now, not in the middle of the film
    return texture;
  };
  const size = small ? '1k' : '2k';
  const [near, mid, region, cover, height, plants] = await Promise.all([
    picture(`near-${size}`), picture(`mid-${size}`), picture('region-1k'), picture('cover-1k', false),
    loadHeight(`${base}height-${small ? '512' : '1k'}.png`), loadPlants(`${base}cover-1k.webp`),
  ]);
  gl.initTexture(height.texture);
  gl.initTexture(height.peaks);
  return { near, mid, region, cover, height: height.texture, peaks: height.peaks, padElevation: height.padElevation, relief: height.relief, skyline: height.skyline, plants };
}

const dispose = (maps: LaunchMaps) => { for (const texture of [maps.near, maps.mid, maps.region, maps.cover, maps.height, maps.peaks]) texture.dispose(); };

// The maps of the chosen launch site. Browsing the sites loads them one by one; the last three
// stay in memory, so going back to one is instant. `maps` is null until they have arrived, and
// `done` also turns true when a download failed, so the film never waits for ever.
export function useLaunchMaps(id: LaunchSiteId) {
  const gl = useThree((state) => state.gl);
  const small = useSmallScreen();
  const kept = useRef(new Map<LaunchSiteId, LaunchMaps>());
  const [state, setState] = useState<{ id: LaunchSiteId; maps: LaunchMaps | null } | null>(null);
  useEffect(() => {
    let live = true;
    const store = kept.current;
    const show = (maps: LaunchMaps | null) => { if (live) setState({ id, maps }); };
    const known = store.get(id);
    if (known) { store.delete(id); store.set(id, known); }
    // A short pause, so that stepping quickly through the list does not start five downloads.
    const timer = window.setTimeout(() => {
      if (known) { show(known); return; }
      loadLaunchMaps(id, small, gl).then((maps) => {
        if (!live) { dispose(maps); return; }
        store.set(id, maps);
        for (const [key, old] of store) { if (store.size <= 3) break; if (key !== id) { store.delete(key); dispose(old); } }
        show(maps);
      }).catch(() => show(null));
    }, known ? 0 : 140);
    return () => { live = false; window.clearTimeout(timer); };
  }, [id, small, gl]);
  useEffect(() => { const store = kept.current; return () => { store.forEach(dispose); store.clear(); }; }, []);
  const current = state?.id === id ? state : null;
  return { maps: current?.maps ?? null, done: current !== null };
}

// The globe seen during the cruise: day colour, night lights and cloud cover.
export function useGlobeMaps() {
  const small = useSmallScreen();
  return useTextureSet(
    { day: `earth-color-${small ? '2k' : '4k'}.jpg`, night: `earth-night-${small ? '1k' : '2k'}.jpg`, clouds: `earth-clouds-${small ? '2k' : '4k'}.jpg` },
    { day: [24, 46, 78], night: [0, 0, 0], clouds: [0, 0, 0] },
    ['clouds'],
  );
}
