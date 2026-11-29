import { measurementPoint } from './measurements.js';
import type { ExperimentCheckpoint } from './experiment.js';

// Validate the wire format before trusting any restored data. No defaults or coercions.
type Check = (value: unknown, path: string) => void;
function requireCheckpoint(condition: unknown, path: string): asserts condition {
  if (!condition) throw new Error(`Invalid checkpoint: ${path}`);
}
const finite: Check = (v, p) => requireCheckpoint(typeof v === 'number' && Number.isFinite(v), p);
const nonnegative: Check = (v, p) => { finite(v, p); requireCheckpoint((v as number) >= 0, p); };
const integer: Check = (v, p) => { nonnegative(v, p); requireCheckpoint(Number.isSafeInteger(v), p); };
const uint32: Check = (v, p) => { integer(v, p); requireCheckpoint((v as number) <= 0xffffffff, p); };
const text: Check = (v, p) => requireCheckpoint(typeof v === 'string' && v.length > 0, p);
const literal = (...values: unknown[]): Check => (v, p) => requireCheckpoint(values.includes(v), p);
const nullable = (check: Check): Check => (v, p) => { if (v !== null) check(v, p); };
const array = (check: Check): Check => (v, p) => {
  requireCheckpoint(Array.isArray(v), p);
  for (let i = 0; i < v.length; i++) check(v[i], `${p}[${i}]`);
};
const object = (fields: Record<string, Check>): Check => (v, p) => {
  requireCheckpoint(v && typeof v === 'object' && !Array.isArray(v), p);
  const record = v as Record<string, unknown>;
  requireCheckpoint(Object.keys(record).length === Object.keys(fields).length &&
    Object.keys(record).every(key => Object.hasOwn(fields, key)), `${p} fields`);
  for (const [key, check] of Object.entries(fields)) check(record[key], `${p}.${key}`);
};
const ancestryFields = { id: integer, parentId: nullable(integer), depth: integer, birthTick: integer };
const ancestry = object(ancestryFields);
const controller = object({ inputWeights: array(array(finite)), hiddenBiases: array(finite),
  outputWeights: array(array(finite)), outputBiases: array(finite) });
const measurement = object({ tick: integer, seconds: nonnegative, outcome: literal('running', 'extinct', 'population-limit'),
  survival: object({ founderSurvivalFraction: nonnegative, meanObservedLifetimeSeconds: nonnegative }),
  foraging: object({ meanFoodAcquired: nonnegative, meanFoodRetained: nonnegative, meanEnergySpent: nonnegative }),
  ecosystem: object({ population: integer, deaths: integer, births: integer, birthsPerOrganism: nonnegative,
    reproducingFraction: nonnegative, meanLivingDepth: nullable(nonnegative), maxDepthEver: integer }) });

export function validateRecordedState(input: unknown, version: string, configKeys: string[]): void {
  const state = input as ExperimentCheckpoint['state'];
  validateRecord({ formatVersion: 1, state, nextId: state?.ancestry?.length,
    nextSampleId: (state?.samples?.at(-1)?.sampleId ?? -1) + 1, trails: [], deadTrailIds: [] }, version, configKeys, true);
}

export function validateCheckpoint(input: unknown, version: string, configKeys: string[]): asserts input is ExperimentCheckpoint {
  validateRecord(input, version, configKeys, false);
}

