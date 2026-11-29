import type { BranchOptions, Config, ExperimentCheckpoint, Inspection, State } from './experiment.js';
import type { ComparisonOptions, ComparisonReport } from './evaluation.js';
export type Request = { type: 'preserve-branch-point' } | { type: 'branch'; options: BranchOptions } | { type: 'activate-history'; runId: string } | { type: 'save-checkpoint' } | { type: 'load-checkpoint'; checkpoint: unknown } | { type: 'create'; seed: number; config: Partial<Config> } |
  { type: 'compare'; options: ComparisonOptions; requestId: number } |
  { type: 'pause' | 'resume' } | { type: 'select' | 'sample'; id: number };
export type Reply = { type: 'branch-status'; message: string } | { type: 'checkpoint'; checkpoint: ExperimentCheckpoint } | { type: 'checkpoint-loaded' } |
  { type: 'checkpoint-error'; message: string } | { type: 'state'; state: State; inspection: Inspection | null; paused: boolean; ticksPerSecond: number; histories: { runId: string; tick: number; outcome: State['outcome'] }[] } |
  { type: 'comparison'; report: ComparisonReport; requestId: number } |
  { type: 'comparison-error'; message: string; requestId: number } |
  { type: 'error'; message: string } | { type: 'sample-error'; message: string };
