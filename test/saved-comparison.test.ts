import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareSavedExperiments, runBatch, createExperiment, branchExperiment } from '../src/experiment.js';

const protocol = {
  batchId: 'saved', seeds: [42, 43], ticks: 3, sampleTicks: [1, 3],
  samplingPolicy: 'lowest-id-descendant' as const, baselineId: 0,
  config: { population: 1, initialEnergy: 80, reproductionThreshold: 80,
    metabolismRate: 0, movementCost: 0, consumptionRate: 0, mutationProbability: 0 },
  evaluation: { environmentSeeds: [101, 102], durationTicks: 4, initialEnergy: 50, playbackIntervalTicks: 4 },
};

test('saved comparisons preserve ecological series separately from controller trials and null outcomes', () => {
  const batch = runBatch(protocol);
  const saved = JSON.parse(JSON.stringify(batch));
  const result = compareSavedExperiments([saved]);
  assert.equal(result.histories.length, 2);
  assert.equal(result.distinctSeedHistories, 2);
  const first = result.histories[0]!;
  assert.deepEqual(first.state, batch.runs[0]!.state);
  assert.deepEqual(first.evaluations[0]!.report, batch.runs[0]!.samples[0]!.comparison);
  assert.deepEqual(first.evaluations[0]!.delta, { survivalSeconds: 0, foodAcquired: 0, energySpent: 0 });
  assert.equal(result.pairs[0]!.evaluations[0]!.matched, true);
  first.state!.config.width = 1;
  assert.equal(saved.runs[0].state.config.width, 1000);
});

test('saved branches retain intervention points and nested origins without inventing independent histories', () => {
  const run = createExperiment({ seed: 42, runId: 'original', config: protocol.config });
  run.advance(1);
  const point = run.checkpoint();
  const branch = branchExperiment(point, { runId: 'scarcity', changes: { foodReplenishmentRate: 0 } });
  branch.advance(2); run.advance(2);
  const nested = branchExperiment(branch.checkpoint(), { runId: 'nested', changes: { mutationAmplitude: 0 } });
  const result = compareSavedExperiments([run.checkpoint(), branch.checkpoint(), nested.checkpoint(), point]);
  assert.equal(result.distinctSeedHistories, 1);
  assert.equal(result.histories.length, 4);
  assert.deepEqual(result.histories[1]!.state!.branch!.parentCheckpoint, point);
  assert.deepEqual(result.pairs[0]!.configDifferences, [{ parameter: 'foodReplenishmentRate', left: 2, right: 0 }]);
  assert.equal(result.pairs[0]!.relationship, 'shared-seed-or-history');
  assert.ok(result.pairs[0]!.warnings.some(w => w.includes('not independent')));
});

test('unmatched saved protocols remain inspectable but are never labelled matched', () => {
  const a = runBatch(protocol);
  const b = runBatch({ ...protocol, batchId: 'other', evaluation: { ...protocol.evaluation, environmentSeeds: [201, 202] } });
  const result = compareSavedExperiments([a, b]);
  const pair = result.pairs.find(p => p.left === 0 && p.right === 2)!;
  assert.equal(pair.evaluations[0]!.matched, false);
  assert.match(pair.evaluations[0]!.reasons.join(), /Unmatched evaluation/);
  assert.equal(result.distinctSeedHistories, 2);
});

test('failed and missing histories remain visible; incompatible definitions and corrupt provenance are rejected', () => {
  const failed = runBatch({ ...protocol, config: { ...protocol.config, hiddenUnits: 0 } });
  const extinct = runBatch({ ...protocol, config: { ...protocol.config, initialEnergy: 1, metabolismRate: 60 } });
  const limited = runBatch({ ...protocol, config: { ...protocol.config, populationCeiling: 1 } });
  const result = compareSavedExperiments([failed, extinct, limited]);
  assert.deepEqual(result.histories.map(h => h.status), ['software-failure', 'software-failure', 'extinct', 'extinct', 'population-limit', 'population-limit']);
  assert.equal(result.histories[0]!.state, undefined);
  assert.equal(result.histories[0]!.evaluations[0]!.delta, undefined);
  for (const corrupt of [
    (b: ReturnType<typeof runBatch>) => { b.simulationVersion = 'unknown'; },
    (b: ReturnType<typeof runBatch>) => { b.runs[0]!.state!.measurements.schemaVersion = 2 as 1; },
    (b: ReturnType<typeof runBatch>) => { b.runs[0]!.samples[0]!.comparison!.trials[0]!.environmentSeed = 999; },
    (b: ReturnType<typeof runBatch>) => { b.runs[0]!.samples[0]!.comparison!.descendant.runId = 'fake'; },
    (b: ReturnType<typeof runBatch>) => { b.runs[0]!.samples[0]!.comparison!.protocol.durationSeconds = 999; },
    (b: ReturnType<typeof runBatch>) => { b.runs[0]!.state!.measurements.history[0]!.ecosystem.population = 99; },
    (b: ReturnType<typeof runBatch>) => { b.runs[0]!.samples[0]!.comparison!.protocol.durationTicks = 100001; },
  ]) {
    const batch = runBatch(protocol); corrupt(batch);
    assert.throws(() => compareSavedExperiments([batch]));
  }
});

