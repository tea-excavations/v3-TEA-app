export const minimumSupportBlockMassTonnes = 2;

// Ultimate tip load (kN) to the number of blocks heavier than the minimum mass.
const supportBlockTable: readonly (readonly [ultimateTipLoadKn: number, blocks: number])[] = Object.freeze([
  [24, 1], [32, 2], [48, 2], [64, 3], [80, 4], [100, 5],
]);

// Uses the first table row at or above the strength; undefined when the strength is unusable or above the table.
export function supportBlocksForStrength(ultimateTipLoadKn: number): number | undefined {
  if (!Number.isFinite(ultimateTipLoadKn) || ultimateTipLoadKn <= 0) return undefined;
  return supportBlockTable.find(([strengthKn]) => ultimateTipLoadKn <= strengthKn)?.[1];
}
