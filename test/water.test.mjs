// water.js skyline: the per-pond tree line the Lite reflection is cut from (tan of the elevation per azimuth bin, and how
// far off the crown that sets it stands).
import test from 'node:test';
import assert from 'node:assert/strict';
import { skyline } from '../src/water.js';

const pond = { x: 10, z: -5, level: 2 }, flat = () => 2;   // ground level with the water: no hills

test('a tree east of the pond raises the eastern bins only, to its top over its distance', () => {
  const { row, far } = skyline(pond, [{ x: 50, y: 2, z: -5, h: 20, fr: 4 }], flat);
  assert.equal(row.length, 128);
  const east = 64, west = 0;   // azimuth 0 (toward +x) sits mid-row, the seam is due west
  assert.ok(Math.abs(Math.max(row[east - 1], row[east]) - 20 / 40) < .02, `top 20 m at 40 m: tan .5, got ${row[east]}`);
  assert.equal(row[west], 0);
  assert.ok(Math.abs(far[east] - 40 / 230) < 1e-6 && far[west] === 1);
  assert.ok(row[east + 8] === 0, 'a 4 m crown at 40 m spans ~6 degrees, not 22');
});

test('hills show without trees, and a tree on the pond or beyond 230 m is ignored', () => {
  const hill = (x, z) => x > 60 ? 12 : 2;
  const { row } = skyline(pond, [{ x: 11, y: 2, z: -5, h: 20, fr: 4 }, { x: 400, y: 2, z: -5, h: 30, fr: 6 }], hill);
  assert.ok(row[64] > .07 && row[64] < .2, `a 10 m rise 60-200 m east, got ${row[64]}`);
  assert.equal(row[0], 0);
});
