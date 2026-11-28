import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { cpus, platform, release, arch, totalmem, freemem, loadavg } from 'node:os';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { benchmark } from '../build/src/benchmark.js';

const flags = {};
const defaults = { output: 'benchmarks/local', config: 'benchmarks/sustained-500.json', repetitions: 3,
  'warmup-ticks': 120, ticks: 600, 'sample-ticks': 60, 'memory-ticks': 3600,
  'ui-warmup-ms': 3000, 'ui-ms': 15000, mode: 'all', seed: 42 };
for (let i = 2; i < process.argv.length; i += 2) {
  const key = process.argv[i].replace(/^--/, '');
  if (!process.argv[i].startsWith('--') || !(key in defaults) || flags[key] !== undefined || process.argv[i + 1] === undefined) throw Error(`Invalid option: ${key}`);
  flags[key] = process.argv[i + 1];
}
const settings = { ...defaults, ...flags };
for (const [key, value] of Object.entries(defaults)) if (typeof value === 'number') {
  settings[key] = Number(settings[key]);
  if (!Number.isSafeInteger(settings[key]) || settings[key] < (key === 'seed' || key === 'warmup-ticks' ? 0 : 1)) throw Error(`Invalid ${key}`);
}
if (!['all', 'node', 'browser', 'memory', 'ui'].includes(settings.mode)) throw Error('mode must be all, node, browser, ui or memory');
const config = JSON.parse(readFileSync(settings.config, 'utf8'));
const options = { seed: settings.seed, config, warmupTicks: settings['warmup-ticks'],
  measurementTicks: settings.ticks, sampleTicks: settings['sample-ticks'] };
const output = resolve(settings.output);
mkdirSync(output, { recursive: true });
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const report = { schemaVersion: 1, completed: false, recordedAt: new Date().toISOString(), settings,
  source: { commit: git('rev-parse', 'HEAD'), dirty: !!git('status', '--porcelain'),
    instrumentSha256: createHash('sha256').update(readFileSync('scripts/benchmark.mjs')).update(readFileSync('src/benchmark.ts')).update(readFileSync('src/benchmark-worker.ts')).digest('hex'),
    experimentSha256: createHash('sha256').update(readFileSync('src/experiment.ts')).digest('hex') },
  environment: { platform: platform(), release: release(), arch: arch(), node: process.version,
    cpu: cpus()[0]?.model, logicalCPUs: cpus().length, totalMemoryBytes: totalmem(), freeMemoryBytes: freemem(),
    loadAverage: loadavg(), nodeFlags: process.execArgv }, node: [], browser: [], memory: null };
