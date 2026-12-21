// The rules engine: OB areas, island greens, mandatories and drop zones (src/hazards.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { inPoly, ring, inOB, mandoLine, judge, rule, verdict, hasHazards } from '../src/hazards.js';

// a hole playing north to south along -z: right of play is +x
const base = { tee: [0, 0], basket: [0, -100] };
const line = (a, b, n = 40) => Array.from({ length: n + 1 }, (_, i) => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]);
const shot = (from, rest, extra = {}) => ({ from, rest, path: line(from, rest), ...extra });

test('point in polygon and the ring helper', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.ok(inPoly(sq, 5, 5)); assert.ok(!inPoly(sq, 11, 5)); assert.ok(!inPoly(sq, 5, -1));
  const r = ring(3, 4, 10); assert.ok(inPoly(r, 3, 4)); assert.ok(inPoly(r, 12, 4)); assert.ok(!inPoly(r, 14, 4));
  assert.ok(!hasHazards(base)); assert.ok(hasHazards({ ...base, island: r }));
});

test('a fair throw draws no ruling, and holing out beats every hazard', () => {
  const hole = { ...base, ob: [[[10, -20], [30, -20], [30, -80], [10, -80]]], mandos: [{ x: 0, z: -30, side: 'left' }] };
  assert.equal(judge(hole, shot([0, 0], [-3, -70])), null);
  assert.equal(judge(hole, shot([0, 0], [20, -50], { holed: true })), null);
});

test('OB: +1 from 1 m inside where it was last in bounds, with the previous lie on offer', () => {
  const hole = { ...base, ob: [[[10, -20], [30, -20], [30, -80], [10, -80]]] };
  const v = judge(hole, shot([0, 0], [20, -50]));
  assert.equal(v.kind, 'ob'); assert.equal(v.choice, true); assert.equal(v.dz, false);
  assert.ok(!inOB(hole, v.lie[0], v.lie[1]), 'the lie is in bounds');
  assert.ok(Math.abs(v.lie[0] - 9) < .05, `1 m inside the line at x = 10, got ${v.lie[0]}`);
  // flew over the corner of the OB and came back in: fair
  assert.equal(judge(hole, { from: [0, 0], rest: [5, -60], path: [[0, 0], [15, -30], [5, -60]] }), null);
});

test('OB from the tee of a hole with a drop zone plays from the drop zone; later throws do not', () => {
  const hole = { ...base, ob: [[[10, -20], [30, -20], [30, -80], [10, -80]]], dropZone: [0, -60] };
  const tee = judge(hole, shot([0, -.4], [20, -50]));
  assert.deepEqual([tee.kind, tee.dz, tee.choice, tee.lie], ['ob', true, true, [0, -60]]);
  const later = judge(hole, shot([0, -30], [20, -50]));
  assert.equal(later.dz, false); assert.ok(later.lie[0] < 10);
});

test('water and the map edge keep the physics lie, unless an OB line lay in between', () => {
  const hole = { ...base, ob: [[[10, -20], [30, -20], [30, -80], [10, -80]]] }, wet = (x, z) => x > 29;   // water beyond the OB strip (the strip runs into it, as a roped bank does)
  const plain = judge({ ...base, ob: [] }, shot([0, 0], [40, -50], { ob: true, out: wet }));
  assert.equal(plain.kind, 'ob'); assert.equal(plain.lie, null);
  const over = judge(hole, shot([0, 0], [40, -50], { ob: true, out: wet }));
  assert.ok(over.lie && over.lie[0] < 17 && !inOB(hole, over.lie[0], over.lie[1]), 'back to where it crossed into the OB strip, not the bank between the strip and the water');
  assert.equal(judge(base, shot([0, 0], [40, -50], { ob: true })).lie, null, 'a hole with no hazards: unchanged');
});

