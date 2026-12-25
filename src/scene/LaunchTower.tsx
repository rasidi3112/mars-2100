import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { LAUNCH_STORY } from '../mission/launch';
import { Crew } from './LaunchCrew';
import { STACK, fairingRadius } from './LaunchVehicle';
import { ARM_HINGE, ARM_LENGTH, DECK_Y, EXHAUST, MOUND_Y, PLATFORM, TOWER_FACE, TOWER_HALF, TOWER_HEIGHT, TOWER_Z } from './launchLayout';
import { Steelwork, clearGlass, galvanised, glazing, lamp, paint, paintRed, paintWhite, paintYellow, plated, rubber, scorched, steelDark, steelGrey, steelLight, whitePanel } from './padKit';
import type { Signal } from './entryVehicle';

// The mobile launcher: the platform the rocket stands on, its tower, the umbilical arms and the
// crew access arm. MODELLED: a stand-in with the parts of a real one.

const deckPaint = paint({
  color: [0.21, 0.225, 0.235], roughness: 0.78, metalness: 0.15, grime: 0.6, rust: 0.45, panels: [3.1, 3.1],
  // Blackened by earlier launches, most of all beside the opening.
  extra: 'float burn = exp(-max(length(max(abs(vPad.xz) - vec2(9.0, 6.0), 0.0)) - 1.0, 0.0) * 0.17); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.028, 0.026), burn * (0.72 + 0.4 * broad.r)); wear += burn * 0.3;',
});
const grating = paint({ color: [0.13, 0.14, 0.15], roughness: 0.7, metalness: 0.4, grime: 0.4, rust: 0.2, panels: [0.75, 0.75] });

function useBuilt<T extends Record<string, THREE.BufferGeometry>>(make: () => T): T {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const parts = useMemo(make, []);
  useEffect(() => () => { for (const geometry of Object.values(parts)) geometry.dispose(); }, [parts]);
  return parts;
}

// ---------- platform ----------

