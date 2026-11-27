import type { Config, Inspection, State } from './experiment.js';
export type Request = { type: 'create'; seed: number; config: Partial<Config> } |
  { type: 'pause' | 'resume' } | { type: 'select' | 'sample'; id: number };
export type Reply = { type: 'state'; state: State; inspection: Inspection | null; paused: boolean; ticksPerSecond: number } |
  { type: 'error'; message: string } | { type: 'sample-error'; message: string };
