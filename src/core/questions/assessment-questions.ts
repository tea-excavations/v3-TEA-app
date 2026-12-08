import type { AssessmentQuestion, QuestionAnswers, QuestionnaireResult } from "../models/questionnaire.js";
import { createQuestionnaire } from "./questionnaire.js";

export const assessmentQuestionnaire = createQuestionnaire([
  {
    id: "excavation-under-two-days",
    text: "Confirm the works including the open excavation will be completed and backfilled in accordance with 508726 Backfill Notes within 2 days.",
    requiredAnswer: true, defaultAnswer: true,
    failure: { code: "excavation-duration", message: "The works, including the open excavation, must be completed and backfilled in accordance with 508726 Backfill Notes within 2 days." },
  },
  {
    id: "acceptable-weather",
    text: "Are the weather conditions acceptable (i.e. none of the following: forecast of storms, more than 2mm of rain or winds greater than 50 km/h during the works)?",
    requiredAnswer: true, defaultAnswer: true,
    failure: { code: "unacceptable-weather", message: "Works must not proceed with forecast storms, more than 2 mm of rain, or winds greater than 50 km/h during the works." },
  },
  {
    id: "excavation-depth-at-most-600mm",
    text: "Confirm excavation depth is <=600mm.",
    requiredAnswer: true, defaultAnswer: true,
    failure: { code: "excavation-depth", message: "The excavation depth must not exceed 600 mm." },
  },
  {
    id: "not-dedicated-steel-streetlight",
    text: "Confirm the pole is not a dedicated steel streetlight pole.",
    requiredAnswer: true, defaultAnswer: true,
    failure: { code: "dedicated-steel-streetlight", message: "Dedicated steel streetlight poles are not eligible for this assessment." },
  },
  {
    id: "no-significant-loads",
    text: "Confirm the pole does not have significant sustained loads, including unstayed terminations, unbalanced deviation angles greater than 10 degrees, or unstayed tee-off poles.",
    requiredAnswer: true, defaultAnswer: true,
    failure: { code: "significant-loads", message: "Poles with significant sustained loads, including unstayed terminations, unbalanced deviation angles greater than 10 degrees, or unstayed tee-off poles, are not eligible for this assessment." },
  },
  {
    id: "ground-slope-at-most-five-degrees",
    text: "Is the ground slope <= 5 degrees?",
    requiredAnswer: true, defaultAnswer: true,
    failure: { code: "ground-slope", message: "The ground slope must not exceed 5 degrees." },
  },
  {
    id: "no-unusual-pole-lean",
    text: "Confirm the pole is not leaning unusually (greater than 2 degrees).",
    requiredAnswer: true, defaultAnswer: true,
    failure: { code: "unusual-pole-lean", message: "The pole must not have an unusual lean greater than 2 degrees." },
  },
  {
    id: "stay-wire-clearance-at-least-two-metres",
    text: "Is the excavation at least 2m away from any stay wire?",
    requiredAnswer: true, defaultAnswer: true,
    failure: { code: "stay-wire-clearance", message: "The excavation must be at least 2 m away from any stay wire." },
  },
  {
    id: "no-high-water-table-compromise",
    text: "Confirm the foundation is not likely to be compromised by weak or unstable ground including presence of a high water table within the pole footing depth.",
    requiredAnswer: true, defaultAnswer: true,
    failure: { code: "high-water-table", message: "The foundation must not be likely to be compromised by weak or unstable ground, including the presence of a high water table within the pole footing depth." },
  },
  {
    id: "pole-not-condemned",
    text: "Confirm the pole does not have orange tape with black crosses around it, i.e. the pole is not condemned.",
    requiredAnswer: true, defaultAnswer: true,
    failure: { code: "condemned-pole", message: "Condemned poles, identified by orange tape with black crosses, are not eligible for this assessment." },
  },
] as const satisfies readonly AssessmentQuestion[]);

export const assessmentQuestions = assessmentQuestionnaire.questions;
export type AssessmentQuestionId = typeof assessmentQuestions[number]["id"];
export type AssessmentAnswers = QuestionAnswers<AssessmentQuestionId>;

export function createDefaultAssessmentAnswers(): AssessmentAnswers {
  return assessmentQuestionnaire.createDefaultAnswers();
}

export const evaluateAssessmentQuestions = assessmentQuestionnaire.evaluate;

export function isWeatherOnlyAssessmentFailure(
  result: QuestionnaireResult,
): result is Extract<QuestionnaireResult, { status: "blocked" }> {
  if (result.status !== "blocked" || result.issues.length !== 1) return false;
  const [issue] = result.issues;
  return issue?.code === "failed-answer"
    && issue.questionId === "acceptable-weather"
    && issue.failureCode === "unacceptable-weather";
}
