import {
  createCalculatorContext, createPoleSpeciesLookup, pecDatasetFiles, poleMaterials, preparePecDataset,
  type PoleSpeciesLookup,
  type CalculatorContext,
} from "../index.js";

export interface LoadedCalculatorContext extends CalculatorContext {
  readonly speciesLookup: PoleSpeciesLookup;
}

async function fetchJson(filename: string): Promise<unknown> {
  const baseUrl = (import.meta as ImportMeta & { readonly env: { readonly BASE_URL: string } }).env.BASE_URL;
  const response = await fetch(`${baseUrl}data/${filename}`);
  if (!response.ok) throw new Error(`${filename}: HTTP ${response.status}. Check public/data and run npm.cmd run build:data if needed.`);
  const body = await response.text();
  if (/^\s*<(?:!doctype\s+html|html\b)/i.test(body)) {
    throw new Error(`${filename}: server returned HTML instead of JSON. Run npm.cmd run build:data and ensure public/data is included in the deployment.`);
  }
  try {
    return JSON.parse(body);
  } catch (error) {
    throw new Error(`${filename}: could not read JSON. ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function showProgress(report: (message: string) => void, message: string): Promise<void> {
  report(message);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

export async function loadCalculatorContext(report: (message: string) => void): Promise<LoadedCalculatorContext> {
  await showProgress(report, "Loading poles.json…");
  const poles = await fetchJson("poles.json");
  await showProgress(report, "Validating poles and building the pole search index…");
  const initial = createCalculatorContext(poles, {});
  if (initial.status === "failed") throw new Error(`poles.json: ${initial.failure.code}. ${initial.failure.message}`);
  await showProgress(report, "Loading species-map.json…");
  const speciesRows = await fetchJson("species-map.json");
  const speciesLookup = createPoleSpeciesLookup(speciesRows);
  if (speciesLookup.status === "failed") {
    throw new Error(`species-map.json: ${speciesLookup.failure.code}. ${speciesLookup.failure.message}`);
  }
  const pec = new Map(initial.value.pec);
  const occurrences = new Set<string>();
  // Prepare one dataset at a time instead of retaining every raw PEC array until the end.
  for (const material of poleMaterials) {
    const filename = pecDatasetFiles[material];
    await showProgress(report, `Loading ${filename}…`);
    const rows = await fetchJson(filename);
    await showProgress(report, `Validating and indexing ${filename}…`);
    const prepared = preparePecDataset(material, rows);
    if (prepared.status === "failed") throw new Error(`${filename}: ${prepared.failure.code}. ${prepared.failure.message}`);
    pec.set(material, prepared.value);
    for (const occurrence of prepared.value.occurrences) occurrences.add(occurrence);
  }
  return Object.freeze({
    ...initial.value,
    pec,
    occurrences: Object.freeze([...occurrences].sort()),
    speciesLookup: speciesLookup.value,
  });
}
