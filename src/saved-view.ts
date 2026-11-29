import { savedComparisonContent } from './saved-report.js';
import { showTrends } from './trends.js';
import type { SavedComparison } from './saved-comparison.js';

export function setupSavedComparison() {
  const input = document.getElementById('saved-experiments') as HTMLInputElement;
  const status = document.getElementById('saved-load-status')!;
  const view = document.getElementById('saved-results')!;
  let generation = 0;
  let worker: Worker | undefined;
  input.onchange = async () => {
    const current = ++generation;
    worker?.terminate(); worker = undefined;
    view.replaceChildren();
    const files = Array.from(input.files ?? []);
    if (!files.length) { status.textContent = 'Select saved JSON artifacts.'; return; }
    status.textContent = 'Loading saved experiments…';
    try {
      const artifacts = await Promise.all(files.map(async file => JSON.parse(await file.text()) as unknown));
      if (current !== generation) return;
      worker = new Worker(new URL('./saved-worker.ts', import.meta.url), { type: 'module' });
      const active = worker;
      const fail = (message: string) => { if (current === generation) { view.replaceChildren(); status.textContent = message; active.terminate(); } };
      active.onerror = event => fail(`Comparison worker failed: ${event.message}`);
      active.onmessage = (event: MessageEvent<{ result?: SavedComparison; error?: string }>) => {
        if (current !== generation) return;
        if (!event.data.result) { fail(event.data.error ?? 'Comparison worker returned no result'); return; }
        const result = event.data.result;
        view.innerHTML = savedComparisonContent(result);
        view.querySelectorAll<HTMLElement>('[data-saved-trends]').forEach(container => {
          const history = result.histories[Number(container.dataset.savedTrends)]!;
          if (history.state) showTrends(container, history.state.measurements);
        });
        status.textContent = `Loaded ${files.length} artifacts. ${result.histories.length} history records; see comparability checks before interpreting differences.`;
        active.terminate();
      };
      active.postMessage(artifacts);
    } catch (error) {
      if (current === generation) status.textContent = error instanceof Error ? error.message : String(error);
    }
  };
}
