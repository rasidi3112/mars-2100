import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useSmallScreen } from './earthData';
import { MARS_AIR_GLSL, MARS_RADIUS, createMarsAir, marsAirUniforms } from './marsAir';
import { loadGlobe } from './marsData';
import { MARS_COLOUR_GLSL } from './marsGround';
import { MARS_TONE_GLSL } from './marsLook';

// Mars as a whole planet, for the approach and the choice of a landing site. It is made of the same
// things as the ground the landing ends on: brightness from the Viking mosaic, relief measured by
// MOLA at its true height, the same colour of dust, and the same air around it, seen from outside
// as a thin bright line.

const surfaceVertex = (steps: number) => /* glsl */ `
  varying vec2 vUv; varying vec3 vUp; varying vec3 vEast; varying vec3 vNorth;
  varying vec3 vGlow; varying vec3 vClear; varying vec3 vSun; varying float vDay;
  uniform vec3 uCentre; uniform float uMetres;
  ${MARS_AIR_GLSL}
  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vUp = normalize(mat3(modelMatrix) * normal);
    vEast = normalize(mat3(modelMatrix) * cross(vec3(0.0, 1.0, 0.0), normal) + vec3(1e-6));
    vNorth = cross(vUp, vEast);
    vec3 ray = (world.xyz - cameraPosition) * uMetres;
    float far = length(ray);
    ray /= far;
    vec2 span = insideAir(ray);
    vec3 once; vec3 rest;
    if (span.y > span.x) marsAirlight(ray, span.x, max(min(far, span.y), span.x + 1.0), ${steps}, once, rest, vClear);
    else { once = vec3(0.0); rest = vec3(0.0); vClear = vec3(1.0); }
    vGlow = once * dustPhase(dot(ray, uSunDir)) + rest;
    float high = dot(vUp, uSunDir);
    vSun = sunThroughAir(0.0, high) * uSunTop;
    vDay = dayness(high) / dayness(uGlowSun);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const surfaceFragment = /* glsl */ `
  varying vec2 vUv; varying vec3 vUp; varying vec3 vEast; varying vec3 vNorth;
  varying vec3 vGlow; varying vec3 vClear; varying vec3 vSun; varying float vDay;
  uniform sampler2D uColour; uniform sampler2D uRelief; uniform vec3 uSunDir; uniform vec3 uSkyLight; uniform float uExposure;
  ${MARS_COLOUR_GLSL}
  void main() {
    vec3 m = texture2D(uColour, vUv).rgb;
    // The mosaic was evened out for the eye. This curve gives back the range measured by the Thermal
    // Emission Spectrometer: a tenth of the light in Syrtis Major, a third in Arabia and Tharsis.
    float tone = dot(m, vec3(0.55, 0.30, 0.15));
    float red = mix(0.112, 0.335, smoothstep(0.25, 0.50, tone)) + max(tone - 0.50, 0.0) * 0.2;
    vec3 ground = marsColour(red);
    // Frost at the poles: bright on the map, and almost without colour.
    float frost = smoothstep(0.80, 0.95, m.b / max(m.r, 1e-3)) * smoothstep(0.40, 0.56, tone) * smoothstep(0.30, 0.36, abs(vUv.y - 0.5));
    ground = mix(ground, vec3(0.90, 0.85, 0.80) * (red + max(tone - 0.40, 0.0)), frost);
    // The relief map holds slopes four times too steep; here they are as measured.
    vec3 n = texture2D(uRelief, vUv).xyz * 2.0 - 1.0;
    vec2 slope = n.xy / max(n.z, 0.05) * 0.25;
    vec3 normal = normalize(normalize(vUp) + vEast * slope.x + vNorth * slope.y);
    vec3 light = vSun * max(dot(normal, uSunDir), 0.0) + uSkyLight * vDay;
    vec3 colour = ground * light * 0.31831 * vClear + vGlow;
    gl_FragColor = vec4(${MARS_TONE_GLSL}(colour * uExposure), 1.0);
    #include <colorspace_fragment>
  }
`;

const airVertex = /* glsl */ `
  varying vec3 vWorld;
  void main() { vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xyz; gl_Position = projectionMatrix * viewMatrix * world; }
