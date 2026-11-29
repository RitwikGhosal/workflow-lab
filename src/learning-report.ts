import type { LearningCurve, LearningReport, LearningRun } from './learning-dynamics.js';
import { mean } from './learning-statistics.js';

const escape = (value: unknown): string => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const number = (value: number | null | undefined) => value === null || value === undefined ? 'unavailable' : String(Number(value.toPrecision(6)));
const table = (caption: string, headings: string[], rows: unknown[][]) => `<div class="scroll"><table><caption>${escape(caption)}</caption><thead><tr>${headings.map(h => `<th>${escape(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(v => `<td>${escape(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

function learningPlot(curves: LearningCurve[], metric: 'meanFood' | 'meanSurvival'): string {
  const points = curves.flatMap(c => [c.ecological[metric], ...c.neutral.map(n => n.population[metric])]).filter((v): v is number => v !== null);
  const maxY = Math.max(1, ...points); const maxX = Math.max(1, ...curves.map(c => c.mutationExposure));
  const x = (v: number) => 70 + 590 * v / maxX;
  const y = (v: number) => 255 - 220 * v / maxY;
  const series = (values: { exposure: number; value: number | null }[], color: string, label: string) => {
    const valid = values.filter((p): p is { exposure: number; value: number } => p.value !== null);
    return `<polyline fill="none" stroke="${color}" stroke-width="2" points="${valid.map(p => `${x(p.exposure)},${y(p.value)}`).join(' ')}"/>` +
      valid.map(p => `<circle cx="${x(p.exposure)}" cy="${y(p.value)}" r="3" fill="${color}"><title>${label}: exposure ${p.exposure}, value ${p.value}</title></circle>`).join('');
  };
  const neutral = series(curves.map(c => ({ exposure: c.mutationExposure, value: mean(c.neutral.map(n => n.population[metric]).filter((v): v is number => v !== null)) })), '#a15c00', 'Neutral replicate mean');
  const ecological = series(curves.map(c => ({ exposure: c.mutationExposure, value: c.ecological[metric] })), '#1565a8', 'Ecological');
  const label = metric === 'meanFood' ? 'Mean food acquired (energy units)' : 'Mean survival (seconds)';
  return `<svg viewBox="0 0 710 320" role="img" aria-label="${label} against mutation exposure"><rect width="710" height="320" fill="white"/>
  <path d="M70 35V255H660" fill="none" stroke="#555"/>
  ${[0, .5, 1].map(f => `<text x="62" y="${y(f * maxY) + 4}" text-anchor="end">${number(f * maxY)}</text><text x="${x(f * maxX)}" y="277" text-anchor="middle">${number(f * maxX)}</text>`).join('')}
  <text x="70" y="20">${label}</text><text x="350" y="307" text-anchor="middle">Completed births / initial population</text>${neutral}${ecological}</svg>`;
}
function runSection(run: LearningRun): string {
  const directionRows = run.directions ? Object.entries(run.directions.directions).map(([name, d]) => {
    const p = run.directions!.prediction[name as keyof typeof run.directions.prediction];
    const alignment = name === 'performance' ? null : run.directions!.alignment[name as keyof typeof run.directions.alignment];
    return [name, d.contributingEvents, number(d.weightMass), number(d.norm), number(alignment), p.status, number(p.correlation), `${p.correctSigns}/${p.signCount}`, p.ties];
  }) : [];
  const curves = table('Population learning curves and matched mutation exposure',
    ['Requested tick', 'Actual tick', 'Status', 'Births', 'Exposure B/N₀', 'Living N', 'Sample n', 'Food mean', 'Survival mean (s)', 'Neutral food mean [min, max]', 'Neutral survival mean (s)'],
    run.curves.map(c => {
      const values = c.neutral.map(n => n.population.meanFood).filter((v): v is number => v !== null);
      return [c.tick, c.actualTick, c.status, c.births, number(c.mutationExposure), c.ecological.eligible, c.ecological.selectedIds.length,
        number(c.ecological.meanFood), number(c.ecological.meanSurvival), values.length ? `${number(mean(values))} [${number(Math.min(...values))}, ${number(Math.max(...values))}]` : 'unavailable',
        number(mean(c.neutral.map(n => n.population.meanSurvival).filter((v): v is number => v !== null)))];
    }));
  const mutations = table('Mutation outcomes (independently evaluated samples)',
    ['Group', 'Child', 'Parent', 'Birth tick', 'Parameter displacement L2', 'Mean food Δ', 'Energy feedback', 'Survival feedback', 'Raw offspring Δ (before scaling)'],
    run.mutations.map(m => [m.group, m.id, m.parentId, m.birthTick, number(Math.hypot(...m.displacement)), number(m.performanceDelta),
      number(m.feedback?.energy), number(m.feedback?.survival), number(m.feedback?.reproduction)]));
  const predictions = table('Raw later-mutation predictions: frozen earlier directions', ['Direction', 'Child', 'Projection score', 'Actual food Δ'],
    run.directions ? Object.entries(run.directions.prediction).flatMap(([name, p]) => p.pairs.map(pair => [name, pair.id, number(pair.score), number(pair.actual)])) : []);
  const rawMutations = table('Raw matched mutation trials', ['Group', 'Child', 'Parent', 'Environment seed', 'Parent food', 'Child food', 'Food Δ', 'Parent survival (s)', 'Child survival (s)'],
    run.mutations.flatMap(m => m.child.trials.map((t, i) => [m.group, m.id, m.parentId, t.environmentSeed,
      m.parent.trials[i]!.metrics.foodAcquired, t.metrics.foodAcquired, m.pairedFoodDifferences[i],
      m.parent.trials[i]!.metrics.survivalSeconds, t.metrics.survivalSeconds])));
  const rawPopulation = table('Raw population evaluation trials', ['Tick', 'Population', 'Controller', 'Environment seed', 'Food acquired', 'Food retained', 'Survival (s)', 'Energy spent'],
    run.curves.flatMap(c => [{ name: 'ecological', population: c.ecological }, ...c.neutral.map(n => ({ name: `neutral seed ${n.seed}`, population: n.population }))].flatMap(p =>
      p.population.controllers.flatMap(controller => controller.trials.map(t => [c.tick, p.name, controller.id, t.environmentSeed,
        t.metrics.foodAcquired, t.metrics.foodRetained, t.metrics.survivalSeconds, t.metrics.energySpent])))));
  return `<section><h2>${escape(run.runId)}</h2><p>Status: ${escape(run.status)}. ${escape(run.error ?? '')}</p>
    <p>Recorded births: ${run.recording?.births.length ?? 'unavailable'}; evaluated mutations: ${run.mutations.length}; positive / negative / tied: ${run.evaluatedOutcomes ? `${run.evaluatedOutcomes.positive} / ${run.evaluatedOutcomes.negative} / ${run.evaluatedOutcomes.tied}` : 'unavailable'}.
    Training / later test: ${run.directions?.trainIds.length ?? 0} / ${run.directions?.testIds.length ?? 0}; gap or censored events excluded: ${run.mutationSampling?.gapOrCensored ?? 'unavailable'}.
    Zero parameter changes: ${run.mutationStatistics?.zeroChanges ?? 'unavailable'}; mean displacement: ${number(run.mutationStatistics?.meanDisplacement)}.</p>
    <div class="plots">${learningPlot(run.curves, 'meanFood')}${learningPlot(run.curves, 'meanSurvival')}</div>
    <p><span class="eco">Blue: ecological population</span>; <span class="neutral">brown: neutral replicate mean</span>. Points are measured samples; lines only connect them. No uncertainty interval is implied.</p>
    ${curves}${mutations}
    ${table('Earlier-mutation directions, alignment and later predictive results', ['Signal', 'Contributing early events', 'Absolute weight sum', 'Direction norm', 'Cosine with performance', 'Prediction status', 'Later Pearson r', 'Correct signs / non-ties', 'Ties'], directionRows)}
    <p>Prediction scores are uncalibrated projections; they are not predicted energy units. The zero-change reference MSE is ${number(run.directions?.prediction.performance.zeroPredictionMSE)} (energy units squared).</p>
    <details><summary>Raw numerical prediction and trial tables</summary>${predictions}${rawMutations}${rawPopulation}</details></section>`;
}

/** Static, offline and dependency-free: full precision records remain in the final details. */
export function renderLearningReport(report: LearningReport): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Learning Dynamics: ${escape(report.protocol.id)}</title><style>
  body{font:15px system-ui,sans-serif;line-height:1.5;max-width:1150px;margin:auto;padding:1rem;color:#172635;background:#f6f8fa}
  section{border-top:1px solid #aebac4;margin-top:2rem}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{padding:.4rem;border:1px solid #b7c1ca;text-align:left}
  caption{text-align:left;font-weight:bold;margin:1rem 0}.scroll,pre{overflow:auto}pre{max-height:40rem;background:white;padding:1rem}
  svg{width:100%;font:12px system-ui}.plots{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr))}.eco{color:#1565a8}.neutral{color:#a15c00}summary{cursor:pointer;padding:.7rem 0}
  </style></head><body><h1>Learning Dynamics Report</h1><p>${escape(report.protocol.id)} · analysis ${report.analysisVersion} · simulation ${escape(report.simulationVersion)}.</p>
  <p>Purpose: test whether ecological feedback contains information about independently measured mutation effects, as groundwork for researching alternative learning algorithms. Baseline reproduction and mutations are unchanged; diagnostic evaluations never feed back into selection.</p>
  <p>Diagnostic work: ${report.actualEvaluationTicks} trial ticks; conservative budget projection ${report.estimatedMaxEvaluationTicks}; declared limit ${report.protocol.maxEvaluationTicks}.</p>
  ${report.runs.map(runSection).join('')}
  <h2>Definitions and limitations</h2>
  <p>All living individuals are eligible for uniform sampling without replacement, including founders and duplicate genotypes. Tick zero is the initial population baseline. Controller trials use identical held-out environments, equal initial energy and no reproduction. Food acquired at the fixed horizon is the performance signal; survival and energy are companion outcomes. Population means average environments within controllers, then sampled controllers. Each evolutionary history is a separate replication unit. Neutral replicates are averaged within a founder set; their min/max is descriptive, not a confidence interval.</p>
  <p>The neutral process uses uniform random parent and replacement choices, the existing mutation distribution and the same founders, with a fixed population size. It is matched to completed ecological births, not elapsed time. Different demographics, mutation depth and spatial inheritance limit causal interpretation. Extinct populations have unavailable living-controller performance, never an invented zero. Stopped or failed runs and partial archives remain visible.</p>
  <p>Ecological feedback is child-minus-parent over the same fixed post-birth window: energy = (retained food − movement − metabolism) / maxEnergy; survival = participating ticks / window ticks; reproduction = subsequent offspring / declared scale. Energy excludes reproduction costs and transfers. The focal birth is excluded from the parent's subsequent offspring count. Follow-up after individual death contributes zero; windows crossing the run horizon are censored, except after global extinction when future increments are known zero. Parents/children differ in age, initial energy and location, so feedback is observational.</p>
  <p>Signed direction = Σ(signal × parameter displacement) / Σ|signal|. Separate energy, survival, reproduction and declared combined directions are estimated. Cosines are unavailable for zero vectors. Training uses births whose full window ends by cutoff ${report.protocol.cutoffTick}; test births are strictly after the cutoff. No test mutation or label is used to fit directions or tune coefficients. Exact positive/negative/zero performance signs are descriptive, not statistical significance. Later mutations can share ancestry with earlier ones. Correlations and sign agreement are exploratory within-history tests, not independent evidence from every mutation.</p>
  <p>Short horizons can hide survival differences or yield no food acquisition. Isolated trials always have zero neighbour density and do not measure competitive fitness. The fixed environment panel is reused across time, not a claim of generalization to every environment. There is no learned update rule, adaptive mutation or requirement for positive results. A small pilot cannot establish a useful alternative learning algorithm. Full covariance, raw vectors, sampling counts, seeds, configurations and all negative results are preserved below and in the JSON companion.</p>
  <details><summary>Full precision numerical records, protocol and provenance</summary><pre>${escape(JSON.stringify(report, null, 2))}</pre></details>
  </body></html>`;
}
