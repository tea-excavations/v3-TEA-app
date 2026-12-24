import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { afterEach, describe, expect, test } from "vitest";
import { buildData, pecSources, poleSource, poleWorksheetName } from "../scripts/data/build-data.js";
import { cleanPecRecord, cleanPoleRecord, cleanSpeciesMapRecord, kebabCase, selectColumns } from "../scripts/data/clean-records.js";
import { assertPecRecord, assertPoleRecord, assertSpeciesMapRecord, assessRisk, createPoleLookup, findPole } from "../src/index.js";

const poleHeaders = ["Assembly", "Material Type", "Pole Diameter", "Pole Length", "Timber Species Id", "Owner", "Soil Type"];
const poleValues = [" 000123 ", " Timber ", "300", "12", " GI Ironbark, grey ", " AUSGRID ", " ad "];
const privatePoleHeaders = [
  "Design Strength", "Equipment Number", "Extract Date", "Gis Id", "Material Sub Type", "Pole Diameter Measuring Point",
  "Pole Reinforced Strength", "Pole Reinstatement Date", "Pole Reinstatement Type", "Pole Residual Strength", "Private",
  "Specification", "Standard Pole Size", "Startup Date", "Status", "Type", "Ultimate Strength", "Depot", "Global Id", "location",
];
const privatePoleValues = privatePoleHeaders.map(() => "PRIVATE");
const pecHeaders = ["Pole Type", "Length", "UltimateTipLoad", "Backfill", "Soil Code", "Occurrence", "Criticality", "GroundSlope", "ValidCalc", "RequiredEmbedmentDepthSustained", "RequiredEmbedmentDepthServiceability", "RequiredEmbedmentDepthUltimate", "PartialExcavationDepth", "RequiredEmbedmentDepthSustained_PE"];
const pecValues = ["Timber", "12", "10", "Concrete", "ad", "Crests, upper slopes", "0", "0", "TRUE", "2", "2", "2", "0.5", "2"];
const speciesHeaders = ["Key", "Description", "Stress Grade", "Source"];
const speciesRows = [
  ["GI", "GI Ironbark, grey", "S1", "A1-161311"],
  ["SG", "SG Gum, spotted", "S2", "A1-161311"],
];
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

async function fixtures(): Promise<{ sourceDir: string; outputDir: string; root: string }> {
  const root = await mkdtemp(join(tmpdir(), "excavation-data-test-"));
  temporaryDirectories.push(root);
  const sourceDir = join(root, "source");
  await mkdir(join(sourceDir, "PEC"), { recursive: true });
  await mkdir(join(sourceDir, "New-GIS-Poles"));
  await mkdir(join(sourceDir, "Species-Map"));
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("Summary").addRow(["Not the pole data"]);
  const sheet = workbook.addWorksheet(poleWorksheetName);
  sheet.addRow([...poleHeaders, ...privatePoleHeaders]);
  sheet.addRow([...poleValues, ...privatePoleValues]);
  await workbook.xlsx.writeFile(join(sourceDir, poleSource));
  await writeSpeciesWorkbook(join(sourceDir, "Species-Map", "Pole species strength map.xlsx"));
  const csv = `${pecHeaders.join(",")},SA_Viable\n${pecValues.map((value) => `"${value}"`).join(",")},PRIVATE\n`;
  for (const entry of pecSources) await writeFile(join(sourceDir, "PEC", entry.source), csv);
  return { sourceDir, outputDir: join(root, "public", "data"), root };
}

async function writeSpeciesWorkbook(path: string, rows = speciesRows): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("in");
  sheet.addRow(speciesHeaders);
  for (const row of rows) sheet.addRow(row);
  await workbook.xlsx.writeFile(path);
}

