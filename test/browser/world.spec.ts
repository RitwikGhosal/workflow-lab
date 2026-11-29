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
  await expect(page.getByRole('status')).toContainText('Software failure');
  const failedDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download run record' }).click();
  const failedStream = await (await failedDownload).createReadStream();
  let failedJson = ''; for await (const chunk of failedStream!) failedJson += chunk.toString();
  const failedReport = JSON.parse(failedJson);
  expect(failedReport.outcome).toBe('software-failure');
  expect(failedReport.attemptedRun.config).toEqual({ width: 0 });
  expect(failedReport.state.config.width).toBe(1000);
  expect(failedReport.state.measurements.current.outcome).toBe('running');
  await page.getByLabel('Configuration', { exact: true }).fill('{"population":10}');
  await page.getByRole('button', { name: 'Start new experiment' }).click();
  await expect(page.getByRole('status')).toContainText('Running');
  await expect(page.getByRole('alert')).toBeEmpty();
  const box = await page.getByLabel('Organisms in a wrapping world').boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  const trends = await page.getByRole('region', { name: 'Ecological and foraging trends' }).boundingBox();
  expect(trends!.x + trends!.width).toBeLessThanOrEqual(390);
});

test('food, selected energy, death and terminal extinction are visible and retained', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('status')).toContainText('Running');
  await expect(page.locator('#ecology')).toContainText('Living 500');
  await expect(page.locator('#ecology')).toContainText('food');
  await page.getByLabel('Selected organism').selectOption('1');
  await expect(page.locator('#selected')).toContainText('Organism 1 · Energy');
  await page.getByText('Experiment configuration (JSON overrides)', { exact: true }).click();
  await page.getByLabel('Configuration', { exact: true }).fill(JSON.stringify({ population: 1,
    initialEnergy: 1, metabolismRate: 60, consumptionRate: 0, movementCost: 0 }));
  await page.getByRole('button', { name: 'Start new experiment' }).click();
  await expect(page.getByRole('status')).toContainText('Extinct');
  await expect(page.locator('#ecology')).toContainText('Living 0 · Deaths 1');
  await expect(page.locator('#selected')).toContainText('Dead (energy exhausted)');
  await expect(page.locator('#toggle')).toBeDisabled();
  const tick = await page.getByRole('status').getAttribute('data-tick');
  await page.waitForTimeout(300);
  await expect(page.getByRole('status')).toHaveAttribute('data-tick', tick!);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download run record' }).click();
  const stream = await (await downloaded).createReadStream();
  let json = ''; for await (const chunk of stream!) json += chunk.toString();
  const report = JSON.parse(json);
  expect(report.state.outcome).toBe('extinct');
  expect(report.state.energy.metabolism).toBe(1);
  expect(report.state.food).toHaveLength(report.state.config.foodPatchCount);
  await expect(page.locator('#measurement-summary')).toContainText('Founder survival 0.0%');
  expect(report.state.measurements.current.survival.founderSurvivalFraction).toBe(0);
  expect(report.state.measurements.history.at(-1).outcome).toBe('extinct');
});

