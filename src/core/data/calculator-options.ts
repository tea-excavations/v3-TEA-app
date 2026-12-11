import { criticalityOptions, type Criticality, type Outcome } from "../models/calculator.js";
import type { CalculatorContext } from "./calculator-context.js";
import { calculationFailure } from "../failures.js";
import { normalizeMaterial } from "./materials.js";
import { findPole, poleKey } from "./pole-lookup.js";

export interface CalculatorOptions {
  readonly lengthsM: readonly number[];
  readonly strengthsKn: readonly number[];
  readonly occurrences: readonly string[];
  readonly criticalities: readonly Criticality[];
}

export interface PoleSearchPage {
  readonly poleNumbers: readonly string[];
  readonly totalMatches: number;
  readonly nextOffset: number | null;
}

export interface PoleSearchOptions {
  offset?: number;
  limit?: number;
  minimumPrefixLength?: number;
}

// When soilCode is supplied, occurrences are limited to those the PEC data has for that soil code
// (empty if it has none); when omitted, every occurrence across all PEC datasets is returned.
export function getCalculatorOptions(
  context: CalculatorContext,
  materialName: unknown,
  soilCode?: string | null,
): Outcome<CalculatorOptions> {
  const material = normalizeMaterial(materialName);
  if (!material) return calculationFailure("unsupported-material");
  const dataset = context.pec.get(material);
  if (!dataset) return calculationFailure("missing-pec-dataset");
  const occurrences = soilCode === undefined
    ? context.occurrences
    : dataset.occurrencesBySoilCode.get(soilCode?.trim().toLowerCase() ?? "") ?? [];
  return { status: "ok", value: { lengthsM: dataset.lengthsM, strengthsKn: dataset.strengthsKn, occurrences, criticalities: criticalityOptions } };
}

function prefixBounds(values: readonly string[], prefix: string): [number, number] {
  let lower = 0;
  let upper = values.length;
  while (lower < upper) {
    const middle = Math.floor((lower + upper) / 2);
    const value = values[middle];
    if (value !== undefined && value < prefix) lower = middle + 1;
    else upper = middle;
  }
  const start = lower;
  upper = values.length;
  while (lower < upper) {
    const middle = Math.floor((lower + upper) / 2);
    const value = values[middle];
    if (value !== undefined && value.slice(0, prefix.length) <= prefix) lower = middle + 1;
    else upper = middle;
  }
  return [start, lower];
}

export function searchPoleNumbers(context: CalculatorContext, value: unknown, options: PoleSearchOptions = {}): Outcome<PoleSearchPage> {
  const { offset = 0, limit = 50, minimumPrefixLength = 3 } = options;
  if (typeof value !== "string" || !Number.isSafeInteger(offset) || offset < 0
    || !Number.isSafeInteger(limit) || limit < 1 || limit > 200
    || !Number.isSafeInteger(minimumPrefixLength) || minimumPrefixLength < 1) return calculationFailure("invalid-input");
  const prefix = value.trim();
  const exact = findPole(context.poles, prefix);
  if (exact) {
    return { status: "ok", value: { poleNumbers: offset === 0 ? [exact["pole-number"]] : [], totalMatches: 1, nextOffset: null } };
  }
  if (poleKey(prefix).length < minimumPrefixLength) return { status: "ok", value: { poleNumbers: [], totalMatches: 0, nextOffset: null } };
  const [start, end] = prefixBounds(context.poleKeys, poleKey(prefix));
  const totalMatches = end - start;
  const poleNumbers = context.poleNumbers.slice(Math.min(start + offset, end), Math.min(start + offset + limit, end));
  const nextOffset = offset + poleNumbers.length < totalMatches ? offset + poleNumbers.length : null;
  return { status: "ok", value: { poleNumbers, totalMatches, nextOffset } };
}