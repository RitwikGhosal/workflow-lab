import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createExperiment, evaluateRecordedController } from '../src/experiment.js';

test('copied-controller diagnostics equal existing matched trials and cannot change future ecology', () => {
  const config = { population: 1, initialEnergy: 80, reproductionThreshold: 80,
    metabolismRate: 0, movementCost: 0, consumptionRate: 0, mutationProbability: 0 };
  const run = createExperiment({ seed: 42, config });
  const control = createExperiment({ seed: 42, config });
  run.advance(1); control.advance(1);
  const state = run.observe();
  run.sampleController(1); control.sampleController(1);
  const comparison = run.compareControllers({ sampleId: 0, baselineId: 0, environmentSeeds: [101],
    durationTicks: 5, initialEnergy: 50, playbackIntervalTicks: 5 });
  const metrics = evaluateRecordedController({ controller: state.initialControllers[0]!.controller,
    config: state.config, environmentSeed: 101, durationTicks: 5, initialEnergy: 50 });
  assert.deepEqual(metrics, comparison.trials[0]!.baseline.metrics);
  assert.deepEqual(run.observe(), control.observe());
  run.advance(10); control.advance(10);
  assert.deepEqual(run.observe(), control.observe());
});

import { recordLearningRun } from '../src/learning-recording.js';

test('passive birth recording keeps dead controllers and fixed-window outcomes without changing baseline ecology', () => {
  const config = { population: 1, initialEnergy: 90, reproductionThreshold: 80,
    tickSeconds: 1, metabolismRate: 10, movementCost: 0, consumptionRate: 0, mutationProbability: 0 };
  const record = recordLearningRun({ seed: 42, runId: 'record', config, ticks: 10,
    sampleTicks: [0, 1, 10], followUpTicks: 2, maxBirths: 10 });
  const baseline = createExperiment({ seed: 42, runId: 'record', config }); baseline.advance(10);
  assert.deepEqual(record.finalState, baseline.observe());
  assert.equal(record.births.length, 1);
  assert.deepEqual(record.controllers[1]!.controller, record.controllers[0]!.controller);
  assert.equal(record.births[0]!.birthTick, 1);
  assert.deepEqual(record.births[0]!.feedback, { energy: 0, survival: 0, reproduction: 0 });
  assert.equal(record.births[0]!.followUpStatus, 'complete');
  assert.equal(record.finalState.outcome, 'extinct');
  assert.equal(record.snapshots[2]!.status, 'extinct');
});

import { analyzeDirections } from '../src/learning-statistics.js';

test('directions use only mature early events and predict strictly later mutations with no held-out label leakage', () => {
  const rows = [
    { id: 1, birthTick: 1, displacement: [1, 0], performanceDelta: 2, feedback: { energy: 1, survival: 0, reproduction: 0 } },
    { id: 2, birthTick: 2, displacement: [0, 1], performanceDelta: -1, feedback: { energy: -1, survival: 0, reproduction: 0 } },
    { id: 3, birthTick: 11, displacement: [1, 0], performanceDelta: -99, feedback: { energy: 99, survival: 0, reproduction: 0 } },
    { id: 4, birthTick: 12, displacement: [0, 1], performanceDelta: 1, feedback: null },
    { id: 5, birthTick: 9, displacement: [1000, 1000], performanceDelta: 1000, feedback: null },
  ];
  const options = { cutoffTick: 10, followUpTicks: 2, weights: { energy: 1, survival: 0, reproduction: 0 }, reproductionScale: 1 };
  const result = analyzeDirections(rows, options);
  assert.deepEqual(result.trainIds, [1, 2]);
  assert.deepEqual(result.testIds, [3, 4]);
  assert.deepEqual(result.excludedIds, [5]);
  assert.deepEqual(result.directions.performance.vector, [2 / 3, -1 / 3]);
  assert.ok(Math.abs(result.alignment.energy! - 3 / Math.sqrt(10)) < 1e-12);
  assert.equal(result.prediction.performance.correlation, -1);
  assert.equal(result.prediction.performance.correctSigns, 0);
  rows[2]!.performanceDelta = 10000;
  rows[2]!.feedback!.energy = -900;
  assert.deepEqual(analyzeDirections(rows, options).directions, result.directions);
});

import { runLearningExperiment } from '../src/learning-dynamics.js';

