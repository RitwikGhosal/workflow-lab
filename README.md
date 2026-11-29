# Neural Civilization

For development task selection, see the [read-only agent scheduler](docs/agent-scheduler.md).
To preview or run one issue in an isolated Codex worktree, see the
[development runner](docs/agent-runner.md).

A reproducible local neural foraging experiment with organism inspection, ecological measurements and independent matched controller evaluations and repeated evolutionary batches (issue #8). Organisms sense local food and neighbors, consume shared food patches, spend energy on movement and metabolism, and die on exhaustion in a continuous wrapping rectangle. Fixed-lifetime feedforward controllers govern movement. Energy-successful organisms reproduce through seeded mutation, conserving energy and retaining ancestry and initial controllers. Extinction and computational population interruptions are distinct outcomes. Select an organism to inspect its neural computation, bounded movement trail and ancestry, and retain descendant controllers with run provenance.

Requires Node.js 20.19+ and npm. No GPU, backend or remote compute is used. Installation downloads development tools; execution is local.

```sh
npm ci
npm run dev
# Open http://127.0.0.1:5173
```

Set the seed and optional JSON configuration overrides, then start an experiment. Pause/resume controls the worker. Download a run record to retain the latest observed state, effective configuration, version, browser environment and measurements. Downloads are records, not restorable checkpoints. Retained controllers are kept in memory until a new experiment or page exit; download the run record to keep them. By default, trails keep 120 positions per organism, the latest 64 dead trails remain available, and saved samples keep the latest 64 records. Snapshots update every 200 ms; pause waits for a worker acknowledgment.

```sh
npm run headless -- --seed 42 --ticks 6000 --output run.json
# Optional: --config config.json (a JSON object of overrides)
npm run typecheck
npm test
npx playwright install chromium
npm run test:browser
npm run build
```

`npm run build` produces the static application in `dist/`. `npm run dev -- --host 127.0.0.1` serves locally. Headless output includes final scientific state separately from wall-clock measurements and environment. Without `--output`, it writes JSON to stdout (use `npm run --silent headless` for machine consumption).

The shared public interface is `createExperiment({ seed, config?, runId? })`, returning `advance(integerTicks)` (running, extinct or population-limit), `observe()` (detached scientific state, including local observations, food, energy totals, births, deaths, ancestry, initial controllers and retained samples), `inspect(id)` (live neural computation, ancestry and bounded trails), `sampleController(id)` (retain a living descendant controller) and `compareControllers(protocol)` (independent matched trials). Measurements include individual lifetime foraging records (including deaths), survival, reproductive success, depth and simulated-time trend history. Set `measurementIntervalTicks` in configuration to control retained trend sampling; downloads and headless output contain the same scientific measurements. Population growth or weight drift alone does not establish behavioural improvement. Observations are detached snapshots; reading or modifying them cannot affect the experiment. Browser and headless adapters import this same module. See [experiment details](docs/experiment.md) for parameters, equations, determinism conditions and measurement definitions, and [initial measurements](docs/measurements.md) for the recorded scenario.

Retain a living descendant, choose a saved initial controller and configure matched evaluation seeds, duration, starting energy and playback interval in the browser. Both controllers run alone in separate copies of each unseen environment with reproduction disabled. Inspect per-trial metrics and synchronized side-by-side playback, then download the run record to preserve the comparison. See [evaluation protocols](docs/evaluation.md) for the public interface, CLI example, numerical limits, metrics and interpretation.

Run independent evolutionary histories with `runBatch(protocol)` or `npm run headless -- --batch batch-protocol.json --output batch.json --report batch.html`. The standalone browser report retains per-run outcomes, variation, null results and explicit exclusions. See [batch protocols and interpretation](docs/batches.md) for a complete example and sampling policy.

Formal laptop throughput, memory/retention and browser responsiveness benchmarks are documented in [the benchmark protocol and measured results](docs/benchmarks.md). Run `npm run benchmark -- --output benchmarks/local` to retain JSON and a standalone inspectable HTML report. The sustained 500-organism stress scenario explicitly differs from default ecological energy settings.

The separate [Learning Dynamics research protocol](docs/learning-dynamics-plan.md) records parent–child mutations, representative population evaluations, neutral drift, ecological/performance directions and chronological prediction tests. It leaves ecological mutation and reproduction unchanged. Run the bounded pilot with:

```sh
npm run research -- --protocol experiments/learning-dynamics-pilot/protocol.json --output experiments/learning-dynamics-pilot/results.json --report experiments/learning-dynamics-pilot/report.html
```

The static HTML works offline and includes curves, numerical tables, limitations and full records. JSON/HTML are saved after each processed history, including failures. This is a diagnostic research tool, not a new learning algorithm.

Save or continue a complete local experiment with browser **Save checkpoint** / **Load checkpoint**, or headless `--save-checkpoint file.json` / `--load-checkpoint file.json`. Restored browser experiments start paused. See [checkpoint format, replay conditions and CLI examples](docs/experiment.md#complete-experiment-checkpoints-format-1).

Compare saved batch results, run records and original/intervention checkpoints with **Load saved experiments** or `npm run headless -- --compare saved.json --output comparison.json --report comparison.html`. See [saved comparison formats, protocols and limitations](docs/saved-comparisons.md).
