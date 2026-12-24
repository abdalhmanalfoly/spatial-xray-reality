import * as THREE from 'three';
/** Shared by every bone material. The scan volume is the glass window extruded along the view ray. */
export const scanUniforms = {
  uInv: { value: new THREE.Matrix4() }, uHalf: { value: new THREE.Vector2() },
  uScan: { value: 0 }, uBand: { value: 1 }, uTrail: { value: .5 }, uExtent: { value: 1 },
  uVol: { value: new THREE.Matrix4() }, uBox: { value: new THREE.Vector3() }, uDir: { value: new THREE.Vector2(0, 1) },
  uTime: { value: 0 }, uOn: { value: 0 }, uShade: { value: 1 }, uGlow: { value: 1 },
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
/** V4.1 selective darkening for upper cranium and eye-socket bone geometry only.
 *  Darker black / deep-violet tones plus higher base opacity (reduced transparency), and a
 *  controlled dark-violet illumination around the existing orbital rims. */
export const UPPER_PALETTE = {
  base: new THREE.Vector3(.009, .004, .019),
  surface: new THREE.Vector3(.042, .016, .092),
  emission: new THREE.Vector3(.024, .007, .056),
  rim: new THREE.Vector3(.135, .060, .245),
  /** Localized dark-violet glow around the existing eye-socket geometry (no extra meshes). */
  eyeGlow: new THREE.Vector3(.080, .032, .165),
};
/** Fragment alpha weights (base / rim / scan line): upper skull is denser and less transparent. */
export const OPACITY = {
  standard: new THREE.Vector3(.52, .30, .18),
  upper: new THREE.Vector3(.80, .14, .06),
};
const look = {
  uBase: { value: PALETTE.base }, uSurface: { value: PALETTE.surface },
  uEmission: { value: PALETTE.emission }, uRim: { value: PALETTE.rim },
  uBaseUp: { value: UPPER_PALETTE.base }, uSurfaceUp: { value: UPPER_PALETTE.surface },
  uEmissionUp: { value: UPPER_PALETTE.emission }, uRimUp: { value: UPPER_PALETTE.rim },
  uEyeGlow: { value: UPPER_PALETTE.eyeGlow },
  uOpacity: { value: OPACITY.standard }, uOpacityUp: { value: OPACITY.upper },
};
/** Additive X-ray shading shared by the hand bones, cranium, mandible and lower teeth.
 *  `upper = true` selects the V4.1 darker, more opaque upper-skull look plus eye-region illumination;
 *  hands, mandible and lower teeth keep the unchanged V4 `PALETTE` / `OPACITY.standard` look.
 *  The GLB base-colour texture is deliberately not sampled: its painted atlas blocks produced a
 *  faint blocky pattern on the forehead; shading comes from surface orientation and scan depth. */
export const material = (uAlpha: { value: number }, uDepth: { value: number }, upper = false) => new THREE.ShaderMaterial({
  transparent: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  depthWrite: false, depthTest: false,
  uniforms: { ...scanUniforms, ...look, uUpper: { value: upper ? 1 : 0 }, uAlpha, uDepth },
  vertexShader: `precision highp float;
    varying vec3 vW, vN, vE, vLocal;
    void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; vLocal = position;
      vec4 mv = viewMatrix * w; vE = -mv.xyz; vN = normalize(normalMatrix * normal);
      gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `precision highp float;
    uniform mat4 uInv,uVol; uniform vec3 uBox,uBase,uSurface,uEmission,uRim,uEyeGlow,uOpacity;
    uniform vec3 uBaseUp,uSurfaceUp,uEmissionUp,uRimUp,uOpacityUp;
    uniform vec2 uDir,uHalf; uniform float uTrail,uExtent,uScan,uBand,uOn,uShade,uGlow,uAlpha,uDepth,uUpper,uTime;
    varying vec3 vW, vN, vE, vLocal;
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
      // Upper look fades in above the upper teeth (skull model y), so teeth keep the standard look.
      float w = uUpper * smoothstep(.18, .23, vLocal.y);
      vec3 cBase = mix(uBase, uBaseUp, w), cSurface = mix(uSurface, uSurfaceUp, w);
      vec3 cEmission = mix(uEmission, uEmissionUp, w), cRim = mix(uRim, uRimUp, w);
      vec3 cOpacity = mix(uOpacity, uOpacityUp, w);
      // A. dark anatomical base: near-black, shaped by surface orientation rather than flat black.
      vec3 base = cBase * (.45 + .55 * facing) * near;
      // B. dark-purple surface layer: deep violet with subtle smooth variation + contour highlight.
      float tint = .85 + .15 * (.5 + .5 * n.y) + .06 * sin(vW.y * 18.0 + vW.x * 9.0);
      vec3 surface = cSurface * tint * (.35 + .65 * facing) * near
                   + rim * cRim * .55 * uShade;
      // C. internal black-violet emission: subtle depth-aware gradient, dark core, violet within.
      float interior = clamp(.3 + (vW.z - uDepth) * .55 + .25 * facing, .1, 1.);
      vec3 emission = mix(cBase * .6, cEmission, interior) * uGlow * near;
      float line = exp(-abs(off) * 25.) * step(uBand, .999) * uGlow;
      // V4.1: controlled dark-violet illumination around the existing orbital bone geometry only.
      // Local skull coordinates keep it locked to the eye sockets under rotation and adaptive scale.
      vec3 oL = vLocal - vec3(.062, .275, .160), oR = vLocal - vec3(-.062, .275, .160);
      float orbits = clamp(exp(-dot(oL, oL) / .0030) + exp(-dot(oR, oR) / .0030), 0., 1.);
      vec3 eyeLight = uEyeGlow * orbits * .75 * w * uGlow * near;
      float opacity = cOpacity.x + cOpacity.y * rim + cOpacity.z * line;
      vec3 color = base + surface + emission + line * cRim * .6 + eyeLight;
      // Flowing near-black energy, fixed to the bone so it does not slide when the bone moves.
      vec3 f = vLocal * 38.;
      float flow = sin(f.x + 1.7 * sin(f.y * .8 + uTime * .7)) * sin(f.y * 1.3 + 1.5 * sin(f.z - uTime * .5))
                 + .5 * sin(f.z * 2.1 + f.x + uTime * .9);
      float ink = smoothstep(.05, .85, flow) * (1. - .7 * rim) * uGlow;
      color = mix(color, vec3(.004, .001, .010), ink * .85);
      // White light from the bone itself: edges and thin streaks, stronger on the scan line.
      float streak = pow(1. - abs(sin(f.y * .7 + 2. * sin(f.x * .6 + f.z * .5 - uTime * .4))), 10.);
      float white = (pow(1. - facing, 3.) * .55 + streak * .22 * (1. - ink)) * (1. + line) * uGlow;
      color = mix(color, vec3(.90, .86, 1.), clamp(white, 0., .75));
      gl_FragColor = vec4(color, m * clamp(opacity + .12 * ink, 0., .92));
    }`,
});

/** Light shining out of each eye socket: a camera-facing glow (not anatomy), clipped by the same window and scan box. */
export const eyeLightMaterial = (uAlpha: { value: number }) => new THREE.ShaderMaterial({
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
  uniforms: { ...scanUniforms, uAlpha },
  vertexShader: `precision highp float;
    varying vec3 vW; varying vec2 vP;
    void main(){ vP = uv * 2. - 1.;
      vec3 w = (modelMatrix * vec4(0.,0.,0.,1.)).xyz + vec3(position.xy * length(modelMatrix[0].xyz), 0.);
      vW = w; gl_Position = projectionMatrix * viewMatrix * vec4(w,1.); }`,
  fragmentShader: `precision highp float;
    uniform mat4 uInv,uVol; uniform vec3 uBox; uniform vec2 uHalf; uniform float uOn,uGlow,uAlpha;
    varying vec3 vW; varying vec2 vP;
    void main(){
      vec3 c = (uInv * vec4(cameraPosition,1.)).xyz, p = (uInv * vec4(vW,1.)).xyz;
      vec2 q = mix(c, p, c.z / max(c.z - p.z, 1e-4)).xy;
      vec2 d = abs(q) - uHalf + .14;
      float box = 1. - smoothstep(-.04, .0, length(max(d,0.)) + min(max(d.x,d.y),0.) - .14);
      vec3 e = 1. - smoothstep(max(uBox - .04, vec3(0.)), uBox, abs((uVol * vec4(vW,1.)).xyz));
      float m = box * e.x * e.y * e.z * uOn * uGlow * uAlpha;
      float r = length(vP), core = exp(-r * r * 22.), halo = exp(-r * r * 5.) * (1. - smoothstep(.6, 1., r));
      vec3 light = mix(vec3(.45,.22,.90), vec3(.92,.86,1.), core);
      gl_FragColor = vec4(light, m * (core * .45 + halo * .18));
    }`,
});

/** Near-black / dark-violet halo: the same bone geometry pushed out along its normals (no copied vertex data). */
export const auraMaterial = (uAlpha: { value: number }) => new THREE.ShaderMaterial({
  transparent: true, side: THREE.BackSide, depthWrite: false, depthTest: false,
  uniforms: { ...scanUniforms, uAlpha },
  vertexShader: `precision highp float;
    varying vec3 vW, vN, vE;
    void main(){ vec3 n = normalize(mat3(modelMatrix) * normal);
      vec4 w = modelMatrix * vec4(position,1.); w.xyz += n * .035; vW = w.xyz;
      vec4 mv = viewMatrix * w; vE = -mv.xyz; vN = mat3(viewMatrix) * n;
      gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `precision highp float;
    uniform mat4 uInv,uVol; uniform vec3 uBox; uniform vec2 uHalf,uDir; uniform float uTrail,uExtent,uScan,uBand,uOn,uGlow,uAlpha,uTime;
    varying vec3 vW, vN, vE;
    void main(){
      vec3 c = (uInv * vec4(cameraPosition,1.)).xyz, p = (uInv * vec4(vW,1.)).xyz;
      vec2 q = mix(c, p, c.z / max(c.z - p.z, 1e-4)).xy;
      vec2 d = abs(q) - uHalf + .14;
      float box = 1. - smoothstep(-.04, .0, length(max(d,0.)) + min(max(d.x,d.y),0.) - .14);
      vec3 s = (uVol * vec4(vW,1.)).xyz;
      vec3 e = 1. - smoothstep(max(uBox - .04, vec3(0.)), uBox, abs(s));
      float off = dot(s.xy, uDir) / max(uExtent, 1e-4) - uScan;
      float band = 1. - smoothstep(uBand*.7, off > 0. ? uBand : uBand + uTrail + .001, abs(off));
      float m = box * e.x * e.y * e.z * mix(band, 1., step(.999, uBand)) * uOn * uAlpha * uGlow;
      float soft = pow(abs(dot(normalize(vN), normalize(vE))), 1.6);
      float wisp = .75 + .25 * sin(vW.x * 23. + uTime) * sin(vW.y * 19. - uTime * .8);
      vec3 tone = mix(vec3(.075,.018,.16), vec3(.006,.002,.014), soft);
      gl_FragColor = vec4(tone, m * soft * wisp * .34);
    }`,
});
