import type { Measurements, MeasurementPoint } from './measurements.js';

const series: { label: string; unit: string; value: (point: MeasurementPoint) => number | null }[] = [
  { label: 'Population', unit: 'organisms', value: p => p.ecosystem.population },
  { label: 'Founder survival', unit: 'fraction of founders', value: p => p.survival.founderSurvivalFraction },
  { label: 'Observed lifetime', unit: 'mean seconds / organism born', value: p => p.survival.meanObservedLifetimeSeconds },
  { label: 'Food acquired', unit: 'mean energy units / organism born', value: p => p.foraging.meanFoodAcquired },
  { label: 'Energy spent foraging', unit: 'mean energy units / organism born', value: p => p.foraging.meanEnergySpent },
  { label: 'Births', unit: 'cumulative births', value: p => p.ecosystem.births },
  { label: 'Reproductive success', unit: 'births / organism born', value: p => p.ecosystem.birthsPerOrganism },
  { label: 'Living evolutionary depth', unit: 'mean parent-child links', value: p => p.ecosystem.meanLivingDepth },
  { label: 'Maximum evolutionary depth', unit: 'parent-child links, all born', value: p => p.ecosystem.maxDepthEver },
];

export function showTrends(container: HTMLElement, measurements: Measurements) {
  const points = measurements.history.at(-1)?.tick === measurements.current.tick ?
    measurements.history : [...measurements.history, measurements.current];
  const end = measurements.current.seconds;
  container.replaceChildren(...series.map(({ label, unit, value }) => {
    const figure = document.createElement('figure');
    const caption = document.createElement('figcaption');
    const latest = value(measurements.current);
    caption.textContent = `${label}: ${latest === null ? 'unavailable (no living organisms)' : latest.toFixed(3)} · ${unit}`;
    const values = points.map(value);
    const max = values.reduce<number>((max, v) => Math.max(max, v ?? 0), 0) || 1;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 320 120');
    svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', `${label} over simulated seconds`);
    svg.dataset.points = String(points.length);
    // Labels and coordinates below derive only from fixed strings and numerical measurements.
    let paths = ''; let segment: string[] = [];
    const flush = () => { if (segment.length) paths += `<polyline points="${segment.join(' ')}"/>`; segment = []; };
    points.forEach((point, i) => {
      const v = values[i]!;
      if (v === null) { flush(); return; }
      const x = 48 + (end ? point.seconds / end : 0) * 252, y = 88 - v / max * 70;
      segment.push(`${x},${y}`);
    });
    flush();
    svg.innerHTML = `<path d="M48 18V88H300" stroke="#597384" fill="none"/>
      <g stroke="#8be3be" stroke-width="2" fill="none">${paths}</g>
      <g fill="#dce8ed" font-size="10"><text x="2" y="22">${max.toPrecision(3)}</text>
      <text x="30" y="91">0</text><text x="48" y="110">0 s</text>
      <text x="300" y="110" text-anchor="end">${end.toFixed(2)} s</text></g>`;
    figure.append(caption, svg); return figure;
  }));
}
