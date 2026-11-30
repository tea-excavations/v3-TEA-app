import type { PoleMaterial } from "./calculator.js";
import type { PoleStressGrade } from "../data/records.js";

export type PoleMeasurementStrengthBasis = "ultimate" | "working";

export interface PoleDiscMeasurement {
  readonly lengthM: number;
  readonly strengthKn?: number | null;
  readonly strengthBasis?: PoleMeasurementStrengthBasis | null;
}

export interface PoleMeasurementInput {
  readonly material: PoleMaterial | string;
  readonly poleDisc: PoleDiscMeasurement | null;
  readonly tipHeightAboveGroundM: number;
  readonly circumferenceMm?: number | null;
  readonly speciesKey?: string | null;
  readonly poleYear?: number | null;
}

export interface PoleMeasurementResult {
  readonly material: PoleMaterial;
  readonly poleLengthM: number;
  readonly tipHeightAboveGroundM: number;
  readonly embedmentDepthM: number;
  readonly circumferenceMm: number | null;
  readonly ultimateStrengthKn: number;
  readonly workingStrengthKn: number;
  readonly calculatedUltimateStrengthKn: number;
  readonly lengthMethod: "pole-disc" | "inferred";
  readonly strengthMethod: "pole-disc" | "ns220-formula";
  readonly speciesKey: string | null;
  readonly stressGrade: PoleStressGrade | null;
  readonly poleYear: number | null;
}

export type { SpeciesMapRecord } from "../data/records.js";
