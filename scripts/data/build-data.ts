import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, mkdtemp, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parse } from "csv-parse";
import ExcelJS from "exceljs";
import type { PecRecord, PoleRecord, SpeciesMapRecord } from "../../src/core/data/records.js";
import { poleKey } from "../../src/core/data/pole-lookup.js";
import { loadContractorPoles } from "./contractor-poles.js";
import { cleanPecRecord, cleanPoleRecord, cleanSpeciesMapRecord, selectColumns, type Column, type SourceValue } from "./clean-records.js";

export const poleWorksheetName = "aug_gis~GIS - Poles (Project_dC";
export const speciesMapWorksheetName = "in";
export const speciesMapSource = join("Species-Map", "Pole species strength map.xlsx");
export const pecSources = [
  { source: "2-a-PEC-timber-0.32.csv", output: "pec-timber.json" },
  { source: "2-b-PEC-concrete-0.32.csv", output: "pec-concrete.json" },
  { source: "2-c-PEC-steel-0.32.csv", output: "pec-steel.json" },
  { source: "2-d-PEC-titan.csv", output: "pec-titan.json" },
  { source: "2-e-PEC-wagner.csv", output: "pec-wagner.json" },
] as const;

export interface DataBuildOptions {
  sourceDir: string;
  outputDir: string;
  worksheetName?: string;
  contractorPolesPath?: string;
}
export interface DatasetSummary { file: string; rows: number; bytes: number }

function* storedRows(sheet: ExcelJS.Worksheet): Generator<ExcelJS.Row> {
  for (let rowNumber = 1; rowNumber <= sheet.rowCount; rowNumber++) yield sheet.getRow(rowNumber);
}

function cellValue(cell: ExcelJS.Cell, identifier = false): SourceValue {
  let value = cell.value;
  if (value === undefined || value === null) return null;
  if (typeof value === "object" && ("formula" in value || "sharedFormula" in value)) {
    if (value.result === undefined) throw new Error("Formula cell has no cached result; recalculate the workbook.");
    value = value.result;
  }
  if (typeof value === "object" && value !== null && "richText" in value) {
    return value.richText.map((part) => part.text).join("");
  }
  if (identifier && typeof value === "number" && Number.isSafeInteger(value) && /^0+$/.test(cell.numFmt ?? "")) {
    return String(value).padStart(cell.numFmt.length, "0");
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value === null) return value;
  throw new Error("Unsupported Excel cell value; expected text, number, boolean or blank.");
}

async function* readPoles(path: string, worksheetName: string): AsyncGenerator<PoleRecord> {
  let sheets: Iterable<ExcelJS.Worksheet> | AsyncIterable<ExcelJS.stream.xlsx.WorksheetReader>;
  if ((await stat(path)).size <= 8 * 1024 * 1024) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(path);
    sheets = workbook.worksheets;
  } else {
    sheets = new ExcelJS.stream.xlsx.WorkbookReader(path, {
      sharedStrings: "cache", styles: "cache", hyperlinks: "ignore", worksheets: "emit",
    });
  }
  let found = false;
  for await (const sheet of sheets) {
    if (!("name" in sheet) || sheet.name !== worksheetName) continue;
    found = true;
    let columns: Column[] | undefined;
    const identifiers = new Set<string>();
    const rows = "rowCount" in sheet ? storedRows(sheet) : sheet;
    for await (const row of rows) {
      if (!columns) {
        const headers = Array.from({ length: row.cellCount }, (_, index) => {
          const value = cellValue(row.getCell(index + 1));
          if (typeof value !== "string") throw new Error("Pole headers must be text.");
          return value;
        });
        columns = selectColumns(headers, "poles");
        continue;
      }
      if (!row.actualCellCount) continue;
      try {
        const values: SourceValue[] = [];
        for (const column of columns) values[column.index] = cellValue(row.getCell(column.index + 1), column.key === "pole-number");
        const record = cleanPoleRecord(values, columns);
        if (identifiers.has(record["pole-number"])) continue;
        identifiers.add(record["pole-number"]);
        yield record;
      } catch (error) {
        throw new Error(`Poles row ${row.number}: ${(error as Error).message}`, { cause: error });
      }
    }
    if (!columns) throw new Error("Pole worksheet is empty.");
  }
  if (!found) throw new Error("Configured pole worksheet was not found.");
}

// Contractor poles only fill gaps: any pole already in the spreadsheet wins.
async function* withContractorPoles(spreadsheetPoles: AsyncIterable<PoleRecord>, contractorPoles: readonly PoleRecord[]): AsyncGenerator<PoleRecord> {
  const keys = new Set<string>();
  for await (const record of spreadsheetPoles) {
    keys.add(poleKey(record["pole-number"]));
    yield record;
  }
  for (const record of contractorPoles) {
    const key = poleKey(record["pole-number"]);
    if (keys.has(key)) continue;
    keys.add(key);
    yield record;
  }
}

