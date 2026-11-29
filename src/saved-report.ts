import type { SavedComparison, SavedHistory } from './saved-comparison.js';

const escape = (value: unknown) => String(value).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const json = (value: unknown) => `<pre>${escape(JSON.stringify(value, null, 2))}</pre>`;
const table = (caption: string, headings: string[], rows: unknown[][]) => `<div class="saved-scroll"><table><caption>${escape(caption)}</caption><thead><tr>${headings.map(h => `<th>${escape(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(v => `<td>${escape(v ?? 'Unavailable')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
function interventions(history: SavedHistory): string {
  const records = [];
  for (let state = history.state; state?.branch; state = state.branch.parentCheckpoint.state)
    records.unshift({ branchRunId: state.runId, parentRunId: state.branch.parentCheckpoint.state.runId,
      tick: state.branch.tick, seconds: state.branch.tick * state.config.tickSeconds, changes: state.branch.changes });
  return records.length ? `<h4>Intervention timing and changes</h4>${json(records)}` : '<p>No recorded interventions.</p>';
}
export function savedComparisonContent(result: SavedComparison): string {
  const histories = result.histories.map((history, index) => {
    const state = history.state;
    const points = state ? (state.measurements.history.at(-1)?.tick === state.tick ? state.measurements.history : [...state.measurements.history, state.measurements.current]) : [];
    return `<article class="saved-history"><h3>${index + 1}. ${escape(history.runId)}</h3>
      <p>Artifact ${history.artifactIndex + 1} · Seed ${history.seed} · Status: ${escape(history.status)} · Actual tick: ${state?.tick ?? 'Unavailable'} · Requested horizon: ${history.requestedTicks === undefined ? 'Not retained in artifact' : `${history.requestedTicks} ticks`}
      ${history.startTick === undefined ? '' : ` · Recorded advance starts at tick ${history.startTick}; requested ${history.requestedAdvanceTicks} additional ticks`}</p>
      <p>${escape(history.error ?? '')}</p><p>Sampling policy: ${escape(history.samplingPolicy)}.</p>
      ${interventions(history)}
      <h4>Population and ecological trends</h4><div data-saved-trends="${index}"></div>
      ${table('Ecological observations (cumulative lifetime means include deaths)', ['Tick', 'Seconds', 'Outcome', 'Population (organisms)', 'Births', 'Deaths', 'Founder survival (fraction)', 'Lifetime (seconds / organism born)', 'Food (energy / organism born)', 'Spent (energy / organism born)'], points.map(p => [p.tick, p.seconds, p.outcome, p.ecosystem.population, p.ecosystem.births, p.ecosystem.deaths, p.survival.founderSurvivalFraction, p.survival.meanObservedLifetimeSeconds, p.foraging.meanFoodAcquired, p.foraging.meanEnergySpent]))}
      <h4>Matched individual foraging evaluations</h4>
      <p>Reproduction disabled. Differences are descendant minus baseline, averaged within each sample across paired trials. Zero and negative differences are valid null or adverse results. Missing evaluations are unavailable.</p>
      ${table('Saved sample outcomes', ['Tick', 'Status', 'Trials', 'Survival difference (seconds)', 'Food difference (energy)', 'Expenditure difference (energy)', 'Reason'], history.evaluations.map(e => [e.tick, e.status, e.trialIds.length, e.delta?.survivalSeconds, e.delta?.foodAcquired, e.delta?.energySpent, e.reason ?? 'Retained without winner claims']))}
      ${history.evaluations.flatMap(e => e.report ? [`<details><summary>Controllers, trial identities, metrics and protocol at tick ${e.tick}</summary>${table('Per-trial controller outcomes', ['Scoped trial ID', 'Environment seed', 'Controller', 'Controller identity', 'Survival (seconds)', 'Food acquired (energy)', 'Spent (energy)', 'Survived horizon', 'Death tick'], e.report.trials.flatMap((t, i) => (['baseline', 'descendant'] as const).map(role => [e.trialIds[i], t.environmentSeed, role, role === 'baseline' ? e.report!.baseline.id : `sample ${e.report!.descendant.sampleId}, organism ${e.report!.descendant.source.id}`, t[role].metrics.survivalSeconds, t[role].metrics.foodAcquired, t[role].metrics.energySpent, t[role].metrics.survivedHorizon, t[role].metrics.deathTick ?? 'none']))) }${json(e.report)}</details>`] : []).join('')}
      <details><summary>Effective configuration and complete history provenance</summary>${json(history)}</details></article>`;
  }).join('');
  return `<h2>Saved experiment comparison</h2><p>${result.histories.length} saved history records · Distinct seed histories (upper bound): ${result.distinctSeedHistories}. Shared-history branches and replays are not independent evolutionary runs.</p>
    ${result.limitations.map(l => `<p>${escape(l)}</p>`).join('')}
    <h3>Comparability checks</h3>${result.pairs.map(pair => `<section><h4>${pair.left + 1} versus ${pair.right + 1}: ${escape(pair.relationship)}</h4>
      ${pair.warnings.map(w => `<p>${escape(w)}</p>`).join('')}
      ${table('Configuration differences', ['Parameter', 'Left', 'Right'], pair.configDifferences.map(d => [d.parameter, d.left, d.right]))}
      ${table('Evaluation matching (saved sample indices)', ['Left sample', 'Right sample', 'Matched', 'Reasons'], pair.evaluations.map(e => [e.left + 1, e.right + 1, e.matched ? 'Matched protocol' : 'Not comparable', e.reasons.join(' ') || 'Same recorded evaluation protocol, sampling tick and policies; histories remain the unit of replication.']))}</section>`).join('')}
    <div class="saved-grid">${histories}</div><details><summary>Original artifacts (unaltered, including requested protocols and saved summaries)</summary>${json(result.artifacts)}</details>`;
}
export function renderSavedComparison(result: SavedComparison): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Saved experiment comparison</title><style>body{font:16px/1.5 system-ui;max-width:1200px;margin:auto;padding:1rem}section,article{min-width:0;border-top:1px solid #aaa}h3,h4,p{overflow-wrap:anywhere}.saved-scroll,pre{max-width:100%;overflow:auto}table{border-collapse:collapse;width:100%}td,th{padding:.4rem;border:1px solid #aaa;text-align:left}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style></head><body>${savedComparisonContent(result)}</body></html>`;
}
