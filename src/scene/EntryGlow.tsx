import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { NOISE_GLSL } from './glsl';
import { SHELL_RADIUS, SHIELD_DEPTH, type Signal } from './entryVehicle';

// The gas around the capsule at its hottest. Squeezed in front of the shield, the thin air of Mars
// (95 % carbon dioxide) reaches several thousand degrees and shines; carbon and nitrogen freed there
// (CN and C2) give it a violet-pink tint. It streams round the edge, closes behind the shell and
// trails away as a fading wake, together with glowing crumbs of the charring shield.
//
// MODELLED: nobody has filmed a Mars entry from outside. Shape and colour follow what is known of
// the gas; the brightness follows speed and density of the real flight. Light is added to the
// picture as it stands, so these colours are screen colours and skip the tone curve.

const vertex = /* glsl */ `
  varying vec3 vP; varying vec3 vN; varying vec3 vV; varying vec2 vUv;
  void main() {
    vP = position; vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const wakeFragment = /* glsl */ `
  varying vec3 vP; varying vec3 vN; varying vec3 vV; varying vec2 vUv;
  uniform float uGlow; uniform float uTime; uniform float uSeed;
  ${NOISE_GLSL}
  void main() {
    float back = max(-vP.z, 0.0);
    float angle = atan(vP.y, vP.x);
    // Looking through the side of a hollow stream shows more of it than looking straight at it.
    float face = abs(dot(normalize(vN), normalize(vV)));
    float thick = pow(1.0 - face, 1.4) * smoothstep(0.0, 0.16, face);
    float run = back * 0.42 + uTime * 23.0;
    float strands = vnoise(vec3(cos(angle) * 5.5 + uSeed, sin(angle) * 5.5, run * 0.16)) * 0.62 + vnoise(vec3(cos(angle) * 15.0, sin(angle) * 15.0 + uSeed, run * 0.30)) * 0.38;
    float body = smoothstep(0.30, 0.86, strands);
    float fade = exp(-back * 0.062) * smoothstep(-0.9, 0.5, back);
    vec3 hot = mix(vec3(1.0, 0.60, 0.40), vec3(0.94, 0.42, 0.44), smoothstep(0.0, 8.0, back));
    hot = mix(hot, vec3(0.78, 0.20, 0.10), smoothstep(6.0, 34.0, back));
    // Thin beside the shell, brightest where the stream closes again behind it.
    float close = mix(0.30, 1.0, smoothstep(2.0, 9.0, back));
    float light = (0.10 + 1.0 * body) * thick * fade * close * uGlow;
    gl_FragColor = vec4(hot * light * 0.58, 1.0);
  }
`;

const capFragment = /* glsl */ `
  varying vec3 vP; varying vec3 vN; varying vec3 vV; varying vec2 vUv;
  uniform float uGlow; uniform float uTime;
  ${NOISE_GLSL}
  void main() {
    float r = length(vP.xy) / ${SHELL_RADIUS.toFixed(2)};
    float face = abs(dot(normalize(vN), normalize(vV)));
    float path = min(1.0 / (face + 0.16), 4.2);
    float stir = 0.82 + 0.36 * vnoise(vec3(vP.xy * 1.7, uTime * 7.0));
    vec3 c = mix(vec3(1.0, 0.70, 0.60), vec3(0.72, 0.46, 0.98), smoothstep(0.35, 1.1, r));
    float light = path * stir * smoothstep(1.16, 0.98, r) * uGlow * 0.036;
    gl_FragColor = vec4(c * light, 1.0);
  }
