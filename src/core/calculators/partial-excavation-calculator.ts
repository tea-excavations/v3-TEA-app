import { Decimal } from "decimal.js";
import { calculatorPolicy, type CalculatorResult, type FailedCalculation, type PecLookupKey } from "../models/calculator.js";
import type { CalculatorContext } from "../data/calculator-context.js";
import { findPole } from "../data/pole-lookup.js";
import { resolvePoleInfo } from "../data/pole-resolution.js";
import { findPecMatchOrNext } from "../data/pec-lookup.js";
import {
  calculationCriteriaConsultationMessage, calculationFailure, pecCombinationUnavailableMessage, poleStrengthOutOfScopeMessage,
} from "../failures.js";
import { validateCalculatorInput } from "../validation.js";

const CalculationDecimal = Decimal.clone({ precision: 40 });

export function assessPartialExcavation(value: unknown, context: CalculatorContext): CalculatorResult {
  try {
    const validated = validateCalculatorInput(value);
    if (validated.status === "failed") return validated;
    const input = validated.value;
    const record = findPole(context.poles, input.poleNumber);
    if (!record) return calculationFailure("pole-not-found", "poleNumber");
    const resolved = resolvePoleInfo(record, input);
    if (resolved.status === "failed") return resolved;
    const pole = resolved.value;
    if (pole.resolvedPoleLengthM > calculatorPolicy.maximumPoleLengthM) {
      return calculationFailure("pole-length-exceeds-limit");
    }
    const dataset = context.pec.get(pole.material);
    if (!dataset) return calculationFailure("missing-pec-dataset");
    if (!context.occurrences.includes(input.occurrence)) return calculationFailure("invalid-input", "occurrence");
    if (input.onSitePoleLengthM !== null && input.onSitePoleLengthM > 0 && !dataset.lengthsM.includes(input.onSitePoleLengthM)) {
      return calculationFailure("invalid-input", "onSitePoleLengthM");
    }
    if (input.onSitePoleStrengthKn !== null && input.onSitePoleStrengthKn > 0 && !dataset.strengthsKn.includes(input.onSitePoleStrengthKn)) {
      return calculationFailure("invalid-input", "onSitePoleStrengthKn");
    }
    const lookupKey: PecLookupKey = {
      material: pole.material, soilCode: pole.soilCode, occurrence: input.occurrence,
      lengthM: pole.resolvedPoleLengthM, ultimateTipLoadKn: pole.resolvedPoleStrengthKn,
      backfill: calculatorPolicy.backfill, criticality: input.criticality,
      groundSlope: calculatorPolicy.groundSlope, partialExcavationDepthM: calculatorPolicy.excavationDepthM,
    };
    const lookupDiagnostics = {
      key: Object.freeze({ ...lookupKey }), lengthSource: pole.lengthSource, strengthSource: pole.strengthSource,
    };
    const withLookup = (failure: FailedCalculation): FailedCalculation => ({
      ...failure, failure: { ...failure.failure, lookupDiagnostics },
    });
    const resolvedMatch = findPecMatchOrNext(dataset, lookupKey);
    if (resolvedMatch.status === "failed") {
      if (resolvedMatch.failure.code !== "no-pec-match") return withLookup(resolvedMatch);
      const candidateLengths = [...dataset.strengthsByLengthKn.keys()].filter((length) => length >= lookupKey.lengthM);
      const maximumStrengthKn = candidateLengths.length
        ? Math.max(...candidateLengths.map((length) => dataset.strengthsByLengthKn.get(length)?.at(-1) ?? 0))
        : dataset.pecStrengthsKn.at(-1);
      if (maximumStrengthKn !== undefined && lookupKey.ultimateTipLoadKn > maximumStrengthKn) {
        return withLookup(calculationFailure("pole-out-of-scope", undefined, poleStrengthOutOfScopeMessage(maximumStrengthKn)));
      }
      return withLookup(calculationFailure("no-pec-match", undefined, pecCombinationUnavailableMessage(lookupKey.lengthM, lookupKey.ultimateTipLoadKn)));
    }
    const matched = { value: resolvedMatch.value.match };
    const matchedKey = resolvedMatch.value.key;
    const substituted = matchedKey.lengthM !== lookupKey.lengthM || matchedKey.ultimateTipLoadKn !== lookupKey.ultimateTipLoadKn;
    if (matched.value.validCalc !== true) return withLookup(calculationFailure("invalid-pec-calculation"));
    const requiredDepth = matched.value.requiredDepthM;
    if (requiredDepth === null || !Number.isFinite(requiredDepth) || requiredDepth < 0) return withLookup(calculationFailure("invalid-required-depth"));
    const threshold = new CalculationDecimal(String(requiredDepth)).plus(String(calculatorPolicy.excavationDepthM));
    const measured = new CalculationDecimal(String(input.onSiteEmbedmentDepthM));
    const margin = measured.minus(threshold);
    if (!Number.isFinite(threshold.toNumber()) || !Number.isFinite(margin.toNumber())) return withLookup(calculationFailure("invalid-required-depth"));
    const calculatorEligible = measured.greaterThanOrEqualTo(threshold);
    return {
      status: "calculated", calculatorEligible,
      message: calculatorEligible ? "Calculator criteria met. Risk screening is still required." : calculationCriteriaConsultationMessage,
      pole, lookupKey: matchedKey, matchedRowCount: matched.value.matchedRowCount,
      ...(substituted ? { requestedLookup: Object.freeze({ lengthM: lookupKey.lengthM, ultimateTipLoadKn: lookupKey.ultimateTipLoadKn }) } : {}),
      requiredEmbedmentDepthSustainedPeM: requiredDepth,
      requiredDepthBeforeExcavatingM: threshold.toNumber(), requiredDepthBeforeExcavatingExactM: threshold.toString(),
      onSiteEmbedmentDepthM: input.onSiteEmbedmentDepthM,
      embedmentMarginM: margin.toNumber(), embedmentMarginExactM: margin.toString(),
    };
  } catch {
    return calculationFailure("unexpected-error");
  }
}