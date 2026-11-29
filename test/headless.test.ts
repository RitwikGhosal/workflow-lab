import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createExperiment, runBatch, type BatchOptions } from '../src/experiment.js';

test('headless reports extinction, computational interruption and software failure distinctly', () => {
  const directory = mkdtempSync(join(tmpdir(), 'inheritance-'));
  try {
    for (const [config, outcome, exitCode] of [
      [{ population: 1, initialEnergy: 1, metabolismRate: 60, consumptionRate: 0 }, 'extinct', 0],
      [{ population: 1, populationCeiling: 1 }, 'population-limit', 0],
      [{ populationCeiling: 0 }, 'software-failure', 1],
    ] as const) {
      const path = join(directory, 'config.json');
      writeFileSync(path, JSON.stringify(config));
      const result = spawnSync(process.execPath, [fileURLToPath(new URL('../src/headless.js', import.meta.url)),
        '--config', path, '--ticks', '100'], { encoding: 'utf8' });
      assert.equal(result.status, exitCode, result.stderr);
      if (exitCode === 0) {
        const report = JSON.parse(result.stdout);
        assert.equal(report.state.outcome, outcome);
        assert.equal(report.measurements.requestedTicks, 100);
        assert.ok(report.measurements.ticks < 100);
        const replay = createExperiment({ seed: report.state.seed, config: report.state.config });
        replay.advance(100);
        assert.deepEqual(report.state.measurements, replay.observe().measurements);
        assert.equal(report.state.measurements.current.outcome, outcome);
      } else {
        assert.equal(result.stdout, '');
        assert.equal(JSON.parse(result.stderr).outcome, outcome);
      }
    }
  } finally { rmSync(directory, { recursive: true }); }
});

test('software failures preserve provenance and the last known valid observations without declaring extinction', () => {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('../src/headless.js', import.meta.url)),
    '--seed', '9', '--ticks', '-1'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  const failure = JSON.parse(result.stderr);
  assert.equal(failure.outcome, 'software-failure');
  assert.equal(failure.provenance.seed, 9);
  assert.deepEqual(failure.lastValidState, createExperiment({ seed: 9 }).observe());
});

