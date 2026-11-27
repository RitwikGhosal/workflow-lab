import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createExperiment } from '../src/experiment.js';

const close = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test('shared food is consumed once, capped energy is discarded, and replenishment is bounded', () => {
  const run = createExperiment({ seed: 4, config: { population: 2, width: 1, height: 1,
    foodPatchCount: 1, foodPatchCapacity: 5, foodReplenishmentRate: 2, consumptionRadius: 2,
    consumptionRate: 100, initialEnergy: 10, maxEnergy: 10, metabolismRate: 0,
    movementCost: 0, tickSeconds: 1 } });
  run.advance(1);
  const state = run.observe();
  close(state.energy.foodConsumed, 5);
  close(state.energy.discarded, 5);
  close(state.energy.living, 20);
  close(state.energy.food, 0);
  run.advance(1);
  close(run.observe().energy.replenished, 2);
  close(run.observe().energy.foodConsumed, 7);
  assert.equal(state.food.length, 1);
});

test('metabolism exhausts energy without age mortality or reseeding and extinction is terminal', () => {
  const run = createExperiment({ seed: 0, config: { population: 1, initialEnergy: 3,
    metabolismRate: 2, movementCost: 0, consumptionRate: 0, tickSeconds: 1 } });
  const initial = run.observe();
  run.advance(1);
  close(run.observe().organisms[0]!.energy, 1);
  close(run.observe().energy.metabolism, 2);
  assert.deepEqual(run.observe().organisms[0]!.controller, initial.organisms[0]!.controller);
  run.advance(10);
  const extinct = run.observe();
  assert.equal(extinct.outcome, 'extinct');
  assert.equal(extinct.tick, 2);
  assert.equal(extinct.deaths, 1);
  close(extinct.energy.metabolism, 3);
  close(extinct.energy.living, 0);
  run.advance(100);
  assert.deepEqual(run.observe(), extinct);
});

test('food sensing uses wrapped local body sectors with finite normalized inputs', () => {
  const config = { population: 2, width: 10, height: 10, foodPatchCount: 1,
    foodSectorCount: 4, densityScale: 1, consumptionRate: 0, metabolismRate: 0, movementCost: 0 };
  // Find a seeded scenario with food closer across a seam than by direct distance.
  let seed = 0;
  for (; seed < 100; seed++) {
    const s = createExperiment({ seed, config }).observe();
    const o = s.organisms[0]!, p = s.food[0]!;
    if (Math.abs(o.x - p.x) > 5 || Math.abs(o.y - p.y) > 5) break;
  }
  const initial = createExperiment({ seed, config }).observe();
  const o = initial.organisms[0]!, p = initial.food[0]!;
  const dx = p.x - o.x, dy = p.y - o.y;
  const wrappedX = dx > 5 ? dx - 10 : dx < -5 ? dx + 10 : dx;
  const wrappedY = dy > 5 ? dy - 10 : dy < -5 ? dy + 10 : dy;
  const near = Math.hypot(wrappedX, wrappedY), direct = Math.hypot(dx, dy);
  const sensorRange = (near + direct) / 2;
  const run = createExperiment({ seed, config: { ...config, sensorRange } });
  const inputs = run.observe().organisms[0]!.observations;
  assert.equal(inputs.foodSectors.filter(v => v > 0).length, 1);
  close(Math.max(...inputs.foodSectors), 1 - near / sensorRange);
  const angle = Math.atan2(wrappedY, wrappedX) - o.heading;
  const sectorCenters = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
  const best = sectorCenters.map(a => Math.cos(angle - a));
  assert.equal(inputs.foodSectors.indexOf(Math.max(...inputs.foodSectors)), best.indexOf(Math.max(...best)));
  close(inputs.energy, 0.5);
  close(inputs.speed, 0);
  close(inputs.turnRate, 0);
  run.advance(4);
  for (const organism of run.observe().organisms) {
    const input = organism.observations;
    for (const value of [...input.foodSectors, input.density, input.energy, input.speed])
      assert.ok(Number.isFinite(value) && value >= 0 && value <= 1);
    assert.ok(Math.abs(input.turnRate) <= 1);
    assert.equal(organism.controller.inputWeights[0]!.length, 8);
  }
});

test('movement wraps multiple edges, charges path length and conserves the energy budget', () => {
  const run = createExperiment({ seed: 9, config: { population: 1, width: 1, height: 1,
    reproductionThreshold: 1e9, maxSpeed: 40, tickSeconds: 1, initialEnergy: 100, maxEnergy: 100,
    movementCost: 0.5, metabolismRate: 2, consumptionRate: 0 } });
  const before = run.observe().organisms[0]!;
  run.advance(1);
  const state = run.observe(), after = state.organisms[0]!;
  close(state.energy.movement, after.speed * 0.5);
  assert.ok(after.speed > 1);
  const modulo = (v: number) => v - Math.floor(v);
  close(after.x, modulo(before.x + Math.cos(after.heading) * after.speed));
  close(after.y, modulo(before.y + Math.sin(after.heading) * after.speed));
  close(state.energy.living + state.energy.movement + state.energy.metabolism, 100);
  close(state.energy.food + state.energy.foodConsumed, state.energy.initialFood);
});

