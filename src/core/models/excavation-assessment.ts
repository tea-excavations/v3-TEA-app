import type { CalculatorResult } from "./calculator.js";
import type { QuestionnaireResult } from "./questionnaire.js";

export type ExcavationAssessmentResult =
  | {
    readonly status: "questionnaire-blocked";
    readonly excavationEligible: false;
    readonly message: string;
    readonly questionnaire: Extract<QuestionnaireResult, { status: "blocked" }>;
  }
  | {
    readonly status: "weather-restricted";
    readonly excavationEligible: false;
    readonly message: string;
    readonly questionnaire: Extract<QuestionnaireResult, { status: "blocked" }>;
    readonly calculator: CalculatorResult;
  }
  | {
    readonly status: "assessed";
    readonly excavationEligible: boolean;
    readonly message: string;
    readonly questionnaire: Extract<QuestionnaireResult, { status: "passed" }>;
    readonly calculator: CalculatorResult;
  };
