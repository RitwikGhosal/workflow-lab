# Matched individual foraging evaluations

Issue #7 adds `compareControllers` to the shared browser/headless experiment interface. It uses the same movement, sensing, food and energy equations as ecological execution, with reproduction explicitly disabled in private trial worlds. It cannot modify controller weights, change parent selection or consume the evolving world's randomness. Calling it does not add samples or advance the ecosystem.

```ts
const run = createExperiment({ seed: 42, runId: 'run-a', config });
run.advance(100);
const sample = run.sampleController(descendantId);
const comparison = run.compareControllers({
  sampleId: sample.sampleId,
  baselineId: 0,
  environmentSeeds: [101, 102],
  durationTicks: 600,
  initialEnergy: 50,
  playbackIntervalTicks: 10,
});
```

Sampling is explicit experimenter selection of a living descendant, not a claim of random or representative sampling. Existing retained samples remain evaluable after their source dies. An evicted sample must be sampled again from a living source; arbitrary external controllers cannot be injected. The baseline is one explicitly chosen immutable founder, identified by its original organism ID. The browser defaults to founder 0; comparing it with a selected descendant is not an average comparison against the whole founding population. Repeat with additional baseline IDs if that is the experimental policy, and retain all results rather than selecting a favorable comparison. The shared interface works without rich organism inspection.

The report retains the full copied sampled-controller record (sampling tick, ancestry, seed, run identity, version, effective source configuration and neural parameters), and the baseline's founder ID, tick 0, source identity/configuration/version and parameters. Architecture is specified by `foodSectorCount + 4` inputs, `hiddenUnits`, and two outputs in each recorded configuration. `source.tick` is the ecological tick when comparison was requested, distinct from the sampling tick. Reports and returned frames are detached copies. Browser comparisons run in the worker; rendering and playback cannot affect results.

## Protocol and validation

All protocol fields are explicit and required. The UI supplies editable starting values (600 ticks, 50 energy units, seeds 101 and 102, playback every 10 ticks). These are example experimental conditions, not validated evidence of adaptation. The CLI requires a protocol file. Effective values are retained in `comparison.protocol` independently of source configuration.

| Field | Meaning and limits |
| --- | --- |
| sampleId / baselineId | A currently retained sample ID / an original founder ID from this run |
| environmentSeeds | 1–100 distinct uint32 seeds, each unequal to the evolutionary seed; duplicates and seen seeds are rejected |
| durationTicks | Fixed evaluation horizon, integer 1–100000; durationSeconds is ticks × source tickSeconds |
| initialEnergy | Equal initial energy for both controllers, finite, greater than zero and no greater than source maxEnergy |
| playbackIntervalTicks | Positive integer up to 100000; records tick 0, each interval and the exact final horizon |

Protocols exceeding 10000 paired retained frames across all trials are rejected; increase playbackIntervalTicks or reduce horizon/trial count. These are computational report limits, not ecological measurements or acceptance thresholds. Report size also scales with food patch count and controller dimensions; large protocols can be expensive even within the limits.

Each controller is evaluated alone with population 1 and ceiling 2, so ecological ceilings cannot interrupt the trial. The trial configuration otherwise retains the source run's physical, sensory and energy parameters, substituting only the requested initialEnergy. The protocol records `reproduction: "disabled"`; the numerical reproduction settings remain in the configuration for provenance but are not applied. Evaluation never creates offspring, even above the reproduction threshold. It does not use trial performance as fitness or alter the ecosystem's parent selection.

Within a pair, both worlds are initialized by the same environment seed and effective trial configuration. Random starting position and heading, zero starting movement, energy, full food patches and patch locations match. Controller parameters are copied into the single trial organism after seeded initialization and before any advancement; parameter generation consumes the same number of random draws for both members because their architecture is fixed. The two worlds then evolve independently. Each distinct seed defines one matched evaluation trial with a stable local trialId and seed in the report. Trial IDs are scoped to their report, which also identifies run, sample, baseline and protocol; they are not global independent-run IDs.

An unseen seed here means a seed excluded from this run's evolutionary initialization; it does not prove statistical independence or that another experiment has never used that seed. Choose held-out seeds before examining results. The interface rejects equality to the source evolutionary seed and repeats within a request. Reusing held-out seeds to replay a protocol is allowed and reproducible. Environment generation is local to trials and never draws from the ecological random stream.

## Metrics and playback

Each trial retains separate baseline and descendant results and fixed copied controller parameters. No aggregate score, winner or improvement threshold is imposed.

| Metric | Definition |
| --- | --- |
| survivalSeconds | Actual participating ticks × tickSeconds, capped at the configured horizon. The exhaustion tick counts as a full fixed tick; no fractional death time is inferred |
| survivedHorizon | True only when still alive at the exact horizon; a death on the final tick is false |
| deathTick | Trial tick of exhaustion, or null if alive at the horizon |
| foodAcquired / foodRetained | Cumulative energy removed from patches / stored by the organism; acquired includes surplus discarded at maxEnergy |
| movement / metabolism / energySpent | Cumulative movement cost / metabolism cost / their sum, all in energy units; no reproduction expenditure |
| births | Always zero in individual evaluations |

Death freezes the individual's metrics. The timeline still reaches the fixed horizon with null organisms after death; frozen food positions/stores after extinction are display context, not post-death scientific advancement. Food or survival credit never accrues after death. Playback frames contain the actual organism state (including unchanged controller and current normalized observations) and food state at each sampled tick. Playback uses the same frame index for both controllers, includes the exact final horizon even when not divisible by the interval, and marks deaths explicitly. The browser lets the experimenter select trial, scrub or play the paired timeline. The 150 ms presentation timer changes playback speed only, never simulation ticks or metrics. Full metrics do not depend on playback sampling frequency.

These are isolated foraging results with reproduction disabled, separate from ecological competition, population trends and reproductive success. Repeated evaluation trials are not independent evolutionary histories. Use [independent evolutionary batches](batches.md) for multiple independently seeded histories. Equal, worse, extinct and no-improvement outcomes are valid. No software test requires evolved improvement. The same supported-engine replay conditions as ecological execution apply; cross-platform bitwise identity is not promised.

## Headless and browser reports

For a short reproducible CLI example, save these two JSON files:

`config.json`:
```json
{"population":1,"initialEnergy":80,"reproductionThreshold":80,"metabolismRate":0,"movementCost":0,"consumptionRate":0}
```

`protocol.json`:
```json
{"organismId":1,"baselineId":0,"environmentSeeds":[101,102],"durationTicks":600,"initialEnergy":50,"playbackIntervalTicks":10}
```

```sh
npm run headless -- --seed 42 --config config.json --ticks 1 --evaluation protocol.json --output run.json
```

After ecological advancement, the CLI samples the specified living descendant and executes the same `compareControllers` operation. The top-level `comparison` contains schema version 1, source and controller provenance, effective protocol, trial identities, metrics and playback. `state` remains the ecological state including the newly retained sample. Ecological throughput measures ecological advancement only. Invalid protocols report a software-failure diagnostic on stderr with nonzero exit status and the last valid ecological state; they do not masquerade as extinct or favorable trials.

In the browser, retain and select a saved controller, choose an initial controller, configure the protocol and run the comparison. A protocol error is recoverable and leaves the ecological experiment available. The run-record download includes the displayed comparison separately from `state.measurements`. Starting another comparison clears the prior displayed result; starting a new experiment clears all samples and comparison results. Download before replacing them or leaving the page. This slice exports records; checkpoint restoration, branch comparisons and formal performance benchmarking remain separate tickets. Batch execution and saved browser reports are documented in [batches.md](batches.md).
