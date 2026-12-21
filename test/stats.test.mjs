import assert from 'node:assert/strict';
import { holeStats, roundStats, merge, blank, parse, pct, createStats, BADGES, KEY, KEEP } from '../src/stats.js';
import { dist, wind, rise, setUnits } from '../src/units.js';

// a par 3 birdie: parked off the tee, tap-in made
let s = holeStats([{ from: 85, to: 2.5, thrown: 83, fairway: true, disc: 'driver', throwType: 'backhand', speed: 24 }, { from: 2.5, to: 0, holed: true, disc: 'putter', throwType: 'putt' }], 3, 2);
assert.deepEqual([s.fwHit, s.fwN, s.c1r, s.c2r, s.parked, s.birdies, s.scrN], [1, 1, 1, 1, 1, 1, 0]);
assert.deepEqual([s.c1Att, s.c1Made, s.c1xAtt, s.c1xMade], [1, 1, 0, 0], 'a tap-in is a Circle 1 putt, not a C1X one');
assert.equal(s.longDrive, 83); assert.equal(s.longPutt, 2.5); assert.equal(s.topSpeed, 24); assert.deepEqual(s.discs, { driver: 1, putter: 1 });

// a par 3 scramble: rough off the tee, an approach to 7 m, the C1X putt made for par
s = holeStats([{ from: 90, to: 40, thrown: 52, fairway: false }, { from: 40, to: 7, thrown: 34, fairway: true }, { from: 7, to: 0, holed: true }], 3, 3);
assert.deepEqual([s.fwHit, s.c1r, s.c2r, s.scrN, s.scr, s.pars, s.c1xAtt, s.c1xMade], [0, 0, 0, 1, 1, 1, 1, 1]);
assert.equal(s.longPutt, 7);

// a par 4: fairway, Circle 2 in two (regulation), a missed C2 putt, a tap-in: par, C2 in regulation but not C1
s = holeStats([{ from: 128, to: 60, thrown: 70, fairway: true }, { from: 60, to: 14, thrown: 47, fairway: true }, { from: 14, to: 1, thrown: 13 }, { from: 1, to: 0, holed: true }], 4, 4);
assert.deepEqual([s.fwHit, s.c2r, s.c1r, s.c2Att, s.c2Made, s.pars, s.scrN], [1, 1, 0, 1, 0, 1, 0]);

// out of bounds off the tee: the penalty stroke counts toward regulation, the hole is an OB hole and a failed scramble
s = holeStats([{ from: 100, to: 55, thrown: 60, ob: true }, { from: 55, to: 8, thrown: 48, fairway: true }, { from: 8, to: 0.5, thrown: 8 }, { from: .5, to: 0, holed: true }], 4, 5);
assert.deepEqual([s.fwHit, s.obHoles, s.obThrows, s.c1r, s.scrN, s.scr, s.bogeys, s.longDrive], [0, 1, 1, 0, 1, 0, 1, 0], 'reaching C1 on stroke 3 of a par 4 is not regulation; an OB drive is no longest drive');

// an ace, a throw-in and a Circle 2 make
s = holeStats([{ from: 76, to: 0, thrown: 76, holed: true }], 3, 1);
assert.deepEqual([s.aces, s.eagles, s.throwIns, s.parked, s.fwHit], [1, 0, 0, 1, 1], 'an ace is its own line, not an eagle or a throw-in');
s = holeStats([{ from: 110, to: 31, thrown: 80, fairway: true }, { from: 31, to: 0, holed: true }], 4, 2);
assert.deepEqual([s.throwIns, s.eagles, s.longPutt], [1, 1, 0], 'holed from outside Circle 2: a throw-in, not a putt');
s = holeStats([{ from: 80, to: 16, thrown: 66, fairway: false }, { from: 16, to: 0, holed: true }], 3, 2);
assert.deepEqual([s.c2Made, s.c2Att, s.longPutt, s.fwHit, s.c2r, s.c1r], [1, 1, 16, 1, 1, 0], 'a drive inside Circle 2 hit the fairway wherever it lies');

// rounds: sums, the longest run under par, rates with an empty state
const r = roundStats([holeStats([{ from: 80, to: 0, holed: true, thrown: 80 }], 3, 1), s, holeStats([{ from: 80, to: 3, fairway: true, thrown: 78 }, { from: 3, to: 0, holed: true }], 3, 2), holeStats([{ from: 80, to: 30, thrown: 50 }, { from: 30, to: 5, thrown: 25 }, { from: 5, to: 1 }, { from: 1, to: 0, holed: true }], 3, 4)], [1, 2, 2, 4], [3, 3, 3, 3]);
assert.equal(r.holes, 4); assert.equal(r.toPar, -3); assert.equal(r.streak, 3); assert.equal(r.longDrive, 80);
assert.equal(pct(0, 0), null); assert.equal(pct(1, 4), .25);
assert.deepEqual(merge({ holes: 2, longDrive: 90, discs: { mid: 1 } }, { holes: 1, longDrive: 70, discs: { mid: 2, putter: 1 } }).discs, { mid: 3, putter: 1 });
assert.equal(merge(blank(), { holes: 'x', longDrive: NaN }).holes, 0, 'junk numbers read as 0');

// persistence: corrupt, foreign and old records all come back as a fresh one
for (const bad of [null, '', '{', '[]', '"x"', '{"v":0}', '{"v":1,"career":null,"rounds":"no","courses":7}']) { const d = parse(bad); assert.equal(d.v, 1); assert.equal(d.career.holes, 0); assert.deepEqual(d.rounds, []); }

