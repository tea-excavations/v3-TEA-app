import type { ValidationIssue } from "./assessment.js";

export type PoleMaterial = "timber" | "concrete" | "steel" | "titan" | "wagner";
export type MeasurementSource = "sap" | "on-site" | "neara";
export const criticalityOptions = Object.freeze([1, 2, 3] as const);
export type Criticality = typeof criticalityOptions[number];

export function isCriticality(value: unknown): value is Criticality {
  return criticalityOptions.some((option) => option === value);
}

export interface CalculatorInput {
  poleNumber: string;
  onSitePoleLengthM: number | null;
  onSitePoleStrengthKn: number | null;
  onSiteEmbedmentDepthM: number;
  occurrence: string;
  criticality: Criticality;
}

export interface PoleInfo {
  readonly poleNumber: string;
  readonly material: PoleMaterial;
  readonly soilCode: string;
  readonly sapPoleLengthM: number | null;
  readonly modelPoleLengthM: number | null;
  readonly sapPoleStrengthText: string | null;
  readonly nearaPoleStrengthKn: number | null;
  readonly resolvedPoleLengthM: number;
  readonly resolvedPoleStrengthKn: number;
  readonly lengthSource: MeasurementSource;
  readonly strengthSource: MeasurementSource;
}

export const calculatorPolicy = Object.freeze({
  backfill: "Cement Stabilised",
  groundSlope: 0,
  excavationDepthM: 0.6,
  maximumPoleLengthM: 17,
});

export interface PecLookupKey {
  material: PoleMaterial;
  soilCode: string;
  occurrence: string;
  lengthM: number;
  ultimateTipLoadKn: number;
  backfill: string;
  criticality: Criticality;
  groundSlope: number;
  partialExcavationDepthM: number;
}

export const calculatorFailureCodes = Object.freeze([
  "invalid-input", "pole-not-found", "unsupported-material",
  "missing-soil-code", "unknown-soil-code",
  "invalid-length-source", "no-usable-pole-length",
  "invalid-strength-source", "no-usable-pole-strength",
  "pole-formula-not-supported", "unknown-pole-species",
  "pole-length-exceeds-limit", "pole-out-of-scope",
  "missing-pec-dataset", "invalid-dataset", "data-unavailable",
  "no-pec-match", "ambiguous-pec-match", "invalid-pec-calculation",
  "invalid-required-depth", "unexpected-error",
] as const);
export type CalculatorFailureCode = typeof calculatorFailureCodes[number];

export function isCalculatorFailureCode(value: unknown): value is CalculatorFailureCode {
  return typeof value === "string" && calculatorFailureCodes.some((code) => code === value);
}

export interface CalculatorFailure {
  code: CalculatorFailureCode;
  message: string;
  field?: string;
  issues?: readonly ValidationIssue[];
  poleStrengthDiagnostics?: {
    readonly calculatedUltimateStrengthKn: number;
    readonly roundedUltimateStrengthKn: number | null;
    readonly minimumAvailableStrengthKn: number | null;
  };
  lookupDiagnostics?: {
    readonly key: Readonly<PecLookupKey>;
    readonly lengthSource: MeasurementSource;
    readonly strengthSource: MeasurementSource;
  };
}

export interface FailedCalculation {
  status: "failed";
  calculatorEligible: false;
  failure: CalculatorFailure;
}

export type Outcome<Value> = { status: "ok"; value: Value } | FailedCalculation;

export interface CalculatedAssessment {
  status: "calculated";
  calculatorEligible: boolean;
  message: string;
  pole: PoleInfo;
  lookupKey: PecLookupKey;
  /** Set when the on-site length/strength pair was missing from PEC and the next available pole was used. */
  requestedLookup?: { readonly lengthM: number; readonly ultimateTipLoadKn: number };
  matchedRowCount: number;
  requiredEmbedmentDepthSustainedPeM: number;
  requiredDepthBeforeExcavatingM: number;
  requiredDepthBeforeExcavatingExactM: string;
  onSiteEmbedmentDepthM: number;
  embedmentMarginM: number;
  embedmentMarginExactM: string;
}

export type CalculatorResult = CalculatedAssessment | FailedCalculation;