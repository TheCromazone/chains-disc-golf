// What the stat engine (stats.js) knows, drawn: the round report's Stats and Highlights tabs (#score) and the career sheet
// (#career: headline numbers, stat bars, per-course bests, recent rounds, badges). DOM only; every number comes from stats.js
// and every distance goes through units.js.
import { $, tabs, show, hide, escapeText } from './ui.js';
import { icon } from './icons.js';
import { DISCS, THROWS } from './physics.js';
import * as U from './units.js';
import { LINES, BADGES, badgeProgress, pct } from './stats.js';

const toPar = v => (v === 0 ? 'E' : v > 0 ? `+${v}` : `−${-v}`);
const rate = r => (r == null ? '—' : `${Math.round(r * 100)}%`);
const MEDAL = '<svg class="icon medal" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="9.5" r="6"/><path d="m8.6 14.6-1.6 7 5-2.8 5 2.8-1.6-7M12 6.8l.9 1.8 2 .3-1.45 1.4.35 2-1.8-.95-1.8.95.35-2L9.1 8.9l2-.3z"/></svg>';
const discName = id => { const d = DISCS.find(d => d.id === id); return d?.name || (id === 'mid' ? 'Midrange' : d?.type || id); };
// One stat line: its name, the rate big, made/tries small, and a bar with a tick where `mark` (the career average) stands.
// A line with nothing to rate yet (no fairway to hit, no putt tried) prints a dash and an empty track, never a 0%.
function line(l, s, mark = null) {
  const [a, b] = l.of(s), r = pct(a, b), m = mark && pct(...l.of(mark));
  return `<div class="sl${r == null ? ' none' : ''}${l.inv ? ' inv' : ''}"><span class="sl-name">${l.name}</span><b>${rate(r)}</b><small>${b ? `${a}/${b}` : 'no tries'}</small><span class="sl-bar"><i style="width:${Math.min(100, Math.round((r || 0) * 100))}%"></i>${m != null ? `<u style="left:${Math.min(100, Math.round(m * 100))}%"></u>` : ''}</span></div>`;
}
// The score mix as one stacked bar, birdies to the left, bogeys to the right, par in the middle: a round's shape at a glance.
const MIX = [['aces', 'Ace'], ['eagles', 'Eagle'], ['birdies', 'Birdie'], ['pars', 'Par'], ['bogeys', 'Bogey'], ['doubles', 'Double+']];
function mix(s) {
  const on = MIX.filter(([k]) => s[k] > 0);
  return `<div class="mix"><span class="mix-bar">${on.map(([k]) => `<i class="m-${k}" style="flex:${s[k]}"></i>`).join('')}</span><span class="mix-key">${on.map(([k, n]) => `<span class="m-${k}"><b>${s[k]}</b> ${n}${s[k] > 1 && k !== 'doubles' ? 's' : ''}</span>`).join('')}</span></div>`;
}
const badgeTile = (b, data, ids) => { const got = data.badges[b.id], p = !got && badgeProgress(b, data, ids);
  return `<div class="badge-tile${got ? ' got' : ''}">${MEDAL}<span><b>${b.name}</b><small>${got ? 'Earned' : b.how(U.dist)}${p ? ` · ${Math.min(p[0], p[1])}/${p[1]}` : ''}</small></span></div>`; };

