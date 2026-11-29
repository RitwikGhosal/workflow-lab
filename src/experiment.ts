import { checkpointDataEqual, validateCheckpoint } from './checkpoint.js';
import { activate, evaluate, wrap, type Controller } from './controller.js';
import { measurementPoint, type Measurements, type IndividualMeasurements, type MeasurementPoint } from './measurements.js';
import { compareControllers, evaluationMetrics, validateEvaluation, type ComparisonOptions, type ComparisonReport, type EvaluationResult } from './evaluation.js';
export { runBatch, type BatchOptions, type BatchReport } from './batch.js';

export const SIMULATION_VERSION = '0.5.0';
export const DEFAULT_CONFIG = Object.freeze({
  trailLength: 120, deadTrailRetention: 64, sampleRetention: 64,
  width: 1000, height: 700, population: 500, tickSeconds: 1 / 60,
  hiddenUnits: 6, initialParameterRange: 1, maxSpeed: 40, maxTurnRate: Math.PI,
  foodPatchCount: 30, foodPatchCapacity: 100, foodReplenishmentRate: 2,
  consumptionRadius: 10, consumptionRate: 20, initialEnergy: 50, maxEnergy: 100,
  metabolismRate: 1, movementCost: 0.05, sensorRange: 80, foodSectorCount: 4, densityScale: 10,
  reproductionThreshold: 90, reproductionCost: 10, offspringEnergyFraction: 0.5,
  offspringRadius: 5, mutationProbability: 0.1, mutationAmplitude: 0.1, populationCeiling: 10000,
  measurementIntervalTicks: 60,
});
export type Config = { -readonly [K in keyof typeof DEFAULT_CONFIG]: number };
export interface SensoryObservations {
  foodSectors: number[]; density: number; energy: number; speed: number; turnRate: number;
}
function controllerInputs(o: SensoryObservations): { label: string; value: number }[] {
  return [...o.foodSectors.map((value, index) => ({ label: `Food sector ${index} [0,1]`, value })),
    { label: 'Nearby density [0,1]', value: o.density }, { label: 'Energy [0,1]', value: o.energy },
    { label: 'Speed [0,1]', value: o.speed }, { label: 'Turn rate [-1,1]', value: o.turnRate }];
}
export interface Ancestry { id: number; parentId: number | null; depth: number; birthTick: number }
export interface Organism extends Ancestry {
  observations: SensoryObservations;
  id: number; x: number; y: number; heading: number; speed: number; turnRate: number; energy: number; controller: Controller;
}
export interface FoodPatch { id: number; x: number; y: number; energy: number }
export interface EnergyTotals {
  initialOrganisms: number; initialFood: number; replenished: number; foodConsumed: number;
  movement: number; metabolism: number; reproduction: number; discarded: number; living: number; food: number;
}
export interface TrailPoint { tick: number; x: number; y: number }
export interface Inspection {
  status: 'alive' | 'dead'; ancestry: Ancestry; organism: Organism | null; trail: TrailPoint[];
  neural: { tick: number; inputs: { label: string; value: number }[]; hidden: number[];
    outputs: { label: string; value: number }[] } | null;
}
export interface ControllerSample {
  sampleId: number; source: Ancestry; runId: string; tick: number; seed: number;
  simulationVersion: string; config: Config; controller: Controller;
}
export interface State {
  runId: string; samples: ControllerSample[];
  branch?: BranchRecord;
  measurements: Measurements;
  simulationVersion: string; seed: number; config: Config; tick: number; randomState: number; organisms: Organism[]; food: FoodPatch[]; energy: EnergyTotals; deaths: number; births: number; ancestry: Ancestry[]; initialControllers: { id: number; controller: Controller }[];
  outcome: 'running' | 'extinct' | 'population-limit';
  interruption: { reason: 'population-ceiling'; pendingParentIds: number[] } | null;
}

