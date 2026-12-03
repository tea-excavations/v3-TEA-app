import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import {
  assessExcavation, assessmentQuestions, evaluateAssessmentQuestions, isWeatherOnlyAssessmentFailure,
  screeningConsultationMessage,
  calculationFailure, createCalculatorContext, findPole, getCalculatorOptions,
  pecDatasetFiles, poleMaterials, searchPoleNumbers, validateCalculatorInput,
  type CalculatorContext, type CalculatorInput, type CalculatorResult, type Criticality, type Outcome,
  type AssessmentAnswers, type ExcavationAssessmentResult, type QuestionnaireResult,
} from "../src/index.js";

export interface DemoIO {
  ask(prompt: string): Promise<string | null>;
  write(message: string): void;
}

export async function loadDemoContext(dataDir = fileURLToPath(new URL("../public/data/", import.meta.url))): Promise<Outcome<CalculatorContext>> {
  try {
    const poles: unknown = JSON.parse(await readFile(resolve(dataDir, "poles.json"), "utf8"));
    const datasets: Record<string, unknown> = {};
    for (const material of poleMaterials) {
      datasets[material] = JSON.parse(await readFile(resolve(dataDir, pecDatasetFiles[material]), "utf8"));
    }
    return createCalculatorContext(poles, datasets);
  } catch (error) {
    return calculationFailure(error instanceof SyntaxError ? "invalid-dataset" : "data-unavailable");
  }
}

async function answer(io: DemoIO, prompt: string): Promise<string | null> {
  const value = await io.ask(prompt);
  if (value === null) return null;
  const trimmed = value.trim();
  return /^(q|quit)$/i.test(trimmed) ? null : trimmed;
}

async function askAssessmentQuestions(io: DemoIO): Promise<AssessmentAnswers | null> {
  const entries: [typeof assessmentQuestions[number]["id"], boolean][] = [];
  io.write("Assessment questions - calculations can begin only when all answers are Yes, except a weather-only No allows the embedment check.");
  for (const question of assessmentQuestions) {
    while (true) {
      const value = await answer(io, `${question.text} (y/n): `);
      if (value === null) return null;
      if (/^(y|yes|n|no)$/i.test(value)) {
        entries.push([question.id, /^(y|yes)$/i.test(value)]);
        break;
      }
      io.write("Enter y or n. An explicit answer is required.");
    }
  }
  return Object.fromEntries(entries) as AssessmentAnswers;
}

function printQuestionnaireBlocked(result: Extract<QuestionnaireResult, { status: "blocked" }>, io: Pick<DemoIO, "write">): void {
  io.write("");
  io.write("ASSESSMENT FAIL");
  io.write(screeningConsultationMessage);
  for (const issue of result.issues) {
    io.write(`  ${issue.questionId ?? "answers"}: ${issue.message} (${issue.failureCode ?? issue.code})`);
  }
  io.write("Calculator not run because the questionnaire did not pass.");
}

async function choosePole(context: CalculatorContext, io: DemoIO): Promise<string | null> {
  while (true) {
    const value = await answer(io, "Pole number (or prefix of at least 3 characters): ");
    if (value === null) return null;
    if (findPole(context.poles, value)) return value;
    let offset = 0;
    while (true) {
      const searched = searchPoleNumbers(context, value, { offset, limit: 20 });
      if (searched.status === "failed" || !searched.value.poleNumbers.length) {
        io.write("No matching pole numbers. Enter an available number or a longer prefix.");
        break;
      }
      const page = searched.value;
      io.write(`Matching poles (${offset + 1}-${offset + page.poleNumbers.length} of ${page.totalMatches}):`);
      page.poleNumbers.forEach((poleNumber, index) => io.write(`  ${index + 1}. ${poleNumber}`));
      const selected = await answer(io, `Choose an option number${page.nextOffset !== null ? ", n for next page" : ""}, or r to enter another pole: `);
      if (selected === null) return null;
      if (selected.toLowerCase() === "r") break;
      if (selected.toLowerCase() === "n" && page.nextOffset !== null) {
        offset = page.nextOffset;
        continue;
      }
      const index = /^\d+$/.test(selected) ? Number(selected) - 1 : -1;
      const poleNumber = Number.isSafeInteger(index) && index >= 0 ? page.poleNumbers[index] : undefined;
      if (poleNumber) return poleNumber;
      io.write("Choose one of the listed option numbers.");
    }
  }
}

