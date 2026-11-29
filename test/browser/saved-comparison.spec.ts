import { test, expect } from '@playwright/test';
import { runBatch, createExperiment, branchExperiment } from '../../src/experiment.js';

test('saved results show separate trends, unmatched evaluations, branch timing and failures on narrow screens', async ({ page }) => {
  const options = { batchId: '<saved>', seeds: [42], ticks: 3, sampleTicks: [1], samplingPolicy: 'lowest-id-descendant' as const, baselineId: 0,
    config: { population: 1, initialEnergy: 80, reproductionThreshold: 80, metabolismRate: 0, movementCost: 0, consumptionRate: 0, mutationProbability: 0 },
    evaluation: { environmentSeeds: [101, 102], durationTicks: 2, initialEnergy: 50, playbackIntervalTicks: 2 } };
  const original = createExperiment({ seed: 44, runId: 'original', config: options.config }); original.advance(1);
  const branch = branchExperiment(original.checkpoint(), { runId: 'scarcity', changes: { foodReplenishmentRate: 0 } }); branch.advance(1);
  const artifacts = [runBatch(options), runBatch({ ...options, batchId: 'unmatched', evaluation: { ...options.evaluation, environmentSeeds: [201, 202] } }),
    original.checkpoint(), branch.checkpoint(), runBatch({ ...options, batchId: 'failed', config: { hiddenUnits: 0 } })];
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/');
  await page.getByLabel('Load saved experiments').setInputFiles(artifacts.map((value, i) => ({ name: `${i}.json`, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value)) })));
  const view = page.getByRole('region', { name: 'Saved experiments' });
  await expect(view.getByRole('heading', { name: 'Saved experiment comparison', exact: true })).toBeVisible();
  await expect(view).toContainText('Distinct seed histories (upper bound): 2');
  await expect(view).toContainText('Not comparable');
  await expect(view).toContainText('Unmatched evaluation');
  await expect(view).toContainText('software-failure');
  await expect(view.getByRole('heading', { name: 'Intervention timing and changes' })).toBeVisible();
  await expect(view).toContainText('"foodReplenishmentRate": 0');
  await expect(view.getByRole('img', { name: 'Population over simulated seconds' })).toHaveCount(4);
  await expect(view.getByRole('table', { name: 'Saved sample outcomes' }).first()).toContainText('0');
  await view.getByText('Controllers, trial identities, metrics and protocol at tick 1', { exact: true }).first().click();
  await expect(view).toContainText('<saved>:run-0:seed-42:tick-1:trial-0-seed-101');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByLabel('Load saved experiments').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"runs":[]}') });
  await expect(page.locator('#saved-load-status')).toContainText('Invalid saved experiment');
  await expect(view.getByRole('heading', { name: 'Saved experiment comparison', exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});
