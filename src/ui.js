// Thin DOM helpers for the HUD and menus.
import { DISCS, THROWS, discById } from './physics.js';
import { flightNumbers } from './bag.js';
import { icon } from './icons.js';
import * as U from './units.js';   // every printed distance goes through it (metres or feet, Settings)

for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML = icon(el.dataset.icon);
// a phone on its side: the aim pill's line rides the swipe hint's plate (ui.css), one legend over the throw chip. The swipe's arrow
// and words share one box (display: contents elsewhere), so when a long throw's words wrap the legend, the arrow stays with them
const hintPlate = document.querySelector('#pad .hint');
if (hintPlate) { const swipe = document.createElement('span'); swipe.className = 'hint-swipe'; swipe.append(...hintPlate.children); hintPlate.append(swipe); hintPlate.insertAdjacentHTML('afterbegin', `<span class="hint-aim">${icon('pan')}Drag to aim</span>`); }
// and the wind strip docks under the score plate there: the plate's box, measured whenever its size or the viewport changes
const plate = document.getElementById('top'), dock = () => { const s = document.documentElement.style; s.setProperty('--plate-x', plate.offsetLeft + 'px'); s.setProperty('--plate-y', plate.offsetTop + plate.offsetHeight + 'px'); s.setProperty('--plate-w', plate.offsetWidth + 'px'); };
if (plate) { new ResizeObserver(dock).observe(plate); addEventListener('resize', dock); }
const pressed = (button, on) => { button.classList.toggle('on', on); button.setAttribute('aria-pressed', String(on)); };
export const escapeText = text => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const $ = id => document.getElementById(id);
const signed = v => { const s = Math.abs(v).toFixed(1); return (v < 0 && s !== '0.0' ? '−' : '+') + s; };   // the sign follows the printed digits: a -.05 cut-off printed -0.05 as "+0.1", none printed -0.01 as "−0.0"
// A double tap on a button that swaps screens lands its second tap on whatever the new screen has there (Leave round →
// Graphics: Desktop on a phone on its side). Suppress just the second tap near
// the original point. A quick tap elsewhere is a deliberate new selection.
let screenVersion = 0;
export const show = id => {
  const el = $(id);
  if (el?.classList.contains('overlay') && el.classList.contains('hidden')) screenVersion++;
  el?.classList.remove('hidden');
};
let lastTap = null;
document.addEventListener('click', e => {
  if (!e.isTrusted || !e.detail || !e.target.closest?.('.overlay, dialog')) return;
  const now = performance.now();
  if (lastTap && lastTap.screen !== screenVersion && now - lastTap.t < 350 &&
      Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 36) {
    e.stopPropagation();
    e.preventDefault();
    return;
  }
  lastTap = { screen: screenVersion, x: e.clientX, y: e.clientY, t: now };
}, true);
export const hide = id => $(id)?.classList.add('hidden');
export function confirmLeave() {
  const dialog = $('leaveDialog');
  if (dialog.open) return Promise.resolve(false);
  return new Promise(resolve => { dialog.returnValue = 'cancel'; dialog.addEventListener('close', () => resolve(dialog.returnValue === 'leave'), { once: true }); dialog.showModal(); });
}
export function onlineError(text = '') { $('onlineError').textContent = text; $('onlineError').classList.toggle('hidden', !text); }
export function onlineNote(text = '') { $('onlineNote').textContent = text; $('onlineNote').classList.toggle('hidden', !text); }
export function setConnecting(id, busy) {
  const b = $(id), label = b.querySelector('span:last-child');
  b.disabled = busy; b.setAttribute('aria-busy', String(busy));
  label.textContent = busy ? 'Connecting…' : id === 'btnCreate' ? 'Create a room' : 'Join';
}

// The gameplay toast lives in the hidden HUD during setup and course changes.
let errorTimer;
export function menuError(message = '') {
  const panel = $('menuError');
  clearTimeout(errorTimer);
  panel.textContent = message;
  panel.hidden = !message;
  if (message) errorTimer = setTimeout(() => { panel.hidden = true; }, 4500);
}

