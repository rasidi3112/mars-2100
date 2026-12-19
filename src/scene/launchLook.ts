import type { LaunchSiteId } from '../mission/launchSites';

// How each launch site looks: time of day, air, plants and soil, and where the cameras stand so
// that the place itself is in the picture. All of it is GAMEPLAY direction, chosen to fit the
// real place: Lombok's dry south-east, Biak's closed rainforest, Kourou's red laterite and
// savanna, Florida's palmetto scrub, the coconut groves of Wenchang.

export type PlantKind = 'savanna' | 'rainforest' | 'scrub' | 'palms';

export interface LaunchLook {
  // Compass bearing of the pad's own x axis. The tower stands to its left, the crawlerway leads
  // away to its right. After the tower is cleared the rocket rolls onto the bearing of its flight.
  heading: number;
  sun: { bearing: number; elevation: number };
  // Haze over clear sea air = 1. Humid tropical air is two to four times as hazy.
  haze: number;
  // Exposure near the ground: the eye opens up at dawn.
  exposure: number;
  clouds: number;
  wind: number;
  plants: { kind: PlantKind; height: number; tile: number; lone: number };
  lawn: [number, number, number];
  soil: [number, number, number];
  clearing: number;
  // Turns the cameras around the pad before liftoff (degrees, clockwise from above).
  orbit: number;
  // Where the lift-off camera stands, in the pad's frame (metres).
  ground: [number, number, number];
  // The first shot after the tower is cleared: from behind, or from ahead looking back at the coast.
  chase: 'behind' | 'back';
  // The opening flight toward the pad: from here to there, in the pad's frame.
  arrival: [[number, number, number], [number, number, number]];
}

export const LAUNCH_LOOKS: Record<LaunchSiteId, LaunchLook> = {
  // Morning in the dry south-east of the island. Mount Rinjani, 3,726 m, stands 54 km to the north.
  lombok: {
    heading: 175, sun: { bearing: 112, elevation: 27 }, haze: 1.5, exposure: 1.0, clouds: 0.40, wind: 7,
    plants: { kind: 'savanna', height: 7.5, tile: 96, lone: 0.11 }, lawn: [0.105, 0.118, 0.046], soil: [0.245, 0.165, 0.1], clearing: 430,
    orbit: 0, ground: [330, 21, -40], chase: 'back', arrival: [[880, 230, 60], [560, 150, 10]],
  },
  // A humid morning over the rainforest, with the reef and the Pacific to the north and east.
  biak: {
    heading: 90, sun: { bearing: 114, elevation: 23 }, haze: 2.6, exposure: 1.06, clouds: 0.53, wind: 5,
    plants: { kind: 'rainforest', height: 27, tile: 185, lone: 0.4 }, lawn: [0.058, 0.102, 0.03], soil: [0.225, 0.165, 0.105], clearing: 450,
    orbit: 0, ground: [-205, 21, 290], chase: 'back', arrival: [[760, 260, 520], [440, 165, 330]],
  },
  // High sun, towering clouds, red laterite between savanna and forest.
  kourou: {
    heading: 90, sun: { bearing: 131, elevation: 47 }, haze: 3, exposure: 1.0, clouds: 0.56, wind: 6,
    plants: { kind: 'rainforest', height: 21, tile: 160, lone: 0.05 }, lawn: [0.07, 0.105, 0.034], soil: [0.33, 0.19, 0.1], clearing: 440,
    orbit: 0, ground: [-205, 21, 290], chase: 'back', arrival: [[760, 250, 480], [440, 160, 310]],
  },
  // The sun a little after breakfast in Florida.
  kennedy: {
    heading: 90, sun: { bearing: 118, elevation: 27.4 }, haze: 1.3, exposure: 1.0, clouds: 0.46, wind: 6,
    plants: { kind: 'scrub', height: 6.5, tile: 84, lone: 0.12 }, lawn: [0.078, 0.104, 0.04], soil: [0.3, 0.265, 0.19], clearing: 440,
    orbit: 0, ground: [-205, 21, 290], chase: 'back', arrival: [[-640, 240, 660], [-380, 150, 420]],
  },
  // Just after sunrise over the South China Sea.
  wenchang: {
    heading: 97, sun: { bearing: 113, elevation: 7 }, haze: 1.8, exposure: 1.75, clouds: 0.5, wind: 6,
    plants: { kind: 'palms', height: 12, tile: 118, lone: 0.16 }, lawn: [0.066, 0.1, 0.036], soil: [0.26, 0.2, 0.13], clearing: 440,
    orbit: 0, ground: [-205, 21, 290], chase: 'back', arrival: [[-700, 240, 560], [-420, 150, 350]],
  },
};
