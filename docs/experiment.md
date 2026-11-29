# Neural experiments, simulation version 0.5.0

The public interface in `src/experiment.ts` creates a seeded run, advances explicit ticks and returns detached observable state. Scientific state contains simulation version, seed, effective configuration, tick, random state and organisms (stable sequential IDs, position, heading, movement, energy, current local observations and controller parameters), food patches, cumulative energy totals, death and birth counts, retained ancestry and initial controllers, and ecological or computational outcome. There is no rendering dependency. Observation run records remain exports; complete checkpoints support restoration as described below.

## Configuration

All values must be finite numbers; unknown keys fail. Values are positive except foodReplenishmentRate, consumptionRate, metabolismRate, movementCost, offspringRadius, mutationProbability and mutationAmplitude, which may be zero to disable those processes. Population, hiddenUnits, foodPatchCount, foodSectorCount, populationCeiling, measurementIntervalTicks and all retention limits must be integers. All numerical values have an upper bound of 1e9, with tighter bounds below. JSON overrides apply equally to browser and CLI. These software bounds prevent unsupported arithmetic or dimensions; they do not represent ecological limits.

| Key | Default | Meaning and supported upper bound |
| --- | --- | --- |
| trailLength | 120 | Latest tick positions per living organism and retained dead trail, including birth/initial position; integer at most 10000 |
| deadTrailRetention | 64 | Latest deaths whose trails remain inspectable; integer at most 10000 |
| sampleRetention | 64 | Maximum saved descendant samples per run, evict oldest first; integer at most 10000 |
| width | 1000 | World width in world units; at most 1e9 |
| height | 700 | World height in world units; at most 1e9 |
| population | 500 | Initial organisms; at most 100000 |
| tickSeconds | 1/60 | Simulated seconds per tick; at most 1 |
| hiddenUnits | 6 | Shared hidden layer size; at most 256 |
| initialParameterRange | 1 | Uniform weight/bias sampling in [-range, range); at most 100 |
| maxSpeed | 40 | World units per simulated second; at most 1e6 |
| maxTurnRate | pi | Radians per simulated second; at most 1e6 |
| foodPatchCount | 30 | Fixed resource reservoirs, integer at most 10000 |
| foodPatchCapacity | 100 | Maximum energy units per patch; starts full |
| foodReplenishmentRate | 2 | Energy units per patch per simulated second, may be zero |
| consumptionRadius | 10 | Maximum wrapped distance to a patch center for eating, world units |
| consumptionRate | 20 | Maximum food energy consumed per organism per simulated second, across all patches; may be zero |
| initialEnergy | 50 | Initial energy units per organism, must not exceed maxEnergy |
| maxEnergy | 100 | Organism energy storage capacity, energy units |
| metabolismRate | 1 | Energy units per organism per simulated second; may be zero |
| movementCost | 0.05 | Energy units per world unit traveled; may be zero |
| sensorRange | 80 | Local wrapped sensing radius in world units, exclusive boundary |
| foodSectorCount | 4 | Equal angular food sectors, integer at most 64 |
| densityScale | 10 | Nearby organism count producing saturated density input |
| reproductionThreshold | 90 | Energy required after feeding to reproduce; values above maxEnergy disable reproduction |
| reproductionCost | 10 | Energy units dissipated per birth; positive and strictly less than reproductionThreshold |
| offspringEnergyFraction | 0.5 | Fraction of energy remaining after the cost transferred to child; strictly between 0 and 1 |
| offspringRadius | 5 | Maximum displacement from parent in world units; may be zero |
| mutationProbability | 0.1 | Independent probability per inherited weight or bias, in [0,1] |
| mutationAmplitude | 0.1 | Additive uniform mutation in [-amplitude, amplitude); may be zero |
| measurementIntervalTicks | 60 | Retain trend points every this many simulated ticks; positive integer at most 1e9; tick 0 and terminal outcomes are always retained |
| populationCeiling | 10000 | Computational guard, integer from initial population to 100000 |

Seed must be an unsigned 32-bit integer, including zero. Each advancement and the total tick count must be nonnegative safe integers. Resource use includes population × hiddenUnits × (foodSectorCount + 4) and local density sensing with a wrapped spatial index (worst case all pairs); permitted configurations are not promises of available memory or performance.

## Randomness and controller

