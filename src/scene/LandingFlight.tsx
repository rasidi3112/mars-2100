import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CHUTE_SECONDS, CHUTE_SHOTS, CONTACT_SECONDS, ENTRY_SHOTS, POWERED_SHOTS, edlLive, edlSample, shotAt, type DescentView, type EntryView } from '../mission/edl';
import { MET, POWERED } from '../mission/marsFlight';
import { STAGE_SECONDS, type LandingStage, type LandingState } from '../mission/landingMachine';
import { siteById } from '../mission/sites';
import { LANDING_SPOTS } from '../mission/settlement';
import { Backshell, CruiseModule, HeatShield, type Signal } from './entryVehicle';
import { MarsLander, STOWED_Y } from './MarsLander';
import { Parachute } from './parachute';
import { ALONG, newCraft, newLander, placeCraft, placeLander } from './flightFrame';
import { EntryGlow } from './EntryGlow';
import { LandingDust } from './LandingDust';
import type { MarsLight } from './MarsSky';
import type { GroundUniforms } from './marsGround';
import { MARS_SITES } from './marsSites';

// Flies the craft from the edge of space to the ground and moves the camera with it.
//
// Every shot is a function of the flight time alone, so the same moment always looks the same, and
// the picture can be stopped, stepped or replayed. Where a camera could really have been, it is
// there: the view down as the heat shield falls away, and the view up at the opening parachute, are
// the ones Perseverance filmed.

export interface FlightSignals {
  thrust: Signal; press: Signal; legs: Signal; unpacked: Signal; heat: Signal; char: Signal; apart: Signal; fill: Signal; out: Signal; dust: Signal;
  // How far from the ground's light we are: 0 on the ground, 1 above the dust.
  space: Signal;
  // Half-width of the area with sharp shadows, and its centre.
  reach: Signal;
  glow: Signal;
}
export const flightSignals = (): FlightSignals => ({
  thrust: { current: 0 }, press: { current: 0 }, legs: { current: 0 }, unpacked: { current: 0 }, heat: { current: -60 }, char: { current: 0 }, apart: { current: 0 }, fill: { current: 0 }, out: { current: 0 }, dust: { current: 0 },
  space: { current: 1 }, reach: { current: 12 }, glow: { current: 0 },
});

const ease = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
const smooth = (x: number, a: number, b: number) => ease((x - a) / (b - a));
const mix = THREE.MathUtils.lerp;
const Y = new THREE.Vector3(0, 1, 0);

// The camera waits where the Sun comes from the side and a little from behind it.
export const cameraBearing = (sun: number) => ((sun - 80) * Math.PI) / 180;
// The hatch faces the camera, turned a little so that the name shows too.
const landerYaw = (sun: number) => Math.PI - cameraBearing(sun) - 0.62;

interface Props {
  landing: LandingState;
  height: (x: number, z: number) => number;
  light: MarsLight;
  ground: GroundUniforms | null;
  signals: FlightSignals;
  focus: THREE.Vector3; // centre of the sharp shadows
  ready: boolean;
  small: boolean;
  reducedMotion: boolean;
  steer: number;
  onStageComplete: (stage: LandingStage, run: number) => void;
}

