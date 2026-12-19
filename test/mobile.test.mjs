import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canResizeScene, createResolutionController } from '../src/resolution.js';
import { setupInput } from '../src/input.js';

test('hold buffers after flight until the next turn even with recovery queued', () => {
  const c = createResolutionController(false);
  let scale = .8;
  for (const phase of ['windup', 'release', 'flight', 'result']) {
    for (let i = 0; i < 240; i++) scale = c.sample(1/60, 1/60, scale,
      canResizeScene({ phase, flight: phase === 'flight' }));
    assert.equal(scale, .8);
  }
  assert.equal(c.sample(1/60, 1/60, scale, canResizeScene({ phase: 'aim' })), .85);
});

test('stable mobile cadence, startup, pressure, recovery and flight lock', () => {
  const controller = createResolutionController(true);
  let scale = 1;
  const run = (fps, seconds, resize = true) => {
    for (let i=0; i<fps*seconds; i++) scale = controller.sample(1/fps, 1/fps, scale, resize);
    return scale;
  };
  for (const rate of [30, 36, 42, 48]) assert.equal(run(rate, 14), 1);
  controller.restart();
  assert.equal(run(20, 4), 1);
  assert.equal(run(20, 5, false), 1);
  assert.equal(run(20, 1), .9);
  assert.equal(run(20, 12), .75);
  assert.equal(run(60, 28), 1);
  const desktop = createResolutionController(false);
  for (let i=0; i<600; i++) scale = desktop.sample(1/40, 1/40, scale, true);
  assert.equal(scale, .6);
});

test('without pointer capture a HUD crossing keeps motion and commits once, or cancels', () => {
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  globalThis.innerWidth = 390; globalThis.innerHeight = 844;
  const sceneEl = new EventTarget();
  const padEl = Object.assign(new EventTarget(), {
    contains: el => el === padEl,
    getBoundingClientRect: () => ({left: 0, top: 600, width: 390, height: 244}),
    setPointerCapture() { throw Error('capture rejected'); },
  });
  const gestures = [];
  const input = setupInput({ sceneEl, padEl, getThrow: () => 'backhand',
    onAim() {}, onGesture: g => gestures.push(g) });
  const send = (el, type, x) => el.dispatchEvent(Object.assign(new Event(type, {cancelable:true}),
    { pointerType: 'touch', pointerId: 1, clientX: x, clientY: 705 }));
  try {
    for (const end of ['pointerup','pointercancel']) {
      send(padEl,'pointerdown',100);
      send(window,'pointermove',235);
      assert.equal(gestures.at(-1).state, 'move');
      assert.ok(gestures.at(-1).progress > .6);
      send(window,end,299);
      send(padEl,end,299);
      assert.equal(gestures.at(-1).state, end === 'pointerup' ? 'end' : 'cancel');
    }
    assert.equal(gestures.filter(g => g.state === 'end').length, 1);
  } finally {
    input.dispose();
    for (const k of ['window','document','innerWidth','innerHeight']) delete globalThis[k];
  }
});
