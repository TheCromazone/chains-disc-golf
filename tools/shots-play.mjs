// The play group's screens, shot on a phone: the Bag screen, the in-round disc picker, the tee HUD (gusts, plays like, the
// caddie) and the throw card after a real throw of every mould, with a check that the card covers neither the disc nor
// the basket. Same zero-dependency CDP plumbing and virtual clock as tools/capture.mjs.
//   node tools/shots-play.mjs [--out art/qa/play] [--port 8500] [--size 844x390] [--dpr 2] [--course pine]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { CHROME } from './chrome-path.mjs';
import { clock, settle } from './vclock.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values: o } = parseArgs({ options: { out: { type: 'string', default: 'art/qa/play' }, port: { type: 'string', default: '8500' }, size: { type: 'string', default: '844x390' }, dpr: { type: 'string', default: '2' }, course: { type: 'string', default: 'pine' }, units: { type: 'string', default: 'm' }, hole: { type: 'string', default: '0' }, only: { type: 'boolean', default: false } } });   // --only: just the two shaped throws
const sleep = ms => new Promise(r => setTimeout(r, ms));
const [w, h] = o.size.split('x').map(Number), port = +o.port, cdp = port + 1000, out = resolve(ROOT, o.out);
mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, ['serve.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
const profile = mkdtempSync(join(tmpdir(), 'chains-play-'));
const chrome = spawn(CHROME, ['--headless=new', '--mute-audio', `--remote-debugging-port=${cdp}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit', `--window-size=${w},${h}`, 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => { chrome.kill(); server.kill(); try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* temp dir */ } });
async function poll(fn, what, ms = 30000) { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) { const v = await fn().catch(() => null); if (v) return v; } throw new Error('timed out: ' + what); }
await poll(async () => (await fetch(`http://localhost:${port}/`)).ok, `static server on ${port}`);
const wsUrl = await poll(async () => (await (await fetch(`http://127.0.0.1:${cdp}/json/list`)).json()).find(t => t.type === 'page')?.webSocketDebuggerUrl, 'chrome');
const ws = new WebSocket(wsUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0; const pending = new Map(), errors = [];
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); return m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 2000));
};
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
async function js(expression) { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; }
const step = (ms, frames = Math.round(ms * .06)) => js(`__motion.step(${ms}, ${frames})`);
const shoot = async name => { const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 }); writeFileSync(join(out, name + '.jpeg'), Buffer.from(data, 'base64')); console.log('shot', join(out, name + '.jpeg')); };
const report = { size: o.size, throws: [] };
try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: +o.dpr, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('chains.coach', '["aim","throw","both"]'); localStorage.setItem('chains.course', ${JSON.stringify(o.course)}); localStorage.setItem('chains.units', ${JSON.stringify(o.units)}); } catch {}` });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${clock})(4)` });
  await send('Page.navigate', { url: `http://localhost:${port}/` });
  await poll(() => js(`!!(window.__chains && __chains.course && __chains.hero)`), 'boot', 120000);
  if (await js('__chains.G.settings.quality') !== 'low') { await js(`document.querySelector('#qualSeg [data-v="low"]').click()`); await poll(() => js(`__chains.course.quality === 'low'`), 'lite tier', 60000); }
  await settle(js); await step(3000); await shoot('hub');
  await js(`document.getElementById('btnBag').click()`); await step(600); await shoot('bag');
  await js(`document.querySelector('#bag .panel').scrollTop = 99999`); await step(100); await shoot('bag-end');
  await js(`document.querySelector('#bagList [data-id="approach"]').click()`); await step(400); await shoot('bag-full');   // a ninth disc: the note says the bag is full
  report.bagCards = await js(`document.querySelectorAll('#bagList .bag-card').length`); report.inBag = await js(`document.querySelectorAll('#bagList .bag-card.on').length`);
  await js(`document.getElementById('btnBagDone').click()`); await step(400);
  await js(`document.getElementById('btnSolo').click()`);
  for (let i = 0; !(await js(`__chains.G.phase === 'intro'`)); i++) { if (i > 600) throw new Error('no intro'); await step(1000 / 60, 1); }
  await js(`(() => { const c = __chains; ${+o.hole ? `c.G.holeIdx = ${+o.hole}; ` : ''}while (c.G.phase === 'intro') { c.G.introT = 10; c.nextTurn(); } })()`);
  await step(3500); await shoot('tee');
  report.tee = await js(`({ disc: __chains.G.discId, wind: document.getElementById('windText').textContent, plays: document.getElementById('dist').dataset.plays || null, caddie: document.getElementById('planCaddie').textContent, chip: document.getElementById('btnDiscPicker').textContent })`);
  await js(`document.getElementById('btnDiscPicker').click()`); await step(500); await shoot('picker');
  report.picker = await js(`(() => { const r = document.getElementById('discRow').getBoundingClientRect(), b = [...document.querySelectorAll('#discRow button')]; return { chips: b.length, box: [r.left, r.top, r.width, r.height].map(Math.round), minChip: Math.min(...b.map(x => Math.round(x.getBoundingClientRect().height))), clipped: b.filter(x => x.scrollWidth > x.clientWidth + 1).map(x => x.dataset.id) }; })()`);
  await js(`document.getElementById('btnDiscPicker').click()`); await step(300);
  // every mould, thrown for real from the tee at 92%: the flight, the stats, the card and where it stood
  const ids = await js(`import('./src/physics.js').then(m => m.DISCS.map(d => d.id))`);
  const shots = [...(o.only ? [] : ids.map(id => ({ id }))),{ id: 'driver_us', hyzer: 16, tag: 'flip' }, { id: 'fairway_os', hyzer: 28, launchOffset: 14, power: .85, tag: 'spike' }];
  for (const t of shots) {
    await js(`(() => { const c = __chains, G = c.G, p = G.players[0], h = c.holes[G.holeIdx]; G.players.forEach(q => { q.done = false; q.strokes = 0; }); p.lie = [h.tee[0], h.teeY, h.tee[1]]; c.setupTurn(0); G.discId = ${JSON.stringify(t.id)}; G.throwType = 'backhand'; c.doThrow(0, { power: ${t.power || .92}, hyzer: ${t.hyzer || 0}, launchOffset: ${t.launchOffset || 0} }); })()`);
    let ev = null;
    for (let i = 0; !(await js(`__chains.G.phase === 'result'`)); i++) { if (i > 400) throw new Error('throw never resolved: ' + t.id); ev = await js(`__chains.G.flight ? __chains.G.flight.events.map(e => e[0].toFixed(1) + ' ' + e[1]).join(', ') : null`) ?? ev; await step(100, 6); }
    await step(500);
    const r = await js(`(() => { const c = __chains, G = c.G, el = document.getElementById('throwStats'), r = el.getBoundingClientRect(), v = c.camera.position.clone(), b = c.world.basket, p = G.players[0];
      const at = q => { v.set(q[0], q[1], q[2]).project(c.camera); return v.z < 1 ? [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight] : null; }, inside = q => !!q && q[0] > r.left && q[0] < r.right && q[1] > r.top && q[1] < r.bottom;
      const toast = document.getElementById('toast').getBoundingClientRect(), plate = document.getElementById('top').getBoundingClientRect(), meets = o => r.left < o.right && r.right > o.left && r.top < o.bottom && r.bottom > o.top;
      return { ...G.lastThrow, shown: el.classList.contains('show') && getComputedStyle(el).opacity > .5, slot: el.dataset.slot, box: [r.left, r.top, r.right, r.bottom].map(Math.round), text: el.innerText.replace(/\\s+/g, ' '),
        overDisc: inside(at(p.lie)), overBasket: inside(at([b.x, b.y + .9, b.z])) || inside(at([b.x, b.y, b.z])) || inside(at([b.x, b.y + 1.6, b.z])), overToast: meets(toast), overPlate: meets(plate), offscreen: r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight }; })()`);
    report.throws.push({ tag: t.tag || t.id, ...r, events: ev });
    console.log(`${(t.tag || t.id).padEnd(11)} ${r.dist?.toFixed(0)} m  ${(r.speed * 3.6).toFixed(0)} km/h  ${r.spin} rpm  apex ${r.apex?.toFixed(1)}  hang ${r.hang?.toFixed(1)}  shape ${r.shape}  card ${r.shown ? r.slot : 'hidden'} [${r.box}]${r.overDisc ? ' OVER DISC' : ''}${r.overBasket ? ' OVER BASKET' : ''}${r.overToast ? ' OVER VERDICT' : ''}${r.overPlate ? ' OVER PLATE' : ''}${r.offscreen ? ' OFFSCREEN' : ''}${r.hang > 8 ? '  LONG: ' + ev : ''}`);
    if (['driver', 'fairway_us', 'putter_th', 'flip', 'spike'].includes(t.tag || t.id)) await shoot('stats-' + (t.tag || t.id));
  }
  report.errors = errors;
  writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
  const bad = report.throws.filter(t => !t.shown || t.overDisc || t.overBasket || t.overToast || t.overPlate || t.offscreen);
  console.log(`${report.throws.length} throws, ${bad.length} card problems, ${errors.length} console errors`, JSON.stringify({ tee: report.tee, picker: report.picker, bag: [report.bagCards, report.inBag] }));
  if (errors.length) console.log(errors.slice(0, 5).join('\n'));
  process.exit(bad.length || errors.length ? 1 : 0);
} catch (e) { console.error('shots-play failed:', e?.message || e, errors.slice(0, 5).join('\n')); process.exit(1); }
