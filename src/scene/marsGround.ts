import * as THREE from 'three';
import { MARS_AIR_GLSL, MARS_RADIUS, type MarsAirUniforms } from './marsAir';
import { MARS_SITES, PHOTO_SPANS, WIDE_OFFSET } from './marsSites';
import type { MarsGroundData } from './marsData';

// Mars as one seamless surface. A web of rings around the landing point, 10 cm wide at its centre
// and kilometres wide far out, is bent over the real curve of the planet, so the same mesh serves
// the view from 1,600 km up and the view from beside the lander.

// Brightness in red light → colour. Measured with HiRISE's red and blue-green filters at the three
// sites: bright dust reflects 0.21 in red and 0.36 of that in blue-green, the dark floor of Jezero
// 0.10 and about half. Turned into screen colours with the CIE 1931 curves, white = bare sunlight.
export const MARS_COLOUR_GLSL = /* glsl */ `
  vec3 marsColour(float red) {
    return red * mix(vec3(0.940, 0.615, 0.400), vec3(0.913, 0.518, 0.252), smoothstep(0.085, 0.215, red));
  }
`;
export function marsColour(red: number, out = new THREE.Color()) {
  const t = Math.min(1, Math.max(0, (red - 0.085) / 0.13));
  const k = t * t * (3 - 2 * t);
  return out.setRGB(red * (0.94 - 0.027 * k), red * (0.615 - 0.097 * k), red * (0.4 - 0.148 * k));
}

