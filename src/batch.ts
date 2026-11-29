import { createExperiment, DEFAULT_CONFIG, SIMULATION_VERSION, type Config, type State } from './experiment.js';
import { validateEvaluation, type ComparisonOptions, type ComparisonReport } from './evaluation.js';

export interface BatchOptions {
  batchId: string; seeds: number[]; ticks: number; sampleTicks: number[];
  samplingPolicy: 'lowest-id-descendant'; baselineId: number; config?: Partial<Config>;
  evaluation: Omit<ComparisonOptions, 'sampleId' | 'baselineId'>;
}
type Metrics = { survivalSeconds: number; foodAcquired: number; energySpent: number };
export interface BatchSample {
  requestedTick: number; status: 'evaluated' | 'no-descendant' | 'incomplete' | 'software-failure';
  reason?: string; trialIds: string[]; comparison?: ComparisonReport; delta?: Metrics;
}
export interface BatchRun {
  runId: string; seed: number; status: 'completed' | 'extinct' | 'population-limit' | 'software-failure';
  error?: string; state?: State; samples: BatchSample[];
}
export interface BatchReport {
  schemaVersion: 1; simulationVersion: string; protocol: BatchOptions; runs: BatchRun[];
  summary: { tick: number; includedRuns: number; excludedRunIds: string[];
    survivalSeconds: Range | null; foodAcquired: Range | null; energySpent: Range | null }[];
}
interface Range { mean: number; min: number; max: number }
const metrics = ['survivalSeconds', 'foodAcquired', 'energySpent'] as const;

export function validateBatchProtocol(options: BatchOptions): BatchOptions {
  const protocol = structuredClone(options);
  if (!protocol || typeof protocol.batchId !== 'string' || !protocol.batchId.trim() || protocol.batchId.length > 4000)
    throw new Error('batchId must be a nonempty string of at most 4000 characters (reserving run ID suffix space)');
  if (!Array.isArray(protocol.seeds) || protocol.seeds.length < 1 || protocol.seeds.length > 100 ||
    new Set(protocol.seeds).size !== protocol.seeds.length ||
    protocol.seeds.some(seed => !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff))
    throw new Error('seeds must contain 1–100 distinct unsigned 32-bit evolutionary seeds');
  if (!Number.isInteger(protocol.ticks) || protocol.ticks < 1 || protocol.ticks > 100000)
    throw new Error('ticks must be an integer from 1 to 100000');
  if (!Array.isArray(protocol.sampleTicks) || protocol.sampleTicks.length < 1 || protocol.sampleTicks.length > 100 ||
    protocol.sampleTicks.some((tick, i) => !Number.isInteger(tick) || tick < 1 || tick > protocol.ticks ||
      (i > 0 && tick <= protocol.sampleTicks[i - 1]!)))
    throw new Error('sampleTicks must contain 1–100 strictly increasing ticks within the run horizon');
  if (protocol.samplingPolicy !== 'lowest-id-descendant') throw new Error('Unsupported samplingPolicy');
  const config = { ...DEFAULT_CONFIG, ...protocol.config };
  if (!Number.isInteger(protocol.baselineId) || protocol.baselineId < 0 || protocol.baselineId >= config.population)
    throw new Error('baselineId must identify a founder');
  if (!protocol.evaluation || !Array.isArray(protocol.evaluation.environmentSeeds) || protocol.evaluation.environmentSeeds.length < 2)
    throw new Error('Batches require at least two matched evaluation trials');
  validateEvaluation(protocol.evaluation, config, protocol.seeds);
  return protocol;
}

export function runBatch(options: BatchOptions): BatchReport {
  const protocol = validateBatchProtocol(options);
  const runs: BatchRun[] = protocol.seeds.map((seed, index) => {
    const record: BatchRun = { runId: `${protocol.batchId}:run-${index}:seed-${seed}`, seed, status: 'completed', samples: [] };
    try {
      const run = createExperiment({ seed, runId: record.runId, config: protocol.config });
      record.state = run.observe();
      for (const tick of protocol.sampleTicks) {
        run.advance(tick - run.observe().tick);
        const state = run.observe();
        record.state = state;
        const descendant = state.organisms.filter(o => o.depth > 0).sort((a, b) => a.id - b.id)[0];
        const sample: BatchSample = { requestedTick: tick, status: state.tick < tick ? 'incomplete' : 'no-descendant',
          reason: state.tick < tick ? `Run stopped at tick ${state.tick}: ${state.outcome}` : 'No living descendant at scheduled tick', trialIds: [] };
        record.samples.push(sample);
        if (state.tick < tick) continue;
        if (descendant) {
          const retained = run.sampleController(descendant.id);
          record.state = run.observe();
          sample.comparison = run.compareControllers({ ...protocol.evaluation, baselineId: protocol.baselineId, sampleId: retained.sampleId });
          sample.status = 'evaluated';
          delete sample.reason;
          sample.trialIds = sample.comparison.trials.map(t => `${record.runId}:tick-${tick}:${t.trialId}`);
          sample.delta = { survivalSeconds: 0, foodAcquired: 0, energySpent: 0 };
          for (const key of metrics) sample.delta[key] = sample.comparison.trials.reduce((sum, trial) =>
            sum + trial.descendant.metrics[key] - trial.baseline.metrics[key], 0) / sample.comparison.trials.length;
        }
      }
      run.advance(protocol.ticks - run.observe().tick);
      record.state = run.observe();
      record.status = record.state.outcome === 'running' ? 'completed' : record.state.outcome;
    } catch (error) {
      record.status = 'software-failure';
      record.error = error instanceof Error ? error.message : String(error);
      const pending = record.samples.at(-1);
      if (pending && pending.status !== 'evaluated') {
        pending.status = 'software-failure'; pending.reason = record.error;
      }
      for (const tick of protocol.sampleTicks.slice(record.samples.length))
        record.samples.push({ requestedTick: tick, status: 'software-failure', reason: record.error, trialIds: [] });
    }
    return record;
  });
  const summary = protocol.sampleTicks.map((tick, index) => {
    const included = runs.filter(run => run.samples[index]?.delta);
    const range = (key: keyof Metrics): Range | null => {
      const values = included.map(run => run.samples[index]!.delta![key]);
      return values.length ? { mean: values.reduce((a, b) => a + b, 0) / values.length,
        min: Math.min(...values), max: Math.max(...values) } : null;
    };
    return { tick, includedRuns: included.length, excludedRunIds: runs.filter(run => !included.includes(run)).map(run => run.runId),
      survivalSeconds: range('survivalSeconds'), foodAcquired: range('foodAcquired'), energySpent: range('energySpent') };
  });
  return { schemaVersion: 1, simulationVersion: SIMULATION_VERSION, protocol, runs, summary };
}
