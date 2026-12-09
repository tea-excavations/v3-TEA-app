import { afterEach, describe, expect, test, vi } from "vitest";
import * as calculator from "../src/core/calculators/partial-excavation-calculator.js";
import {
  assessExcavation, assessmentUnavailableMessage, calculationCriteriaConsultationMessage, screeningConsultationMessage,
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
      status: "assessed", excavationEligible: false, message: assessmentUnavailableMessage,
      calculator: { status: "failed", failure: { code, message: code === "no-pec-match" ? "Pole length 13 (m) and strength 48 (kN) not available in PEC data." : assessmentUnavailableMessage } },
    });
  });

  test("explains a completed but unmet embedment result as an Ausgrid consultation outcome", () => {
    const result = assessExcavation(
      createDefaultAssessmentAnswers(),
      { ...calculatorInput, onSiteEmbedmentDepthM: 2.35 },
      calculatorContext(),
    );
    expect(result).toMatchObject({
      status: "assessed", excavationEligible: false, message: calculationCriteriaConsultationMessage,
      calculator: { status: "calculated", calculatorEligible: false },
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
