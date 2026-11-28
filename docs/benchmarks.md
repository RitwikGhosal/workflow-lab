# Laptop benchmark protocol (issue #9)

The benchmark measures this machine; it does not establish a portable CI timing requirement or evolutionary improvement. Run from the repository root, with Node 20.19+ and the installed development dependencies and Playwright Chromium. Close other heavy applications. Do not run tests or other simulation jobs concurrently. Browser automation is headless Chromium on the local laptop, not a human-operated foreground session.

```sh
npm run build
npx playwright install chromium  # only if not already installed
npm run benchmark -- --output benchmarks/local
# Individual instruments:
npm run benchmark -- --mode node --output benchmarks/local-node
npm run benchmark -- --mode memory --output benchmarks/local-memory
npm run benchmark -- --mode browser --output benchmarks/local-browser
```

Open the generated `report.html` in a browser or inspect `report.json`. Reports are standalone, contain no remote resources and retain all effective scientific and instrument settings. `benchmarks/baseline`, `benchmarks/baseline-ui` and `benchmarks/optimized` retain the actual measurements for this issue. Local reruns default to `benchmarks/local` (ignored by Git); use a new output directory to preserve older results. A run overwrites that directory's reports as it progresses; an interrupted report can be partial (`completed: false`), so check that all requested instruments and repetitions are present. `--mode ui` isolates paced rendering/control measurements from unpaced worker throughput.

## Workload

`benchmarks/sustained-500.json`, seed 42, starts 500 organisms with initial and maximum energy 10000 and reproduction threshold 20000. All other scientific parameters retain the defaults recorded in each report, including movement, metabolism, sensing, food consumption and bounded population-independent replenishment. This is an explicitly artificial sustained-load scenario, not a changed default ecosystem or evidence of ecological survival/adaptation. Energy inputs also influence neural outputs. At the default maximum expenditure of 3 energy units/s, the reserve supports at least 3333 simulated seconds without any food; the default instrument windows are much shorter. Reproduction cannot occur below the configured threshold. No dynamic rescue, culling or rendering-dependent advancement is used.

Actual living population, births, deaths and outcome are retained at every sample boundary (60 ticks by default); these are sampled load observations, not per-tick minima. Do not infer sustained 500-organism throughput if the samples show extinction or population growth. Early terminal outcomes retain actual ticks instead of treating requested ticks as completed. Custom configurations should be interpreted with their sampled population trajectory. To measure the default ecology separately, pass `--config` with a JSON object `{}` and retain its declining population without conflating it with the sustained-load scenario.

## Instruments

All unpaced trials use a newly created shared public experiment. Default: 120 warm-up ticks followed by 600 measurement ticks, observed every 60 ticks, three sequential repetitions per runtime in the same process/browser. Each repetition reinitializes scientific state; runtime JIT/allocator caches may carry over. Warm-up and measurement durations are retained as actual wall times. No other benchmark instrument runs concurrently. Repetitions share the seed to isolate implementation/runtime variance, not to estimate ecological variation.

- **Simulation:** Node and a browser module worker run unpaced without drawing. `advanceTicksPerSecond` sums only `advance()` durations. `windowTicksPerSecond` includes observations and sample bookkeeping; `simulatedToWallRatio` uses that whole measurement window. Initialization, warm-up, final hashing, cross-engine replay and JSON/HTML serialization are excluded. `observationMs` is separately recorded. Browser worker startup/module loading and result transfer are excluded. Comparing Node and browser unpaced windows measures runtime differences; neither number measures rendering. Paced UI throughput is intentionally a separate measurement.
- **Memory and retention:** A separate Node trial uses the same warm-up, then 3600 measurement ticks. `--expose-gc` forces collection before each sample. Every sample records `heapUsed`, `heapTotal`, RSS, external and array buffer bytes, plus population, ancestry, individual measurement, history and saved controller counts. The live experiment and one detached current state coexist; samples retain counts, not every scientific snapshot. RSS is the whole Node benchmark process, not incremental experiment memory. Forced GC changes timings, so memory-trial throughput must not be compared with uninstrumented throughput. Heap samples are neither allocation rates nor peaks, and a finite run cannot prove absence of leaks. History intentionally grows with elapsed time; ancestry and individual records also grow when births occur. This sustained workload does not assess long-term reproductive retention.
- **Rendering/UI:** The ordinary application runs its existing paced worker and canvas, including 200 ms snapshot publication and selected-organism inspection. After 3000 ms requested warm-up, instrument RAF intervals and excess delay of a 100 ms heartbeat for at least 15000 ms. Retain p50/p95/p99 frame intervals, heartbeat p95/max, frame count and actual wall duration. Five real selection changes wait for live inspection acknowledgment; pause waits for worker acknowledgment. Driver acknowledgment times include Playwright overhead. The measurement window includes those interactions and can exceed its requested duration. Timestamped displayed ticks and population text are sampled every 100 ms; displayed states lag the worker. Use tick differences divided by their sample wall-time difference for paced progress. Browser heap is Chromium's optional coarse main-thread sample; it excludes worker memory and is not comparable with Node post-GC heap. RAF intervals reflect frame scheduling, not isolated canvas draw CPU time or GPU profiling.