`;
const airFragment = (steps: number) => /* glsl */ `
  varying vec3 vWorld; uniform float uExposure;
  ${MARS_AIR_GLSL}
  void main() {
    vec3 ray = normalize(vWorld - cameraPosition);
    vec2 span = insideAir(ray);
    float b = (MARS_R + uHigh) * dot(ray, uUp);
    float c = uHigh * (2.0 * MARS_R + uHigh);
    if (span.y <= span.x || (b < 0.0 && b * b > c)) discard; // empty space, or the ground
    vec3 once; vec3 rest; vec3 clear;
    marsAirlight(ray, span.x, span.y, ${steps}, once, rest, clear);
    vec3 colour = once * dustPhase(dot(ray, uSunDir)) + rest;
    gl_FragColor = vec4(${MARS_TONE_GLSL}(colour * uExposure), 1.0 - clear.g);
    #include <colorspace_fragment>
  }
`;

// Half of the light that dust scatters goes on almost straight ahead. Seen from far away it still
// belongs to the picture of the ground, so the haze over the globe counts for half its depth.
const DUST = 0.22;
const TOP = 1 + 130000 / MARS_RADIUS;

export function MarsGlobe({ radius, sun, exposure = 1.95 }: { radius: number; sun: THREE.Vector3; exposure?: number }) {
  const gl = useThree((state) => state.gl);
  const small = useSmallScreen();
  const [maps, setMaps] = useState<{ color: THREE.Texture; relief: THREE.Texture } | null>(null);
  useEffect(() => {
    let live = true;
    loadGlobe(gl, small).then((got) => { if (live) setMaps(got); }).catch(() => { /* a plain globe stays in place */ });
    return () => { live = false; };
  }, [gl, small]);
  const { surface, air, uniforms } = useMemo(() => {
    // The light scattered more than once is worked out for a Sun halfway up, then follows the day.
    const above = createMarsAir(new THREE.Vector3(Math.SQRT1_2, Math.SQRT1_2, 0), DUST);
    const plain = (v: number[]) => { const t = new THREE.DataTexture(new Uint8Array(v), 1, 1, THREE.RGBAFormat); t.needsUpdate = true; return t; };
    const shared = {
      ...marsAirUniforms(sun, above), uGlowSun: { value: Math.SQRT1_2 },
      uCentre: { value: new THREE.Vector3() }, uMetres: { value: MARS_RADIUS / radius }, uSkyLight: { value: above.sky.clone() }, uExposure: { value: exposure },
      uColour: { value: plain([176, 122, 86, 255]) as THREE.Texture }, uRelief: { value: plain([128, 128, 255, 255]) as THREE.Texture },
    };
    return {
      uniforms: shared,
      surface: new THREE.ShaderMaterial({ vertexShader: surfaceVertex(small ? 7 : 10), fragmentShader: surfaceFragment, uniforms: shared }),
      air: new THREE.ShaderMaterial({ vertexShader: airVertex, fragmentShader: airFragment(small ? 10 : 16), uniforms: shared, side: THREE.BackSide, transparent: true, premultipliedAlpha: true, depthWrite: false }),
    };
  }, [sun, radius, exposure, small]);
  useEffect(() => () => { surface.dispose(); air.dispose(); }, [surface, air]);
  useEffect(() => { if (maps) { uniforms.uColour.value = maps.color; uniforms.uRelief.value = maps.relief; } }, [maps, uniforms]);
  const ball = useRef<THREE.Mesh>(null);
  const v = useMemo(() => ({ away: new THREE.Vector3(), scale: new THREE.Vector3() }), []);
  // Where the camera is, seen from the centre of the planet, in metres.
  const place = (camera: THREE.Camera) => {
    if (!ball.current) return;
    ball.current.getWorldPosition(uniforms.uCentre.value);
    uniforms.uMetres.value = MARS_RADIUS / (radius * ball.current.getWorldScale(v.scale).x);
    v.away.setFromMatrixPosition(camera.matrixWorld).sub(uniforms.uCentre.value);
    const far = v.away.length();
    uniforms.uUp.value.copy(v.away).multiplyScalar(1 / Math.max(far, 1e-6));
    uniforms.uHigh.value = Math.max(far * uniforms.uMetres.value - MARS_RADIUS, 10);
  };
  useFrame(({ camera }) => place(camera));
  return (
    <group>
      <mesh ref={ball} material={surface} onBeforeRender={(_, __, camera) => place(camera)}>
        <sphereGeometry args={[radius, small ? 160 : 288, small ? 112 : 200]} />
      </mesh>
      <mesh material={air} scale={TOP} renderOrder={2}>
        <sphereGeometry args={[radius, 128, 96]} />
      </mesh>
    </group>
  );
}
