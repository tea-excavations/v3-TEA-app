import {
  assessmentQuestions, assessExcavationBatch, batchAssessmentPolicy, createDefaultAssessmentAnswers,
  derivePoleMeasurements, findPole, validateCalculatorInput,
  type AssessmentAnswers, type AssessmentQuestionId, type BatchAssessmentResult, type CalculatorContext,
  type PoleMeasurementResult, type PoleSpeciesLookup,
} from "../index.js";
import {
  calculatorInputFromMeasurements, createDefaultFormValues, poleMeasurementInputCandidate, type FormValues,
} from "./assessment-form.js";

export type SharedQuestion = { readonly kind: "all-meet" } | { readonly kind: "exceptions"; readonly poleIds: readonly string[] };
export interface PoleDraft {
  readonly id: string;
  readonly poleNumber: string;
  readonly values: Readonly<FormValues>;
}
export interface BatchDraft {
  readonly rows: readonly PoleDraft[];
  readonly questions: Readonly<Record<AssessmentQuestionId, SharedQuestion>>;
  readonly confirmed: boolean;
  readonly nextRowId: number;
}

export const batchQuestionText: Readonly<Record<AssessmentQuestionId, string>> = {
  "excavation-under-two-days": "Confirm the works including the open excavation will be completed and backfilled in accordance with 508726 Backfill Notes within 2 days.",
  "acceptable-weather": "Are the weather conditions acceptable (i.e. none of the following: forecast of storms, more than 2mm of rain or winds greater than 50 km/h during the works)?",
  "excavation-depth-at-most-600mm": "Confirm excavation depth is <=600mm.",
  "not-dedicated-steel-streetlight": "Confirm the pole is not a dedicated steel streetlight pole.",
  "no-significant-loads": "Confirm the pole does not have significant sustained loads, including unstayed terminations, unbalanced deviation angles greater than 10 degrees, or unstayed tee-off poles.",
  "ground-slope-at-most-five-degrees": "Is the ground slope <= 5 degrees?",
  "no-unusual-pole-lean": "Confirm the pole is not leaning unusually (greater than 2 degrees).",
  "stay-wire-clearance-at-least-two-metres": "Is the excavation at least 2m away from any stay wire?",
  "no-high-water-table-compromise": "Confirm the foundation is not likely to be compromised by weak or unstable ground including presence of a high water table within the pole footing depth.",
  "pole-not-condemned": "Confirm the pole does not have orange tape with black crosses around it, i.e. the pole is not condemned.",
};

export interface QuestionHelpItem {
  readonly term?: string;
  readonly text: string;
}

export interface QuestionHelp {
  readonly heading?: string;
  readonly list?: readonly QuestionHelpItem[];
  readonly text?: string;
  readonly image?: { readonly src: string; readonly alt: string };
}

export const batchQuestionHelp: Partial<Readonly<Record<AssessmentQuestionId, QuestionHelp>>> = {
  "no-significant-loads": {
    list: [
      { term: "Sustained loads:", text: "such as large deviation angles, terminations, tee-offs, stay poles or where construction loads should be considered for strategic stringing locations;" },
      { term: "Eccentric loads:", text: "where load acting on the pole is offset from the centroid of the pole, e.g. transformers, regulators and reclosers;" },
      { term: "Possible Clearance Compromise:", text: "where any pole movement could compromise the clearances of the following: water crossings, railways, RMS roads, easements/encroachments/buildings and unattached crossings or highly populated/frequented areas, or where aesthetic / visually sensitive considerations are required." },
    ],
  },
  "pole-not-condemned": {
    heading: "Condemned Pole Example",
    text: "Example of condemned pole, can also be orange tape with black crosses.",
    image: { src: "./images/condemned-pole.jpg", alt: "Pole with an orange tape band marked with black crosses, indicating a condemned pole" },
  },
};

export function createBatchDraft(): BatchDraft {
  return {
    rows: [], confirmed: false, nextRowId: 1,
    questions: {
      "excavation-under-two-days": { kind: "all-meet" },
      "acceptable-weather": { kind: "all-meet" },
      "excavation-depth-at-most-600mm": { kind: "all-meet" },
      "not-dedicated-steel-streetlight": { kind: "all-meet" },
      "no-significant-loads": { kind: "all-meet" },
      "ground-slope-at-most-five-degrees": { kind: "all-meet" },
      "no-unusual-pole-lean": { kind: "all-meet" },
      "stay-wire-clearance-at-least-two-metres": { kind: "all-meet" },
      "no-high-water-table-compromise": { kind: "all-meet" },
      "pole-not-condemned": { kind: "all-meet" },
    },
  };
}

export function addPoleDraft(draft: BatchDraft, value: string, occurrences: readonly string[]): { status: "ok"; draft: BatchDraft } | { status: "error"; message: string } {
  const poleNumber = value.trim();
  if (!poleNumber) return { status: "error", message: "Find and select a pole before adding it." };
  if (draft.rows.some((row) => row.poleNumber === poleNumber)) return { status: "error", message: `Pole ${poleNumber} is already in the register.` };
  if (draft.rows.length >= batchAssessmentPolicy.maximumPoles) return { status: "error", message: `A report can contain at most ${batchAssessmentPolicy.maximumPoles} poles.` };
  const row: PoleDraft = {
    id: `row-${draft.nextRowId}`, poleNumber,
    values: createDefaultFormValues(poleNumber, occurrences),
  };
  return { status: "ok", draft: { ...draft, rows: [...draft.rows, row], nextRowId: draft.nextRowId + 1, confirmed: false } };
}

