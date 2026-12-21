import test from 'node:test';
import assert from 'node:assert/strict';
import { puttStyle } from '../src/putt-style.js';
import { poseAt, keysFor, K, RUNUPS, soleHeights } from '../src/throw-poses.js';
import { fk, GROUND } from '../tools/throw-fk.mjs';

test('a putt is made the way its distance and the rules allow', () => {
  assert.equal(puttStyle(4), 'putt'); assert.equal(puttStyle(6.5), 'putt', 'the standard capture putt keeps the shipped stroke');
  assert.equal(puttStyle(9), 'putt_spin'); assert.equal(puttStyle(14), 'putt_step'); assert.equal(puttStyle(25), 'backhand');
  assert.equal(puttStyle(4, 'spin'), 'putt_spin'); assert.equal(puttStyle(9, 'push'), 'putt');
  assert.equal(puttStyle(14, 'push'), 'putt_step', 'the setting only chooses inside Circle 1'); assert.equal(puttStyle(25, 'spin'), 'backhand');
});

test('every putting style throws from the same hand, and only the step putt steps past the lie', () => {
  const hit = fk(poseAt(K.putt, .62)), d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  for (const id of ['putt_spin', 'putt_step']) {
    assert.ok(RUNUPS[id] && !K[id], `${id} is a way of putting, not a throw of its own`);
    const at = p => fk(poseAt(keysFor(id), p)), rel = at(.62);
    assert.ok(Math.abs(rel.handR[1] - hit.handR[1]) < .03 && Math.abs(rel.handR[0] - hit.handR[0]) < .03, `${id}: the release hand is the push putt's (height and line)`);
    assert.ok(rel.handR[2] < -.2, `${id}: released out in front`);
    const front = at(0).soleR; for (let p = 0; p <= 1.0001; p += .02) assert.ok(d(at(p).soleR, front) < .05 || (id === 'putt_step' && p > .62), `${id}: the front foot stays on the lie through the release (${p.toFixed(2)})`);
    const down = p => { const h = soleHeights(poseAt(keysFor(id), p), false, GROUND), m = Math.min(...h); return h.map(x => x - m < .02); };   // [front, rear] on the ground
    assert.ok(down(.62)[0], `${id}: a supporting point on the lie at the release`);
    if (id === 'putt_step') assert.ok(at(1).soleL[2] < front[2] - .2 && down(1)[1], 'the step putt lands the rear foot ahead of the lie after the release');
    else assert.ok(at(1).soleL[2] > front[2], 'inside Circle 1 nothing steps past the lie');
  }
});