test('headless retains running trend history, individual measurements and effective provenance', () => {
  const directory = mkdtempSync(join(tmpdir(), 'measurements-'));
  try {
    const path = join(directory, 'config.json');
    writeFileSync(path, JSON.stringify({ population: 1, measurementIntervalTicks: 2, consumptionRate: 0,
      movementCost: 0, metabolismRate: 0 }));
    const result = spawnSync(process.execPath, [fileURLToPath(new URL('../src/headless.js', import.meta.url)),
      '--seed', '9', '--config', path, '--ticks', '5'], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    const replay = createExperiment({ seed: 9, config: report.state.config }); replay.advance(5);
    assert.deepEqual(report.state.measurements, replay.observe().measurements);
    assert.deepEqual(report.state.measurements.history.map((p: { tick: number }) => p.tick), [0, 2, 4]);
    assert.equal(report.state.measurements.current.tick, 5);
    assert.equal(report.state.seed, 9);
    assert.equal(report.state.config.measurementIntervalTicks, 2);
    assert.equal(report.state.simulationVersion, replay.observe().simulationVersion);
  } finally { rmSync(directory, { recursive: true }); }
});

test('headless executes the shared matched comparison protocol and reports reproducible trials with source state', () => {
  const directory = mkdtempSync(join(tmpdir(), 'evaluation-'));
  try {
    const configPath = join(directory, 'config.json');
    const evaluationPath = join(directory, 'evaluation.json');
    writeFileSync(configPath, JSON.stringify({ population: 1, initialEnergy: 80, reproductionThreshold: 80,
      metabolismRate: 0, movementCost: 0, consumptionRate: 0 }));
    const evaluation = { organismId: 1, baselineId: 0, environmentSeeds: [101, 102],
      durationTicks: 3, initialEnergy: 50, playbackIntervalTicks: 2 };
    writeFileSync(evaluationPath, JSON.stringify(evaluation));
    const args = [fileURLToPath(new URL('../src/headless.js', import.meta.url)),
      '--seed', '42', '--config', configPath, '--ticks', '1', '--evaluation', evaluationPath];
    const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    const replay = createExperiment({ seed: 42, config: report.state.config }); replay.advance(1);
    const sample = replay.sampleController(1);
    const { organismId: _, ...protocol } = evaluation;
    assert.deepEqual(report.comparison, replay.compareControllers({ ...protocol, sampleId: sample.sampleId }));
    assert.deepEqual(report.state, replay.observe());
    writeFileSync(evaluationPath, JSON.stringify({ ...evaluation, environmentSeeds: [42] }));
    const failure = spawnSync(process.execPath, args, { encoding: 'utf8' });
    assert.equal(failure.status, 1);
    assert.equal(JSON.parse(failure.stderr).outcome, 'software-failure');
    assert.match(JSON.parse(failure.stderr).message, /unseen/);
  } finally { rmSync(directory, { recursive: true }); }
});

test('headless saves deterministic batch data and a standalone browser report including failures', () => {
  const directory = mkdtempSync(join(tmpdir(), 'batch-'));
  try {
    const protocol = { batchId: '<held-out>', seeds: [42, 43], ticks: 3, sampleTicks: [1, 3],
      samplingPolicy: 'lowest-id-descendant', baselineId: 0,
      config: { population: 1, hiddenUnits: 0 },
      evaluation: { environmentSeeds: [101, 102], durationTicks: 4, initialEnergy: 50, playbackIntervalTicks: 4 } };
    const input = join(directory, 'protocol.json'), output = join(directory, 'batch.json'), html = join(directory, 'batch.html');
    writeFileSync(input, JSON.stringify(protocol));
    const result = spawnSync(process.execPath, [fileURLToPath(new URL('../src/headless.js', import.meta.url)),
      '--batch', input, '--output', output, '--report', html], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    const report = JSON.parse(readFileSync(output, 'utf8'));
    assert.equal(report.runs.length, 2);
    assert.ok(report.runs.every((r: { status: string }) => r.status === 'software-failure'));
    const page = readFileSync(html, 'utf8');
    assert.match(page, /&lt;held-out&gt;/);
    assert.match(page, /software-failure/);
    assert.match(page, /Independent evolutionary runs/);
    assert.match(page, /No evaluated runs/);
    const valid: BatchOptions = { ...protocol, samplingPolicy: 'lowest-id-descendant',
      config: { population: 1, initialEnergy: 80, reproductionThreshold: 80,
        consumptionRate: 0, movementCost: 0, metabolismRate: 0 } };
    writeFileSync(input, JSON.stringify(valid));
    for (let i = 0; i < 2; i++) {
      const replay = spawnSync(process.execPath, [fileURLToPath(new URL('../src/headless.js', import.meta.url)),
        '--batch', input, '--output', output, '--report', html], { encoding: 'utf8' });
      assert.equal(replay.status, 0, replay.stderr);
      assert.deepEqual(JSON.parse(readFileSync(output, 'utf8')), runBatch(valid));
    }
  } finally { rmSync(directory, { recursive: true }); }
});

test('headless checkpoint files continue the original experiment and reject conflicting conditions', () => {
  const directory = mkdtempSync(join(tmpdir(), 'checkpoint-'));
  try {
    const input = join(directory, 'config.json'), saved = join(directory, 'saved.json'), next = join(directory, 'next.json');
    const config = { population: 2, initialEnergy: 80, reproductionThreshold: 80, metabolismRate: 0,
      movementCost: 0, consumptionRate: 0 };
    writeFileSync(input, JSON.stringify(config));
    const cli = (...args: string[]) => spawnSync(process.execPath,
      [fileURLToPath(new URL('../src/headless.js', import.meta.url)), ...args], { encoding: 'utf8' });
    const first = cli('--seed', '8', '--config', input, '--ticks', '1', '--save-checkpoint', saved);
    assert.equal(first.status, 0, first.stderr);
    const before = readFileSync(saved, 'utf8');
    const resumed = cli('--load-checkpoint', saved, '--ticks', '7', '--save-checkpoint', next);
    assert.equal(resumed.status, 0, resumed.stderr);
    const run = createExperiment({ seed: 8, config }); run.advance(8);
    assert.deepEqual(JSON.parse(resumed.stdout).state, run.observe());
    assert.equal(readFileSync(saved, 'utf8'), before);
    assert.equal(JSON.parse(readFileSync(next, 'utf8')).state.tick, 8);
    assert.equal(JSON.parse(resumed.stdout).measurements.advancedTicks, 7);
    for (const args of [['--seed', '8'], ['--config', input], ['--batch', input], ['--output', saved], ['--save-checkpoint', saved]]) {
      const failed = cli('--load-checkpoint', saved, ...args);
      assert.equal(failed.status, 1, failed.stdout);
      assert.match(JSON.parse(failed.stderr).message, /checkpoint/);
    }
    writeFileSync(next, '{"formatVersion":999}');
    const failed = cli('--load-checkpoint', next);
    assert.equal(failed.status, 1);
    assert.match(JSON.parse(failed.stderr).message, /checkpoint/);
  } finally { rmSync(directory, { recursive: true }); }
});

test('headless creates a recorded intervention from a preserved checkpoint and resumes it', () => {
  const directory = mkdtempSync(join(tmpdir(), 'branch-'));
  try {
    const source = createExperiment({ seed: 9, runId: 'source', config: { population: 1 } }); source.advance(3);
    const input = join(directory, 'source.json'), protocol = join(directory, 'intervention.json'), output = join(directory, 'branch.json');
    const json = JSON.stringify(source.checkpoint()); writeFileSync(input, json);
    writeFileSync(protocol, JSON.stringify({ runId: 'treated', changes: { metabolismRate: 3 } }));
    const result = spawnSync(process.execPath, [fileURLToPath(new URL('../src/headless.js', import.meta.url)),
      '--load-checkpoint', input, '--intervention', protocol, '--ticks', '7', '--save-checkpoint', output], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.state.runId, 'treated'); assert.equal(report.state.branch.tick, 3);
    assert.equal(report.state.tick, 10); assert.equal(readFileSync(input, 'utf8'), json);
    const resumed = spawnSync(process.execPath, [fileURLToPath(new URL('../src/headless.js', import.meta.url)),
      '--load-checkpoint', output, '--ticks', '2'], { encoding: 'utf8' });
    assert.equal(resumed.status, 0, resumed.stderr);
    assert.equal(JSON.parse(resumed.stdout).state.tick, 12);
  } finally { rmSync(directory, { recursive: true }); }
});

test('headless compares saved artifacts without advancing experiments and protects input files', () => {
  const directory = mkdtempSync(join(tmpdir(), 'saved-comparison-'));
  try {
    const artifact = join(directory, 'batch.json'), manifest = join(directory, 'manifest.json'), html = join(directory, 'comparison.html');
    const batch = runBatch({ batchId: 'cli-saved', seeds: [42], ticks: 1, sampleTicks: [1], samplingPolicy: 'lowest-id-descendant', baselineId: 0,
      config: { population: 1 }, evaluation: { environmentSeeds: [101, 102], durationTicks: 1, initialEnergy: 50, playbackIntervalTicks: 1 } });
    writeFileSync(artifact, JSON.stringify(batch)); writeFileSync(manifest, JSON.stringify(['batch.json']));
    const cli = fileURLToPath(new URL('../src/headless.js', import.meta.url));
    const result = spawnSync(process.execPath, [cli, '--compare', manifest, '--report', html], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).histories[0].runId, batch.runs[0]!.runId);
    assert.match(readFileSync(html, 'utf8'), /Saved experiment comparison/);
    const overwrite = spawnSync(process.execPath, [cli, '--compare', manifest, '--output', artifact], { encoding: 'utf8' });
    assert.equal(overwrite.status, 1);
    assert.deepEqual(JSON.parse(readFileSync(artifact, 'utf8')), batch);
  } finally { rmSync(directory, { recursive: true }); }
});
