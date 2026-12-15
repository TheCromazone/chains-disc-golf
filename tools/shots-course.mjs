// Signature holes on a phone frame, and their hazards thrown into on purpose. For each course it jumps to every authored hole
// (COURSES[].sig), shoots the flyover, a look down on the green and the tee, then throws a fan of lines from the tee and from short
// of the green and resolves one throw of each ruling the hole can give (OB, island, mando, fair), checking the penalty stroke,
// the next lie and the verdict text, with a shot of each verdict. Same zero-dependency CDP plumbing and virtual clock as capture.mjs.
//   node tools/shots-course.mjs --out art/qa/course [--port 8520] [--courses pine,meadow,lake,bluff] [--size 844x390] [--dpr 2] [--quality low]
// Writes <course>-h<n>-<moment>.jpeg and report.json (per hole: par, length, drop, draw calls, triangles, each ruling seen).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { CHROME } from './chrome-path.mjs';
import { clock, settle } from './vclock.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values: o } = parseArgs({ options: { out: { type: 'string', default: 'art/qa/course' }, port: { type: 'string', default: '8520' }, size: { type: 'string', default: '844x390' }, dpr: { type: 'string', default: '2' },
  quality: { type: 'string', default: 'low' }, courses: { type: 'string', default: 'pine,meadow,lake,bluff' }, seed: { type: 'string', default: '4' } } });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const [w, h] = o.size.split('x').map(Number), port = +o.port, cdp = port + 1000, out = resolve(ROOT, o.out);
mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, ['serve.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
const profile = mkdtempSync(join(tmpdir(), 'chains-course-'));
const chrome = spawn(CHROME, ['--headless=new', '--mute-audio', `--remote-debugging-port=${cdp}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit', `--window-size=${w},${h}`, 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => { chrome.kill(); server.kill(); try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* temp dir */ } });
async function poll(fn, what, ms = 30000) { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) { const v = await fn().catch(() => null); if (v) return v; } throw new Error('timed out: ' + what); }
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
const step = (ms, frames = Math.round(ms * .06)) => js(`__motion.step(${ms}, ${frames})`);
const shot = async name => { const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 }); writeFileSync(join(out, name + '.jpeg'), Buffer.from(data, 'base64')); };
const drive = async (expr, what, n = 1500) => { for (let i = 0; !(await js(expr)); i++) { if (i > n) throw new Error('timed out: ' + what); await step(50, 3); await sleep(5); } };
const budget = () => js(`(() => { const c = __chains, info = c.renderer.info; info.autoReset = false; info.reset(); c.renderFrame(); const r = { calls: info.render.calls, tris: info.render.triangles }; info.autoReset = true; return r; })()`);

const report = { size: o.size, dpr: +o.dpr, quality: o.quality, holes: [], failures: [] };
const check = (ok, what) => { if (!ok) { report.failures.push(what); console.log('  FAIL ' + what); } };
try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: +o.dpr, mobile: true }); await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('chains.coach', '["aim","throw","both"]'); } catch {}` });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${clock})(${+o.seed})` });
  await send('Page.navigate', { url: `http://localhost:${port}/` });
  await poll(() => js(`!!(window.__chains && __chains.course && __chains.hero)`), 'boot', 120000);
  if (await js('__chains.G.settings.quality') !== o.quality) { await js(`document.querySelector('#qualSeg [data-v="${o.quality}"]').click()`); await poll(() => js(`__chains.course.quality === '${o.quality}'`), 'quality'); }
  await settle(js); await step(1000);
  for (const id of o.courses.split(',')) {
    await js(`void __chains.loadCourse('${id}')`); await drive(`__chains.course.def.id === '${id}'`, 'course ' + id);   // never awaited in the page: its loads run on the virtual clock, which only step() turns
    const sig = await js(`__chains.course.holes.map((h, i) => h.name ? i : -1).filter(i => i >= 0)`);
    for (const hi of sig) {
      const tag = `${id}-h${hi + 1}`;
      await js(`void __chains.startGame({ mode: 'local', courseId: '${id}', holeCount: 9, startHole: ${hi}, players: [{ name: 'QA', hand: 'right' }] })`); await drive(`__chains.G.phase === 'intro' && __chains.G.holeIdx === ${hi}`, 'round on ' + tag);
      const info = await js(`(() => { const c = __chains, h = c.course.holes[${hi}]; return { hole: ${hi + 1}, name: h.name, note: h.note, par: h.par, len: h.len, drop: +(h.teeY - h.basketY).toFixed(1), ob: (h.ob || []).length, island: !!h.island, mandos: (h.mandos || []).length, dropZone: h.dropZone || null, ponds: h.ponds.length, title: document.getElementById('holeTitle').innerText.replace(/\\n/g, ' | ') }; })()`);
      for (let i = 0; !(await js(`__chains.G.phase === 'intro' && __chains.G.introT >= 1.7`)); i++) { if (i > 900) throw new Error('no intro'); await step(1000 / 60, 1); }
      await js('__chains.G.maxDt = 1e-9'); await step(100, 2); info.flyover = await budget(); await shot(`${tag}-flyover`); await js('delete __chains.G.maxDt');
      for (let i = 0; !(await js(`__chains.G.introT >= 4.4 || __chains.G.phase !== 'intro'`)); i++) { if (i > 900) break; await step(1000 / 60, 1); }
      await js('__chains.G.maxDt = 1e-9'); await step(100, 2); info.green = await budget(); await shot(`${tag}-green`); await js('delete __chains.G.maxDt');
      await js(`(() => { const c = __chains; while (c.G.phase === 'intro') { c.G.introT = 10; c.nextTurn(); } })()`); await step(3500); info.tee = await budget(); await shot(`${tag}-tee`);
      // a fan of throws from the tee and from 30 m short of the pin: one of each ruling gets resolved for real
      const fan = await js(`(() => { const c = __chains, G = c.G, h = c.course.holes[${hi}], P = G.players[0], seen = {}; window.__fan = {};
        const from = (lie, label) => { const b = c.world.basket, dx = b.x - lie[0], dz = b.z - lie[2], L = Math.hypot(dx, dz), dir = [dx / L, dz / L], reach = Math.min(.4, Math.max(0, L - .5));
          for (const discId of ['driver', 'mid']) for (const yawOffset of [0, -8, 8, -20, 20, -40, 40]) for (const power of [1, .85, .7, .55, .4]) {
            const params = { throwType: 'backhand', discId, power, hyzer: 0, yawOffset, launchOffset: 0, dir, pos: [lie[0] + dir[0] * reach, c.world.height(lie[0], lie[2]) + 1.15, lie[2] + dir[1] * reach], lefty: false };
            const sim = c.runSim(params), r = sim.result, k = label + ':' + (r.holed ? 'holed' : r.hz || (r.ob ? 'water' : 'fair'));
            if (!seen[k]) { (window.__fan ||= {})[k] = sim; seen[k] = { key: k, from: label, lie, kind: r.hz || (r.ob ? 'water' : 'fair'), dz: !!r.dz, choice: r.choice, rest: r.rest.map(v => +v.toFixed(1)), next: r.lie.map(v => +v.toFixed(1)) }; } } };
        const t = h.tee, b = h.basket, L = Math.hypot(b[0] - t[0], b[1] - t[1]); from([t[0], h.teeY, t[1]], 'tee');
        const sx = b[0] + (t[0] - b[0]) / L * 30, sz = b[1] + (t[1] - b[1]) / L * 30; from([sx, c.world.height(sx, sz), sz], 'short');
        return Object.values(seen); })()`);
      info.rulings = [];
      for (const f of fan.filter(f => f.kind !== 'fair' || f.from === 'tee')) {
        const res = await js(`(() => { const c = __chains, G = c.G, p = G.players[0], h = c.course.holes[${hi}]; p.lie = ${JSON.stringify(f.lie)}; p.strokes = ${f.from === 'tee' ? 0 : 1}; p.done = false; c.setupTurn(0);
          const before = p.strokes, sim = __fan[${JSON.stringify(f.key)}]; c.resolveThrow(0, sim.result);   // the fan's own flight: a second run of the same line meets a new gust
          const t = document.getElementById('toast'), pills = document.getElementById('obChoice');
          return { added: p.strokes - before, lie: [...p.lie].map(v => +v.toFixed(1)), toast: t.innerText.replace(/\\n/g, ' | '), choice: !pills.classList.contains('hidden'), pills: pills.innerText.replace(/\\n/g, ' / '), dzAt: h.dropZone ? Math.hypot(p.lie[0] - h.dropZone[0], p.lie[2] - h.dropZone[1]) : null }; })()`);
        await step(500); await shot(`${tag}-${f.from}-${f.kind}`);
        const r = { from: f.from, kind: f.kind, rest: f.rest, ...res }; info.rulings.push(r);
        check(res.added === (f.kind === 'fair' ? 1 : 2), `${tag} ${f.from} ${f.kind}: ${res.added} stroke(s) counted`);
        if (f.dz) check(res.dzAt < .1, `${tag} ${f.from} ${f.kind}: next lie is the drop zone (${res.dzAt?.toFixed(2)} m off)`);
        if (f.kind === 'mando') check(/Missed mando · \+1/i.test(res.toast), `${tag}: mando verdict "${res.toast}"`);
        if (f.kind === 'island') check(/Missed the island · \+1/i.test(res.toast), `${tag}: island verdict "${res.toast}"`);
        if (f.kind === 'ob' || f.kind === 'water') check(/OB · \+1/i.test(res.toast), `${tag}: OB verdict "${res.toast}"`);
        await js(`(() => { const c = __chains; c.G.skipResult = null; c.G.phase = 'aim'; document.getElementById('obChoice').classList.add('hidden'); })()`); await step(3000);
      }
      for (const m of ['flyover', 'green', 'tee']) { check(info[m].calls <= 125, `${tag} ${m}: ${info[m].calls} draw calls`); check(info[m].tris <= 1e6, `${tag} ${m}: ${info[m].tris} triangles`); }
      report.holes.push({ course: id, ...info });
      console.log(`${tag} "${info.name}" par ${info.par} ${info.len} m drop ${info.drop} m | title: ${info.title} | calls/tris fly ${info.flyover.calls}/${info.flyover.tris} green ${info.green.calls}/${info.green.tris} tee ${info.tee.calls}/${info.tee.tris}`);
      for (const r of info.rulings) console.log(`   ${r.from} ${r.kind}: +${r.added} "${r.toast}"${r.choice ? ` [${r.pills}]` : ''} rest ${r.rest} -> lie ${r.lie}`);
      await js(`(() => { const c = __chains; c.G.phase = 'menu'; })()`);
    }
  }
  report.errors = errors; check(!errors.length, `${errors.length} console error(s): ${errors[0]}`);
  writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log(report.failures.length ? `${report.failures.length} FAILURE(S)` : 'PASS: every signature hole shot and every ruling resolved as written');
  process.exit(report.failures.length ? 1 : 0);
} catch (e) { report.errors = errors; report.crash = String(e?.stack || e); writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2)); console.error('shots-course failed:', e?.message || e, errors.slice(0, 5).join('\n')); process.exit(1); }