let toastTimer = null;
export function toast(title, sub = '', ms = 1800) {
  $('toast').style.bottom = $('react').style.bottom = ''; $('hud').classList.remove('verdict-right', 'verdict-left');   // verdictAbove's lift and verdictSide's side are for their own verdict only
  $('toastTitle').textContent = title; $('toastSub').textContent = sub;
  $('toast').classList.add('show'); clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), ms);
}
// The landing verdict sits low (bottom 12-16%), where the landing shot usually holds the disc. y: the disc's height in the frame
// (0 top, 1 bottom; null: out of view). Below the middle, the verdict's foot stands 28 px over it instead, the clap over that,
// but never so high the clap meets the score plate (r4 QA on a phone on its side: a disc 45% down lifted "NICE SHOT!" and
// its clapping hands into the plate).
// The clap always stands on the verdict's own height (a fixed 92 px under a two-line verdict overlapped it); upright, with the
// verdict unlifted, under it instead, in the swipe controls' empty place: over it, it sat on the feet of the athlete the reaction
// shot centres (QA on a 360 x 640 phone).
export function verdictAbove(y) {
  const t = $('toast'), r = $('react'), room = innerHeight - $('top').getBoundingClientRect().bottom - 8 - t.offsetHeight - 8 - r.offsetHeight;
  let b = parseFloat(getComputedStyle(t).bottom); const lift = y != null && y >= .5; if (lift) b = Math.max(b, Math.min(innerHeight * (1 - y) + 28, room));
  const under = b - r.offsetHeight - 6; t.style.bottom = `${b}px`; r.style.bottom = `${!lift && innerWidth < innerHeight && under >= 4 ? under : b + t.offsetHeight + 8}px`;
}
// A held landing shot with the athlete in it stands the verdict on the other side (ui.css): the right third of a wide frame
// when he is on the left (a putt's mirrored rig), the left two thirds of an upright one when he is on the right (the rig's own
// putt frame, where the wide centred verdict sat on his chest). x: his centre across the frame, 0-1, or null.
export function verdictSide(x) { $('hud').classList.toggle('verdict-right', x != null && x < .5); $('hud').classList.toggle('verdict-left', x != null && x >= .5); }
export function heroSide(x) { $('hud').classList.toggle('hero-left', x < .45); }   // an aim spot that stands the athlete left of centre (a trunk on his side): pass & play's call takes the right (ui.css)
export function fade(on) { $('fade').classList.toggle('on', on); }
// Out of bounds, your own throw: DGM's two pills under the verdict. onRethrow replays from the lie it left, onDrop plays from
// where it went out (as does a tap anywhere else, main.js skipBeat); both +1. The verdict (and its womp) step up clear of them,
// wherever verdictAbove stood it. obChoice(null) hides them, and the verdict held 6 s for the choice with them, so it never
// lingers over the next aim.
export function obChoice(onRethrow, onDrop = null) {
  const el = $('obChoice'), was = !el.classList.contains('hidden');
  el.classList.toggle('hidden', !onRethrow); $('btnRethrow').onclick = onRethrow; $('btnObDrop').onclick = onDrop;
  if (onRethrow) { const lift = $('toast').getBoundingClientRect().bottom - el.getBoundingClientRect().top + 16; if (lift > 0) for (const id of ['toast', 'react']) $(id).style.bottom = `${parseFloat(getComputedStyle($(id)).bottom) + lift}px`;
    $('react').style.bottom = `${parseFloat(getComputedStyle($('toast')).bottom) + $('toast').offsetHeight + 8}px`; }   // the womp over the verdict: the pills hold the place under it
  else if (was) { clearTimeout(toastTimer); $('toast').classList.remove('show'); }
}

