import * as THREE from 'three';
import { DUST_ALBEDO, DUST_LOSS, DUST_PHASE, PHASE_STEPS } from './marsDust';

// The air of Mars, as light sees it. It is so thin that the gas itself hardly shows; what colours
// the sky is dust that never settles. Sunlight is followed through that dust along every view ray,
// with the scattering table in marsDust.ts, so the sky, the haze over far hills, the thin bright
// line around the planet and the blue glow near the Sun all come from the same few numbers.
//
// MODELLED: dust thins out with height like the gas (scale height 11 km), a trace of ice haze sits
// above it, and light scattered more than once is estimated (after Hillaire 2020). How much dust
// there is, the optical depth, is a choice per site; 0.3 to 0.9 is usual outside the storm season.

export const MARS_RADIUS = 3396190;
const HD = 11000; // scale height of gas and dust, m
const HI = 21000; // of the ice haze
const TOP = 130000;
const ICE_DEPTH = 0.012;
const ICE_TINT: Triple = [0.72, 1, 1.42];
type Triple = [number, number, number];

// Sunlight above the air in the scene's light units, white-balanced to the bare Sun.
export const MARS_SUN: Triple = [5.9, 5.9, 5.9];

const v3 = (v: Triple) => `vec3(${v.map((x) => x.toFixed(5)).join(', ')})`;
const each = (f: (i: 0 | 1 | 2) => number): Triple => [f(0), f(1), f(2)];

