import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { Signal } from './entryVehicle';
import { SUN_ABOVE, airUniforms, createAir, sunVector, type Air } from './atmosphere';
import { approachLive, launchHold } from './approachLive';
import { MAP_SPANS, useLaunchMaps, useSmallScreen } from './earthData';
import { LAUNCH_LOOKS } from './launchLook';
import { createCanopyTexture, createCloudTexture, createNoiseTexture, createPlanTexture } from './launchTextures';
import { createWorld } from './launchWorld';
import { LAUNCH_STORY, STORY_AT, launchLive, launchSample, storyFromProgress } from '../mission/launch';
import { launchSiteById, type LaunchSiteId } from '../mission/launchSites';
import { LaunchVehicle, STACK, createFlightState } from './LaunchVehicle';
import { LaunchPad } from './LaunchPad';
import { DECK_Y, MOUND_Y, PAD_SHADOWS } from './launchLayout';
import { padNoise } from './padKit';
import { LaunchSmoke } from './LaunchSmoke';

// The launch from Earth, at real scale: 1 unit is 1 metre, the planet has Earth's radius and the
// rocket climbs to its real altitude. The ground, the sea, the clouds and the sky are one shader
// (launchWorld.ts) over satellite pictures and elevation of the chosen site (earthData.ts). The
// models stand on top of it. The rocket stays near the origin; the ground moves away beneath it.
//
// Two frames are used here. In the flight frame x points along the flight, y up, z to the right.
// The pad has its own frame, turned about y, because pads face where the coast allows, and the
// rocket rolls onto its course only after it has cleared the tower.
// It is a visual model: the vehicle, the tower and the crew are a conceptual stand-in.

// ---------- light of the sky on the models ----------

