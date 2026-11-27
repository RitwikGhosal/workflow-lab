# Movement experiment, simulation version 0.1.0

The public interface in `src/experiment.ts` creates a seeded run, advances explicit ticks and returns detached observable state. Scientific state contains simulation version, seed, effective configuration, tick, random state and organisms (stable sequential IDs, position, heading, movement and controller parameters). There is no rendering dependency. Run records do not yet support restoration.

## Configuration

All values must be finite, positive numbers; unknown keys fail. Population and hidden units must be integers. JSON overrides apply equally to browser and CLI. These software bounds prevent unsupported arithmetic or dimensions; they do not represent ecological limits.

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

Seed must be an unsigned 32-bit integer, including zero. Each advancement and the total tick count must be nonnegative safe integers. Resource use grows with population × hiddenUnits; permitted configurations are not promises of available memory or performance.

## Randomness and controller

Explicit Mulberry32 randomness uses unsigned 32-bit integer operations. Initialization visits IDs in ascending order, sampling uniform x, y, heading in [0, 2pi), then each controller's input weights, hidden biases, output weights and output biases. Speed and turn rate start at zero. No randomness is consumed during movement. Random state after initialization is retained in observations. Parameters stay fixed throughout this slice.

The shared architecture is 2 → hiddenUnits → 2, fully connected, with tanh at both layers including biases. Inputs are previous speed/maxSpeed in [0,1] and previous turnRate/maxTurnRate in [-1,1], both body-relative movement measurements. Inputs include no position, world map, food or other organisms. Outputs in [-1,1] encode throttle and turning: speed = (output0 + 1)/2 × maxSpeed; turnRate = output1 × maxTurnRate.

Each fixed tick evaluates the controller from the previous movement, updates heading by turnRate × tickSeconds modulo 2pi, then updates position using the new heading and speed × tickSeconds. Coordinates wrap using positive modulo, including multiple crossings. Organisms pass through each other.

## Execution and replay

The worker advances one complete tick per independent timer callback. Timer delays slow wall-clock progress; they never change tick duration or skip scientific ticks. There is no wall-clock catch-up. Observation is scheduled every 200 ms and the main thread renders its latest snapshot on requestAnimationFrame. Pausing stops advancement; resuming continues the same state. Rendering can lag observation; it cannot affect the world. Background-tab timer throttling affects throughput only.

Equivalent version, seed, effective configuration and total advancement produce equal state in the same supported JavaScript engine conditions, regardless of advancement batching or observation cadence. Tests check exact Chromium worker/main-thread replay and compare Node/Chromium movement to nine decimal places in the recorded environment. Math.tanh/sin/cos can differ between engines, platforms or versions: cross-platform bitwise replay is not promised. Retain the execution environment alongside run records. Software changes affecting scientific behavior require a simulation version change.

## Measurements

Headless throughput is explicit ticks / elapsed wall seconds around advancement only (excluding setup, state copying and serialization). Heap used is sampled after observation, without forced GC. Environment includes Node version, OS, architecture, CPU model and logical CPU count. These are process samples, not peak memory or a formal benchmark.

Browser ticks/second is worker advancement over approximately one-second wall intervals, including pacing; it is not maximum throughput. Frame p95 is the 95th percentile of the latest 600 requestAnimationFrame intervals, including canvas drawing, snapshot handling and scheduler delays. Maximum timer delay is the largest excess delay of a 100 ms UI-thread heartbeat since experiment start. These describe responsiveness separately from throughput. The optional main-thread JS heap indicator excludes reliable worker/process memory accounting; unsupported browsers report unavailable. Run records retain metrics, user agent, logical CPU count, viewport and pixel ratio; record hardware manually for comparisons.

Worker pacing (tickSeconds), observation interval (200 ms), frame-history length (600) and heartbeat interval (100 ms) serve different purposes. The latter three are adapter measurement/display constants, not scientific parameters and do not influence effective run configuration. Timing measurements are early signals without pass/fail thresholds. Tests check controls and replay, not claimed laptop speed or evolved improvement.
