import type { State, Organism } from './experiment.js';

export interface IndividualMeasurements {
  id: number; observedTicks: number; deathTick: number | null;
  foodAcquired: number; foodRetained: number; movement: number; metabolism: number; offspring: number;
}
export interface MeasurementPoint {
  tick: number; seconds: number; outcome: State['outcome'];
  survival: { founderSurvivalFraction: number; meanObservedLifetimeSeconds: number };
  foraging: { meanFoodAcquired: number; meanFoodRetained: number; meanEnergySpent: number };
  ecosystem: { population: number; deaths: number; births: number; birthsPerOrganism: number;
    reproducingFraction: number; meanLivingDepth: number | null; maxDepthEver: number };
}
export interface Measurements {
  schemaVersion: 1; individuals: IndividualMeasurements[]; current: MeasurementPoint; history: MeasurementPoint[];
}

export function measurementPoint(state: Pick<State, 'tick' | 'config' | 'births' | 'deaths' | 'ancestry' | 'outcome'> &
  { organisms: readonly Pick<Organism, 'parentId' | 'depth'>[] },
  individuals: IndividualMeasurements[]): MeasurementPoint {
  const count = individuals.length;
  const mean = (value: (individual: IndividualMeasurements) => number) =>
    individuals.reduce((sum, individual) => sum + value(individual), 0) / count;
  return { tick: state.tick, seconds: state.tick * state.config.tickSeconds, outcome: state.outcome,
    survival: { founderSurvivalFraction: state.organisms.filter(o => o.parentId === null).length / state.config.population,
      meanObservedLifetimeSeconds: mean(o => o.observedTicks) * state.config.tickSeconds },
    foraging: { meanFoodAcquired: mean(o => o.foodAcquired), meanFoodRetained: mean(o => o.foodRetained),
      meanEnergySpent: mean(o => o.movement + o.metabolism) },
    ecosystem: { population: state.organisms.length, deaths: state.deaths, births: state.births,
      birthsPerOrganism: state.births / count, reproducingFraction: individuals.filter(o => o.offspring > 0).length / count,
      meanLivingDepth: state.organisms.length ? state.organisms.reduce((sum, o) => sum + o.depth, 0) / state.organisms.length : null,
      maxDepthEver: state.ancestry.reduce((max, o) => Math.max(max, o.depth), 0) } };
}
