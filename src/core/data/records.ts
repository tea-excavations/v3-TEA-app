// The calculator only uses pole-number, type-material and soil-type; the remaining fields are kept for future use.
export const poleTextFields = [
  "pole-number", "type-material", "soil-type", "timber-species-id", "owner",
] as const;
export const poleNumericFields = ["pole-diameter", "pole-length"] as const;
export const pecTextFields = ["pole-type", "backfill", "soil-code", "occurrence"] as const;
export const pecNumericFields = [
  "length", "ultimate-tip-load", "criticality", "ground-slope",
  "required-embedment-depth-sustained", "required-embedment-depth-serviceability",
  "required-embedment-depth-ultimate", "partial-excavation-depth",
  "required-embedment-depth-sustained-pe",
] as const;
export const speciesMapTextFields = ["key", "description", "stress-grade", "source"] as const;
export const speciesMapNumericFields = ["fb-mpa"] as const;

export type PoleRecord = Record<typeof poleTextFields[number], string | null>
  & Record<typeof poleNumericFields[number], number | null>
  & { "pole-number": string };
export type PecRecord = Record<typeof pecTextFields[number], string | null>
  & Record<typeof pecNumericFields[number], number | null>
  & { "valid-calc": boolean | null };
export type PoleStressGrade = "S1" | "S2";
export type SpeciesMapRecord = Record<typeof speciesMapTextFields[number], string>
  & { "stress-grade": PoleStressGrade }
  & Record<typeof speciesMapNumericFields[number], number>;

function checkRecord(value: unknown, textFields: readonly string[], numericFields: readonly string[], booleanFields: readonly string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a data record.");
  const record = value as Record<string, unknown>;
  const expected = [...textFields, ...numericFields, ...booleanFields];
  if (Object.keys(record).some((key) => !expected.includes(key))) throw new Error("Unexpected data field.");
  for (const field of textFields) {
    const entry = record[field];
    if (entry !== null && (typeof entry !== "string" || entry !== entry.trim())) throw new Error(`Invalid text field: ${field}`);
  }
  for (const field of numericFields) {
    const entry = record[field];
    if (entry !== null && (typeof entry !== "number" || !Number.isFinite(entry))) throw new Error(`Invalid numeric field: ${field}`);
  }
  for (const field of booleanFields) {
    if (record[field] !== null && typeof record[field] !== "boolean") throw new Error(`Invalid boolean field: ${field}`);
  }
}

export function assertPoleRecord(value: unknown): asserts value is PoleRecord {
  checkRecord(value, poleTextFields, poleNumericFields, []);
  if (typeof value["pole-number"] !== "string" || !value["pole-number"]) throw new Error("A pole-number is required.");
}

export function assertPecRecord(value: unknown): asserts value is PecRecord {
  checkRecord(value, pecTextFields, pecNumericFields, ["valid-calc"]);
}

export function assertSpeciesMapRecord(value: unknown): asserts value is SpeciesMapRecord {
  checkRecord(value, speciesMapTextFields, speciesMapNumericFields, []);
  if (typeof value.key !== "string" || !value.key.trim()) throw new Error("A species key is required.");
  if (typeof value.description !== "string" || !value.description.trim()) throw new Error("A species description is required.");
  if (typeof value.source !== "string" || !value.source.trim()) throw new Error("A species source is required.");
  if (value["stress-grade"] !== "S1" && value["stress-grade"] !== "S2") {
    throw new Error("Invalid species stress grade; expected S1 or S2.");
  }
  const expectedStrength = value["stress-grade"] === "S1" ? 100 : 80;
  if (value["fb-mpa"] !== expectedStrength) throw new Error("Species f'b strength does not match its stress grade.");
}