describe("data cleaning", () => {
  test.each([[" UltimateTipLoad ", "ultimate-tip-load"], ["Model SRID", "model-srid"], ["RequiredEmbedmentDepthSustained_PE", "required-embedment-depth-sustained-pe"]])("normalizes %s", (header, expected) => {
    expect(kebabCase(header)).toBe(expected);
  });
  test("keeps only the used and preserved pole columns and drops every private column", () => {
    const record = cleanPoleRecord([...poleValues, ...privatePoleValues], selectColumns([...poleHeaders, ...privatePoleHeaders], "poles"));
    expect(record).toEqual({
      "pole-number": "000123", "type-material": "Timber", "soil-type": "ad",
      "pole-diameter": 300, "pole-length": 12, "timber-species-id": "GI Ironbark, grey", owner: "AUSGRID",
    });
  });
  test("preserves numeric Assembly values and blank pole fields as null", () => {
    const columns = selectColumns(poleHeaders, "poles");
    expect(cleanPoleRecord([276728, "", "", 0, "", "", ""], columns)).toMatchObject({
      "pole-number": "276728", "type-material": null, "soil-type": null, "pole-diameter": null, "pole-length": 0, "timber-species-id": null, owner: null,
    });
  });
  test("drops SA columns, parses booleans, and preserves nulls and quoted text", () => {
    const values = [...pecValues];
    values[1] = " ";
    values[8] = " false ";
    const record = cleanPecRecord(values, selectColumns([...pecHeaders, " sa_private "], "pec"));
    expect(record.length).toBeNull();
    expect(record["valid-calc"]).toBe(false);
    expect(record.occurrence).toBe("Crests, upper slopes");
  });
  test.each([
    [["GI", "Ironbark", "S1", "A1-161311"], 100],
    [["SG", "Spotted gum", "S2", "A1-161311"], 80],
  ] as const)("maps species stress grade %s to f'b = %s MPa", (values, strength) => {
    const record = cleanSpeciesMapRecord(values, selectColumns(speciesHeaders, "species"));
    expect(record).toMatchObject({
      key: values[0], description: values[1], "stress-grade": values[2], source: values[3], "fb-mpa": strength,
    });
    expect(() => assertSpeciesMapRecord(record)).not.toThrow();
  });
  test.each(["", "S3", "s1"])("rejects unsupported species stress grade %s", (grade) => {
    expect(() => cleanSpeciesMapRecord(["GI", "Ironbark", grade, "A1-161311"], selectColumns(speciesHeaders, "species")))
      .toThrow(/Stress Grade/);
  });
  test("rejects duplicate or incomplete species-map records", () => {
    const record = cleanSpeciesMapRecord(speciesRows[0]!, selectColumns(speciesHeaders, "species"));
    expect(() => assertSpeciesMapRecord({ ...record, key: "" })).toThrow(/key/);
    expect(() => assertSpeciesMapRecord({ ...record, "fb-mpa": 80 })).toThrow(/grade/);
    expect(() => selectColumns(speciesHeaders.slice(1), "species")).toThrow(/Missing/);
    expect(() => selectColumns([...speciesHeaders, "Extra"], "species")).toThrow(/Unexpected/);
  });
  test("rejects collisions, renamed collisions, and missing or unexpected headers", () => {
    expect(() => selectColumns([...poleHeaders, "Pole_Number"], "poles")).toThrow(/colliding/);
    expect(() => selectColumns([...pecHeaders, "Ultimate Tip Load"], "pec")).toThrow(/colliding/);
    expect(() => selectColumns(poleHeaders.slice(1), "poles")).toThrow(/Missing/);
    expect(() => selectColumns([...poleHeaders, "Secret"], "poles")).toThrow(/Unexpected/);
  });
  test.each(["NaN", "Infinity", "12 metres", "1e999", "0x10"])("rejects numeric token %s", (value) => {
    const values = [...pecValues];
    values[1] = value;
    expect(() => cleanPecRecord(values, selectColumns(pecHeaders, "pec"))).toThrow();
  });
  test("rejects malformed booleans and empty pole keys", () => {
    expect(() => cleanPecRecord([...pecValues.slice(0, 8), "yes", ...pecValues.slice(9)], selectColumns(pecHeaders, "pec"))).toThrow(/boolean/);
    expect(() => cleanPoleRecord(["", ...poleValues.slice(1)], selectColumns(poleHeaders, "poles"))).toThrow(/pole-number/);
  });
  test("validates browser-loaded records rather than trusting JSON casts", () => {
    const pole = cleanPoleRecord(poleValues, selectColumns(poleHeaders, "poles"));
    const pec = cleanPecRecord(pecValues, selectColumns(pecHeaders, "pec"));
    expect(() => assertPoleRecord(pole)).not.toThrow();
    expect(() => assertPecRecord(pec)).not.toThrow();
    expect(() => assertPoleRecord({ ...pole, "pole-length": NaN })).toThrow(/numeric/);
    expect(() => assertPoleRecord({ ...pole, location: "private" })).toThrow(/Unexpected/);
    expect(() => assertPoleRecord({ "pole-number": "000123" })).toThrow();
    expect(() => assertPecRecord({ ...pec, "valid-calc": "FALSE" })).toThrow(/boolean/);
    expect(() => assertPecRecord(null)).toThrow();
  });
});