Explicit Mulberry32 randomness uses unsigned 32-bit integer operations. Initialization visits organism IDs in ascending order, sampling uniform x, y, heading in [0, 2pi), then each controller's input weights, hidden biases, output weights and output biases. Speed and turn rate start at zero, energy at initialEnergy. It then samples food patch centers uniformly across the world in patch-ID order. Patches are stationary point reservoirs with a consumptionRadius neighborhood, rather than individual food particles. Their locations vary by seed. Reproduction consumes the same seeded stream during advancement as described below. Current random state is retained in observations. Parameters stay fixed throughout each lifetime.

The shared architecture is (foodSectorCount + 4) → hiddenUnits → 2, fully connected, with tanh at both layers including biases (default 8 → 6 → 2). Inputs are ordered as food sectors, density, energy, speed, turn rate:

- Food sectors in [0,1]: strongest patch signal in each sector, `(1 - wrappedDistance / sensorRange) × patchEnergy / foodPatchCapacity`. Empty or out-of-range patches contribute zero. Sector 0 faces forward, sectors increase counterclockwise in world coordinates (clockwise on the canvas because y points down); each spans 2pi/foodSectorCount and is centered at index × 2pi/foodSectorCount. No signal is summed beyond one.
- Density in [0,1]: other living organisms strictly within sensorRange, divided by densityScale and clamped to one. Self is excluded. Sensor capabilities are identical for every organism.
- Energy in [0,1]: current energy / maxEnergy.
- Speed in [0,1]: previous actual speed / maxSpeed.
- Turn rate in [-1,1]: previous turnRate / maxTurnRate.

These are local, body-relative controller inputs with no absolute position or map. Observable scientific state separately retains coordinates for rendering and analysis. `organism.observations` describes its current state; each tick senses a common world snapshot before movement, so organisms cannot see others partially updated. Outputs in [-1,1] encode throttle and turning: desired speed = (output0 + 1)/2 × maxSpeed; turnRate = output1 × maxTurnRate.

## Food, energy and tick order

1. Replenish each patch by min(capacity - current energy, foodReplenishmentRate × tickSeconds). Rates never depend on population, starvation or mortality. Full patches receive zero; unapplied potential replenishment is not created energy.
2. Sense all organisms, then evaluate fixed controllers. Pay metabolism first, limited to available energy. Limit travel distance to the remaining energy / movementCost when movementCost is positive; charge actual distance × movementCost, limited to available energy. When movementCost is zero, desired travel is free. Turning has no separate cost. Update heading by turnRate × tickSeconds modulo 2pi, then move along the new heading. Coordinates use positive modulo, including multiple crossings. Organisms pass through each other without blocking.
3. Remove organisms with zero energy, recording cumulative deaths. They cannot eat after exhausting energy; there is no age limit or random mortality.
4. Survivors consume shared patch energy at their final positions, up to consumptionRate × tickSeconds across all patches within consumptionRadius (inclusive). Resolve contention in ascending organism-ID then patch-ID order. This explicit deterministic priority can favor lower IDs in direct competition. Stored energy is capped at maxEnergy; consumed surplus is recorded as discarded energy. Consumption counts energy removed from food, including discarded surplus.
5. Increment the tick. Every survivor at or above reproductionThreshold is eligible for one asexual birth, in ascending ID order. Descendants first act and reproduce on the next tick. Charge reproductionCost, then transfer offspringEnergyFraction of the remaining energy to the child; the parent keeps the rest. Neither gets an additional endowment. No neural action, mating, crossover, evaluation score or lifetime learning affects parent selection.
6. If no organisms remain, record outcome `extinct`; further advancement leaves all scientific state, including food and tick, unchanged. No automatic reseeding occurs. `advance(ticks)` returns `running`, `extinct` or `population-limit`; observations retain the same outcome. The worker stops its advancement timer and shows Extinct; headless measurements distinguish requestedTicks from actual ticks completed.

Wrapped displacements lie in [-extent/2, extent/2); exact antipodal ties choose the negative direction. Sensing and consumption use the same shortest toroidal distance, even when ranges exceed world dimensions (each organism/patch is counted once). Actual travel distance, including multiple wraps, determines movement energy rather than shortest endpoint distance.

All energy totals use energy units. `initialOrganisms` and `initialFood` are initial endowments; `replenished`, `foodConsumed`, `movement`, `metabolism`, `reproduction` and `discarded` are cumulative; `living` and `food` are current stores. Within floating-point tolerance:

