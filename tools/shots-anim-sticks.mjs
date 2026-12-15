// Stick-figure filmstrips of a clip straight from the shared keys (no browser, no bake): the fast look at a beat edit before
// ?liveclips and the Blender bake. Side-on like the reference footage (the target on the left; --front: from the target).
//   node tools/shots-anim-sticks.mjs --clip backhand [--from .3 --to 1 --n 12] [--front] [--out art/qa/anim]
// Throwing arm red, off arm blue, front (throwing-side) leg orange, rear leg green, the disc magenta. Needs Python + Pillow.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { keysFor, poseAt } from '../src/throw-poses.js';
import { fk } from './throw-fk.mjs';
const { values: o } = parseArgs({ options: { clip: { type: 'string', default: 'backhand' }, from: { type: 'string', default: '0' }, to: { type: 'string', default: '1' }, n: { type: 'string', default: '12' }, front: { type: 'boolean', default: false }, out: { type: 'string', default: 'art/qa/anim' } } });
const frames = Array.from({ length: +o.n }, (_, i) => { const t = +o.from + (+o.to - +o.from) * i / (+o.n - 1), f = fk(poseAt(keysFor(o.clip), t)), W = f.W, P = j => W[j].p;
  return { t: +t.toFixed(3), lines: [['#888', [P('root'), P('spine'), P('head'), [P('head')[0] + W.head.m[1] * .2, P('head')[1] + W.head.m[4] * .2, P('head')[2] + W.head.m[7] * .2]]], ['#444', [P('shL'), P('spine'), P('shR')]], ['#444', [P('hipL'), P('root'), P('hipR')]],
    ['#2a6fdb', [P('shL'), P('elL'), f.handL]], ['#2e9d4e', [P('hipL'), P('knL'), f.soleL, f.toeL]], ['#e8862a', [P('hipR'), P('knR'), f.soleR, f.toeR]], ['#d92b2b', [P('shR'), P('elR'), f.handR]]], disc: f.handR, nose: [P('head')[0] - W.head.m[2] * .12, P('head')[1] + .12 - W.head.m[5] * .12, P('head')[2] - W.head.m[8] * .12] }; });
const PY = `import sys, json
from PIL import Image, ImageDraw
d = json.loads(sys.stdin.read()); F = d['frames']; W, H, S = 240, 300, 150
img = Image.new('RGB', (W * len(F), H), '#f4f1ea'); g = ImageDraw.Draw(img)
for i, f in enumerate(F):
    ox = i * W + W // 2
    def P(p): return (ox + (-p[0] if d['front'] else p[2] - d['cz']) * S, H - 22 - p[1] * S)
    g.line([(i * W, H - 22), (i * W + W, H - 22)], fill='#b9b3a5'); g.line([(i * W, 0), (i * W, H)], fill='#ddd')
    for col, pts in f['lines']: g.line([P(p) for p in pts], fill=col, width=4)
    hx, hy = P(f['lines'][0][1][2]); g.ellipse((hx - 9, hy - 22, hx + 9, hy - 4), outline='#555', width=2); nx, ny = P(f['nose']); g.line([(hx, hy - 13), (nx, ny)], fill='#111', width=3)
    x, y = P(f['disc']); g.ellipse((x - 13, y - 3, x + 13, y + 3), fill='#e6199b'); g.text((i * W + 6, 4), str(f['t']), fill='#000')
img.save(d['out'])`;
mkdirSync(o.out, { recursive: true });
const out = `${o.out}/sticks-${o.clip}${o.front ? '-front' : ''}.png`, cz = frames.reduce((s, f) => s + f.lines[0][1][0][2], 0) / frames.length;
const r = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['-c', PY], { input: JSON.stringify({ frames, front: o.front, cz, out }), encoding: 'utf8' });
if (r.status !== 0) { console.error(r.stderr); process.exit(1); } console.log(out);
