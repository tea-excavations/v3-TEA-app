export interface AssessmentInput {
  poleNumber: string;
  poleLengthM: number;
  measuredEmbedmentDepthM: number;
}

export interface ValidationIssue {
  field: string;
  message: string;
}

export type AssessmentResult =
  | { status: "invalid-input"; issues: ValidationIssue[] }
  | { status: "not-assessed"; reason: "engineering-rules-not-configured" };