async function chooseNumber(io: DemoIO, label: string, choices: readonly number[], unit: string): Promise<{ value: number | null } | null> {
  io.write(`${label}:`);
  io.write("  0. Not available");
  choices.forEach((value, index) => io.write(`  ${index + 1}. ${value} ${unit}`));
  while (true) {
    const answerValue = await answer(io, `${label} - enter an option number: `);
    if (answerValue === null) return null;
    if (answerValue === "0") return { value: null };
    const index = /^\d+$/.test(answerValue) ? Number(answerValue) - 1 : -1;
    const value = Number.isSafeInteger(index) && index >= 0 ? choices[index] : undefined;
    if (value !== undefined) return { value };
    io.write("Choose a listed option number, or 0 when unavailable.");
  }
}

async function chooseOccurrence(io: DemoIO, choices: readonly string[]): Promise<string | null> {
  io.write("Occurrence:");
  choices.forEach((value, index) => io.write(`  ${index + 1}. ${value}`));
  while (true) {
    const value = await answer(io, "Occurrence - enter an option number: ");
    if (value === null) return null;
    const index = /^\d+$/.test(value) ? Number(value) - 1 : -1;
    const occurrence = Number.isSafeInteger(index) && index >= 0 ? choices[index] : undefined;
    if (occurrence !== undefined) return occurrence;
    io.write("Choose one of the listed occurrence option numbers.");
  }
}

async function chooseCriticality(io: DemoIO, choices: readonly Criticality[]): Promise<Criticality | null> {
  io.write(`Criticality options: ${choices.join(", ")}`);
  while (true) {
    const answerValue = await answer(io, "Criticality - enter 1, 2 or 3: ");
    if (answerValue === null) return null;
    const criticality = choices.find((option) => String(option) === answerValue);
    if (criticality !== undefined) return criticality;
    io.write("Choose criticality 1, 2 or 3.");
  }
}

async function measuredDepth(io: DemoIO, input: Omit<CalculatorInput, "onSiteEmbedmentDepthM">): Promise<number | null> {
  while (true) {
    const value = await answer(io, "Measured on-site embedment in metres (up to 2 decimal places, e.g. 2.35): ");
    if (value === null) return null;
    const depth = /^\d+(?:\.\d{1,2})?$/.test(value) ? Number(value) : NaN;
    const validated = validateCalculatorInput({ ...input, onSiteEmbedmentDepthM: depth });
    if (validated.status === "ok") return depth;
    io.write("Enter a positive depth with at most two decimal places, less than the on-site pole length when provided.");
  }
}

export function printDemoResult(result: CalculatorResult, io: Pick<DemoIO, "write">, screeningPassed = false): void {
  io.write("");
  io.write(result.status === "calculated" && result.calculatorEligible ? "CALCULATOR PASS" : "CALCULATOR FAIL");
  if (result.status === "failed") {
    io.write(result.failure.message);
    io.write(`Reason: ${result.failure.code}${result.failure.field ? ` (${result.failure.field})` : ""}`);
    for (const issue of result.failure.issues ?? []) io.write(`  ${issue.field}: ${issue.message}`);
  } else {
    io.write(screeningPassed && result.calculatorEligible ? "Calculator criteria met." : result.message);
    io.write(`Pole: ${result.pole.poleNumber}; material: ${result.pole.material}; soil: ${result.pole.soilCode}`);
    io.write(`Selected length: ${result.pole.resolvedPoleLengthM} m (${result.pole.lengthSource})`);
    io.write(`Selected strength: ${result.pole.resolvedPoleStrengthKn} kN (${result.pole.strengthSource})`);
    io.write(`Occurrence: ${result.lookupKey.occurrence}`);
    io.write(`Criticality: ${result.lookupKey.criticality}`);
    io.write(`Required PE embedment: ${result.requiredEmbedmentDepthSustainedPeM} m`);
    io.write(`Required depth before excavation (+0.6 m): ${result.requiredDepthBeforeExcavatingExactM} m`);
    io.write(`Measured embedment: ${result.onSiteEmbedmentDepthM.toFixed(2)} m`);
    io.write(`Embedment margin: ${result.embedmentMarginExactM} m`);
  }
  io.write(screeningPassed
    ? "Questionnaire passed - engineering approval is still required."
    : "Calculator criteria only - risk screening and engineering approval are still required.");
}

