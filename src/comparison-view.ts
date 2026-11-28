import type { State } from './experiment.js';
import type { ComparisonOptions, ComparisonReport, EvaluationFrame } from './evaluation.js';
import { drawFood, drawOrganism } from './world-drawing.js';

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export function setupComparison(send: (options: ComparisonOptions, requestId: number) => void) {
  let report: ComparisonReport | undefined;
  let source: State | undefined;
  let requestId = 0;
  let pending = false;
  let available = true;
  let timer: ReturnType<typeof setInterval> | undefined;
  const button = element<HTMLButtonElement>('compare');
  const baseline = element<HTMLSelectElement>('baseline-selection');
  const trial = element<HTMLSelectElement>('evaluation-trial');
  const slider = element<HTMLInputElement>('playback-frame');
  const play = element<HTMLButtonElement>('play-comparison');
  const status = element('comparison-status');
  function stop() { clearInterval(timer); timer = undefined; play.textContent = 'Play comparison'; }
  function refreshButton() { button.disabled = pending || !available || !source?.samples.length; }
  function drawFrame(id: string, frame: EvaluationFrame) {
    if (!report) return;
    const canvas = element<HTMLCanvasElement>(`${id}-playback`);
    const context = canvas.getContext('2d')!;
    const config = report.protocol.config;
    context.fillStyle = '#101d29'; context.fillRect(0, 0, canvas.width, canvas.height);
    drawFood(context, config, frame.food);
    const o = frame.organism;
    if (o) drawOrganism(context, config, o, 5, 12);
    element(`${id}-frame`).textContent = o ? `Alive · Energy ${o.energy.toFixed(2)} · x ${o.x.toFixed(2)}, y ${o.y.toFixed(2)} · Speed ${o.speed.toFixed(2)} units/s` : 'Dead · No living organism';
  }
  function showFrame() {
    const pair = report?.trials[Number(trial.value)];
    if (!pair || !report) return;
    const index = Number(slider.value);
    const frame = pair.baseline.frames[index]!;
    element('playback-time').textContent = `Seed ${pair.environmentSeed} · Tick ${frame.elapsedTicks} / ${report.protocol.durationTicks} · ${(frame.elapsedTicks * report.protocol.config.tickSeconds).toFixed(3)} simulated s`;
    drawFrame('baseline', frame); drawFrame('descendant', pair.descendant.frames[index]!);
  }
  slider.oninput = () => { stop(); showFrame(); };
  trial.onchange = () => { stop(); slider.value = '0'; showFrame(); };
  play.onclick = () => {
    if (timer) { stop(); return; }
    if (Number(slider.value) === Number(slider.max)) slider.value = '0';
    play.textContent = 'Pause comparison'; showFrame();
    timer = setInterval(() => {
      slider.value = String(Number(slider.value) + 1); showFrame();
      if (Number(slider.value) >= Number(slider.max)) stop();
    }, 150);
  };
  function clearReport() {
    stop(); report = undefined;
    element('comparison-results').replaceChildren(); element('comparison-provenance').textContent = '';
    element('comparison-playback').hidden = true;
  }
  element<HTMLFormElement>('comparison-form').onsubmit = event => {
    event.preventDefault(); clearReport(); pending = true; refreshButton();
    status.textContent = 'Running isolated matched trials…';
    send({ sampleId: Number(element<HTMLSelectElement>('saved-selection').value), baselineId: Number(baseline.value),
      environmentSeeds: element<HTMLInputElement>('evaluation-seeds').value.split(',').map(s => s.trim() ? Number(s) : NaN),
      durationTicks: Number(element<HTMLInputElement>('evaluation-duration').value),
      initialEnergy: Number(element<HTMLInputElement>('evaluation-energy').value),
      playbackIntervalTicks: Number(element<HTMLInputElement>('evaluation-interval').value) }, ++requestId);
  };
  return {
    update(state: State, canEvaluate = true) {
      source = state; available = canEvaluate;
      if (baseline.options.length !== state.initialControllers.length) {
        baseline.replaceChildren(...state.initialControllers.map(c => new Option(`Initial organism ${c.id}`, String(c.id))));
      }
      refreshButton();
    },
    clear() {
      requestId++; pending = false; source = undefined; baseline.replaceChildren(); clearReport(); refreshButton();
      status.textContent = 'Retain and select a descendant controller above.';
    },
    receive(id: number, result: ComparisonReport | string) {
      if (id !== requestId) return;
      pending = false; refreshButton();
      if (typeof result === 'string') { status.textContent = `Comparison failed: ${result}`; return; }
      report = result;
      status.textContent = `${report.trials.length} matched trials · Source tick ${report.source.tick} · Sample ${report.descendant.sampleId} vs initial organism ${report.baseline.id} · Reproduction disabled`;
      const table = document.createElement('table');
      const header = table.createTHead().insertRow();
      for (const label of ['Environment seed', 'Controller', 'Survival (s)', 'Survived horizon', 'Food acquired (energy)', 'Expenditure (energy)']) {
        const th = document.createElement('th'); th.scope = 'col'; th.textContent = label; header.append(th);
      }
      const body = table.createTBody();
      for (const pair of report.trials) for (const kind of ['baseline', 'descendant'] as const) {
        const m = pair[kind].metrics;
        const row = body.insertRow();
        for (const value of [pair.environmentSeed, kind, m.survivalSeconds.toFixed(3), m.survivedHorizon ? 'Yes' : `No (death tick ${m.deathTick})`, m.foodAcquired.toFixed(3), m.energySpent.toFixed(3)])
          row.insertCell().textContent = String(value);
      }
      element('comparison-results').replaceChildren(table);
      trial.replaceChildren(...report.trials.map((t, i) => new Option(`${t.trialId}`, String(i))));
      slider.max = String(report.trials[0]!.baseline.frames.length - 1); slider.value = '0';
      element('comparison-provenance').textContent = JSON.stringify({ schemaVersion: report.schemaVersion, source: report.source,
        baseline: report.baseline, descendant: report.descendant, protocol: report.protocol }, null, 2);
      element('comparison-playback').hidden = false; showFrame();
    },
    getReport: () => report,
  };
}
