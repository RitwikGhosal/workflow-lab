# Initial movement measurements

Recorded 2026-11-27 for issue #2. These are single local samples, not formal thresholds, peak-memory measurements or proof of performance on another laptop. No ecological or behavioural improvement is claimed.

## Headless

Command: `npm run headless -- --seed 42 --ticks 6000 --output run.json`.

- Simulation version: 0.1.0; all effective parameters are the defaults in `docs/experiment.md` (500 organisms, 1000 × 700 world, 1/60 simulated seconds/tick, 2 → 6 → 2 controller).
- Environment: Linux 6.8.0-149-generic, x64, Node v20.20.2, Intel Core i7-1255U, 12 logical CPUs.
- Advancement: 6000 ticks in 2980.44 ms; 2013.12 ticks/second (about 33.6 × nominal 60 ticks/second).
- JS heap sample after observing final state: 5,523,384 bytes. No forced GC. Initialization and JSON serialization excluded from advancement timing.

Re-run on the target laptop and retain the generated JSON to compare its effective configuration and environment. Timing and heap samples vary with process scheduling, JIT warm-up and GC.

## Browser

Command: `npm run test:browser`, first scenario in `test/browser/world.spec.ts`; default configuration and seed 42. Measured while running, pausing and resuming the worker, then downloading a paused run record. Same Linux/CPU environment as above; Playwright Chromium 145.0.7632.6, headless, 1280 × 720 viewport, device pixel ratio 1, 12 reported logical CPUs.

- Worker paced advancement: 62.08 ticks/second over its latest roughly one-second interval. Timer granularity explains the difference from nominal 60; each tick still advances exactly 1/60 simulated seconds. This is paced throughput, not maximum worker throughput.
- Main-thread frame p95: 16.8 ms across 267 frame intervals.
- Maximum excess delay of the 100 ms UI heartbeat: 25.9 ms since experiment start.
- Optional reported main-thread heap: 10,000,000 bytes (Chromium's coarse sample; does not measure worker memory).
- Checks passed: pause freezes tick, resume advances, download retains scenario/environment, worker state replays exactly on the same browser engine, Node replay agrees within 1e-9 movement units, invalid configuration is visible, canvas fits a 390 px viewport.

The automated browser is not a representative interactive laptop session. Foreground/background status, browser throttling, test instrumentation and hardware load influence these signals. Performance metrics are logged and attached to the browser test result; the UI and downloaded record support repeating the same checks in a normal local browser.
