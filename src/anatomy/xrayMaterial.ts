import * as THREE from 'three';
/** Shared by every bone material. The scan volume is the glass window extruded along the view ray. */
export const scanUniforms = {
  uInv: { value: new THREE.Matrix4() }, uHalf: { value: new THREE.Vector2() },
  uScan: { value: 0 }, uBand: { value: 1 }, uTrail: { value: .5 }, uExtent: { value: 1 },
  uVol: { value: new THREE.Matrix4() }, uBox: { value: new THREE.Vector3() }, uDir: { value: new THREE.Vector2(0, 1) },
  uOn: { value: 0 }, uShade: { value: 1 }, uGlow: { value: 1 },
};
/** Three coordinated dark purple effects on the original bone geometry (not separate mesh layers).
 *  All values stay intentionally low so overlapping double-sided bone surfaces build depth additively
 *  without turning into bright neon or washed-out glowing plastic. */
export const PALETTE = {
  /** A. very dark, near-black anatomical base with a faint violet cast. */
  base: new THREE.Vector3(.020, .009, .034),
  /** B. deep dark-violet bone surface. */
  surface: new THREE.Vector3(.078, .031, .155),
  /** C. subtle internal black-violet emission. */
  emission: new THREE.Vector3(.046, .014, .098),
  /** Controlled contour highlight along important bone rims. */
  rim: new THREE.Vector3(.230, .120, .390),
};
const look = { uBase: { value: PALETTE.base }, uSurface: { value: PALETTE.surface },
  uEmission: { value: PALETTE.emission }, uRim: { value: PALETTE.rim } };
/** Additive X-ray shading shared by the hand bones, cranium, mandible and lower teeth.
 *  The GLB base-colour texture is deliberately not sampled: its painted atlas blocks produced a
 *  faint blocky pattern on the forehead; shading comes from surface orientation and scan depth. */
export const material = (uAlpha: { value: number }, uDepth: { value: number }) => new THREE.ShaderMaterial({
  transparent: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  depthWrite: false, depthTest: false,
  uniforms: { ...scanUniforms, ...look, uAlpha, uDepth },
  vertexShader: `precision highp float;
    varying vec3 vW, vN, vE;
    void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz;
      vec4 mv = viewMatrix * w; vE = -mv.xyz; vN = normalize(normalMatrix * normal);
      gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `precision highp float;
    uniform mat4 uInv,uVol; uniform vec3 uBox,uBase,uSurface,uEmission,uRim; uniform vec2 uDir,uHalf;
    uniform float uTrail,uExtent,uScan,uBand,uOn,uShade,uGlow,uAlpha,uDepth;
    varying vec3 vW, vN, vE;
    void main(){
      // Perspective ray from the camera through this fragment, intersected with the glass plane.
      vec3 c = (uInv * vec4(cameraPosition,1.)).xyz, p = (uInv * vec4(vW,1.)).xyz;
      vec2 q = mix(c, p, c.z / max(c.z - p.z, 1e-4)).xy;
      vec2 d = abs(q) - uHalf + .14;
      float box = 1. - smoothstep(-.04, .0, length(max(d,0.)) + min(max(d.x,d.y),0.) - .14);
      vec3 s = (uVol * vec4(vW,1.)).xyz;
      vec3 e = 1. - smoothstep(max(uBox - .04, vec3(0.)), uBox, abs(s));
      float off = dot(s.xy, uDir) / max(uExtent, 1e-4) - uScan;
      float band = 1. - smoothstep(uBand*.7, off > 0. ? uBand : uBand + uTrail + .001, abs(off));
      float m = box * e.x * e.y * e.z * mix(band, 1., step(.999, uBand)) * uOn * uAlpha;
      if (m < .01) discard;
      vec3 n = normalize(vN), v = normalize(vE);
      float facing = abs(dot(n, v)), rim = pow(1. - facing, 2.2);
      float near = mix(1., clamp(1. + (vW.z - uDepth) * .8, .55, 1.25), uShade);
      // A. dark anatomical base: near-black, shaped by surface orientation rather than flat black.
      vec3 base = uBase * (.45 + .55 * facing) * near;
      // B. dark-purple surface layer: deep violet with subtle smooth variation + contour highlight.
      float tint = .85 + .15 * (.5 + .5 * n.y) + .06 * sin(vW.y * 18.0 + vW.x * 9.0);
      vec3 surface = uSurface * tint * (.35 + .65 * facing) * near
                   + rim * uRim * .55 * uShade;
      // C. internal black-violet emission: subtle depth-aware gradient, dark core, violet within.
      float interior = clamp(.3 + (vW.z - uDepth) * .55 + .25 * facing, .1, 1.);
      vec3 emission = mix(uBase * .6, uEmission, interior) * uGlow * near;
      float line = exp(-abs(off) * 25.) * step(uBand, .999) * uGlow;
      gl_FragColor = vec4(base + surface + emission + line * uRim * .6,
        m * (.52 + .3 * rim + .18 * line));
    }`,
});
