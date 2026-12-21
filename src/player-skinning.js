import * as THREE from 'three';

// Repair scan weighting once on the shared body geometry, before making hand morphs.
// UV seams share a weight; neighbouring cloth vertices blend across a joint instead
// of following opposing bones. Keep the source GLBs and their bind pose intact.
// One solve per geometry. The menu works through cold rigs in small chunks.
// If play begins sooner, the synchronous path finishes the same iterator.
const pending = new WeakMap();
function advance(mesh) {
  const g = mesh.geometry;
  if (g.userData.playerSkinning) return true;
  if (!pending.has(g)) pending.set(g, solve(mesh));
  const { done } = pending.get(g).next();
  if (done) pending.delete(g);
  return done;
}
export function repairPlayerSkinning(mesh) {
  while (!advance(mesh)) { /* needed by this frame */ }
  return mesh.geometry.userData.playerSkinning;
}

export function warmPlayerSkinning(models, inMenu) {
  const queue = [];
  for (const gltf of models) gltf?.scene.traverse(m => {
    if (m.isSkinnedMesh && /^body(?:\.\d+)?$/.test([].concat(m.material)[0]?.name)) queue.push(m);
  });
  function pump() {
    if (!inMenu()) return;
    const until = performance.now() + 5;
    while (queue.length && performance.now() < until) {
      if (advance(queue[0])) queue.shift();
    }
    if (queue.length) setTimeout(pump, 5);
  }
  setTimeout(pump, 0);
}

// Her scan was bound by nearest bone: 40-60 % of the chest and back followed the arms, and each stacked cloth layer
// by a different amount, so a raised arm pulled a web from elbow to waist and the layers tore through each other.
// Set the arm share from position alone, so every layer at one spot moves as one. His chest is already free: left alone.
const ramp = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function chestShare(p, groups, links, weights, skeleton, armBlock, armFloor, hold) {
  const { bones, boneInverses } = skeleton, count = bones.length, id = name => bones.findIndex(b => b.name === name);
  const at = name => new THREE.Matrix4().copy(boneInverses[id(name)]).invert().elements;
  if (['shL', 'shR', 'elL', 'elR', 'spine', 'root'].some(name => id(name) < 0)) return false;
  const L = at('shL'), R = at('shR'), cx = (L[12] + R[12]) / 2, reach = Math.abs(L[12] - R[12]) / 2, pit = L[13] - .1, elbow = at('elL')[13], low = at('root')[13] + .04;
  const sh = [id('shL'), id('shR')], el = [id('elL'), id('elR')], arms = [...sh, ...el], spine = id('spine'), left = Math.sign(L[12] - cx);
  const armOf = w => arms.reduce((a, b) => a + weights[w * count + b], 0);
  let tied = 0, seen = 0;
  groups.forEach(([i], w) => { if (p.getY(i) > elbow && p.getY(i) < L[13] && Math.abs(p.getX(i) - cx) < reach * .6) { tied += armOf(w); seen++; } });
  if (tied < seen * .05) return false;
  // Below the armpit each arm is its own tube, touching the shirt but not joined to it: follow the mesh to tell them apart.
  const sleeveOf = new Int8Array(groups.length), tube = w => p.getY(groups[w][0]) < pit - .03;
  for (let s = 0; s < groups.length; s++) if (!sleeveOf[s] && tube(s)) {
    const part = [s]; let far = 0; sleeveOf[s] = -1;
    for (let k = 0; k < part.length; k++) { far += Math.abs(p.getX(groups[part[k]][0]) - cx); for (const o of links[part[k]].keys()) if (!sleeveOf[o] && tube(o)) { sleeveOf[o] = -1; part.push(o); } }
    if (far / part.length > reach * .8) for (const w of part) sleeveOf[w] = 1;
  }
  const chest = [];
  groups.forEach(([i], w) => {
    const y = p.getY(i), x = p.getX(i) - cx, u = Math.abs(x) / reach; if (sleeveOf[w] < 1 && y < low || y > L[13] + .09) return;
    const sleeve = sleeveOf[w] > 0, over = .95 * ramp(.5, 1.05, u), share = sleeve ? 1 : sleeveOf[w] ? over * ramp(pit - .13, pit - .03, y) : over, side = Math.sign(x) === left ? 0 : 1, was = armOf(w);
    const fore = sleeve && was ? (weights[w * count + el[0]] + weights[w * count + el[1]]) / was : 0;
    for (const b of arms) weights[w * count + b] = 0;
    let rest = 0; for (let b = 0; b < count; b++) rest += weights[w * count + b];
    if (rest > 1e-6) for (let b = 0; b < count; b++) weights[w * count + b] *= (1 - share) / rest; else weights[w * count + spine] = 1 - share;
    weights[w * count + sh[side]] = share * (1 - fore); weights[w * count + el[side]] = share * fore;
    armBlock[w] = sleeve ? 0 : 1 - Math.min(1, share + .05); armFloor[w] = sleeve ? ramp(pit - .03, pit - .1, y) : 0; hold[w] = spine;
    if (!sleeve) chest.push(w);
  });
  // Her cloth layers are not joined to each other: link neighbours across them so the smoothing below moves them together.
  const near = .018, cells = new Map(), cell = (w, dx = 0, dy = 0, dz = 0) => { const i = groups[w][0]; return (Math.floor(p.getX(i) / near) + dx) * 1e6 + (Math.floor(p.getY(i) / near) + dy) * 1e3 + Math.floor(p.getZ(i) / near) + dz; };
  for (const w of chest) { const k = cell(w); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(w); }
  for (const w of chest) for (let k = 0; k < 27; k++) for (const o of cells.get(cell(w, k % 3 - 1, Math.floor(k / 3) % 3 - 1, Math.floor(k / 9) - 1)) || []) {
    if (o <= w || links[w].has(o)) continue;
    const i = groups[w][0], j = groups[o][0], d = Math.hypot(p.getX(i) - p.getX(j), p.getY(i) - p.getY(j), p.getZ(i) - p.getZ(j));
    if (d < near) { const s = 1 / Math.max(.004, d); links[w].set(o, s); links[o].set(w, s); }
  }
  return w => sleeveOf[w] > 0 || p.getY(groups[w][0]) > L[13] + .05;
}

