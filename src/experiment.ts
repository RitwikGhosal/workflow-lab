import { evaluate, wrap, type Controller } from './controller.js';

export const SIMULATION_VERSION = '0.1.0';
export const DEFAULT_CONFIG = Object.freeze({
  width: 1000, height: 700, population: 500, tickSeconds: 1 / 60,
  hiddenUnits: 6, initialParameterRange: 1, maxSpeed: 40, maxTurnRate: Math.PI,
});
export type Config = { -readonly [K in keyof typeof DEFAULT_CONFIG]: number };
export interface Organism {
  id: number; x: number; y: number; heading: number; speed: number; turnRate: number; controller: Controller;
}
export interface State {
  simulationVersion: string; seed: number; config: Config; tick: number; randomState: number; organisms: Organism[];
}

export function createExperiment(options: { seed: number; config?: Partial<Config> }) {
  if (!Number.isInteger(options.seed) || options.seed < 0 || options.seed > 0xffffffff)
    throw new Error('seed must be an unsigned 32-bit integer');
  const seed = options.seed;
  if (options.config !== undefined && (!options.config || typeof options.config !== 'object' || Array.isArray(options.config)))
    throw new Error('configuration must be an object');
  const config = { ...DEFAULT_CONFIG, ...options.config };
  for (const [key, value] of Object.entries(config)) {
    if (!Object.hasOwn(DEFAULT_CONFIG, key)) throw new Error(`Unknown configuration: ${key}`);
    if (!Number.isFinite(value) || value <= 0) throw new Error(`${key} must be finite and positive`);
  }
  if (!Number.isInteger(config.population) || config.population > 100000)
    throw new Error('population must be an integer from 1 to 100000');
  if (!Number.isInteger(config.hiddenUnits) || config.hiddenUnits > 256)
    throw new Error('hiddenUnits must be an integer from 1 to 256');
  if (config.width > 1e9 || config.height > 1e9 || config.tickSeconds > 1 || config.maxSpeed > 1e6 ||
      config.maxTurnRate > 1e6 || config.initialParameterRange > 100)
    throw new Error('configuration exceeds supported numerical bounds');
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
  const organisms: Organism[] = Array.from({ length: config.population }, (_, id) => ({
    id, x: random() * config.width, y: random() * config.height, heading: random() * 2 * Math.PI,
    speed: 0, turnRate: 0,
    controller: { inputWeights: Array.from({ length: config.hiddenUnits }, () => vector(2)),
      hiddenBiases: vector(config.hiddenUnits), outputWeights: [vector(config.hiddenUnits), vector(config.hiddenUnits)],
      outputBiases: vector(2) },
  }));
  let tick = 0;
  return {
    advance(ticks: number): void {
      if (!Number.isSafeInteger(ticks) || ticks < 0 || !Number.isSafeInteger(tick + ticks))
        throw new Error('ticks must be a nonnegative safe integer with a safe total');
      for (let step = 0; step < ticks; step++) {
        for (const organism of organisms) {
          const [throttle, turn] = evaluate(organism.controller,
            [organism.speed / config.maxSpeed, organism.turnRate / config.maxTurnRate]);
          organism.speed = (throttle! + 1) / 2 * config.maxSpeed;
          organism.turnRate = turn! * config.maxTurnRate;
          organism.heading = wrap(organism.heading + organism.turnRate * config.tickSeconds, 2 * Math.PI);
          organism.x = wrap(organism.x + Math.cos(organism.heading) * organism.speed * config.tickSeconds, config.width);
          organism.y = wrap(organism.y + Math.sin(organism.heading) * organism.speed * config.tickSeconds, config.height);
        }
        tick++;
      }
    },
    observe(): State {
      return structuredClone({ simulationVersion: SIMULATION_VERSION, seed, config, tick, randomState, organisms });
    },
  };
}