export function LandingFlight({ landing, height, light, ground, signals, focus, ready, small, reducedMotion, steer, onStageComplete }: Props) {
  const clockS = useRef(0);
  const drawn = useRef(0);
  const key = useRef('');
  const done = useRef('');
  const pace = useRef(1);
  const jumped = useRef('');
  const shell = useRef<THREE.Group>(null);
  const shield = useRef<THREE.Group>(null);
  const cruise = useRef<THREE.Group>(null);
  const lander = useRef<THREE.Group>(null);
  const stream = useRef<THREE.Group>(null);
  const craft = useMemo(newCraft, []);
  const legs = useMemo(newLander, []);
  const t = useMemo(() => ({
    target: new THREE.Vector3(), aim: new THREE.Vector3(), cam: new THREE.Vector3(), look: new THREE.Vector3(), up: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(),
    shake: new THREE.Vector3(), steer: 0, origin: new THREE.Vector3(),
  }), []);
  const flip = useMemo(() => new THREE.Quaternion().setFromUnitVectors(Y, new THREE.Vector3(0, 0, -1)), []);
  const site = siteById(landing.siteId);
  const sunBearing = MARS_SITES[site.id].sun.bearing;
  const yaw = useMemo(() => new THREE.Quaternion().setFromAxisAngle(Y, landerYaw(sunBearing)), [sunBearing]);
  const slope = landing.trajectory === 'direct' && site.hazard === 3 ? 0.055 : 0;

  useFrame(({ camera, clock, size }, rawDelta) => {
    const lens = camera as THREE.PerspectiveCamera;
    const stage = landing.stage;
    if (stage !== 'ENTRY' && stage !== 'DESCENT' && stage !== 'TOUCHDOWN') return;
    const id = `${stage}:${landing.run}`;
    if (key.current !== id) { key.current = id; clockS.current = 0; pace.current = 1; jumped.current = ''; }
    // The film waits for the maps of the site and for a few first frames, in which the graphics card
    // gets everything ready. So it never opens on blank ground or stumbles at the start.
    drawn.current = ready ? drawn.current + 1 : 0;
    edlLive.rolling = drawn.current > 5;
    const delta = edlLive.rolling ? Math.min(rawDelta, 0.08) : 0;
    const time = clock.getElapsedTime();
    const portrait = size.width / size.height < 0.9;
    const wide = portrait ? 1.5 : 1;
    const lead = portrait ? 0.3 : 1; // on a tall screen the camera looks less far ahead of the craft
    const spot = LANDING_SPOTS[landing.trajectory ?? 'direct'];
    t.target.set(spot[0], height(spot[0], spot[1]), spot[1]);
    let met: number;
    let view: EntryView | DescentView | 'touchdown';
    let k: number;

    if (stage === 'ENTRY') {
      clockS.current += delta;
      const s = shotAt(ENTRY_SHOTS, clockS.current);
      ({ met, k } = s); view = s.shot.view; edlLive.rate = s.rate;
    } else if (stage === 'DESCENT') {
      // Skipping ahead stops just before the decision; the decision itself is never skipped.
      if (landing.fastForwardRun === landing.run && jumped.current !== id && !landing.trajectory) { jumped.current = id; clockS.current = Math.max(clockS.current, CHUTE_SECONDS - 3.2); }
      const holding = !landing.trajectory && clockS.current >= CHUTE_SECONDS - 1.5;
      pace.current = THREE.MathUtils.damp(pace.current, holding ? 0 : 1, holding ? 2.4 : 3, delta);
      clockS.current += delta * pace.current;
      if (!landing.trajectory) clockS.current = Math.min(clockS.current, CHUTE_SECONDS - 0.05);
      edlLive.awaitingDecision = holding;
      const s = clockS.current < CHUTE_SECONDS ? shotAt(CHUTE_SHOTS, clockS.current) : shotAt(POWERED_SHOTS, clockS.current - CHUTE_SECONDS);
      ({ met, k } = s); view = s.shot.view; edlLive.rate = s.rate * pace.current;
    } else {
      clockS.current += delta;
      met = POWERED.final + clockS.current;
      view = 'touchdown';
      k = clockS.current / STAGE_SECONDS.TOUCHDOWN;
      edlLive.rate = 1;
    }

    // ---------- where everything is ----------
    const flying = met < MET.backshell;
    placeCraft(Math.min(met, MET.backshell), t.target, craft, time, reducedMotion);
    const { position, up, ahead, right, facing } = craft;
    if (shell.current) {
      shell.current.visible = true;
      shell.current.position.copy(position);
      shell.current.quaternion.copy(facing);
      if (!flying) {
        // Freed of the lander's weight, the parachute carries the shell away on the wind.
        const s = met - MET.backshell;
        const fall = 34 * s + (craft.point.speed - 34) * 2.2 * (1 - Math.exp(-s / 2.2));
        shell.current.position.addScaledVector(up, -fall).addScaledVector(ALONG, 11 * s);
        shell.current.position.y = Math.max(shell.current.position.y, -400);
        shell.current.visible = s < 60;
      }
    }
    if (stream.current) {
      // The wake follows the stream of air, not the tilted capsule; near the shell it is in between.
      stream.current.position.copy(position);
      t.q.setFromUnitVectors(t.a.set(0, 0, 1), ahead);
      stream.current.quaternion.copy(facing).slerp(t.q, 0.5);
    }
    signals.apart.current = met < MET.cruiseSeparation ? 0 : met < -300 ? 0.55 * (met - MET.cruiseSeparation) + 0.012 * (met - MET.cruiseSeparation) ** 2 : 1000;
    if (cruise.current) {
      const s = signals.apart.current;
      cruise.current.visible = s < 900;
      t.a.set(s * 0.10, -s * 0.13, s).applyQuaternion(facing);
      cruise.current.position.copy(position).add(t.a);
      cruise.current.quaternion.copy(facing).multiply(t.q.setFromEuler(new THREE.Euler(s * 0.009, s * 0.013, s * 0.012)));
    }
    if (shield.current) {
      const s = met - MET.heatShield;
      shield.current.visible = s < 24;
      shield.current.position.copy(position);
      shield.current.quaternion.copy(facing);
      if (s > 0) {
        // Springs push it off; then, heavy for its size, it falls ahead of the slowed capsule and rocks.
        shield.current.position.addScaledVector(ahead, 1.7 * s + 1.75 * s * s).addScaledVector(up, -0.22 * s * s).addScaledVector(right, 0.12 * s * s);
        const n = Math.min(1, s * 0.8);
        shield.current.quaternion.multiply(t.q.setFromEuler(new THREE.Euler(0.2 * Math.sin(s * 1.25) * n, 0.24 * Math.sin(s * 0.94 + 0.4) * n, s * 0.1)));
      }
    }
    signals.heat.current = flying ? craft.point.heat : -60;
    signals.char.current = met < 0 ? 0 : smooth(met, 40, 100);
    signals.glow.current = flying ? Math.sqrt(craft.point.shine) : 0; // the eye and the film see the root of it
    signals.out.current = smooth(met, MET.parachute + 0.05, MET.parachute + 0.85);
    const open = met - MET.parachute - 0.75;
    signals.fill.current = open <= 0 ? 0 : open < 0.62 ? 1.1 * Math.pow(open / 0.62, 1.7) : 1 + 0.1 * Math.exp(-(open - 0.62) * 3) * Math.cos((open - 0.62) * 9);
    signals.legs.current = met < MET.legs ? 0 : Math.min(1, (met - MET.legs) / 2.2);
    signals.unpacked.current = (met - POWERED.touchdown - 2.6) / 2.4;

    const group = lander.current;
    signals.press.current = 0;
    signals.thrust.current = 0;
    signals.dust.current = 0;
    if (group) {
      group.visible = met > MET.heatShield - 0.05;
      if (flying) {
        t.a.set(0, 0, STOWED_Y).applyQuaternion(facing);
        group.position.copy(position).add(t.a);
        group.quaternion.copy(facing).multiply(flip);
      } else {
        placeLander(Math.min(met, POWERED.touchdown), t.target, legs);
        t.steer = THREE.MathUtils.damp(t.steer, stage === 'TOUCHDOWN' ? Math.max(-1, Math.min(1, steer)) : 0, 6, delta || 0.016);
        const free = stage === 'TOUCHDOWN' ? 1 - smooth(clockS.current, CONTACT_SECONDS - 2.4, CONTACT_SECONDS - 0.4) : 0;
        t.b.set(Math.cos(cameraBearing(sunBearing)), 0, Math.sin(cameraBearing(sunBearing)));
        group.position.copy(legs.position).addScaledVector(t.b, t.steer * 1.8 * free);
        // Out of the shell it hangs as the capsule did, then rights itself.
        const right01 = smooth(met, MET.backshell + 0.5, MET.backshell + 3.2);
        t.q.copy(facing).multiply(flip);
        t.q2.copy(legs.tilt).multiply(yaw);
        if (slope) t.q2.premultiply(t.q.setFromAxisAngle(t.b, slope * smooth(met, POWERED.touchdown, POWERED.touchdown + 0.6)));
        t.q.copy(facing).multiply(flip);
        group.quaternion.copy(t.q).slerp(t.q2, right01);
        if (right01 < 1) {
          // Start exactly where it hung in the shell.
          t.a.set(0, 0, STOWED_Y).applyQuaternion(facing).add(position);
          t.a.y -= legs.position.y === 0 ? 0 : (craft.point.height - legs.height);
          group.position.lerp(t.a, 1 - right01);
        }
        const burning = met >= POWERED.ignition && met < POWERED.touchdown + 0.12;
        signals.thrust.current = burning ? legs.throttle * smooth(met, POWERED.ignition, POWERED.ignition + 0.35) : 0;
        const after = met - POWERED.touchdown;
        signals.press.current = after < 0 ? 0 : 0.55 + 0.45 * Math.exp(-after * 3.2) * Math.cos(after * 8.5);
        signals.dust.current = signals.thrust.current * (1 - smooth(legs.height, 14, 62));
      }
    }

    // ---------- the camera ----------
    const cam = t.cam;
    const look = t.look;
    let fov = 42;
    let near = 1;
    t.up.copy(up);
    const c = group ? group.position : position;
    const put = (v: number, r: number, u: number) => cam.copy(position).addScaledVector(ahead, v * wide).addScaledVector(right, r * wide).addScaledVector(up, u * wide);
    const at = (v: number, r: number, u: number) => look.copy(position).addScaledVector(ahead, v).addScaledVector(right, r).addScaledVector(up, u);
    switch (view) {
      case 'separation': {
        const e = ease(k);
        put(mix(-13, -19, e), mix(12.5, 11, e), mix(3.8, 6.2, e));
        at(mix(3.5, 9, e), 0, mix(-0.6, -2.2, e));
        fov = 40;
        break;
      }
      case 'limb': {
        put(mix(-22, -17, k), mix(-9, -6.5, k), mix(6.2, 4.6, k));
        at(20 * lead, 1.5 * lead, 1.6);
        fov = 46;
        break;
      }
      case 'heat': {
        // Seen from ahead and to the side: the only way to look at a glowing heat shield.
        const e = ease(k);
        put(mix(12.5, 9.2, e), mix(11, 6.4, e), mix(-3.0, 1.6, e));
        at(mix(-3.2, -1.4, e), 0, 0);
        fov = 40;
        break;
      }
      case 'glide': {
        put(mix(-19, -21, k), mix(10, 7, k), mix(6.5, 7.6, k));
        at(26 * lead, -1, mix(-1.5, -3, k) * lead);
        fov = 46;
        break;
      }
      case 'mortar': {
        put(mix(-14, -12, k), mix(-9.5, -8, k), mix(3.6, 3.0, k));
        at(4, 0, -0.6);
        fov = 44;
        break;
      }
      case 'bloom': {
        // From the rim of the shell, looking back up the lines: as filmed on 18 February 2021.
        t.a.set(1.0, 2.0, -2.0).applyQuaternion(facing);
        cam.copy(position).add(t.a);
        t.a.set(-0.02, -0.035, -1).applyQuaternion(facing);
        look.copy(cam).addScaledVector(t.a, 60);
        t.up.set(0, 1, 0).applyQuaternion(facing);
        fov = 62;
        near = 0.15;
        break;
      }
      case 'chute': {
        // The parachute hangs 45 m behind: a tall screen needs to stand much further back.
        const back = portrait ? 1.45 : 1;
        put(mix(-16, -24, k), mix(70, 82, k) * back, mix(-14, -6, k));
        at(mix(-30, -31, k), 0, 1);
        fov = 44;
        break;
      }
      case 'shield': {
        // From under the lander, looking down: the shield drops away and Mars appears behind it.
        t.a.set(0.55, -0.95, 0.42).applyQuaternion(facing);
        cam.copy(position).add(t.a);
        t.a.set(0.02, 0.05, 1).applyQuaternion(facing);
        look.copy(cam).addScaledVector(t.a, 100);
        t.up.set(0, 1, 0).applyQuaternion(facing);
        fov = 64;
        near = 0.12;
        break;
      }
      case 'legs': {
        // Square to the flight, so that the Sun behind the craft lights the side we see.
        put(mix(2.2, 0.2, k), mix(-11.5, -9.6, k), mix(-3.4, -2.2, k));
        at(mix(0.4, 1.0, k), 0, 0);
        fov = 46;
        break;
      }
      case 'vision': {
        // High beside the shell, the landing place below.
        const turn = time * 0.02 * (reducedMotion ? 0 : 1);
        put(mix(-25, -21, ease(k)), Math.cos(turn) * mix(15, 12, k), Math.sin(turn) * 6 + mix(-9, -13, k));
        at(mix(15, 19, k) * lead, 0.5, -1);
        fov = 50;
        break;
      }
      case 'drop': {
        cam.copy(c).addScaledVector(right, mix(12, 15, k) * wide).addScaledVector(up, mix(2, 7.5, ease(k)) * wide).addScaledVector(ALONG, mix(-9, -12, k) * wide);
        look.copy(c).addScaledVector(up, mix(2.6, 1.6, k));
        fov = 48;
        break;
      }
      case 'brake': {
        cam.copy(c).addScaledVector(ALONG, mix(-17, -13, k) * wide).addScaledVector(right, mix(-9, -11, k) * wide).addScaledVector(Y, mix(13, 10.5, k) * wide);
        look.copy(c).addScaledVector(ALONG, 9).addScaledVector(Y, mix(-9, -6, k));
        fov = 48;
        break;
      }
      case 'approach':
      case 'touchdown': {
        // Settles beside the landing spot, with the Sun from the side and the horizon behind.
        const bearing = cameraBearing(sunBearing);
        const m = view === 'approach' ? 0 : ease(Math.min(1, clockS.current / (CONTACT_SECONDS + 4)));
        const off = view === 'approach' ? mix(31, 27, ease(k)) : mix(27, 17, m);
        const swing = bearing + (view === 'approach' ? mix(-0.55, 0, ease(k)) : m * 0.34);
        // On the way down the camera sinks with the lander; near the ground it lets go and waits.
        const free = view === 'approach' ? 1 - smooth(c.y - t.target.y, 20, 74) : 1;
        const x = mix(c.x, t.target.x, free) + Math.sin(swing) * off * wide;
        const z = mix(c.z, t.target.z, free) - Math.cos(swing) * off * wide;
        // Looking down on it at first; then level, so that the horizon stays in the picture.
        const high = Math.max(0, c.y - t.target.y);
        const rest = height(x, z) + 2.2 + 0.74 * high;
        cam.set(x, Math.max(mix(c.y + mix(13, 7, k), rest, view === 'approach' ? 1 - smooth(high, 26, 120) : 1), rest), z);
        look.copy(c).addScaledVector(Y, mix(2.3, -0.5, Math.min(1, high / 22)));
        fov = view === 'approach' ? mix(50, 46, k) : mix(46, 42, m);
        near = 0.4;
        break;
      }
    }
    if (!reducedMotion) {
      // Rough air and engines shake whatever carries the camera.
      const rough = view === 'heat' ? 0.030 * signals.glow.current : view === 'bloom' ? 0.10 * Math.exp(-Math.max(0, open) * 1.4) * (open > -0.2 ? 1 : 0.25) : view === 'chute' ? 0.05 * Math.exp(-k * 3) : view === 'drop' || view === 'brake' ? 0.02 * signals.thrust.current : 0.012 * signals.dust.current;
      t.shake.set(Math.sin(time * 71) + Math.sin(time * 113 + 1), Math.sin(time * 83 + 2) + Math.sin(time * 131), Math.sin(time * 97 + 4)).multiplyScalar(rough * 0.5);
      cam.add(t.shake);
      look.addScaledVector(t.shake, 0.6);
    }
    camera.position.copy(cam);
    camera.up.copy(t.up);
    camera.lookAt(look);
    const far = 6.5e6;
    if (portrait) fov = Math.min(74, fov * 1.22);
    if (lens.fov !== fov || lens.near !== near || lens.far !== far) { lens.fov = fov; lens.near = near; lens.far = far; lens.updateProjectionMatrix(); }

    // ---------- light, shadows, readouts ----------
    const h = craft.point.height;
    signals.space.current = flying ? smooth(h, 9000, 52000) : 0;
    if (flying) { focus.copy(position); signals.reach.current = view === 'chute' || view === 'bloom' || view === 'vision' ? 74 : 13; } else {
      const low = legs.height < 34;
      focus.copy(low ? t.target : c);
      signals.reach.current = low ? 46 : 14;
    }
    if (ground) {
      ground.uUnder.value.set(t.target.x, t.target.z, 3.6, flying ? 0 : 0.62 * (1 - smooth(legs.height, 0.5, 9)));
      const swept = met >= POWERED.touchdown ? 1 : flying ? 0 : 1 - smooth(legs.height, 1.5, 24);
      ground.uSwept.value.set(t.target.x, t.target.z, 15, Math.max(ground.uSwept.value.w * (stage === 'TOUCHDOWN' ? 1 : 0), swept));
    }
    t.origin.copy(t.target);
    Object.assign(edlLive, edlSample(met), { progress: k });
    if (stage !== 'DESCENT') edlLive.awaitingDecision = false;
    const finished = stage === 'ENTRY' ? clockS.current >= STAGE_SECONDS.ENTRY : stage === 'DESCENT' ? Boolean(landing.trajectory) && clockS.current >= STAGE_SECONDS.DESCENT : clockS.current >= STAGE_SECONDS.TOUCHDOWN;
    if (finished && done.current !== id) { done.current = id; onStageComplete(stage, landing.run); }
    // Before the light, the sky and everything else that hangs on where the craft is.
  }, -2);

  const flyingStage = landing.stage === 'ENTRY' || landing.stage === 'DESCENT';
  const resting = landing.stage === 'POST_LANDING' || landing.stage === 'SETTLEMENT';
  // Once down, the lander never moves again.
  useFrame(() => {
    if (!resting || !lander.current) return;
    const spot = LANDING_SPOTS[landing.trajectory ?? 'divert'];
    lander.current.visible = true;
    lander.current.position.set(spot[0], height(spot[0], spot[1]), spot[1]);
    lander.current.quaternion.copy(yaw);
    if (slope) lander.current.quaternion.premultiply(t.q.setFromAxisAngle(t.b.set(Math.cos(cameraBearing(sunBearing)), 0, Math.sin(cameraBearing(sunBearing))), slope));
    signals.press.current = 0.55; signals.thrust.current = 0; signals.legs.current = 1; signals.unpacked.current = 1; signals.dust.current = 0; signals.space.current = 0; signals.glow.current = 0;
    if (ground) { ground.uSwept.value.set(spot[0], spot[1], 15, 1); ground.uUnder.value.set(spot[0], spot[1], 3.6, 0.62); }
  });

  return (
    <group>
      {flyingStage && (
        <>
          <group ref={shell}>
            <Backshell char={signals.char} />
            <group position={[0, 0, -3.18]}><Parachute fill={signals.fill} out={signals.out} sun={light.sunDirection} sunlight={light.sun} small={small} /></group>
          </group>
          <group ref={shield}><HeatShield heat={signals.heat} char={signals.char} /></group>
          {landing.stage === 'ENTRY' && <group ref={cruise}><CruiseModule arrays sun={light.sunDirection} /></group>}
          {landing.stage === 'ENTRY' && <group ref={stream}><EntryGlow glow={signals.glow} small={small} /></group>}
        </>
      )}
      <group ref={lander} visible={false}><MarsLander thrust={signals.thrust} press={signals.press} legs={signals.legs} unpacked={signals.unpacked} lightsOn={resting} /></group>
      {(landing.stage === 'DESCENT' || landing.stage === 'TOUCHDOWN' || landing.stage === 'POST_LANDING') && (
        <LandingDust origin={t.origin} height={height} strength={signals.dust} light={light} small={small} />
      )}
    </group>
  );
}