// A small picture of this morning's sky and ground, blurred into an environment map, so painted
// metal picks up blue from above, warm light from the sun's side and the colour of the ground.
function createEnvironment(gl: THREE.WebGLRenderer, air: Air, sun: THREE.Vector3, ground: THREE.Color) {
  const half = THREE.DataUtils.toHalfFloat;
  const width = 96;
  const height = 48;
  const data = new Float32Array(width * height * 4);
  const bounce = [ground.r, ground.g, ground.b].map((c, i) => (c / Math.PI) * ([air.sun.r, air.sun.g, air.sun.b][i] * sun.y + [air.sky.r, air.sky.g, air.sky.b][i]));
  for (let y = 0; y < height; y += 1) {
    const lat = ((y + 0.5) / height - 0.5) * Math.PI;
    for (let x = 0; x < width; x += 1) {
      const lon = ((x + 0.5) / width - 0.5) * Math.PI * 2;
      const dy = Math.sin(lat);
      const dx = Math.cos(lat) * Math.cos(lon);
      const dz = Math.cos(lat) * Math.sin(lon);
      const sky = air.look(dx, Math.max(dy, 0.01), dz);
      const down = THREE.MathUtils.smoothstep(-dy, 0, 0.09);
      for (let c = 0; c < 3; c += 1) data[(y * width + x) * 4 + c] = sky[c] * (1 - down) + bounce[c] * down;
      data[(y * width + x) * 4 + 3] = 1;
    }
  }
  const picture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  picture.mapping = THREE.EquirectangularReflectionMapping;
  picture.colorSpace = THREE.LinearSRGBColorSpace;
  picture.minFilter = picture.magFilter = THREE.NearestFilter;
  picture.needsUpdate = true;
  const pmrem = new THREE.PMREMGenerator(gl);
  const target = pmrem.fromEquirectangular(picture);
  pmrem.dispose();
  picture.dispose();
  // The same picture as a plain texture, for the reflections in the sea.
  const sky = new THREE.DataTexture(Uint16Array.from(data, (v) => half(Math.min(v, 60000))), width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  sky.wrapS = THREE.RepeatWrapping;
  sky.minFilter = sky.magFilter = THREE.LinearFilter;
  sky.needsUpdate = true;
  return { texture: target.texture, sky, dispose: () => { target.dispose(); sky.dispose(); } };
}

// ---------- cameras ----------

type ShotId = 'arrival' | 'boardWide' | 'boardClose' | 'retract' | 'engines' | 'padWide' | 'chase' | 'side' | 'lookBack' | 'nose' | 'limb' | 'staging';

function shotAt(story: number): ShotId {
  if (story < LAUNCH_STORY.boarding) return 'arrival';
  if (story < 8.3) return 'boardWide';
  if (story < LAUNCH_STORY.armRetract) return 'boardClose';
  if (story < LAUNCH_STORY.countdown) return 'retract';
  if (story < 17.3) return 'engines';
  if (story < 24.5) return 'padWide';
  if (story < 30.2) return 'chase';
  if (story < 35.2) return 'side';
  if (story < 41) return 'lookBack';
  if (story < 45.4) return 'nose';
  if (story < 47) return 'limb';
  return 'staging';
}

const SHOT_FOV: Record<ShotId, number> = {
  arrival: 34, boardWide: 30, boardClose: 27, retract: 30, engines: 30, padWide: 26, chase: 42, side: 40, lookBack: 46, nose: 46, limb: 50, staging: 44,
};

// Half-width of the box that throws shadows, in metres. Close shots use a small box, so the
// shadows of handrails stay sharp; its centre follows what the camera looks at.
const SHOT_SHADOW: Partial<Record<ShotId, number>> = { boardWide: 34, boardClose: 24, retract: 90, engines: 90 };

const HATCH_Y = DECK_Y + STACK.hatchY;
const BASE_FOV = 42;
const DEG = Math.PI / 180;

// ---------- the launch ----------

export function LaunchSite({ active, siteId, reducedMotion, globe, weather }: {
  active: boolean; siteId: LaunchSiteId; reducedMotion: boolean; globe: THREE.Texture; weather: THREE.Texture;
}) {
  const root = useRef<THREE.Group>(null);
  const site = useRef<THREE.Group>(null);
  const pad = useRef<THREE.Group>(null);
  const rocket = useRef<THREE.Group>(null);
  const sunLight = useRef<THREE.DirectionalLight>(null);
  const dome = useRef<THREE.Mesh>(null);
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const small = useSmallScreen();
  const { maps, done } = useLaunchMaps(siteId);
  const place = launchSiteById(siteId);
  const look = LAUNCH_LOOKS[siteId];
  const turn = (place.flight - look.heading) * DEG;

  // The sky of this site at this hour, and the light it throws.
  const { sun, air, padSun } = useMemo(() => {
    const direction = sunVector(look.sun.bearing, look.sun.elevation, place.flight);
    return { sun: direction, air: createAir(direction, look.haze), padSun: direction.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -turn) };
  }, [look, place, turn]);
  const environment = useMemo(() => createEnvironment(gl, air, sun, new THREE.Color(...look.lawn).multiplyScalar(1.6)), [gl, air, sun, look]);
  const noise = useMemo(() => createNoiseTexture(small ? 256 : 512), [small]);
  const clouds = useMemo(() => createCloudTexture(small ? 256 : 512), [small]);
  const canopy = useMemo(() => createCanopyTexture(small ? 256 : 512, look.plants.kind), [small, look]);
  const plan = useMemo(() => createPlanTexture(small ? 1024 : 2048, { clearing: look.clearing, sun: padSun, road: [[-34, 250], [-44, 330], [-44, 1100]], shadows: PAD_SHADOWS }), [small, look, padSun]);

  const flight = useMemo(() => createFlightState(), []);
  const story = useMemo<Signal>(() => ({ current: 0 }), []);
  const altitude = useMemo<Signal>(() => ({ current: 0 }), []);
  const nozzle = useMemo(() => new THREE.Vector3(), []);
  const down = useMemo(() => new THREE.Vector3(), []);
  const goal = useMemo(() => new THREE.Vector3(), []);
  const aim = useMemo(() => new THREE.Vector3(), []);
  const centre = useMemo(() => new THREE.Vector3(), []);
  const tip = useMemo(() => new THREE.Vector3(), []);
  const axisZ = useMemo(() => new THREE.Vector3(0, 0, 1), []);
  const axisY = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const roll = useMemo(() => new THREE.Quaternion(), []);
  const sunInSpace = useMemo(() => new THREE.Color(...SUN_ABOVE), []);
  const shot = useRef<ShotId | ''>('');
  const held = useRef(-1);
  const fovSet = useRef(false);

  const world = useMemo(() => createWorld(small ? 'low' : 'high'), [small]);
  useEffect(() => () => world.dispose(), [world]);
  useEffect(() => () => environment.dispose(), [environment]);
  useEffect(() => () => { noise.dispose(); clouds.dispose(); }, [noise, clouds]);
  useEffect(() => () => canopy.dispose(), [canopy]);
  useEffect(() => () => plan.dispose(), [plan]);
  useEffect(() => {
    const u = world.uniforms;
    for (const [name, uniform] of Object.entries(airUniforms(sun, air))) (u as Record<string, THREE.IUniform>)[name].value = uniform.value;
    u.uSkyMap.value = environment.sky;
    u.uSunLight.value = air.sun;
    u.uSkyLight.value = air.sky;
    u.uNoise.value = noise;
    u.uCanopy.value = canopy;
    u.uClouds.value = clouds;
    noise.anisotropy = 4;
    padNoise.value = noise;
    plan.anisotropy = small ? 4 : 8;
    u.uPlan.value = plan;
    u.uGlobe.value = globe;
    u.uWeather.value = weather;
    u.uPad.value.set(place.lat * DEG, place.lon * DEG);
    u.uFlight.value.set(Math.sin(place.flight * DEG), Math.cos(place.flight * DEG));
    u.uTurn.value.set(Math.cos(turn), Math.sin(turn));
    u.uSpans.value.set(MAP_SPANS.near, MAP_SPANS.mid, MAP_SPANS.region, MAP_SPANS.height);
    u.uPlants.value.set(look.plants.height, look.plants.tile, look.plants.lone, 0);
    u.uLawn.value.setRGB(...look.lawn);
    u.uSoil.value.setRGB(...look.soil);
    u.uClearing.value = look.clearing;
    u.uCloudiness.value.set(look.clouds, 0, look.wind);
    if (maps) {
      u.uNear.value = maps.near;
      u.uMid.value = maps.mid;
      u.uRegion.value = maps.region;
      u.uCover.value = maps.cover;
      u.uHeight.value = maps.height;
      u.uPeaks.value = maps.peaks;
      u.uPadElevation.value = maps.padElevation;
      u.uRelief.value = maps.relief;
      u.uSkyline.value = maps.skyline;
    }
  }, [world, sun, air, environment, noise, clouds, canopy, plan, globe, weather, place, look, turn, maps, small]);
  useEffect(() => { approachLive.mapsReady = done; return () => { approachLive.mapsReady = false; }; }, [done]);
  useEffect(() => {
    const light = sunLight.current;
    if (!light) return;
    light.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
    light.shadow.map?.dispose();
    light.shadow.map = null;
    light.shadow.camera.near = 20;
    light.shadow.camera.far = 900;
    light.shadow.bias = -0.0005;
  }, [small]);
  // The sky lights every model of this scene, and nothing in the scenes after it.
  useEffect(() => () => { if (scene.environment === environment.texture) { scene.environment = null; gl.toneMappingExposure = 1; } }, [gl, scene, environment]);

  useFrame(({ camera, clock, size }, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const cam = camera as THREE.PerspectiveCamera;
    const on = active && approachLive.segment === 'earth';
    if (root.current) root.current.visible = on;
    if (!on) {
      flight.core = 0; flight.boosters = 0; flight.upper = 0;
      if (scene.environment === environment.texture) { scene.environment = null; gl.toneMappingExposure = 1; }
      if (fovSet.current) { cam.fov = BASE_FOV; cam.updateProjectionMatrix(); fovSet.current = false; }
      shot.current = '';
      return;
    }
    // A held moment (development) is reached by running the last seconds before it, so smoke,
    // trail and staging look as they would in play.
    if (launchHold !== null && done) held.current = Math.min(launchHold, held.current < 0 ? Math.max(0, launchHold - 3.5) : held.current + 0.05);
    const s = launchHold !== null ? Math.max(0, held.current) : storyFromProgress(approachLive.launchProgress, reducedMotion);
    if (launchHold !== null && held.current >= launchHold) (window as unknown as { launchHeld?: boolean }).launchHeld = true;
    const sample = launchSample(s);
    Object.assign(launchLive, sample);
    story.current = s;
    const alt = sample.altitudeKm * 1000;
    const range = sample.downrangeKm * 1000;
    altitude.current = alt;

    // Engines. The core starts first and runs to cutoff; the boosters light at T−0.
    const ramp = (from: number, seconds: number) => THREE.MathUtils.clamp((s - from) / seconds, 0, 1);
    flight.core = s < STORY_AT.meco ? ramp(STORY_AT.engineStart, 1.3) : 1 - ramp(STORY_AT.meco, 0.35);
    flight.boosters = s < LAUNCH_STORY.liftoff ? 0 : s < STORY_AT.boosterSep ? 1 - 0.55 * ramp(STORY_AT.boosterSep - 1.2, 1.2) : 0.45 * (1 - ramp(STORY_AT.boosterSep, 0.9));
    flight.upper = ramp(STORY_AT.stageSep + 0.9, 0.5);
    if (reducedMotion) { flight.core = Math.min(flight.core, 0.6); flight.boosters = Math.min(flight.boosters, 0.6); }
    flight.sinceBoosterSep = s - STORY_AT.boosterSep;
    flight.sinceAbortJettison = s - STORY_AT.abortJettison;
    flight.sinceStageSep = s - STORY_AT.stageSep;
    flight.spread = 1 + Math.min(3.6, alt / 14000);
    flight.clipY = -alt - (DECK_Y - MOUND_Y) - 6; // the flames end in the flame trench

    // The rocket stays near the origin; the ground moves away under it.
    site.current?.position.set(-range, -DECK_Y - alt, 0);
    site.current?.updateMatrixWorld();
    if (site.current) site.current.visible = alt < 60000;
    if (pad.current) pad.current.visible = alt < 16000;
    if (rocket.current) {
      // Pitch over along the flight. On the pad the rocket stands turned with the tower; once clear
      // of it, it rolls onto its course.
      rocket.current.quaternion.setFromAxisAngle(axisZ, -sample.pitch);
      roll.setFromAxisAngle(axisY, THREE.MathUtils.lerp(turn, -1.2, THREE.MathUtils.smoothstep(sample.met, 9, 34)));
      rocket.current.quaternion.multiply(roll);
      rocket.current.updateMatrixWorld();
    }
    const sin = Math.sin(sample.pitch);
    const cos = Math.cos(sample.pitch);
    centre.set(sin * 49, cos * 49, 0);
    tip.set(sin * 90, cos * 90, 0);

    // Smoke works in the site's frame: where the nozzles are relative to the ground.
    if (site.current) {
      nozzle.set(-sin * 4, -cos * 4, 0).sub(site.current.position);
      down.set(-sin, -cos, 0);
    }

    // Cameras. Shots before liftoff are fixed to the pad; later ones travel with the rocket.
    const id = shotAt(s);
    const cut = shot.current !== id;
    shot.current = id;
    const aspect = size.width / size.height;
    const narrow = Math.max(1, 0.82 / aspect); // step back on tall screens so the subject still fits
    const fov = SHOT_FOV[id];
    if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
    fovSet.current = true;
    const siteY = -DECK_Y - alt;
    const bright = sun.z < 0 ? -1 : 1; // in flight the camera stays on the sunlit side
    let smooth = 0;
    // Positions in the pad's frame, turned into the flight frame.
    const fromPad = (target: THREE.Vector3, x: number, y: number, z: number, orbit = 0) => {
      const a = turn - orbit * DEG;
      const c = Math.cos(a);
      const n = Math.sin(a);
      return target.set(x * c + z * n, y + siteY, z * c - x * n);
    };
    if (id === 'arrival') {
      const k = THREE.MathUtils.smootherstep(s, -1.5, LAUNCH_STORY.boarding + 1.2);
      const [a, b] = look.arrival;
      fromPad(goal, THREE.MathUtils.lerp(a[0], b[0], k) * narrow, THREE.MathUtils.lerp(a[1], b[1], k), THREE.MathUtils.lerp(a[2], b[2], k) * narrow);
      fromPad(aim, 0, 62, -8);
    } else if (id === 'boardWide') {
      const k = (s - LAUNCH_STORY.boarding) / 3.3;
      fromPad(goal, (37 - k * 5) * narrow, HATCH_Y + 5.5, -18 + k * 2);
      fromPad(aim, 0, HATCH_Y + 0.4, -12.5);
    } else if (id === 'boardClose') {
      const k = (s - 8.3) / (LAUNCH_STORY.armRetract - 8.3);
      fromPad(goal, (13.5 - k * 1.5) * narrow, HATCH_Y + 1.5, -21.5 + k * 1.5);
      fromPad(aim, -0.4, HATCH_Y + 0.5, -9.5);
    } else if (id === 'retract') {
      const k = (s - LAUNCH_STORY.armRetract) / (LAUNCH_STORY.countdown - LAUNCH_STORY.armRetract);
      fromPad(goal, (104 - k * 6) * narrow, HATCH_Y - 8, 82 * narrow, look.orbit);
      fromPad(aim, 5, HATCH_Y - 15, -12, look.orbit);
    } else if (id === 'engines') {
      const k = (s - LAUNCH_STORY.countdown) / (17.3 - LAUNCH_STORY.countdown);
      fromPad(goal, (78 - k * 5) * narrow, 34, 112 * narrow, look.orbit);
      fromPad(aim, 0, DECK_Y + 9, 0);
    } else if (id === 'padWide') {
      fromPad(goal, look.ground[0] * narrow, look.ground[1], look.ground[2] * narrow);
      goal.x -= range;
      if (!reducedMotion && flight.boosters > 0.5 && alt < 400) {
        const shake = 0.45 * (1 - alt / 400);
        goal.x += Math.sin(s * 47) * shake;
        goal.y += Math.sin(s * 31) * shake;
      }
      // Hold the whole stack in frame, then follow it up off the pad.
      aim.set(0, 46 - Math.min(alt, 30) * 0.5, 0);
    } else if (id === 'chase') {
      // Behind the rocket, or ahead of it looking back, whichever shows more of the coast.
      const k = 1 + alt / 14000;
      const way = look.chase === 'back' ? -1 : 1;
      goal.set(centre.x - 150 * k * way, centre.y + 26 * k, 82 * k * narrow * bright);
      aim.set(centre.x + 12 * k * way, centre.y - 8 * k, 0);
      smooth = 3;
    } else if (id === 'side') {
      const k = 1 + alt / 22000;
      goal.set(centre.x + 36 * k, centre.y + 16 * k, 215 * k * narrow * bright);
      aim.set(centre.x - 4 * k, centre.y - 4 * k, 0);
      smooth = 3;
    } else if (id === 'lookBack') {
      // Ahead of the rocket and above it, looking back at the coast it left.
      const k = 1 + alt / 70000;
      goal.set(centre.x + 118 * k, centre.y + 78 * k, 92 * k * narrow * bright);
      aim.set(centre.x - 30, centre.y - 26, -6 * bright);
      smooth = 2.5;
    } else if (id === 'nose') {
      goal.set(tip.x + 34, tip.y + 34, 58 * narrow * bright);
      aim.set(tip.x - 14, tip.y - 6, 0);
      smooth = 4;
    } else if (id === 'limb') {
      goal.set(centre.x - 210, centre.y + 74, 270 * narrow * bright);
      aim.set(centre.x + 80, centre.y - 26, 0);
      smooth = 3;
    } else {
      goal.set(sin * 70 - 30, cos * 70 + 46, 150 * narrow * bright);
      aim.set(sin * 62, cos * 62 - 4, 0);
      smooth = 3;
    }
    if (cut || smooth === 0 || reducedMotion) cam.position.copy(goal);
    else cam.position.lerp(goal, 1 - Math.exp(-delta * smooth));
    cam.lookAt(aim);

    // The sky dome follows the camera; the shader knows the camera's height and map position.
    if (dome.current) dome.current.position.copy(cam.position);
    const camAlt = Math.max(1.5, cam.position.y + DECK_Y + alt);
    const u = world.uniforms;
    u.uAlt.value = camAlt;
    u.uCam.value.set(cam.position.x + range, cam.position.z);
    u.uTime.value = clock.getElapsedTime();
    u.uPixel.value = (fov * DEG) / gl.domElement.height;
    const fire = Math.max(flight.boosters, flight.core * 0.12);
    u.uFlash.value.set(fire * 5.5 * Math.exp(-alt / 260), nozzle.x, 30 + alt, nozzle.z);

    // Light on the models: the sky fades as the air thins, and the sun loses its low, warm colour.
    const thin = 1 - Math.exp(-camAlt / 8500);
    flight.sky = 1 - thin;
    gl.toneMappingExposure = THREE.MathUtils.lerp(look.exposure, 1, thin);
    scene.environment = environment.texture;
    scene.environmentIntensity = 0.42 + 0.58 * (1 - thin); // in space, the bright Earth below
    const light = sunLight.current;
    if (light) {
      light.color.copy(air.sun).lerp(sunInSpace, thin);
      const half = SHOT_SHADOW[id] ?? 165;
      const near = half < 100;
      if (near) light.target.position.copy(aim); else light.target.position.set(0, siteY + 70 + alt * (alt < 400 ? 0.5 : 1), 0);
      light.position.copy(light.target.position).addScaledVector(sun, 430);
      const box = light.shadow.camera;
      if (box.right !== half) { box.left = -half; box.right = half; box.top = half; box.bottom = -half; box.updateProjectionMatrix(); }
      light.shadow.normalBias = near ? 0.06 : 0.4;
      light.target.updateMatrixWorld();
    }
    world.renderSky(gl, cam);
  });

  return (
    <group ref={root} visible={false}>
      {/* Drawn after the models, so that nothing is worked out for the ground they hide. */}
      <mesh ref={dome} geometry={world.geometry} material={world.ground} frustumCulled={false} renderOrder={1} />
      <directionalLight ref={sunLight} intensity={1} castShadow />
      <group ref={site}>
        <group ref={pad} rotation={[0, turn, 0]}><LaunchPad story={story} siteId={siteId} small={small} /></group>
        <LaunchSmoke nozzle={nozzle} down={down} flight={flight} altitude={altitude} story={story} small={small} turn={turn} sun={sun} sunLight={air.sun} skyLight={air.sky} />
      </group>
      <group ref={rocket}>
        <LaunchVehicle flight={flight} hot={!small} />
      </group>
    </group>
  );
}
