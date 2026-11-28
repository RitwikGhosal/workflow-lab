import { test, expect } from '@playwright/test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runBatch } from '../../src/experiment.js';
import { renderBatchReport } from '../../src/batch-report.js';

test('saved batch report opens offline on a narrow screen and exposes run variability and provenance', async ({ page }) => {
  const directory = mkdtempSync(join(tmpdir(), 'batch-browser-'));
  try {
    const report = runBatch({ batchId: '<batch>', seeds: [42, 43], ticks: 3, sampleTicks: [1, 3],
      samplingPolicy: 'lowest-id-descendant', baselineId: 0,
      config: { population: 1, initialEnergy: 80, reproductionThreshold: 80, metabolismRate: 0,
        movementCost: 0, consumptionRate: 0, mutationProbability: 0 },
      evaluation: { environmentSeeds: [101, 102], durationTicks: 4, initialEnergy: 50, playbackIntervalTicks: 4 } });
    const path = join(directory, 'batch.html');
    writeFileSync(path, renderBatchReport(report));
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(pathToFileURL(path).href);
    await expect(page.getByRole('heading', { name: 'Batch <batch>' })).toBeVisible();
    await expect(page.getByText('Independent evolutionary runs: 2.', { exact: false })).toBeVisible();
    await expect(page.getByRole('table').first()).toContainText('0 [0, 0]');
    await expect(page.getByText('evaluated', { exact: true })).toHaveCount(4);
    await page.getByText('Run configuration, controllers, matched trials and measurements', { exact: true }).first().click();
    await expect(page.locator('pre').first()).toContainText('environmentSeed');
    await expect(page.locator('pre').first()).toContainText(report.runs[0]!.samples[0]!.trialIds[0]!);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { rmSync(directory, { recursive: true }); }
});