async function* readPec(path: string): AsyncGenerator<PecRecord> {
  const parser = createReadStream(path).pipe(parse({ bom: true, skip_empty_lines: true }));
  let columns: Column[] | undefined;
  let rowNumber = 0;
  try {
    for await (const row of parser) {
      rowNumber++;
      const values = row as string[];
      if (!columns) {
        columns = selectColumns(values, "pec");
        continue;
      }
      try {
        yield cleanPecRecord(values, columns);
      } catch (error) {
        throw new Error(`${basename(path)} row ${rowNumber}: ${(error as Error).message}`, { cause: error });
      }
    }
    if (!columns) throw new Error(`${basename(path)} is empty.`);
  } finally {
    parser.destroy();
  }
}

async function* readSpeciesMap(path: string): AsyncGenerator<SpeciesMapRecord> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(path);
  const sheet = workbook.getWorksheet(speciesMapWorksheetName);
  if (!sheet) throw new Error(`Species map worksheet "${speciesMapWorksheetName}" was not found.`);
  let columns: Column[] | undefined;
  const keys = new Set<string>();
  for (const row of storedRows(sheet)) {
    if (!columns) {
      const headers = Array.from({ length: row.cellCount }, (_, index) => {
        const value = cellValue(row.getCell(index + 1));
        if (typeof value !== "string") throw new Error("Species map headers must be text.");
        return value;
      });
      columns = selectColumns(headers, "species");
      continue;
    }
    if (!row.actualCellCount) continue;
    try {
      const values: SourceValue[] = [];
      for (const column of columns) values[column.index] = cellValue(row.getCell(column.index + 1));
      const record = cleanSpeciesMapRecord(values, columns);
      const normalizedKey = record.key.toLocaleUpperCase("en-US");
      if (keys.has(normalizedKey)) throw new Error(`Duplicate species key: ${record.key}`);
      keys.add(normalizedKey);
      yield record;
    } catch (error) {
      throw new Error(`Species map row ${row.number}: ${(error as Error).message}`, { cause: error });
    }
  }
  if (!columns) throw new Error("Species map worksheet is empty.");
}

async function writeDataset<T>(path: string, records: AsyncIterable<T>): Promise<DatasetSummary> {
  let count = 0;
  async function* jsonPieces(): AsyncGenerator<string> {
    yield "[";
    for await (const record of records) {
      yield `${count ? "," : ""}${JSON.stringify(record)}`;
      count++;
    }
    if (!count) throw new Error(`${basename(path)} has no data rows.`);
    yield "]\n";
  }
  await pipeline(Readable.from(jsonPieces()), createWriteStream(path, { flags: "wx" }));
  return { file: basename(path), rows: count, bytes: (await stat(path)).size };
}

function contains(parent: string, child: string): boolean {
  const difference = relative(parent, child);
  return !difference || (!isAbsolute(difference) && difference !== ".." && !difference.startsWith(`..${sep}`));
}

export async function buildData(options: DataBuildOptions): Promise<DatasetSummary[]> {
  const sourceDir = resolve(options.sourceDir);
  const outputDir = resolve(options.outputDir);
  if (contains(sourceDir, outputDir) || contains(outputDir, sourceDir)) throw new Error("Source and output directories must not overlap.");
  const workbook = join(sourceDir, "Poles", "1-poles-data.xlsx");
  const speciesWorkbook = join(sourceDir, speciesMapSource);
  for (const path of [workbook, speciesWorkbook, ...pecSources.map((entry) => join(sourceDir, "PEC", entry.source))]) {
    if (!(await stat(path)).isFile()) throw new Error(`Missing source file: ${basename(path)}`);
  }
  const contractorPoles = options.contractorPolesPath ? await loadContractorPoles(resolve(options.contractorPolesPath)) : [];
  await mkdir(dirname(outputDir), { recursive: true });
  const stage = await mkdtemp(join(dirname(outputDir), ".data-build-"));
  const backup = `${stage}.previous`;
  let hasBackup = false;
  let published = false;
  try {
    const summaries = [await writeDataset(join(stage, "poles.json"), withContractorPoles(readPoles(workbook, options.worksheetName ?? poleWorksheetName), contractorPoles))];
    summaries.push(await writeDataset(join(stage, "species-map.json"), readSpeciesMap(speciesWorkbook)));
    for (const entry of pecSources) {
      summaries.push(await writeDataset(join(stage, entry.output), readPec(join(sourceDir, "PEC", entry.source))));
    }
    try {
      await rename(outputDir, backup);
      hasBackup = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    try {
      await rename(stage, outputDir);
      published = true;
    } catch (error) {
      if (hasBackup) {
        await rename(backup, outputDir);
        hasBackup = false;
      }
      throw error;
    }
    return summaries;
  } finally {
    await rm(stage, { recursive: true, force: true });
    if (published || !hasBackup) await rm(backup, { recursive: true, force: true });
  }
}