export const MARS_AIR_GLSL = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uSunTop;
  uniform float uDust;      // optical depth straight up
  uniform vec3 uUp;         // away from the planet's centre, at the camera
  uniform float uHigh;      // camera height above the landing point, m
  uniform vec3 uGlowLow;
  uniform vec3 uGlowHigh;
  uniform float uGlowSun;   // height of the Sun (sine) for which those two were worked out
  uniform sampler2D uPhase;

  const float MARS_R = ${MARS_RADIUS.toFixed(1)};
  const float AIR_HD = ${HD.toFixed(1)};
  const float AIR_HI = ${HI.toFixed(1)};
  const float AIR_TOP = ${TOP.toFixed(1)};
  const vec3 DUST_OUT = ${v3(each((i) => DUST_LOSS[i] / HD))};
  const vec3 DUST_BACK = ${v3(each((i) => (DUST_LOSS[i] * DUST_ALBEDO[i])))} / AIR_HD;
  const vec3 ICE_OUT = ${v3(each((i) => ICE_DEPTH * ICE_TINT[i]))} / AIR_HI;

  // Metres of ground-level air between height h and space, along a ray with zenith cosine mu
  // (Schueler's fit to the Chapman function).
  float airColumn(float scale, float h, float mu) {
    float x = MARS_R / scale;
    float y = h / scale;
    float c = 1.2533 * sqrt(x + y);
    if (mu >= 0.0) return scale * exp(-y) * c / (c * mu + 1.0);
    float x0 = sqrt(max(1.0 - mu * mu, 0.0)) * (x + y);
    return scale * max(2.0 * 1.2533 * sqrt(x0) * exp(min(x - x0, 40.0)) - exp(-y) * c / (1.0 - c * mu), 0.0);
  }
  vec3 sunThroughAir(float h, float mu) {
    return exp(-(DUST_OUT * uDust * airColumn(AIR_HD, h, mu) + ICE_OUT * airColumn(AIR_HI, h, mu)));
  }
  vec3 dustPhase(float mu) {
    float a = acos(clamp(mu, -1.0, 1.0)) * 0.31830989;
    return texture2D(uPhase, vec2((sqrt(a) * ${(PHASE_STEPS - 1).toFixed(1)} + 0.5) / ${PHASE_STEPS.toFixed(1)}, 0.5)).rgb;
  }
  float icePhase(float mu) {
    const float g = 0.62;
    return 0.75 * 0.0795775 * (1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * mu, 1e-4), 1.5) + 0.25 * 0.0596831 * (1.0 + mu * mu);
  }

  // How much daylight is left to be scattered about, by the height of the Sun at a place.
  float dayness(float mu) { return smoothstep(-0.14, 0.52, mu); }

  // Light the air sends to the camera from the stretch a..b of a ray: once scattered by dust
  // (still without its phase function), everything else, and what is left of the light behind.
  void marsAirlight(vec3 d, float a, float b, int steps, out vec3 once, out vec3 rest, out vec3 clear) {
    float mu = dot(d, uSunDir);
    float up = dot(d, uUp);
    float sunUp = dot(uSunDir, uUp);
    float ice = icePhase(mu);
    float r0 = MARS_R + uHigh;
    float dense = clamp(-r0 * up, a, b);
    bool middle = dense > a + 1.0 && dense < b - 1.0;
    vec2 column = vec2(0.0);
    once = vec3(0.0);
    rest = vec3(0.0);
    float before = a;
    for (int i = 0; i < 28; i++) {
      if (i >= steps) break;
      float u = (float(i) + 1.0) / float(steps);
      float t;
      if (middle) { float s = u * 2.0 - 1.0; t = mix(dense, s < 0.0 ? a : b, s * s); }
      else if (dense <= a + 1.0) t = mix(a, b, u * u);
      else t = mix(b, a, (1.0 - u) * (1.0 - u));
      float dt = t - before;
      float m = before + 0.5 * dt;
      before = t;
      float r = sqrt(max(r0 * r0 + m * (m + 2.0 * r0 * up), 1.0));
      float y = max(r - MARS_R, 0.0);
      vec2 rho = exp(-y / vec2(AIR_HD, AIR_HI));
      column += rho * dt * 0.5;
      vec3 seen = exp(-(DUST_OUT * uDust * column.x + ICE_OUT * column.y));
      float high = (r0 * sunUp + m * mu) / r;
      vec3 lit = sunThroughAir(y, high);
      float day = min(dayness(high) / dayness(uGlowSun), 1.3);
      vec3 dust = DUST_BACK * uDust * rho.x;
      vec3 frost = ICE_OUT * rho.y;
      once += seen * lit * dust * dt;
      rest += seen * (lit * frost * ice + (dust + frost) * day * (uGlowLow * exp(-y / 10000.0) + uGlowHigh)) * dt;
      column += rho * dt * 0.5;
    }
    once *= uSunTop;
    rest *= uSunTop;
    clear = exp(-(DUST_OUT * uDust * column.x + ICE_OUT * column.y));
  }
  // The part of a ray inside the air: x = entry, y = exit; y < x when it misses.
  vec2 insideAir(vec3 d) {
    float b = (MARS_R + uHigh) * dot(d, uUp);
    float c = (uHigh - AIR_TOP) * (2.0 * MARS_R + uHigh + AIR_TOP);
    float disc = b * b - c;
    if (disc < 0.0) return vec2(1.0, 0.0);
    float s = sqrt(disc);
    return vec2(max(-b - s, 0.0), -b + s);
  }