export function setPower(p) { const value = Math.max(0, Math.min(1, p)).toFixed(3); if ($('power').style.getPropertyValue('--p') !== value) $('power').style.setProperty('--p', value); const label = p > 0 ? `${Math.round(p * 100)}%` : 'POWER'; if ($('powerLabel').textContent !== label) $('powerLabel').textContent = label; }
export function gestureTrace(trace) {
  const svg = $('gestureTrace');
  document.body.classList.toggle('stroking', !!trace);
  svg.classList.toggle('active', !!trace); if (!trace) return;
  svg.classList.toggle('invalid', !trace.valid);
  if (trace.axis) {
    const rail = svg.querySelector('.trace-scale'), [x, y] = trace.points[0], w = trace.length;
    const deg = Math.atan2(trace.axis[1], trace.axis[0]) * 180 / Math.PI;
    rail.setAttribute('transform', `translate(${x} ${y}) rotate(${deg})`);
    rail.querySelector('line').setAttribute('x2', w);
    rail.querySelector('path').setAttribute('d', `M${w*.25} -4v8 M${w*.5} -7v14 M${w*.75} -4v8 M${w-6} -9l7 9 -7 9`);
  }
  const points = trace.points.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ');
  for (const l of svg.querySelectorAll('polyline')) l.setAttribute('points', points);
  for (const [cls, p] of [['trace-start', trace.points[0]], ['trace-end', trace.points.at(-1)]]) { const c = svg.querySelector('.' + cls); c.setAttribute('cx', p[0]); c.setAttribute('cy', p[1]); }
}
let lastHintType = null;
export function setHint(throwType, sub) {
  const t = THROWS[throwType];
  const angles = { backhand: 0, backhand_io: 0, backhand_oi: 0, forehand: 180, forehand_io: 180, forehand_oi: 180, blade: 135, tomahawk: 90, scoober: -135, hammer: 45, putt: -90 };
  if (lastHintType !== throwType) { $('hintArrow').style.transform = `rotate(${angles[throwType]}deg)`; lastHintType = throwType; }
  $('pad').classList.remove('bad'); const hint = `${t.hint[0].toUpperCase()}${t.hint.slice(1).replace(/ [←→↑↓↖↗↘↙]/, '')} to throw`; if ($('hintText').textContent !== hint) $('hintText').textContent = hint;   // no arrow glyph: the mint arrow beside it already points the way
  if (sub !== undefined && $('hintSub').textContent !== sub) $('hintSub').textContent = sub;
}
// The verdict over the result: clapping hands for a good throw, a drooping "womp womp" for a bad one.
export function react(kind) {
  const el = $('react'); if (!el) return;
  el.className = ''; void el.offsetWidth;
  el.innerHTML = kind === 'good' ? '<span>👏</span>' : [...'WOMP WOMP'].map((c, i) => c === ' ' ? '<b></b>' : `<i style="--i:${i}">${c}</i>`).join('');
  el.className = kind;
}
// DGM grades every release over its ring ("-1.3°, Perfect Throw"). Ours names the swipe's power, the pull a shaky stroke put
// on the line (main.js onGesture) and a grade, so a throw that drifted off line says why.
let releaseTimer = null;
export function releaseTag(power, wobble, pull) {
  const el = $('releaseTag'), grade = wobble < .15 ? 'perfect' : wobble < .4 ? 'good' : 'wobbly';
  el.textContent = `${Math.round(power * 100)}% · ${signed(pull)}° · ${grade} release`;
  el.className = 'show ' + grade; clearTimeout(releaseTimer); releaseTimer = setTimeout(() => { el.className = grade; }, 1700);
}
export function badSwipe(throwType) { const p = $('pad'); p.classList.remove('bad'); void p.offsetWidth; p.classList.add('bad'); $('hintSub').textContent = `Wrong way — ${THROWS[throwType].hint}`; }   // the swipe's own words (main.js onGesture); the throw chip names the throw, and "Wrong direction — Backhand IO: …" ran past an upright pad
export function setHud({ hole, par, len, dist, holed, playerName, throwNo, toPar, windText, windDeg, circle, elev }) {
  if (toPar !== undefined) $('toPar').textContent = toPar === 0 ? 'E' : toPar > 0 ? `+${toPar}` : `−${-toPar}`;
  if (elev !== undefined) $('elevText').textContent = U.rise(elev);
  if (hole !== undefined) $('holeLabel').textContent = `HOLE ${hole}`;
  if (par !== undefined) $('holePar').textContent = `Par ${par} · ${U.dist(len)}`;
  if (dist !== undefined) { const label = holed ? 'In the basket' : `${U.dist(dist, true)}${circle ? ' · C1' : ''}`; if ($('dist').textContent !== label) { $('dist').textContent = label; $('dist').setAttribute('aria-label', holed ? label : `${label} to basket`); } const pin = U.dist(dist); if ($('pinDist').textContent !== pin) $('pinDist').textContent = pin; }
  if (playerName !== undefined) $('playerName').textContent = playerName;
  if (throwNo !== undefined) $('throwLabel').textContent = throwNo;
  if (windText !== undefined) $('windText').textContent = windText;
  if (windDeg !== undefined) $('windArrow').style.transform = `rotate(${windDeg}deg)`;
}
// Target tag: the dot at the stem's foot lands on (x, y) in CSS px; written only when it moves, so a still aim frame costs nothing.
// The aiming estimate (null hides it: putts, the circle and the swipe itself) and the power mark (null hides it).
export function setShotPlan(plan, suggested = null) {
  $('shotPlan').classList.toggle('off', !plan); $('power').classList.toggle('suggesting', suggested != null);
  if (suggested != null) $('power').style.setProperty('--suggested', suggested);
  if (!plan) return;
  const { range, left, surface, danger, power } = plan;
  $('planLabel').textContent = `SUGGESTED · ${Math.round(power * 100)}% POWER`;
  $('planRange').textContent = `${U.dist(range, true)} · ${U.dist(left, true)} ${danger ? 'after drop' : 'left'}`;
  $('planSurface').textContent = `${surface} · tree-free estimate`;
  $('shotPlan').classList.toggle('danger', danger);
  $('shotPlan').title = 'Estimated flight with current wind and terrain. Tree collisions can change the landing.';
}

let pinAt = '', band = null;
// The top corners' plates (score and wind, sound and tools), read once per viewport: an uphill pin's tag rose under the score
// plate (r4 QA, a phone on its side, a chase past the treeline), so it bows out over the ~20 px it would share with them.
const topBand = () => { const k = innerWidth + 'x' + innerHeight; if (band?.k !== k) { const a = $('top').getBoundingClientRect(), b = $('utilities').getBoundingClientRect(), c = $('conditions').getBoundingClientRect(), up = c.width && c.top < innerHeight / 2, left = c.right < innerWidth / 2;
  band = a.width ? { k, l: a.right + 6, yl: Math.max(a.bottom, up && left ? c.bottom : 0) + 4, r: Math.min(b.left, up && !left ? c.left : 1e4) - 6, yr: Math.max(b.bottom, up && !left ? c.bottom : 0) + 4 } : null; } return band; };
