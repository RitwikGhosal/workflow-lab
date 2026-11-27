import './style.css';
import type { Request, Reply } from './protocol.js';
import type { State } from './experiment.js';
import { showTrends } from './trends.js';
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = element<HTMLCanvasElement>('world');
const context = canvas.getContext('2d')!;
const toggle = element<HTMLButtonElement>('toggle');
const download = element<HTMLButtonElement>('download');
const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
let state: State | undefined;
let paused = false;
let failure: string | undefined;
let attemptedRun = { seed: 42, config: {} };
let selectedId = 0;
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
selection.onchange = () => { selectedId = Number(selection.value); showEcology(); };
canvas.onclick = event => {
  if (!state?.organisms.length) return;
  const bounds = canvas.getBoundingClientRect();
  const x = (event.clientX - bounds.left) / bounds.width * state.config.width;
  const y = (event.clientY - bounds.top) / bounds.height * state.config.height;
  const nearest = state.organisms.reduce((a, b) => Math.hypot(a.x - x, a.y - y) < Math.hypot(b.x - x, b.y - y) ? a : b);
  selectedId = nearest.id; selection.value = String(selectedId); showEcology();
};
let tps = 0;
let frameTimes: number[] = [];
let lastFrame = performance.now();
let maxTimerDelayMs = 0;
let timerExpected = performance.now() + 100;
const send = (request: Request) => worker.postMessage(request);
const memory = () => (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
function metrics() {
  const sorted = [...frameTimes].sort((a, b) => a - b);
  return { ticksPerSecond: tps, frameP95Ms: sorted[Math.floor(sorted.length * .95)] ?? 0,
    maxTimerDelayMs, mainThreadHeapUsedBytes: memory() ?? null, frameSampleCount: frameTimes.length };
}
worker.onmessage = ({ data }: MessageEvent<Reply>) => {
  if (data.type === 'error') {
    failure = data.message;
    element('status').textContent = 'Software failure';
    element('error').textContent = `Experiment failure: ${data.message}`;
    toggle.disabled = true; return;
  }
  state = data.state; paused = data.paused; tps = data.ticksPerSecond;
  failure = undefined;
  toggle.disabled = state.outcome !== 'running'; download.disabled = false;
  selection.replaceChildren(...state.organisms.map(o => new Option(`Organism ${o.id}`, String(o.id))));
  if (!state.organisms.some(o => o.id === selectedId)) selection.add(new Option(`Organism ${selectedId} (dead)`, String(selectedId)));
  selection.value = String(selectedId);
  showEcology();
  const m = state.measurements.current;
  element('measurement-summary').textContent = `Tick ${m.tick} · ${m.seconds.toFixed(2)} simulated s · Founder survival ${(100 * m.survival.founderSurvivalFraction).toFixed(1)}% · Births per organism ${m.ecosystem.birthsPerOrganism.toFixed(3)} · Reproducing ${(100 * m.ecosystem.reproducingFraction).toFixed(1)}% of all born · Mean retained food ${m.foraging.meanFoodRetained.toFixed(2)} energy units per organism born`;
  showTrends(element('trends'), state.measurements);
  toggle.textContent = paused ? 'Resume' : 'Pause';
  element('status').textContent = `${state.outcome === 'population-limit' ? `Population ceiling · Computational interruption · Pending births ${state.interruption!.pendingParentIds.length}` : state.outcome === 'extinct' ? 'Extinct' : paused ? 'Paused' : 'Running'} · Tick ${state.tick}`;
  element('status').dataset.tick = String(state.tick);
  element('provenance').textContent = JSON.stringify({ simulationVersion: state.simulationVersion, seed: state.seed, config: state.config,
    environment: { userAgent: navigator.userAgent, hardwareConcurrency: navigator.hardwareConcurrency } }, null, 2);
};
worker.onerror = event => { failure = event.message; element('status').textContent = 'Software failure'; element('error').textContent = `Worker failure: ${event.message}`; toggle.disabled = true; };
element<HTMLFormElement>('setup').onsubmit = event => {
  event.preventDefault();
  try {
    const config: unknown = JSON.parse(element<HTMLTextAreaElement>('config').value);
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Configuration must be a JSON object');
    element('error').textContent = '';
    frameTimes = []; maxTimerDelayMs = 0; selectedId = 0;
    attemptedRun = { seed: Number(element<HTMLInputElement>('seed').value), config };
    send({ type: 'create', ...attemptedRun });
  } catch (error) { element('error').textContent = String(error); }
};
toggle.onclick = () => { toggle.disabled = true; send({ type: paused ? 'resume' : 'pause' }); };
download.onclick = () => {
  if (!state) return;
  const blob = new Blob([JSON.stringify({ outcome: failure ? 'software-failure' : state.outcome, failure, attemptedRun, state, measurements: metrics(), environment: { userAgent: navigator.userAgent,
    hardwareConcurrency: navigator.hardwareConcurrency, viewport: [innerWidth, innerHeight], devicePixelRatio } }, null, 2)], { type: 'application/json' });
  const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `run-${state.seed}-tick-${state.tick}.json`;
  link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000);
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
    for (const patch of state.food) {
      context.fillStyle = `rgba(255, 197, 80, ${0.15 + 0.85 * patch.energy / state.config.foodPatchCapacity})`;
      context.beginPath(); context.ellipse(patch.x * sx, patch.y * sy,
        state.config.consumptionRadius * sx, state.config.consumptionRadius * sy, 0, 0, 2 * Math.PI); context.fill();
    }
    context.fillStyle = '#8be3be';
    for (const o of state.organisms) {
      const fraction = o.energy / state.config.maxEnergy;
      context.fillStyle = `rgb(${Math.round(240 * (1 - fraction))}, ${Math.round(80 + 150 * fraction)}, 150)`;
      if (o.id === selectedId) {
        context.strokeStyle = '#ffffff'; context.beginPath(); context.arc(o.x * sx, o.y * sy, 6, 0, 2 * Math.PI); context.stroke();
      }
      context.beginPath(); context.arc(o.x * sx, o.y * sy, 2.5, 0, Math.PI * 2); context.fill();
      context.strokeStyle = '#8be3be'; context.beginPath(); context.moveTo(o.x * sx, o.y * sy);
      context.lineTo(o.x * sx + Math.cos(o.heading) * 7, o.y * sy + Math.sin(o.heading) * 7); context.stroke();
    }
  }
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
send({ type: 'create', seed: 42, config: {} });
