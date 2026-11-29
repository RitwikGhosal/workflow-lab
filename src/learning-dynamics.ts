import { DEFAULT_CONFIG, SIMULATION_VERSION, evaluateRecordedController, type Config } from './experiment.js';
import { validateEvaluation, type EvaluationResult } from './evaluation.js';
import type { Controller } from './controller.js';
import { integer, parameters, recordLearningRun, type Feedback, type LearningRecording } from './learning-recording.js';
import { analyzeDirections, mean, mutationStatistics, validateFeedback, type MutationObservation } from './learning-statistics.js';

export interface LearningProtocol {
  id: string; seeds: number[]; samplingSeed: number; neutralSeeds: number[];
  ticks: number; sampleTicks: number[]; config?: Partial<Config>; followUpTicks: number; cutoffTick: number;
  populationSampleSize: number; mutationSampleSizePerGroup: number; maxBirths: number; maxEvaluationTicks: number; maxEcologicalWork?: number;
  evaluation: { environmentSeeds: number[]; durationTicks: number; initialEnergy: number };
  feedbackWeights: Feedback; reproductionScale: number;
}
type Metrics = EvaluationResult['metrics'];
export interface ControllerEvaluation {
  id: number; controller: Controller;
  trials: { environmentSeed: number; metrics: Metrics }[]; meanFood: number; meanSurvival: number;
}
export interface PopulationEvaluation {
  eligible: number; selectedIds: number[]; inclusionProbability: number | null;
  controllers: ControllerEvaluation[]; meanFood: number | null; meanSurvival: number | null;
}
export interface LearningCurve {
  tick: number; actualTick: number; status: string; births: number; mutationExposure: number;
  ecological: PopulationEvaluation;
  neutral: { seed: number; events: number; meanDepth: number; population: PopulationEvaluation }[];
}
export interface EvaluatedMutation extends MutationObservation {
  parentId: number; group: 'train' | 'test'; parent: ControllerEvaluation; child: ControllerEvaluation;
  pairedFoodDifferences: number[]; pairedSurvivalDifferences: number[];
}
export interface LearningRun {
  runId: string; seed: number; status: string; error?: string; recording?: LearningRecording;
  curves: LearningCurve[]; mutations: EvaluatedMutation[];
  mutationSampling?: { trainEligible: number; testEligible: number; gapOrCensored: number; trainSelected: number[]; testSelected: number[] };
  mutationStatistics?: ReturnType<typeof mutationStatistics>;
  directions?: ReturnType<typeof analyzeDirections>;
  evaluatedOutcomes?: { positive: number; negative: number; tied: number };
  neutralFinal?: { seed: number; events: number; population: NeutralIndividual[] }[];
}
export interface LearningReport {
  schemaVersion: 1; analysisVersion: '1.0.0'; simulationVersion: string; protocol: LearningProtocol;
  samplingAlgorithm: string; parameterOrder: string; estimatedMaxEvaluationTicks: number; actualEvaluationTicks: number;
  runs: LearningRun[];
}
interface NeutralIndividual { id: number; parentId: number | null; depth: number; controller: Controller }