test('saved batch protocols must agree with effective evaluations and completed horizons', () => {
  for (const corrupt of [
    (b: ReturnType<typeof runBatch>) => { b.protocol.evaluation.environmentSeeds = [501, 502]; },
    (b: ReturnType<typeof runBatch>) => { b.protocol.baselineId = 5; },
    (b: ReturnType<typeof runBatch>) => { b.protocol.ticks = 999; },
  ]) {
    const batch = runBatch(protocol); corrupt(batch);
    assert.throws(() => compareSavedExperiments([batch]));
  }
});

test('branch run records preserve inherited sample identities and isolated evaluation outcomes', () => {
  const original = createExperiment({ seed: 42, runId: 'original', config: protocol.config });
  original.advance(1); const sample = original.sampleController(1);
  const branch = branchExperiment(original.checkpoint(), { runId: 'control', changes: {} }); branch.advance(2);
  const comparison = branch.compareControllers({ ...protocol.evaluation, baselineId: 0, sampleId: sample.sampleId });
  const result = compareSavedExperiments([{ outcome: 'running', state: branch.observe(), comparison }, original.checkpoint()]);
  assert.equal(result.histories[0]!.evaluations[0]!.report!.descendant.runId, 'original');
  assert.equal(result.distinctSeedHistories, 1);
  assert.deepEqual(result.histories[0]!.evaluations[0]!.delta, { survivalSeconds: 0, foodAcquired: 0, energySpent: 0 });
});

test('saved state imports enforce the existing simulation configuration bounds', () => {
  const state = createExperiment({ seed: 42, config: { population: 1 } }).observe();
  state.config.mutationProbability = 2;
  assert.throws(() => compareSavedExperiments([{ outcome: state.outcome, state }]), /mutationProbability/);
});

test('branch seed and retained controller records cannot contradict their saved provenance', () => {
  const original = createExperiment({ seed: 42, runId: 'original', config: protocol.config });
  original.advance(1);
  const branch = branchExperiment(original.checkpoint(), { runId: 'branch', changes: {} });
  const forgedState = branch.observe(); forgedState.seed = 99;
  assert.throws(() => compareSavedExperiments([original.checkpoint(), { outcome: 'running', state: forgedState }]), /branch provenance/);
  const batch = runBatch(protocol);
  const sample = batch.runs[0]!.samples[0]!.comparison!;
  sample.descendant.sampleId = 999;
  sample.descendant.controller.outputBiases[0] = 123;
  for (const trial of sample.trials) trial.descendant.controller = structuredClone(sample.descendant.controller);
  assert.throws(() => compareSavedExperiments([batch]), /sample|controller/);
});

test('saved resumed records retain requested absolute horizons even when extinction censors both at the same tick', () => {
  const run = createExperiment({ seed: 42, config: { population: 1, initialEnergy: 1, metabolismRate: 60, consumptionRate: 0 } });
  run.advance(1); const state = run.observe();
  const result = compareSavedExperiments([
    { outcome: 'extinct', state, measurements: { requestedTicks: 10, advancedTicks: 0 } },
    { outcome: 'extinct', state, measurements: { requestedTicks: 20, advancedTicks: 0 } },
  ]);
  assert.equal(result.histories[0]!.startTick, 1);
  assert.equal(result.histories[0]!.requestedAdvanceTicks, 10);
  assert.equal(result.histories[0]!.requestedTicks, 11);
  assert.equal(result.histories[1]!.requestedTicks, 21);
  assert.match(result.pairs[0]!.warnings.join(), /horizons/);
});

test('legitimately evicted evaluation samples stay comparable while invalid missing-sample protocols fail', () => {
  const batch = runBatch({ ...protocol, config: { ...protocol.config, sampleRetention: 1 } });
  assert.equal(compareSavedExperiments([batch]).histories[0]!.evaluations.length, 2);
  const missing = runBatch({ ...protocol, config: { ...protocol.config, reproductionThreshold: 100 } });
  missing.protocol.evaluation.durationTicks = 0;
  assert.throws(() => compareSavedExperiments([missing]), /durationTicks/);
});