test('food consumption crosses seams, density excludes self and saturation stays bounded', () => {
  const config = { population: 2, width: 1, height: 1, foodPatchCount: 1, sensorRange: 2,
    densityScale: 1, consumptionRadius: 0.71, maxSpeed: 1e-10, metabolismRate: 0,
    movementCost: 0, tickSeconds: 1, consumptionRate: 1, foodPatchCapacity: 10 };
  const run = createExperiment({ seed: 0, config });
  const setup = run.observe();
  assert.ok(setup.organisms.some(o => Math.hypot(o.x - setup.food[0]!.x, o.y - setup.food[0]!.y) > 0.71),
    'scenario requires a patch reached through a wrapped edge');
  assert.equal(run.observe().organisms[0]!.observations.density, 1);
  const solo = createExperiment({ seed: 3, config: { ...config, population: 1 } });
  assert.equal(solo.observe().organisms[0]!.observations.density, 0);
  run.advance(1);
  close(run.observe().energy.foodConsumed, 2);
  close(run.observe().energy.food, 8);
  const full = createExperiment({ seed: 3, config: { ...config, consumptionRate: 0 } });
  full.advance(20);
  close(full.observe().energy.food, 10);
  close(full.observe().energy.replenished, 0);
});

test('long foraging runs retain controllers and balance initial energy plus replenishment', () => {
  const run = createExperiment({ seed: 42, config: { population: 12, width: 20, height: 20, reproductionThreshold: 1e9 } });
  const initial = run.observe();
  run.advance(1200);
  const state = run.observe(), e = state.energy;
  close(e.initialOrganisms + e.initialFood + e.replenished,
    e.living + e.food + e.movement + e.metabolism + e.discarded);
  close(e.initialFood + e.replenished, e.food + e.foodConsumed);
  for (const o of state.organisms) assert.deepEqual(o.controller, initial.organisms[o.id]!.controller);
  assert.notDeepEqual(initial.food.map(p => [p.x, p.y]), createExperiment({ seed: 43 }).observe().food.map(p => [p.x, p.y]));
});

test('ecological configuration rejects unsupported values', () => {
  for (const config of [{ foodPatchCount: 0 }, { foodPatchCount: 1.2 }, { foodPatchCount: 10001 },
    { foodSectorCount: 65 }, { foodSectorCount: 2.5 }, { sensorRange: 0 }, { densityScale: 0 },
    { initialEnergy: 101 }, { maxEnergy: NaN }, { consumptionRadius: -1 },
    { movementCost: -1 }, { metabolismRate: -1 }, { consumptionRate: Infinity }, { foodReplenishmentRate: -1 }])
    assert.throws(() => createExperiment({ seed: 0, config }));
});

test('movement exhaustion limits travel to affordable distance and accounts for the final energy', () => {
  const run = createExperiment({ seed: 9, config: { population: 1, initialEnergy: 1,
    maxSpeed: 1e6, tickSeconds: 1, metabolismRate: 0, movementCost: 1, consumptionRate: 0 } });
  run.advance(1);
  assert.equal(run.observe().outcome, 'extinct');
  close(run.observe().energy.movement, 1);
  close(run.observe().energy.living, 0);
});

test('depleted patch replenishment does not scale with population', () => {
  const config = { width: 1, height: 1, foodPatchCount: 1, foodPatchCapacity: 5,
    foodReplenishmentRate: 2, consumptionRadius: 2, consumptionRate: 100,
    metabolismRate: 0, movementCost: 0, tickSeconds: 1 };
  const solo = createExperiment({ seed: 0, config: { ...config, population: 1 } });
  const crowd = createExperiment({ seed: 0, config: { ...config, population: 20 } });
  solo.advance(4); crowd.advance(4);
  close(solo.observe().energy.replenished, 6);
  close(crowd.observe().energy.replenished, 6);
  close(solo.observe().energy.foodConsumed, 11);
  close(crowd.observe().energy.foodConsumed, 11);
});

test('local density counts wrapped neighbors once across different world and sensor sizes', () => {
  for (const sensorRange of [0.5, 8, 25, 150]) {
    const run = createExperiment({ seed: 19, config: { population: 40, width: 100, height: 30,
      sensorRange, densityScale: 50, metabolismRate: 0, movementCost: 0 } });
    run.advance(3);
    const state = run.observe();
    for (const o of state.organisms) {
      const neighbors = state.organisms.filter(other => {
        if (other.id === o.id) return false;
        const dx = Math.abs(o.x - other.x), dy = Math.abs(o.y - other.y);
        return Math.hypot(Math.min(dx, 100 - dx), Math.min(dy, 30 - dy)) < sensorRange;
      });
      close(o.observations.density, neighbors.length / 50);
    }
  }
});
