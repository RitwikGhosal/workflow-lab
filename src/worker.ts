import { createExperiment } from './experiment.js';
import type { Request, Reply } from './protocol.js';
const scope = globalThis as unknown as { onmessage: (event: MessageEvent<Request>) => void; postMessage: (message: Reply) => void };
let experiment: ReturnType<typeof createExperiment> | undefined;
let timer: ReturnType<typeof setInterval> | undefined;
let paused = true;
let measuredTicks = 0;
let measuredAt = performance.now();
let ticksPerSecond = 0;
function publish() {
  if (experiment) scope.postMessage({ type: 'state', state: experiment.observe(), paused, ticksPerSecond });
}
function stop() { clearInterval(timer); paused = true; }
function start() {
  if (!experiment || !paused || experiment.observe().outcome === 'extinct') return;
  paused = false;
  measuredTicks = 0; measuredAt = performance.now(); ticksPerSecond = 0;
  const seconds = experiment.observe().config.tickSeconds;
  timer = setInterval(() => {
    try {
      const outcome = experiment!.advance(1);
      if (outcome === 'extinct') { stop(); ticksPerSecond = 0; publish(); return; }
      measuredTicks++;
      const elapsed = performance.now() - measuredAt;
      if (elapsed >= 1000) { ticksPerSecond = measuredTicks * 1000 / elapsed; measuredTicks = 0; measuredAt = performance.now(); }
    } catch (error) { fail(error); }
  }, seconds * 1000);
}
function fail(error: unknown) {
  stop(); experiment = undefined;
  scope.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
}
scope.onmessage = ({ data }) => {
  try {
    if (data.type === 'create') {
      stop(); experiment = createExperiment({ seed: data.seed, config: data.config }); start();
    } else if (data.type === 'pause') stop();
    else start();
    publish();
  } catch (error) { fail(error); }
};
// Observation cadence is independent of tick scheduling and requestAnimationFrame.
setInterval(publish, 200);
