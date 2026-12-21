// The play group's screens and plates: the Bag screen, the throw card, the caddie's line and "plays like" beside the
// distance. DOM only; the logic is in bag.js, throw-stats.js and shot-planning.js.
import { DISCS, discById } from './physics.js';
import { BAG_SIZE, flightChart, reach } from './bag.js';
import { $, show, hide } from './ui.js';
import { icon } from './icons.js';

// Units: metres unless the settings screen has written 'ft' to localStorage 'chains.units'. Read on use, so a change shows at once.
export const units = () => { try { return localStorage.getItem('chains.units') === 'ft' ? 'ft' : 'm'; } catch { return 'm'; } };
const dist = (m, digits = 0) => units() === 'ft' ? [Math.round(m * 3.2808), 'ft'] : [m.toFixed(digits), 'm'];
const minus = v => String(v).replace('-', '−');

// ---- Bag screen: the whole rack, eight of it in the bag. Each card is the mould's numbers, its flight seen from above
// (the real sim at full power, and dashed at 70%: what it does thrown soft; a left-hander's is the mirror image) and
// one line on when to throw it. Tap to put it in or take it out.
function chartSVG(d, lefty) {
  const line = c => c.pts.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)} ${(-q[1]).toFixed(1)}`).join(''), full = flightChart(d, { lefty }), end = full.pts.at(-1);
  const marks = units() === 'ft' ? [[45.72, 150], [91.44, 300]] : [[50, 50], [100, 100]];
  return `<svg class="bag-chart" viewBox="-27 -122 54 126" aria-hidden="true"><path class="grid" d="${marks.map(m => `M-27 ${-m[0]}h54`).join('')}"/><path class="axis" d="M0 0V-122"/>${marks.map(m => `<text x="-26" y="${-m[0] - 2}">${m[1]}</text>`).join('')}<path class="soft" d="${line(flightChart(d, { lefty, power: .7 }))}"/><path class="line" stroke="${d.color}" d="${line(full)}"/><circle cx="${end[0].toFixed(1)}" cy="${(-end[1]).toFixed(1)}" r="2.8" fill="${d.color}"/></svg>`;
}
export function openBag(current, lefty, onDone) {
  const bag = new Set(current), list = $('bagList');
  const count = () => { $('bagCount').textContent = `${bag.size}/${BAG_SIZE}`; $('bagNote').textContent = bag.size < BAG_SIZE ? `${BAG_SIZE - bag.size} free slot${BAG_SIZE - bag.size > 1 ? 's' : ''}: tap a disc to bag it.` : 'Tap a disc to take it out, then bag another.'; $('bagNote').classList.remove('full'); };
  list.innerHTML = '';
  for (const d of DISCS) {
    const b = document.createElement('button'), [far, unit] = dist(reach(d)); b.className = 'bag-card'; b.dataset.id = d.id;
    const set = () => { const on = bag.has(d.id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', `${d.name}, ${d.type}, speed ${d.speed}, glide ${d.glide}, turn ${d.turn}, fade ${d.fade}. ${on ? 'In your bag' : 'Not in your bag'}`); };
    b.innerHTML = `${chartSVG(d, lefty)}<span class="bag-copy"><small>${d.type} · ${far} ${unit}</small><b><i class="dot" style="background:${d.color}"></i>${d.name}</b><span class="bag-nums">${[['Speed', d.speed], ['Glide', d.glide], ['Turn', minus(d.turn)], ['Fade', d.fade]].map(([k, v]) => `<i><b>${v}</b>${k}</i>`).join('')}</span><em>${d.use}</em></span><span class="bag-in">${icon('check')}</span>`;
    b.onclick = () => {
      if (bag.has(d.id)) { if (bag.size > 1) bag.delete(d.id); }
      else if (bag.size < BAG_SIZE) bag.add(d.id);
      else { const n = $('bagNote'); n.textContent = 'The bag is full: take a disc out first.'; for (const el of [n, b]) { el.classList.remove('full'); void el.offsetWidth; el.classList.add('full'); } return; }   // the card shakes too: the note may be scrolled away
      set(); count();
    };
    set(); list.appendChild(b);
  }
  count();
  $('btnBagDone').onclick = () => { hide('bag'); show('menu'); onDone(DISCS.filter(d => bag.has(d.id)).map(d => d.id)); };
  hide('menu'); show('bag'); list.scrollTop = 0;
}

// ---- The caddie's pick for this lie: a line on the shot plan card, the same line in the disc picker, a tick on its chip.
export function setCaddie(c) {
  const d = c && discById(c.discId);
  $('planCaddie').textContent = c ? `${d.name} · ${c.reason}` : '';
  const tip = $('discCaddie'); if (tip) tip.textContent = c ? `Caddie: ${d.name}. ${c.reason}` : '';
  for (const b of $('discRow').querySelectorAll('button')) b.classList.toggle('caddie', !!c && b.dataset.id === c.discId);
}

// ---- "Plays like" beside the real distance (the strip and the pin's tag), when the hill or the wind move it by 3 m or more.
// ui.css prints the attribute only while aiming, so a flight's live distance never carries it.
export function setPlaysLike(m, real) {
  const on = m != null && Math.abs(m - real) >= 3, text = on ? dist(m).join(' ') : '';
  for (const id of ['dist', 'pinDist']) { const el = $(id); if (on) { if (el.dataset.plays !== text) el.dataset.plays = text; } else if (el.dataset.plays != null) delete el.dataset.plays; }
}

// ---- The throw card: 2.5 s of broadcast numbers once the disc is down. It takes the first of its places (ui.css
// [data-slot]) that covers neither the disc nor the basket (avoid: their points on screen, CSS px) nor the verdict.
let statsTimer = null;
const hits = (r, x, y, pad) => x > r.left - pad && x < r.right + pad && y > r.top - pad && y < r.bottom + pad;
const meets = (r, o) => o.width > 0 && r.left < o.right + 8 && r.right > o.left - 8 && r.top < o.bottom + 8 && r.bottom > o.top - 8;
export function showThrowStats(s, avoid = []) {
  const el = $('throwStats'), d = discById(s.disc), ft = units() === 'ft', [far, du] = dist(s.dist), [apex, au] = dist(s.apex, ft ? 0 : 1);
  const cell = (label, value, unit) => `<span><small>${label}</small><b>${value}<i>${unit}</i></b></span>`;
  el.innerHTML = `<div class="ts-head"><i class="dot" style="background:${d.color}"></i><b>${d.name}</b>${s.shape ? `<em>${s.shape}</em>` : ''}</div><div class="ts-cells">${cell('Speed', Math.round(s.speed * (ft ? 2.2369 : 3.6)), ft ? 'mph' : 'km/h')}${cell('Spin', s.spin, 'rpm')}${cell('Distance', far, du)}${cell('Apex', apex, au)}${cell('Hang', s.hang.toFixed(1), 's')}</div>`;
  const busy = ['toast', 'react', 'obChoice', 'top'].map(id => $(id)).filter(o => o && (o.id !== 'toast' || o.classList.contains('show')) && !o.classList.contains('hidden')).map(o => o.getBoundingClientRect());
  for (const slot of ['top', 'low', 'side', 'top']) {
    el.dataset.slot = slot; const r = el.getBoundingClientRect();
    if (!avoid.some(p => p && hits(r, p[0], p[1], 26)) && !busy.some(o => meets(r, o))) break;
  }
  el.classList.add('show'); clearTimeout(statsTimer); statsTimer = setTimeout(() => el.classList.remove('show'), 2500);
}
export function hideThrowStats() { clearTimeout(statsTimer); $('throwStats').classList.remove('show'); }
