// Disc mesh: the Blender-lathed profile (assets/models/disc.glb, tools/build-disc.py) with translucent-looking
// plastic and a hot-stamp foil decal on the flight plate. The procedural lathe is the zero-asset fallback.
import * as THREE from 'three';
import { asset } from './assets.js';
import { cloneModel } from './models.js';

const profile = [[0, 0.0192], [0.03, 0.0187], [0.06, 0.017], [0.085, 0.013], [0.1, 0.0045], [0.105, -0.005], [0.1035, -0.012], [0.096, -0.0162], [0.088, -0.0135], [0.0835, -0.006], [0.0836, 0.002], [0.06, 0.0056], [0.03, 0.007], [0, 0.0074]].map(p => new THREE.Vector2(p[0], p[1]));
const bodyGeo = new THREE.LatheGeometry(profile, 56);
const stampGeo = new THREE.CircleGeometry(0.066, 48).rotateX(-Math.PI / 2);
{ // curve the decal onto the dome so it never floats or z-fights
  const pos = stampGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) { const r = Math.hypot(pos.getX(i), pos.getZ(i)); pos.setY(i, 0.0192 - 0.0034 * (r / 0.066) ** 2 + 0.0006); }
  stampGeo.computeVertexNormals();
}
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0), _n = new THREE.Vector3();

// Foil stamp art per mould: name, mark, flight numbers. Drawn once per disc id and shared.
const MARKS = {
  driver: g => { g.lineWidth = 9; for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(128, 96, 26 + i * 12, Math.PI * (0.15 + i * 0.5), Math.PI * (0.95 + i * 0.5)); g.stroke(); } },
  fairway: g => { g.lineWidth = 8; g.beginPath(); g.moveTo(74, 118); g.quadraticCurveTo(128, 60, 182, 118); g.moveTo(96, 112); g.quadraticCurveTo(128, 80, 160, 112); g.stroke(); },
  mid: g => { g.lineWidth = 7; for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(80, 96 + i * 16); g.lineTo(176, 96 + i * 16); g.stroke(); } g.beginPath(); g.arc(128, 96, 32, 0, 7); g.stroke(); },
  putter: g => { g.lineWidth = 8; g.beginPath(); g.moveTo(128, 60); g.lineTo(128, 130); g.moveTo(96, 130); g.quadraticCurveTo(128, 154, 160, 130); g.moveTo(112, 78); g.lineTo(144, 78); g.stroke(); g.beginPath(); g.arc(128, 62, 8, 0, 7); g.stroke(); },
};
const stamps = new Map(), blurs = new Map();
const stampMap = disc => { if (stamps.has(disc.id)) return stamps.get(disc.id); const u = asset('discs', disc.id); const t = u ? new THREE.TextureLoader().load(u, () => spinBlur(disc, t.image)) : stampTexture(disc); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.__shared = true; stamps.set(disc.id, t); if (!u) spinBlur(disc, t.image); return t; };
// A spinning disc's foil smears into rings: a camera at 1/60 s sees a driver's 12 rev/s as a blur, never the sharp stamp
// jumping ~60 degrees a frame (which strobes). The stamp averaged over a full turn, drawn once per mould; setDiscPose fades
// the sharp stamp into it as the turn per frame grows.
const blurMap = disc => { if (!blurs.has(disc.id)) { const c = document.createElement('canvas'); c.width = c.height = 256; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.__shared = true; blurs.set(disc.id, t); } stampMap(disc); return blurs.get(disc.id); };
function spinBlur(disc, img) {
  const t = blurMap(disc), c = t.image, g = c.getContext('2d'), n = 48;
  if (!img?.width) return;
  g.clearRect(0, 0, 256, 256); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 1 / n;
  for (let i = 0; i < n; i++) { g.setTransform(1, 0, 0, 1, 128, 128); g.rotate(i / n * Math.PI * 2); g.drawImage(img, -128, -128, 256, 256); }
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; t.needsUpdate = true;
}
function stampTexture(disc) {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
  g.clearRect(0, 0, 512, 512); g.scale(2, 2);
  const dark = ['#f4f4f4', '#ffcc00', '#ffd23f'].includes(disc.color);
  // metallic foil: a diagonal gradient with a bright band, like a real hot stamp
  const foil = g.createLinearGradient(40, 40, 216, 216);
  if (dark) { foil.addColorStop(0, '#3a3a44'); foil.addColorStop(.45, '#111118'); foil.addColorStop(.55, '#55556a'); foil.addColorStop(1, '#1a1a22'); }
  else { foil.addColorStop(0, '#ffffff'); foil.addColorStop(.42, '#d8dde6'); foil.addColorStop(.52, '#ffffff'); foil.addColorStop(.7, '#c2c9d6'); foil.addColorStop(1, '#f2f4f8'); }
  g.strokeStyle = g.fillStyle = foil; g.lineCap = g.lineJoin = 'round';
  g.lineWidth = 6; g.beginPath(); g.arc(128, 128, 120, 0, 7); g.stroke();
  g.lineWidth = 2; g.beginPath(); g.arc(128, 128, 108, 0, 7); g.stroke();
  g.lineWidth = 1.5; g.beginPath(); g.arc(128, 128, 100, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
  (MARKS[disc.id] || MARKS[disc.cls])?.(g);   // a mould without its own mark wears its class's
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 34px system-ui, -apple-system, Segoe UI, sans-serif'; g.fillText(disc.name, 128, 166);
  g.font = '600 11px system-ui, sans-serif'; g.letterSpacing = '3px'; g.fillText(disc.type.toUpperCase(), 128, 190);
  g.letterSpacing = '0px'; g.font = 'bold 15px system-ui, sans-serif';
  [disc.speed, disc.glide, disc.turn, disc.fade].forEach((n, i) => { const x = 128 + (i - 1.5) * 26; g.beginPath(); g.roundRect(x - 11, 202, 22, 20, 4); g.stroke(); g.fillText(String(n), x, 212); });
  g.font = '600 9px system-ui, sans-serif'; g.fillText('CHAINS · DISC GOLF', 128, 236);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function plastic(color) {
  // Base plastic under the sports lighting: satin rather than lacquer, a light clearcoat on the dome. The old full clearcoat
  // and neon palette read as "a thick saturated magenta lozenge" at the tee; real opaque plastic is duller, a fifth of the chroma goes.
  const c = new THREE.Color(color);   // ponytail: the driver stays pink; turned red it vanished against the red #7 jersey at the tee
  const l = c.r * .2126 + c.g * .7152 + c.b * .0722; c.lerp(new THREE.Color(l, l, l), .2);
  // No sheen: it is a fabric lobe (velvet), and on plastic it drew a white rim round the silhouette that bloomed into a halo in flight.
  const m = new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.48, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.4, envMapIntensity: 0.7 });
  // the rim a shade deeper than the plate (thicker plastic, worn and handled): edge-on or tipped, the disc shows a plate and
  // a rim instead of one flat bright band. Object space, so both the imported and the lathed profile get it.
  m.onBeforeCompile = s => {
    s.vertexShader = 'varying float vRimR;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRimR = length(position.xz);');
    s.fragmentShader = 'varying float vRimR;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= 1. - .38 * smoothstep(.08, .097, vRimR);');
  };
  m.customProgramCacheKey = () => 'chains-disc-rim';
  return m;
}

