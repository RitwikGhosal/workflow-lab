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

/** Shared effective configuration validation for new and recorded experiments. */
export function resolveConfig(overrides?: Partial<Config>): Config {
  if (overrides !== undefined && (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)))
    throw new Error('configuration must be an object');
  const config = { ...DEFAULT_CONFIG, ...overrides };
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
  if (!Number.isInteger(config.measurementIntervalTicks)) throw new Error('measurementIntervalTicks must be a positive integer');
  return config;
}
