import type { Outcome } from "../models/calculator.js";
import { calculationFailure } from "../failures.js";
import { assertSpeciesMapRecord, type PoleStressGrade, type SpeciesMapRecord } from "./records.js";

// `mapped` is true for species from the species map and false for the concrete stress-grade options.
export type PoleSpecies = SpeciesMapRecord & { readonly mapped: boolean };
export type PoleSpeciesLookup = ReadonlyMap<string, PoleSpecies>;

export const stressGradeStrengthMpa: Readonly<Record<PoleStressGrade, number>> = Object.freeze({ S1: 100, S2: 80 });
export const defaultStressGrade: PoleStressGrade = "S1";

const concreteGradeOptions: readonly PoleSpecies[] = Object.freeze(
  (Object.keys(stressGradeStrengthMpa) as PoleStressGrade[]).map((grade) => Object.freeze({
    key: grade,
    description: `${grade} = ${stressGradeStrengthMpa[grade]}MPa`,
    "stress-grade": grade,
    source: "Stress grade",
    "fb-mpa": stressGradeStrengthMpa[grade],
    mapped: false,
  })),
);

export function createPoleSpeciesLookup(value: unknown): Outcome<PoleSpeciesLookup> {
  if (!Array.isArray(value) || !value.length) return calculationFailure("invalid-dataset");
  const species = new Map<string, PoleSpecies>();
  try {
    for (const record of value) {
      assertSpeciesMapRecord(record);
      const key = record.key.trim().toUpperCase();
      if (species.has(key)) return calculationFailure("invalid-dataset");
      if (concreteGradeOptions.some((option) => option.key === key)) return calculationFailure("invalid-dataset");
      species.set(key, Object.freeze({ ...record, mapped: true }));
    }
  } catch {
    return calculationFailure("invalid-dataset");
  }
  // Grade options are listed after the mapped species.
  for (const option of concreteGradeOptions) species.set(option.key, option);
  return { status: "ok", value: species };
}
