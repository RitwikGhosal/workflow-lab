import { createExperiment, type Config, type State } from './experiment.js';

export interface BenchmarkOptions {
  seed: number; config: Partial<Config>; warmupTicks: number; measurementTicks: number; sampleTicks: number;
}
// Adapter instrumentation is excluded from advance timing and included in window wall time.
export function benchmark(options: BenchmarkOptions, memory?: () => unknown) {
  for (const key of ['warmupTicks', 'measurementTicks', 'sampleTicks'] as const) {
    if (!Number.isSafeInteger(options[key]) || options[key] < (key === 'warmupTicks' ? 0 : 1))
      throw new Error(`${key} must be a ${key === 'warmupTicks' ? 'nonnegative' : 'positive'} safe integer`);
  }
  if (!Number.isSafeInteger(options.warmupTicks + options.measurementTicks)) throw new Error('total ticks must be safe');
  const run = createExperiment(options);
  const warmupStart = performance.now();
  run.advance(options.warmupTicks);
  const warmupMs = performance.now() - warmupStart;
  let state = run.observe();
  const sample = (s: State) => ({ tick: s.tick, population: s.organisms.length, births: s.births, deaths: s.deaths,
    outcome: s.outcome, ancestry: s.ancestry.length, individuals: s.measurements.individuals.length,
    history: s.measurements.history.length, savedControllers: s.samples.length, memory: memory?.() ?? null });
  const samples = [sample(state)];
  const startTick = state.tick;
  let advanceMs = 0, observationMs = 0;
  const start = performance.now();
  while (state.tick - startTick < options.measurementTicks && state.outcome === 'running') {
    const ticks = Math.min(options.sampleTicks, options.measurementTicks - (state.tick - startTick));
    let at = performance.now(); run.advance(ticks); advanceMs += performance.now() - at;
    at = performance.now(); state = run.observe(); observationMs += performance.now() - at;
    samples.push(sample(state));
  }
  const wallMs = performance.now() - start;
  const actualTicks = state.tick - startTick;
  return { options, config: state.config, simulationVersion: state.simulationVersion,
    warmup: { requestedTicks: options.warmupTicks, actualTicks: startTick, wallMs: warmupMs },
    measurement: { requestedTicks: options.measurementTicks, actualTicks, advanceMs, observationMs, wallMs,
      advanceTicksPerSecond: advanceMs > 0 ? actualTicks * 1000 / advanceMs : null,
      windowTicksPerSecond: actualTicks * 1000 / wallMs,
      simulatedSeconds: actualTicks * state.config.tickSeconds,
      simulatedToWallRatio: actualTicks * state.config.tickSeconds * 1000 / wallMs },
    samples, state };
}
