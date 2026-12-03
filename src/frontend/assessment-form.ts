import {
  assessExcavation, derivePoleMeasurements, evaluateAssessmentQuestions, getCalculatorOptions, isWeatherOnlyAssessmentFailure,
  normalizeMaterial, validateCalculatorInput,
  type CalculatorContext, type ExcavationAssessmentResult,
  type PoleMeasurementInput, type PoleMeasurementResult, type PoleSpeciesLookup,
} from "../index.js";
import type { OutcomeDetail } from "./assessment-outcome.js";

export interface FormValues {
  poleNumber: string;
  poleDiscPresent: boolean;
  tipHeightAboveGroundM: string;
  poleDiscLengthM: string;
  poleDiscStrengthKn: string;
  circumferenceMm: string;
  speciesKey: string;
  occurrence: string;
  criticality: string;
}

export type FormOutcome =
  | { status: "error"; message: string }
  | { status: "result"; assessment: ExcavationAssessmentResult; poleMeasurements: PoleMeasurementResult | null };

export const tipHeightFormatMessage = "Tip height above ground must be a positive measurement in metres.";
export const defaultOccurrence = "Generally";
export const defaultCriticality = "2";

// A soil code with none of the allowed occurrences falls back to Generally; the calculation
// then reports the missing PEC data to the user.
export function availableOccurrenceOptions(occurrences: readonly string[]): string[] {
  const allowed = ["Crests & Upper Slopes", "Drainage", "Generally"];
  const options = occurrences.filter((occurrence) => allowed.includes(occurrence));
  return options.length ? options : [defaultOccurrence];
}

export function poleOccurrences(context: CalculatorContext, poleNumber: string): readonly string[] {
  const record = context.poles.get(poleNumber);
  if (!record) return [];
  const options = getCalculatorOptions(context, record["type-material"], record["soil-type"]);
  return options.status === "ok" ? options.value.occurrences : [];
}

export function poleMeasurementDetails(measurements: PoleMeasurementResult): OutcomeDetail[] {
  const strengthSource = measurements.strengthMethod === "pole-disc"
    ? "Pole disc" : `NS220 timber formula (f'b ${measurements.stressGrade ?? "S2"})`;
  return [
    {
      label: "Pole length",
      value: `${measurements.poleLengthM} m (${measurements.lengthMethod === "pole-disc" ? "pole disc" : "estimated from tip height"})`,
    },
    { label: "Tip height above ground", value: `${measurements.tipHeightAboveGroundM} m` },
    { label: "Inferred embedment depth", value: `${measurements.embedmentDepthM} m` },
    {
      label: "Ultimate pole strength (working strength)",
      value: `${measurements.ultimateStrengthKn} kN (${measurements.workingStrengthKn} kN working)`,
    },
    ...(measurements.strengthMethod === "ns220-formula" ? [
      {
        label: "Calculated strength before PEC rounding",
        value: `${measurements.calculatedUltimateStrengthKn.toFixed(2)} kN`,
      },
      { label: "Rounded PEC strength used", value: `${measurements.ultimateStrengthKn} kN` },
    ] : []),
    { label: "Strength source", value: strengthSource },
    ...(measurements.circumferenceMm === null ? [] : [{
      label: "Circumference at ground level", value: `${measurements.circumferenceMm} mm`,
    }]),
  ];
}

export function poleDetailsWithMeasurements(
  details: readonly OutcomeDetail[],
  measurements: PoleMeasurementResult | null,
): OutcomeDetail[] {
  if (!measurements) return [...details];
  const resolvedLength: OutcomeDetail = {
    label: "Resolved pole length",
    value: `${measurements.poleLengthM} m (${measurements.lengthMethod === "pole-disc" ? "pole disc" : "estimated from tip height"})`,
  };
  const strengthSource = measurements.strengthMethod === "pole-disc"
    ? "Pole disc" : `NS220 timber formula (f'b ${measurements.stressGrade ?? "S2"})`;
  return [
    ...details.map((detail) => detail.label === resolvedLength.label ? resolvedLength : detail),
    { label: "Inferred embedment depth", value: `${measurements.embedmentDepthM} m` },
    { label: "Strength source", value: strengthSource },
    ...(measurements.strengthMethod === "ns220-formula" ? [
      { label: "Calculated strength before PEC rounding", value: `${measurements.calculatedUltimateStrengthKn.toFixed(2)} kN` },
      { label: "Rounded PEC strength used", value: `${measurements.ultimateStrengthKn} kN` },
    ] : []),
  ];
}

