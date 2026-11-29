import type { Controller } from './controller.js';
import type { Config, ControllerSample, FoodPatch, Organism, State } from './experiment.js';

export interface ComparisonOptions {
  sampleId: number; baselineId: number; environmentSeeds: number[];
  durationTicks: number; initialEnergy: number; playbackIntervalTicks: number;
}
export interface EvaluationFrame {
  elapsedTicks: number; organism: Organism | null; food: FoodPatch[];
}
export interface EvaluationResult {
  controller: Controller; births: number; frames: EvaluationFrame[];
  metrics: { survivalSeconds: number; survivedHorizon: boolean; deathTick: number | null;
    foodAcquired: number; foodRetained: number; movement: number; metabolism: number; energySpent: number };
}
export interface ComparisonReport {
  schemaVersion: 1;
  source: { runId: string; tick: number; seed: number; simulationVersion: string };
  baseline: { id: number; tick: 0; runId: string; seed: number; simulationVersion: string; config: Config; controller: Controller };
  descendant: ControllerSample;
  protocol: { config: Config; reproduction: 'disabled'; durationTicks: number; durationSeconds: number;
    initialEnergy: number; playbackIntervalTicks: number; environmentSeeds: number[] };
  trials: { trialId: string; environmentSeed: number; baseline: EvaluationResult; descendant: EvaluationResult }[];
}
type TrialFactory = (seed: number, config: Config, controller: Controller) => {
  advance(ticks: number): State['outcome']; observe(): State;
};

export function evaluationMetrics(state: State): EvaluationResult['metrics'] {
  const measured = state.measurements.individuals[0]!;
  return { survivalSeconds: measured.observedTicks * state.config.tickSeconds,
    survivedHorizon: measured.deathTick === null, deathTick: measured.deathTick,
    foodAcquired: measured.foodAcquired, foodRetained: measured.foodRetained,
    movement: measured.movement, metabolism: measured.metabolism, energySpent: measured.movement + measured.metabolism };
}

export function validateEvaluation(options: Omit<ComparisonOptions, 'sampleId' | 'baselineId'>, config: Config, seenSeeds: number[]): void {
  for (const key of ['durationTicks', 'playbackIntervalTicks'] as const)
    if (!Number.isInteger(options[key]) || options[key] < 1 || options[key] > 100000)
      throw new Error(`${key} must be an integer from 1 to 100000`);
  if (!Number.isFinite(options.initialEnergy) || options.initialEnergy <= 0 || options.initialEnergy > config.maxEnergy)
    throw new Error('initialEnergy must be positive and no greater than maxEnergy');
  if (!Array.isArray(options.environmentSeeds) || options.environmentSeeds.length < 1 || options.environmentSeeds.length > 100 ||
    new Set(options.environmentSeeds).size !== options.environmentSeeds.length ||
    options.environmentSeeds.some(seed => !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff || seenSeeds.includes(seed)))
    throw new Error('environmentSeeds must contain 1–100 distinct unsigned 32-bit seeds unseen by this evolutionary run');
  if ((1 + Math.ceil(options.durationTicks / options.playbackIntervalTicks)) * options.environmentSeeds.length > 10000)
    throw new Error('Protocol exceeds 10000 paired playback frames; increase playbackIntervalTicks or reduce trial count/horizon');
}

export function compareControllers(source: State, options: ComparisonOptions, makeTrial: TrialFactory): ComparisonReport {
  validateEvaluation(options, source.config, [source.seed]);
  const descendant = source.samples.find(s => s.sampleId === options.sampleId);
  const baseline = source.initialControllers.find(c => c.id === options.baselineId);
  if (!descendant) throw new Error('Select a retained descendant sample');
  if (!baseline) throw new Error('Select a saved initial controller');
  const config = { ...source.config, population: 1, populationCeiling: 2, initialEnergy: options.initialEnergy };
  const evaluate = (seed: number, controller: Controller): EvaluationResult => {
    const trial = makeTrial(seed, config, controller);
    const frames: EvaluationFrame[] = [];
    let state = trial.observe();
    const frame = (elapsedTicks: number) => frames.push({ elapsedTicks, organism: state.organisms[0] ?? null, food: state.food });
    frame(0);
    for (let elapsed = 0; elapsed < options.durationTicks;) {
      const ticks = Math.min(options.playbackIntervalTicks, options.durationTicks - elapsed);
      trial.advance(ticks); elapsed += ticks; state = trial.observe(); frame(elapsed);
    }
    return { controller: structuredClone(controller), births: state.births, frames,
      metrics: evaluationMetrics(state) };
  };
  return structuredClone({ schemaVersion: 1, source: { runId: source.runId, tick: source.tick, seed: source.seed,
    simulationVersion: source.simulationVersion },
    baseline: { ...baseline, tick: 0, runId: source.runId, seed: source.seed,
      simulationVersion: source.simulationVersion, config: source.config }, descendant,
    protocol: { config, reproduction: 'disabled', durationTicks: options.durationTicks,
      durationSeconds: options.durationTicks * config.tickSeconds, initialEnergy: options.initialEnergy,
      playbackIntervalTicks: options.playbackIntervalTicks, environmentSeeds: options.environmentSeeds },
    trials: options.environmentSeeds.map((seed, index) => ({ trialId: `trial-${index}-seed-${seed}`, environmentSeed: seed,
      baseline: evaluate(seed, baseline.controller), descendant: evaluate(seed, descendant.controller) })) });
}
