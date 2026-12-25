// The flight of a lander through the air of Mars, second by second.
//
// OBSERVED: the points below are the reconstructed flight of NASA's Perseverance on 18 February
// 2021: time from entry interface, speed, height above the MOLA zero level and flight path angle.
//   C. Karlgaard et al., "Mars Entry, Descent, and Landing Instrumentation 2: Trajectory,
//   Aerodynamics, and Atmosphere Reconstruction", AIAA SciTech 2022, table 8
//   https://ntrs.nasa.gov/citations/20210024320
// Two heights in that table (peak load and Mach 15) are out by one row: they do not fit the speeds
// and angles around them. The text of the same paper gives 21.74 km at Mach 17.24, which does.
// The event times, 10.7 g and 1,600 °C come from
//   S. Dutta et al., "Post-flight Analysis of Atmospheric Properties from Mars 2020", figure 1
//   https://ntrs.nasa.gov/citations/20210024126
// and so does the air: its density is the table in the appendix of that paper.
//
// MODELLED: the lines between the points, the bank angles, the heat on the shield between its
// published peaks, and everything after the backshell is gone (Perseverance then used a sky crane;
// this lander brakes at a steady 1.8 m/s² and sets down on legs at InSight's 2.24 m/s).

export const SITE_LEVEL = -2.569; // km, the ground where Perseverance stands
export const HEADING = 100.28; // degrees from north: the direction of the flight at entry
const G = 9.80665;

// [seconds from entry, speed m/s, height km (MOLA), flight path angle in degrees]
const FLOWN: readonly (readonly [number, number, number, number])[] = [
  [0, 5333.56, 128.22, -16.18],
  [50.86, 5380.99, 58.86, -13.31],
  [66.363, 5168.3, 40.69, -12.22],
  [81.734, 4286.01, 25.81, -10.71],
  [87.552, 3716.71, 21.7, -9.12],
  [91.892, 3285.44, 19.47, -7.82],
  [101.984, 2431.93, 16.09, -5.24],
  [105.132, 2222.82, 15.47, -4.3],
  [124.109, 1413.38, 14.07, -0.97],
  [129.984, 1263.61, 13.97, -0.56],
  [137.632, 1108.89, 13.92, 0.07],
  [223.61, 466.77, 11.74, -9.55],
  [240.61, 414.38, 10.04, -16.26],
  [263.234, 145.63, 7.92, -31.4],
  [357.531, 82.14, -0.34, -81.3],
];

// When things happen, in seconds from entry interface.
export const MET = {
  cruiseSeparation: -600, entry: 0, peakHeating: 68, peakLoad: 83, reversal1: 81.734, reversal2: 101.984, reversal3: 129.984,
  parachute: 240.61, inflated: 241.9, heatShield: 263.234, legs: 273.2, radar: 297, vision: 339, backshell: 357.531,
} as const;

// Density of the air on that day (kg/m³) every 5 km from −2.5 km to 127.5 km above MOLA zero.
const DENSITY = [1.614e-2, 1.129e-2, 7.431e-3, 4.919e-3, 3.09e-3, 1.922e-3, 1.145e-3, 6.789e-4, 4.005e-4, 2.41e-4, 1.361e-4, 7.478e-5, 4.103e-5, 2.229e-5, 1.209e-5, 6.337e-6, 3.297e-6, 1.758e-6, 9.49e-7, 5.138e-7, 2.787e-7, 1.514e-7, 8.242e-8, 4.494e-8, 2.455e-8, 1.343e-8, 7.4e-9];
export function airDensity(km: number) {
  const x = Math.max(0, (km + 2.5) / 5);
  const i = Math.min(DENSITY.length - 2, Math.floor(x));
  return Math.exp(Math.log(DENSITY[i]) + (Math.log(DENSITY[i + 1]) - Math.log(DENSITY[i])) * (x - i));
}