```
initialOrganisms + initialFood + replenished = living + food + movement + metabolism + reproduction + discarded
initialFood + replenished = food + foodConsumed
```

Death leaves no residual energy. Reproduction cost is cumulative dissipated energy, not food consumption or discarded capacity overflow.

## Inheritance, ancestry and population interruption

Each birth samples an angle uniformly in [0, 2pi), then radius = sqrt(U) × offspringRadius, giving uniform placement within a disk. Apply positive modulo in each world dimension, even if the radius spans multiple wraps. The child starts with an independently sampled uniform heading in [0, 2pi), zero speed and turn rate, and its transferred energy. Only controller weights and biases are inherited genetic parameters. Sensor dimensions, architecture, maximum speed/turn rate and all physical capabilities come from shared immutable run configuration.

Copy parameters in input-weight row order, hidden biases, output-weight row order, then output biases. For every parameter sample a uniform probability draw; if it is below mutationProbability, sample one independent additive uniform perturbation in [-mutationAmplitude, mutationAmplitude). No clamping is applied. The original parent controller is never edited, and each offspring controller remains fixed for its lifetime. Position draws, then the heading draw, precede mutation draws. The same seed, effective configuration and tick sequence reproduce inheritance independently of observation cadence.

IDs increase monotonically and are never reused. Each organism exposes parentId (null for founders), depth (founders 0, child = parent + 1) and birthTick (founders 0). The retained ancestry array includes dead ancestors. initialControllers contains detached founder-ID/controller records preserved internally throughout the run, including extinction. Mutating an observed record cannot modify these baselines or live controllers. Generations overlap; birth count is not a synchronized generation counter. Descendant controllers can be retained with sampleController(id); matched evaluation uses `compareControllers(protocol)`; see [evaluation protocols](evaluation.md).

The ceiling is a computational guard, not a selection rule. At initialization, a population already equal to the ceiling interrupts at tick 0. After feeding, preflight the entire eligible birth batch. If it would exceed populationCeiling, retain the completed movement/feeding tick, pause before any birth, energy transfer or reproduction random draws, and expose every eligible parent ID in interruption.pendingParentIds. No parent gets priority for remaining slots. These are explicitly pending births in an interrupted run, not ecological reproductive failures. If the complete batch fits, apply all births; reaching the ceiling then pauses with no pending births. No organism is culled. The retained tick is coherent but its reproduction phase is pending when pendingParentIds is nonempty; it must not be interpreted as a completed ecological run. Further advance calls preserve state exactly. Increasing the ceiling or resuming an interrupted record is outside this slice; start a new run with a larger ceiling.

The public outcome is population-limit with interruption.reason = population-ceiling. Browser status visibly reports the computational interruption and pending birth count and disables resume; births, population and selected ancestry remain available. Headless output preserves the same state and actual tick count even when fewer ticks than requested complete. Extinction remains extinct. Configuration rejected by the simulation core or execution exceptions are software failures: browser reports Software failure with an error; headless writes a JSON software-failure diagnostic to stderr and exits nonzero. Malformed JSON or a non-object submitted in the browser form is rejected locally with a validation message before a create request is sent; the existing run continues. Browser downloads after a worker failure identify software-failure at the record level while retaining the last valid observed scientific state, when available. Survival or improvement in foraging is not a software acceptance requirement. The browser colors food by remaining energy, colors organisms by energy fraction, reports stores/expenditures/deaths/births and allows selection by ID or canvas click; selected deaths remain visible. Run records and headless output retain all current observations and totals, effective configuration and simulation version. These observation records remain exports; use the complete checkpoint API below for restoration.

## Inspection, trails and sampled controllers

`createExperiment({ seed, config?, runId? })` returns `inspect(id)` and `sampleController(id)` alongside `advance()` and `observe()`. `inspect` returns a detached record for a known living or dead organism, or null for an unknown ID. It exposes ancestry, status, current living organism (including energy, movement, weights and biases), labeled normalized inputs, hidden tanh activations, labeled throttle/turning outputs and tick positions. A dead organism has null organism/neural fields: its last activations are never presented as live. Ancestry remains available after death even if its trail has been evicted.

