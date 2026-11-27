import './style.css';
import type { Request, Reply } from './protocol.js';
import type { State } from './experiment.js';
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = element<HTMLCanvasElement>('world');
const context = canvas.getContext('2d')!;
const toggle = element<HTMLButtonElement>('toggle');
const download = element<HTMLButtonElement>('download');
const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
let state: State | undefined;
let paused = false;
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
    element('error').textContent = `Experiment failure: ${data.message}`;
    toggle.disabled = true; return;
  }
  state = data.state; paused = data.paused; tps = data.ticksPerSecond;
  toggle.disabled = false; download.disabled = false;
  toggle.textContent = paused ? 'Resume' : 'Pause';
  element('status').textContent = `${paused ? 'Paused' : 'Running'} · Tick ${state.tick}`;
  element('status').dataset.tick = String(state.tick);
  element('provenance').textContent = JSON.stringify({ simulationVersion: state.simulationVersion, seed: state.seed, config: state.config,
    environment: { userAgent: navigator.userAgent, hardwareConcurrency: navigator.hardwareConcurrency } }, null, 2);
};
worker.onerror = event => { element('error').textContent = `Worker failure: ${event.message}`; toggle.disabled = true; };
element<HTMLFormElement>('setup').onsubmit = event => {
  event.preventDefault();
  try {
    const config: unknown = JSON.parse(element<HTMLTextAreaElement>('config').value);
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Configuration must be a JSON object');
    element('error').textContent = '';
    frameTimes = []; maxTimerDelayMs = 0;
    send({ type: 'create', seed: Number(element<HTMLInputElement>('seed').value), config });
  } catch (error) { element('error').textContent = String(error); }
};
toggle.onclick = () => { toggle.disabled = true; send({ type: paused ? 'resume' : 'pause' }); };
download.onclick = () => {
  if (!state) return;
  const blob = new Blob([JSON.stringify({ state, measurements: metrics(), environment: { userAgent: navigator.userAgent,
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
    context.fillStyle = '#8be3be';
    for (const o of state.organisms) {
      context.beginPath(); context.arc(o.x * sx, o.y * sy, 2.5, 0, Math.PI * 2); context.fill();
      context.strokeStyle = '#8be3be'; context.beginPath(); context.moveTo(o.x * sx, o.y * sy);
      context.lineTo(o.x * sx + Math.cos(o.heading) * 7, o.y * sy + Math.sin(o.heading) * 7); context.stroke();
    }
  }
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
send({ type: 'create', seed: 42, config: {} });
