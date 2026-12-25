import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { MARS_AIR_GLSL, MARS_SUN, createMarsAir, followCamera, marsAirUniforms, type MarsAir, type MarsAirUniforms } from './marsAir';
import type { Signal } from './entryVehicle';

// The sky, the Sun and the light on everything, worked out together from the dust in the air.

const skyVertex = /* glsl */ `
  varying vec3 vRay;
  void main() {
    // Directions to the corners of the view. Read straight from the projection: its inverse has no
    // digits left when the near plane is at 12 cm and the far one behind the horizon of Mars.
    vec2 p = (position.xy + vec2(projectionMatrix[2][0], projectionMatrix[2][1])) / vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
    vRay = transpose(mat3(viewMatrix)) * vec3(p, -1.0);
    gl_Position = vec4(position.xy, 1.0, 1.0);
  }
`;

const skyFragment = (steps: number) => /* glsl */ `
  varying vec3 vRay;
  uniform float uDisc;
  ${MARS_AIR_GLSL}
  float speckle(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
  void main() {
    vec3 ray = normalize(vRay);
    // Rays below the horizon meet the ground, which is drawn over them. Where the land lies a little
    // lower than the landing point some of them show after all: they get the haze of the horizon.
    float dip = -sqrt(max(uHigh, 0.0) * (2.0 * MARS_R + uHigh)) / (MARS_R + uHigh);
    float rise = dot(ray, uUp);
    if (rise < dip) ray = normalize(ray + uUp * (dip - rise));
    vec2 span = insideAir(ray);
    vec3 colour = vec3(0.0);
    vec3 clear = vec3(1.0);
    float mu = dot(ray, uSunDir);
    if (span.y > span.x) {
      vec3 once; vec3 rest;
      marsAirlight(ray, span.x, span.y, ${steps}, once, rest, clear);
      colour = once * dustPhase(mu) + rest;
    }
    // The Sun is a third smaller than from Earth: 0.35 degrees across. The camera adds a soft glare.
    float off = acos(clamp(mu, -1.0, 1.0));
    float face = smoothstep(0.00325, 0.00275, off);
    float glare = 0.9 * exp(-off * 130.0) + 0.055 * exp(-off * 17.0);
    colour += clear * (face * 46.0 + glare) * uDisc;
    // Half a step of noise keeps the smooth sky free of bands.
    colour += (speckle(gl_FragCoord.xy) - 0.5) * 0.004 * (0.25 + colour);
    gl_FragColor = vec4(max(colour, 0.0), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface MarsLight {
  uniforms: MarsAirUniforms;
  sunDirection: THREE.Vector3;
  clear: MarsAir;
  storm: MarsAir;
  // Light right now, between clear and storm. The direct part also fades in the shadow of the planet.
  sun: THREE.Color;
  sky: THREE.Color;
}

const STORM_DEPTH = 3.4; // optical depth of a regional storm; Opportunity met 10.8 in 2018

export function useMarsLight(direction: THREE.Vector3, dust: number): MarsLight {
  return useMemo(() => {
    const clear = createMarsAir(direction, dust);
    const storm = createMarsAir(direction, STORM_DEPTH);
    return { uniforms: marsAirUniforms(direction, clear), sunDirection: direction, clear, storm, sun: clear.sun.clone(), sky: clear.sky.clone() };
  }, [direction, dust]);
}

export function MarsSky({ light, storm, small, disc = 1 }: { light: MarsLight; storm: number; small: boolean; disc?: number }) {
  const amount = useRef(storm);
  const material = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: skyVertex, fragmentShader: skyFragment(small ? 10 : 18), depthWrite: false, fog: false, uniforms: { ...light.uniforms, uDisc: { value: disc } },
  }), [light, small, disc]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame(({ camera }, delta) => {
    amount.current = THREE.MathUtils.damp(amount.current, storm, 0.55, delta);
    const k = amount.current;
    const u = light.uniforms;
    // Dust multiplies, so mix the depths on a logarithmic scale.
    u.uDust.value = Math.exp(Math.log(light.clear.depth) * (1 - k) + Math.log(light.storm.depth) * k);
    u.uGlowLow.value.lerpVectors(light.clear.glowLow, light.storm.glowLow, k);
    u.uGlowHigh.value.lerpVectors(light.clear.glowHigh, light.storm.glowHigh, k);
    const direct = Math.exp(Math.log(Math.max(light.clear.sun.g, 1e-3)) * (1 - k) + Math.log(Math.max(light.storm.sun.g, 1e-3)) * k) / Math.max(light.clear.sun.g, 1e-3);
    light.sun.copy(light.clear.sun).multiplyScalar(direct);
    light.sky.lerpColors(light.clear.sky, light.storm.sky, k);
    followCamera(u, camera.position);
  }, -1);
  return (
    <mesh material={material} frustumCulled={false} renderOrder={20}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3]} />
      </bufferGeometry>
    </mesh>
  );
}

// Reflections and soft light for everything that is not the ground: a small picture of the sky above
// and the sunlit soil below.
export function useMarsSurroundings(light: MarsLight, ground: THREE.Color) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  // Made and thrown away together with the effect: a picture on the graphics card does not survive
  // being disposed of, unlike a mesh.
  useEffect(() => {
    const width = 64;
    const height = 32;
    const data = new Float32Array(width * height * 4);
    const lit = [0, 1, 2].map((k) => (ground.toArray()[k] * (light.clear.sun.toArray()[k] * light.sunDirection.y + light.clear.sky.toArray()[k])) / Math.PI);
    for (let y = 0; y < height; y += 1) {
      const up = Math.cos(((height - 0.5 - y) / height) * Math.PI);
      const flat = Math.sqrt(1 - up * up);
      for (let x = 0; x < width; x += 1) {
        // Same way round as three's equirectangular maps.
        const a = ((x + 0.5) / width - 0.5) * Math.PI * 2;
        const c = up > 0 ? light.clear.look(Math.cos(a) * flat, up, Math.sin(a) * flat) : lit;
        const i = (y * width + x) * 4;
        for (let k = 0; k < 3; k += 1) data[i + k] = Math.min(c[k], 9);
        data[i + 3] = 1;
      }
    }
    const picture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
    picture.mapping = THREE.EquirectangularReflectionMapping;
    picture.minFilter = picture.magFilter = THREE.NearestFilter;
    picture.needsUpdate = true;
    const maker = new THREE.PMREMGenerator(gl);
    const target = maker.fromEquirectangular(picture);
    maker.dispose();
    picture.dispose();
    scene.environment = target.texture;
    return () => { scene.environment = null; target.dispose(); };
  }, [gl, scene, light, ground]);
  // A storm dims the sky's share on the machines too; from space only the planet lights them.
  useFrame(() => { scene.environmentIntensity = Math.max(0.25, light.sky.g / Math.max(light.clear.sky.g, 1e-3)); });
}

export function MarsSunLight({ light, focus, reach, shadows, small, fade }: { light: MarsLight; focus: THREE.Vector3; reach: Signal; shadows: boolean; small: boolean; fade: Signal }) {
  const sun = useRef<THREE.DirectionalLight>(null);
  const aim = useMemo(() => new THREE.Object3D(), []);
  const last = useRef(0);
  const above = useMemo(() => new THREE.Color(...MARS_SUN), []);
  useFrame(() => {
    const lamp = sun.current;
    if (!lamp) return;
    // High up there is no dust in between: the light turns white and strong.
    lamp.color.lerpColors(light.sun, above, fade.current);
    const r = reach.current;
    // Hundreds of kilometres out the graphics card counts in steps of centimetres, too coarse for
    // shadows on the craft; there it goes without.
    lamp.shadow.intensity = 1 - THREE.MathUtils.smoothstep(focus.length(), 25000, 90000);
    aim.position.copy(focus);
    aim.updateMatrixWorld();
    lamp.position.copy(focus).addScaledVector(light.sunDirection, r * 2.6);
    if (last.current !== r) {
      last.current = r;
      const cam = lamp.shadow.camera;
      cam.left = cam.bottom = -r;
      cam.right = cam.top = r;
      cam.near = r * 0.2;
      cam.far = r * 5.2;
      cam.updateProjectionMatrix();
      lamp.shadow.normalBias = r * 0.0009;
    }
  });
  return (
    <>
      <primitive object={aim} />
      <directionalLight ref={sun} target={aim} intensity={1} castShadow={shadows} shadow-mapSize-width={small ? 1024 : 2048} shadow-mapSize-height={small ? 1024 : 2048} shadow-bias={-0.0004} />
    </>
  );
}
