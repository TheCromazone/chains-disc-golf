// World builder's shots that tools/capture.mjs does not reach: the pond of hole 1 seen low across the water (the
// reference's lake view) and from above, with the game's own frame loop and a fixed lens. Same zero-dependency CDP
// plumbing as capture.mjs (copied, not shared: that file stays as it is).
//   node tools/shots-world.mjs --out art/qa/world/lake-pond --port 8530 --size 844x390 --dpr 2 --mobile --course lake [--quality high]
// Writes pond.jpeg, pond-high.jpeg, pond-shore.jpeg and stats.json (draw calls, triangles, console errors per shot).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { CHROME } from './chrome-path.mjs';
import { clock, settle } from './vclock.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values: o } = parseArgs({ options: {
  out: { type: 'string', default: 'art/qa/world' }, port: { type: 'string', default: '8101' },
  size: { type: 'string', default: '1280x720' }, dpr: { type: 'string', default: '1' }, quality: { type: 'string' },
  moments: { type: 'string', default: 'menu,flyover,tee,putt,scorecard' }, mobile: { type: 'boolean', default: false },
  url: { type: 'string' }, course: { type: 'string' }, seed: { type: 'string', default: '4' }, cpu: { type: 'string', default: '1' },   // --cpu 4: a mid-range phone's CPU (frameMs only)
  chrome: { type: 'string', default: CHROME },
} });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const [w, h] = o.size.split('x').map(Number), port = +o.port, cdp = port + 1000, out = resolve(ROOT, o.out);
mkdirSync(out, { recursive: true });

const server = spawn(process.execPath, ['serve.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
const profile = mkdtempSync(join(tmpdir(), 'chains-shots-world-'));
const chrome = spawn(o.chrome, ['--headless=new', '--mute-audio', `--remote-debugging-port=${cdp}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--ignore-gpu-blocklist',
  // No vsync: the game's rAF is virtual (vclock.mjs), so the GPU only draws inside a step, and the step's real rAF hand-off
  // returns at once instead of waiting on a 60 Hz beat. Between steps nothing renders, which also keeps the owner's GPU free.
  '--disable-gpu-vsync', '--disable-frame-rate-limit',
  `--window-size=${w},${h}`, 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => { chrome.kill(); server.kill(); try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* temp dir, harmless */ } });

async function poll(fn, what, ms = 30000) { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) { const v = await fn().catch(() => null); if (v) return v; } throw new Error('timed out: ' + what); }
await poll(async () => (await fetch(`http://localhost:${port}/`)).ok, `static server on ${port}`);
const wsUrl = await poll(async () => (await (await fetch(`http://127.0.0.1:${cdp}/json/list`)).json()).find(t => t.type === 'page')?.webSocketDebuggerUrl, 'chrome at ' + o.chrome);

const ws = new WebSocket(wsUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0; const pending = new Map(), errors = [];
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); return m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 4000));
};
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
async function js(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
const until = (expr, ms = 60000) => poll(() => js(expr), expr, ms);

const step = (ms, frames = Math.round(ms * .06)) => js(`__motion.step(${ms}, ${frames})`);
const stats = { size: o.size, dpr: +o.dpr, mobile: o.mobile, shots: {} };
// eye and target relative to the pond: [radii out along the tee->pond line, metres over the water], looking at [radii, metres]
const SHOTS = { pond: [[-1.55, 1.7], [.6, -.5]], 'pond-high': [[-2.1, 11], [.1, 0]], 'pond-shore': [[-1.28, 1.1], [-.6, -.4]] };
try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: +o.dpr, mobile: o.mobile });
  if (o.mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('chains.coach', '["aim","throw","both"]'); } catch {}` });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${clock})(${+o.seed})` });
  if (o.course) await send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('chains.course', ${JSON.stringify(o.course)}); } catch {}` });
  await send('Page.navigate', { url: o.url || `http://localhost:${port}/` });
  await until(`!!(window.__chains && __chains.course && __chains.hero)`, 120000);
  const q = { full: 'high', lite: 'low' }[o.quality] || o.quality;
  if (q && await js('__chains.G.settings.quality') !== q) { await js(`document.querySelector('#qualSeg [data-v="${q}"]').click()`); await until(`__chains.course.quality === '${q}' && __chains.G.settings.quality === '${q}'`); }
  stats.quality = await js('__chains.G.settings.quality');
  await settle(js); await step(1000);
  await js(`document.getElementById('btnSolo').click()`);
  for (let i = 0; !(await js(`__chains.G.phase === 'intro'`)); i++) { if (i > 1800) throw new Error('no intro'); await step(1000 / 60, 1); }
  await js(`(() => { const c = __chains; while (c.G.phase === 'intro') { c.G.introT = 10; c.nextTurn(); } })()`); await step(2500);
  if (!(await js(`__chains.holes.findIndex(h => h.ponds.length)`) >= 0)) throw new Error('no pond on this course');
  for (const [name, [eye, look]] of Object.entries(SHOTS)) {
    // the lens is pinned in scene.onBeforeRender (after the rig has placed it), HUD hidden; the frame loop, fog and LOD run as in play
    await js(`(() => { const c = __chains, T = c.THREE, h = c.holes.find(h => h.ponds.length), p = h.ponds[0], dx = p.x - h.tee[0], dz = p.z - h.tee[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, r = Math.max(p.rx, p.rz);
      const at = ([k, y]) => new T.Vector3(p.x + ux * k * r, p.level + y, p.z + uz * k * r), e = at(${JSON.stringify(eye)}), t = at(${JSON.stringify(look)});
      e.y = Math.max(e.y, c.world.height(e.x, e.z) + 1.2); document.body.classList.add('shots-world');
      if (!document.getElementById('shots-world-css')) { const s = document.createElement('style'); s.id = 'shots-world-css'; s.textContent = 'body.shots-world > :not(canvas){visibility:hidden!important}'; document.head.append(s); }
      c.scene.onBeforeRender = (r_, s_, cam) => { if (cam !== c.camera) return; cam.position.copy(e); cam.lookAt(t); cam.updateMatrixWorld(); }; })()`);
    await step(1500);
    stats.shots[name] = await js(`(() => { const c = __chains, info = c.renderer.info; info.autoReset = false; info.reset(); c.renderFrame(); const calls = info.render.calls, tris = info.render.triangles; info.autoReset = true; return { calls, tris }; })()`);
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 90 });
    writeFileSync(join(out, name + '.jpeg'), Buffer.from(data, 'base64'));
    console.log(`${name}: ${join(out, name + '.jpeg')}  calls ${stats.shots[name].calls}  tris ${stats.shots[name].tris}`);
  }
  stats.errors = errors; writeFileSync(join(out, 'stats.json'), JSON.stringify(stats, null, 2));
  if (errors.length) console.log(`${errors.length} console error(s), see stats.json`);
  process.exit(0);
} catch (e) {
  stats.errors = errors; stats.failure = String(e?.stack || e); writeFileSync(join(out, 'stats.json'), JSON.stringify(stats, null, 2));
  console.error('shots failed:', e?.message || e, errors.length ? `\n${errors.join('\n')}` : ''); process.exit(1);
}
