# Neural Civilization

[![CI/CD](https://github.com/RitwikGhosal/workflow-lab/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/RitwikGhosal/workflow-lab/actions/workflows/ci.yml)

**A reproducible artificial-life research platform for studying neural control, ecological selection and the evolution of foraging behaviour.**

**[Open the public application](https://ritwikghosal.github.io/workflow-lab/)** · [Scientific specification](https://github.com/RitwikGhosal/workflow-lab/issues/1) · [Technical documentation](#technical-documentation)

Neural Civilization simulates organisms that sense local resources and neighbours, move through a shared environment, consume energy, reproduce and die. Each organism has a small neural controller whose inherited weights and biases remain fixed throughout its lifetime. Selection emerges from ecological survival and reproduction. The browser application and headless experiments use the same deterministic simulation core, with no GPU, backend or remote simulation service.

## Scientific motivation

Can natural selection produce measurable survival and foraging strategies in neural-network-controlled organisms? Answering this requires more than observing population growth or changing weights. The platform preserves initial controllers, exposes individual neural computation and ecological measurements, and evaluates sampled descendants against unchanged baselines in independent matched environments.

Repeated evolutionary histories, neutral drift references and chronological prediction tests support investigation of when ecological feedback contains useful information about controller performance. Behavioural improvement is a possible experimental finding, never a condition for a successful run or passing software test. Extinction, negative differences and null results remain part of the evidence.

## Neural and ecological architecture

| Component | Implemented model |
| --- | --- |
| World | Continuous rectangular space with wrapping edges; default 1000 × 700 world units and 500 founders. Organisms pass through one another without collision blocking or combat. |
| Sensing | Finite, normalized, body-relative food sectors, nearby organism density, energy, speed and turn rate. Controllers receive no global map or absolute coordinates. |
| Neural controller | Fully connected `(foodSectorCount + 4) → hiddenUnits → 2` feedforward network with biases and `tanh` at both layers; default **8 → 6 → 2**. Outputs set throttle and turning. Architecture and physical capabilities are shared within a run. |
| Resources and energy | Seeded stationary food patches with bounded, population-independent replenishment. Shared consumption, metabolism, movement costs, storage overflow and reproduction expenditure have explicit energy accounting. |
| Evolution | Automatic asexual reproduction above an energy threshold. A birth charges a cost and transfers parental energy to a nearby child. Each inherited weight or bias mutates independently with configurable probability and additive uniform amplitude. |
| Mortality and limits | Energy exhaustion causes death; extinction is terminal. A computational population ceiling interrupts execution visibly without culling or suppressing births silently. Software failures are reported separately. |
| Execution | Seeded Mulberry32 randomness and fixed ticks, default 1/60 simulated second. The browser runs simulation in a Web Worker; rendering and observations do not advance scientific time. |

Controllers have no recurrence, persistent neural memory or lifetime learning. Generations overlap; parent IDs and evolutionary depth describe ancestry. Numerical defaults, ranges, equations, sensory normalization and tick ordering are documented in [the experiment reference](docs/experiment.md).

## Experimental capabilities

- **Interactive ecosystem:** configure seed and JSON overrides, observe organisms and food, pause/resume the worker, and download run records with effective conditions, scientific measurements and browser environment.
- **Individual inspection:** select by ID or canvas click to inspect weights, biases, live inputs, hidden activations, outputs, ancestry, energy and bounded movement trails. Preserve initial controllers and retain living descendant controllers with provenance.
- **Ecological measurements:** inspect individual lifetime foraging records, including deaths, survival, food acquired and retained, energy expenditure, reproductive success, evolutionary depth and simulated-time trends.
- **Matched controller evaluation:** run a saved founder and sampled descendant alone in separate copies of each unseen seeded environment, with equal starting conditions, fixed duration and reproduction disabled. Inspect per-trial survival, food and energy metrics with synchronized side-by-side playback.
- **Independent evolutionary batches:** repeat seeded histories with declared sampling and baseline policies. Export JSON and standalone offline HTML showing per-run outcomes, variation, missing descendants, exclusions and null results.
- **Complete checkpoints:** save and restore full ecological continuation state, including random state, controllers, ancestry, measurements and retained trails. Browser restores start paused.
- **Recorded intervention branches:** preserve a checkpoint and create control or treatment histories with explicit allowed ecological/mutation changes and intervention timing. Preserve the source and switch between browser histories; save checkpoints to retain them.
- **Saved experiment comparison:** load batch results, browser/headless records and original or intervention checkpoints. Compare ecological trends separately from isolated controller trials, with protocol compatibility, shared ancestry, failures and missing data visible.
- **Learning Dynamics:** record parent–child mutations, representative population evaluations, neutral drift references, ecological/performance directions and later-event predictions without changing ecological selection.
- **Performance instruments:** measure simulation throughput, memory/retention and browser responsiveness separately, retaining configurations, environments and inspectable reports.

## Local installation

Requires **Node.js 20.19+** and **npm**. CI uses Node.js 22. Dependency installation downloads development tools; experiment execution is local.

```sh
git clone https://github.com/RitwikGhosal/workflow-lab.git
cd workflow-lab
npm ci
npm run dev
# Open http://127.0.0.1:5173
```

`npm run dev -- --host 127.0.0.1` explicitly serves locally. Set the seed and optional JSON configuration overrides, then start an experiment. Pause waits for a worker acknowledgment; snapshots update every 200 ms independently of rendering.

```sh
npm run build
```

The build produces the static application in `dist/`, with production asset paths under `/workflow-lab/`. The [CI/CD workflow](.github/workflows/ci.yml) checks pull requests targeting `main` and deploys successful pushes to `main` to GitHub Pages.

## Headless execution

```sh
npm run headless -- --seed 42 --ticks 6000 --output run.json
# Optional: --config config.json (a JSON object of overrides)
```

Output separates final scientific `state` from wall-clock measurements and runtime/OS/CPU information. Without `--output`, JSON goes to stdout; use `npm run --silent headless` for machine consumption. Configuration and evaluation errors return a nonzero status with a distinct software-failure diagnostic.

The shared API is `createExperiment({ seed, config?, runId? })`, returning `advance(integerTicks)`, `observe()`, `inspect(id)`, `sampleController(id)`, `compareControllers(protocol)` and `checkpoint()`. Advancement reports `running`, `extinct` or `population-limit`. Observations include local sensing, food, energy totals, births, deaths, ancestry, initial controllers, retained samples and measurements. They are detached: reading or editing them cannot change the experiment. Both adapters import this same module. See [the public experiment contract](docs/experiment.md) and [matched evaluation CLI example](docs/evaluation.md#headless-and-browser-reports).

### Independent batches

Create `batch-protocol.json` using the complete example in [batch protocols](docs/batches.md):

```sh
npm run headless -- --batch batch-protocol.json --output batch.json --report batch.html
```

`runBatch(protocol)` exposes the same capability programmatically. The HTML report works offline and retains per-run outcomes and explicit exclusions.

### Checkpoints and interventions

```sh
npm run headless -- --seed 42 --ticks 600 --save-checkpoint checkpoint-600.json --output record-600.json
npm run headless -- --load-checkpoint checkpoint-600.json --ticks 400 --save-checkpoint checkpoint-1000.json --output record-1000.json
```

After loading, `--ticks` means additional advancement. Use distinct input and output paths. Browser **Save checkpoint** / **Load checkpoint** use the same format; restored experiments start paused. Observational run records are exports and cannot substitute for complete checkpoints.

For an intervention, save a JSON branch specification such as `{"runId":"treatment-A","changes":{"metabolismRate":2}}` as `intervention.json`:

```sh
npm run headless -- --load-checkpoint checkpoint-600.json --intervention intervention.json --ticks 400 --save-checkpoint treatment.json --output treatment-record.json
```

An empty `changes` object with a distinct `runId` creates a control. In the browser, pause, **Preserve branch point**, enter **Branch identity** and **Intervention changes**, then **Create branch**. See [checkpoint format and replay](docs/experiment.md#complete-experiment-checkpoints-format-1) and [allowed interventions and provenance](docs/experiment.md#recorded-intervention-branches).

### Saved comparisons

Use browser **Load saved experiments**, or create `saved.json` as an array of artifact paths, for example `["batch.json","checkpoint-600.json","treatment.json"]`. Paths resolve relative to the manifest.

```sh
npm run headless -- --compare saved.json --output comparison.json --report comparison.html
```

Comparison reads saved artifacts without advancing simulations or running new trials. See [accepted formats and interpretation](docs/saved-comparisons.md).

## Learning Dynamics research platform

The separate [Learning Dynamics protocol](docs/learning-dynamics-plan.md) investigates whether ecological feedback predicts independently measured mutation effects. It passively archives parent–child parameter changes and fixed-window outcomes; evaluates representative founder/later populations; compares against neutral drift matched to completed birth counts; and estimates ecological/performance directions with strict chronological training and test separation.

Run the bounded, predeclared pilot with:

```sh
npm run research -- --protocol experiments/learning-dynamics-pilot/protocol.json --output experiments/learning-dynamics-pilot/results.json --report experiments/learning-dynamics-pilot/report.html
```

This command regenerates the named pilot artifacts; use different output/report paths to retain a separate execution. JSON and static HTML are saved after each processed history, including failures. Reports work offline and contain curves, numerical tables, full records, source provenance, negative outcomes and limitations. Research budgets stop diagnostics explicitly rather than changing ecology or silently dropping results.

The [recorded pilot](experiments/learning-dynamics-pilot/README.md) contains three evolutionary histories and two neutral replicates per founder set. Results are mixed and do not establish reliable prediction or a useful learning algorithm. This is a diagnostic research platform; it leaves ecological mutation and reproduction unchanged and introduces no adaptive update rule.

## Reproducibility and scientific limitations

- **Replay conditions:** retain simulation version, seed, full effective configuration, tick count and execution environment. Exact replay/continuation requires the same supported JavaScript engine/platform conditions. Rendering cadence and equivalent advancement batching do not affect scientific state. Cross-version or cross-platform bitwise identity is not promised because transcendental functions can differ.
- **Version identity:** the public release preparation on `release/v1.0.0` does not change the scientific simulation version **0.5.0**, measurement schema **1** or checkpoint format **1**. Checkpoint restoration rejects unsupported versions and invalid state instead of applying migrations or defaults.
- **Experimental design:** predeclare evaluation environments, horizons, controller sampling, baselines and repetition policies. Separate matched individual foraging from shared-resource competition and reproductive success. Trial seeds, repeated samples, related mutations and intervention branches are not additional independent evolutionary histories. Batch sampling uses the lowest-ID living descendant and one declared founder; it is age-biased, not a population estimator. Learning Dynamics uses separately recorded representative sampling.
- **Interpretation:** population growth, evolutionary depth, weight drift, alignment or lower energy use alone do not establish adaptation. Isolated trials have zero neighbour density and do not establish competitive superiority. Survival/lifetime records include early deaths and right-censor living observations; missing results remain unavailable. Food contention resolves deterministically by organism ID, which can favour lower IDs. Neutral drift and observational parent–child feedback have demographic and causal limitations described in the research protocol.
- **Retention and persistence:** default trails retain 120 positions per organism, the latest 64 dead trails remain inspectable, and saved samples retain the latest 64 records. Initial controllers, ancestry, individual measurements and trend history persist for the run, so memory and report size grow with history. `measurementIntervalTicks` controls trend sampling. Browser samples/histories are in memory; download records or save each checkpoint before a new experiment, checkpoint load or page exit. Ecological checkpoints do not resume the separate Learning Dynamics archive/orchestration state.
- **Artifact integrity:** validation checks internal consistency; saved records are not cryptographic proofs of authentic execution. Large configurations, checkpoints, playback and nested branches can exhaust available memory despite numerical validation.
- **Scope:** this abstract ecosystem does not model biological realism, predation, mating, evolving morphology/topology, recurrent memory or lifetime learning. Extinction, computational interruptions, software failures and no-improvement outcomes remain distinct.

### Performance evidence

The [benchmark protocol and measured results](docs/benchmarks.md) separate throughput, memory and rendering on recorded hardware. On the documented Intel Core i7-1255U laptop, sustained 500-organism measurements reported median whole-window Node throughput of 62.1 ticks/s, unpaced Chromium worker throughput of 95.1 ticks/s, and paced application progress of 43.8 ticks/s. At 60 ticks per simulated second, the paced browser **does not meet the provisional real-time goal** at this load. These are scenario-specific measurements, not portable performance guarantees or a Node-over-browser speedup claim.

```sh
npm run benchmark -- --output benchmarks/local
```

The sustained-load scenario changes default ecological energy settings to keep 500 organisms alive. Its independent instruments record throughput, memory/retention and browser responsiveness; the configured population ceiling is a safety guard, not demonstrated usable capacity. [Initial measurements](docs/measurements.md) retain earlier scenarios and versions for historical context.

## Validation

```sh
npm run typecheck
npm test
npx playwright install chromium
npm run test:browser
python3 -m unittest discover -s test -p 'test_*.py'
npm run build
```

Core tests verify deterministic replay, energy conservation, ecological invariants, inheritance, inspection, measurements, evaluation isolation, batches, checkpoints, branches and saved comparisons through the shared experiment boundary. Focused mathematical tests cover neural computation and wrapping; browser tests cover controls, rendering independence, inspection, playback and persistence flows. Scientific correctness checks do not require evolved improvement or use noisy timing thresholds as evidence of laptop performance.

## Technical documentation

| Reference | Contents |
| --- | --- |
| [Experiment reference](docs/experiment.md) | Configuration, controller equations, energy ledger, measurements, determinism, checkpoints and interventions |
| [Matched evaluations](docs/evaluation.md) | Protocol, CLI example, numerical limits, metric units and playback |
| [Evolutionary batches](docs/batches.md) | Independent histories, sampling policy, outcomes, variation and exclusions |
| [Saved comparisons](docs/saved-comparisons.md) | Artifact formats, protocol compatibility, branch provenance and interpretation |
| [Learning Dynamics protocol](docs/learning-dynamics-plan.md) | Research hypotheses, sampling, neutral references, temporal holdouts and resource limits |
| [Learning Dynamics pilot](experiments/learning-dynamics-pilot/README.md) | Recorded results, protocol, offline report and non-interference verification |
| [Benchmarks](docs/benchmarks.md) | Repeatable instruments, hardware, raw reports and performance limitations |
| [Initial measurements](docs/measurements.md) | Historical movement and foraging measurements |
| [Release readiness audit](docs/release-readiness.md) | Parent issue acceptance review, validation and read-only security findings |

## AI-assisted engineering workflow

Development uses GitHub Issues for specifications and dependencies, with repository guidance in [AGENTS.md](AGENTS.md). The [read-only scheduler](docs/agent-scheduler.md) selects eligible, unassigned work from parent issue #1 using native sub-issues and blockers. The [one-issue runner](docs/agent-runner.md) provides an optional Codex workflow with an isolated worktree, pinned baseline, issue/spec snapshots, tests, independent Standards/Spec reviews and a retained handoff for human inspection.

The runner requires Python 3.9+, authenticated GitHub and Codex CLIs, the documented skills, and a clean `main` checkout matching GitHub. It stops for human approval after a verified local implementation commit; merging, pushing and issue closure remain human decisions. Run it only when intentionally launching development from its required checkout. Experiment execution itself requires none of these agent tools or credentials.
