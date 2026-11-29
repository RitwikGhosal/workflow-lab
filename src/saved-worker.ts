import { compareSavedExperiments } from './experiment.js';
self.onmessage = (event: MessageEvent<unknown[]>) => {
  try { self.postMessage({ result: compareSavedExperiments(event.data) }); }
  catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
};