// The waiting line ("Ricky · Forehand, Midrange") is a plate too while a bot winds up: on a phone on its side it stands beside
// the score plate, where a far pin's tag rose into its end (r4 playtest). Read once per text and viewport.
let waitBox = null;
const waitBand = () => { const el = $('waiting'), k = el.classList.contains('hidden') ? '' : innerWidth + 'x' + innerHeight + el.textContent; if (waitBox?.k !== k) { const r = k && el.getBoundingClientRect(); waitBox = { k, r: r?.width ? r : null }; } return waitBox.r; };
export function placePin(x, y, alpha) {
  const t = alpha > .01 && topBand(), w = alpha > .01 && !/^(intro|release|flight)$/.test(document.body.dataset.phase) && waitBand();   // the HUD is out in the flyover, the line fades once the disc is away
  const under = Math.max((x - 45 < t?.l ? t.yl : 0) || (x + 45 > t?.r ? t.yr : 0), w && x + 45 > w.left && x - 45 < w.right ? w.bottom + 4 : 0);   // the tag stands ~52 px over its foot, ~90 wide
  if (under) alpha *= Math.max(0, Math.min(1, (y - 52 - under) / 20));
  const key = alpha > .01 ? `${x.toFixed(1)} ${y.toFixed(1)} ${alpha.toFixed(2)}` : '';
  if (key === pinAt) return; pinAt = key;
  const el = $('pin'); el.style.opacity = key ? alpha.toFixed(2) : '0';
  if (key) el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, calc(-100% + 2.5px))`;
}
// DGM's "To Throw 61m": the planned landing's distance on a stem hung from the reticle at (x, y) CSS px. Phones fold the top-left
// suggestion card into it while it shows (ui.css #hud.land-tag). Written only when it changes.
let landAt = '';
export function placeLandTag(x, y, on, est = null) {
  const key = on && est ? `${x.toFixed(1)} ${y.toFixed(1)} ${est.range.toFixed(1)} ${est.left.toFixed(1)} ${est.surface} ${U.getUnits()}` : '';
  if (key === landAt) return; landAt = key;
  const el = $('landTag'); el.style.opacity = key ? '1' : '0'; $('hud').classList.toggle('land-tag', !!key);
  if (!key) return;
  el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, 0)`;
  $('landDist').textContent = U.dist(est.range, true);
  $('landLeft').textContent = est.danger ? est.surface : est.surface === 'Chains' ? 'in the chains' : `${U.dist(est.left, true)} left${est.surface === 'Rough' ? ' · rough' : ''}`;
  el.classList.toggle('danger', !!est.danger);
}
const equipmentPickers = { throwRow: 'btnThrowPicker', discRow: 'btnDiscPicker' };
let openEquipment = null;
function closeUtilities(returnFocus = false) {
  const wasOpen = $('btnUtilities').getAttribute('aria-expanded') === 'true';
  $('sideBtns').classList.add('hidden'); $('btnUtilities').setAttribute('aria-expanded', 'false');
  if (returnFocus && wasOpen) $('btnUtilities').focus();
}
// Focus moves into and back out of the menus only for the keyboard (a click has e.detail >= 1): a mouse user's focus left on a
// HUD button would swallow Space, the aim keys and the shortcuts, which input.js ignores on buttons.
$('btnUtilities').onclick = e => {
  const wasOpen = $('btnUtilities').getAttribute('aria-expanded') === 'true'; closeUtilities(); closeEquipment();
  if (!wasOpen) { $('sideBtns').classList.remove('hidden'); $('btnUtilities').setAttribute('aria-expanded', 'true'); if (e.detail === 0) $('btnTarget').focus(); }
  if (e.detail !== 0) $('btnUtilities').blur();
};
$('sideBtns').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { closeUtilities(e.detail === 0 && b.id !== 'btnMenu'); if (e.detail !== 0) b.blur(); } });
$('sideBtns').addEventListener('keydown', e => {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
  e.preventDefault(); const buttons = [...$('sideBtns').querySelectorAll('button')].filter(b => !b.disabled && b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden'), i = buttons.indexOf(document.activeElement);
  const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowUp' ? -2 : e.key === 'ArrowDown' ? 2 : 1;
  buttons[e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : (i + step + buttons.length) % buttons.length]?.focus();
});
function closeEquipment(returnFocus = false) {
  const previous = openEquipment; openEquipment = null;
  for (const [row, button] of Object.entries(equipmentPickers)) { $(row).classList.add('hidden'); $(button).setAttribute('aria-expanded', 'false'); }
  $('hud').classList.remove('equipment-open');
  if (returnFocus && previous) $(equipmentPickers[previous]).focus();
}
for (const [row, button] of Object.entries(equipmentPickers)) {
  $(button).onclick = e => {
    const wasOpen = openEquipment === row; closeEquipment(); closeUtilities();
    if (e.detail !== 0) $(button).blur();
    if (wasOpen) return;
    openEquipment = row; $(row).classList.remove('hidden'); $(button).setAttribute('aria-expanded', 'true'); $('hud').classList.add('equipment-open');
    if (e.detail === 0) ($(row).querySelector('.on') || $(row).querySelector('button'))?.focus();
  };
  $(row).onkeydown = e => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault(); const buttons = [...$(row).querySelectorAll('button')], i = buttons.indexOf(document.activeElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (openEquipment) { e.preventDefault(); closeEquipment(true); } else if ($('btnUtilities').getAttribute('aria-expanded') === 'true') { e.preventDefault(); closeUtilities(true); } } });