// Those stacked layers are only ever seen when a pose pushes one through the next. Drop each triangle whose corners and
// centre all sit just under another one facing the same way in the bind pose. skip(vertex) keeps the head and hands out.
function* dropCovered(g, skip) {
  const p = g.attributes.position, src = g.index.array, REACH = .025, cells = new Map(), tris = [], v = i => [p.getX(i), p.getY(i), p.getZ(i)];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const each = (lo, hi, fn) => { const [a, b] = [lo, hi].map(q => q.map(x => Math.floor(x / REACH))); for (let x = a[0]; x <= b[0]; x++) for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) fn(x * 1e6 + y * 1e3 + z); };
  for (let f = 0; f < src.length; f += 3) {
    if (!(f % 3072)) yield;
    const at = [src[f], src[f + 1], src[f + 2]]; if (at.some(skip)) continue;
    const [a, b, c] = at.map(v), e = sub(b, a), h = sub(c, a), n = cross(e, h), len = Math.hypot(...n); if (len < 1e-10) continue;
    const t = { f, a, b, c, e, h, n: n.map(x => x / len) }; tris.push(t);
    each([0, 1, 2].map(k => Math.min(a[k], b[k], c[k])), [0, 1, 2].map(k => Math.max(a[k], b[k], c[k])), k => { if (cells.has(k)) cells.get(k).push(t); else cells.set(k, [t]); });
  }
  const under = (t, o) => {
    const end = o.map((x, k) => x + t.n[k] * REACH); let hit = false;
    each(o.map((x, k) => Math.min(x, end[k])), o.map((x, k) => Math.max(x, end[k])), key => {
      if (!hit) for (const q of cells.get(key) || []) {
        if (q === t || q.gone || dot(q.n, t.n) < .3) continue;
        const P = cross(t.n, q.h), det = dot(q.e, P); if (Math.abs(det) < 1e-12) continue;
        const T = sub(o, q.a), u = dot(T, P) / det; if (u < 0 || u > 1) continue;
        const Q = cross(T, q.e), w = dot(t.n, Q) / det; if (w < 0 || u + w > 1) continue;
        const far = dot(q.h, Q) / det; if (far > .0002 && far < REACH) { hit = true; break; }
      }
    });
    return hit;
  };
  let gone = 0;
  for (let k = 0; k < tris.length; k++) {
    if (!(k % 256)) yield;
    const t = tris[k], mid = t.a.map((x, i) => (x + t.b[i] + t.c[i]) / 3), inset = q => q.map((x, i) => x + (mid[i] - x) * .04);
    if (under(t, mid) && under(t, inset(t.a)) && under(t, inset(t.b)) && under(t, inset(t.c))) { t.gone = true; gone++; }
  }
  const drop = new Set(tris.filter(t => t.gone).map(t => t.f));
  g.setIndex([...src].filter((_, i) => !drop.has(i - i % 3)));
  return gone;
}

