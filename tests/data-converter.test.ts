import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";
import { afterEach, describe, expect, test } from "vitest";
import { buildData, pecSources, poleWorksheetName } from "../scripts/data/build-data.js";
import { loadContractorPoles } from "../scripts/data/contractor-poles.js";
import { cleanPecRecord, cleanPoleRecord, cleanSpeciesMapRecord, kebabCase, selectColumns } from "../scripts/data/clean-records.js";
import { assertPecRecord, assertPoleRecord, assertSpeciesMapRecord, assessRisk, createPoleLookup, findPole } from "../src/index.js";

const poleHeaders = ["Label", "Type Material", "Model Pole Length", "Sap Pole Length", "Neara Ultimate Strength", "Sap Pole Asset Details Sap Ultimate Strength", "Soil Type"];
const poleValues = [" 000123 ", " Timber ", "12", "12", "10", " 48 KN ", " ad "];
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
  await mkdir(join(sourceDir, "Poles"));
  await mkdir(join(sourceDir, "Species-Map"));
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("Summary").addRow(["Not the pole data"]);
  const sheet = workbook.addWorksheet(poleWorksheetName);
  sheet.addRow([...poleHeaders, "Location", "Id"]);
  sheet.addRow([...poleValues, "PRIVATE", "PRIVATE"]);
  await workbook.xlsx.writeFile(join(sourceDir, "Poles", "1-poles-data.xlsx"));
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
  test("drops private pole columns case-insensitively and preserves IDs", () => {
    const headers = [...poleHeaders, "Id", "Model Srid", "Depot", "Global Id", "Type", "Gis Specification", "BASE LOCATION X"];
    const record = cleanPoleRecord(poleValues, selectColumns(headers, "poles"));
    expect(record["pole-number"]).toBe("000123");
    expect(record["type-material"]).toBe("Timber");
    expect(record["model-pole-length"]).toBe(12);
    expect(record["sap-pole-asset-details-sap-ultimate-strength"]).toBe("48 KN");
    expect(Object.keys(record)).toHaveLength(7);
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
    expect(() => assertPoleRecord({ ...pole, "model-pole-length": NaN })).toThrow(/numeric/);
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
    expect(pole?.["model-pole-length"]).toBe(12);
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
    await rm(join(options.sourceDir, "Poles", "1-poles-data.xlsx"));
    await expect(buildData(options)).rejects.toThrow();
  });
  test("keeps the first spreadsheet occurrence while browser lookup still rejects duplicate keys", async () => {
    const options = await fixtures();
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(poleWorksheetName);
    sheet.addRow(poleHeaders);
    sheet.addRow(poleValues);
    sheet.addRow(["000123", "Steel", "15", ...poleValues.slice(3)]);
    sheet.addRow(poleValues);
    await workbook.xlsx.writeFile(join(options.sourceDir, "Poles", "1-poles-data.xlsx"));
    const summaries = await buildData(options);
    const record = cleanPoleRecord(poleValues, selectColumns(poleHeaders, "poles"));
    expect(summaries.find((summary) => summary.file === "poles.json")?.rows).toBe(1);
    expect(JSON.parse(await readFile(join(options.outputDir, "poles.json"), "utf8"))).toEqual([record]);
    expect(() => createPoleLookup([record, record])).toThrow(/Duplicate/);
  });
  test("preserves Excel zero-padded numeric identifiers and cached formula results", async () => {
    const options = await fixtures();
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(poleWorksheetName);
    sheet.addRow(poleHeaders);
    const row = sheet.addRow([123, "Timber", { formula: "6+6", result: 12 }, "12", "10", "10", "ad"]);
    row.getCell(1).numFmt = "000000";
    await workbook.xlsx.writeFile(join(options.sourceDir, "Poles", "1-poles-data.xlsx"));
    await buildData(options);
    const records = JSON.parse(await readFile(join(options.outputDir, "poles.json"), "utf8")) as Record<string, unknown>[];
    expect(records[0]?.["pole-number"]).toBe("000123");
    expect(records[0]?.["model-pole-length"]).toBe(12);
  });
  test("adds contractor poles that are missing from the spreadsheet, and the spreadsheet wins on duplicates", async () => {
    const options = await fixtures();
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(poleWorksheetName);
    sheet.addRow(poleHeaders);
    sheet.addRow(poleValues);
    sheet.addRow(["sy-10915", "Steel", "15", "15", "10", "10", "ad"]);
    await workbook.xlsx.writeFile(join(options.sourceDir, "Poles", "1-poles-data.xlsx"));
    const contractorPolesPath = join(options.root, "contractor-poles.json");
    await writeFile(contractorPolesPath, JSON.stringify({ "type-material": "wood", "soil-type": "gy", "pole-numbers": ["000123", "SY10915", "SY10917"] }));
    const summaries = await buildData({ ...options, contractorPolesPath });
    expect(summaries.find((summary) => summary.file === "poles.json")?.rows).toBe(3);
    const records = JSON.parse(await readFile(join(options.outputDir, "poles.json"), "utf8")) as Record<string, unknown>[];
    expect(records.map((record) => record["pole-number"])).toEqual(["000123", "sy-10915", "SY10917"]);
    expect(records[1]).toMatchObject({ "type-material": "Steel", "soil-type": "ad" });
    expect(records[2]).toEqual({
      "pole-number": "SY10917", "type-material": "wood", "soil-type": "gy", "model-pole-length": null, "sap-pole-length": null,
      "neara-ultimate-strength": null, "sap-pole-asset-details-sap-ultimate-strength": null,
    });
    const lookup = createPoleLookup(records);
    expect(findPole(lookup, "SY-10917")?.["soil-type"]).toBe("gy");
  });
  test("builds without contractor poles when no file is given", async () => {
    const options = await fixtures();
    const summaries = await buildData(options);
    expect(summaries.find((summary) => summary.file === "poles.json")?.rows).toBe(1);
  });
  test.each([
    [{ "type-material": "wood", "pole-numbers": ["SY10917"] }, /soil-type/],
    [{ "type-material": "plastic", "soil-type": "gy", "pole-numbers": ["SY10917"] }, /material/],
    [{ "type-material": "wood", "soil-type": "gy", "pole-numbers": ["SY10917", " "] }, /pole number/],
    [{ "type-material": "wood", "soil-type": "gy", "pole-numbers": [] }, /pole number/],
  ])("rejects an invalid contractor poles file and keeps the previous data", async (contents, message) => {
    const options = await fixtures();
    await buildData(options);
    const previous = await readFile(join(options.outputDir, "poles.json"), "utf8");
    const contractorPolesPath = join(options.root, "contractor-poles.json");
    await writeFile(contractorPolesPath, JSON.stringify(contents));
    await expect(buildData({ ...options, contractorPolesPath })).rejects.toThrow(message);
    expect(await readFile(join(options.outputDir, "poles.json"), "utf8")).toBe(previous);
  });
  test("the committed contractor poles file is valid, hyphen-free and unique", async () => {
    const poles = await loadContractorPoles(fileURLToPath(new URL("../data/contractor-poles.json", import.meta.url)));
    expect(poles).toHaveLength(45);
    expect(poles.every((pole) => /^SY\d{5}$/.test(pole["pole-number"]) && pole["soil-type"] === "gy" && pole["type-material"] === "wood")).toBe(true);
    expect(new Set(poles.map((pole) => pole["pole-number"])).size).toBe(45);
    expect(() => createPoleLookup(poles)).not.toThrow();
  });
  test("rejects overlapping source and output directories", async () => {
    const options = await fixtures();
    await expect(buildData({ ...options, outputDir: options.sourceDir })).rejects.toThrow(/overlap/);
  });
});