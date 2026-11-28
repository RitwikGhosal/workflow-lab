import type { Config, FoodPatch, Organism } from './experiment.js';

export function drawFood(context: CanvasRenderingContext2D, config: Config, food: FoodPatch[]) {
  const sx = context.canvas.width / config.width, sy = context.canvas.height / config.height;
  for (const patch of food) {
    context.fillStyle = `rgba(255,197,80,${0.15 + .85 * patch.energy / config.foodPatchCapacity})`;
    context.beginPath(); context.ellipse(patch.x * sx, patch.y * sy,
      config.consumptionRadius * sx, config.consumptionRadius * sy, 0, 0, 2 * Math.PI); context.fill();
  }
}

export function drawOrganism(context: CanvasRenderingContext2D, config: Config, organism: Organism,
  radius = 2.5, headingLength = 7) {
  const sx = context.canvas.width / config.width, sy = context.canvas.height / config.height;
  const fraction = organism.energy / config.maxEnergy;
  context.fillStyle = `rgb(${Math.round(240 * (1 - fraction))}, ${Math.round(80 + 150 * fraction)}, 150)`;
  context.beginPath(); context.arc(organism.x * sx, organism.y * sy, radius, 0, Math.PI * 2); context.fill();
  context.strokeStyle = '#8be3be'; context.beginPath(); context.moveTo(organism.x * sx, organism.y * sy);
  context.lineTo(organism.x * sx + Math.cos(organism.heading) * headingLength,
    organism.y * sy + Math.sin(organism.heading) * headingLength); context.stroke();
}
