import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createExperiment, restoreExperiment } from '../src/experiment.js';

test('a serialized checkpoint restores an independent complete history and continues exactly', () => {
  const run = createExperiment({ seed: 42, runId: 'checkpoint-history', config: {
    population: 2, width: 5, height: 4, foodPatchCount: 2, consumptionRadius: 10,
    initialEnergy: 80, reproductionThreshold: 70, reproductionCost: 1, metabolismRate: 0,
    movementCost: 0, consumptionRate: 60, foodReplenishmentRate: 60, sampleRetention: 2,
    measurementIntervalTicks: 2, trailLength: 3,
  } });
  run.advance(5);
  const descendant = run.observe().organisms.find(o => o.parentId !== null)!;
  for (let i = 0; i < 4; i++) run.sampleController(descendant.id);
  const checkpoint = JSON.parse(JSON.stringify(run.checkpoint()));
  const preserved = structuredClone(checkpoint);
  const restored = restoreExperiment(checkpoint);
  assert.deepEqual(restored.observe(), run.observe());
  for (const o of run.observe().ancestry) assert.deepEqual(restored.inspect(o.id), run.inspect(o.id));
  assert.deepEqual(restored.sampleController(descendant.id), run.sampleController(descendant.id));
  const birthsAtSave = run.observe().births;
  run.advance(120);
  for (const ticks of [1, 49, 70]) restored.advance(ticks);
  assert.ok(run.observe().births > birthsAtSave);
  assert.notEqual(run.observe().randomState, preserved.state.randomState);
  assert.deepEqual(restored.observe(), run.observe());
  assert.deepEqual(checkpoint, preserved);
  checkpoint.state.organisms[0].controller.outputBiases[0] = 999;
  checkpoint.state.config.width = 999;
  assert.deepEqual(restored.observe(), run.observe());
});

test('restoration rejects corrupt, incomplete and unsupported checkpoints explicitly', () => {
  const run = createExperiment({ seed: 7, config: { population: 1 } });
  const mutations: ((c: any) => void)[] = [
    c => { c.formatVersion = 2; }, c => { c.state.simulationVersion = 'future'; },
    c => { delete c.state.config.mutationAmplitude; }, c => { c.state.config.extra = 1; },
    c => { c.state.randomState = -1; }, c => { c.nextId = 0; },
    c => { c.state.organisms[0].controller.hiddenBiases.pop(); },
    c => { c.state.organisms[0].controller.outputBiases[0] = Infinity; },
    c => { c.state.ancestry[0].parentId = 0; }, c => { c.state.organisms[0].x = -1; },
    c => { c.state.outcome = 'extinct'; }, c => { c.state.measurements.history = []; },
    c => { c.state.measurements.individuals[0].deathTick = 0; },
    c => { c.trails = []; }, c => { c.deadTrailIds = [0]; },
    c => { c.nextSampleId = -1; }, c => { c.state.energy.metabolism = -1; },
    c => { delete c.state.measurements.current; }, c => { c.state.food[0].energy = 1e6; },
  ];
  for (const change of mutations) {
    const checkpoint = run.checkpoint(); change(checkpoint);
    assert.throws(() => restoreExperiment(checkpoint), /checkpoint/i);
  }
  for (const input of [null, {}, [], 'not JSON', run.observe()])
    assert.throws(() => restoreExperiment(input), /checkpoint/i);
});

test('restoration preserves extinction, pending births, tick-zero limits and dead-trail eviction', () => {
  for (const config of [
    { population: 3, initialEnergy: 1, metabolismRate: 60, consumptionRate: 0, deadTrailRetention: 1 },
    { population: 2, populationCeiling: 3, initialEnergy: 80, reproductionThreshold: 80, metabolismRate: 0, movementCost: 0, consumptionRate: 0 },
    { population: 1, populationCeiling: 1 },
  ]) {
    const run = createExperiment({ seed: 3, config }); run.advance(5);
    const checkpoint = run.checkpoint();
    const restored = restoreExperiment(JSON.parse(JSON.stringify(checkpoint)));
    restored.advance(100);
    assert.deepEqual(restored.observe(), run.observe());
    for (const a of run.observe().ancestry) assert.deepEqual(restored.inspect(a.id), run.inspect(a.id));
    checkpoint.state.initialControllers[0]!.controller.outputBiases[0] = 99;
    assert.notEqual(run.observe().initialControllers[0]!.controller.outputBiases[0], 99);
  }
});

test('restored retained controllers remain usable for unchanged independent matched evaluations', () => {
  const run = createExperiment({ seed: 1, config: { population: 1, initialEnergy: 80,
    reproductionThreshold: 80, metabolismRate: 0, movementCost: 0, consumptionRate: 0 } });
  run.advance(1); const sample = run.sampleController(1);
  const restored = restoreExperiment(run.checkpoint());
  const protocol = { sampleId: sample.sampleId, baselineId: 0, environmentSeeds: [101],
    durationTicks: 3, initialEnergy: 50, playbackIntervalTicks: 1 };
  assert.deepEqual(restored.compareControllers(protocol), run.compareControllers(protocol));
  assert.deepEqual(restored.observe(), run.observe());
});

test('checkpoint validation keeps complete ordered histories and accepts unordered JSON object fields', () => {
  const run = createExperiment({ seed: 4, config: { population: 2, measurementIntervalTicks: 1 } });
  run.advance(3);
  const reverseObjects = (value: any): any => Array.isArray(value) ? value.map(reverseObjects) :
    value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).reverse().map(([key, v]) => [key, reverseObjects(v)])) : value;
  assert.deepEqual(restoreExperiment(reverseObjects(run.checkpoint())).observe(), run.observe());
  for (const mutate of [
    (c: any) => c.state.measurements.history.splice(1, 1),
    (c: any) => c.state.organisms.reverse(),
    (c: any) => { c.state.initialControllers[0].controller.outputBiases[0] += 1; },
    (c: any) => { c.state.energy.replenished += 10; },
    (c: any) => { c.trails[0][1].pop(); },
  ]) {
    const checkpoint = run.checkpoint(); mutate(checkpoint);
    assert.throws(() => restoreExperiment(checkpoint), /checkpoint/i);
  }
});

test('corrupt retained controllers, historical counters and incomplete trails are rejected', () => {
  const run = createExperiment({ seed: 4, config: { population: 2, initialEnergy: 80,
    reproductionThreshold: 80, consumptionRate: 0, metabolismRate: 0, movementCost: 0, measurementIntervalTicks: 1 } });
  run.advance(3); run.sampleController(2); run.sampleController(2);
  for (const change of [
    (c: any) => { c.state.samples[0].controller.outputBiases[0] += 100; },
    (c: any) => { c.state.measurements.history[0].ecosystem.population = 999999; },
    (c: any) => { c.state.measurements.history[1].ecosystem.births += 1; },
    (c: any) => { c.state.measurements.history[0].foraging.meanFoodAcquired = 10; },
    (c: any) => { c.trails[0][1].shift(); },
    (c: any) => { c.trails[0][1].at(-1).x += 0.01; },
  ]) {
    const saved = run.checkpoint(); change(saved);
    assert.throws(() => restoreExperiment(saved), /checkpoint/i);
  }
});
