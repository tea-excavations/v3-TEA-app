import { describe, expect, it } from "vitest";
import {
  createDefaultAssessmentAnswers, createPoleSpeciesLookup, poleMaterials, type PoleMaterial,
} from "../src/index.js";
import { assessForm, poleMeasurementDetails, type FormValues } from "../src/frontend/assessment-form.js";
import { incompleteAssessmentDiagnostic } from "../src/frontend/assessment-diagnostics.js";
import { calculatorContext, pecRecord, poleRecord } from "./fixtures/calculator.js";

const values: FormValues = {
  poleNumber: "000123", poleDiscPresent: true, tipHeightAboveGroundM: "9.6",
  poleDiscLengthM: "12", poleDiscStrengthKn: "16",
  circumferenceMm: "", speciesKey: "", occurrence: "Generally", criticality: "3",
};
const speciesResult = createPoleSpeciesLookup([
  { key: "GI", description: "Grey ironbark", "stress-grade": "S1", source: "fixture", "fb-mpa": 100 },
  { key: "SG", description: "Spotted gum", "stress-grade": "S2", source: "fixture", "fb-mpa": 80 },
]);
if (speciesResult.status === "failed") throw new Error("Invalid species test fixture.");
const species = speciesResult.value;

function contextFor(material: PoleMaterial = "timber", lengths = [11, 12], strengths = [14, 16, 20]) {
  const poleType = material === "timber" ? "wood" : material;
  const records = lengths.flatMap((length) => strengths.map((strength) => pecRecord({
    "pole-type": material, length, "ultimate-tip-load": strength,
  })));
  return calculatorContext(
    [poleRecord({ "type-material": poleType })],
    { [material]: records },
  );
}