test('population report retains initial baselines and matches neutral exposure without selecting on diagnostic outcomes', () => {
  const protocol = { id: 'known-null', seeds: [42], samplingSeed: 7, neutralSeeds: [9], ticks: 4,
    sampleTicks: [0, 1, 4], followUpTicks: 1, cutoffTick: 2, populationSampleSize: 2, mutationSampleSizePerGroup: 2,
    maxBirths: 10, maxEvaluationTicks: 1000, feedbackWeights: { energy: 1, survival: 1, reproduction: 1 }, reproductionScale: 1,
    evaluation: { environmentSeeds: [101, 102], durationTicks: 2, initialEnergy: 50 },
    config: { population: 1, initialEnergy: 80, reproductionThreshold: 80,
      metabolismRate: 0, movementCost: 0, consumptionRate: 0, mutationProbability: 0 } };
  const report = runLearningExperiment(protocol);
  const run = report.runs[0]!;
  assert.equal(run.status, 'completed');
  assert.deepEqual(run.curves.map(c => [c.tick, c.births, c.neutral[0]!.events]), [[0, 0, 0], [1, 1, 1], [4, 1, 1]]);
  assert.deepEqual(run.curves[0]!.ecological.selectedIds, [0]);
  assert.equal(run.curves[1]!.ecological.eligible, 2);
  for (const curve of run.curves) assert.equal(curve.ecological.meanFood, curve.neutral[0]!.population.meanFood);
  const baseline = createExperiment({ seed: 42, runId: run.runId, config: protocol.config }); baseline.advance(4);
  assert.deepEqual(run.recording!.finalState, baseline.observe());
  assert.deepEqual(run.directions!.trainIds, [1]);
  assert.equal(run.directions!.alignment.combined, null);
  assert.equal(run.directions!.prediction.combined.status, 'no-direction');
  assert.deepEqual(runLearningExperiment(protocol), report);
});

import { renderLearningReport } from '../src/learning-report.js';

test('offline report keeps negative mutation outcomes, raw tables and unavailable predictions with escaped provenance', () => {
  const protocol = { id: '<unsafe&>', seeds: [42], samplingSeed: 7, neutralSeeds: [9], ticks: 4,
    sampleTicks: [0, 4], followUpTicks: 1, cutoffTick: 2, populationSampleSize: 1, mutationSampleSizePerGroup: 1,
    maxBirths: 10, maxEvaluationTicks: 1000, feedbackWeights: { energy: 1, survival: 1, reproduction: 1 }, reproductionScale: 1,
    evaluation: { environmentSeeds: [101, 102], durationTicks: 2, initialEnergy: 50 },
    config: { population: 1, initialEnergy: 80, reproductionThreshold: 80, metabolismRate: 0, movementCost: 0, consumptionRate: 0 } };
  const report = runLearningExperiment(protocol);
  report.runs[0]!.mutations[0]!.performanceDelta = -5; // Presentation fixture, not a recomputed experimental result.
  const html = renderLearningReport(report);
  assert.ok(html.includes('&lt;unsafe&amp;&gt;'));
  assert.ok(html.includes('Raw matched mutation trials'));
  assert.ok(html.includes('no-direction'));
  assert.ok(html.includes('-5'));
  assert.ok(html.includes('<svg'));
  assert.ok(!html.includes('<script'));
  assert.ok(!html.includes('https://'));
});

import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

test('research CLI saves numerical artifacts and source provenance, retaining per-run failures', () => {
  const directory = mkdtempSync(join(tmpdir(), 'learning-'));
  try {
    const protocolPath = join(directory, 'protocol.json'); const output = join(directory, 'report.json'); const html = join(directory, 'report.html');
    writeFileSync(protocolPath, JSON.stringify({ id: 'failed-config', seeds: [42], samplingSeed: 7, neutralSeeds: [9], ticks: 4,
      sampleTicks: [0, 4], followUpTicks: 1, cutoffTick: 2, populationSampleSize: 1, mutationSampleSizePerGroup: 1,
      maxBirths: 10, maxEvaluationTicks: 1000, feedbackWeights: { energy: 1, survival: 1, reproduction: 1 }, reproductionScale: 1,
      evaluation: { environmentSeeds: [101, 102], durationTicks: 2, initialEnergy: 50 }, config: { population: 1, unknown: 2 } }));
    const result = spawnSync(process.execPath, [fileURLToPath(new URL('../../scripts/learning-report.mjs', import.meta.url)),
      '--protocol', protocolPath, '--output', output, '--report', html], { encoding: 'utf8' });
    assert.equal(result.status, 1, result.stderr);
    assert.ok(result.stdout.includes('runs'), result.stderr);
    const report = JSON.parse(readFileSync(output, 'utf8'));
    assert.equal(report.runs[0].status, 'software-failure');
    assert.match(report.runs[0].error, /Unknown configuration/);
    assert.ok(report.execution.sourceSha256);
    assert.ok(report.execution.files['src/experiment.ts']);
    assert.ok(readFileSync(html, 'utf8').includes('software-failure'));
  } finally { rmSync(directory, { recursive: true }); }
});

