import type { CalculatorContext } from "../data/calculator-context.js";
import type { CalculatorResult } from "../models/calculator.js";
import type { ExcavationAssessmentResult } from "../models/excavation-assessment.js";
import type { Questionnaire } from "../models/questionnaire.js";
import {
  assessmentUnavailableMessage, calculationCriteriaConsultationMessage, screeningConsultationMessage,
} from "../failures.js";
import { assessmentQuestionnaire, isWeatherOnlyAssessmentFailure } from "../questions/assessment-questions.js";
import { assessPartialExcavation } from "./partial-excavation-calculator.js";

export function assessExcavation(
  answers: unknown, calculatorInput: unknown, context: CalculatorContext,
  questionnaire: Questionnaire = assessmentQuestionnaire,
  calculatorOverride?: CalculatorResult,
): ExcavationAssessmentResult {
  const screened = questionnaire.evaluate(answers);
  if (screened.status === "blocked") {
    if (questionnaire !== assessmentQuestionnaire || !isWeatherOnlyAssessmentFailure(screened)) {
      const hasFailedAnswer = screened.issues.some((issue) => issue.code === "failed-answer");
      return {
        status: "questionnaire-blocked", excavationEligible: false,
        message: hasFailedAnswer ? screeningConsultationMessage : assessmentUnavailableMessage,
        questionnaire: screened,
      };
    }
    return {
      status: "weather-restricted", excavationEligible: false,
      message: "Weather conditions must be suitable before work begins.",
      questionnaire: screened, calculator: calculatorOverride ?? assessPartialExcavation(calculatorInput, context),
    };
  }
  const calculator = calculatorOverride ?? assessPartialExcavation(calculatorInput, context);
  const excavationEligible = calculator.status === "calculated" && calculator.calculatorEligible;
  const message = excavationEligible ? "Questionnaire and calculator criteria met. Engineering approval remains required."
    : calculator.status === "calculated" ? calculationCriteriaConsultationMessage : assessmentUnavailableMessage;
  return {
    status: "assessed", excavationEligible,
    message,
    questionnaire: screened, calculator,
  };
}
