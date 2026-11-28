import { test, expect } from '@playwright/test';

test('browser compares retained descendants in matched trials, plays both histories and exports the shared report', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByText('Experiment configuration (JSON overrides)', { exact: true }).click();
  await page.getByLabel('Configuration', { exact: true }).fill(JSON.stringify({ population: 1,
    initialEnergy: 80, reproductionThreshold: 80, metabolismRate: 0, movementCost: 0,
    consumptionRate: 0, populationCeiling: 2 }));
  await page.getByRole('button', { name: 'Start new experiment' }).click();
  await expect(page.getByRole('status')).toContainText('Population ceiling');
  await page.getByLabel('Selected organism').selectOption('1');
  await page.getByRole('button', { name: 'Retain descendant controller' }).click();
  await expect(page.getByLabel('Saved controller', { exact: true })).toHaveValue('0');
  await page.getByLabel('Evaluation environment seeds').fill('101,102');
  await page.getByLabel('Evaluation duration (ticks)').fill('4');
  await page.getByLabel('Evaluation starting energy').fill('90');
  await page.getByLabel('Playback sampling interval (ticks)').fill('2');
  await page.getByRole('button', { name: 'Run matched comparison' }).click();
  await expect(page.locator('#comparison-status')).toContainText('2 matched trials');
  await expect(page.getByRole('img', { name: 'Initial controller playback' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Descendant controller playback' })).toBeVisible();
  await page.getByLabel('Playback frame').fill('2');
  await expect(page.locator('#playback-time')).toContainText('Tick 4');
  await expect(page.locator('#comparison-results')).toContainText('Survived horizon');
  await page.getByLabel('Evaluation trial').selectOption('1');
  await expect(page.locator('#playback-time')).toContainText('Seed 102');
  await page.getByRole('button', { name: 'Play comparison' }).click();
  await expect(page.locator('#playback-time')).toContainText('Tick 4');
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download run record' }).click();
  const stream = await (await downloadEvent).createReadStream();
  let json = ''; for await (const chunk of stream!) json += chunk.toString();
  const { comparison, state } = JSON.parse(json);
  const replay = await page.evaluate(async ({ config, path }) => {
    const { createExperiment } = await import(path);
    const run = createExperiment({ seed: 42, config }); run.advance(1); run.sampleController(1);
    return run.compareControllers({ sampleId: 0, baselineId: 0, environmentSeeds: [101, 102],
      durationTicks: 4, initialEnergy: 90, playbackIntervalTicks: 2 });
  }, { config: state.config, path: '/src/experiment.ts' });
  expect(comparison).toEqual(replay);
  expect(state.tick).toBe(1);
  const comparisonBox = await page.getByRole('region', { name: 'Matched controller evaluation' }).boundingBox();
  expect(comparisonBox!.x + comparisonBox!.width).toBeLessThanOrEqual(390);
  await page.getByLabel('Evaluation environment seeds').fill('42');
  await page.getByRole('button', { name: 'Run matched comparison' }).click();
  await expect(page.locator('#comparison-status')).toContainText('unseen');
  await expect(page.getByRole('status')).toContainText('Population ceiling');
  await page.getByRole('button', { name: 'Start new experiment' }).click();
  await expect(page.locator('#comparison-results')).toBeEmpty();
  expect(errors).toEqual([]);
});