Browser settings: headless Chromium, 1280×720 viewport, device scale factor 1, visible tab (recorded), Vite development server on loopback. A blank page hosts unpaced worker trials so the application's automatic default simulation cannot compete. Cross-engine scientific replay compares the entire final state with an absolute numerical tolerance of 1e-9; same-engine Node trial state hashes must agree. There are no speedup, frame-time or UI-delay pass/fail assertions on unspecified CI hardware.

## Instrument configuration

`npm run benchmark --` accepts paired flags: `--output`, `--config`, `--mode` (`all`, `node`, `memory`, `browser`, `ui`), `--seed`, `--repetitions`, `--warmup-ticks`, `--ticks`, `--sample-ticks`, `--memory-ticks`, `--ui-warmup-ms`, `--ui-ms`. Counts/durations must be positive safe integers, except seed and warm-up ticks may be zero; scientific seed/configuration validation is delegated to `createExperiment`. Full effective configuration, simulation version, source commit, dirty status and simulation-source SHA-256, OS/kernel, architecture, CPU, logical CPU count, RAM, Node version/flags, initial free memory/load average, Chromium version, user agent and viewport are retained. Source hash disambiguates before/after measurements made before committing; the simulation version stays unchanged because numerical scientific behavior stays unchanged.

## Profile and optimization

A preliminary CPU profile used seed 42, 60 warm-up ticks and 180 measurement ticks with the sustained scenario (`node --cpu-prof`). Timing under profiling is diagnostic only. Record the sample attribution and measured before/after results below once both complete. Only measured bottlenecks justify optimizations. Keep distance predicates, floating-point operation ordering, patch allocation order, random calls and scientific state unchanged; verify through public experiment observations and existing ecological invariant tests.

The initial baseline collection completed Node, short memory (600 ticks) and unpaced Chromium instruments, then failed on an overly strict Playwright label locator. Its JSON is explicitly marked partial; the valid UI-only rerun is `benchmarks/baseline-ui`. The first optimization candidate (direct traversal of bucket arrays inside sensing) is retained in `benchmarks/rejected-buckets`; its original output setting still names `benchmarks/optimized`, where it was collected before being archived. It was rejected because repeated throughput did not establish an improvement. These records are kept to avoid selecting only favorable runs.

The final candidate preserves a flat candidate array and sensing loop but fills that array using a plain loop rather than generic `flatMap`. Distance calculations, candidate order, self exclusion and deduplication stay identical. An additional alternating Node comparison can be reproduced after compilation with `node --expose-gc scripts/compare-benchmark.mjs [reference-commit]`. It transpiles the reference commit's experiment module, links the unchanged current controller/measurement/evaluation dependencies, and compares it with the current compiled experiment in reference/candidate/candidate/reference/reference/candidate order. Each fresh experiment uses 60 warm-up ticks and 180 measurement ticks, sampled every 60 ticks. GC occurs before each experiment, outside timing. The report retains warm-up times, whole-window and advancement times, per-trial system load, process CPU usage, full effective configuration and full-state hashes. This short comparison is diagnostic; it does not eliminate laptop frequency, temperature, scheduling or JIT variation. Use it only when the reference's imported dependencies match the current unchanged dependencies, as they do in this slice.

