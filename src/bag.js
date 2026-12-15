// The bag: eight of physics.js's moulds, kept in localStorage 'chains.bag', and the caddie that picks from it. Plain logic
// (no DOM, no THREE) so the bots and test/bag.test.mjs use the same code the HUD does; play-ui.js draws it.
import { DISCS, discById, simulate, flatWorld } from './physics.js';

export const BAG_SIZE = 8;
// What most players carry: a stable and an understable bomber, a straight and an overstable fairway, a straight and an
// overstable mid, a throwing putter and a putting putter. Bots always play this one.
export const DEFAULT_BAG = ['driver', 'driver_us', 'fairway', 'fairway_os', 'mid', 'mid_os', 'putter', 'putter_th'];
// Any saved value comes back as a playable bag: known ids only, no repeats, at most eight, in the rack's order (fast to slow).
export function cleanBag(ids) {
  const bag = DISCS.filter(d => Array.isArray(ids) && ids.includes(d.id)).map(d => d.id).slice(0, BAG_SIZE);
  return bag.length ? bag : [...DEFAULT_BAG];
}
export function loadBag() { try { return cleanBag(JSON.parse(localStorage.getItem('chains.bag'))); } catch { return [...DEFAULT_BAG]; } }
export function saveBag(ids) { try { localStorage.setItem('chains.bag', JSON.stringify(ids)); } catch { /* private mode */ } }

export const stability = d => d.turn + d.fade;   // -2 flippy .. 4 a hook
export const flightNumbers = d => `${d.speed} | ${d.glide} | ${String(d.turn).replace('-', '−')} | ${d.fade}`;
// The disc a putt is made with: the slowest one in the bag (ties: the straightest).
export const puttDisc = bag => bag.map(discById).reduce((a, d) => d.speed < a.speed || (d.speed === a.speed && stability(d) < stability(a)) ? d : a).id;

// How far a mould carries on flat calm ground (RHBH) at a power, from the real sim; a dozen flights, cached.
const flat = flatWorld(null), reaches = new Map();
export function reach(disc, power = 1) {
  const k = disc.id + power;
  if (!reaches.has(k)) reaches.set(k, simulate({ pos: [0, 1.15, 0], dir: [0, -1], power, throwType: 'backhand', disc }, flat, { maxT: 14 }).result.thrown);
  return reaches.get(k);
}
// The flight chart's line: the real flight seen from above, [across, down the fairway] in metres from the release, mirrored
// by the sim itself for a left-hander.
export function flightChart(disc, { lefty = false, power = 1 } = {}) {
  const { traj, result } = simulate({ pos: [0, 1.15, 0], dir: [0, -1], power, throwType: 'backhand', disc, lefty }, flat, { record: true, every: 8, maxT: 14 });
  return { pts: traj.map(q => [q[0], -q[2]]), dist: result.thrown, side: result.rest[0] };
}

// The caddie: a default disc and throw for a lie, with the reason in a few words. It reads the lie the way a player does:
// how far the shot plays (these low line drives meet rising ground early, so a metre of climb costs four or five of carry;
// a tailwind drops the disc early; a headwind lifts it and costs little),
// then the slowest class that covers that at a smooth power (a putter to ~28 m, a mid to ~50, a fairway to ~63, a driver
// past that), then the stability for the wind: overstable into a headwind (it turns over less), understable downwind (the
// tailwind stabilises it), the straight one otherwise; from the rough the more stable mould, which sits where it lands.
// wind: the air's velocity [x, z]; dir: unit [x, z] toward the basket; elev: basket height minus lie height.
const SMOOTH = { putter: .62, mid: .8, fairway: .8 }, CLASSES = ['putter', 'mid', 'fairway', 'driver'];
export function caddie({ dist, bag = DEFAULT_BAG, wind = [0, 0], dir = [0, -1], elev = 0, rough = 0 }) {
  const discs = bag.map(discById);
  if (dist <= 15) return { discId: puttDisc(bag), throwType: 'putt', plays: dist, reason: dist <= 10 ? 'Inside the circle: putt it' : 'Long putt: firm at the chains' };
  const head = -(wind[0] * dir[0] + wind[1] * dir[1]), plays = dist * (1 + (head < 0 ? -.035 * head : 0)) + (elev > 0 ? 4.5 : 1) * elev;
  const has = cls => discs.some(d => d.cls === cls), covers = cls => discs.some(d => d.cls === cls && reach(d, SMOOTH[cls]) >= plays);
  const cls = CLASSES.find(c => c === 'driver' ? has(c) : covers(c)) || discs.reduce((a, d) => reach(d) > reach(a) ? d : a).cls;
  // neutral: the straight mould of the class (a throwing putter over the putting one); the wind and the lie move the target
  const want = head > 2 ? 9 : head < -2 ? -9 : (cls === 'putter' ? 2 : 1) + (rough > .5 ? 1 : 0);
  const pick = discs.filter(d => d.cls === cls).reduce((a, d) => Math.abs(stability(d) - want) < Math.abs(stability(a) - want) ? d : a);
  const far = plays - dist > 3 ? 'Plays long: ' : plays - dist < -3 ? 'Plays short: ' : '';   // the HUD prints the number (shot-planning.js playsLike), in the player's units
  const why = head > 2 && stability(pick) >= 2 ? 'overstable holds up in the headwind' : head > 2 ? 'into the wind: keep it low'
    : head < -2 && stability(pick) <= 1 ? 'the tailwind will straighten it' : head < -2 ? 'downwind: it will drop early'
    : rough > .5 ? 'from the rough: the stable one' : cls === 'driver' ? (plays > reach(pick) * .92 ? 'everything you have' : 'open it up')
    : cls === 'fairway' ? 'control over distance' : cls === 'mid' ? 'straight at it' : 'touch shot, no run-out';
  return { discId: pick.id, throwType: 'backhand', plays, reason: far ? far + why : why[0].toUpperCase() + why.slice(1) };
}
