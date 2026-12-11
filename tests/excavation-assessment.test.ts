import { afterEach, describe, expect, test, vi } from "vitest";
import * as calculator from "../src/core/calculators/partial-excavation-calculator.js";
import {
  assessExcavation, assessmentUnavailableMessage, calculationFailure, screeningConsultationMessage, supportBlocksMessage,
  createDefaultAssessmentAnswers, createQuestionnaire,
} from "../src/index.js";
import { calculatorContext, calculatorInput, pecRecord, poleRecord } from "./fixtures/calculator.js";

afterEach(() => vi.restoreAllMocks());

describe("gated excavation assessment", () => {
  test("never invokes the calculator when a non-weather answer blocks, even for malformed calculator input", () => {
    const calculate = vi.spyOn(calculator, "assessPartialExcavation");
    const result = assessExcavation({ ...createDefaultAssessmentAnswers(), "pole-not-condemned": false }, null, calculatorContext());
    expect(result).toMatchObject({
      status: "questionnaire-blocked", excavationEligible: false, message: screeningConsultationMessage,
      questionnaire: { status: "blocked", issues: [{ failureCode: "condemned-pole" }] },
    });
    expect(result).not.toHaveProperty("calculator");
    expect(calculate).not.toHaveBeenCalled();
  });

  test("does not invoke the calculator with missing answers", () => {
    const calculate = vi.spyOn(calculator, "assessPartialExcavation");
    expect(assessExcavation({}, calculatorInput, calculatorContext()).excavationEligible).toBe(false);
    expect(calculate).not.toHaveBeenCalled();
  });

  test("runs the calculator when weather is the only failed screening answer", () => {
    const calculate = vi.spyOn(calculator, "assessPartialExcavation");
    const answers = { ...createDefaultAssessmentAnswers(), "acceptable-weather": false };
    const result = assessExcavation(answers, calculatorInput, calculatorContext());
    expect(result).toMatchObject({
      status: "weather-restricted",
      excavationEligible: false,
      questionnaire: { status: "blocked", issues: [{ questionId: "acceptable-weather", failureCode: "unacceptable-weather" }] },
      calculator: { status: "calculated", calculatorEligible: true },
    });
    expect(calculate).toHaveBeenCalledOnce();
  });

  test("retains a failed embedment result when weather is the only screening failure", () => {
    const answers = { ...createDefaultAssessmentAnswers(), "acceptable-weather": false };
    const result = assessExcavation(answers, { ...calculatorInput, onSiteEmbedmentDepthM: 2.35 }, calculatorContext());
    expect(result).toMatchObject({
      status: "weather-restricted",
      calculator: { status: "calculated", calculatorEligible: false },
    });
  });

  test("retains calculator failure when weather is the only screening failure", () => {
    const answers = { ...createDefaultAssessmentAnswers(), "acceptable-weather": false };
    const context = calculatorContext([poleRecord({ "sap-pole-length": 13 })], {
      timber: [pecRecord({ length: 13, criticality: 2 })],
    });
    const result = assessExcavation(answers, { ...calculatorInput, onSitePoleLengthM: 13 }, context);
    expect(result).toMatchObject({
      status: "weather-restricted",
      calculator: { status: "failed", failure: { code: "no-pec-match" } },
    });
  });

  test("does not apply the weather exception when another answer is missing or unknown", () => {
    const calculate = vi.spyOn(calculator, "assessPartialExcavation");
    const answers: Record<string, boolean> = { ...createDefaultAssessmentAnswers(), "acceptable-weather": false };
    delete answers["pole-not-condemned"];
    answers.obsolete = true;
    const result = assessExcavation(answers, calculatorInput, calculatorContext());
    expect(result).toMatchObject({ status: "questionnaire-blocked", questionnaire: { status: "blocked" } });
    expect(calculate).not.toHaveBeenCalled();
  });

  test.each([[2.35, false], [2.4, true], [2.45, true]])("requires questionnaire and calculator pass at depth %s", (depth, eligible) => {
    const context = calculatorContext();
    const input = { ...calculatorInput, onSiteEmbedmentDepthM: depth };
    const original = calculator.assessPartialExcavation(input, context);
    expect(assessExcavation(createDefaultAssessmentAnswers(), input, context)).toMatchObject({
      status: "assessed", excavationEligible: eligible, questionnaire: { status: "passed" }, calculator: original,
    });
  });

  test.each(["invalid-input", "no-pec-match"])("preserves calculator failure %s after questionnaire passes", (code) => {
    const context = code === "no-pec-match"
      ? calculatorContext([poleRecord({ "sap-pole-length": 13 })], { timber: [pecRecord({ length: 13, criticality: 2 })] })
      : calculatorContext();
    const input = code === "invalid-input" ? null : { ...calculatorInput, onSitePoleLengthM: 13 };
    const result = assessExcavation(createDefaultAssessmentAnswers(), input, context);
    expect(result).toMatchObject({
      status: "assessed", excavationEligible: false,
      message: code === "no-pec-match" ? supportBlocksMessage(2) : assessmentUnavailableMessage,
      calculator: { status: "failed", failure: { code, message: code === "no-pec-match" ? "Pole length 13 (m) and strength 48 (kN) not available in PEC data." : assessmentUnavailableMessage } },
    });
  });

  test("explains a completed but unmet embedment result as a support requirement", () => {
    const result = assessExcavation(
      createDefaultAssessmentAnswers(),
      { ...calculatorInput, onSiteEmbedmentDepthM: 2.35 },
      calculatorContext(),
    );
    expect(result).toMatchObject({
      status: "assessed", excavationEligible: false, message: supportBlocksMessage(2),
      calculator: { status: "calculated", calculatorEligible: false },
      supportRequirement: { reason: "insufficient-embedment" },
    });
  });

  test("uses the same orchestration for a configured question set", () => {
    const questionnaire = createQuestionnaire([{
      id: "custom", text: "Custom condition?", requiredAnswer: false, defaultAnswer: false,
      failure: { code: "custom-block", message: "Custom condition blocks excavation." },
    }]);
    const context = calculatorContext();
    expect(assessExcavation({ custom: false }, calculatorInput, context, questionnaire).excavationEligible).toBe(true);
    expect(assessExcavation({ custom: true }, calculatorInput, context, questionnaire)).toMatchObject({
      status: "questionnaire-blocked", excavationEligible: false, questionnaire: { issues: [{ failureCode: "custom-block" }] },
    });
  });
});