export function createDiscMesh(disc) {
  const g = new THREE.Group();
  const imported = cloneModel('disc');
  const body = imported ? null : new THREE.Mesh(bodyGeo, plastic(disc.color));
  if (body) { body.castShadow = true; g.add(body); }
  if (imported) { imported.scene.traverse(o => { if (o.isMesh) { o.material = plastic(disc.color); o.castShadow = true; } }); g.add(imported.scene); }
  const stamp = new THREE.Mesh(stampGeo, new THREE.MeshStandardMaterial({ map: stampMap(disc), transparent: true, roughness: 0.35, metalness: 0.15, polygonOffset: true, polygonOffsetFactor: -1, depthWrite: false }));
  stamp.renderOrder = 1; g.add(stamp);
  const smear = new THREE.Mesh(stampGeo, new THREE.MeshStandardMaterial({ map: blurMap(disc), transparent: true, opacity: 0, roughness: 0.4, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -1, depthWrite: false }));
  smear.renderOrder = 1; smear.visible = false; g.add(smear);
  g.userData.stamp = stamp; g.userData.smear = smear; g.userData.blur = 0;
  g.scale.y = .6;   // both profiles stand 3.6 cm tall; a driver is ~2 cm, and at the tee the disc read as a thick lozenge
  g.userData.disc = disc; g.userData.spinAngle = 0;
  g.userData.dispose = () => g.traverse(o => { for (const m of [].concat(o.material || [])) if (!m.__shared) m.dispose(); });
  return g;
}

// p:[x,y,z], n:[nx,ny,nz] (disc normal), spin angle in radians
export function setDiscPose(mesh, p, n, spinAngle) {
  mesh.position.set(p[0], p[1], p[2]);
  _n.set(n[0], n[1], n[2]).normalize();
  _q.setFromUnitVectors(_up, _n);
  _q2.setFromAxisAngle(_up, spinAngle);
  mesh.quaternion.copy(_q).multiply(_q2);
  // the turn since the last frame sets the smear: past ~5 degrees a frame the sharp stamp starts to strobe
  const ud = mesh.userData, step = ud.lastSpin === undefined ? 0 : Math.abs(spinAngle - ud.lastSpin); ud.lastSpin = spinAngle;
  if (!ud.stamp || step > 3) return;   // a new throw re-seeds the angle: no one-frame flash of blur
  ud.blur += (THREE.MathUtils.smoothstep(step, .09, .4) - ud.blur) * .3;
  ud.stamp.material.opacity = 1 - ud.blur; ud.stamp.visible = ud.blur < .99;
  ud.smear.material.opacity = ud.blur * .9; ud.smear.visible = ud.blur > .01;
}
