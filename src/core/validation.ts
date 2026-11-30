import type { AssessmentInput, ValidationIssue } from "./models/assessment.js";
import { isCriticality, type CalculatorInput, type Outcome } from "./models/calculator.js";
import { calculationFailure } from "./failures.js";

export function validateAssessmentInput(input: AssessmentInput): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (typeof input.poleNumber !== "string" || !input.poleNumber.trim()) {
    issues.push({ field: "poleNumber", message: "A pole number is required." });
  }
  for (const field of ["poleLengthM", "measuredEmbedmentDepthM"] as const) {
    if (!Number.isFinite(input[field]) || input[field] <= 0) {
      issues.push({ field, message: "Must be a finite positive measurement in metres." });
    }
  }
  if (input.measuredEmbedmentDepthM >= input.poleLengthM) {
    issues.push({ field: "measuredEmbedmentDepthM", message: "Must be less than the pole length." });
  }
  return issues;
}

export function validateCalculatorInput(value: unknown): Outcome<CalculatorInput> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return calculationFailure("invalid-input");
  const record = value as Record<string, unknown>;
  const issues: ValidationIssue[] = [];
  const expected = ["poleNumber", "onSitePoleLengthM", "onSitePoleStrengthKn", "onSiteEmbedmentDepthM", "occurrence", "criticality"];
  for (const field of Object.keys(record)) {
    if (!expected.includes(field)) issues.push({ field, message: "Unexpected calculator input." });
  }
  for (const field of ["poleNumber", "occurrence"] as const) {
    if (typeof record[field] !== "string" || !record[field].trim()) issues.push({ field, message: "A non-empty selection is required." });
  }
  const criticality = isCriticality(record.criticality) ? record.criticality : undefined;
  if (criticality === undefined) {
    issues.push({ field: "criticality", message: "Choose criticality 1, 2 or 3." });
  }
  for (const field of ["onSitePoleLengthM", "onSitePoleStrengthKn"] as const) {
    const entry = record[field];
    if (entry !== null && (typeof entry !== "number" || !Number.isFinite(entry) || entry < 0)) {
      issues.push({ field, message: "Must be a finite non-negative number or null when unavailable." });
    }
  }
  const depth = record.onSiteEmbedmentDepthM;
  if (typeof depth !== "number" || !Number.isFinite(depth) || depth <= 0 || !/^\d+(?:\.\d{1,2})?$/.test(String(depth))) {
    issues.push({ field: "onSiteEmbedmentDepthM", message: "Must be a positive measurement in metres with at most two decimal places." });
  }
  if (typeof depth === "number" && typeof record.onSitePoleLengthM === "number" && record.onSitePoleLengthM > 0 && depth >= record.onSitePoleLengthM) {
    issues.push({ field: "onSiteEmbedmentDepthM", message: "Must be less than the on-site pole length." });
  }
  if (issues.length || criticality === undefined) {
    const failure = calculationFailure("invalid-input");
    failure.failure.issues = issues;
    return failure;
  }
  return {
    status: "ok",
    value: {
      poleNumber: (record.poleNumber as string).trim(),
      occurrence: (record.occurrence as string).trim(),
      criticality,
      onSitePoleLengthM: record.onSitePoleLengthM as number | null,
      onSitePoleStrengthKn: record.onSitePoleStrengthKn as number | null,
      onSiteEmbedmentDepthM: depth as number,
    },
  };
}