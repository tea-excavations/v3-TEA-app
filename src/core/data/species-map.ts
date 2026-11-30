import type { Outcome } from "../models/calculator.js";
import { calculationFailure } from "../failures.js";
import { assertSpeciesMapRecord, type SpeciesMapRecord } from "./records.js";

export type PoleSpeciesLookup = ReadonlyMap<string, SpeciesMapRecord>;

export function createPoleSpeciesLookup(value: unknown): Outcome<PoleSpeciesLookup> {
  if (!Array.isArray(value) || !value.length) return calculationFailure("invalid-dataset");
  const species = new Map<string, SpeciesMapRecord>();
  try {
    for (const record of value) {
      assertSpeciesMapRecord(record);
      const key = record.key.trim().toUpperCase();
      if (species.has(key)) return calculationFailure("invalid-dataset");
      species.set(key, Object.freeze({ ...record }));
    }
  } catch {
    return calculationFailure("invalid-dataset");
  }
  return { status: "ok", value: species };
}
