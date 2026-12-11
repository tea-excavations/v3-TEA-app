import {
  assessmentQuestions,
  type CalculatorResult,
  type ExcavationAssessmentResult,
  type QuestionIssue,
  type SupportRequirement,
} from "../index.js";

export type AssessmentOutcomeKind =
  | "proceed"
  | "weather-restricted"
  | "cannot-proceed"
  | "consult-ausgrid"
  | "support-required"
  | "input-error";

export type AssessmentOutcomeTone = "success" | "warning" | "danger" | "neutral";

export interface OutcomeCopy {
  readonly category: string;
  readonly title: string;
  readonly description: string;
  readonly guidance?: string;
}

export const outcomeCopy: Record<AssessmentOutcomeKind, OutcomeCopy> = {
  proceed: {
    category: "SCREENING COMPLETE",
    title: "Excavation can proceed",
    description: "The screening and embedment checks passed. Ausgrid review and approval are still required before any work begins.",
    guidance: "Note: This screening result is not final approval or permission to excavate. Submit the report to Ausgrid for review and due diligence. Follow all site safety requirements.",
  },
  "weather-restricted": {
    category: "WEATHER RESTRICTION",
    title: "Suitable weather required",
    description: "The other screening and embedment checks passed, but the weather criterion did not. Wait until weather limits are met and all required Ausgrid review and approvals are complete.",
    guidance: "Do not begin work in unsuitable weather, even when the embedment check passes.",
  },
  "cannot-proceed": {
    category: "CRITERIA NOT MET",
    title: "Consult Ausgrid",
    description: "One or more screening or embedment criteria are not met. Ausgrid consultation is required to determine whether support structures are needed.",
    guidance: "If a screening condition can be corrected, update it and reassess; otherwise consult Ausgrid. This result does not determine the support required.",
  },
  "consult-ausgrid": {
    category: "ASSESSMENT REQUIRED",
    title: "Consult Ausgrid",
    description: "The available information or assessment criteria require Ausgrid consultation to determine whether support structures are needed.",
    guidance: "If a screening condition can be corrected, update it and reassess. Do not treat an incomplete assessment as a pass or permission to excavate.",
  },
  "support-required": {
    category: "SUPPORT REQUIRED",
    title: "Pole support required",
    description: "The pole must be supported before excavation. The number of blocks required is shown below. Ausgrid review and approval are still required before any work begins.",
    guidance: "Note: This screening result is not final approval or permission to excavate. Submit the report to Ausgrid for review and due diligence. Follow all site safety requirements.",
  },
  "input-error": {
    category: "CHECK YOUR INFORMATION",
    title: "Review the information",
    description: "Some information could not be validated. Correct it and try again.",
  },
};

const outcomeTones = {
  proceed: "success",
  "weather-restricted": "warning",
  "cannot-proceed": "danger",
  "consult-ausgrid": "warning",
  "support-required": "warning",
  "input-error": "neutral",
} as const satisfies Record<AssessmentOutcomeKind, AssessmentOutcomeTone>;

export interface OutcomeDetail {
  readonly label: string;
  readonly value: string;
}

export interface CalculatedOutcomeDetails {
  readonly soilCode: string;
  readonly poleDetails: readonly OutcomeDetail[];
  readonly siteDetails: readonly OutcomeDetail[];
  readonly comparison: readonly OutcomeDetail[];
}

interface OutcomeVariant<Kind extends AssessmentOutcomeKind> {
  readonly kind: Kind;
  readonly tone: (typeof outcomeTones)[Kind];
  readonly copy: (typeof outcomeCopy)[Kind];
  readonly reasons: readonly string[];
  readonly assessment: CalculatedOutcomeDetails | null;
  readonly supportRequirement?: SupportRequirement;
}

export type AssessmentOutcomeView = {
  [Kind in AssessmentOutcomeKind]: OutcomeVariant<Kind>;
}[AssessmentOutcomeKind];

function createOutcome<Kind extends AssessmentOutcomeKind>(
  kind: Kind,
  reasons: readonly string[],
  assessment: CalculatedOutcomeDetails | null = null,
): OutcomeVariant<Kind> {
  return {
    kind,
    tone: outcomeTones[kind],
    copy: outcomeCopy[kind],
    reasons,
    assessment,
  };
}

function formatQuestionIssues(issues: readonly QuestionIssue[]): string[] {
  return issues.map((issue) => {
    const questionText = assessmentQuestions.find((question) => question.id === issue.questionId)?.text;
    return [questionText, issue.message].filter(Boolean).join(": ");
  });
}

