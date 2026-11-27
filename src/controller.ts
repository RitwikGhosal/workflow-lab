export interface Controller { inputWeights: number[][]; hiddenBiases: number[]; outputWeights: number[][]; outputBiases: number[] }

// Pure internal mathematics; inputs are normalized local observations, never world coordinates.
export function evaluate(controller: Controller, inputs: number[]): number[] {
  return activate(controller, inputs).outputs;
}
export function activate(controller: Controller, inputs: number[]): { hidden: number[]; outputs: number[] } {
  const layer = (weights: number[][], biases: number[], values: number[]) => weights.map((row, i) =>
    Math.tanh(row.reduce((sum, weight, j) => sum + weight * values[j]!, biases[i]!)));
  const hidden = layer(controller.inputWeights, controller.hiddenBiases, inputs);
  return { hidden, outputs: layer(controller.outputWeights, controller.outputBiases, hidden) };
}
export function wrap(value: number, extent: number): number {
  return ((value % extent) + extent) % extent;
}
