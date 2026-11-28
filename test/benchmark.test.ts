import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createExperiment, type Config } from '../src/experiment.js';

const config = JSON.parse(readFileSync('benchmarks/sustained-500.json', 'utf8')) as Partial<Config>;
test('sustained benchmark keeps 500 living organisms and preserves state across observation schedules', () => {
  const continuous = createExperiment({ seed: 42, config });
  const sampled = createExperiment({ seed: 42, config });
  continuous.advance(120);
  for (let i = 0; i < 4; i++) { sampled.advance(30); sampled.observe(); sampled.inspect(0); }
  const state = continuous.observe();
  assert.deepEqual(sampled.observe(), state);
  assert.equal(state.organisms.length, 500);
  assert.equal(state.births, 0);
  assert.equal(state.deaths, 0);
  assert.equal(state.outcome, 'running');
  const energy = state.energy;
  assert.ok(Math.abs(energy.initialOrganisms + energy.initialFood + energy.replenished -
    energy.living - energy.food - energy.movement - energy.metabolism - energy.reproduction - energy.discarded) < 1e-6);
});
