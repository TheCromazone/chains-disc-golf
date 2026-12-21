// Run: node test/bag.test.mjs
// Every mould flies as its four numbers promise, in the real sim: a right-hand backhand on flat ground in calm air. Then
// the wind (a headwind lifts a disc and turns it over, a tailwind drops it and stabilises it), the gusts (seeded, so the
// host's sim and a replay agree), the bag and its caddie, and the "plays like" distance.
import assert from 'node:assert/strict';
import { simulate, flatWorld, DISCS, discById, makeGusts, gustPeak } from '../src/physics.js';
import { DEFAULT_BAG, BAG_SIZE, cleanBag, puttDisc, caddie, reach, flightChart, stability } from '../src/bag.js';
import { playsLike } from '../src/shot-planning.js';
import { validateThrowRequest, turnKey } from '../src/protocol.js';

const w = flatWorld(null);
const fly = (disc, power = 1, o = {}, world = w) => {
  const s = simulate({ pos: [0, 1.15, 0], dir: [0, -1], power, throwType: 'backhand', disc, ...o }, world, { record: true });
  const xs = s.traj.map(q => q[0]);
  return { d: s.result.thrown, x: s.result.rest[0], right: Math.max(...xs), left: -Math.min(...xs), wide: Math.max(...xs.map(Math.abs)), apex: s.result.maxH, traj: s.traj };
};
const by = cls => DISCS.filter(d => d.cls === cls), names = l => l.map(d => d.name).join(', ');