Inspection evaluates the controller against **current snapshot observations**, labeled with the current tick. These describe the controller response to the displayed snapshot. They are neither a record of the previous action nor a prediction of the next tick, which replenishes food before sensing. Applied speed and turn rate are shown separately. Hidden units are numbered; incoming weights are labeled by sensor, output weights by hidden unit, and each neuron has a bias. The pure forward pass is shared with advancement. Observation/inspection does not update scientific state or consume randomness.

Trails record initial/birth positions and one position after each movement phase, including the death position, independently of rendering and inspection frequency. Each trail keeps the latest trailLength positions. All living organisms have a trail; only the latest deadTrailRetention deaths retain theirs. Extinction/interruption does not add duplicate positions. Wrapped edge crossings are drawn as disconnected segments to avoid a spurious line through the world; per-tick points cannot reconstruct multiple wraps within a tick. Trail point bounds are `(living population + deadTrailRetention) × trailLength`. Ancestry and initial controllers retain the existing complete lineage/baseline policy; no per-tick neural history or dead controller archive is added. Trails are available through inspect(), not duplicated into every population snapshot/download.

Sampling explicitly retains a **living descendant** (depth > 0); founders already have initialControllers. Unknown, dead or founder IDs fail without advancing the world. A sample contains a monotonically increasing sampleId, source ID/parent/depth/birthTick, sampling tick, runId, seed, simulationVersion, full effective configuration and a copied controller. observe().samples returns the retained records, oldest first; at sampleRetention the oldest is evicted. Returned samples, inspected controllers and observed sample records are detached: editing them or advancing/killing their source cannot modify saved controllers. Sampling consumes no random draws and changes only the saved-sample collection/counter. Repeated samples of the same source are allowed; sampling is an explicit experimenter choice, not evidence of superior behaviour or a random population sample.

runId defaults to a deterministic replay identity made from simulation version, seed and canonical effective configuration. Identical replay recipes share this identity. Callers running independent executions can supply a distinct nonempty runId (at most 4096 characters); record it with the samples. runId is metadata and never affects scientific randomness. Browser downloads preserve samples and their provenance for later offline inspection/comparison. In-memory samples survive source death and extinction but reset with a new experiment; download before leaving the page or starting a new run. These records alone are exports; complete checkpoints also retain private continuation state. Matched trial reports are exported alongside them.

The browser supports selection by ID or canvas click, shows the selected trail and lineage depth, and clears live panels while changing selection or following death/failure. Retained samples have a separate selector and provenance/parameter display; selection cannot change their contents. New retention settings are validated positive integers and retained in effective configuration. Version 0.4.0 adds these observation and sampling contracts; the ecological equations and seeded random sequence remain unchanged.

## Execution and replay

The worker advances one complete tick per independent timer callback. Timer delays slow wall-clock progress; they never change tick duration or skip scientific ticks. There is no wall-clock catch-up. Observation is scheduled every 200 ms and the main thread renders its latest snapshot on requestAnimationFrame. Pausing stops advancement; resuming continues the same state. Rendering can lag observation; it cannot affect the world. Background-tab timer throttling affects throughput only.

Equivalent version, seed, effective configuration and total advancement produce equal state in the same supported JavaScript engine conditions, regardless of advancement batching or observation cadence. Tests check exact Chromium worker/main-thread replay and compare Node/Chromium movement to nine decimal places in the recorded environment. Math.tanh/sin/cos can differ between engines, platforms or versions: cross-platform bitwise replay is not promised. Retain the execution environment alongside run records. Software changes affecting scientific behavior require a simulation version change.

## Measurements

Headless throughput is explicit ticks / elapsed wall seconds around advancement only (excluding setup, state copying and serialization). Heap used is sampled after observation, without forced GC. Environment includes Node version, OS, architecture, CPU model and logical CPU count. These are process samples, not peak memory or a formal benchmark.

Browser ticks/second is worker advancement over approximately one-second wall intervals, including pacing; it is not maximum throughput. Frame p95 is the 95th percentile of the latest 600 requestAnimationFrame intervals, including canvas drawing, snapshot handling and scheduler delays. Maximum timer delay is the largest excess delay of a 100 ms UI-thread heartbeat since experiment start. These describe responsiveness separately from throughput. The optional main-thread JS heap indicator excludes reliable worker/process memory accounting; unsupported browsers report unavailable. Run records retain metrics, user agent, logical CPU count, viewport and pixel ratio; record hardware manually for comparisons.

