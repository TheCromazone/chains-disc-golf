// The local player's stat engine: per-throw events roll up to a hole, a round and a career, kept in localStorage.
// Pure (no DOM, no three): test/stats.test.mjs runs it in node. Definitions are UDisc's (research notes, section 7.2):
//   fairway hit   the tee shot stays in bounds and lands on the fairway, or inside Circle 2
//   in regulation reaching the circle with two throws left for par: par - 2 strokes or fewer, penalties counted
//   parked        in regulation inside the 3.3 m (11 ft) bullseye
//   scramble      par or better on a hole where Circle 2 in regulation was missed
//   C1X putting   putts from Circle 1 (10 m) leaving out the 3.3 m tap-ins; C2 putting is 10-20 m. Any throw from inside counts
//   OB rate       OB throws / holes played (as UDisc Live player pages print it; no written definition found)
//   throw-in      holed from outside Circle 2 (an ace is its own line)
export const C1 = 10, C2 = 20, TAP_IN = 3.3, KEY = 'chains.stats.v1', KEEP = 30;
const SUMS = ['holes', 'throws', 'strokes', 'toPar', 'fwHit', 'fwN', 'parked', 'c1r', 'c2r', 'scr', 'scrN', 'c1Made', 'c1Att', 'c1xMade', 'c1xAtt', 'c2Made', 'c2Att', 'obHoles', 'obThrows', 'throwIns', 'aces', 'eagles', 'birdies', 'pars', 'bogeys', 'doubles'];
const MAXES = ['longDrive', 'longPutt', 'streak', 'topSpeed'];
const num = v => (Number.isFinite(+v) ? +v : 0);
export const blank = () => ({ ...Object.fromEntries([...SUMS, ...MAXES].map(k => [k, 0])), discs: {}, shots: {} });
// a + b: counters add, records keep the larger, the disc and throw tallies add per key
export function merge(a, b) {
  const o = blank();
  for (const k of SUMS) o[k] = num(a?.[k]) + num(b?.[k]);
  for (const k of MAXES) o[k] = Math.max(num(a?.[k]), num(b?.[k]));
  for (const m of ['discs', 'shots']) for (const s of [a, b]) for (const [k, v] of Object.entries(s?.[m] || {})) o[m][k] = (o[m][k] || 0) + num(v);
  return o;
}
// One hole from its throws [{ from, to, thrown, holed, ob, fairway, disc?, throwType?, speed? }] (from / to: metres to the
// basket before and after; ob: any out-of-bounds or penalised throw, whatever the kind) and the card's strokes for it.
export function holeStats(throws, par, strokes) {
  const s = blank(), tee = throws[0], reg = par - 2; let n = 0, ob = 0;
  s.holes = 1; s.throws = throws.length; s.strokes = strokes; s.toPar = strokes - par;
  for (const [i, t] of throws.entries()) {
    n++;
    if (t.from <= C1) { s.c1Att++; if (t.holed) s.c1Made++; if (t.from > TAP_IN) { s.c1xAtt++; if (t.holed) s.c1xMade++; } }
    else if (t.from <= C2) { s.c2Att++; if (t.holed) s.c2Made++; }
    if (t.holed) { if (i === 0) s.aces = 1; else if (t.from > C2) s.throwIns++; if (t.from <= C2) s.longPutt = Math.max(s.longPutt, t.from); }
    if (t.ob) { ob++; n++; }   // the penalty stroke counts toward regulation
    else if (n <= reg) { const d = t.holed ? 0 : t.to; if (d <= C2) s.c2r = 1; if (d <= C1) s.c1r = 1; if (d <= TAP_IN) s.parked = 1; }
    if (t.disc) s.discs[t.disc] = (s.discs[t.disc] || 0) + 1;
    if (t.throwType) s.shots[t.throwType] = (s.shots[t.throwType] || 0) + 1;
    s.topSpeed = Math.max(s.topSpeed, num(t.speed));
  }
  if (tee) { s.fwN = 1; s.fwHit = !tee.ob && (tee.holed || tee.fairway || tee.to <= C2) ? 1 : 0; if (!tee.ob) s.longDrive = num(tee.thrown); }
  s.scrN = s.c2r ? 0 : 1; s.scr = !s.c2r && strokes <= par ? 1 : 0;
  s.obThrows = ob; s.obHoles = ob ? 1 : 0;
  const d = strokes - par; s[s.aces ? 'aces' : d <= -2 ? 'eagles' : d === -1 ? 'birdies' : d === 0 ? 'pars' : d === 1 ? 'bogeys' : 'doubles'] = 1;
  return s;
}
// The round so far: its holes summed, the longest run of holes under par, and what the card says about it.
export function roundStats(holes, scores = [], pars = []) {
  const s = holes.reduce(merge, blank()); let run = 0;
  scores.forEach((v, i) => { run = v < pars[i] ? run + 1 : 0; s.streak = Math.max(s.streak, run); });
  return s;
}
export const pct = (a, b) => (b > 0 ? a / b : null);   // null: nothing to rate yet (an empty state, not a 0%)
// The lines the report and the career screen print, in the order a broadcast reads them. inv: lower is better.
export const LINES = [
  { id: 'fw', name: 'Fairway hits', of: s => [s.fwHit, s.fwN] }, { id: 'c1r', name: 'C1 in regulation', of: s => [s.c1r, s.holes] },
  { id: 'c2r', name: 'C2 in regulation', of: s => [s.c2r, s.holes] }, { id: 'parked', name: 'Parked', of: s => [s.parked, s.holes] },
  { id: 'scr', name: 'Scramble', of: s => [s.scr, s.scrN] }, { id: 'c1x', name: 'C1X putting', of: s => [s.c1xMade, s.c1xAtt] },
  { id: 'c2', name: 'C2 putting', of: s => [s.c2Made, s.c2Att] }, { id: 'ob', name: 'OB rate', of: s => [s.obThrows, s.holes], inv: true },
];

