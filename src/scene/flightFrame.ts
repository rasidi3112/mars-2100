import * as THREE from 'three';
import { HEADING, MET, flightAt, poweredAt, type FlightPoint } from '../mission/marsFlight';
import { MARS_RADIUS } from './marsAir';

// Where the craft is and how it hangs in the air, in the frame of the landing point: x east, y up,
// z south, in metres. The path bends with the planet, so far out "down" is not the same as here.

const heading = (HEADING * Math.PI) / 180;
export const ALONG = new THREE.Vector3(Math.sin(heading), 0, -Math.cos(heading)); // direction of flight over the ground
export const ACROSS = new THREE.Vector3(-ALONG.z, 0, ALONG.x); // to its right
const Y = new THREE.Vector3(0, 1, 0);

// The engines fly the last stretch sideways, clear of the falling parachute.
const SIDESTEP: [number, number] = [-290, 135]; // m along and across the path, at backshell separation
const TRIM = (16.5 * Math.PI) / 180; // angle at which the capsule flies through the air, for lift

export interface Craft {
  point: FlightPoint;
  position: THREE.Vector3;
  up: THREE.Vector3; // away from the planet
  ahead: THREE.Vector3; // direction of flight
  right: THREE.Vector3;
  facing: THREE.Quaternion; // of the capsule: its +z leads
}
export const newCraft = (): Craft => ({ point: flightAt(0), position: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), ahead: new THREE.Vector3(), right: new THREE.Vector3(), facing: new THREE.Quaternion() });

const lift = new THREE.Vector3();
const nose = new THREE.Vector3();
const side = new THREE.Vector3();
const level = new THREE.Vector3();
const basis = new THREE.Matrix4();

export function placeCraft(met: number, target: THREE.Vector3, craft: Craft, time: number, still: boolean) {
  const p = flightAt(met);
  craft.point = p;
  const a = p.toGo / MARS_RADIUS;
  const sin = Math.sin(a);
  const cos = Math.cos(a);
  craft.up.copy(Y).multiplyScalar(cos).addScaledVector(ALONG, -sin);
  level.copy(ALONG).multiplyScalar(cos).addScaledVector(Y, sin);
  craft.position.copy(craft.up).multiplyScalar(MARS_RADIUS + p.height);
  craft.position.y -= MARS_RADIUS;
  craft.position.add(target).addScaledVector(ALONG, SIDESTEP[0]).addScaledVector(ACROSS, SIDESTEP[1]);
  const g = (p.angle * Math.PI) / 180;
  craft.ahead.copy(level).multiplyScalar(Math.cos(g)).addScaledVector(craft.up, Math.sin(g)).normalize();
  craft.right.crossVectors(craft.ahead, craft.up).normalize();
  // The air pushes along the capsule's axis, so tilting the axis turns part of the push into lift.
  lift.crossVectors(craft.right, craft.ahead).normalize();
  const bank = (p.bank * Math.PI) / 180;
  side.copy(craft.right).multiplyScalar(Math.sin(bank)).addScaledVector(lift, Math.cos(bank));
  const trim = met < 226 ? TRIM * THREE.MathUtils.smoothstep(met, -60, 10) : TRIM * (1 - THREE.MathUtils.smoothstep(met, 226, 233));
  nose.copy(craft.ahead).multiplyScalar(Math.cos(trim)).addScaledVector(side, -Math.sin(trim));
  if (met > MET.parachute && !still) {
    // Swinging under the parachute: hard at first, then slowly dying down.
    const s = met - MET.parachute;
    const swing = 0.13 * Math.exp(-s / 16) + 0.022;
    nose.addScaledVector(craft.right, swing * Math.sin(s * 1.9 + 0.6)).addScaledVector(lift, swing * 0.7 * Math.sin(s * 1.43));
  } else if (!still && met > 20 && met < 226) {
    // A slight wobble in the stream.
    nose.addScaledVector(craft.right, 0.012 * Math.sin(time * 2.7)).addScaledVector(lift, 0.01 * Math.sin(time * 3.9));
  }
  nose.normalize();
  side.addScaledVector(nose, -side.dot(nose)).normalize();
  level.crossVectors(side, nose);
  craft.facing.setFromRotationMatrix(basis.makeBasis(level, side, nose));
  return craft;
}

// ---------- on the engines ----------

const slide = (t: number) => { const x = Math.min(1, Math.max(0, (t - MET.backshell - 1.4) / 37)); return x * x * x * (x * (6 * x - 15) + 10); };

export interface Lander { position: THREE.Vector3; tilt: THREE.Quaternion; throttle: number; height: number; speed: number }
export const newLander = (): Lander => ({ position: new THREE.Vector3(), tilt: new THREE.Quaternion(), throttle: 0, height: 0, speed: 0 });
const lean = new THREE.Vector3();
const away = new THREE.Vector3();

// `target` is the spot on the ground. Returns where the lander's feet are.
export function placeLander(met: number, target: THREE.Vector3, lander: Lander) {
  const p = poweredAt(met);
  const left = 1 - slide(met);
  away.copy(ALONG).multiplyScalar(SIDESTEP[0]).addScaledVector(ACROSS, SIDESTEP[1]);
  lander.position.copy(target).addScaledVector(away, left);
  lander.position.y += p.height;
  // To move sideways it must lean: the angle follows from the sideways push over the upward one.
  const e = 0.35;
  const push = -(slide(met + e) - 2 * slide(met) + slide(met - e)) / (e * e);
  lean.copy(away).multiplyScalar(-push / (3.71 + 1.8));
  lean.y = 0;
  lean.multiplyScalar(-1).clampLength(0, 0.36);
  lean.y = 1;
  lander.tilt.setFromUnitVectors(Y, lean.normalize());
  lander.throttle = p.throttle;
  lander.height = p.height;
  lander.speed = p.speed;
  return lander;
}
