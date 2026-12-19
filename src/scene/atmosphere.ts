import * as THREE from 'three';

// Earth's air, as light sees it. Air molecules scatter blue light most (Rayleigh), haze scatters
// all colours forward (Mie), and ozone swallows orange light on long paths. Added up along each
// view ray, those three give the blue noon sky, the warm low sun, the pale horizon, the haze in
// front of far mountains and, from high up, the thin blue line over a black sky. Nothing here is
// painted: change the sun's height and the colours follow.
//
// The coefficients are the usual ones for a clear Earth sky (Bruneton 2017, Hillaire 2020).
// MODELLED: the haze is a choice per launch site, the air is the same everywhere on Earth, and
// light scattered more than once is approximated.

const R: [number, number, number] = [5.802e-6, 13.558e-6, 33.1e-6]; // Rayleigh, per metre at sea level
const HR = 8000;
const MIE = 3.996e-6;
const MIE_LOSS = 4.44e-6;
const HM = 1200;
const OZONE: [number, number, number] = [0.00975, 0.0282, 0.00128]; // straight up through the whole layer
const OZONE_HEIGHT = 25000;
const PLANET = 6371000;
const TOP = 90000;

// Sunlight above the air, in the scene's light units. The slight blue lift is the camera's white
// balance: a photographer sets white for daylight, not for the bare sun.
export const SUN_ABOVE: [number, number, number] = [5.4, 5.65, 6.4];

export const AIR_GLSL = /* glsl */ `
  uniform vec3 uSun;
  uniform vec3 uSunTop;
  uniform float uHaze;
  uniform vec3 uMultiLow;
  uniform vec3 uMultiHigh;
  uniform float uR;

  const vec3 AIR_R = vec3(${R.map((v) => v.toExponential(4)).join(', ')});
  const vec3 AIR_O = vec3(${OZONE.join(', ')});
  const float AIR_HR = ${HR.toFixed(1)};
  const float AIR_HM = ${HM.toFixed(1)};
  const float AIR_TOP = ${TOP.toFixed(1)};

  // Metres of sea-level air between height h and space, along a ray whose zenith cosine is mu
  // (Schueler's fit to the Chapman function, good down to and below the horizon).
  float airColumn(float scale, float h, float mu) {
    float x = uR / scale;
    float y = h / scale;
    float c = 1.2533 * sqrt(x + y);
    if (mu >= 0.0) return scale * exp(-y) * c / (c * mu + 1.0);
    float x0 = sqrt(max(1.0 - mu * mu, 0.0)) * (x + y);
    return scale * max(2.0 * 1.2533 * sqrt(x0) * exp(min(x - x0, 40.0)) - exp(-y) * c / (1.0 - c * mu), 0.0);
  }

  // Sunlight left at height h, where the sun stands at zenith cosine mu.
  vec3 sunThroughAir(float h, float mu) {
    float s = sqrt(max(1.0 - mu * mu, 0.0)) * (uR + h) / (uR + ${OZONE_HEIGHT.toFixed(1)});
    float ozone = h < ${OZONE_HEIGHT.toFixed(1)} ? 1.0 / sqrt(max(1.0 - s * s, 0.004)) : (mu < 0.0 && s < 1.0 ? 2.0 / sqrt(max(1.0 - s * s, 0.004)) : 0.0);
    return exp(-(AIR_R * airColumn(AIR_HR, h, mu) + ${MIE_LOSS.toExponential(4)} * uHaze * airColumn(AIR_HM, h, mu) + AIR_O * ozone));
  }

  // Light the air sends toward the camera from the stretch a..b of a ray, and the share of the
  // light from its far end that gets through. The samples crowd where the air is densest.
  void airlight(vec3 d, float h, float a, float b, int steps, out vec3 glow, out vec3 clear) {
    float mu = dot(d, uSun);
    float rayleigh = 0.0596831 * (1.0 + mu * mu);
    const float g = 0.78;
    float mie = 0.1193662 * ((1.0 - g * g) * (1.0 + mu * mu)) / ((2.0 + g * g) * pow(max(1.0 + g * g - 2.0 * g * mu, 1e-4), 1.5));
    float r0 = uR + h;
    float dense = clamp(-r0 * d.y, a, b);
    bool middle = dense > a + 1.0 && dense < b - 1.0;
    vec2 column = vec2(0.0);
    glow = vec3(0.0);
    float previous = a;
    for (int i = 0; i < 24; i++) {
      if (i >= steps) break;
      float u = (float(i) + 1.0) / float(steps);
      float t;
      if (middle) { float s = u * 2.0 - 1.0; t = mix(dense, s < 0.0 ? a : b, s * s); }
      else if (dense <= a + 1.0) t = mix(a, b, u * u);
      else t = mix(b, a, (1.0 - u) * (1.0 - u));
      float dt = t - previous;
      float m = previous + 0.5 * dt;
      previous = t;
      float r = sqrt(max(r0 * r0 + m * (m + 2.0 * r0 * d.y), 1.0));
      float y = max(r - uR, 0.0);
      vec2 rho = exp(-y / vec2(AIR_HR, AIR_HM));
      column += rho * dt * 0.5;
      vec3 seen = exp(-(AIR_R * column.x + ${MIE_LOSS.toExponential(4)} * uHaze * column.y));
      vec3 lit = sunThroughAir(y, (r0 * uSun.y + m * mu) / r);
      float haze = ${MIE.toExponential(4)} * uHaze * rho.y;
      vec3 air = AIR_R * rho.x;
      vec3 again = uMultiLow * exp(-y / 9000.0) + uMultiHigh;
      glow += seen * (lit * (air * rayleigh + haze * mie) + (air + haze) * again) * dt;
      column += rho * dt * 0.5;
    }
    glow *= uSunTop;
    clear = exp(-(AIR_R * column.x + ${MIE_LOSS.toExponential(4)} * uHaze * column.y));
  }

  // The part of a ray inside the air: x = entry, y = exit; y < x when it misses.
  vec2 insideAir(vec3 d, float h) {
    float b = (uR + h) * d.y;
    float c = (h - AIR_TOP) * (2.0 * uR + h + AIR_TOP);
    float disc = b * b - c;
    if (disc < 0.0) return vec2(1.0, 0.0);
    float s = sqrt(disc);
    return vec2(max(-b - s, 0.0), -b + s);
  }
`;

