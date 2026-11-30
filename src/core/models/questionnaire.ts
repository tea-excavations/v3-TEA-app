export interface AssessmentQuestion<Id extends string = string> {
  readonly id: Id;
  readonly text: string;
  readonly requiredAnswer: boolean;
  readonly defaultAnswer: boolean;
  readonly failure: {
    readonly code: string;
    readonly message: string;
  };
}

export type QuestionAnswers<Id extends string = string> = Record<Id, boolean>;

export interface QuestionIssue {
  readonly code: "invalid-answers" | "missing-answer" | "invalid-answer" | "unknown-question" | "failed-answer";
  readonly message: string;
  readonly questionId?: string;
  readonly failureCode?: string;
}

export type QuestionnaireResult =
  | { readonly status: "passed" }
  | { readonly status: "blocked"; readonly issues: readonly QuestionIssue[] };

export interface Questionnaire<Id extends string = string> {
  readonly questions: readonly AssessmentQuestion<Id>[];
  createDefaultAnswers(): QuestionAnswers<Id>;
  evaluate(answers: unknown): QuestionnaireResult;
}
