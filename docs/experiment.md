# Foraging experiment, simulation version 0.2.0

The public interface in `src/experiment.ts` creates a seeded run, advances explicit ticks and returns detached observable state. Scientific state contains simulation version, seed, effective configuration, tick, random state and organisms (stable sequential IDs, position, heading, movement, energy, current local observations and controller parameters), food patches, cumulative energy totals, death count and ecological outcome. There is no rendering dependency. Run records do not yet support restoration.

## Configuration

All values must be finite numbers; unknown keys fail. Values are positive except foodReplenishmentRate, consumptionRate, metabolismRate and movementCost, which may be zero to disable those processes. Population, hiddenUnits, foodPatchCount and foodSectorCount must be integers. All numerical values have an upper bound of 1e9, with tighter bounds below. JSON overrides apply equally to browser and CLI. These software bounds prevent unsupported arithmetic or dimensions; they do not represent ecological limits.

| Key | Default | Meaning and supported upper bound |
| --- | --- | --- |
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

Seed must be an unsigned 32-bit integer, including zero. Each advancement and the total tick count must be nonnegative safe integers. Resource use includes population × hiddenUnits × (foodSectorCount + 4) and local density sensing with a wrapped spatial index (worst case all pairs); permitted configurations are not promises of available memory or performance.

## Randomness and controller

Explicit Mulberry32 randomness uses unsigned 32-bit integer operations. Initialization visits organism IDs in ascending order, sampling uniform x, y, heading in [0, 2pi), then each controller's input weights, hidden biases, output weights and output biases. Speed and turn rate start at zero, energy at initialEnergy. It then samples food patch centers uniformly across the world in patch-ID order. Patches are stationary point reservoirs with a consumptionRadius neighborhood, rather than individual food particles. Their locations vary by seed. No randomness is consumed during advancement. Random state after initialization is retained in observations. Parameters stay fixed throughout each lifetime.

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
5. Increment the tick. If no organisms remain, record outcome `extinct`; further advancement leaves all scientific state, including food and tick, unchanged. No automatic reseeding occurs. `advance(ticks)` returns `running` or `extinct`; observations retain the same outcome. The worker stops its advancement timer and shows Extinct; headless measurements distinguish requestedTicks from actual ticks completed.

Wrapped displacements lie in [-extent/2, extent/2); exact antipodal ties choose the negative direction. Sensing and consumption use the same shortest toroidal distance, even when ranges exceed world dimensions (each organism/patch is counted once). Actual travel distance, including multiple wraps, determines movement energy rather than shortest endpoint distance.

All energy totals use energy units. `initialOrganisms` and `initialFood` are initial endowments; `replenished`, `foodConsumed`, `movement`, `metabolism` and `discarded` are cumulative; `living` and `food` are current stores. Within floating-point tolerance:

```
initialOrganisms + initialFood + replenished = living + food + movement + metabolism + discarded
initialFood + replenished = food + foodConsumed
```

Death leaves no residual energy. Reproduction, inheritance and mutation are outside this slice. Survival or improvement in foraging is not a software acceptance requirement. The browser colors food by remaining energy, colors organisms by energy fraction, reports stores/expenditures/deaths and allows selection by ID or canvas click; selected deaths remain visible. Run records and headless output retain all current observations and totals, effective configuration and simulation version. These are records, not restorable checkpoints.

## Execution and replay

The worker advances one complete tick per independent timer callback. Timer delays slow wall-clock progress; they never change tick duration or skip scientific ticks. There is no wall-clock catch-up. Observation is scheduled every 200 ms and the main thread renders its latest snapshot on requestAnimationFrame. Pausing stops advancement; resuming continues the same state. Rendering can lag observation; it cannot affect the world. Background-tab timer throttling affects throughput only.

Equivalent version, seed, effective configuration and total advancement produce equal state in the same supported JavaScript engine conditions, regardless of advancement batching or observation cadence. Tests check exact Chromium worker/main-thread replay and compare Node/Chromium movement to nine decimal places in the recorded environment. Math.tanh/sin/cos can differ between engines, platforms or versions: cross-platform bitwise replay is not promised. Retain the execution environment alongside run records. Software changes affecting scientific behavior require a simulation version change.

## Measurements

Headless throughput is explicit ticks / elapsed wall seconds around advancement only (excluding setup, state copying and serialization). Heap used is sampled after observation, without forced GC. Environment includes Node version, OS, architecture, CPU model and logical CPU count. These are process samples, not peak memory or a formal benchmark.

Browser ticks/second is worker advancement over approximately one-second wall intervals, including pacing; it is not maximum throughput. Frame p95 is the 95th percentile of the latest 600 requestAnimationFrame intervals, including canvas drawing, snapshot handling and scheduler delays. Maximum timer delay is the largest excess delay of a 100 ms UI-thread heartbeat since experiment start. These describe responsiveness separately from throughput. The optional main-thread JS heap indicator excludes reliable worker/process memory accounting; unsupported browsers report unavailable. Run records retain metrics, user agent, logical CPU count, viewport and pixel ratio; record hardware manually for comparisons.

Worker pacing (tickSeconds), observation interval (200 ms), frame-history length (600) and heartbeat interval (100 ms) serve different purposes. The latter three are adapter measurement/display constants, not scientific parameters and do not influence effective run configuration. Timing measurements are early signals without pass/fail thresholds. Tests check controls and replay, not claimed laptop speed or evolved improvement.
