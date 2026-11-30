import {
  assessmentQuestions, batchAssessmentPolicy, criticalityOptions, createDefaultAssessmentAnswers,
  type AssessmentAnswers, type AssessmentQuestionId,
} from "../index.js";
import { availableOccurrenceOptions, type FormValues } from "./assessment-form.js";
import { createBatchDraft, type AssessmentMode, type BatchDraft, type PoleDraft, type SharedQuestion } from "./batch-form.js";

/* Saved drafts deliberately exclude the review declaration, results and contact details. */
export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type MeasurementValues = Omit<FormValues, "poleNumber">;
export interface SingleDraft {
  readonly selectedPole: string | null;
  readonly poleNumberText: string;
  readonly values: MeasurementValues;
  readonly answers: AssessmentAnswers;
}
export interface AvailableValues {
  readonly lengthsM: readonly number[];
  readonly strengthsKn: readonly number[];
  readonly occurrences: readonly string[];
  readonly speciesKeys: readonly string[];
}

const version = 1;
const maximumTextLength = 64;
const keys = {
  mode: "excavation-assessment:mode",
  single: "excavation-assessment:single-draft",
  multiple: "excavation-assessment:multiple-draft",
} as const;
const textFields = [
  "tipHeightAboveGroundM", "poleDiscLengthM", "poleDiscStrengthKn", "circumferenceMm",
  "speciesKey", "occurrence", "criticality",
] as const satisfies readonly (keyof MeasurementValues)[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function isText(value: unknown): value is string {
  return typeof value === "string" && value.length <= maximumTextLength;
}

function parseValues(value: unknown): MeasurementValues | null {
  if (!isRecord(value) || typeof value.poleDiscPresent !== "boolean") return null;
  const parsed: Record<string, unknown> = { poleDiscPresent: value.poleDiscPresent };
  for (const field of textFields) {
    if (!isText(value[field])) return null;
    parsed[field] = value[field];
  }
  return parsed as unknown as MeasurementValues;
}

function parseAnswers(value: unknown): AssessmentAnswers | null {
  if (!isRecord(value)) return null;
  const answers = createDefaultAssessmentAnswers();
  for (const question of assessmentQuestions) {
    const answer = value[question.id];
    if (typeof answer !== "boolean") return null;
    answers[question.id] = answer;
  }
  return answers;
}

function parseSingle(value: unknown): SingleDraft | null {
  if (!isRecord(value)) return null;
  const { selectedPole, poleNumberText } = value;
  if (selectedPole !== null && !isText(selectedPole)) return null;
  if (!isText(poleNumberText)) return null;
  const values = parseValues(value.values);
  const answers = parseAnswers(value.answers);
  return values && answers ? { selectedPole, poleNumberText, values, answers } : null;
}

function parseQuestion(value: unknown, rowIds: ReadonlySet<string>): SharedQuestion | null {
  if (!isRecord(value)) return null;
  if (value.kind === "all-meet") return { kind: "all-meet" };
  if (value.kind !== "exceptions" || !Array.isArray(value.poleIds)) return null;
  const poleIds = value.poleIds.filter((id): id is string => typeof id === "string" && rowIds.has(id));
  return poleIds.length ? { kind: "exceptions", poleIds: [...new Set(poleIds)] } : { kind: "all-meet" };
}

function nextRowIdFor(rows: readonly PoleDraft[], saved: number): number {
  const highest = rows.reduce((maximum, row) => Math.max(maximum, Number(row.id.slice(4)) || 0), 0);
  return Math.max(saved, highest + 1);
}

function parseMultiple(value: unknown): BatchDraft | null {
  if (!isRecord(value) || !Array.isArray(value.rows) || !isRecord(value.questions)) return null;
  if (value.rows.length > batchAssessmentPolicy.maximumPoles) return null;
  const rows: PoleDraft[] = [];
  for (const row of value.rows) {
    if (!isRecord(row) || !isText(row.id) || !/^row-\d+$/.test(row.id) || !isText(row.poleNumber) || !row.poleNumber.trim()) return null;
    if (rows.some((existing) => existing.id === row.id || existing.poleNumber === row.poleNumber)) return null;
    const values = parseValues(row.values);
    if (!values) return null;
    rows.push({ id: row.id, poleNumber: row.poleNumber, values: { ...values, poleNumber: row.poleNumber } });
  }
  const rowIds = new Set(rows.map((row) => row.id));
  const questions = { ...createBatchDraft().questions };
  for (const question of assessmentQuestions) {
    const parsed = parseQuestion(value.questions[question.id], rowIds);
    if (!parsed) return null;
    questions[question.id] = parsed;
  }
  const savedNext = typeof value.nextRowId === "number" && Number.isSafeInteger(value.nextRowId) ? value.nextRowId : 1;
  return { rows, questions, confirmed: false, nextRowId: nextRowIdFor(rows, savedNext) };
}

export function createDraftStore(storage: DraftStorage | null) {
  function read(key: string): unknown {
    try {
      const text = storage?.getItem(key);
      if (!text) return null;
      const parsed: unknown = JSON.parse(text);
      return isRecord(parsed) && parsed.version === version ? parsed.draft : null;
    } catch {
      return null;
    }
  }
  function write(key: string, draft: unknown): void {
    try { storage?.setItem(key, JSON.stringify({ version, draft })); } catch { /* Saving is best-effort. */ }
  }
  function remove(key: string): void {
    try { storage?.removeItem(key); } catch { /* Saving is best-effort. */ }
  }
  return {
    loadMode(): AssessmentMode | null {
      const mode = read(keys.mode);
      return mode === "single" || mode === "multiple" ? mode : null;
    },
    saveMode(mode: AssessmentMode): void { write(keys.mode, mode); },
    loadSingle(): SingleDraft | null { return parseSingle(read(keys.single)); },
    saveSingle(draft: SingleDraft): void {
      write(keys.single, {
        selectedPole: draft.selectedPole, poleNumberText: draft.poleNumberText,
        values: draft.values, answers: draft.answers,
      });
    },
    loadMultiple(): BatchDraft | null { return parseMultiple(read(keys.multiple)); },
    saveMultiple(draft: BatchDraft): void {
      write(keys.multiple, {
        rows: draft.rows.map((row) => {
          const { poleNumber: _poleNumber, ...values } = row.values;
          return { id: row.id, poleNumber: row.poleNumber, values };
        }),
        questions: draft.questions, nextRowId: draft.nextRowId,
      });
    },
    clear(mode: AssessmentMode): void { remove(keys[mode]); },
  };
}
export type DraftStore = ReturnType<typeof createDraftStore>;

export function browserDraftStorage(): DraftStorage | null {
  try { return (globalThis as { localStorage?: DraftStorage }).localStorage ?? null; } catch { return null; }
}

export function restoreFormValues<Values extends MeasurementValues>(values: Values, available: AvailableValues): Values {
  const allowed = (value: string, options: readonly (string | number)[]): string =>
    options.some((option) => String(option) === value) ? value : "";
  return {
    ...values,
    poleDiscLengthM: allowed(values.poleDiscLengthM, available.lengthsM),
    poleDiscStrengthKn: allowed(values.poleDiscStrengthKn, available.strengthsKn),
    speciesKey: allowed(values.speciesKey, available.speciesKeys),
    occurrence: allowed(values.occurrence, availableOccurrenceOptions(available.occurrences)),
    criticality: allowed(values.criticality, criticalityOptions),
  };
}

export function restoreBatchDraft(
  draft: BatchDraft,
  availableFor: (poleNumber: string) => AvailableValues | null,
): { draft: BatchDraft; removedPoleNumbers: string[] } {
  const rows: PoleDraft[] = [];
  const removedPoleNumbers: string[] = [];
  for (const row of draft.rows) {
    const available = availableFor(row.poleNumber);
    if (available) rows.push({ ...row, values: restoreFormValues(row.values, available) });
    else removedPoleNumbers.push(row.poleNumber);
  }
  const rowIds = new Set(rows.map((row) => row.id));
  const questions = { ...draft.questions };
  for (const question of assessmentQuestions) {
    const id: AssessmentQuestionId = question.id;
    questions[id] = parseQuestion(draft.questions[id], rowIds) ?? { kind: "all-meet" };
  }
  return {
    draft: { rows, questions, confirmed: false, nextRowId: nextRowIdFor(draft.rows, draft.nextRowId) },
    removedPoleNumbers,
  };
}