document.addEventListener('pointerdown', e => { if (openEquipment && !$('controls').contains(e.target)) closeEquipment(); if (!$('utilities').contains(e.target)) closeUtilities(); });
export function setResultMode(on) { document.body.classList.toggle('result-mode', on); if (on) { closeEquipment(); closeUtilities(); } }
export function buildThrowButtons(onPick) {
  const row = $('throwRow'); row.innerHTML = '';
  for (const [id, t] of Object.entries(THROWS)) { const b = document.createElement('button'); b.dataset.id = id; b.innerHTML = `${icon(id)}<span>${t.name}</span>`; b.title = `${t.name}: ${t.hint}`; b.onclick = e => { onPick(id); closeEquipment(e.detail === 0); if (e.detail !== 0) b.blur(); }; row.appendChild(b); }
}
// The bag's eight (bag.js), fast to slow, two rows of four over the disc chip: one tap opens, one picks. Under them the
// picked disc's class and what it is for, and the caddie's line (play-ui.js setCaddie, which also ticks its chip).
export function buildDiscChips(onPick, bag = DISCS.map(d => d.id)) {
  const row = $('discRow'); row.innerHTML = '';
  for (const d of bag.map(discById)) { const b = document.createElement('button'); b.dataset.id = d.id; b.title = `${d.name}: ${d.type}, ${flightNumbers(d)}`; b.innerHTML = `<i class="dot" style="background:${d.color}"></i><b>${d.name}</b><span class="muted">${flightNumbers(d)}</span>`; b.onclick = e => { onPick(d.id); closeEquipment(e.detail === 0); if (e.detail !== 0) b.blur(); }; row.appendChild(b); }
  row.insertAdjacentHTML('beforeend', '<p id="discInfo"><b></b><span></span><em id="discCaddie"></em></p>');
}
export function selectThrow(id) { for (const b of $('throwRow').children) pressed(b, b.dataset.id === id); setHint(id); $('currentThrow').textContent = THROWS[id].name; $('currentThrowIcon').innerHTML = icon(id); $('btnThrowPicker').setAttribute('aria-label', `Choose throw, current: ${THROWS[id].name}`); }
// The chip always shows the disc in hand with its four numbers (speed | glide | turn | fade) where "Disc" stood.
export function selectDisc(id) { const d = discById(id); for (const b of $('discRow').querySelectorAll('button')) pressed(b, b.dataset.id === id); $('currentDisc').textContent = d.name; $('currentDisc').previousElementSibling.textContent = flightNumbers(d); $('currentDiscDot').style.background = d.color; $('btnDiscPicker').setAttribute('aria-label', `Choose disc, current: ${d.name}, ${d.type}, ${flightNumbers(d)}`); const info = $('discInfo'); if (info) { info.children[0].textContent = `${d.name} · ${d.type}`; info.children[1].textContent = d.use; } }
export function setControlsEnabled(on) { if (!on) closeEquipment(); $('hud').classList.toggle('spectating', !on); $('controls').style.opacity = on ? 1 : 0; for (const b of $('controls').querySelectorAll('button')) b.disabled = !on; $('pad').classList.toggle('idle', !on); }
export function setSoundMuted(muted) { for (const b of document.querySelectorAll('.sound-toggle')) { b.classList.toggle('muted-sound', muted); b.setAttribute('aria-pressed', String(muted)); b.title = muted ? 'Unmute sound' : 'Mute sound'; b.setAttribute('aria-label', b.title); } }
export function waiting(text) { if (text) { $('waiting').textContent = text; show('waiting'); } else hide('waiting'); }
export function setSeg(id, v) { for (const b of $(id).children) pressed(b, b.dataset.v === String(v)); }
export function seg(id, onChange) { const el = $(id); for (const b of el.children) { pressed(b, b.classList.contains('on')); b.onclick = () => { for (const c of el.children) pressed(c, c === b); onChange(b.dataset.v); }; } return el.querySelector('.on').dataset.v; }