// Smooth curves through points without overshoot (Fritsch & Carlson).
function curve(points: readonly (readonly [number, number])[]) {
  const n = points.length;
  const slope = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
  const m = points.map((_, i) => {
    if (i === 0) return slope[0];
    if (i === n - 1) return slope[n - 2];
    if (slope[i - 1] * slope[i] <= 0) return 0;
    const a = points[i][0] - points[i - 1][0];
    const b = points[i + 1][0] - points[i][0];
    return (3 * (a + b)) / ((2 * b + a) / slope[i - 1] + (b + 2 * a) / slope[i]);
  });
  return (x: number) => {
    if (x <= points[0][0]) return points[0][1] + m[0] * (x - points[0][0]);
    if (x >= points[n - 1][0]) return points[n - 1][1] + m[n - 1] * (x - points[n - 1][0]);
    let i = 0;
    while (x > points[i + 1][0]) i += 1;
    const h = points[i + 1][0] - points[i][0];
    const t = (x - points[i][0]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return points[i][1] * (2 * t3 - 3 * t2 + 1) + m[i] * h * (t3 - 2 * t2 + t) + points[i + 1][1] * (3 * t2 - 2 * t3) + m[i + 1] * h * (t3 - t2);
  };
}

const speedAt = curve(FLOWN.map(([t, v]) => [t, v]));
const heightAt = curve(FLOWN.map(([t, , h]) => [t, h]));
const angleAt = curve(FLOWN.map(([t, , , a]) => [t, a]));

// Distance along the ground still to fly, from the speeds and angles above: 611 km in all.
const END = MET.backshell;
const STEP = 0.25;
const toGo = (() => {
  const count = Math.ceil(END / STEP) + 1;
  const list = new Float64Array(count);
  for (let i = count - 2; i >= 0; i -= 1) {
    const t = (i + 0.5) * STEP;
    list[i] = list[i + 1] + speedAt(t) * Math.cos((angleAt(t) * Math.PI) / 180) * (3396.2 / (3396.2 + heightAt(t))) * STEP;
  }
  return list;
})();

export interface FlightPoint {
  met: number;
  height: number; // m above the ground at the landing point
  speed: number; // m/s
  angle: number; // flight path angle, degrees below the horizon are negative
  toGo: number; // m along the ground to the landing point
  load: number; // deceleration in Earth g
  heat: number; // temperature of the heat shield, °C
  shine: number; // how brightly the gas around it glows, 1 at its brightest (MODELLED)
  bank: number; // degrees around the direction of flight
}

// Before the air: a path around Mars. Only the last ten minutes are shown, high above the planet.
function beforeEntry(met: number): FlightPoint {
  // Reconstructed: 1,421 km up and 4,684 m/s at 540 s before entry. The height is close to a parabola.
  const t = -met;
  const height = (128.22 - SITE_LEVEL) * 1000 + 1485 * t + 1.68 * t * t;
  return { met, height, speed: 5333.56 - 1.2 * t, angle: -16.18 - 0.0436 * t, toGo: toGo[0] + 5120 * t - 1.6 * t * t, load: 0, heat: -60, shine: 0, bank: 0 };
}

// Bank angles as in the flight's nominal profile: 75° early, 45° late, three reversals at the flown
// times, then wings level toward the target (McGrew et al., NTRS 20240015538).
function bankAt(t: number) {
  const size = 75 - 30 * Math.min(1, Math.max(0, (t - 66) / 50));
  const flip = (at: number) => { const x = Math.min(1, Math.max(0, (t - at + 1.5) / 7)); return x * x * (3 - 2 * x); };
  const side = 1 - 2 * flip(MET.reversal1) + 2 * flip(MET.reversal2) - 2 * flip(MET.reversal3);
  const level = Math.min(1, Math.max(0, (t - 137) / 14));
  return side * size * (1 - level) - 12 * level * Math.exp(-(t - 137) / 22);
}

// Heating grows with √density × speed³ (Sutton & Graves). Scaled so that the hottest surface
// reaches the 1,600 °C that was measured, and the shield glows as its temperature says.
const flux = (t: number) => Math.sqrt(airDensity(heightAt(t))) * Math.pow(speedAt(t) / 1000, 3);
const peakFlux = (() => { let best = 0; for (let t = 40; t < 100; t += 0.5) best = Math.max(best, flux(t)); return best; })();
const PEAK_K = 1873;

const cool = (t: number) => {
  // Temperature the heating can hold, lagging a little behind on the way down.
  let k = 0;
  for (const back of [0, 2, 4, 7, 11, 16]) k = Math.max(k, PEAK_K * Math.pow(flux(Math.max(0, t - back)) / peakFlux, 0.25) * Math.exp(-back / 34));
  // It is cold after months in space and takes the better part of a minute to warm through.
  const warm = Math.min(1, Math.max(0, (t - 4) / 44));
  return 210 + (Math.max(k, 210) - 210) * warm * warm * (3 - 2 * warm);
};

// The light of the hot gas grows with its density and, far more steeply, with speed: no more than a
// rule of thumb here, but it puts the glow where it belongs, before and at the peak of the heating,
// and lets it die within seconds as the capsule slows down.
const gas = (t: number) => airDensity(heightAt(t)) ** 0.8 * (speedAt(t) / 1000) ** 7;
const peakGas = (() => { let best = 0; for (let t = 30; t < 100; t += 0.5) best = Math.max(best, gas(t)); return best; })();

const RAD = Math.PI / 180;

export function flightAt(met: number): FlightPoint {
  if (met < 0) return beforeEntry(met);
  const t = Math.min(met, END);
  const x = t / STEP;
  const i = Math.min(toGo.length - 2, Math.floor(x));
  const dv = (speedAt(t + 0.4) - speedAt(Math.max(0, t - 0.4))) / (t < 0.4 ? t + 0.4 : 0.8);
  // What the crew feels: the air's push, without gravity's share along the path.
  const pull = -3.71 * Math.sin(angleAt(t) * RAD);
  const drag = Math.max(0, (pull - dv) / G);
  const lift = t < 235 ? drag * 0.24 : 0;
  return {
    met, height: (heightAt(t) - SITE_LEVEL) * 1000, speed: speedAt(t), angle: angleAt(t),
    toGo: toGo[i] + (toGo[i + 1] - toGo[i]) * (x - i), load: Math.hypot(drag, lift), heat: cool(t) - 273, shine: gas(t) / peakGas, bank: bankAt(t),
  };
}

// ---------- on its own engines ----------

// Free fall for a second, then steady braking to walking speed 20 m above the ground, then straight
// down at a constant speed, as Phoenix and InSight did.
export const FINAL_HEIGHT = 20;
export const TOUCHDOWN_SPEED = 2.24; // m/s, InSight (NASA press kit)
const start = flightAt(MET.backshell);
const DROP = 1.1; // seconds before the engines take over
const afterDrop = { height: start.height - start.speed * DROP - 0.5 * 3.71 * DROP * DROP, speed: start.speed + 3.71 * DROP };
export const BRAKING = (afterDrop.speed ** 2 - TOUCHDOWN_SPEED ** 2) / (2 * (afterDrop.height - FINAL_HEIGHT)); // m/s²
const BRAKE_TIME = (afterDrop.speed - TOUCHDOWN_SPEED) / BRAKING;
export const POWERED = { ignition: MET.backshell + DROP, final: MET.backshell + DROP + BRAKE_TIME, touchdown: MET.backshell + DROP + BRAKE_TIME + FINAL_HEIGHT / TOUCHDOWN_SPEED };

export function poweredAt(met: number): { height: number; speed: number; throttle: number } {
  const t = met - MET.backshell;
  if (t < DROP) return { height: start.height - start.speed * t - 0.5 * 3.71 * t * t, speed: start.speed + 3.71 * t, throttle: 0 };
  const u = t - DROP;
  if (u < BRAKE_TIME) return { height: afterDrop.height - afterDrop.speed * u + 0.5 * BRAKING * u * u, speed: afterDrop.speed - BRAKING * u, throttle: 0.92 };
  const w = u - BRAKE_TIME;
  return { height: Math.max(0, FINAL_HEIGHT - TOUCHDOWN_SPEED * w), speed: w * TOUCHDOWN_SPEED < FINAL_HEIGHT ? TOUCHDOWN_SPEED : 0, throttle: 0.66 };
}
