import {
  assessmentQuestions,
  type AssessmentAnswers,
  type ExcavationAssessmentResult,
  type PoleMeasurementResult,
} from "../index.js";
import type { FormValues } from "./assessment-form.js";
import { poleMeasurementDetails, poleStrengthOptionLabel } from "./assessment-form.js";
import { mapAssessmentOutcome, type AssessmentOutcomeView, type OutcomeDetail } from "./assessment-outcome.js";

export interface ReportContactInput {
  readonly contractorName: string;
  readonly companyName: string;
  readonly email: string;
  readonly phone: string;
}

export interface ReportContact {
  readonly contractorName: string;
  readonly companyName: string | null;
  readonly email: string;
  readonly phone: string | null;
}

export type ReportContactField = keyof ReportContactInput;

export interface ReportContactError {
  readonly field: ReportContactField;
  readonly message: string;
}

export type ReportContactValidation =
  | { readonly status: "valid"; readonly contact: ReportContact }
  | { readonly status: "invalid"; readonly errors: readonly ReportContactError[] };

export interface AssessmentReportSection {
  readonly title: string;
  readonly details: readonly OutcomeDetail[];
}

export interface AssessmentReport {
  readonly generatedAt: string;
  readonly contact: ReportContact;
  readonly confirmation: "Confirmed";
  readonly screeningAnswers: readonly { readonly question: string; readonly answer: "Yes" | "No" }[];
  readonly assessmentInputs: readonly OutcomeDetail[];
  readonly outcome: Pick<AssessmentOutcomeView, "tone" | "copy" | "reasons">;
  readonly calculatedSections: readonly AssessmentReportSection[];
  readonly disclaimers: readonly string[];
}

export interface BuildAssessmentReportInput {
  readonly contact: ReportContact;
  readonly answers: AssessmentAnswers;
  readonly values: FormValues;
  readonly assessment: ExcavationAssessmentResult;
  readonly measurements?: PoleMeasurementResult | null;
  readonly generatedAt?: Date;
}

const emailAddressPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function trimmed(value: string): string {
  return value.trim();
}

export function validateReportContact(input: ReportContactInput): ReportContactValidation {
  const contractorName = trimmed(input.contractorName);
  const companyName = trimmed(input.companyName);
  const email = trimmed(input.email);
  const phone = trimmed(input.phone);
  const errors: ReportContactError[] = [];

  if (!contractorName) errors.push({ field: "contractorName", message: "Enter the contractor's name." });
  else if (contractorName.length > 120) {
    errors.push({ field: "contractorName", message: "Contractor name must be 120 characters or fewer." });
  }

  if (!email || !emailAddressPattern.test(email) || email.length > 254) {
    errors.push({ field: "email", message: "Enter a valid contact email address (maximum 254 characters)." });
  }
  if (companyName.length > 120) {
    errors.push({ field: "companyName", message: "Company name must be 120 characters or fewer." });
  }
  if (phone.length > 40) {
    errors.push({ field: "phone", message: "Contact phone must be 40 characters or fewer." });
  }

  if (errors.length) return { status: "invalid", errors };
  return {
    status: "valid",
    contact: {
      contractorName,
      companyName: companyName || null,
      email,
      phone: phone || null,
    },
  };
}

export function assessmentInputDetails(values: FormValues): OutcomeDetail[] {
  const discLength = values.poleDiscPresent ? trimmed(values.poleDiscLengthM) : "";
  const discStrength = values.poleDiscPresent ? trimmed(values.poleDiscStrengthKn) : "";
  const formulaRequired = !values.poleDiscPresent || !discStrength;
  return [
    { label: "Pole number entered", value: trimmed(values.poleNumber) || "Not provided" },
    { label: "Pole disc present", value: values.poleDiscPresent ? "Yes" : "No" },
    { label: "Tip height above ground entered", value: trimmed(values.tipHeightAboveGroundM) || "Not provided" },
    { label: "Pole disc length entered", value: discLength || "Not provided" },
    {
      label: "Pole disc strength entered",
      value: discStrength
        ? poleStrengthOptionLabel(Number(discStrength))
        : "Not provided",
    },
    { label: "Circumference entered", value: formulaRequired && trimmed(values.circumferenceMm) ? `${trimmed(values.circumferenceMm)} mm` : "Not provided" },
    { label: "Species entered", value: formulaRequired ? trimmed(values.speciesKey) || "Not provided (S2 default)" : "Not used" },
    { label: "Occurrence", value: trimmed(values.occurrence) || "Not provided" },
    { label: "Criticality", value: trimmed(values.criticality) || "Not provided" },
  ];
}

export function calculatedSections(
  outcome: AssessmentOutcomeView, measurements?: PoleMeasurementResult | null,
): AssessmentReportSection[] {
  const sections: AssessmentReportSection[] = measurements
    ? [{ title: "Derived pole measurements", details: poleMeasurementDetails(measurements) }]
    : [];
  if (!outcome.assessment) return sections;
  sections.push(
    {
      title: "Pole and soil details",
      details: [
        { label: "Soil code", value: outcome.assessment.soilCode },
        ...outcome.assessment.poleDetails,
      ],
    },
    { title: "Site details", details: outcome.assessment.siteDetails },
    { title: "Site comparison", details: outcome.assessment.comparison },
  );
  return sections;
}

export const reportDisclaimers: readonly string[] = [
  "This report is generated by a planning pre-screening tool. It is not an engineering assessment or approval and does not authorise excavation.",
  "All temporary excavations near Ausgrid infrastructure must be sent to Ausgrid for review and approval through an approved channel.",
  "Downloading this PDF does not send or submit it to Ausgrid.",
];

export function buildAssessmentReport(input: BuildAssessmentReportInput): AssessmentReport {
  const outcome = mapAssessmentOutcome(input.assessment);
  return {
    generatedAt: (input.generatedAt ?? new Date()).toISOString(),
    contact: input.contact,
    confirmation: "Confirmed",
    screeningAnswers: assessmentQuestions.map((question) => ({
      question: question.text,
      answer: input.answers[question.id] ? "Yes" : "No",
    })),
    assessmentInputs: assessmentInputDetails(input.values),
    outcome: {
      tone: outcome.tone,
      copy: outcome.copy,
      reasons: outcome.reasons,
    },
    calculatedSections: calculatedSections(outcome, input.measurements),
    disclaimers: reportDisclaimers,
  };
}
