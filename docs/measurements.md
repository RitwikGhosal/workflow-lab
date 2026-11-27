# Initial movement measurements

Recorded 2026-11-27 for issue #2. These are single local samples, not formal thresholds, peak-memory measurements or proof of performance on another laptop. No ecological or behavioural improvement is claimed.

## Headless

Command: `npm run headless -- --seed 42 --ticks 6000 --output run.json`.

- Simulation version: 0.1.0; all effective parameters are the defaults in `docs/experiment.md` (500 organisms, 1000 × 700 world, 1/60 simulated seconds/tick, 2 → 6 → 2 controller).
- Environment: Linux 6.8.0-149-generic, x64, Node v20.20.2, Intel Core i7-1255U, 12 logical CPUs.
- Advancement: 6000 ticks in 2980.44 ms; 2013.12 ticks/second (about 33.6 × nominal 60 ticks/second).
- JS heap sample after observing final state: 5,523,384 bytes. No forced GC. Initialization and JSON serialization excluded from advancement timing.

Re-run on the target laptop and retain the generated JSON to compare its effective configuration and environment. Timing and heap samples vary with process scheduling, JIT warm-up and GC.
