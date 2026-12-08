import {
  findPole, getCalculatorOptions, poleStrengthCapRepresentativeKn, poleStrengthDisplayCapKn,
  type CalculatorContext,
  type PoleMeasurementInput, type PoleMeasurementResult,
} from "../index.js";
import type { OutcomeDetail } from "./assessment-outcome.js";

export interface FormValues {
  poleNumber: string;
  poleDiscPresent: boolean;
  lengthAboveGroundM: string;
  poleDiscLengthM: string;
  poleDiscStrengthKn: string;
  circumferenceMm: string;
  speciesKey: string;
  occurrence: string;
  criticality: string;
}

export const tipHeightFormatMessage = "Length of Pole Above Ground must be a positive measurement in metres.";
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
  const record = findPole(context.poles, poleNumber);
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
      value: `${measurements.poleLengthM} m (${measurements.lengthMethod === "pole-disc" ? "pole disc" : "estimated from length of pole above ground"})`,
    },
    { label: "Length of Pole Above Ground", value: `${measurements.lengthAboveGroundM} m` },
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
    value: `${measurements.poleLengthM} m (${measurements.lengthMethod === "pole-disc" ? "pole disc" : "estimated from length of pole above ground"})`,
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
  if (values.lengthAboveGroundM.trim()) {
    details.push({ label: "Length of Pole Above Ground", value: `${values.lengthAboveGroundM.trim()} m` });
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
    lengthAboveGroundM: "",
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
  const options = strengthsKn.filter((strength) => strength <= poleStrengthDisplayCapKn)
    .map((strength) => ({ value: String(strength), label: poleStrengthOptionLabel(strength) }));
  if (strengthsKn.some((strength) => strength > poleStrengthDisplayCapKn)) {
    options.push({ value: String(poleStrengthCapRepresentativeKn), label: `>${poleStrengthDisplayCapKn} kN` });
  }
  return options;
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
    lengthAboveGroundM: decimal(values.lengthAboveGroundM),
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
