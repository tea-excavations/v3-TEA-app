import { assertPoleRecord, type PoleRecord } from "./records.js";

// Pole numbers match case-insensitively and ignore hyphens, so the trimmed upper-case form without hyphens is the lookup key.
export function poleKey(poleNumber: string): string {
  return poleNumber.trim().toUpperCase().replaceAll("-", "");
}

export function createPoleLookup(records: readonly unknown[]): ReadonlyMap<string, PoleRecord> {
  const lookup = new Map<string, PoleRecord>();
  for (const record of records) {
    assertPoleRecord(record);
    const key = poleKey(record["pole-number"]);
    if (lookup.has(key)) throw new Error("Duplicate pole-number in dataset.");
    lookup.set(key, { ...record });
  }
  return lookup;
}

export function findPole(lookup: ReadonlyMap<string, PoleRecord>, poleNumber: string): PoleRecord | undefined {
  return lookup.get(poleKey(poleNumber));
}