// ---- round report: SCORECARD | STATS | HIGHLIGHTS ----
let pickScore = null;
// Call right after UI.renderScorecard. A round with no stat lines (a watcher's, a room joined mid-hole) keeps the card alone.
export function report(stats, courseIds = []) {
  const r = stats.round(); if (!r) return;
  pickScore ||= tabs('scoreTabs', tab => {
    const grid = $('score').querySelector('.score-grid'), pane = $(tab === 'stats' ? 'scoreStats' : 'scoreHigh');
    if ($('score').dataset.tab === 'card') $('score').style.setProperty('--pane-h', `${grid.offsetHeight + ($('scoreBest').offsetHeight || 0)}px`);   // the card keeps its height from tab to tab
    $('score').dataset.tab = tab; if (tab !== 'card') pane.scrollTop = 0;
  });
  const s = r.s, c = stats.data.career, holeOf = (k) => { const i = r.holes.reduce((b, h, j) => (h[k] > (r.holes[b]?.[k] ?? 0) ? j : b), 0); return r.holes[i]?.[k] > 0 ? i + 1 : 0; };
  $('scoreStats').innerHTML = `<div class="sl-grid">${LINES.map(l => line(l, s, c)).join('')}</div><div class="sl-legend"><span><i></i>This round</span><span><u></u>Career average</span><span class="sl-count">${s.holes} hole${s.holes > 1 ? 's' : ''} · ${s.throws} throws</span></div>`;
  // best hole: the lowest score to par, the earliest on a tie
  const best = r.scores.reduce((b, v, i) => (v - r.pars[i] < r.scores[b] - r.pars[b] ? i : b), 0), bd = r.scores[best] - r.pars[best];
  const name = r.scores[best] === 1 ? 'Ace' : bd <= -2 ? 'Eagle' : bd === -1 ? 'Birdie' : bd === 0 ? 'Par' : bd === 1 ? 'Bogey' : `+${bd}`;
  const tile = (label, big, unit, sub) => `<div class="hl"><small>${label}</small><b>${big}<em>${unit}</em></b><span>${sub}</span></div>`;
  const next = BADGES.find(b => !stats.data.badges[b.id]);
  $('scoreHigh').innerHTML = `<div class="hl-grid">${tile('Longest drive', s.longDrive ? U.num(s.longDrive) : '—', s.longDrive ? U.getUnits() : '', s.longDrive ? `Hole ${holeOf('longDrive')}${s.longDrive >= c.longDrive ? ' · career best' : ''}` : 'Keep one in bounds')}${tile('Longest putt made', s.longPutt ? U.num(s.longPutt, true) : '—', s.longPutt ? U.getUnits() : '', s.longPutt ? `Hole ${holeOf('longPutt')}${s.longPutt >= c.longPutt ? ' · career best' : ''}` : 'None holed from the circles')}${tile('Best hole', name, '', `Hole ${best + 1} · par ${r.pars[best]}`)}</div>`
    + `<div class="hl-badges"><small>${r.badges.length ? 'Badges earned this round' : 'Next badge'}</small>${r.badges.length ? r.badges.map(id => badgeTile(BADGES.find(b => b.id === id), stats.data, courseIds)).join('') : next ? badgeTile(next, stats.data, courseIds) : '<span class="muted">Every badge earned.</span>'}</div>`;
  $('scoreNew').textContent = r.badges.length || '';
  $('scoreTabs').classList.remove('hidden'); pickScore('card', false);
}

