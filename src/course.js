// Procedural 9-hole wooded course: seeded terrain, fairway corridors, instanced trees (with physics
// colliders), ponds, tee pads, baskets, sky + sun. Exposes the `world` object the physics needs.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { texture } from './assets.js';
import { canopyGeometry, IMPOSTOR, IMPOSTOR_ROWS, TREE_DIMS } from './canopies.js';
import { model } from './models.js';
import { modelParts, addModel } from './models.js';
import { windMaterial, windTime, toonMaterial, paintDetail, terrainSplat } from './materials.js';
import { dressCourse, BED } from './props.js';
import { grassCarpet } from './grass.js';
import { ring, hasHazards, rule } from './hazards.js';
import { buildHazardProps } from './hazard-props.js';
import { buildWater } from './water.js';
import { partitionStaticMesh } from './static-chunks.js';

export const W = 520, H = 400;          // terrain extent (x: ±260, z: ±200)

// Course definitions. Everything visual and structural about a course comes from here so the same
// builder produces three different places. grass = [fairway, rough, deep rough, sand]; sun = [key elevation, key azimuth,
// disc elevation, disc azimuth, key intensity]: a high key (24-42°) and a low visible disc (~11°), both left of hole 1's
// fairway (every course's hole 1 runs toward +z, azimuth 0; positive azimuth is screen-left from the tee, away from the
// athlete), see the sky section; sky = [cloud coverage threshold, cloud scale, zenith colour, low-sky blue];
// fog = [haze colour, exponential density per metre beyond 12 m]; hemi = [sky fill, ground bounce].
// sig = { hole index: an authored signature hole } in place of that hole's procedural one (layoutHoles reads the fields).
// Each is drawn from a real hole, scaled to this game's throws (a full-power driver flies ~106 m on the flat, ~124 m off a
// 16 m drop, so real lengths come down by about a third) and renamed. Positions are hole-local [metres right of the line of
// play, metres along it from the tee]. The third hole of every course is one, so a three-hole round always plays it; holes
// one and two keep their procedural layout to the metre (and with it the tee frames the art passes were tuned on).
export const COURSES = [
  { id: 'pine', name: 'Pine Hollow', tag: 'Wooded · tight fairways', blurb: 'Nine holes cut through pines and oaks. Guardian trees, two doglegs, water on 3, 6 and 9.', seed: 7,
    len: [85, 108, 76, 128, 96, 68, 122, 90, 104], dog: { 1: -1, 3: 1, 6: -1 }, ponds: { 2: 'front', 5: 'right', 8: 'carry' },
    // after Maple Hill 4 (75 m par 3: a mando past a marked tree, water long of the basket) and Winthrop's double mandos, which make a short hole play like a tunnel
    sig: { 2: { name: 'The Keyhole', note: 'Mando gate · water long', len: 82, par: 3, tight: .6, mandos: [{ at: [-3.5, 32], side: 'right' }, { at: [3.5, 32], side: 'left' }], dropZone: [0, 38], ponds: [{ at: [3, 101], r: [13, 8] }] } },
    hills: 1, trees: 1, pine: 0.5, fairwayW: 1, wind: 1, grass: ['#689a3c', '#588a38', '#446f33', '#e3cf9a'], leafHue: 0.29,
    sun: [24, 38, 12, 10, 5.6], sky: [.52, 1.2, '#3a7cd4', '#8fbdea'], sunColor: '#ffe4cc', fog: ['#bdd3e8', .0045], hemi: ['#a5c6ee', '#e8d0a0'], water: '#2d6f95' },
  { id: 'meadow', name: 'Cedar Meadows', tag: 'Open · long · windy', blurb: 'Big rolling meadow holes at golden hour, woods all round. Open fairways, a lot of wind, drivers all day.', seed: 23,
    len: [112, 138, 96, 165, 121, 88, 150, 104, 132], dog: { 3: 1, 6: 1 }, ponds: { 4: 'right' },
    // after Winthrop 17 (76 m par 3, downhill and wide open, a roped island green: tour pros average 3.68 on it because a miss is the drop zone)
    sig: { 2: { name: 'Castaway', note: 'Island green · drop zone', len: 68, par: 3, island: 10, dropZone: [-15, 47], land: [[0, -8, 5, 42, 46]] } },
    hills: 1.7, trees: 0.3, woods: 1, pine: 0.15, fairwayW: 1.6, wind: 1.8, grass: ['#74a03e', '#65933a', '#4f7434', '#e6d29c'], leafHue: 0.265,
    sun: [24, 42, 10, 22, 3.8], sky: [.48, 1.1, '#4a82cc', '#b4cbe4'], sunColor: '#ffdcae', fog: ['#d3d9df', .0042], hemi: ['#b2c7e6', '#6e6a3a'], water: '#4a7f8f' },
  { id: 'lake', name: 'Lakeshore Links', tag: 'Water on five holes', blurb: 'Morning light off the lake. Carries, wraps and island greens; every pond is out of bounds.', seed: 41,
    len: [92, 118, 80, 134, 100, 74, 126, 96, 110], dog: { 2: 1, 5: -1, 7: 1 }, ponds: { 0: 'right', 2: 'front', 4: 'carry', 6: 'right', 8: 'front' },
    // after Maple Hill 8 (111 m par 3: any tee shot not safe on the island goes to the drop zone) and Emporia 16's true island in a pond (18 x 12 m there; 22 m across here, where a disc skips further than it flies short)
    sig: { 2: { name: 'Skipping Stone', note: 'Island in the pond · drop zone', len: 80, par: 3, island: 11, ponds: [{ at: [0, 80], r: [20, 19] }], dropZone: [-5, 53.5], land: [] } },
    hills: 0.8, trees: 0.7, pine: 0.35, fairwayW: 1.2, wind: 1.2, grass: ['#629c3f', '#528b3b', '#407236', '#ecd8a6'], leafHue: 0.3,
    sun: [31, 40, 11, 26, 4.4], sky: [.56, 1.35, '#3b80d6', '#a6cbee'], sunColor: '#fff2e0', fog: ['#c2d8ea', .0052], hemi: ['#a9caf0', '#4f6a42'], water: '#2a7fa8' },
  { id: 'bluff', name: 'Gull Point Bluffs', tag: 'Coastal · exposed · gusty', blurb: 'Headland links above the surf. Nothing stops the wind up here: read the socks, throw low into it and ride it home.', seed: 59,
    len: [98, 124, 88, 142, 110, 80, 156, 96, 118], dog: { 1: 1, 4: -1, 7: 1 }, ponds: { 2: 'right', 5: 'carry', 8: 'front' },
    // after DeLaveaga 27 "Top of the World" (183 m with a 30 m drop, reachable only because of the drop); the roped edge behind the green is the headland's own
    sig: { 2: { name: "Crow's Nest", note: '16 m drop · OB long', len: 126, par: 3, land: [[0, -6, 19.5, 34, 50]], ob: [[[-24, 131], [-12, 135.5], [0, 137], [12, 135.5], [24, 131], [28, 152], [-28, 152]]] } },
    hills: 2.1, trees: 0.22, woods: 1, pine: 0.7, fairwayW: 1.4, wind: 2.8, grass: ['#7fa144', '#709540', '#577a3c', '#e0d2a4'], leafHue: 0.25,
    sun: [40, 44, 12, 24, 3.6], sky: [.45, 1.2, '#3576d0', '#a2c6ea'], sunColor: '#fff4e4', fog: ['#c6d8e6', .004], hemi: ['#a8c8ee', '#6a7446'], water: '#3f8fb0' },
];
export const courseById = id => COURSES.find(c => c.id === id) || COURSES[0];
export const courseLayout = def => layoutHoles(makeRng(def.seed + 1), def);   // pure: used for the menu mini-maps
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

export function makeNoise(seed) {
  const hash = (x, y) => {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1013904223) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  };
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return lerp(lerp(hash(xi, yi), hash(xi + 1, yi), u), lerp(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v);
  };
}
export function makeRng(seed) { let s = seed >>> 0 || 1; return () => { s = Math.imul(s ^ (s >>> 15), 2246822519) >>> 0; s = Math.imul(s ^ (s >>> 13), 3266489917) >>> 0; return ((s ^ (s >>> 16)) >>> 0) / 4294967296; }; }

