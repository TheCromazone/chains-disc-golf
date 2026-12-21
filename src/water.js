// Ponds: still, dark lake water that mirrors the sky and the tree line (the bar: Disc Golf Masters' lake, and the
// Winthrop lake frames in the research notes: "dark, still, mirror-like, reflecting sky and treeline").
// One sheet per pond, cut from the terrain's own grid (same vertices, same diagonal), so the water's depth over the
// bed is exact at every vertex: the shore is a soft alpha blend along the drawn waterline instead of a hard ellipse,
// the shallows show the wet bed through a thin tint and the middle goes to the deep colour.
// Reflection, both tiers: Fresnel (water's F0 .02) against the scene's prefiltered sky environment, and a tree line cut
// into it from a per-pond skyline (128 azimuth bins of tan(elevation) of the crowns and hills round the pond, one row
// of one small texture), wobbled by the ripples. No extra pass: Lite pays one draw per pond in view (the old sheet and
// its three ripple rings were four). Full adds a real planar mirror (three's Reflector, 512 px, every other frame, the
// blade carpet left out) for the pond the camera is near, cross-faded over the analytic one at 70-100 m.
// Ripples: two scrolling samples of the water normal tile, drifting downwind at a speed and height that follow the
// hole's wind; a pure function of the clock and world.wind, no random numbers.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

const BINS = 128, TAN = 1.6;   // skyline: azimuth bins, and the tan(elevation) a full byte stands for (58°)
let mirroring = false;         // one mirror pass at a time: a pond seen in another pond's mirror keeps its analytic sky
const fract = x => x - Math.floor(x), sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// The tree line seen from the middle of a pond, per azimuth: hills first, then every crown as a rounded bump.
export function skyline(p, trees, height) {
  const row = new Float32Array(BINS), far = new Float32Array(BINS).fill(1);   // far: how far off the crown that sets each bin stands, 0..1 of 230 m (hills: 1), for its haze
  for (let k = 0; k < BINS; k++) { const a = (k + .5) / BINS * Math.PI * 2 - Math.PI, c = Math.cos(a), s = Math.sin(a);
    for (const d of [30, 55, 90, 140, 200]) row[k] = Math.max(row[k], (height(p.x + c * d, p.z + s * d) - p.level) / d); }
  for (const t of trees) { const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz); if (d < 5 || d > 230) continue;
    const top = (t.y + t.h - p.level) / d, half = Math.atan2(Math.max(t.fr, 1), d) / (Math.PI * 2) * BINS, mid = (Math.atan2(dz, dx) / (Math.PI * 2) + .5) * BINS;
    for (let k = Math.floor(mid - half); k <= Math.ceil(mid + half); k++) { const w = (k + .5 - mid) / (half + .5), i = (k % BINS + BINS) % BINS; const v = top * (1 - .45 * w * w); if (Math.abs(w) < 1 && v > row[i]) { row[i] = v; far[i] = d / 230; } } }
  return { row, far };
}

