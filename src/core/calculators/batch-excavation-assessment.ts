import type { CalculatorContext } from "../data/calculator-context.js";
import { isCalculatorFailureCode, type FailedCalculation } from "../models/calculator.js";
import {
  batchAssessmentPolicy,
  type BatchAssessmentIssue, type BatchAssessmentResult, type BatchAssessmentSummary,
  type PoleAssessmentEntry, type PoleAssessmentOutcome,
} from "../models/batch-excavation-assessment.js";
import type { ExcavationAssessmentResult } from "../models/excavation-assessment.js";
import { assessExcavation } from "./excavation-assessment.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isFailedCalculation(value: unknown): value is FailedCalculation {
  const isValidationIssues = (issues: unknown): boolean => Array.isArray(issues)
    && issues.every((issue) => isRecord(issue) && typeof issue.field === "string" && typeof issue.message === "string");
  const isPoleStrengthDiagnostics = (diagnostics: unknown): boolean => isRecord(diagnostics)
    && typeof diagnostics.calculatedUltimateStrengthKn === "number"
    && Number.isFinite(diagnostics.calculatedUltimateStrengthKn)
    && (diagnostics.roundedUltimateStrengthKn === null
      || (typeof diagnostics.roundedUltimateStrengthKn === "number" && Number.isFinite(diagnostics.roundedUltimateStrengthKn)))
    && (diagnostics.minimumAvailableStrengthKn === null
      || (typeof diagnostics.minimumAvailableStrengthKn === "number" && Number.isFinite(diagnostics.minimumAvailableStrengthKn)));
  if (!isRecord(value) || value.status !== "failed" || value.calculatorEligible !== false
    || Object.keys(value).some((key) => !["status", "calculatorEligible", "failure"].includes(key))
    || !isRecord(value.failure)
    || Object.keys(value.failure).some((key) => !["code", "message", "field", "issues", "poleStrengthDiagnostics"].includes(key))
    || !isCalculatorFailureCode(value.failure.code)
    || typeof value.failure.message !== "string"
    || (value.failure.field !== undefined && typeof value.failure.field !== "string")
    || (value.failure.issues !== undefined && !isValidationIssues(value.failure.issues))
    || (value.failure.poleStrengthDiagnostics !== undefined && !isPoleStrengthDiagnostics(value.failure.poleStrengthDiagnostics))) return false;
  return true;
}

interface InspectedRequest {
  answers: unknown;
  input: unknown;
  poleNumber: string | null;
  measurementFailure: FailedCalculation | undefined;
  issues: BatchAssessmentIssue[];
}

function inspectRequest(value: unknown): InspectedRequest {
  const issues: BatchAssessmentIssue[] = [];
  if (!isRecord(value)) {
    issues.push({ code: "invalid-item", message: "Each entry must contain its own answers and calculatorInput." });
    return { answers: undefined, input: undefined, poleNumber: null, measurementFailure: undefined, issues };
  }
  const hasMeasurementFailure = Object.hasOwn(value, "measurementFailure");
  const allowedFields = hasMeasurementFailure
    ? ["answers", "poleNumber", "measurementFailure"]
    : ["answers", "calculatorInput"];
  for (const field of Object.keys(value)) {
    if (!allowedFields.includes(field)) {
      issues.push({ code: "invalid-item", field, message: "Unexpected batch entry property." });
    }
  }
  const answers: unknown = Object.hasOwn(value, "answers") ? value.answers : undefined;
  if (hasMeasurementFailure) {
    const number: unknown = Object.hasOwn(value, "poleNumber") ? value.poleNumber : undefined;
    const poleNumber = typeof number === "string" && number.trim() ? number.trim() : null;
    if (poleNumber === null) {
      issues.push({ code: "invalid-pole-number", field: "poleNumber", message: "A non-empty text pole number is required." });
    }
    if (!isFailedCalculation(value.measurementFailure)) {
      issues.push({ code: "invalid-item", field: "measurementFailure", message: "A valid typed measurement failure is required." });
    }
    return {
      answers, input: undefined, poleNumber,
      measurementFailure: isFailedCalculation(value.measurementFailure) ? value.measurementFailure : undefined,
      issues,
    };
  }
  if (Object.hasOwn(value, "poleNumber")) {
    issues.push({ code: "invalid-item", field: "poleNumber", message: "A direct pole number is only valid with a typed measurement failure." });
  }
  const input: unknown = Object.hasOwn(value, "calculatorInput") ? value.calculatorInput : undefined;
  if (!isRecord(input)) {
    issues.push({ code: "invalid-item", field: "calculatorInput", message: "A calculatorInput object is required for each pole." });
    return { answers, input, poleNumber: null, measurementFailure: undefined, issues };
  }
  const number: unknown = Object.hasOwn(input, "poleNumber") ? input.poleNumber : undefined;
  const poleNumber = typeof number === "string" && number.trim() ? number.trim() : null;
  if (poleNumber === null) {
    issues.push({ code: "invalid-pole-number", field: "calculatorInput.poleNumber", message: "A non-empty text pole number is required." });
  }
  return { answers, input, poleNumber, measurementFailure: undefined, issues };
}

