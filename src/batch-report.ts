import type { BatchReport } from './batch.js';

const escape = (value: unknown) => String(value).replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);

/** Self-contained report: works offline under file:// with no scripts or dependencies. */
export function renderBatchReport(report: BatchReport): string {
  const columns = '<th>Survival (seconds)</th><th>Food acquired (energy)</th><th>Energy spent (energy)</th>';
  const keys = ['survivalSeconds', 'foodAcquired', 'energySpent'] as const;
  const summary = report.summary.map(row => `<tr><td>${row.tick}</td><td>${row.includedRuns}</td>${keys.map(key => {
    const range = row[key];
    return `<td>${range ? `${range.mean} [${range.min}, ${range.max}]` : 'No evaluated runs'}</td>`;
  }).join('')}<td>${escape(row.excludedRunIds.join(', ') || 'None')}</td></tr>`).join('');
  const runs = report.runs.map(run => `<section><h2>${escape(run.runId)}</h2>
    <p>Seed ${run.seed} · Status: ${escape(run.status)} · Actual tick: ${run.state?.tick ?? 'unavailable'}</p>
    ${run.error ? `<p>Software failure: ${escape(run.error)}</p>` : ''}
    <div class="scroll"><table><caption>Per-run outcomes: mean paired descendant minus baseline differences</caption>
    <thead><tr><th>Scheduled tick</th><th>Sample status</th><th>Repeated trials</th>${columns}<th>Reason</th></tr></thead>
    <tbody>${run.samples.map(sample => `<tr><td>${sample.requestedTick}</td><td>${escape(sample.status)}</td>
      <td>${sample.trialIds.length}</td>${keys.map(key => `<td>${sample.delta?.[key] ?? 'Unavailable'}</td>`).join('')}
      <td>${escape(sample.reason ?? 'Included; zero and negative differences are retained')}</td></tr>`).join('')}</tbody></table></div>
    <details><summary>Run configuration, controllers, matched trials and measurements</summary><pre>${escape(JSON.stringify(run, null, 2))}</pre></details>
    </section>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Batch ${escape(report.protocol.batchId)}</title><style>
    body{font:16px system-ui,sans-serif;max-width:1100px;margin:auto;padding:1rem;line-height:1.5;color:#172635;background:#f6f8fa}
    section{border-top:1px solid #aebac4;margin-top:2rem}h1,h2{overflow-wrap:anywhere}table{border-collapse:collapse;width:100%}
    th,td{text-align:left;padding:.6rem;border:1px solid #aebac4}caption{text-align:left;font-weight:bold;margin:1rem 0}
    .scroll,pre{overflow:auto;max-width:100%}summary{cursor:pointer;padding:1rem 0}pre{background:white;padding:.5rem}
    </style></head><body><h1>Batch ${escape(report.protocol.batchId)}</h1>
    <p>Independent evolutionary runs: ${report.runs.length}. Simulation version: ${escape(report.simulationVersion)}.</p>
    <p>Each run is one evolutionary history. Repeated matched evaluation trials are averaged within each run first;
    the summary gives equal weight to each evaluated run and shows mean [minimum, maximum] across runs at each scheduled tick.
    These ranges describe observed variation, not confidence intervals. Missing samples are excluded explicitly, never replaced with zero.</p>
    <p>Differences are descendant minus initial controller. Zero, negative and mixed outcomes are valid;
    lower energy expenditure alone does not establish improvement. Isolated foraging with reproduction disabled
    does not establish competitive or reproductive superiority. Earlier completed samples remain included if a run stops later.</p>
    <div class="scroll"><table><caption>Variation across independent runs</caption><thead><tr><th>Tick</th><th>Included runs</th>${columns}<th>Excluded run identities</th></tr></thead><tbody>${summary}</tbody></table></div>
    ${runs}<details><summary>Batch protocol and sampling policy</summary><pre>${escape(JSON.stringify(report.protocol, null, 2))}</pre></details>
    </body></html>`;
}
