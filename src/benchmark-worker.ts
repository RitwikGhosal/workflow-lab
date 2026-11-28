import { benchmark, type BenchmarkOptions } from './benchmark.js';
const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<BenchmarkOptions>) => void;
  postMessage: (data: unknown) => void;
};
scope.onmessage = ({ data }) => {
  try { scope.postMessage({ result: benchmark(data) }); }
  catch (error) { scope.postMessage({ error: String(error) }); }
};