## Measured laptop results, 2026-11-28

This laptop reports an Intel Core i7-1255U (12 logical CPUs), 7,996,334,080 bytes RAM, Linux 6.8.0-149-generic x64 and Node v20.20.2. Chromium's exact version, viewport and user agent are retained in each browser report. The baseline and final simulation source hashes distinguish the two implementations under scientific simulation version 0.5.0. All sampled sustained-load populations were exactly 500, with zero births/deaths and a running outcome, including the 60-simulated-second final memory window. Effective configuration is retained in every trial.

The preliminary profile attributed 32.1% of 4865 samples to the organism observation callback (including generic candidate flattening), 24.8% to sensing and 6.4% to garbage collection. See [profile summary](../benchmarks/profile-summary.json); this sampling profile motivated the candidate collection optimization, not a change to sensing equations.

Three sequential trials per runtime, 120 warm-up + 600 measured ticks (10 simulated seconds):

| Measurement | Original median (range) | Final median (range) |
| --- | --- | --- |
| Node advancement, ticks/s | 49.9 (48.8–52.7) | 64.8 (64.5–67.6) |
| Node whole window, ticks/s | 48.3 (47.1–50.8) | 62.1 (61.9–65.0) |
| Node simulated/wall ratio | 0.805 (0.786–0.846) | 1.035 (1.032–1.084) |
| Unpaced Chromium worker window, ticks/s | 83.5 (78.3–85.2) | 95.1 (88.0–104.4) |
| Paced application displayed progress, ticks/s | 41.2 (15.3–44.1) | 43.8 (42.1–44.4) |
| Application frame p95 per trial, ms | 33.4 (33.3–83.4) | 33.3 (33.3–33.4) |

The final Node window median is about 29% higher and Chromium worker median about 14% higher than the recorded original. These are observed ratios from sequential runs, not controlled causal estimates or portable guarantees. The rejected bucket-traversal candidate had Node window rates 27.4–40.4 and Chromium rates 34.9–93.1 ticks/s; it was not kept. CPU affinity, frequency, power mode, thermal state and background work were not controlled. Initial load averages and free RAM are retained, and the alternating follow-up records per-trial load and CPU time. No test jobs ran concurrently with measurements. Short windows, a single seed and a stress configuration limit extrapolation.

The final app measurements used 3000 ms requested warm-up and at least 15000 ms measurement (actual approximately 16.0–16.1 s including interactions). RAF p50 was 16.7 ms, p99 50 ms. The largest measured heartbeat excess delay per trial ranged 61.4–86.0 ms; five live selection acknowledgments per trial took 165.7–299.4 ms and pause acknowledgments 237.1–285.5 ms, including automation overhead. Controls remained usable in these automated sessions; this is not proof of human-perceived smoothness in a foreground browser. A baseline UI trial deteriorated to 15.25 ticks/s and 83.4 ms frame p95; it is retained, not discarded as an outlier. Baseline UI requested 10 s measurement, final UI 15 s; those windows are not identical.

The unpaced Node measurements narrowly exceed real time at 500 organisms. Unpaced browser workers have more headroom, and Node is slower than the browser worker here: there is no demonstrated Node-over-browser unpaced speedup. The ordinary paced browser application runs at about 0.70–0.74 simulated seconds per wall second and therefore **does not meet the provisional real-time goal at this sustained load**, even though controls remain responsive. Its snapshot, inspection, serialization, UI update and pacing overheads remain outside the isolated advancement benchmark; these measurements do not separately attribute each overhead. Do not confuse the worker's unpaced capacity with the application's observed progress, or infer a 60-fps rendering guarantee.

