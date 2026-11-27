import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createExperiment } from '../src/experiment.js';

test('foraging reports retain exhausted individuals and actual survival time', () => {
  const run = createExperiment({ seed: 9, config: { population: 1, initialEnergy: 3,
    metabolismRate: 2, movementCost: 0, consumptionRate: 0, tickSeconds: 1 } });
  run.advance(100);
  const { measurements } = run.observe();
  assert.deepEqual(measurements.individuals, [{ id: 0, observedTicks: 2, deathTick: 2,
    foodAcquired: 0, foodRetained: 0, movement: 0, metabolism: 3, offspring: 0 }]);
  assert.equal(measurements.current.survival.founderSurvivalFraction, 0);
  assert.equal(measurements.current.survival.meanObservedLifetimeSeconds, 2);
  assert.equal(measurements.current.ecosystem.population, 0);
  assert.equal(measurements.current.ecosystem.meanLivingDepth, null);
  assert.deepEqual(measurements.history.map(p => p.tick), [0, 2]);
});

test('foraging and reproductive success use all born individuals with separate energy costs', () => {
  const run = createExperiment({ seed: 9, config: { population: 1, initialEnergy: 70,
    width: 1, height: 1, foodPatchCount: 1, foodPatchCapacity: 100,
    consumptionRadius: 2, consumptionRate: 10, tickSeconds: 1, metabolismRate: 0,
    movementCost: 0, reproductionThreshold: 80, measurementIntervalTicks: 2 } });
  run.advance(1);
  const state = run.observe(), m = state.measurements;
  assert.deepEqual(m.current.foraging, { meanFoodAcquired: 5, meanFoodRetained: 5, meanEnergySpent: 0 });
  assert.deepEqual(m.current.ecosystem, { population: 2, deaths: 0, births: 1,
    birthsPerOrganism: 0.5, reproducingFraction: 0.5, meanLivingDepth: 0.5, maxDepthEver: 1 });
  assert.equal(m.current.survival.founderSurvivalFraction, 1);
  assert.equal(m.current.survival.meanObservedLifetimeSeconds, 0.5);
  assert.equal(m.individuals[0]!.offspring, 1);
  assert.equal(state.energy.reproduction, 10);
  assert.deepEqual(m.history.map(p => p.tick), [0]);
  run.advance(1);
  assert.deepEqual(run.observe().measurements.history.map(p => p.tick), [0, 2]);
  assert.equal(run.observe().measurements.current.foraging.meanFoodAcquired, 15);
});

test('food acquired includes discarded energy while retained food and expenditure remain distinct', () => {
  const run = createExperiment({ seed: 0, config: { population: 1, initialEnergy: 10, maxEnergy: 10,
    width: 1, height: 1, foodPatchCount: 1, foodPatchCapacity: 5, consumptionRadius: 2,
    consumptionRate: 100, tickSeconds: 1, metabolismRate: 2, movementCost: 0 } });
  run.advance(1);
  assert.deepEqual(run.observe().measurements.current.foraging,
    { meanFoodAcquired: 5, meanFoodRetained: 2, meanEnergySpent: 2 });
});

test('measurement cadence and detached reports cannot perturb ecological state or randomness', () => {
  const config = { population: 2, width: 1, height: 1, consumptionRadius: 2,
    initialEnergy: 80, metabolismRate: 0, movementCost: 0, reproductionThreshold: 80, populationCeiling: 20 };
  const frequent = createExperiment({ seed: 42, config: { ...config, measurementIntervalTicks: 1 } });
  const sparse = createExperiment({ seed: 42, config: { ...config, measurementIntervalTicks: 7 } });
  for (let i = 0; i < 100; i++) {
    frequent.advance(1);
    const m = frequent.observe().measurements;
    m.individuals[0]!.foodAcquired = -999;
    m.history[0]!.ecosystem.population = -999;
  }
  sparse.advance(100);
  const { measurements: a, config: ca, runId: runIdA, ...worldA } = frequent.observe();
  const { measurements: b, config: cb, runId: runIdB, ...worldB } = sparse.observe();
  // Default replay identities include effective configuration, including measurement cadence.
  assert.notEqual(runIdA, runIdB);
  assert.deepEqual(worldA, worldB);
  assert.deepEqual(a.current, b.current);
  assert.deepEqual(a.individuals, b.individuals);
  assert.equal(a.history[0]!.ecosystem.population, 2);
  assert.equal(ca.measurementIntervalTicks, 1);
  assert.equal(cb.measurementIntervalTicks, 7);
});

test('movement exhaustion records the actual affordable expenditure for an early death', () => {
  const run = createExperiment({ seed: 9, config: { population: 1, initialEnergy: 1,
    maxSpeed: 1e6, tickSeconds: 1, metabolismRate: 0, movementCost: 1, consumptionRate: 0 } });
  run.advance(10);
  const { measurements } = run.observe();
  assert.equal(measurements.current.outcome, 'extinct');
  assert.equal(measurements.individuals[0]!.movement, 1);
  assert.equal(measurements.individuals[0]!.metabolism, 0);
  assert.equal(measurements.individuals[0]!.observedTicks, 1);
  assert.equal(measurements.current.foraging.meanEnergySpent, 1);
});

test('computational interruptions retain terminal measurements without counting pending births', () => {
  for (const populationCeiling of [2, 3]) {
    const run = createExperiment({ seed: 0, config: { population: 2, populationCeiling,
      initialEnergy: 80, reproductionThreshold: 80, consumptionRate: 0, metabolismRate: 0, movementCost: 0 } });
    run.advance(10);
    const state = run.observe(), m = state.measurements;
    assert.equal(m.current.outcome, 'population-limit');
    assert.equal(m.current.ecosystem.births, 0);
    assert.equal(m.current.survival.founderSurvivalFraction, 1);
    assert.deepEqual(m.history.at(-1), m.current);
    run.advance(100);
    assert.deepEqual(run.observe(), state);
  }
});

test('measurement interval is a validated positive integer retained in configuration', () => {
  for (const measurementIntervalTicks of [0, -1, 0.5, Infinity, 1e9 + 1])
    assert.throws(() => createExperiment({ seed: 0, config: { measurementIntervalTicks } }));
});