Worker pacing (tickSeconds), observation interval (200 ms), frame-history length (600) and heartbeat interval (100 ms) serve different purposes. The latter three are adapter measurement/display constants, not scientific parameters and do not influence effective run configuration. Timing measurements are early signals without pass/fail thresholds. Tests check controls and replay, not claimed laptop speed or evolved improvement.


## Ecological and behavioural reports (measurement schema 1)

`observe().measurements` is shared unchanged by browser run records and headless JSON under `state.measurements`. It contains `schemaVersion`, `individuals` (stable organism-ID records), `current` (the exact observed tick), and `history` (tick 0, each multiple of `measurementIntervalTicks`, and any terminal outcome, without duplicate ticks). Observation never appends history. Browser trends additionally show `current` when it falls between scheduled samples. Samples are cumulative from initialization to their tick, rather than rolling windows or averages across samples. Seconds are `tick × tickSeconds`, independent of wall time. No interpolation constitutes a measurement: chart lines only connect retained points. The effective sampling interval is validated and retained in `state.config` with seed and simulation version. Schema version tracks measurement definitions. Simulation version 0.4.0 includes organism inspection and sampling; ecological measurements do not change world dynamics or randomness.

| Measurement | Unit, denominator and inclusion policy |
| --- | --- |
| ecosystem.population / births / deaths | Living organism count at the sample / cumulative completed births / cumulative exhaustion deaths |
| survival.founderSurvivalFraction | Living founders divided by configured initial population; descendants never increase founder survival |
| survival.meanObservedLifetimeSeconds | Mean actual observed lifetime over **all organisms born so far**, founders and offspring, alive and dead. Living individuals are right-censored at the observed tick; this is not estimated life expectancy or a survival probability |
| foraging.meanFoodAcquired | Mean cumulative food energy removed from patches per organism born, including discarded intake |
| foraging.meanFoodRetained | Mean cumulative food energy actually stored per organism born, excluding overflow discarded at maxEnergy |
| foraging.meanEnergySpent | Mean cumulative movement + metabolism energy units per organism born. Reproduction costs and transferred offspring energy are excluded; ecosystem reproduction expenditure remains in state.energy.reproduction |
| ecosystem.birthsPerOrganism | Completed births divided by all organisms born so far, including dead organisms and newborns with no opportunity yet to reproduce |
| ecosystem.reproducingFraction | Number of organisms with at least one completed offspring divided by all born so far; dead parents remain included |
| ecosystem.meanLivingDepth | Arithmetic mean parent-child link depth among living organisms only; null at extinction, rather than zero |
| ecosystem.maxDepthEver | Maximum parent-child link depth among all born, including dead ancestors; founders have depth zero |

Individual records retain cumulative `foodAcquired`, `foodRetained`, `movement`, `metabolism` (energy units), completed `offspring` (count), `observedTicks` (number of ticks actually participating in movement/metabolism), and `deathTick` (null while alive). A newborn starts with zero observed ticks at its birth tick, since it does not forage until the next tick. The exhaustion tick is included as a full fixed tick; no fractional death time is inferred. Records freeze at death, so early deaths are never silently removed from means or treated as survivors for the requested run duration. Zero-age newborns are included in all-born denominators. These descriptive means depend on birth cohorts and shared food competition; they are not independent, reproduction-disabled evaluation trials. Selected-organism foraging records remain visible after a selected death.

Extinction is preserved as `extinct`, with zero population, zero founder survival, null living depth, and frozen individual records. A `population-limit` sample is a computational interruption, even if some births have completed. `state.interruption.pendingParentIds` identifies births not applied when a whole batch could not fit; pending births do not enter offspring counts or reproductive success. Tick-0 ceiling interruptions retain just the initial terminal point. Repeated advancement after either outcome does not add observations. A running report stopped at its requested CLI tick or paused in the browser is a partial observation, not an extinction or a claim that every individual survived a full trial.

Software failures are flagged separately at the report level. Headless success records include `outcome`, while failure diagnostics go to stderr, exit nonzero and include attempted seed/configuration/version and the last successfully observed state when available. The headless adapter observes before and after its advancement batch, so a failed batch may retain only tick 0; it does not claim the batch completed. Browser failure downloads preserve the last valid worker snapshot and record the attempted run's seed/config separately in `attemptedRun` (which may differ from the retained state after a rejected new configuration). Charts after failure describe that last valid state only. Failures before any valid state may have no scientific measurements. No failure diagnostic supplies an effective configuration for a run that never passed validation.

