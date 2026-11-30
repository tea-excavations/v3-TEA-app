import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createCalculatorContext, normalizeMaterial, pecDatasetFiles, poleMaterials } from "../src/index.js";

const root = fileURLToPath(new URL("../public/data/", import.meta.url));
try {
  const poleData: unknown = JSON.parse(await readFile(resolve(root, "poles.json"), "utf8"));
  const datasets: Record<string, unknown> = {};
  for (const material of poleMaterials) datasets[material] = JSON.parse(await readFile(resolve(root, pecDatasetFiles[material]), "utf8"));
  const prepared = createCalculatorContext(poleData, datasets);
  if (prepared.status === "failed") throw new Error(prepared.failure.code);
  const context = prepared.value;
  const materialCounts: Record<string, number> = {};
  let missingSoilCount = 0;
  let unsupportedSoilCount = 0;
  for (const pole of context.poles.values()) {
    const material = normalizeMaterial(pole["type-material"]);
    const key = material ?? "unsupported";
    materialCounts[key] = (materialCounts[key] ?? 0) + 1;
    const soil = pole["soil-type"]?.trim().toLowerCase();
    if (!soil) missingSoilCount++;
    else if (material && !context.pec.get(material)?.soilCodes.has(soil)) unsupportedSoilCount++;
  }
  console.log(JSON.stringify({ poles: context.poles.size, materialCounts, missingSoilCount, unsupportedSoilCount, occurrences: context.occurrences.length }));
  for (const [material, dataset] of context.pec) {
    let conflictingKeys = 0;
    let duplicateKeys = 0;
    let invalidCalculationKeys = 0;
    for (const match of dataset.matches.values()) {
      if (match.conflicting) conflictingKeys++;
      if (match.matchedRowCount > 1) duplicateKeys++;
      if (match.validCalc !== true) invalidCalculationKeys++;
    }
    console.log(JSON.stringify({ material, indexedKeys: dataset.matches.size, conflictingKeys, duplicateKeys, invalidCalculationKeys, soilCodes: dataset.soilCodes.size, lengthsM: dataset.lengthsM, strengthsKn: dataset.strengthsKn }));
  }
} catch (error) {
  console.error(`Calculator data audit failed: ${(error as Error).message}`);
  process.exitCode = 1;
}