// ---------- canvas textures ----------
function canvasTex(size, draw, repeat) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 4;
  return t;
}
function concreteTexture(rng) {
  return canvasTex(256, (g, s) => {
    g.fillStyle = '#8f8b84'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 9000; i++) { const v = 110 + rng() * 60; g.fillStyle = `rgba(${v},${v - 4},${v - 10},0.35)`; g.fillRect(rng() * s, rng() * s, 1 + rng() * 2, 1 + rng() * 2); }
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, s * 0.5); g.lineTo(s, s * 0.5); g.stroke();
  });
}
function waterNormalTexture(noise) {
  const size = 256, c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), img = g.createImageData(size, size);
  const hgt = (x, y) => noise(x / 18, y / 18) * 0.7 + noise(x / 6 + 30, y / 6 + 30) * 0.3;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = hgt(x + 1, y) - hgt(x - 1, y), dy = hgt(x, y + 1) - hgt(x, y - 1);
    const i = (y * size + x) * 4;
    img.data[i] = 128 + dx * 900; img.data[i + 1] = 128 + dy * 900; img.data[i + 2] = 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 4);
  return t;
}
export function textTexture(lines, { w = 512, h = 256, bg = '#f3efe4', fg = '#1a1a1a', font = 'bold 64px system-ui, sans-serif' } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((l, i) => g.fillText(l, w / 2, h * (i + 1) / (lines.length + 1)));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------- hole layout ----------
function layoutHoles(rng, def) {
  const LEN = def.len, DOG = def.dog, PONDS = def.ponds, SIG = def.sig || {};
  const holes = []; let z = -150;
  for (let i = 0; i < LEN.length; i++) {
    const A = SIG[i], len = A ? A.len : LEN[i], x = -200 + i * 50 + (rng() - 0.5) * 10;
    if (A?.z != null) z = A.z;   // an authored hole may name its own tee line (a par 5 needs the whole column)
    let dir = A?.dir || (z + len <= 160 ? 1 : -1); if (i === 0) dir = 1;
    const jitter = (rng() - 0.5) * 6, tee = [x, z], basket = [x + (A ? 0 : jitter), z + dir * len];   // the jitter is drawn either way: the holes after an authored one keep their columns
    if (A) {   // an authored hole: hole-local [right of play, along] to world (holes run along z, so right of play is -dir in x)
      const at = ([l, a]) => [x - dir * l, z + dir * a];
      const h = { idx: i, tee, basket, len, par: A.par, dir, way: [tee, ...(A.way || []).map(at), basket], ponds: (A.ponds || []).map(p => { const c = at(p.at); return { x: c[0], z: c[1], rx: p.r[0], rz: p.r[1] }; }), pondKind: null, name: A.name, note: A.note };
      if (A.land) h.land = A.land;       // its own landforms [right, along, height, radius across, radius along] instead of the stock ridge and hollow
      if (A.tight) h.tight = A.tight;    // the woods close in to this share of a fairway's width, both sides
      if (A.ob) h.ob = A.ob.map(poly => poly.map(at));
      if (A.island) h.island = ring(basket[0], basket[1], A.island);
      if (A.mandos) h.mandos = A.mandos.map(m => { const c = at(m.at); return { x: c[0], z: c[1], side: m.side }; });
      if (A.dropZone) h.dropZone = at(A.dropZone);
      holes.push(h); z = basket[1] + dir * 6; continue;
    }
    const way = [tee];
    if (DOG[i]) way.push([x + DOG[i] * 16, z + dir * len * 0.55]);
    way.push(basket);
    const ponds = [];
    const at = (t, lat) => [lerp(tee[0], basket[0], t) + lat, lerp(tee[1], basket[1], t)];
    if (PONDS[i] === 'front') { const c = at(0.72, -5); ponds.push({ x: c[0], z: c[1], rx: 12, rz: 9 }); }
    if (PONDS[i] === 'right') { const c = at(0.62, 17); ponds.push({ x: c[0], z: c[1], rx: 10, rz: 17 }); }
    if (PONDS[i] === 'carry') { const c = at(0.3, 0); ponds.push({ x: c[0], z: c[1], rx: 15, rz: 11 }); }
    holes.push({ idx: i, tee, basket, len, par: len > 110 ? 4 : 3, dir, way, ponds, pondKind: PONDS[i] || null });
    z = basket[1] + dir * 6;
  }
  return holes;
}
function segDist(px, pz, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
  const t = clamp(((px - a[0]) * dx + (pz - a[1]) * dz) / l2, 0, 1);
  return { d: Math.hypot(px - (a[0] + dx * t), pz - (a[1] + dz * t)), t };
}
export function fairwayInfo(holes, x, z) { // nearest fairway polyline: distance + progress 0..1
  let best = { d: 1e9, hole: null, t: 0 };
  for (const h of holes) {
    let acc = 0, total = 0; for (let i = 0; i < h.way.length - 1; i++) total += Math.hypot(h.way[i + 1][0] - h.way[i][0], h.way[i + 1][1] - h.way[i][1]);
    for (let i = 0; i < h.way.length - 1; i++) {
      const a = h.way[i], b = h.way[i + 1], sl = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const r = segDist(x, z, a, b);
      if (r.d < best.d) best = { d: r.d, hole: h, t: (acc + r.t * sl) / total };
      acc += sl;
    }
  }
  return best;
}

// ---------- main build ----------
export function buildCourse(scene, renderer, { course: def = COURSES[0], quality = 'high', effects = null, pano = null } = {}) {   // pano: the course's sky panorama texture (main.js), null keeps the gradient sky
  const seed = def.seed;
  const windClock = windTime, waters = [], clusters = []; let lastCull=-1;
  const noise = makeNoise(seed), rng = makeRng(seed * 7919 + 13);
  const holes = layoutHoles(makeRng(seed + 1), def);
  const ponds = holes.flatMap(h => h.ponds);
  const group = new THREE.Group(); scene.add(group);

  // --- height field ---
  // Authored broad landforms live in the same height function used by terrain vertices,
  // lies, normals, pond levels and disc collisions. This is real course elevation.
  const landforms = holes.map(h => {
    const dx=h.basket[0]-h.tee[0], dz=h.basket[1]-h.tee[1], length=Math.hypot(dx,dz);
    return { x:h.tee[0],z:h.tee[1],dx:dx/length,dz:dz/length,length,side:h.idx%2?-1:1,land:h.land };
  });
  const landformGain=def.id==='meadow'?1.1:def.id==='lake'?.75:1;
  const baseH = (x, z) => {
    let relief=0,lift=0;
    for(const f of landforms) {
      const px=x-f.x,pz=z-f.z,along=px*f.dx+pz*f.dz,across=-px*f.dz+pz*f.dx;   // across: metres right of the line of play
      if(f.land){for(const [l,a,hgt,rl,ra] of f.land)lift+=hgt*Math.exp(-(((across-l)/rl)**2+((along-a)/ra)**2));continue;}   // an authored hole's own hills, in metres as written (no course gain)
      const ridge=((along-f.length*.79)/(f.length*.32))**2+((across-f.side*7)/30)**2;
      const hollow=((along-f.length*.27)/(f.length*.23))**2+(across/25)**2;
      const shoulder=((along-f.length*.55)/(f.length*.29))**2+((across-f.side*15)/13)**2;
      const swale=((along-f.length*.61)/(f.length*.29))**2+((across+f.side*12)/10)**2;
      relief+=6.4*Math.exp(-ridge)-1.8*Math.exp(-hollow)+3.8*Math.exp(-shoulder)-2.3*Math.exp(-swale);
    }
    return relief*landformGain+lift+def.hills*(2.2*noise(x/70+100,z/70+100)+.9*noise(x/24+50,z/24+50)+3.5*noise(x/230+7,z/230+7)-3.3);
  };
  for (const p of ponds) p.level = baseH(p.x, p.z) - 0.3;
  // The level comes from the pond's centre, so on a slope its downhill bank fell away up to ~6 m below the water: the sheet floated over
  // dry sand and a lie on that bank splashed on every throw (Pine Hollow 3 picked players up). Past the drawn water's edge the bank is
  // now built up to just above the waterline, like a dam, and only the drawn sheet counts as water.
  const WATER_R = 1.25, WATER_E = WATER_R ** 2;
  const flats = holes.flatMap(h => [h.tee, h.basket]).map(p => ({ x: p[0], z: p[1], h: baseH(p[0], p[1]) }));
  // An island green is a level table out to its rope, with a bank beyond it: on a hillside a terrace, in a pond the island itself
  // (laid over the pond's dug bed at the undug height, so the table stands 0.3 m proud of the water). r: the island's radius.
  const isles = holes.filter(h => h.island).map(h => ({ x: h.basket[0], z: h.basket[1], h: baseH(h.basket[0], h.basket[1]), r: Math.hypot(h.island[0][0] - h.basket[0], h.island[0][1] - h.basket[1]) }));
  const height = (x, z) => {
    let h = baseH(x, z);
    for (const p of ponds) {
      const e = ((x - p.x) / p.rx) ** 2 + ((z - p.z) / p.rz) ** 2;
      if (e < 1.8) h -= 1.9 * smooth(1.8, 0.5, e);
      if (e > WATER_E && e < 3.2) h = Math.max(h, lerp(p.level + .15, h, smooth(WATER_E, 3.2, e)));
    }
    for (const f of flats) { const d = Math.hypot(x - f.x, z - f.z); if (d < 7) h = lerp(f.h, h, smooth(2.5, 7, d)); }
    for (const f of isles) { const d = Math.hypot(x - f.x, z - f.z); if (d < f.r + 3.5) h = lerp(f.h, h, smooth(f.r - .5, f.r + 3.5, d)); }
    return h;
  };
  const normal = (x, z) => {
    const e = 0.4, hx = height(x + e, z) - height(x - e, z), hz = height(x, z + e) - height(x, z - e);
    const n = [-hx / (2 * e), 1, -hz / (2 * e)], l = Math.hypot(n[0], n[1], n[2]);
    return [n[0] / l, n[1] / l, n[2] / l];
  };
  const inWater = (x, z) => { for (const p of ponds) { const e = ((x - p.x) / p.rx) ** 2 + ((z - p.z) / p.rz) ** 2; if (e < WATER_E && height(x, z) < p.level - 0.02) return true; } return false; };
  const waterLevel = (x, z) => { let best = ponds[0], bd = 1e9; for (const p of ponds) { const d = Math.hypot(x - p.x, z - p.z); if (d < bd) { bd = d; best = p; } } return best ? best.level : -100; };
  const inBounds = (x, z) => Math.abs(x) < W / 2 - 6 && Math.abs(z) < H / 2 - 6;
  for (const h of holes) { h.teeY = height(h.tee[0], h.tee[1]); h.basketY = height(h.basket[0], h.basket[1]); h.yaw = Math.atan2(-(h.way[1][0] - h.tee[0]), -(h.way[1][1] - h.tee[1])); }   // pad heading: local +z points behind the pad
  // One noise family for the turf's wear: three octaves (16, 6.5, 2.8 m) dry patches to straw, and the driest ground
  // near a tee wears through to earth. Pad wear is a gravel apron (Disc Golf Masters sets its mats in crushed stone):
  // it hugs the pad, runs longer behind it (the walk-in) and frays into the turf in fingers of a 1.3 m noise.
  const dryNoise = (x, z) => noise(x / 16 + 41, z / 16 + 41) * .55 + noise(x / 6.5 + 9, z / 6.5 + 9) * .3 + noise(x / 2.8 + 77, z / 2.8 + 77) * .15;
  const padWear = (x, z) => {
    let w = 0;
    for (const h of holes) {
      const tx = x - h.tee[0], tz = z - h.tee[1]; if (tx * tx + tz * tz > 64) continue;
      const cy = Math.cos(h.yaw), sy = Math.sin(h.yaw), u = tx * cy - tz * sy, v = tx * sy + tz * cy;
      const out = Math.hypot(Math.max(Math.abs(u) - .8, 0), Math.max(v > 0 ? v - 2.2 : -v - 1.6, 0));   // metres outside the pad, its back stretched by the walk-in
      w = Math.max(w, 1 - smooth(.2, .85, out + (noise(x / 1.3 + 91, z / 1.3 + 91) - .5) * .7));
    }
    return w;
  };

  // --- terrain mesh ---
  const segX = 260, segZ = 200;
  const geo = new THREE.PlaneGeometry(W, H, segX, segZ); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, colors = new Float32Array(pos.count * 3);
  const splats = new Float32Array(pos.count * 4);   // gravel/earth, sand, leaf litter, dry
  const turf = new Float32Array(pos.count * 4);     // fairway weight, metres across the tee-basket line (mown stripes), trail offset, trail wear
  // Each colour is a zone's mean albedo: the photo tiles are divided by their means in the shader, so these are what
  // the turf averages to. Mown fairway lightest, rough, then deep rough away from the line and in damp hollows.
  const grassNormal = texture('grass_normal', { repeat: [480, 368], srgb: false });
  const cFair = new THREE.Color(def.grass[0]), cRough = new THREE.Color(def.grass[1]), cDark = new THREE.Color(def.grass[2]), cSand = new THREE.Color(def.grass[3]), cMud = new THREE.Color('#4b3f2e'), tmp = new THREE.Color();
  const cCollar = cRough.clone().lerp(cDark, .5);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = height(x, z); pos.setY(i, y);
    const fi = fairwayInfo(holes, x, z);
    const n2 = noise(x / 40 + 9, z / 40 + 9);
    // Scalloped fairway and a darker first-cut collar form a readable route even when the phone camera sees little lateral ground.
    const phase = fi.t * Math.PI * 4;
    const width = (2.0 + smooth(.06,.22,fi.t) * 1.7 + Math.sin(phase - .6) * .6 + Math.sin(phase * 1.8) * .25) * def.fairwayW;
    const edge = fi.d + (n2 - .5) * .8;
    const fair = 1 - smooth(width, width + .55, edge), collar = 1 - smooth(width + 1.05, width + 1.8, edge);
    tmp.copy(cRough).lerp(cDark, clamp(smooth(width + 5, width + 24, edge) * .6 + smooth(.55, .8, noise(x / 19 + 77, z / 19 + 77)) * .5, 0, 1));
    tmp.lerp(cCollar, collar * .7).lerp(cFair, fair);
    turf[i * 4] = fair;
    if(fi.hole) {
      const h = fi.hole, dx = h.basket[0] - h.tee[0], dz = h.basket[1] - h.tee[1], length = Math.hypot(dx, dz);
      const px = x - h.tee[0], pz = z - h.tee[1], along = (px * dx + pz * dz) / length, across = (-px * dz + pz * dx) / length;
      turf[i * 4 + 1] = across + 1.75;   // a stripe edge runs down the line
      // The walking trail: players leave the pad on the open side and walk the rough beside the fairway to the basket.
      // Stored as a signed offset from its meandering centre line (linear across the 2 m grid, so the fragment
      // shader draws a crisp 1 m trail) plus how worn it is along the hole: patchy, fading out before the basket.
      const side = h.idx % 2 ? -1 : 1;
      turf[i * 4 + 2] = across - side * lerp(1.3, width + 2.8 + Math.sin(along * .06 + h.idx * 2) * 1.2, smooth(0, 14, along));
      turf[i * 4 + 3] = smooth(-1, 2, along) * (1 - smooth(length - 14, length - 6, along)) * (.55 + .45 * smooth(.3, .6, noise(x / 9 + 60, z / 9 + 60)));
      // Broad exposed dry ground on the low shoulder describes the landing-area shape (visual only, not a hazard).
      const soil = ((along - length * .76) / (length * .14)) ** 2 + ((across + side * 8.8) / (4.8 + Math.sin(along * .19) * .8)) ** 2;
      const soilMask = (1 - smooth(.72, 1.08, soil)) * smooth(width + .35, width + 1.2, edge);
      // Dry patches follow dryNoise. Around the basket the putting circle is trodden to mulch and leaf litter: a lobed,
      // frayed teardrop drawn out toward the tee, where players stand to putt. w7: a narrower one, out to the 6.5 m lie, so the
      // lawn round the pin (trees section) reaches the basket's sides as in the reference, trodden only along the putting line.
      const dry = dryNoise(x, z), bd = Math.hypot(x - h.basket[0], z - h.basket[1]);
      const bm = segDist(x, z, h.basket, [h.basket[0] - dx / length * 6.5, h.basket[1] - dz / length * 6.5]).d * 1.45;
      splats[i * 4 + 3] = Math.max(smooth(.4 + fair * .12, .72, dry) * .85, soilMask * .9, (1 - smooth(4, 9, bd)) * .25);   // the unwatered rough dries out more than the fairway
      splats[i * 4 + 2] = (1 - smooth(1.8, 5.2, bm + (noise(x / 1.7 + 5, z / 1.7 + 5) - .5) * 2.8 + (noise(x / 4.5 + 31, z / 4.5 + 31) - .5) * 4.4)) * .95;
      // Tee: the gravel apron, a scuff at the sign post, and the driest patches within ~12 m worn through to earth.
      const tx = x - h.tee[0], tz = z - h.tee[1], cy = Math.cos(h.yaw), sy = Math.sin(h.yaw), u = tx * cy - tz * sy, v = tx * sy + tz * cy, wear = padWear(x, z);
      splats[i * 4] = Math.max(wear, soilMask * .45, (1 - smooth(.4, 1.3, Math.hypot(u - 2.4, v + 2.6))) * .7, smooth(.62, .8, dry) * .5 * (1 - smooth(5, 14, Math.hypot(tx, tz))));
      tmp.multiplyScalar(1 - smooth(.2, .9, wear) * .12);   // trodden turf at the apron's edge
    }
    const beach = isles.reduce((m, f) => Math.min(m, smooth(f.r - 2, f.r + .5, Math.hypot(x - f.x, z - f.z))), 1);   // an island green in a pond keeps its turf: the pond's sand stops at its bank
    for (const p of ponds) { const e = ((x - p.x) / p.rx) ** 2 + ((z - p.z) / p.rz) ** 2; if (e < 2.4) { const bank = smooth(p.level + 1, p.level + .22, y) * smooth(2.4, 1.9, e) * beach; tmp.lerp(cSand, bank * .6).lerp(cMud, smooth(p.level + .5, p.level + .06, y) * smooth(2.4, 1.7, e) * .85); const wet = smooth(p.level + .32, p.level + .04, y) * smooth(2.4, 1.7, e); splats[i * 4 + 1] = Math.max(splats[i * 4 + 1], bank * (1 - wet)); splats[i * 4 + 2] = Math.max(splats[i * 4 + 2], wet * .9); } }   // turf runs down the bank to a sandy lip a metre over the water (it was a sand apron out to 1.5 radii), going to dark wet silt at the waterline (water.js tints the shallows over it)
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3)); geo.computeVertexNormals();
  if (!texture('grass')) {   // no tile: bake a soft directional ramp so slopes still read
    const terrainNormals=geo.attributes.normal;
    for(let i=0;i<pos.count;i++) { const light=terrainNormals.getX(i)*.55+terrainNormals.getY(i)*.70+terrainNormals.getZ(i)*.45; const gain=.55+smooth(.28,.90,light)*.6; colors[i*3]*=gain;colors[i*3+1]*=gain;colors[i*3+2]*=gain; }
  }
  const pads = holes.flatMap(h => [[-.65, -.45], [.65, -.45], [-.65, 2.45], [.65, 2.45]].map(([u, k]) => [h.tee[0] + Math.cos(h.yaw) * u - Math.sin(h.yaw) * k, h.tee[1] - Math.sin(h.yaw) * u - Math.cos(h.yaw) * k, Math.cos(h.yaw), Math.sin(h.yaw)]));   // 1.6 x 3.2 m rectangles the ground shades round and the carpet stays off: four tile each tee's gravel bed round its 5 m mat (props.js BED), 15 cm short of its edging so the turf's blades spill over it
  // Lite drops the blade normal map: the turf photo already carries the grain, and the fetch buys back the splat cost.
  const pin = { value: new THREE.Vector4(0, 0, 1.5, 0) };   // the hole in play's pin (x, z): gapHole below, aimed by setHole(); the ground and the carpet fray the putting circle round it
  const terrain = new THREE.Mesh(geo, terrainSplat(toonMaterial({ vertexColors: true, normalMap: quality === 'low' ? null : grassNormal, normalScale: new THREE.Vector2(.5, .5), roughness: .95 }), geo, { splat: splats, turf, pads, pin, lite: quality === 'low' }));
  terrain.receiveShadow = true; terrain.name = 'terrain'; group.add(...partitionStaticMesh(terrain));

  // Non-playable distant hills break the horizon into broad asymmetric layers. Their
  // inner edge is outside every in-bounds point; the playable height field is untouched.
  const hillPositions=[], hillColors=[], hillIndices=[], hillSegments=96;
  const hillPalette=['#74aa86','#81b39b','#a1cbcb'].map(c=>new THREE.Color(c));
  for(let ring=0;ring<3;ring++) for(let i=0;i<=hillSegments;i++) {
    const angle=i/hillSegments*Math.PI*2;
    const ridge=28+Math.sin(angle*3+.7)*15+Math.sin(angle*7-1.2)*6;
    const radius=[350,505+Math.sin(angle*4)*25,850][ring];
    const y=ring===0?-8:ring===1?ridge:10;
    hillPositions.push(Math.cos(angle)*radius,y,Math.sin(angle)*radius);
    const color=hillPalette[ring];hillColors.push(color.r,color.g,color.b);
  }
  for(let ring=0;ring<2;ring++) for(let i=0;i<hillSegments;i++) {
    const a=ring*(hillSegments+1)+i,b=a+hillSegments+1;hillIndices.push(a,a+1,b,b,a+1,b+1);
  }
  const hillGeometry=new THREE.BufferGeometry();hillGeometry.setAttribute('position',new THREE.Float32BufferAttribute(hillPositions,3));
  hillGeometry.setAttribute('color',new THREE.Float32BufferAttribute(hillColors,3));hillGeometry.setIndex(hillIndices);
  group.add(new THREE.Mesh(hillGeometry,new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide})));   // takes the haze: a faint silhouette, not a green cut-out

  // --- trees ---
  const trees = [], bushes = [], tufts = [], FRAME_TREE = [20, 10, .75];   // framing tree: metres ahead of the tee, metres to its open side, scale
  const pineSpots = [], decSpots = [];
  // Species by stand, variant by tree: Scots pines gather in stands among the spruces, birches in groves among the broadleaves.
  // DIMS at scale 1, measured by tools/build-trees.py off the models it draws: trunk radius, trunk height the disc can hit,
  // crown centre, crown radius.
  const DIMS = TREE_DIMS;
  const kindOf = (x, z, pine) => pine ? (noise(x / 55 + 300, z / 55 + 300) > .62 ? 'scots' : 'spruce') : (noise(x / 45 + 200, z / 45 + 200) > .47 ? 'birch' : 'broad');
  const stand = (x, z) => {   // where a tree may stand: off the fairway, out of each tee's clearing, ponds and pads
    const fi = fairwayInfo(holes, x, z);
    const tight = fi.hole.tight || 1, halfW = (7.5 + noise(x / 30, z / 30) * 5) * def.fairwayW * tight;   // tight: an authored tunnel hole's woods stand closer (and keep both sides, below)
    let skip = fi.d < halfW;
    const route=fi.hole, routeDx=route.basket[0]-route.tee[0], routeDz=route.basket[1]-route.tee[1];
    const side=((x-route.tee[0])*-routeDz+(z-route.tee[1])*routeDx)/Math.hypot(routeDx,routeDz);
    // Each tee opens on one side into a broad clearing. The other side retains a
    // guardian grove; trees and their collision records are generated together below.
    const openSide=route.idx%2?-1:1;
    const clearing=smooth(.78,.51,fi.t)*smooth(halfW+28,halfW+4,fi.d);
    if(side*openSide>0 && clearing>.22 && tight===1) skip=true;
    if(fi.t<.16 && fi.d<halfW+15) skip=true;
    for (const p of ponds) if (((x - p.x) / p.rx) ** 2 + ((z - p.z) / p.rz) ** 2 < 1.9) skip = true;
    for (const f of flats) if (Math.hypot(x - f.x, z - f.z) < 7) skip = true;
    return { fi, halfW, side, openSide, skip };
  };
  // per-instance tilt, height and girth (a stout or a slender tree: trunk and crown width together) so one variant never
  // tiles; hashed from position, so the rng stream (and the layout) stays put. The record scales with the drawn tree.
  const VARIANTS = {}; for (const v in IMPOSTOR) VARIANTS[v.replace(/\d+$/, '')] = (VARIANTS[v.replace(/\d+$/, '')] || 0) + 1;   // how many each species has
  // wide: an open-side or clearing stand tree varies twice as much, no taller or stouter than the most (w6: the pines behind
  // the arch read as cloned straight poles of one girth); the rest keep the narrow range
  // Conifers' height varies +-17% more on a finer hash, so neighbours along the skyline differ (r3 trees: 'pine silhouettes along the skyline repeat identically').
  const BENT = def.id === 'bluff' ? .3 : 0;   // Gull Point Bluffs: wind-bent trees, all leaning the same way off the sea (0-17°, 8° on average)
  const plant = (x, z, s, rot, kind, pine, wide = 0) => {
    const con = kind === 'spruce' || kind === 'scots', deep = con ? smooth(25, 40, fairwayInfo(holes, x, z).d) : 0;   // deep woods, 25-40 m+ off any fairway (r5 trees: 'the pine silhouettes along the top edge repeat the same thin spike'): a conifer there may stand up to 25% taller or shorter and 30% broader or slimmer on its own hash, so the skyline mixes squat, broad crowns with tall spires; play never comes near them, so the records barely matter
    const y = height(x, z), D = DIMS[kind], sy = (1.08 - (1 - noise(x * .53 + 17, z * .53 + 23)) * (wide ? .3 : .16) - (con ? (noise(x * 1.37 + 71, z * 1.37 + 3) - .5) * .34 : 0)) * (1 + (noise(x * .83 + 3, z * .83 + 77) - .5) * .5 * deep), g = (1.2 - (1 - noise(x * .47 + 61, z * .47 + 19)) * (wide ? .55 : .36)) * (1 + (noise(x * .91 + 51, z * .91 + 9) - .5) * .6 * deep), lean = wide ? .22 : .12;
    (pine ? pineSpots : decSpots).push({ x, y, z, s, rot, kind, variant: kind + Math.min(VARIANTS[kind] - 1, Math.floor(noise(x * .37 + 13, z * .37 + 5) * VARIANTS[kind])), tx: (noise(x * .61 + 41, z * .61 + 7) - .5) * lean - BENT * Math.sin(rot) * Math.cos(rot), tz: (noise(x * .61 + 3, z * .61 + 29) - .5) * lean + BENT * Math.cos(rot), sy, g });   // BENT: the tip goes BENT x cos²(rot) of its height toward -x, never the other way
    const t = { x, y, z, r: D[0] * s * g, h: D[1] * s * sy, fy: D[2] * s * sy, fr: D[3] * s * (g + sy) / 2 }; trees.push(t); return t;
  };
  for (let gx = -W / 2 + 8; gx < W / 2 - 8; gx += 5) for (let gz = -H / 2 + 8; gz < H / 2 - 8; gz += 5) {
    const x = gx + (rng() - 0.5) * 4.5, z = gz + (rng() - 0.5) * 4.5;
    const { fi, halfW, side, openSide, skip } = stand(x, z);
    const edge = Math.min(W / 2 - Math.abs(x), H / 2 - Math.abs(z));
    const grove=.12+1.35*smooth(.32,.70,noise(x/21+3,z/21+11));
    const prob = edge < 25 ? 0.85 : (fi.d < halfW + 8 ? (fi.hole.tight ? 0.45 : 0.14) : 0.62) * def.trees * grove;   // a tunnel hole's walls are woods, not the usual thinned edge
    if (!skip && rng() < prob) {
      const s = 0.8 + rng() * 0.55, guardian=side*openSide<0 && fi.t>.18 && fi.t<.52 && fi.d<halfW+12, pine = !guardian && noise(x / 90 + 500, z / 90 + 500) > 1 - def.pine;
      const rot = rng() * Math.PI * 2; plant(x, z, s, rot, kindOf(x, z, pine), pine);
    } else if (!skip && fi.d > halfW - 1 && fi.d < halfW + 18 && rng() < 0.18) bushes.push({ x, y: height(x, z), z, s: 0.6 + rng() * 0.8, rot: rng() * 6.3 });
    if (!skip && fi.d < halfW + 10 && rng() < (fi.d < halfW ? 0.05 : 0.3)) for (let k = 0; k < 2; k++) { const tx = x + (rng() - 0.5) * 4, tz = z + (rng() - 0.5) * 4; tufts.push({ x: tx, y: height(tx, tz), z: tz, s: 0.7 + rng() * 0.7, rot: rng() * 6.3 }); }
  }
  // Putt lane: a trunk standing behind a basket reads as a pole growing out of the target, and no framing can parallax one out
  // (it takes ~1 m of camera travel, and the athlete fills that side of the frame). So no tree stands within 2.5 m of the
  // approach line in the 16 m past a basket, nor along the putt camera's sight line out to 35 m: that camera sits over the
  // thrower's left shoulder, so from the approach its line past the pin veers right ~.09 m per metre, widening with the pin's
  // silhouette. Culled after the loop, so the rng stream and every other tree stay put (~2 trees a hole).
  const inLane = t => holes.some(h => { const a = h.way[h.way.length - 2], L = Math.hypot(h.basket[0] - a[0], h.basket[1] - a[1]), ux = (h.basket[0] - a[0]) / L, uz = (h.basket[1] - a[1]) / L, px = t.x - h.basket[0], pz = t.z - h.basket[1], along = px * ux + pz * uz, right = pz * ux - px * uz; return along > 0 && (along < 16 && Math.abs(right) < 2.5 || along < 35 && Math.abs(right - .088 * along) < .8 + .05 * along); });
  for (const l of [trees, pineSpots, decSpots]) for (let i = l.length; i--;) if (inLane(l[i])) l.splice(i, 1);
  // spatial grid for colliders
  const CELL = 12, grid = new Map();
  const key = (i, j) => i * 100000 + j;
  for (const t of trees) { const k = key(Math.floor(t.x / CELL), Math.floor(t.z / CELL)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); }
  let lastK = null, lastList = [];
  const treesNear = (x, z) => {
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL), k = key(i, j);
    if (k === lastK) return lastList;
    lastK = k; lastList = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = grid.get(key(i + a, j + b)); if (l) for (const t of l) lastList.push(t); }
    return lastList;
  };
  // Understorey: young trees (the stand's own species at 30-50% scale, 5-9 m) in the band just inside each tree line, from
  // their own rng so the main layout never moves. They fill the wall low down, between and in front of the mature trunks,
  // so a tree line reads as layered forest rather than a row of poles with sky between them; none within 16 m of a basket,
  // so the putting lane stays open. They are trees like any other: a record for the disc, both LODs.
  const urng = makeRng(seed * 131 + 17);
  for (let gx = -W / 2 + 12; gx < W / 2 - 12; gx += 6) for (let gz = -H / 2 + 12; gz < H / 2 - 12; gz += 6) {
    const x = gx + (urng() - .5) * 5, z = gz + (urng() - .5) * 5, pick = urng(), s = .3 + urng() * .2, rot = urng() * Math.PI * 2;
    const { fi, halfW, skip } = stand(x, z);
    if (skip || fi.d < halfW + 5 || fi.d > halfW + 38 || pick > .5 * def.trees * smooth(.25, .6, noise(x / 17 + 71, z / 17 + 29))) continue;
    if (holes.some(h => Math.hypot(x - h.basket[0], z - h.basket[1]) < 16) || treesNear(x, z).some(t => Math.hypot(t.x - x, t.z - z) < 2.8)) continue;
    const pine = noise(x / 90 + 500, z / 90 + 500) > 1 - def.pine, t = plant(x, z, s, rot, pine ? 'spruce' : kindOf(x, z, false), pine);
    const k = key(Math.floor(x / CELL), Math.floor(z / CELL)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); lastK = null;
  }
  // Framing tree: a broadleaf just off the open side of each tee, ahead of the pad, so the aim shot has one near crown over the
  // clearing (the stands there are 50-100 m out, where the haze leaves them one flat veil) the way a real tee has a tree
  // overhead. Hashed, no rng; a record and grid entry like any tree.
  for (const h of holes) { const w = h.way[1] || h.basket, dx = w[0] - h.tee[0], dz = w[1] - h.tee[1], L = Math.hypot(dx, dz), os = h.idx % 2 ? -1 : 1;
    const x = h.tee[0] + dx / L * FRAME_TREE[0] - dz / L * os * FRAME_TREE[1], z = h.tee[1] + dz / L * FRAME_TREE[0] + dx / L * os * FRAME_TREE[1];
    const { fi, halfW } = stand(x, z);   // not in another hole's fairway, a pond, a pad or another crown
    if (fi.hole !== h && fi.d < halfW || treesNear(x, z).some(t => Math.hypot(t.x - x, t.z - z) < 4) || ponds.some(p => ((x - p.x) / p.rx) ** 2 + ((z - p.z) / p.rz) ** 2 < 1.9) || flats.some(f => Math.hypot(x - f.x, z - f.z) < 7)) continue;
    const t = plant(x, z, FRAME_TREE[2], noise(x, z) * 6.28, 'broad', false), k = key(Math.floor(x / CELL), Math.floor(z / CELL)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); lastK = null; }
  // Edge stand: the tree line's front rank. The main stands keep 7.5-12.5 m off the line, so from the tee the far half of a
  // hole was a bare slope under one hazy row 100 m out. This pass fills the gap between the mown edge and that line, on the
  // guardian side from 40% of the way out and beyond the open side's walking trail from halfway: young trees and mature ones
  // (a birch or spruce nearest the fairway, taller broadleaves and pines behind, whose crowns clear the arch's beam from the
  // tee), so the view down a hole ends in a layered wood with trunks 40-80 m out. Own rng: the main layout, understorey and
  // framing trees stay put. None within 12 m of a basket, past it or in its putt lane (the green stays open), within 40 m of
  // a tee (the arch) or over 10.5 m out on the guardian side (the village). Flagged edge: the dressing is laid out without
  // them, so the props stay exactly where they were. Records and grid like any tree.
  const erng = makeRng(seed * 197 + 29);
  for (let gx = -W / 2 + 12; gx < W / 2 - 12; gx += 3) for (let gz = -H / 2 + 12; gz < H / 2 - 12; gz += 3) {
    const x = gx + (erng() - .5) * 2.6, z = gz + (erng() - .5) * 2.6, pick = erng(), young = erng() < .35, s = young ? .34 + erng() * .2 : .62 + erng() * .4 + .28 * erng(), rot = erng() * Math.PI * 2;
    const { fi, halfW, side, openSide } = stand(x, z), guard = side * openSide < 0, inner = (guard ? 4 : 9) * def.fairwayW;   // the open side's walking trail runs 5-8 m out
    if (!fi.hole || fi.d < inner || fi.d > (guard ? Math.min(halfW + 4, 10.5 * def.fairwayW) : halfW + 6) || fi.t < (guard ? .38 : .5) || fi.t > .995 || pick > .8 * Math.min(1, def.trees * 1.4)) continue;
    if (holes.some(h => Math.hypot(x - h.basket[0], z - h.basket[1]) < 12 || Math.hypot(x - h.tee[0], z - h.tee[1]) < 40) || ponds.some(p => ((x - p.x) / p.rx) ** 2 + ((z - p.z) / p.rz) ** 2 < 1.9) || inLane({ x, z })) continue;
    if (treesNear(x, z).some(t => Math.hypot(t.x - x, t.z - z) < (young ? 2.2 : 3))) continue;
    const front = fi.d < inner + 2.5, pine = front ? noise(x / 13 + 9, z / 13 + 4) > .55 : noise(x / 90 + 500, z / 90 + 500) > 1 - def.pine;
    const t = Object.assign(plant(x, z, (young || front ? s : s + .22) * (young && !guard && fi.t > .6 ? 2 : 1), rot, pine ? (front ? 'spruce' : kindOf(x, z, true)) : front ? 'broad' : kindOf(x, z, false), pine, young || !guard), { edge: 1 });
    const k = key(Math.floor(x / CELL), Math.floor(z / CELL)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); lastK = null;
  }
  // Clearing stand (w2 verdict: past the arch the tee looked onto a bare, evenly lit grass hill with a few crowns on its
  // crest): the open side's clearing, from past the edge stand out to where the main stands begin, gets an open wood of
  // broadleaves with a pine or a birch among them, in groves, so the slope right of the arch reads as trees and trunks at
  // 25-60 m, rows behind rows. Own rng and flagged edge (the dressing and the main layout stay put). None within 28 m
  // of a tee or 16 m of a basket.
  const crng = makeRng(seed * 211 + 43);
  for (let gx = -W / 2 + 12; gx < W / 2 - 12; gx += 4) for (let gz = -H / 2 + 12; gz < H / 2 - 12; gz += 4) {
    const x = gx + (crng() - .5) * 3.6, z = gz + (crng() - .5) * 3.6, pick = crng(), s = .72 + crng() * .5, rot = crng() * Math.PI * 2;
    const { fi, halfW, side, openSide } = stand(x, z);
    if (!fi.hole || side * openSide < 0 || fi.d < (fi.t < .5 ? 9.5 : halfW + 7) * def.fairwayW || fi.d > halfW + 30 || fi.t < .12 || fi.t > .85 || pick > .75 * Math.min(1, def.trees * 1.4) * (.45 + .55 * smooth(.25, .6, noise(x / 19 + 41, z / 19 + 87)))) continue;
    if (holes.some(h => Math.hypot(x - h.basket[0], z - h.basket[1]) < 16 || Math.hypot(x - h.tee[0], z - h.tee[1]) < 26) || ponds.some(p => ((x - p.x) / p.rx) ** 2 + ((z - p.z) / p.rz) ** 2 < 1.9) || flats.some(f => Math.hypot(x - f.x, z - f.z) < 7) || inLane({ x, z })) continue;
    if (treesNear(x, z).some(t => Math.hypot(t.x - x, t.z - z) < 3.6)) continue;
    const pine = noise(x / 23 + 7, z / 23 + 61) > .66, kind = pine ? kindOf(x, z, true) : noise(x / 11 + 5, z / 11 + 3) > .72 ? 'birch' : 'broad';
    const t = Object.assign(plant(x, z, s, rot, kind, pine, 1), { edge: 1 });
    const k = key(Math.floor(x / CELL), Math.floor(z / CELL)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); lastK = null;
  }
  // Back woods (woods round 2, 2026-10-07): Meadows and Bluffs (trees .3 and .22) read as a park, a few trunks on lit grass
  // either side of every hole. def.woods thickens the stands only where play does not go: from 12 m outside the fairway's
  // edge back, none within 45 m of a tee or 28 m of a basket, none in a putt lane, 4 m from any other trunk. So the fairways,
  // the tee clearings and the greens play as they did (tools/qa/fairness.mjs: the medium bot's strokes and tee-shot tree
  // hits, run for run, before and after: at 120 plays a hole, Meadows +.43 -> +.42 strokes over par a hole and Bluffs +.69
  // -> +.69, throws touching a tree 352 -> 348 and 357 -> 360, with 600 and 820 more trees). Own rng: every other layout
  // stays put. Flagged edge: the dressing is laid out without them.
  if (def.woods) { const wrng = makeRng(seed * 223 + 59);
    for (let gx = -W / 2 + 10; gx < W / 2 - 10; gx += 5) for (let gz = -H / 2 + 10; gz < H / 2 - 10; gz += 5) {
      const x = gx + (wrng() - .5) * 4.5, z = gz + (wrng() - .5) * 4.5, pick = wrng(), s = .8 + wrng() * .55, rot = wrng() * Math.PI * 2;
      const { fi, halfW, skip } = stand(x, z);
      if (skip || fi.d < halfW + 12 || pick > .62 * def.woods * (.12 + 1.35 * smooth(.32, .7, noise(x / 21 + 3, z / 21 + 11)))) continue;
      if (holes.some(h => Math.hypot(x - h.tee[0], z - h.tee[1]) < 45 || Math.hypot(x - h.basket[0], z - h.basket[1]) < 28) || inLane({ x, z }) || treesNear(x, z).some(t => Math.hypot(t.x - x, t.z - z) < 4)) continue;
      const pine = noise(x / 90 + 500, z / 90 + 500) > 1 - def.pine, t = Object.assign(plant(x, z, s, rot, kindOf(x, z, pine), pine), { edge: 1 });
      const k = key(Math.floor(x / CELL), Math.floor(z / CELL)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); lastK = null;
    } }
  // Woods shrubs (woods round, 2026-10-07, Disc Golf Masters as the reference): their stands read as woods, green down to
  // the ground; ours read as a park, tall trunks over bare floor with nothing between knee and crown, so through every gap
  // the eye ran on to lit ground 50-100 m back. Shrubs 1.7-3.6 m tall in clumps (their own noise) under the canopy: only
  // where a tree stands within 8 m, none within 18 m of a basket and (planted after the dressing) none on a prop. Scenery
  // only: not in `trees`, so the disc passes through them as it does the edge bushes, and not handed to the dressing, so the
  // props stay put. Own rng: every other layout stays where it was. 3D near the eye, impostors beyond. Tee-stands round:
  // they now grow under the tee clearing's groves too and from 14 m of a tee (was 24), so the stands beside a tee get
  // undergrowth, but 6 m off the fairway's edge (was 4), where errant throws land: a disc resting in one leaves the player
  // standing in a bush, and tools/qa/fairness.mjs counts it. With these rules 6-28 of ~2,000 bot throws a course rest in a
  // shrub, against 10-29 before (Bluffs 6, Lakeshore 10, Meadows 12, Pine Hollow 28).
  const srng = makeRng(seed * 157 + 41), shrubs = [];
  for (let gx = -W / 2 + 10; gx < W / 2 - 10; gx += 4) for (let gz = -H / 2 + 10; gz < H / 2 - 10; gz += 4) {
    const x = gx + (srng() - .5) * 3.6, z = gz + (srng() - .5) * 3.6, pick = srng(), s = .45 + srng() * .5, rot = srng() * Math.PI * 2;
    const { fi, halfW } = stand(x, z);   // stand()'s own skip, less the tee's open clearing
    if (fi.d < halfW + 6 || fi.t < .16 && fi.d < halfW + 15 || pick > .6 * smooth(.3, .62, noise(x / 13 + 37, z / 13 + 53))) continue;
    if (ponds.some(p => ((x - p.x) / p.rx) ** 2 + ((z - p.z) / p.rz) ** 2 < 1.9) || flats.some(f => Math.hypot(x - f.x, z - f.z) < 7)) continue;
    if (holes.some(h => Math.hypot(x - h.basket[0], z - h.basket[1]) < 18 || Math.hypot(x - h.tee[0], z - h.tee[1]) < 14)) continue;
    const near = treesNear(x, z); if (!near.some(t => Math.hypot(t.x - x, t.z - z) < 8) || near.some(t => Math.hypot(t.x - x, t.z - z) < t.r + 1.2)) continue;
    shrubs.push({ x, y: height(x, z), z, s, rot });
  }
  // Edge understory (r4 trees: "the forest edge meets bare dirt without understory"): shrubs 1.3-2.8 m, in clumps
  // along the treeline the tee cameras and the flyover face, 3-18 m off the fairway's edge under a crown. None within 17 m
  // of a tee (a card nearer the lens magnifies into texel steps) or 18 m of a pin. Own rng: every other layout stays put.
  const urng2 = makeRng(seed * 173 + 7);
  for (let gx = -W / 2 + 10; gx < W / 2 - 10; gx += 2.5) for (let gz = -H / 2 + 10; gz < H / 2 - 10; gz += 2.5) {
    const x = gx + (urng2() - .5) * 2.3, z = gz + (urng2() - .5) * 2.3, pick = urng2(), s = .34 + urng2() * .4, rot = urng2() * Math.PI * 2;
    const { fi, halfW } = stand(x, z);
    if (fi.d < halfW + 3 || fi.d > halfW + 18 || pick > .85 * smooth(.25, .5, noise(x / 8 + 13, z / 8 + 71))) continue;
    if (ponds.some(p => ((x - p.x) / p.rx) ** 2 + ((z - p.z) / p.rz) ** 2 < 1.9) || flats.some(f => Math.hypot(x - f.x, z - f.z) < 7) || inLane({ x, z })) continue;
    if (holes.some(h => Math.hypot(x - h.basket[0], z - h.basket[1]) < 18 || Math.hypot(x - h.tee[0], z - h.tee[1]) < 17)) continue;
    const near = treesNear(x, z); if (!near.some(t => Math.hypot(t.x - x, t.z - z) < 9) || near.some(t => Math.hypot(t.x - x, t.z - z) < t.r + 1)) continue;
    shrubs.push({ x, y: height(x, z), z, s, rot });
  }
  // Intro understory (r5 intro, against the previous build: 'under the left tree line the undergrowth is thin and patchy, bare
  // soil between the trunks, trees stuck into dirt'): the guardian side's woods, which the hole's flyover looks across from the
  // tee to halfway, get a continuous low layer, knee to chest high (0.9-1.7 m), 2-20 m off the fairway's edge, unclumped, so
  // the edge stand reads as one wall of growth down to the turf. Mobile only, where shrubs are one instanced card each and cast
  // nothing (Full's 3D shrubs within 62 m would cost the tee's last triangles). Own rng: every other layout stays put; the same
  // prop, pin, tee and trunk clearances as the woods shrubs.
  if (quality === 'low') { const irng = makeRng(seed * 181 + 23);
    for (let gx = -W / 2 + 10; gx < W / 2 - 10; gx += 2) for (let gz = -H / 2 + 10; gz < H / 2 - 10; gz += 2) {
      const x = gx + (irng() - .5) * 1.9, z = gz + (irng() - .5) * 1.9, pick = irng(), s = .25 + irng() * .2, rot = irng() * 6.3;
      const { fi, halfW, side, openSide } = stand(x, z);
      if (!fi.hole || side * openSide > 0 || fi.d < halfW + 2 || fi.d > halfW + 28 || fi.t < .15 || fi.t > .72 || pick > .55) continue;
      if (ponds.some(p => ((x - p.x) / p.rx) ** 2 + ((z - p.z) / p.rz) ** 2 < 1.9) || flats.some(f => Math.hypot(x - f.x, z - f.z) < 7) || inLane({ x, z })) continue;
      if (holes.some(h => Math.hypot(x - h.basket[0], z - h.basket[1]) < 18 || Math.hypot(x - h.tee[0], z - h.tee[1]) < 20)) continue;
      if (treesNear(x, z).some(t => Math.hypot(t.x - x, t.z - z) < t.r + .8)) continue;
      shrubs.push({ x, y: height(x, z), z, s, rot });
    } }
  // Under crowns the turf goes thin and darker (shade-starved grass: a dry weight) and litter collects (duff splat);
  // earth shows at the trunk base. Colour and splat weights only: no height change.
  // Tee-stands round: up to 40% darker under a crown (was 20%) and less of the pale dry grass (.15, was .4): from the tee the
  // floor under the side stands was a sandy tan that read as sunlit even in their shade.
  // w7 putt: round each pin the ground is a mown green, not forest floor. The reference's midground past the basket is a
  // sunlit lawn crossed by long trunk shadows (w7-1 verdicts: our duff-brown floor "reads flat overcast, nothing lit by a
  // sun"): within ~24 m of a basket (frayed out to ~34) the crowns' duff, shade-dry and tint give way to the fairway's
  // turf; the trodden approach and the worn ring at the pole (terrain section) stay, and trunk feet keep their bare earth.
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i); let shade = 0, duff = 0, bare = 0, lawn = 0;
    for (const h of holes) { const bx = x - h.basket[0], bz = z - h.basket[1], bd = Math.hypot(bx, bz), L = Math.hypot(h.basket[0] - h.tee[0], h.basket[1] - h.tee[1]), past = (bx * (h.basket[0] - h.tee[0]) + bz * (h.basket[1] - h.tee[1])) / L;
      if (bd < 70) lawn = Math.max(lawn, 1 - smooth(22, 34, bd - Math.min(Math.max(past, 0), 50) * .55 + (noise(x / 6 + 13, z / 6 + 41) - .5) * 8)); }   // drawn out past the pin, so the putt looks down a green to the far tree line
    for (const t of treesNear(x, z)) { const d = Math.hypot(x - t.x, z - t.z); shade += smooth(t.fr * 1.7, t.fr * .3, d); duff += smooth(t.fr * 1.4, t.fr * .4, d); bare += smooth(t.r * 5 + .6, t.r * 1.5, d); }
    const k = 1 - Math.min(1, shade) * .4 * (1 - lawn); colors[i * 3] *= k; colors[i * 3 + 1] *= k; colors[i * 3 + 2] *= k;
    if (lawn > 0) { tmp.setRGB(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2]).lerp(cFair, lawn * .85); colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
      turf[i * 4] = Math.max(turf[i * 4], lawn * .9); splats[i * 4 + 3] *= 1 - lawn * .85; }
    splats[i * 4 + 2] = Math.max(splats[i * 4 + 2], Math.min(1, duff) * .9 * (1 - lawn)); splats[i * 4] = Math.max(splats[i * 4], Math.min(1, bare) * .7);
    splats[i * 4 + 3] = Math.max(splats[i * 4 + 3], Math.min(1, shade) * .15 * (1 - lawn));
  }

  const bark = texture('bark', { repeat: [1, 3] });
  const trunkMat = bark ? toonMaterial({ map: bark, roughness: .95 }) : paintDetail(toonMaterial({ color: '#986541' }), 'bark');
  const leafMat = paintDetail(windMaterial(toonMaterial({ color: '#ffffff', vertexColors: true, roughness: .82 }), windClock), 'leaf');
  const pineMat = paintDetail(windMaterial(toonMaterial({ color: '#ffffff', vertexColors: true, roughness: .82 }), windClock), 'pine');
  const blob = (r, detail, amp) => {
    // Indexed round surfaces retain smooth vertex normals after the contour is shaped.
    const g=new THREE.SphereGeometry(r,detail===1?12:18,detail===1?7:12),p=g.attributes.position;
    for(let i=0;i<p.count;i++) {
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i),k=1+(noise(x*1.3+40,y*1.3+z*.7+40)-.5)*amp;
      p.setXYZ(i,x*k,y*k,z*k);
    }
    g.computeVertexNormals();return g;
  };
  const shift = (g, x, y, z) => g.translate(x, y, z);
  const pineTrunk = shift(new THREE.CylinderGeometry(0.16, 0.34, 6, 7), 0, 3, 0);
  // Blender crowns share the existing wind material, instance transforms and cells.
  const pineVariants = [0,1,2].map(variant => canopyGeometry('pine',variant));
  const shadeCrown = (g, lightness = 1) => {
    const n=g.attributes.normal, c=new Float32Array(n.count*3);
    for(let i=0;i<n.count;i++) {
      // Painted overlap shading follows each lobe, giving sheltered undersides volume.
      // No screen-space pass or extra material; merged crowns remain one instanced draw.
      const gain=(.64 + .36 * smooth(-.30,.75,n.getY(i))) * lightness;
      c[i*3]=gain; c[i*3+1]=gain; c[i*3+2]=gain;
    }
    g.setAttribute('color',new THREE.BufferAttribute(c,3));return g;
  };
  const decTrunk = mergeGeometries([shift(new THREE.CylinderGeometry(0.2, 0.4, 4.2, 7), 0, 2.1, 0), shift(new THREE.CylinderGeometry(0.08, 0.16, 2.6, 5).rotateZ(0.6), 0.9, 4.2, 0.2), shift(new THREE.CylinderGeometry(0.08, 0.16, 2.4, 5).rotateZ(-0.7).rotateY(1.2), -0.8, 4.1, -0.4)]);
  const decVariants = [0,1,2].map(variant => canopyGeometry('deciduous',variant));
  const bushGeo = shadeCrown(blob(1, 1, 0.6).scale(1, 0.75, 1).translate(0, 0.5, 0));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  // Tree LOD. Full draws the Blender trees within treeNear (62 m) of the eye and a camera-facing impostor beyond; Lite within 40 m
  // (gauntlet r2 clarity: its all-impostor woods read as blocky magnified cards over the tee). Both sides test the same eye, refreshed every quarter second by treeLod() from update(),
  // per tree in the vertex shader, so every tree is exactly one of the two. Each variant/material pair is one instanced mesh
  // that treeLod() refills from a 32 m grid with just the trees near the eye (plus a 4 m margin, so the shader decides), so
  // a frame submits one draw per pair and only near trees, and the tick's work scales with the trees near the eye.
  const treeEye = { value: new THREE.Vector3(1e9, 0, 1e9) }, treeNear = { value: quality === 'low' ? 40 : 62 }, nearSets = [];
  const treeDisc = { value: new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - def.sun[2]), THREE.MathUtils.degToRad(def.sun[3])) };   // the sun's visible disc (the sky section's discDir)
  const treeKeep = { value: 0 };   // how much of the far squeeze below the putt gives back (update(): PUTT_AIR.keep)
  const CONIFER_LIGHT = .35;   // a conifer's share of the clump, back and wrap light (planted())
  const farLight = { value: new THREE.Vector3(1, .5, 1) };   // Mobile's far cards (canopy(), the impostor's light): the back light's gain, how much of the card's self-shadow falls on it, the shell light's gain (scene.userData.sun.far, for a live A/B)
  const treeAir = { value: 0 };   // 1 round the pin, 0 elsewhere (update(): PUTT_AIR's putt factor): how much of the glare exemptions below the putt's air takes back. The putt looks within ~20° of the low sun, where the tee's dark rim-lit silhouettes left the woods 30-80 m past the pin with half the haze and full contrast (w7-2: "far trunks as dark and saturated as the near birches")
  let lodT = -1;
  const LOD_CELL = 32, lodKey = (i, j) => i * 100000 + j;
  // Behind the eye: a 3D tree over 15 m behind the camera plane never enters the frame (the view cone is under 50 deg each side,
  // so that is a 40 deg margin for a quarter second of turning), and with the sun ahead its shadow falls further behind too;
  // with the sun behind, the margin grows by the shadow's reach. About a third of the near trees, drawn three times each.
  const lodSun = (v => new THREE.Vector2(v.x, v.z).normalize())(new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - def.sun[0]), THREE.MathUtils.degToRad(def.sun[1]))), lodReach = 22 / Math.tan(THREE.MathUtils.degToRad(def.sun[0]));
  // In the lens: a set that casts nothing (the conifers' sprays, whose old cards cast as their '-shadow' proxies: planted(); Full's
  // woods shrubs) draws only for the camera, so past 8 m it leaves out a tree whose crown (9 m round its trunk) lies wholly outside
  // the view's half-width (widened for the pitch) plus 15 deg. A turn of 6 deg, a 2 m move or a lens change refreshes the sets at
  // once, not on the tick, so no crown is missing when it comes into view (the turn stays well inside the margin, and a 2 m move
  // swings a tree 8 m off by at most 14 deg, inside the 9 m crown's allowance). The phone's Pine putt drew 65 conifers' sprays
  // within 44 m, most of them off to the sides (gauntlet r4 trees verify: +6.5% triangles). Merged onto r3 the Desktop tee sat at
  // 2.31M of its 2.3M with r4's 25 deg / 12 deg / 4 m; 15 / 6 / 2 m draw 27k fewer there (the refresh is a few hundred instances).
  const lodLook = new THREE.Vector3(), lodSeen = new THREE.Vector3(), lodAt = new THREE.Vector3(1e9, 0, 1e9); let lodFov = 0;
  const treeLod = (view, t, focus, cam) => { if (cam) cam.getWorldDirection(lodLook);
    if (t - lodT < .25 && !(cam && (lodLook.dot(lodSeen) < .9945 || view.distanceToSquared(lodAt) > 4 || Math.abs(cam.fov - lodFov) > 2))) return; lodT = t; treeEye.value.copy(view);
    let fx = focus ? focus.x - view.x : 0, fz = focus ? focus.z - view.z : 0; const fl = Math.hypot(fx, fz); if (fl > 1) { fx /= fl; fz /= fl; } else fx = fz = 0;
    const back = 15 + Math.max(0, -(fx * lodSun.x + fz * lodSun.y)) * lodReach;
    let lx = 0, lz = 0, cone = 9;   // the lens's heading in plan and the cone's half-angle (rad; 9: no cone)
    if (cam) { lodSeen.copy(lodLook); lodAt.copy(view); lodFov = cam.fov; const pl = Math.hypot(lodLook.x, lodLook.z), tv = Math.tan(cam.fov * Math.PI / 360), tilt = Math.asin(Math.min(1, Math.abs(lodLook.y))) + Math.atan(tv);
      if (pl > .2 && tilt < 1.4) { lx = lodLook.x / pl; lz = lodLook.z / pl; cone = Math.atan(tv * cam.aspect / Math.cos(tilt)) + .26; } }   // the frustum's far corners spread wider in plan the more it pitches
    const R = treeNear.value + 4, i0 = Math.floor((view.x - R) / LOD_CELL), i1 = Math.floor((view.x + R) / LOD_CELL), j0 = Math.floor((view.z - R) / LOD_CELL), j1 = Math.floor((view.z + R) / LOD_CELL);
    for (const { im, mats, cols, pos, byCell, lens } of nearSets) {
      const dm = im.instanceMatrix, dc = im.instanceColor, c = lens ? cone : 9; let n = 0;
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const k of byCell.get(lodKey(i, j)) || []) {
        const dx = pos[k * 2] - view.x, dz = pos[k * 2 + 1] - view.z, d2 = dx * dx + dz * dz; if (d2 > R * R || dx * fx + dz * fz < -back) continue;
        if (c < 3 && d2 > 64) { const d = Math.sqrt(d2); if (Math.acos(Math.max(-1, Math.min(1, (dx * lx + dz * lz) / d))) - Math.atan(9 / d) > c) continue; }
        dm.array.set(mats.subarray(k * 16, k * 16 + 16), n * 16); if (dc) dc.array.set(cols.subarray(k * 3, k * 3 + 3), n * 3); n++;
      }
      im.count = n; dm.clearUpdateRanges(); dm.addUpdateRange(0, n * 16); dm.needsUpdate = true;
      if (dc) { dc.clearUpdateRanges(); dc.addUpdateRange(0, n * 3); dc.needsUpdate = true; }
    } };
  const near3d = mat => { const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey; mat.onBeforeCompile = s => { prev.call(mat, s); s.uniforms.treeEye = treeEye; s.uniforms.treeNear = treeNear;
    s.vertexShader = 'uniform vec3 treeEye;uniform float treeNear;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      #ifdef USE_INSTANCING
      if (distance(instanceMatrix[3].xz, treeEye.xz) > treeNear) gl_Position = vec4(2., 2., 2., 1.);
      #endif`); }; mat.customProgramCacheKey = () => prevKey.call(mat) + '|near3d'; return mat; };
  // Canopy gaps, in the leaves' shadow pass only: a crown's cards overlap so densely that it cast one solid pool and the
  // woods floor went evenly dim, trunk shadows lost inside it. Light-plane noise (columns along the sun's ray, fixed to the
  // unswayed crown) cuts holes 1-3 m across clean through each crown, so the ground takes sunlit patches between long
  // trunk shadows (trunks and stems keep casting whole). Crowns shade themselves by the same map, so their depths keep
  // most of their shade. gapSun: toward the key sun (the sky section's sunDir), and the cut: .75 opens about half the crown.
  // gapHole: the pin (x, z) and the cut within 15 m of it. It was 1.3, which opened every crown there and left the putt
  // lawn one even sunlit sheet crossed only by trunk bars; .96 lets the crowns over the green cast dappled pools again. w4 putt
  // verdicts at .96: the floor round the pin sat in one shade with shapeless smears, basket and flags casting nothing; 1.15
  // puts sun on it again, crossed by trunk, flag and pole shadows and crown pools. w4-3 putt verdict at 1.15 everywhere
  // near the pin: "the whole foreground floor evenly sunlit under a dense dark canopy". So the open cut is now a clearing
  // on the far side of the pin, measured where a leaf's shadow lands (its point carried down the sun ray to the pin's
  // height, not the leaf's own x, z: at 24° a crown 15 m up shades ground 34 m away): the pin and the lawn past it in
  // sun (gapHole.z), and from 1 m short of it toward the tee (gapAim.xy, ramping over 2 m from gapAim.z) the crowns keep
  // most of their cards (gapAim.w), so the near floor sits in shade with scattered sun pools and the lit ground round the
  // pin reads as a clearing; past 15-35 m the course-wide cut (gapSun.w). Measured at 640x360 on the critic's floor box:
  // luma 116 before, 79 after, the reference 77. gapHole.w: the pin's ground height. setHole() aims both. w7: the green past the
  // pin is now a mown lawn (the reference's sunlit grass crossed by long trunk shadows), so it takes more sun (1.15 -> 1.5)
  // and the trodden approach keeps more of its canopy (.75 -> .4) from the pin itself (gapAim.z -1 -> 0), so the pin, its
  // shadow and the lawn stand in sun and the floor nearest the lens in open shade, as in the reference (floor luma at
  // 640x360: mid band 107 -> 116, the reference 129; bottom band 62 -> 72, the reference 69).
  const gapSun = { value: new THREE.Vector4(...new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - def.sun[0]), THREE.MathUtils.degToRad(def.sun[1])).toArray(), .95) }, gapHole = pin, gapAim = { value: new THREE.Vector4(0, 1, 0, .4) }, gapReach = { value: new THREE.Vector3(15, 35, 3.2) };   // gapReach: where gapHole's cut gives way to the course-wide one (m from the pin, where the shadow lands); update() widens it at the putt
  const canopyGaps = (mat, open = 1) => { if (!mat.alphaTest) return mat; const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey; mat.onBeforeCompile = s => { prev.call(mat, s); s.uniforms.gapSun = gapSun; s.uniforms.gapHole = gapHole; s.uniforms.gapAim = gapAim; s.uniforms.gapReach = gapReach;
    s.vertexShader = 'varying vec3 vGap;\n' + (s.vertexShader.includes('#include <project_vertex>') ? s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 g = vec4(position, 1.);
      #ifdef USE_INSTANCING
      g = instanceMatrix * g;
      #endif
      vGap = (modelMatrix * g).xyz; }`) : s.vertexShader.replace('gl_Position = projectionMatrix * mvPosition;', '$& vGap = (modelMatrix * vec4(transformed, 1.)).xyz;'));   // an impostor card writes its own projection, and its `transformed` is already the sun-facing card in world space
    s.fragmentShader = `uniform vec4 gapSun, gapHole, gapAim;uniform vec3 gapReach;varying vec3 vGap;
      float gapHash(vec2 p) { vec3 q = fract(p.xyx * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float gapNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(gapHash(i), gapHash(i + vec2(1., 0.)), f.x), mix(gapHash(i + vec2(0., 1.)), gapHash(i + 1.), f.x), f.y); }
      ` + s.fragmentShader.replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
      { vec3 r = normalize(cross(vec3(0., 1., 0.), gapSun.xyz)), u = cross(gapSun.xyz, r); vec2 p = vec2(dot(vGap, r), dot(vGap, u)) / gapReach.z;
        vec2 land = vGap.xz - gapSun.xz * max(vGap.y - gapHole.w, 0.) / gapSun.y - gapHole.xy;
        if (gapNoise(p) + gapNoise(p * 2.3 + 7.) * .5 + gapNoise(p * 5.3 + 3.) * .25 < ${open.toFixed(2)} * mix(mix(gapHole.z, gapAim.w, smoothstep(gapAim.z, gapAim.z + 2., dot(land, gapAim.xy))), gapSun.w, smoothstep(gapReach.x, gapReach.y, length(land)))) discard; }`); };
    mat.customProgramCacheKey = () => prevKey.call(mat) + '|gaps' + open; return mat; };
  const inst = (geo, mat, spots, colorFn, shadow = true, lod = false) => {
    if (lod) {   // near-tree set: every tree's matrix and tint precomputed, drawn only once treeLod() picks it
      const n = spots.length, mats = new Float32Array(n * 16), cols = colorFn ? new Float32Array(n * 3) : null, pos = new Float32Array(n * 2), byCell = new Map();
      spots.forEach((s, i) => { e.set(s.tx || 0, s.rot, s.tz || 0); q.setFromEuler(e); v.set(s.x, s.y - .15, s.z); sc.set(s.s * (s.g || 1), s.s * (s.sy || 1), s.s * (s.g || 1)); m.compose(v, q, sc).toArray(mats, i * 16);
        if (colorFn) colorFn(s).toArray(cols, i * 3); pos[i * 2] = s.x; pos[i * 2 + 1] = s.z;
        const k = lodKey(Math.floor(s.x / LOD_CELL), Math.floor(s.z / LOD_CELL)); if (!byCell.has(k)) byCell.set(k, []); byCell.get(k).push(i); });
      const im = new THREE.InstancedMesh(geo, mat, n); im.count = 0; im.frustumCulled = false;   // it always surrounds the eye
      if (colorFn) im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: mat.alphaTest ? mat.map : null, alphaTest: mat.alphaTest || 0 });
      im.customDepthMaterial = canopyGaps(near3d(windMaterial(depth, windClock))); depth.dispose();   // leaf cards cut their shadows out too: the sun gets through a crown only where its cards leave gaps
      im.castShadow = shadow; im.receiveShadow = true; group.add(im); nearSets.push({ im, mats, cols, pos, byCell, lens: !shadow });   // lens: only the camera sees it (treeLod)
      return;
    }
    const cells=new Map(), size=64;
    for(const s of spots){const key=Math.floor(s.x/size)+','+Math.floor(s.z/size);if(!cells.has(key))cells.set(key,[]);cells.get(key).push(s);}
    for(const cell of cells.values()){
      const im=new THREE.InstancedMesh(geo,mat,cell.length);
      cell.forEach((s,i)=>{e.set(s.tx||0,s.rot,s.tz||0);q.setFromEuler(e);v.set(s.x,s.y-.15,s.z);sc.set(s.s*(s.g||1),s.s*(s.sy||1),s.s*(s.g||1));m.compose(v,q,sc);im.setMatrixAt(i,m);if(colorFn)im.setColorAt(i,colorFn(s));});
      if(quality!=='low'){const depth=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking,map:mat.alphaTest?mat.map:null,alphaTest:mat.alphaTest||0});im.customDepthMaterial=windMaterial(depth,windClock);depth.dispose();}   // leaf cards cut their shadows out too
      im.castShadow=shadow;im.receiveShadow=true;im.instanceMatrix.needsUpdate=true;if(im.instanceColor)im.instanceColor.needsUpdate=true;
      im.computeBoundingSphere();im.computeBoundingBox();group.add(im);clusters.push(im);
    }
  };
  const col = new THREE.Color();
  // Full: the Blender trees (tools/build-trees.py over the tools/build-foliage.py atlas). A variant is a branch skeleton
  // ('bark' / 'bark_birch') plus leaf-spray cards ('leaves'), one near-tree set per variant and material (see treeLod) with a
  // per-tree tint. Wood and leaves share the wind, so the limbs carry their clumps as they sway, and both cast shadows.
  const full = quality !== 'low', leafAtlas = texture('leaves', { clamp: true, flipY: false }), leafNormals = texture('leaves_n', { clamp: true, flipY: false, srgb: false });   // both tiers: Lite's near crowns were impostor cards magnified 2-3x (256 x 512 a tree), blocky 8-bit leaf clumps at native resolution; within 40 m (an impostor texel about a pixel there) it draws the 3D trees too, ~1.5k triangles each
  // Canopy shading on top of three's PBR loop. Vertex colour rgb tints the albedo and its alpha is the build's sky visibility,
  // which dims ambient light fully and sunlight a little (the shadow map does the rest), so sunlit clumps stay bright while the
  // core of the crown and the limbs inside it fall dark. Leaves (leaf = true) also: the build bakes each leaf normal away from
  // its clump and the crown axis and the double-sided flip is dropped, so both faces of a card light as the crown surface
  // (every clump has a lit and a shaded side) and the atlas normal map tilts each leaf on top; a leaf turned from the sun
  // passes it through as a warm yellow-green, strongest looking into the sun (thin-leaf translucency), and directLight.color
  // still carries the shadow after three's directional loop, so leaves in shade do not glow; specular is damped to a third
  // (a matte blade against the low sun otherwise reads as grey sheen); alpha grows with the mip level (capped, so a card seen
  // edge-on does not fill in) so distant crowns keep their coverage. An impostor overwrites bakedAO and leafMask from its maps,
  // takes sunThin and crownDepth from its baked crown depth and sets sunOcc, the self-shadow the shadow map gives the 3D crowns.
  // Crown depth (round 6: a crown read as one evenly lit lime wall of cards). A 3D crown (`crown` = its variant's envelope) knows
  // where each fragment sits in it: crownDepth, 0 at the heart and 1 at the envelope, darkens and greys the albedo toward the
  // heart (to 30% of a half-saturated leaf, with depth squared), so a gap in the leaves shows a dark interior; sunThin is how much
  // crown the sun has to cross to reach the fragment (the chord to the envelope along the light, through foliage that lets
  // e^-.6 per metre through), and it gates the back-light glow and the leaf-to-leaf fill, so a crown against the sun is dark at
  // its core with only the thin rim lit, not lit through. The leaves' albedo is 20% desaturated on Full (saturation round, 2026-10-07:
  // 45% left every crown grey-olive, foliage saturation .24-.41 in the top half of a frame against Disc Golf Masters' .40-.54).
  const canopy = (mat, leaf = true, crown = null, open = 1) => { const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey; mat.onBeforeCompile = s => { prev.call(mat, s);
    if (crown) {   // a 3D crown: where this fragment sits in its variant's crown envelope (see crownOf, per instance scale), and a random per clump
      s.uniforms.treeCrown = { value: crown }; s.uniforms.treeOpen = { value: open };   // open: how much of the sky-hole and pocket cuts below this crown takes (planted(): none on a conifer)
      s.vertexShader = 'uniform vec4 treeCrown;varying vec3 vCrownP;varying vec2 vCrownR;varying float vClump;\n' + s.vertexShader.replace('#include <fog_vertex>', `#include <fog_vertex>
        #ifdef USE_INSTANCING
        { mat4 im = modelMatrix * instanceMatrix; float r = mix(treeCrown.y, treeCrown.z, saturate((transformed.y - treeCrown.x) / (2. * treeCrown.w) + .5));
          vCrownR = vec2(length(im[0].xyz) * r, length(im[1].xyz) * treeCrown.w);
          vCrownP = ((im * vec4(transformed, 1.)).xyz - (im * vec4(0., treeCrown.x, 0., 1.)).xyz) / vCrownR.xyx;
          vClump = fract(sin(dot(vColor.rgb, vec3(12.9898, 78.233, 37.719)) * 43.758) * 437.585); }
        #endif`);
      s.fragmentShader = `#define CROWN
#define CLUMP_LIGHT 1.6
#define SKY_HOLES .9
#define CROWN_NORMAL .6
#define CROWN_CORE_CUT .85
uniform float treeOpen;
varying vec3 vCrownP;varying vec2 vCrownR;varying float vClump;
float crownHash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float crownNoise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(crownHash(i), crownHash(i + vec3(1, 0, 0)), f.x), mix(crownHash(i + vec3(0, 1, 0)), crownHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(crownHash(i + vec3(0, 0, 1)), crownHash(i + vec3(1, 0, 1)), f.x), mix(crownHash(i + vec3(0, 1, 1)), crownHash(i + 1.), f.x), f.y), f.z); }
` + s.fragmentShader;
    }
    s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `float bakedAO = 1., leafMask = 1., sunOcc = 1., anyFace = 0., crownDepth = 1., sunThin = 1.;
      #if defined( USE_COLOR_ALPHA )
      diffuseColor.rgb *= vColor.rgb; bakedAO = vColor.a;
      #elif defined( USE_COLOR )
      diffuseColor.rgb *= vColor;
      #endif
      #ifdef CROWN
      crownDepth = saturate(length(vCrownP));
      // clump-scale light and shade (w3: "a grainy speckle of same-sized flecks at even density"): crown-space patches ~1 m
      // across run 30% darker to 25% brighter, so the variation that survives at 640 px is clump against clump
      float crownN = crownNoise(vCrownP * 2.4 + 17.);
      diffuseColor.rgb *= .7 + .55 * crownNoise(vCrownP * 4.5 + 3.);
      #endif`).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.indirectDiffuse *= bakedAO; reflectedLight.directDiffuse *= mix(1., bakedAO, .3) * sunOcc;` + (leaf ? `
      reflectedLight.directSpecular *= .3 * bakedAO; reflectedLight.indirectSpecular *= .3 * bakedAO;
      reflectedLight.indirectDiffuse *= mix(vec3(1.), vec3(1.5, 1.45, .8), leafMask);   // a thin blade takes sky light on both faces, and inside a canopy that light comes filtered yellow-green through other leaves (the shaded side of a stand reads olive, not the sky's teal)
      #ifdef CROWN
      reflectedLight.indirectDiffuse *= mix(vec3(.75, .92, 1.5), vec3(1.), crownDepth);   // but the heart of a 3D crown sits in the sky's own cooler fill (w3 critics read its shade as black-olive)
      #endif
      #if NUM_DIR_LIGHTS > 0
      { vec3 L = directionalLights[0].direction, sun = directionalLights[0].color, V = -normalize(vViewPosition);
        #ifdef CROWN
        { vec3 sN = (vec4(L, 0.) * viewMatrix).xyz / vCrownR.xyx; float a = dot(sN, sN), b = dot(vCrownP, sN), c = dot(vCrownP, vCrownP) - 1.;
          sunThin = exp(-.6 * max(0., (-b + sqrt(max(b * b - a * c, 0.))) / a)); }
        #endif
        // forward scatter peaks toward the visible disc (low in the frame at the tee), not the high key light that casts the shadows;
        // within a few degrees of the disc thin foliage blazes (the tight lobe), so crowns against the sun ring it with light. The
        // lobes are narrow: a crown well off the sun's line (the stand across the fairway) falls back to shaded green instead of
        // carrying the same glowing halo as the ones against the sun
        float disc = saturate(dot(V, normalize((viewMatrix * vec4(treeDisc, 0.)).xyz)));
        float into = max(pow(saturate(dot(V, L)), 3.), pow(disc, 6.)) + 1.5 * pow(disc, 60.);
        float thru = mix(saturate(.3 - dot(normal, L)), .6, anyFace) * (.1 + 1.5 * into) * leafMask * mix(.4, 1., bakedAO) * sunThin * mix(1., .25, smoothstep(40., 110., length(vViewPosition)));
        #ifdef CROWN
        thru *= mix(.2, 1., smoothstep(.2, .8, vClump)) * mix(CONIFER_LIGHT, 1., treeOpen);   // clump to clump the light gets through or does not: broken highlights, not one even halo on every pad
        #endif
        // light reaches a back-lit leaf through several leaves, not only through gaps: soften its shadow to 35% for this term
        float lit = mix(.35, 1., dot(directLight.color, vec3(1.)) / max(dot(sun, vec3(1.)), 1e-4));
        reflectedLight.directDiffuse += diffuseColor.rgb * sun * lit * RECIPROCAL_PI * thru * vec3(.95, .95, .56);   // olive, not chartreuse or cream (w3: gold read as cream glare under the bloom)
        // sunlight scattered leaf to leaf through the crown: a soft yellow-green fill that follows the sun, not the shadow map,
        // so the shaded side of a back-lit crown reads green instead of black (a fifth of it at the heart of the crown)
        reflectedLight.indirectDiffuse += diffuseColor.rgb * sun * RECIPROCAL_PI * .26 * mix(.4, 1., bakedAO) * mix(.2, 1., sunThin) * leafMask * vec3(1., 1., .6);
        ${full ? '' : `#ifdef CROWN
        // Mobile's shaded side (gauntlet r4: "flat, dark paper cut-outs", 9% of the foliage under value .15 looking into a
        // stand): with no bloom or aerial pass to lift it, a card turned from the sun fell straight to the fills, so each crown
        // split into lit cards and black ones. A thin blade wraps the light past its terminator (Lambert wrapped by .8) and
        // passes it through its back face, most looking into the sun and least through a thick crown (sunThin), warm as the
        // transmitted light is; both carry the shadow (lit) and the crown's core dimming below, so the heart stays dark.
        { float ndl = dot(normal, L), wrap = saturate((ndl + .8) / 1.8) - saturate(ndl);
          reflectedLight.directDiffuse += diffuseColor.rgb * sun * lit * RECIPROCAL_PI * mix(CONIFER_LIGHT, 1., treeOpen) * (1.5 * wrap * vec3(1., 1., .8) + saturate(-ndl) * (.3 + into) * mix(.3, 1., sunThin) * vec3(.95, .95, .5)); }
        #elif defined(IMPOSTOR)
        // The far card takes the same light, or a crown stepped darker and bluer as it swapped to its card 40 m out, most of
        // all against the sun (crown-probe --ring, phone, mean step over 8 bearings: spruce hue +10 deg, value -.05; broadleaf
        // +9 to +14 deg, -.07; 20-28 deg on the back-lit bearings. Desktop's swap at 62 m sits in its aerial veil: no step).
        // The wrap and back light as above, half under the card's own self-shadow, and only looking toward the sun: side-lit
        // and front-lit a card was already as warm as its crown. And the 3D crown's clump light on the sun-side shell, by the
        // card's crown normal. Each by its species' share (FAR_LIGHT): now 1-5 deg and -.04 to +.01.
        { float ndl = dot(normal, L), wrap = saturate((ndl + .8) / 1.8) - saturate(ndl), face = saturate((ndl + .5) / 1.5);
          reflectedLight.directDiffuse += diffuseColor.rgb * sun * lit * RECIPROCAL_PI * leafMask * (vImpLight.x * farLight.x * smoothstep(-.2, .6, dot(V, L)) * mix(1., mix(.35, 1., sunOcc), farLight.y) * (1.5 * wrap * vec3(1., 1., .8) + saturate(-ndl) * (.3 + into) * mix(.3, 1., sunThin) * vec3(.95, .95, .5))
            + vImpLight.y * farLight.z * face * face * vec3(1.05, 1., .66)); }
        #endif`}
        #ifdef CROWN
        // Clump light (a crown past 30 m read as one flat dark-green mass under the haze): the crown's sun-side shell, lit by
        // the crown-sphere normal with wrap, breaks into warm yellow-green clumps, clump by clump bright or dim, and its heart
        // falls dark, so light and shade inside a crown carry through the veil.
        { vec3 o = normalize(vCrownP + vec3(0., 1e-4, 0.)), Lw = (vec4(L, 0.) * viewMatrix).xyz;
          float shell = smoothstep(.5, 1., crownDepth), face = saturate((dot(o, Lw) + .5) / 1.5);
          reflectedLight.directDiffuse *= mix(.45, 1., smoothstep(.3, .9, crownDepth));
          reflectedLight.directDiffuse += diffuseColor.rgb * sun * lit * RECIPROCAL_PI * CLUMP_LIGHT * mix(CONIFER_LIGHT, 1., treeOpen) * shell * face * face * mix(.15, 1.3, vClump) * vec3(1.05, 1., .66); }
        #endif
      }
      #endif` : ''));
    // 3D leaves sample the atlas half a mip sharper: at 40-60 m the default level had blurred each spray into a soft blob
    // w3 verdicts: at 640 px the crowns read as per-pixel speckle, a lit leaf beside a dark one on every texel, where the
    // reference varies clump to clump. So the leaf shape (alpha) stays sharp but its colour comes 2.5 mips blurrier: one spray
    // is one soft tone and the variation that reads is the clumps' light and shade, not leaf-to-leaf albedo noise.
    // Mobile instead reads shape and colour together 1.5 mips softer, in one lookup (one fetch fewer): on a phone each spray's
    // 3-10 cm leaves land on 1-3 pixels, and the sharp cut-outs speckled into "noisy green masses with crunchy bright edges"
    // (ChatGPT, blind A/B; Desktop's bloom and grade soften the same edges, Mobile has no post pass). The coarser coverage merges
    // the small leaves into soft clumps that stay ragged at the rim (Gemini, blind A/B at phone size: 6.5 against 6.2).
    if (crown) s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', full ? THREE.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', 'texture2D( map, vMapUv, -.5 )')
      .replace('diffuseColor *= sampledDiffuseColor;', 'diffuseColor *= vec4(mix(sampledDiffuseColor.rgb, texture2D(map, vMapUv, 2.5).rgb, .75), sampledDiffuseColor.a);')
      : THREE.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', 'texture2D( map, vMapUv, 1.5 )'));
    if (leaf) s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_fragment>', `{ float l = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
        diffuseColor.rgb = mix(vec3(l), diffuseColor.rgb, ${full ? '.8' : '.66'});   // Mobile: .55 when it had no grade (at .8 its crowns went lime, top-half foliage saturation .64 on the phone); its tone curve grades now, and at .55 the foliage sat at .40-.47 against Desktop's .44-.55
        #ifdef CROWN
        // w6 verdicts ("no dark interior hollows", "no cooler, darker leaves inside the crown"): measured, the leaves we see sit
        // at .5-1.1 of the envelope, where depth squared barely dimmed them. Now the half-depth leaves go to a quarter, greyed
        // and cooled (the shade inside a crown is lit by the sky, not the sun), grading to full colour only at the outer shell.
        diffuseColor.rgb = mix(mix(vec3(l), diffuseColor.rgb, .45) * ${full ? 'vec3(.24, .28, .33)' : 'vec3(.43, .46, .5)'}, diffuseColor.rgb, smoothstep(.5, 1., crownDepth));   // Mobile's core a step lighter (r4): without Desktop's aerial veil a quarter read near-black
        #else
        diffuseColor.rgb = mix(mix(vec3(l), diffuseColor.rgb, .5) * .4, diffuseColor.rgb, crownDepth * crownDepth);
        #endif
        }
      #include <lights_physical_fragment>`);
    // Haze on foliage: the scene's fog, eased to 35% on crowns within 40 m (a near crown keeps its dark core and lit rim; at 80%
    // the glare side of the tee went one flat grey-lime veil) and rising to all of it by 150 m, so a stand reads in layers, each
    // row back paler than the one before, and to about a third again where the view runs toward the sun's disc, so crowns
    // against the glare stand as dark, rim-lit silhouettes instead of pale grey-olive puffs. Trunks and stems take 80% from 15 m:
    // bark 15-40 m out has to fall back into the haze row by row, and it has no lit rim to lose.
    s.uniforms.treeDisc = treeDisc; s.uniforms.treeAir = treeAir; s.uniforms.treeKeep = treeKeep;
    s.fragmentShader = '#define TREE_AIR_GAIN .6\n#define TREE_AIR_MIX .4\n#define CONIFER_LIGHT ' + CONIFER_LIGHT + '\nuniform vec3 treeDisc;uniform float treeAir, treeKeep;\n' + s.fragmentShader;
    // Bark in the canopy's shadow also loses a third of its sky (w3-4: "white trunks lit evenly from crown to ground, no
    // patches of sun and shade"): at the putt we see their back-lit faces, which the sun's term never reaches, so without this
    // the leaf shadow crossing a stem changed nothing on it. sunVis: the sun's shadow here, from lights_fragment_begin.
    s.fragmentShader = s.fragmentShader.replace('#include <fog_fragment>', `${leaf ? '' : 'gl_FragColor.rgb *= mix(.62, 1., sunVis);'}
      vec3 treeClear = gl_FragColor.rgb;
      #include <fog_fragment>
      { float glare = pow(saturate(dot(normalize(-vViewPosition), normalize((viewMatrix * vec4(treeDisc, 0.)).xyz))), 6.) * (1. - .8 * treeAir);
        gl_FragColor.rgb = mix(treeClear, gl_FragColor.rgb, ${leaf ? 'mix(.35, 1., smoothstep(8., 30., length(vViewPosition)))' : 'mix(.8, 1., smoothstep(15., 60., length(vViewPosition)))'} * (1. - .65 * glare${leaf ? '' : ' * (1. - smoothstep(25., 70., length(vViewPosition)))'})); }`);   // a trunk's exemption ends by 70 m: far trunks against the glare took half the floor's haze and stood dark in front of it like cut-outs
    // Leaves stop short of the bloom threshold (2, linear): a crown against the sun blazed past it and the bloom spread every
    // back-lit card into one even yellow haze with no dark core. Clamped by luminance, so the hue holds.
    if (leaf) s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `// (a further 10% desaturation here, from w6's 'every crown one oversaturated lime', went in the saturation round: the albedo, crown depth and haze already grey it)
      outgoingLight *= min(1., mix(1.2, .75, pow(saturate(dot(normalize(-vViewPosition), normalize((viewMatrix * vec4(treeDisc, 0.)).xyz))), 8.)) / max(dot(outgoingLight, vec3(.2126, .7152, .0722)), 1e-4));
      #include <opaque_fragment>`);
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
      // w3 verdicts ("the tree line behind the arch is one flat row at the near trees' value and contrast"): a crown's light and
      // shade and its colour carry less far out, as a real stand's do (many small gaps average out, the eye resolves no clumps).
      // From 20 m to 100 m its luminance is squeezed toward a mid tone in log space (up to 55%) and it loses up to 45% of its
      // saturation, so each row back is softer than the one before even where the haze (the light group's fog) is thin. Bark too:
      // the ridge's trunks at 50-60 m kept their near red-brown contrast. Eased toward the sun's disc, where crowns stay dark rim-lit shapes
      { float fd = smoothstep(20., 100., length(vViewPosition)) * (1. - .7 * (1. - treeAir) * pow(saturate(dot(normalize(-vViewPosition), normalize((viewMatrix * vec4(treeDisc, 0.)).xyz))), 6.)), l = max(dot(outgoingLight, vec3(.2126, .7152, .0722)), 1e-4);
        fd *= 1. - treeKeep;   // the putt keeps some of a far crown's own light and shade and green inside its haze (w12-2: "trees 30-80 m away turn into low-contrast grey cardboard layers")
        outgoingLight = mix(vec3(l), outgoingLight, 1. - .2 * fd) * (.15 * pow(l / .15, 1. - .4 * fd) / l);   // DGM round: .45/.55 left the far stands grey cardboard (top-half green-lead .11-.35 against the reference's .5-.78)
        ${full ? '' : `{ float ld = max(dot(outgoingLight, vec3(.2126, .7152, .0722)), 1e-4); float fa = smoothstep(30., 140., length(vViewPosition)) * (1. - treeKeep); outgoingLight = mix(vec3(ld), outgoingLight, 1. - .5 * fa);
          #ifdef USE_FOG
          outgoingLight = mix(outgoingLight, mix(fogHaze, fogWarm, pow(max(dot(normalize(vFogRay), fogSun), 0.), 8.)) * TREE_AIR_GAIN, TREE_AIR_MIX * fa);
          #endif
          }   // Mobile ("the background trees are no hazier than the foreground ones", trees 0/4): rows past 45 m lose up to a further 45% of their green and take a fifth more of the scene's haze, so the stand steps back in layers; Full has effects.js's aerial pass`}
      }
      #include <opaque_fragment>`);
    // w6 verdicts ("evenly sized clumps, each lit the same saturated yellow-green on its lit side: stacked sprite cards"): every
    // clump's baked normal gave it its own lit face, so the crown had no light and shade of its own. The leaf normal now leans
    // CROWN_NORMAL of the way to the crown envelope's (the ellipsoid's gradient), so the sun side of a crown is lit and the rest
    // grades into shade as one volume, and the atlas and clump normals only break that up.
    if (crown) s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      normal = normalize(mix(normal, normalize((viewMatrix * vec4(vCrownP / vCrownR.xyx + vec3(0., 1e-4, 0.), 0.)).xyz), CROWN_NORMAL));`);
    if (leaf) s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
      .replace('#include <alphatest_fragment>', `{ vec2 g = fwidth(vMapUv) * vec2(textureSize(map, 0)); diffuseColor.a *= 1. + clamp(log2(sqrt(g.x * g.y)), 0., 2.) * .3; }
      #ifndef CROWN
      { vec2 g = fwidth(vMapUv) * vec2(textureSize(map, 0)); diffuseColor.a *= 1. + clamp(log2(sqrt(g.x * g.y)) - 1., 0., 2.) * .35; }
      #endif
      #ifdef CROWN
      diffuseColor.a *= 1. - SKY_HOLES * treeOpen * smoothstep(.7, 1., crownDepth) * step(.5, vClump);   // some outer clumps thin out: sky holes and a broken edge, not a solid silhouette
      // w3 verdicts (the framing oak: "a dense mass with almost no sky holes", "no dark hollow voids between clumps"): pockets
      // ~1-1.5 m across cut through the outer third of the crown, fixed to the crown (crown-space noise), so the shell breaks
      // into separate clumps with the dark interior showing between them and sky through the rim
      { float nearK = 1. - smoothstep(20., 45., length(vViewPosition));   // w6-2: the framing crown seen from below stayed one dark solid underside (its leaves sit at half depth, under the cut): a near crown's pockets now run through its heart too, so sky shows through it
        if (treeOpen * crownN * max(smoothstep(.45, .95, crownDepth), CROWN_CORE_CUT * nearK) > .47 - .09 * nearK) diffuseColor.a = 0.; }   // near crowns (the framing tree over the tee) open wider: w6 "solid lumpy blobs, almost no sky holes". Colour pass only: the shadow keeps its own cut
      { float w = clamp(fwidth(diffuseColor.a), .25, .5); diffuseColor.a = smoothstep(.5 - w, .5 + w, diffuseColor.a); } if (diffuseColor.a < .01) discard;   // at least a ~2 px coverage ramp: a minified leaf's alpha turns over in under a pixel and .25-.75 cut it to a hard one-pixel edge (gauntlet r2 crisp)
      #else
      #include <alphatest_fragment>
      #endif`); };
    mat.customProgramCacheKey = () => prevKey.call(mat) + (leaf ? '|leaf' : '|wood') + (crown ? '|crown' : '') + (leaf && crown && !full ? '|soft' : ''); return mat; };
  // alphaToCoverage: both tiers draw into multisampled targets (Full's 4x scene target, Lite's antialiased canvas), so the
  // alpha-tested edge resolves to sample coverage and leaf silhouettes come out soft instead of stair-stepped.
  // One leaf material per variant (they share one program): its crown envelope, from the variant's own leaves, about the trunk:
  // centre height, radius at the foot and the top, half-height (3rd-97th percentile). The widest reach (95th percentile) of the
  // lower and upper halves lands near the foot and the middle of a cone and both at the equator of a dome, so a line through
  // them tapers a spruce's envelope to its tip (a spheroid had called its whole upper cone "interior" and darkened it) and
  // leaves a broadleaf's round.
  const crownOf = g => { const p = g.attributes.position, pts = [], q = (a, f) => a.sort((u, v) => u - v)[Math.floor(f * (a.length - 1))];
    for (let i = 0; i < p.count; i++) pts.push([p.getY(i), Math.hypot(p.getX(i), p.getZ(i))]);
    const ys = pts.map(v => v[0]), y0 = q(ys, .03), y1 = q(ys, .97), ym = (y0 + y1) / 2;
    const lo = q(pts.filter(v => v[0] < ym).map(v => v[1]), .95), hi = q(pts.filter(v => v[0] >= ym).map(v => v[1]), .95);
    return new THREE.Vector4(ym, lo, Math.max(2 * hi - lo, .3, hi * .25), (y1 - y0) / 2); };
  const leafFull = (g, open = 1) => nearClip(near3d(canopy(windMaterial(toonMaterial({ map: leafAtlas, normalMap: leafNormals, normalScale: new THREE.Vector2(.3, -.3), alphaTest: .5, alphaToCoverage: true, side: THREE.DoubleSide, vertexColors: true, roughness: .8 }), windClock), true, crownOf(g), open)));
  // Wood and leaves of the 3D plants near the eye (QA from lies in the woods on a phone, 2026-10-17). Bare low limbs: the spruces'
  // lowest whorl (1.8 m up, 2.2 m out) and the Scots pines' dead branches (1.6-2.7 m up, to 1.65 m out) carry no foliage that shows
  // at eye height (frond and needle cards are flat and vanish edge-on), so from a lie among them each read as a bare black rod
  // across the frame, through the athlete's head. A tree's wood over .75 m off its stem and under limbCut m up (model space)
  // retracts into the stem (the stubs reach .65 m at most and stay; bushes keep every branch: limbCut -1), as do its limbs within
  // ~4.5 m of the lens anywhere and its stubs within ~3 m (the chase camera crosses crowns, where the cards round a limb turn
  // edge-on). Leaves within ~1.3 m of the lens dissolve in a screen-door dither, so a crown the camera brushes is never a wall.
  // Packed sightline in camera space. Only nearby leaves between the camera
  // and the current subject dissolve. Shadow casters and collisions stay intact.
  const sight = { value: new THREE.Vector4() }, sightOffset = new THREE.Vector3(), inverseEye = new THREE.Quaternion();
  const nearClip = (mat, limbCut = null) => { const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey; mat.onBeforeCompile = s => { prev.call(mat, s);
    if (limbCut) {   // wood: limbs retract into the stem in the vertex shader (a discard here would cost an iPhone's hidden-surface removal on every near trunk)
      s.uniforms.limbCut = limbCut;
      // A nearby bush should not leave bare rods over the disc when its leaves
      // recede. Shrink each sprig as a unit, keeping full tree trunks solid.
      if (limbCut.value < 0) {
        s.uniforms.sight = sight;
        s.vertexShader = 'uniform vec4 sight;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
          vec3 shrub = -(modelViewMatrix * instanceMatrix * vec4(0., .7, 0., 1.)).xyz;
          if (sight.w > 0. && shrub.z < 12.) {
            float along = clamp(dot(shrub, sight.xyz), 0., sight.w);
            transformed *= smoothstep(.95, 1.85, length(shrub - sight.xyz * along));
          }
          #endif`);
      }
      s.vertexShader = 'uniform float limbCut;\n' + s.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
        #if defined( USE_MAP ) && defined( USE_INSTANCING )
        vMapUv += fract(instanceMatrix[3].xz * vec2(.173, .291) + instanceMatrix[3].zx * vec2(.117, .059));   // each stem its own stretch of the bark tile: every birch in a stand had its marks at the same heights, rows of dashes across the stand
        #endif`).replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        if (limbCut > 0.) { float r = length(position.xz), eye = distance((modelMatrix * instanceMatrix * vec4(position, 1.)).xyz, cameraPosition);
          float keep = r > .75 ? (position.y < limbCut ? 0. : smoothstep(3.5, 5.5, eye)) : r > .55 && position.y > 1.5 ? smoothstep(2.5, 4., eye) : 1.;
          if (keep < 1.) transformed.xz = mix(position.xz * (.1 / max(r, .1)), transformed.xz, keep); }
        #endif`);
    } else {
      s.uniforms.sight = sight;
      // Run after both the custom CROWN coverage and the standard alpha test.
      // Injecting into alphatest_fragment only affects the non-CROWN branch.
      s.fragmentShader = 'uniform vec4 sight;\n' + s.fragmentShader.replace('#include <alphahash_fragment>', `#include <alphahash_fragment>
        if (vViewPosition.z < 12.) {
          float grain = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584))));
          float along = clamp(dot(vViewPosition, sight.xyz), 0., sight.w);
          vec3 offset = vViewPosition - sight.xyz * along;
          float radius = mix(.38, 1.04, smoothstep(0., 2.2, along));
          if (length(vViewPosition) < mix(.5, 1.45, grain) ||
              (sight.w > 0. && dot(offset, offset) < radius * radius * mix(.6, 1.65, grain))) discard;
        }`);
    }
  };
    mat.customProgramCacheKey = () => prevKey.call(mat) + (limbCut ? (limbCut.value < 0 ? '|sprig' : '|limbs') : '|nearClip'); return mat; };
  const TREE_LIMBS = { value: 4.2 }, BUSH_LIMBS = { value: -1 };
  const wood = (map, limbs) => map && nearClip(near3d(canopy(windMaterial(toonMaterial({ map, vertexColors: true, roughness: .92 }), windClock), false)), limbs);
  const birchBark = texture('bark_birch', { repeat: [1, .5] });   // the tile spans 5 m (tools/build-birch-bark.py): at 2.5 m a stem repeated the same marks three times, evenly spaced black dashes ("barcodes", gauntlet r3 trees 0/4)
  const woodMats = { bark: wood(bark, TREE_LIMBS), bark_birch: wood(birchBark, TREE_LIMBS) }, bushWood = { bark: wood(bark, BUSH_LIMBS), bark_birch: wood(birchBark, BUSH_LIMBS) };
  // Summer canopy in a low warm sun samples yellow-olive in the reference (hue 62-67 deg), so the tint leans warm, and the
  // atlas leaves (linear green ~.1) are lifted ~1.45x to sit with the turf the exposure is set for, as real leaves do;
  // conifers sit darker than the broadleaves (a deep green, not grey-blue); stands drift yellower or bluer, lighter or darker by
  // about 12%, and each tree differs from its neighbours by as much again, so no two crowns in a row read the same.
  const KIND_TINT = { spruce: [.74, .87, .82], scots: [.84, .88, .76], birch: [1.07, 1.08, .84], broad: [.92, .94, .96] };   // birch crowns a lighter yellow-green, broadleaves a step deeper and cooler, spruce bluer: one green everywhere read "a near-solid wall of the same mid-green clumps" (gauntlet r3 trees)
  const leafTint = s => { const h = noise(s.x / 19 + 3, s.z / 19) - .5 + (noise(s.x * .53 + 7, s.z * .53 + 3) - .5) * .8, k = KIND_TINT[s.kind] || [1, 1, 1];
    col.setRGB((1.14 + h * .18) * k[0], 1.02 * k[1], (.74 - h * .22) * k[2]).multiplyScalar((1.3 + noise(s.z / 23, s.x / 23 + 7) * .35) * (.8 + noise(s.x * .61 + 11, s.z * .61 + 17) * .4));   // .8-1.2 (was .88-1.14, same mean): neighbouring crowns differ
    // Mobile (r5 trees 0/4: 'clumped balls of evenly saturated cards, one uniform yellow-green tint'): each crown also leans its
    // own way between a deep cool blue-green and a warm olive, and a step lighter or darker, on a hash fine enough that two
    // neighbours rarely match. Lite only (its leaves have no grade-side variety); Full keeps its tints.
    if (quality === 'low') { const t = (noise(s.x * .93 + 21, s.z * .93 + 13) - .5) * 2, v = .84 + noise(s.x * 1.17 + 5, s.z * 1.17 + 41) * .32; col.setRGB(col.r * (1 + t * .16) * v, col.g * (1 - Math.abs(t) * .04) * v, col.b * (1 - t * .3) * v); }
    return col; };
  // Bark differs tree to tree as well (a stem greyer or redder, lighter or darker by ~15%), so a stand is not one repeated pole.
  const barkTint = s => { const h = noise(s.x * .83 + 31, s.z * .83 + 47) - .5, v = (.85 + noise(s.x * .67 + 3, s.z * .67 + 71) * .3) * (s.kind === 'birch' ? .62 + noise(s.x * .29 + 9, s.z * .29 + 2) * .25 : 1); return col.setRGB(v * (1 + h * .2), v, v * (1 - h * .24)); };
  for (const b of [...bushes, ...shrubs]) b.variant = 'bush' + (noise(b.x * .37 + 13, b.z * .37 + 5) > .5 ? 1 : 0);
  // A conifer's '-shadow' mesh (tools/build-trees.py ghost()) is its crown as the few large cards it was built from before the
  // sprays: it casts in their place, drawn only inside the shadow passes (its material is shown by main.js's shadowMap.render),
  // so the sprays (1.6-3.1x the cards' triangles) cost the main pass alone and the ground keeps the shadows it had (gauntlet r4 trees).
  const shadowLeaf = new THREE.MeshBasicMaterial({ visible: false, map: leafAtlas, alphaTest: .5, side: THREE.DoubleSide });   // the depth pass takes its map, cut and sides
  // A conifer's boughs are its envelope: the sky holes and pockets that open a broadleaf's shell cut half the outer sprays of a
  // spruce and all of its top (past the envelope, depth 1), a bare pole with stubs that filled out at the swap to its impostor
  // (crown-probe walk, both tiers). Its crown stays whole, as tools/build-trees.py renders it for the far card.
  const CONIFER = /^(spruce|scots)/;
  const planted = (name, spots, shadow = true, lod = true) => {
    const src = leafAtlas && model(name); if (!src) return false;
    src.scene.updateMatrixWorld(true); const proxied = new Set();
    src.scene.traverse(o => { if (o.isMesh && o.name.endsWith('-shadow')) proxied.add(o.name.slice(0, -7)); });
    src.scene.traverse(o => { if (!o.isMesh) return;
      const proxy = o.name.endsWith('-shadow'), variant = proxy ? o.name.slice(0, -7) : o.name.replace(/_\d+$/, ''), key = o.material.name.replace(/\.\d+$/, ''), mine = spots.filter(s => s.variant === variant), g = o.geometry.clone().applyMatrix4(o.matrixWorld);
      if (proxy) { if (shadow && mine.length) inst(g, shadowLeaf, mine, null, true, lod); return; }
      const mat = key === 'leaves' ? leafFull(g, CONIFER.test(variant) ? 0 : 1) : (name === 'bush' ? bushWood : woodMats)[key] || trunkMat, tint = key === 'leaves' ? leafTint : barkTint;
      if (mine.length) inst(g, mat, mine, tint, shadow && !(key === 'leaves' && proxied.has(variant)), lod); });
      // Every tree casts. The edge stand's open side and young trees, the clearing groves and the back woods used to skip the
      // shadow pass (it triples a tree's triangles), so from the tee they stood as trunks on evenly sunlit grass (tee-stands
      // round, 2026-10-07). Casting costs ~.5 ms a frame on Pine Hollow's tee and flyover (11-12 ms, Full, 1600x900).
    return true;
  };
  // Impostors: tools/build-trees.py renders every variant side-on into a 256 x 512 cell (albedo, then the crown normals'
  // x and y, crown depth and a leaf mask) and writes the card extents to src/impostors.js. One instanced card per tree turns
  // about the vertical to face the camera (the sun, in the shadow pass), leans as its 3D instance leans, and lights through
  // the same canopy shading as the 3D leaves, so a far crown is dark into the sun with lit, glowing rims like the near ones.
  const impMap = texture('impostors'), impNormal = texture('impostors_n', { srgb: false }), impCast = texture('impostors_s', { srgb: false });   // impCast (grey): what a card casts, a conifer's old cards as its 3D crown casts them (tools/build-trees.py)
  const billboard = s => { s.uniforms.treeEye = treeEye; s.uniforms.treeNear = treeNear;
    s.vertexShader = 'attribute float impCell;attribute vec2 impLight;attribute vec3 impBark;uniform vec3 treeEye;uniform float treeNear;varying vec3 vImpR;varying vec3 vImpT;varying float vImpFlip;varying vec3 vImpBark;varying vec2 vImpLight;\n' + s.vertexShader
      .replace('#include <begin_vertex>', `vec3 impO = instanceMatrix[3].xyz, impT = cameraPosition - impO; impT.y = 0.; impT = normalize(impT + vec3(1e-4, 0., 0.));
        vImpR = vec3(impT.z, 0., -impT.x); vImpT = impT; vImpFlip = sign(instanceMatrix[0].x); vImpBark = impBark; vImpLight = impLight;
        vec3 transformed = impO + vImpR * position.x * instanceMatrix[0].x + vec3(instanceMatrix[1].x, instanceMatrix[1].y, instanceMatrix[1].z) * position.y;   // the column's x and z lean the card as the 3D tree leans`)
      .replace('#include <project_vertex>', `vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.); gl_Position = projectionMatrix * mvPosition;
        if (distance(impO.xz, treeEye.xz) < treeNear) gl_Position = vec4(2., 2., 2., 1.);`)
      .replace('#include <worldpos_vertex>', 'vec4 worldPosition = modelMatrix * vec4(transformed, 1.);')
      .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = vec2((mod(impCell, 4.) + uv.x) * .25, 1. - (floor(impCell / 4.) + 1. - uv.y) / ${IMPOSTOR_ROWS}.);`); };
  const impMat = impMap && impNormal && canopy(Object.assign(toonMaterial({ map: impMap, alphaTest: .5, alphaToCoverage: true, side: THREE.DoubleSide, roughness: .85 }), { onBeforeCompile: s => { billboard(s); s.uniforms.impNormal = { value: impNormal }; s.uniforms.farLight = farLight;
    // An impostor receives no shadow. Its blue channel is crown depth (sky visibility times how thin the crown is along the view
    // ray): back-lit, sunlight reaches the camera-facing leaves only through thin foliage, so direct light falls steeply with
    // depth (between linear and squared: at squared a side-lit spruce stand went flat black-green, its sunlit tips gone) and
    // only the thin rim transmits, while a crown lit from behind the camera keeps its lit face.
    s.fragmentShader = '#define IMPOSTOR\nuniform sampler2D impNormal;uniform vec3 farLight;varying vec3 vImpR;varying vec3 vImpT;varying float vImpFlip;varying vec3 vImpBark;varying vec2 vImpLight;\n' + s.fragmentShader.replace('#include <normal_fragment_maps>', `{ vec4 n = texture2D(impNormal, vMapUv); vec2 t = n.xy * 2. - 1.; t.x *= vImpFlip; float tz = sqrt(saturate(1. - dot(t, t)));
      normal = normalize((viewMatrix * vec4(vImpR * t.x + vec3(0., t.y, 0.) + vImpT * tz, 0.)).xyz); bakedAO = n.z; leafMask = smoothstep(.3, .9, n.a); anyFace = 1.;   // the billboard's normals are a crown average: thinness, not facing, gates what it transmits
      sunThin = smoothstep(.4, .9, n.z); crownDepth = mix(.7, 1., smoothstep(.2, .7, n.z));   // the 3D crown's two depths, from the baked one
      diffuseColor.rgb = mix(diffuseColor.rgb / max(vColor, vec3(1e-3)) * vImpBark, diffuseColor.rgb, leafMask);   // the instance colour is the crown's tint: the stem takes its bark tint instead, as the 3D tree's does
      #if NUM_DIR_LIGHTS > 0
      sunOcc = mix(1., n.z * mix(n.z, 1., .5), smoothstep(-.2, .6, dot(-normalize(vViewPosition), directionalLights[0].direction)) * leafMask);
      #endif
      }`); }, customProgramCacheKey: () => 'chains-impostor' }));
  const impDepth = impMat && canopyGaps(Object.assign(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: impMap, alphaTest: .5 }), { onBeforeCompile: s => { billboard(s); if (!impCast) return; s.uniforms.impCast = { value: impCast };   // its own uniform: three's shadow pass sets a depth material's map to the object material's
    s.fragmentShader = 'uniform sampler2D impCast;\n' + s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.a = texture2D(impCast, vMapUv).g;'); }, customProgramCacheKey: () => 'chains-impostor-depth' + !!impCast }), .8);   // far crowns cut sun gaps too, a little fewer than near ones (a far crown stands in for its whole stand): solid impostor shadows left the woods floor past ~40 m one even shade, the near cut a sunlit sheet
  // A far card's share of Mobile's back light and shell light (canopy()), by species, set where the ring's step closed: a birch's
  // sparse card at a quarter (in full it stepped brighter, value +.07), a conifer's back light as its 3D crown's and no shell
  // light (with it Bluffs' spruces and Scots pines stepped 2 deg yellower). A shrub's card has no 3D twin on Mobile: none.
  const FAR_LIGHT = { broad: [1, 1], birch: [.25, .25], spruce: [CONIFER_LIGHT, 0], scots: [CONIFER_LIGHT, 0] };
  const impostors = (spots, shadow = true) => {
    if (!impMat || !spots.length) return false;
    const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).translate(0, .5, 0), impMat, spots.length), cells = new Float32Array(spots.length), lights = new Float32Array(spots.length * 2), barks = new Float32Array(spots.length * 3);
    spots.forEach((s, i) => { const [w, h, b, c] = IMPOSTOR[s.variant] || IMPOSTOR.bush0, sy = s.s * (s.sy || 1), flip = noise(s.x * .71 + 5, s.z * .71 + 9) > .5 ? -1 : 1;
      m.makeScale(w * s.s * (s.g || 1) * flip, h * sy, 1).setPosition(s.x, s.y - .15 + b * sy, s.z);
      m.elements[4] = -(s.tz || 0) * Math.cos(s.rot || 0) * h * sy; m.elements[6] = ((s.tx || 0) + (s.tz || 0) * Math.sin(s.rot || 0)) * h * sy;   // the 3D instance's tilt (tx, rot, tz) as the tip's offset
      im.setMatrixAt(i, m); im.setColorAt(i, leafTint(s)); barkTint(s).toArray(barks, i * 3); cells[i] = c; lights.set(FAR_LIGHT[(s.variant || '').replace(/\d+$/, '')] || [0, 0], i * 2); });
    im.geometry.setAttribute('impCell', new THREE.InstancedBufferAttribute(cells, 1)); im.geometry.setAttribute('impLight', new THREE.InstancedBufferAttribute(lights, 2)); im.geometry.setAttribute('impBark', new THREE.InstancedBufferAttribute(barks, 3));
    // One card per tree over the whole course: one draw. It casts (turned to the sun) but does not receive: the camera-facing
    // card crosses its own sun-facing caster at the trunk, so it would shadow half of itself.
    im.frustumCulled = false; im.castShadow = shadow; im.receiveShadow = false; im.customDepthMaterial = impDepth; group.add(im);
    return true;
  };
  // Lite (or no GLBs): impostors only. With neither, the embedded crowns, scaled to the trees' height so what the disc hits shows.
  const grow = (spots, k) => spots.map(s => ({ ...s, s: s.s * k }));
  if (!planted('pine', pineSpots) & !impostors(pineSpots)) {
    inst(pineTrunk, trunkMat, grow(pineSpots, 1.6), null, false);
    for(let variant=0;variant<3;variant++) inst(pineVariants[variant], pineMat, grow(pineSpots.filter(s=>Math.floor(noise(s.x*.37+13,s.z*.37+5)*3)===variant), 1.6), s => col.setHSL(.32 + noise(s.x/24,s.z/24)*.045, .42 + noise(s.x/31+5,s.z/31)*.12, .25 + noise(s.x/22,s.z/22)*.16, THREE.SRGBColorSpace));
  }
  if (!planted('deciduous', decSpots) & !impostors(decSpots)) {
    inst(decTrunk, trunkMat, grow(decSpots, 1.6), null, false);
    for(let variant=0;variant<3;variant++) inst(decVariants[variant], leafMat, grow(decSpots.filter(s=>Math.floor(noise(s.x*.37+13,s.z*.37+5)*3)===variant), 1.6), s => col.setHSL(def.leafHue + (noise(s.x/22 + 9, s.z/22) - 0.5) * 0.07, 0.5, 0.30 + noise(s.z/24 + 4, s.x/24) * 0.18, THREE.SRGBColorSpace));
  }
  if (!(quality !== 'low' && planted('bush', bushes, false, false)) && !(quality === 'low' && impostors(bushes, false))) inst(bushGeo, leafMat, bushes, s => col.setHSL(0.3 + (noise(s.x + 2, s.z + 2) - 0.5) * 0.08, 0.5, 0.25 + noise(s.z, s.x + 7) * 0.1, THREE.SRGBColorSpace), false);
  // Fine crossed-alpha grass is deliberately retired in both modes.

  // --- water ---
  // The sheets are built by water.js once the ground is final (below, after the tufts). Here the page's one random stream
  // advances by what the old toon sheets drew (two materials; a disc, three ripple rings and their meshes per pond), so
  // every later random (idle pose, bot aim) stays where it was.
  const waterNormal = texture('water_normal', { repeat: [5, 5], srgb: false });
  for (let i = 4 * (2 + 8 * ponds.length); i > 0; i--) Math.random();

  // --- tee pads, signs, baskets ---
  // props.js merges every tee mat, sign, basket and the tournament dressing into four meshes for the whole course. The
  // mat's top face still sits under the athlete's soles (its 5 m reach is why `pads` holds two rectangles per tee);
  // baskets keep physics' heights. corridor = the tree loop's clearing half-width, so dressing stands just outside the
  // flight corridor on any course. The one prop in play, hole 1's event arch, hands its legs and beam to the flight
  // model as capsules.
  const dressing = dressCourse({ holes, height, trees: trees.filter(t => !t.edge), bushes, def, quality, corridor: (x, z) => (7.5 + noise(x / 30, z / 30) * 5) * def.fairwayW });
  dressing.meshes = dressing.meshes.flatMap(mesh => partitionStaticMesh(mesh));
  group.add(...dressing.meshes);
  { // the woods shrubs, clear of every prop (its colliders and the camera's tent canopies, each a capsule; distance in plan to its axis): 3D within treeNear on Full, cards beyond (and everywhere on Lite)
    const props = [...dressing.capsules, ...(dressing.camCapsules || [])], off = (s, c) => { const ax = c.b[0] - c.a[0], az = c.b[2] - c.a[2], L = ax * ax + az * az, t = L ? clamp(((s.x - c.a[0]) * ax + (s.z - c.a[2]) * az) / L, 0, 1) : 0; return Math.hypot(s.x - c.a[0] - ax * t, s.z - c.a[2] - az * t) - c.r; };
    shrubs.splice(0, Infinity, ...shrubs.filter(s => props.every(c => off(s, c) > 2.6 * s.s + .5)));
    if (quality !== 'low') planted('bush', shrubs, false); impostors(shrubs, false); }   // Lite keeps its shrubs as cards: a 3D bush 8 m from the putt lens magnifies the leaf atlas into hard texel-stepped cut-outs
  const baskets = holes.map(h => new THREE.Group().translateX(h.basket[0]).translateY(h.basketY).translateZ(h.basket[1]));   // positions only: the geometry is merged; the pin's distance tag is HUD (#pin, placed by main.js)

  // --- grass tufts ---
  // The blade carpet (grass.js) is the turf near the camera: tinted from the ground under each root, taller in the
  // rough, gone on gravel, litter, sand and the pads. Blade tufts stand where mowers miss: at the sign post, along
  // every gravel edge and round the putting circle's rim.
  const carpet = grassCarpet({ W, H, segX, segZ, pos, colors, splats, turf, pads, pin, lite: quality === 'low', seed }); group.add(carpet);
  // Tufts and fallen leaves are geometry, not photo cards (r4 ground: "sparse billboard cards that stand out as pasted-on
  // sprites"; the putting circle "a smeared brown texture with no real leaf or twig detail"). Both are per hole and only the
  // hole in play draws (setHole), on both tiers: nothing this small reads from another hole, and Full's tee sat at its 2.3M budget.
  const tuftHoles = holes.map(() => []), nx = segX + 1;
  const at4 = (arr, o, x, z) => {   // bilinear on the terrain grid
    const gx = clamp((x + W / 2) / W * segX, 0, segX - 1e-3), gz = clamp((z + H / 2) / H * segZ, 0, segZ - 1e-3), ix = gx | 0, iz = gz | 0, fx = gx - ix, fz = gz - iz, a = iz * nx + ix, b = a + nx;
    return lerp(lerp(arr[a * 4 + o], arr[(a + 1) * 4 + o], fx), lerp(arr[b * 4 + o], arr[(b + 1) * 4 + o], fx), fz);
  };
  const meshY = (x, z) => {   // the terrain mesh's own surface (PlaneGeometry splits each cell along b-d), not height(): a leaf lies on what is drawn
    const gx = clamp((x + W / 2) / W * segX, 0, segX - 1e-3), gz = clamp((z + H / 2) / H * segZ, 0, segZ - 1e-3), ix = gx | 0, iz = gz | 0, qx = gx - ix, qz = gz - iz, a = iz * nx + ix;
    const A = pos.getY(a), B = pos.getY(a + nx), C = pos.getY(a + nx + 1), D = pos.getY(a + 1);
    return qx + qz < 1 ? A + (D - A) * qx + (B - A) * qz : C - (C - B) * (1 - qx) - (C - D) * (1 - qz);
  };
  const perHole = (geo, mat, spots, starts) => starts.forEach((a, i) => {   // spots: { m: Matrix4 elements, c: Color }, one mesh a hole
    const b = starts[i + 1] ?? spots.length, t = new THREE.InstancedMesh(geo, mat, b - a);
    for (let k = a; k < b; k++) { t.instanceMatrix.array.set(spots[k].m, (k - a) * 16); t.setColorAt(k - a, spots[k].c); }
    t.receiveShadow = true; t.visible = i === 0; tuftHoles[i].push(t); group.add(t);
  });
  const lay = (x, y, z, yaw, pitch, roll, sx, sy, sz) => { e.set(pitch, yaw, roll, 'YXZ'); q.setFromEuler(e); v.set(x, y, z); sc.set(sx, sy, sz); return m.compose(v, q, sc).elements.slice(); };
  // three's generateUUID draws 4 Math.random per geometry, material, texture and mesh, and the page has one random stream:
  // r4 nature c1's extra meshes here shifted it, re-posed the idle athlete in every capture and lost the crisp guard on his
  // arm. So these blocks draw their ids from their own stream, and the page's advances by exactly what the photo-tuft block
  // they replace drew (texture + source, a card, 4 turned copies and their merge, material + wind clone, the mesh, and
  // Lite's copy per hole): whatever is made here, every later random (idle pose, bot aim, wind ribbons) stays where it was.
  for (let i = 4 * (11 + (quality === 'low' ? holes.length : 0)); i > 0; i--) Math.random();
  const R0 = Math.random; Math.random = makeRng(seed * 31 + 4093);
  try {
  {
    // One tuft: 10 single-triangle blades, 55-100% of the clump's height, fanning out from a 7 cm root, a few gone to straw.
    // Lit like the turf (up-leaning normals on both faces, no flip), darker at the root (windMaterial's grass ramp).
    const trng = makeRng(seed + 733), P = [], C = [], N = [];
    for (let b = 0; b < 10; b++) {
      const a = trng() * 6.283, r = Math.sqrt(trng()) * .07, x0 = Math.cos(a) * r, z0 = Math.sin(a) * r, h = .55 + trng() * .45, w = .03 + trng() * .025;
      const la = a + (trng() - .5) * 1.4, lean = h * (.12 + trng() * .45), fx = -Math.sin(la) * w, fz = Math.cos(la) * w, k = .72 + trng() * .5, straw = trng() < .14;
      P.push(x0 - fx, -.04, z0 - fz, x0 + fx, -.04, z0 + fz, x0 + Math.cos(la) * lean, h, z0 + Math.sin(la) * lean);
      for (let j = 0; j < 3; j++) { C.push(...(straw ? [1.3 * k, 1.12 * k, .55 * k] : [k, k * (1 + (trng() - .5) * .12), k])); N.push(Math.cos(la) * .287, .958, Math.sin(la) * .287); }
    }
    const tuftGeo = new THREE.BufferGeometry(); tuftGeo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); tuftGeo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    tuftGeo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    // Every tuft grows out of what it stands in grow out of what they stand in (grass.js gTuftTint, the carpet's own ground data): the lower
    // third of every blade fades into the ground at its root (mulch, gravel, or that turf in shade) before windMaterial's root
    // shade, a contact shadow in the ground's own colour, so a clump on brown mulch is no longer a lime card standing on it (r3
    // ground: "isolated billboard cards stuck onto a flat plane"). Above that the blades keep their own green: tinted to the lawn
    // round the pin (40%, or wholly in r3 nature c1) they went straw-olive, "pale and hazy" to the putt's haze critic, and on the
    // tee's ridge they vanished into the dirt (light and trees 1/4). The Mobile tee's tufts too now (gauntlet r3 ground: the clumps
    // beside the bed "repeated, oversaturated sprite cards stuck on top of the turf"), and their green a quarter less saturated.
    const tuftC = cRough.clone().lerp(cFair, .4).multiplyScalar(quality === 'low' ? 1.1 : 1), tl = tuftC.r * .3 + tuftC.g * .59 + tuftC.b * .11;
    tuftC.lerp(new THREE.Color(tl * 1.08, tl, tl * .8), .25);
    const gr = carpet.userData.ground, rimMat = windMaterial(toonMaterial({ color: tuftC, vertexColors: true, roughness: .9, side: THREE.DoubleSide }), windClock, true), rimCompile = rimMat.onBeforeCompile;
    rimMat.onBeforeCompile = s => { rimCompile(s); Object.assign(s.uniforms, gr.uniforms);
      s.vertexShader = `varying vec3 vTuftBlade,vTuftSoil;${gr.glsl}\n` + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        gTuftTint((modelMatrix*vec4(instanceMatrix[3].xyz,1.)).xz,vTuftBlade,vTuftSoil);
        #endif`);
      s.fragmentShader = 'varying vec3 vTuftBlade,vTuftSoil;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb=mix(vTuftSoil,diffuseColor.rgb,smoothstep(0.,.35,vBladeY));')
        .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', '')); };
    rimMat.customProgramCacheKey = () => 'chains-tuft-rim-' + quality;
    const fringeAt = (x, z) => {   // 1 on the turf just outside the ground shader's gravel (gCover without its noise)
      const ax = Math.abs(at4(turf, 2, x, z)), sx = at4(splats, 0, x, z);
      return Math.max(smooth(.25, .5, at4(turf, 3, x, z)) * smooth(.4, .52, ax) * (1 - smooth(.62, .85, ax)), smooth(.1, .28, sx) * (1 - smooth(.38, .55, sx)));   // the trail's 1 m strip, the apron and worn earth
    };
    const tee = [], teeStarts = [], rim = [], rimStarts = [], reeds = [], reedStarts = [], rrng = makeRng(seed + 1571); let spots = tee;   // two meshes a hole: the tee's are culled behind the putt lens
    // Each clump its own lean (to ~17 degrees), squat-and-wide to tall-and-narrow, and its own green: olive-yellow, lawn or a dark
    // blue-green, so no two read as one card stamped down (r3 ground: "repeated identical billboard cards").
    const gold = def.id === 'bluff';   // Gull Point: dry golden grass, two clumps in three (hashed from the spot: no draw from the tufts' stream)
    const add = (x, z, s, dry) => { if (gold && noise(x * 3.1 + 7, z * 3.1 + 3) < .6) dry = true; const wd = .7 + trng() * .6, ht = (.65 + trng() * .7) / Math.sqrt(wd), hue = trng(), v = .82 + trng() * .3;
      spots.push({ m: lay(x, meshY(x, z) - .02, z, trng() * 6.3, (trng() - .5) * .6, (trng() - .5) * .6, s * wd * (.9 + trng() * .2), s * ht, s * wd * (.9 + trng() * .2)),
        c: dry ? col.setRGB(1.05 + trng() * .2, .85 + trng() * .1, .5).clone() : (hue < .3 ? col.setRGB(1.12 * v, 1.04 * v, .66 * v) : hue < .55 ? col.setRGB(.72 * v, .86 * v, .78 * v) : col.setRGB(v, v, .92 * v)).clone() }); };   // a third of the fringe gone to seed, straw-olive
    // Grass the mower cannot reach at a trunk's foot (build-vs-build critics, trees: "trunks stuck into a lawn", "add irregular
    // undergrowth around the trunk bases"): 10-28 clumps, 20-62 cm (to ~1 m and fewer, 45 m out), in a broken ring out to ~1.6 m, thickest on one side.
    const foot = (t, g = 1) => { const n = (10 + trng() * 18) / g | 0, side = trng() * 6.283;   // g: farther trees, fewer and bigger clumps (they still read at 60 m)
      for (let k = 0; k < n; k++) { const a = side + (trng() - .5) * (trng() < .7 ? 3.2 : 6.283), r = t.r + .12 + trng() ** 1.6 * 1.5 * g;
        add(t.x + Math.cos(a) * r, t.z + Math.sin(a) * r, (.2 + trng() ** 2 * .42) * g, trng() < .3); } };
    for (const h of holes) {
      teeStarts.push(tee.length); rimStarts.push(rim.length); spots = tee;
      const cy = Math.cos(h.yaw), sy = Math.sin(h.yaw), at = (u, w) => [h.tee[0] + u * cy + w * sy, h.tee[1] - u * sy + w * cy];
      for (let k = 0; k < 5; k++) { const a = trng() * 6.3, r = .08 + trng() * .2; add(...at(2.4 + Math.cos(a) * r, -2.6 + Math.sin(a) * r), .16 + trng() * .12); }   // round the sign post
      // Ragged fringe: tufts the mower and the rake miss, 12-30 cm, strung along the gravel's edge (trail, apron, worn
      // earth) and the bed's timbers on the ground the tee camera sees, so every grass-to-gravel border breaks into clumps
      // that lean over it instead of a clean cut. Placed where the shader's own gravel cover (same grid data) turns from turf.
      for (let k = 0; k < 150000; k++) {
        const u = (trng() - .5) * 44, w = 5 - trng() * 32, [x, z] = at(u, w);   // 22 m either side, 5 m behind to 27 m ahead
        const bed = Math.max(Math.abs(u) - BED.u, -w - BED.f1, BED.f0 + w);   // metres outside the bed's timbers (props' f runs toward the basket: -w)
        const edge = Math.max(fringeAt(x, z), bed > .02 && bed < .3 ? 1 : 0) * smooth(.3, .6, noise(x / 1.4 + 13, z / 1.4 + 13));   // in clumps and gaps along the edge, not a planted border
        if (bed < .02 || trng() > edge) continue;
        add(x, z, .11 + trng() ** 2 * .18, trng() < .3);
      }
      // and a dense, taller band hugging the bed's edging timbers, where no mower reaches: it leans out over them (r4 ground:
      // the edge 'a clean cutoff with little blending')
      for (let k = 0; k < 2400; k++) {
        const side = trng() * 4 | 0, t = trng(), o = .06 + trng() ** 1.5 * .32, u = side < 2 ? (side ? 1 : -1) * (BED.u + .1 + o) : lerp(-BED.u - .1, BED.u + .1, t), w = side < 2 ? lerp(-BED.f1 - .1, -BED.f0 + .1, t) : side === 2 ? -BED.f1 - .1 - o : -BED.f0 + .1 + o, [x, z] = at(u, w);
        if (trng() < smooth(.25, .55, noise(x / .9 + 41, z / .9 + 17))) add(x, z, .14 + trng() ** 2 * .2, trng() < .25);
      }
      for (const t of trees) { const dx = t.x - h.tee[0], dz = t.z - h.tee[1], u = dx * cy - dz * sy, w = dx * sy + dz * cy; if (w < 0 && w > -45 && Math.abs(u) < 35) foot(t, 1 + Math.max(0, -w - 15) / 55); }   // the tee camera's view. Not past 45 m: the mesh's bounds would reach the putt lens's frustum (the tee set is meant to be culled there) and draw ~80k more triangles
      spots = rim;
      // The putting circle's rim: no lone tufts at the pole (they read as stickers on the dirt), but clumps crowding the
      // turf's edge where the litter thins out, so the circle frays into grass instead of fading.
      // In crowds of 3-9, 10-34 cm, round a seed (r3 ground: one-by-one they read 'sparse, evenly spaced billboard sprites'),
      // and the crowds bunched into drifts 3-5 m long (a slow noise): thick in some arcs of the rim, bare in others, about as
      // many tufts in all (r3 ground: "evenly spaced billboard clumps"; the phone putt sits at 981k of 1.0M triangles).
      for (let k = 0; k < 5800; k++) {
        const a = trng() * 6.283, r = 1 + Math.sqrt(trng()) * 10, x = h.basket[0] + Math.cos(a) * r, z = h.basket[1] + Math.sin(a) * r, l = at4(splats, 2, x, z);
        if (trng() < smooth(.12, .3, l) * (1 - smooth(.45, .7, l)) * smooth(.35, .6, noise(x / 1.1 + 71, z / 1.1 + 29)) * smooth(.42, .68, noise(x / 3.8 + 7, z / 3.8 + 91))) {
          const big = .1 + trng() ** 1.5 * .24, dry = trng() < .2;
          for (let j = 3 + trng() * 7 | 0; j > 0; j--) { const b = trng() * 6.283, d = Math.sqrt(trng()) * (.1 + big * 1.1); add(x + Math.cos(b) * d, z + Math.sin(b) * d, big * (.4 + trng() * .7), dry && trng() < .7); } }
      }
      for (const t of trees) if (Math.hypot(t.x - h.basket[0], t.z - h.basket[1]) < 20) foot(t);   // and round the pin, in front of the putt lens
      // Reeds and rushes at the waterline of this hole's ponds (research notes: "reeds and tall grasses on some edges"): the
      // same blade clump stood 0.7-1.9 m tall and drawn narrow, in drifts a slow noise gathers along about half of the shore,
      // from 60 cm up the bank to the first 25 cm of water; a third gone to straw. Their own stream (rrng) and their own mesh
      // per hole, so the tee and rim sets keep their layout and their culling.
      reedStarts.push(reeds.length);
      for (const p of h.ponds) for (let k = 0; k < 7000; k++) {
        const a = rrng() * 6.283, r = .55 + rrng() * .8, x = p.x + Math.cos(a) * r * p.rx, z = p.z + Math.sin(a) * r * p.rz, d = p.level - meshY(x, z), pick = rrng(), tall = rrng(), hue = rrng(), yaw = rrng() * 6.3;
        if (d < -.6 || d > .25 || pick > smooth(.5, .68, noise(x / 6 + 211, z / 6 + 97)) * (1 - .6 * smooth(-.15, -.6, d))) continue;
        const ht = .6 + tall * tall * 1.1, wd = .22 + hue * .2, v = .5 + hue * .3;
        reeds.push({ m: lay(x, Math.min(meshY(x, z), p.level) - .05, z, yaw, (tall - .5) * .25, (hue - .5) * .25, wd, ht, wd), c: (pick * 97 % 1 < .3 ? col.setRGB(1.5 * v, 1.25 * v, .6 * v) : col.setRGB(.8 * v, v, .62 * v)).clone() });
      }
    }
    perHole(tuftGeo, rimMat, tee, teeStarts); perHole(tuftGeo, rimMat, rim, rimStarts); if (reeds.length) perHole(tuftGeo, rimMat, reeds, reedStarts);
  }
  {
    // Fallen leaves and twigs on the putting circle's litter, as geometry: a leaf is 4 triangles, cupped (its edges curl up
    // 4-8 mm, each half lit as its own facet), 4.5-11 cm long; a twig is the same shape drawn out to 10-28 cm and 1 cm wide.
    // Tan, brown, damp dark, birch yellow, rust, a few still green. Dense where the ground shader's litter is (its splat,
    // frayed by noise), a few strays into the turf, within 11 m of each pin: the dirt in front of the putt lens gets per-leaf
    // shape and shade at any resolution, which the litter tile, magnified ~1.5x there on a phone, cannot.
    const lrng = makeRng(seed + 919), cu = .07, Vt = { b: [0, 0, -.5], l1: [-.5, cu, -.1], l2: [-.3, cu * .8, .24], t: [0, .01, .5], r2: [.3, cu * .8, .24], r1: [.5, cu, -.1] };
    const P = [], N = [];
    for (const [a, b, c, s] of [['b', 'l1', 'l2', 1], ['b', 'l2', 't', 1], ['b', 't', 'r2', -1], ['b', 'r2', 'r1', -1]]) { P.push(...Vt[a], ...Vt[b], ...Vt[c]); for (let j = 0; j < 3; j++) N.push(s * .14, .99, 0); }
    const leafGeo = new THREE.BufferGeometry(); leafGeo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); leafGeo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    const leafMat = toonMaterial({ roughness: .92 });
    // Past ~10 m from the eye a leaf is under 3 px and adds only speckle on top of the litter tile (which carries leaves at that
    // scale already), so each one shrinks to a point between 10 and 13 m: the putt lens keeps the leaves at its feet and round the pole.
    leafMat.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      transformed *= 1. - smoothstep(10., 13., distance((modelMatrix * instanceMatrix[3]).xyz, cameraPosition));
      #endif`); };
    leafMat.customProgramCacheKey = () => 'chains-leaf-litter';
    const PAL = [[.36, [.56, .41, .24]], [.34, [.38, .25, .13]], [.14, [.22, .15, .09]], [.06, [.7, .54, .2]], [.05, [.55, .29, .12]], [.05, [.32, .33, .14]]];   // linear albedo, the litter tile's own range (its shader lifts the photo ~2.5x)
    const spots = [], starts = [], dens = quality === 'low' ? 50 : 60;   // leaves per m2 under a full litter weight: since the chip relief (materials.js) the mulch carries its own detail, and 85-100 a m2 of orange and yellow leaves read 'scattered on top' of it (r3 ground)
    const leaf = (x, z) => {
      const twig = lrng() < .07, L = twig ? .1 + lrng() * .18 : .045 + lrng() * .065, w = twig ? .008 + lrng() * .006 : L * (.45 + lrng() * .3);
      let p = lrng(), base = PAL[0][1]; for (const [pr, c] of PAL) { if ((p -= pr) < 0) { base = c; break; } }
      const g = .75 + lrng() * .45, c = twig ? col.setRGB(.26 * g, .19 * g, .13 * g) : col.setRGB(base[0] * g, base[1] * g, base[2] * g);
      spots.push({ m: lay(x, meshY(x, z) + .004, z, lrng() * 6.283, (lrng() - .5) * .3, (lrng() - .5) * .3, w, twig ? .03 : L * (.6 + lrng() * .8), L), c: c.clone() });
    };
    for (const h of holes) {
      starts.push(spots.length);
      for (let k = 0, n = Math.round(Math.PI * 121 * dens); k < n; k++) {
        const a = lrng() * 6.283, r = .45 + Math.sqrt(lrng()) * 10.5, x = h.basket[0] + Math.cos(a) * r, z = h.basket[1] + Math.sin(a) * r;
        const l = at4(splats, 2, x, z) + (noise(x * 1.3 + 5, z * 1.3 + 5) - .5) * .5, keep = Math.max(smooth(.25, .65, l), smooth(.05, .25, l) * .07);
        if (lrng() > keep) continue;
        leaf(x, z);
      }
      // and blown round the tee (r3 ground: "no leaf litter, bare or worn patches around the tee"): drifts of a few a square metre on
      // the gravel apron and the trail, sparser on the turf, none on the bed (props.js lays its stone above the ground), out to ~10 m
      const cy = Math.cos(h.yaw), sy = Math.sin(h.yaw);
      for (let k = 0; k < 5000; k++) {
        const u = (lrng() - .5) * 14, w = 3 - lrng() * 13, x = h.tee[0] + u * cy + w * sy, z = h.tee[1] - u * sy + w * cy;
        const stone = Math.max(smooth(.1, .4, at4(splats, 0, x, z)), smooth(.25, .5, at4(turf, 3, x, z)) * (1 - smooth(.42, .62, Math.abs(at4(turf, 2, x, z)))));
        if (Math.max(Math.abs(u) - BED.u, -w - BED.f1, BED.f0 + w) < .06 || lrng() > (.2 + stone * .6) * smooth(.35, .65, noise(x / 2.1 + 3, z / 2.1 + 11))) continue;
        leaf(x, z);
      }
    }
    perHole(leafGeo, leafMat, spots, starts);
  }
  } finally { Math.random = R0; }
  // Water (water.js): one sheet per pond cut from the terrain grid, on its own id stream like the block above.
  let water; { const R1 = Math.random; Math.random = makeRng(seed * 53 + 977); try { water = buildWater({ ponds, pos, W, H, segX, segZ, trees, height, def, quality, ripple: waterNormal, hide: [carpet] }); } finally { Math.random = R1; } }
  if (water.meshes.length) group.add(...water.meshes); waters.push(...water.meshes);

  // --- sky, lights, fog ---
  // Two suns on purpose. The key light stands high (def.sun[0], 24-42°) so open turf takes most of its strength and
  // shadows stay short; the visible disc, its aureole, the haze's forward scatter and Full's light shafts hang low
  // (def.sun[2], ~11°) just inside the top of hole 1's tee frame (7° down, 45° lens), on the same side of the fairway
  // as the key, so the light reads from the disc and the shadows agree on where it comes from.
  const deg = THREE.MathUtils.degToRad, sunDir = new THREE.Vector3().setFromSphericalCoords(1, deg(90 - def.sun[0]), deg(def.sun[1]));
  const discDir = new THREE.Vector3().setFromSphericalCoords(1, deg(90 - def.sun[2]), deg(def.sun[3])), sunColor = new THREE.Color(def.sunColor);
  // Away from the sun a pale, faintly cool grey: the swatch half way to a neutral grey (the old swatch x .66/.72/.82 sat
  // darker than the sunlit dirt it veiled and read as blue-grey smog). Toward the disc the air is lit from behind: the
  // swatch mostly replaced by the key's own warm white, brighter than the away side, so backlit woods fade into sunlit air.
  const haze = new THREE.Color(def.fog[0]).lerp(new THREE.Color(.66, .66, .62), .5).multiplyScalar(.9);
  Object.assign(FOG.sun, { x: discDir.x, y: discDir.y, z: discDir.z });
  // w3-4 verdicts called 60% of the key "a uniform peach-cream veil", "a sepia backdrop": a quarter of it now, over the
  // haze a little brighter, so the backlit side is bright near-neutral air with a mild warm lift, not a golden filter.
  const warm = haze.clone().multiplyScalar(.85).add(sunColor.clone().multiplyScalar(.25));
  // The environment fill is baked from the dome with the old, dimmer blue-grey horizon, so brighter air does not also lift
  // every shade and the athlete's skin: the fill is sky light, the haze colour is what the air between us and the woods adds.
  const fillHaze = new THREE.Color(def.fog[0]).multiply(new THREE.Color(.66, .72, .82)), fillWarm = new THREE.Color(def.fog[0]).multiply(new THREE.Color(.95, .86, .6));
  Object.assign(FOG.haze, { r: fillHaze.r, g: fillHaze.g, b: fillHaze.b }); Object.assign(FOG.warm, { r: fillWarm.r, g: fillWarm.g, b: fillWarm.b });
  // The glare a shade warmer than the key (its light took the long way through the air), and ~40% of the key's strength:
  // any brighter and the tee's back third, which looks into the lobe, goes to a milky cream veil.
  const glow = { r: sunColor.r * .42, g: sunColor.g * .39, b: sunColor.b * .33 }; Object.assign(FOG.glow, glow);   // glow: the base, which the putt scales (update(): PUTT_AIR.glow)
  scene.userData.sun = { dir: discDir, color: sunColor, fog: FOG, gap: { hole: gapHole, aim: gapAim, reach: gapReach, sun: gapSun }, putt: PUTT_AIR, fly: FLY_AIR, air: treeAir, far: farLight };   // air: the putt factor (update())   // effects.js aims the light shafts at the disc; FOG for the debug hook
  const sky = skyDome(def, pano); scene.add(sky);
  // Image-based ambient on both tiers: the dome itself prefiltered, so the fill is this sky's blue from above and a
  // green-brown bounce from below (the dome's `ground` switch) and the sun's aureole glints in discs, chains and water.
  // The cube camera's far plane has to reach the 1100 m dome.
  const pmrem = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene(); sky.material.uniforms.ground.value = 1; envScene.add(sky);
  const envRT = pmrem.fromScene(envScene, .04, 1, 2000); envScene.remove(sky); sky.material.uniforms.ground.value = 0; scene.add(sky); pmrem.dispose();
  // w3-8 putt verdict ("one flat milky grey-green veil behind the basket; trees just past the pin as pale as the farthest"):
  // the air itself is bright, like the reference's far tree line (~195,180,160), and the fog chunk keeps it off everything
  // within 34 m, so the midground stays dark and green and only the far rows lift, step by step, into luminous air: a
  // faintly cool grey away from the sun, a brighter near-white toward it.
  // w4 putt verdicts ("murky mid-tone", "one warm cream tint that never cools with distance"): bluer and brighter, and
  // thinner (pine's density .007 -> .0045, clear to 34 m), so far rows lift toward sky-tinted air with their silhouettes kept.
  haze.multiply(new THREE.Color(1.5, 1.75, 2.35)); warm.multiply(new THREE.Color(1.9, 1.85, 1.8));
  Object.assign(FOG.haze, { r: haze.r, g: haze.g, b: haze.b }); Object.assign(FOG.warm, { r: warm.r, g: warm.g, b: warm.b });
  scene.environment = envRT.texture; scene.environmentIntensity = .5; scene.background = null;
  // Aerial perspective: see the fog chunk above skyDome(). def.fog[1] is an exponential density per metre of eye distance.
  scene.fog = new THREE.FogExp2(haze, def.fog[1]);
  // One warm key from the disc's side of hole 1: the tee shot is side-back-lit and the athlete and trunks keep a lit flank.
  const sun = new THREE.DirectionalLight(sunColor, def.sun[4]); sun.castShadow = true;
  const sm = quality === 'low' ? 1024 : 2048; sun.shadow.mapSize.set(sm, sm);
  // 120 m box following the focus in update(): wide enough that trees off-frame toward the sun still rake shadows across the frame.
  const extent = 60, sc2 = sun.shadow.camera; sc2.left = sc2.bottom = -extent; sc2.right = sc2.top = extent; sc2.near = 1; sc2.far = 400;
  sun.shadow.radius = 2; sun.shadow.bias = -0.0004; sun.shadow.normalBias = .04;   // Lite: the Vogel taps reach 2 texels (23 cm), about the penumbra of a crown 20 m up; the normal bias covers that slope
  scene.add(sun, sun.target);
  // Full: the near cascade. A second shadow map 24 m across at 2048² (1.2 cm texels) round the play, blended into the
  // 120 m one over its outer fifth (the shadow chunk above skyDome()); it adds no light of its own. On Full both maps grow
  // their penumbra with the blocker's height over the receiver (contact hardening): a basket pole or a trunk's foot cuts a
  // hard line, a leaf 10 m up a 6 cm soft one, a pine crown 25 m up across the hill a 15 cm one. The near map spans only
  // 120-210 m from the light (30 m of casters above the focus, the slopes below it) for depth precision. sunPenumbra: per
  // map (near, far), texels of penumbra radius per unit of shadow depth (depth range x tan .34° / texel), and the widest.
  // Mobile runs it too, at 1024² (2.3 cm texels): its 120 m map alone (11.7 cm) gave the athlete a blob and the basket and pole no shadow at all.
  const nearSize = quality === 'low' ? 1024 : 2048, near = new THREE.DirectionalLight(sunColor, 0), nearTexel = 24 / nearSize;
  if (near) { const c = near.shadow.camera; c.left = c.bottom = -12; c.right = c.top = 12; c.near = 120; c.far = 210; near.castShadow = true; near.shadow.mapSize.set(nearSize, nearSize);
    near.shadow.bias = -.0003; near.shadow.normalBias = .03; scene.add(near, near.target);
    Object.assign(PENUMBRA, { x: (c.far - c.near) * .006 / nearTexel, y: 12, z: (sc2.far - sc2.near) * .006 / (extent * 2 / sm), w: 6 }); Object.assign(FLECK, { z: 24, w: c.far - c.near }); }
  // The shadow cameras' own axes (Object3D.lookAt from the sun toward the focus, up +y): update() snaps each camera's
  // centre to its texel grid on them, so shadow edges hold still while the camera follows the play instead of crawling.
  // The near one's centre on them also anchors its sun flecks to the ground (FLECK.xy).
  const lightR = new THREE.Vector3(0, 1, 0).cross(sunDir).normalize(), lightU = sunDir.clone().cross(lightR), aim = new THREE.Vector3();
  const place = (light, p, texel) => { const a = Math.round(p.dot(lightR) / texel) * texel, b = Math.round(p.dot(lightU) / texel) * texel;
    light.target.position.copy(p).addScaledVector(lightR, a - p.dot(lightR)).addScaledVector(lightU, b - p.dot(lightU)); light.position.copy(light.target.position).addScaledVector(sunDir, 180); return [a, b]; };
  // The sky fill: the course's sky blue half way to white, about a quarter of the light on open turf (the sun the rest), so
  // on screen shade sits at about half of sun (sRGB) and reads cool: it is lit by the sky alone (the environment map adds the
  // dome's own blue). Any bluer and brown mulch in shade went a dead charcoal grey instead of the same tan dirt, darker and a
  // touch cooler; a third of sun read as brown stains, two thirds as soft shapeless patches. From below, the warm bounce off
  // the sunlit ground (def.hemi[1]): it lights trunks and crown undersides, which went near-black against the haze without it.
  const hemi = new THREE.HemisphereLight(new THREE.Color(def.hemi[0]).lerp(new THREE.Color(1, 1, 1), .3), def.hemi[1], 1.5); scene.add(hemi);

  // Contact occlusion, multiplied into whatever is under it: tight rings where a trunk or the basket meets the ground (the
  // shadow map cannot resolve that corner and the sky fill has no occlusion of its own), and the soft pool under each tee
  // mat. One merged ground-conforming mesh, one draw; distance fades it into the haze. rings: radii (x, z) and occlusion.
  const shadowParts = [];
  const groundShadow = (cx, cz, rx, rz, rings, occ, segments = 12) => {
    const positions=[], alpha=[], indices=[];
    for(let ring=0;ring<rings.length;ring++) for(let j=0;j<=segments;j++) {
      const a=j/segments*Math.PI*2, x=cx+Math.cos(a)*rx*rings[ring], z=cz+Math.sin(a)*rz*rings[ring];
      positions.push(x,height(x,z)+.04,z); alpha.push(occ[ring]);
    }
    for(let ring=0;ring<rings.length-1;ring++) for(let j=0;j<segments;j++) {
      const a=ring*(segments+1)+j,b=a+segments+1;indices.push(a,a+1,b,b,a+1,b+1);
    }
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    g.setAttribute('shadowAlpha',new THREE.Float32BufferAttribute(alpha,1));g.setIndex(indices);shadowParts.push(g);
  };
  // A trunk standing on the ground hides most of the sky at its foot (the flare and the roots, which the collider radius
  // leaves out), about half of it a third of a diameter out, none at 3 diameters: the base sits in a pool. 32 triangles a tree.
  for(const t of trees) if (quality !== 'low' || fairwayInfo(holes, t.x, t.z).d < 45) groundShadow(t.x,t.z,t.r,t.r,[1,1.7,6],[.7,.45,0],8);   // Lite: the deep woods' pools (125k triangles course-wide, never culled) buy its blade carpet instead; past 45 m off every fairway the foot of a trunk is a few pixels behind others
  for(const h of holes) {
    groundShadow(h.tee[0]+.65,h.tee[1]+.4,1.5,2.3,[0,.48,.82,1.2],[.16,.12,.05,0],20);
    groundShadow(h.basket[0],h.basket[1],1,1,[0,.2,.27,.42,.75],[.35,.4,.62,.25,0],16);   // the tray's .34 m dish hides the sky from the footing; a dark crease where the footing meets the ground
  }
  if (shadowParts.length) {
    const shadowMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.MultiplyBlending, premultipliedAlpha: true,
      vertexShader: 'attribute float shadowAlpha;varying float vAlpha;varying float vDepth;void main(){vAlpha=shadowAlpha;vec4 mv=modelViewMatrix*vec4(position,1.);vDepth=-mv.z;gl_Position=projectionMatrix*mv;}',
      fragmentShader: 'varying float vAlpha;varying float vDepth;void main(){gl_FragColor=linearToOutputTexel(vec4(vec3(1.-vAlpha*(1.-smoothstep(38.,170.,vDepth))),1.));}' });   // encoded, so Lite's sRGB canvas darkens by the same linear factor as Full's HDR target
    const shadows = new THREE.Mesh(mergeGeometries(shadowParts), shadowMat); shadows.renderOrder = 1; shadows.name = 'ground-contact'; group.add(...partitionStaticMesh(shadows));
    shadowParts.forEach(g => g.dispose());
  }
  // 0 on the fairway, 1 in the rough: the flight model uses it for skip, roll and slide friction.
  const rough = (x, z) => { const fi = fairwayInfo(holes, x, z); return clamp((fi.d - 7 * def.fairwayW) / 5, 0, 1); };
  const world = { height, normal, treesNear, inWater, waterLevel, inBounds, wind: [0, 0], basket: null, ponds, holes, rough, capsules: dressing.capsules, camBlockers: [...dressing.capsules, ...(dressing.camCapsules || [])], judge: null };
  // The hazards of the hole in play (hazards.js): their rope, signs and pad are drawn for that hole only, and world.judge rules on
  // a throw from its release point, recorded flight and physics result (null on a hole with none: nothing changes there).
  const hazardProps = buildHazardProps({ holes, height, dry: (x, z) => !inWater(x, z) }); for (const g of hazardProps) if (g) group.add(g);
  const setHole = i => { const h = holes[i]; hazardProps.forEach((g, k) => { if (g) g.visible = k === i; }); world.judge = hasHazards(h) ? (pos, traj, r) => rule(h, world, pos, traj, r) : null; tuftHoles.forEach((l, k) => l.forEach(t => { t.visible = k === i; })); world.basket = { x: h.basket[0], y: h.basketY, z: h.basket[1] }; gapHole.value.set(h.basket[0], h.basket[1], gapHole.value.z, h.basketY); const L = Math.hypot(h.tee[0] - h.basket[0], h.tee[1] - h.basket[1]) || 1; gapAim.value.set((h.tee[0] - h.basket[0]) / L, (h.tee[1] - h.basket[1]) / L, gapAim.value.z, gapAim.value.w); };
  // The far shadow map covers a 120 m box. Keep it and its camera paired
  // between updates. The close cascade still tracks the athlete every frame.
  sun.shadow.autoUpdate = false;
  let nextShadow = 0;
  const update = (dt, t, focus, view, nearFocus = focus, cam, swinging = false, subjectHeight = null) => {   // nearFocus: where the near cascade sits (main.js holds it still through a flight); cam: the lens, for the sets only it sees (treeLod)
    dressing.update(dt, view);
    if (cam && view && focus && subjectHeight != null) {
      // vViewPosition points from the fragment back to the lens.
      sightOffset.subVectors(view, focus);
      sightOffset.y -= subjectHeight;
      const distance = sightOffset.length();
      sightOffset.applyQuaternion(inverseEye.copy(cam.quaternion).invert()).divideScalar(distance || 1);
      sight.value.set(sightOffset.x, sightOffset.y, sightOffset.z, Math.min(distance, 10));
    } else sight.value.set(0, 0, 0, 0);
    if(view && t-lastCull>.25){lastCull=t;for(const c of clusters){const p=c.boundingSphere.center;const r=c.boundingSphere.radius+155;c.visible=(p.x-view.x)**2+(p.z-view.z)**2<r*r;}}
    if (view) treeLod(view, t, focus, cam);   // trees: 3D near the eye, impostors beyond (the trees section)
    if (view) FOG.shape.w = height(view.x, view.z);   // the haze thins with height above the ground, not above the eye: the flyover drone looks through thinner air
    // Near the pin the air thickens, as the broadcast's long putt lens compresses the woods behind the basket (w4-5 putt
    // verdicts: the stand 30-45 m out, 25-40 m past the pin, took no haze at all under the tee's 34 m clear zone and read as
    // "a flat wall a few metres behind the pin"). Within ~15 m of the basket the air takes PUTT_AIR's shape (below),
    // so birches just past the pin keep their bark and each row behind them lifts a step; the air turns a darker grey
    // (the tee's near-white bank read as "a fog bank as
    // bright as the sunlit dirt" under a canopy) and keeps its warm lift toward the sun. The tee (85 m out) keeps its crisp air.
    // w5-1 putt verdict ("a milky white-green fog a few metres behind the basket; trees 10 m past it as flat as trees 60 m
    // away"): a 22 m clear zone with a 10 m knee put 16% on the stand 30 m past the pin, and against that dim understorey
    // even 16% of bright air lifted every trunk to one value. Now clear to 28 m (~19 m past the pin) with a 50 m knee, so
    // the optical depth creeps in (eye distance 40 m 4%, 50 m 12%, 60 m 21%, 80 m 39%, 100 m 55%, 150 m 80%): rows at 20 m
    // past the pin keep full dark trunks, 40 m a light veil, 80 m most of the way to the air, which is a cool blue-grey
    // (#aab8c6-ish on screen) instead of the green-grey that read as fog.
    if (view && world.basket) { const k = 1 - THREE.MathUtils.smoothstep(Math.hypot(view.x - world.basket.x, view.z - world.basket.z), 15, 40), P = PUTT_AIR, m = (a, b) => a + (b - a) * k;
      FOG.putt = k;   // effects.js's Aerial pass grades Full's putt by it (a plain field, no uniform)
      Object.assign(FOG.shape, { x: m(34, P.clear), y: m(TEE_AIR, P.density), z: m(30, P.knee) }); Object.assign(FOG.air, { x: P.air[0], y: P.air[1], z: quality === 'low' ? m(0, P.air[2]) : 0, w: P.air[3] }); Object.assign(FOG.beam, { x: quality === 'low' ? m(0, P.beam[0]) : 0, y: P.beam[1], z: P.beam[2], w: P.beam[3] }); Object.assign(FOG.rays, { x: P.rays[0], y: P.rays[1], z: P.rays[2], w: quality === 'low' ? m(0, P.air[4]) : 0 });   // Lite's Aerial ramp at the putt only: g2 c1 ran it everywhere and the tee lost light 2/2 -> 0/2 (its arch and woods 20-80 m out washed)
      const fly = quality === 'low' ? THREE.MathUtils.smoothstep(view.y - FOG.shape.w, 3, 4.5) * (1 - k) : 0; if (fly > 0) Object.assign(FOG.air, { x: FLY_AIR[0], y: FLY_AIR[1], z: FLY_AIR[2] * fly, w: FLY_AIR[3] });   // and from the air (the flyover drone, 4.5 m+ over the ground; 5.3 m at the intro frame): FLY_AIR; the tee's eye stays under 3 m, so its frame keeps the tee's crisp air
      const PH = quality === 'low' ? P.hazeLite : P.haze; const ft = i => 1 + (FLY_AIR[4 + i] - 1) * fly; Object.assign(FOG.haze, { r: haze.r * m(1, PH[0]) * ft(0), g: haze.g * m(1, PH[1]) * ft(1), b: haze.b * m(1, PH[2]) * ft(2) }); Object.assign(FOG.warm, { r: warm.r * m(1, P.warm[0]), g: warm.g * m(1, P.warm[1]), b: warm.b * m(1, P.warm[2]) }); const gl = m(1, P.glow); Object.assign(FOG.glow, { r: glow.r * gl, g: glow.g * gl, b: glow.b * gl }); treeAir.value = Math.max(k, fly * FLY_AIR[7]); treeKeep.value = m(0, P.keep); sun.intensity = def.sun[4] * m(1, P.sun); sun.shadow.radius = m(2, P.soft); Object.assign(SOFT, quality === 'low' ? { x: P.shade[0] * k, y: P.shade[1], z: P.shade[2] * k } : { x: 0, z: 0 }); hemi.intensity = 1.5 * m(1, P.fill[0]); scene.environmentIntensity = .5 * m(1, P.fill[1]); gapHole.value.z = m(1.5, P.cut); gapAim.value.w = m(.4, P.aim); gapReach.value.set(m(15, P.reach[0]), m(35, P.reach[1]), m(3.2, P.reach[2])); }   // the putt's canopy gaps (PUTT_AIR.cut, .aim, .reach); the tee and flyover keep 1.5, .4, 15-35 m and 3.2 m cells
    windClock.value=t; sky.material.uniforms.time.value = t;
    water.update(t, world.wind);
    if (focus) {
      if (t >= nextShadow || (!near && swinging) || focus.distanceToSquared(sun.target.position) > 4) {
        place(sun, focus, extent * 2 / sm);
        sun.shadow.needsUpdate = true;
        nextShadow = t + 1/30 - .0005;
      }   // the near cascade sits 5 m ahead of the focus, so it covers the putt's basket and the lawn in front of the tee
      if (near) { aim.set(nearFocus.x - (view?.x ?? nearFocus.x), 0, nearFocus.z - (view?.z ?? nearFocus.z)); const l = aim.length(); [FLECK.x, FLECK.y] = place(near, aim.multiplyScalar(l > .1 ? 5 / l : 0).add(nearFocus), nearTexel); } }
  };
  const dispose = () => {   // tear down so another course can be built into the same scene
    for(const w of waters)w.userData.dispose?.();
    scene.remove(group, sky, sun, sun.target, hemi); if (near) { scene.remove(near, near.target); near.shadow.map?.dispose(); } scene.fog = null; scene.environment = null; scene.background = null; pano?.dispose(); envRT?.dispose();
    group.traverse(o => { if (o.isInstancedMesh) o.dispose(); o.customDepthMaterial?.dispose(); if (!o.geometry?.__shared) o.geometry?.dispose(); for (const m of [].concat(o.material || [])) { if (m.__shared) continue; for (const k of ['map', 'normalMap', 'roughnessMap']) if (m[k] && !m[k].__shared) m[k].dispose(); m.dispose(); } });
    sky.geometry.dispose(); sky.material.dispose(); sun.shadow.map?.dispose();
  };
  return { def, quality, world, holes, group, sky, terrain, update, setHole, sunDir, baskets, dispose, scenery: { bushes, shrubs }, props: dressing.meshes, strike: dressing.strike, shadowOnly: shadowLeaf };   // scenery: the non-colliding plants (x, z, s), for QA (tools/qa/fairness.mjs counts discs resting in one); props: the built dressing, for the run-up camera's line-of-sight rays
}

