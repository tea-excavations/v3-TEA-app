import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { loadDemoContext, runCalculatorDemo, type DemoIO } from "../scripts/demo-calculator.js";
import { assessmentQuestions, pecDatasetFiles, poleMaterials } from "../src/index.js";
import { calculatorContext, pecRecord, poleRecord } from "./fixtures/calculator.js";

function transcript(replies: string[]) {
  const messages: string[] = [];
  const prompts: string[] = [];
  const io: DemoIO = {
    write: (message) => messages.push(message),
    ask: async (prompt) => { prompts.push(prompt); return replies.shift() ?? null; },
  };
  return { io, messages, prompts };
}

const directories: string[] = [];
const yesAnswers = () => assessmentQuestions.map(() => "y");
afterEach(async () => {
  await Promise.all(directories.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("interactive calculator walkthrough", () => {
  test.each([["2.3", "FAIL"], ["2.35", "FAIL"], ["2.4", "PASS"], ["2.45", "PASS"], ["2.5", "PASS"]])("prints the actual calculator outcome for depth %s", async (depth, decision) => {
    const demo = transcript([...yesAnswers(), "000123", "1", "3", "1", "3", depth, "n"]);
    await runCalculatorDemo(calculatorContext(), demo.io);
    const output = demo.messages.join("\n");
    expect(output).toContain(`CALCULATOR ${decision}`);
    expect(output).toContain("Required depth before excavation (+0.6 m): 2.4 m");
    expect(output).toContain(`Measured embedment: ${Number(depth).toFixed(2)} m`);
    expect(output).toContain("Selected length: 12 m (on-site)");
    expect(output).toContain("Selected strength: 48 kN (on-site)");
    expect(output).toContain(`ASSESSMENT ${decision}`);
    expect(output).toContain("Questionnaire passed - engineering approval is still required.");
    expect(output).not.toContain("Risk screening is still required.");
  });
  test("does not substitute stored SAP/Neara values when disc values are unavailable", async () => {
    const demo = transcript([...yesAnswers(), "000123", "0", "0", "1", "3", "2.4", "n"]);
    await runCalculatorDemo(calculatorContext(), demo.io);
    expect(demo.messages).toContain("CALCULATOR FAIL");
    expect(demo.messages).toContain("  0. Not available");
    expect(demo.messages).toContain("Reason: no-usable-pole-length");
    expect(demo.messages).not.toContain("Selected length: 12 m (sap)");
    expect(demo.messages).not.toContain("Selected strength: 48 kN (sap)");
  });
  test("retries invalid choices and depth without rounding", async () => {
    const demo = transcript([...yesAnswers(), "missing", "000123", "12", "1", "-1", "3", "99", "1", "3", "2.345", "0", "12", "2.4", "maybe", "n"]);
    await runCalculatorDemo(calculatorContext(), demo.io);
    expect(demo.messages).toContain("No matching pole numbers. Enter an available number or a longer prefix.");
    expect(demo.messages).toContain("Choose a listed option number, or 0 when unavailable.");
    expect(demo.messages).toContain("Choose one of the listed occurrence option numbers.");
    expect(demo.messages).toContain("CALCULATOR PASS");
    expect(demo.messages.filter((message) => message.startsWith("Enter a positive depth"))).toHaveLength(3);
  });
  test("shows missing exact-match errors without a stack trace", async () => {
    const context = calculatorContext([poleRecord({ "sap-pole-length": 13 })], { timber: [pecRecord({ length: 12, criticality: 2 })] });
    const demo = transcript([...yesAnswers(), "000123", "1", "1", "1", "3", "2.4", "n"]);
    await runCalculatorDemo(context, demo.io);
    expect(demo.messages).toContain("CALCULATOR FAIL");
    expect(demo.messages).toContain("Reason: no-pec-match");
    expect(demo.messages).toContain("Unable to complete this assessment with the available information. Consult Ausgrid or Mains Design.");
  });
  test("runs another assessment using the same prepared context", async () => {
    const demo = transcript([...yesAnswers(), "000123", "1", "1", "1", "3", "2.3", "y", ...yesAnswers(), "000123", "1", "3", "1", "3", "2.4", "n"]);
    await runCalculatorDemo(calculatorContext(), demo.io);
    expect(demo.messages.filter((message) => /^CALCULATOR (PASS|FAIL)$/.test(message))).toEqual(["CALCULATOR FAIL", "CALCULATOR PASS"]);
  });
  test("selects a numbered prefix match while preserving leading zeros", async () => {
    const context = calculatorContext([poleRecord(), poleRecord({ "pole-number": "000124" })]);
    const demo = transcript([...yesAnswers(), "000", "2", "1", "3", "1", "3", "2.4", "n"]);
    await runCalculatorDemo(context, demo.io);
    expect(demo.messages).toContain("  2. 000124");
    expect(demo.messages.join("\n")).toContain("Pole: 000124;");
  });
  test.each([[], ["q"], ["y", "q"], [...yesAnswers(), "000123", "q"], [...yesAnswers(), "000123", "1", "1", "1"], [...yesAnswers(), "000123", "1", "1", "1", "q"]].map((replies) => ({ replies })))("closes gracefully on quit or end of input $replies", async ({ replies }) => {
    const demo = transcript([...replies]);
    await runCalculatorDemo(calculatorContext(), demo.io);
    expect(demo.messages.at(-1)).toBe("Demo closed.");
    expect(demo.messages).not.toContain("CALCULATOR PASS");
  });
  test.each([1, 2, 3])("prompts for and displays criticality %s", async (criticality) => {
    const context = calculatorContext([poleRecord()], { timber: [pecRecord({ criticality })] });
    const demo = transcript([...yesAnswers(), "000123", "1", "3", "1", String(criticality), "2.4", "n"]);
    await runCalculatorDemo(context, demo.io);
    expect(demo.messages).toContain("Criticality options: 1, 2, 3");
    expect(demo.messages).toContain(`Criticality: ${criticality}`);
    expect(demo.messages).toContain("CALCULATOR PASS");
  });
  test("retries invalid criticality without silently choosing a default", async () => {
    const demo = transcript([...yesAnswers(), "000123", "1", "3", "1", "0", "4", "1.5", "", "3", "2.4", "n"]);
    await runCalculatorDemo(calculatorContext(), demo.io);
    expect(demo.messages.filter((message) => message === "Choose criticality 1, 2 or 3.")).toHaveLength(4);
    expect(demo.messages).toContain("Criticality: 3");
    expect(demo.messages).toContain("CALCULATOR PASS");
  });
  test("asks screening first and requires explicit yes/no, never defaulting blank input", async () => {
    const demo = transcript(["", "maybe", "YES", ...yesAnswers().slice(1), "q"]);
    await runCalculatorDemo(calculatorContext(), demo.io);
    expect(demo.prompts[0]).toBe(`${assessmentQuestions[0]!.text} (y/n): `);
    expect(demo.messages.filter((message) => message === "Enter y or n. An explicit answer is required.")).toHaveLength(2);
    expect(demo.prompts.at(-1)).toContain("Pole number");
  });
  test("collects and displays all No answers without asking calculator inputs", async () => {
    const replies = yesAnswers();
    replies[0] = "n";
    replies[9] = "NO";
    const demo = transcript([...replies, "n"]);
    await runCalculatorDemo(calculatorContext(), demo.io);
    expect(demo.messages).toContain("ASSESSMENT FAIL");
    expect(demo.messages.join("\n")).toContain("The works, including the open excavation, must be completed and backfilled in accordance with 508726 Backfill Notes within 2 days.");
    expect(demo.messages.join("\n")).toContain("Condemned poles");
    expect(demo.messages).toContain("Calculator not run because the questionnaire did not pass.");
    expect(demo.prompts.some((prompt) => prompt.startsWith("Pole number"))).toBe(false);
    expect(demo.messages).not.toContain("CALCULATOR FAIL");
  });
  test("runs the embedment check for a weather-only No without reporting assessment pass", async () => {
    const replies = yesAnswers();
    const weatherIndex = assessmentQuestions.findIndex(({ id }) => id === "acceptable-weather");
    replies[weatherIndex] = "n";
    const demo = transcript([...replies, "000123", "1", "3", "1", "3", "2.4", "n"]);
    await runCalculatorDemo(calculatorContext(), demo.io);
    expect(demo.messages).toContain("CALCULATOR PASS");
    expect(demo.messages).toContain("ASSESSMENT RESTRICTED");
    expect(demo.messages).not.toContain("ASSESSMENT PASS");
    expect(demo.messages.join("\n")).toContain("Weather conditions must be suitable before work begins");
  });
  test("restarts screening after a blocked run rather than retaining a prior pass", async () => {
    const demo = transcript(["n", ...yesAnswers().slice(1), "y", ...yesAnswers(), "000123", "1", "3", "1", "3", "2.4", "n"]);
    await runCalculatorDemo(calculatorContext(), demo.io);
    expect(demo.messages.filter((message) => /^ASSESSMENT (PASS|FAIL)$/.test(message))).toEqual(["ASSESSMENT FAIL", "ASSESSMENT PASS"]);
    expect(demo.prompts.filter((prompt) => prompt === `${assessmentQuestions[0]!.text} (y/n): `)).toHaveLength(2);
  });
});

describe("read-only demo data loading", () => {
  test("reports missing files without creating data or rebuilding", async () => {
    const directory = await mkdtemp(join(tmpdir(), "excavation-demo-"));
    directories.push(directory);
    expect(await loadDemoContext(directory)).toMatchObject({ status: "failed", failure: { code: "data-unavailable" } });
    await expect(readFile(join(directory, "poles.json"))).rejects.toThrow();
  });
  test("loads existing data and leaves file contents unchanged", async () => {
    const directory = await mkdtemp(join(tmpdir(), "excavation-demo-"));
    directories.push(directory);
    const original = JSON.stringify([poleRecord()]);
    await writeFile(join(directory, "poles.json"), original);
    for (const material of poleMaterials) await writeFile(join(directory, pecDatasetFiles[material]), JSON.stringify([pecRecord({ "pole-type": material })]));
    expect((await loadDemoContext(directory)).status).toBe("ok");
    expect(await readFile(join(directory, "poles.json"), "utf8")).toBe(original);
  });
  test("maps malformed JSON to a clean data failure", async () => {
    const directory = await mkdtemp(join(tmpdir(), "excavation-demo-"));
    directories.push(directory);
    await writeFile(join(directory, "poles.json"), "not JSON");
    expect(await loadDemoContext(directory)).toMatchObject({ status: "failed", failure: { code: "invalid-dataset" } });
  });
});