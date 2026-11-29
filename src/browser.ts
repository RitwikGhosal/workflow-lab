import { setupSavedComparison } from './saved-view.js';
import './style.css';
import type { Request, Reply } from './protocol.js';
import type { BranchOptions, Inspection, State } from './experiment.js';
import { showTrends } from './trends.js';
import { setupComparison } from './comparison-view.js';
import { drawFood, drawOrganism } from './world-drawing.js';
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = element<HTMLCanvasElement>('world');
const context = canvas.getContext('2d')!;
const toggle = element<HTMLButtonElement>('toggle');
const saveCheckpoint = element<HTMLButtonElement>('save-checkpoint');
const loadCheckpoint = element<HTMLInputElement>('load-checkpoint');
const download = element<HTMLButtonElement>('download');
const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
let state: State | undefined;
let paused = false;
let failure: string | undefined;
let restoredRun = false;
let attemptedRun = { seed: 42, config: {} };
let selectedId = 0;
let inspection: Inspection | null = null;
const sample = element<HTMLButtonElement>('sample');
const savedSelection = element<HTMLSelectElement>('saved-selection');
function showSaved() {
  const saved = state?.samples.find(s => s.sampleId === Number(savedSelection.value));
  element('saved-controller').textContent = saved ? JSON.stringify(saved, null, 2) : 'No retained descendant controllers.';
}
savedSelection.onchange = showSaved;
function showInspection() {
  const live = !failure && inspection?.ancestry.id === selectedId && inspection.status === 'alive' ? inspection : null;
  sample.disabled = !live || live.ancestry.parentId === null;
  const trail = inspection?.ancestry.id === selectedId ? inspection.trail : [];
  element('trail-summary').textContent = trail.length ? `Movement trail: ${trail.length} positions · Ticks ${trail[0]!.tick}–${trail.at(-1)!.tick} · Limit ${state?.config.trailLength}` : 'Movement trail unavailable (pending or evicted).';
  element('trail-summary').dataset.points = String(trail.length);
  element('neural-status').textContent = live ? `Live snapshot · Tick ${live.neural!.tick} · Current snapshot response of fixed controller. Applied movement is shown separately.` : failure ? 'Live inspection unavailable: software failure.' : inspection?.status === 'dead' ? 'Dead · No current neural activations or outputs.' : 'Loading selected organism…';
  const values = (items: { label: string; value: number }[]) => items.map(o => `${o.label}: ${o.value.toFixed(6)}`).join('\n');
  element('inputs').textContent = live ? values(live.neural!.inputs) : '';
  element('hidden').textContent = live ? values(live.neural!.hidden.map((value, i) => ({ label: `Hidden ${i} tanh [-1,1]`, value }))) : '';
  element('outputs').textContent = live ? values(live.neural!.outputs) + `\nApplied movement: speed ${live.organism!.speed.toFixed(6)} units/s · turn ${live.organism!.turnRate.toFixed(6)} rad/s` : '';
  const controller = live?.organism?.controller;
  element('weights').textContent = controller ? [
    ...controller.inputWeights.map((row, i) => `Hidden ${i}: bias ${controller.hiddenBiases[i]}\n` + row.map((weight, j) => `  ${live!.neural!.inputs[j]!.label}: weight ${weight}`).join('\n')),
    ...controller.outputWeights.map((row, i) => `${live!.neural!.outputs[i]!.label}: bias ${controller.outputBiases[i]}\n` + row.map((weight, j) => `  Hidden ${j}: weight ${weight}`).join('\n')),
  ].join('\n') : '';
}
function selectOrganism(id: number) {
  selectedId = id; selection.value = String(id); inspection = null;
  showEcology(); showInspection(); send({ type: 'select', id });
}
sample.onclick = () => { element('sample-status').textContent = 'Retaining controller…'; send({ type: 'sample', id: selectedId }); };
const selection = element<HTMLSelectElement>('selection');
function showEcology() {
  if (!state) return;
  const e = state.energy;
  element('ecology').textContent = `Living ${state.organisms.length} · Deaths ${state.deaths} · Births ${state.births} · Energy (units): organisms ${e.living.toFixed(2)}, food ${e.food.toFixed(2)}, consumed ${e.foodConsumed.toFixed(2)}, replenished ${e.replenished.toFixed(2)}, movement ${e.movement.toFixed(2)}, metabolism ${e.metabolism.toFixed(2)}, reproduction ${e.reproduction.toFixed(2)}, discarded ${e.discarded.toFixed(2)}`;
  const organism = state.organisms.find(o => o.id === selectedId);
  const ancestry = state.ancestry.find(o => o.id === selectedId);
  element('selected').textContent = organism ? `Organism ${selectedId} · Energy ${organism.energy.toFixed(2)} / ${state.config.maxEnergy}` : `Organism ${selectedId} · Dead (energy exhausted)`;
  if (ancestry) element('selected').textContent += ` · Parent ${ancestry.parentId ?? 'none (founder)'} · Depth ${ancestry.depth} · Born tick ${ancestry.birthTick}`;
  const measured = state.measurements.individuals.find(o => o.id === selectedId);
  if (measured) element('selected').textContent += ` · Observed lifetime ${(measured.observedTicks * state.config.tickSeconds).toFixed(2)} s${measured.deathTick === null ? ' (alive; censored)' : ` (died tick ${measured.deathTick})`} · Food acquired ${measured.foodAcquired.toFixed(2)} · Retained ${measured.foodRetained.toFixed(2)} · Movement ${measured.movement.toFixed(2)} · Metabolism ${measured.metabolism.toFixed(2)} energy units · Offspring ${measured.offspring}`;
}
selection.onchange = () => selectOrganism(Number(selection.value));
canvas.onclick = event => {
  if (!state?.organisms.length) return;
  const bounds = canvas.getBoundingClientRect();
  const x = (event.clientX - bounds.left) / bounds.width * state.config.width;
  const y = (event.clientY - bounds.top) / bounds.height * state.config.height;
  const nearest = state.organisms.reduce((a, b) => Math.hypot(a.x - x, a.y - y) < Math.hypot(b.x - x, b.y - y) ? a : b);
  selectOrganism(nearest.id);
};
let tps = 0;
let frameTimes: number[] = [];
let lastFrame = performance.now();
let maxTimerDelayMs = 0;
let timerExpected = performance.now() + 100;
const send = (request: Request) => worker.postMessage(request);
const comparison = setupComparison((options, requestId) => send({ type: 'compare', options, requestId }));
const memory = () => (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
function metrics() {
  const sorted = [...frameTimes].sort((a, b) => a - b);
  return { ticksPerSecond: tps, frameP95Ms: sorted[Math.floor(sorted.length * .95)] ?? 0,
    maxTimerDelayMs, mainThreadHeapUsedBytes: memory() ?? null, frameSampleCount: frameTimes.length };
}
function downloadJSON(value: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
  const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = filename;
  link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
saveCheckpoint.onclick = () => send({ type: 'save-checkpoint' });
element('preserve-branch-point').onclick = () => send({ type: 'preserve-branch-point' });
element('create-branch').onclick = () => {
  try {
    const options: BranchOptions = { runId: element<HTMLInputElement>('branch-name').value,
      changes: JSON.parse(element<HTMLTextAreaElement>('branch-changes').value) };
    send({ type: 'branch', options });
  } catch (error) { element('branch-status').textContent = String(error); }
};
element<HTMLSelectElement>('histories').onchange = () => send({ type: 'activate-history', runId: element<HTMLSelectElement>('histories').value });
loadCheckpoint.onchange = async () => {
  const file = loadCheckpoint.files?.[0];
  if (!file) return;
  try {
    const checkpoint: unknown = JSON.parse(await file.text());
    element('checkpoint-status').textContent = 'Loading checkpoint…';
    send({ type: 'load-checkpoint', checkpoint });
  } catch (error) { element('checkpoint-status').textContent = `Checkpoint error: ${String(error)}`; }
  finally { loadCheckpoint.value = ''; }
};
worker.onmessage = ({ data }: MessageEvent<Reply>) => {
  if (data.type === 'branch-status') { element('branch-status').textContent = data.message; return; }
  if (data.type === 'checkpoint') {
    downloadJSON(data.checkpoint, `checkpoint-${data.checkpoint.state.seed}-tick-${data.checkpoint.state.tick}.json`);
    return;
  }
  if (data.type === 'checkpoint-error') { element('checkpoint-status').textContent = `Checkpoint error: ${data.message}`; return; }
  if (data.type === 'checkpoint-loaded') {
    comparison.clear(); selectedId = 0; inspection = null; restoredRun = true;
    frameTimes = []; maxTimerDelayMs = 0;
    element('error').textContent = ''; element('sample-status').textContent = '';
    element('checkpoint-status').textContent = 'Restored checkpoint. Experiment is paused.';
    return;
  }
  if (data.type === 'comparison') { comparison.receive(data.requestId, data.report); return; }
  if (data.type === 'comparison-error') { comparison.receive(data.requestId, data.message); return; }
  if (data.type === 'sample-error') { element('sample-status').textContent = data.message; return; }
  if (data.type === 'error') {
    failure = data.message;
    element('status').textContent = 'Software failure';
    element('error').textContent = `Experiment failure: ${data.message}`;
    toggle.disabled = true; saveCheckpoint.disabled = true; if (state) comparison.update(state, false); showInspection(); return;
  }
  const previousSamples = state?.samples.length ?? 0;
  const previousSampleId = state?.samples.at(-1)?.sampleId;
  const previousSaved = savedSelection.value;
  state = data.state; paused = data.paused; tps = data.ticksPerSecond;
  if (restoredRun) { attemptedRun = { seed: state.seed, config: state.config }; restoredRun = false; }
  saveCheckpoint.disabled = false;
  const histories = element<HTMLSelectElement>('histories');
  histories.replaceChildren(...data.histories.map(h => new Option(`${h.runId} · Tick ${h.tick} · ${h.outcome}`, h.runId)));
  histories.value = state.runId;
  element('branch-identity').textContent = state.branch ?
    `Branch ${state.runId} · Parent ${state.branch.parentCheckpoint.state.runId} · Intervention tick ${state.branch.tick} · ${state.outcome} · Changes ${JSON.stringify(state.branch.changes)} · Shared evolutionary history` :
    `Original ${state.runId} · ${state.outcome}`;
  comparison.update(state);
  inspection = data.inspection?.ancestry.id === selectedId ? data.inspection : null;
  savedSelection.replaceChildren(...state.samples.map(s => new Option(`Sample ${s.sampleId} · Organism ${s.source.id} · Depth ${s.source.depth} · Tick ${s.tick}`, String(s.sampleId))));
  const addedSample = state.samples.at(-1)?.sampleId !== previousSampleId;
  if (!addedSample && state.samples.some(s => String(s.sampleId) === previousSaved)) savedSelection.value = previousSaved;
  else if (state.samples.length) savedSelection.value = String(state.samples.at(-1)!.sampleId);
  if (addedSample && state.samples.length) element('sample-status').textContent = `Retained sample ${state.samples.at(-1)!.sampleId}. ${state.samples.length}/${state.config.sampleRetention} saved; oldest samples are evicted at the limit.`;
  else if (previousSamples && !state.samples.length) element('sample-status').textContent = '';
  showSaved();
  failure = undefined;
  toggle.disabled = state.outcome !== 'running'; download.disabled = false;
  selection.replaceChildren(...state.organisms.map(o => new Option(`Organism ${o.id}`, String(o.id))));
  if (!state.organisms.some(o => o.id === selectedId)) selection.add(new Option(`Organism ${selectedId} (dead)`, String(selectedId)));
  selection.value = String(selectedId);
  showEcology(); showInspection();
  const m = state.measurements.current;
  element('measurement-summary').textContent = `Tick ${m.tick} · ${m.seconds.toFixed(2)} simulated s · Founder survival ${(100 * m.survival.founderSurvivalFraction).toFixed(1)}% · Births per organism ${m.ecosystem.birthsPerOrganism.toFixed(3)} · Reproducing ${(100 * m.ecosystem.reproducingFraction).toFixed(1)}% of all born · Mean retained food ${m.foraging.meanFoodRetained.toFixed(2)} energy units per organism born`;
  showTrends(element('trends'), state.measurements);
  toggle.textContent = paused ? 'Resume' : 'Pause';
  element('status').textContent = `${state.outcome === 'population-limit' ? `Population ceiling · Computational interruption · Pending births ${state.interruption!.pendingParentIds.length}` : state.outcome === 'extinct' ? 'Extinct' : paused ? 'Paused' : 'Running'} · Tick ${state.tick}`;
  element('status').dataset.tick = String(state.tick);
  element('provenance').textContent = JSON.stringify({ runId: state.runId, branch: state.branch ? { parentRunId: state.branch.parentCheckpoint.state.runId, tick: state.branch.tick, changes: state.branch.changes, randomStateAtBranch: state.branch.parentCheckpoint.state.randomState } : undefined, simulationVersion: state.simulationVersion, seed: state.seed, config: state.config,
    environment: { userAgent: navigator.userAgent, hardwareConcurrency: navigator.hardwareConcurrency } }, null, 2);
};
worker.onerror = event => { failure = event.message; element('status').textContent = 'Software failure'; element('error').textContent = `Worker failure: ${event.message}`; toggle.disabled = true; saveCheckpoint.disabled = true; showInspection(); };
element<HTMLFormElement>('setup').onsubmit = event => {
  event.preventDefault();
  try {
    const config: unknown = JSON.parse(element<HTMLTextAreaElement>('config').value);
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Configuration must be a JSON object');
    element('error').textContent = '';
    frameTimes = []; maxTimerDelayMs = 0; selectedId = 0; inspection = null; showInspection(); element('sample-status').textContent = '';
    attemptedRun = { seed: Number(element<HTMLInputElement>('seed').value), config };
    comparison.clear();
    send({ type: 'create', ...attemptedRun });
  } catch (error) { element('error').textContent = String(error); }
};
toggle.onclick = () => { toggle.disabled = true; send({ type: paused ? 'resume' : 'pause' }); };
download.onclick = () => {
  if (!state) return;
  downloadJSON({ outcome: failure ? 'software-failure' : state.outcome, failure, attemptedRun, state,
    comparison: comparison.getReport(), measurements: metrics(), environment: { userAgent: navigator.userAgent,
      hardwareConcurrency: navigator.hardwareConcurrency, viewport: [innerWidth, innerHeight], devicePixelRatio } },
    `run-${state.seed}-tick-${state.tick}.json`);
};
setInterval(() => {
  const now = performance.now(); maxTimerDelayMs = Math.max(maxTimerDelayMs, now - timerExpected); timerExpected = now + 100;
  const m = metrics();
  element('metrics').textContent = `${m.ticksPerSecond.toFixed(1)} ticks/s · Frame p95 ${m.frameP95Ms.toFixed(1)} ms · Max timer delay ${m.maxTimerDelayMs.toFixed(1)} ms · Main heap ${m.mainThreadHeapUsedBytes === null ? 'unavailable' : (m.mainThreadHeapUsedBytes / 1048576).toFixed(1) + ' MiB'}`;
}, 100);
function draw(now: number) {
  frameTimes.push(now - lastFrame); if (frameTimes.length > 600) frameTimes.shift(); lastFrame = now;
  context.fillStyle = '#101d29'; context.fillRect(0, 0, canvas.width, canvas.height);
  if (state) {
    const sx = canvas.width / state.config.width, sy = canvas.height / state.config.height;
    drawFood(context, state.config, state.food);
    if (inspection?.ancestry.id === selectedId) {
      context.strokeStyle = '#ffffff'; context.beginPath();
      let previous: { x: number; y: number } | undefined;
      for (const point of inspection.trail) {
        // Do not connect opposite edges with a line across the world.
        if (!previous || Math.abs(point.x - previous.x) > state.config.width / 2 || Math.abs(point.y - previous.y) > state.config.height / 2)
          context.moveTo(point.x * sx, point.y * sy);
        else context.lineTo(point.x * sx, point.y * sy);
        previous = point;
      }
      context.stroke();
    }
    for (const o of state.organisms) {
      if (o.id === selectedId) {
        context.strokeStyle = '#ffffff'; context.beginPath(); context.arc(o.x * sx, o.y * sy, 6, 0, 2 * Math.PI); context.stroke();
      }
      drawOrganism(context, state.config, o);
    }
  }
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
send({ type: 'create', seed: 42, config: {} });

setupSavedComparison();
