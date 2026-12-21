// Shared approach beat. The landing machine stays on APPROACH the whole time;
// only the picture changes: Earth departure, compressed transit, then Mars closing.

import * as THREE from 'three';
import { LAUNCH_STORY } from '../mission/launch';
import { isLaunchSiteId, type LaunchSiteId } from '../mission/launchSites';

export type ApproachSegment = 'earth' | 'transit' | 'mars';

// launchProgress runs 0 → 1 through the 'earth' picture (arrival, boarding, countdown, climb).
// mapsReady is set once the imagery of the chosen launch site has loaded (or failed), so the film
// does not start over a blank ground. rolling turns true with the first moving picture of the film.
export const approachLive: { segment: ApproachSegment; launchProgress: number; mapsReady: boolean; rolling: boolean } = { segment: 'earth', launchProgress: 0, mapsReady: false, rolling: false };

// Scene radius of the Earth globe. Mars stays at PLANET_RADIUS in SpaceScene.
export const EARTH_RADIUS = 72;

export function approachDurations(reduced: boolean) {
  // Reduced motion keeps the story order as four still pictures.
  return reduced ? { earth: 3.4, transit: 0.6 } : { earth: LAUNCH_STORY.end, transit: 7 };
}

// One sun for the whole space scene, so Earth, the ship and Mars are lit from the same side.
// The launch has its own: every site has its own time of day (see launchLook.ts).
export const SUN_DIRECTION = new THREE.Vector3(0.78, 0.46, 0.42).normalize();

// Development only, for checks and screenshots; both are null in normal play.
// ?launch=<story seconds> runs the launch film up to that moment and freezes it there.
// ?film=<seconds> starts the whole approach film at that second (the launch lasts LAUNCH_STORY.end).
// ?site=<id> picks the launch site. Any of these skips the launch-site screen.
function devNumber(name: string): number | null {
  if (!import.meta.env?.DEV || typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get(name);
  return value !== null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
}
export const launchHold = devNumber('launch');
export const filmStart = devNumber('film');
export const devSite: LaunchSiteId | null = (() => {
  if (!import.meta.env?.DEV || typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get('site');
  return isLaunchSiteId(value) ? value : null;
})();
// ?capture: a script steps the render loop frame by frame (see WorldScene). The film then runs
// much slower than the wall clock, so timers that follow the wall clock are switched off.
export const captureMode = Boolean(import.meta.env?.DEV) && typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('capture');
export const skipLaunchSelect = launchHold !== null || filmStart !== null || devSite !== null || captureMode;
