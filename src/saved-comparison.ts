import { DEFAULT_CONFIG, SIMULATION_VERSION, restoreExperiment, branchExperiment, type State, type Config } from './experiment.js';
import { checkpointDataEqual as equal, validateRecordedState } from './checkpoint.js';
import { validateBatchProtocol, type BatchReport } from './batch.js';
import { resolveConfig } from './configuration.js';
import { validateEvaluation } from './evaluation.js';
import { measurementPoint } from './measurements.js';
import type { ComparisonReport } from './evaluation.js';

type Delta = { survivalSeconds: number; foodAcquired: number; energySpent: number };
export interface SavedEvaluation { tick: number; status: string; reason?: string; trialIds: string[]; report?: ComparisonReport; delta?: Delta }
export interface SavedHistory {
  artifactIndex: number; runId: string; seed: number; status: string; error?: string;
  state?: State; requestedConfig?: Partial<Config>; requestedTicks?: number; requestedAdvanceTicks?: number; startTick?: number; samplingPolicy: string;
  evaluations: SavedEvaluation[];
}
export interface SavedPair {
  left: number; right: number; relationship: 'distinct-seeds' | 'shared-seed-or-history';
  configDifferences: { parameter: string; left: unknown; right: unknown }[];
  warnings: string[];
  evaluations: { left: number; right: number; matched: boolean; reasons: string[] }[];
}
export interface SavedComparison {
  schemaVersion: 1; artifacts: unknown[]; histories: SavedHistory[]; pairs: SavedPair[]; distinctSeedHistories: number; limitations: string[];
}
const metrics = ['survivalSeconds', 'foodAcquired', 'energySpent'] as const;
function requireSaved(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Invalid saved experiment: ${message}`);
}
function finiteTree(value: unknown): void {
  if (typeof value === 'number') requireSaved(Number.isFinite(value), 'nonfinite number');
  if (value && typeof value === 'object') Object.values(value).forEach(finiteTree);
}
function stateRecord(value: State): State {
  requireSaved(value?.simulationVersion === SIMULATION_VERSION, 'unsupported simulation version');
  if (value.branch) {
    const initial = branchExperiment(value.branch.parentCheckpoint, { runId: value.runId, changes: value.branch.changes }).observe();
    requireSaved(value.seed === initial.seed && value.branch.tick === initial.tick && value.tick >= initial.tick && equal(initial.config, value.config), 'branch provenance disagrees');
  }
  requireSaved(equal(resolveConfig(value.config), value.config), 'effective configuration missing fields');
  validateRecordedState(value, SIMULATION_VERSION, Object.keys(DEFAULT_CONFIG));
  requireSaved(equal(measurementPoint(value, value.measurements.individuals), value.measurements.current), 'current ecological measurements disagree');
  return value;
}
function evaluation(report: ComparisonReport, state: State, tick: number, trialIds: string[]): SavedEvaluation {
  requireSaved(report?.schemaVersion === 1 && report.source?.simulationVersion === SIMULATION_VERSION, 'unsupported evaluation schema/version');
  requireSaved(report.source.runId === state.runId && report.source.seed === state.seed && report.source.tick === tick && tick <= state.tick,
    'evaluation source identity/tick disagrees');
  requireSaved(report.baseline?.runId === state.runId && report.baseline.seed === state.seed && report.baseline.tick === 0 &&
    report.baseline.simulationVersion === SIMULATION_VERSION && equal(report.baseline.config, state.config) &&
    equal(state.initialControllers.find(c => c.id === report.baseline.id)?.controller, report.baseline.controller), 'baseline provenance disagrees');
  const descendant = report.descendant;
  requireSaved(descendant?.seed === state.seed && descendant.simulationVersion === SIMULATION_VERSION && descendant.tick <= tick &&
    equal(descendant.source, state.ancestry[descendant.source.id]) && descendant.source.depth > 0 &&
    (descendant.runId === state.runId && equal(descendant.config, state.config) ||
      !!state.branch?.parentCheckpoint.state.samples.some(sample => equal(sample, descendant))), 'descendant provenance disagrees');
  const retained = state.samples.find(sample => sample.sampleId === descendant.sampleId);
  const living = state.organisms.find(organism => organism.id === descendant.source.id);
  requireSaved(Number.isInteger(descendant.sampleId) && descendant.sampleId >= 0 &&
    (retained ? equal(retained, descendant) : descendant.sampleId < (state.samples[0]?.sampleId ?? 0)) &&
    (!living || equal(living.controller, descendant.controller)), 'descendant sample/controller contradicts retained evidence');
  const p = report.protocol;
  requireSaved(p?.reproduction === 'disabled' && Number.isInteger(p.durationTicks) && p.durationTicks > 0 &&
    p.durationSeconds === p.durationTicks * p.config.tickSeconds &&
    equal(p.config, { ...state.config, population: 1, populationCeiling: 2, initialEnergy: p.initialEnergy }) &&
    p.initialEnergy > 0 && p.initialEnergy <= p.config.maxEnergy &&
    Array.isArray(p.environmentSeeds) && p.environmentSeeds.length > 0 && new Set(p.environmentSeeds).size === p.environmentSeeds.length &&
    p.environmentSeeds.every(seed => Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff && seed !== state.seed), 'evaluation protocol disagrees');
  validateEvaluation(p, p.config, [state.seed]);
  requireSaved(Array.isArray(report.trials) && report.trials.length === p.environmentSeeds.length && trialIds.length === report.trials.length &&
    new Set(trialIds).size === trialIds.length, 'trial identities/count');
  const delta: Delta = { survivalSeconds: 0, foodAcquired: 0, energySpent: 0 };
  report.trials.forEach((trial, i) => {
    requireSaved(trial.trialId === `trial-${i}-seed-${trial.environmentSeed}` && trial.environmentSeed === p.environmentSeeds[i], 'trial environment/identity disagrees');
    for (const role of ['baseline', 'descendant'] as const) {
      const result = trial[role];
      requireSaved(result?.births === 0 && equal(result.controller, report[role].controller), 'trial controller/reproduction disagrees');
      const m = result.metrics;
      requireSaved(m && metrics.every(key => typeof m[key] === 'number' && m[key] >= 0) &&
        m.survivalSeconds <= p.durationSeconds && m.energySpent === m.movement + m.metabolism &&
        (m.survivedHorizon === true && m.deathTick === null && m.survivalSeconds === p.durationSeconds ||
          m.survivedHorizon === false && Number.isInteger(m.deathTick) && m.deathTick! > 0 &&
          m.deathTick! <= p.durationTicks && m.survivalSeconds === m.deathTick! * p.config.tickSeconds), 'trial metric definitions disagree');
    }
    for (const key of metrics) delta[key] += (trial.descendant.metrics[key] - trial.baseline.metrics[key]) / report.trials.length;
  });
  return { tick, status: 'evaluated', trialIds, report, delta };
}

/** Read-only comparison of persisted records; never runs trials or pools histories. */
export function compareSavedExperiments(inputs: unknown[]): SavedComparison {
  requireSaved(Array.isArray(inputs) && inputs.length > 0, 'provide at least one artifact');
  const artifacts = structuredClone(inputs);
  const histories: SavedHistory[] = [];
  artifacts.forEach((input, artifactIndex) => {
    finiteTree(input);
    requireSaved(input && typeof input === 'object', 'artifact must be an object');
    const record = input as Record<string, unknown>;
    if ('runs' in record) {
      const batch = input as BatchReport;
      requireSaved(batch.schemaVersion === 1 && batch.simulationVersion === SIMULATION_VERSION && Array.isArray(batch.runs) && batch.runs.length > 0 &&
        batch.protocol?.samplingPolicy === 'lowest-id-descendant' && Array.isArray(batch.protocol.seeds), 'unsupported batch schema/protocol');
      validateBatchProtocol(batch.protocol);
      requireSaved(batch.runs.length === batch.protocol.seeds.length, 'batch run count');
      batch.runs.forEach((run, index) => {
        requireSaved(run.runId === `${batch.protocol.batchId}:run-${index}:seed-${run.seed}` && run.seed === batch.protocol.seeds[index], 'batch run identity');
        requireSaved(['completed', 'extinct', 'population-limit', 'software-failure'].includes(run.status), 'run status');
        const state = run.state ? stateRecord(run.state) : undefined;
        if (run.status === 'software-failure') requireSaved(typeof run.error === 'string' && run.error.length > 0, 'missing software failure reason');
        requireSaved(state || run.status === 'software-failure', 'missing run state');
        if (state) requireSaved(state.runId === run.runId && state.seed === run.seed &&
          state.tick <= batch.protocol.ticks && (run.status !== 'completed' || state.tick === batch.protocol.ticks) &&
          equal(state.config, { ...DEFAULT_CONFIG, ...batch.protocol.config }) && !state.branch &&
          (run.status === 'software-failure' || run.status === (state.outcome === 'running' ? 'completed' : state.outcome)), 'batch state provenance/status');
        requireSaved(Array.isArray(run.samples) && run.samples.length === batch.protocol.sampleTicks.length, 'sample schedule');
        const evaluations = run.samples.map((sample, i) => {
          requireSaved(sample.requestedTick === batch.protocol.sampleTicks[i] &&
            ['evaluated', 'no-descendant', 'incomplete', 'software-failure'].includes(sample.status), 'sample tick/status');
          if (sample.status === 'evaluated') {
            requireSaved(state && sample.comparison, 'missing evaluated sample');
            requireSaved(sample.comparison.baseline.id === batch.protocol.baselineId &&
              sample.comparison.descendant.tick === sample.requestedTick &&
              equal({ environmentSeeds: sample.comparison.protocol.environmentSeeds,
                durationTicks: sample.comparison.protocol.durationTicks, initialEnergy: sample.comparison.protocol.initialEnergy,
                playbackIntervalTicks: sample.comparison.protocol.playbackIntervalTicks }, batch.protocol.evaluation), 'batch evaluation protocol disagrees');
            const evaluated = evaluation(sample.comparison, state, sample.requestedTick, sample.trialIds);
            requireSaved(sample.trialIds.every((id, j) => id === `${run.runId}:tick-${sample.requestedTick}:${sample.comparison!.trials[j]!.trialId}`), 'scoped trial IDs');
            return evaluated;
          }
          requireSaved(!sample.comparison && !sample.delta && typeof sample.reason === 'string' && Array.isArray(sample.trialIds) && sample.trialIds.length === 0, 'missing sample reason or unexpected result');
          return { tick: sample.requestedTick, status: sample.status, reason: sample.reason, trialIds: sample.trialIds };
        });
        histories.push({ artifactIndex, runId: run.runId, seed: run.seed, status: run.status, error: run.error, state,
          requestedConfig: batch.protocol.config, requestedTicks: batch.protocol.ticks, samplingPolicy: batch.protocol.samplingPolicy, evaluations });
      });
    } else if (record.formatVersion === 1) {
      const state = restoreExperiment(input).observe();
      histories.push({ artifactIndex, runId: state.runId, seed: state.seed, status: state.outcome, state, samplingPolicy: 'no saved evaluations', evaluations: [] });
    } else {
      const state = record.state ? stateRecord(record.state as State) : record.lastValidState ? stateRecord(record.lastValidState as State) : undefined;
      requireSaved(state, 'unsupported artifact or missing last valid state (use batch reports for pre-initialization failures)');
      const status = record.outcome;
      requireSaved(status === 'software-failure' || status === state.outcome, 'record outcome disagrees');
      const report = record.comparison as ComparisonReport | undefined;
      const timing = record.measurements as { requestedTicks?: number; advancedTicks?: number } | undefined;
      let startTick: number | undefined;
      let requestedTicks: number | undefined;
      if (timing?.requestedTicks !== undefined) {
        requireSaved(Number.isSafeInteger(timing.requestedTicks) && timing.requestedTicks >= 0 &&
          Number.isSafeInteger(timing.advancedTicks) && timing.advancedTicks! >= 0 && timing.advancedTicks! <= state.tick &&
          timing.advancedTicks! <= timing.requestedTicks, 'requested/advanced horizon');
        startTick = state.tick - timing.advancedTicks!;
        requestedTicks = startTick + timing.requestedTicks;
        requireSaved(Number.isSafeInteger(requestedTicks), 'requested absolute horizon');
      }
      histories.push({ artifactIndex, runId: state.runId, seed: state.seed, status: status as string,
        error: String(record.failure ?? record.message ?? ''), state, requestedTicks, startTick, requestedAdvanceTicks: timing?.requestedTicks, samplingPolicy: 'experimenter-selected',
        evaluations: report ? [evaluation(report, state, report.source.tick, report.trials.map(t => `${state.runId}:tick-${report.source.tick}:${t.trialId}`))] : [] });
    }
  });
  const pairs: SavedPair[] = [];
  histories.forEach((left, i) => histories.slice(i + 1).forEach((right, j) => {
    const configDifferences = Object.keys(DEFAULT_CONFIG).flatMap(parameter => {
      const key = parameter as keyof Config, a = left.state?.config[key], b = right.state?.config[key];
      return a === b ? [] : [{ parameter, left: a, right: b }];
    });
    const warnings: string[] = [];
    if (left.seed === right.seed) warnings.push('Shared seed or evolutionary history: branches, repeated samples and replays are not independent evolutionary runs.');
    if (left.runId === right.runId) warnings.push('Repeated run identity: these records are observations of the same named run.');
    if (configDifferences.length) warnings.push('Ecological configurations differ; raw trends are descriptive, not a matched ecological contrast.');
    if (left.state?.tick !== right.state?.tick || left.requestedTicks !== right.requestedTicks) warnings.push('Different ecological observation/requested horizons; compare simulated seconds and censoring explicitly.');
    const evaluations = left.evaluations.flatMap((a, ai) => right.evaluations.map((b, bi) => {
      const reasons: string[] = [];
      if (!a.report || !b.report) reasons.push('Missing individual evaluation; unavailable is not zero.');
      else {
        if (!equal(a.report.protocol, b.report.protocol)) reasons.push('Unmatched evaluation environments or protocols/configurations.');
        if (a.tick !== b.tick) reasons.push('Different evolutionary sampling ticks.');
        if (a.report.baseline.id !== b.report.baseline.id || left.samplingPolicy !== right.samplingPolicy) reasons.push('Different baseline or controller sampling policies.');
        if (a.report.protocol.environmentSeeds.includes(right.seed) || b.report.protocol.environmentSeeds.includes(left.seed)) reasons.push('Evaluation environment seen by a compared evolutionary history.');
      }
      return { left: ai, right: bi, matched: reasons.length === 0, reasons };
    }));
    if (!left.evaluations.length || !right.evaluations.length) warnings.push('No saved individual evaluations for one or both histories.');
    pairs.push({ left: i, right: i + j + 1, relationship: left.seed === right.seed ? 'shared-seed-or-history' : 'distinct-seeds', configDifferences, warnings, evaluations });
  }));
  return { schemaVersion: 1, artifacts, histories, pairs, distinctSeedHistories: new Set(histories.map(h => h.seed)).size,
    limitations: ['No pooled aggregates or winner claims. Distinct seed histories are an upper bound, not proof of statistical independence.',
      'Ecological lifetime means and reproduction describe competition; isolated foraging trials have reproduction disabled.',
      'Per-sample deltas are mean paired descendant minus baseline: survival in seconds, food acquired and expenditure in energy units. Null, negative and missing results remain visible.',
      'Observed lifetimes are censored at death or the horizon. Population limits and software failures are computational outcomes.',
      'Saved values are validated for schema and internal consistency, not authenticated or replay-proven. Historical foraging points cannot be reconstructed from final totals.'] };
}
