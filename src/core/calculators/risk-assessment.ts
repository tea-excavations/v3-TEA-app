import type { AssessmentInput, AssessmentResult } from "../models/assessment.js";
import { validateAssessmentInput } from "../validation.js";

export function assessRisk(input: AssessmentInput): AssessmentResult {
  const issues = validateAssessmentInput(input);
  if (issues.length) return { status: "invalid-input", issues };
  return { status: "not-assessed", reason: "engineering-rules-not-configured" };
}