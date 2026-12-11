import { assessmentQuestions, calculatorPolicy, type BatchAssessmentResult, type BatchAssessmentSummary, type PoleAssessmentOutcome } from "../index.js";
import { assessmentInputDetails, calculatedSections, reportDisclaimers, type AssessmentReportSection, type ReportContact } from "./assessment-report.js";
import { mapAssessmentOutcome, mapCalculatorResult, type OutcomeDetail } from "./assessment-outcome.js";
import { batchQuestionText, type PoleSnapshot } from "./batch-form.js";

export type CompletedBatch = Extract<BatchAssessmentResult, { status: "completed" }>;

export const outcomeLabels: Readonly<Record<PoleAssessmentOutcome, string>> = {
  "criteria-met": "Criteria met",
  "weather-restricted": "Weather restricted",
  "criteria-not-met": "Criteria not met",
  "support-required": "Support required",
  "unable-to-assess": "Unable to assess",
  "invalid-input": "Invalid input",
};
export const outcomeOrder: readonly PoleAssessmentOutcome[] = ["criteria-met", "weather-restricted", "criteria-not-met", "support-required", "unable-to-assess", "invalid-input"];

export interface BatchAssessmentReport {
  readonly generatedAt: string;
  readonly contact: ReportContact;
  readonly confirmation: "Confirmed";
  readonly summary: BatchAssessmentSummary;
  readonly scenario: readonly OutcomeDetail[];
  readonly screeningAnswers: readonly { readonly reference: string; readonly question: string; readonly yes: number; readonly no: number }[];
  readonly poles: readonly {
    readonly poleNumber: string;
    readonly outcome: PoleAssessmentOutcome;
    readonly exceptions: readonly string[];
    readonly reasons: readonly string[];
    readonly assessmentInputs: readonly OutcomeDetail[];
    readonly calculatedSections: readonly AssessmentReportSection[];
  }[];
  readonly disclaimers: readonly string[];
}

export function buildBatchAssessmentReport(input: {
  readonly result: CompletedBatch;
  readonly snapshots: readonly PoleSnapshot[];
  readonly contact: ReportContact;
  readonly generatedAt?: Date;
}): BatchAssessmentReport {
  const { result, snapshots } = input;
  if (!snapshots.length || result.entries.length !== snapshots.length || result.summary.total !== snapshots.length) {
    throw new Error("Batch report results do not match the submitted pole snapshots.");
  }
  const poles = result.entries.map((entry, index) => {
    const snapshot = snapshots[index];
    if (!snapshot || entry.inputIndex !== index || (entry.poleNumber !== null && entry.poleNumber !== snapshot.poleNumber)) {
      throw new Error("Batch report entry does not match the submitted pole snapshot.");
    }
    const exceptions = assessmentQuestions.flatMap((question, questionIndex) =>
      snapshot.answers[question.id] === false ? [`Q${questionIndex + 1}: No`] : []);
    const reasons: string[] = [];
    if (entry.status === "invalid-request") reasons.push(...entry.issues.map((issue) => issue.message));
    else {
      const issues = entry.assessment.questionnaire.status === "blocked" ? entry.assessment.questionnaire.issues : [];
      for (const issue of issues) {
        if (issue.code === "failed-answer") continue;
        const questionIndex = assessmentQuestions.findIndex((question) => question.id === issue.questionId);
        reasons.push(`${questionIndex < 0 ? issue.questionId : `Q${questionIndex + 1}`}: ${issue.message}`);
      }
      if (entry.assessment.status !== "questionnaire-blocked") {
        const supported = entry.assessment.status === "assessed" ? entry.assessment.supportRequirement : undefined;
        if (supported) {
          const [message, ...cause] = mapAssessmentOutcome(entry.assessment).reasons;
          reasons.push(message ?? "", `Number of blocks required: ${supported.blocksRequired}`, ...cause);
        } else reasons.push(...mapCalculatorResult(entry.assessment.calculator).reasons);
      }
    }
    const sections = entry.status === "assessed"
      ? calculatedSections(mapAssessmentOutcome(entry.assessment), snapshot.measurements) : [];
    return {
      poleNumber: snapshot.poleNumber, outcome: entry.outcome, exceptions, reasons,
      assessmentInputs: assessmentInputDetails(snapshot.values),
      calculatedSections: sections.map((section) => ({
        ...section,
        details: section.details.filter(({ label }) => label !== "Excavation depth" && label !== "Ground slope"),
      })),
    };
  });
  return {
    generatedAt: (input.generatedAt ?? new Date()).toISOString(),
    contact: { ...input.contact },
    confirmation: "Confirmed",
    summary: { ...result.summary, counts: { ...result.summary.counts } },
    scenario: [
      { label: "Backfill", value: calculatorPolicy.backfill },
      { label: "Excavation depth", value: `${calculatorPolicy.excavationDepthM} m` },
      { label: "Ground slope", value: `${calculatorPolicy.groundSlope} degrees` },
    ],
    screeningAnswers: assessmentQuestions.map((question, index) => {
      const yes = snapshots.filter((snapshot) => snapshot.answers[question.id] === true).length;
      const no = snapshots.filter((snapshot) => snapshot.answers[question.id] === false).length;
      return { reference: `Q${index + 1}`, question: batchQuestionText[question.id], yes, no };
    }),
    poles,
    disclaimers: [...reportDisclaimers,
      "A No screening answer means its criterion is not met. If the condition can be corrected, update the answer and reassess; otherwise consult Ausgrid to determine what pole support is required. When weather is the only No, the embedment check still runs, but work must not begin until weather limits are met.",
      "Criteria not met: consult Ausgrid to determine whether support structures are needed; this assessment does not determine support requirements. Unable to assess or invalid input: resolve the issues and obtain an assessment; do not treat these outcomes as passes.",
      "Support required: the pole must be supported with the stated number of blocks, each greater than 2 tonnes, before excavation.",
    ],
  };
}
