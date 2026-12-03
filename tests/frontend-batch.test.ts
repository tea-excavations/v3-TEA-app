import { describe, expect, it } from "vitest";
import { assessmentQuestions, batchAssessmentPolicy, createPoleSpeciesLookup } from "../src/index.js";
import {
  addPoleDraft, assessBatchForm, createBatchDraft, derivePoleAnswers,
  removePoleDraft, setQuestionAnswer, setQuestionException,
  type BatchDraft,
} from "../src/frontend/batch-form.js";
import { calculatorContext, pecRecord, poleRecord } from "./fixtures/calculator.js";
import { checkPoleList } from "../src/frontend/batch-paste.js";

const speciesLookupResult = createPoleSpeciesLookup([
  { key: "TEST", description: "Test species", "stress-grade": "S1", source: "fixture", "fb-mpa": 100 },
]);
if (speciesLookupResult.status === "failed") throw new Error("Invalid species test fixture.");
const speciesLookup = speciesLookupResult.value;

function assessmentFor(draft: BatchDraft, context = calculatorContext()) {
  return assessBatchForm(draft, context, speciesLookup);
}

function add(draft: BatchDraft, pole: string, occurrences: readonly string[] = ["Generally"]): BatchDraft {
  const result = addPoleDraft(draft, pole, occurrences);
  if (result.status === "error") throw new Error(result.message);
  return result.draft;
}

function filled(count: number): BatchDraft {
  let draft = createBatchDraft();
  for (let index = 0; index < count; index += 1) draft = add(draft, String(index).padStart(6, "0"));
  return {
    ...draft,
    rows: draft.rows.map((row) => ({
      ...row,
      values: {
        ...row.values, poleDiscPresent: true, tipHeightAboveGroundM: "9.6",
        poleDiscLengthM: "12", poleDiscStrengthKn: "48",
        occurrence: "Generally", criticality: "3",
      },
    })),
    confirmed: true,
  };
}

describe("pasted pole list", () => {
  it("checks Excel-style lines exactly and reports each problem without changing the draft", () => {
    const draft = add(createBatchDraft(), "000000");
    const context = calculatorContext([
      poleRecord({ "pole-number": "000000" }),
      poleRecord({ "pole-number": "000001" }),
      poleRecord({ "pole-number": "000002", "type-material": "unsupported" }),
    ]);
    const result = checkPoleList(" 000001 \r\n\r\n1\r\n000001\r\n000000\r\n000002\r\nPole number\r\n000001\tother\r\n", draft, context);
    expect(result.map(({ line, number, status }) => ({ line, number, status }))).toEqual([
      { line: 1, number: "000001", status: "ready" },
      { line: 3, number: "1", status: "not-found" },
      { line: 4, number: "000001", status: "duplicate" },
      { line: 5, number: "000000", status: "registered" },
      { line: 6, number: "000002", status: "unavailable" },
      { line: 7, number: "Pole number", status: "not-found" },
      { line: 8, number: "000001\tother", status: "columns" },
    ]);
    expect(result[4]?.message).toContain("unsupported-material");
    expect(draft.rows.map((row) => row.poleNumber)).toEqual(["000000"]);
    expect(checkPoleList(" \r\n\t\r\n", draft, context)).toEqual([]);
  });

  it("reserves remaining capacity for the first eligible unique numbers", () => {
    const draft = filled(batchAssessmentPolicy.maximumPoles - 1);
    const context = calculatorContext([
      poleRecord({ "pole-number": "000049" }),
      poleRecord({ "pole-number": "000050" }),
    ]);
    expect(checkPoleList("missing\n000049\n000049\n000050", draft, context).map((entry) => entry.status))
      .toEqual(["not-found", "ready", "duplicate", "limit"]);
  });
});

