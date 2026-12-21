// The putting styles on camera: capture-motion.mjs's putt stage from another distance, so the spin putt (7-10 m) and the step
// putt (10-20 m) can be looked at beside the push putt its fixed 6.5 m shows (src/putt-style.js picks by distance).
//   node tools/shots-anim.mjs --m 9 --out art/qa/anim/putt-9 --port 8540 --size 844x390 --dpr 2 --mobile --quality low
// ponytail: runs a patched copy of capture-motion.mjs (its 6.5 m swapped for --m) rather than growing that shared tool an
// option; the plan's power stays the 6.5 m putt's, so longer putts land short: the stroke is what is looked at. Give
// capture-motion a --putt option if this is ever needed for more than a look.
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const HERE = dirname(fileURLToPath(import.meta.url)), args = process.argv.slice(2), i = args.indexOf('--m'), m = i < 0 ? 9 : +args.splice(i, 2)[1];
if (!(m > 0)) throw new Error('--m <metres>');
const src = readFileSync(join(HERE, 'capture-motion.mjs'), 'utf8'), n = src.split('* 6.5').length - 1;
if (n !== 2) throw new Error(`capture-motion.mjs places its putt differently now (${n} matches)`);
const tmp = join(HERE, '.shots-anim.tmp.mjs'); writeFileSync(tmp, src.replaceAll('* 6.5', '* ' + m));
const r = spawnSync(process.execPath, [tmp, '--clips', 'putt', ...args], { stdio: 'inherit' }); rmSync(tmp, { force: true }); process.exit(r.status ?? 1);