In the separate final Node memory trial (120 warm-up + 3600 measured ticks), post-GC heap went from 14,853,744 to 14,793,872 bytes, while RSS went from 185,954,304 to 147,189,760 bytes. This is a sampled live heap, not a peak or an allocation measurement. History grew from 3 to 63 points as specified; ancestry and individual counts remained 500, saved samples zero. There is no monotonic retained-heap increase in this window, but this does not establish bounded memory for arbitrarily long runs or reproducing populations. History, ancestry and individual records intentionally retain scientific evidence; they were not truncated to manufacture a memory result. Main-thread Chromium heap remains a separate coarse optional metric and excludes workers.

Every original/final Node throughput trial produced the identical complete scientific-state SHA-256 `c4e935f4b30e0a3d9f2ce81786475b0fe8604ce11fd61715879544e4b75dfd56` at tick 720. Full-state cross-engine replay passed the recorded absolute 1e-9 tolerance. A saved pre-change state at tick 240 was also compared exactly through the public interface. Existing scientific invariant and wrapped-neighbor tests cover the unchanged sensing/counting semantics; the added public-interface test checks sustained load, energy accounting and observation/inspection schedule independence.

Inspectable raw reports: [original throughput and short memory](../benchmarks/baseline/report.html), [valid original UI rerun](../benchmarks/baseline-ui/report.html), [rejected bucket candidate](../benchmarks/rejected-buckets/report.html), [final measurements](../benchmarks/optimized/report.html). Their neighboring `report.json` files retain detailed samples. The configured population ceiling of 10000 is a visible computational safety interruption, **not a demonstrated usable performance capacity**. Near-real-time Node performance at 500 has modest headroom; the load probes below bound only the tested scenarios, not an exact hardware maximum.

The [alternating comparison](../benchmarks/alternating-comparison.json) corroborated the direction of the Node result: reference windows 43.4, 46.4, 48.4 ticks/s versus candidate 61.7, 63.7, 60.2, with identical complete scientific-state hashes at tick 240 in all six trials. CPU time and load samples are retained; this still is not a cross-machine guarantee.

Single short final Node load probes (60 warm-up + 180 measurement ticks; three simulated seconds each) measured **37.6 ticks/s at 750 living organisms** and **24.7 ticks/s at 1000**, including observation windows. All sampled organisms remained alive. These are exploratory samples, not repeated capacity estimates: they demonstrate a real-time shortfall at those tested loads but do not locate the exact population crossing. Effective configurations and hardware are in [750-organism report](../benchmarks/load-750/report.html) and [1000-organism report](../benchmarks/load-1000/report.html). Reproduce sequentially after compilation:

```sh
node --expose-gc scripts/compare-benchmark.mjs
node --expose-gc scripts/benchmark.mjs --mode node --repetitions 1 --warmup-ticks 60 --ticks 180 --config benchmarks/load-750/config.json --output benchmarks/local-750
node --expose-gc scripts/benchmark.mjs --mode node --repetitions 1 --warmup-ticks 60 --ticks 180 --config benchmarks/load-1000/config.json --output benchmarks/local-1000
```

## Validation and independent reviews

The sustained-load scenario was added test-first (missing scenario failed before configuration was supplied), then verified through the public experiment interface for 500 survivors, zero births/deaths, energy conservation and identical complete state across observation/inspection schedules. Existing wrapped-neighbor oracle tests passed after both candidate changes. Only the plain-loop candidate was retained.

Final checks: `npm test` (54 passed), `npm run test:browser` (9 passed), `python3 -m unittest discover -s test -p 'test_*.py'` (25 passed), regular `npm run typecheck`, and `npm run build` all passed. The full Node/browser suites required execution outside the filesystem/network sandbox to spawn CLI processes and the local browser server. Browser-suite timing overlapped correctness tests and is deliberately excluded from the formal performance results.

### Standards

Independent standards review found no documented standard breaches or actionable code smells. It confirmed candidate order and scientific operations were preserved, and the instruments separated throughput, memory and paced UI while documenting configuration and measurement limitations.

### Specification

Independent specification review found no blocking findings, missing acceptance requirements or scope creep. It independently checked original/final state hashes, sampled 500-organism load and recorded cross-engine tolerances, and confirmed the documentation reports unmet paced-browser real-time performance and exploratory capacity limits explicitly.

Review totals: Standards 0 findings; Specification 0 findings. Neither axis identified an issue requiring changes.
