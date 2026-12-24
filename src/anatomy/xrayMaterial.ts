import * as THREE from 'three';
/** Shared by every bone material. The scan volume is the glass window extruded along the view ray. */
export const scanUniforms = {
  uInv: { value: new THREE.Matrix4() }, uHalf: { value: new THREE.Vector2() },
  uScan: { value: 0 }, uBand: { value: .3 }, uTrail: { value: .5 }, uExtent: { value: 1 },
  uVol: { value: new THREE.Matrix4() }, uBox: { value: new THREE.Vector3() }, uDir: { value: new THREE.Vector2(0, 1) }, uOn: { value: 0 }, uShade: { value: 1 }, uGlow: { value: 1 },
};
export const material = (map: THREE.Texture | null, uAlpha: { value: number }, uDepth: { value: number }) => new THREE.ShaderMaterial({
  transparent: true, side: THREE.DoubleSide,
  uniforms: { ...scanUniforms, uAlpha, uDepth, uMap: { value: map }, uHasMap: { value: map ? 1 : 0 } },
  vertexShader: `varying vec3 vW, vN, vE; varying vec2 vUv;
    void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; vUv = uv; vec4 mv = viewMatrix * w; vE = -mv.xyz;
      vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform mat4 uInv,uVol; uniform vec3 uBox; uniform vec2 uDir; uniform float uTrail,uExtent; uniform vec2 uHalf; uniform float uScan,uBand,uOn,uShade,uGlow,uAlpha,uDepth,uHasMap; uniform sampler2D uMap;
    varying vec3 vW, vN, vE; varying vec2 vUv;
    void main(){
      vec3 c = (uInv * vec4(cameraPosition,1.)).xyz, p = (uInv * vec4(vW,1.)).xyz;
      vec2 q = mix(c, p, c.z / (c.z - p.z)).xy;
      vec2 d = abs(q) - uHalf + .14;
      float box = 1. - smoothstep(-.04, .0, length(max(d,0.)) + min(max(d.x,d.y),0.) - .14);
      vec3 s = (uVol * vec4(vW,1.)).xyz;
      vec3 e = 1. - smoothstep(uBox - .04, uBox, abs(s));
      float off = dot(s.xy, uDir) / uExtent - uScan;
      float band = 1. - smoothstep(uBand*.7, off > 0. ? uBand : uBand + uTrail + .001, abs(off));
      float m = box * e.x * e.y * e.z * mix(band, 1., step(.999, uBand)) * uOn * uAlpha;
      if (m < .01) discard;
      float facing = abs(dot(normalize(vN), normalize(vE))), rim = pow(1. - facing, 2.);
      float grain = mix(1., .65 + .7 * texture2D(uMap, vUv).g, uHasMap);
      float near = mix(1., clamp(1. + (vW.z - uDepth) * .8, .55, 1.25), uShade);
      vec3 col = mix(vec3(.2,.08,.45), vec3(.62,.5,.95), facing) * grain * near + rim * vec3(.75,.65,1.) * .8;
      float line = exp(-abs(off) * 25.) * step(uBand, .999) * uGlow;
      gl_FragColor = vec4(col + line * vec3(.35,.2,.6), m * (.55 + .4 * rim + .2 * line));
    }`,
});