export function removePoleDraft(draft: BatchDraft, id: string): BatchDraft {
  if (!draft.rows.some((row) => row.id === id)) throw new Error("Cannot remove an unregistered pole.");
  let updated = { ...draft, rows: draft.rows.filter((row) => row.id !== id), confirmed: false };
  for (const question of assessmentQuestions) {
    const answer = updated.questions[question.id];
    if (answer.kind === "exceptions" && answer.poleIds.includes(id)) {
      const poleIds = answer.poleIds.filter((poleId) => poleId !== id);
      updated = { ...updated, questions: { ...updated.questions, [question.id]: poleIds.length ? { kind: "exceptions", poleIds } : { kind: "all-meet" } } };
    }
  }
  return updated;
}

export function setQuestionAnswer(draft: BatchDraft, id: AssessmentQuestionId, yes: boolean): BatchDraft {
  const current = draft.questions[id];
  const answer: SharedQuestion = yes ? { kind: "all-meet" }
    : current.kind === "exceptions" ? current : { kind: "exceptions", poleIds: [] };
  return { ...draft, questions: { ...draft.questions, [id]: answer }, confirmed: false };
}

export function setQuestionException(draft: BatchDraft, id: AssessmentQuestionId, rowId: string, checked: boolean): BatchDraft {
  if (!draft.rows.some((row) => row.id === rowId)) throw new Error("Exceptions must refer to a registered pole.");
  const current = draft.questions[id];
  const previous = current.kind === "exceptions" ? current.poleIds : [];
  const poleIds = checked ? [...new Set([...previous, rowId])] : previous.filter((value) => value !== rowId);
  return {
    ...draft, confirmed: false,
    questions: { ...draft.questions, [id]: poleIds.length ? { kind: "exceptions", poleIds } : { kind: "all-meet" } },
  };
}

function questionnaireIssue(draft: BatchDraft): { questionId: AssessmentQuestionId; message: string } | null {
  const ids = new Set(draft.rows.map((row) => row.id));
  for (const question of assessmentQuestions) {
    const answer = draft.questions[question.id];
    if (answer.kind !== "exceptions") continue;
    if (!answer.poleIds.length) return { questionId: question.id, message: "Select at least one pole that does not meet this condition, or choose Yes." };
    if (answer.poleIds.some((id) => !ids.has(id))) return { questionId: question.id, message: "An exception refers to a pole no longer in the register. Review this question." };
  }
  return null;
}

export function derivePoleAnswers(draft: BatchDraft, rowId: string): AssessmentAnswers {
  const issue = questionnaireIssue(draft);
  if (issue) throw new Error(issue.message);
  if (!draft.rows.some((row) => row.id === rowId)) throw new Error("Cannot derive answers for an unregistered pole.");
  const answers = createDefaultAssessmentAnswers();
  for (const question of assessmentQuestions) {
    const shared = draft.questions[question.id];
    answers[question.id] = shared.kind === "all-meet" || !shared.poleIds.includes(rowId);
  }
  return answers;
}

export interface PoleSnapshot extends PoleDraft {
  readonly answers: Readonly<AssessmentAnswers>;
  readonly measurements: PoleMeasurementResult | null;
}
export type BatchFormOutcome =
  | { status: "error"; message: string; target: "register" | "question" | "confirmation"; questionId?: AssessmentQuestionId }
  | { status: "result"; result: BatchAssessmentResult; snapshots: readonly PoleSnapshot[] };

export function assessBatchForm(draft: BatchDraft, context: CalculatorContext, speciesLookup: PoleSpeciesLookup): BatchFormOutcome {
  if (!draft.rows.length) return { status: "error", message: "Add at least one pole to the register.", target: "register" };
  const issue = questionnaireIssue(draft);
  if (issue) return { status: "error", ...issue, target: "question" };
  if (!draft.confirmed) return { status: "error", message: "Confirm that you have reviewed all ten criteria and exception selections for every pole in the report.", target: "confirmation" };
  const rowsWithAnswers = draft.rows.map((row) => ({
    ...row, values: { ...row.values }, answers: derivePoleAnswers(draft, row.id),
  }));
  const measurementsByRow = new Map<string, PoleMeasurementResult>();
  const requests = rowsWithAnswers.map((row) => {
    const record = findPole(context.poles, row.poleNumber);
    if (!record) throw new Error(`Registered pole ${row.poleNumber} is missing from the loaded data.`);
    const material = record["type-material"] ?? "";
    const measurements = derivePoleMeasurements(poleMeasurementInputCandidate(row.values, material), context, speciesLookup);
    if (measurements.status === "failed") {
      return { answers: row.answers, poleNumber: row.poleNumber, measurementFailure: measurements };
    }
    const candidate = calculatorInputFromMeasurements(row.values, row.poleNumber, measurements.value);
    const validated = validateCalculatorInput(candidate);
    if (validated.status === "failed") {
      return { answers: row.answers, poleNumber: row.poleNumber, measurementFailure: validated };
    }
    measurementsByRow.set(row.id, measurements.value);
    return { answers: row.answers, calculatorInput: validated.value };
  });
  const snapshots: PoleSnapshot[] = rowsWithAnswers.map((row) => ({
    ...row, measurements: measurementsByRow.get(row.id) ?? null,
  }));
  return { status: "result", result: assessExcavationBatch(requests, context), snapshots };
}
