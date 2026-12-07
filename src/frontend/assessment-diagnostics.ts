import type { CalculatorFailureCode, ExcavationAssessmentResult } from "../index.js";
import type { OutcomeDetail } from "./assessment-outcome.js";

type IncompleteFailureCode = Exclude<CalculatorFailureCode, "pole-length-exceeds-limit" | "pole-out-of-scope">;

const explanations = {
  "invalid-input": ["Review a pole measurement.", "The field listed below is missing, incomplete, or invalid. Correct it before reassessing."],
  "pole-not-found": ["The pole was not found in the loaded data.", "Check the pole number and contact Mains Design if it is correct."],
  "unsupported-material": ["The pole material is not supported.", "The material recorded for this pole cannot be used by this calculator."],
  "missing-soil-code": ["The pole record has no soil code.", "A soil code is needed before the PEC lookup can be completed."],
  "unknown-soil-code": ["The soil code is not available in the PEC data for this material.", "The calculator stopped at the soil-code check; other lookup values have not been verified."],
  "invalid-length-source": ["A pole length source contains an invalid value.", "The calculator could not use the recorded length information."],
  "no-usable-pole-length": ["No usable pole length was available.", "The calculator could not resolve a pole length from the available sources."],
  "invalid-strength-source": ["A pole strength source contains an invalid value.", "The calculator could not use the recorded strength information."],
  "no-usable-pole-strength": ["No usable pole strength was available.", "The calculator could not resolve a pole strength from the available sources."],
  "missing-pec-dataset": ["The PEC data for this pole material is unavailable.", "A matching material dataset is needed to complete the assessment."],
  "invalid-dataset": ["The calculator data could not be validated.", "The assessment cannot continue using this dataset."],
  "data-unavailable": ["The required calculator data is unavailable.", "The assessment cannot continue without the required data."],
  "no-pec-match": ["No PEC record matches this combination of values.", "The complete combination was not found; this does not identify any single value as incorrect."],
  "ambiguous-pec-match": ["Matching PEC records contain conflicting results.", "The calculator cannot choose between conflicting results for this combination."],
  "invalid-pec-calculation": ["The matching PEC record is not marked as a valid calculation.", "The matched record cannot be used to complete the assessment."],
  "invalid-required-depth": ["The required depth from the matching PEC record could not be used.", "The required depth or resulting threshold is not usable for the assessment."],
  "pole-formula-not-supported": ["This pole type needs a different strength calculation.", "Automatic pole-strength calculation is not yet available for non-timber poles without a usable pole-disc strength. Consult Ausgrid."],
  "unknown-pole-species": ["The species key was not found in the species map.", "Check the species key or leave it blank to use the timber default grade."],
  "unexpected-error": ["The calculator could not complete the assessment.", "The specific cause is not available. Contact Mains Design for an assessment."],
} as const satisfies Record<IncompleteFailureCode, readonly [string, string]>;

const measurementFieldLabels: Readonly<Record<string, string>> = {
  "poleDisc.lengthM": "Pole disc length",
  "poleDisc.strengthKn": "Pole disc strength",
  "poleDisc.strengthBasis": "Strength shown on disc",
  lengthAboveGroundM: "Length of Pole Above Ground",
  circumferenceMm: "Circumference at ground level",
  speciesKey: "Pole species",
  occurrence: "Occurrence",
  criticality: "Criticality",
};

export interface AssessmentDiagnostic {
  readonly summary: string;
  readonly explanation: string;
  readonly values: readonly OutcomeDetail[];
}

export function incompleteAssessmentDiagnostic(assessment: ExcavationAssessmentResult): AssessmentDiagnostic | null {
  if (assessment.status === "questionnaire-blocked" || assessment.calculator.status !== "failed") return null;
  const { failure } = assessment.calculator;
  if (failure.code === "pole-length-exceeds-limit" || failure.code === "pole-out-of-scope") return null;
  const [defaultSummary, defaultExplanation] = explanations[failure.code];
  let summary: string = defaultSummary;
  let explanation: string = defaultExplanation;
  const diagnostic = failure.lookupDiagnostics;
  const values: OutcomeDetail[] = [];
  if (failure.code === "invalid-input") {
    const issues = failure.issues ?? (failure.field ? [{ field: failure.field, message: failure.message }] : []);
    for (const issue of issues) {
      values.push({
        label: measurementFieldLabels[issue.field] ?? issue.field,
        value: issue.message,
      });
    }
  } else if (diagnostic && failure.code === "unknown-soil-code") {
    values.push({ label: "Soil code", value: diagnostic.key.soilCode });
  } else if (failure.code === "no-usable-pole-strength" && failure.poleStrengthDiagnostics) {
    const strength = failure.poleStrengthDiagnostics;
    const calculated = `${strength.calculatedUltimateStrengthKn.toFixed(2)} kN`;
    summary = "Calculated pole strength is below the available PEC options.";
    explanation = "The calculated value is lower than every available PEC strength. It has not been rounded up.";
    values.push(
      { label: "Calculated strength before PEC rounding", value: calculated },
      {
        label: "Rounded PEC strength used",
        value: strength.roundedUltimateStrengthKn === null
          ? `No available strength at or below ${calculated}`
          : `${strength.roundedUltimateStrengthKn} kN`,
      },
      {
        label: "Minimum available PEC strength",
        value: strength.minimumAvailableStrengthKn === null
          ? "No PEC strength options are available"
          : `${strength.minimumAvailableStrengthKn} kN`,
      },
    );
  } else if (diagnostic && (failure.code === "no-pec-match" || failure.code === "ambiguous-pec-match"
    || failure.code === "invalid-pec-calculation" || failure.code === "invalid-required-depth")) {
    const { key } = diagnostic;
    values.push(
      { label: "Material", value: key.material },
      { label: "Soil code", value: key.soilCode },
      { label: "Occurrence", value: key.occurrence },
      { label: "Pole length", value: `${key.lengthM} m (${diagnostic.lengthSource})` },
      { label: "Ultimate tip load", value: `${key.ultimateTipLoadKn} kN (${diagnostic.strengthSource})` },
      { label: "Criticality", value: String(key.criticality) },
      { label: "Backfill", value: key.backfill },
      { label: "Ground slope", value: `${key.groundSlope} degrees` },
      { label: "Excavation depth", value: `${key.partialExcavationDepthM} m` },
    );
  }
  return { summary, explanation, values };
}