/** Versioned Mulberry32 stream, separate from all evolutionary random state. */
function randomStream(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function sample<T>(values: T[], count: number, random: () => number): T[] {
  const pool = [...values];
  for (let i = 0; i < Math.min(count, pool.length); i++) {
    const j = i + Math.floor(random() * (pool.length - i));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return pool.slice(0, count);
}
function mutate(controller: Controller, config: Config, random: () => number): Controller {
  const change = (value: number) => random() < config.mutationProbability ? value + (random() * 2 - 1) * config.mutationAmplitude : value;
  return { inputWeights: controller.inputWeights.map(row => row.map(change)), hiddenBiases: controller.hiddenBiases.map(change),
    outputWeights: controller.outputWeights.map(row => row.map(change)), outputBiases: controller.outputBiases.map(change) };
}

export function runLearningExperiment(input: LearningProtocol, onRun?: (partial: LearningReport) => void): LearningReport {
  const protocol = structuredClone(input);
  if (!protocol || typeof protocol.id !== 'string' || !protocol.id.trim() || protocol.id.length > 1000) throw new Error('id must be a nonempty label, at most 1000 characters');
  const seeds = (values: number[], name: string, max: number) => {
    if (!Array.isArray(values) || !values.length || values.length > max || new Set(values).size !== values.length) throw new Error(`${name} must be distinct seeds (1–${max})`);
    for (const seed of values) integer(seed, name, 0, 0xffffffff);
  };
  seeds(protocol.seeds, 'seeds', 5); seeds(protocol.neutralSeeds, 'neutralSeeds', 5);
  integer(protocol.samplingSeed, 'samplingSeed', 0, 0xffffffff);
  integer(protocol.ticks, 'ticks', 1, 20000);
  integer(protocol.cutoffTick, 'cutoffTick', 1, protocol.ticks - 1);
  integer(protocol.followUpTicks, 'followUpTicks', 1, protocol.cutoffTick);
  integer(protocol.populationSampleSize, 'populationSampleSize', 1, 32);
  integer(protocol.mutationSampleSizePerGroup, 'mutationSampleSizePerGroup', 1, 32);
  integer(protocol.maxBirths, 'maxBirths', 1, 2000);
  integer(protocol.maxEvaluationTicks, 'maxEvaluationTicks', 1, 5000000);
  protocol.maxEcologicalWork ??= 50000000;
  integer(protocol.maxEcologicalWork, 'maxEcologicalWork', 1, 100000000);
  if (!Array.isArray(protocol.sampleTicks) || !protocol.sampleTicks.length || protocol.sampleTicks.length > 50 || protocol.sampleTicks[0] !== 0 ||
      protocol.sampleTicks.some((t, i) => !Number.isSafeInteger(t) || t < 0 || t > protocol.ticks || (i > 0 && t <= protocol.sampleTicks[i - 1]!)))
    throw new Error('sampleTicks must start at zero and strictly increase within ticks');
  const config = { ...DEFAULT_CONFIG, ...protocol.config };
  if (config.population > 256 || config.hiddenUnits * (config.foodSectorCount + 7) + 2 > 128 || config.foodPatchCount > 128)
    throw new Error('Pilot limits: 256 founders, 128 parameters, 128 food patches');
  if (!protocol.evaluation || protocol.evaluation.environmentSeeds?.length < 2) throw new Error('At least two held-out environments are required');
  validateEvaluation({ ...protocol.evaluation, playbackIntervalTicks: protocol.evaluation.durationTicks }, config, protocol.seeds);
  validateFeedback(protocol.feedbackWeights, protocol.reproductionScale);
  const estimatedMaxEvaluationTicks = protocol.seeds.length * (protocol.sampleTicks.length * protocol.populationSampleSize * (1 + protocol.neutralSeeds.length) +
    4 * protocol.mutationSampleSizePerGroup) * protocol.evaluation.environmentSeeds.length * protocol.evaluation.durationTicks;
  if (estimatedMaxEvaluationTicks > protocol.maxEvaluationTicks) throw new Error(`Projected evaluation work ${estimatedMaxEvaluationTicks} exceeds maxEvaluationTicks`);
  const report: LearningReport = { schemaVersion: 1, analysisVersion: '1.0.0', simulationVersion: SIMULATION_VERSION, protocol,
    samplingAlgorithm: 'Mulberry32-v1 partial-Fisher-Yates without replacement; separate per-run ecological/neutral/birth streams',
    parameterOrder: 'inputWeights row-major, hiddenBiases, outputWeights row-major, outputBiases',
    estimatedMaxEvaluationTicks, actualEvaluationTicks: 0, runs: [] };
  for (const [index, seed] of protocol.seeds.entries()) {
    const run: LearningRun = { runId: `${protocol.id}:run-${index}:seed-${seed}`, seed, status: 'software-failure', curves: [], mutations: [] };
    report.runs.push(run);
    try {
      const recording = recordLearningRun({ seed, runId: run.runId, config: protocol.config, ticks: protocol.ticks,
        sampleTicks: protocol.sampleTicks, followUpTicks: protocol.followUpTicks, maxBirths: protocol.maxBirths, maxEcologicalWork: protocol.maxEcologicalWork });
      run.recording = recording; run.status = recording.status;
      const effectiveConfig = recording.finalState.config;
      const cache = new Map<string, ControllerEvaluation['trials']>();
      const evaluate = (id: number, controller: Controller): ControllerEvaluation => {
        const key = JSON.stringify(parameters(controller));
        let trials = cache.get(key);
        if (!trials) {
          trials = protocol.evaluation.environmentSeeds.map(environmentSeed => {
            if (report.actualEvaluationTicks + protocol.evaluation.durationTicks > protocol.maxEvaluationTicks) throw new Error('Diagnostic trial tick budget exhausted');
            report.actualEvaluationTicks += protocol.evaluation.durationTicks;
            return { environmentSeed, metrics: evaluateRecordedController({ controller, config: effectiveConfig, environmentSeed,
              durationTicks: protocol.evaluation.durationTicks, initialEnergy: protocol.evaluation.initialEnergy }) };
          });
          cache.set(key, trials);
        }
        return { id, controller: structuredClone(controller), trials: structuredClone(trials),
          meanFood: mean(trials.map(t => t.metrics.foodAcquired))!, meanSurvival: mean(trials.map(t => t.metrics.survivalSeconds))! };
      };
      const population = (members: { id: number; controller: Controller }[], random: () => number): PopulationEvaluation => {
        const selected = sample(members, protocol.populationSampleSize, random);
        const controllers = selected.map(o => evaluate(o.id, o.controller));
        return { eligible: members.length, selectedIds: selected.map(o => o.id), inclusionProbability: members.length ? selected.length / members.length : null,
          controllers, meanFood: mean(controllers.map(c => c.meanFood)), meanSurvival: mean(controllers.map(c => c.meanSurvival)) };
      };
      const ecologicalRandom = randomStream((protocol.samplingSeed ^ seed) >>> 0);
      const neutral = protocol.neutralSeeds.map(neutralSeed => ({ seed: neutralSeed, events: 0,
        evaluatedEvents: -1, evaluation: null as PopulationEvaluation | null,
        random: randomStream(neutralSeed), sampleRandom: randomStream((protocol.samplingSeed ^ neutralSeed) >>> 0),
        population: recording.controllers.slice(0, effectiveConfig.population).map(o => ({ ...structuredClone(o), parentId: null, depth: 0 } as NeutralIndividual)) }));
      for (const snapshot of recording.snapshots) {
        const valid = snapshot.requestedTick === snapshot.actualTick && ['available', 'extinct', 'population-limit'].includes(snapshot.status);
        const extinct = snapshot.status === 'extinct';
        const curve: LearningCurve = { tick: snapshot.requestedTick, actualTick: snapshot.actualTick, status: snapshot.status,
          births: snapshot.births, mutationExposure: snapshot.births / effectiveConfig.population,
          ecological: population(valid && !extinct ? snapshot.ids.map(id => recording.controllers[id]!) : [], ecologicalRandom), neutral: [] };
        run.curves.push(curve);
        if (!valid && !extinct) continue;
        for (const control of neutral) {
          while (control.events < snapshot.births) {
            const parent = control.population[Math.floor(control.random() * control.population.length)]!;
            const victim = Math.floor(control.random() * control.population.length);
            control.population[victim] = { id: effectiveConfig.population + control.events, parentId: parent.id,
              depth: parent.depth + 1, controller: mutate(parent.controller, effectiveConfig, control.random) };
            control.events++;
          }
          if (control.evaluatedEvents !== control.events) {
            control.evaluation = population(control.population, control.sampleRandom);
            control.evaluatedEvents = control.events;
          }
          curve.neutral.push({ seed: control.seed, events: control.events,
            meanDepth: mean(control.population.map(o => o.depth))!, population: structuredClone(control.evaluation!) });
        }
      }
      run.neutralFinal = neutral.map(c => ({ seed: c.seed, events: c.events, population: c.population }));
      const trainEligible = recording.births.filter(b => b.birthTick + protocol.followUpTicks <= protocol.cutoffTick && b.feedback !== null);
      const testEligible = recording.births.filter(b => b.birthTick > protocol.cutoffTick);
      const mutationRandom = randomStream((protocol.samplingSeed ^ seed ^ 0xa5a5a5a5) >>> 0);
      const train = sample(trainEligible, protocol.mutationSampleSizePerGroup, mutationRandom);
      const test = sample(testEligible, protocol.mutationSampleSizePerGroup, mutationRandom);
      run.mutationSampling = { trainEligible: trainEligible.length, testEligible: testEligible.length,
        gapOrCensored: recording.births.length - trainEligible.length - testEligible.length,
        trainSelected: train.map(b => b.id), testSelected: test.map(b => b.id) };
      for (const [group, births] of [['train', train], ['test', test]] as const) for (const birth of births) {
        const parent = evaluate(birth.parentId, recording.controllers[birth.parentId]!.controller);
        const child = evaluate(birth.id, recording.controllers[birth.id]!.controller);
        const pairedFoodDifferences = child.trials.map((trial, i) => trial.metrics.foodAcquired - parent.trials[i]!.metrics.foodAcquired);
        run.mutations.push({ id: birth.id, parentId: birth.parentId, birthTick: birth.birthTick, displacement: birth.displacement,
          feedback: birth.feedback, group, parent, child, pairedFoodDifferences,
          pairedSurvivalDifferences: child.trials.map((trial, i) => trial.metrics.survivalSeconds - parent.trials[i]!.metrics.survivalSeconds),
          performanceDelta: mean(pairedFoodDifferences)! });
      }
      run.mutationStatistics = mutationStatistics(recording.births.map(b => b.displacement));
      run.evaluatedOutcomes = { positive: run.mutations.filter(m => m.performanceDelta > 0).length,
        negative: run.mutations.filter(m => m.performanceDelta < 0).length, tied: run.mutations.filter(m => m.performanceDelta === 0).length };
      run.directions = analyzeDirections(run.mutations, { cutoffTick: protocol.cutoffTick, followUpTicks: protocol.followUpTicks,
        weights: protocol.feedbackWeights, reproductionScale: protocol.reproductionScale });
    } catch (error) {
      run.status = 'software-failure'; run.error = error instanceof Error ? error.message : String(error);
    }
    onRun?.(structuredClone(report));
  }
  return report;
}