function formatCalculatedDetails(calculator: Extract<CalculatorResult, { status: "calculated" }>): CalculatedOutcomeDetails {
  return {
    soilCode: calculator.pole.soilCode,
    poleDetails: [
      { label: "Pole number", value: calculator.pole.poleNumber },
      { label: "Material", value: calculator.pole.material },
      { label: "Soil code", value: calculator.pole.soilCode },
      { label: "Resolved pole length", value: `${calculator.pole.resolvedPoleLengthM} m (${calculator.pole.lengthSource})` },
      {
        label: "Resolved pole strength",
        value: `${calculator.pole.resolvedPoleStrengthKn} kN (${calculator.pole.resolvedPoleStrengthKn / 4} kN working) (${calculator.pole.strengthSource})`,
      },
      ...(calculator.requestedLookup ? [{
        label: "PEC pole used",
        value: `${calculator.lookupKey.lengthM} m, ${calculator.lookupKey.ultimateTipLoadKn} kN (next available pole; ${calculator.requestedLookup.lengthM} m, ${calculator.requestedLookup.ultimateTipLoadKn} kN not in PEC data)`,
      }] : []),
    ],
    siteDetails: [
      { label: "Occurrence", value: calculator.lookupKey.occurrence },
      { label: "Criticality", value: String(calculator.lookupKey.criticality) },
      { label: "Excavation depth", value: `${calculator.lookupKey.partialExcavationDepthM} m` },
      { label: "Ground slope", value: String(calculator.lookupKey.groundSlope) },
    ],
    comparison: [
      { label: "Measured embedment", value: `${calculator.onSiteEmbedmentDepthM} m` },
      { label: "Required before excavating", value: `${calculator.requiredDepthBeforeExcavatingExactM} m` },
      { label: "Embedment margin", value: `${calculator.embedmentMarginExactM} m` },
    ],
  };
}

function mapCalculatorFailure(
  calculator: Extract<CalculatorResult, { status: "failed" }>,
  assessment: CalculatedOutcomeDetails | null,
): AssessmentOutcomeView {
  const { failure } = calculator;
  const reasons = [failure.message, ...(failure.issues?.map((issue) => `${issue.field}: ${issue.message}`) ?? [])];
  if (failure.code === "pole-length-exceeds-limit" || failure.code === "pole-out-of-scope") return createOutcome("consult-ausgrid", reasons, assessment);
  if (failure.code === "invalid-input") return createOutcome("input-error", reasons, assessment);
  return createOutcome("consult-ausgrid", reasons, assessment);
}

export function mapCalculatorResult(calculator: CalculatorResult): AssessmentOutcomeView {
  if (calculator.status === "failed") return mapCalculatorFailure(calculator, null);
  const details = formatCalculatedDetails(calculator);
  if (!calculator.calculatorEligible) {
    return createOutcome("consult-ausgrid", [
      `Measured embedment is ${calculator.onSiteEmbedmentDepthM} m; at least ${calculator.requiredDepthBeforeExcavatingExactM} m is required.`,
      calculator.message,
    ], details);
  }
  return createOutcome("proceed", [], details);
}

export function mapAssessmentOutcome(assessment: ExcavationAssessmentResult): AssessmentOutcomeView {
  if (assessment.status === "questionnaire-blocked") {
    const reasons = formatQuestionIssues(assessment.questionnaire.issues);
    const hasFailedAnswer = assessment.questionnaire.issues.some((issue) => issue.code === "failed-answer");
    return hasFailedAnswer
      ? createOutcome("consult-ausgrid", reasons)
      : createOutcome("input-error", reasons);
  }

  if (assessment.status === "weather-restricted") {
    const weatherReasons = formatQuestionIssues(assessment.questionnaire.issues);
    const calculatorOutcome = mapCalculatorResult(assessment.calculator);
    switch (calculatorOutcome.kind) {
      case "proceed":
        return createOutcome("weather-restricted", weatherReasons, calculatorOutcome.assessment);
      case "cannot-proceed":
        return createOutcome("consult-ausgrid", [...weatherReasons, ...calculatorOutcome.reasons], calculatorOutcome.assessment);
      case "consult-ausgrid":
        return createOutcome("consult-ausgrid", [...weatherReasons, ...calculatorOutcome.reasons], calculatorOutcome.assessment);
      case "input-error":
        return createOutcome("input-error", [...weatherReasons, ...calculatorOutcome.reasons], calculatorOutcome.assessment);
      case "weather-restricted":
        return calculatorOutcome;
    }
  }

  if (assessment.status === "assessed" && assessment.supportRequirement) {
    const { calculator, supportRequirement } = assessment;
    const cause = calculator.status === "calculated"
      ? mapCalculatorResult(calculator).reasons.slice(0, 1)
      : [calculator.failure.message];
    return {
      ...createOutcome(
        "support-required", [assessment.message, ...cause],
        calculator.status === "calculated" ? formatCalculatedDetails(calculator) : null,
      ),
      supportRequirement,
    };
  }

  return mapCalculatorResult(assessment.calculator);
}
