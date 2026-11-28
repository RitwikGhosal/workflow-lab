import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createExperiment } from '../src/experiment.js';

test('seeded experiments replay with stable identities and retained provenance', () => {
  const a = createExperiment({ seed: 42 });
  const b = createExperiment({ seed: 42 });
  a.advance(37); b.advance(37);
  assert.deepEqual(a.observe(), b.observe());
  assert.equal(a.observe().tick, 37);
  assert.equal(a.observe().simulationVersion, '0.5.0');
  assert.equal(a.observe().seed, 42);
  assert.deepEqual(a.observe().organisms.map(o => o.id), Array.from({ length: 500 }, (_, i) => i));
  assert.notDeepEqual(a.observe(), createExperiment({ seed: 43 }).observe());
});

test('observing at different rendering cadences does not change tick advancement', () => {
  const headless = createExperiment({ seed: 7, config: { population: 8, width: 3, height: 2, reproductionThreshold: 1e9 } });
  const browser = createExperiment({ seed: 7, config: { population: 8, width: 3, height: 2, reproductionThreshold: 1e9 } });
  const initial = headless.observe();
  headless.advance(200);
  for (const count of [1, 9, 40, 70, 80]) {
    browser.advance(count);
    const snapshot = browser.observe();
    snapshot.organisms[0]!.x = -999;
    snapshot.organisms[0]!.controller.outputBiases[0] = 999;
    snapshot.config.width = 999;
  }
  assert.deepEqual(browser.observe(), headless.observe());
  for (const o of headless.observe().organisms) {
    assert.ok(o.x >= 0 && o.x < 3 && o.y >= 0 && o.y < 2);
    assert.deepEqual(o.controller, initial.organisms[o.id]!.controller);
  }
  assert.notEqual(headless.observe().organisms[0]!.x, initial.organisms[0]!.x);
});

test('invalid seeds, configuration and tick counts fail explicitly', () => {
  for (const seed of [-1, 1.2, NaN, 2 ** 32]) assert.throws(() => createExperiment({ seed }));
  for (const config of [{ width: 0 }, { population: 1.5 }, { hiddenUnits: 257 }, { tickSeconds: Infinity }, { maxSpeed: -1 }])
    assert.throws(() => createExperiment({ seed: 0, config }));
  const run = createExperiment({ seed: 0, config: { population: 1 } });
  for (const ticks of [-1, 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => run.advance(ticks));
  run.advance(0);
  assert.equal(run.observe().tick, 0);
});

test('caller changes to creation options cannot rewrite run provenance', () => {
  const options = { seed: 42, config: { population: 2 } };
  const run = createExperiment(options);
  options.seed = 99; options.config.population = 10;
  assert.equal(run.observe().seed, 42);
  assert.equal(run.observe().config.population, 2);
});

test('JSON configuration rejects unknown keys including prototype property names', () => {
  for (const key of ['typo', 'toString', 'constructor', '__proto__'])
    assert.throws(() => createExperiment({ seed: 0, config: JSON.parse(`{"population":1,"${key}":1}`) }), /Unknown configuration/);
});
