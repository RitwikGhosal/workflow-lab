import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createExperiment } from '../src/experiment.js';

const fertile = { population: 1, initialEnergy: 80, reproductionThreshold: 80,
  reproductionCost: 10, offspringEnergyFraction: 0.5, metabolismRate: 0,
  movementCost: 0, consumptionRate: 0, mutationProbability: 0 };

test('automatic reproduction transfers energy, charges cost and preserves parent parameters', () => {
  const run = createExperiment({ seed: 42, config: fertile });
  const initial = run.observe();
  run.advance(1);
  const state = run.observe();
  assert.equal(state.organisms.length, 2);
  assert.equal(state.births, 1);
  assert.deepEqual(state.organisms.map(o => o.energy), [35, 35]);
  assert.equal(state.energy.reproduction, 10);
  assert.equal(state.energy.living, 70);
  assert.deepEqual(state.organisms[0]!.controller, initial.organisms[0]!.controller);
  assert.deepEqual(state.organisms[1]!.controller, initial.organisms[0]!.controller);
  assert.equal(state.organisms[1]!.parentId, 0);
  assert.equal(state.organisms[1]!.depth, 1);
  run.advance(10);
  assert.equal(run.observe().births, 1, 'parents below threshold do not reproduce');
});

test('seeded mutation changes only inherited parameters and offspring wrap nearby', () => {
  const config = { ...fertile, width: 1, height: 1, offspringRadius: 0.2,
    maxSpeed: 1e-10, mutationProbability: 1, mutationAmplitude: 0.25 };
  const a = createExperiment({ seed: 0, config });
  const b = createExperiment({ seed: 0, config });
  const initial = a.observe();
  a.advance(1);
  const newbornController = a.observe().organisms[1]!.controller;
  a.advance(3);
  for (let i = 0; i < 4; i++) { b.observe(); b.advance(1); }
  const state = a.observe(), parent = state.organisms[0]!, child = state.organisms[1]!;
  assert.deepEqual(state, b.observe());
  assert.deepEqual(parent.controller, initial.organisms[0]!.controller);
  assert.notDeepEqual(child.controller, parent.controller);
  for (const key of ['inputWeights', 'hiddenBiases', 'outputWeights', 'outputBiases'] as const) {
    const original = parent.controller[key].flat(), inherited = child.controller[key].flat();
    assert.equal(inherited.length, original.length);
    for (let i = 0; i < original.length; i++)
      assert.ok(Math.abs(inherited[i]! - original[i]!) <= 0.25);
  }
  assert.ok(child.x >= 0 && child.x < 1 && child.y >= 0 && child.y < 1);
  assert.ok(Math.hypot(child.x - parent.x, child.y - parent.y) > 0.2, 'offspring crosses a world edge');
  const dx = Math.abs(child.x - parent.x), dy = Math.abs(child.y - parent.y);
  assert.ok(Math.hypot(Math.min(dx, 1 - dx), Math.min(dy, 1 - dy)) <= 0.20000001);
  assert.deepEqual(child.controller, newbornController);
});

test('overlapping generations retain ancestry and detached immutable initial controllers after extinction', () => {
  const run = createExperiment({ seed: 3, config: { ...fertile, width: 1, height: 1,
    consumptionRadius: 2, consumptionRate: 100, foodPatchCapacity: 10000, foodPatchCount: 1, foodReplenishmentRate: 0,
    metabolismRate: 1, tickSeconds: 1, mutationProbability: 1 } });
  const baseline = run.observe().initialControllers;
  run.advance(3);
  const state = run.observe();
  assert.equal(state.births, 7);
  assert.equal(state.organisms.length, 8);
  assert.equal(state.ancestry[7]!.depth, 3);
  assert.equal(state.ancestry[7]!.parentId, 3);
  assert.equal(state.ancestry[7]!.birthTick, 3);
  assert.deepEqual(state.initialControllers, baseline);
  state.initialControllers[0]!.controller.outputBiases[0] = 999;
  state.ancestry[0]!.depth = 999;
  assert.deepEqual(run.observe().initialControllers, baseline);
  assert.equal(run.observe().ancestry[0]!.depth, 0);
  const saved = run.observe().ancestry;
  run.advance(2000);
  assert.equal(run.observe().outcome, 'extinct');
  assert.deepEqual(run.observe().ancestry.slice(0, saved.length), saved);
  assert.deepEqual(run.observe().initialControllers, baseline);
});

test('population ceiling pauses without culling, partial birth batches or lost energy', () => {
  const run = createExperiment({ seed: 1, config: { ...fertile, population: 2, populationCeiling: 3 } });
  assert.equal(run.advance(20), 'population-limit');
  const state = run.observe();
  assert.equal(state.tick, 1);
  assert.equal(state.organisms.length, 2);
  assert.equal(state.births, 0);
  assert.equal(state.deaths, 0);
  assert.equal(state.energy.living, 160);
  assert.equal(state.energy.reproduction, 0);
  assert.deepEqual(state.interruption, { reason: 'population-ceiling', pendingParentIds: [0, 1] });
  const initial = createExperiment({ seed: 1, config: { ...fertile, population: 2, populationCeiling: 3 } }).observe();
  assert.equal(state.randomState, initial.randomState, 'pending births consume no randomness');
  run.advance(100);
  assert.deepEqual(run.observe(), state);
  const exact = createExperiment({ seed: 1, config: { ...fertile, populationCeiling: 2 } });
  assert.equal(exact.advance(20), 'population-limit');
  assert.equal(exact.observe().births, 1);
  assert.equal(exact.observe().organisms.length, 2);
  assert.deepEqual(exact.observe().interruption!.pendingParentIds, []);
  const atLimit = createExperiment({ seed: 1, config: { ...fertile, populationCeiling: 1 } });
  assert.equal(atLimit.advance(1), 'population-limit');
  assert.equal(atLimit.observe().tick, 0);
});

test('reproduction controls are validated and retained in effective configuration', () => {
  for (const config of [{ reproductionThreshold: 0 }, { reproductionCost: 0 },
    { reproductionCost: 90 }, { offspringEnergyFraction: 0 }, { offspringEnergyFraction: 1 },
    { mutationProbability: 1.01 }, { mutationProbability: -1 }, { mutationAmplitude: -1 },
    { offspringRadius: -1 }, { populationCeiling: 499 }, { populationCeiling: 501.5 },
    { populationCeiling: 100001 }]) assert.throws(() => createExperiment({ seed: 0, config }));
  assert.equal(createExperiment({ seed: 0, config: fertile }).observe().config.reproductionThreshold, 80);
});


test('environmental food acquisition triggers births and balances the full energy ledger', () => {
  const run = createExperiment({ seed: 9, config: { ...fertile, initialEnergy: 70,
    width: 1, height: 1, foodPatchCount: 1, foodPatchCapacity: 100,
    foodReplenishmentRate: 0, consumptionRadius: 2, consumptionRate: 10, tickSeconds: 1 } });
  run.advance(1);
  const state = run.observe();
  assert.equal(state.births, 1);
  assert.equal(state.energy.foodConsumed, 10);
  assert.equal(state.energy.food, 90);
  assert.equal(state.energy.living, 70);
  assert.equal(state.energy.reproduction, 10);
  const e = state.energy;
  assert.ok(Math.abs(e.initialOrganisms + e.initialFood + e.replenished -
    (e.living + e.food + e.movement + e.metabolism + e.reproduction + e.discarded)) < 1e-9);
});
