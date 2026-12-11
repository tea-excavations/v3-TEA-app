import type { CalculatorContext } from "../data/calculator-context.js";
import type { PoleSpeciesLookup } from "../data/species-map.js";
import { normalizeMaterial } from "../data/materials.js";
import type { PoleStressGrade } from "../data/records.js";
import { calculationFailure, pecCombinationUnavailableMessage } from "../failures.js";
import { calculatorPolicy, type Outcome, type PoleMaterial } from "../models/calculator.js";
import type { PoleMeasurementResult } from "../models/pole-measurements.js";

const timberKFactor = 0.8;
const defaultStressGrade: PoleStressGrade = "S2";
const stressGradeStrengthMpa: Readonly<Record<PoleStressGrade, number>> = Object.freeze({ S1: 100, S2: 80 });

interface ValidatedInput {
  material: PoleMaterial;
  poleDisc: null | {
    lengthM: number;
    strengthKn: number | null;
    strengthBasis: "ultimate" | "working" | null;
  };
  lengthAboveGroundM: number;
  circumferenceMm: number | null;
  speciesKey: string | null;
  poleYear: number | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function hasUnexpectedKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).some((key) => !allowed.includes(key));
}

function finitePositive(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function validateInput(value: unknown): Outcome<ValidatedInput> {
  if (!isRecord(value) || hasUnexpectedKeys(value, [
    "material", "poleDisc", "lengthAboveGroundM", "circumferenceMm", "speciesKey", "poleYear",
  ])) return calculationFailure("invalid-input");

  const material = normalizeMaterial(value.material);
  if (!material) return calculationFailure("unsupported-material", "material");
  if (!finitePositive(value.lengthAboveGroundM)) return calculationFailure("invalid-input", "lengthAboveGroundM");
  if (!Object.hasOwn(value, "poleDisc")) return calculationFailure("invalid-input", "poleDisc");

  let poleDisc: ValidatedInput["poleDisc"] = null;
  if (value.poleDisc !== null) {
    if (!isRecord(value.poleDisc) || hasUnexpectedKeys(value.poleDisc, ["lengthM", "strengthKn", "strengthBasis"])) {
      return calculationFailure("invalid-input", "poleDisc");
    }
    if (!finitePositive(value.poleDisc.lengthM)) return calculationFailure("invalid-input", "poleDisc.lengthM");
    const rawStrength = value.poleDisc.strengthKn;
    const strengthKn = rawStrength === undefined || rawStrength === null ? null : rawStrength;
    if (strengthKn !== null && !finitePositive(strengthKn)) return calculationFailure("invalid-input", "poleDisc.strengthKn");
    const rawBasis = value.poleDisc.strengthBasis;
    let strengthBasis: "ultimate" | "working" | null;
    if (rawBasis === undefined || rawBasis === null) strengthBasis = null;
    else if (rawBasis === "ultimate" || rawBasis === "working") strengthBasis = rawBasis;
    else return calculationFailure("invalid-input", "poleDisc.strengthBasis");
    if (strengthKn !== null && strengthBasis !== "ultimate" && strengthBasis !== "working") {
      return calculationFailure("invalid-input", "poleDisc.strengthBasis");
    }
    if (strengthKn === null && strengthBasis !== null) return calculationFailure("invalid-input", "poleDisc.strengthBasis");
    poleDisc = { lengthM: value.poleDisc.lengthM, strengthKn, strengthBasis };
  }

  const rawCircumference = value.circumferenceMm;
  const circumferenceMm = rawCircumference === undefined || rawCircumference === null ? null : rawCircumference;
  if (circumferenceMm !== null && !finitePositive(circumferenceMm)) return calculationFailure("invalid-input", "circumferenceMm");

  const rawSpeciesKey = value.speciesKey;
  if (rawSpeciesKey !== undefined && rawSpeciesKey !== null && typeof rawSpeciesKey !== "string") {
    return calculationFailure("invalid-input", "speciesKey");
  }
  const speciesKey = typeof rawSpeciesKey === "string" && rawSpeciesKey.trim()
    ? rawSpeciesKey.trim().toUpperCase() : null;

  const rawYear = value.poleYear;
  const poleYear = rawYear === undefined || rawYear === null ? null : rawYear;
  if (poleYear !== null && (typeof poleYear !== "number" || !Number.isSafeInteger(poleYear))) {
    return calculationFailure("invalid-input", "poleYear");
  }

  return {
    status: "ok",
    value: { material, poleDisc, lengthAboveGroundM: value.lengthAboveGroundM, circumferenceMm, speciesKey, poleYear },
  };
}

function chooseNearestLength(lengths: readonly number[], target: number, tipHeight: number): number | undefined {
  let selected: number | undefined;
  let distance = Number.POSITIVE_INFINITY;
  for (const length of lengths) {
    if (length <= tipHeight) continue;
    const nextDistance = Math.abs(length - target);
    if (nextDistance < distance || (nextDistance === distance && (selected === undefined || length < selected))) {
      selected = length;
      distance = nextDistance;
    }
  }
  return selected;
}

function roundStrengthToPecOption(strengths: readonly number[], value: number): number | undefined {
  const lowest = strengths[0];
  if (lowest === undefined) return undefined;
  const withinTopTenPercent = strengths.find((strength) => value <= strength && value >= 0.9 * strength);
  if (withinTopTenPercent !== undefined) return withinTopTenPercent;
  if (value < lowest) return lowest;
  let selected = lowest;
  for (const strength of strengths) {
    if (strength > value) break;
    selected = strength;
  }
  return selected;
}

function strengthForLength(available: readonly number[] | undefined, rounded: number): number | undefined {
  if (!available) return undefined;
  return available.find((strength) => strength >= rounded);
}

export function derivePoleMeasurements(
  value: unknown,
  context: CalculatorContext,
  species: PoleSpeciesLookup,
): Outcome<PoleMeasurementResult> {
  const parsed = validateInput(value);
  if (parsed.status === "failed") return parsed;
  const input = parsed.value;
  const dataset = context.pec.get(input.material);
  if (!dataset) return calculationFailure("missing-pec-dataset");

  if (input.poleDisc && input.poleDisc.lengthM > calculatorPolicy.maximumPoleLengthM) {
    return calculationFailure("pole-out-of-scope");
  }
  if (input.poleDisc && !dataset.lengthsM.includes(input.poleDisc.lengthM)) {
    return calculationFailure("invalid-input", "poleDisc.lengthM");
  }
  if (input.poleDisc && input.poleDisc.lengthM <= input.lengthAboveGroundM) {
    return calculationFailure("invalid-input", "lengthAboveGroundM");
  }

  const strengthFromDisc = input.poleDisc?.strengthKn !== null && input.poleDisc?.strengthKn !== undefined;
  const needsFormula = !strengthFromDisc;
  if (needsFormula && input.material !== "timber") return calculationFailure("pole-formula-not-supported");
  const circumferenceMm = input.circumferenceMm;
  if (needsFormula && circumferenceMm === null) return calculationFailure("invalid-input", "circumferenceMm");

  let speciesKey: string | null = null;
  let stressGrade: PoleStressGrade | null = null;
  if (input.speciesKey) {
    const found = species.get(input.speciesKey);
    if (!found) return calculationFailure("unknown-pole-species", "speciesKey");
    speciesKey = found.key;
    stressGrade = found["stress-grade"];
  }

  let poleLengthM: number;
  let lengthMethod: PoleMeasurementResult["lengthMethod"];
  if (input.poleDisc) {
    poleLengthM = input.poleDisc.lengthM;
    lengthMethod = "pole-disc";
  } else {
    const theoreticalEmbedmentM = (0.1 * input.lengthAboveGroundM + 0.6) / 0.9;
    const estimatedLengthM = input.lengthAboveGroundM + theoreticalEmbedmentM;
    if (estimatedLengthM > calculatorPolicy.maximumPoleLengthM) return calculationFailure("pole-out-of-scope");
    const selectedLength = chooseNearestLength(dataset.pecLengthsM, estimatedLengthM, input.lengthAboveGroundM);
    if (selectedLength === undefined) return calculationFailure("no-usable-pole-length");
    poleLengthM = selectedLength;
    lengthMethod = "inferred";
  }

  const embedmentDepthM = Number((poleLengthM - input.lengthAboveGroundM).toFixed(2));
  if (!Number.isFinite(embedmentDepthM) || embedmentDepthM <= 0) return calculationFailure("invalid-input", "lengthAboveGroundM");

  let calculatedUltimateStrengthKn: number;
  let ultimateStrengthKn: number;
  let strengthMethod: PoleMeasurementResult["strengthMethod"];
  if (strengthFromDisc && input.poleDisc?.strengthKn !== null && input.poleDisc?.strengthKn !== undefined) {
    const strengthBasis = input.poleDisc.strengthBasis;
    if (!strengthBasis) return calculationFailure("invalid-input", "poleDisc.strengthBasis");
    calculatedUltimateStrengthKn = strengthBasis === "working" ? input.poleDisc.strengthKn * 4 : input.poleDisc.strengthKn;
    if (!Number.isFinite(calculatedUltimateStrengthKn) || calculatedUltimateStrengthKn <= 0
      || !dataset.strengthsKn.includes(calculatedUltimateStrengthKn)) {
      return calculationFailure("invalid-input", "poleDisc.strengthKn");
    }
    ultimateStrengthKn = calculatedUltimateStrengthKn;
    strengthMethod = "pole-disc";
  } else {
    const grade = stressGrade ?? defaultStressGrade;
    stressGrade = grade;
    const fbMpa = stressGradeStrengthMpa[grade];
    if (circumferenceMm === null) return calculationFailure("invalid-input", "circumferenceMm");
    const diameterM = circumferenceMm / 1000 / Math.PI;
    calculatedUltimateStrengthKn = (1000 * (timberKFactor * fbMpa * Math.PI * diameterM ** 3)) / (32 * input.lengthAboveGroundM);
    if (!Number.isFinite(calculatedUltimateStrengthKn) || calculatedUltimateStrengthKn <= 0) {
      return calculationFailure("invalid-input", "circumferenceMm");
    }
    const roundedStrength = roundStrengthToPecOption(dataset.pecStrengthsKn, calculatedUltimateStrengthKn);
    if (roundedStrength === undefined) return calculationFailure("no-usable-pole-strength");
    const lengthStrength = strengthForLength(dataset.strengthsByLengthKn.get(poleLengthM), roundedStrength);
    if (lengthStrength === undefined) {
      const failure = calculationFailure("no-pec-match", undefined, pecCombinationUnavailableMessage(poleLengthM, roundedStrength));
      return {
        ...failure,
        failure: {
          ...failure.failure,
          poleStrengthDiagnostics: {
            calculatedUltimateStrengthKn, roundedUltimateStrengthKn: roundedStrength,
            minimumAvailableStrengthKn: dataset.pecStrengthsKn[0] ?? null,
          },
        },
      };
    }
    ultimateStrengthKn = lengthStrength;
    strengthMethod = "ns220-formula";
  }

  return {
    status: "ok",
    value: Object.freeze({
      material: input.material, poleLengthM, lengthAboveGroundM: input.lengthAboveGroundM,
      embedmentDepthM, circumferenceMm, ultimateStrengthKn,
      workingStrengthKn: ultimateStrengthKn / 4, calculatedUltimateStrengthKn,
      lengthMethod, strengthMethod, speciesKey, stressGrade, poleYear: input.poleYear,
    }),
  };
}
