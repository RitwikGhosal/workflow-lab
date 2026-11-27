import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, wrap } from '../src/controller.js';

test('wrapping handles both edges and multiple world crossings', () => {
  for (const [value, expected] of [[0, 0], [10, 0], [-1, 9], [31, 1], [-31, 9]])
    assert.equal(wrap(value!, 10), expected);
});
test('feedforward controller applies weights, biases and tanh in both layers', () => {
  const output = evaluate({ inputWeights: [[2, -1]], hiddenBiases: [0.5], outputWeights: [[3], [-2]], outputBiases: [-0.1, 0.2] }, [0.5, 1]);
  assert.ok(Math.abs(output[0]! - 0.8581679824824766) < 1e-9);
  assert.ok(Math.abs(output[1]! - -0.6195252852353766) < 1e-9);
});