// ---- hub menu: course cards with a mini map, locker room editor ----
export function courseMapSVG(def, holes) {
  const pts = holes.flatMap(h => [h.tee, h.basket, ...h.way]);
  const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]), m = 14;
  const x0 = Math.min(...xs) - m, z0 = Math.min(...zs) - m, w = Math.max(...xs) - x0 + m, hh = Math.max(...zs) - z0 + m;
  let s = `<svg viewBox="${x0} ${z0} ${w} ${hh}" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg"><rect x="${x0}" y="${z0}" width="${w}" height="${hh}" fill="${def.grass[2]}"/>`;
  for (const h of holes) {
    s += `<polyline points="${h.way.map(p => p.join(',')).join(' ')}" fill="none" stroke="${def.grass[0]}" stroke-width="20" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>`;
    for (const p of h.ponds) s += `<ellipse cx="${p.x}" cy="${p.z}" rx="${p.rx}" ry="${p.rz}" fill="${def.water}" opacity="0.95"/>`;
  }
  for (const h of holes) s += `<rect x="${h.tee[0] - 2.5}" y="${h.tee[1] - 2.5}" width="5" height="5" fill="#fff"/><circle cx="${h.basket[0]}" cy="${h.basket[1]}" r="3" fill="#ffd23f" stroke="#1a1a1a" stroke-width="0.8"/>`;
  return s + '</svg>';
}
export const courseStats = holes => ({ par: holes.reduce((a, h) => a + h.par, 0), len: Math.round(holes.reduce((a, h) => a + h.len, 0)) });
// A course card is its destination art, the numbers a player picks by (par, length, holes, what the course asks of a throw) and
// the card's own header strip, hole by hole: number, par, length, a drop on the holes with water. bestFor(id): "Best −2", or ''.
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
export function renderCourseCards(courses, layouts, selectedId, onPick, imgFor, bestFor = null) {
  const list = $('courseList'); list.innerHTML = '';
  courses.forEach((c, i) => {
    const hs = layouts[i], st = courseStats(hs), b = document.createElement('button'); b.className = 'ccard course-card' + (c.id === selectedId ? ' on' : '');
    const img = imgFor?.(c.id), wet = hs.filter(h => h.ponds.length).length, bends = Object.keys(c.dog || {}).length, best = bestFor?.(c.id);
    const traits = [wet ? `Water on ${wet}` : 'No water', bends ? plural(bends, 'dogleg') : 'Straight holes', c.wind >= 1.8 ? 'Strong wind' : c.wind > 1 ? 'Some wind' : 'Light wind'];
    pressed(b, c.id === selectedId);
    b.innerHTML = `<div class="cmap">${img ? `<img src="${img}" alt="">` : courseMapSVG(c, hs)}</div><div class="cinfo"><span class="eyebrow">${c.tag}</span><b>${c.name}</b><span class="cc-nums"><span>Par <b>${st.par}</b></span><span><b>${U.num(st.len)}</b> ${U.getUnits()}</span><span><b>${hs.length}</b> holes</span>${best ? `<span class="cc-best">${escapeText(best)}</span>` : ''}</span><span class="muted">${traits.join(' · ')}</span>`
      + `<span class="cc-strip" aria-hidden="true">${hs.map((h, j) => `<i${h.ponds.length ? ' class="wet"' : ''}><em>${j + 1}</em><b>${h.par}</b><small>${U.num(h.len)}</small></i>`).join('')}</span></div><span class="chev">${icon(c.id === selectedId ? 'check' : 'chevron')}</span>`;
    b.onclick = () => onPick(c.id); list.appendChild(b);
  });
}
// Tab strips (the round report, the career sheet): role=tab buttons with data-tab; arrow keys move, onPick(tab) draws the pane.
export function tabs(id, onPick) {
  const el = $(id), list = [...el.querySelectorAll('[data-tab]')];
  const pick = (tab, tell = true) => { for (const b of list) { const on = b.dataset.tab === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; } if (tell) onPick(tab); };
  for (const b of list) { b.onclick = () => pick(b.dataset.tab);
    b.onkeydown = e => { if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return; e.preventDefault(); const i = list.indexOf(b), next = e.key === 'Home' ? list[0] : e.key === 'End' ? list.at(-1) : list[(i + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length]; next.click(); next.focus(); }; }
  return pick;
}
export function setHub({ name, jersey, course, holes, img, career, settings }) {
  if (name !== undefined) $('hubName').textContent = name;
  if (jersey) $('hubSwatch').style.background = `linear-gradient(160deg, ${jersey}, ${jersey} 60%, rgba(0,0,0,0.35))`;
  if (course) { const st = courseStats(holes); $('hubCourse').textContent = course.name; $('hubCourseSub').textContent = `Par ${st.par} · ${U.dist(st.len)} · ${course.tag.toLowerCase()}`; $('hubMap').innerHTML = img ? `<img src="${img}" alt="">` : courseMapSVG(course, holes); }
  if (career !== undefined) $('hubCareerSub').textContent = career;   // the two doors' own lines: what is behind each, said in its current state
  if (settings !== undefined) $('hubSettingsSub').textContent = settings;
}
const AV_LABELS = { figure: 'Figure', skin: 'Skin tone', hair: 'Hair shape', hairColor: 'Hair colour', headwear: 'Headwear', headwearColor: 'Headwear colour', jersey: 'Shirt', jerseyStyle: 'Shirt style', accent: 'Trim', number: 'Number', shorts: 'Shorts', socks: 'Socks', shoes: 'Shoes', wristband: 'Wristband', build: 'Build', height: 'Height', shades: 'Shades', eyes: 'Eyes', eyeColor: 'Eye colour', brows: 'Brows', nose: 'Nose', mouth: 'Mouth', facialHair: 'Facial hair', glasses: 'Glasses', hand: 'Throwing hand' };
const AV_GROUPS = { face: ['eyeColor', 'facialHair', 'glasses'], hair: ['hair', 'hairColor', 'headwear', 'headwearColor'], outfit: ['jersey', 'jerseyStyle', 'accent', 'number', 'shorts', 'socks', 'shoes', 'wristband'], body: ['figure', 'skin', 'build', 'height', 'hand'] };
let lockerCategory = 'face', faceCategory = 'eyeColor';
// Small visual choice cards echo the decal vocabulary. The live 3D figure is the authority.
function faceChoice(key, value, index) {
  const n = index % 4;
  const eye = n === 2 ? '<path d="M12 23q4-7 8 0m10 0q4-7 8 0"/>' : `<ellipse cx="16" cy="22" rx="${n === 3 ? 4 : 2.5}" ry="${n === 1 ? 5 : 3}" fill="currentColor"/><ellipse cx="34" cy="22" rx="${n === 3 ? 4 : 2.5}" ry="${n === 1 ? 5 : 3}" fill="currentColor"/>`;
  const parts = {
    eyes: eye,
    brows: `<path d="M11 ${n === 2 ? 21 : 18}q5 ${n === 2 ? -7 : n === 0 ? -3 : 0} 10 0m8 0q5 ${n === 2 ? -7 : n === 0 ? -3 : 0} 10 0" stroke-width="${n === 3 ? 4 : 2.5}"/>`,
    nose: n === 0 ? '<circle cx="25" cy="25" r="3" fill="currentColor"/>' : n === 2 ? '<path d="m27 17-6 13h8"/>' : `<ellipse cx="25" cy="25" rx="${n === 1 ? 5 : 7}" ry="5"/>`,
    mouth: n === 3 ? '<ellipse cx="25" cy="28" rx="5" ry="7"/>' : `<path d="M15 25q10 ${n === 2 ? 0 : n === 1 ? 15 : 9} 20 0${n === 1 ? 'z' : ''}"/>`,
    facialHair: ['<path d="m15 15 20 20m0-20L15 35" opacity=".4"/>', '<path d="M14 24q11 14 22 0" stroke-dasharray="2 3"/>', '<path d="M20 30q5 8 10 0v-6h-10z" fill="currentColor"/>', '<path d="M15 22q10-6 20 0-10 4-20 0z" fill="currentColor"/>', '<path d="M12 18q1 18 13 18t13-18q-6 8-13 6-7 2-13-6z" fill="currentColor"/>'][index],
    glasses: n === 0 ? '<path d="m15 15 20 20m0-20L15 35" opacity=".4"/>' : `<${n === 1 ? 'circle cx="15" cy="24" r="8"' : 'rect x="7" y="17" width="16" height="13" rx="3"'}/><${n === 1 ? 'circle cx="35" cy="24" r="8"' : 'rect x="27" y="17" width="16" height="13" rx="3"'}/><path d="M23 22h4"/>`
  };
  return `<svg class="face-choice" viewBox="0 0 50 44" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${parts[key] || ''}</svg><span>${escapeText(value[0].toUpperCase() + value.slice(1))}</span>`;
}
export function renderLocker(avatar, opts, onChange) {
  const box = $('avOpts'); box.innerHTML = ''; $('avName').value = avatar.name;
  $('avName').oninput = e => onChange('name', e.target.value);
  const tabs = document.createElement('div'); tabs.className = 'locker-tabs'; tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Appearance categories');
  const content = document.createElement('div'); content.id = 'lockerParts'; content.className = 'locker-parts'; content.setAttribute('role', 'tabpanel');
  box.append(tabs, content);
  const row = (key, inner) => { const d = document.createElement('div'); d.className = 'opt'; d.innerHTML = `<span>${AV_LABELS[key]}</span>`; d.appendChild(inner); content.appendChild(d); };
  function draw() {
    content.innerHTML = ''; content.setAttribute('aria-labelledby', `locker-tab-${lockerCategory}`);
    for (const b of tabs.children) { const selected = b.dataset.category === lockerCategory; b.classList.toggle('on', selected); b.setAttribute('aria-selected', String(selected)); b.tabIndex = selected ? 0 : -1; }
    let keys = AV_GROUPS[lockerCategory].filter(k => k !== 'facialHair' || avatar.figure !== 'female');   // the female figure has no beard zones
    if (lockerCategory === 'face' && !keys.includes(faceCategory)) faceCategory = keys[0];
    if (lockerCategory === 'face') {
      const parts = document.createElement('div'); parts.className = 'face-tabs'; parts.setAttribute('role', 'group'); parts.setAttribute('aria-label', 'Face parts');
      keys.filter(k => opts[k]).forEach(k => { const b = document.createElement('button'); b.textContent = AV_LABELS[k]; pressed(b, faceCategory === k); b.onclick = () => { faceCategory = k; draw(); }; parts.append(b); });
      content.append(parts); keys = [faceCategory];
    }
    for (const key of keys) {
      if (key === 'number') { const inp = document.createElement('input'); inp.type = 'number'; inp.setAttribute('aria-label', 'Jersey number'); inp.min = 0; inp.max = 99; inp.value = avatar.number; inp.oninput = e => { avatar.number = Math.max(0, Math.min(99, +e.target.value || 0)); onChange('number', avatar.number); }; row(key, inp); continue; }
      const vals = opts[key]; if (!vals?.length) continue;
      const colors = typeof vals[0] === 'string' && vals[0][0] === '#';
      const wrap = document.createElement('div'); wrap.className = colors ? 'sw-row' : 'choice-grid'; wrap.setAttribute('role', 'group'); wrap.setAttribute('aria-label', AV_LABELS[key]);
      vals.forEach((v, index) => {
        const b = document.createElement('button'); pressed(b, avatar[key] === v);
        const label = `${AV_LABELS[key]}: ${v}`; b.title = label; b.setAttribute('aria-label', label);
        if (colors) b.style.setProperty('--swatch', v);
        else if (['eyes', 'brows', 'nose', 'mouth', 'glasses', 'facialHair'].includes(key)) b.innerHTML = faceChoice(key, v, index);
        else b.textContent = v[0].toUpperCase() + v.slice(1);
        b.onclick = () => { for (const c of wrap.children) pressed(c, c === b); avatar[key] = v; onChange(key, v); };
        wrap.appendChild(b);
      });
      row(key, wrap);
    }
  }
  for (const [category, title] of Object.entries({ face: 'Face', hair: 'Hair', outfit: 'Outfit', body: 'Body' })) {
    const b = document.createElement('button'); b.id = `locker-tab-${category}`; b.dataset.category = category; b.textContent = title; b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', 'lockerParts'); b.onclick = () => { lockerCategory = category; draw(); }; tabs.append(b);
    b.onkeydown = e => { if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return; e.preventDefault(); const list = [...tabs.children], i = list.indexOf(b); const next = e.key === 'Home' ? list[0] : e.key === 'End' ? list.at(-1) : list[(i + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length]; next.click(); next.focus(); };
  }
  draw();
}

export const scoreName = (strokes, par) => {
  if (strokes === 1) return 'ACE!'; const d = strokes - par;
  return d <= -3 ? 'Albatross!' : d === -2 ? 'Eagle!' : d === -1 ? 'Birdie!' : d === 0 ? 'Par' : d === 1 ? 'Bogey' : d === 2 ? 'Double bogey' : d === 3 ? 'Triple bogey' : `+${d}`;
};
export function renderScorecard({ players, holes, holeIdx, final, isHost, online, best = null }) {
  const played = holes.slice(0, holeIdx + 1);
  const fmt = v => v === 0 ? 'E' : v > 0 ? `+${v}` : String(v);
  $('scoreBest').classList.toggle('hidden', !best);
  if (best) $('scoreBest').textContent = !best.isNew ? `Personal best here: ${fmt(best.prev)}` : best.prev == null ? `Your first round here: ${fmt(best.toPar)}` : `New personal best: ${fmt(best.toPar)} (was ${fmt(best.prev)})`;
  const totals = players.map(p => { let s = 0, par = 0; played.forEach((h, i) => { if (p.scores[i] != null) { s += p.scores[i]; par += h.par; } }); return { p, s, toPar: s - par }; });
  const sorted = [...totals].sort((a, b) => a.toPar - b.toPar);
  $('scoreTitle').textContent = final ? 'Final results' : `Hole ${holeIdx + 1} complete`;
  $('scoreStand').innerHTML = '';   // standings live in the grid now: rows are ranked, to-par sits in the total column
  let html = `<tr><th class="key">Hole<div class="muted">Par</div></th>${holes.map((h, i) => `<th${i === holeIdx ? ' class="cur"' : ''}>${i + 1}<div class="muted">${h.par}</div></th>`).join('')}<th>Tot</th></tr>`;   // the row names the header's two lines once, so each column prints just its numbers, big
  sorted.forEach((t, i) => { html += `<tr><td class="name"><span class="rank">${final && i === 0 ? icon('trophy') : String(i + 1).padStart(2, '0')}</span><i class="dot" style="background:${escapeText(t.p.color)}"></i>${escapeText(t.p.name)}</td>${holes.map((h, j) => { const s = t.p.scores[j], cur = j === holeIdx; return s == null ? `<td class="blank${cur ? ' cur' : ''}"><i></i></td>` : `<td class="s${Math.max(-3, Math.min(4, s - h.par))}${cur ? ' cur' : ''}"><span class="mk${cur ? ' badge' : ''}">${s}</span></td>`; }).join('')}<td class="tot">${t.s}<small class="${t.toPar < 0 ? 'under' : t.toPar > 0 ? 'over' : 'even'}">${fmt(t.toPar)}</small></td></tr>`; });
  $('scoreTable').innerHTML = html;
  $('btnScoreNext').innerHTML = `${final ? 'Play again' : 'Next hole'}${icon('arrow')}`;
  const hostOk = !online || isHost;
  $('btnScoreNext').classList.toggle('hidden', !hostOk); $('scoreWait').classList.toggle('hidden', hostOk);
  $('scoreTabs').classList.add('hidden'); $('score').dataset.tab = 'card';   // the card alone until career.js's report() says this round has stat lines
  hide('hud'); show('score');   // the card replaces the live HUD instead of stacking on it
}