export function siteMeasurementDetails(values: FormValues): OutcomeDetail[] {
  const details: OutcomeDetail[] = [];
  if (values.tipHeightAboveGroundM.trim()) {
    details.push({ label: "Tip height above ground", value: `${values.tipHeightAboveGroundM.trim()} m` });
  }
  if (values.poleDiscPresent && values.poleDiscLengthM.trim()) {
    details.push({ label: "Pole length from disc", value: `${values.poleDiscLengthM.trim()} m` });
  }
  if (values.poleDiscPresent && values.poleDiscStrengthKn.trim()) {
    details.push({ label: "Pole disc strength", value: `${values.poleDiscStrengthKn.trim()} kN ultimate` });
  }
  const formulaRequired = !values.poleDiscPresent || !values.poleDiscStrengthKn.trim();
  if (formulaRequired && values.circumferenceMm.trim()) {
    details.push({ label: "Circumference at ground level", value: `${values.circumferenceMm.trim()} mm` });
  }
  if (formulaRequired && values.speciesKey.trim()) {
    details.push({ label: "Pole species", value: values.speciesKey.trim() });
  }
  return details;
}

export function createDefaultFormValues(poleNumber: string, occurrences: readonly string[]): FormValues {
  return {
    poleNumber,
    poleDiscPresent: false,
    tipHeightAboveGroundM: "",
    poleDiscLengthM: "",
    poleDiscStrengthKn: "",
    circumferenceMm: "",
    speciesKey: "",
    occurrence: availableDefaultOccurrence(occurrences),
    criticality: defaultCriticality,
  };
}

export function poleStrengthOptionLabel(ultimateStrengthKn: number): string {
  return `${ultimateStrengthKn} kN ultimate (${ultimateStrengthKn / 4} kN working)`;
}

export function poleStrengthOptions(strengthsKn: readonly number[]): { value: string; label: string }[] {
  return strengthsKn.map((strength) => ({ value: String(strength), label: poleStrengthOptionLabel(strength) }));
}

export function availableDefaultOccurrence(occurrences: readonly string[]): string {
  return availableOccurrenceOptions(occurrences).includes(defaultOccurrence) ? defaultOccurrence : "";
}

function decimal(value: string): number {
  const text = value.trim();
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) ? Number(text) : NaN;
}

export function poleMeasurementInputCandidate(values: FormValues, material: string): PoleMeasurementInput {
  const strength = values.poleDiscStrengthKn.trim() ? decimal(values.poleDiscStrengthKn) : null;
  const formulaRequired = !values.poleDiscPresent || strength === null;
  return {
    material,
    poleDisc: values.poleDiscPresent ? {
      lengthM: values.poleDiscLengthM.trim() ? decimal(values.poleDiscLengthM) : NaN,
      strengthKn: strength,
      strengthBasis: strength === null ? null : "ultimate",
    } : null,
    tipHeightAboveGroundM: decimal(values.tipHeightAboveGroundM),
    circumferenceMm: formulaRequired && values.circumferenceMm.trim() ? decimal(values.circumferenceMm) : null,
    speciesKey: formulaRequired && values.speciesKey.trim() ? values.speciesKey.trim() : null,
  };
}

export function calculatorInputFromMeasurements(
  values: FormValues,
  poleNumber: string,
  measurements: PoleMeasurementResult,
): Record<string, unknown> {
  return {
    poleNumber,
    onSitePoleLengthM: measurements.poleLengthM,
    onSitePoleStrengthKn: measurements.ultimateStrengthKn,
    onSiteEmbedmentDepthM: measurements.embedmentDepthM,
    occurrence: values.occurrence,
    criticality: decimal(values.criticality),
  };
}

export function assessForm(
  answers: unknown,
  confirmed: boolean,
  selectedPole: string | null,
  values: FormValues,
  context: CalculatorContext,
  speciesLookup: PoleSpeciesLookup,
): FormOutcome {
  if (!confirmed) return { status: "error", message: "Confirm that you have reviewed all ten screening criteria before calculating." };
  const questionnaire = evaluateAssessmentQuestions(answers);
  if (questionnaire.status === "blocked" && !isWeatherOnlyAssessmentFailure(questionnaire)) {
    return { status: "result", assessment: assessExcavation(answers, undefined, context), poleMeasurements: null };
  }
  if (selectedPole === null || selectedPole !== values.poleNumber.trim()) {
    return { status: "error", message: "Find and select a pole before calculating." };
  }
  const record = context.poles.get(selectedPole);
  if (!record) return { status: "error", message: "The selected pole is no longer available. Search and select it again." };
  const material = normalizeMaterial(record["type-material"] ?? "");
  const measurement = derivePoleMeasurements(
    poleMeasurementInputCandidate(values, material ?? record["type-material"] ?? ""),
    context,
    speciesLookup,
  );
  if (measurement.status === "failed") {
    return {
      status: "result",
      assessment: assessExcavation(answers, undefined, context, undefined, measurement),
      poleMeasurements: null,
    };
  }
  const validated = validateCalculatorInput(calculatorInputFromMeasurements(values, selectedPole, measurement.value));
  if (validated.status === "failed") {
    return {
      status: "error",
      message: validated.failure.issues?.map((issue) => `${issue.field}: ${issue.message}`).join("\n")
        ?? `${validated.failure.code}: ${validated.failure.message}`,
    };
  }
  return {
    status: "result",
    assessment: assessExcavation(answers, validated.value, context),
    poleMeasurements: measurement.value,
  };
}
