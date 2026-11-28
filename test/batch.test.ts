import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createExperiment, runBatch } from '../src/experiment.js';

const protocol = {
  batchId: 'repeat-1', seeds: [42, 43], ticks: 3, sampleTicks: [1, 3],
  samplingPolicy: 'lowest-id-descendant' as const, baselineId: 0,
  config: { population: 1, initialEnergy: 80, reproductionThreshold: 80,
    metabolismRate: 0, movementCost: 0, consumptionRate: 0, mutationProbability: 0 },
  evaluation: { environmentSeeds: [101, 102], durationTicks: 4, initialEnergy: 50, playbackIntervalTicks: 4 },
};

test('batch reruns preserve independent histories, matched trial identities and null results per scheduled sample', () => {
  const report = runBatch(protocol);
  assert.deepEqual(runBatch(protocol), report);
  assert.equal(new Set(report.runs.map(r => r.runId)).size, 2);
  assert.equal(report.runs.length, 2);
  for (const run of report.runs) {
    assert.equal(run.status, 'completed');
    const replay = createExperiment({ seed: run.seed, runId: run.runId, config: protocol.config });
    const initial = replay.observe().initialControllers;
    replay.advance(3);
    assert.equal(run.state!.randomState, replay.observe().randomState);
    assert.deepEqual(run.state!.initialControllers, initial);
    assert.deepEqual(run.samples.map(s => s.requestedTick), [1, 3]);
    for (const sample of run.samples) {
      assert.equal(sample.status, 'evaluated');
      assert.equal(sample.comparison!.trials.length, 2);
      assert.equal(sample.comparison!.source.runId, run.runId);
      assert.deepEqual(sample.delta, { survivalSeconds: 0, foodAcquired: 0, energySpent: 0 });
    }
  }
  const ids = report.runs.flatMap(r => r.samples.flatMap(s => s.trialIds));
  assert.equal(new Set(ids).size, 8);
  assert.deepEqual(report.summary[0], { tick: 1, includedRuns: 2, excludedRunIds: [],
    survivalSeconds: { mean: 0, min: 0, max: 0 }, foodAcquired: { mean: 0, min: 0, max: 0 },
    energySpent: { mean: 0, min: 0, max: 0 } });
});

test('batch protocols reject reused evolutionary environments, duplicate histories and invalid schedules before execution', () => {
  for (const options of [
    { ...protocol, batchId: 'x'.repeat(4001) },
    { ...protocol, seeds: [42, 42] },
    { ...protocol, seeds: [] },
    { ...protocol, seeds: [-1, 43] },
    { ...protocol, sampleTicks: [3, 1] },
    { ...protocol, sampleTicks: [1, 1] },
    { ...protocol, sampleTicks: [4] },
    { ...protocol, ticks: NaN },
    { ...protocol, baselineId: 1 },
    { ...protocol, samplingPolicy: 'best' },
    { ...protocol, evaluation: { ...protocol.evaluation, environmentSeeds: [101, 43] } },
    { ...protocol, evaluation: { ...protocol.evaluation, environmentSeeds: [101] } },
    { ...protocol, evaluation: { ...protocol.evaluation, durationTicks: 0 } },
  ]) assert.throws(() => runBatch(options as typeof protocol));
});

test('the longest supported batch label leaves room for independently scoped run identities', () => {
  const report = runBatch({ ...protocol, batchId: 'x'.repeat(4000) });
  assert.ok(report.runs.every(run => run.status === 'completed' && run.runId.length <= 4096));
});

test('batch preserves absent descendants, extinction, ceilings and software failures with explicit exclusions', () => {
  for (const [config, status, sampleStatus] of [
    [{ ...protocol.config, reproductionThreshold: 100 }, 'completed', 'no-descendant'],
    [{ ...protocol.config, initialEnergy: 1, metabolismRate: 60 }, 'extinct', 'no-descendant'],
    [{ ...protocol.config, populationCeiling: 1 }, 'population-limit', 'incomplete'],
    [{ ...protocol.config, hiddenUnits: 0 }, 'software-failure', 'software-failure'],
  ] as const) {
    const report = runBatch({ ...protocol, config });
    assert.deepEqual(runBatch({ ...protocol, config }), report);
    for (const run of report.runs) {
      assert.equal(run.status, status);
      assert.equal(run.samples[0]!.status, sampleStatus);
      assert.ok(run.samples.every(s => s.reason));
      if (status === 'extinct' || status === 'population-limit') {
        assert.equal(run.state!.tick, status === 'extinct' ? 1 : 0);
        assert.equal(run.samples[1]!.status, 'incomplete');
      }
      if (status === 'software-failure') assert.match(run.error!, /hiddenUnits/);
    }
    assert.equal(report.summary[0]!.includedRuns, 0);
    assert.equal(report.summary[0]!.survivalSeconds, null);
    assert.deepEqual(report.summary[0]!.excludedRunIds, report.runs.map(r => r.runId));
  }
});

test('batch retains opposing per-run outcomes and keeps report sampling separate from evolutionary state', () => {
  const options = { ...protocol, baselineId: 1,
    config: { ...protocol.config, population: 2, reproductionThreshold: 79, movementCost: 0.05 } };
  const before = structuredClone(options);
  const report = runBatch(options);
  assert.deepEqual(options, before);
  const range = report.summary[0]!.energySpent!;
  assert.ok(range.min < 0 && range.max > 0 && range.mean > 0 && range.mean < range.max);
  assert.equal(report.summary[0]!.includedRuns, 2);
  const lessSampling = runBatch({ ...options, sampleTicks: [3],
    evaluation: { ...options.evaluation, environmentSeeds: [201, 202], playbackIntervalTicks: 1 } });
  report.runs.forEach((run, i) => {
    const other = lessSampling.runs[i]!;
    const { samples: _a, ...state } = run.state!;
    const { samples: _b, ...otherState } = other.state!;
    assert.deepEqual(state, otherState);
    assert.equal(run.state!.config.movementCost, 0.05);
    assert.deepEqual(run.samples[0]!.comparison!.protocol.environmentSeeds, [101, 102]);
    assert.equal(run.samples[0]!.comparison!.descendant.source.id, 2);
  });
});