// ---- career sheet ----
export function createCareer({ stats, courses, onPlay, onBack }) {
  const ids = courses.map(c => c.id), courseName = id => courses.find(c => c.id === id)?.name || id;
  const empty = (title, sub, cta = false) => `<div class="empty">${icon('disc')}<b>${title}</b><span>${sub}</span>${cta ? `<button class="primary" id="btnCareerPlay">${icon('play')}<span>Play a round</span></button>` : ''}</div>`;
  const panes = {
    stats(d) {
      const c = d.career; if (!c.holes) return empty('No throws on the card yet', 'Play a round and your fairways, putting and scrambles fill in here, hole by hole.', true);
      const fav = m => Object.entries(c[m]).filter(([k]) => k !== 'putt').sort((a, b) => b[1] - a[1])[0]?.[0];   // everyone's most-thrown throw is the putt
      const rec = (k, v) => `<div class="rec"><span>${k}</span><b>${v}</b></div>`;
      return `<div class="career-stats"><div><div class="sl-grid">${LINES.map(l => line(l, c)).join('')}</div>${mix(c)}</div><div class="recs">${rec('Longest drive', c.longDrive ? U.dist(c.longDrive) : '—')}${rec('Longest putt made', c.longPutt ? U.dist(c.longPutt, true) : '—')}${rec('Aces', c.aces)}${rec('Throw-ins', c.throwIns)}${rec('Birdie streak', c.streak || '—')}${rec('Holes played', c.holes)}${fav('discs') ? rec('Go-to disc', escapeText(discName(fav('discs')))) : ''}${fav('shots') ? rec('Go-to throw', escapeText(THROWS[fav('shots')]?.name || fav('shots'))) : ''}</div></div>`;
    },
    courses(d) {
      return `<div class="career-courses">${courses.map(c => { const by = Object.entries(d.courses[c.id] || {}).sort((a, b) => b[0] - a[0]);
        return `<div class="cc-row${by.length ? '' : ' none'}"><span class="cc-name"><b>${c.name}</b><small>${c.tag}</small></span>${by.length ? by.map(([n, v]) => `<span class="cc-rec"><small>${n} holes · ${v.rounds} round${v.rounds > 1 ? 's' : ''}</small><span><b class="${v.best < 0 ? 'under' : ''}">${toPar(v.best)}</b> best</span><span><b>${toPar(Math.round(v.toPar / v.rounds * 10) / 10)}</b> avg</span></span>`).join('') : '<span class="cc-rec"><small>Not played yet</small></span>'}</div>`; }).join('')}</div>`;
    },
    rounds(d) {
      if (!d.rounds.length) return empty('No rounds finished yet', 'Finish a round and it is filed here with its score and its numbers.', true);
      return `<div class="career-rounds">${d.rounds.map(r => `<div class="rd"><span class="rd-date">${new Date(r.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span><span class="rd-name"><b>${escapeText(courseName(r.course))}</b><small>${r.n} holes · ${r.mode === 'online' || r.mode === 'async' ? 'friends' : r.mode === 'local' ? 'pass & play' : 'solo'}</small></span><span class="rd-nums"><small>${r.s.birdies + r.s.eagles + r.s.aces} birdie${r.s.birdies + r.s.eagles + r.s.aces === 1 ? '' : 's'} · ${rate(pct(r.s.fwHit, r.s.fwN))} fairways · ${rate(pct(r.s.c1xMade, r.s.c1xAtt))} C1X</small></span><span class="rd-score"><small>${r.strokes} throws</small><b class="${r.toPar < 0 ? 'under' : r.toPar > 0 ? 'over' : ''}">${toPar(r.toPar)}</b></span></div>`).join('')}</div>`;
    },
    badges(d) { return `<div class="badge-grid">${[...BADGES].sort((a, b) => !!d.badges[b.id] - !!d.badges[a.id]).map(b => badgeTile(b, d, ids)).join('')}</div>`; },
  };
  let tab = 'stats';
  const draw = () => { $('careerBody').innerHTML = panes[tab](stats.data); $('careerBody').scrollTop = 0; $('careerBody').dataset.tab = tab; const play = $('btnCareerPlay'); if (play) play.onclick = onPlay; };
  const pick = tabs('careerTabs', t => { tab = t; draw(); });
  $('btnCareerBack').onclick = onBack;
  const bestRound = d => { const all = Object.values(d.courses).flatMap(by => Object.entries(by)), nine = all.filter(([n]) => +n >= 9), pool = nine.length ? nine : all; return pool.length ? Math.min(...pool.map(([, v]) => v.best)) : null; };
  return {
    // the hub door's own line: the career in six words
    summary() { const d = stats.data, b = bestRound(d); return d.career.rounds ? `${d.career.rounds} round${d.career.rounds > 1 ? 's' : ''} · best ${toPar(b)}` : d.career.holes ? `${d.career.holes} holes played` : 'Stats & badges'; },
    open(name = '') {
      const d = stats.data, c = d.career, b = bestRound(d), got = Object.keys(d.badges).length, under = c.aces + c.eagles + c.birdies;
      const head = (k, v) => `<div><b>${v}</b><small>${k}</small></div>`;
      $('careerEyebrow').textContent = name && name !== 'You' ? `${name}'s card` : 'Your card';
      $('careerHeads').innerHTML = head('Rounds', c.rounds) + head('Best round', b == null ? '—' : toPar(b)) + head('Birdie rate', rate(pct(under, c.holes))) + head('Longest drive', c.longDrive ? U.dist(c.longDrive) : '—');
      $('careerBadgeCount').textContent = `${got}/${BADGES.length}`;
      pick(tab, false); draw(); show('career');
    },
    close() { hide('career'); },
  };
}
