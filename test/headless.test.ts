import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createExperiment } from '../src/experiment.js';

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
