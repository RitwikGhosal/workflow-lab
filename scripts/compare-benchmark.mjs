// Alternating reference/candidate trials reduce (but cannot eliminate) order and thermal effects.
// Run after compilation, without other benchmark/test jobs: node --expose-gc scripts/compare-benchmark.mjs
import ts from 'typescript';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { cpus, loadavg, platform, release, totalmem } from 'node:os';
import { createExperiment } from '../build/src/experiment.js';

const referenceCommit = process.argv[2] ?? '5e5f36f28b9f5917c45cfd3eda04673ae3bb56b9';
const referenceSource = execFileSync('git', ['show', `${referenceCommit}:src/experiment.ts`], { encoding: 'utf8' });
const compiled = ts.transpileModule(referenceSource, { compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022,
} }).outputText.replace(/from '(\.\/[^']+)'/g, (_, path) =>
  `from '${new URL(`../build/src/${path.slice(2)}`, import.meta.url).href}'`);
// Reference experiment uses the unchanged current controller/measurement/evaluation modules.
const reference = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const hash = value => createHash('sha256').update(value).digest('hex');
const config = JSON.parse(readFileSync('benchmarks/sustained-500.json', 'utf8'));
const report = { referenceCommit, referenceSourceSha256: hash(referenceSource),
  candidateSourceSha256: hash(readFileSync('src/experiment.ts')), recordedAt: new Date().toISOString(),
  environment: { cpu: cpus()[0].model, logicalCPUs: cpus().length, totalMemoryBytes: totalmem(),
    platform: platform(), release: release(), node: process.version, nodeFlags: process.execArgv },
  seed: 42, config: null, warmupTicks: 60, measurementTicks: 180, sampleTicks: 60,
  order: ['reference', 'candidate', 'candidate', 'reference', 'reference', 'candidate'], runs: [] };
for (const label of report.order) {
  global.gc?.();
  const run = (label === 'reference' ? reference.createExperiment : createExperiment)({ seed: report.seed, config });
  const warmupAt = performance.now(); run.advance(report.warmupTicks);
  const warmupMs = performance.now() - warmupAt;
  const samples = [], loadAverage = loadavg();
  const cpuAt = process.cpuUsage();
  let advanceMs = 0;
  const start = performance.now();
  for (let i = 0; i < report.measurementTicks / report.sampleTicks; i++) {
    const at = performance.now(); run.advance(report.sampleTicks); advanceMs += performance.now() - at;
    const state = run.observe(); samples.push({ tick: state.tick, population: state.organisms.length, outcome: state.outcome });
  }
  const wallMs = performance.now() - start, cpuUsage = process.cpuUsage(cpuAt);
  const state = run.observe(); report.config = state.config;
  const stateSha256 = hash(JSON.stringify(state));
  if (report.runs.length && stateSha256 !== report.runs[0].stateSha256) throw Error('Scientific state mismatch');
  report.runs.push({ label, warmupMs, loadAverage, advanceMs, wallMs, cpuUsage,
    advanceTicksPerSecond: report.measurementTicks * 1000 / advanceMs,
    windowTicksPerSecond: report.measurementTicks * 1000 / wallMs,
    simulatedToWallRatio: report.measurementTicks * state.config.tickSeconds * 1000 / wallMs,
    samples, stateSha256 });
  console.error(label, report.runs.at(-1).windowTicksPerSecond.toFixed(2), 'ticks/s');
}
writeFileSync('benchmarks/alternating-comparison.json', JSON.stringify(report, null, 2) + '\n');
