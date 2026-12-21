// The backhand drive measured against a pro's slow-motion backhand (real-world notes, section 4): the watched drive as main.js
// plays it (x-step RUNUP.dur, the pull RUNUP.pull, then the release curve), sampled every millisecond from the shared keys with
// the rig's forward kinematics. Prints one line per tell with the pro's number beside it.
//   node tools/measure-drive.mjs [--json]
import { K, RUNUPS, poseAt, soleHeights } from '../src/throw-poses.js';
import { fk, GROUND } from './throw-fk.mjs';

// main.js's throw timing (RELEASE, RUNUP, hermite): keep in step with it
const RELEASE = { dur: .75, pow: 1.8 }, RUNUP = { dur: .8, pull: .15, v0: .45 };
const releasePhase = t => .5 + .5 * (1 - (1 - Math.min(1, Math.max(0, t) / RELEASE.dur)) ** RELEASE.pow);
const HIT_T = RELEASE.dur * (1 - .76 ** (1 / RELEASE.pow)), HIT_RATE = .5 * RELEASE.pow / RELEASE.dur;
const hermite = (s, v0, v1) => 3 * s * s - 2 * s ** 3 + v0 * (s ** 3 - 2 * s * s + s) + v1 * (s ** 3 - s * s);
const T0 = RUNUP.dur + RUNUP.pull + HIT_T, END = RUNUP.dur + RUNUP.pull + RELEASE.dur;   // the release, the clip's end (s from the first step)
// t: seconds relative to the release (0 = the disc leaves the hand)
export function at(t) {
  const s = t + T0, [keys, ph] = s < RUNUP.dur ? [RUNUPS.xstep, Math.max(0, s) / RUNUP.dur]
    : s < RUNUP.dur + RUNUP.pull ? [K.backhand, .35 + .15 * hermite((s - RUNUP.dur) / RUNUP.pull, RUNUP.v0, HIT_RATE)] : [K.backhand, releasePhase(s - RUNUP.dur - RUNUP.pull)];
  const p = poseAt(keys, ph), f = fk(p), h = soleHeights(p, false, GROUND), low = Math.min(...h);
  return { p, f, ph, drive: keys === K.backhand, up: [h[0] - low, h[1] - low] };   // up: [front (R), rear (L)] sole above the ground
}
const D = 180 / Math.PI, ms = 1e-3, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const speed = t => dist(at(t + 2 * ms).f.handR, at(t - 2 * ms).f.handR) / (4 * ms);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
export function measure() {
  const ts = []; for (let t = -T0; t <= END - T0 + 1e-9; t += ms) ts.push(+t.toFixed(3));
  // the plant: the front foot's last touchdown before the release
  let plant = null; for (const t of ts) { if (t > 0) break; if (at(t).up[0] > .01) plant = null; else plant ??= t; }
  // peak reach-back: the hand furthest behind the pelvis (away from the target is +Z)
  let reach = null, far = -Infinity; for (const t of ts) { if (t > 0) break; const a = at(t), z = a.f.handR[2] - a.f.W.root.p[2]; if (z > far) { far = z; reach = t; } }
  const R = at(reach), rel = at(0), pocket = at(-.07), P = at(plant);
  // the last .6 m of the hand's path into the release: how level
  let path = 0, lo = Infinity, hi = -Infinity; for (let t = 0; t > -.6 && path < .6; t -= ms) { const a = at(t).f.handR, b = at(t - ms).f.handR; path += dist(a, b); lo = Math.min(lo, a[1]); hi = Math.max(hi, a[1]); }
  // the follow-through: the rear foot's first touchdown after it lets go
  let off = null, land = null; for (const t of ts) { if (t < 0) continue; const u = at(t).up[1]; if (off === null) { if (u > .02) off = t; } else if (u < .01) { land = t; break; } }
  const end = at(END - T0), start = at(-T0 + RUNUP.dur);   // the full coil the run-up hands over at
  const offHand = a => { const hip = a.f.W.hipL.p, h = a.f.handL; return { toHip: dist(h, hip), aboveHip: h[1] - hip[1] }; };
  return {
    plantToRelease: -plant, reachToRelease: -reach, reachAfterPlant: reach - plant, reachBehindPelvis: far,
    handSpeedAtRelease: speed(0), handSpeed30msBefore: speed(-.03), lateHitRatio: speed(-.03) / speed(0),
    levelOverLast60cm: hi - lo, releaseHeight: rel.f.handR[1],
    headOffTargetAtReach: Math.abs(wrap(R.f.headYaw)) * D, headOffTargetAtPocket: Math.abs(wrap(pocket.f.headYaw)) * D, headOffTargetAtRelease: Math.abs(wrap(rel.f.headYaw)) * D,
    headPitchAtPocket: pocket.p.head[0] * D + pocket.p.spine[0] * D + pocket.p.root[0] * D,   // summed forward lean of pelvis, chest and head (negative = down)
    offHandToHipAtPocket: offHand(pocket).toHip, offHandAboveHipAtPocket: offHand(pocket).aboveHip, offHandToHipAtRelease: offHand(rel).toHip, offHandAboveHipAtRelease: offHand(rel).aboveHip,
    leadKneeAtPlant: -P.p.knR[0] * D, leadKneeAtRelease: -rel.p.knR[0] * D,
    rearFootLeaves: off, followThrough: land, clipEndsAfterRelease: END - T0,
    pelvisTurnCoilToEnd: (start.f.pelvisYaw - end.f.pelvisYaw) * D, chestTurnCoilToEnd: wrap(start.f.chestYaw - end.f.chestYaw) * D + (start.f.chestYaw - end.f.chestYaw > Math.PI ? 360 : 0),
    stride: Math.hypot(P.f.soleR[0] - P.f.soleL[0], P.f.soleR[2] - P.f.soleL[2]),
  };
}
const PRO = { plantToRelease: '0.22 s', reachToRelease: '0.13 s', reachAfterPlant: '+0.09 s (after the plant)', lateHitRatio: '~0.33', levelOverLast60cm: '~0.04 m', headOffTargetAtReach: '> 90 deg (turned away)',
  headOffTargetAtPocket: 'still turned away, down', offHandToHipAtPocket: 'hand by the thigh', leadKneeAtPlant: 'bent', leadKneeAtRelease: 'braced straight', rearFootLeaves: '+0.14 s', followThrough: '0.37-0.42 s',
  pelvisTurnCoilToEnd: '~180 deg from address', stride: '1.1 m' };
if (process.argv[1]?.endsWith('measure-drive.mjs')) {
  const m = measure();
  if (process.argv.includes('--json')) console.log(JSON.stringify(m, null, 1));
  else for (const [k, v] of Object.entries(m)) console.log(k.padEnd(26), (v === null ? 'never' : v.toFixed(3)).padStart(8), PRO[k] ? '   pro: ' + PRO[k] : '');
}
