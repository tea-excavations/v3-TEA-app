import { describe, expect, test } from "vitest";
import { minimumSupportBlockMassTonnes, supportBlocksForStrength } from "../src/index.js";

describe("support blocks", () => {
  test.each([[24, 1], [32, 2], [48, 2], [64, 3], [80, 4], [100, 5]])("%s kN needs %s blocks", (kn, blocks) => {
    expect(supportBlocksForStrength(kn)).toBe(blocks);
  });
  test("poles weaker than the table start still need one block", () => {
    expect(supportBlocksForStrength(16)).toBe(1);
    expect(supportBlocksForStrength(0.5)).toBe(1);
  });
  test.each([[25, 2], [40, 2], [49, 3], [70, 4], [81, 5], [99.5, 5]])("%s kN uses the next row up", (kn, blocks) => {
    expect(supportBlocksForStrength(kn)).toBe(blocks);
  });
  test.each([100.1, 140, 180])("%s kN is above the table so no block count is given", (kn) => {
    expect(supportBlocksForStrength(kn)).toBeUndefined();
  });
  test.each([0, -24, Number.NaN, Number.POSITIVE_INFINITY])("%s is not a usable strength", (kn) => {
    expect(supportBlocksForStrength(kn)).toBeUndefined();
  });
  test("blocks must weigh more than 2 tonnes", () => {
    expect(minimumSupportBlockMassTonnes).toBe(2);
  });
});