describe("frontend assessment adapter", () => {
  it("does not accept default Yes answers without the separate declaration", () => {
    expect(assessForm(createDefaultAssessmentAnswers(), false, "000123", values, contextFor(), species))
      .toEqual({ status: "error", message: expect.stringContaining("reviewed all ten") });
  });

  it("screens a No answer before attempting pole selection or calculation", () => {
    const answers = createDefaultAssessmentAnswers();
    answers["pole-not-condemned"] = false;
    const result = assessForm(answers, true, null, values, contextFor(), species);
    expect(result.status).toBe("result");
    if (result.status !== "result") throw new Error("Expected blocked screening");
    expect(result.assessment.status).toBe("questionnaire-blocked");
    expect(result.assessment).not.toHaveProperty("calculator");
  });

  it("allows the embedment check when only the weather answer is No", () => {
    const answers = { ...createDefaultAssessmentAnswers(), "acceptable-weather": false };
    const result = assessForm(answers, true, "000123", values, contextFor(), species);
    expect(result.status).toBe("result");
    if (result.status !== "result") throw new Error("Expected weather-restricted assessment");
    if (result.assessment.status !== "weather-restricted") throw new Error("Expected weather-restricted assessment");
    expect(result.assessment.calculator).toMatchObject({ status: "calculated", calculatorEligible: true });
    expect(result.poleMeasurements).toMatchObject({ poleLengthM: 12, embedmentDepthM: 2.4, ultimateStrengthKn: 16 });
  });

  it("preserves leading zeros and uses explicitly selected on-site values", () => {
    const result = assessForm(createDefaultAssessmentAnswers(), true, "000123", values, contextFor(), species);
    if (result.status !== "result" || result.assessment.status !== "assessed"
      || result.assessment.calculator.status !== "calculated") throw new Error("Expected calculated result");
    expect(result.assessment.excavationEligible).toBe(true);
    expect(result.assessment.calculator.pole.poleNumber).toBe("000123");
    expect(result.assessment.calculator.pole.lengthSource).toBe("on-site");
    expect(result.assessment.calculator.requiredDepthBeforeExcavatingExactM).toBe("2.4");
    expect(result.poleMeasurements).toMatchObject({
      poleLengthM: 12, tipHeightAboveGroundM: 9.6, embedmentDepthM: 2.4,
      ultimateStrengthKn: 16, workingStrengthKn: 4, strengthMethod: "pole-disc",
    });
  });

  it("treats a selected dropdown strength as ultimate without a basis selection", () => {
    const result = assessForm(createDefaultAssessmentAnswers(), true, "000123", {
      ...values, poleDiscStrengthKn: "16",
    }, contextFor("timber", [12], [16]), species);
    if (result.status !== "result") throw new Error("Expected assessment result");
    expect(result.poleMeasurements).toMatchObject({ ultimateStrengthKn: 16, workingStrengthKn: 4 });
  });

  it("derives timber length, embedment and S2 strength when no disc/species is supplied", () => {
    const result = assessForm(createDefaultAssessmentAnswers(), true, "000123", {
      ...values, poleDiscPresent: false, poleDiscLengthM: "", poleDiscStrengthKn: "",
      tipHeightAboveGroundM: "10", circumferenceMm: "900", speciesKey: "",
    }, contextFor(), species);
    if (result.status !== "result") throw new Error("Expected assessment result");
    expect(result.poleMeasurements).toMatchObject({
      poleLengthM: 12, tipHeightAboveGroundM: 10, embedmentDepthM: 2,
      ultimateStrengthKn: 16, workingStrengthKn: 4, stressGrade: "S2",
      lengthMethod: "inferred", strengthMethod: "ns220-formula",
    });
  });

  it("shows raw calculated and rounded PEC strengths for formula-derived measurements", () => {
    const result = assessForm(createDefaultAssessmentAnswers(), true, "000123", {
      ...values, poleDiscPresent: false, poleDiscLengthM: "", poleDiscStrengthKn: "",
      tipHeightAboveGroundM: "10", circumferenceMm: "900", speciesKey: "",
    }, contextFor(), species);
    if (result.status !== "result" || !result.poleMeasurements) throw new Error("Expected pole measurements");

    expect(poleMeasurementDetails(result.poleMeasurements)).toEqual(expect.arrayContaining([
      { label: "Calculated strength before PEC rounding", value: "14.77 kN" },
      { label: "Rounded PEC strength used", value: "16 kN" },
    ]));
  });

  it("rounds calculated formula strength up to the PEC minimum when it is below every option", () => {
    const result = assessForm(createDefaultAssessmentAnswers(), true, "000123", {
      ...values, poleDiscPresent: false, poleDiscLengthM: "", poleDiscStrengthKn: "",
      tipHeightAboveGroundM: "10", circumferenceMm: "500", speciesKey: "",
    }, contextFor("timber", [12], [16, 24]), species);
    if (result.status !== "result" || !result.poleMeasurements) throw new Error("Expected pole measurements");

    expect(poleMeasurementDetails(result.poleMeasurements)).toEqual(expect.arrayContaining([
      { label: "Calculated strength before PEC rounding", value: "2.53 kN" },
      { label: "Rounded PEC strength used", value: "16 kN" },
    ]));
  });

  it("reports a pole out of scope as a consult-Ausgrid outcome without incomplete-assessment diagnostics", () => {
    const result = assessForm(createDefaultAssessmentAnswers(), true, "000123", {
      ...values, poleDiscPresent: false, poleDiscLengthM: "", poleDiscStrengthKn: "",
      tipHeightAboveGroundM: "16", circumferenceMm: "900", speciesKey: "",
    }, contextFor(), species);
    if (result.status !== "result") throw new Error("Expected assessment result");

    expect(result.poleMeasurements).toBeNull();
    expect(result.assessment).toMatchObject({ calculator: { failure: { code: "pole-out-of-scope" } } });
    expect(incompleteAssessmentDiagnostic(result.assessment)).toBeNull();
  });

  it("shows a typed error when circumference is missing for the timber formula", () => {
    const result = assessForm(createDefaultAssessmentAnswers(), true, "000123", {
      ...values, poleDiscPresent: false, poleDiscLengthM: "", poleDiscStrengthKn: "",
      circumferenceMm: "",
    }, contextFor(), species);
    if (result.status !== "result" || result.assessment.status !== "assessed"
      || result.assessment.calculator.status !== "failed") throw new Error("Expected failed calculation");
    expect(result.assessment.calculator.failure).toMatchObject({ code: "invalid-input", field: "circumferenceMm" });
  });

  it("shows typed unknown-species and unsupported non-timber failures", () => {
    const unknownSpecies = assessForm(createDefaultAssessmentAnswers(), true, "000123", {
      ...values, poleDiscPresent: false, poleDiscLengthM: "", poleDiscStrengthKn: "",
      circumferenceMm: "900", speciesKey: "unknown",
    }, contextFor(), species);
    if (unknownSpecies.status !== "result" || unknownSpecies.assessment.status !== "assessed"
      || unknownSpecies.assessment.calculator.status !== "failed") throw new Error("Expected failed species lookup");
    expect(unknownSpecies.assessment.calculator.failure.code).toBe("unknown-pole-species");

    const unsupported = assessForm(createDefaultAssessmentAnswers(), true, "000123", {
      ...values, poleDiscPresent: false, poleDiscLengthM: "", poleDiscStrengthKn: "",
      circumferenceMm: "", speciesKey: "",
    }, contextFor("steel", [12], [16]), species);
    if (unsupported.status !== "result" || unsupported.assessment.status !== "assessed"
      || unsupported.assessment.calculator.status !== "failed") throw new Error("Expected unsupported material result");
    expect(unsupported.assessment.calculator.failure.code).toBe("pole-formula-not-supported");
  });

  it("rejects a pole value edited after selection", () => {
    expect(assessForm(createDefaultAssessmentAnswers(), true, "000123", { ...values, poleNumber: "123" }, contextFor(), species))
      .toEqual({ status: "error", message: expect.stringContaining("select a pole") });
  });

  it.each(["bad", "2e0", ""])("rejects invalid tip height %j without coercing it", (height) => {
    const result = assessForm(createDefaultAssessmentAnswers(), true, "000123",
      { ...values, tipHeightAboveGroundM: height }, contextFor(), species);
    expect(result.status).toBe("result");
    if (result.status !== "result" || result.assessment.status !== "assessed"
      || result.assessment.calculator.status !== "failed") throw new Error("Expected typed measurement failure");
    expect(result.assessment.calculator.failure).toMatchObject({ code: "invalid-input", field: "tipHeightAboveGroundM" });
  });

  it("requires criticality and occurrence instead of supplying defaults", () => {
    const result = assessForm(createDefaultAssessmentAnswers(), true, "000123",
      { ...values, criticality: "", occurrence: "" }, contextFor(), species);
    expect(result.status).toBe("error");
    if (result.status !== "error") throw new Error("Expected selection errors");
    expect(result.message).toContain("criticality");
    expect(result.message).toContain("occurrence");
  });

  it("displays calculated non-eligibility rather than converting it to a calculation error", () => {
    const result = assessForm(createDefaultAssessmentAnswers(), true, "000123",
      { ...values, tipHeightAboveGroundM: "10.1" }, contextFor(), species);
    if (result.status !== "result" || result.assessment.status !== "assessed") throw new Error("Expected assessment");
    expect(result.assessment.excavationEligible).toBe(false);
    expect(result.assessment.calculator.status).toBe("calculated");
  });
});
