import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createExperiment } from '../src/experiment.js';

const config = { population: 1, initialEnergy: 80, reproductionThreshold: 80,
  metabolismRate: 0, movementCost: 0, consumptionRate: 0, trailLength: 3 };

test('inspection connects current inputs, neural computation, ancestry and bounded tick trails without changing replay', () => {
  const run = createExperiment({ seed: 42, config });
  const control = createExperiment({ seed: 42, config });
  run.advance(1); control.advance(1);
  const before = run.observe();
  const child = run.inspect(1)!;
  assert.equal(child.status, 'alive');
  assert.equal(child.ancestry.parentId, 0);
  assert.equal(child.ancestry.depth, 1);
  assert.equal(child.trail[0]!.tick, 1);
  assert.equal(child.neural!.inputs.length, 8);
  assert.equal(child.neural!.hidden.length, 6);
  const inputs = child.neural!.inputs.map(input => input.value);
  assert.equal(inputs[5], 0.35); // 80 energy minus reproduction cost, split equally, normalized by 100.
  const predictedSpeed = (child.neural!.outputs[0]!.value + 1) / 2 * before.config.maxSpeed;
  const predictedTurn = child.neural!.outputs[1]!.value * before.config.maxTurnRate;
  assert.equal(child.neural!.outputs[0]!.label, 'Throttle [-1,1]');
  assert.equal(child.neural!.tick, before.tick);
  child.organism!.controller.hiddenBiases[0] = 999;
  child.trail[0]!.x = -999;
  assert.deepEqual(run.observe(), before);
  run.advance(1); control.advance(1);
  assert.ok(Math.abs(run.inspect(1)!.organism!.speed - predictedSpeed) < 1e-12);
  assert.equal(run.inspect(1)!.organism!.turnRate, predictedTurn);
  run.advance(4); control.advance(4);
  assert.deepEqual(run.observe(), control.observe());
  assert.deepEqual(run.inspect(1)!.trail.map(point => point.tick), [4, 5, 6]);
  assert.equal(run.inspect(999), null);
});

test('descendant samples retain immutable provenance, survive source death, and evict oldest samples', () => {
  const run = createExperiment({ seed: 7, runId: 'inspection-run', config: { ...config,
    sampleRetention: 2, tickSeconds: 1, metabolismRate: 5 } });
  // Initial energy pays metabolism before reproduction.
  const fertile = createExperiment({ seed: 7, runId: 'inspection-run', config: { ...config,
    initialEnergy: 85, sampleRetention: 2, tickSeconds: 1, metabolismRate: 5 } });
  fertile.advance(1);
  const before = fertile.observe();
  const sample = fertile.sampleController(1);
  const original = structuredClone(sample);
  assert.equal(sample.runId, 'inspection-run');
  assert.equal(sample.tick, 1);
  assert.deepEqual(sample.source, { id: 1, parentId: 0, depth: 1, birthTick: 1 });
  assert.deepEqual(sample.config, before.config);
  assert.equal(sample.simulationVersion, before.simulationVersion);
  sample.controller.inputWeights[0]![0] = 999;
  sample.config.maxSpeed = 999;
  assert.deepEqual(fertile.observe().samples[0], original);
  const observed = fertile.observe(); observed.samples[0]!.controller.outputBiases[0] = 999;
  assert.deepEqual(fertile.observe().samples[0], original);
  const control = createExperiment({ seed: 7, runId: 'inspection-run', config: before.config });
  control.advance(1);
  fertile.advance(2); control.advance(2);
  assert.deepEqual({ ...fertile.observe(), samples: [] }, control.observe());
  fertile.sampleController(1); fertile.sampleController(1);
  assert.deepEqual(fertile.observe().samples.map(s => s.sampleId), [1, 2]);
  const saved = fertile.observe().samples;
  fertile.advance(100);
  assert.deepEqual(fertile.observe().samples, saved);
  assert.equal(fertile.inspect(1)!.status, 'dead');
  assert.equal(fertile.inspect(1)!.neural, null);
  assert.equal(fertile.inspect(1)!.organism, null);
  assert.throws(() => fertile.sampleController(1), /living descendant/);
  assert.throws(() => run.sampleController(0), /living descendant/);
  assert.throws(() => run.sampleController(999), /living descendant/);
});

test('dead trails are bounded and retain death positions without stale neural data', () => {
  const run = createExperiment({ seed: 3, config: { population: 3, initialEnergy: 1,
    tickSeconds: 1, metabolismRate: 1, deadTrailRetention: 1, trailLength: 1 } });
  run.advance(1);
  assert.deepEqual(run.inspect(0)!.trail, []);
  assert.equal(run.inspect(2)!.trail.length, 1);
  assert.equal(run.inspect(2)!.trail[0]!.tick, 1);
  assert.equal(run.inspect(2)!.neural, null);
  assert.deepEqual(run.inspect(2)!.ancestry, { id: 2, parentId: null, depth: 0, birthTick: 0 });
});

test('inspection retention settings are validated and recorded', () => {
  for (const key of ['trailLength', 'deadTrailRetention', 'sampleRetention'] as const) {
    for (const value of [0, -1, 1.5, 10001, Infinity])
      assert.throws(() => createExperiment({ seed: 1, config: { [key]: value } }), new RegExp(key));
    assert.equal(createExperiment({ seed: 1, config: { [key]: 7 } }).observe().config[key], 7);
  }
  assert.throws(() => createExperiment({ seed: 1, runId: '' }), /runId/);
});