function printAssessmentResult(result: ExcavationAssessmentResult, io: Pick<DemoIO, "write">): void {
  if (result.status === "questionnaire-blocked") {
    printQuestionnaireBlocked(result.questionnaire, io);
    return;
  }
  if (result.status === "weather-restricted") {
    printDemoResult(result.calculator, io);
    io.write(result.calculator.status === "calculated" && result.calculator.calculatorEligible
      ? "ASSESSMENT RESTRICTED"
      : "ASSESSMENT FAIL");
    io.write("Weather conditions must be suitable before work begins, and required Ausgrid review and approval are still necessary.");
    return;
  }
  printDemoResult(result.calculator, io, true);
  io.write(result.excavationEligible ? "ASSESSMENT PASS" : "ASSESSMENT FAIL");
  io.write(result.message);
}

async function again(io: DemoIO): Promise<boolean> {
  while (true) {
    const value = await answer(io, "Run another assessment? (y/n): ");
    if (value === null || /^(n|no)$/i.test(value)) return false;
    if (/^(y|yes)$/i.test(value)) return true;
    io.write("Enter y or n.");
  }
}

export async function runCalculatorDemo(context: CalculatorContext, io: DemoIO): Promise<void> {
  io.write("Excavation calculator demo. Enter q at any prompt to quit.");
  io.write("Pole length and strength require explicit on-site/disc values; SAP and Neara values are not used.");
  try {
    while (true) {
      const answers = await askAssessmentQuestions(io);
      if (answers === null) break;
      const screened = evaluateAssessmentQuestions(answers);
      if (screened.status === "blocked" && !isWeatherOnlyAssessmentFailure(screened)) {
        printQuestionnaireBlocked(screened, io);
        if (await again(io)) continue;
        break;
      }
      const poleNumber = await choosePole(context, io);
      if (poleNumber === null) break;
      const pole = findPole(context.poles, poleNumber)!;
      io.write(`Pole ${poleNumber}; material: ${pole["type-material"] ?? "unavailable"}; soil: ${pole["soil-type"] ?? "unavailable"}`);
      const options = getCalculatorOptions(context, pole["type-material"]);
      if (options.status === "failed") {
        printDemoResult(options, io, true);
        io.write("ASSESSMENT FAIL");
        if (await again(io)) continue;
        break;
      }
      if (!options.value.occurrences.length) {
        printDemoResult(calculationFailure("invalid-dataset"), io, true);
        io.write("ASSESSMENT FAIL");
        break;
      }
      const length = await chooseNumber(io, "On-site pole-disc length", options.value.lengthsM, "m");
      if (length === null) break;
      const strength = await chooseNumber(io, "On-site pole-disc strength", options.value.strengthsKn, "kN");
      if (strength === null) break;
      const occurrence = await chooseOccurrence(io, options.value.occurrences);
      if (occurrence === null) break;
      const criticality = await chooseCriticality(io, options.value.criticalities);
      if (criticality === null) break;
      const input = { poleNumber, onSitePoleLengthM: length.value, onSitePoleStrengthKn: strength.value, occurrence, criticality };
      const depth = await measuredDepth(io, input);
      if (depth === null) break;
      printAssessmentResult(assessExcavation(answers, { ...input, onSiteEmbedmentDepthM: depth }, context), io);
      if (!await again(io)) break;
    }
  } catch {
    printDemoResult(calculationFailure("unexpected-error"), io);
  }
  io.write("Demo closed.");
}

async function main(): Promise<void> {
  console.log("Loading existing JSON data (no rebuild)...");
  const loaded = await loadDemoContext();
  if (loaded.status === "failed") {
    printDemoResult(loaded, { write: console.log });
    console.log("Check public/data. If JSON is missing or outdated, run npm.cmd run build:data manually, then retry.");
    process.exitCode = 1;
    return;
  }
  const readline = createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });
  const lines = readline[Symbol.asyncIterator]();
  const interrupt = (): void => readline.close();
  process.once("SIGINT", interrupt);
  try {
    await runCalculatorDemo(loaded.value, {
      write: console.log,
      ask: async (prompt) => {
        process.stdout.write(prompt);
        const next = await lines.next();
        return next.done ? null : next.value;
      },
    });
  } finally {
    readline.close();
    process.removeListener("SIGINT", interrupt);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch(() => {
    console.error("Demo could not continue. No data was rebuilt or modified.");
    process.exitCode = 1;
  });
}