const fresh = () => ({ v: 1, career: { ...blank(), rounds: 0 }, courses: {}, rounds: [], badges: {}, open: {} });   // open: invite-match cards still being played, by match id
// Whatever is in storage (nothing, an older shape, a half-written string) comes back as a whole, valid record.
export function parse(text) {
  const d = fresh(); let j; try { j = JSON.parse(text); } catch { return d; }
  if (!j || typeof j !== 'object' || j.v !== 1) return d;
  d.career = { ...merge(j.career, null), rounds: num(j.career?.rounds) };
  if (j.courses && typeof j.courses === 'object') for (const [id, by] of Object.entries(j.courses)) { if (!by || typeof by !== 'object') continue; d.courses[id] = {}; for (const [n, c] of Object.entries(by)) if (c && Number.isFinite(c.best)) d.courses[id][n] = { rounds: num(c.rounds), toPar: num(c.toPar), best: c.best, at: num(c.at) }; }
  if (Array.isArray(j.rounds)) d.rounds = j.rounds.filter(r => r && typeof r === 'object' && typeof r.course === 'string' && Number.isFinite(r.toPar)).slice(0, KEEP).map(r => ({ ...r, s: merge(r.s, null) }));
  if (j.badges && typeof j.badges === 'object') for (const [k, v] of Object.entries(j.badges)) if (Number.isFinite(v)) d.badges[k] = v;
  const nums = a => Array.isArray(a) && a.every(Number.isFinite);
  if (j.open && typeof j.open === 'object') for (const [id, r] of Object.entries(j.open)) if (r && typeof r.course === 'string' && Number.isFinite(r.n) && Array.isArray(r.holes) && nums(r.scores) && nums(r.pars) && r.holes.length === r.scores.length && r.holes.length === r.pars.length) d.open[id] = { course: r.course, n: r.n, holes: r.holes.map(h => merge(h, null)), scores: r.scores, pars: r.pars };
  return d;
}
// Achievements, earned from the stats alone. full: a 9-hole card (three holes is a warm-up, not a round to brag about).
// how(d): the line a locked one shows, d being the distance formatter (metres or feet).
const full = r => r.n >= 9, under = (x, id) => Object.entries(x.courses[id] || {}).some(([n, c]) => +n >= 9 && c.best < 0), played = (x, id) => Object.values(x.courses[id] || {}).some(c => c.rounds > 0);
export const BADGES = [
  { id: 'card', name: 'On the card', how: () => 'Finish a round.', has: x => x.career.rounds >= 1 },
  { id: 'birdie', name: 'First birdie', how: () => 'Finish a hole one under par.', has: x => x.career.birdies + x.career.eagles + x.career.aces >= 1 },
  { id: 'eagle', name: 'Eagle eye', how: () => 'Finish a hole two under par.', has: x => x.career.eagles + x.career.aces >= 1 },
  { id: 'ace', name: 'Ace', how: () => 'Hole out from the tee.', has: x => x.career.aces >= 1 },
  { id: 'century', name: 'Century club', how: d => `Throw a ${d(100)} drive that stays in bounds.`, has: x => x.career.longDrive >= 100 },
  { id: 'parked', name: 'Parked', how: d => `Leave a birdie look inside ${d(TAP_IN, true)}.`, has: x => x.career.parked >= 1 },
  { id: 'c2', name: 'From downtown', how: d => `Make a putt from Circle 2 (${d(C1)} to ${d(C2)}).`, has: x => x.career.c2Made >= 1 },
  { id: 'throwin', name: 'Throw-in', how: d => `Hole out from outside ${d(C2)}.`, has: x => x.career.throwIns >= 1 },
  { id: 'turkey', name: 'Turkey', how: () => 'Card three birdies in a row.', has: x => x.career.streak >= 3 },
  { id: 'money', name: 'Money putter', how: () => 'Make 25 putts from Circle 1X.', of: x => [x.career.c1xMade, 25] },
  { id: 'scrambler', name: 'Scrambler', how: () => 'Save par 10 times after missing the green in regulation.', of: x => [x.career.scr, 10] },
  { id: 'clean', name: 'Clean card', how: () => 'Finish 9 holes without a bogey.', has: (x, r) => !!r && full(r) && r.s.bogeys + r.s.doubles === 0 },
  { id: 'dry', name: 'In bounds', how: () => 'Finish 9 holes without going OB.', has: (x, r) => !!r && full(r) && r.s.obThrows === 0 },
  { id: 'fairways', name: 'Fairway finder', how: () => 'Hit every fairway in a 9-hole round.', has: (x, r) => !!r && full(r) && r.s.fwHit === r.s.fwN },
  { id: 'red', name: 'Red numbers', how: () => 'Finish 9 holes under par.', has: (x, r) => !!r && full(r) && r.toPar < 0 },
  { id: 'regular', name: 'Regular', how: () => 'Play 10 rounds.', of: x => [x.career.rounds, 10] },
  { id: 'explorer', name: 'Explorer', how: () => 'Finish a round on every course.', of: (x, r, ids) => [ids.filter(id => played(x, id)).length, ids.length] },
  { id: 'tour', name: 'Grand tour', how: () => 'Finish 9 holes under par on every course.', of: (x, r, ids) => [ids.filter(id => under(x, id)).length, ids.length] },
];
export const badgeProgress = (b, data, ids = []) => (b.of ? b.of(data, null, ids) : null);

