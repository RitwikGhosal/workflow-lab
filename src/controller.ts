export interface Controller { inputWeights: number[][]; hiddenBiases: number[]; outputWeights: number[][]; outputBiases: number[] }

// Pure internal mathematics; inputs are normalized local observations, never world coordinates.
export function evaluate(controller: Controller, inputs: number[]): number[] {
  const layer = (weights: number[][], biases: number[], values: number[]) => weights.map((row, i) =>
    Math.tanh(row.reduce((sum, weight, j) => sum + weight * values[j]!, biases[i]!)));
  return layer(controller.outputWeights, controller.outputBiases,
    layer(controller.inputWeights, controller.hiddenBiases, inputs));
}
export function wrap(value: number, extent: number): number {
  return ((value % extent) + extent) % extent;
}
