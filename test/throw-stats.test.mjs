// Run: node test/throw-stats.test.mjs
// The throw card's numbers and its shot-shape callout, read from flights the real sim flew and recorded the way main.js
// records them (60 samples a second, timed events). A shape is named only when the flight clearly had it.
import assert from 'node:assert/strict';
import { launch, step, isDone, resultOf, flatWorld, discById, DT } from '../src/physics.js';
import { throwStats, classifyShape, spinRpm } from '../src/throw-stats.js';

const w = flatWorld(null);
function fly(o) {   // main.js runSim
  const params = { pos: [0, 1.15, 0], dir: [0, -1], power: 1, throwType: 'backhand', discId: 'driver', hyzer: 0, ...o };
  const s = launch({ ...params, disc: discById(params.discId) }, null), traj = [], events = []; let i = 0, le = 0;
  while (!isDone(s) && s.t < 25) { step(s, w, DT); if (i++ % 4 === 0) traj.push([...s.p, ...s.n, s.spinRate]); for (; le < s.events.length; le++) events.push([s.t, s.events[le]]); }
  traj.push([...s.p, ...s.n, s.spinRate]);
  return { params, traj, events, result: resultOf(s, w) };
}
const shape = o => throwStats(fly(o)).shape;

// The numbers: a full-power backhand leaves at 33 m/s (119 km/h) spinning ~1400 rpm, and the card's distance, apex and
// hang time are the flight's own.
const drive = fly({}), s = throwStats(drive);
console.log(`drive: ${(s.speed * 3.6).toFixed(0)} km/h, ${s.spin} rpm, ${s.dist.toFixed(0)} m, apex ${s.apex.toFixed(1)} m, ${s.hang.toFixed(1)} s, shape ${s.shape}`);
assert.equal(s.disc, 'driver'); assert.equal(s.throwType, 'backhand');
assert(Math.abs(s.speed - 33) < 1e-9 && s.spin > 1200 && s.spin < 1500 && s.spin % 10 === 0);
assert(Math.abs(s.dist - drive.result.thrown) < 1e-9 && Math.abs(s.apex - drive.result.maxH) < .05, 'distance and apex are the flight\'s');
assert(Math.abs(s.hang - drive.events.find(e => e[1] === 'land')[0]) < 1e-9 && s.hang < drive.traj.length / 60, 'hang time ends at the first touch of the ground, not when it stops sliding');
assert(spinRpm('forehand', 30) < spinRpm('backhand', 30) && spinRpm('putt', 8) < 300, 'a forehand spins less than a backhand, a putt barely');
assert.equal(s.shape, null, 'an ordinary drive that fades at the end has no name');
assert.equal(shape({ power: .8 }), null); assert.equal(shape({ discId: 'driver_os' }), null); assert.equal(shape({ discId: 'mid_os' }), null); assert.equal(shape({ discId: 'mid', power: .7 }), null);
// Named shapes, each from the throw a player would use for it.
const cases = [
  ['Hyzer flip', { discId: 'driver_us', hyzer: 16 }], ['Hyzer flip', { discId: 'driver_us', hyzer: 10 }],
  ['Turnover', { discId: 'driver_us' }], ['Turnover', { discId: 'fairway_os', throwType: 'backhand_oi' }],
  ['Flex shot', { discId: 'driver_os', hyzer: -14 }],
  ['Spike hyzer', { discId: 'fairway_os', hyzer: 28, launchOffset: 14, power: .85 }],
  ['Skip shot', { discId: 'driver_os', hyzer: 20, launchOffset: -2 }],
  ['Roller', { throwType: 'backhand_oi', hyzer: -30 }],
  ['Laser straight', { discId: 'fairway', power: .8 }], ['Laser straight', { discId: 'fairway' }],
  ['Hyzer line', { discId: 'driver', hyzer: 20, launchOffset: 4 }],
];
for (const [want, o] of cases) { const got = shape(o); console.log(`${want.padEnd(15)} ${JSON.stringify(o)} -> ${got}`); assert.equal(got, want, `${JSON.stringify(o)} reads as ${want}`); }
// Mirrors: a forehand and a left-hander's backhand turn and fade the other way and get the same names.
assert.equal(shape({ discId: 'driver_us', hyzer: 16, lefty: true }), 'Hyzer flip'); assert.equal(shape({ discId: 'driver_us', throwType: 'forehand' }), 'Turnover');
assert.equal(shape({ discId: 'driver_os', hyzer: -14, lefty: true }), 'Flex shot');
// No name for what the classifier cannot judge: putts and overhands, a flight a tree knocked down, a few samples.
assert.equal(shape({ throwType: 'putt', discId: 'putter', power: .5 }), null); assert.equal(shape({ throwType: 'tomahawk', discId: 'mid' }), null);
const flip = fly({ discId: 'driver_us', hyzer: 16 });
assert.equal(classifyShape(flip.traj, [[1, 'tree'], ...flip.events], flip.params), null); assert.equal(classifyShape(flip.traj.slice(0, 10), [], flip.params), null);
assert.equal(classifyShape(flip.traj, flip.events, flip.params), 'Hyzer flip', 'pure: the same flight reads the same twice');
console.log('throw stats OK: speed, spin, distance, apex, hang time and nine shot shapes from real flights');
