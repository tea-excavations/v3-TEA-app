import {
  assertPecRecord, assertPoleRecord, assertSpeciesMapRecord, pecNumericFields, pecTextFields,
  poleNumericFields, poleTextFields, speciesMapTextFields, type PecRecord, type PoleRecord,
  type PoleStressGrade, type SpeciesMapRecord,
} from "../../src/core/data/records.js";

export type SourceValue = string | number | boolean | null;
export type DatasetKind = "poles" | "pec" | "species";
export interface Column { index: number; key: string }

export function kebabCase(header: string): string {
  return header.trim()
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
}

export function selectColumns(headers: readonly string[], kind: DatasetKind): Column[] {
  const expected = kind === "poles"
    ? [...poleTextFields, ...poleNumericFields]
    : kind === "pec" ? [...pecTextFields, ...pecNumericFields, "valid-calc"]
      : [...speciesMapTextFields];
  const removed = new Set(["id", "model-srid", "depot", "global-id", "type", "gis-specification"]);
  const seen = new Set<string>();
  const columns: Column[] = [];
  headers.forEach((header, index) => {
    let key = kebabCase(header);
    if (kind === "pec" && header.trim().toUpperCase().startsWith("SA")) return;
    if (kind === "poles" && (removed.has(key) || /location/i.test(header))) return;
    if (kind === "poles" && key === "label") key = "pole-number";
    if (!key || seen.has(key)) throw new Error("Empty or colliding normalized column name.");
    if (!(expected as readonly string[]).includes(key)) throw new Error(`Unexpected ${kind} column: ${key}`);
    seen.add(key);
    columns.push({ index, key });
  });
  for (const field of expected) {
    if (!seen.has(field)) throw new Error(`Missing ${kind} column: ${field}`);
  }
  return columns;
}

function normalizeValue(value: SourceValue, key: string, numericFields: readonly string[]): SourceValue {
  const trimmed = typeof value === "string" ? value.trim() : value;
  if (trimmed === null || trimmed === "") return null;
  if (numericFields.includes(key)) {
    if (typeof trimmed !== "number" && (typeof trimmed !== "string" || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(trimmed))) {
      throw new Error(`Invalid numeric value in ${key}`);
    }
    const number = Number(trimmed);
    if (!Number.isFinite(number)) throw new Error(`Non-finite value in ${key}`);
    return number;
  }
  if (key === "valid-calc") {
    if (typeof trimmed === "boolean") return trimmed;
    if (typeof trimmed === "string" && /^(true|false)$/i.test(trimmed)) return trimmed.toLowerCase() === "true";
    throw new Error("Invalid boolean value in valid-calc");
  }
  if (typeof trimmed === "number") {
    if (!Number.isFinite(trimmed) || (key === "pole-number" && !Number.isSafeInteger(trimmed))) throw new Error(`Invalid identifier in ${key}`);
    return String(trimmed);
  }
  if (typeof trimmed !== "string") throw new Error(`Invalid text value in ${key}`);
  return trimmed;
}

function cleanRecord(values: readonly SourceValue[], columns: readonly Column[], kind: DatasetKind): Record<string, SourceValue> {
  const numericFields = kind === "poles" ? poleNumericFields : kind === "pec" ? pecNumericFields : [];
  const record: Record<string, SourceValue> = {};
  for (const column of columns) record[column.key] = normalizeValue(values[column.index] ?? null, column.key, numericFields);
  return record;
}

export function cleanPoleRecord(values: readonly SourceValue[], columns: readonly Column[]): PoleRecord {
  const record = cleanRecord(values, columns, "poles");
  assertPoleRecord(record);
  return record;
}

export function cleanPecRecord(values: readonly SourceValue[], columns: readonly Column[]): PecRecord {
  const record = cleanRecord(values, columns, "pec");
  assertPecRecord(record);
  return record;
}

export function cleanSpeciesMapRecord(values: readonly SourceValue[], columns: readonly Column[]): SpeciesMapRecord {
  const record = cleanRecord(values, columns, "species");
  const grade = record["stress-grade"];
  if (grade !== "S1" && grade !== "S2") throw new Error("Invalid Stress Grade; expected S1 or S2.");
  const species: SpeciesMapRecord = {
    key: requiredText(record.key, "Key"),
    description: requiredText(record.description, "Description"),
    "stress-grade": grade as PoleStressGrade,
    source: requiredText(record.source, "Source"),
    "fb-mpa": grade === "S1" ? 100 : 80,
  };
  assertSpeciesMapRecord(species);
  return species;
}

function requiredText(value: SourceValue | undefined, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${field} is required.`);
  return value;
}