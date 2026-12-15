// Course rules beyond water and the map edge: out-of-bounds areas, island greens, mandatories and drop zones, after the PDGA
// rules of play (806.02 out-of-bounds, 804.01 mandatory routes). Pure: a hole's data and a flight's ground track in, a ruling
// out. The physics knows none of this (a disc flies over an OB line like any other grass), so every real throw and every
// throw a bot weighs is ruled on afterwards from where it came to rest and the path it took (world.judge, course.js).
//
// A hole may carry (all in world x, z):
//   ob       [[[x, z], ...], ...]  areas that are out of bounds. A disc at rest in one: +1, and the player takes the previous
//                                  lie or a lie 1 m in from where the disc was last in bounds. From the tee of a hole with a
//                                  drop zone, the drop zone stands in for that lie ("drop zone or re-tee", Maple Hill 1 and 5).
//   island   [[x, z], ...]         the in-bounds green of an island hole. A throw from off the island that does not come to rest
//                                  on it (or in the basket) is +1 from the drop zone, wherever it lands (Winthrop 17, Maple
//                                  Hill 8). From on the island the ordinary OB rules apply.
//   mandos   [{ x, z, side }]      a marker the flight must pass on its `side` ('left' | 'right', as the hole plays from tee to
//                                  basket). The restricted plane runs from the marker away from that side, square to the line
//                                  of play; a flight that crosses it is +1 from the drop zone (no drop zone: the previous lie).
//                                  Two markers with facing sides make a gate (Winthrop's double mandos).
//   dropZone [x, z]
// A throw draws one penalty at most; the first breach decides the lie: a missed mando, then the island, then plain OB.
export const MANDO_REACH = 45;   // metres the restricted plane runs from its marker: past any fairway, short of the next hole's play

export function inPoly(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; }
  return c;
}
export const ring = (x, z, r, n = 20, rz = r) => Array.from({ length: n }, (_, i) => [x + Math.cos(i / n * Math.PI * 2) * r, z + Math.sin(i / n * Math.PI * 2) * rz]);
export const onIsland = (hole, x, z) => !!hole.island && inPoly(hole.island, x, z);
export const inOB = (hole, x, z) => !!hole.ob && !onIsland(hole, x, z) && hole.ob.some(p => inPoly(p, x, z));
export const hasHazards = hole => !!(hole.ob?.length || hole.island || hole.mandos?.length);

// The restricted plane's ground line [[x, z], [x, z]]: from the marker toward the side the disc may NOT pass.
export function mandoLine(hole, m) {
  const dx = hole.basket[0] - hole.tee[0], dz = hole.basket[1] - hole.tee[1], L = Math.hypot(dx, dz) || 1, s = (m.side === 'left' ? 1 : -1) * MANDO_REACH / L;   // right of play is (-dz, dx)
  return [[m.x, m.z], [m.x - dz * s, m.z + dx * s]];
}
const side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
const crosses = (a, b, c, d) => (side(a, b, c) > 0) !== (side(a, b, d) > 0) && (side(c, d, a) > 0) !== (side(c, d, b) > 0);   // a sample exactly on the line counts once, with the far side
function nearestOnEdge(poly, p) {   // the closest point of a polygon's outline
  let best = null, bd = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    const q = [a[0] + dx * t, a[1] + dz * t], d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < bd) { bd = d; best = q; }
  }
  return best;
}

// The ruling on one throw. from: the lie it left [x, z]; path: its ground track [[x, z], ...] from the hand to rest; rest:
// where it stopped; ob: the physics already called it out (water, the map edge); out(x, z): those same areas, for the walk
// back to where it was last in bounds. Returns null for a fair throw, else { kind: 'mando' | 'island' | 'ob', lie: [x, z] | null,
// dz: the lie is the drop zone, choice: the player may take the previous lie instead }. lie null: keep the physics' own lie.
export function judge(hole, { from, path, rest, holed = false, ob = false, out = null }) {
  if (holed) return null;
  const dz = hole.dropZone || null, sent = kind => ({ kind, lie: dz || from, dz: !!dz, choice: false });
  for (const m of hole.mandos || []) { const [a, b] = mandoLine(hole, m); for (let i = 1; i < path.length; i++) if (crosses(path[i - 1], path[i], a, b)) return sent('mando'); }
  if (hole.island && !onIsland(hole, from[0], from[1]) && (ob || !onIsland(hole, rest[0], rest[1]))) return sent('island');
  const polyOut = inOB(hole, rest[0], rest[1]);
  if (!ob && !polyOut) return null;
  if (dz && Math.hypot(from[0] - hole.tee[0], from[1] - hole.tee[1]) < 2) return { kind: 'ob', lie: dz, dz: true, choice: true };
  const bad = (x, z) => inOB(hole, x, z) || (out ? out(x, z) : false);
  let k = path.length - 1; while (k >= 0 && bad(path[k][0], path[k][1])) k--;
  if (k < 0) return { kind: 'ob', lie: from, dz: false, choice: false };   // never in bounds: the previous lie is the only lie
  if (ob && !polyOut && !(hole.ob || []).some(p => path.slice(k + 1).some(q => inPoly(p, q[0], q[1])))) return { kind: 'ob', lie: null, dz: false, choice: true };   // water or the edge and no OB line in between: the physics' lie stands
  let lie = path[k];
  const first = path[Math.min(k + 1, path.length - 1)], poly = (hole.ob || []).find(p => inPoly(p, first[0], first[1]));
  if (poly) {   // 1 m in from the line, square to it
    const q = nearestOnEdge(poly, lie), d = Math.hypot(lie[0] - q[0], lie[1] - q[1]);
    if (d > 1e-6 && d < 1) { const c = [q[0] + (lie[0] - q[0]) / d, q[1] + (lie[1] - q[1]) / d]; if (!bad(c[0], c[1])) lie = c; }
  }
  return { kind: 'ob', lie, dz: false, choice: true };
}

// Apply the ruling to a physics result (mutated and returned): ob, lie and dist become the penalised ones, plus hz (kind), dz,
// choice. pos: the release point [x, y, z]; traj: the recorded flight [[x, y, z, ...], ...]. w: height, inWater, inBounds, basket.
export function rule(hole, w, pos, traj, r) {
  const v = judge(hole, { from: [pos[0], pos[2]], path: [[pos[0], pos[2]], ...(traj || []).map(p => [p[0], p[2]]), [r.rest[0], r.rest[2]]], rest: [r.rest[0], r.rest[2]], holed: r.holed, ob: r.ob, out: (x, z) => w.inWater(x, z) || !w.inBounds(x, z) });
  if (!v) return r;
  r.ob = true; r.hz = v.kind; r.dz = v.dz; r.choice = v.choice;
  if (v.lie) r.lie = [v.lie[0], w.height(v.lie[0], v.lie[1]) + .015, v.lie[1]];
  if (w.basket) r.dist = Math.hypot(r.lie[0] - w.basket.x, r.lie[2] - w.basket.z);
  return r;
}

// The verdict toast for a penalised result: [title, sub].
export function verdict(r) {
  const to = r.dz ? 'Play from the drop zone' : r.hz && r.choice === false ? 'Play it again from the same lie' : 'Play from where it went out';
  return [r.hz === 'mando' ? 'Missed mando · +1' : r.hz === 'island' ? 'Missed the island · +1' : 'OB · +1', to];
}