function buildPlatform() {
  const { x: hx, back, front, height } = PLATFORM;
  const top = DECK_Y;
  const low = top - height;
  const plates = new Steelwork();
  const deck = new Steelwork();
  const burnt = new Steelwork();
  const ribs = new Steelwork();
  const rails = new Steelwork();
  const dark = new Steelwork();
  const pale = new Steelwork();
  const lights = new Steelwork();
  // Four boxes around the opening for the exhaust.
  for (const [x0, x1, z0, z1] of [[-hx, -EXHAUST.x, back, front], [EXHAUST.x, hx, back, front], [-EXHAUST.x, EXHAUST.x, EXHAUST.z, front], [-EXHAUST.x, EXHAUST.x, back, -EXHAUST.z]]) {
    plates.block(x0, x1, low, top - 0.12, z0, z1);
    deck.block(x0, x1, top - 0.12, top, z0, z1);
  }
  const t = 0.12;
  burnt.block(-EXHAUST.x, -EXHAUST.x + t, low, top - 0.02, -EXHAUST.z, EXHAUST.z).block(EXHAUST.x - t, EXHAUST.x, low, top - 0.02, -EXHAUST.z, EXHAUST.z);
  burnt.block(-EXHAUST.x, EXHAUST.x, low, top - 0.02, -EXHAUST.z, -EXHAUST.z + t).block(-EXHAUST.x, EXHAUST.x, low, top - 0.02, EXHAUST.z - t, EXHAUST.z);
  // Girders across the opening carry the boosters; the core hangs between them.
  for (const side of [-1, 1]) {
    for (const off of [-1.5, 1.5]) burnt.block(side * STACK.boosterOffset + off - 0.45, side * STACK.boosterOffset + off + 0.45, top - 2.6, top - 0.35, -EXHAUST.z, EXHAUST.z);
    for (const off of [-1.5, 1.5]) for (const z of [-1.7, 1.7]) burnt.box(1.1, 0.5, 1.1, side * STACK.boosterOffset + off, top - 0.18, z).box(0.6, 0.7, 0.6, side * STACK.boosterOffset + off, top + 0.1, z);
  }
  // Flanges and stiffeners on the four sides.
  const around = (y0: number, y1: number, out: number) => {
    ribs.block(-hx - out, hx + out, y0, y1, front, front + out).block(-hx - out, hx + out, y0, y1, back - out, back);
    ribs.block(-hx - out, -hx, y0, y1, back, front).block(hx, hx + out, y0, y1, back, front);
  };
  around(low, low + 0.35, 0.55);
  around(top - 0.45, top - 0.1, 0.55);
  around(low + 3.55, low + 3.75, 0.4);
  for (let x = -hx; x <= hx + 0.01; x += 3.57) for (const [z0, z1] of [[front, front + 0.42], [back - 0.42, back]]) ribs.block(x - 0.09, x + 0.09, low, top - 0.1, z0, z1);
  for (let z = back; z <= front + 0.01; z += 3.6) for (const [x0, x1] of [[hx, hx + 0.42], [-hx - 0.42, -hx]]) ribs.block(x0, x1, low, top - 0.1, z - 0.09, z + 0.09);
  // Doors, vents and cable boxes between the stiffeners.
  for (const [z, w, y0, y1] of [[-37.4, 1.6, 0.4, 2.8], [-26.6, 2.4, 4.2, 6.2], [-15.8, 1.6, 0.4, 2.8], [-5, 2.4, 4.2, 6.2], [9.4, 1.6, 0.4, 2.8]]) for (const s of [-1, 1]) dark.block(s > 0 ? hx : -hx - 0.14, s > 0 ? hx + 0.14 : -hx, low + y0, low + y1, z - w / 2, z + w / 2);
  for (const [x, w, y0, y1] of [[-19.6, 2.2, 4.2, 6.2], [-9, 1.6, 0.4, 2.8], [1.8, 2.4, 4.2, 6.4], [12.5, 1.6, 0.4, 2.8], [19.6, 2.2, 4.2, 6.2]]) dark.block(x - w / 2, x + w / 2, low + y0, low + y1, front, front + 0.14);
  // Rails around the deck and a walkway half-way down the long sides.
  rails.rail([[-hx + 0.3, top, back + 0.3], [-hx + 0.3, top, front - 0.3], [hx - 0.3, top, front - 0.3], [hx - 0.3, top, back + 0.3], [-hx + 0.3, top, back + 0.3]], 1.15, 2.3, 0.07);
  for (const s of [-1, 1]) {
    ribs.block(s > 0 ? hx + 0.4 : -hx - 1.7, s > 0 ? hx + 1.7 : -hx - 0.4, low + 3.7, low + 3.8, back + 2, front - 2);
    rails.rail([[s * (hx + 1.62), low + 3.8, back + 2], [s * (hx + 1.62), low + 3.8, front - 2]], 1.1, 2.2, 0.06);
  }
  // Sound-suppression water: a main around the opening, and the tall nozzles that flood the deck.
  const wx = EXHAUST.x + 4.6;
  const wz = EXHAUST.z + 4.4;
  pale.pipe([[-wx, top + 0.75, -wz], [-wx, top + 0.75, wz], [wx, top + 0.75, wz], [wx, top + 0.75, -wz]], 0.52, 12, true);
  for (const [x, z, lean] of [[-wx, -5.2, 1], [-wx, 5.2, 1], [wx, -5.2, -1], [wx, 5.2, -1], [-5.2, wz, 0], [5.2, wz, 0]] as const) {
    pale.pipe([[x, top + 0.7, z], [x, top + 3.1, z], [x + lean * 0.5, top + 3.75, z - (lean ? 0 : 0.5)], [x + lean * 1.3, top + 4.05, z - (lean ? 0 : 1.3)]], 0.42, 12);
    pale.add(new THREE.CylinderGeometry(0.85, 0.5, 0.6, 14), x + lean * 1.55, top + 4.15, z - (lean ? 0 : 1.55), new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(lean ? 0 : -1.2, 0, lean ? -lean * 1.2 : 0)));
    dark.box(1.5, 0.35, 1.5, x, top + 0.17, z);
  }
  // Tail service masts: they hold the lines to the engine section until the last moment.
  for (const s of [-1, 1]) {
    const x = s * 8.6;
    pale.face([x - 1.4, top, -7.0], [x + 1.4, top, -7.0], [x + 1.1, top + 9.4, -7.5], [x - 1.1, top + 9.4, -7.5]);
    pale.face([x + 1.4, top, -10.8], [x - 1.4, top, -10.8], [x - 1.1, top + 9.4, -9.6], [x + 1.1, top + 9.4, -9.6]);
    pale.face([x + 1.4, top, -7.0], [x + 1.4, top, -10.8], [x + 1.1, top + 9.4, -9.6], [x + 1.1, top + 9.4, -7.5]);
    pale.face([x - 1.4, top, -10.8], [x - 1.4, top, -7.0], [x - 1.1, top + 9.4, -7.5], [x - 1.1, top + 9.4, -9.6]);
    pale.block(x - 1.25, x + 1.25, top + 9.3, top + 10.3, -9.8, -6.9);
    dark.block(x - 1.0, x + 1.0, top + 7.6, top + 9.2, -7.5, -7.1);
    for (const [y, r] of [[5.6, 0.22], [6.6, 0.16], [7.5, 0.2]] as const) dark.hose([x - s * 0.5, top + y + 0.9, -7.2], [s * 3.4, top + y - 1.4, -3.2], 0.9, r);
  }
  // Equipment on the deck.
  pale.block(-22.5, -17.5, top, top + 2.8, 6, 12).block(16.5, 22.5, top, top + 2.6, 7.5, 12.5).block(15.5, 18.5, top, top + 2.1, -38, -31);
  dark.block(-22.5, -20.2, top + 2.8, top + 3.6, 7, 9.4).block(18.4, 21, top + 2.6, top + 3.2, 9, 11.4).block(-23, -19.5, top, top + 1.4, -20, -12);
  for (const [x, z] of [[-22.8, 1], [22.8, 1], [-22.8, -24], [22.8, -24], [0, 14.6], [-22.8, 14.6], [22.8, 14.6]]) {
    rails.beam([x, top, z], [x, top + 5.6, z], 0.16);
    dark.box(1.2, 0.5, 0.4, x, top + 5.7, z);
    lights.box(1.0, 0.34, 0.1, x, top + 5.7, z + (z > 0 ? -0.24 : 0.24));
  }
  // Six mounts carry the platform: braced columns on steel shoes.
  for (const x of [-20.5, 20.5]) for (const z of [-37.5, -13, 11.5]) {
    for (const dx of [-1.8, 1.8]) for (const dz of [-1.8, 1.8]) plates.block(x + dx - 0.55, x + dx + 0.55, MOUND_Y, low, z + dz - 0.55, z + dz + 0.55);
    dark.block(x - 2.9, x + 2.9, MOUND_Y, MOUND_Y + 0.7, z - 2.9, z + 2.9).block(x - 2.7, x + 2.7, low - 0.6, low, z - 2.7, z + 2.7);
    for (const s of [-1.8, 1.8]) {
      ribs.beam([x - 1.8, MOUND_Y + 0.8, z + s], [x + 1.8, low - 0.7, z + s], 0.3).beam([x + 1.8, MOUND_Y + 0.8, z + s], [x - 1.8, low - 0.7, z + s], 0.3);
      ribs.beam([x + s, MOUND_Y + 0.8, z - 1.8], [x + s, low - 0.7, z + 1.8], 0.3).beam([x + s, MOUND_Y + 0.8, z + 1.8], [x + s, low - 0.7, z - 1.8], 0.3);
    }
  }
  // A stair tower climbs from the hardstand to the deck.
  const sx = hx + 4.2;
  const rise = (DECK_Y - MOUND_Y) / 5;
  for (let i = 0; i < 5; i += 1) {
    const y0 = MOUND_Y + i * rise;
    const z0 = i % 2 ? -2.6 : 3.4;
    const z1 = i % 2 ? 3.4 : -2.6;
    const x = sx + (i % 2 ? 0.75 : -0.75);
    ribs.beam([x, y0, z0], [x, y0 + rise, z1], 1.2, 0.16);
    rails.rail([[x - 0.62, y0, z0], [x - 0.62, y0 + rise, z1]], 1.05, 1.6, 0.05).rail([[x + 0.62, y0, z0], [x + 0.62, y0 + rise, z1]], 1.05, 1.6, 0.05);
    ribs.box(3.0, 0.12, 1.5, sx, y0 + rise, z1 + (i % 2 ? 0.75 : -0.75));
  }
  for (const dx of [-1.55, 1.55]) for (const z of [-4.2, 5]) ribs.beam([sx + dx, MOUND_Y, z], [sx + dx, DECK_Y + 1.2, z], 0.26);
  ribs.box(3.0, 0.12, 1.6, hx + 1.4, DECK_Y - 0.06, -3.4);
  return { plates: plates.build(), deck: deck.build(), burnt: burnt.build(), ribs: ribs.build(), rails: rails.build(), dark: dark.build(), pale: pale.build(), lights: lights.build() };
}