// ---------- the same air on the processor ----------

type Triple = [number, number, number];
const each = (f: (i: 0 | 1 | 2) => number): Triple => [f(0), f(1), f(2)];

function column(scale: number, h: number, mu: number) {
  const x = PLANET / scale;
  const y = h / scale;
  const c = 1.2533 * Math.sqrt(x + y);
  if (mu >= 0) return (scale * Math.exp(-y) * c) / (c * mu + 1);
  const x0 = Math.sqrt(Math.max(1 - mu * mu, 0)) * (x + y);
  return scale * Math.max(2 * 1.2533 * Math.sqrt(x0) * Math.exp(Math.min(x - x0, 40)) - (Math.exp(-y) * c) / (1 - c * mu), 0);
}

function sunThrough(h: number, mu: number, haze: number): Triple {
  const s = (Math.sqrt(Math.max(1 - mu * mu, 0)) * (PLANET + h)) / (PLANET + OZONE_HEIGHT);
  const ozone = h < OZONE_HEIGHT ? 1 / Math.sqrt(Math.max(1 - s * s, 0.004)) : 0;
  const air = column(HR, h, mu);
  const mist = MIE_LOSS * haze * column(HM, h, mu);
  return each((i) => Math.exp(-(R[i] * air + mist + OZONE[i] * ozone)));
}

interface Sample { light: Triple; again: Triple }

// One ray: light scattered once toward the start (isotropic, for the multiple-scattering estimate,
// or with the real phase functions), and how much an even glow all around would add.
function follow(dx: number, dy: number, dz: number, h: number, sun: THREE.Vector3, haze: number, steps: number, multi: ((y: number) => Triple) | null): Sample {
  const r0 = PLANET + h;
  const b = r0 * dy;
  const down = b * b - h * (2 * PLANET + h);
  const ground = dy < 0 && down > 0;
  const end = ground ? -b - Math.sqrt(down) : -b + Math.sqrt(Math.max(b * b - (h - TOP) * (2 * PLANET + h + TOP), 0));
  const mu = dx * sun.x + dy * sun.y + dz * sun.z;
  const g = 0.78;
  const flat = 1 / (4 * Math.PI);
  const rayleigh = multi ? 0.0596831 * (1 + mu * mu) : flat;
  const mie = multi ? (0.1193662 * (1 - g * g) * (1 + mu * mu)) / ((2 + g * g) * Math.pow(Math.max(1 + g * g - 2 * g * mu, 1e-4), 1.5)) : flat;
  const light: Triple = [0, 0, 0];
  const again: Triple = [0, 0, 0];
  let air = 0;
  let mist = 0;
  let previous = 0;
  for (let i = 0; i < steps; i += 1) {
    const u = (i + 1) / steps;
    const t = end * u * u;
    const dt = t - previous;
    const m = previous + dt / 2;
    previous = t;
    const r = Math.sqrt(r0 * r0 + m * (m + 2 * r0 * dy));
    const y = Math.max(r - PLANET, 0);
    const ra = Math.exp(-y / HR);
    const rm = Math.exp(-y / HM);
    air += (ra * dt) / 2;
    mist += (rm * dt) / 2;
    const lit = sunThrough(y, (r0 * sun.y + m * mu) / r, haze);
    const extra = multi ? multi(y) : null;
    for (const k of [0, 1, 2] as const) {
      const seen = Math.exp(-(R[k] * air + MIE_LOSS * haze * mist));
      const sr = R[k] * ra;
      const sm = MIE * haze * rm;
      light[k] += seen * (lit[k] * (sr * rayleigh + sm * mie) + (extra ? (sr + sm) * extra[k] : 0)) * dt;
      again[k] += seen * (sr + sm) * dt;
    }
    air += (ra * dt) / 2;
    mist += (rm * dt) / 2;
  }
  if (ground && !multi) {
    // Light bounced off the ground, which is a dull quarter-bright surface.
    const lit = sunThrough(0, Math.max(sun.y, 0), haze);
    for (const k of [0, 1, 2] as const) light[k] += (Math.exp(-(R[k] * air + MIE_LOSS * haze * mist)) * lit[k] * Math.max(sun.y, 0) * 0.25) / Math.PI;
  }
  return { light, again };
}

