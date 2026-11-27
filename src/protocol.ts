import type { Config, State } from './experiment.js';
export type Request = { type: 'create'; seed: number; config: Partial<Config> } | { type: 'pause' | 'resume' };
export type Reply = { type: 'state'; state: State; paused: boolean; ticksPerSecond: number } | { type: 'error'; message: string };
