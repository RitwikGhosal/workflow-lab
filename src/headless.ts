import { readFileSync, writeFileSync } from 'node:fs';
import { cpus, platform, arch, release } from 'node:os';
import { resolve } from 'node:path';
import { createExperiment, runBatch, SIMULATION_VERSION, type Config, type State } from './experiment.js';
import { renderBatchReport } from './batch-report.js';
import type { ComparisonOptions, ComparisonReport } from './evaluation.js';
let lastValidState: State | undefined;
let requestedSeed = 42;
let requestedConfig: Partial<Config> = {};
try {
  const args = process.argv.slice(2);
  const flags: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i]!;
    if (!['--seed', '--ticks', '--config', '--output', '--evaluation', '--batch', '--report'].includes(key) || args[i + 1] === undefined || key in flags)
      throw new Error('Usage: npm run headless -- [--seed UINT32 --ticks INTEGER --config file.json --evaluation protocol.json | --batch protocol.json --report batch.html] [--output record.json]');
    flags[key] = args[i + 1]!;
  }
  if (flags['--batch']) {
    if (['--seed', '--ticks', '--config', '--evaluation'].some(key => flags[key]))
      throw new Error('--batch uses its own protocol; single-run flags cannot be combined with it');
    if (flags['--output'] && flags['--report'] && resolve(flags['--output']) === resolve(flags['--report']))
      throw new Error('JSON and HTML output paths must differ');
    const report = runBatch(JSON.parse(readFileSync(flags['--batch'], 'utf8')));
    const json = JSON.stringify(report, null, 2) + '\n';
    if (flags['--output']) writeFileSync(flags['--output'], json); else process.stdout.write(json);
    if (flags['--report']) writeFileSync(flags['--report'], renderBatchReport(report));
    if (report.runs.some(run => run.status === 'software-failure')) process.exitCode = 1;
  } else {
    if (flags['--report']) throw new Error('--report requires --batch');
    const ticks = Number(flags['--ticks'] ?? 600);
    requestedSeed = Number(flags['--seed'] ?? 42);
    const config: Partial<Config> = flags['--config'] ? JSON.parse(readFileSync(flags['--config'], 'utf8')) : {};
    requestedConfig = config;
    const run = createExperiment({ seed: requestedSeed, config });
    lastValidState = run.observe();
    const started = performance.now();
    run.advance(ticks);
    const elapsedMs = performance.now() - started;
    lastValidState = run.observe();
    let comparison: ComparisonReport | undefined;
    if (flags['--evaluation']) {
      const { organismId, ...protocol } = JSON.parse(readFileSync(flags['--evaluation'], 'utf8')) as
        Omit<ComparisonOptions, 'sampleId'> & { organismId: number };
      const sample = run.sampleController(organismId);
      lastValidState = run.observe();
      comparison = run.compareControllers({ ...protocol, sampleId: sample.sampleId });
    }
    const state = run.observe();
    lastValidState = state;
    const report = { outcome: state.outcome, state, comparison, measurements: { requestedTicks: ticks, ticks: state.tick, elapsedMs, ticksPerSecond: state.tick / (elapsedMs / 1000),
      heapUsedBytes: process.memoryUsage().heapUsed }, environment: { runtime: process.version, platform: platform(),
      release: release(), arch: arch(), cpu: cpus()[0]?.model, logicalCpus: cpus().length } };
    const json = JSON.stringify(report, null, 2) + '\n';
    if (flags['--output']) writeFileSync(flags['--output'], json);
    else process.stdout.write(json);
  }
} catch (error) {
  console.error(JSON.stringify({ outcome: 'software-failure', message: error instanceof Error ? error.message : String(error),
    provenance: { simulationVersion: SIMULATION_VERSION, seed: requestedSeed, requestedConfig },
    lastValidState })); process.exitCode = 1;
}