export function buildGroundGeometry(height: (x: number, z: number) => number, small: boolean) {
  const around = small ? 224 : 384;
  const spread = (Math.PI * 2) / around;
  const radii = [0];
  const core = small ? 5 : 6;
  let r = core * spread * 0.5;
  while (r < Math.PI * MARS_RADIUS * 0.985) {
    radii.push(r);
    r += (r + core) * spread * (r > 6e5 ? 2.2 : r > 3e5 ? 1.5 : 1);
  }
  const rings = radii.length;
  const count = rings * (around + 1);
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const ground = new Float32Array(count * 2);
  const index = new Uint32Array((rings - 1) * around * 6);
  let n = 0;
  let w = 0;
  for (let i = 0; i < rings; i += 1) {
    const a = radii[i] / MARS_RADIUS;
    const sin = Math.sin(a);
    const cos = Math.cos(a);
    const drop = -2 * MARS_RADIUS * Math.sin(a / 2) ** 2;
    for (let j = 0; j <= around; j += 1) {
      const t = j * spread;
      const dx = Math.sin(t);
      const dz = -Math.cos(t);
      const x = radii[i] * dx;
      const z = radii[i] * dz;
      const h = height(x, z);
      position[n * 3] = (MARS_RADIUS + h) * sin * dx;
      position[n * 3 + 1] = drop + h * cos;
      position[n * 3 + 2] = (MARS_RADIUS + h) * sin * dz;
      normal[n * 3] = sin * dx;
      normal[n * 3 + 1] = cos;
      normal[n * 3 + 2] = sin * dz;
      ground[n * 2] = x;
      ground[n * 2 + 1] = z;
      if (i > 0 && j < around) {
        const p = n - around - 1;
        index[w] = p; index[w + 1] = n + 1; index[w + 2] = n;
        index[w + 3] = p; index[w + 4] = p + 1; index[w + 5] = n + 1;
        w += 6;
      }
      n += 1;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('aGround', new THREE.BufferAttribute(ground, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -MARS_RADIUS, 0), MARS_RADIUS * 1.01);
  return geometry;
}

export interface GroundUniforms {
  uSkyLight: { value: THREE.Color };
  // Where the exhaust swept the ground: x, z, reach in metres, how much (0..1).
  uSwept: { value: THREE.Vector4 };
  // Soft shade under whatever stands there: x, z, radius, strength.
  uUnder: { value: THREE.Vector4 };
}

export function createGroundMaterial(data: MarsGroundData, soil: THREE.Texture, air: MarsAirUniforms, small: boolean) {
  const site = MARS_SITES[data.id];
  const own: GroundUniforms = { uSkyLight: { value: new THREE.Color(1, 0.8, 0.6) }, uSwept: { value: new THREE.Vector4(0, 0, 30, 0) }, uUnder: { value: new THREE.Vector4(0, 0, 4, 0) } };
  const material = new THREE.MeshLambertMaterial();
  const uniforms = {
    ...air, ...own,
    uPhoto: { value: data.photos },
    uRange: { value: site.photo.map(([low, high]) => new THREE.Vector2(low, high - low)) },
    uGlobe: { value: data.globe },
    uGlobeRange: { value: new THREE.Vector2(...site.globe) },
    uPlace: { value: new THREE.Vector4(Math.sin((site.lat * Math.PI) / 180), Math.cos((site.lat * Math.PI) / 180), (site.lon * Math.PI) / 180, 0) },
    uSoil: { value: soil },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */ `#include <common>
        attribute vec2 aGround;
        varying vec2 vGround;
        varying float vFar;
        varying vec3 vGlow;
        varying vec3 vClear;
        ${MARS_AIR_GLSL}`)
      .replace('#include <fog_vertex>', /* glsl */ `
        vGround = aGround;
        vec3 ray = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;
        vFar = max(length(ray), 0.01);
        ray /= vFar;
        vec2 span = insideAir(ray);
        vec3 once; vec3 rest;
        if (span.y > span.x) marsAirlight(ray, min(span.x, vFar - 1.0), min(vFar, span.y), ${small ? 7 : 11}, once, rest, vClear);
        else { once = vec3(0.0); rest = vec3(0.0); vClear = vec3(1.0); }
        vGlow = once * dustPhase(dot(ray, uSunDir)) + rest;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec2 vGround;
        varying float vFar;
        varying vec3 vGlow;
        varying vec3 vClear;
        uniform sampler2D uPhoto[6];
        uniform vec2 uRange[6];
        uniform sampler2D uGlobe;
        uniform vec2 uGlobeRange;
        uniform vec4 uPlace;
        uniform sampler2D uSoil;
        uniform vec3 uSkyLight;
        uniform vec4 uSwept;
        uniform vec4 uUnder;
        vec2 soilLean;
        float soilOpen;
        ${MARS_COLOUR_GLSL}
        // Weight of a square: 1 inside, easing to 0 over its outer part.
        float within(vec2 p, float span, float ease) {
          vec2 d = abs(p) * 2.0 / span;
          return smoothstep(0.0, 1.0, (1.0 - max(d.x, d.y)) / ease);
        }
        float globeRed(vec2 p) {
          float r = max(length(p), 1.0);
          float c = r / ${MARS_RADIUS.toFixed(1)};
          float sinLat = cos(c) * uPlace.x - p.y * sin(c) * uPlace.y / r;
          float lon = uPlace.z + atan(p.x * sin(c), r * uPlace.y * cos(c) + p.y * uPlace.x * sin(c));
          vec3 m = texture2D(uGlobe, vec2(fract(lon * 0.15915494 + 0.5), asin(clamp(sinLat, -1.0, 1.0)) * 0.31830989 + 0.5)).rgb;
          return uGlobeRange.x + uGlobeRange.y * dot(m, vec3(0.55, 0.30, 0.15));
        }
        float photoRed(vec2 p) {
          float red = globeRed(p);
          vec2 q = p - vec2(${WIDE_OFFSET[0].toFixed(1)}, ${WIDE_OFFSET[1].toFixed(1)});
          ${[5, 4, 3, 2, 1, 0].map((i) => {
            const span = PHOTO_SPANS[i].toFixed(1);
            const at = i === 5 ? 'q' : 'p';
            return `red = mix(red, uRange[${i}].x + uRange[${i}].y * texture2D(uPhoto[${i}], ${at} / ${span} + 0.5).r, within(${at}, ${span}, ${i === 5 ? '0.22' : i === 0 ? '0.14' : '0.12'}));`;
          }).join('\n          ')}
          return red;
        }`)
      .replace('#include <map_fragment>', /* glsl */ `
        float red = photoRed(vGround);
        soilLean = vec2(0.0);
        soilOpen = 1.0;
        // Closer than the photographs can see: soil and small stones.
        float close = smoothstep(46.0, 5.0, vFar);
        float middle = smoothstep(210.0, 30.0, vFar);
        if (middle > 0.0) {
          vec4 fine = texture2D(uSoil, vGround / 2.6);
          vec4 broad = texture2D(uSoil, mat2(0.829, 0.559, -0.559, 0.829) * vGround / 13.7 + 0.37);
          vec4 wide = texture2D(uSoil, mat2(0.454, -0.891, 0.891, 0.454) * vGround / 47.0 + 0.11);
          red *= 1.0 + ((fine.r - 0.5) * 0.95 * close + (broad.r - 0.5) * 0.60 + (wide.r - 0.5) * 0.36) * middle;
          soilLean = ((fine.gb - 0.5) * 1.75 * close + (broad.gb - 0.5) * 0.85) * middle;
          soilOpen = mix(1.0, fine.a * 1.12, 0.75 * close) * mix(1.0, broad.a * 1.12, 0.4 * middle);
        }
        // From high up, below the finest detail of the wide maps: faint unevenness of the right size.
        float high = smoothstep(1400.0, 9000.0, vFar) * (1.0 - within(vGround, 5120.0, 0.3));
        if (high > 0.0) {
          float g1 = texture2D(uSoil, mat2(0.80, 0.60, -0.60, 0.80) * vGround / 6100.0).r - 0.5;
          float g2 = texture2D(uSoil, mat2(0.28, -0.96, 0.96, 0.28) * vGround / 21000.0).r - 0.5;
          red *= 1.0 + (g1 * 0.42 + g2 * 0.42) * high * smoothstep(150000.0, 30000.0, vFar);
        }
        // The engines blow the bright dust away and leave darker ground with streaks pointing outward.
        if (uSwept.w > 0.0) {
          vec2 away = vGround - uSwept.xy;
          float reach = length(away) / uSwept.z;
          if (reach < 1.6) {
            float a = atan(away.y, away.x);
            float rays = texture2D(uSoil, vec2(a * 1.9, reach * 0.05)).r + texture2D(uSoil, vec2(a * 4.4 + 0.3, reach * 0.11)).r - 1.0;
            float bare = smoothstep(1.35, 0.18, reach + rays * 0.9 * smoothstep(0.02, 0.3, reach)) * uSwept.w;
            red *= 1.0 - 0.26 * bare;
          }
        }
        diffuseColor.rgb = marsColour(clamp(red, 0.012, 0.6));`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        normal = normalize(normal - (viewMatrix * vec4(soilLean.x, 0.0, soilLean.y, 0.0)).xyz);`)
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
        float shade = 1.0;
        if (uUnder.w > 0.0) { float u = length(vGround - uUnder.xy) / uUnder.z; shade = 1.0 - uUnder.w * exp(-u * u * 1.6); }
        reflectedLight.indirectDiffuse += uSkyLight * soilOpen * shade * BRDF_Lambert(material.diffuseColor);`)
      .replace('#include <opaque_fragment>', /* glsl */ `
        outgoingLight = outgoingLight * vClear + vGlow;
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `mars-ground-${small}`;
  return { material, own };
}