function Platform() {
  const g = useBuilt(buildPlatform);
  return (
    <group>
      <mesh geometry={g.plates} material={plated} castShadow receiveShadow />
      <mesh geometry={g.deck} material={deckPaint} receiveShadow />
      <mesh geometry={g.burnt} material={scorched} castShadow receiveShadow />
      <mesh geometry={g.ribs} material={steelGrey} castShadow receiveShadow />
      <mesh geometry={g.rails} material={paintYellow} castShadow />
      <mesh geometry={g.dark} material={steelDark} castShadow receiveShadow />
      <mesh geometry={g.pale} material={paintWhite} castShadow receiveShadow />
      <mesh geometry={g.lights} material={lamp} />
    </group>
  );
}

// ---------- tower ----------

const LEVELS = 18;
const STEP = TOWER_HEIGHT / LEVELS;

// Built with the foot of the tower at y = 0 and its middle at x = z = 0; +z faces the rocket.
function buildTower() {
  const h = TOWER_HALF;
  const frame = new Steelwork();
  const floors = new Steelwork();
  const rails = new Steelwork();
  const shaft = new Steelwork();
  const dark = new Steelwork();
  const pipes = new Steelwork();
  const red = new Steelwork();
  const lights = new Steelwork();
  for (const x of [-h, h]) for (const z of [-h, h]) {
    // H-section columns: two flanges and a web.
    frame.block(x - 0.46, x + 0.46, 0, TOWER_HEIGHT, z - 0.46, z - 0.34).block(x - 0.46, x + 0.46, 0, TOWER_HEIGHT, z + 0.34, z + 0.46).block(x - 0.1, x + 0.1, 0, TOWER_HEIGHT, z - 0.34, z + 0.34);
  }
  for (let i = 0; i <= LEVELS; i += 1) {
    const y = i * STEP;
    for (const s of [-h, h]) {
      frame.beam([-h, y, s], [h, y, s], 0.34, 0.46).beam([s, y, -h], [s, y, h], 0.34, 0.46);
      // Gusset plates where the braces meet the columns.
      for (const c of [-h, h]) frame.box(1.3, 1.1, 0.08, c, y, s + Math.sign(s) * 0.47).box(0.08, 1.1, 1.3, s + Math.sign(s) * 0.47, y, c);
    }
    if (i === LEVELS) continue;
    const mid = y + STEP;
    for (const s of [-h, h]) {
      // K-bracing: up from both columns to the middle of the beam above.
      frame.beam([-h, y, s], [0, mid, s], 0.24).beam([h, y, s], [0, mid, s], 0.24);
      frame.beam([s, y, -h], [s, mid, 0], 0.24).beam([s, y, h], [s, mid, 0], 0.24);
      frame.beam([-h, y + STEP / 2, s], [-h / 2, y + STEP / 2, s], 0.16).beam([h, y + STEP / 2, s], [h / 2, y + STEP / 2, s], 0.16);
      frame.beam([s, y + STEP / 2, -h], [s, y + STEP / 2, -h / 2], 0.16).beam([s, y + STEP / 2, h], [s, y + STEP / 2, h / 2], 0.16);
    }
    // Stairs up the west side.
    const back = i % 2 === 0;
    for (const half of [0, 1]) {
      const y0 = y + (half * STEP) / 2;
      const forward = half === 0 ? back : !back;
      const z0 = forward ? -3.4 : 1.6;
      const z1 = forward ? 1.6 : -3.4;
      const x = -4.9 + half * 1.15;
      frame.beam([x, y0 + 0.05, z0], [x, y0 + STEP / 2 + 0.05, z1], 1.0, 0.14);
      rails.rail([[x - 0.5, y0, z0], [x - 0.5, y0 + STEP / 2, z1]], 1.0, 2.6, 0.045);
    }
    dark.box(2.4, 0.1, 1.4, -4.3, y + STEP / 2, back ? 2.3 : -4.1);
  }
  for (let i = 1; i <= LEVELS; i += 1) {
    const y = i * STEP;
    floors.block(-h + 0.4, h - 0.4, y - 0.06, y + 0.02, 1.6, h - 0.2).block(-3.0, h - 0.4, y - 0.06, y + 0.02, -h + 0.4, 1.6);
    const e = h + 0.12;
    rails.rail([[-e, y + 0.2, -e], [-e, y + 0.2, e], [e, y + 0.2, e], [e, y + 0.2, -e], [-e, y + 0.2, -e]], 1.05, 2.4, 0.055);
    for (const [x, z, face] of [[h + 0.3, h - 1.2, 'x'], [h + 0.3, -h + 1.2, 'x'], [-h + 1.2, h + 0.3, 'z'], [h - 1.2, h + 0.3, 'z']] as const) {
      dark.box(face === 'x' ? 0.18 : 0.7, 0.26, face === 'x' ? 0.7 : 0.18, x, y - 0.42, z);
      lights.box(face === 'x' ? 0.08 : 0.58, 0.17, face === 'x' ? 0.58 : 0.08, x + (face === 'x' ? 0.12 : 0), y - 0.42, z + (face === 'z' ? 0.12 : 0));
    }
    // Lift doors, and a cabinet or two on every floor.
    dark.box(1.3, 2.3, 0.1, 0.5, y + 1.2, 1.36).box(1.3, 2.3, 0.1, 2.7, y + 1.2, 1.36);
    if (i % 2) dark.box(1.7, 1.9, 0.7, 4.2, y + 1, -4.7); else shaft.box(1.2, 1.7, 0.7, -1.4, y + 0.9, -4.9);
  }
  // Two lift shafts in one clad column.
  shaft.block(-0.7, 3.9, 0, TOWER_HEIGHT + 3.2, -2.9, 1.3);
  // Propellant and gas lines climb the face toward the rocket; cable trays the side.
  for (const [x, r] of [[-5.0, 0.3], [-4.2, 0.22], [-3.6, 0.16], [4.9, 0.26], [4.2, 0.18]] as const) {
    pipes.pipe([[x, 0, h + 0.62], [x, TOWER_HEIGHT - 8, h + 0.62]], r, 10);
    for (let i = 1; i < LEVELS - 1; i += 1) pipes.pipe([[x, i * STEP - 0.12, h + 0.62], [x, i * STEP + 0.12, h + 0.62]], r + 0.09, 10, true);
  }
  for (const z of [-3.6, -2.6, 3.0]) dark.block(h + 0.42, h + 0.6, 0, TOWER_HEIGHT - 4, z - 0.35, z + 0.35);
  // Machine house, and a crane parked with its jib turned away from the rocket.
  const top = TOWER_HEIGHT;
  shaft.block(-4.6, 4.9, top + 0.1, top + 4.3, -4.6, 2.2);
  rails.rail([[-4.4, top + 4.3, -4.4], [-4.4, top + 4.3, 2], [4.7, top + 4.3, 2], [4.7, top + 4.3, -4.4], [-4.4, top + 4.3, -4.4]], 1.05, 2.2, 0.06);
  for (const [x, z] of [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]]) red.beam([x, top + 4.3, z - 1.4], [x, top + 11.2, z - 1.4], 0.2);
  for (let y = top + 4.3; y < top + 11; y += 1.7) for (const s of [-0.8, 0.8]) red.beam([-0.8, y, s - 1.4], [0.8, y + 1.7, s - 1.4], 0.11).beam([s, y, -2.2], [s, y + 1.7, -0.6], 0.11);
  const jib = (z: number) => top + 11.4 + (z < 0 ? 0 : 0);
  for (const x of [-0.65, 0.65]) red.beam([x, jib(0), 6.2], [x, jib(-1), -27], 0.2);
  red.beam([0, top + 12.7, 4.5], [0, top + 12.3, -26.5], 0.18).beam([0, top + 16.2, -1.4], [0, top + 12.4, -20], 0.07).beam([0, top + 16.2, -1.4], [0, top + 12.6, 5.8], 0.07).beam([0, top + 11.4, -1.4], [0, top + 16.3, -1.4], 0.24);
  for (let z = 4.6; z > -26; z -= 1.9) { for (const x of [-0.65, 0.65]) red.beam([x, top + 11.4, z], [0, top + 12.6, z - 0.95], 0.09).beam([0, top + 12.6, z - 0.95], [x, top + 11.4, z - 1.9], 0.09); red.beam([-0.65, top + 11.4, z], [0.65, top + 11.4, z], 0.09); }
  dark.block(-1.0, 1.0, top + 9.9, top + 11.6, 4.2, 6.4);
  dark.pipe([[0, top + 11.2, -23], [0, top + 6.4, -23]], 0.05, 6).box(0.5, 0.8, 0.5, 0, top + 6.1, -23);
  // Lightning mast with a warning light.
  pipes.pipe([[2.6, top + 4.3, 0], [2.6, top + 21, 0]], 0.13, 8, true);
  lights.box(0.4, 0.4, 0.4, 2.6, top + 21.2, 0);
  return { frame: frame.build(), floors: floors.build(), rails: rails.build(), shaft: shaft.build(), dark: dark.build(), pipes: pipes.build(), red: red.build(), lights: lights.build() };
}

