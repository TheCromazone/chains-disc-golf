// The one formatter for every distance the game prints (HUD, hole titles, verdicts, course cards, stats): metres or feet,
// chosen in Settings and kept in localStorage 'chains.units'. The simulation stays in metres; only the print changes.
let units = 'm';
try { if (localStorage.getItem('chains.units') === 'ft') units = 'ft'; } catch { /* private mode, or node */ }
export const getUnits = () => units;
export function setUnits(u) { units = u === 'ft' ? 'ft' : 'm'; try { localStorage.setItem('chains.units', units); } catch { /* private mode */ } }
const FT = 3.28084;
// fine: one decimal inside 20 m, as the HUD has always read a putt; a foot is already finer than that
export const dist = (m, fine = false) => units === 'ft' ? `${Math.round(m * FT)} ft` : `${m.toFixed(fine && m < 20 ? 1 : 0)} m`;
export const num = (m, fine = false) => units === 'ft' ? String(Math.round(m * FT)) : m.toFixed(fine && m < 20 ? 1 : 0);   // the bare number, where the unit is printed once beside it
export const wind = ms => units === 'ft' ? `${Math.round(ms * 2.23694)} mph` : `${ms.toFixed(1)} m/s`;
// a signed height (the basket above or below the lie). The sign follows the printed digits: -.01 prints "+0.0", not "−0.0"
export const rise = m => { const s = units === 'ft' ? String(Math.abs(Math.round(m * FT))) : Math.abs(m).toFixed(1); return (m < 0 && +s !== 0 ? '−' : '+') + s + (units === 'ft' ? ' ft' : ' m'); };