// The rack: 10-12 moulds, unique ids, the four original ids still there, every class with its understable / stable / overstable spread.
assert(DISCS.length >= 10 && DISCS.length <= 12 && new Set(DISCS.map(d => d.id)).size === DISCS.length && new Set(DISCS.map(d => d.name)).size === DISCS.length);
for (const id of ['driver', 'fairway', 'mid', 'putter']) assert.equal(discById(id).id, id, `${id} is still a mould`);
assert.equal(discById('a-mould-from-the-future').id, 'driver', 'an unknown id flies as the driver instead of crashing the round');
for (const cls of ['driver', 'fairway']) { const s = by(cls).map(stability); assert(Math.min(...s) <= -1 && Math.max(...s) >= 4 && s.some(v => v > 0 && v < 4), `${cls}s: understable, stable and overstable`); }
assert(by('mid').some(d => stability(d) <= 1) && by('mid').some(d => d.fade >= 3), 'a straight and an overstable mid');
assert(by('putter').length >= 2, 'a putting putter and a throwing putter');
for (const d of DISCS) assert(d.use && d.type && /^#[0-9a-f]{6}$/.test(d.color), `${d.name}: a line on when to throw it`);

// Full power (a 33 m/s pull): what the turn and fade numbers promise.
const full = new Map(DISCS.map(d => [d.id, fly(d)]));
console.log('full power:', DISCS.map(d => { const r = full.get(d.id); return `${d.name} ${r.d.toFixed(0)} m (${r.right.toFixed(1)} right, rests ${r.x.toFixed(1)})`; }).join(' · '));
const understable = DISCS.filter(d => d.turn <= -2), overstable = DISCS.filter(d => d.fade >= 3 && d.turn === 0), stable = DISCS.filter(d => d.turn === 0 && d.fade <= 2);
assert(understable.length >= 2 && overstable.length >= 3);
for (const d of understable) assert(full.get(d.id).right > 6, `${d.name} (turn ${d.turn}) turns right at high speed (${full.get(d.id).right.toFixed(1)} m)`);
for (const d of DISCS.filter(d => d.turn < 0)) assert(full.get(d.id).right > Math.max(...stable.map(s => full.get(s.id).right)) - 2.2 && full.get(d.id).right > .3, `${d.name}: any turn shows`);
for (const d of overstable) { const r = full.get(d.id); assert(r.x < -3 && r.right < .3, `${d.name} (fade ${d.fade}) never turns and fades hard left (${r.x.toFixed(1)} m, ${r.right.toFixed(1)} right)`); }
// more fade, more hook: within a class the overstable mould finishes left of the stable one, which finishes left of the understable one
for (const cls of ['driver', 'fairway', 'mid']) { const l = [...by(cls)].sort((a, b) => stability(a) - stability(b)); for (let i = 1; i < l.length; i++) assert(full.get(l[i].id).x < full.get(l[i - 1].id).x - 1, `${l[i].name} finishes left of ${l[i - 1].name}`); }
// and the understable ones give it back when thrown soft: no turn left at 60%
for (const d of understable) assert(fly(d, .6).right < 1, `${d.name} holds straight at low speed`);

// Speed: drivers out-distance mids at full power, but need that power; thrown soft the mid goes as far.
const far = (cls, p) => Math.max(...by(cls).map(d => fly(d, p).d));
console.log('longest by class at 100% / 60% / 40%:', ['driver', 'fairway', 'mid', 'putter'].map(c => `${c} ${far(c, 1).toFixed(0)} / ${far(c, .6).toFixed(1)} / ${far(c, .4).toFixed(1)}`).join(' · '));
assert(far('driver', 1) > far('fairway', 1) + 5 && far('fairway', 1) > far('mid', 1) + 8 && far('mid', 1) > far('putter', 1) + 4, 'full power: driver > fairway > mid > putter');
for (const d of by('driver').filter(d => d.speed >= 12)) for (const m of by('mid')) {
  assert(full.get(d.id).d > full.get(m.id).d + 10, `${d.name} out-drives ${m.name} at full power`);
  assert(fly(d, .4).d < fly(discById('mid'), .4).d && fly(d, .6).d < fly(discById('mid'), .6).d, `${d.name} thrown soft does not out-distance the straight mid`);
}
// Putters: shortest at full power, and at approach power they hold the straightest line of the bag.
const putters = by('putter'), rest = DISCS.filter(d => d.cls !== 'putter');
assert(Math.max(...putters.map(d => full.get(d.id).d)) < Math.min(...rest.map(d => full.get(d.id).d)), 'every putter is shorter than every other mould');
const wide = d => fly(d, .6).wide;
console.log('line held at 60% power (m off it):', DISCS.map(d => `${d.name} ${wide(d).toFixed(2)}`).join(' · '));
for (const d of [discById('putter'), discById('putter_th')]) assert(wide(d) < Math.min(...rest.map(wide)), `${d.name} flies straighter than any driver or mid (${wide(d).toFixed(2)} m)`);

// Wind, as on a real course: into a headwind a disc lifts and acts more understable (more turn), downwind it drops and acts
// more stable (less turn; the flippy driver that turned over in calm air fades instead).
for (const id of ['driver', 'fairway', 'mid']) {
  const d = discById(id), calm = full.get(id), head = fly(d, 1, {}, { ...w, wind: [0, 6] }), tail = fly(d, 1, {}, { ...w, wind: [0, -6] });
  console.log(`${d.name} head / calm / tail: apex ${head.apex.toFixed(1)} / ${calm.apex.toFixed(1)} / ${tail.apex.toFixed(1)} m, turn ${head.right.toFixed(1)} / ${calm.right.toFixed(1)} / ${tail.right.toFixed(1)} m`);
  assert(head.apex > calm.apex + .8 && tail.apex < calm.apex - .8, `${d.name}: a headwind lifts, a tailwind drops`);
  assert(head.right > calm.right + 1 && tail.right < calm.right, `${d.name}: more turn into the wind, less downwind`);
}
assert(full.get('driver_us').x > 5 && fly(discById('driver_us'), 1, {}, { ...w, wind: [0, -6] }).x < 0, 'the tailwind stabilises the understable driver: it fades back instead of turning over');

// Gusts: the same seed is the same air (host sim = replay), another throw's seed is different air, the speed stays inside
// the band the HUD prints, and calm air has none.
const steady = [3, -2], g1 = makeGusts(steady, .4, 1234), g2 = makeGusts(steady, .4, 1234), g3 = makeGusts(steady, .4, 1235), ws = Math.hypot(...steady);
assert.equal(makeGusts([.1, .1], .4, 1), null); assert.equal(makeGusts(steady, 0, 1), null);
let lo = 9, hi = 0, mean = 0;
for (let t = 0; t <= 30; t += .05) { assert.deepEqual(g1(t), g2(t)); const s = Math.hypot(...g1(t)); lo = Math.min(lo, s); hi = Math.max(hi, s); mean += s / 601; }
assert(g1(1)[0] !== g3(1)[0], 'the next throw flies different air');
console.log(`gusts on ${ws.toFixed(1)} m/s at 0.4: ${lo.toFixed(1)} to ${hi.toFixed(1)} m/s, mean ${mean.toFixed(1)}; the HUD says gusts ${gustPeak(steady, .4).toFixed(1)}`);
assert(hi <= gustPeak(steady, .4) + 1e-9 && hi > ws * 1.2 && lo >= ws * (1 - .6 * .4) - 1e-9 && lo < ws * .95, 'gusts and lulls inside the printed band');
const gusty = seed => simulate({ pos: [0, 1.15, 0], dir: [0, -1], power: 1, throwType: 'backhand', disc: discById('driver'), gusts: makeGusts([4, 0], .5, seed) }, { ...w, wind: [4, 0] }, { record: true });
const a = gusty(7), b = gusty(7), c = gusty(8), still = simulate({ pos: [0, 1.15, 0], dir: [0, -1], power: 1, throwType: 'backhand', disc: discById('driver') }, { ...w, wind: [4, 0] });
assert.deepEqual(a.traj, b.traj, 'a gusty throw replays exactly'); assert.notDeepEqual(a.result.rest, c.result.rest);
const off = Math.hypot(a.result.rest[0] - still.result.rest[0], a.result.rest[2] - still.result.rest[2]);
console.log(`a 4 m/s crosswind gusting to ${gustPeak([4, 0], .5).toFixed(1)} moves a drive ${off.toFixed(1)} m from where steady air puts it`);
assert(off > .3 && off < 15, 'a gust moves the landing, without making the aim line a lie');

// The bag: eight slots, a sane default, and any saved junk comes back playable.
assert.equal(DEFAULT_BAG.length, BAG_SIZE); assert.deepEqual(cleanBag(DEFAULT_BAG), DEFAULT_BAG);
for (const cls of ['driver', 'fairway', 'mid', 'putter']) assert(DEFAULT_BAG.map(discById).filter(d => d.cls === cls).length === 2, `the default bag carries two ${cls}s`);
assert.deepEqual(cleanBag(['putter', 'nope', 'driver', 'driver']), ['driver', 'putter']);
assert.deepEqual(cleanBag(null), DEFAULT_BAG); assert.deepEqual(cleanBag([]), DEFAULT_BAG); assert.equal(cleanBag(DISCS.map(d => d.id)).length, BAG_SIZE);
assert.equal(puttDisc(DEFAULT_BAG), 'putter'); assert.equal(puttDisc(['driver', 'mid_os', 'mid']), 'mid');
// The flight chart is the sim's own flight, and a left-hander's is its mirror image.
const chart = flightChart(discById('driver_us')), mirror = flightChart(discById('driver_us'), { lefty: true });
assert(Math.abs(chart.dist - full.get('driver_us').d) < 1e-9 && chart.pts.length > 20 && chart.pts.every((q, i) => Math.abs(q[0] + mirror.pts[i][0]) < 1e-6 && Math.abs(q[1] - mirror.pts[i][1]) < 1e-6));

// The caddie: a putter inside 15 m, then more disc as the shot gets longer; the wind picks the stability; a bag without
// the ideal disc still gets an answer from the bag, never from outside it.
const pick = o => caddie({ dist: 60, ...o }), cls = o => discById(pick(o).discId).cls;
assert.deepEqual([8, 14].map(dist => pick({ dist }).throwType), ['putt', 'putt']); assert.equal(pick({ dist: 8 }).discId, 'putter');
assert.deepEqual([22, 40, 58, 75, 110].map(dist => cls({ dist })), ['putter', 'mid', 'fairway', 'driver', 'driver']);
assert.equal(pick({ dist: 22 }).discId, 'putter_th', 'an upshot takes the throwing putter, not the putting one');
assert.deepEqual([40, 58, 90].map(dist => pick({ dist }).discId), ['mid', 'fairway', 'driver'], 'calm: the straight mould of each class');
assert.deepEqual([40, 55].map(dist => pick({ dist, wind: [0, 5] }).discId), ['mid_os', 'fairway_os'], 'a headwind takes the overstable one');
assert.equal(pick({ dist: 90, wind: [0, -5] }).discId, 'driver_us', 'a tailwind takes the understable one');
assert.equal(cls({ dist: 48 }), 'mid'); assert.equal(cls({ dist: 48, elev: 2 }), 'fairway', 'uphill plays longer: more disc');
assert(pick({ dist: 48, elev: 2 }).plays > 55 && /^Plays long: /.test(pick({ dist: 48, elev: 2 }).reason));
for (const dist of [5, 20, 45, 80, 140]) for (const wind of [[0, 0], [0, 6], [0, -6], [5, 0]]) for (const bag of [DEFAULT_BAG, ['mid'], ['driver_os', 'putter'], ['fairway_us', 'approach', 'mid_os']]) {
  const c = caddie({ dist, wind, bag }); assert(bag.includes(c.discId) && c.reason.length > 8 && c.reason.length < 60, `${dist} m from ${bag}: ${c.discId} "${c.reason}"`);
}
assert(reach(discById('driver')) > 95 && reach(discById('putter'), .62) < 35);

// Plays like: flat and calm it is the distance itself; uphill or into the wind it plays longer, downhill shorter.
const lie = { pos: [0, 1.15, 0], dir: [0, -1], power: .9, throwType: 'backhand', disc: discById('driver') };
const pl = (elev, wind = [0, 0]) => playsLike(lie, wind, 80, elev);   // elev: the pin's ground minus the lie's
console.log('80 m plays like: flat', pl(0).toFixed(1), '· 4.8 m up', pl(4.8).toFixed(1), '· 4.8 m down', pl(-4.8).toFixed(1), '· 6 m/s headwind', pl(0, [0, 6]).toFixed(1), '· 6 m/s tailwind', pl(0, [0, -6]).toFixed(1));
assert(Math.abs(pl(0) - 80) < 1e-9);
assert(pl(4.8) > 84 && pl(-4.8) < 77 && pl(0, [0, -6]) > 84, 'the hill and the wind change what the hole plays');
assert.equal(playsLike({ ...lie, power: .02 }, [0, 0], 80, 0), null, 'a throw that goes nowhere says nothing');
assert(playsLike(lie, [0, 0], 112, 9) <= 112 + 27 + .15 * 112 + 1e-9, 'a steep climb stays near the 3-to-1 rule (Cedar Meadows hole 1 read "plays 199 m")');

// Online: a throw request with any mould is accepted by the host (protocol.js reads the same rack).
const g = { sessionId: 's', holeIdx: 0, cur: 0, players: [{ peerId: 'guest', strokes: 0 }] };
const req = discId => ({ t: 'throw-request', turn: turnKey(g), params: { throwType: 'backhand', discId, power: .8, hyzer: 0, yawOffset: 0, launchOffset: 0, dir: [0, -1], pos: [0, 1, 0] } });
for (const d of DISCS) assert(validateThrowRequest(req(d.id), g, 'guest'), `the host takes a ${d.name} from a guest`);
assert(!validateThrowRequest(req('nope'), g, 'guest'));
{ const src = (await import('node:fs')).readFileSync(new URL('../server/match-core.js', import.meta.url), 'utf8'), ids = src.match(/DISC_IDS = new Set\(\[([^\]]+)\]/)[1].match(/[a-z_]+/g);
  assert.deepEqual([...ids].sort(), DISCS.map(d => d.id).sort(), 'the async match server knows every mould'); }
console.log(`bag OK: ${DISCS.length} moulds fly to their numbers; wind, gusts, the caddie and plays-like hold`);