History and individual records are retained for the whole run without silent truncation. Memory and report size grow with sample count and number ever born; choose a larger measurementIntervalTicks for long runs. Sampling does not consume random draws, change selection, or alter ecological tick transitions. The tests compare different sample intervals and observation/advancement schedules against identical world states and verify controlled food, death, reproduction and interruption scenarios. Browser checks exercise charts, selected metrics, narrow layouts and record parity; scientific assertions remain at the experiment boundary.

Population size, reproductive success and evolutionary depth describe ecosystem dynamics. Individual foraging metrics describe observed lifetimes in that ecosystem. Neither population growth nor neural weight drift alone demonstrates behavioural improvement; independent matched baseline/descendant evaluation is reported separately through `compareControllers`, as described in [evaluation protocols](evaluation.md). No improvement is required for acceptance.

Version 0.5.0 adds matched evaluation protocols and reports without changing ecological tick equations or the seeded ecological random sequence.


## Complete experiment checkpoints (format 1)

`run.checkpoint()` returns a detached, JSON-serializable `ExperimentCheckpoint`. `restoreExperiment(checkpoint: unknown)` validates it and returns an independent experiment with the same `runId`; neither restoration nor subsequent advancement mutates the input. Use `JSON.stringify`/`JSON.parse` for files. This is continuation of one history, not an intervention or new branch. No ecological equations, controller architecture, research analysis, or random draws change; simulation version remains 0.5.0.

Format 1 retains the complete observed `state` (effective configuration, simulation version, seed, current Mulberry32 state, world, energy accounting, tick/outcome/interruption, all ancestry, founder controllers, retained samples and their provenance, individual measurements and full measurement history), plus `nextId`, `nextSampleId`, all retained `trails` as ID/point pairs, and `deadTrailIds` in eviction order. The sampling counter survives sample eviction. Dead controller archives, past comparison reports, Learning Dynamics analysis/orchestration state, display selections and wall-clock performance measurements are not simulation continuation state; the Learning Dynamics research APIs and their existing results remain unchanged. A research recording cannot be resumed from an ecological checkpoint as though its separate archive had been saved.

Only format 1 and the exact recorded simulation version are accepted. Restoration requires every effective configuration key, finite valid parameters, configured controller dimensions and coherent identities, ancestry, lifetimes, samples, history, resource bounds, interruption and trail retention. Derived observations/current measurements must match the saved state. Energy validation allows relative error 1e-9 (scale at least one) for accumulated floating-point sums; this is solely a file validation tolerance and never rounds or alters restored values. Invalid files raise `Invalid checkpoint: ...`; no configuration defaults, schema migrations or changed scientific conditions are silently applied. Validation is not a cryptographic authenticity check and cannot prove that a deliberately rewritten, internally consistent history is genuine.

Exact continuation is supported with the same simulation version and JavaScript engine/platform conditions. Record the runtime/OS with experimental artifacts; Node and browser engines can differ in transcendental functions. No cross-version/platform bitwise replay is promised. Population-limit and extinct checkpoints preserve their terminal state: loading does not apply pending births, change the ceiling or reseed extinction. Retention and measurement intervals stay exactly as configured. File size grows with retained ancestry and measurements; loading is synchronous in the simulation worker/core, not in rendering.

In the browser, **Save checkpoint** downloads the worker's complete state at a tick boundary, including when the run is active. **Load checkpoint** opens a local JSON file and restores it paused; **Resume** continues a running ecological outcome. Invalid input leaves the existing experiment and pause/running status intact and displays a checkpoint error. No remote storage is involved. Run-record downloads remain observational reports, with their own environment and comparison data.

Headless examples:

```sh
npm run headless -- --seed 42 --ticks 600 --save-checkpoint checkpoint-600.json --output record-600.json
npm run headless -- --load-checkpoint checkpoint-600.json --ticks 400 --save-checkpoint checkpoint-1000.json --output record-1000.json
```