function* solve(mesh) {
  const g = mesh.geometry;
  if (g.userData.playerSkinning) return g.userData.playerSkinning;
  const p = g.attributes.position, ix = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const bones = mesh.skeleton.bones, count = bones.length, root = bones.findIndex(b => b.name === 'root');
  const arms = new Set(bones.flatMap((b, i) => /^(sh|el)[RL]$/.test(b.name) ? [i] : []));
  const legs = bones.flatMap((b, i) => /^(hip|kn)[RL]$/.test(b.name) ? [i] : []);
  const rootY = new THREE.Matrix4().copy(mesh.skeleton.boneInverses[root]).invert().elements[13];
  const headBone=bones.findIndex(b=>b.name==='head'),headY=headBone<0?Infinity:new THREE.Matrix4().copy(mesh.skeleton.boneInverses[headBone]).invert().elements[13];
  const weld = new Int32Array(p.count), groups = [], keys = new Map();
  for (let i = 0; i < p.count; i++) {
    if (!(i % 2048)) yield;
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map(x => Math.round(x * 10000)).join(',');
    let w = keys.get(key); if (w === undefined) { w = groups.length; keys.set(key, w); groups.push([]); }
    weld[i] = w; groups[w].push(i);
  }
  const n = groups.length, links = Array.from({ length: n }, () => new Map()), armBlock = new Float32Array(n),headCore=new Uint8Array(n),armFloor=new Float32Array(n),hold=new Uint8Array(n).fill(root);
  let weights = new Float64Array(n * count), removed = 0;
  for (let w = 0; w < n; w++) {
    if (!(w % 2048)) yield;
    for (const i of groups[w]) for (let k = 0; k < 4; k++) weights[w * count + ix.getComponent(i, k)] += sw.getComponent(i, k) / groups[w].length;
    const i = groups[w][0], legW = legs.reduce((a, b) => a + weights[w * count + b], 0);
    headCore[w]=headBone>=0&&p.getY(i)>headY+.09&&weights[w*count+headBone]>.5;
    // The hanging hand overlaps the hip in this bind pose. Require existing leg
    // influence as well as height so the actual hand keeps its forearm attachment.
    const lowerBody = p.getY(i) < rootY + .12 && legW + weights[w * count + root] > .2;
    armBlock[w] = lowerBody ? 1 : 0;
    if (armBlock[w]) {
      let moved = 0; for (const b of arms) { moved += weights[w * count + b]*armBlock[w]; weights[w * count + b] *= 1-armBlock[w]; }
      const supports = [...legs, root];
      const support = supports.reduce((a, b) => a + weights[w * count + b], 0);
      if (moved > .001) removed++;
      if (support < 1e-6) weights[w * count + root] += moved;
      else for (const b of supports) weights[w * count + b] *= 1 + moved / support;
    }
  }
  const index = g.index.array;
  for (let f = 0; f < index.length; f += 3) for (const [i, j] of [[index[f], index[f + 1]], [index[f + 1], index[f + 2]], [index[f + 2], index[f]]]) {
    if (!(f % 6144) && i === index[f]) yield;
    const a = weld[i], b = weld[j]; if (a === b) continue;
    const d = Math.hypot(p.getX(i) - p.getX(j), p.getY(i) - p.getY(j), p.getZ(i) - p.getZ(j));
    if (d > .2) continue;
    const k = 1 / Math.max(.004, d); links[a].set(b, k); links[b].set(a, k);
  }
  const layered = chestShare(p, groups, links, weights, mesh.skeleton, armBlock, armFloor, hold);
  // Flatten the welded neighbourhood once. Preserve iteration order and
  // precision across all 20 diffusion passes and the 12 edge corrections.
  const first = new Uint32Array(n + 1), totals = new Float64Array(n);
  for (let w = 0; w < n; w++) first[w + 1] = first[w] + links[w].size;
  const neighbor = new Uint32Array(first[n]), strength = new Float64Array(first[n]);
  for (let w = 0; w < n; w++) {
    let i = first[w];
    for (const [other, k] of links[w]) {
      neighbor[i] = other; strength[i++] = k; totals[w] += k;
    }
  }
  const clampArm = (all, w) => {
    if (!armBlock[w] && !armFloor[w]) return;
    const o = w * count; let armW = 0; for (const b of arms) armW += all[o + b];
    const want = Math.min(1 - armBlock[w], Math.max(armFloor[w], armW)); if (want === armW) return;
    if (want > armW) { for (let b = 0; b < count; b++) all[o + b] *= arms.has(b) ? want / armW : (1 - want) / (1 - armW); return; }
    for (const b of arms) all[o + b] *= want / armW;
    all[o + hold[w]] += armW - want;
  };
  let next = weights.slice();
  for (let pass = 0; pass < 20; pass++) {
    for (let w = 0; w < n; w++) {
      if (!(w % 2048)) yield;
      const total = totals[w];
      if (!total) continue;
      for (let b = 0; b < count; b++) {
        let v = 0;
        for (let i = first[w]; i < first[w+1]; i++) v += weights[neighbor[i] * count + b] * strength[i];
        next[w * count + b] = weights[w * count + b] * .45 + v / total * .55;
      }
      clampArm(next,w);
      let sum = 0; for (let b = 0; b < count; b++) sum += next[w * count + b];
      for (let b = 0; b < count; b++) next[w * count + b] /= sum || 1;
    }
    const tmp = weights; weights = next; next = tmp;
  }
  // Limit discontinuities on coarse scan triangles too. Pure diffusion alone
  // misses a long edge across a sparse chest or shoulder patch.
  for(let pass=0;pass<12;pass++){
    for (let w = 0; w < n; w++) for (let i = first[w]; i < first[w+1]; i++) {
      if (!(i % 8192)) yield;
      const other = neighbor[i], k = strength[i];
      if (w >= other) continue;
      let diff=0;for(let b=0;b<count;b++)diff+=Math.abs(weights[w*count+b]-weights[other*count+b]);
      const limit=Math.max(.06,8/k);if(diff<=limit)continue;const blend=.35*(1-limit/diff);
      for(let b=0;b<count;b++){const d=(weights[other*count+b]-weights[w*count+b])*blend;weights[w*count+b]+=d;weights[other*count+b]-=d;}
    }
    for(let w=0;w<n;w++)clampArm(weights,w);
    for(let w=0;w<n;w++)if(headCore[w]){for(let b=0;b<count;b++)weights[w*count+b]=b===headBone?1:0;}
  }
  for (let w = 0; w < n; w++) {
    if (!(w % 1024)) yield;
    const top = Array.from({ length: count }, (_, b) => [b, weights[w * count + b]]).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((a, [, v]) => a + v, 0) || 1;
    for (const i of groups[w]) for (let k = 0; k < 4; k++) { ix.setComponent(i, k, top[k]?.[0] ?? root); sw.setComponent(i, k, (top[k]?.[1] ?? 0) / sum); }
  }
  ix.needsUpdate = sw.needsUpdate = true;
  const covered = layered ? yield* dropCovered(g, i => layered(weld[i])) : 0;
  return g.userData.playerSkinning = { correctedLowerBodyVertices: removed, weldedVertices: p.count - n, coveredTriangles: covered };
}
