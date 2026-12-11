import { calculatorPolicy, isCriticality, type Outcome, type PecLookupKey, type PoleMaterial } from "../models/calculator.js";
import { calculationFailure } from "../failures.js";
import { assertPecRecord } from "./records.js";
import { normalizeMaterial } from "./materials.js";
import { realLifePoleOptions } from "./real-life-pole-options.js";

export interface PecMatch {
  readonly validCalc: boolean | null;
  readonly requiredDepthM: number | null;
  readonly matchedRowCount: number;
  readonly conflicting: boolean;
}

export interface PreparedPecDataset {
  readonly material: PoleMaterial;
  readonly matches: ReadonlyMap<string, PecMatch>;
  readonly soilCodes: ReadonlySet<string>;
  readonly occurrences: readonly string[];
  readonly occurrencesBySoilCode: ReadonlyMap<string, readonly string[]>;
  readonly lengthsM: readonly number[];
  readonly strengthsKn: readonly number[];
  readonly pecLengthsM: readonly number[];
  readonly pecStrengthsKn: readonly number[];
  readonly strengthsByLengthKn: ReadonlyMap<number, readonly number[]>;
}

export function serializePecKey(key: PecLookupKey): string {
  return JSON.stringify([
    key.material, key.soilCode.trim().toLowerCase(), key.occurrence.trim(), key.lengthM, key.ultimateTipLoadKn,
    key.backfill, key.criticality, key.groundSlope, key.partialExcavationDepthM,
  ]);
}

export function preparePecDataset(material: PoleMaterial, data: unknown): Outcome<PreparedPecDataset> {
  if (!Array.isArray(data) || !data.length) return calculationFailure("invalid-dataset");
  const matches = new Map<string, PecMatch>();
  const soilCodes = new Set<string>();
  const occurrences = new Set<string>();
  const occurrenceSetsBySoilCode = new Map<string, Set<string>>();
  const lengths = new Set<number>();
  const strengths = new Set<number>();
  const strengthSetsByLength = new Map<number, Set<number>>();
  try {
    for (const record of data) {
      assertPecRecord(record);
      if (normalizeMaterial(record["pole-type"]) !== material) return calculationFailure("invalid-dataset");
      const soilCode = record["soil-code"]?.trim().toLowerCase();
      const occurrence = record.occurrence?.trim();
      if (soilCode) soilCodes.add(soilCode);
      if (occurrence) occurrences.add(occurrence);
      if (record.length !== null && record.length > 0) lengths.add(record.length);
      const strength = record["ultimate-tip-load"];
      if (strength !== null && strength > 0) strengths.add(strength);
      const criticality = record.criticality;
      if (record.backfill !== calculatorPolicy.backfill || !isCriticality(criticality)
        || record["ground-slope"] !== calculatorPolicy.groundSlope
        || record["partial-excavation-depth"] !== calculatorPolicy.excavationDepthM
        || !soilCode || !occurrence || record.length === null || strength === null) continue;
      const soilOccurrences = occurrenceSetsBySoilCode.get(soilCode) ?? new Set<string>();
      soilOccurrences.add(occurrence);
      occurrenceSetsBySoilCode.set(soilCode, soilOccurrences);
      const lengthStrengths = strengthSetsByLength.get(record.length) ?? new Set<number>();
      lengthStrengths.add(strength);
      strengthSetsByLength.set(record.length, lengthStrengths);
      const key = serializePecKey({
        material, soilCode, occurrence, lengthM: record.length, ultimateTipLoadKn: strength,
        backfill: record.backfill, criticality, groundSlope: record["ground-slope"],
        partialExcavationDepthM: record["partial-excavation-depth"],
      });
      const previous = matches.get(key);
      const validCalc = record["valid-calc"];
      const requiredDepthM = record["required-embedment-depth-sustained-pe"];
      matches.set(key, Object.freeze({
        validCalc, requiredDepthM,
        matchedRowCount: (previous?.matchedRowCount ?? 0) + 1,
        conflicting: previous ? previous.conflicting || previous.validCalc !== validCalc || previous.requiredDepthM !== requiredDepthM : false,
      }));
    }
  } catch {
    return calculationFailure("invalid-dataset");
  }
  return {
    status: "ok",
    value: Object.freeze({
      material, matches, soilCodes,
      occurrences: Object.freeze([...occurrences].sort()),
      occurrencesBySoilCode: new Map([...occurrenceSetsBySoilCode].map(([soilCode, set]) => [
        soilCode, Object.freeze([...set].sort()),
      ])),
      pecLengthsM: Object.freeze([...lengths].sort((first, second) => first - second)),
      pecStrengthsKn: Object.freeze([...strengths].sort((first, second) => first - second)),
      lengthsM: Object.freeze([...new Set([...lengths, ...realLifePoleOptions[material].lengthsM])].sort((first, second) => first - second)),
      strengthsKn: Object.freeze([...new Set([...strengths, ...realLifePoleOptions[material].strengthsKn])].sort((first, second) => first - second)),
      strengthsByLengthKn: new Map([...strengthSetsByLength].map(([length, set]) => [
        length, Object.freeze([...set].sort((first, second) => first - second)),
      ])),
    }),
  };
}

export function findPecMatch(dataset: PreparedPecDataset, key: PecLookupKey): Outcome<PecMatch> {
  if (!dataset.soilCodes.has(key.soilCode.trim().toLowerCase())) return calculationFailure("unknown-soil-code");
  const match = dataset.matches.get(serializePecKey(key));
  if (!match) return calculationFailure("no-pec-match");
  if (match.conflicting) return calculationFailure("ambiguous-pec-match");
  return { status: "ok", value: match };
}

export interface ResolvedPecMatch {
  readonly match: PecMatch;
  readonly key: PecLookupKey;
}

/**
 * Looks for the requested length and strength first, then climbs the pole ladder: each length from the
 * requested one upwards, trying only strengths not below the requested strength (lowest first).
 */
export function findPecMatchOrNext(dataset: PreparedPecDataset, key: PecLookupKey): Outcome<ResolvedPecMatch> {
  const exact = findPecMatch(dataset, key);
  if (exact.status === "ok") return { status: "ok", value: { match: exact.value, key } };
  if (exact.failure.code !== "no-pec-match") return exact;
  const lengths = [...dataset.strengthsByLengthKn.keys()]
    .filter((length) => length >= key.lengthM && length <= calculatorPolicy.maximumPoleLengthM)
    .sort((first, second) => first - second);
  for (const lengthM of lengths) {
    for (const ultimateTipLoadKn of dataset.strengthsByLengthKn.get(lengthM) ?? []) {
      if (ultimateTipLoadKn < key.ultimateTipLoadKn || (lengthM === key.lengthM && ultimateTipLoadKn === key.ultimateTipLoadKn)) continue;
      const candidate = { ...key, lengthM, ultimateTipLoadKn };
      const found = findPecMatch(dataset, candidate);
      if (found.status === "ok") return { status: "ok", value: { match: found.value, key: candidate } };
      if (found.failure.code !== "no-pec-match") return found;
    }
  }
  return exact;
}