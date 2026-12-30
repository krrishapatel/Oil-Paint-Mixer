import test from 'node:test';
import assert from 'node:assert/strict';
import { deltaE } from '../src/color.js';

test('CIEDE2000 matches published test pairs', () => {
  for (const [a, b, want] of [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425], [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644], [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ]) assert.ok(Math.abs(deltaE(a, b) - want) < 1e-3, `${deltaE(a, b)} vs ${want}`);
});