function Tower() {
  const g = useBuilt(buildTower);
  return (
    <group position={[0, DECK_Y, TOWER_Z]}>
      <mesh geometry={g.frame} material={steelLight} castShadow receiveShadow />
      <mesh geometry={g.floors} material={grating} castShadow receiveShadow />
      <mesh geometry={g.rails} material={galvanised} castShadow />
      <mesh geometry={g.shaft} material={whitePanel} castShadow receiveShadow />
      <mesh geometry={g.dark} material={steelDark} castShadow />
      <mesh geometry={g.pipes} material={galvanised} castShadow />
      <mesh geometry={g.red} material={paintRed} castShadow />
      <mesh geometry={g.lights} material={lamp} />
    </group>
  );
}

// ---------- umbilical arms ----------

// They feed propellant, power and air to the rocket and swing clear at liftoff.
const UMBILICALS: { y: number; reach: number; size: number }[] = [
  { y: 30, reach: 4.3, size: 1.5 }, { y: 50, reach: 4.3, size: 1.2 }, { y: 62.5, reach: 4.3, size: 1.5 }, { y: 75, reach: 2.7, size: 1.2 }, { y: 81.5, reach: 3.5, size: 1.0 },
];

function buildUmbilical(index: number) {
  const { reach, size } = UMBILICALS[index];
  const length = -TOWER_FACE - reach;
  const x = index % 2 ? -3.4 : 3.4;
  const w = size * 0.75;
  const h = size * 0.5;
  const truss = new Steelwork();
  const hoses = new Steelwork();
  const plate = new Steelwork();
  for (const sx of [-w, w]) for (const sy of [-h, h]) truss.beam([x + sx, sy, 0], [x + sx, sy, length - 0.6], 0.15);
  const bays = Math.max(6, Math.round(length / 1.7));
  for (let i = 0; i < bays; i += 1) {
    const z0 = (i / bays) * (length - 0.6);
    const z1 = ((i + 1) / bays) * (length - 0.6);
    const [a, b] = i % 2 ? [z0, z1] : [z1, z0];
    for (const s of [-w, w]) truss.beam([x + s, -h, a], [x + s, h, b], 0.09).beam([x + s, -h, z1], [x + s, h, z1], 0.09);
    truss.beam([x - w, h, a], [x + w, h, b], 0.08).beam([x - w, -h, z1], [x + w, -h, z1], 0.09);
  }
  truss.box(w * 1.5, 0.06, length - 1, x, -h + 0.08, (length - 1) / 2);
  // Hinge at the tower, plate at the rocket.
  truss.box(1.2, size * 1.5, 1.0, 0, 0, 0.1).beam([0, 0, 0.3], [x, 0, 0.3], size * 0.8, size * 0.6);
  plate.box(w * 2.5, size * 1.5, 0.35, x, 0, length - 0.45).box(w * 1.6, size * 0.9, 0.5, x, 0, length - 0.1);
  plate.beam([x - w, h, length - 2.6], [x, size * 1.5, length - 1.4], 0.1).beam([x + w, h, length - 2.6], [x, size * 1.5, length - 1.4], 0.1).beam([x, size * 1.5, length - 1.4], [x, size * 0.7, length - 0.5], 0.12);
  for (const [dx, r, sag] of [[-0.5, 0.17, 1.5], [0, 0.22, 2.1], [0.45, 0.13, 1.1]] as const) hoses.hose([x + dx * w * 1.6, -h, 0.5], [x + dx * w * 1.2, -size * 0.3, length - 0.5], sag, r * size * 0.8, 14, 7);
  return { truss: truss.build(), hoses: hoses.build(), plate: plate.build() };
}