// the tracker: a nine-hole round of birdies files a round, a course best and its badges, and survives a reload
const mem = { m: {}, getItem(k) { return this.m[k] ?? null; }, setItem(k, v) { this.m[k] = v; } };
let st = createStats(mem, ['pine', 'lake']);
st.throw({ from: 5, to: 0, holed: true }); assert.equal(st.endHole(3, 1), null, 'nothing is tracked outside a round');
st.beginRound({ courseId: 'pine', holeCount: 9 });
let out;
for (let i = 0; i < 9; i++) { st.beginHole(); st.throw({ from: 85, to: 6, thrown: 104, fairway: true, disc: 'driver' }); st.throw({ from: 6, to: 0, holed: true, disc: 'putter' }); out = st.endHole(3, 2); if (i === 0) assert.deepEqual(out.earned.sort(), ['birdie', 'century']); }
assert.equal(out.round.toPar, -9); assert(out.earned.includes('card') && out.earned.includes('clean') && out.earned.includes('red') && out.earned.includes('dry') && out.earned.includes('fairways'));
assert(st.data.badges.turkey, 'three birdies in a row'); assert(!st.data.badges.tour && !st.data.badges.ace && !st.data.badges.money);
assert.equal(st.round().badges.length, Object.keys(st.data.badges).length); assert.equal(st.round().done, true);
st = createStats(mem, ['pine', 'lake']);
assert.equal(st.data.career.rounds, 1); assert.equal(st.data.career.holes, 9); assert.equal(st.data.career.c1xMade, 9); assert.equal(st.data.courses.pine[9].best, -9); assert.equal(st.data.rounds[0].s.birdies, 9);
assert.deepEqual(BADGES.find(b => b.id === 'tour').of(st.data, null, ['pine', 'lake']), [1, 2]);
// a three-hole warm-up earns no nine-hole badge, and only the last KEEP rounds are kept
st.reset(); assert.equal(st.data.career.holes, 0); assert.equal(JSON.parse(mem.m[KEY]).career.rounds, 0);
for (let k = 0; k < KEEP + 3; k++) { st.beginRound({ courseId: 'lake', holeCount: 3 }); for (let i = 0; i < 3; i++) { st.beginHole(); st.throw({ from: 80, to: 4, thrown: 77, fairway: true }); st.throw({ from: 4, to: 0, holed: true }); st.endHole(3, 2); } }
assert.equal(st.data.rounds.length, KEEP); assert.equal(st.data.career.rounds, KEEP + 3); assert(!st.data.badges.clean && !st.data.badges.red && st.data.badges.regular && st.data.badges.money);
assert.equal(BADGES.length, new Set(BADGES.map(b => b.id)).size);
// an invite match plays one hole a turn, each in a fresh session: its card is carried between them and files on the last hole
const turn = (match, at) => { st = createStats(mem, ['pine', 'lake']); st.beginRound({ courseId: 'pine', holeCount: 3, mode: 'async', match, at }); st.beginHole(); st.throw({ from: 80, to: 2, thrown: 78, fairway: true }); st.throw({ from: 2, to: 0, holed: true }); const r = st.endHole(3, 2); st.endRound(); return r.round; };
st.reset(); assert.equal(turn('m1', 0), null); assert.equal(turn('m2', 0), null); assert.equal(turn('m1', 1), null);
assert.equal(turn('m1', 2).toPar, -3); assert.equal(st.data.career.rounds, 1); assert.equal(st.data.rounds[0].mode, 'async'); assert.deepEqual(Object.keys(st.data.open), ['m2'], 'a filed card is closed, the other match stays open');
assert.equal(turn('m2', 2), null, 'a turn that does not follow on never files'); assert.equal(st.data.career.rounds, 1); assert.equal(st.data.career.holes, 5);
// a hole played again (finished offline, or the app closed before the match took the score) replaces its line on the card
st.reset(); turn('m3', 0); turn('m3', 1); turn('m3', 1); assert.equal(st.data.open.m3.holes.length, 2); assert.equal(turn('m3', 2)?.toPar, -3, 'a replayed hole must not lose the card');
assert.deepEqual(parse('{"v":1,"open":{"x":{"course":"pine","n":3,"holes":[{}],"scores":["a"],"pars":[3]}}}').open, {}, 'a damaged card is dropped');
// a store that throws (private mode, quota) never stops the round
st = createStats({ getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } });
st.beginRound({ courseId: 'pine', holeCount: 1 }); st.beginHole(); st.throw({ from: 9, to: 0, holed: true }); assert.equal(st.endHole(3, 1).round.toPar, -2);

// one formatter for every distance: metres as the HUD always printed them, or feet
assert.equal(dist(85), '85 m'); assert.equal(dist(6.54, true), '6.5 m'); assert.equal(dist(61.4, true), '61 m'); assert.equal(wind(2.2), '2.2 m/s'); assert.equal(rise(2.6), '+2.6 m'); assert.equal(rise(-.01), '+0.0 m');
setUnits('ft'); assert.equal(dist(85), '279 ft'); assert.equal(dist(6.54, true), '21 ft'); assert.equal(wind(2.2), '5 mph'); assert.equal(rise(-1.2), '−4 ft');
setUnits('nonsense'); assert.equal(dist(10), '10 m');
console.log('Stats OK: hole, round and career roll-ups, badges, safe persistence, one distance formatter.');
