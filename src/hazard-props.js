// What a real course marks its hazards with (src/hazards.js holds the rules): yellow rope on short stakes with a painted
// white line under it along every OB edge and round an island green (the USDGC's rope, Maple Hill's string lines), an arrow
// board on a post at each mandatory, and a lettered pad at the drop zone. One merged mesh and one small canvas atlas per
// signature hole, shown only while that hole is in play (course.js setHole): one draw call, a few thousand triangles.
import * as THREE from 'three';
import { mandoLine } from './hazards.js';

const AW = 512, AH = 256;
const REG = { white: [4, 4, 24, 24], wood: [40, 0, 128, 128], arrow: [176, 0, 128, 128], pad: [0, 132, 512, 120] };   // x, y, w, h in atlas pixels
let atlasTex = null;
function atlas() {
  if (atlasTex) return atlasTex;
  const c = document.createElement('canvas'); c.width = AW; c.height = AH; const g = c.getContext('2d');
  let s = 9173; const rnd = () => (s = Math.imul(s ^ (s >>> 15), 2246822519) >>> 0, s = Math.imul(s ^ (s >>> 13), 3266489917) >>> 0, ((s ^= s >>> 16) >>> 0) / 4294967296);   // its own stream: Math.random is the captures'
  g.fillStyle = '#fff'; g.fillRect(0, 0, 32, 32);
  { const [x, y, w, h] = REG.wood; g.fillStyle = '#8a6a48'; g.fillRect(x, y, w, h);   // sawn, weathered post: grain down its length
    for (let i = 0; i < 90; i++) { g.strokeStyle = `rgba(${rnd() < .5 ? '52,36,22' : '178,150,112'},${.12 + rnd() * .2})`; g.lineWidth = .6 + rnd() * 1.6; const gx = x + rnd() * w; g.beginPath(); g.moveTo(gx, y); g.bezierCurveTo(gx + (rnd() - .5) * 6, y + h * .3, gx + (rnd() - .5) * 6, y + h * .7, gx + (rnd() - .5) * 4, y + h); g.stroke(); } }
  { const [x, y, w, h] = REG.arrow; g.fillStyle = '#f4f1e8'; g.fillRect(x, y, w, h); g.strokeStyle = '#16181a'; g.lineWidth = 7; g.strokeRect(x + 5, y + 5, w - 10, h - 10);   // points to +u
    g.fillStyle = '#16181a'; g.beginPath(); g.moveTo(x + 20, y + 50); g.lineTo(x + 66, y + 50); g.lineTo(x + 66, y + 26); g.lineTo(x + 110, y + 64); g.lineTo(x + 66, y + 102); g.lineTo(x + 66, y + 78); g.lineTo(x + 20, y + 78); g.closePath(); g.fill(); }
  { const [x, y, w, h] = REG.pad; g.fillStyle = '#9c9a94'; g.fillRect(x, y, w, h);   // brushed concrete, stencilled
    for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(${rnd() < .5 ? '60,60,58' : '226,224,216'},${.05 + rnd() * .12})`; g.fillRect(x + rnd() * w, y + rnd() * h, 1 + rnd() * 3, 1 + rnd() * 2); }
    g.strokeStyle = '#f2f0e8'; g.lineWidth = 6; g.strokeRect(x + 8, y + 8, w - 16, h - 16);
    g.fillStyle = '#f2f0e8'; g.font = '800 62px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('DROP ZONE', x + w / 2, y + h / 2 + 3); }
  atlasTex = new THREE.CanvasTexture(c); atlasTex.colorSpace = THREE.SRGBColorSpace; atlasTex.anisotropy = 4; atlasTex.__shared = true;
  return atlasTex;
}
let sharedMat = null;
const material = () => sharedMat || (sharedMat = Object.assign(new THREE.MeshStandardMaterial({ map: atlas(), vertexColors: true, roughness: .82, metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), { __shared: true }));   // the offset keeps the painted line and the pad off the turf they lie on

const ROPE = [.93, .72, .08], WHITE = [.94, .94, .9], PLAIN = [1, 1, 1], STAKE = [.95, .9, .78];
function builder() {
  const P = [], N = [], U = [], C = [], I = [];
  const quad = (a, b, c, d, reg, col, flipU = false) => {   // a-b-c-d counter-clockwise seen from its face; uv: a (0,0) b (1,0) c (1,1) d (0,1)
    const k = P.length / 3, [rx, ry, rw, rh] = REG[reg], u0 = rx / AW, u1 = (rx + rw) / AW, v0 = 1 - (ry + rh) / AH, v1 = 1 - ry / AH;
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...n) || 1;
    for (const p of [a, b, c, d]) { P.push(...p); N.push(n[0] / l, n[1] / l, n[2] / l); C.push(...col); }
    const ua = flipU ? u1 : u0, ub = flipU ? u0 : u1; U.push(ua, v0, ub, v0, ub, v1, ua, v1); I.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  // a square bar from p to q, side w: its four long faces (the ends are never seen)
  const bar = (p, q, w, reg, col) => {
    const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], L = Math.hypot(...d) || 1, up = Math.abs(d[1]) / L > .9 ? [1, 0, 0] : [0, 1, 0];
    let s = [d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]]; const sl = Math.hypot(...s); s = s.map(v => v / sl * w / 2);
    let t = [d[1] * s[2] - d[2] * s[1], d[2] * s[0] - d[0] * s[2], d[0] * s[1] - d[1] * s[0]]; const tl = Math.hypot(...t); t = t.map(v => v / tl * w / 2);
    const at = (o, i, j) => [o[0] + s[0] * i + t[0] * j, o[1] + s[1] * i + t[1] * j, o[2] + s[2] * i + t[2] * j], ring = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    for (let f = 0; f < 4; f++) { const [i0, j0] = ring[f], [i1, j1] = ring[(f + 1) % 4]; quad(at(p, i0, j0), at(p, i1, j1), at(q, i1, j1), at(q, i0, j0), reg, col); }
  };
  const mesh = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I);
    const m = new THREE.Mesh(g, material()); m.receiveShadow = true; m.name = 'hazards'; return m; };
  return { quad, bar, mesh, get empty() { return !P.length; } };
}

// A roped line along a closed outline: a stake every ~3 m, the rope between their heads, the painted line on the turf.
function rope(B, poly, height, dry) {
  const pts = [];
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 3)); for (let k = 0; k < n; k++) pts.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }
  const ok = pts.map(p => dry(p[0], p[1]));   // no stakes in the water: the bank is the line there
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length]; if (!ok[i]) continue;
    const ya = height(a[0], a[1]), yb = height(b[0], b[1]);
    B.bar([a[0], ya - .05, a[1]], [a[0], ya + .55, a[1]], .08, 'white', STAKE);
    if (!ok[(i + 1) % pts.length]) continue;
    B.bar([a[0], ya + .46, a[1]], [b[0], yb + .46, b[1]], .06, 'white', ROPE);
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L * .11, nz = dx / L * .11, mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, ym = height(mx, mz);   // two spans a stake gap: the paint follows the ground
    for (const [p, yp, q, yq] of [[a, ya, [mx, mz], ym], [[mx, mz], ym, b, yb]]) B.quad([p[0] - nx, yp + .05, p[1] - nz], [p[0] + nx, yp + .05, p[1] + nz], [q[0] + nx, yq + .05, q[1] + nz], [q[0] - nx, yq + .05, q[1] - nz], 'white', WHITE);
  }
}

// One group per hole (null where a hole has nothing to mark). height(x, z): the terrain; dry(x, z): false in the water.
export function buildHazardProps({ holes, height, dry = () => true }) {
  return holes.map(h => {
    const B = builder(), dx = h.basket[0] - h.tee[0], dz = h.basket[1] - h.tee[1], L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L, rx = -uz, rz = ux;   // u: the line of play, r: its right
    for (const poly of h.island ? [h.island] : h.ob || []) rope(B, poly, height, dry);
    for (const m of h.mandos || []) {
      const y = height(m.x, m.z), s = m.side === 'left' ? -1 : 1, [, far] = mandoLine(h, m), fl = Math.hypot(far[0] - m.x, far[1] - m.z);
      B.bar([m.x, y - .1, m.z], [m.x, y + 2.7, m.z], .14, 'wood', PLAIN);
      // the board hangs on the legal side of its post, facing the tee, its arrow pointing the way through
      const cx = m.x + rx * s * .42 - ux * .08, cz = m.z + rz * s * .42 - uz * .08, w = .36, at = (i, j) => [cx + rx * i * w, y + 2.2 + j * w, cz + rz * i * w];
      B.quad(at(-1, -1), at(1, -1), at(1, 1), at(-1, 1), 'arrow', PLAIN, s < 0);   // from the tee its u runs left to right; drawn two-sided, so from the green it still points the same way
      // red-and-white tape on the turf where the restricted plane stands, 6 m of it: which side is shut
      for (let k = 0; k < 6; k++) { const a = [m.x + (far[0] - m.x) / fl * k, m.z + (far[1] - m.z) / fl * k], b = [m.x + (far[0] - m.x) / fl * (k + 1), m.z + (far[1] - m.z) / fl * (k + 1)], ya = height(a[0], a[1]) + .05, yb = height(b[0], b[1]) + .05;
        B.quad([a[0] - ux * .09, ya, a[1] - uz * .09], [b[0] - ux * .09, yb, b[1] - uz * .09], [b[0] + ux * .09, yb, b[1] + uz * .09], [a[0] + ux * .09, ya, a[1] + uz * .09], 'white', k % 2 ? WHITE : [.8, .12, .1]); }
    }
    if (h.dropZone) {   // a 1.5 x 2.6 m pad lying toward the basket, read from behind it
      const [x, z] = h.dropZone, bx = h.basket[0] - x, bz = h.basket[1] - z, bl = Math.hypot(bx, bz) || 1, fx = bx / bl, fz = bz / bl, sx = -fz, sz = fx, at = (i, j) => { const px = x + sx * i * .75 + fx * j * 1.3, pz = z + sz * i * .75 + fz * j * 1.3; return [px, height(px, pz) + .06, pz]; };
      B.quad(at(-1, -1), at(1, -1), at(1, 1), at(-1, 1), 'pad', PLAIN);   // lettered across, stretched down its length like road paint: it reads from a low eye behind it
      for (const [i, j] of [[1, -1], [1, 1], [-1, 1], [-1, -1]]) { const p = at(i * 1.15, j * 1.1); B.bar([p[0], p[1] - .1, p[2]], [p[0], p[1] + .5, p[2]], .07, 'white', [.8, .12, .1]); }   // red corner stakes: found from the tee
    }
    if (B.empty) return null;
    const g = new THREE.Group(); g.add(B.mesh()); g.visible = false; return g;
  });
}
