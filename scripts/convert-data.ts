import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildData } from "./data/build-data.js";

const root = fileURLToPath(new URL("../", import.meta.url));
try {
  const summaries = await buildData({
    sourceDir: resolve(root, "data/excel-data"),
    outputDir: resolve(root, "public/data"),
    ...(process.env.POLE_WORKSHEET ? { worksheetName: process.env.POLE_WORKSHEET } : {}),
  });
  for (const summary of summaries) {
    console.log(`${summary.file}: ${summary.rows} rows, ${summary.bytes} bytes`);
    if (summary.skippedDuplicates?.length) {
      console.log(`  Skipped ${summary.skippedDuplicates.length} duplicate pole numbers (first occurrence kept): ${summary.skippedDuplicates.join(", ")}`);
    }
  }
} catch (error) {
  console.error(`Data build failed: ${(error as Error).message}`);
  process.exitCode = 1;
}