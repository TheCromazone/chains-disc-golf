// A finished throw in numbers, as a broadcast puts them up: release speed, spin, distance, apex, hang time, and the shot's
// shape when it clearly had one. Plain logic over the recorded flight (main.js runSim: 60 samples a second of
// [x, y, z, nx, ny, nz, spin] plus [t, name] events), so the host, a guest replaying the host's flight and the node test
// all read the same throw the same way. play-ui.js draws the card.
import { THROWS, speedFor } from './physics.js';

const HZ = 60, R_DISC = 0.105, DEG = 180 / Math.PI;
const DOWN = new Set(['land', 'roll', 'splash', 'chains', 'drop', 'ob']);   // the flight is over; a band, rim or trunk leaves it in the air
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// Spin from the release speed by the grip's advance ratio (rim speed / disc speed): a clean backhand rips about half its
// speed into the rim (~1350 rpm at 110 km/h, what radar-tracked pros show), a forehand a little less, a push putt barely a third.
const ADVANCE = t => t === 'putt' ? .3 : t.startsWith('backhand') ? .46 : t.startsWith('forehand') || t === 'blade' ? .4 : .37;
export const spinRpm = (throwType, speed) => Math.round(ADVANCE(throwType) * speed / R_DISC * 60 / (2 * Math.PI) / 10) * 10;

// The shot's shape, or null when it had none worth naming. Read in the release frame: forward is where it left the hand,
// u is metres toward the TURN side (a right-hand backhand's right), hyzer is the plate's tilt toward the fade side in
// degrees. Each name needs its whole signature, so an ordinary drive that fades a little gets no label.
export function classifyShape(traj, events = [], { throwType = 'backhand', lefty = false } = {}) {
  const th = THROWS[throwType], names = events.map(e => e[1]);
  if (!th || !/^(backhand|forehand)/.test(throwType) || traj.length < 30) return null;   // overhands and putts have their own names
  if (names.some(e => e === 'tree' || e === 'branch' || e === 'arch')) return null;      // knocked off its line: that was the tree's shape
  const tDown = events.find(e => DOWN.has(e[1]))?.[0] ?? traj.length / HZ, n = clamp(Math.round(tDown * HZ), 2, traj.length);
  const p0 = traj[0], land = traj[n - 1], rest = traj[traj.length - 1], k = Math.min(9, n - 1);
  const fl = Math.hypot(traj[k][0] - p0[0], traj[k][2] - p0[2]) || 1, f = [(traj[k][0] - p0[0]) / fl, (traj[k][2] - p0[2]) / fl], r = [-f[1], f[0]];
  const spin = th.spin * (lefty ? -1 : 1);
  const u = q => ((q[0] - p0[0]) * r[0] + (q[2] - p0[2]) * r[1]) * spin, hyz = q => Math.asin(clamp(-(q[3] * r[0] + q[5] * r[1]) * spin, -1, 1)) * DEG;
  const carry = (land[0] - p0[0]) * f[0] + (land[2] - p0[2]) * f[1], run = Math.hypot(rest[0] - land[0], rest[2] - land[2]);
  let uMax = -1e9, uMin = 1e9, hMin = 1e9, top = -1e9;
  for (let i = 0; i < n; i++) { const q = traj[i], v = u(q); uMax = Math.max(uMax, v); uMin = Math.min(uMin, v); top = Math.max(top, q[1]); if (i < n * .7) hMin = Math.min(hMin, hyz(q)); }
  const h0 = hyz(traj[1]), uEnd = u(land), apex = top - p0[1] + 1.15;
  const a = traj[Math.max(0, n - 7)], drop = Math.atan2(a[1] - land[1], Math.hypot(land[0] - a[0], land[2] - a[2]) || 1e-6) * DEG;   // how steeply it came down
  if (names.includes('roll') && run >= 8) return 'Roller';
  if (carry < 25) return null;
  if (h0 >= 15 && apex >= 7 && drop >= 30 && run < 4) return 'Spike hyzer';
  if (h0 >= 7 && hMin <= 1.5 && uEnd > -.08 * carry) return 'Hyzer flip';
  if (h0 <= -8 && uMax >= 1.5 && uMax - uEnd >= 3) return 'Flex shot';           // thrown on anhyzer, fought back out of it
  if (uEnd >= Math.max(4, .06 * carry) && uEnd >= .6 * uMax) return 'Turnover';
  if (uMax >= 2.5 && uEnd <= -2.5) return 'S-curve';
  if (h0 >= 8 && drop <= 12 && run >= 7 && u(rest) - uEnd <= -1.5) return 'Skip shot';   // every drive slides a few metres; this one came in low on hyzer and kicked on toward the fade side
  if (h0 >= 12 && uMax <= 1 && uEnd <= -Math.max(4, .08 * carry)) return 'Hyzer line';
  if (carry >= 40 && tDown >= 2.5 && Math.max(uMax, -uMin) <= Math.max(1.2, .02 * carry)) return 'Laser straight';   // a full flight: one a hillside stopped at 1.8 s had no time to turn or fade
  return null;
}

// flight: { params, traj, events, result } as main.js flies it (G.flight). Metric; the card converts.
export function throwStats({ params, traj, events = [], result }) {
  const speed = speedFor(params.throwType, params.power), ground = (params.pos?.[1] ?? traj[0][1]) - 1.15;
  const hang = Math.min(events.find(e => DOWN.has(e[1]))?.[0] ?? Infinity, traj.length / HZ);
  return {
    disc: params.discId, throwType: params.throwType, speed, spin: spinRpm(params.throwType, speed), dist: result.thrown,
    apex: Math.max(0, traj.reduce((m, q) => Math.max(m, q[1]), -1e9) - ground), hang,
    shape: classifyShape(traj, events, params),
  };
}
