import type { CalculatorInput, FailedCalculation } from "./calculator.js";
import type { ExcavationAssessmentResult } from "./excavation-assessment.js";
import type { AssessmentAnswers } from "../questions/assessment-questions.js";

export const batchAssessmentPolicy = Object.freeze({
  maximumPoles: 50,
  percentageDecimalPlaces: 2,
});

export interface PoleCalculatorAssessmentRequest {
  readonly answers: Readonly<AssessmentAnswers>;
  readonly calculatorInput: Readonly<CalculatorInput>;
}

export interface PoleMeasurementFailureRequest {
  readonly answers: Readonly<AssessmentAnswers>;
  readonly poleNumber: string;
  readonly measurementFailure: FailedCalculation;
}

export type PoleAssessmentRequest = PoleCalculatorAssessmentRequest | PoleMeasurementFailureRequest;

export type PoleAssessmentOutcome =
  | "criteria-met"
  | "weather-restricted"
  | "criteria-not-met"
  | "support-required"
  | "unable-to-assess"
  | "invalid-input";

export interface BatchAssessmentIssue {
  readonly code: "invalid-batch" | "empty-batch" | "too-many-poles" | "invalid-item" | "invalid-pole-number" | "duplicate-pole";
  readonly message: string;
  readonly field?: string;
}

export type PoleAssessmentEntry =
  | {
    readonly status: "assessed";
    readonly inputIndex: number;
    readonly poleNumber: string;
    readonly outcome: PoleAssessmentOutcome;
    readonly assessment: ExcavationAssessmentResult;
  }
  | {
    readonly status: "invalid-request";
    readonly inputIndex: number;
    readonly poleNumber: string | null;
    readonly outcome: "invalid-input";
    readonly issues: readonly BatchAssessmentIssue[];
  };

export interface BatchAssessmentSummary {
  readonly total: number;
  readonly counts: Readonly<Record<PoleAssessmentOutcome, number>>;
  readonly criteriaMetPercentage: number;
}

export type BatchAssessmentResult =
  | {
    readonly status: "completed";
    readonly entries: readonly PoleAssessmentEntry[];
    readonly summary: BatchAssessmentSummary;
  }
  | {
    readonly status: "invalid-batch";
    readonly issues: readonly BatchAssessmentIssue[];
  };
