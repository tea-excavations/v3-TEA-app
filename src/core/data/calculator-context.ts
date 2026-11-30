import type { Outcome, PoleMaterial } from "../models/calculator.js";
import { calculationFailure } from "../failures.js";
import { createPoleLookup } from "./pole-lookup.js";
import type { PoleRecord } from "./records.js";
import { poleMaterials } from "./materials.js";
import { preparePecDataset, type PreparedPecDataset } from "./pec-lookup.js";

export interface CalculatorContext {
  readonly poles: ReadonlyMap<string, PoleRecord>;
  readonly poleNumbers: readonly string[];
  readonly pec: ReadonlyMap<PoleMaterial, PreparedPecDataset>;
  readonly occurrences: readonly string[];
}

export function createCalculatorContext(poleData: unknown, pecData: unknown): Outcome<CalculatorContext> {
  if (!Array.isArray(poleData) || !poleData.length || !pecData || typeof pecData !== "object" || Array.isArray(pecData)) {
    return calculationFailure("invalid-dataset");
  }
  try {
    const supplied = pecData as Record<string, unknown>;
    if (Object.keys(supplied).some((key) => !poleMaterials.includes(key as PoleMaterial))) return calculationFailure("invalid-dataset");
    const poles = createPoleLookup(poleData);
    const pec = new Map<PoleMaterial, PreparedPecDataset>();
    const occurrences = new Set<string>();
    for (const material of poleMaterials) {
      if (!Object.hasOwn(supplied, material)) continue;
      const prepared = preparePecDataset(material, supplied[material]);
      if (prepared.status === "failed") return prepared;
      pec.set(material, prepared.value);
      for (const occurrence of prepared.value.occurrences) occurrences.add(occurrence);
    }
    return {
      status: "ok",
      value: Object.freeze({
        poles, pec, poleNumbers: Object.freeze([...poles.keys()].sort()), occurrences: Object.freeze([...occurrences].sort()),
      }),
    };
  } catch {
    return calculationFailure("invalid-dataset");
  }
}