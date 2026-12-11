import type { CalculatorContext } from "../data/calculator-context.js";
import type { CalculatorResult } from "../models/calculator.js";
import type { ExcavationAssessmentResult, SupportRequirement } from "../models/excavation-assessment.js";
import type { Questionnaire } from "../models/questionnaire.js";
import {
  assessmentUnavailableMessage, calculationCriteriaConsultationMessage, screeningConsultationMessage, supportBlocksMessage,
} from "../failures.js";
import { minimumSupportBlockMassTonnes, supportBlocksForStrength } from "../data/support-blocks.js";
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
  const supportRequirement = excavationEligible ? undefined : deriveSupportRequirement(calculator);
  const message = supportRequirement ? supportBlocksMessage(supportRequirement.blocksRequired)
    : excavationEligible ? "Questionnaire and calculator criteria met. Engineering approval remains required."
    : calculator.status === "calculated" ? calculationCriteriaConsultationMessage : assessmentUnavailableMessage;
  return {
    status: "assessed", excavationEligible,
    message,
    questionnaire: screened, calculator,
    ...(supportRequirement ? { supportRequirement } : {}),
  };
}

// Support blocks apply only when the pole's own strength is known and the sole problem is a missing PEC match or too little embedment.
function deriveSupportRequirement(calculator: CalculatorResult): SupportRequirement | undefined {
  let poleStrengthKn: number | undefined;
  let reason: SupportRequirement["reason"];
  if (calculator.status === "calculated") {
    poleStrengthKn = calculator.pole.resolvedPoleStrengthKn;
    reason = "insufficient-embedment";
  } else if (calculator.failure.code === "no-pec-match") {
    poleStrengthKn = calculator.failure.lookupDiagnostics?.key.ultimateTipLoadKn
      ?? calculator.failure.poleStrengthDiagnostics?.roundedUltimateStrengthKn ?? undefined;
    reason = "no-pec-match";
  } else {
    return undefined;
  }
  const blocksRequired = poleStrengthKn === undefined ? undefined : supportBlocksForStrength(poleStrengthKn);
  if (poleStrengthKn === undefined || blocksRequired === undefined) return undefined;
  return { poleStrengthKn, blocksRequired, minimumBlockMassTonnes: minimumSupportBlockMassTonnes, reason };
}