function validateRecord(input: unknown, version: string, configKeys: string[], stateOnly: boolean): void {
  const config = object(Object.fromEntries(configKeys.map(key => [key, finite])));
  const point = object({ tick: integer, x: nonnegative, y: nonnegative });
  object({ formatVersion: literal(1), nextId: integer, nextSampleId: integer,
    trails: array((v, p) => { requireCheckpoint(Array.isArray(v) && v.length === 2, p); integer(v[0], p); array(point)(v[1], p); }),
    deadTrailIds: array(integer), state: object({
      ...(Object.hasOwn((input as ExperimentCheckpoint)?.state ?? {}, 'branch') ? { branch: (() => {}) as Check } : {}),
      runId: text, simulationVersion: literal(version), seed: uint32, config, tick: integer, randomState: uint32,
      births: integer, deaths: integer, ancestry: array(ancestry),
      organisms: array(object({ ...ancestryFields, x: nonnegative, y: nonnegative, heading: nonnegative,
        speed: nonnegative, turnRate: finite, energy: nonnegative, controller,
        observations: object({ foodSectors: array(nonnegative), density: nonnegative, energy: nonnegative,
          speed: nonnegative, turnRate: finite }) })),
      food: array(object({ id: integer, x: nonnegative, y: nonnegative, energy: nonnegative })),
      initialControllers: array(object({ id: integer, controller })),
      samples: array(object({ sampleId: integer, source: ancestry, runId: text, tick: integer, seed: uint32,
        simulationVersion: literal(version), config, controller })),
      outcome: literal('running', 'extinct', 'population-limit'),
      interruption: nullable(object({ reason: literal('population-ceiling'), pendingParentIds: array(integer) })),
      energy: object(Object.fromEntries(['initialOrganisms', 'initialFood', 'replenished', 'foodConsumed',
        'movement', 'metabolism', 'reproduction', 'discarded', 'living', 'food'].map(key => [key, nonnegative]))),
      measurements: object({ schemaVersion: literal(1), current: measurement, history: array(measurement),
        individuals: array(object({ id: integer, observedTicks: integer, deathTick: nullable(integer),
          foodAcquired: nonnegative, foodRetained: nonnegative, movement: nonnegative, metabolism: nonnegative, offspring: integer })) }),
    }) })(input, 'root (unsupported format or simulation version, or corrupt data)');
  const c = input as ExperimentCheckpoint;
  const s = c.state, cfg = s.config;
  const valid = (condition: unknown, field: string) => requireCheckpoint(condition, field);
  const equal = checkpointDataEqual;
  const architecture = (value: typeof s.organisms[number]['controller']) => {
    valid(value.inputWeights.length === cfg.hiddenUnits && value.hiddenBiases.length === cfg.hiddenUnits &&
      value.outputWeights.length === 2 && value.outputBiases.length === 2 &&
      value.inputWeights.every(row => row.length === cfg.foodSectorCount + 4) &&
      value.outputWeights.every(row => row.length === cfg.hiddenUnits), 'controller architecture');
  };
  valid(s.ancestry.length === c.nextId && c.nextId === cfg.population + s.births &&
    s.organisms.length === c.nextId - s.deaths && s.organisms.length <= cfg.populationCeiling, 'population counters');
  const living = new Map(s.organisms.map(o => [o.id, o]));
  valid(living.size === s.organisms.length && s.organisms.every((o, i) => i === 0 || o.id > s.organisms[i - 1]!.id), 'ordered living IDs');
  const childCounts = Array<number>(c.nextId).fill(0);
  s.ancestry.forEach((a, id) => {
    valid(a.id === id && a.birthTick <= s.tick, 'ancestry identity/tick');
    if (id < cfg.population) valid(a.parentId === null && a.depth === 0 && a.birthTick === 0, 'founder ancestry');
    else {
      const parent = a.parentId === null ? undefined : s.ancestry[a.parentId];
      valid(parent && parent.id < id && a.depth === parent.depth + 1 && a.birthTick > parent.birthTick, 'descendant ancestry');
      childCounts[parent!.id] = childCounts[parent!.id]! + 1;
    }
  });
  const position = (p: { x: number; y: number }) => p.x < cfg.width && p.y < cfg.height;
  for (const o of s.organisms) {
    valid(equal(s.ancestry[o.id], { id: o.id, parentId: o.parentId, depth: o.depth, birthTick: o.birthTick }), 'living ancestry');
    valid(position(o) && o.energy > 0 && o.energy <= cfg.maxEnergy && o.heading < Math.PI * 2 &&
      o.speed <= cfg.maxSpeed && Math.abs(o.turnRate) <= cfg.maxTurnRate &&
      o.observations.foodSectors.length === cfg.foodSectorCount, 'organism bounds');
    architecture(o.controller);
  }
  valid(s.food.length === cfg.foodPatchCount && s.food.every((p, id) => p.id === id && position(p) && p.energy <= cfg.foodPatchCapacity), 'food bounds');
  valid(s.initialControllers.length === cfg.population, 'initial controllers');
  s.initialControllers.forEach((r, id) => {
    valid(r.id === id && (!living.has(id) || equal(r.controller, living.get(id)!.controller)), 'initial controller identity/parameters');
    architecture(r.controller);
  });
  valid(s.samples.length <= cfg.sampleRetention && s.samples.length === Math.min(c.nextSampleId, cfg.sampleRetention), 'sample counters');
  const sampledControllers = new Map<number, typeof s.organisms[number]['controller']>();
  s.samples.forEach((r, i) => {
    valid(r.sampleId === c.nextSampleId - s.samples.length + i && r.tick <= s.tick && r.tick >= r.source.birthTick &&
      r.source.parentId !== null && equal(r.source, s.ancestry[r.source.id]) &&
      r.seed === s.seed && (r.runId === s.runId && equal(r.config, cfg) ||
        !!s.branch?.parentCheckpoint.state.samples.some(inherited => equal(inherited, r))), 'sample provenance');
    const sourceController = living.get(r.source.id)?.controller ?? sampledControllers.get(r.source.id);
    valid(!sourceController || equal(sourceController, r.controller), 'sample controller fidelity');
    sampledControllers.set(r.source.id, r.controller);
    architecture(r.controller);
  });
  valid(s.measurements.individuals.length === c.nextId, 'individual measurements');
  s.measurements.individuals.forEach((m, id) => {
    const a = s.ancestry[id]!;
    valid(m.id === id && m.offspring === childCounts[id] &&
      (living.has(id) ? m.deathTick === null : m.deathTick !== null && m.deathTick > a.birthTick && m.deathTick <= s.tick) &&
      m.observedTicks === (m.deathTick ?? s.tick) - a.birthTick && m.foodRetained <= m.foodAcquired, 'individual lifetime');
  });
  valid(s.outcome === (s.interruption ? 'population-limit' : living.size ? 'running' : 'extinct'), 'outcome');
  if (s.interruption) {
    const pending = s.interruption.pendingParentIds;
    const inherited = s.branch && s.tick === s.branch.tick ? s.branch.parentCheckpoint.state.interruption : null;
    valid(living.size > 0 && (inherited ? equal(s.interruption, inherited) : (pending.length ? living.size + pending.length > cfg.populationCeiling &&
      equal(pending, s.organisms.filter(o => o.energy >= cfg.reproductionThreshold).map(o => o.id)) : living.size === cfg.populationCeiling)), 'interruption');
  } else valid(living.size < cfg.populationCeiling, 'missing interruption');
  const e = s.energy;
  // Tolerance is only for validation of accumulated IEEE-754 sums, never for replay.
  const balanced = (a: number, b: number) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  valid(e.initialOrganisms === cfg.population * cfg.initialEnergy && e.initialFood === cfg.foodPatchCount * cfg.foodPatchCapacity &&
    balanced(e.initialFood + e.replenished, e.food + e.foodConsumed) &&
    balanced(e.initialOrganisms + e.initialFood + e.replenished,
      e.living + e.food + e.movement + e.metabolism + e.reproduction + e.discarded), 'energy accounting');
  for (const r of s.samples) {
    const death = s.measurements.individuals[r.source.id]!.deathTick;
    valid(death === null || r.tick < death, 'sampled source lifetime');
  }
  const h = s.measurements.history;
  const terminalExtra = s.outcome !== 'running' && s.tick % cfg.measurementIntervalTicks !== 0;
  valid(h.length === Math.floor(s.tick / cfg.measurementIntervalTicks) + 1 + Number(terminalExtra) &&
    h.every((p, i) => p.tick === (i === h.length - 1 && terminalExtra ? s.tick : i * cfg.measurementIntervalTicks)) &&
    (h.at(-1)!.tick !== s.tick || equal(h.at(-1), s.measurements.current)), 'complete measurement history');
  valid(h.length > 0 && h[0]!.tick === 0 && h.every((p, i) => p.tick <= s.tick &&
    p.seconds === p.tick * cfg.tickSeconds && (i === 0 || p.tick > h[i - 1]!.tick) &&
    (p.tick === 0 || p.tick % cfg.measurementIntervalTicks === 0 || p.tick === s.tick && s.outcome !== 'running')), 'measurement history');
  const finalForaging = s.measurements.current.foraging;
  for (const p of h) {
    const born = s.ancestry.filter(a => a.birthTick <= p.tick);
    const alive = born.filter(a => { const death = s.measurements.individuals[a.id]!.deathTick; return death === null || death > p.tick; });
    const offspring = Array<number>(born.length).fill(0);
    for (const a of born) if (a.parentId !== null) offspring[a.parentId] = offspring[a.parentId]! + 1;
    const records = born.map(a => ({ ...s.measurements.individuals[a.id]!, offspring: offspring[a.id]!,
      observedTicks: Math.min(s.measurements.individuals[a.id]!.deathTick ?? p.tick, p.tick) - a.birthTick }));
    const expected = measurementPoint({ tick: p.tick, config: cfg, organisms: alive, ancestry: born,
      births: born.length - cfg.population, deaths: born.length - alive.length,
      outcome: p.tick === s.tick ? s.outcome : 'running' }, records);
    valid(equal({ ...expected, foraging: p.foraging }, p), 'historical ecological measurements');
    for (const key of ['meanFoodAcquired', 'meanFoodRetained', 'meanEnergySpent'] as const) {
      const total = p.foraging[key] * born.length;
      const finalTotal = finalForaging[key] * c.nextId;
      valid((total <= finalTotal || balanced(total, finalTotal)) && (p.tick !== 0 || total === 0), 'historical foraging bounds');
    }
    valid(p.foraging.meanFoodRetained <= p.foraging.meanFoodAcquired, 'historical food retention');
  }
  if (stateOnly) return;
  const expectedDeadTrails = s.measurements.individuals.filter(m => m.deathTick !== null)
    .sort((a, b) => a.deathTick! - b.deathTick! || a.id - b.id).slice(-cfg.deadTrailRetention).map(m => m.id);
  valid(equal(c.deadTrailIds, expectedDeadTrails), 'dead trail eviction order');
  const trailIds = new Set(c.trails.map(([id]) => id));
  valid(trailIds.size === c.trails.length && c.deadTrailIds.length <= cfg.deadTrailRetention &&
    new Set(c.deadTrailIds).size === c.deadTrailIds.length && c.deadTrailIds.every(id => id < c.nextId && !living.has(id) && trailIds.has(id)) &&
    s.organisms.every(o => trailIds.has(o.id)) && c.trails.length === living.size + c.deadTrailIds.length, 'trail retention');
  for (const [id, points] of c.trails) {
    const a = s.ancestry[id];
    valid(a && points.length === Math.min(cfg.trailLength, (s.measurements.individuals[id]!.deathTick ?? s.tick) - a.birthTick + 1) && points.every((p, i) =>
      position(p) && p.tick >= a.birthTick && p.tick <= s.tick && (i === 0 || p.tick === points[i - 1]!.tick + 1)) &&
      points.at(-1)!.tick === (s.measurements.individuals[id]!.deathTick ?? s.tick) &&
      (!living.has(id) || points.at(-1)!.x === living.get(id)!.x && points.at(-1)!.y === living.get(id)!.y), 'trail points');
  }
}

/** JSON objects are unordered; arrays and all numeric values retain exact meaning. */
export function checkpointDataEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key => Object.hasOwn(right, key) && checkpointDataEqual(left[key], right[key]));
}
