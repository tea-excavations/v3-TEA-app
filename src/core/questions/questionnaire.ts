import type {
  AssessmentQuestion, QuestionAnswers, QuestionIssue, Questionnaire, QuestionnaireResult,
} from "../models/questionnaire.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonBlank(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function createQuestionnaire<const Questions extends readonly AssessmentQuestion[]>(
  definitions: Questions,
): Questionnaire<Questions[number]["id"]> {
  if (!Array.isArray(definitions) || !definitions.length) {
    throw new TypeError("A questionnaire must contain at least one question.");
  }
  const ids = new Set<string>();
  const questions = Object.freeze(Array.from(definitions, (question) => {
    if (!isRecord(question) || !nonBlank(question.id) || question.id !== question.id.trim()
      || !nonBlank(question.text) || typeof question.requiredAnswer !== "boolean"
      || typeof question.defaultAnswer !== "boolean" || !isRecord(question.failure)
      || !nonBlank(question.failure.code) || !nonBlank(question.failure.message)) {
      throw new TypeError("Each question requires an ID, text, boolean required/default answers and a failure code/message.");
    }
    if (ids.has(question.id)) throw new TypeError(`Duplicate question ID: ${question.id}.`);
    ids.add(question.id);
    return Object.freeze({
      id: question.id, text: question.text, requiredAnswer: question.requiredAnswer, defaultAnswer: question.defaultAnswer,
      failure: Object.freeze({ code: question.failure.code, message: question.failure.message }),
    });
  }));

  function evaluate(answers: unknown): QuestionnaireResult {
    if (!isRecord(answers)) {
      return { status: "blocked", issues: [{ code: "invalid-answers", message: "Provide question answers as an object of boolean selections." }] };
    }
    const issues: QuestionIssue[] = [];
    for (const question of questions) {
      if (!Object.hasOwn(answers, question.id)) {
        issues.push({ code: "missing-answer", questionId: question.id, message: "An answer is required." });
      } else if (typeof answers[question.id] !== "boolean") {
        issues.push({ code: "invalid-answer", questionId: question.id, message: "Select Yes or No using a boolean answer." });
      } else if (answers[question.id] !== question.requiredAnswer) {
        issues.push({
          code: "failed-answer", questionId: question.id,
          failureCode: question.failure.code, message: question.failure.message,
        });
      }
    }
    for (const id of Object.keys(answers).filter((id) => !ids.has(id)).sort()) {
      issues.push({ code: "unknown-question", questionId: id, message: "Unexpected question ID. Use the current questionnaire." });
    }
    return issues.length ? { status: "blocked", issues } : { status: "passed" };
  }

  return Object.freeze({
    questions,
    createDefaultAnswers: () => Object.fromEntries(questions.map((question) => [question.id, question.defaultAnswer])) as QuestionAnswers<Questions[number]["id"]>,
    evaluate,
  });
}
