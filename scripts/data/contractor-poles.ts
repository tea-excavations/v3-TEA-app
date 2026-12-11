import { readFile } from "node:fs/promises";
import { assertPoleRecord, normalizeMaterial, type PoleRecord } from "../../src/index.js";

// Contractor poles share one material and soil code, and have no recorded length or strength.
export async function loadContractorPoles(path: string): Promise<PoleRecord[]> {
  let file: unknown;
  try {
    file = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    throw new Error(`Contractor poles file could not be read: ${(error as Error).message}`, { cause: error });
  }
  if (!file || typeof file !== "object" || Array.isArray(file)) throw new Error("Contractor poles file must be an object.");
  const { "type-material": material, "soil-type": soilType, "pole-numbers": numbers, ...extra } = file as Record<string, unknown>;
  if (Object.keys(extra).length) throw new Error("Contractor poles file has unexpected fields.");
  if (typeof material !== "string" || !normalizeMaterial(material)) throw new Error("Contractor poles file needs a supported type-material.");
  if (typeof soilType !== "string" || !soilType.trim()) throw new Error("Contractor poles file needs a soil-type.");
  if (!Array.isArray(numbers) || !numbers.length || numbers.some((number) => typeof number !== "string" || !number.trim())) {
    throw new Error("Contractor poles file needs a list of non-empty pole numbers.");
  }
  return (numbers as string[]).map((number) => {
    const record = {
      "pole-number": number.trim(), "type-material": material.trim(), "soil-type": soilType.trim(),
      "model-pole-length": null, "sap-pole-length": null, "neara-ultimate-strength": null,
      "sap-pole-asset-details-sap-ultimate-strength": null,
    };
    assertPoleRecord(record);
    return record;
  });
}
