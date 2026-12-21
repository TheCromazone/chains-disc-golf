import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { resultOf } from '../src/physics.js';

const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const ui = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
function section(source, from, to) {
  const a = source.indexOf(from), b = source.indexOf(to, a + 1);
  assert.ok(a >= 0 && b > a, from);
  return source.slice(a, b);
}

test('guard the second tap across screens, including the leave dialog, only at the old position', () => {
  let click, now = 1000;
  const panel = { classList: { contains: () => true, remove() {} } };
  const ctx = vm.createContext({ performance: { now: () => now }, $: () => panel,
    document: { addEventListener(_, fn) { click = fn; } } });
  vm.runInContext(section(ui, '// A double tap', 'export const hide').replace('export const show', 'var show'), ctx);
  function tap(screen, x = 10) {
    now += 55;
    let blocked = false;
    click({ isTrusted: true, detail: 1, target: { closest: sel => sel.includes(screen) ? screen : null },
      clientX: x, clientY: 100, preventDefault() { blocked = true; }, stopPropagation() {} });
    return blocked;
  }
  tap('dialog');
  ctx.show('menu');
  assert.equal(tap('.overlay'), true);
  assert.equal(tap('.overlay', 90), false);
  ctx.show('setup');
  assert.equal(tap('.overlay', 220), false);
  assert.equal(tap('.overlay', 220), false, 'two additions in one screen');
  ctx.show('menu');
  assert.equal(tap('.overlay', 220), true);
  now += 400;
  assert.equal(tap('.overlay', 220), false);
});

// Isolate the real transition handlers from the renderer. Resolve the model
// download, scene rebuild and network events in deliberately different orders.
function lobby() {
  const noop = () => {}, calls = [], visible = new Set(['courses']);
  const G = { phase: 'menu', settings: {}, courseId: 'A' };
  const prep = { hidden: true, querySelector: () => ({}), classList: { remove: noop } };
  const models = Promise.withResolvers(), build = Promise.withResolvers();
  const ctx = vm.createContext({ G, cam: { mode: 'courses' }, $: () => prep, renderer: {}, sfx: { click: noop },
    UI: { seg(_, fn) { ctx.graphics = fn; }, show: id => visible.add(id), hide: id => visible.delete(id), toast: noop, menuError: text => { ctx.error = text; } },
    courseById: id => ({ id, name: id }), document: {}, resize: noop, upgradeBodies: noop, makeHero: noop,
    loadModels: () => models.promise, prepFrame: async () => {}, updateCamera: noop,
    applyCourse: async id => { calls.push(id); if (id === 'B') await build.promise; G.courseId = id; },
    clearPlayers: noop, hero: { group: {} }, input: { cancel: noop }, celebration: { clear: noop },
    disconnectTimers: new Map(), preview: {}, course: { setHole: noop }, placeHero: noop, matches: { refreshBadge: noop }, roomMark: noop,
    saveLocal: noop, updateHub: noop, stats: { endRound: noop }, minimap: { hide: noop } });
  vm.runInContext('let startRun = 0, deferredNet = [];\n' +
    section(main, 'let courseQueue', 'async function applyCourse') +
    section(main, 'let gfxSwitch', '// Mobile\'s full-detail') +
    section(main, 'async function chooseCourse', "$('btnCoursesBack')") +
    section(main, 'function toMenu()', '// ---------- gestures'), ctx);
  return { ctx, G, prep, models, build, calls, visible };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('a delayed graphics change cannot undo a course selection', async () => {
  const { ctx, models, build, G, calls } = lobby();
  ctx.graphics('high');
  const selecting = ctx.chooseCourse('B');
  await settle();
  models.resolve();
  await settle();
  build.resolve();
  await selecting;
  await vm.runInContext('gfxSwitch', ctx);
  assert.equal(G.courseId, 'B', calls.join(' → '));
  assert.equal(vm.runInContext('wantedCourse', ctx), 'B');
  assert.equal(calls.at(-1), 'B');
});
test('a newer round owns the camera and progress indicator', async () => {
  const { ctx, G, prep, build, visible } = lobby();
  const selecting = ctx.chooseCourse('B');
  await settle();
  G.phase = 'loading';
  vm.runInContext('startRun++', ctx);
  ctx.cam.mode = 'intro';
  build.resolve();
  await selecting;
  assert.equal(visible.has('menu'), false);
  assert.equal(ctx.cam.mode, 'intro');
  assert.equal(prep.hidden, false);
});
test('leaving during preparation releases the menu immediately', () => {
  const { ctx, G, prep } = lobby();
  G.phase = 'loading';
  prep.hidden = false;
  ctx.toMenu();
  assert.equal(prep.hidden, true);
  assert.equal(G.phase, 'menu');
});
test('a failed selection releases preparation and reports outside the HUD', async () => {
  const { ctx, build, prep, G } = lobby();
  const pending = ctx.chooseCourse('B');
  await settle();
  build.reject(new Error('course unavailable'));
  await pending;
  assert.match(ctx.error, /could not load/i);
  assert.equal(prep.hidden, true);
  assert.equal(vm.runInContext('wantedCourse', ctx), G.courseId);
});
test('a superseded queued course is skipped', async () => {
  const { ctx, calls } = lobby();
  await Promise.all([ctx.loadCourse('A'), ctx.loadCourse('C')]);
  assert.deepEqual(calls, ['C']);
});
test('a splash leaves room on a dry bank without moving the impact or adding a second stroke', () => {
  const state = { ob: true, mode: 'water', p: [2, 0, 0], start: [-6, 1, 0], lastIn: [-.01, 1, 0] };
  const world = { inBounds: () => true, height: () => .1, inWater: x => x > 0 };
  const r = resultOf(state, world);
  assert.ok(r.lie[0] < -.55 && r.lie[0] >= -.82);
  assert.deepEqual(r.rest, state.p);
  assert.equal(r.thrown, 8);
  assert.equal(r.ob, true);
  assert.equal(resultOf(state, { ...world, inBounds: () => false }).lie[0], -.01);
  assert.equal(resultOf({ ...state, mode: 'ob' }, world).lie[0], -.01);
});