test('browser trends and selected foraging measurements match the downloadable experiment report', async ({ page }) => {
  await page.goto('/');
  await page.getByText('Experiment configuration (JSON overrides)', { exact: true }).click();
  await page.getByLabel('Configuration', { exact: true }).fill(JSON.stringify({ population: 1,
    initialEnergy: 70, reproductionThreshold: 80, metabolismRate: 0, movementCost: 0,
    width: 1, height: 1, consumptionRadius: 2, consumptionRate: 10, tickSeconds: 1,
    populationCeiling: 2, measurementIntervalTicks: 5 }));
  await page.getByRole('button', { name: 'Start new experiment' }).click();
  await expect(page.getByRole('status')).toContainText('Computational interruption');
  await expect(page.getByRole('region', { name: 'Ecological and foraging trends' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Population over simulated seconds' })).toBeVisible();
  await expect(page.locator('#measurement-summary')).toContainText('Births per organism 0.500');
  await expect(page.locator('#selected')).toContainText('Food acquired 10.00');
  await expect(page.locator('#selected')).toContainText('Offspring 1');
  await page.getByLabel('Selected organism').selectOption('1');
  await expect(page.locator('#selected')).toContainText('Food acquired 0.00');
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download run record' }).click();
  const stream = await (await downloaded).createReadStream();
  let json = ''; for await (const chunk of stream!) json += chunk.toString();
  const { state } = JSON.parse(json);
  const replay = createExperiment({ seed: state.seed, config: state.config }); replay.advance(state.tick);
  expect(state.measurements).toEqual(replay.observe().measurements);
  expect(state.measurements.history.map((p: { tick: number }) => p.tick)).toEqual([0, 1]);
  await page.getByRole('button', { name: 'Start new experiment' }).click();
  await expect(page.getByRole('status')).toContainText('Computational interruption');
  // A new run replaces history instead of appending a second experiment's points.
  await expect(page.getByRole('img', { name: 'Population over simulated seconds' })).toHaveAttribute('data-points', '2');
});

test('births, ancestry and computational interruption remain visible and downloadable', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('status')).toContainText('Running');
  await page.getByText('Experiment configuration (JSON overrides)', { exact: true }).click();
  await page.getByLabel('Configuration', { exact: true }).fill(JSON.stringify({ population: 1,
    initialEnergy: 80, reproductionThreshold: 80, reproductionCost: 10, offspringEnergyFraction: 0.5,
    metabolismRate: 0, movementCost: 0, consumptionRate: 0, populationCeiling: 2 }));
  await page.getByRole('button', { name: 'Start new experiment' }).click();
  await expect(page.getByRole('status')).toContainText('Population ceiling');
  await expect(page.locator('#ecology')).toContainText('Births 1');
  await expect(page.locator('#ecology')).toContainText('Living 2');
  await expect(page.locator('#toggle')).toBeDisabled();
  await page.getByLabel('Selected organism').selectOption('1');
  await expect(page.locator('#selected')).toContainText('Parent 0 · Depth 1 · Born tick 1');
  const tick = await page.getByRole('status').getAttribute('data-tick');
  await page.waitForTimeout(300);
  await expect(page.getByRole('status')).toHaveAttribute('data-tick', tick!);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download run record' }).click();
  const stream = await (await downloaded).createReadStream();
  let json = ''; for await (const chunk of stream!) json += chunk.toString();
  const report = JSON.parse(json);
  expect(report.state.outcome).toBe('population-limit');
  expect(report.state.interruption.reason).toBe('population-ceiling');
  expect(report.state.initialControllers).toHaveLength(1);
  expect(report.state.ancestry[1].parentId).toBe(0);
  const run = createExperiment({ seed: report.state.seed, config: report.state.config });
  run.advance(10);
  expect(run.observe().births).toBe(report.state.births);
  expect(run.observe().randomState).toBe(report.state.randomState);
  await page.getByLabel('Configuration', { exact: true }).fill(JSON.stringify({ population: 2,
    initialEnergy: 80, reproductionThreshold: 80, metabolismRate: 0, movementCost: 0,
    consumptionRate: 0, populationCeiling: 3 }));
  await page.getByRole('button', { name: 'Start new experiment' }).click();
  await expect(page.getByRole('status')).toContainText('Pending births 2');
  await expect(page.locator('#ecology')).toContainText('Living 2');
  await expect(page.locator('#ecology')).toContainText('Births 0');
});

test('selected brain, tick trails and retained descendant provenance are inspectable on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('#inputs')).toContainText('Food sector 0 [0,1]');
  await expect(page.locator('#hidden')).toContainText('Hidden 0 tanh [-1,1]');
  await expect(page.locator('#outputs')).toContainText('Throttle [-1,1]');
  await expect(page.locator('#trail-summary')).toHaveAttribute('data-points', /[2-9]|\d{2,}/);
  await page.getByText('Experiment configuration (JSON overrides)', { exact: true }).click();
  const config = { population: 1, initialEnergy: 80, reproductionThreshold: 80, metabolismRate: 0,
    movementCost: 0, // Keep the click targets spatially distinct even on a 390px viewport.
    consumptionRate: 0, populationCeiling: 2, trailLength: 3, sampleRetention: 2, offspringRadius: 80 };
  await page.getByLabel('Configuration', { exact: true }).fill(JSON.stringify(config));
  await page.getByRole('button', { name: 'Start new experiment' }).click();
  await expect(page.getByRole('status')).toContainText('Population ceiling');
  await expect(page.locator('#sample')).toBeDisabled();
  await page.getByLabel('Selected organism').selectOption('1');
  await expect(page.locator('#selected')).toContainText('Parent 0 · Depth 1 · Born tick 1');
  await expect(page.locator('#neural-status')).toContainText('Live snapshot · Tick 1');
  await expect(page.locator('#neural-status')).toContainText('Current snapshot response');
  await expect(page.locator('#trail-summary')).toContainText('1 positions · Ticks 1–1 · Limit 3');
  const run = createExperiment({ seed: 42, config }); run.advance(1);
  const expected = run.inspect(1)!;
  for (const input of expected.neural!.inputs)
    await expect(page.locator('#inputs')).toContainText(`${input.label}: ${input.value.toFixed(6)}`);
  for (const output of expected.neural!.outputs)
    await expect(page.locator('#outputs')).toContainText(`${output.label}: ${output.value.toFixed(6)}`);
  await page.getByText('Neural weights and biases', { exact: true }).click();
  await expect(page.locator('#weights')).toContainText(`Hidden 0: bias ${expected.organism!.controller.hiddenBiases[0]}`);
  await expect(page.locator('#weights')).toContainText(`Food sector 0 [0,1]: weight ${expected.organism!.controller.inputWeights[0]![0]}`);
  await page.getByRole('button', { name: 'Retain descendant controller' }).click();
  await expect(page.locator('#sample-status')).toContainText('Retained sample 0');
  const saved = JSON.parse((await page.locator('#saved-controller').textContent())!);
  expect(saved.source).toEqual({ id: 1, parentId: 0, depth: 1, birthTick: 1 });
  expect(saved.controller).toEqual(expected.organism!.controller);
  expect(saved.runId).toBe(run.observe().runId);
  expect(saved.config).toEqual(run.observe().config);
  expect(saved.tick).toBe(1);
  await page.getByLabel('Selected organism').selectOption('0');
  await expect(page.locator('#sample')).toBeDisabled();
  await expect(page.locator('#trail-summary')).toContainText('2 positions · Ticks 0–1');
  expect(JSON.parse((await page.locator('#saved-controller').textContent())!)).toEqual(saved);
  // Canvas selection uses the same inspection path as the ID selector.
  const child = expected.organism!;
  const box = (await page.locator('#world').boundingBox())!;
  await page.locator('#world').click({ position: { x: child.x / run.observe().config.width * box.width,
    y: child.y / run.observe().config.height * box.height } });
  await expect(page.getByLabel('Selected organism')).toHaveValue('1');
  await expect(page.locator('#neural-status')).toContainText('Live snapshot');
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download run record' }).click();
  const stream = await (await downloaded).createReadStream();
  let json = ''; for await (const chunk of stream!) json += chunk.toString();
  expect(JSON.parse(json).state.samples).toEqual([saved]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByLabel('Configuration', { exact: true }).fill('{"population":2}');
  await page.getByRole('button', { name: 'Start new experiment' }).click();
  await expect(page.getByRole('status')).toContainText('Running');
  await expect(page.locator('#saved-controller')).toContainText('No retained descendant controllers');
  await expect(page.getByLabel('Saved controller')).toBeEmpty();
});

test('selected death clears live activations and a new experiment restores live inspection', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#hidden')).toContainText('Hidden 0');
  await page.getByText('Experiment configuration (JSON overrides)', { exact: true }).click();
  await page.getByLabel('Configuration', { exact: true }).fill(JSON.stringify({ population: 1,
    initialEnergy: 1, metabolismRate: 2, consumptionRate: 0, movementCost: 0 }));
  await page.getByRole('button', { name: 'Start new experiment' }).click();
  await expect(page.getByRole('status')).toContainText('Extinct');
  await expect(page.locator('#neural-status')).toContainText('Dead · No current neural activations');
  await expect(page.locator('#inputs')).toBeEmpty();
  await expect(page.locator('#hidden')).toBeEmpty();
  await expect(page.locator('#outputs')).toBeEmpty();
  await expect(page.locator('#weights')).toBeEmpty();
  await expect(page.locator('#sample')).toBeDisabled();
  await expect(page.locator('#trail-summary')).toContainText('positions');
  await page.getByLabel('Configuration', { exact: true }).fill('{"population":2}');
  await page.getByRole('button', { name: 'Start new experiment' }).click();
  await expect(page.locator('#hidden')).toContainText('Hidden 0');
  await expect(page.locator('#saved-controller')).toContainText('No retained descendant controllers');
});