function Umbilical({ index, story }: { index: number; story: Signal }) {
  const group = useRef<THREE.Group>(null);
  const g = useBuilt(() => buildUmbilical(index));
  useFrame(() => {
    if (group.current) group.current.rotation.y = (index % 2 ? 1 : -1) * THREE.MathUtils.smoothstep(story.current, LAUNCH_STORY.liftoff - 0.15, LAUNCH_STORY.liftoff + 1.1) * 1.15;
  });
  return (
    <group ref={group} position={[index % 2 ? 3.4 : -3.4, DECK_Y + UMBILICALS[index].y, TOWER_FACE]}>
      <mesh geometry={g.truss} material={steelLight} castShadow receiveShadow />
      <mesh geometry={g.hoses} material={rubber} castShadow />
      <mesh geometry={g.plate} material={steelDark} castShadow />
    </group>
  );
}

// ---------- crew access arm ----------

const ROOM_Z = ARM_LENGTH + 2.1; // middle of the White Room along the arm
const ROOM_HALF: [number, number] = [2.2, 2.1];
export const HATCH_Z = -ARM_HINGE[2] - fairingRadius(STACK.hatchY); // where the arm meets the capsule

// In the arm's own frame: the hinge at the origin, the walkway along +z at x = −ARM_HINGE[0].
function buildArm() {
  const cx = -ARM_HINGE[0];
  const L = ARM_LENGTH;
  const frame = new Steelwork();
  const floor = new Steelwork();
  const rails = new Steelwork();
  const white = new Steelwork();
  const lights = new Steelwork();
  const dark = new Steelwork();
  const hoses = new Steelwork();
  floor.block(cx - 1.35, cx + 1.35, -0.08, 0, -0.4, L);
  const bays = 8;
  const bay = L / bays;
  for (const s of [-1.42, 1.42]) {
    const x = cx + s;
    frame.beam([x, -0.12, 0], [x, -0.12, L], 0.16, 0.24).beam([x, -1.75, 0], [x, -1.75, L], 0.2, 0.26).beam([x, 2.72, 0], [x, 2.72, L], 0.16, 0.24);
    for (let i = 0; i <= bays; i += 1) {
      const z = Math.min(i * bay, L - 0.08);
      frame.beam([x, -1.75, z], [x, 2.72, z], 0.13);
      if (i === bays) continue;
      const [a, b] = i % 2 ? [z, z + bay] : [z + bay, z];
      frame.beam([x, -1.68, a], [x, -0.2, b], 0.11);
    }
    // Kick plate, a waist-high panel and the rail above it; the rest is open to the view.
    white.block(x - 0.03, x + 0.03, 0.02, 0.92, 0.1, L - 0.1);
    rails.beam([x - Math.sign(s) * 0.1, 1.06, 0], [x - Math.sign(s) * 0.1, 1.06, L], 0.07);
    lights.box(0.05, 0.05, L - 1, cx + s * 0.82, 2.6, L / 2);
  }
  for (let i = 0; i <= bays; i += 1) { const z = Math.min(i * bay, L - 0.08); frame.beam([cx - 1.42, -1.75, z], [cx + 1.42, -1.75, z], 0.12).beam([cx - 1.42, 2.72, z], [cx + 1.42, 2.72, z], 0.12); if (i < bays) frame.beam([cx - 1.42, -1.75, z], [cx + 1.42, -1.75, z + bay], 0.09); }
  // Roof: a shallow arch of white panels.
  const arch = 7;
  for (let i = 0; i < arch; i += 1) {
    const a0 = -1 + (2 * i) / arch;
    const a1 = -1 + (2 * (i + 1)) / arch;
    const y = (v: number) => 2.84 + (1 - v * v) * 0.34;
    const p = (v: number, z: number, d = 0): [number, number, number] => [cx + v * 1.62, y(v) + d, z];
    white.face(p(a0, L, 0.07), p(a1, L, 0.07), p(a1, -0.3, 0.07), p(a0, -0.3, 0.07)).face(p(a1, L), p(a0, L), p(a0, -0.3), p(a1, -0.3)).face(p(a0, L), p(a1, L), p(a1, L, 0.07), p(a0, L, 0.07));
  }
  dark.pipe([[cx - 0.75, 3.22, 0.4], [cx - 0.75, 3.22, L + 1]], 0.17, 8).pipe([[cx + 0.8, 3.18, 0.4], [cx + 0.8, 3.18, L + 0.6]], 0.11, 8);
  for (const s of [-0.7, 0.2, 0.9]) hoses.hose([cx + s, -1.7, 0.2], [cx + s, -1.5, L], 0.5, 0.075, 16);
  // Hinge column on the tower.
  frame.beam([0, -3.4, 0], [0, 4.2, 0], 0.62);
  frame.beam([0, -1.75, 0.1], [cx, -1.75, 0.6], 0.3).beam([0, 2.72, 0.1], [cx, 2.72, 0.6], 0.24);
  floor.block(cx - 1.35, 0.4, -0.08, 0, -1.4, 0);

  // White Room: the last stop before the hatch. Glass toward the camera, a soft seal toward the capsule.
  const [w, d] = ROOM_HALF;
  const z0 = ROOM_Z - d;
  const z1 = ROOM_Z + d;
  const H = 3.15;
  floor.block(cx - w, cx + w, -0.12, 0, z0, z1);
  white.block(cx - w - 0.08, cx + w + 0.08, H, H + 0.22, z0 - 0.1, z1 + 0.05);
  white.block(cx - w, cx - w + 0.1, 0, H, z0, z1); // far wall
  white.block(cx + w - 0.1, cx + w, 0, 0.72, z0, z1).block(cx + w - 0.1, cx + w, 2.62, H, z0, z1); // below and above the window
  for (const z of [z0 + 0.09, z0 + 1.45, z1 - 1.45, z1 - 0.09]) white.block(cx + w - 0.12, cx + w + 0.02, 0.72, 2.62, z - 0.08, z + 0.08);
  for (const s of [-1, 1]) white.block(s > 0 ? cx + 0.8 : cx - w, s > 0 ? cx + w : cx - 0.8, 0, H, z0, z0 + 0.1).block(s > 0 ? cx + 0.78 : cx - w, s > 0 ? cx + w : cx - 0.78, 0, H, z1 - 0.1, z1);
  white.block(cx - 0.8, cx + 0.8, 2.35, H, z0, z0 + 0.1).block(cx - 0.78, cx + 0.78, 2.3, H, z1 - 0.1, z1).block(cx - 0.78, cx + 0.78, 0, 0.42, z1 - 0.1, z1);
  white.block(cx - 1.9, cx + 0.5, H + 0.22, H + 1.0, z0 + 0.5, z0 + 2.3);
  dark.block(cx - 1.7, cx + 0.3, H + 1.0, H + 1.06, z0 + 0.7, z0 + 2.1);
  frame.block(cx - w, cx + w, -0.4, -0.12, z0, z1).beam([cx - 1.42, -1.75, z0], [cx - 1.42, -0.4, z1 - 0.3], 0.18).beam([cx + 1.42, -1.75, z0], [cx + 1.42, -0.4, z1 - 0.3], 0.18);
  // Inside: a bench, lockers, a rack of cooling units and lamps along the ceiling.
  white.block(cx - w + 0.12, cx - w + 0.62, 0, 2.05, z0 + 0.4, z0 + 1.5);
  dark.block(cx - w + 0.12, cx - w + 0.55, 0.42, 0.5, z0 + 1.7, z1 - 0.35).block(cx - w + 0.13, cx - w + 0.2, 1.25, 1.95, z0 + 1.9, z0 + 2.9);
  for (const z of [z0 + 1.0, z1 - 1.0]) lights.box(3.0, 0.06, 0.24, cx, H - 0.05, z);
  // The seal: a pleated cuff between the room and the fairing.
  const reach = HATCH_Z - z1;
  const folds = 5;
  for (let i = 0; i < folds; i += 1) {
    const a = z1 + (i / folds) * reach;
    const b = z1 + ((i + 0.62) / folds) * reach;
    for (const [grow, za, zb] of [[0, a, z1 + ((i + 1) / folds) * reach], [0.07, a, b]] as const) {
      dark.block(cx - 0.98 - grow, cx - 0.82, 0.28, 2.42, za, zb).block(cx + 0.82, cx + 0.98 + grow, 0.28, 2.42, za, zb);
      dark.block(cx - 0.98 - grow, cx + 0.98 + grow, 2.36, 2.52 + grow, za, zb).block(cx - 0.98 - grow, cx + 0.98 + grow, 0.18 - grow, 0.34, za, zb);
    }
  }
  return { frame: frame.build(), floor: floor.build(), rails: rails.build(), white: white.build(), lights: lights.build(), dark: dark.build(), hoses: hoses.build() };
}

function signTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#e9e7e0';
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = '#c4501e';
  ctx.fillRect(0, 84, 512, 12);
  ctx.fillStyle = '#20262c';
  ctx.font = '600 62px "Space Grotesk", "Helvetica Neue", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MARS 2100', 256, 45);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function CrewAccessArm({ story, small }: { story: Signal; small: boolean }) {
  const arm = useRef<THREE.Group>(null);
  const g = useBuilt(buildArm);
  const sign = useMemo(() => new THREE.MeshStandardMaterial({ map: signTexture() ?? undefined, roughness: 0.5 }), []);
  useEffect(() => () => { sign.map?.dispose(); sign.dispose(); }, [sign]);
  useFrame(() => {
    if (!arm.current) return;
    // Retracts at T−8 minutes: it swings away from the capsule, out of the rocket's way.
    arm.current.rotation.y = THREE.MathUtils.smootherstep(story.current, LAUNCH_STORY.armRetract + 0.3, LAUNCH_STORY.countdown - 0.2) * 1.25;
  });
  const cx = -ARM_HINGE[0];
  return (
    <group ref={arm} position={ARM_HINGE}>
      <mesh geometry={g.frame} material={steelLight} castShadow receiveShadow />
      <mesh geometry={g.floor} material={grating} castShadow receiveShadow />
      <mesh geometry={g.rails} material={paintYellow} castShadow />
      <mesh geometry={g.white} material={whitePanel} castShadow receiveShadow />
      <mesh geometry={g.dark} material={steelDark} castShadow />
      <mesh geometry={g.hoses} material={rubber} castShadow />
      <mesh geometry={g.lights} material={lamp} />
      <mesh position={[cx + ROOM_HALF[0] - 0.05, 1.67, ROOM_Z]} rotation={[0, Math.PI / 2, 0]} material={clearGlass}><planeGeometry args={[4.0, 1.9]} /></mesh>
      <mesh position={[cx + ROOM_HALF[0] + 0.012, 2.89, ROOM_Z]} rotation={[0, Math.PI / 2, 0]} material={sign}><planeGeometry args={[2.3, 0.43]} /></mesh>
      <mesh position={[cx, 1.36, HATCH_Z - 0.02]} material={glazing}><planeGeometry args={[1.6, 2.0]} /></mesh>
      <pointLight position={[cx, 2.7, ROOM_Z]} color="#fff0d8" intensity={16} distance={9} decay={1.6} />
      <pointLight position={[cx, 2.3, ARM_LENGTH * 0.55]} color="#fff0d8" intensity={7} distance={10} decay={1.6} />
      <Crew story={story} small={small} hatchZ={HATCH_Z} />
    </group>
  );
}

export function MobileLauncher({ story, small }: { story: Signal; small: boolean }) {
  return (
    <group>
      <Platform />
      <Tower />
      {UMBILICALS.map((arm, index) => <Umbilical key={arm.y} index={index} story={story} />)}
      <CrewAccessArm story={story} small={small} />
    </group>
  );
}