interface ExperimentOptions { seed: number; config?: Partial<Config>; runId?: string }
export interface ExperimentCheckpoint {
  formatVersion: 1;
  state: State;
  nextId: number; nextSampleId: number;
  trails: [number, TrailPoint[]][]; deadTrailIds: number[];
}
/** Conditions that can change without rewriting saved organisms or historical accounting. */
export const INTERVENTION_PARAMETERS = [
  'foodReplenishmentRate', 'consumptionRadius', 'consumptionRate', 'metabolismRate',
  'movementCost', 'sensorRange', 'densityScale', 'reproductionThreshold', 'reproductionCost',
  'offspringEnergyFraction', 'offspringRadius', 'mutationProbability', 'mutationAmplitude',
] as const;
export interface BranchOptions { runId: string; changes: Partial<Pick<Config, typeof INTERVENTION_PARAMETERS[number]>> }
export interface BranchRecord {
  tick: number;
  changes: BranchOptions['changes'];
  parentCheckpoint: ExperimentCheckpoint;
}

export function branchExperiment(checkpoint: unknown, options: BranchOptions): Experiment {
  const parent = restoreExperiment(checkpoint).checkpoint();
  if (!options || typeof options.runId !== 'string' || !options.runId.trim() || options.runId.length > 4096)
    throw new Error('Branch runId must be a nonempty string of at most 4096 characters');
  for (let source: ExperimentCheckpoint | undefined = parent; source; source = source.state.branch?.parentCheckpoint)
    if (source.state.runId === options.runId) throw new Error('Branch identity must differ from its ancestors');
  if (!options.changes || typeof options.changes !== 'object' || Array.isArray(options.changes))
    throw new Error('Intervention changes must be an object');
  for (const key of Object.keys(options.changes))
    if (!(INTERVENTION_PARAMETERS as readonly string[]).includes(key))
      throw new Error(`Unsupported intervention parameter: ${key}`);
  const saved = structuredClone(parent);
  saved.state.runId = options.runId;
  saved.state.config = { ...saved.state.config, ...options.changes };
  saved.state.branch = { tick: parent.state.tick, changes: structuredClone(options.changes), parentCheckpoint: parent };
  // The normal constructor validates effective configuration and recomputes current sensing.
  return createSimulation({ seed: saved.state.seed, config: saved.state.config, runId: options.runId }, undefined, saved);
}

export interface Experiment {
  checkpoint(): ExperimentCheckpoint;
  advance(ticks: number): State['outcome'];
  observe(): State;
  inspect(id: number): Inspection | null;
  sampleController(id: number): ControllerSample;
  compareControllers(options: ComparisonOptions): ComparisonReport;
}
export function createExperiment(options: ExperimentOptions): Experiment {
  return createSimulation(options);
}

