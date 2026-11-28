import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createExperiment } from '../src/experiment.js';

const config = { population: 1, initialEnergy: 80, reproductionThreshold: 80,
  metabolismRate: 0, movementCost: 0, consumptionRate: 0, mutationProbability: 0 };
function sampledRun() {
  const run = createExperiment({ seed: 42, runId: 'source-run', config });
  run.advance(1); run.sampleController(1);
  return run;
}

test('matched individual trials preserve controller provenance and equal seeded starting conditions', () => {
  const run = sampledRun();
  const before = run.observe();
  const report = run.compareControllers({ sampleId: 0, baselineId: 0,
    environmentSeeds: [101, 102], durationTicks: 4, initialEnergy: 90, playbackIntervalTicks: 2 });
  assert.equal(report.source.runId, 'source-run');
  assert.equal(report.source.tick, 1);
  assert.deepEqual(report.descendant, before.samples[0]);
  assert.deepEqual(report.baseline.controller, before.initialControllers[0]!.controller);
  assert.deepEqual(report.baseline.config, before.config);
  assert.equal(report.baseline.tick, 0);
  assert.equal(report.protocol.reproduction, 'disabled');
  assert.equal(report.protocol.config.population, 1);
  assert.equal(report.protocol.initialEnergy, 90);
  assert.deepEqual(report.trials.map(t => t.environmentSeed), [101, 102]);
  assert.equal(new Set(report.trials.map(t => t.trialId)).size, 2);
  for (const trial of report.trials) {
    assert.deepEqual(trial.baseline, trial.descendant); // No mutation: a valid null result.
    assert.deepEqual(trial.baseline.frames.map(f => f.elapsedTicks), [0, 2, 4]);
    assert.equal(trial.baseline.frames[0]!.organism!.energy, 90);
    assert.equal(trial.baseline.metrics.survivalSeconds, 4 / 60);
    assert.equal(trial.baseline.metrics.survivedHorizon, true);
    assert.equal(trial.baseline.metrics.foodAcquired, 0);
    assert.equal(trial.baseline.metrics.energySpent, 0);
    assert.equal(trial.baseline.births, 0); // Starting energy exceeds the ecological reproduction threshold.
    assert.deepEqual(trial.baseline.controller, report.baseline.controller);
  }
  assert.notDeepEqual(report.trials[0]!.baseline.frames[0]!.food, report.trials[1]!.baseline.frames[0]!.food);
  assert.deepEqual(run.observe(), before);
});

test('early deaths keep actual survival and expenditure, with no post-death food or horizon survival credit', () => {
  const run = createExperiment({ seed: 42, config: { ...config, tickSeconds: 1,
    initialEnergy: 85, metabolismRate: 5 } });
  run.advance(1); run.sampleController(1);
  const report = run.compareControllers({ sampleId: 0, baselineId: 0, environmentSeeds: [101],
    durationTicks: 5, initialEnergy: 6, playbackIntervalTicks: 1 });
  assert.equal(report.protocol.durationSeconds, 5);
  for (const result of [report.trials[0]!.baseline, report.trials[0]!.descendant]) {
    assert.deepEqual(result.metrics, { survivalSeconds: 2, survivedHorizon: false, deathTick: 2,
      foodAcquired: 0, foodRetained: 0, movement: 0, metabolism: 6, energySpent: 6 });
    assert.equal(result.frames.at(-1)!.elapsedTicks, 5);
    assert.equal(result.frames.at(-1)!.organism, null);
  }
});

test('food acquisition is measured in energy units, including surplus, with identical matched environments despite mutation', () => {
  const run = createExperiment({ seed: 42, config: { ...config, width: 1, height: 1,
    tickSeconds: 1, foodPatchCount: 1, foodPatchCapacity: 100, foodReplenishmentRate: 0,
    consumptionRadius: 2, consumptionRate: 10, mutationProbability: 1, mutationAmplitude: 2 } });
  run.advance(1); run.sampleController(1);
  const report = run.compareControllers({ sampleId: 0, baselineId: 0, environmentSeeds: [101],
    durationTicks: 3, initialEnergy: 90, playbackIntervalTicks: 2 });
  const trial = report.trials[0]!;
  assert.notDeepEqual(trial.baseline.controller, trial.descendant.controller);
  assert.deepEqual(trial.baseline.frames[0], { ...trial.descendant.frames[0],
    organism: { ...trial.descendant.frames[0]!.organism!, controller: trial.baseline.controller } });
  assert.deepEqual(trial.baseline.frames.map(f => f.elapsedTicks), [0, 2, 3]);
  for (const result of [trial.baseline, trial.descendant]) {
    assert.equal(result.metrics.foodAcquired, 30);
    assert.equal(result.metrics.foodRetained, 10);
    assert.equal(result.metrics.survivalSeconds, 3);
    assert.equal(result.births, 0);
    assert.deepEqual(result.frames.at(-1)!.organism!.controller, result.controller);
  }
});