export function buildWater({ ponds, pos, W, H, segX, segZ, trees, height, def, quality, ripple, hide = [] }) {
  const full = quality !== 'low', nx = segX + 1, cw = W / segX, ch = H / segZ, meshes = [];
  if (!ponds.length) return { meshes, update() {} };
  const sky = new Uint8Array(BINS * ponds.length * 2);
  ponds.forEach((p, r) => { const { row, far } = skyline(p, trees, height); row.forEach((v, k) => { sky[(r * BINS + k) * 2] = Math.min(255, Math.max(0, v / TAN * 255)); sky[(r * BINS + k) * 2 + 1] = Math.min(255, far[k] * 255); }); });
  const skyTex = new THREE.DataTexture(sky, BINS, ponds.length, THREE.RGFormat); skyTex.magFilter = skyTex.minFilter = THREE.LinearFilter; skyTex.wrapS = THREE.RepeatWrapping; skyTex.needsUpdate = true;
  // def.water is the old candy blue: the body takes a fifth of it over a dark peat green (what a pond is under a reflection),
  // the shallows the same over wet silt
  const tint = new THREE.Color(def.water), deep = new THREE.Color('#07110f').lerp(tint, .1), shal = new THREE.Color('#3d382a').lerp(tint, .15), leaf = new THREE.Color().setHSL(def.leafHue, .34, .27);
  const U = { uRipple: { value: ripple }, uSkyline: { value: skyTex }, uOff: { value: new THREE.Vector4() }, uAmp: { value: .15 },
    uDeep: { value: deep }, uShal: { value: shal }, uTree: { value: leaf }, uGain: { value: 1 } };
  const material = extra => {
    const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .16, metalness: 0, transparent: true });
    if (extra) m.defines = { ...m.defines, MIRROR: 1 };
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, U, extra);
      s.vertexShader = 'attribute vec2 aux;varying vec2 vAux,vLoc;varying vec3 vWp;\n#ifdef MIRROR\nuniform mat4 uMirrorM;varying vec4 vMirror;\n#endif\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vAux = aux; vLoc = vec2(position.x, -position.y); vWp = (modelMatrix * vec4(transformed, 1.)).xyz;   // vLoc: metres from the pond's middle (x, z)
        #ifdef MIRROR
        vMirror = uMirrorM * vec4(transformed, 1.);
        #endif`);
      s.fragmentShader = `uniform sampler2D uRipple, uSkyline; uniform vec4 uOff; uniform float uAmp, uGain; uniform vec3 uDeep, uShal, uTree;
        varying vec2 vAux, vLoc; varying vec3 vWp; vec3 wN; vec2 wRip;
        #ifdef MIRROR
        uniform sampler2D uMirror; uniform float uMirrorK; varying vec4 vMirror;
        #endif
        ` + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        { float d = max(vAux.x, 0.);   // metres of water over the bed
          diffuseColor.rgb = mix(uShal, uDeep, 1. - exp(-d * 2.4));
          diffuseColor.a = 1. - .5 * exp(-d * 10.); }   // the bed shows through the first hand of water only`).replace('#include <normal_fragment_maps>', `
        { vec2 a = texture2D(uRipple, vWp.xz * .085 + uOff.xy).xy, b = texture2D(uRipple, vWp.zx * vec2(.21, -.19) + uOff.zw).xy;
          wRip = (a + b - 1.) * uAmp * smoothstep(.02, .5, vAux.x);   // the ripples die out in the last centimetres over the bank
          wN = normalize(vec3(wRip.x, 1., wRip.y)); normal = normalize((viewMatrix * vec4(wN, 0.)).xyz); }`).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        { vec3 V = normalize(cameraPosition - vWp), R = reflect(-V, wN); R.y = abs(R.y) + .002;
          float F = .02 + .98 * pow(1. - max(dot(wN, V), 0.), 5.);
          #ifdef ENVMAP_TYPE_CUBE_UV
          vec3 refl = textureCubeUV(envMap, envMapRotation * R, 0.).rgb * uGain;
          #else
          vec3 refl = vec3(.5, .6, .75) * uGain;
          #endif
          float el = R.y / max(length(R.xz), 1e-3);
          vec2 sk = texture2D(uSkyline, vec2(atan(R.z, R.x) / 6.2831853 + .5, vAux.y)).rg; float far = sk.g * 230., sl = sk.r * ${TAN.toFixed(1)} * far / max(far - dot(vLoc, normalize(R.xz)), 4.), tr =   // the skyline is the view from the middle: a crown across the pond from this spot stands farther off, so lower, and the near water mirrors sky over it
             1. - smoothstep(sl - .02, sl + .012, el + wRip.y * .3);
          // under the tree line: shade and trunks low down, the crowns' sunlit green toward their tops, and a far stand goes to the
          // horizon's own haze (the dome's horizon is the fog colour)
          #ifdef ENVMAP_TYPE_CUBE_UV
          vec3 hz = textureCubeUV(envMap, envMapRotation * normalize(vec3(R.x, .03, R.z)), 0.).rgb * uGain;
          #else
          vec3 hz = refl;
          #endif
          refl = mix(min(refl, vec3(2.5)), mix(uTree * mix(.3, 2.1, smoothstep(sl * .1, sl * .95, el)) * mix(.5, 1.4, texture2D(uRipple, vec2(atan(R.z, R.x) * 2.3, .37)).x), hz,   // lit crowns over shaded trunks, in columns (trunk, gap, crown) along the bank
             smoothstep(.2, 1., sk.g) * .85), tr);
          #ifdef MIRROR
          vec4 mc = vMirror; mc.xy += wRip * 1.2 * mc.w; refl = mix(refl, texture2DProj(uMirror, mc).rgb, uMirrorK);
          #endif
          reflectedLight.indirectSpecular = refl * F; reflectedLight.directSpecular *= .3;   // the sun's own glint, kept small: at roughness .16 it bloomed into a white sheet from the drone
          diffuseColor.a = max(diffuseColor.a, F) * smoothstep(0., .09, vAux.x); }`);
    };
    m.customProgramCacheKey = () => 'chains-water' + (extra ? 1 : 0);
    return m;
  };
  const shared = full ? null : material(null);
  ponds.forEach((p, r) => {
    // the terrain cells under the sheet (the old disc: 1.25 radii), as local x/y of a mesh lying at the pond's level
    const P = [], A = [], I = [], seen = new Map(), R2 = 1.25 ** 2, e = (x, z) => ((x - p.x) / p.rx) ** 2 + ((z - p.z) / p.rz) ** 2;
    const vert = k => { let v = seen.get(k); if (v === undefined) { const x = pos.getX(k), z = pos.getZ(k); seen.set(k, v = P.length / 3); P.push(x - p.x, p.z - z, 0); A.push(e(x, z) < R2 + .12 ? p.level - pos.getY(k) : -.3, (r + .5) / ponds.length); } return v; };
    const i0 = Math.max(0, Math.floor((p.x - p.rx * 1.3 + W / 2) / cw)), i1 = Math.min(segX, Math.ceil((p.x + p.rx * 1.3 + W / 2) / cw)), j0 = Math.max(0, Math.floor((p.z - p.rz * 1.3 + H / 2) / ch)), j1 = Math.min(segZ, Math.ceil((p.z + p.rz * 1.3 + H / 2) / ch));
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) { const a = j * nx + i, b = a + nx, c = b + 1, d = a + 1;
      if (![a, b, c, d].some(k => e(pos.getX(k), pos.getZ(k)) < R2 + .12 && pos.getY(k) < p.level)) continue;
      I.push(vert(a), vert(b), vert(d), vert(b), vert(c), vert(d)); }
    if (!I.length) return;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aux', new THREE.Float32BufferAttribute(A, 2)); g.setIndex(I); g.computeVertexNormals();
    let mesh;
    if (full) {
      mesh = new Reflector(g, { textureWidth: 512, textureHeight: 512, clipBias: .003, multisample: 0 });
      const K = { value: 0 }, rt = mesh.getRenderTarget(), old = mesh.material, reflect = mesh.onBeforeRender, reach = Math.max(p.rx, p.rz) * 1.25; let frame = 0;
      mesh.material = material({ uMirror: { value: rt.texture }, uMirrorM: { value: old.uniforms.textureMatrix.value }, uMirrorK: K }); old.dispose();
      mesh.onBeforeRender = function (renderer, scene, camera) {
        if (mirroring || scene.overrideMaterial) return;
        K.value = 1 - sstep(70, 100, Math.hypot(camera.position.x - p.x, camera.position.z - p.z) - reach);
        if (!K.value || frame++ % 2) return;
        mirroring = true; const was = hide.map(o => o.visible); hide.forEach(o => { o.visible = false; });
        try { reflect.call(this, renderer, scene, camera); } finally { mirroring = false; hide.forEach((o, i) => { o.visible = was[i]; }); }
      };
      mesh.userData.dispose = () => rt.dispose();
    } else mesh = new THREE.Mesh(g, shared);
    mesh.rotation.x = -Math.PI / 2; mesh.position.set(p.x, p.level, p.z); mesh.receiveShadow = true; meshes.push(mesh);
  });
  if (meshes[0]) { const d = meshes[0].userData.dispose; meshes[0].userData.dispose = () => { d?.(); skyTex.dispose(); }; }
  // Downwind drift: the pattern travels at .25 m/s in still air to ~1.5 m/s in a gale and stands taller with it; the
  // second layer runs 1.6x faster so the two never lock. Offsets are wrapped here, in doubles.
  const update = (t, wind = [0, 0]) => { const sp = Math.hypot(wind[0], wind[1]), ux = sp > .01 ? wind[0] / sp : .8, uz = sp > .01 ? wind[1] / sp : .6, v = (.25 + .13 * Math.min(sp, 10)) * t;
    U.uOff.value.set(fract(-ux * v * .085), fract(-uz * v * .085), fract(-uz * v * 1.6 * .21), fract(ux * v * 1.6 * .19)); U.uAmp.value = .1 + .07 * Math.min(sp, 8); };
  update(0);
  return { meshes, update };
}