export function restoreExperiment(checkpoint: unknown): Experiment {
  const record = (checkpoint as ExperimentCheckpoint | null)?.state?.branch;
  if (record !== undefined) {
    try {
      if (!record || Object.keys(record).sort().join(',') !== 'changes,parentCheckpoint,tick')
        throw new Error('invalid branch fields');
      const initial = branchExperiment(record.parentCheckpoint, {
        runId: (checkpoint as ExperimentCheckpoint).state.runId, changes: record.changes,
      }).observe();
      const state = (checkpoint as ExperimentCheckpoint).state;
      if (record.tick !== initial.tick || state.tick < record.tick ||
          !checkpointDataEqual(state.config, initial.config) || state.seed !== initial.seed)
        throw new Error('branch provenance disagrees');
    } catch (error) { throw new Error(`Invalid checkpoint: branch provenance: ${String(error)}`); }
  }
  validateCheckpoint(checkpoint, SIMULATION_VERSION, Object.keys(DEFAULT_CONFIG));
  const saved = structuredClone(checkpoint);
  try {
    const run = createSimulation({ seed: saved.state.seed, config: saved.state.config, runId: saved.state.runId }, undefined, saved);
    // Derived observations and current totals must agree with the retained scientific state.
    if (!checkpointDataEqual(run.observe(), saved.state))
      throw new Error('derived state or measurements disagree');
    return run;
  } catch (error) {
    throw new Error(`Invalid checkpoint: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Independent diagnostic worlds only; never injects parameters into a live ecosystem. */
export function evaluateRecordedController(options: { controller: Controller; config: Config;
  environmentSeed: number; durationTicks: number; initialEnergy: number }): EvaluationResult['metrics'] {
  const { controller, config, environmentSeed, durationTicks, initialEnergy } = options;
  validateEvaluation({ environmentSeeds: [environmentSeed], durationTicks, initialEnergy,
    playbackIntervalTicks: durationTicks }, config, []);
  const rows = [...controller.inputWeights, controller.hiddenBiases, ...controller.outputWeights, controller.outputBiases];
  if (controller.inputWeights.length !== config.hiddenUnits || controller.hiddenBiases.length !== config.hiddenUnits ||
      controller.outputWeights.length !== 2 || controller.outputBiases.length !== 2 ||
      controller.inputWeights.some(row => row.length !== config.foodSectorCount + 4) ||
      controller.outputWeights.some(row => row.length !== config.hiddenUnits) || rows.some(row => row.some(value => !Number.isFinite(value))))
    throw new Error('Controller parameters must be finite and match the configured architecture');
  const trial = createSimulation({ seed: environmentSeed, config: { ...config, population: 1, populationCeiling: 2, initialEnergy } }, controller);
  trial.advance(durationTicks);
  return evaluationMetrics(trial.observe());
}
// Trial mode is private: callers cannot inject controllers or disable ecological reproduction.
function createSimulation(options: ExperimentOptions, trialController?: Controller, saved?: ExperimentCheckpoint): Experiment {
  if (!Number.isInteger(options.seed) || options.seed < 0 || options.seed > 0xffffffff)
    throw new Error('seed must be an unsigned 32-bit integer');
  const seed = options.seed;
  if (options.config !== undefined && (!options.config || typeof options.config !== 'object' || Array.isArray(options.config)))
    throw new Error('configuration must be an object');
  const config = { ...DEFAULT_CONFIG, ...options.config };
  for (const [key, value] of Object.entries(config)) {
    if (!Object.hasOwn(DEFAULT_CONFIG, key)) throw new Error(`Unknown configuration: ${key}`);
    const allowsZero = ['foodReplenishmentRate', 'consumptionRate', 'metabolismRate', 'movementCost', 'offspringRadius', 'mutationProbability', 'mutationAmplitude'].includes(key);
    if (!Number.isFinite(value) || (allowsZero ? value < 0 : value <= 0))
      throw new Error(`${key} must be finite and ${allowsZero ? 'nonnegative' : 'positive'}`);
    if (value > 1e9) throw new Error(`${key} exceeds supported numerical bounds`);
  }
  if (!Number.isInteger(config.population) || config.population > 100000)
    throw new Error('population must be an integer from 1 to 100000');
  if (!Number.isInteger(config.hiddenUnits) || config.hiddenUnits > 256)
    throw new Error('hiddenUnits must be an integer from 1 to 256');
  if (config.width > 1e9 || config.height > 1e9 || config.tickSeconds > 1 || config.maxSpeed > 1e6 ||
      config.maxTurnRate > 1e6 || config.initialParameterRange > 100)
    throw new Error('configuration exceeds supported numerical bounds');
  if (!Number.isInteger(config.foodPatchCount) || config.foodPatchCount > 10000)
    throw new Error('foodPatchCount must be an integer from 1 to 10000');
  if (config.initialEnergy > config.maxEnergy) throw new Error('initialEnergy must not exceed maxEnergy');
  if (!Number.isInteger(config.foodSectorCount) || config.foodSectorCount > 64)
    throw new Error('foodSectorCount must be an integer from 1 to 64');
  if (!Number.isInteger(config.populationCeiling) || config.populationCeiling > 100000 || config.populationCeiling < config.population)
    throw new Error('populationCeiling must be an integer between population and 100000');
  if (config.reproductionCost >= config.reproductionThreshold)
    throw new Error('reproductionCost must be less than reproductionThreshold');
  if (config.offspringEnergyFraction >= 1) throw new Error('offspringEnergyFraction must be less than 1');
  if (config.mutationProbability > 1) throw new Error('mutationProbability must not exceed 1');
  for (const key of ['trailLength', 'deadTrailRetention', 'sampleRetention'] as const)
    if (!Number.isInteger(config[key]) || config[key] > 10000)
      throw new Error(`${key} must be an integer from 1 to 10000`);
  if (options.runId !== undefined && (typeof options.runId !== 'string' || !options.runId.trim() || options.runId.length > 4096))
    throw new Error('runId must be a nonempty string of at most 4096 characters');
  // A deterministic default identifies the replay recipe; callers may name independent executions.
  const runId = options.runId ?? `${SIMULATION_VERSION}:${seed}:${JSON.stringify(config)}`;
  const samples: ControllerSample[] = saved?.state.samples ?? [];
  let nextSampleId = saved?.nextSampleId ?? 0;
  if (!Number.isInteger(config.measurementIntervalTicks)) throw new Error('measurementIntervalTicks must be a positive integer');
  let randomState = seed;
  const random = () => {
    randomState = (randomState + 0x6d2b79f5) >>> 0;
    let t = randomState;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  const parameter = () => (random() * 2 - 1) * config.initialParameterRange;
  const vector = (size: number) => Array.from({ length: size }, parameter);
  let organisms: Omit<Organism, 'observations'>[] = Array.from({ length: config.population }, (_, id) => ({
    id, parentId: null, depth: 0, birthTick: 0, x: random() * config.width, y: random() * config.height, heading: random() * 2 * Math.PI,
    speed: 0, turnRate: 0, energy: config.initialEnergy,
    controller: { inputWeights: Array.from({ length: config.hiddenUnits }, () => vector(config.foodSectorCount + 4)),
      hiddenBiases: vector(config.hiddenUnits), outputWeights: [vector(config.hiddenUnits), vector(config.hiddenUnits)],
      outputBiases: vector(2) },
  }));
  if (trialController) organisms[0]!.controller = structuredClone(trialController);
  if (saved) organisms = saved.state.organisms.map(({ observations: _observations, ...organism }) => organism);
  const ancestry: Ancestry[] = saved?.state.ancestry ?? organisms.map(({ id, parentId, depth, birthTick }) => ({ id, parentId, depth, birthTick }));
  const individual = (id: number): IndividualMeasurements => ({ id, observedTicks: 0, deathTick: null,
    foodAcquired: 0, foodRetained: 0, movement: 0, metabolism: 0, offspring: 0 });
  const individuals = saved?.state.measurements.individuals ?? organisms.map(o => individual(o.id));
  const initialControllers = saved?.state.initialControllers ?? structuredClone(organisms.map(({ id, controller }) => ({ id, controller })));
  let nextId = saved?.nextId ?? organisms.length;
  let births = saved?.state.births ?? 0;
  const mutate = (controller: Controller): Controller => {
    const parameter = (value: number) => random() < config.mutationProbability ?
      value + (random() * 2 - 1) * config.mutationAmplitude : value;
    return { inputWeights: controller.inputWeights.map(row => row.map(parameter)),
      hiddenBiases: controller.hiddenBiases.map(parameter),
      outputWeights: controller.outputWeights.map(row => row.map(parameter)),
      outputBiases: controller.outputBiases.map(parameter) };
  };
  const food: FoodPatch[] = saved?.state.food ?? Array.from({ length: config.foodPatchCount }, (_, id) => ({
    id, x: random() * config.width, y: random() * config.height, energy: config.foodPatchCapacity,
  }));
  const energy: EnergyTotals = saved?.state.energy ?? { initialOrganisms: config.population * config.initialEnergy,
    initialFood: config.foodPatchCount * config.foodPatchCapacity, replenished: 0, foodConsumed: 0,
    movement: 0, metabolism: 0, reproduction: 0, discarded: 0, living: 0, food: 0 };
  const displacement = (a: { x: number; y: number }, b: { x: number; y: number }): [number, number] => [
    wrap(b.x - a.x + config.width / 2, config.width) - config.width / 2,
    wrap(b.y - a.y + config.height / 2, config.height) - config.height / 2,
  ];
  const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(...displacement(a, b));
  const sense = (organism: Omit<Organism, 'observations'>, candidates: typeof organisms): SensoryObservations => {
    const foodSectors = Array<number>(config.foodSectorCount).fill(0);
    for (const patch of food) {
      const [dx, dy] = displacement(organism, patch);
      const d = Math.hypot(dx, dy);
      if (d >= config.sensorRange || patch.energy === 0) continue;
      const angle = wrap(Math.atan2(dy, dx) - organism.heading + Math.PI / config.foodSectorCount, 2 * Math.PI);
      const sector = Math.min(config.foodSectorCount - 1, Math.floor(angle / (2 * Math.PI) * config.foodSectorCount));
      foodSectors[sector] = Math.max(foodSectors[sector]!, (1 - d / config.sensorRange) * patch.energy / config.foodPatchCapacity);
    }
    let neighbors = 0;
    for (const other of candidates)
      if (other.id !== organism.id && distance(organism, other) < config.sensorRange) neighbors++;
    return { foodSectors, density: Math.min(1, neighbors / config.densityScale),
      energy: organism.energy / config.maxEnergy, speed: Math.min(1, organism.speed / config.maxSpeed),
      turnRate: organism.turnRate / config.maxTurnRate };
  };
  const observeOrganisms = (): Organism[] => {
    // With multiple cells each is at least sensorRange wide; adjacent wrapped cells cover every neighbor.
    const columns = Math.max(1, Math.min(1000, Math.floor(config.width / config.sensorRange)));
    const rows = Math.max(1, Math.min(1000, Math.floor(config.height / config.sensorRange)));
    const cell = (o: { x: number; y: number }): [number, number] => [
      Math.min(columns - 1, Math.floor(o.x / config.width * columns)),
      Math.min(rows - 1, Math.floor(o.y / config.height * rows)),
    ];
    const grid = new Map<number, typeof organisms>();
    for (const o of organisms) {
      const [x, y] = cell(o);
      const key = y * columns + x;
      const bucket = grid.get(key);
      if (bucket) bucket.push(o); else grid.set(key, [o]);
    }
    return organisms.map(o => {
      const [x, y] = cell(o);
      const keys = new Set<number>();
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++)
        keys.add(wrap(y + dy, rows) * columns + wrap(x + dx, columns));
      // Avoid generic flatMap overhead while preserving candidate and counting order.
      const candidates: typeof organisms = [];
      for (const key of keys) {
        const bucket = grid.get(key);
        if (bucket) for (const other of bucket) candidates.push(other);
      }
      return { ...o, observations: sense(o, candidates) };
    });
  };
  const trails = new Map<number, TrailPoint[]>(saved?.trails ?? organisms.map(o => [o.id, [{ tick: 0, x: o.x, y: o.y }]]));
  const deadTrailIds: number[] = saved?.deadTrailIds ?? [];
  const recordTrail = (o: { id: number; x: number; y: number }, at: number) => {
    const trail = trails.get(o.id) ?? [];
    trail.push({ tick: at, x: o.x, y: o.y });
    if (trail.length > config.trailLength) trail.shift();
    trails.set(o.id, trail);
  };
  let tick = saved?.state.tick ?? 0;
  let deaths = saved?.state.deaths ?? 0;
  let interruption: State['interruption'] = saved ? saved.state.interruption : organisms.length === config.populationCeiling ?
    { reason: 'population-ceiling', pendingParentIds: [] } : null;
  if (saved) randomState = saved.state.randomState;
  const outcome = (): State['outcome'] => interruption ? 'population-limit' : organisms.length ? 'running' : 'extinct';
  const currentMeasurements = () => measurementPoint({ tick, config, organisms,
    births, deaths, ancestry, outcome: outcome() }, individuals);
  const history: MeasurementPoint[] = saved?.state.measurements.history ?? [currentMeasurements()];
  return {
    checkpoint(): ExperimentCheckpoint {
      return structuredClone({ formatVersion: 1, state: this.observe(), nextId, nextSampleId,
        trails: [...trails], deadTrailIds });
    },
    compareControllers(options: ComparisonOptions): ComparisonReport {
      return compareControllers(this.observe(), options,
        (seed, config, controller) => createSimulation({ seed, config }, controller));
    },
    advance(ticks: number): State['outcome'] {
      if (!Number.isSafeInteger(ticks) || ticks < 0 || !Number.isSafeInteger(tick + ticks))
        throw new Error('ticks must be a nonnegative safe integer with a safe total');
      for (let step = 0; step < ticks; step++) {
        if (outcome() !== 'running') break;
        for (const patch of food) {
          const added = Math.min(config.foodPatchCapacity - patch.energy, config.foodReplenishmentRate * config.tickSeconds);
          patch.energy += added; energy.replenished += added;
        }
        const observations = observeOrganisms();
        for (const [index, organism] of organisms.entries()) {
          const inputs = observations[index]!.observations;
          const [throttle, turn] = evaluate(organism.controller,
            controllerInputs(inputs).map(input => input.value));
          organism.speed = (throttle! + 1) / 2 * config.maxSpeed;
          organism.turnRate = turn! * config.maxTurnRate;
          const metabolicCost = Math.min(organism.energy, config.metabolismRate * config.tickSeconds);
          organism.energy -= metabolicCost; energy.metabolism += metabolicCost;
          const measured = individuals[organism.id]!;
          measured.observedTicks++; measured.metabolism += metabolicCost;
          const desiredDistance = organism.speed * config.tickSeconds;
          const travel = config.movementCost === 0 ? desiredDistance :
            Math.min(desiredDistance, organism.energy / config.movementCost);
          const movementCost = Math.min(organism.energy, travel * config.movementCost);
          organism.energy -= movementCost; energy.movement += movementCost;
          measured.movement += movementCost;
          organism.speed = travel / config.tickSeconds;
          organism.heading = wrap(organism.heading + organism.turnRate * config.tickSeconds, 2 * Math.PI);
          organism.x = wrap(organism.x + Math.cos(organism.heading) * travel, config.width);
          organism.y = wrap(organism.y + Math.sin(organism.heading) * travel, config.height);
        }
        for (const o of organisms) {
          recordTrail(o, tick + 1);
          if (o.energy === 0) {
            deadTrailIds.push(o.id);
            if (deadTrailIds.length > config.deadTrailRetention) trails.delete(deadTrailIds.shift()!);
          }
        }
        const survivors = organisms.filter(o => o.energy > 0);
        for (const o of organisms) if (o.energy <= 0) individuals[o.id]!.deathTick = tick + 1;
        deaths += organisms.length - survivors.length;
        organisms = survivors;
        // Shared patches are allocated in stable organism-ID then patch-ID order.
        for (const organism of organisms) {
          let remaining = config.consumptionRate * config.tickSeconds;
          for (const patch of food) {
            if (distance(organism, patch) > config.consumptionRadius) continue;
            const consumed = Math.min(remaining, patch.energy);
            const retained = Math.min(consumed, config.maxEnergy - organism.energy);
            patch.energy -= consumed; remaining -= consumed; organism.energy += retained;
            energy.foodConsumed += consumed; energy.discarded += consumed - retained;
            individuals[organism.id]!.foodAcquired += consumed;
            individuals[organism.id]!.foodRetained += retained;
          }
        }
        tick++;
        // Reproduce once per eligible survivor, never recursively within a tick.
        const parents = trialController ? [] : organisms.filter(o => o.energy >= config.reproductionThreshold);
        if (organisms.length + parents.length > config.populationCeiling) {
          interruption = { reason: 'population-ceiling', pendingParentIds: parents.map(o => o.id) };
          history.push(currentMeasurements());
          break;
        }
        for (const parent of parents) {
          const available = parent.energy - config.reproductionCost;
          const childEnergy = available * config.offspringEnergyFraction;
          parent.energy = available - childEnergy;
          energy.reproduction += config.reproductionCost;
          const angle = random() * 2 * Math.PI;
          const radius = Math.sqrt(random()) * config.offspringRadius;
          const child = { id: nextId++, parentId: parent.id, depth: parent.depth + 1, birthTick: tick,
            x: wrap(parent.x + Math.cos(angle) * radius, config.width),
            y: wrap(parent.y + Math.sin(angle) * radius, config.height), heading: random() * 2 * Math.PI,
            speed: 0, turnRate: 0, energy: childEnergy, controller: mutate(parent.controller) };
          organisms.push(child);
          recordTrail(child, tick);
          individuals.push(individual(child.id));
          individuals[parent.id]!.offspring++;
          ancestry.push({ id: child.id, parentId: child.parentId, depth: child.depth, birthTick: tick });
          births++;
        }
        if (organisms.length === config.populationCeiling)
          interruption = { reason: 'population-ceiling', pendingParentIds: [] };
        if (tick % config.measurementIntervalTicks === 0 || outcome() !== 'running') history.push(currentMeasurements());
      }
      return outcome();
    },
    inspect(id: number): Inspection | null {
      const record = ancestry.find(o => o.id === id);
      if (!record) return null;
      const organism = observeOrganisms().find(o => o.id === id) ?? null;
      let neural: Inspection['neural'] = null;
      if (organism) {
        const inputs = controllerInputs(organism.observations);
        const result = activate(organism.controller, inputs.map(input => input.value));
        neural = { tick, inputs, hidden: result.hidden,
          outputs: [{ label: 'Throttle [-1,1]', value: result.outputs[0]! }, { label: 'Turning [-1,1]', value: result.outputs[1]! }] };
      }
      return structuredClone({ status: organism ? 'alive' : 'dead', ancestry: record, organism,
        trail: trails.get(id) ?? [], neural });
    },
    sampleController(id: number): ControllerSample {
      const organism = organisms.find(o => o.id === id);
      if (!organism || organism.parentId === null) throw new Error('Sampling requires a living descendant');
      const { parentId, depth, birthTick } = organism;
      const sample = structuredClone({ sampleId: nextSampleId++, source: { id, parentId, depth, birthTick },
        runId, tick, seed, simulationVersion: SIMULATION_VERSION, config, controller: organism.controller });
      samples.push(sample);
      if (samples.length > config.sampleRetention) samples.shift();
      return structuredClone(sample);
    },
    observe(): State {
      return structuredClone({ runId, samples, ...(saved?.state.branch ? { branch: saved.state.branch } : {}), simulationVersion: SIMULATION_VERSION, seed, config, tick, randomState,
        measurements: { schemaVersion: 1, individuals, history, current: currentMeasurements() },
        organisms: observeOrganisms(), food, energy: { ...energy,
          living: organisms.reduce((sum, o) => sum + o.energy, 0), food: food.reduce((sum, p) => sum + p.energy, 0) }, deaths, births, ancestry, initialControllers, interruption, outcome: outcome() });
    },
  };
}
