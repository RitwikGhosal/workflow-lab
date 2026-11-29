import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpus, platform, arch } from 'node:os';
import { runLearningExperiment } from '../build/src/learning-dynamics.js';
import { renderLearningReport } from '../build/src/learning-report.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const startedAt = new Date().toISOString();
const started = performance.now();
let requestedProtocol;
try {
  const args = process.argv.slice(2); const flags = {};
  for (let i = 0; i < args.length; i += 2) {
    if (!['--protocol', '--output', '--report'].includes(args[i]) || !args[i + 1] || flags[args[i]]) throw new Error('Usage: npm run research -- --protocol protocol.json --output results.json --report results.html');
    flags[args[i]] = args[i + 1];
  }
  if (!flags['--protocol'] || !flags['--output'] || !flags['--report']) throw new Error('All three flags --protocol, --output, --report are required');
  if (new Set(Object.values(flags).map(path => resolve(path))).size !== 3) throw new Error('Protocol, JSON and HTML paths must differ');
  requestedProtocol = JSON.parse(readFileSync(flags['--protocol'], 'utf8'));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const sourcePaths = git('ls-files', '--cached', '--others', '--exclude-standard', 'src', 'test', 'scripts', 'package.json', 'tsconfig.json', 'docs/learning-dynamics-plan.md').split('\n').filter(Boolean).sort();
  const files = Object.fromEntries(sourcePaths.map(path => [path, createHash('sha256').update(readFileSync(resolve(root, path))).digest('hex')]));
  const execution = { startedAt, runtime: process.version, platform: platform(), arch: arch(), cpu: cpus()[0]?.model,
    sourceCommit: git('rev-parse', 'HEAD'), dirty: git('status', '--porcelain').length > 0, files,
    sourceSha256: createHash('sha256').update(JSON.stringify(files)).digest('hex'),
    command: process.argv.slice(1), protocolPath: resolve(flags['--protocol']) };
  const save = report => {
    report.execution = { ...execution, elapsedMs: performance.now() - started, heapUsedBytes: process.memoryUsage().heapUsed,
      processedRuns: report.runs.length, requestedRuns: report.protocol.seeds.length,
      statusCounts: Object.fromEntries([...new Set(report.runs.map(run => run.status))].map(status => [status, report.runs.filter(run => run.status === status).length])) };
    writeFileSync(flags['--output'], JSON.stringify(report, null, 2) + '\n');
    writeFileSync(flags['--report'], renderLearningReport(report));
  };
  const report = runLearningExperiment(requestedProtocol, save);
  save(report);
  if (report.runs.some(run => ['software-failure', 'recording-limit', 'work-limit'].includes(run.status))) process.exitCode = 1;
  process.stdout.write(JSON.stringify({ runs: report.runs.map(run => ({ runId: run.runId, status: run.status,
    births: run.recording?.births.length, train: run.directions?.trainIds.length, test: run.directions?.testIds.length })),
    trialTicks: report.actualEvaluationTicks, elapsedMs: performance.now() - started }) + '\n');
} catch (error) {
  process.stderr.write(JSON.stringify({ status: 'software-failure', error: error.message, requestedProtocol, startedAt }) + '\n');
  process.exitCode = 1;
}