test('island green: a miss from off the island is +1 from the drop zone, wherever it lands', () => {
  const hole = { ...base, island: ring(0, -100, 10), dropZone: [-12, -78] };
  assert.equal(judge(hole, shot([0, 0], [3, -96])), null, 'safe on the island');
  for (const rest of [[0, -80], [0, -115], [25, -100]]) { const v = judge(hole, shot([0, 0], rest)); assert.deepEqual([v.kind, v.dz, v.choice, v.lie], ['island', true, false, [-12, -78]]); }
  assert.equal(judge(hole, shot([0, 0], [2, -98], { ob: true })).kind, 'island', 'in the water inside the ring is still a miss');
  assert.equal(judge(hole, shot([-12, -78], [0, -60])).kind, 'island', 'and again from the drop zone');
  assert.equal(judge(hole, shot([2, -97], [0, -112])), null, 'a putt that runs off the island is just a long comeback');
  const moat = { ...hole, ob: [ring(0, -100, 20)] }, off = judge(moat, shot([2, -97], [0, -112]));
  assert.equal(off.kind, 'ob'); assert.ok(inPoly(hole.island, off.lie[0], off.lie[1]), 'from on the island, OB plays from its edge');
});

test('mandatory: the flight must pass the marked side', () => {
  const hole = { ...base, mandos: [{ x: 3, z: -30, side: 'left' }], dropZone: [0, -34] };
  const [a, b] = mandoLine(hole, hole.mandos[0]);
  assert.deepEqual(a, [3, -30]); assert.ok(b[0] > 40 && Math.abs(b[1] + 30) < 1e-9, 'pass left: the plane runs right of the marker');
  assert.equal(judge(hole, shot([0, 0], [0, -80])), null, 'left of the marker');
  const miss = judge(hole, shot([0, 0], [12, -80]));
  assert.deepEqual([miss.kind, miss.dz, miss.choice, miss.lie], ['mando', true, false, [0, -34]]);
  assert.equal(judge(hole, shot([0, 0], [8, -25])), null, 'short of the plane: no miss yet');
  assert.equal(judge({ ...hole, dropZone: null }, shot([1, -2], [12, -80])).lie[1], -2, 'no drop zone: the previous lie');
  // a gate: two markers with facing sides
  const gate = { ...base, mandos: [{ x: -3, z: -30, side: 'right' }, { x: 3, z: -30, side: 'left' }], dropZone: [0, -34] };
  assert.equal(judge(gate, shot([0, 0], [1, -80])), null);
  assert.equal(judge(gate, shot([0, 0], [-14, -80])).kind, 'mando'); assert.equal(judge(gate, shot([0, 0], [14, -80])).kind, 'mando');
  // one penalty a throw: the mando decides, though it also came to rest out of bounds
  assert.equal(judge({ ...gate, ob: [[[5, -40], [40, -40], [40, -120], [5, -120]]] }, shot([0, 0], [14, -80])).kind, 'mando');
});

test('rule() rewrites a physics result and verdict() words it', () => {
  const hole = { ...base, island: ring(0, -100, 10), dropZone: [-12, -78] };
  const w = { height: () => 2, inWater: () => false, inBounds: () => true, basket: { x: 0, y: 2, z: -100 } };
  const traj = line([0, -.4], [0, -80]).map(p => [p[0], 3, p[1]]);
  const r = rule(hole, w, [0, 3.15, -.4], traj, { holed: false, ob: false, rest: [0, 2, -80], lie: [0, 2, -80], dist: 20, thrown: 80 });
  assert.equal(r.ob, true); assert.equal(r.hz, 'island'); assert.deepEqual(r.lie, [-12, 2.015, -78]); assert.ok(Math.abs(r.dist - Math.hypot(12, 22)) < 1e-9);
  assert.deepEqual(verdict(r), ['Missed the island · +1', 'Play from the drop zone']);
  const fair = { holed: false, ob: false, rest: [1, 2, -97], lie: [1, 2, -97], dist: 3.2, thrown: 97 };
  assert.equal(rule(hole, w, [0, 3.15, -.4], traj, fair), fair); assert.equal(fair.hz, undefined);
  assert.deepEqual(verdict({ ob: true }), ['OB · +1', 'Play from where it went out']);
  assert.deepEqual(verdict({ ob: true, hz: 'mando', dz: true, choice: false }), ['Missed mando · +1', 'Play from the drop zone']);
});