`--ticks` is additional advancement after loading (default 600); report `measurements.ticks` is the total scientific tick, `advancedTicks` counts actual ticks advanced by this invocation, and throughput uses only those additional ticks. `--load-checkpoint` cannot be combined with `--seed`, `--config` or `--batch`; saving is single-run only. Use distinct paths for inputs and outputs to preserve the original checkpoint. Failures use the existing nonzero software-failure diagnostic, retaining the last valid state when available. The public API is the shared source of checkpoint behavior for both adapters.

## Recorded intervention branches

`branchExperiment(checkpoint, { runId, changes })` validates and clones a complete checkpoint using the same restoration infrastructure. It returns a paused-by-caller independent experiment without modifying the source file, checkpoint or live experiment. Use distinct, stable `runId` values for control and treatment branches; an empty `changes` object creates a control from exactly the same saved state and random stream. Branch IDs must differ from ancestor IDs; callers organizing sibling branches must also use distinct IDs (the browser enforces this for its current histories).

`state.branch` records the intervention tick, explicit requested values and the complete preserved `parentCheckpoint`. The parent checkpoint is the exact reference and replay source, including its identity, effective configuration, simulation version, seed, random state, controllers, measurements and any earlier branch records. The branch's `state.runId` and `state.config` retain its stable identity and effective conditions. Reproduce by passing that parent checkpoint, recorded changes and branch ID to `branchExperiment`, then advancing the same number of additional ticks. Branch checkpoints retain this provenance across JSON save/restore. This uses format 1 with an optional branch record; existing unbranched format-1 files remain supported. Scientific tick equations and simulation version 0.5.0 are unchanged. Exact replay has the same engine/platform constraints as ordinary checkpoints.

Supported changes use the existing units, ranges and cross-parameter validation documented above: `foodReplenishmentRate`, `consumptionRadius`, `consumptionRate`, `metabolismRate`, `movementCost`, `sensorRange`, `densityScale`, `reproductionThreshold`, `reproductionCost`, `offspringEnergyFraction`, `offspringRadius`, `mutationProbability`, and `mutationAmplitude`. They apply starting with the next tick; current sensing reflects the new conditions immediately. Mutation settings affect future inherited offspring only. Existing lifetime controllers, founder controllers, retained samples and historical measurements are preserved. New samples record branch conditions; inherited samples retain their original identity and configuration. Matched comparisons continue to use the active experiment's effective trial conditions, with original sample provenance retained.

Other changes are rejected explicitly. In particular architecture, world dimensions, tick duration, initial population/resources, physical capabilities, retention, measurement cadence, and computational ceilings cannot be rewritten through this interface. There is no neural weight editing, ablation or lifetime learning. Terminal extinction and population-limit outcomes remain terminal, including on control branches. Branches share evolutionary history and must not be counted as independently seeded evolutionary runs in scientific analysis. Learning Dynamics research APIs and their archive requirements are unchanged.

In the browser, pause at the desired point and choose **Preserve branch point**. Enter a unique **Branch identity** and JSON **Intervention changes**, then **Create branch**. Both empty control changes and treatment changes use that same preserved point until it is replaced. **Experiment history** shows identities, ticks and outcomes; switching pauses execution and **Resume** advances the selected history alone. Source and branches remain in worker memory until a new experiment or checkpoint is loaded or the page closes. Save each history as a checkpoint to retain it beyond that session. The identity panel records the parent, intervention tick, changes and shared history. Invalid interventions leave the active history intact.

Headless commands use the same API:

```sh
# intervention.json: {"runId":"treatment-A","changes":{"metabolismRate":2}}
npm run headless -- --load-checkpoint source.json --intervention intervention.json --ticks 400 --save-checkpoint treatment.json --output treatment-record.json
# control.json: {"runId":"control-A","changes":{}}
npm run headless -- --load-checkpoint source.json --intervention control.json --ticks 400 --save-checkpoint control-checkpoint.json
npm run headless -- --load-checkpoint source.json --ticks 400 --output original-record.json
npm run headless -- --load-checkpoint treatment.json --ticks 100 --output treatment-resumed.json
```

`--intervention` requires `--load-checkpoint` and a JSON branch-options file. Input and output paths must differ. Observation JSON includes outcome, identity, branch record and effective conditions. The preserved full parent states make artifacts self-contained but increase file size with each nested branch; checkpoint loading/validation remains synchronous in the worker/core. They are scientific records, not cryptographic authenticity proofs.
