import { branchExperiment, type State, type ExperimentCheckpoint, createExperiment, restoreExperiment } from './experiment.js';
import type { Request, Reply } from './protocol.js';
const scope = globalThis as unknown as { onmessage: (event: MessageEvent<Request>) => void; postMessage: (message: Reply) => void };
let experiment: ReturnType<typeof createExperiment> | undefined;
type History = { run: ReturnType<typeof createExperiment>; summary: { runId: string; tick: number; outcome: State['outcome'] } };
const histories = new Map<string, History>();
function retain(run: ReturnType<typeof createExperiment>) {
  const { runId, tick, outcome } = run.observe();
  histories.set(runId, { run, summary: { runId, tick, outcome } });
}
let branchPoint: ExperimentCheckpoint | undefined;
let timer: ReturnType<typeof setInterval> | undefined;
let paused = true;
let selectedId = 0;
let measuredTicks = 0;
let measuredAt = performance.now();
let ticksPerSecond = 0;
function publish() {
  if (!experiment) return;
  const state = experiment.observe();
  const history = histories.get(state.runId);
  if (history) history.summary = { runId: state.runId, tick: state.tick, outcome: state.outcome };
  scope.postMessage({ type: 'state', state, inspection: experiment.inspect(selectedId), paused,
    ticksPerSecond, histories: [...histories.values()].map(h => h.summary) });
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
    if (data.type === 'preserve-branch-point' || data.type === 'branch' || data.type === 'activate-history') {
      try {
        if (!experiment) throw new Error('Start an experiment first');
        if (data.type === 'preserve-branch-point') {
          branchPoint = experiment.checkpoint();
          scope.postMessage({ type: 'branch-status', message: `Preserved ${branchPoint.state.runId} at tick ${branchPoint.state.tick}` });
        } else {
          let next: ReturnType<typeof createExperiment> | undefined;
          if (data.type === 'branch') {
            if (!branchPoint) throw new Error('Preserve a branch point first');
            if (histories.has(data.options.runId)) throw new Error('Branch identity already exists');
            next = branchExperiment(branchPoint, data.options);
          } else {
            next = histories.get(data.runId)?.run;
            if (!next) throw new Error('Unknown experiment history');
          }
          stop(); retain(experiment); experiment = next; selectedId = 0; ticksPerSecond = 0;
          retain(next);
          scope.postMessage({ type: 'checkpoint-loaded' });
        }
      } catch (error) { scope.postMessage({ type: 'branch-status', message: String(error) }); }
    } else if (data.type === 'save-checkpoint' || data.type === 'load-checkpoint') {
      try {
        if (data.type === 'save-checkpoint') {
          if (!experiment) throw new Error('No valid experiment to save');
          scope.postMessage({ type: 'checkpoint', checkpoint: experiment.checkpoint() });
        } else {
          // Validate and construct before replacing the existing run or stopping its timer.
          const restored = restoreExperiment(data.checkpoint);
          stop(); histories.clear(); branchPoint = undefined; retain(restored); experiment = restored; selectedId = 0; ticksPerSecond = 0;
          scope.postMessage({ type: 'checkpoint-loaded' });
        }
      } catch (error) {
        scope.postMessage({ type: 'checkpoint-error', message: error instanceof Error ? error.message : String(error) });
      }
    } else if (data.type === 'create') {
      stop(); selectedId = 0; experiment = createExperiment({ seed: data.seed, config: data.config }); histories.clear(); branchPoint = undefined; retain(experiment); start();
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
