// The settings sheet (#settings): graphics, units, audio, controls, accessibility and data, from the clubhouse or the round's
// own menu. What it owns is kept here in localStorage (chains.units via units.js, chains.volume, chains.motion, chains.hudText);
// what the game already owned (graphics quality, turn order, mute, the throwing hand) goes back to main.js through `on`.
// #qualSeg and #orderSeg are wired in main.js as before: only their place on the page changed.
import { $, seg, setSeg, show, hide } from './ui.js';
import * as U from './units.js';

const get = k => { try { return localStorage.getItem(k); } catch { return null; } };   // private mode: defaults
const put = (k, v) => { try { localStorage.setItem(k, v); } catch { /* not kept */ } };
export const savedMotion = () => get('chains.motion') === '1';
export const savedVolume = () => { const v = get('chains.volume'); return v == null || !Number.isFinite(+v) ? 1 : Math.max(0, Math.min(1, +v)); };   // 1 is today's level: the slider only turns it down
export const savedQuality = () => { const q = get('chains.quality'); return q === 'low' || q === 'high' ? q : null; };

// on: { units(), volume(0-1), muted(bool), hand('right'|'left'), coach(), motion(bool), reset(), closed(), read() -> { muted, hand, quality } }
export function createSettings(on) {
  const body = document.body, large = () => body.classList.toggle('hud-large', get('chains.hudText') === 'large');
  body.classList.toggle('reduce-motion', savedMotion()); large();
  seg('unitsSeg', v => { U.setUnits(v); on.units(); });
  const vol = $('volRange'), volText = v => { $('volText').textContent = `${Math.round(v * 100)}%`; vol.style.setProperty('--v', v); };
  vol.oninput = () => { const v = vol.value / 100; put('chains.volume', String(v)); volText(v); on.volume(v); };
  seg('soundSeg', v => on.muted(v === 'off'));
  seg('handSeg', v => on.hand(v));
  seg('puttSeg', v => put('chains.puttStyle', v));   // read by putt-style.js on the next putt: the Circle 1 stroke (auto = push to 7 m, spin beyond)
  seg('motionSeg', v => { const r = v === 'reduced'; put('chains.motion', r ? '1' : '0'); body.classList.toggle('reduce-motion', r); on.motion(r); });
  seg('hudTextSeg', v => { put('chains.hudText', v); large(); });
  $('btnSetCoach').onclick = e => { on.coach(); e.currentTarget.disabled = true; e.currentTarget.textContent = 'Queued'; $('coachNote').textContent = 'Starts next throw'; };
  // Reset asks once more in place: the button steps aside for Keep / Erase, and the line under the label says what goes.
  const asking = yes => { $('btnResetStats').classList.toggle('hidden', yes); $('btnResetNo').classList.toggle('hidden', !yes); $('btnResetYes').classList.toggle('hidden', !yes); if (yes) $('dataNote').textContent = 'Erase it all?'; };
  $('btnResetStats').onclick = () => { asking(true); $('btnResetNo').focus(); };
  $('btnResetNo').onclick = () => { asking(false); $('dataNote').textContent = 'Kept on this device only'; };
  $('btnResetYes').onclick = () => { on.reset(); asking(false); $('dataNote').textContent = 'Erased. A fresh card.'; };
  $('btnSettingsBack').onclick = () => { hide('settings'); on.closed(); };
  return {
    summary: quality => `${U.getUnits() === 'ft' ? 'Feet' : 'Metres'} · ${quality === 'low' ? 'Mobile' : 'Desktop'}`,
    // inRound: the choices that rebuild the course or the athlete (graphics, hand) and the round's own turn order wait for the clubhouse
    open(inRound = false) {
      const s = on.read(), v = savedVolume();
      setSeg('unitsSeg', U.getUnits()); setSeg('soundSeg', s.muted ? 'off' : 'on'); setSeg('handSeg', s.hand === 'left' ? 'left' : 'right'); setSeg('qualSeg', s.quality);
      setSeg('puttSeg', ['push', 'spin'].includes(get('chains.puttStyle')) ? get('chains.puttStyle') : 'auto');
      setSeg('motionSeg', savedMotion() ? 'reduced' : 'full'); setSeg('hudTextSeg', get('chains.hudText') === 'large' ? 'large' : 'std');
      vol.value = Math.round(v * 100); volText(v);
      $('btnSetCoach').disabled = false; $('btnSetCoach').textContent = 'Replay'; $('coachNote').textContent = 'First-round tutorial';
      asking(false); $('dataNote').textContent = 'Kept on this device only';
      $('settings').classList.toggle('in-round', inRound);
      for (const id of ['qualSeg', 'handSeg', 'orderSeg']) for (const b of $(id).children) b.disabled = inRound;
      $('qualNote').textContent = inRound ? 'Clubhouse only' : 'Easy on battery'; $('handNote').textContent = inRound ? 'Clubhouse only' : 'Mirrors every throw';
      show('settings');
    },
  };
}
