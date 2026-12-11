import { afterEach, describe, expect, test, vi } from "vitest";
import * as singlePole from "../src/core/calculators/excavation-assessment.js";
import * as calculator from "../src/core/calculators/partial-excavation-calculator.js";
import {
  assessExcavation, assessExcavationBatch, assessmentQuestions, batchAssessmentPolicy,
  calculationFailure, createDefaultAssessmentAnswers,
  type BatchAssessmentResult, type BatchAssessmentSummary, type PoleAssessmentEntry,
  type PoleAssessmentOutcome, type PoleAssessmentRequest, type PoleCalculatorAssessmentRequest,
} from "../src/index.js";
import { calculatorContext, calculatorInput, pecRecord, poleRecord } from "./fixtures/calculator.js";

afterEach(() => vi.restoreAllMocks());

function request(poleNumber: string): PoleCalculatorAssessmentRequest {
  return {
    answers: createDefaultAssessmentAnswers(),
    calculatorInput: { ...calculatorInput, poleNumber },
  };
}

function fixture(count = 2) {
  const requests = Array.from({ length: count }, (_, index) => request(String(index + 1).padStart(6, "0")));
  const context = calculatorContext(requests.map(({ calculatorInput: input }) => poleRecord({ "pole-number": input.poleNumber })));
  return { requests, context };
}

function completed(result: BatchAssessmentResult) {
  expect(result.status).toBe("completed");
  if (result.status !== "completed") throw new Error("Expected a completed batch.");
  return result;
}

function assessed(entry: PoleAssessmentEntry | undefined) {
  expect(entry?.status).toBe("assessed");
  if (entry?.status !== "assessed") throw new Error("Expected an assessed entry.");
  return entry.assessment;
}

function summary(total: number, counts: Partial<Record<PoleAssessmentOutcome, number>>, percentage: number): BatchAssessmentSummary {
  return {
    total,
    counts: { "criteria-met": 0, "weather-restricted": 0, "criteria-not-met": 0, "support-required": 0, "unable-to-assess": 0, "invalid-input": 0, ...counts },
    criteriaMetPercentage: percentage,
  };
}

