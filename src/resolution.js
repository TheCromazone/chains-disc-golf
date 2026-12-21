// Estimate sustained pressure in seconds, independently of the display's
// refresh rate. A stable 30 Hz WebView should keep its native resolution.
export function canResizeScene(game) {
  // Keep the same buffers until the landing shot cuts to the next player.
  return !game.flight && !game.pending && game.phase !== 'windup' &&
    game.phase !== 'release' && game.phase !== 'result' && game.phase !== 'loading';
}

export function createResolutionController(mobile) {
  const slow = 1 / (mobile ? 28 : 49), fast = 1 / (mobile ? 42 : 57);
  const floor = mobile ? .75 : .60;
  let grace = 3, pressure = 0;
  return {
    restart() { grace = 3; pressure = 0; },
    sample(dt, average, scale, canResize) {
      if (grace > 0) { grace -= dt; return scale; }
      if (average > slow) pressure = Math.min(2, Math.max(0, pressure) + dt);
      else if (average < fast) pressure = Math.max(-5, Math.min(0, pressure) - dt);
      else pressure = 0;
      if (!canResize || (pressure < 2 && pressure > -5)) return scale;
      const next = scale + (pressure > 0 ? -.1 : .05);
      pressure = 0;
      return Math.round(Math.min(1, Math.max(floor, next)) * 100) / 100;
    },
  };
}
