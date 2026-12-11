import { calculatorPolicy, type CalculatorFailureCode, type FailedCalculation } from "./models/calculator.js";
import { minimumSupportBlockMassTonnes } from "./data/support-blocks.js";

export const assessmentUnavailableMessage = "Unable to complete this assessment with the available information. Consult Ausgrid or Mains Design.";
export const screeningConsultationMessage = "One or more screening criteria are not met. Correct any changeable condition and reassess; otherwise consult Ausgrid about support required before excavation.";
export const calculationCriteriaConsultationMessage = "The embedment criteria are not met. Consult Ausgrid to determine whether support structures are needed before excavation.";
export const poleFormulaNotSupportedMessage = "Automatic pole-strength calculation for non-timber poles without a usable pole-disc strength is not yet implemented. This can be added in a future feature; consult Ausgrid for an engineering assessment.";

const unsupportedExcavationAdvice = "can not be assessed with the TEA tool. Please download and send to Ausgrid for assistance on unsupported excavation.";

export const poleOutOfScopeMessage = `Pole out of scope. Poles >${calculatorPolicy.maximumPoleLengthM}m ${unsupportedExcavationAdvice}`;

export function poleStrengthOutOfScopeMessage(maximumStrengthKn: number): string {
  return `Pole out of scope. Poles >${maximumStrengthKn}kN ${unsupportedExcavationAdvice}`;
}

export function pecCombinationUnavailableMessage(lengthM: number, strengthKn: number): string {
  return `Pole length ${lengthM} (m) and strength ${strengthKn} (kN) not available in PEC data.`;
}

export const cannotExcavateMessage = assessmentUnavailableMessage;

export function supportBlocksMessage(blocks: number): string {
  return `The pole must be supported with ${blocks} ${blocks === 1 ? "block" : "blocks"} greater than ${minimumSupportBlockMassTonnes} tonnes before excavation. Engineering approval remains required.`;
}

export function calculationFailure(code: CalculatorFailureCode, field?: string, message?: string): FailedCalculation {
  return {
    status: "failed",
    calculatorEligible: false,
    failure: {
      code,
      message: message ?? (code === "pole-formula-not-supported" ? poleFormulaNotSupportedMessage
        : code === "pole-out-of-scope" || code === "pole-length-exceeds-limit" ? poleOutOfScopeMessage : assessmentUnavailableMessage),
      ...(field ? { field } : {}),
    },
  };
}