const fingerprint = state => createHash('sha256').update(JSON.stringify(state)).digest('hex');
function retain(result) {
  const { state, ...measurement } = result;
  return { ...measurement, finalStateSha256: fingerprint(state) };
}
function save() {
  writeFileSync(`${output}/report.json`, JSON.stringify(report, null, 2) + '\n');
  const escaped = JSON.stringify(report, null, 2).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  writeFileSync(`${output}/report.html`, `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Laptop benchmark</title><style>body{font:16px system-ui;max-width:1000px;margin:2rem auto;padding:1rem}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style><h1>Laptop benchmark</h1><p>Separate unpaced simulation, memory/retention, and paced browser UI measurements. See docs/benchmarks.md for definitions and limitations. No timing acceptance thresholds.</p><pre>${escaped}</pre></html>`);
}
if (settings.mode === 'all' || settings.mode === 'node') {
  for (let i = 0; i < settings.repetitions; i++) {
    console.error(`Node throughput ${i + 1}/${settings.repetitions}`);
    report.node.push(retain(benchmark(options)));
    if (report.node.some(r => r.finalStateSha256 !== report.node[0].finalStateSha256)) throw Error('Same-engine replay mismatch');
    save();
  }
}
if (settings.mode === 'all' || settings.mode === 'memory') {
  if (!global.gc) throw Error('Memory measurements require node --expose-gc');
  console.error('Node memory/retention (separate from throughput)');
  report.memory = retain(benchmark({ ...options, measurementTicks: settings['memory-ticks'] }, () => {
    global.gc(); return process.memoryUsage();
  }));
  save();
}
if (settings.mode === 'all' || settings.mode === 'browser' || settings.mode === 'ui') {
  const { chromium } = await import('@playwright/test');
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5174', '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let serverOutput = ''; server.stdout.on('data', b => serverOutput += b); server.stderr.on('data', b => serverOutput += b);
  let browser;
  try {
    let ready = false;
    for (let i = 0; i < 100; i++) {
      if (server.exitCode !== null) throw Error(serverOutput);
      try { ready = (await fetch('http://127.0.0.1:5174')).ok; } catch { /* starting */ }
      if (ready) break;
      await new Promise(r => setTimeout(r, 100));
    }
    if (!ready) throw Error(`Vite did not start: ${serverOutput}`);
    browser = await chromium.launch({ headless: true });
    report.environment.browser = { version: browser.version(), headless: true, viewport: [1280, 720],
      server: 'Vite development server on loopback; no production build', deviceScaleFactor: 1 };
    for (let i = 0; settings.mode !== 'ui' && i < settings.repetitions; i++) {
      console.error(`Browser worker throughput ${i + 1}/${settings.repetitions}`);
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
      // Empty page: no default simulation or rendering competes with the unpaced worker.
      await page.goto('http://127.0.0.1:5174/benchmarks/blank.html');
      const workerResult = await page.evaluate(options => new Promise((resolve, reject) => {
        const worker = new Worker('/src/benchmark-worker.ts', { type: 'module' });
        worker.onmessage = ({ data }) => { worker.terminate(); data.error ? reject(Error(data.error)) : resolve(data.result); };
        worker.onerror = e => { worker.terminate(); reject(Error(e.message)); };
        worker.postMessage(options);
      }), options);
      // Compare scientific output, not clock readings; allow recorded cross-engine floating-point differences.
      const reference = benchmark(options).state;
      let maxAbsoluteDifference = 0;
      function compare(a, b, path = 'state') {
        if (typeof a === 'number' && typeof b === 'number') {
          const difference = Math.abs(a - b); maxAbsoluteDifference = Math.max(maxAbsoluteDifference, difference);
          if (!Number.isFinite(difference) || difference > 1e-9) throw Error(`Cross-engine mismatch ${path}: ${a} != ${b}`);
        } else if (a && b && typeof a === 'object' && typeof b === 'object') {
          if (JSON.stringify(Object.keys(a)) !== JSON.stringify(Object.keys(b))) throw Error(`Shape mismatch ${path}`);
          for (const key of Object.keys(a)) compare(a[key], b[key], `${path}.${key}`);
        } else if (a !== b) throw Error(`Mismatch ${path}`);
      }
      compare(workerResult.state, reference);
      report.browser.push({ worker: retain(workerResult), crossEngineReplay: { tolerance: 1e-9, maxAbsoluteDifference } });
      await page.close(); save();
    }
    // Rendering and actual controls are measured in the ordinary application, separately from unpaced runs.
    for (let i = 0; i < settings.repetitions; i++) {
      console.error(`Paced browser UI ${i + 1}/${settings.repetitions}`);
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
      const errors = []; page.on('pageerror', e => errors.push(String(e)));
      await page.goto('http://127.0.0.1:5174');
      await page.getByText('Experiment configuration (JSON overrides)', { exact: true }).click();
      await page.getByLabel('Configuration', { exact: true }).fill(JSON.stringify(config));
      await page.getByLabel('Seed', { exact: true }).fill(String(settings.seed));
      await page.getByRole('button', { name: 'Start new experiment' }).click();
      const warmupAt = performance.now();
      await page.waitForTimeout(settings['ui-warmup-ms']);
      const actualWarmupMs = performance.now() - warmupAt;
      const environment = await page.evaluate(() => ({ userAgent: navigator.userAgent,
        hardwareConcurrency: navigator.hardwareConcurrency, visibility: document.visibilityState, devicePixelRatio }));
      await page.evaluate(() => {
        const start = performance.now(); let last = start, expected = start + 100;
        const m = { start, frames: [], delays: [], populations: [], ticks: [], stopped: false };
        window.benchmarkMetrics = m;
        const frame = now => { if (!m.stopped) { m.frames.push(now - last); last = now; requestAnimationFrame(frame); } };
        requestAnimationFrame(frame);
        m.timer = setInterval(() => {
          const now = performance.now(); m.delays.push(Math.max(0, now - expected)); expected = now + 100;
          m.populations.push({ wallMs: now - start, text: document.querySelector('#ecology').textContent });
          m.ticks.push({ wallMs: now - start, tick: Number(document.querySelector('#status').dataset.tick) });
        }, 100);
      });
      const selectionAckMs = [];
      const uiStart = performance.now();
      for (let j = 0; j < 5; j++) {
        await page.waitForTimeout(settings['ui-ms'] / 5);
        const at = performance.now();
        await page.getByLabel('Selected organism').selectOption(String(j + 1));
        await page.waitForFunction(id => document.querySelector('#neural-status').textContent.startsWith('Live snapshot') &&
          document.querySelector('#selected').textContent.startsWith(`Organism ${id} ·`), j + 1);
        selectionAckMs.push(performance.now() - at);
      }
      const ui = await page.evaluate(() => {
        const m = window.benchmarkMetrics; m.stopped = true; clearInterval(m.timer);
        const percentile = (xs, q) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * q))] ?? null;
        return { wallMs: performance.now() - m.start, frames: m.frames.length, frameP50Ms: percentile(m.frames, .5),
          frameP95Ms: percentile(m.frames, .95), frameP99Ms: percentile(m.frames, .99),
          heartbeatDelayP95Ms: percentile(m.delays, .95), heartbeatDelayMaxMs: Math.max(...m.delays),
          populationSamples: m.populations, tickSamples: m.ticks,
          mainThreadHeapUsedBytes: performance.memory?.usedJSHeapSize ?? null };
      });
      const at = performance.now(); await page.getByRole('button', { name: 'Pause', exact: true }).click();
      await page.waitForFunction(() => document.querySelector('#status').textContent.startsWith('Paused'));
      const pauseAckMs = performance.now() - at;
      const downloadEvent = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download run record' }).click();
      const stream = await (await downloadEvent).createReadStream();
      let data = ''; for await (const chunk of stream) data += chunk;
      const record = JSON.parse(data);
      report.browser[i] ??= {};
      report.browser[i].ui = { requestedWarmupMs: settings['ui-warmup-ms'], actualWarmupMs, requestedMeasurementMs: settings['ui-ms'],
        ...ui, driverWallMs: performance.now() - uiStart, selectionAckMs, pauseAckMs, environment, errors,
        seed: record.state.seed, finalTick: record.state.tick, config: record.state.config, simulationVersion: record.state.simulationVersion,
        finalPopulation: record.state.organisms.length, outcome: record.state.outcome };
      if (errors.length || record.outcome !== 'running') throw Error(`UI failed: ${errors} ${record.outcome}`);
      await page.close(); save();
    }
  } finally { await browser?.close(); server.kill(); }
}
report.completed = true;
save();
console.error(`Wrote ${output}/report.json and report.html`);
