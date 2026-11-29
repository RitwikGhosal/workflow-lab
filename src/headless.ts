import { readFileSync, writeFileSync } from 'node:fs';
import { cpus, platform, arch, release } from 'node:os';
import { dirname, resolve } from 'node:path';
import { branchExperiment, createExperiment, restoreExperiment, runBatch, SIMULATION_VERSION, type Config, type State } from './experiment.js';
import { compareSavedExperiments } from './experiment.js';
import { renderSavedComparison } from './saved-report.js';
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
    if (!['--seed', '--ticks', '--config', '--output', '--evaluation', '--batch', '--report', '--save-checkpoint', '--load-checkpoint', '--intervention', '--compare'].includes(key) || args[i + 1] === undefined || key in flags)
      throw new Error('Usage: npm run headless -- [--seed UINT32 --ticks INTEGER --config file.json --evaluation protocol.json | --batch protocol.json --report batch.html] [--load-checkpoint checkpoint.json [--intervention intervention.json] | --seed UINT32 --config file.json] [--save-checkpoint checkpoint.json] [--output record.json]');
    flags[key] = args[i + 1]!;
  }
  if (flags['--load-checkpoint'] && ['--seed', '--config', '--batch'].some(key => flags[key]))
    throw new Error('--load-checkpoint cannot be combined with --seed, --config or --batch');
  if (flags['--intervention'] && !flags['--load-checkpoint']) throw new Error('--intervention requires --load-checkpoint');
  if (flags['--batch'] && flags['--save-checkpoint']) throw new Error('--save-checkpoint requires a single experiment');
  const paths = ['--load-checkpoint', '--save-checkpoint', '--output', '--config', '--evaluation', '--batch', '--report', '--intervention', '--compare']
    .filter(key => flags[key]).map(key => resolve(flags[key]!));
  if (new Set(paths).size !== paths.length) throw new Error('checkpoint, input and output paths must differ');
  if (flags['--compare']) {
    if (Object.keys(flags).some(key => !['--compare', '--output', '--report'].includes(key)))
      throw new Error('--compare accepts only --output and --report');
    const manifest: unknown = JSON.parse(readFileSync(flags['--compare'], 'utf8'));
    if (!Array.isArray(manifest) || !manifest.length || !manifest.every(path => typeof path === 'string'))
      throw new Error('--compare requires a JSON array of artifact paths relative to the manifest');
    const inputs = manifest.map(path => resolve(dirname(flags['--compare']!), path));
    if (inputs.some(path => paths.includes(path))) throw new Error('comparison inputs and output paths must differ');
    const report = compareSavedExperiments(inputs.map(path => JSON.parse(readFileSync(path, 'utf8'))));
    const json = JSON.stringify(report, null, 2) + '\n';
    if (flags['--output']) writeFileSync(flags['--output'], json); else process.stdout.write(json);
    if (flags['--report']) writeFileSync(flags['--report'], renderSavedComparison(report));
  } else if (flags['--batch']) {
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
    let run = flags['--load-checkpoint'] ? restoreExperiment(JSON.parse(readFileSync(flags['--load-checkpoint'], 'utf8'))) :
      createExperiment({ seed: requestedSeed, config });
    requestedSeed = run.observe().seed; requestedConfig = run.observe().config;
    lastValidState = run.observe();
    if (flags['--intervention']) run = branchExperiment(run.checkpoint(), JSON.parse(readFileSync(flags['--intervention'], 'utf8')));
    requestedSeed = run.observe().seed; requestedConfig = run.observe().config;
    lastValidState = run.observe();
    const startTick = lastValidState.tick;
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
    if (flags['--save-checkpoint']) writeFileSync(flags['--save-checkpoint'], JSON.stringify(run.checkpoint(), null, 2) + '\n');
    const report = { outcome: state.outcome, state, comparison, measurements: { requestedTicks: ticks, ticks: state.tick, advancedTicks: state.tick - startTick, elapsedMs, ticksPerSecond: (state.tick - startTick) / (elapsedMs / 1000),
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