describe("multiple-pole frontend draft", () => {
  it("keeps raw fields independent and rejects trimmed duplicates without changing the existing row", () => {
    const first = filled(1);
    const second = add(first, "000001");
    expect(second.rows[1]?.values.tipHeightAboveGroundM).toBe("");
    expect(first.rows).toHaveLength(1);
    expect(second.confirmed).toBe(false);
    expect(addPoleDraft(second, " 000000 ", ["Generally"])).toMatchObject({ status: "error", message: expect.stringContaining("already") });
    expect(addPoleDraft(second, " ", ["Generally"])).toMatchObject({ status: "error" });
    expect(second.rows[0]?.values.tipHeightAboveGroundM).toBe("9.6");
  });

  it("accepts exactly the shared maximum, rejects one more and permits adding after removal", () => {
    const draft = filled(batchAssessmentPolicy.maximumPoles);
    expect(draft.rows).toHaveLength(batchAssessmentPolicy.maximumPoles);
    expect(addPoleDraft(draft, "extra", ["Generally"])).toMatchObject({ status: "error", message: expect.stringContaining(String(batchAssessmentPolicy.maximumPoles)) });
    const removed = removePoleDraft(draft, draft.rows[0]!.id);
    expect(add(removed, "extra").rows).toHaveLength(batchAssessmentPolicy.maximumPoles);
  });

  it("initialises only new rows with editable defaults and leaves occurrence blank when Generally is unavailable", () => {
    const first = add(createBatchDraft(), "000000");
    expect(first.rows[0]?.values).toMatchObject({ occurrence: "Generally", criticality: "2" });
    const edited: BatchDraft = {
      ...first, rows: first.rows.map((row) => ({ ...row, values: { ...row.values, occurrence: "Occasionally", criticality: "3" } })),
    };
    const second = add(edited, "000001");
    expect(second.rows[0]?.values).toMatchObject({ occurrence: "Occasionally", criticality: "3" });
    expect(second.rows[1]?.values).toMatchObject({ occurrence: "Generally", criticality: "2" });
    expect(add(second, "000002", ["Drainage"]).rows[2]?.values).toMatchObject({ occurrence: "", criticality: "2" });
    expect(add(second, "000002", ["Occasionally"]).rows[2]?.values).toMatchObject({ occurrence: "Generally", criticality: "2" });
  });

  it.each(assessmentQuestions)("derives independent answers for $id without modifying other conditions", (question) => {
    let draft = filled(2);
    const [first, second] = draft.rows;
    draft = setQuestionException(draft, question.id, first!.id, true);
    expect(draft.questions[question.id]).toEqual({ kind: "exceptions", poleIds: [first!.id] });
    expect(draft.confirmed).toBe(false);
    expect(derivePoleAnswers(draft, first!.id)[question.id]).toBe(false);
    expect(Object.values(derivePoleAnswers(draft, second!.id)).every(Boolean)).toBe(true);
    for (const other of assessmentQuestions.filter((item) => item.id !== question.id)) {
      expect(derivePoleAnswers(draft, first!.id)[other.id]).toBe(true);
    }
    draft = setQuestionException(draft, question.id, second!.id, true);
    expect(derivePoleAnswers(draft, second!.id)[question.id]).toBe(false);
    draft = setQuestionException(draft, question.id, first!.id, false);
    expect(draft.questions[question.id].kind).toBe("exceptions");
    draft = setQuestionException(draft, question.id, second!.id, false);
    expect(draft.questions[question.id]).toEqual({ kind: "all-meet" });
  });

  it("treats an unassigned No as incomplete, and explicit Yes clears all exceptions", () => {
    let draft = filled(1);
    const question = assessmentQuestions[0]!.id;
    draft = setQuestionAnswer(draft, question, false);
    expect(assessmentFor({ ...draft, confirmed: true })).toMatchObject({
      status: "error", target: "question", questionId: question,
    });
    expect(() => derivePoleAnswers(draft, draft.rows[0]!.id)).toThrow(/select/i);
    draft = setQuestionException(draft, question, draft.rows[0]!.id, true);
    draft = setQuestionAnswer(draft, question, true);
    expect(Object.values(derivePoleAnswers(draft, draft.rows[0]!.id)).every(Boolean)).toBe(true);
  });

  it("preserves overlapping exceptions on add, prunes them on removal, and cannot resurrect removed selections", () => {
    let draft = filled(2);
    const first = draft.rows[0]!;
    const second = draft.rows[1]!;
    draft = setQuestionException(draft, "acceptable-weather", first.id, true);
    draft = setQuestionException(draft, "pole-not-condemned", first.id, true);
    draft = setQuestionException(draft, "pole-not-condemned", second.id, true);
    draft = add({ ...draft, confirmed: true }, "000002");
    expect(draft.confirmed).toBe(false);
    expect(Object.values(derivePoleAnswers(draft, draft.rows[2]!.id)).every(Boolean)).toBe(true);
    draft = removePoleDraft({ ...draft, confirmed: true }, first.id);
    expect(draft.confirmed).toBe(false);
    expect(draft.questions["acceptable-weather"].kind).toBe("all-meet");
    expect(draft.questions["pole-not-condemned"]).toEqual({ kind: "exceptions", poleIds: [second.id] });
    draft = add(draft, first.poleNumber);
    expect(draft.rows[2]!.id).not.toBe(first.id);
    expect(derivePoleAnswers(draft, draft.rows[2]!.id)["pole-not-condemned"]).toBe(true);
  });

  it("does not resolve a pending No by removing an unrelated pole", () => {
    let draft = setQuestionAnswer(filled(2), "acceptable-weather", false);
    draft = removePoleDraft(draft, draft.rows[0]!.id);
    expect(draft.questions["acceptable-weather"]).toEqual({ kind: "exceptions", poleIds: [] });
  });

  it("surfaces stale exception identities rather than silently giving every pole Yes", () => {
    const draft = filled(1);
    const invalid: BatchDraft = {
      ...draft,
      questions: { ...draft.questions, "acceptable-weather": { kind: "exceptions", poleIds: ["removed"] } },
    };
    expect(assessmentFor(invalid)).toMatchObject({ status: "error", target: "question" });
    expect(() => setQuestionException(draft, "acceptable-weather", "missing", true)).toThrow(/registered/i);
  });
});

