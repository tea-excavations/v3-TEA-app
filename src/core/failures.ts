import type { CalculatorFailureCode, FailedCalculation } from "./models/calculator.js";

export const assessmentUnavailableMessage = "Unable to complete this assessment with the available information. Please consult Ausgrid or Mains Design.";
export const screeningConsultationMessage = "One or more screening criteria are not met. Correct any changeable condition and reassess; otherwise consult Ausgrid about support required before excavation.";
export const calculationCriteriaConsultationMessage = "The embedment criteria are not met. Consult Ausgrid to determine whether support structures are needed before excavation.";
export const poleFormulaNotSupportedMessage = "Automatic pole-strength calculation for non-timber poles without a usable pole-disc strength is not yet implemented. This can be added in a future feature; consult Ausgrid for an engineering assessment.";

export const cannotExcavateMessage = assessmentUnavailableMessage;

export function calculationFailure(code: CalculatorFailureCode, field?: string): FailedCalculation {
  return {
    status: "failed",
    calculatorEligible: false,
    failure: {
      code,
      message: code === "pole-formula-not-supported" ? poleFormulaNotSupportedMessage : assessmentUnavailableMessage,
      ...(field ? { field } : {}),
    },
  };
}