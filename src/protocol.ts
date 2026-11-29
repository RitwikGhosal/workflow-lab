import type { Config, ExperimentCheckpoint, Inspection, State } from './experiment.js';
import type { ComparisonOptions, ComparisonReport } from './evaluation.js';
export type Request = { type: 'save-checkpoint' } | { type: 'load-checkpoint'; checkpoint: unknown } | { type: 'create'; seed: number; config: Partial<Config> } |
  { type: 'compare'; options: ComparisonOptions; requestId: number } |
  { type: 'pause' | 'resume' } | { type: 'select' | 'sample'; id: number };
export type Reply = { type: 'checkpoint'; checkpoint: ExperimentCheckpoint } | { type: 'checkpoint-loaded' } |
  { type: 'checkpoint-error'; message: string } | { type: 'state'; state: State; inspection: Inspection | null; paused: boolean; ticksPerSecond: number } |
  { type: 'comparison'; report: ComparisonReport; requestId: number } |
  { type: 'comparison-error'; message: string; requestId: number } |
  { type: 'error'; message: string } | { type: 'sample-error'; message: string };
