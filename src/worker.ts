import { createExperiment, restoreExperiment } from './experiment.js';
import type { Request, Reply } from './protocol.js';
const scope = globalThis as unknown as { onmessage: (event: MessageEvent<Request>) => void; postMessage: (message: Reply) => void };
let experiment: ReturnType<typeof createExperiment> | undefined;
let timer: ReturnType<typeof setInterval> | undefined;
let paused = true;
let selectedId = 0;
let measuredTicks = 0;
let measuredAt = performance.now();
let ticksPerSecond = 0;
function publish() {
  if (experiment) scope.postMessage({ type: 'state', state: experiment.observe(), inspection: experiment.inspect(selectedId), paused, ticksPerSecond });
}
function stop() { clearInterval(timer); paused = true; }
function start() {
  if (!experiment || !paused || experiment.observe().outcome !== 'running') return;
  paused = false;
  measuredTicks = 0; measuredAt = performance.now(); ticksPerSecond = 0;
  const seconds = experiment.observe().config.tickSeconds;
  timer = setInterval(() => {
    try {
      const outcome = experiment!.advance(1);
      if (outcome !== 'running') { stop(); ticksPerSecond = 0; publish(); return; }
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
    if (data.type === 'save-checkpoint' || data.type === 'load-checkpoint') {
      try {
        if (data.type === 'save-checkpoint') {
          if (!experiment) throw new Error('No valid experiment to save');
          scope.postMessage({ type: 'checkpoint', checkpoint: experiment.checkpoint() });
        } else {
          // Validate and construct before replacing the existing run or stopping its timer.
          const restored = restoreExperiment(data.checkpoint);
          stop(); experiment = restored; selectedId = 0; ticksPerSecond = 0;
          scope.postMessage({ type: 'checkpoint-loaded' });
        }
      } catch (error) {
        scope.postMessage({ type: 'checkpoint-error', message: error instanceof Error ? error.message : String(error) });
      }
    } else if (data.type === 'create') {
      stop(); selectedId = 0; experiment = createExperiment({ seed: data.seed, config: data.config }); start();
    } else if (data.type === 'compare') {
      try {
        if (!experiment) throw new Error('Start an experiment first');
        scope.postMessage({ type: 'comparison', report: experiment.compareControllers(data.options), requestId: data.requestId });
      } catch (error) {
        scope.postMessage({ type: 'comparison-error', message: error instanceof Error ? error.message : String(error), requestId: data.requestId });
      }
    } else if (data.type === 'select') selectedId = data.id;
    else if (data.type === 'sample') {
      try { experiment?.sampleController(data.id); }
      catch (error) { scope.postMessage({ type: 'sample-error', message: error instanceof Error ? error.message : String(error) }); }
    } else if (data.type === 'pause') stop();
    else start();
    publish();
  } catch (error) { fail(error); }
};
// Observation cadence is independent of tick scheduling and requestAnimationFrame.
setInterval(publish, 200);
