# Neural Civilization release readiness

Audit date: 2026-11-29. Branch: `release/v1.0.0`. Reviewed baseline:
`16a9f7cf8f5c378263832ac090b3c754637bd28b`.
Specification: [parent issue #1](https://github.com/RitwikGhosal/workflow-lab/issues/1),
including all 40 user stories, implementation decisions, testing decisions and exclusions.

**Assessment:** the implemented capabilities satisfy all 40 user stories.
The provisional sustained-load real-time goal remains unmet in the paced browser;
the specification requires measurement rather than guaranteeing this goal.
The README is prepared for public review. Two existing pilot artifacts contain
local working-directory paths that warrant a privacy decision before publication.
No credential-like content was detected by the scoped scan below.

Only README and this report were authored. Existing `.gitignore` changes are
preserved. Scientific behaviour, dependencies, package/simulation version 0.5.0,
measurement schema 1 and checkpoint format 1 are unchanged. No license was added.
No commit, push, merge, tag or issue mutation was performed.

## Validation

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm test` | 89 passed, 0 failed |
| `npm run test:browser` | 12 passed, 0 failed |
| `python3 -m unittest discover -s test -p 'test_*.py'` | 25 passed |
| `npm run build` | Passed; static assets emitted with production base `/workflow-lab/` |
| Latest main CI/CD | [Successful push workflow](https://github.com/RitwikGhosal/workflow-lab/actions/runs/46252582648), baseline SHA above |
| Documentation checks | Relative links and anchors checked; `git diff --check` passed |

Local runtime: Node v20.20.2, npm 10.8.2. Existing installed dependencies and
Chromium were used; a fresh dependency/browser installation was not repeated.
The initial sandboxed Node run failed in CLI subprocess suites and Playwright
could not start its web server. Both complete suites passed after permission to
run outside the sandbox. Correctness checks overlapped and their timing is not a
new performance benchmark. Formal performance claims below use the recorded
benchmark artifacts. No new deployment or live-site browser test was performed;
the main workflow result is deployment evidence for the reviewed baseline,
not for these uncommitted documentation edits.

## Parent issue user stories

“Satisfied” means implemented with the cited code, tests or recorded evidence;
it does not imply scientific improvement, universal portability or a performance
guarantee. Story numbers match the issue.

| Story | Acceptance requirement | Status and supporting evidence |
| --- | --- | --- |
| 1 | Ordinary laptop, local execution, no GPU | Satisfied — browser/headless adapters use the local TypeScript core; [package scripts](../package.json), [recorded laptop benchmarks](benchmarks.md). |
| 2 | Interactive ecosystem and food view | Satisfied — [drawing](../src/world-drawing.ts), [browser adapter](../src/browser.ts), [world browser tests](../test/browser/world.spec.ts). |
| 3 | Pause and resume | Satisfied — [worker controls](../src/worker.ts); world browser test checks frozen ticks and resumed advancement. |
| 4 | Simulation independent of rendering | Satisfied — [worker](../src/worker.ts), [core replay tests](../test/experiment.test.ts), world browser exact same-engine replay. |
| 5 | Headless experiments | Satisfied — [CLI](../src/headless.ts), [headless tests](../test/headless.test.ts). |
| 6 | Seeded fixed-tick replay with version | Satisfied — [experiment core](../src/experiment.ts), experiment replay/cadence tests; engine limits in [replay conditions](experiment.md#execution-and-replay). |
| 7 | Configurable documented numerical parameters | Satisfied — [defaults and validation](../src/configuration.ts), [parameter table](experiment.md#configuration), invalid-configuration tests. |
| 8 | Finite local body-relative sensing | Satisfied — experiment sensing and [foraging tests](../test/foraging.test.ts), including wrapped food sectors/density. |
| 9 | Normalized inputs without coordinates | Satisfied — [controller input definitions](experiment.md#randomness-and-controller), foraging range/saturation tests. Coordinates remain observation metadata, not controller inputs. |
| 10 | Shared resource competition | Satisfied — experiment shared consumption; foraging test verifies food is consumed once. |
| 11 | Bounded replenishment independent of population | Satisfied — foraging tests cover replenishment caps and identical replenishment across populations. |
| 12 | Seed-dependent spatial food patches | Satisfied — seeded initialization in experiment core; [evaluation tests](../test/evaluation.test.ts) compare patch states across seeds and within matched pairs. |
| 13 | Movement and metabolism consume energy | Satisfied — foraging movement/exhaustion tests, including affordable final travel and actual expenditure. |
| 14 | Explicit energy ledger and conserving births | Satisfied — experiment energy totals; foraging conservation tests and [reproduction tests](../test/reproduction.test.ts). |
| 15 | Threshold reproduction with nearby offspring | Satisfied — reproduction tests verify automatic births, transferred energy, charged cost and nearby wrapping. |
| 16 | Inherited mutated weights and biases | Satisfied — reproduction seeded-mutation tests verify changed inherited parameters. |
| 17 | Fixed lifetime parameters | Satisfied — foraging long-run/controller checks and reproduction tests preserve parent parameters. |
| 18 | Shared fixed feedforward network and capabilities | Satisfied — [controller mathematics](../src/controller.ts), configuration/core; [worked neural tests](../test/controller.test.ts). |
| 19 | Exhaustion death | Satisfied — foraging metabolism and movement-exhaustion tests; no age/random death. |
| 20 | Extinction retained without rescue | Satisfied — terminal-extinction foraging tests, [measurement tests](../test/measurements.test.ts) and browser extinction checks. |
| 21 | Limits/failures separate from ecology | Satisfied — reproduction ceiling tests, headless outcome/failure tests, visible browser interruption tests. |
| 22 | Ancestry and depth across overlapping generations | Satisfied — reproduction ancestry test and [inspection tests](../test/inspection.test.ts). |
| 23 | Select and inspect weights and biases | Satisfied — inspection API; world browser selected-brain test exposes parameters. |
| 24 | Inspect live activations | Satisfied — inspection neural computation test, controller activation fixture and browser activation/death-clearing checks. |
| 25 | Movement trails | Satisfied — inspection bounded live/dead trail tests; browser selected trail checks. |
| 26 | Population behavioural measurements | Satisfied — [measurements](../src/measurements.ts), measurement denominator/cadence tests; browser trend/download parity. |
| 27 | Preserve unchanged initial controllers | Satisfied — reproduction initial-controller detachment/retention test and matched evaluation provenance tests. |
| 28 | Retain sampled descendants | Satisfied — inspection tests verify copied provenance, source death, oldest-first retention and sampling without ecological interference. |
| 29 | Independent matched trials on unseen seeds | Satisfied — [evaluation](../src/evaluation.ts); tests verify matched initialization, excluded source/duplicate seeds and independent ecological randomness. |
| 30 | Isolated fixed-horizon evaluations without reproduction | Satisfied — evaluation tests verify single-organism worlds, zero births above threshold and exact terminal playback horizon. |
| 31 | Survival, food acquisition and expenditure | Satisfied — evaluation tests verify energy units, early-death censoring, affordable costs and no post-death credit. |
| 32 | Competition/reproduction separate from individual trials | Satisfied — measurement definitions, separate ecological/trial outputs in [saved comparisons](saved-comparisons.md); [saved-comparison tests](../test/saved-comparison.test.ts). |
| 33 | Repeated independent evolutionary histories | Satisfied — [batch implementation](../src/batch.ts), [batch tests](../test/batch.test.ts) verify identities, seeds and per-run outcomes. |
| 34 | Evaluation excluded from parent selection | Satisfied — evaluation non-interference tests compare complete future ecology/randomness to unevaluated controls. |
| 35 | Side-by-side baseline/descendant comparison | Satisfied — [comparison view](../src/comparison-view.ts), [evaluation browser test](../test/browser/evaluation.spec.ts) covers synchronized playback and export. |
| 36 | Full-state checkpoints and continuation | Satisfied — [restore/checkpoint core](../src/experiment.ts), [validation](../src/checkpoint.ts), [checkpoint tests](../test/checkpoint.test.ts), [browser save/load tests](../test/browser/checkpoint.spec.ts), CLI continuation tests. |
| 37 | Recorded intervention branches preserving originals | Satisfied — `branchExperiment`, [intervention tests](../test/intervention.test.ts), [browser history tests](../test/browser/intervention.spec.ts) and CLI branch/resume tests. |
| 38 | Version/configuration/random state/intervention timing | Satisfied — checkpoint and branch records; checkpoint/intervention tests verify preservation, independent replay and invalid-provenance rejection. |
| 39 | Separate throughput, memory and rendering benchmarks | Satisfied — [benchmark methods and results](benchmarks.md), [raw optimized report](../benchmarks/optimized/report.json), [sustained-load invariant test](../test/benchmark.test.ts). Paced-browser real time remains unmet, as documented below. |
| 40 | No improvement remains a valid result | Satisfied — evaluation identical-controller null test, batch zero/negative/opposing outcomes, saved comparisons, and [mixed Learning Dynamics pilot](../experiments/learning-dynamics-pilot/README.md). No improvement threshold is required. |

## Implementation decisions

All implementation decisions in the parent issue were reviewed separately from
the user stories.

| Decision | Assessment and evidence |
| --- | --- |
| Initial repository context | Historical premise confirmed: earliest commit initialized the repository; application/test implementation follows in the issue #2 movement commit `7a05001`. A new stack/harness was appropriate; no root glossary or ADR collection currently exists. |
| Architecture | Satisfied — rendering-independent core, dedicated simulation worker, shared headless/browser behaviour; no GPU or remote simulation dependency. |
| Public testing boundary | Satisfied — `createExperiment` with advance/observe/inspect/sample/compare/checkpoint plus restore/branch at the shared experiment module; worker protocol is the browser integration seam. |
| Time and randomness | Satisfied — explicit seeded PRNG, fixed integer ticks, isolated trial worlds, version/configuration retained; replay limits documented and tested. |
| World | Satisfied — continuous wrapped coordinates and wrapped sensing; foraging/controller tests cover multiple crossings and local distances. No physical blocking/combat. |
| Sensing | Satisfied — sector food, density, energy and movement inputs with documented normalized ranges and equal capabilities. |
| Controller | Satisfied — shared feedforward tanh network, configurable dimensions per run, inherited weights/biases fixed per lifetime; throttle/turn encoding documented. |
| Energy and resources | Satisfied — shared seeded patches, bounded replenishment, energy costs, overflow and reproduction ledger; conservation tests. |
| Reproduction | Satisfied — automatic threshold, asexual inheritance, nearby placement, explicit cost/transfer, configurable uniform mutation; no mating, crossover or externally scored selection. |
| Mortality | Satisfied — exhaustion only; no maximum age, random mortality or automatic rescue; terminal extinction preserved. |
| Limits | Satisfied — explicit `population-limit` with pending parent IDs, no partial birth batch/culling, distinct software failures. |
| Ancestry | Satisfied — stable IDs, parent links, overlapping depth, preserved founders and sampled descendants. |
| Observation | Satisfied — parameters, live computation, trails, ancestry, behavioural trends and paired playback; no adaptation claim from weight drift. |
| Primary evaluation | Satisfied — separate matched unseen worlds, equal energy/initialization, fixed horizon, disabled reproduction, actual early-death metrics; ecosystem unchanged. |
| Interpretation | Satisfied — multiple trials and independent runs; recorded sampling/baseline policies; competition separated; nulls/exclusions retained. Single favourable trials are not evidence of consistent evolution. |
| Configuration | Satisfied — validated numerical defaults/effective values in core; explicit horizons/repetition in evaluation/batch/research protocols. Architecture is fixed within each run. |
| Later checkpoints and branches | Satisfied — full-state restoration, original-preserving interventions, changes/ticks retained; save/restore/branch tests pass. |
| Performance | Satisfied as a measurement requirement — hardware/configuration and separate throughput/memory/UI reports exist. Roughly 500 organisms is a benchmarked target, not a guarantee of paced real-time execution. |
| Delivery order | Satisfied — Git history places movement, energy, reproduction, observation, evaluation and benchmarks before checkpoint commit `5d8b341` and branch commit `6a75551`; full browser scope is present. |

## Testing decisions

| Required verification | Assessment and evidence |
| --- | --- |
| Approved seams and minimal harness | Satisfied — Node built-in tests primarily exercise the public experiment API; Playwright covers browser integration; focused controller/wrapping tests cover mathematics. |
| Observable contracts over implementation details | Satisfied for the scientific acceptance checks — assertions compare state, energy, metrics, replay and user behaviour; internal mathematical fixtures have the explicitly permitted scope. |
| Determinism and evaluation isolation | Satisfied — experiment cadence tests, exact same-Chromium replay, Node/Chromium tolerance check in world browser test, evaluation future-ecology comparisons. |
| Ecological invariants | Satisfied — foraging/reproduction tests cover shared food, replenishment, costs, wrapping, sensing, death and conserving births. |
| Evolution | Satisfied — reproduction/inspection tests cover inherited mutation, fixed parent parameters, ancestry and unchanged founders. No improved strategy is required. |
| Measurement and evaluation | Satisfied — matched seeds/conditions, disabled reproduction, horizon/death metrics, retained controllers, non-interference and independent batch identities. |
| Outcomes | Satisfied — extinction, computational ceilings/pending births and software failures remain distinct in core/CLI/browser tests. |
| Browser adapter | Satisfied — pause/resume, selected brain, activations, ancestry/trails, trends/download parity, side-by-side playback, worker separation and responsiveness indicators. |
| Later checkpoint phase | Satisfied — JSON restore followed by advancement equals uninterrupted execution; interventions preserve the original and replay independently; browser and CLI tests pass. |
| Performance | Satisfied — recorded sustained 500-organism scenario, hardware, separated instruments and memory retention; no noisy CI speed threshold is used as laptop evidence. |
| Prior art and harness choice | Satisfied — smallest shared Node/TypeScript test harness and focused Playwright integration; Python tooling tests use the standard library. |

The exclusions remain respected: no GPU requirement, remote simulation,
multiplayer, gameplay control, biological realism, predation/combat, mating,
crossover, collision blocking, lifetime learning, recurrent memory, evolving
morphology/sensors/topology, weight ablation, random/age mortality, population
rescue, external fitness parent selection or guaranteed improvement was added.
Checkpoints and interventions were deferred until after the foundation, then
implemented as the required later phase.

## Scientific and performance qualifications

The recorded sustained-load scenario on an Intel Core i7-1255U keeps 500
organisms alive by changing default energy settings. Median Node whole-window
throughput was 62.1 ticks/s, unpaced Chromium worker throughput 95.1 ticks/s,
and paced application progress 43.8 ticks/s against nominal 60 ticks/s.
Thus the paced browser real-time aspiration is **not satisfied** at that load,
although the measurement/reporting criterion is satisfied. Larger load probes
also miss real time. Memory samples are neither peaks nor proofs of bounded
memory for reproducing/long-running populations. See [full benchmark limits](benchmarks.md).

Replay requires the recorded simulation version and supported engine/platform
conditions; cross-platform bitwise identity is not promised. Batch samples are
age-biased single descendants against one founder; Learning Dynamics uses a
separate representative-sampling protocol. Branches share ancestry. Isolated
foraging is not competitive fitness; related mutation rows/trial environments
are not independent evolutionary histories. The pilot does not establish a
new learning algorithm. README retains these limitations alongside the capabilities.

## Read only security review

Scope: all 98 initially tracked working-tree files and all 225 unique historical
blobs from trees of all 29 commits reachable through local Git refs
(`git rev-list --all`). Historical names/deletions, workflow permissions,
browser import/rendering paths, HTML report escaping and local CLI/agent process
boundaries were reviewed. This covers locally available history; remote-only,
unreachable/pruned objects and untracked files are outside scope.

The content scan checked private-key blocks, common GitHub/provider tokens,
AWS access-key identifiers, credential-bearing HTTP URLs and quoted
secret/password/token assignments; filenames were checked for credential,
environment and private-key stores. It emitted categories and file paths only.
**No credential-like matches or sensitive filenames were found.**
Pattern scanning and targeted code inspection do not prove that all possible
secret encodings or vulnerabilities are absent. No dependency vulnerability
database audit or penetration test was performed.

| Finding | Paths | Assessment |
| --- | --- | --- |
| Local absolute working-directory metadata | `experiments/learning-dynamics-pilot/results.json`; `experiments/learning-dynamics-pilot/report.html` | Privacy concern: existing research provenance contains local machine directory paths. No path values or secret values are reproduced here. Decide whether this metadata is acceptable for publication; artifacts were left unchanged. |
| Imported JSON and generated HTML | `src/checkpoint.ts`, `src/saved-comparison.ts`, `src/saved-report.ts`, `src/batch-report.ts`, `src/learning-report.ts` | Validation rejects unsupported/inconsistent records; report strings/JSON are escaped. No executable-secret or unescaped-provenance finding identified in reviewed paths. Large/deep records can still exhaust resources, as documented; validation is not authentication. |
| CI deployment authority | `.github/workflows/ci.yml` | Default contents permission is read-only; Pages/OIDC writes are confined to deployment after successful main push tests. Third-party actions use version tags rather than immutable SHAs, leaving a conventional supply-chain hardening opportunity. |
| Agent execution and logs | `scripts/run_agent.py`, `docs/agent-runner.md` | Explicit execute mode launches a local coding session and can create a local commit; retained logs may include issue/source text. Existing docs describe those boundaries. The runner was not executed during release preparation. |

No source, history, dependency, report artifact or security configuration was
changed as part of this security review. No credentials were printed, rotated
or removed and no history rewrite was attempted.

## Remaining release decisions

- Review the two pilot artifacts' local-directory metadata before publication.
- Retain the documented paced-browser real-time shortfall as a release limitation.
- Review these documentation edits. Publication, license selection and release
  Git operations remain outside this task; no release tag or package-version
  change has been made.