// Evenly spread directions over the sphere.
function directions(count: number) {
  return Array.from({ length: count }, (_, i): Triple => {
    const y = 1 - (2 * i + 1) / count;
    const r = Math.sqrt(1 - y * y);
    const a = i * 2.399963;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  });
}

export interface Air {
  haze: number;
  multiLow: THREE.Vector3;
  multiHigh: THREE.Vector3;
  // Colour and strength of direct sunlight on the ground (a light of intensity 1).
  sun: THREE.Color;
  // Light from the whole sky on flat ground, in the same units as `sun`.
  sky: THREE.Color;
  // Sky colour at a direction, seen from the ground. For reflections and ambient light.
  look: (x: number, y: number, z: number) => Triple;
}

// Works out what depends only on where the sun is: light scattered more than once (after
// Hillaire 2020), the colour of the sun on the ground and the light of the sky.
export function createAir(sun: THREE.Vector3, haze: number): Air {
  const spread = directions(48);
  const glowAt = (h: number): Triple => {
    const light: Triple = [0, 0, 0];
    const again: Triple = [0, 0, 0];
    for (const [x, y, z] of spread) {
      const s = follow(x, y, z, h, sun, haze, 14, null);
      for (const k of [0, 1, 2] as const) { light[k] += s.light[k] / spread.length; again[k] += s.again[k] / spread.length; }
    }
    return each((k) => light[k] / (1 - again[k]));
  };
  const low = glowAt(20);
  const high = glowAt(32000);
  const multiHigh = high;
  const multiLow = each((k) => Math.max(low[k] - high[k], 0));
  const multi = (y: number): Triple => { const f = Math.exp(-y / 9000); return each((k) => multiLow[k] * f + multiHigh[k]); };
  const look = (x: number, y: number, z: number): Triple => {
    const s = follow(x, Math.max(y, 0.004), z, 20, sun, haze, 18, multi).light;
    return each((k) => s[k] * SUN_ABOVE[k]);
  };
  const sky: Triple = [0, 0, 0];
  const dome = directions(192).filter((d) => d[1] > 0);
  for (const [x, y, z] of dome) {
    const s = look(x, y, z);
    for (const k of [0, 1, 2] as const) sky[k] += (s[k] * y * 2 * Math.PI) / dome.length;
  }
  const direct = sunThrough(20, sun.y, haze);
  return {
    haze,
    multiLow: new THREE.Vector3(...multiLow),
    multiHigh: new THREE.Vector3(...multiHigh),
    sun: new THREE.Color(...each((k) => direct[k] * SUN_ABOVE[k])),
    sky: new THREE.Color(...sky),
    look,
  };
}

export function airUniforms(sun: THREE.Vector3, air: Air) {
  return {
    uSun: { value: sun.clone() },
    uSunTop: { value: new THREE.Vector3(...SUN_ABOVE) },
    uHaze: { value: air.haze },
    uMultiLow: { value: air.multiLow.clone() },
    uMultiHigh: { value: air.multiHigh.clone() },
    uR: { value: PLANET },
  };
}

// Compass bearing (degrees) and height above the horizon → a direction in the launch scene,
// where x points along the flight, y is up and z is to its right.
export function sunVector(bearing: number, elevation: number, flight: number) {
  const a = ((bearing - flight) * Math.PI) / 180;
  const e = (elevation * Math.PI) / 180;
  return new THREE.Vector3(Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a));
}
