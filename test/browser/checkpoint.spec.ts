import { test, expect, type Page } from '@playwright/test';

async function checkpoint(page: Page) {
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save checkpoint', exact: true }).click();
  const stream = await (await downloaded).createReadStream();
  let json = ''; for await (const chunk of stream!) json += chunk.toString();
  return JSON.parse(json);
}

test('browser saves and loads complete checkpoints, resumes exactly and keeps a valid run on bad input', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('status')).toContainText('Running');
  await page.getByText('Experiment configuration (JSON overrides)', { exact: true }).click();
  await page.getByLabel('Configuration', { exact: true }).fill(JSON.stringify({ population: 2, initialEnergy: 80,
    reproductionThreshold: 80, metabolismRate: 0, movementCost: 0, consumptionRate: 0 }));
  await page.getByRole('button', { name: 'Start new experiment' }).click();
  await expect(page.locator('#ecology')).toContainText('Living 4 · Deaths 0 · Births 2');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Paused');
  await page.getByLabel('Selected organism').selectOption('2');
  await page.getByRole('button', { name: 'Retain descendant controller', exact: true }).click();
  await expect(page.getByLabel('Saved controller', { exact: true }).locator('option')).toHaveCount(1);
  const saved = await checkpoint(page);
  expect(saved.state.organisms).toHaveLength(4);
  expect(saved.state.samples).toHaveLength(1);
  await page.getByRole('button', { name: 'Start new experiment' }).click();
  await expect(page.getByRole('status')).toContainText('Running');
  const load = (content: string) => page.getByLabel('Load checkpoint', { exact: true }).setInputFiles({
    name: 'checkpoint.json', mimeType: 'application/json', buffer: Buffer.from(content),
  });
  await load(JSON.stringify(saved));
  await expect(page.locator('#checkpoint-status')).toContainText('Restored');
  await expect(page.getByRole('status')).toContainText('Paused');
  expect(await checkpoint(page)).toEqual(saved);
  for (const [invalid, message] of [['{', 'SyntaxError'], [JSON.stringify({ ...saved, formatVersion: 999 }), 'Invalid checkpoint']] as const) {
    await load(invalid);
    await expect(page.locator('#checkpoint-status')).toContainText(message);
    await expect(page.getByRole('status')).toContainText('Paused');
    expect(await checkpoint(page)).toEqual(saved);
  }
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect.poll(() => page.getByRole('status').getAttribute('data-tick')).not.toBe(String(saved.state.tick));
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Paused');
  const resumed = await checkpoint(page);
  const expected = await page.evaluate(async ({ path, saved, tick }) => {
    const { restoreExperiment } = await import(path);
    const run = restoreExperiment(saved); run.advance(tick - saved.state.tick); return run.checkpoint();
  }, { path: '/src/experiment.ts', saved, tick: resumed.state.tick });
  expect(resumed).toEqual(expected);
});
