// The landing as it is shown: which moments of the flight are seen, for how long, and what the
// readouts say. The flight itself is in marsFlight.ts. Between the shots time jumps ahead, as in any
// film; inside a shot it runs at real speed or up to five times faster, and the clock tells which.

import { FINAL_HEIGHT, MET, POWERED, TOUCHDOWN_SPEED, flightAt, poweredAt } from './marsFlight';

// Event ids are translated by the interface (edl.ev.<id> and edl.note.<id>).
export type EdlEvent = 'cruiseSeparation' | 'entryInterface' | 'peakHeating' | 'peakDeceleration' | 'guidedEntry' | 'parachuteDeploy'
  | 'parachuteInflation' | 'heatShieldReleased' | 'legsDeployed' | 'radarNavigation' | 'backshellSeparation' | 'poweredDescent'
  | 'finalApproach' | 'touchdown' | 'engineCutoff';

export interface EdlSample {
  met: number; // seconds from entry interface
  altitudeKm: number;
  speedKmh: number;
  load: number; // deceleration, Earth g
  heat: number | null; // heat shield, °C, while it is attached
  event: EdlEvent;
}

export type EntryView = 'separation' | 'limb' | 'heat' | 'glide' | 'mortar';
export type DescentView = 'bloom' | 'chute' | 'shield' | 'legs' | 'vision' | 'drop' | 'brake' | 'approach';
export interface Shot<V> { view: V; at: number; for: number; from: number; to: number }

function reel<V>(list: readonly (readonly [V, number, number, number])[]): Shot<V>[] {
  let at = 0;
  return list.map(([view, seconds, from, to]) => { const shot = { view, at, for: seconds, from, to }; at += seconds; return shot; });
}

// [view, seconds on screen, flight time from, to]
export const ENTRY_SHOTS = reel<EntryView>([
  ['separation', 6, MET.cruiseSeparation - 5, MET.cruiseSeparation + 17],
  ['limb', 5.5, 22, 44],
  ['heat', 7, 60, 86],
  ['glide', 5, 96, 113],
  ['mortar', 3.5, 230.5, MET.parachute],
]);
export const CHUTE_SHOTS = reel<DescentView>([
  ['bloom', 2.8, MET.parachute, MET.parachute + 2.8],
  ['chute', 3.4, MET.parachute + 2.8, MET.parachute + 7.6],
  ['shield', 5.5, MET.heatShield - 1.2, MET.heatShield + 7],
  ['legs', 4.5, MET.legs - 1, MET.legs + 5.5],
  ['vision', 6, MET.vision + 5, MET.backshell],
]);
export const POWERED_SHOTS = reel<DescentView>([
  ['drop', 5.5, MET.backshell, MET.backshell + 5.5],
  ['brake', 6, 368, 383],
  ['approach', 7.5, 391.5, POWERED.final],
]);

const length = (shots: Shot<unknown>[]) => shots.reduce((sum, shot) => sum + shot.for, 0);
export const ENTRY_SECONDS = length(ENTRY_SHOTS);
export const CHUTE_SECONDS = length(CHUTE_SHOTS);
export const DESCENT_SECONDS = CHUTE_SECONDS + length(POWERED_SHOTS);
export const CONTACT_SECONDS = FINAL_HEIGHT / TOUCHDOWN_SPEED; // real time from 20 m to the ground
export const TOUCHDOWN_SECONDS = CONTACT_SECONDS + 6.5;

export function shotAt<V>(shots: readonly Shot<V>[], seconds: number) {
  let i = shots.length - 1;
  while (i > 0 && seconds < shots[i].at) i -= 1;
  const shot = shots[i];
  const k = Math.min(1, Math.max(0, (seconds - shot.at) / shot.for));
  return { shot, k, met: shot.from + (shot.to - shot.from) * k, rate: (shot.to - shot.from) / shot.for };
}

const EVENTS: readonly (readonly [number, EdlEvent])[] = [
  [-1e9, 'cruiseSeparation'], [-120, 'entryInterface'], [50, 'peakHeating'], [79, 'peakDeceleration'], [95, 'guidedEntry'], [MET.parachute - 2.4, 'parachuteDeploy'],
  [MET.inflated, 'parachuteInflation'], [MET.heatShield - 0.4, 'heatShieldReleased'], [MET.legs - 1.5, 'legsDeployed'], [MET.radar, 'radarNavigation'],
  [MET.backshell - 0.6, 'backshellSeparation'], [POWERED.ignition, 'poweredDescent'], [POWERED.final - 0.4, 'finalApproach'], [POWERED.touchdown, 'touchdown'], [POWERED.touchdown + 1.4, 'engineCutoff'],
];

export function edlSample(met: number): EdlSample {
  let event: EdlEvent = 'cruiseSeparation';
  for (const [from, id] of EVENTS) if (met >= from) event = id;
  if (met < MET.backshell) {
    const p = flightAt(met);
    return { met, altitudeKm: p.height / 1000, speedKmh: p.speed * 3.6, load: p.load, heat: met < MET.heatShield ? p.heat : null, event };
  }
  const p = poweredAt(Math.min(met, POWERED.touchdown + 0.01));
  // Braking at 1.8 m/s² on top of holding against Mars' gravity; at a steady speed only the latter.
  const load = met < POWERED.ignition || met >= POWERED.touchdown ? (met >= POWERED.touchdown ? 0.38 : 0.02) : met < POWERED.final ? 0.56 : 0.38;
  return { met: Math.min(met, POWERED.touchdown), altitudeKm: p.height / 1000, speedKmh: p.speed * 3.6, load, heat: null, event };
}

// Mutable store written by the 3D scene every frame and read by the HUD with
// requestAnimationFrame, so readouts update smoothly without React re-renders.
// `rolling` turns true once the site's maps are in place and the film moves.
export const edlLive: EdlSample & { progress: number; rate: number; awaitingDecision: boolean; rolling: boolean } = {
  ...edlSample(ENTRY_SHOTS[0].from), progress: 0, rate: 1, awaitingDecision: false, rolling: false,
};
