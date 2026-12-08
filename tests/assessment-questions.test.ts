import { describe, expect, test } from "vitest";
import {
  assessmentQuestions, createDefaultAssessmentAnswers, createQuestionnaire, evaluateAssessmentQuestions,
  type AssessmentQuestion,
} from "../src/index.js";

describe("assessment questionnaire", () => {
  test("explains examples of significant sustained loads in the question and its No message", () => {
    const question = assessmentQuestions.find(({ id }) => id === "no-significant-loads");
    expect(question).toBeDefined();
    expect(question?.text).toContain("significant sustained loads");
    expect(question?.text).toContain("unstayed terminations");
    expect(question?.text).toContain("unbalanced deviation angles greater than 10 degrees");
    expect(question?.text).toContain("unstayed tee-off poles");
    const result = evaluateAssessmentQuestions({ ...createDefaultAssessmentAnswers(), "no-significant-loads": false });
    expect(result).toMatchObject({
      status: "blocked",
      issues: [{ code: "failed-answer", questionId: "no-significant-loads", failureCode: "significant-loads" }],
    });
    if (result.status === "blocked") {
      expect(result.issues[0]?.message).toContain("significant sustained loads");
      expect(result.issues[0]?.message).toContain("unstayed tee-off poles");
    }
  });

  test("passes only when all ten supplied confirmations are Yes", () => {
    expect(evaluateAssessmentQuestions(createDefaultAssessmentAnswers())).toEqual({ status: "passed" });
    expect(evaluateAssessmentQuestions({})).toMatchObject({ status: "blocked" });
    const result = evaluateAssessmentQuestions({});
    if (result.status !== "blocked") throw new Error("Missing answers must block.");
    expect(result.issues).toHaveLength(10);
    expect(result.issues.every((issue) => issue.code === "missing-answer")).toBe(true);
  });

  test.each(assessmentQuestions)("blocks a No answer for $id with its associated failure", (question) => {
    const answers = { ...createDefaultAssessmentAnswers(), [question.id]: false };
    expect(evaluateAssessmentQuestions(answers)).toEqual({
      status: "blocked",
      issues: [{ code: "failed-answer", questionId: question.id, failureCode: question.failure.code, message: question.failure.message }],
    });
  });

  test("aggregates missing, invalid, failed and unknown answers in deterministic order", () => {
    const answers: Record<string, unknown> = createDefaultAssessmentAnswers();
    delete answers["excavation-under-two-days"];
    answers["excavation-depth-at-most-600mm"] = "yes";
    answers["no-significant-loads"] = false;
    answers["z-stale"] = true;
    answers["a-typo"] = true;
    const result = evaluateAssessmentQuestions(answers);
    if (result.status !== "blocked") throw new Error("Invalid selections must block.");
    expect(result.issues.map(({ questionId, code }) => [questionId, code])).toEqual([
      ["excavation-under-two-days", "missing-answer"],
      ["excavation-depth-at-most-600mm", "invalid-answer"],
      ["no-significant-loads", "failed-answer"],
      ["a-typo", "unknown-question"],
      ["z-stale", "unknown-question"],
    ]);
  });

  test.each([undefined, null, "true", "false", 0, 1, [], {}])("does not coerce answer %j", (value) => {
    expect(evaluateAssessmentQuestions({ ...createDefaultAssessmentAnswers(), "acceptable-weather": value })).toMatchObject({
      status: "blocked", issues: [{ code: "invalid-answer", questionId: "acceptable-weather" }],
    });
  });

  test.each([undefined, null, true, 1, "yes", []])("rejects malformed answer container %j", (value) => {
    expect(evaluateAssessmentQuestions(value)).toMatchObject({ status: "blocked", issues: [{ code: "invalid-answers" }] });
  });

  test("does not accept inherited answers", () => {
    const answers = createDefaultAssessmentAnswers();
    Object.setPrototypeOf(answers, { "acceptable-weather": true });
    Reflect.deleteProperty(answers, "acceptable-weather");
    expect(evaluateAssessmentQuestions(answers)).toMatchObject({
      status: "blocked", issues: [{ code: "missing-answer", questionId: "acceptable-weather" }],
    });
  });

  test("returns fresh defaults without mutating the question policy", () => {
    const changed = createDefaultAssessmentAnswers();
    changed["pole-not-condemned"] = false;
    expect(evaluateAssessmentQuestions(changed).status).toBe("blocked");
    expect(evaluateAssessmentQuestions(createDefaultAssessmentAnswers()).status).toBe("passed");
    expect(Reflect.set(assessmentQuestions[0]!.failure, "message", "changed")).toBe(false);
    expect(Reflect.set(assessmentQuestions[0]!, "requiredAnswer", false)).toBe(false);
    expect(assessmentQuestions[0]!.failure.message).toBe("The works, including the open excavation, must be completed and backfilled in accordance with 508726 Backfill Notes within 2 days.");
  });
});

const customQuestion: AssessmentQuestion = {
  id: "custom", text: "Custom confirmation?", requiredAnswer: false, defaultAnswer: true,
  failure: { code: "custom-failure", message: "Custom refusal." },
};

describe("questionnaire extensibility", () => {
  test("supports added/removed questions, alternate pass answers and edited messages without evaluator changes", () => {
    const added = createQuestionnaire([...assessmentQuestions, customQuestion]);
    const answers = { ...createDefaultAssessmentAnswers(), custom: false };
    expect(added.evaluate(answers)).toEqual({ status: "passed" });
    expect(added.evaluate({ ...answers, custom: true })).toMatchObject({
      status: "blocked", issues: [{ failureCode: "custom-failure", message: "Custom refusal." }],
    });
    const replaced = createQuestionnaire([{ ...customQuestion, failure: { code: "updated", message: "Updated refusal." } }]);
    expect(replaced.evaluate({ custom: true })).toMatchObject({ status: "blocked", issues: [{ failureCode: "updated", message: "Updated refusal." }] });
    expect(replaced.evaluate({ custom: false })).toEqual({ status: "passed" });
    expect(replaced.evaluate(answers).status).toBe("blocked");
  });

  test("snapshots caller configuration so later changes cannot bypass screening", () => {
    const question = { ...customQuestion, failure: { ...customQuestion.failure } };
    const definitions = [question];
    const questionnaire = createQuestionnaire(definitions);
    question.requiredAnswer = true;
    question.failure.message = "Changed";
    definitions.length = 0;
    expect(questionnaire.evaluate({ custom: true })).toMatchObject({
      status: "blocked", issues: [{ message: "Custom refusal." }],
    });
    expect(Reflect.set(questionnaire.questions, "length", 0)).toBe(false);
  });

  test.each([
    [], [customQuestion, customQuestion], [{ ...customQuestion, id: "" }], [{ ...customQuestion, id: " custom " }],
    [{ ...customQuestion, text: " " }], [{ ...customQuestion, requiredAnswer: "true" }],
    [{ ...customQuestion, defaultAnswer: undefined }], [{ ...customQuestion, failure: { code: "", message: "Reason" } }],
    [{ ...customQuestion, failure: { code: "reason", message: "" } }], [null], new Array(1), null,
  ])("rejects invalid configuration %j explicitly", (definitions) => {
    // @ts-expect-error Invalid configuration is deliberately supplied at runtime.
    expect(() => createQuestionnaire(definitions)).toThrow(TypeError);
  });
});