// Aerial perspective for every fogged material on both tiers: exponential in the true eye distance past 8 m (not
// FogExp2's squared view depth, which whited out 150 m), toward a pale grey haze plus a warm forward-scatter lobe
// round the sun's disc, so the tree line glows where the sun hangs and stays a clean blue behind the golfer. The
// haze is our own linear uniform (three hands fogColor to direct-to-screen Lite draws already sRGB-encoded) and the
// mixed colour is tone mapped and encoded here whenever the material itself is, because fog lands after that step.
// FOG is shared by reference into every ShaderLib material (cloneUniforms copies plain objects by reference), so each
// course just rewrites it; the sky dome reads the same three values, so its horizon is exactly the fog along that ray.
const PUTT_AIR = { clear: 28, density: .25, knee: 30, haze: [.42, .52, .78], hazeLite: [.26, .45, 1.2], warm: [1.65, 1.45, 1.1], glow: 2.2, keep: .6, cut: 1.35, aim: 1.1, reach: [25, 45, 2], sun: 1.2, fill: [1.08, 1.18], shafts: .21, air: [33, .07, .95, 1.1, .1], beam: [1.55, 17, .045, .8], rays: [.32, 6, 13], soft: 3, shade: [.04, .5, .75] };   // g22 air c1 (haze 2/4 against DGM, the same complaint three finals running: 'a milky white wash that starts too close', 'trees ~20 m back already as washed out as the farthest forest', 'trees at different distances get almost the same lift'): Lite's air 15 m/.045 -> 33 m/.07 with its share a step brighter (1.05 -> 1.1), so the putt reads in three steps instead of one veil (eye distance under 33 m none, 40 m ~14%, 45 m ~30%, 50 m ~45%, 60 m ~67%, 80 m ~87%; it was 25 m 16%, 30 m 27%, 40 m 48%), and the beam's screen (the fog chunk) starts at 20 m on the same quadratic onset instead of a linear one from 8 m (density .03 -> .045: 30 m 16%, 40 m 40%, 60 m 73%; it was 30 m 48%, 40 m 62%), so the warm glow toward the sun sits in the far air and off the 20-30 m trunks. air[4]: a light mid veil (FOG.rays.w; up to 10% of the air, 18 m to 40 m), so the round tree and the trunks just past the pin lose a little colour rather than none (with no veil, 30-40 m kept the foreground's saturation). Measured by depth band on the phone putt (saturation, luma std in 8 px blocks): 20-30 m .27/18 -> .42/22, 30-40 m .16/12 -> .37/16, 40-50 m .10/6.7 -> .15/9.3, 60-80 m luma 178 -> 178 at rgb 175,179,182; the mulch within 12 m unchanged. r6 air c2 (haze 1/2 against DGM: 'a flat, even blue-white wash on the back trunks, with no light direction or glow'; 'tint it warm toward the sun side, add a light-shaft or bloom glow through the canopy gaps'): beam, Lite's forward scatter (the fog chunk: the air past 8 m screens in the warm glare within ~20° of the low disc, combed into soft rays by `rays`), so the upper-left canopy gaps glow gold in shafts (phone putt, x 600-1100 y 0-300: rgb 143,141,129 -> ~170,163,145), and the air's own share a step dimmer (air[3] 1.2 -> 1.05), so the stand away from the sun stays a cool blue-grey with a little more of its bark (50-100 m luma sd 14/11 -> 17/14). Tried: the glare added to the air's share only (no rays; 'more veil', not light), and rays at 1.0/14/31 with gain 2.8 (the upper left went milky). r6 air c1 (haze 2/4 against DGM and 0/4 against the round before: 'the background trees 30 m+ keep full green saturation and dark contrast, near, mid and far one flat plane'; the 12 m / .06 air before it was 'a uniform milky veil from a few metres behind the basket'): Lite's air 22 m/.032 -> 15 m/.045 with a slightly brighter, bluer ceiling, so the putt frame's layers part (eye distance 20 m ~5%, 27 m ~20%, 34 m ~36%, 45 m ~56%, 60 m ~74%; the basket 9 m, the banners 15 m, the left trunks 27 m, the round tree 34 m, the birches 38-58 m). Measured by depth band on the phone putt (luma, saturation, luma std): 25-35 m 131/.39/46 -> 139/.21/37, 35-50 m 132/.20/34 -> 153/.10/25, 50-70 m 149/.08/18 -> 171/.09/14 (rgb 166,172,176, away from the sun cooler still), 0-18 m unchanged; the old air gave 146/.17/32, 165/.09/20, 180/.05/12 there, one pale band. r5 forest c1 (haze 2/4 against DGM: 'one uniform milky white veil from a few metres behind the basket: mid trees at 20 m as washed as the far forest, the layers merge'; 'make the fog build with distance, later start, tinted with the sky colour, not white'): Lite's air 12 m/.06 -> 22 m/.032, so the trunks and crowns 10-30 m out keep their bark, green and contrast (eye distance 30 m ~6%, 45 m ~27%, 60 m ~46%, 90 m ~72%, 150 m ~90% of the .92 ceiling) and only the far stand washes, toward a cooler, bluer air (hazeLite; Full's Aerial pass keeps haze). r3 look g1 c1 (haze 2/4 against DGM: 'the mid-ground 15-30 m as crisp and saturated as the foreground, the haze only a grey-white curtain at the very back, a fog wall'; 'tree shadows crisp, evenly dark parallel stripes, equally sharp near and far'): air 30 m/.065 -> 12 m/.06 with a soft quadratic onset (the fog chunk's 15 m knee: eye distance 15 m ~3%, 22 m ~17%, 30 m ~32%, 45 m ~66%, 60 m ~80%), toward an air half as bright within 20 m as past 60 m, so the mid-ground loses contrast and saturation toward a cool mid-tone instead of lifting milky; the warm lobe widened toward the sun past ~35 m only (a broad warm share at mid range read sepia); shade: Lite's sun taps widen 4% per metre past 8 m (up to 1.5x) and the air fills 75% of the shade by 45 m, so the lawn's bars pale and soften with distance while the near ones stay dark (taps <= 4.5 texels: no stepping). Tried: a 14 m start with the old bright air everywhere (milky); a 10-exponent warm lobe at all ranges (the mid tree went sepia); +.35 desaturation on the air share (grey cardboard). r3 look g1 (haze 1/4 against DGM: 'one flat white wash over a nearby wall of birches', 'the far trunks keep near-foreground contrast'): the air's share is now the cool haze itself (the fog chunk), not the warm lobe times a gain, which the Lite grade's warm highlight split turned cream; it starts at 30 m and climbs faster (27 m/.055/.75/1.5 -> 30/.065/.9/1.15), so the rows within 30 m keep their bark and the stand 40-75 m back steps into a cool blue-grey (phone putt by depth band: 55-75 m rgb 188,179,156 sd 19 -> 178,181,175 sd 12; 40-55 m sd 28 -> 23; 22-40 m unchanged). r3 look c2 (haze 0/4 on the phone putt: 'the far birches keep the near trunks' contrast and saturation, one flat wall'; c1's 20 m start faded the round tree just past the pin as much as the deepest rows): air 22 m/.018/.55 -> 27 m/.055/.75, so the 10-27 m trunks keep their dark bark and each row past ~30 m steps back (eye distance 35 m 27%, 45 m 47%, 60 m 63%), and the air's share is a cool blue-grey (the fog chunk's gain) instead of cream. g2 foliage c2 (haze 0/2 twice on the phone: "far trees keep the near trees' saturation and contrast, the forest one flat wall"; "shadows under trees hard dark stencils"): air: Lite's own aerial perspective round the pin (the fog chunk's FOG.air: start m, density per m, ceiling, brightness of the air's share; Full has effects.js's Aerial pass instead), measured on the phone putt: top half luma 89 -> 113 (the reference 70 and 103), rows past ~30 m go pale blue-grey while the trunks within 20 m keep their dark bark; c1's 15 m / .013 / .52 at the pass's dim gain lifted the far rows only ~5 and read as no haze at all. soft: Lite's shadow taps at the putt (texels; 2 elsewhere), fill 1/1.1 -> 1.08/1.18: penumbrae a little wider and shade a little lifted, the trunk bars still crisp (c1's 5 texels everywhere and 1.25/1.3 read as 'faint, vague shadow patches'). Woods round (2026-10-07): density .4 -> .25. With the air off, Bluffs' and Meadows' far stands went the reference's deep green; the sun and the crowns' shadow cut barely changed them: what lifted the woods behind the pin to a pale yellow-grey was the air. With the woods shrubs, the putt's top-half foliage went from value .38-.47 to .36-.43 and green-lead .29-.58 to .33-.64. Saturation round (2026-10-07): density .7 -> .4 and the air away from the disc a step darker (haze .6/.72/1.05 -> .42/.52/.78). Measured on the putt frame, the top half's foliage sat at value .45-.57 and saturation .28-.37 (the reference: .21-.39 and .40-.54): Meadows' woods past 40 m a milky wall, Bluffs' spruce blue-grey. Now .38-.47 and .32-.47 (with the leaves' own colour back), and the rows still step back. DGM round (2026-10-07, Disc Golf Masters as the reference): density 1.8 -> .7 and clear 24 -> 28 m. Their putts look through crisp, saturated woods; ours put a pale wall 20 m past the pin (top-half green-lead .15 against their .5-.78), and on the coast courses it read as sea fog. w12-3 (w12-2 lost haze 0/4: 'past ~20 m one flat cool grey-blue wash with no pull toward the sun', 'trees 30-80 m away turn into low-contrast grey cardboard layers', 'shade blotchy with little sky fill'): the air now leans on the sun. Away from the disc a cooler, dimmer blue (haze .6/.72/1.05), toward it a warm cream lobe (warm 1.65/1.45/1.1) and the forward-scatter glare 2.2x (glow: the fog chunk's and the sky dome's lobe round the disc), so the gaps upper-left glow warm and the right-hand rows go cool; the clear zone back to 24 m on a 30 m knee so the 20-40 m trunks stay dark; keep: the 3D and impostor crowns give back 60% of their far squeeze (the trees section's 20-100 m luminance and saturation squeeze), so a far crown keeps its own lit side and shade inside the haze; the sky fill in shade up to 1/1.1 (hemi, environment). w12-2 (haze 0/4: 'birches 10 m and 60 m away keep the same white-on-dark contrast under one uniform pale-yellow lift'; the shaded bushes bottom-left 'crushed near-black'): measured by depth band on the putt frame (640x360, depth from the scene's own depth buffer), the 40-60 m rows that fill most of the gaps behind the pin took ~2% air under the 42 m clear zone and sat darker (luma 75, black point 34) than the 25-40 m ones (85), with a beige air (78, 76, 57). Now the air starts at 20 m on a short 25 m knee and a lighter density, so it grades: 10-25 m untouched (luma 119, saturation .38), 25-40 m a first step (black point 36 -> 49, saturation .37 -> .24), 40-60 m 122 (black point 91), 60-80 m 146, 80-110 m 163, beyond 181; and the air is a cool grey (haze gains .85/1.05/1.7, the disc's lobe near-neutral 1.1/1.12/1.15: 40-80 m reads 120-146, 123-146, 126-151 rgb instead of beige), with the sky fill back up a little (.75/.8 -> .85/.9) so shade is cool mid-dark, not black. w11-5's 70 m knee still left the 40-60 m rows under 10%. w11-1 (haze 3/6: 'a uniform milky beige wash from a few metres past the basket', 'shade barely darker than sun'): the top half sat at luma 114 against the reference's 73 and the lit ground peaked at 169 against 187, so the air clears to 42 m and thins (density 4.5 -> 2.6, knee 50 -> 40: rows 40-60 m out keep their trunks, the far gaps still lift pale), the key rises 1.2x over a sky fill (hemi, environment) cut to .75/.8, so lit dirt sits ~2x its shade, and Full's light shafts and veiling glare keep 30% (their diagonal cream streaks were most of the upper-left 'milky wash'). The air round the pin (update()): clear distance (m), density scale, knee (m), haze and warm-lobe gains (r, g, b); key and fill gains (hemi, environment); effects.js's shaft and glare gain; the putt's canopy gaps (the trees section): gapHole.z's cut round the pin, gapAim.w's on the approach, gapReach (where they give way to the course-wide cut, m, and the gap noise's cell, m). w8-3 cycle 3: A/B live, with the crowns' shadows off the clearing is sunlit and the trunks lay long crisp bars across it (the pole and tray too); every crown shadow on (cut 1, approach .4) buries them under canopy shade, and 9 m cells turned that shade into the 'wide parallel stripes nothing could have cast' (w8-2, 2/6). Now most crowns within 25 m open (cut 1.35, approach 1.1: the clearing and the dirt in sun: bare dirt luma ~125 lit, ~74 in the tray's shadow, the reference 126 and ~60-116), cut by 2 m cells so what still casts is broken clumps with sun between, and the trunk, pole and tray shadows read on sunlit ground, all falling one way. w8-2: the putt had lost its trunk streaks (w7-1 had them): A/B live, the lawn is 75% sunlit, but with every crown within 15 m cut (2.2) only thin trunk bars crossed it and the green's blade noise swallowed them, so the critics saw 'no readable cast shadows, soft blotches, you cannot tell where the sun is'. Now the crowns keep their shade (cut 1: about half of them cast), cut by a noise ~3x coarser: light-plane cells 9 m across stretch ~2.5x along the sun on the ground at 24°, so the canopy lays long diagonal shade bands with sunlit swaths between (the reference's clearing), all running one way with the trunk bars. And the air there was a cold blue (haze .73, 1.09, 1.96 linear: 'a milky blue-white veil, nothing picks up the sun's warmth'): now a warm pale (~1.37, 1.39, 1.34, the lobe toward the disc a cream 2.1, 1.83, 1.4), a little denser so each row past ~40 m lifts a step into it. Earlier: w7-2 (gains .48/.54/.66, 0/4): "the haze darkens the scene"; w7-3 (.9/1.05/1.35, density 5.5 from 28 m, 0/4): "a flat milky grey-white fog wall past ~15 m, near and far trees fade alike, overcast mist, not sunlit air"; w7-4 (gains .8/.92/1.2, warm 1.4, density 3.5): 0/6.
// The density scale away from the pin (tee, fairway, flyover). Glare round (2026-10-07, Disc Golf Masters as the reference):
// 2.25 -> .9. The air is near-white, so even a quarter of it over dark trunks 80 m out read as a pale grey wall, and
// Lakeshore, Meadows and Bluffs lost the left half of every tee to it. Saturation round (same day): .9 -> .55, the far
// spruce on Bluffs still blue-grey (top-half foliage value .49 against the reference's .21-.39). The fog chunk's ramp now
// gives (pine, eye 1.7 m up) ~3% at 60 m, 7% at 80, 11% at 100, 20% at 150: rows still step back, the treeline stays green.
const TEE_AIR = .55;
// Lite's aerial ramp from the flyover drone (the fog chunk's FOG.air: start m, density, ceiling, brightness; then the haze's
// r, g, b gain and how much of the trees' glare exemption the air takes back, treeAir). r5 forest c2 (trees 1/2 against DGM:
// 'the pines and the trees behind the arch one wall of cutouts, no atmospheric falloff'; intro: 'the dense, evenly lit tree
// wall flattens depth'): 5 m up the ground haze has thinned to a third and the crowns toward the sun kept out of what was left,
// so the stand 45-150 m out kept the near crowns' green and value. Now the 0-45 m rows (the arch, the guardian trees) stay
// clean and the stand behind steps into sunlit air, toward the sun as well (eye distance 50 m 4%, 60 m 21%, 80 m 52%, 100 m 70%).
const FLY_AIR = [45, .035, .9, 1, .85, .95, 1.15, 1];
const FOG = { sun: { x: 0, y: .2, z: 1 }, haze: { r: 0, g: 0, b: 0 }, warm: { r: 0, g: 0, b: 0 }, glow: { r: 0, g: 0, b: 0 }, shape: { x: 34, y: TEE_AIR, z: 30, w: 0 }, air: { x: 15, y: .013, z: 0, w: 0 }, beam: { x: 0, y: 32, z: .03, w: 1.5 }, rays: { x: 0, y: 9, z: 23, w: 0 } };   // shape: clear distance (m), density scale, knee (m) of the fog chunk's ramp, ground height under the eye (update()); air: Lite's putt aerial perspective (the fog chunk), effects.js Aerial's uShape: start (m), density per metre, ceiling (update(): 0 off the putt and on Full); rays.w: the putt's mid veil (PUTT_AIR.air[4]; Lite only)
for (const u of [THREE.UniformsLib.fog, ...Object.values(THREE.ShaderLib).map(s => s.uniforms)]) if (u?.fogColor) Object.assign(u, { fogSun: { value: FOG.sun }, fogHaze: { value: FOG.haze }, fogWarm: { value: FOG.warm }, fogGlow: { value: FOG.glow }, fogShape: { value: FOG.shape }, fogAir: { value: FOG.air }, fogBeam: { value: FOG.beam }, fogRays: { value: FOG.rays } });
// The sun's shadow. Directional light 0 is the sun; on Full light 1 is its near cascade (course section), which lights
// nothing: its loop pass is skipped and the sun samples its map inside the cascade's box (sunShadow() in the shadow chunk).
// So after the loop directLight still holds the sun with its shadow, which the canopy and blade shaders read. Shade is
// lit by the sky alone (no sunlight put back into it), so it reads cool and sits 2-2.5 stops under sun. The same sun
// visibility dims reflected sky: whatever shades a surface from the sun, a canopy or the basket's tray, hides most of
// the sky from it too, so shaded steel stops mirroring blue.
const PENUMBRA = { x: 0, y: 0, z: 0, w: 0 }, SOFT = { x: 0, y: 0, z: 0, w: 0 }, FLECK = { x: 0, y: 0, z: 24, w: 90 };   // FLECK: the near cascade's centre in the light's plane (m), its width (m), its depth range (m)
for (const s of Object.values(THREE.ShaderLib)) if (s.uniforms?.directionalLights) Object.assign(s.uniforms, { sunPenumbra: { value: PENUMBRA }, sunFleck: { value: FLECK }, sunSoft: { value: SOFT } });
const DIR_LOOP = [THREE.ShaderChunk.lights_fragment_begin.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'), THREE.ShaderChunk.lights_fragment_begin.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )')];
Object.assign(THREE.ShaderChunk, {
  lights_fragment_begin: THREE.ShaderChunk.lights_fragment_begin.slice(0, DIR_LOOP[0]) + THREE.ShaderChunk.lights_fragment_begin.slice(...DIR_LOOP)
    .replace('directionalLight = directionalLights[ i ];', '#if !( UNROLLED_LOOP_INDEX == 1 && NUM_DIR_LIGHT_SHADOWS > 1 )\n\t\tdirectionalLight = directionalLights[ i ];')
    .replace(/directLight\.color \*= \( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap[^;]*;/, m => `#if UNROLLED_LOOP_INDEX == 0 && NUM_DIR_LIGHT_SHADOWS > 1\n\t\tdirectLight.color *= receiveShadow ? sunShadow() : 1.;\n\t\t#else\n\t\t${m}\n\t\t#endif`)
    .replace(/(RE_Direct\( directLight[^;]*;)/, '$1\n\t\t#endif') + THREE.ShaderChunk.lights_fragment_begin.slice(DIR_LOOP[1]) + `
float sunVis = 1.;
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
	sunVis = dot( directLight.color, vec3( 1. ) ) / max( dot( directionalLights[ 0 ].color, vec3( 1. ) ), 1e-4 );
#endif`,
  lights_fragment_end: THREE.ShaderChunk.lights_fragment_end + `
#if defined( RE_IndirectSpecular )
	reflectedLight.indirectSpecular *= mix( .45, 1., sunVis );
#endif
#ifndef NO_SHADE_TINT
reflectedLight.indirectDiffuse *= mix( vec3( .9, .87, .8 ), vec3( 1. ), sunVis );   // w3-4: the old teal tint (.74, .86, .92) on the blue sky fill turned shaded dirt a colourless grey-green (sRGB ~61, 62, 54); a faint warm bounce off the sunlit floor round it keeps it brown (the blue fill times this sits near neutral).   // the canopy that shades a patch hides the warm open sky and bright ground round it too: the fill left is the blue overhead through the leaves, filtered green, so shade reads cooler and deeper than the sun pools between it. A material can opt out with defines.NO_SHADE_TINT (skin: the cool fill read lavender-grey on it)
#endif`,
  fog_pars_vertex: '#ifdef USE_FOG\n\tvarying float vFogDepth;\n\tvarying vec3 vFogRay;\n#endif',
  fog_vertex: '#ifdef USE_FOG\n\tvFogDepth = - mvPosition.z;\n\tvFogRay = ( vec4( mvPosition.xyz, 0. ) * viewMatrix ).xyz;\n#endif',   // eye-to-vertex in world axes
  fog_pars_fragment: '#ifdef USE_FOG\n\tuniform vec3 fogColor, fogSun, fogHaze, fogWarm, fogGlow;\n\tuniform vec4 fogShape, fogAir, fogBeam, fogRays;\n\tfloat fogRayN( float x ) { float i = floor( x ), f = fract( x ); return mix( fract( sin( i * 12.9898 ) * 43758.5453 ), fract( sin( ( i + 1. ) * 12.9898 ) * 43758.5453 ), f * f * ( 3. - 2. * f ) ); }\n\tvarying float vFogDepth;\n\tvarying vec3 vFogRay;\n\t#ifdef FOG_EXP2\n\t\tuniform float fogDensity;\n\t#else\n\t\tuniform float fogNear;\n\t\tuniform float fogFar;\n\t#endif\n#endif',
  fog_fragment: `#ifdef USE_FOG
	float fogDist = max( length( vFogRay ), 1e-3 ), fogCos = max( dot( vFogRay, fogSun ) / fogDist, 0. );
	#ifdef FOG_EXP2
		float fogRise = vFogRay.y / 14., fogRun = max( fogDist - fogShape.x, 0. ), fogFactor = 1. - exp( - fogDensity * fogShape.y * fogRun * fogRun / ( fogRun + fogShape.z ) * exp( - max( cameraPosition.y - fogShape.w, 0. ) / 14. ) * ( fogRise > .01 ? ( 1. - exp( - fogRise ) ) / fogRise : 1. ) );   // the haze thins with height (14 m scale, integrated along the ray, and from the ground under the eye, so the flyover drone starts in thinner air): a stand's crowns keep their shape over a hazier floor. None within 34 m (fogShape.x), then the optical depth grows with the square of the run over the next ~30 m and linearly after (pine, eye 1.7 m up: 1% at 40 m, 11% at 60, 25% at 80, 37% at 100, 61% at 150; w4 putt verdicts: birches 30-50 m out read as washed ghosts and the rest one flat pale wall). w3-8 putt verdict: a thin ramp from 8 m left the woods 20-80 m one mid-grey tone, near rows as pale as the far ones; now the rows round the pin keep their dark trunks and green and the far ones lift in steps into bright air. (w3-4: a 38% veil at 80 m read as cream because the air was a dim beige; it is a bright, near-neutral grey now, see the course section)
	#else
		float fogFactor = smoothstep( fogNear, fogFar, fogDist );
	#endif
	vec3 fogTint = ( fogHaze.g > 0. ? mix( fogHaze, fogWarm, pow( fogCos, 8. ) ) * mix( 1., .85, smoothstep( 0., .5, vFogRay.y / fogDist ) ) : fogColor ) + fogGlow * ( pow( fogCos, 16. ) * .25 + pow( fogCos, 90. ) * 3. );   // cool grey haze, warming within ~30° of the disc; a touch dimmer looking up, so the air brightens toward the horizon and the ground line. Aerosols scatter mostly forward: a soft warm cast, then a tight glare cone round the disc
	// Lite at the putt (FOG.air; zero elsewhere and on Full, whose Aerial pass runs this ramp off the depth buffer): g2 haze
	// 0/2 on the phone, "the far trees keep the near trunks' saturation and contrast, the forest one flat wall"
	float fogAirRun = max( fogDist - fogAir.x, 0. ), fogAirF = ( 1. - ( 1. - fogAir.z * ( 1. - exp( - fogAir.y * fogAirRun * fogAirRun / ( fogAirRun + 15. ) ) ) ) * ( 1. - fogRays.w * smoothstep( 18., 40., fogDist ) ) ) * mix( 1., .7, smoothstep( 0., .6, vFogRay.y / fogDist ) ), fogAll = 1. - ( 1. - fogFactor ) * ( 1. - fogAirF );
	fogTint = mix( fogTint, mix( fogHaze, fogWarm * .75, max( pow( fogCos, 24. ), pow( fogCos, 12. ) * smoothstep( 35., 80., fogDist ) * .6 ) ) * fogAir.w * mix( .5, 1., smoothstep( 20., 60., fogDist ) ), fogAirF / max( fogAll, 1e-4 ) );   // the air's own colour on its share: the cool haze (fogAir.w its brightness), warming only within ~15° of the disc. The old warm lobe times a blue gain still graded to cream (the Lite grade warms every highlight), so the far rows read as milk, not distance (r3 haze: 'shift the far layer cooler and bluer instead of cream')
	fogFactor = fogAll;
	#ifdef TONE_MAPPING
		fogTint = toneMapping( fogTint );
	#endif
	gl_FragColor.rgb = mix( mix( gl_FragColor.rgb, vec3( dot( gl_FragColor.rgb, vec3( .2126, .7152, .0722 ) ) ), .3 * fogFactor + .15 * fogAirF ), linearToOutputTexel( vec4( fogTint, 1. ) ).rgb, fogFactor );   // what the haze veils also loses its colour first: far greens go grey-green row by row, not a saturated olive under a tinted wash
	// Forward scatter on Lite's putt (FOG.beam, FOG.rays; zero elsewhere and on Full, whose effects.js shafts and bloom do this).
	// r6 air c2 (haze 1/2 against DGM: 'a flat, even blue-white wash with no light direction or glow'; 'add a light-shaft or
	// bloom glow through the canopy gaps'): the putt looks ~22° from the low sun, which stands just above the frame's top left,
	// so the air past 20 m (quadratic onset; g22: a linear one from 8 m laid the glare on the mid trunks) takes a screen of the warm glare in a ~20° cone round it (fogBeam: gain, cone exponent, density per m,
	// glare level), and the cone is combed into soft rays fanning from the disc (an angle noise round the sun axis, fogRays: depth,
	// two frequencies): the canopy gaps upper left glow gold in shafts while the stand away from the sun stays cool blue-grey.
	if ( fogBeam.x > 0. && fogDist > 20. ) {
		vec3 fogBeamC = fogGlow * fogBeam.w;
		#ifdef TONE_MAPPING
			fogBeamC = toneMapping( fogBeamC );
		#endif
		vec3 fogU = normalize( cross( fogSun, vec3( 0., 1., 0. ) ) ), fogV = cross( fogU, fogSun );
		float fogAng = atan( dot( vFogRay, fogV ), dot( vFogRay, fogU ) ), fogRay = fogRayN( fogAng * fogRays.y ) * .6 + fogRayN( fogAng * fogRays.z + 7. ) * .4;
		gl_FragColor.rgb = 1. - ( 1. - gl_FragColor.rgb ) * ( 1. - linearToOutputTexel( vec4( fogBeamC, 1. ) ).rgb * fogBeam.x * pow( fogCos, fogBeam.y ) * mix( 1., .3 + 1.4 * smoothstep( .3, .75, fogRay ), fogRays.x ) * ( 1. - exp( - fogBeam.z * ( fogDist - 20. ) * ( fogDist - 20. ) / ( fogDist - 5. ) ) ) );
	}
#endif`,
  // Sun shadows: the stock PCF kernel spaced at `radius` texels leaves blocky rings under leafy canopies. 16 taps on a
  // Vogel disk turned per pixel (white noise: IGN's diagonals show without TAA) give the same cost a smooth penumbra, grain
  // instead of steps (Lite). Full's sun first averages the depth of whatever blocks it over the widest penumbra, then
  // filters over a radius that grows with that blocker's height above the receiver (PCSS), in both of its maps.
  shadowmap_pars_fragment: `const vec2 vogel[ 16 ] = vec2[ 16 ]( ${Array.from({ length: 16 }, (_, i) => { const r = Math.sqrt((i + .5) / 16), a = i * 2.39996323; return `vec2( ${(r * Math.cos(a)).toFixed(4)}, ${(r * Math.sin(a)).toFixed(4)} )`; }).join(', ')} );
vec2 vogelTap( int i, vec2 turn ) { return vec2( vogel[ i ].x * turn.x - vogel[ i ].y * turn.y, vogel[ i ].x * turn.y + vogel[ i ].y * turn.x ); }
vec2 vogelTurn() { float spin = 6.2831853 * fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); return vec2( cos( spin ), sin( spin ) ); }
uniform vec4 sunSoft;   // Lite at the putt (course.js SOFT): penumbra growth per metre of view depth past 8 m, its cap, how much of the shade the air fills by 45 m
` + THREE.ShaderChunk.shadowmap_pars_fragment.replace(/#if defined\( SHADOWMAP_TYPE_PCF \)\n[\s\S]*?(?=#elif defined\( SHADOWMAP_TYPE_PCF_SOFT \))/, `#if defined( SHADOWMAP_TYPE_PCF )
			float sunDepth = 1. / gl_FragCoord.w;
			vec2 turn = vec2( shadowRadius * ( 1. + min( sunSoft.x * max( sunDepth - 8., 0. ), sunSoft.y ) ) / shadowMapSize.x, 0. );   // Lite: not turned per pixel; each tap is a bilinear compare, 16 of them within 2 texels blur smoothly, where the per-pixel white-noise turn read as stippled shadow edges at native resolution (gauntlet r2 crisp)
			shadow = 0.;
			for ( int i = 0; i < 16; i ++ ) shadow += texture2DCompare( shadowMap, shadowCoord.xy + vogelTap( i, turn ), shadowCoord.z );
			shadow = mix( shadow * .0625, 1., sunSoft.z * smoothstep( 10., 45., sunDepth ) );   // r3 haze: 'crisp, evenly dark stripes that stay equally sharp near and far': the lawn's trunk and canopy bars widen and pale with distance, as the air between fills them
		`) + `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
	uniform vec4 sunPenumbra;   // near map, far map: texels of penumbra radius per unit of shadow depth between blocker and receiver, the widest radius
	uniform vec4 sunFleck;
	float softShadow( sampler2D map, float texel, float bias, vec4 coord, vec2 pen, out float lift ) {   // lift: the blockers' mean height over the receiver, in depth units
		coord.xyz /= coord.w; coord.z += bias; lift = 0.;
		if ( coord.z > 1. ) return 1.;
		vec2 turn = vogelTurn() * texel;
		float blockers = 0., depth = 0.;
		for ( int i = 0; i < 16; i ++ ) { float d = unpackRGBAToDepth( texture2D( map, coord.xy + vogelTap( i, turn * pen.y ) ) ); if ( d < coord.z ) { blockers += 1.; depth += d; } }
		if ( blockers == 0. ) return 1.;
		lift = coord.z - depth / blockers;
		if ( blockers == 16. ) return 0.;
		float r = clamp( lift * pen.x, 1., pen.y ), s = 0.;
		for ( int i = 0; i < 16; i ++ ) s += texture2DCompare( map, coord.xy + vogelTap( i, turn * r ), coord.z );
		return s * .0625;
	}
	// Sun flecks under a canopy: every small gap in the leaves projects a round image of the sun's disc, .0093 of the gap's
	// height across (9 cm under a crown 10 m up). Up to a third of the cells of a .45 m grid in the light's plane hold one,
	// clustered by a 3 m noise where the canopy runs thin; only under blockers 6 m and more up, so a trunk's or the basket's
	// shadow stays whole. Near cascade only (Full, within ~12 m of the play): the far map's texels are coarser than a fleck.
	float fleckHash( vec2 p ) { vec3 q = fract( p.xyx * .1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
	float fleckNoise( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3. - 2. * f ); return mix( mix( fleckHash( i ), fleckHash( i + vec2( 1., 0. ) ), f.x ), mix( fleckHash( i + vec2( 0., 1. ) ), fleckHash( i + 1. ), f.x ), f.y ); }
	float sunFlecks( vec2 p, float h ) {
		vec2 c = floor( p / .45 ), o = ( vec2( fleckHash( c + 17. ), fleckHash( c + 31. ) ) * .5 + .25 ) * .45;
		float rad = max( .0047 * h, .035 ) * mix( .6, 1.4, fleckHash( c + 53. ) ), open = step( fleckHash( c ), .16 * smoothstep( .5, .8, fleckNoise( p / 3. + 7. ) ) );   // gaps differ: some flecks blur wider, and they gather under the thin parts of a crown
		return open * smoothstep( rad, rad * .6, length( p - c * .45 - o ) ) * smoothstep( 6., 9., h );
	}
	float sunShadow() {   // the near cascade inside its box, blended out over its outer fifth into the far map
		vec4 nc = vDirectionalShadowCoord[ 1 ] / vDirectionalShadowCoord[ 1 ].w;
		vec2 e = abs( nc.xy - .5 );
		float w = smoothstep( .5, .4, max( e.x, e.y ) ), s = 1., lift;
		if ( w < 1. ) s = softShadow( directionalShadowMap[ 0 ], 1. / directionalLightShadows[ 0 ].shadowMapSize.x, directionalLightShadows[ 0 ].shadowBias, vDirectionalShadowCoord[ 0 ], sunPenumbra.zw, lift );
		if ( w > 0. ) { float n = softShadow( directionalShadowMap[ 1 ], 1. / directionalLightShadows[ 1 ].shadowMapSize.x, directionalLightShadows[ 1 ].shadowBias, vDirectionalShadowCoord[ 1 ], sunPenumbra.xy, lift );
			if ( n < 1. ) n = max( n, sunFlecks( ( nc.xy - .5 ) * sunFleck.z + sunFleck.xy, lift * sunFleck.w ) );
			s = mix( s, n, w ); }
		return s;
	}
#endif`,
});

// Sky dome for both tiers, in the scene's linear HDR. Above the horizon it is the course's panorama: Unreal's physical
// atmosphere under our own volumetric cumulus and cirrus, lit by this course's sun with no disc of its own
// (art/unreal/sky-render.sh; tools/sky-webp.py stores it in these linear units over 2.5, graded, rows by sin(elevation), so the
// frame's own tone mapping treats it like everything else). It turns slowly so the clouds drift: up to .3°/s, swinging
// ±12° about the render's heading so their lit faces stay on the disc's side. Near the horizon it is the fog's colour
// along the ray (haze plus the scatter lobe), so hazed tree lines and hills melt into it. The disc, its aureole and the
// scatter lobe are drawn here; the panorama's alpha (1 clear, .5 cloud) hides the disc behind a cloud drifting over it.
// Without a panorama, the old pale-to-deep blue gradient. The 20x disc is tone mapped here on Lite; on Full the
// OutputPass does that after the bloom and light shafts have spread it. `ground` swaps the lower hemisphere for a green
// bounce only while the dome is prefiltered into the environment map.
function skyDome(def, pano) {
  const [, , zenith, blue] = def.sky;
  return new THREE.Mesh(new THREE.SphereGeometry(1100, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, defines: pano ? { PANO: '' } : {},
    uniforms: { haze: { value: FOG.haze }, warm: { value: FOG.warm }, glow: { value: FOG.glow }, sunDir: { value: FOG.sun }, blue: { value: new THREE.Color(blue) }, zenith: { value: new THREE.Color(zenith) }, sunColor: { value: new THREE.Color(def.sunColor) },
      bounce: { value: new THREE.Color(def.hemi[1]) }, pano: { value: pano }, time: { value: 0 }, ground: { value: 0 } },
    vertexShader: 'varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform vec3 haze,warm,glow,sunDir,blue,zenith,sunColor,bounce;uniform sampler2D pano;uniform float time,ground;varying vec3 vDir;
      void main(){
        vec3 d=normalize(vDir);float h=max(d.y,0.),s=max(dot(d,sunDir),0.);
        vec3 scatter=glow*(pow(s,16.)*.25+pow(s,90.)*3.);                                    // the fog chunk's lobe
        #ifdef PANO
          vec4 pa=texture2D(pano,vec2(.5-atan(d.x,d.z)*.1591549+.0333*sin(time*.025),h));  // u = .5 - azimuth/360 plus the drift, v = sin(elevation)
          vec3 sky=pa.rgb*2.5;float cov=2.-2.*pa.a;
        #else
          vec3 sky=mix(blue,zenith,smoothstep(.03,.45,h))*mix(mix(vec3(.62,.8,1.05),vec3(1.),pow(s,6.)),vec3(1.),ground);float cov=0.;
        #endif
        vec3 col=mix(mix(haze,warm,pow(s,8.)),sky,smoothstep(0.,.12,h))+scatter*mix(1.,.25,smoothstep(0.,.2,h));
        col+=sunColor*(pow(s,8.)*.1+pow(s,90.)*.8)*smoothstep(-.02,.04,d.y);                  // aureole: open sky round the disc outshines the hazed ground, so the treeline rims
        col+=sunColor*smoothstep(.9994,.9998,s)*20.*(1.-cov*.85);                            // the disc
        col=mix(col,bounce*1.4,ground*smoothstep(0.,-.1,d.y));
        gl_FragColor=vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
}
