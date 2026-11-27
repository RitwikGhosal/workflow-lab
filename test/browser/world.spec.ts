import { test, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { createExperiment } from '../../src/experiment.js';
test('world runs off-thread, pauses, resumes, and records its scenario', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  const status = page.getByRole('status');
  await expect(status).toContainText('Running');
  await expect.poll(() => status.getAttribute('data-tick')).not.toBe('0');
  await page.waitForTimeout(2000);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(status).toContainText('Paused');
  const pausedTick = await status.getAttribute('data-tick');
  await page.waitForTimeout(400);
  await expect(status).toHaveAttribute('data-tick', pausedTick!);
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect.poll(() => status.getAttribute('data-tick')).not.toBe(pausedTick);
  await expect(page.locator('#metrics')).toContainText('Frame p95');
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(status).toContainText('Paused');
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download run record' }).click();
  const download = await downloaded;
  const stream = await download.createReadStream();
  let json = ''; for await (const chunk of stream!) json += chunk.toString();
  const report = JSON.parse(json);
  expect(report.state.config.population).toBe(500);
  expect(report.state.tick).toBe(Number(await status.getAttribute('data-tick')));
  const replay = createExperiment({ seed: report.state.seed, config: report.state.config });
  replay.advance(report.state.tick);
  const replayState = replay.observe();
  expect(report.state.config).toEqual(replayState.config);
  expect(report.state.randomState).toBe(replayState.randomState);
  for (const organism of report.state.organisms) {
    const expected = replayState.organisms[organism.id]!;
    assert.deepEqual(organism.controller, expected.controller);
    for (const key of ['x', 'y', 'heading', 'speed', 'turnRate'] as const)
      assert.ok(Math.abs(organism[key] - expected[key]) < 1e-9, `organism ${organism.id}: ${key} differs across engines`);
  }
  const browserReplay = await page.evaluate(async ({ path, seed, config, tick }) => {
    const { createExperiment } = await import(path);
    const run = createExperiment({ seed, config }); run.advance(tick); return run.observe();
  }, { path: '/src/experiment.ts', seed: report.state.seed, config: report.state.config, tick: report.state.tick });
  assert.deepEqual(report.state, browserReplay);
  await test.info().attach('browser-measurements', { body: JSON.stringify({ measurements: report.measurements, environment: report.environment, config: report.state.config }), contentType: 'application/json' });
  expect(report.environment.userAgent).toBeTruthy();
  console.log(JSON.stringify({ measurements: report.measurements, environment: report.environment }));
  expect(report.measurements.frameSampleCount).toBeGreaterThan(0);
  expect(report.measurements.ticksPerSecond).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('configuration errors are visible and the world fits a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('status')).toContainText('Running');
  await page.getByText('Experiment configuration (JSON overrides)', { exact: true }).click();
  await page.getByLabel('Configuration', { exact: true }).fill('{"width":0}');
  await page.getByRole('button', { name: 'Start new experiment' }).click();
  await expect(page.getByRole('alert')).toContainText('width must be finite and positive');
  await page.getByLabel('Configuration', { exact: true }).fill('{"population":10}');
  await page.getByRole('button', { name: 'Start new experiment' }).click();
  await expect(page.getByRole('status')).toContainText('Running');
  await expect(page.getByRole('alert')).toBeEmpty();
  const box = await page.locator('canvas').boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
});