function classifyAssessment(assessment: ExcavationAssessmentResult): PoleAssessmentOutcome {
  if (assessment.status === "questionnaire-blocked") {
    return assessment.questionnaire.issues.some((issue) => issue.code === "failed-answer")
      ? "criteria-not-met"
      : "invalid-input";
  }
  const { calculator } = assessment;
  if (assessment.status === "assessed" && assessment.supportRequirement) return "support-required";
  if (calculator.status === "failed") {
    switch (calculator.failure.code) {
      case "invalid-input": return "invalid-input";
      default: return "unable-to-assess";
    }
  }
  if (!calculator.calculatorEligible) return "criteria-not-met";
  return assessment.status === "weather-restricted" ? "weather-restricted" : "criteria-met";
}

function summarize(entries: readonly PoleAssessmentEntry[]): BatchAssessmentSummary {
  const counts: Record<PoleAssessmentOutcome, number> = {
    "criteria-met": 0,
    "weather-restricted": 0,
    "criteria-not-met": 0,
    "support-required": 0,
    "unable-to-assess": 0,
    "invalid-input": 0,
  };
  for (const entry of entries) counts[entry.outcome] += 1;
  return {
    total: entries.length,
    counts,
    criteriaMetPercentage: Number(
      (counts["criteria-met"] / entries.length * 100).toFixed(batchAssessmentPolicy.percentageDecimalPlaces),
    ),
  };
}

export function assessExcavationBatch(value: unknown, context: CalculatorContext): BatchAssessmentResult {
  if (!Array.isArray(value)) {
    return { status: "invalid-batch", issues: [{ code: "invalid-batch", message: "A batch must be an array of pole assessment requests." }] };
  }
  if (value.length === 0) {
    return { status: "invalid-batch", issues: [{ code: "empty-batch", message: "Provide at least one pole assessment request." }] };
  }
  if (value.length > batchAssessmentPolicy.maximumPoles) {
    return {
      status: "invalid-batch",
      issues: [{ code: "too-many-poles", message: `A batch may contain at most ${batchAssessmentPolicy.maximumPoles} pole assessment requests.` }],
    };
  }

  const requests = Array.from(value, inspectRequest);
  const occurrences = new Map<string, number>();
  for (const { poleNumber } of requests) {
    if (poleNumber !== null) occurrences.set(poleNumber, (occurrences.get(poleNumber) ?? 0) + 1);
  }
  const entries = requests.map(({ answers, input, poleNumber, measurementFailure, issues }, inputIndex): PoleAssessmentEntry => {
    if (poleNumber !== null && (occurrences.get(poleNumber) ?? 0) > 1) {
      issues.push({
        code: "duplicate-pole", field: "calculatorInput.poleNumber",
        message: "A pole may only appear once per batch. Remove duplicate entries and assess again.",
      });
    }
    if (issues.length > 0 || poleNumber === null) {
      return { status: "invalid-request", inputIndex, poleNumber, outcome: "invalid-input", issues };
    }
    const assessment = assessExcavation(answers, input, context, undefined, measurementFailure);
    return { status: "assessed", inputIndex, poleNumber, outcome: classifyAssessment(assessment), assessment };
  });
  return { status: "completed", entries, summary: summarize(entries) };
}
