// The hole from above, a small glass panel in the HUD (#minimap): tee at the foot, basket at the head, the fairway line, water,
// the lie, and the aim with its predicted landing (the shot guide's own estimate). A tap grows it and adds the hole's numbers.
// It also draws what other builders' holes may carry: hole.ob (polygons [[x, z], ...]), hole.mandos ([{ x, z, side }]) and
// hole.dropZone ([x, z]). It stands down under the pin's tag or the landing tag (ghost), and outside the aim (ui.css).
import { $ } from './ui.js';
import * as U from './units.js';

const W = 60, H = 100, PAD = 9;   // the art's own box (the panel scales it) and the margin round the hole, in metres
const f = n => n.toFixed(1);
export function createMinimap() {
  const el = $('minimap'), art = $('mmArt'); let key = '', at = null, big = false, dyn = '';
  const grow = on => { big = on; el.classList.toggle('big', on); el.setAttribute('aria-expanded', String(on)); };
  el.onclick = e => { grow(!big); if (e.detail !== 0) el.blur(); };   // a mouse click's focus would swallow the aim keys (input.js ignores them on buttons)
  // world (x, z) to the art: the hole turned so tee to basket runs straight up, fitted to the box
  function fit(h) {
    const a = -Math.PI / 2 - Math.atan2(h.basket[1] - h.tee[1], h.basket[0] - h.tee[0]), c = Math.cos(a), s = Math.sin(a), rot = (x, z) => [x * c - z * s, x * s + z * c];
    const pts = [h.tee, h.basket, ...h.way].map(p => rot(p[0], p[1]));
    for (const p of h.ponds || []) { const [x, y] = rot(p.x, p.z), r = Math.max(p.rx, p.rz); pts.push([x - r, y - r], [x + r, y + r]); }
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), x0 = Math.min(...xs) - PAD, y0 = Math.min(...ys) - PAD, w = Math.max(...xs) + PAD - x0, hh = Math.max(...ys) + PAD - y0, k = Math.min(W / w, H / hh);
    const ox = (W - w * k) / 2 - x0 * k, oy = (H - hh * k) / 2 - y0 * k;
    return { k, deg: a * 180 / Math.PI, pt: (x, z) => { const [u, v] = rot(x, z); return [u * k + ox, v * k + oy]; } };
  }
  function base(h, def) {
    const { k, deg, pt } = at = fit(h), P = p => pt(p[0], p[1]).map(f).join(','), [tx, ty] = pt(h.tee[0], h.tee[1]), [bx, by] = pt(h.basket[0], h.basket[1]);
    let s = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">`;
    for (const poly of h.ob || []) if (poly?.length > 2) s += `<polygon class="mm-ob" points="${poly.map(P).join(' ')}"/>`;
    s += `<polyline class="mm-fair" points="${h.way.map(P).join(' ')}" stroke="${def.grass[0]}" stroke-width="${f(15 * (def.fairwayW || 1) * k)}"/>`;
    for (const p of h.ponds || []) { const [x, y] = pt(p.x, p.z); s += `<ellipse class="mm-water" cx="${f(x)}" cy="${f(y)}" rx="${f(p.rx * k)}" ry="${f(p.rz * k)}" fill="${def.water}" transform="rotate(${f(deg)} ${f(x)} ${f(y)})"/>`; }
    if (h.island?.length > 2) s += `<polygon class="mm-island" points="${h.island.map(P).join(' ')}" fill="${def.grass[0]}"/>`;   // an island green: turf inside the rope (or the pond), out of bounds all round it
    s += `<circle class="mm-c1" cx="${f(bx)}" cy="${f(by)}" r="${f(10 * k)}"/>`;
    if (h.dropZone) { const [x, y] = pt(h.dropZone[0], h.dropZone[1]); s += `<rect class="mm-drop" x="${f(x - 2)}" y="${f(y - 2)}" width="4" height="4"/>`; }
    for (const m of h.mandos || []) { const [x, y] = pt(m.x, m.z), d = m.side === 'left' || m.side < 0 ? -1 : 1; s += `<path class="mm-mando" d="M${f(x)} ${f(y - 3)}v6m${d * .6} -4.6 ${d * 3} 1.6 ${-d * 3} 1.6z"/>`; }   // a post and the side to pass it on
    s += `<line class="mm-aim" id="mmAim"/><circle class="mm-land" id="mmLand" r="2.6"/>`
      + `<rect class="mm-tee" x="${f(tx - 2.2)}" y="${f(ty - 1.3)}" width="4.4" height="2.6" rx=".5"/><circle class="mm-pin" cx="${f(bx)}" cy="${f(by)}" r="2.3"/><circle class="mm-lie" id="mmLie" r="2.1"/></svg>`;
    art.innerHTML = s; dyn = '';
  }
  // The pin's tag and the landing tag move with the camera after the aim settles: four looks a second while aiming is enough.
  setInterval(() => {
    if (el.classList.contains('hidden')) return;
    const phase = document.body.dataset.phase; if (phase !== 'aim' && phase !== 'windup') { if (big) grow(false); return; }
    const r = el.getBoundingClientRect(), over = id => { const t = $(id); if (!t || !(+t.style.opacity > 0)) return false; const q = t.getBoundingClientRect(); return q.right > r.left && q.left < r.right && q.bottom > r.top && q.top < r.bottom; };
    el.classList.toggle('ghost', !big && (over('pin') || over('landTag')));
  }, 250);
  return {
    // hole: course.holes[i]; def: the course (its grass and water colours); lie [x, y, z]; yaw: the aim; land [x, y, z] or null
    update({ hole, idx, def, lie, yaw, land = null, color = '#fff' }) {
      const k2 = `${def.id}:${idx}:${hole.ob?.length || 0}`;
      if (k2 !== key) { key = k2; base(hole, def); $('mmHole').textContent = `Hole ${idx + 1}`; el.classList.remove('hidden'); }
      const [lx, ly] = at.pt(lie[0], lie[2]), [ex, ey] = land ? at.pt(land[0], land[2]) : at.pt(lie[0] + Math.cos(yaw) * 28, lie[2] + Math.sin(yaw) * 28);
      const left = Math.hypot(hole.basket[0] - lie[0], hole.basket[1] - lie[2]), d = [lx, ly, ex, ey].map(f).join(' ') + (land ? 'L' : '') + color + U.getUnits() + f(left);
      if (d === dyn) return; dyn = d;
      const aim = $('mmAim'), dot = $('mmLand'), me = $('mmLie');
      aim.setAttribute('x1', f(lx)); aim.setAttribute('y1', f(ly)); aim.setAttribute('x2', f(ex)); aim.setAttribute('y2', f(ey));
      dot.setAttribute('cx', f(ex)); dot.setAttribute('cy', f(ey)); dot.style.display = land ? '' : 'none';
      me.setAttribute('cx', f(lx)); me.setAttribute('cy', f(ly)); me.setAttribute('fill', color);
      $('mmPar').textContent = `Par ${hole.par} · ${U.dist(hole.len)}`; $('mmFoot').textContent = `${U.dist(left, true)} to the pin`;
    },
    hide() { el.classList.add('hidden'); key = ''; grow(false); },
  };
}