test('recording limits preserve windows completed on the final observed tick', () => {
  const recorded = recordLearningRun({ seed: 42, runId: 'limited', ticks: 4, sampleTicks: [0, 4], followUpTicks: 1, maxBirths: 1,
    config: { population: 1, initialEnergy: 90, reproductionThreshold: 80, tickSeconds: 1,
      metabolismRate: 0, movementCost: 0, consumptionRate: 100, consumptionRadius: 10000 } });
  assert.equal(recorded.status, 'recording-limit');
  assert.equal(recorded.finalState.tick, 2);
  assert.equal(recorded.births[0]!.followUpStatus, 'complete');
});

test('unsupported feedback scales fail explicitly instead of serializing nonfinite scientific results', () => {
  const rows = [1, 2].map(id => ({ id, birthTick: id, displacement: [1], performanceDelta: 1,
    feedback: { energy: 1, survival: 0, reproduction: 1 } }));
  assert.throws(() => analyzeDirections(rows, { cutoffTick: 10, followUpTicks: 1,
    weights: { energy: 1e308, survival: 0, reproduction: 0 }, reproductionScale: 1 }), /range/);
  assert.throws(() => analyzeDirections(rows, { cutoffTick: 10, followUpTicks: 1,
    weights: { energy: 1, survival: 0, reproduction: 0 }, reproductionScale: Number.MIN_VALUE }), /range/);
});

test('ecological work budget stops diagnostics explicitly before an unaffordable baseline tick', () => {
  const record = recordLearningRun({ seed: 42, runId: 'work-limit', ticks: 4, sampleTicks: [0, 4], followUpTicks: 1,
    maxBirths: 10, maxEcologicalWork: 1, config: { population: 1 } });
  assert.equal(record.status, 'work-limit');
  assert.equal(record.finalState.tick, 0);
  assert.deepEqual(record.finalState, createExperiment({ seed: 42, runId: 'work-limit', config: { population: 1 } }).observe());
  assert.equal(record.snapshots[1]!.status, 'work-limit');
});

test('dense retained measurement history is charged to the ecological work budget', () => {
  const record = recordLearningRun({ seed: 42, runId: 'history-limit', ticks: 100, sampleTicks: [0, 100], followUpTicks: 1,
    maxBirths: 10, maxEcologicalWork: 100000, config: { population: 1, metabolismRate: 0, movementCost: 0,
      consumptionRate: 0, reproductionThreshold: 200, measurementIntervalTicks: 1, trailLength: 1 } });
  assert.equal(record.status, 'work-limit');
  assert.ok(record.finalState.tick < 100);
});

test('unchanged neutral exposure reuses its evaluation rather than plotting resampling noise after extinction', () => {
  const report = runLearningExperiment({ id: 'extinct', seeds: [42], samplingSeed: 7, neutralSeeds: [9], ticks: 4,
    sampleTicks: [0, 1, 2, 4], followUpTicks: 1, cutoffTick: 2, populationSampleSize: 2, mutationSampleSizePerGroup: 1,
    maxBirths: 10, maxEvaluationTicks: 1000, feedbackWeights: { energy: 1, survival: 1, reproduction: 1 }, reproductionScale: 1,
    evaluation: { environmentSeeds: [101, 102], durationTicks: 2, initialEnergy: 50 },
    config: { population: 3, initialEnergy: 1, metabolismRate: 60, consumptionRate: 0 } });
  const curves = report.runs[0]!.curves;
  assert.equal(curves[1]!.ecological.meanFood, null);
  for (const curve of curves.slice(1)) assert.deepEqual(curve.neutral[0]!.population, curves[0]!.neutral[0]!.population);
});

test('ecological feedback uses equal post-birth windows and retains early-death energy and survival differences', () => {
  const record = recordLearningRun({ seed: 42, runId: 'feedback', ticks: 4, sampleTicks: [0, 4], followUpTicks: 3, maxBirths: 10,
    config: { population: 1, initialEnergy: 90, reproductionThreshold: 80, tickSeconds: 1,
      metabolismRate: 10, movementCost: 0, consumptionRate: 0, mutationProbability: 0, offspringEnergyFraction: 0.25 } });
  assert.deepEqual(record.births[0]!.feedback, { energy: 0.125, survival: -1 / 3, reproduction: 0 });
  assert.equal(record.births[0]!.parentStartingEnergy, 52.5);
  assert.equal(record.births[0]!.childStartingEnergy, 17.5);
});