// The live tracker. storage: localStorage (or anything with getItem / setItem; null keeps it in memory); courseIds: for the
// every-course badges. A round is beginRound, then per hole beginHole / throw* / endHole; endHole on the last hole files it.
export function createStats(storage = null, courseIds = []) {
  let data = fresh(), round = null, hole = null;
  try { data = parse(storage?.getItem(KEY)); } catch { /* private mode */ }
  const save = () => { try { storage?.setItem(KEY, JSON.stringify(data)); } catch { /* full or private: the round still plays */ } };
  const award = last => { const got = []; for (const b of BADGES) { if (data.badges[b.id]) continue; const p = b.of?.(data, last, courseIds); if (p ? p[1] > 0 && p[0] >= p[1] : b.has(data, last, courseIds)) { data.badges[b.id] = Date.now(); got.push(b.id); } } return got; };
  return {
    get data() { return data; },
    get tracking() { return !!round; },
    // match, at: an invite match plays one hole a turn, so its card is kept between turns and picked up again at hole index `at`.
    // A hole that does not follow on (an earlier turn played on another device) still counts for the career, on a card that never files.
    beginRound({ courseId, holeCount, mode = 'solo', match = null, at = 0 }) {
      const kept = match && at ? data.open[match] : null, on = kept?.holes.length >= at ? kept : null, upTo = a => (a || []).slice(0, at);   // longer than `at`: that hole is being played again
      round = { course: courseId, n: match && at && !on ? Infinity : holeCount, mode, match, holes: upTo(on?.holes), scores: upTo(on?.scores), pars: upTo(on?.pars), badges: [] }; hole = null;
    },
    beginHole() { if (round) hole = []; },
    throw(ev) { if (hole && (hole.length || ev.tee !== false)) hole.push(ev); },   // a hole joined after its tee shot (a restored room) has no fairway to rate: it is left off the card
    // files the hole into the career at once (a round left early keeps its throws); returns what it earned
    endHole(par, strokes) {
      if (!round || !hole?.length) return null;
      const hs = holeStats(hole, par, strokes); hole = null;
      round.holes.push(hs); round.scores.push(strokes); round.pars.push(par);
      const rs = roundStats(round.holes, round.scores, round.pars);
      data.career = { ...merge(data.career, { ...hs, streak: rs.streak }), rounds: data.career.rounds };
      let last = null;
      if (round.holes.length >= round.n) {
        last = { at: Date.now(), course: round.course, n: round.n, mode: round.mode, toPar: rs.toPar, strokes: rs.strokes, scores: round.scores, pars: round.pars, s: rs };
        data.career.rounds++; data.rounds = [last, ...data.rounds].slice(0, KEEP);
        const by = data.courses[round.course] ||= {}, c = by[round.n] ||= { rounds: 0, toPar: 0, best: last.toPar, at: last.at };
        c.rounds++; c.toPar += last.toPar; if (last.toPar <= c.best) { c.best = last.toPar; c.at = last.at; }
      }
      if (round.match) { const { [round.match]: _, ...rest } = data.open; data.open = Object.fromEntries([...Object.entries(rest), ...last || !Number.isFinite(round.n) ? [] : [[round.match, { course: round.course, n: round.n, holes: round.holes, scores: round.scores, pars: round.pars }]]].slice(-KEEP)); }
      const earned = award(last); round.badges.push(...earned); save();
      const out = { hole: hs, round: last, earned };
      if (last) round.done = true;
      return out;
    },
    // the round in play (or just filed): what the report's Stats and Highlights tabs read
    round() { return round && round.holes.length ? { course: round.course, n: round.n, scores: round.scores, pars: round.pars, holes: round.holes, badges: round.badges, done: !!round.done, s: roundStats(round.holes, round.scores, round.pars) } : null; },
    endRound() { round = hole = null; },
    reset() { data = fresh(); round = hole = null; save(); },
  };
}
