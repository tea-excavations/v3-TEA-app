import { describe, expect, test } from "vitest";
import { validateCalculatorInput } from "../src/core/validation.js";

const input = { poleNumber: " 000123 ", onSitePoleLengthM: 12, onSitePoleStrengthKn: 48, onSiteEmbedmentDepthM: 2.4, occurrence: " Generally ", criticality: 3 };

describe("calculator input boundary", () => {
  test.each([1, 2, 3])("accepts criticality %s", (criticality) => {
    expect(validateCalculatorInput({ ...input, criticality })).toMatchObject({ status: "ok", value: { criticality } });
  });
  test.each([0, 4, -1, 1.5, NaN, Infinity, "2", null, undefined])("rejects invalid criticality %s without a default", (criticality) => {
    expect(validateCalculatorInput({ ...input, criticality })).toMatchObject({ status: "failed", failure: { code: "invalid-input", issues: expect.arrayContaining([expect.objectContaining({ field: "criticality" })]) } });
  });
  test("trims selections and preserves identifiers", () => {
    expect(validateCalculatorInput(input)).toEqual({ status: "ok", value: { ...input, poleNumber: "000123", occurrence: "Generally" } });
  });
  test.each([null, 0])("allows unavailable disc values %s", (value) => {
    expect(validateCalculatorInput({ ...input, onSitePoleLengthM: value, onSitePoleStrengthKn: value }).status).toBe("ok");
  });
  test.each([0, -1, NaN, Infinity, 2.345, "2.4", null])("rejects embedment %s", (value) => {
    expect(validateCalculatorInput({ ...input, onSiteEmbedmentDepthM: value }).status).toBe("failed");
  });
  test.each([2, 0.1, 2.3, 0.01, 2.35, 2.99])("accepts valid metre precision %s", (value) => {
    expect(validateCalculatorInput({ ...input, onSiteEmbedmentDepthM: value }).status).toBe("ok");
  });
  test.each([null, undefined, [], "input", {}])("rejects malformed input %s without throwing", (value) => {
    expect(validateCalculatorInput(value)).toMatchObject({ status: "failed", calculatorEligible: false, failure: { code: "invalid-input" } });
  });
  test.each([-1, NaN, Infinity, "12", undefined])("rejects malformed supplied disc values %s", (value) => {
    expect(validateCalculatorInput({ ...input, onSitePoleLengthM: value }).status).toBe("failed");
    expect(validateCalculatorInput({ ...input, onSitePoleStrengthKn: value }).status).toBe("failed");
  });
  test("rejects unknown properties, blank selections and impossible embedment", () => {
    expect(validateCalculatorInput({ ...input, excavationDepthM: 0.5 }).status).toBe("failed");
    expect(validateCalculatorInput({ ...input, poleNumber: " " }).status).toBe("failed");
    expect(validateCalculatorInput({ ...input, occurrence: " " }).status).toBe("failed");
    expect(validateCalculatorInput({ ...input, onSiteEmbedmentDepthM: 12 }).status).toBe("failed");
  });
});