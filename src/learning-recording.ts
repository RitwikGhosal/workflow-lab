import { createExperiment, DEFAULT_CONFIG, type Config, type State } from './experiment.js';
import type { Controller } from './controller.js';
import type { IndividualMeasurements } from './measurements.js';

export interface RecordingOptions {
  seed: number; runId: string; config?: Partial<Config>; ticks: number; sampleTicks: number[];
  followUpTicks: number; maxBirths: number; maxEcologicalWork?: number;
}
export interface Feedback { energy: number; survival: number; reproduction: number }
export interface BirthRecord {
  id: number; parentId: number; birthTick: number; displacement: number[];
  parentStartingEnergy: number; childStartingEnergy: number;
  followUpStatus: 'complete' | 'censored'; feedback: Feedback | null;
  window?: { parent: IndividualMeasurements; child: IndividualMeasurements };
}
export interface PopulationSnapshot {
  requestedTick: number; actualTick: number; births: number; ids: number[];
  status: 'available' | 'extinct' | 'population-limit' | 'recording-limit' | 'work-limit';
}
export interface LearningRecording {
  options: RecordingOptions; controllers: { id: number; controller: Controller }[]; births: BirthRecord[];
  snapshots: PopulationSnapshot[]; status: 'completed' | 'extinct' | 'population-limit' | 'recording-limit' | 'work-limit'; finalState: State;
  ecologicalWork: number;
}
export function parameters(controller: Controller): number[] {
  return [...controller.inputWeights.flat(), ...controller.hiddenBiases, ...controller.outputWeights.flat(), ...controller.outputBiases];
}
export function integer(value: number, name: string, min: number, max: number): void {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`${name} must be an integer in [${min}, ${max}]`);
}

/** Reads detached states only. No callbacks, scores or random draws enter the baseline. */
export function recordLearningRun(input: RecordingOptions): LearningRecording {
  const options = structuredClone(input);
  options.maxEcologicalWork ??= 50000000;
  integer(options.maxEcologicalWork, 'maxEcologicalWork', 1, 100000000);
  integer(options.ticks, 'ticks', 1, 20000);
  integer(options.followUpTicks, 'followUpTicks', 1, options.ticks);
  integer(options.maxBirths, 'maxBirths', 1, 2000);
  if (!Array.isArray(options.sampleTicks) || options.sampleTicks.length < 1 || options.sampleTicks.length > 50 || options.sampleTicks[0] !== 0 ||
      options.sampleTicks.some((tick, i) => !Number.isSafeInteger(tick) || tick < 0 || tick > options.ticks || (i > 0 && tick <= options.sampleTicks[i - 1]!)))
    throw new Error('sampleTicks must start at zero and increase within the horizon (maximum 50)');
  const effective = { ...DEFAULT_CONFIG, ...options.config };
  if (effective.population > 256 || effective.hiddenUnits * (effective.foodSectorCount + 7) + 2 > 128 || effective.foodPatchCount > 128 ||
      effective.trailLength > 1000 || effective.deadTrailRetention > 256)
    throw new Error('Pilot limits: 256 founders, 128 parameters/food patches, 1000 trail points and 256 dead trails');
  const run = createExperiment({ seed: options.seed, runId: options.runId, config: options.config });
  let state = run.observe();
  if (state.config.population > 256 || parameters(state.initialControllers[0]!.controller).length > 128)
    throw new Error('Research pilot supports at most 256 founders and 128 controller parameters');
  const controllers = structuredClone(state.initialControllers);
  const births: BirthRecord[] = [];
  const starts = new Map<number, { parent: IndividualMeasurements; child: IndividualMeasurements }>();
  const snapshots: PopulationSnapshot[] = [];
  let recordingLimit = false;
  let workLimit = false;
  let ecologicalWork = 0;
  const capture = (requestedTick: number) => snapshots.push({ requestedTick, actualTick: state.tick, births: state.births,
    ids: state.organisms.map(o => o.id), status: recordingLimit ? 'recording-limit' : workLimit ? 'work-limit' : state.outcome === 'running' ? 'available' : state.outcome });
  capture(0);
  const difference = (now: IndividualMeasurements, before: IndividualMeasurements): IndividualMeasurements => ({
    id: now.id, observedTicks: now.observedTicks - before.observedTicks, deathTick: now.deathTick,
    foodAcquired: now.foodAcquired - before.foodAcquired, foodRetained: now.foodRetained - before.foodRetained,
    movement: now.movement - before.movement, metabolism: now.metabolism - before.metabolism, offspring: now.offspring - before.offspring,
  });
  const finishWindows = () => {
    for (const birth of births) {
      if (birth.followUpStatus === 'complete' || (state.tick < birth.birthTick + options.followUpTicks && state.outcome !== 'extinct')) continue;
      const before = starts.get(birth.id)!;
      const parent = difference(state.measurements.individuals[birth.parentId]!, before.parent);
      const child = difference(state.measurements.individuals[birth.id]!, before.child);
      birth.window = { parent, child };
      const energy = (o: IndividualMeasurements) => (o.foodRetained - o.movement - o.metabolism) / state.config.maxEnergy;
      birth.feedback = { energy: energy(child) - energy(parent),
        survival: (child.observedTicks - parent.observedTicks) / options.followUpTicks,
        reproduction: child.offspring - parent.offspring };
      birth.followUpStatus = 'complete';
      starts.delete(birth.id);
    }
  };
  for (let tick = 1; tick <= options.ticks && state.outcome === 'running'; tick++) {
    const n = state.organisms.length;
    const nextN = Math.min(2 * n, state.config.populationCeiling);
    // Conservative work proxy: two density/food scans, copied parameters, trails and all-born records.
    const cost = n * (n + state.config.foodPatchCount + Math.min(tick, state.config.trailLength)) +
      nextN * (nextN + state.config.foodPatchCount + parameters(controllers[0]!.controller).length) +
      12 * controllers.length + 32 * (state.measurements.history.length + 1) + state.config.deadTrailRetention;
    if (ecologicalWork + cost > options.maxEcologicalWork) { workLimit = true; break; }
    ecologicalWork += cost;
    run.advance(1); state = run.observe();
    const newborns = state.organisms.filter(o => o.birthTick === state.tick && o.parentId !== null);
    if (births.length + newborns.length > options.maxBirths) { finishWindows(); recordingLimit = true; break; }
    for (const child of newborns) {
      const parent = controllers[child.parentId!]!;
      const parentValues = parameters(parent.controller);
      const displacement = parameters(child.controller).map((v, i) => v - parentValues[i]!);
      controllers.push({ id: child.id, controller: structuredClone(child.controller) });
      births.push({ id: child.id, parentId: child.parentId!, birthTick: state.tick, displacement,
        parentStartingEnergy: state.organisms.find(o => o.id === child.parentId)!.energy,
        childStartingEnergy: child.energy, followUpStatus: 'censored', feedback: null });
      starts.set(child.id, structuredClone({ parent: state.measurements.individuals[child.parentId!]!, child: state.measurements.individuals[child.id]! }));
    }
    finishWindows();
    if (options.sampleTicks.includes(state.tick)) capture(state.tick);
  }
  for (const tick of options.sampleTicks) if (!snapshots.some(s => s.requestedTick === tick)) capture(tick);
  snapshots.sort((a, b) => a.requestedTick - b.requestedTick);
  return { options, controllers, births, snapshots, ecologicalWork, status: recordingLimit ? 'recording-limit' : workLimit ? 'work-limit' : state.outcome === 'running' ? 'completed' : state.outcome,
    finalState: state };
}
