import * as THREE from 'three';

// How the camera renders Mars. The curve used over Earth (ACES) turns bright dust yellow and burns
// it out. AgX keeps the hue of the dust but looks flat, so this is AgX with contrast and colour added
// at the place its authors left open for a "look": about as much as in the rovers' own published
// pictures. It is the last step, after all the light has been worked out in physical units.
const STEEP = 3.4;
const MIDDLE = 0.55;
const bend = (x: number) => 1 / (1 + Math.exp(STEEP * (MIDDLE - x)));
const curved = (x: string) => `( ( 1.0 / ( 1.0 + exp( ${STEEP.toFixed(2)} * ( ${MIDDLE.toFixed(2)} - ${x} ) ) ) - ${bend(0).toFixed(5)} ) * ${(1 / (bend(1) - bend(0))).toFixed(5)} )`;
const LOOK = /* glsl */ `
	color = pow( max( color, vec3( 0.0 ) ), vec3( 1.2 ) );
	float grey = max( dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ), 1e-4 );
	color = max( mix( vec3( grey ), color, 1.24 ), vec3( 0.0 ) );
	// Mostly on brightness alone: bent one by one, the three colours would drift apart.
	color = mix( color * ${curved('grey')} / grey, ${curved('color')}, 0.35 );
`;

const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
const unused = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
const curve = 'color = agxDefaultContrastApprox( color );';
const agx = /vec3 AgXToneMapping\( vec3 color \) \{[\s\S]*?\n\}/.exec(chunk)?.[0];
const fits = agx !== undefined && agx.includes(curve) && chunk.includes(unused);
if (fits) THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(unused, agx.replace('AgXToneMapping', 'CustomToneMapping').replace(curve, curve + LOOK));

// Falls back to plain AgX should a later version of three write the curve differently.
export const MARS_TONE: THREE.ToneMapping = fits ? THREE.CustomToneMapping : THREE.AgXToneMapping;
// The same curve by name, for the globe of Mars in a scene that otherwise uses another one.
export const MARS_TONE_GLSL = fits ? 'CustomToneMapping' : 'AgXToneMapping';