describe("support blocks", () => {
  const answers = createDefaultAssessmentAnswers();
  const noMatchContext = (strengthKn: number) => calculatorContext([poleRecord()], {
    timber: [pecRecord({ length: 12, "ultimate-tip-load": strengthKn, criticality: 2 })],
  });

  test.each([[24, 1], [32, 2], [48, 2], [64, 3], [80, 4], [100, 5]])("a %s kN pole with no PEC match needs %s block(s)", (strengthKn, blocks) => {
    const result = assessExcavation(answers, { ...calculatorInput, onSitePoleStrengthKn: strengthKn }, noMatchContext(strengthKn));
    expect(result).toMatchObject({
      status: "assessed", excavationEligible: false, message: supportBlocksMessage(blocks),
      calculator: { status: "failed", failure: { code: "no-pec-match" } },
      supportRequirement: { poleStrengthKn: strengthKn, blocksRequired: blocks, minimumBlockMassTonnes: 2, reason: "no-pec-match" },
    });
  });

  test("words the message for one block and for several", () => {
    expect(supportBlocksMessage(1)).toBe("The pole must be supported with 1 block greater than 2 tonnes before excavation. Engineering approval remains required.");
    expect(supportBlocksMessage(2)).toBe("The pole must be supported with 2 blocks greater than 2 tonnes before excavation. Engineering approval remains required.");
  });

  test("a pole with too little embedment needs blocks for its own strength", () => {
    const result = assessExcavation(answers, { ...calculatorInput, onSiteEmbedmentDepthM: 2.35 }, calculatorContext());
    expect(result).toMatchObject({
      excavationEligible: false, message: supportBlocksMessage(2),
      supportRequirement: { poleStrengthKn: 48, blocksRequired: 2, reason: "insufficient-embedment" },
    });
  });

  test("uses the pole's own strength, not the larger PEC pole it was stepped up to", () => {
    const result = assessExcavation(answers, { ...calculatorInput, onSitePoleStrengthKn: 24, onSiteEmbedmentDepthM: 2 }, calculatorContext());
    expect(result).toMatchObject({
      calculator: { status: "calculated", calculatorEligible: false, lookupKey: { ultimateTipLoadKn: 48 }, requestedLookup: { ultimateTipLoadKn: 24 } },
      supportRequirement: { poleStrengthKn: 24, blocksRequired: 1, reason: "insufficient-embedment" },
      message: supportBlocksMessage(1),
    });
  });

  test("rounds a strength between table rows up and treats a weaker pole as one block", () => {
    expect(assessExcavation(answers, { ...calculatorInput, onSitePoleStrengthKn: 40 }, noMatchContext(40))).toMatchObject({
      supportRequirement: { poleStrengthKn: 40, blocksRequired: 2 },
    });
    expect(assessExcavation(answers, { ...calculatorInput, onSitePoleStrengthKn: 16 }, noMatchContext(16))).toMatchObject({
      supportRequirement: { poleStrengthKn: 16, blocksRequired: 1 },
    });
  });

  test("gives no block count above the table and keeps the current message", () => {
    const result = assessExcavation(answers, { ...calculatorInput, onSitePoleStrengthKn: 140 }, noMatchContext(140));
    expect(result).toMatchObject({ message: assessmentUnavailableMessage, calculator: { failure: { code: "no-pec-match" } } });
    expect(result).not.toHaveProperty("supportRequirement");
  });

  test("never adds a support requirement for a passing, blocked, weather-restricted or other failed result", () => {
    const withoutSupport = (result: object) => expect(result).not.toHaveProperty("supportRequirement");
    withoutSupport(assessExcavation(answers, calculatorInput, calculatorContext()));
    withoutSupport(assessExcavation({ ...answers, "pole-not-condemned": false }, calculatorInput, noMatchContext(48)));
    withoutSupport(assessExcavation({ ...answers, "acceptable-weather": false }, { ...calculatorInput, onSiteEmbedmentDepthM: 2.35 }, calculatorContext()));
    withoutSupport(assessExcavation({ ...answers, "acceptable-weather": false }, calculatorInput, noMatchContext(48)));
    withoutSupport(assessExcavation(answers, { ...calculatorInput, onSitePoleStrengthKn: 64 }, calculatorContext()));
    withoutSupport(assessExcavation(answers, null, calculatorContext()));
    withoutSupport(assessExcavation(answers, calculatorInput, calculatorContext([poleRecord({ "soil-type": "zz" })])));
    const conflicting = calculatorContext([poleRecord()], { timber: [pecRecord(), pecRecord({ "required-embedment-depth-sustained-pe": 3 })] });
    withoutSupport(assessExcavation(answers, calculatorInput, conflicting));
  });

  test("uses the strength carried by a pole measurement failure", () => {
    const failure = calculationFailure("no-pec-match", undefined, "Pole length 12 (m) and strength 32 (kN) not available in PEC data.");
    const measurementFailure = {
      ...failure,
      failure: { ...failure.failure, poleStrengthDiagnostics: { calculatedUltimateStrengthKn: 30, roundedUltimateStrengthKn: 32, minimumAvailableStrengthKn: 16 } },
    };
    expect(assessExcavation(answers, undefined, calculatorContext(), undefined, measurementFailure)).toMatchObject({
      excavationEligible: false, message: supportBlocksMessage(2),
      supportRequirement: { poleStrengthKn: 32, blocksRequired: 2, reason: "no-pec-match" },
    });
    expect(assessExcavation(answers, undefined, calculatorContext(), undefined, failure)).not.toHaveProperty("supportRequirement");
  });
});
