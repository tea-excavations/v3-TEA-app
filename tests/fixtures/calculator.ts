import type { CalculatorInput, PoleMaterial } from "../../src/core/models/calculator.js";
import type { PecRecord, PoleRecord } from "../../src/core/data/records.js";
import { createCalculatorContext, type CalculatorContext } from "../../src/core/data/calculator-context.js";

export const calculatorInput: CalculatorInput = {
  poleNumber: "000123", onSitePoleLengthM: 12, onSitePoleStrengthKn: 48, onSiteEmbedmentDepthM: 2.4, occurrence: "Generally", criticality: 3,
};

export function poleRecord(overrides: Partial<PoleRecord> = {}): PoleRecord {
  return {
    "pole-number": "000123", "type-material": "wood", "soil-type": "ad",
    "sap-pole-length": 12, "model-pole-length": 11, "neara-ultimate-strength": 32,
    "sap-pole-asset-details-sap-ultimate-strength": "48 KN", ...overrides,
  };
}

export function pecRecord(overrides: Partial<PecRecord> = {}): PecRecord {
  return {
    "pole-type": "Timber", length: 12, "ultimate-tip-load": 48, backfill: "Cement Stabilised", "soil-code": "ad",
    occurrence: "Generally", criticality: 3, "ground-slope": 0, "valid-calc": true,
    "required-embedment-depth-sustained": 2, "required-embedment-depth-serviceability": 2,
    "required-embedment-depth-ultimate": 2, "partial-excavation-depth": 0.6,
    "required-embedment-depth-sustained-pe": 1.8, ...overrides,
  };
}

export function calculatorContext(poles: PoleRecord[] = [poleRecord()], datasets: Partial<Record<PoleMaterial, PecRecord[]>> = { timber: [pecRecord()] }): CalculatorContext {
  const result = createCalculatorContext(poles, datasets);
  if (result.status === "failed") throw new Error(`Invalid synthetic fixture: ${result.failure.code}`);
  return result.value;
}