describe("multiple-pole form adaptation", () => {
  it("requires a nonempty register and report-wide review", () => {
    expect(assessmentFor(createBatchDraft())).toMatchObject({ status: "error", target: "register" });
    expect(assessmentFor({ ...filled(1), confirmed: false })).toMatchObject({ status: "error", target: "confirmation" });
  });

  it("uses the backend summary for mixed per-pole outcomes and includes every row", () => {
    let draft = filled(5);
    draft = setQuestionException(draft, "acceptable-weather", draft.rows[1]!.id, true);
    draft = setQuestionException(draft, "pole-not-condemned", draft.rows[2]!.id, true);
    draft = {
      ...draft, confirmed: true,
      rows: draft.rows.map((row, index) => ({
        ...row,
        values: {
          ...row.values,
          tipHeightAboveGroundM: index === 3 ? "" : index === 4 ? "9.7" : "9.6",
        },
      })),
    };
    const context = calculatorContext(draft.rows.map((row) => poleRecord({ "pole-number": row.poleNumber })));
    const outcome = assessBatchForm(draft, context, speciesLookup);
    expect(outcome).toMatchObject({
      status: "result",
      result: {
        status: "completed",
        summary: {
          total: 5, criteriaMetPercentage: 20,
          counts: { "criteria-met": 1, "weather-restricted": 1, "criteria-not-met": 2, "invalid-input": 1, "unable-to-assess": 0 },
        },
      },
    });
    if (outcome.status !== "result") throw new Error("Expected results");
    expect(outcome.snapshots.map((row) => row.poleNumber)).toEqual(draft.rows.map((row) => row.poleNumber));
    expect(outcome.snapshots[1]!.answers["acceptable-weather"]).toBe(false);
    expect(outcome.snapshots[0]!.answers["acceptable-weather"]).toBe(true);
  });

  it("derives each no-disc timber measurement from its own circumference and species", () => {
    const source = filled(1);
    const draft: BatchDraft = {
      ...source,
      rows: source.rows.map((row) => ({
        ...row,
        values: {
          ...row.values, poleDiscPresent: false, poleDiscLengthM: "", poleDiscStrengthKn: "",
          tipHeightAboveGroundM: "9.6", circumferenceMm: "900", speciesKey: "TEST",
        },
      })),
    };
    const context = calculatorContext([poleRecord({ "pole-number": "000000" })], {
      timber: [14, 16, 20].map((strength) => pecRecord({ length: 12, "ultimate-tip-load": strength })),
    });
    const outcome = assessBatchForm(draft, context, speciesLookup);
    if (outcome.status !== "result") throw new Error("Expected batch result.");
    expect(outcome.snapshots[0]?.measurements).toMatchObject({
      poleLengthM: 12, tipHeightAboveGroundM: 9.6, embedmentDepthM: 2.4,
      ultimateStrengthKn: 20, workingStrengthKn: 5, stressGrade: "S1",
      lengthMethod: "inferred", strengthMethod: "ns220-formula",
    });
    expect(outcome.result).toMatchObject({
      status: "completed", summary: { counts: { "criteria-met": 1 } },
    });
  });

  it.each(["bad", "2e0", "", "-1", "0"])("does not coerce invalid tip height %j into a pass", (height) => {
    const source = filled(1);
    const draft: BatchDraft = { ...source, rows: source.rows.map((row) => ({ ...row, values: { ...row.values, tipHeightAboveGroundM: height } })) };
    const context = calculatorContext([poleRecord({ "pole-number": "000000" })]);
    expect(assessBatchForm(draft, context, speciesLookup)).toMatchObject({
      status: "result", result: { status: "completed", summary: { counts: { "invalid-input": 1 }, criteriaMetPercentage: 0 } },
    });
  });

  it("preserves screening-first gating despite invalid measurements, but weather still needs measurements", () => {
    let draft = filled(2);
    draft = { ...draft, rows: draft.rows.map((row) => ({ ...row, values: { ...row.values, tipHeightAboveGroundM: "", occurrence: "" } })) };
    draft = setQuestionException(draft, "pole-not-condemned", draft.rows[0]!.id, true);
    draft = setQuestionException(draft, "acceptable-weather", draft.rows[1]!.id, true);
    const context = calculatorContext(draft.rows.map((row) => poleRecord({ "pole-number": row.poleNumber })));
    const result = assessBatchForm({ ...draft, confirmed: true }, context, speciesLookup);
    expect(result).toMatchObject({
      status: "result", result: { status: "completed", entries: [
        { outcome: "criteria-not-met", assessment: { status: "questionnaire-blocked" } },
        { outcome: "invalid-input", assessment: { status: "weather-restricted" } },
      ] },
    });
  });
});
