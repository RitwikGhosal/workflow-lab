# Independent evolutionary batches

Issue #8 adds `runBatch(options)` at the shared experiment boundary in
`src/experiment.ts`. It creates independent experiments, samples living descendants
and calls their existing matched comparison operation. Rendering never advances
scientific state. No improvement is required for a valid result.

Save this as `batch-protocol.json`:

```json
{
  "batchId": "held-out-1",
  "seeds": [42, 43],
  "ticks": 600,
  "sampleTicks": [60, 600],
  "samplingPolicy": "lowest-id-descendant",
  "baselineId": 0,
  "config": { "population": 20 },
  "evaluation": {
    "environmentSeeds": [101, 102, 103],
    "durationTicks": 600,
    "initialEnergy": 50,
    "playbackIntervalTicks": 60
  }
}
```

```sh
npm run headless -- --batch batch-protocol.json --output batch.json --report batch.html
```

Open `batch.html` directly in a browser, including offline. It contains per-run
outcomes, across-run variation, exclusions and expandable configuration,
controller, trial and ecological measurement records. `batch.json` is the full
machine-readable record; its `protocol` can be saved and supplied again to replay
the batch under the recorded simulation version and supported execution conditions.
The HTML contains those same records and requires no server or JavaScript.
Omit `--output` to write JSON to stdout; `--report` is optional. Single-run flags
cannot be combined with `--batch`. Exit status is nonzero if any run fails in
software, while both requested report files still retain every run. Invalid
batch-level identity, seed, schedule and evaluation protocols fail before execution
with a diagnostic on stderr. Simulation configuration errors encountered while
initializing a run are retained as per-run software failures, including the
requested overrides. Configuration values used to validate the evaluation protocol
(such as maximum energy) can instead cause upfront rejection. Output write
failures also return nonzero; successfully written files may remain.

## Protocol and provenance

All batch numerical choices are explicit; there are no batch defaults:

- `batchId`: nonempty label, at most 4000 characters, reserving space for the run
  identity suffix within the experiment's 4096-character limit. Reuse to replay the same
  identities; change it to distinguish a separately named execution.
- `seeds`: 1–100 distinct unsigned 32-bit evolutionary seeds. One seed permits a
  pilot but cannot establish consistency across histories. Each run ID combines
  batch label, run index and seed.
- `ticks`: integer horizon 1–100000. `sampleTicks`: 1–100 strictly increasing
  integers from 1 through that horizon. Samples occur after advancing to the tick.
- `samplingPolicy`: currently `lowest-id-descendant`, the living organism with
  smallest ID and depth greater than zero. This age-biased policy is deterministic,
  chooses across all founder lineages and never selects by evaluation performance.
  Missing descendants are recorded, with no founder substitution.
- `baselineId`: integer founder ID in the initial population. Every scheduled
  comparison uses that same unchanged founder controller from its own run;
  the descendant need not belong to that founder's lineage.
- `config`: optional simulation overrides; omitted fields use the documented
  simulation defaults. Each initialized run and each comparison retains the full
  effective configuration and simulation version. See [experiment.md](experiment.md).
- `evaluation`: the existing [matched evaluation protocol](evaluation.md), except
  batches require **2–100** distinct evaluation seeds. Every evaluation seed must
  differ from **every** evolutionary seed in the batch. Trials use the same held-out
  seed set across runs and sample ticks. Choose it before inspecting outcomes;
  numerical seed exclusion alone is not proof of statistical independence.
  Duration, energy, playback interval and paired frame limits retain existing
  validation. Each comparison retains both controller records, source ancestry,
  local trial IDs and matched environment seeds. Each batch sample also records
  fully scoped trial IDs (run, scheduled tick, local trial ID).

The input protocol and baselines are copied. Sampling and evaluation neither
consume evolutionary randomness nor change ecological selection. Controller
samples in the final state follow `sampleRetention`; each comparison separately
retains its sampled controller even after state retention evicts older samples.
Batch counts, horizons and playback limits bound individual dimensions, not total
memory. Full state and trial playback can make large batches expensive; start with
short pilot protocols. There is no wall-clock timeout or automatic retry.

## Outcomes and interpretation

Runs report `completed` (the horizon was reached with a running ecosystem),
`extinct`, `population-limit` or `software-failure`. They preserve final or last
valid state, actual tick, interruption reasons, and any error. A failure in one
run does not suppress subsequent runs. Abrupt process termination cannot produce
a new record; save completed batch artifacts before ending a process.

Each requested sample is `evaluated`, `no-descendant` (tick reached, no living
descendant), `incomplete` (run stopped before the tick), or `software-failure`.
Missing samples have reasons and no invented zero-valued performance. A sample at
an interruption tick may still be evaluated if a descendant exists; later samples
are incomplete. Earlier successful comparisons remain included if a run later
stops or fails. The report displays the run status beside them.

For survival seconds, food acquired and energy spent, calculate descendant minus
baseline within each matched trial, then average these differences **within the
run and sample tick**. Report mean, minimum and maximum of those per-run means
across included runs, with equal weight for each evolutionary history. Counts and
excluded run identities are retained for every tick; exclusion reasons remain in
the run's samples. With no evaluated runs the aggregates are `null`, not zero.

Zero, negative and opposing differences are preserved without a winner label.
Lower energy use alone does not establish improvement. Ranges describe observed
variation, not uncertainty intervals. Repeated trials, shared evaluation seeds and
repeated samples from the same history must not be counted as additional
independent evolutionary runs. Ecological competition, births and population
measurements remain separate from isolated foraging comparisons with reproduction
disabled. Do not infer reproductive superiority from these evaluations.
