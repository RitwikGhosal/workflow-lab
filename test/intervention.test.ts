import { test } from 'node:test';
import assert from 'node:assert/strict';
import { branchExperiment, createExperiment, restoreExperiment } from '../src/experiment.js';

test('control and intervention share a preserved checkpoint and reproduce independently', () => {
  const original = createExperiment({ seed: 42, runId: 'original', config: {
    population: 2, metabolismRate: 0, movementCost: 0, consumptionRate: 0,
  } });
  original.advance(5);
  const saved = original.checkpoint(), preserved = structuredClone(saved);
  const control = branchExperiment(saved, { runId: 'control', changes: {} });
  const treated = branchExperiment(saved, { runId: 'treated', changes: { metabolismRate: 60 } });
  assert.deepEqual(original.checkpoint(), preserved);
  assert.deepEqual(saved, preserved);
  assert.equal(treated.observe().branch?.tick, 5);
  assert.deepEqual(treated.observe().branch?.parentCheckpoint, preserved);
  assert.deepEqual(treated.observe().branch?.changes, { metabolismRate: 60 });
  assert.equal(treated.observe().randomState, saved.state.randomState);
  assert.deepEqual(treated.observe().initialControllers, saved.state.initialControllers);
  control.advance(10); original.advance(10); treated.advance(10);
  assert.deepEqual(control.observe().organisms, original.observe().organisms);
  assert.deepEqual(control.observe().measurements, original.observe().measurements);
  assert.ok(treated.observe().energy.living < control.observe().energy.living);
  const replay = branchExperiment(JSON.parse(JSON.stringify(saved)), { runId: 'treated', changes: { metabolismRate: 60 } });
  replay.advance(3); replay.advance(7);
  assert.deepEqual(replay.checkpoint(), treated.checkpoint());
  const restored = restoreExperiment(JSON.parse(JSON.stringify(treated.checkpoint())));
  restored.advance(10); treated.advance(10);
  assert.deepEqual(restored.checkpoint(), treated.checkpoint());
});

test('invalid interventions reject atomically and retained samples keep their original provenance', () => {
  const original = createExperiment({ seed: 7, runId: 'source', config: { population: 1,
    initialEnergy: 80, reproductionThreshold: 80, metabolismRate: 0, movementCost: 0, consumptionRate: 0 } });
  original.advance(1); original.sampleController(1);
  const saved = original.checkpoint();
  for (const changes of [{ hiddenUnits: 8 }, { foodSectorCount: 8 }, { controller: {} },
    { width: 10 }, { tickSeconds: 1 }, { metabolismRate: -1 }, { mutationProbability: 2 },
    { consumptionRate: NaN }, { reproductionCost: 90 }, null, []]) {
    assert.throws(() => branchExperiment(saved, { runId: 'invalid', changes } as any));
    assert.deepEqual(original.checkpoint(), saved);
  }
  assert.throws(() => branchExperiment(saved, { runId: 'source', changes: {} }));
  const branch = branchExperiment(saved, { runId: 'branch', changes: { sensorRange: 40, mutationAmplitude: 0.2 } });
  assert.deepEqual(branch.observe().samples, saved.state.samples);
  branch.sampleController(1);
  const restored = restoreExperiment(branch.checkpoint());
  assert.deepEqual(restored.observe(), branch.observe());
  const nested = branchExperiment(restored.checkpoint(), { runId: 'nested', changes: { metabolismRate: 1 } });
  assert.deepEqual(restoreExperiment(nested.checkpoint()).observe(), nested.observe());
  const corrupt = nested.checkpoint(); corrupt.state.branch!.tick++;
  assert.throws(() => restoreExperiment(corrupt), /checkpoint.*provenance/i);
});

test('terminal branches retain outcomes and pending births under changed future conditions', () => {
  for (const config of [
    { population: 2, populationCeiling: 3, initialEnergy: 80, reproductionThreshold: 80, metabolismRate: 0, movementCost: 0, consumptionRate: 0 },
    { population: 1, initialEnergy: 1, metabolismRate: 60, consumptionRate: 0 },
  ]) {
    const original = createExperiment({ seed: 9, config }); original.advance(5);
    const branch = branchExperiment(original.checkpoint(), { runId: 'terminal', changes: { reproductionThreshold: 90 } });
    const restored = restoreExperiment(branch.checkpoint()); restored.advance(100);
    assert.deepEqual(restored.checkpoint(), branch.checkpoint());
    assert.deepEqual(restored.observe().interruption, original.observe().interruption);
    assert.equal(restored.observe().outcome, original.observe().outcome);
  }
});

test('recorded mutation conditions reproduce offspring and preserve matched evaluation compatibility', () => {
  const original = createExperiment({ seed: 42, config: { population: 1, width: 5, height: 4,
    foodPatchCount: 2, consumptionRadius: 10, initialEnergy: 80, reproductionThreshold: 70,
    reproductionCost: 1, metabolismRate: 0, movementCost: 0, consumptionRate: 60,
    foodReplenishmentRate: 60, sampleRetention: 2, measurementIntervalTicks: 2 } });
  original.advance(3); original.sampleController(1);
  const saved = original.checkpoint();
  const options = { runId: 'mutation-treatment', changes: { mutationProbability: 1, mutationAmplitude: 0.5 } };
  const branch = branchExperiment(saved, options), replay = branchExperiment(saved, options);
  branch.advance(120); replay.advance(7); replay.advance(113);
  assert.ok(branch.observe().births > saved.state.births);
  assert.notEqual(branch.observe().randomState, saved.state.randomState);
  assert.deepEqual(branch.checkpoint(), replay.checkpoint());
  assert.deepEqual(original.checkpoint(), saved);
  const restored = restoreExperiment(JSON.parse(JSON.stringify(branch.checkpoint())));
  const protocol = { sampleId: 0, baselineId: 0, environmentSeeds: [101],
    durationTicks: 3, initialEnergy: 50, playbackIntervalTicks: 1 };
  assert.deepEqual(restored.compareControllers(protocol), branch.compareControllers(protocol));
  assert.deepEqual(restored.checkpoint(), branch.checkpoint());
});
