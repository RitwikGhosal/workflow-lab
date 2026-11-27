import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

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
      } else {
        assert.equal(result.stdout, '');
        assert.equal(JSON.parse(result.stderr).outcome, outcome);
      }
    }
  } finally { rmSync(directory, { recursive: true }); }
});