describe("batch excavation assessment", () => {
  test.each([1, 49, 50])("assesses all %i unique poles and summarizes an all-pass batch", (count) => {
    const { requests, context } = fixture(count);
    const result = completed(assessExcavationBatch(requests, context));
    expect(result.summary).toEqual(summary(count, { "criteria-met": count }, 100));
    expect(result.entries).toHaveLength(count);
    result.entries.forEach((entry, index) => {
      const input = requests[index];
      if (!input) throw new Error("Missing test request.");
      expect(entry).toMatchObject({ inputIndex: index, poleNumber: input.calculatorInput.poleNumber, outcome: "criteria-met" });
      expect(assessed(entry)).toEqual(assessExcavation(input.answers, input.calculatorInput, context));
    });
  });

  test("preserves typed pole-measurement failures as per-pole outcomes", () => {
    const result = completed(assessExcavationBatch([{
      answers: createDefaultAssessmentAnswers(),
      poleNumber: "000001",
      measurementFailure: calculationFailure("unknown-pole-species", "speciesKey"),
    }], fixture().context));
    expect(result.summary.counts["unable-to-assess"]).toBe(1);
    expect(assessed(result.entries[0])).toMatchObject({
      status: "assessed", calculator: { status: "failed", failure: { code: "unknown-pole-species", field: "speciesKey" } },
    });
  });

  test("preserves below-minimum pole-strength diagnostics in batch outcomes", () => {
    const result = completed(assessExcavationBatch([{
      answers: createDefaultAssessmentAnswers(),
      poleNumber: "000001",
      measurementFailure: {
        status: "failed",
        calculatorEligible: false,
        failure: {
          code: "no-usable-pole-strength",
          message: "Unable to assess.",
          poleStrengthDiagnostics: {
            calculatedUltimateStrengthKn: 2.53,
            roundedUltimateStrengthKn: null,
            minimumAvailableStrengthKn: 16,
          },
        },
      },
    }], fixture().context));
    expect(assessed(result.entries[0])).toMatchObject({
      status: "assessed",
      calculator: {
        status: "failed",
        failure: {
          code: "no-usable-pole-strength",
          poleStrengthDiagnostics: {
            calculatedUltimateStrengthKn: 2.53,
            roundedUltimateStrengthKn: null,
            minimumAvailableStrengthKn: 16,
          },
        },
      },
    });
  });

  test.each([null, {}, "poles", 1, undefined])("rejects a non-array batch %j", (value) => {
    expect(assessExcavationBatch(value, fixture().context)).toEqual({
      status: "invalid-batch", issues: [{ code: "invalid-batch", message: expect.any(String) }],
    });
  });

  test("rejects an empty batch with no summary", () => {
    expect(assessExcavationBatch([], fixture().context)).toEqual({
      status: "invalid-batch", issues: [{ code: "empty-batch", message: expect.any(String) }],
    });
  });

  test.each([51, 100])("rejects %i entries before any assessment", (count) => {
    const assess = vi.spyOn(singlePole, "assessExcavation");
    const calculate = vi.spyOn(calculator, "assessPartialExcavation");
    const value = Array.from({ length: count }, (_, index) => index % 2 === 0 ? null : request("DUPLICATE"));
    const result = assessExcavationBatch(value, fixture().context);
    expect(result).toEqual({
      status: "invalid-batch",
      issues: [{ code: "too-many-poles", message: expect.stringContaining(String(batchAssessmentPolicy.maximumPoles)) }],
    });
    expect(assess).not.toHaveBeenCalled();
    expect(calculate).not.toHaveBeenCalled();
  });

  test("flags every duplicate, including whitespace and a duplicate with an invalid envelope", () => {
    const { context } = fixture();
    const assess = vi.spyOn(singlePole, "assessExcavation");
    const result = completed(assessExcavationBatch([
      request("000001"),
      { ...request(" 000001 "), unexpected: true },
      request("000002"),
    ], context));
    const duplicateIssue = {
      code: "duplicate-pole", field: "calculatorInput.poleNumber",
      message: "A pole may only appear once per batch. Remove duplicate entries and assess again.",
    };
    expect(result.entries.slice(0, 2)).toEqual([
      { status: "invalid-request", inputIndex: 0, poleNumber: "000001", outcome: "invalid-input", issues: [duplicateIssue] },
      {
        status: "invalid-request", inputIndex: 1, poleNumber: "000001", outcome: "invalid-input",
        issues: [{ code: "invalid-item", field: "unexpected", message: "Unexpected batch entry property." }, duplicateIssue],
      },
    ]);
    expect(result.summary).toEqual(summary(3, { "criteria-met": 1, "invalid-input": 2 }, 33.33));
    expect(assess).toHaveBeenCalledOnce();
    expect(assessed(result.entries[2]).excavationEligible).toBe(true);
  });

  test("preserves leading zeros and hyphens in identifiers", () => {
    const numbers = ["001", "1", "ABC", "ABD", "A-XY"];
    const context = calculatorContext(numbers.map((number) => poleRecord({ "pole-number": number })));
    const result = completed(assessExcavationBatch(numbers.map(request), context));
    expect(result.entries.map((entry) => entry.poleNumber)).toEqual(numbers);
    expect(result.summary).toEqual(summary(5, { "criteria-met": 5 }, 100));
  });

  test("reports malformed items without stopping a valid neighbour", () => {
    const { context } = fixture();
    const result = completed(assessExcavationBatch([
      null, [], {}, { calculatorInput: null }, request(" "),
      { ...request("000001"), calculatorInput: { ...calculatorInput, poleNumber: 1 } },
      { ...request("MISSING"), unexpected: true },
      request("000002"),
    ], context));
    expect(result.entries).toHaveLength(8);
    expect(result.entries.slice(0, 7).every((entry) => entry.status === "invalid-request")).toBe(true);
    expect(result.entries.map((entry) => entry.inputIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(result.summary).toEqual(summary(8, { "criteria-met": 1, "invalid-input": 7 }, 12.5));
  });

  test("preserves exact malformed-entry issues and their order", () => {
    const result = completed(assessExcavationBatch([
      null,
      { unexpected: true },
      { ...request(" "), unexpected: true },
    ], fixture().context));
    expect(result.entries).toEqual([
      {
        status: "invalid-request", inputIndex: 0, poleNumber: null, outcome: "invalid-input",
        issues: [{ code: "invalid-item", message: "Each entry must contain its own answers and calculatorInput." }],
      },
      {
        status: "invalid-request", inputIndex: 1, poleNumber: null, outcome: "invalid-input",
        issues: [
          { code: "invalid-item", field: "unexpected", message: "Unexpected batch entry property." },
          { code: "invalid-item", field: "calculatorInput", message: "A calculatorInput object is required for each pole." },
        ],
      },
      {
        status: "invalid-request", inputIndex: 2, poleNumber: null, outcome: "invalid-input",
        issues: [
          { code: "invalid-item", field: "unexpected", message: "Unexpected batch entry property." },
          { code: "invalid-pole-number", field: "calculatorInput.poleNumber", message: "A non-empty text pole number is required." },
        ],
      },
    ]);
  });

  test("does not treat inherited inputs, identities or answers as supplied fields", () => {
    const input = { ...calculatorInput, poleNumber: "000001" };
    const result = completed(assessExcavationBatch([
      Object.setPrototypeOf({ answers: createDefaultAssessmentAnswers() }, { calculatorInput: input }),
      { answers: createDefaultAssessmentAnswers(), calculatorInput: Object.setPrototypeOf({}, input) },
      Object.setPrototypeOf({ calculatorInput: input }, { answers: createDefaultAssessmentAnswers() }),
      request("000002"),
    ], fixture().context));
    expect(result.entries[0]).toMatchObject({
      status: "invalid-request", poleNumber: null, issues: [{ code: "invalid-item", field: "calculatorInput" }],
    });
    expect(result.entries[1]).toMatchObject({
      status: "invalid-request", poleNumber: null, issues: [{ code: "invalid-pole-number", field: "calculatorInput.poleNumber" }],
    });
    expect(assessed(result.entries[2])).toMatchObject({
      status: "questionnaire-blocked", questionnaire: { issues: [{ code: "invalid-answers" }] },
    });
    expect(result.summary).toEqual(summary(4, { "criteria-met": 1, "invalid-input": 3 }, 25));
  });

  test("rejects sparse items rather than skipping them", () => {
    const items = new Array<unknown>(3);
    items[1] = request("000001");
    const result = completed(assessExcavationBatch(items, fixture().context));
    expect(result.entries.map((entry) => entry.inputIndex)).toEqual([0, 1, 2]);
    expect(result.summary).toEqual(summary(3, { "criteria-met": 1, "invalid-input": 2 }, 33.33));
  });

  test("summarizes an all-screening-fail batch without invoking the calculator", () => {
    const { requests, context } = fixture(3);
    const calculate = vi.spyOn(calculator, "assessPartialExcavation");
    const result = completed(assessExcavationBatch(requests.map((item) => ({
      ...item, answers: { ...item.answers, "no-significant-loads": false },
    })), context));
    expect(result.summary).toEqual(summary(3, { "criteria-not-met": 3 }, 0));
    result.entries.forEach((entry) => {
      expect(assessed(entry)).toMatchObject({ status: "questionnaire-blocked" });
      expect(assessed(entry)).not.toHaveProperty("calculator");
    });
    expect(calculate).not.toHaveBeenCalled();
  });

  test("summarizes an all-embedment-fail batch as support required", () => {
    const { requests, context } = fixture(3);
    const result = completed(assessExcavationBatch(requests.map((item) => ({
      ...item, calculatorInput: { ...item.calculatorInput, onSiteEmbedmentDepthM: 2.39 },
    })), context));
    expect(result.summary).toEqual(summary(3, { "support-required": 3 }, 0));
    result.entries.forEach((entry) => expect(assessed(entry)).toMatchObject({
      status: "assessed", calculator: { status: "calculated", calculatorEligible: false, embedmentMarginExactM: "-0.01" },
      supportRequirement: { blocksRequired: 2, reason: "insufficient-embedment" },
    }));
  });

  test("reports no-pec-match poles as support required with their own block count", () => {
    const context = calculatorContext([poleRecord({ "pole-number": "000001" }), poleRecord({ "pole-number": "000002" })], {
      timber: [pecRecord({ length: 12, "ultimate-tip-load": 24, criticality: 2 }), pecRecord({ length: 12, "ultimate-tip-load": 64, criticality: 2 })],
    });
    const withStrength = (poleNumber: string, strengthKn: number) => ({
      ...request(poleNumber), calculatorInput: { ...calculatorInput, poleNumber, onSitePoleStrengthKn: strengthKn },
    });
    const result = completed(assessExcavationBatch([withStrength("000001", 24), withStrength("000002", 64)], context));
    expect(result.entries.map((entry) => entry.outcome)).toEqual(["support-required", "support-required"]);
    expect(result.summary).toEqual(summary(2, { "support-required": 2 }, 0));
    expect(assessed(result.entries[0])).toMatchObject({ supportRequirement: { blocksRequired: 1 } });
    expect(assessed(result.entries[1])).toMatchObject({ supportRequirement: { blocksRequired: 3 } });
  });

  test("uses the strength carried by a typed no-pec-match measurement failure", () => {
    const failure = calculationFailure("no-pec-match", undefined, "Pole length 12 (m) and strength 32 (kN) not available in PEC data.");
    const result = completed(assessExcavationBatch([{
      answers: createDefaultAssessmentAnswers(), poleNumber: "000001",
      measurementFailure: {
        ...failure,
        failure: { ...failure.failure, poleStrengthDiagnostics: { calculatedUltimateStrengthKn: 30, roundedUltimateStrengthKn: 32, minimumAvailableStrengthKn: 16 } },
      },
    }], fixture().context));
    expect(result.entries[0]?.outcome).toBe("support-required");
    expect(assessed(result.entries[0])).toMatchObject({ supportRequirement: { poleStrengthKn: 32, blocksRequired: 2 } });
  });

  test.each(assessmentQuestions)("isolates a No for $id from a neighbouring pass", (question) => {
    const { context } = fixture();
    const calculate = vi.spyOn(calculator, "assessPartialExcavation");
    const item = request("000001");
    const weather = question.id === "acceptable-weather";
    const result = completed(assessExcavationBatch([
      { ...item, answers: { ...item.answers, [question.id]: false } }, request("000002"),
    ], context));
    expect(result.entries.map((entry) => entry.outcome)).toEqual([weather ? "weather-restricted" : "criteria-not-met", "criteria-met"]);
    expect(assessed(result.entries[0])).toMatchObject({
      status: weather ? "weather-restricted" : "questionnaire-blocked",
      questionnaire: { status: "blocked", issues: [{ questionId: question.id, failureCode: question.failure.code }] },
    });
    expect(result.summary).toEqual(summary(2, { "criteria-met": 1, [weather ? "weather-restricted" : "criteria-not-met"]: 1 }, 50));
    expect(calculate).toHaveBeenCalledTimes(weather ? 2 : 1);
  });

  test.each([{}, null, { ...createDefaultAssessmentAnswers(), "pole-not-condemned": "yes" }])("keeps malformed answers fail-closed: %j", (answers) => {
    const calculate = vi.spyOn(calculator, "assessPartialExcavation");
    const result = completed(assessExcavationBatch([{ ...request("000001"), answers }, request("000002")], fixture().context));
    expect(result.entries.map((entry) => entry.outcome)).toEqual(["invalid-input", "criteria-met"]);
    expect(calculate).toHaveBeenCalledOnce();
  });

  test("does not bypass missing-answer screening to validate calculator measurements first", () => {
    const calculate = vi.spyOn(calculator, "assessPartialExcavation");
    const result = completed(assessExcavationBatch([{
      calculatorInput: { poleNumber: "000001" },
    }], fixture().context));
    expect(assessed(result.entries[0])).toMatchObject({ status: "questionnaire-blocked" });
    expect(result.entries[0]?.outcome).toBe("invalid-input");
    expect(calculate).not.toHaveBeenCalled();
  });

  test.each(["failed", "missing"] as const)("weather plus another %s answer blocks rather than restricting", (other) => {
    const answers: Record<string, boolean> = { ...createDefaultAssessmentAnswers(), "acceptable-weather": false };
    if (other === "failed") answers["pole-not-condemned"] = false;
    else delete answers["pole-not-condemned"];
    const calculate = vi.spyOn(calculator, "assessPartialExcavation");
    const result = completed(assessExcavationBatch([{ ...request("000001"), answers }], fixture().context));
    expect(assessed(result.entries[0])).toMatchObject({ status: "questionnaire-blocked" });
    expect(result.entries[0]?.outcome).toBe("criteria-not-met");
    expect(calculate).not.toHaveBeenCalled();
  });

  test("counts mixed outcomes once each and returns the percentage alongside detailed results", () => {
    const { context } = fixture(5);
    const weather = { ...createDefaultAssessmentAnswers(), "acceptable-weather": false };
    const items = [
      request("000001"), request("000002"),
      { ...request("000003"), answers: weather },
      { ...request("000004"), calculatorInput: { ...calculatorInput, poleNumber: "000004", onSiteEmbedmentDepthM: 2.39 } },
      request("UNKNOWN"),
      { ...request("000005"), calculatorInput: { ...calculatorInput, poleNumber: "000005", criticality: 0 } },
    ];
    const result = completed(assessExcavationBatch(items, context));
    expect(result.entries.map((entry) => entry.outcome)).toEqual([
      "criteria-met", "criteria-met", "weather-restricted", "support-required", "unable-to-assess", "invalid-input",
    ]);
    expect(result.summary).toEqual(summary(6, {
      "criteria-met": 2, "weather-restricted": 1, "support-required": 1, "unable-to-assess": 1, "invalid-input": 1,
    }, 33.33));
    expect(Object.values(result.summary.counts).reduce((sum, count) => sum + count, 0)).toBe(result.summary.total);
    result.entries.forEach((entry, index) => {
      const item = items[index];
      if (!item) throw new Error("Missing test request.");
      expect(assessed(entry)).toEqual(assessExcavation(item.answers, item.calculatorInput, context));
    });
    const reversed = completed(assessExcavationBatch([...items].reverse(), context));
    expect(reversed.summary).toEqual(result.summary);
    expect(reversed.entries.map((entry) => entry.poleNumber)).toEqual([...result.entries].reverse().map((entry) => entry.poleNumber));
  });

  test("combines independent question failures, embedment failures and passes in one summary", () => {
    const { context } = fixture(4);
    const result = completed(assessExcavationBatch([
      request("000001"),
      { ...request("000002"), answers: { ...createDefaultAssessmentAnswers(), "pole-not-condemned": false } },
      { ...request("000003"), calculatorInput: { ...calculatorInput, poleNumber: "000003", onSiteEmbedmentDepthM: 2.39 } },
      { ...request("000004"), answers: { ...createDefaultAssessmentAnswers(), "acceptable-weather": false } },
    ], context));
    expect(result.entries.map((entry) => entry.outcome)).toEqual([
      "criteria-met", "criteria-not-met", "support-required", "weather-restricted",
    ]);
    expect(result.summary).toEqual(summary(4, { "criteria-met": 1, "criteria-not-met": 1, "support-required": 1, "weather-restricted": 1 }, 25));
    expect(assessed(result.entries[1])).toMatchObject({ status: "questionnaire-blocked" });
    expect(assessed(result.entries[2])).toMatchObject({ calculator: { calculatorEligible: false } });
  });

  test("does not count an all-weather-restricted batch as criteria-met", () => {
    const { requests, context } = fixture();
    const result = completed(assessExcavationBatch(requests.map((item) => ({
      ...item, answers: { ...item.answers, "acceptable-weather": false },
    })), context));
    expect(result.summary).toEqual(summary(2, { "weather-restricted": 2 }, 0));
  });

  test.each([
    [1, 3, 33.33], [2, 3, 66.67], [1, 6, 16.67],
  ])("rounds %i criteria-met out of %i to %s percent", (passing, total, percentage) => {
    const { requests, context } = fixture(total);
    const result = completed(assessExcavationBatch(requests.map((item, index) => index < passing ? item : {
      ...item, answers: { ...item.answers, "pole-not-condemned": false },
    }), context));
    expect(result.summary).toEqual(summary(total, { "criteria-met": passing, "criteria-not-met": total - passing }, percentage));
  });

  test("returns zero percent for a non-empty all-invalid batch", () => {
    const result = completed(assessExcavationBatch([null, request("000001"), request("000001")], fixture().context));
    expect(result.summary).toEqual(summary(3, { "invalid-input": 3 }, 0));
  });

  test.each([
    [false, 2.39, "criteria-not-met"],
    [false, 2.4, "weather-restricted"],
    [false, 2.41, "weather-restricted"],
    [true, 2.39, "support-required"],
    [true, 2.4, "criteria-met"],
    [true, 2.41, "criteria-met"],
  ] as const)("preserves exact threshold with weather=%s and depth=%s", (weather, depth, outcome) => {
    const result = completed(assessExcavationBatch([{
      answers: { ...createDefaultAssessmentAnswers(), "acceptable-weather": weather },
      calculatorInput: { ...calculatorInput, poleNumber: "000001", onSiteEmbedmentDepthM: depth },
    }], fixture().context));
    expect(result.entries[0]?.outcome).toBe(outcome);
    expect(assessed(result.entries[0])).toMatchObject({ calculator: { requiredDepthBeforeExcavatingExactM: "2.4" } });
  });

  test.each([true, false])("preserves calculator failure precedence with weather=%s", (weather) => {
    const records = [
      poleRecord({ "pole-number": "AT-LIMIT", "sap-pole-length": 17 }),
      poleRecord({ "pole-number": "TOO-LONG", "sap-pole-length": 17.01 }),
      poleRecord({ "pole-number": "NO-MATCH", "sap-pole-length": 13 }),
    ];
    const context = calculatorContext(records, { timber: [pecRecord({ length: 17 })] });
    const items = ["AT-LIMIT", "TOO-LONG", "NO-MATCH", "UNKNOWN", "BAD-INPUT"].map((number) => ({
      answers: { ...createDefaultAssessmentAnswers(), "acceptable-weather": weather },
      calculatorInput: {
        ...calculatorInput,
        poleNumber: number,
        onSitePoleLengthM: number === "AT-LIMIT" || number === "BAD-INPUT" ? 17
          : number === "TOO-LONG" ? 17.01 : number === "NO-MATCH" ? 17 : null,
        onSitePoleStrengthKn: 48,
        criticality: number === "NO-MATCH" ? 2 : calculatorInput.criticality,
        onSiteEmbedmentDepthM: number === "BAD-INPUT" ? 2.401 : 2.4,
      },
    }));
    const result = completed(assessExcavationBatch(items, context));
    expect(result.entries.map((entry) => entry.outcome)).toEqual([
      weather ? "criteria-met" : "weather-restricted", "unable-to-assess", weather ? "support-required" : "unable-to-assess", "unable-to-assess", "invalid-input",
    ]);
    expect(assessed(result.entries[1])).toMatchObject({ calculator: { failure: { code: "pole-length-exceeds-limit" } } });
    expect(assessed(result.entries[2])).toMatchObject({ calculator: { failure: { code: "no-pec-match" } } });
    expect(assessed(result.entries[3])).toMatchObject({ calculator: { failure: { code: "pole-not-found" } } });
    expect(assessed(result.entries[4])).toMatchObject({ calculator: { failure: { code: "invalid-input" } } });
  });

  test("keeps each pole's material, criticality, occurrence and measured depth independent without stored-data fallbacks", () => {
    const records = [
      poleRecord({ "pole-number": "SAP", "model-pole-length": 15 }),
      poleRecord({ "pole-number": "DISC", "sap-pole-length": null, "sap-pole-asset-details-sap-ultimate-strength": null }),
      poleRecord({
        "pole-number": "MODEL", "type-material": "steel", "sap-pole-length": null,
        "sap-pole-asset-details-sap-ultimate-strength": null, "model-pole-length": 11, "neara-ultimate-strength": 32,
      }),
    ];
    const context = calculatorContext(records, {
      timber: [pecRecord(), pecRecord({ length: 15, "ultimate-tip-load": 16 }), pecRecord({ length: 15, "ultimate-tip-load": 16, criticality: 1, occurrence: "River Flats", "required-embedment-depth-sustained-pe": 2 })],
      steel: [pecRecord({ "pole-type": "Steel", length: 11, "ultimate-tip-load": 32, criticality: 2, "required-embedment-depth-sustained-pe": 1.5 })],
    });
    const items: readonly PoleAssessmentRequest[] = [
      { ...request("SAP"), calculatorInput: { ...calculatorInput, poleNumber: "SAP", onSitePoleLengthM: 15, onSitePoleStrengthKn: 16 } },
      { ...request("DISC"), calculatorInput: { ...calculatorInput, poleNumber: "DISC", onSitePoleLengthM: 15, onSitePoleStrengthKn: 16, criticality: 1, occurrence: "River Flats", onSiteEmbedmentDepthM: 2.5 } },
      { ...request("MODEL"), calculatorInput: { ...calculatorInput, poleNumber: "MODEL", onSitePoleLengthM: null, onSitePoleStrengthKn: null, criticality: 2, onSiteEmbedmentDepthM: 2.1 } },
    ];
    const result = completed(assessExcavationBatch(items, context));
    expect(result.entries.map((entry) => entry.outcome)).toEqual(["criteria-met", "support-required", "unable-to-assess"]);
    expect(assessed(result.entries[0])).toMatchObject({ calculator: { pole: { lengthSource: "on-site", strengthSource: "on-site", resolvedPoleLengthM: 15, resolvedPoleStrengthKn: 16 } } });
    expect(assessed(result.entries[1])).toMatchObject({
      calculator: { pole: { lengthSource: "on-site", strengthSource: "on-site" }, lookupKey: { criticality: 1, occurrence: "River Flats" }, embedmentMarginExactM: "-0.1" },
    });
    expect(assessed(result.entries[2])).toMatchObject({
      calculator: { failure: { code: "no-usable-pole-length" } },
    });
  });

  test("does not mutate frozen requests or shared context, or carry results across calls", () => {
    const { requests, context } = fixture();
    requests.forEach((item) => {
      Object.freeze(item.answers);
      Object.freeze(item.calculatorInput);
      Object.freeze(item);
    });
    Object.freeze(requests);
    for (const record of context.poles.values()) Object.freeze(record);
    const before = structuredClone({ requests, context });
    const first = completed(assessExcavationBatch(requests, context));
    const second = completed(assessExcavationBatch([null], context));
    expect({ requests, context }).toEqual(before);
    expect(first.summary).toEqual(summary(2, { "criteria-met": 2 }, 100));
    expect(second.summary).toEqual(summary(1, { "invalid-input": 1 }, 0));
    expect(first.summary).toEqual(summary(2, { "criteria-met": 2 }, 100));
  });
});