`;

let phaseTexture: THREE.DataTexture | null = null;
export function dustPhaseTexture() {
  if (phaseTexture) return phaseTexture;
  const data = new Float32Array(PHASE_STEPS * 4);
  for (let i = 0; i < PHASE_STEPS; i += 1) { data[i * 4] = DUST_PHASE[i * 3]; data[i * 4 + 1] = DUST_PHASE[i * 3 + 1]; data[i * 4 + 2] = DUST_PHASE[i * 3 + 2]; data[i * 4 + 3] = 1; }
  const half = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i += 1) half[i] = THREE.DataUtils.toHalfFloat(data[i]);
  phaseTexture = new THREE.DataTexture(half, PHASE_STEPS, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  phaseTexture.magFilter = phaseTexture.minFilter = THREE.LinearFilter;
  phaseTexture.colorSpace = THREE.NoColorSpace;
  phaseTexture.needsUpdate = true;
  return phaseTexture;
}

// ---------- the same air on the processor ----------

function column(scale: number, h: number, mu: number) {
  const x = MARS_RADIUS / scale;
  const y = h / scale;
  const c = 1.2533 * Math.sqrt(x + y);
  if (mu >= 0) return (scale * Math.exp(-y) * c) / (c * mu + 1);
  const x0 = Math.sqrt(Math.max(1 - mu * mu, 0)) * (x + y);
  return scale * Math.max(2 * 1.2533 * Math.sqrt(x0) * Math.exp(Math.min(x - x0, 40)) - (Math.exp(-y) * c) / (1 - c * mu), 0);
}
const loss = (depth: number, dust: number, ice: number): Triple => each((i) => Math.exp(-((DUST_LOSS[i] * depth * dust) / HD + (ICE_DEPTH * ICE_TINT[i] * ice) / HI)));
const sunThrough = (h: number, mu: number, depth: number) => loss(depth, column(HD, h, mu), column(HI, h, mu));

function phase(mu: number): Triple {
  const x = Math.sqrt(Math.acos(Math.max(-1, Math.min(1, mu))) / Math.PI) * (PHASE_STEPS - 1);
  const i = Math.min(PHASE_STEPS - 2, Math.floor(x));
  const f = x - i;
  return each((k) => DUST_PHASE[i * 3 + k] * (1 - f) + DUST_PHASE[i * 3 + 3 + k] * f);
}

const GROUND: Triple = [0.19, 0.11, 0.055]; // light the dusty ground throws back

function follow(dx: number, dy: number, dz: number, h: number, sun: THREE.Vector3, depth: number, steps: number, multi: ((y: number) => Triple) | null) {
  const r0 = MARS_RADIUS + h;
  const b = r0 * dy;
  const down = b * b - h * (2 * MARS_RADIUS + h);
  const ground = dy < 0 && down > 0;
  const end = ground ? -b - Math.sqrt(down) : -b + Math.sqrt(Math.max(b * b - (h - TOP) * (2 * MARS_RADIUS + h + TOP), 0));
  const mu = dx * sun.x + dy * sun.y + dz * sun.z;
  const flat = 1 / (4 * Math.PI);
  const dustward = multi ? phase(mu) : ([flat, flat, flat] as Triple);
  const light: Triple = [0, 0, 0];
  const again: Triple = [0, 0, 0];
  let dust = 0;
  let ice = 0;
  let before = 0;
  for (let i = 0; i < steps; i += 1) {
    const u = (i + 1) / steps;
    const t = end * u * u;
    const dt = t - before;
    const m = before + dt / 2;
    before = t;
    const r = Math.sqrt(r0 * r0 + m * (m + 2 * r0 * dy));
    const y = Math.max(r - MARS_RADIUS, 0);
    const rd = Math.exp(-y / HD);
    const ri = Math.exp(-y / HI);
    dust += (rd * dt) / 2;
    ice += (ri * dt) / 2;
    const seen = loss(depth, dust, ice);
    const lit = sunThrough(y, (r0 * sun.y + m * mu) / r, depth);
    const extra = multi ? multi(y) : null;
    for (const k of [0, 1, 2] as const) {
      const sd = (DUST_LOSS[k] * DUST_ALBEDO[k] * depth * rd) / HD;
      const si = (ICE_DEPTH * ICE_TINT[k] * ri) / HI;
      light[k] += seen[k] * (lit[k] * (sd * dustward[k] + si * flat) + (extra ? (sd + si) * extra[k] : 0)) * dt;
      again[k] += seen[k] * (sd + si) * dt;
    }
    dust += (rd * dt) / 2;
    ice += (ri * dt) / 2;
  }
  if (ground && !multi) {
    const lit = sunThrough(0, Math.max(sun.y, 0), depth);
    const seen = loss(depth, dust, ice);
    for (const k of [0, 1, 2] as const) light[k] += (seen[k] * lit[k] * Math.max(sun.y, 0) * GROUND[k]) / Math.PI;
  }
  return { light, again };
}

function directions(count: number) {
  return Array.from({ length: count }, (_, i): Triple => {
    const y = 1 - (2 * i + 1) / count;
    const r = Math.sqrt(1 - y * y);
    const a = i * 2.399963;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  });
}

export interface MarsAir {
  depth: number;
  glowLow: THREE.Vector3;
  glowHigh: THREE.Vector3;
  sun: THREE.Color; // direct sunlight on the ground (for a light of intensity 1)
  sky: THREE.Color; // light of the whole sky on level ground
  look: (x: number, y: number, z: number) => Triple; // sky colour in a direction, from the ground
}

export function createMarsAir(sun: THREE.Vector3, depth: number): MarsAir {
  const spread = directions(48);
  const glowAt = (h: number): Triple => {
    const light: Triple = [0, 0, 0];
    const again: Triple = [0, 0, 0];
    for (const [x, y, z] of spread) {
      const s = follow(x, y, z, h, sun, depth, 14, null);
      for (const k of [0, 1, 2] as const) { light[k] += s.light[k] / spread.length; again[k] += s.again[k] / spread.length; }
    }
    return each((k) => light[k] / Math.max(1 - again[k], 0.12));
  };
  const low = glowAt(20);
  const high = glowAt(34000);
  const glowLow = each((k) => Math.max(low[k] - high[k], 0));
  const multi = (y: number): Triple => { const f = Math.exp(-y / 10000); return each((k) => glowLow[k] * f + high[k]); };
  const look = (x: number, y: number, z: number): Triple => {
    const s = follow(x, Math.max(y, 0.004), z, 20, sun, depth, 20, multi).light;
    return each((k) => s[k] * MARS_SUN[k]);
  };
  const sky: Triple = [0, 0, 0];
  const dome = directions(220).filter((d) => d[1] > 0);
  for (const [x, y, z] of dome) {
    const s = look(x, y, z);
    for (const k of [0, 1, 2] as const) sky[k] += (s[k] * y * 2 * Math.PI) / dome.length;
  }
  const direct = sunThrough(20, sun.y, depth);
  return { depth, glowLow: new THREE.Vector3(...glowLow), glowHigh: new THREE.Vector3(...high), sun: new THREE.Color(...each((k) => direct[k] * MARS_SUN[k])), sky: new THREE.Color(...sky), look };
}

// One set of uniforms is shared by the sky, the ground and everything else that hangs in the haze.
export function marsAirUniforms(sun: THREE.Vector3, air: MarsAir) {
  return {
    uSunDir: { value: sun.clone() },
    uSunTop: { value: new THREE.Vector3(...MARS_SUN) },
    uDust: { value: air.depth },
    uUp: { value: new THREE.Vector3(0, 1, 0) },
    uHigh: { value: 2 },
    uGlowLow: { value: air.glowLow.clone() },
    uGlowHigh: { value: air.glowHigh.clone() },
    uGlowSun: { value: Math.max(sun.y, 0.02) },
    uPhase: { value: dustPhaseTexture() },
  };
}
export type MarsAirUniforms = ReturnType<typeof marsAirUniforms>;

const centre = new THREE.Vector3(0, -MARS_RADIUS, 0);
const away = new THREE.Vector3();
export function followCamera(uniforms: MarsAirUniforms, camera: THREE.Vector3) {
  away.copy(camera).sub(centre);
  const r = away.length();
  uniforms.uUp.value.copy(away).multiplyScalar(1 / r);
  uniforms.uHigh.value = Math.max(r - MARS_RADIUS, 0.5);
}

// Compass bearing and height above the horizon → a direction in the landing scene, where x points
// east, y up and z south.
export function compass(bearing: number, elevation: number) {
  const a = (bearing * Math.PI) / 180;
  const e = (elevation * Math.PI) / 180;
  return new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a));
}