describe("local data build", () => {
  test("writes seven validated datasets without private fields and supports browser lookup", async () => {
    const options = await fixtures();
    const summaries = await buildData(options);
    expect(summaries).toHaveLength(7);
    expect(summaries.filter((summary) => summary.file !== "species-map.json").every((summary) => summary.rows === 1)).toBe(true);
    expect(summaries.find((summary) => summary.file === "species-map.json")?.rows).toBe(2);
    const json = await readFile(join(options.outputDir, "poles.json"), "utf8");
    expect(json).not.toContain("PRIVATE");
    const lookup = createPoleLookup(JSON.parse(json) as unknown[]);
    const pole = findPole(lookup, " 000123 ");
    expect(pole?.["pole-length"]).toBe(12);
    expect(findPole(lookup, "absent")).toBeUndefined();
    expect(assessRisk({ poleNumber: pole!["pole-number"], poleLengthM: 12, measuredEmbedmentDepthM: 2 }).status).toBe("not-assessed");
    const pec = JSON.parse(await readFile(join(options.outputDir, "pec-timber.json"), "utf8")) as Record<string, unknown>[];
    expect(pec[0]?.occurrence).toBe("Crests, upper slopes");
    const species = JSON.parse(await readFile(join(options.outputDir, "species-map.json"), "utf8")) as Record<string, unknown>[];
    expect(species).toEqual([
      { key: "GI", description: "GI Ironbark, grey", "stress-grade": "S1", source: "A1-161311", "fb-mpa": 100 },
      { key: "SG", description: "SG Gum, spotted", "stress-grade": "S2", source: "A1-161311", "fb-mpa": 80 },
    ]);
    const firstBuild = await Promise.all(summaries.map((entry) => readFile(join(options.outputDir, entry.file), "utf8")));
    await buildData(options);
    expect(await Promise.all(summaries.map((entry) => readFile(join(options.outputDir, entry.file), "utf8")))).toEqual(firstBuild);
  });
  test("retains previous data and removes staging output when conversion fails", async () => {
    const options = await fixtures();
    await buildData(options);
    const previous = await readFile(join(options.outputDir, "poles.json"), "utf8");
    await writeFile(join(options.sourceDir, "PEC", pecSources[0].source), "Wrong Header\nvalue\n");
    await expect(buildData(options)).rejects.toThrow();
    expect(await readFile(join(options.outputDir, "poles.json"), "utf8")).toBe(previous);
    expect(await readdir(join(options.root, "public"))).toEqual(["data"]);
  });
  test("rejects an unsupported stress grade and preserves the previous species dataset", async () => {
    const options = await fixtures();
    await buildData(options);
    const previous = await readFile(join(options.outputDir, "species-map.json"), "utf8");
    await writeSpeciesWorkbook(join(options.sourceDir, "Species-Map", "Pole species strength map.xlsx"), [
      ["GI", "Ironbark", "S3", "A1-161311"],
    ]);
    await expect(buildData(options)).rejects.toThrow(/Stress Grade/);
    expect(await readFile(join(options.outputDir, "species-map.json"), "utf8")).toBe(previous);
    expect(await readdir(join(options.root, "public"))).toEqual(["data"]);
  });
  test("fails for missing sources and missing worksheet", async () => {
    const options = await fixtures();
    await expect(buildData({ ...options, worksheetName: "Missing" })).rejects.toThrow(/worksheet/);
    await rm(join(options.sourceDir, poleSource));
    await expect(buildData(options)).rejects.toThrow();
  });
  test("keeps the first spreadsheet occurrence, matching duplicates by lookup key, and reports what was skipped", async () => {
    const options = await fixtures();
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(poleWorksheetName);
    sheet.addRow(poleHeaders);
    sheet.addRow(poleValues);
    sheet.addRow(["000123", "Steel", "310", ...poleValues.slice(3)]);
    sheet.addRow(["sy-1", "Wood", "", "", "", "", "ad"]);
    sheet.addRow(["SY1", "Metal", "", "", "", "", "gy"]);
    await workbook.xlsx.writeFile(join(options.sourceDir, poleSource));
    const summaries = await buildData(options);
    const record = cleanPoleRecord(poleValues, selectColumns(poleHeaders, "poles"));
    const poleSummary = summaries.find((summary) => summary.file === "poles.json");
    expect(poleSummary?.rows).toBe(2);
    expect(poleSummary?.skippedDuplicates).toEqual(["000123", "SY1"]);
    const records = JSON.parse(await readFile(join(options.outputDir, "poles.json"), "utf8")) as unknown[];
    expect(records[0]).toEqual(record);
    expect(records[1]).toMatchObject({ "pole-number": "sy-1", "type-material": "Wood" });
    expect(() => createPoleLookup(records)).not.toThrow();
    expect(() => createPoleLookup([record, record])).toThrow(/Duplicate/);
  });
  test("preserves Excel zero-padded numeric identifiers, cached formula results and poles without a material", async () => {
    const options = await fixtures();
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(poleWorksheetName);
    sheet.addRow(poleHeaders);
    const row = sheet.addRow([123, "Timber", "300", { formula: "6+6", result: 12 }, "GI Ironbark, grey", "AUSGRID", "ad"]);
    row.getCell(1).numFmt = "000000";
    sheet.addRow(["PY1", null, null, 0, null, "PRIVATE", "lh"]);
    await workbook.xlsx.writeFile(join(options.sourceDir, poleSource));
    await buildData(options);
    const records = JSON.parse(await readFile(join(options.outputDir, "poles.json"), "utf8")) as Record<string, unknown>[];
    expect(records[0]?.["pole-number"]).toBe("000123");
    expect(records[0]?.["pole-length"]).toBe(12);
    expect(records[1]).toEqual({
      "pole-number": "PY1", "type-material": null, "soil-type": "lh", "pole-diameter": null, "pole-length": 0, "timber-species-id": null, owner: "PRIVATE",
    });
  });
  test("rejects an unexpected pole column so new private data cannot leak by accident", async () => {
    const options = await fixtures();
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(poleWorksheetName);
    sheet.addRow([...poleHeaders, "Secret"]);
    sheet.addRow([...poleValues, "PRIVATE"]);
    await workbook.xlsx.writeFile(join(options.sourceDir, poleSource));
    await expect(buildData(options)).rejects.toThrow(/Unexpected poles column/);
  });
  test("rejects overlapping source and output directories", async () => {
    const options = await fixtures();
    await expect(buildData({ ...options, outputDir: options.sourceDir })).rejects.toThrow(/overlap/);
  });
});