// Screenshots of the screens the UI pass owns, which tools/capture.mjs does not reach: the clubhouse, the course picker, the
// career sheet (a new player's, then a seeded one's four tabs), settings (clubhouse and in-round), the tee with the hole map
// (small and grown) and the round report's three tabs. Same zero-dependency CDP plumbing as capture.mjs; real time, no vclock.
//   node tools/shots-ui.mjs --out art/qa/ui --port 8510 [--sizes 844x390,667x375,390x844,1280x720] [--only hub,career]
// Writes <size>/<shot>.jpeg and checks.json: per shot, whether the sheet fits the screen, how far its body scrolls, and for
// the HUD shots what the hole map overlaps. Exits 1 on a console error or a map overlap.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { CHROME } from './chrome-path.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values: o } = parseArgs({ options: { out: { type: 'string', default: 'art/qa/ui' }, port: { type: 'string', default: '8510' }, sizes: { type: 'string', default: '844x390,667x375,390x844,1280x720' }, only: { type: 'string', default: '' }, units: { type: 'string', default: 'm' }, chrome: { type: 'string', default: CHROME } } });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const port = +o.port, cdp = port + 1000, out = resolve(ROOT, o.out), only = o.only ? new Set(o.only.split(',')) : null;
const server = spawn(process.execPath, ['serve.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
const profile = mkdtempSync(join(tmpdir(), 'chains-ui-'));
const chrome = spawn(o.chrome, ['--headless=new', '--mute-audio', `--remote-debugging-port=${cdp}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--ignore-gpu-blocklist', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => { try { chrome.kill(); } catch {} try { server.kill(); } catch {} try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* temp dir */ } });
async function poll(fn, what, ms = 60000) { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) { const v = await fn().catch(() => null); if (v) return v; } throw new Error('timed out: ' + what); }
await poll(async () => (await fetch(`http://localhost:${port}/`)).ok, `static server on ${port}`);
const wsUrl = await poll(async () => (await (await fetch(`http://127.0.0.1:${cdp}/json/list`)).json()).find(t => t.type === 'page')?.webSocketDebuggerUrl, 'chrome');
const ws = new WebSocket(wsUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0; const pending = new Map(), errors = [];
ws.onmessage = ev => { const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); return m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 2000)); };
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
async function js(expression) { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; }
const until = (expr, ms = 90000) => poll(() => js(expr), expr, ms);
const click = id => js(`document.getElementById('${id}').click()`);

// what a sheet does on this screen: does the panel fit, does its body scroll; and what the hole map sits on
const CHECK = `(() => { const ov = [...document.querySelectorAll('.overlay:not(.hidden)')].pop(), p = ov?.querySelector('.panel'), b = ov?.querySelector('.sheet-body, .score-body'), r = p?.getBoundingClientRect();
  const m = document.getElementById('minimap'), mr = m && getComputedStyle(m).visibility !== 'hidden' && !m.classList.contains('hidden') && !document.getElementById('hud').classList.contains('hidden') ? m.getBoundingClientRect() : null, hits = [];
  if (mr && !ov) for (const s of ['#top', '#conditions', '#btnMute', '#btnUtilities', '#waiting', '#shotPlan', '#btnThrowPicker', '#btnDiscPicker', '#pad .hint', '#aimZone > span', '#pin', '#landTag', '#power', '#toast.show']) { const e = document.querySelector(s); if (!e) continue; const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0 || +(e.style.opacity || 1) === 0) continue; const q = e.getBoundingClientRect(); if (q.width && q.right > mr.left + 1 && q.left < mr.right - 1 && q.bottom > mr.top + 1 && q.top < mr.bottom - 1) hits.push(s); }
  return { overlay: ov?.id || null, fits: r ? r.top >= 0 && r.bottom <= innerHeight + .5 && r.left >= 0 && r.right <= innerWidth + .5 : null, panelScroll: p ? p.scrollHeight - p.clientHeight : null, bodyScroll: b ? b.scrollHeight - b.clientHeight : null, pageScroll: document.documentElement.scrollHeight - innerHeight, map: mr ? [Math.round(mr.left), Math.round(mr.top), Math.round(mr.width), Math.round(mr.height)] : null, mapGhost: m?.classList.contains('ghost') || false, mapHits: hits }; })()`;
// a career with some history: 14 rounds across three courses through the real engine, so every tab has something to say
const SEED = `(() => { const s = __chains.stats, R = (() => { let a = 7; return () => (a = (a * 16807) % 2147483647) / 2147483647; })(); s.reset();
  const lay = { pine: [85, 108, 76, 128, 96, 68, 122, 90, 104], meadow: [112, 138, 96, 165, 121, 88, 150, 104, 132], lake: [92, 118, 80, 134, 100, 74, 126, 96, 110] };
  for (let k = 0; k < 14; k++) { const id = ['pine', 'pine', 'lake', 'meadow', 'pine', 'lake'][k % 6], n = k % 5 === 3 ? 3 : 9; s.beginRound({ courseId: id, holeCount: n, mode: k % 4 === 2 ? 'online' : 'solo' });
    for (let i = 0; i < n; i++) { const len = lay[id][i], par = len > 110 ? 4 : 3; s.beginHole(); let d = len, strokes = 0, first = true;
      while (true) { strokes++; const far = d > 20, ob = far && R() < .07, to = far ? Math.max(1.5, d - (first ? 78 + R() * 34 : 60 + R() * 30) + (R() - .5) * 14) : d > 10 ? (R() < .3 ? 0 : 1 + R() * 3) : d > 3.3 ? (R() < .72 ? 0 : 1.2) : 0;
        const holed = !ob && to <= 0; s.throw({ from: d, to: holed ? 0 : Math.abs(to), thrown: Math.abs(d - Math.abs(to)), holed, ob, fairway: R() < .68, disc: d > 62 ? 'driver' : d > 34 ? 'fairway' : d > 15 ? 'mid' : 'putter', throwType: d > 15 ? (R() < .75 ? 'backhand' : 'forehand') : 'putt', speed: 18 + R() * 8 });
        if (ob) strokes++; first = false; if (holed || strokes > par + 4) break; d = Math.abs(to); }
      s.endHole(par, strokes); } }
  s.endRound(); return s.data.career.rounds; })()`;
const PLAY = `(() => { const c = __chains, G = c.G, h = c.holes[G.holeIdx], b = h.basket, dx = h.tee[0] - b[0], dz = h.tee[1] - b[1], L = Math.hypot(dx, dz);
  const at = d => { const x = b[0] + dx / L * d, z = b[1] + dz / L * d; return [x, c.world.height(x, z), z]; };
  G.cur = 0; c.resolveThrow(0, { holed: false, ob: false, rest: at(7), lie: at(7), dist: 7, thrown: L - 7, airTime: 4.1 }); c.resolveThrow(0, { holed: true, ob: false, rest: at(0), lie: at(0), dist: 0, thrown: 7, airTime: 1 });
  G.players.forEach((q, i) => { if (i) { q.done = true; q.scores[G.holeIdx] = [3, 4][i - 1]; q.strokes = q.scores[G.holeIdx]; } }); c.nextTurn(); return G.phase; })()`;

const checks = {};
try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('chains.coach', '["aim","throw","both"]'); localStorage.setItem('chains.muted', '1'); localStorage.setItem('chains.units', ${JSON.stringify(o.units)}); } catch {}` });
  for (const size of o.sizes.split(',')) {
    const [w, h] = size.split('x').map(Number), mobile = w < 1000, dir = join(out, size); mkdirSync(dir, { recursive: true }); checks[size] = {};
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: size === '844x390' ? 2 : mobile ? 1.5 : 1, mobile });
    await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 5 });
    await send('Page.navigate', { url: `http://localhost:${port}/` });
    await until(`!!(window.__chains && __chains.course && __chains.hero)`, 120000);
    await js(`__chains.stats.reset()`); await sleep(2500);
    const shot = async name => { if (only && !only.has(name.split('-')[0])) return; await sleep(450); const c = checks[size][name] = await js(CHECK);
      const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 86 }); writeFileSync(join(dir, name + '.jpeg'), Buffer.from(data, 'base64'));
      console.log(`${size} ${name}: fits ${c.fits} bodyScroll ${c.bodyScroll} panelScroll ${c.panelScroll}${c.map ? ` map ${c.map} hits [${c.mapHits}]` : ''}`); };
    await shot('hub');
    await click('btnCourses'); await shot('courses'); await click('btnCoursesBack'); await sleep(400);
    await click('btnCareer'); await shot('career-empty'); await js(`document.querySelector('#careerTabs [data-tab=badges]').click()`); await shot('career-empty-badges'); await js(`document.querySelector('#careerTabs [data-tab=stats]').click()`); await click('btnCareerBack'); await sleep(400);
    await click('btnSettings'); await shot('settings'); await click('btnResetStats'); await shot('settings-reset'); await click('btnResetNo'); await click('btnSettingsBack'); await sleep(400);
    await js(SEED); await click('btnCareer');
    for (const t of ['stats', 'courses', 'rounds', 'badges']) { await js(`document.querySelector('#careerTabs [data-tab=${t}]').click()`); await shot('career-' + t); }
    await js(`document.querySelector('#careerTabs [data-tab=stats]').click()`); await click('btnCareerBack'); await sleep(400); await shot('hub-returning');
    await click('btnCourses'); await shot('courses-returning'); await click('btnCoursesBack'); await sleep(400);
    await js(`(async () => { const c = __chains; c.G.maxDt = .7; await c.startGame({ mode: 'solo', holeCount: 3, players: [{ name: 'You' }, { name: 'Ricky', isBot: true }, { name: 'Paige', isBot: true }] }); })()`);
    await js(`(async () => { const c = __chains; for (let i = 0; i < 200 && c.G.phase !== 'aim'; i++) { if (c.G.phase === 'intro') { c.G.introT = 10; c.nextTurn(); } await new Promise(r => setTimeout(r, 100)); } return c.G.phase; })()`);
    await sleep(2200); await shot('tee');
    await click('minimap'); await sleep(350); await shot('tee-map'); await click('minimap');
    await js(`document.body.classList.add('hud-large')`); await shot('tee-large'); await js(`document.body.classList.remove('hud-large')`);
    await click('btnInSettings'); await shot('settings-round'); await click('btnSettingsBack');
    await js(PLAY); await sleep(700); await shot('score-card');
    await js(`document.querySelector('#scoreTabs [data-tab=stats]').click()`); await shot('score-stats');
    await js(`document.querySelector('#scoreTabs [data-tab=high]').click()`); await shot('score-high');
  }
  const bad = Object.entries(checks).flatMap(([s, c]) => Object.entries(c).filter(([, v]) => v.mapHits.length || v.fits === false || v.pageScroll > 0).map(([n, v]) => `${s} ${n}: ${v.mapHits.length ? 'map over ' + v.mapHits : v.fits === false ? 'sheet off screen' : 'page scrolls'}`));
  writeFileSync(join(out, 'checks.json'), JSON.stringify({ checks, errors, bad }, null, 1));
  console.log(bad.length || errors.length ? `FAIL: ${[...bad, ...errors].join('\n')}` : 'UI shots OK: every sheet on screen, no page scroll, the hole map clear of the HUD, no console errors.');
  process.exit(bad.length || errors.length ? 1 : 0);
} catch (e) { writeFileSync(join(out, 'checks.json'), JSON.stringify({ checks, errors, failure: String(e?.stack || e) }, null, 1)); console.error('shots failed:', e?.message || e, errors.join('\n')); process.exit(1); }
