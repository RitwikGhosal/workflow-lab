import type { Feedback } from './learning-recording.js';

export interface MutationObservation {
  id: number; birthTick: number; displacement: number[]; performanceDelta: number; feedback: Feedback | null;
}
export interface DirectionOptions {
  cutoffTick: number; followUpTicks: number; weights: Feedback; reproductionScale: number;
}
export interface Direction { vector: number[] | null; norm: number | null; weightMass: number; contributingEvents: number }
export function validateFeedback(weights: Feedback, reproductionScale: number): void {
  if (!weights || Object.keys(weights).sort().join(',') !== 'energy,reproduction,survival' ||
      Object.values(weights).some(w => !Number.isFinite(w) || Math.abs(w) > 1e6) ||
      !Number.isFinite(reproductionScale) || reproductionScale < 1e-6 || reproductionScale > 1e6)
    throw new Error('Feedback range: finite absolute weights <= 1e6 and reproductionScale in [1e-6, 1e6] required');
}
const names = ['performance', 'energy', 'survival', 'reproduction', 'combined'] as const;
type Name = typeof names[number];
export const mean = (values: number[]): number | null => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
export const norm = (values: number[]): number => Math.hypot(...values);
const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i]!, 0);

function direction(rows: MutationObservation[], weight: (row: MutationObservation) => number): Direction {
  const weights = rows.map(weight);
  const mass = weights.reduce((sum, w) => sum + Math.abs(w), 0);
  if (!Number.isFinite(mass)) throw new Error('Nonfinite weighted signal; unsupported numerical range');
  if (!mass) return { vector: null, norm: null, weightMass: 0, contributingEvents: 0 };
  const vector = rows[0]!.displacement.map((_, j) => rows.reduce((sum, row, i) => sum + weights[i]! * row.displacement[j]!, 0) / mass);
  if (vector.some(v => !Number.isFinite(v))) throw new Error('Nonfinite direction; unsupported numerical range');
  return { vector, norm: norm(vector), weightMass: mass, contributingEvents: weights.filter(w => w !== 0).length };
}
export function cosine(a: Direction, b: Direction): number | null {
  return a.vector && b.vector && a.norm && b.norm ? Math.max(-1, Math.min(1, dot(a.vector, b.vector) / a.norm / b.norm)) : null;
}
function predict(direction: Direction, rows: MutationObservation[]) {
  const pairs = rows.map(row => ({ id: row.id, score: direction.vector && direction.norm ? dot(direction.vector, row.displacement) / direction.norm : null,
    actual: row.performanceDelta }));
  const usable = pairs.filter((p): p is { id: number; score: number; actual: number } => p.score !== null);
  const x = mean(usable.map(p => p.score)); const y = mean(usable.map(p => p.actual));
  let correlation: number | null = null;
  if (usable.length >= 2) {
    const xx = usable.reduce((sum, p) => sum + (p.score - x!) ** 2, 0);
    const yy = usable.reduce((sum, p) => sum + (p.actual - y!) ** 2, 0);
    if (xx > 0 && yy > 0) correlation = Math.max(-1, Math.min(1, usable.reduce((sum, p) => sum + (p.score - x!) * (p.actual - y!), 0) / Math.sqrt(xx * yy)));
  }
  const signed = usable.filter(p => p.score !== 0 && p.actual !== 0);
  return { pairs, correlation, correctSigns: signed.filter(p => Math.sign(p.score) === Math.sign(p.actual)).length,
    signCount: signed.length, ties: usable.length - signed.length,
    zeroPredictionMSE: mean(rows.map(row => row.performanceDelta ** 2)),
    status: !direction.norm ? 'no-direction' : rows.length < 2 ? 'insufficient-test-events' : correlation === null ? 'constant-score-or-outcome' : 'available' };
}

/** All weights/directions are frozen on early completed windows before later labels are read. */
export function analyzeDirections(rows: MutationObservation[], options: DirectionOptions) {
  validateFeedback(options.weights, options.reproductionScale);
  const train = rows.filter(row => row.birthTick + options.followUpTicks <= options.cutoffTick && row.feedback !== null);
  const test = rows.filter(row => row.birthTick > options.cutoffTick);
  const excluded = rows.filter(row => !train.includes(row) && !test.includes(row));
  const weights: Record<Name, (row: MutationObservation) => number> = {
    performance: row => row.performanceDelta, energy: row => row.feedback!.energy,
    survival: row => row.feedback!.survival, reproduction: row => row.feedback!.reproduction / options.reproductionScale,
    combined: row => row.feedback!.energy * options.weights.energy + row.feedback!.survival * options.weights.survival +
      row.feedback!.reproduction / options.reproductionScale * options.weights.reproduction,
  };
  const directions = Object.fromEntries(names.map(name => [name, direction(train, weights[name])])) as Record<Name, Direction>;
  const alignment = Object.fromEntries(names.filter(name => name !== 'performance').map(name => [name, cosine(directions.performance, directions[name])])) as Record<Exclude<Name, 'performance'>, number | null>;
  const prediction = Object.fromEntries(names.map(name => [name, predict(directions[name], test)])) as Record<Name, ReturnType<typeof predict>>;
  return { trainIds: train.map(row => row.id), testIds: test.map(row => row.id), excludedIds: excluded.map(row => row.id),
    directions, positivePerformanceDirection: direction(train, row => Math.max(0, row.performanceDelta)), alignment, prediction };
}

export function mutationStatistics(displacements: number[][]) {
  const n = displacements.length;
  const d = displacements[0]?.length ?? 0;
  const center = Array.from({ length: d }, (_, j) => mean(displacements.map(v => v[j]!))!);
  const covariance = n < 2 ? null : center.map((_, j) => center.map((__, k) =>
    displacements.reduce((sum, v) => sum + (v[j]! - center[j]!) * (v[k]! - center[k]!), 0) / (n - 1)));
  const lengths = displacements.map(norm);
  return { count: n, zeroChanges: lengths.filter(v => v === 0).length, meanDisplacement: mean(lengths),
    maxDisplacement: n ? Math.max(...lengths) : null, meanVector: n ? center : null, covariance };
}