test('repeated evaluations and edits to returned reports cannot change future ecology, baselines or retained samples', () => {
  const run = sampledRun(); const control = sampledRun();
  const options = { sampleId: 0, baselineId: 0, environmentSeeds: [100, 101],
    durationTicks: 5, initialEnergy: 20, playbackIntervalTicks: 2 };
  const first = run.compareControllers(options);
  assert.deepEqual(run.compareControllers(options), first);
  first.descendant.controller.outputBiases[0] = 999;
  first.baseline.controller.hiddenBiases[0] = 999;
  first.protocol.config.maxSpeed = 999;
  first.trials[0]!.baseline.frames[0]!.food[0]!.energy = -99;
  assert.deepEqual(run.observe(), control.observe());
  run.advance(20); control.advance(20);
  assert.deepEqual(run.observe(), control.observe());
  assert.deepEqual(run.compareControllers(options).trials, control.compareControllers(options).trials);
});

test('evaluation rejects seen, repeated or malformed environment seeds without changing the ecosystem', () => {
  const run = sampledRun(); const before = run.observe();
  const options = { sampleId: 0, baselineId: 0, environmentSeeds: [101],
    durationTicks: 2, initialEnergy: 20, playbackIntervalTicks: 1 };
  for (const environmentSeeds of [[42], [101, 101], [], [-1], [1.5], [4294967296], [NaN]])
    assert.throws(() => run.compareControllers({ ...options, environmentSeeds }), /environmentSeeds/);
  assert.deepEqual(run.observe(), before);
});

test('evaluation validates its horizon, energy, playback limits and retained controller selections', () => {
  const run = sampledRun(); const before = run.observe();
  const options = { sampleId: 0, baselineId: 0, environmentSeeds: [101],
    durationTicks: 3, initialEnergy: 20, playbackIntervalTicks: 1 };
  for (const durationTicks of [0, -1, 1.5, NaN, Infinity, 100001])
    assert.throws(() => run.compareControllers({ ...options, durationTicks }), /durationTicks/);
  for (const playbackIntervalTicks of [0, -1, 1.5, NaN, Infinity, 100001])
    assert.throws(() => run.compareControllers({ ...options, playbackIntervalTicks }), /playbackIntervalTicks/);
  for (const initialEnergy of [0, -1, NaN, Infinity, 101])
    assert.throws(() => run.compareControllers({ ...options, initialEnergy }), /initialEnergy/);
  assert.throws(() => run.compareControllers({ ...options, sampleId: 999 }), /retained descendant/);
  assert.throws(() => run.compareControllers({ ...options, baselineId: 999 }), /saved initial/);
  assert.throws(() => run.compareControllers({ ...options, durationTicks: 100000 }), /playback frames/);
  assert.deepEqual(run.observe(), before);
});

test('movement and metabolism expenditure have known units and playback cadence does not change measurements', () => {
  // Tiny parameters yield throttle so close to zero that (throttle + 1) rounds to 1:
  // speed = 2 units/s, costing 4 energy/s, plus 1 metabolic energy/s.
  const run = createExperiment({ seed: 42, config: { ...config, tickSeconds: 1,
    initialEnergy: 85, initialParameterRange: 1e-100, maxSpeed: 4, movementCost: 2, metabolismRate: 1 } });
  run.advance(1); run.sampleController(1);
  const protocol = { sampleId: 0, baselineId: 0, environmentSeeds: [101], durationTicks: 3,
    initialEnergy: 20, playbackIntervalTicks: 1 };
  const report = run.compareControllers(protocol);
  const result = report.trials[0]!.baseline;
  assert.equal(result.metrics.movement, 12);
  assert.equal(result.metrics.metabolism, 3);
  assert.equal(result.metrics.energySpent, 15);
  assert.equal(result.frames.at(-1)!.organism!.energy, 5);
  const sparse = run.compareControllers({ ...protocol, playbackIntervalTicks: 100 });
  assert.deepEqual(sparse.trials[0]!.baseline.metrics, result.metrics);
  assert.deepEqual(sparse.trials[0]!.baseline.frames.map(f => f.elapsedTicks), [0, 3]);
});

test('retained descendants can be evaluated after extinction and later ecological births still replay independently', () => {
  const makeRun = () => createExperiment({ seed: 7, runId: 'fertile', config: {
    ...config, initialEnergy: 70, reproductionThreshold: 80, tickSeconds: 1,
    width: 1, height: 1, foodPatchCount: 1, consumptionRadius: 2,
    consumptionRate: 10, foodReplenishmentRate: 10, mutationProbability: 1, metabolismRate: 1 } });
  const run = makeRun(); const control = makeRun();
  run.advance(2); control.advance(2); run.sampleController(1); control.sampleController(1);
  const options = { sampleId: 0, baselineId: 0, environmentSeeds: [100],
    durationTicks: 4, initialEnergy: 20, playbackIntervalTicks: 1 };
  run.compareControllers(options);
  run.advance(8); control.advance(8);
  assert.ok(run.observe().births > 1);
  assert.deepEqual(run.observe(), control.observe());

  const dying = createExperiment({ seed: 42, config: { ...config, tickSeconds: 1, initialEnergy: 85, metabolismRate: 5 } });
  dying.advance(1); dying.sampleController(1); dying.advance(100);
  assert.equal(dying.observe().outcome, 'extinct');
  assert.equal(dying.compareControllers(options).trials[0]!.descendant.metrics.deathTick, 4);
  assert.equal(dying.observe().outcome, 'extinct');
});
