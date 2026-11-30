import type { CalculatorInput, MeasurementSource, Outcome, PoleInfo } from "../models/calculator.js";
import type { PoleRecord } from "./records.js";
import { calculationFailure } from "../failures.js";
import { normalizeMaterial } from "./materials.js";

export function parseSapStrength(value: string | null): Outcome<number | null> {
  if (value === null || !value.trim()) return { status: "ok", value: null };
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(?:kn)?$/i.exec(value.trim());
  if (!match) return calculationFailure("invalid-strength-source", "sapPoleStrengthText");
  const number = Number(match[1]);
  if (!Number.isFinite(number) || number < 0) return calculationFailure("invalid-strength-source", "sapPoleStrengthText");
  return { status: "ok", value: number };
}

interface Candidate {
  source: MeasurementSource;
  value: number | string | null;
}

function resolveMeasurement(candidates: readonly Candidate[], kind: "length" | "strength"): Outcome<{ value: number; source: MeasurementSource }> {
  for (const candidate of candidates) {
    let value = candidate.value;
    if (kind === "strength" && candidate.source === "sap") {
      if (value !== null && typeof value !== "string") return calculationFailure("invalid-strength-source");
      const parsed = parseSapStrength(value);
      if (parsed.status === "failed") return parsed;
      value = parsed.value;
    }
    if (value === null || value === 0) continue;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      return calculationFailure(kind === "length" ? "invalid-length-source" : "invalid-strength-source");
    }
    return { status: "ok", value: { value, source: candidate.source } };
  }
  return calculationFailure(kind === "length" ? "no-usable-pole-length" : "no-usable-pole-strength");
}

export function resolvePoleInfo(pole: PoleRecord, input: CalculatorInput): Outcome<PoleInfo> {
  const material = normalizeMaterial(pole["type-material"]);
  if (!material) return calculationFailure("unsupported-material");
  const soilCode = pole["soil-type"]?.trim().toLowerCase();
  if (!soilCode) return calculationFailure("missing-soil-code");
  const length = resolveMeasurement([
    { source: "on-site", value: input.onSitePoleLengthM },
  ], "length");
  if (length.status === "failed") return length;
  const strength = resolveMeasurement([
    { source: "on-site", value: input.onSitePoleStrengthKn },
  ], "strength");
  if (strength.status === "failed") return strength;
  if (input.onSiteEmbedmentDepthM >= length.value.value) return calculationFailure("invalid-input", "onSiteEmbedmentDepthM");
  return {
    status: "ok",
    value: {
      poleNumber: pole["pole-number"], material, soilCode,
      sapPoleLengthM: pole["sap-pole-length"], modelPoleLengthM: pole["model-pole-length"],
      sapPoleStrengthText: pole["sap-pole-asset-details-sap-ultimate-strength"],
      nearaPoleStrengthKn: pole["neara-ultimate-strength"],
      resolvedPoleLengthM: length.value.value, lengthSource: length.value.source,
      resolvedPoleStrengthKn: strength.value.value, strengthSource: strength.value.source,
    },
  };
}