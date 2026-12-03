import { describe, expect, it } from "vitest";
import { createDefaultAssessmentAnswers } from "../src/index.js";
import {
  createDraftStore, restoreBatchDraft, restoreFormValues, type DraftStorage, type SingleDraft,
} from "../src/frontend/draft-storage.js";
import { addPoleDraft, createBatchDraft, setQuestionException, type BatchDraft } from "../src/frontend/batch-form.js";

function memoryStorage(): DraftStorage & { readonly items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => { items.set(key, value); },
    removeItem: (key) => { items.delete(key); },
  };
}

const measurementValues = {
  poleDiscPresent: true, tipHeightAboveGroundM: "9.6", poleDiscLengthM: "12", poleDiscStrengthKn: "16",
  circumferenceMm: "", speciesKey: "SG", occurrence: "Generally", criticality: "3",
};
const singleDraft: SingleDraft = {
  selectedPole: "000123", poleNumberText: "000123", values: measurementValues,
  answers: { ...createDefaultAssessmentAnswers(), "acceptable-weather": false },
};
const available = { lengthsM: [11, 12], strengthsKn: [16, 20], occurrences: ["Generally"], speciesKeys: ["SG"] };

function batchWithRows(): BatchDraft {
  let draft = createBatchDraft();
  for (const number of ["000001", "000002"]) {
    const added = addPoleDraft(draft, number, ["Generally"]);
    if (added.status === "error") throw new Error(added.message);
    draft = added.draft;
  }
  return { ...setQuestionException(draft, "pole-not-condemned", "row-1", true), confirmed: true };
}

describe("draft storage", () => {
  it("round-trips the mode, single-pole draft and multiple-pole draft", () => {
    const store = createDraftStore(memoryStorage());
    store.saveMode("multiple");
    store.saveSingle(singleDraft);
    store.saveMultiple(batchWithRows());

    expect(store.loadMode()).toBe("multiple");
    expect(store.loadSingle()).toEqual(singleDraft);
    expect(store.loadMultiple()?.rows.map((row) => row.poleNumber)).toEqual(["000001", "000002"]);
    expect(store.loadMultiple()?.questions["pole-not-condemned"]).toEqual({ kind: "exceptions", poleIds: ["row-1"] });
  });

  it("never restores the review declaration as confirmed", () => {
    const storage = memoryStorage();
    createDraftStore(storage).saveMultiple(batchWithRows());
    expect([...storage.items.values()].join("")).not.toContain("confirmed\":true");
    expect(createDraftStore(storage).loadMultiple()?.confirmed).toBe(false);
  });

  it("clears only the requested mode", () => {
    const store = createDraftStore(memoryStorage());
    store.saveSingle(singleDraft);
    store.saveMultiple(batchWithRows());
    store.clear("multiple");
    expect(store.loadMultiple()).toBeNull();
    expect(store.loadSingle()).toEqual(singleDraft);
  });

  it("ignores corrupt, outdated or malformed saved values", () => {
    const storage = memoryStorage();
    const store = createDraftStore(storage);
    store.saveSingle(singleDraft);
    const [singleKey] = [...storage.items.keys()];
    if (!singleKey) throw new Error("Expected a saved key.");
    for (const value of ["{", JSON.stringify({ version: 999, draft: singleDraft }),
      JSON.stringify({ version: 1, draft: { ...singleDraft, answers: { "acceptable-weather": "no" } } }),
      JSON.stringify({ version: 1, draft: { ...singleDraft, values: { ...measurementValues, poleDiscPresent: "yes" } } })]) {
      storage.items.set(singleKey, value);
      expect(store.loadSingle()).toBeNull();
    }
  });

  it("keeps working when browser storage is unavailable or throws", () => {
    const throwing: DraftStorage = {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("quota"); },
      removeItem: () => { throw new Error("blocked"); },
    };
    for (const store of [createDraftStore(null), createDraftStore(throwing)]) {
      expect(() => { store.saveSingle(singleDraft); store.clear("single"); }).not.toThrow();
      expect(store.loadSingle()).toBeNull();
    }
  });

  it("drops saved dropdown values that are not available for the pole", () => {
    expect(restoreFormValues({
      ...measurementValues, poleDiscLengthM: "13", poleDiscStrengthKn: "48", speciesKey: "OLD",
      occurrence: "Removed", criticality: "7",
    }, available)).toEqual({
      ...measurementValues, poleDiscLengthM: "", poleDiscStrengthKn: "", speciesKey: "",
      occurrence: "", criticality: "",
    });
    expect(restoreFormValues(measurementValues, available)).toEqual(measurementValues);
    expect(restoreFormValues({ ...measurementValues, occurrence: "Occasionally" }, {
      ...available, occurrences: ["Generally", "Occasionally"],
    }).occurrence).toBe("");
  });

  it("removes unavailable saved poles and their exceptions", () => {
    const restored = restoreBatchDraft(batchWithRows(), (poleNumber) => poleNumber === "000002" ? available : null);
    expect(restored.draft.rows.map((row) => row.poleNumber)).toEqual(["000002"]);
    expect(restored.draft.questions["pole-not-condemned"]).toEqual({ kind: "all-meet" });
    expect(restored.removedPoleNumbers).toEqual(["000001"]);
    expect(restored.draft.confirmed).toBe(false);
    expect(restored.draft.nextRowId).toBeGreaterThan(2);
  });
});