`;

const sparkVertex = /* glsl */ `
  attribute vec4 aSpark; // angle, start, speed, size
  uniform float uTime; uniform float uGlow;
  varying float vLight;
  void main() {
    float life = fract(uTime * aSpark.z * 0.5 + aSpark.y);
    float back = life * life * 75.0;
    float r = mix(3.15, 0.5 + 2.4 * aSpark.w, smoothstep(0.0, 11.0, back)) + 0.2 * sin(aSpark.y * 40.0 + back);
    vec3 head = vec3(cos(aSpark.x) * r, sin(aSpark.x) * r, -0.7 - back);
    vec3 tail = head + vec3(0.0, 0.0, 0.25 + back * 0.05);
    vec3 p = mix(head, tail, position.y);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vec4 on = modelViewMatrix * vec4(tail, 1.0);
    vec2 dir = normalize((on.xy - mv.xy) + vec2(1e-4, 0.0));
    if (position.y > 0.5) dir = normalize((mv.xy - (modelViewMatrix * vec4(head, 1.0)).xy) + vec2(1e-4, 0.0));
    mv.xy += vec2(-dir.y, dir.x) * position.x * (0.006 + 0.012 * aSpark.w * aSpark.w);
    vLight = (1.0 - life) * smoothstep(0.0, 0.04, life) * smoothstep(0.35, 0.95, uGlow) * (0.35 + 0.65 * aSpark.w);
    gl_Position = projectionMatrix * mv;
  }
`;

// Drawn in the frame of the stream of air: +z is the direction of flight.
export function EntryGlow({ glow, small }: { glow: Signal; small: boolean }) {
  const group = useRef<THREE.Group>(null);
  const parts = useMemo(() => {
    const ring = (points: [number, number][], segments: number) => {
      const g = new THREE.LatheGeometry(points.map(([r, z]) => new THREE.Vector2(Math.max(r, 1e-3), z)), segments);
      g.rotateX(Math.PI / 2);
      return g;
    };
    const cap: [number, number][] = [];
    for (let i = 0; i <= 14; i += 1) { const a = (i / 14) * 1.12; cap.push([SHELL_RADIUS * 1.09 * (Math.sin(a) / Math.sin(1.12)), SHIELD_DEPTH + 0.34 - (1.42 * (1 - Math.cos(a))) / (1 - Math.cos(1.12))]); }
    const stream = (grow: number): [number, number][] => [[3.38, 0.3], [3.46 * grow, -0.5], [3.42 * grow, -1.6], [3.05 * grow, -3.6], [2.45 * grow, -6.2], [1.95 * grow, -9], [1.75 * grow, -12.5], [1.95 * grow, -19], [2.5 * grow, -30], [3.2 * grow, -46], [3.9 * grow, -66]];
    const seg = small ? 40 : 72;
    const sparks = new THREE.InstancedBufferGeometry();
    sparks.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    sparks.setIndex([0, 1, 2, 0, 2, 3]);
    const count = small ? 26 : 64;
    const data = new Float32Array(count * 4);
    let seed = 91;
    const random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let i = 0; i < count; i += 1) data.set([random() * 6.283, random(), 0.7 + random() * 1.1, random()], i * 4);
    sparks.setAttribute('aSpark', new THREE.InstancedBufferAttribute(data, 4));
    sparks.instanceCount = count;
    return { cap: ring(cap, seg), outer: ring(stream(1.06), seg), inner: ring(stream(0.86), seg), sparks };
  }, [small]);
  const uniforms = useMemo(() => ({ uGlow: { value: 0 }, uTime: { value: 0 } }), []);
  const materials = useMemo(() => {
    const make = (fragmentShader: string, extra: Record<string, THREE.IUniform> = {}) => new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader, uniforms: { ...uniforms, ...extra }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    return {
      cap: make(capFragment), outer: make(wakeFragment, { uSeed: { value: 1.7 } }), inner: make(wakeFragment, { uSeed: { value: 8.3 } }),
      sparks: new THREE.ShaderMaterial({ vertexShader: sparkVertex, fragmentShader: 'varying float vLight; void main() { gl_FragColor = vec4(vec3(1.0, 0.50, 0.19) * vLight, 1.0); }', uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    };
  }, [uniforms]);
  useFrame(({ clock }) => {
    uniforms.uGlow.value = glow.current;
    uniforms.uTime.value = clock.getElapsedTime();
    if (group.current) group.current.visible = glow.current > 0.004;
  });
  return (
    <group ref={group} visible={false}>
      <mesh geometry={parts.cap} material={materials.cap} frustumCulled={false} />
      <mesh geometry={parts.inner} material={materials.inner} frustumCulled={false} />
      <mesh geometry={parts.outer} material={materials.outer} frustumCulled={false} />
      <mesh geometry={parts.sparks} material={materials.sparks} frustumCulled={false} />
    </group>
  );
}
