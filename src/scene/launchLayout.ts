import { STACK } from './LaunchVehicle';

// Where things stand on the launch pad, in metres. x runs along the pad's heading, z to its
// right, y up; the rocket stands at the origin and the tower to its left (−z).
//
// The parts are the ones a crewed launch needs, laid out the way NASA's Launch Complex 39B does
// it: a raised hardstand over a flame trench, a mobile launcher with a tower, a crew access arm
// ending in a White Room, umbilical arms, three lightning towers, a water tower for sound
// suppression and propellant spheres. Shapes and sizes are approximate, and the design is a
// stand-in, not a model of the real structures. MODELLED.

export const DECK_Y = 26.3; // top of the launch platform: the rocket's base
export const MOUND_Y = 12; // top of the hardstand
export const MOUND_TOP = 92; // corner radius of the octagon at the top and at the foot of the slope
export const MOUND_FOOT = 178;
export const TRENCH_HALF = 9;
export const PLATFORM = { x: 25, back: -42, front: 16, height: 7.6 } as const;
// The opening in the platform that the exhaust goes through.
export const EXHAUST = { x: 9.6, z: 6.2 } as const;
export const TOWER_Z = -30;
export const TOWER_HALF = 6;
export const TOWER_HEIGHT = 108;
export const TOWER_FACE = TOWER_Z + TOWER_HALF;
export const ARM_Y = DECK_Y + STACK.hatchY - 1.05; // walkway floor, just below the hatch sill
export const ARM_HINGE: [number, number, number] = [2.6, ARM_Y, TOWER_FACE - 0.5];
export const ARM_LENGTH = 16.4;
export const LIGHTNING: [number, number][] = [[165, -110], [-190, -70], [150, 150]];
export const LIGHTNING_TOP = 181;
export const WATER_TOWER: [number, number] = [125, -150];
export const SPHERES: [number, number][] = [[285, -250], [-300, -235]];
export const FENCE_RADIUS = 1.03; // times the clearing

// What throws a shadow far beyond the reach of the shadow map: x, z, width, height in metres.
export const PAD_SHADOWS: [number, number, number, number][] = [
  [0, TOWER_Z, 12, 136], [0, 0, 9, 124], [0, -13, 46, 28],
  ...LIGHTNING.map(([x, z]): [number, number, number, number] => [x, z, 5, 150]),
  [...WATER_TOWER, 14, 90],
  ...SPHERES.map(([x, z]): [number, number, number, number] => [x, z, 24, 27]),
  [-304, 160, 40, 12], [246, 86, 28, 10],
];
