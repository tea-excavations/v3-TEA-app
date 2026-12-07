import { describe, expect, it } from "vitest";
import { assessExcavation, createDefaultAssessmentAnswers } from "../src/index.js";
import { mapAssessmentOutcome, outcomeCopy, type AssessmentOutcomeKind } from "../src/frontend/assessment-outcome.js";
import { incompleteAssessmentDiagnostic } from "../src/frontend/assessment-diagnostics.js";
import { calculationFailure } from "../src/core/failures.js";
import { calculatorContext, calculatorInput, pecRecord, poleRecord } from "./fixtures/calculator.js";

describe("typed assessment outcomes", () => {
  it("defines user-facing copy for every outcome kind", () => {
    const kinds: readonly AssessmentOutcomeKind[] = [
      "proceed", "weather-restricted", "cannot-proceed", "consult-ausgrid", "input-error",
    ];
    expect(Object.keys(outcomeCopy).sort()).toEqual([...kinds].sort());
    expect(outcomeCopy.proceed.description).toContain("Ausgrid review and approval");
  });

  describe("incomplete assessment explanations", () => {
    const answers = createDefaultAssessmentAnswers();

    it("reports the first confirmed issue without asserting later fields are valid", () => {
      const assessment = assessExcavation(answers, calculatorInput, calculatorContext([
        poleRecord({ "soil-type": null, "sap-pole-length": null, "model-pole-length": null }),
      ]));
      const diagnostic = incompleteAssessmentDiagnostic(assessment);
      expect(diagnostic).toMatchObject({ summary: "The pole record has no soil code.", values: [] });
      expect(mapAssessmentOutcome(assessment).kind).toBe("consult-ausgrid");
    });

    it("identifies the pole measurement field that must be checked", () => {
      const assessment = assessExcavation(
        answers, null, calculatorContext(), undefined, calculationFailure("invalid-input", "circumferenceMm"),
      );
      expect(incompleteAssessmentDiagnostic(assessment)).toMatchObject({
        summary: "Review a pole measurement.",
        explanation: expect.stringContaining("field listed below"),
        values: [{ label: "Circumference at ground level", value: expect.any(String) }],
      });
    });

    it("shows unknown soil separately from a missing soil code", () => {
      const assessment = assessExcavation(answers, calculatorInput, calculatorContext([poleRecord({ "soil-type": "zz" })]));
      expect(incompleteAssessmentDiagnostic(assessment)).toMatchObject({
        summary: expect.stringContaining("soil code"),
        values: [{ label: "Soil code", value: "zz" }],
      });
    });

    it("shows the actual complete attempted combination and sources without guessing an incorrect field", () => {
      const context = calculatorContext([poleRecord({ "sap-pole-length": 13 })], {
        timber: [pecRecord({ length: 13, criticality: 2 })],
      });
      const assessment = assessExcavation(answers, { ...calculatorInput, onSitePoleLengthM: 13 }, context);
      const diagnostic = incompleteAssessmentDiagnostic(assessment);
      expect(diagnostic?.summary).toContain("combination");
      expect(diagnostic?.explanation).toContain("does not identify any single value");
      expect(diagnostic?.values).toEqual([
        { label: "Material", value: "timber" }, { label: "Soil code", value: "ad" },
        { label: "Occurrence", value: "Generally" }, { label: "Pole length", value: "13 m (on-site)" },
        { label: "Ultimate tip load", value: "48 kN (on-site)" }, { label: "Criticality", value: "3" },
        { label: "Backfill", value: "Cement Stabilised" }, { label: "Ground slope", value: "0 degrees" },
        { label: "Excavation depth", value: "0.6 m" },
      ]);
    });

    it.each([
      ["no length", { "sap-pole-length": null, "model-pole-length": null }, { onSitePoleLengthM: null }, "No usable pole length"],
      ["invalid stored length", { "sap-pole-length": -1 }, { onSitePoleLengthM: null }, "No usable pole length"],
      ["no strength", { "sap-pole-asset-details-sap-ultimate-strength": null, "neara-ultimate-strength": null }, { onSitePoleStrengthKn: null }, "No usable pole strength"],
      ["invalid stored strength", { "sap-pole-asset-details-sap-ultimate-strength": "invalid" }, { onSitePoleStrengthKn: null }, "No usable pole strength"],
    ] as const)("explains %s", (_name, pole, input, expected) => {
      const assessment = assessExcavation(answers, { ...calculatorInput, ...input }, calculatorContext([poleRecord(pole)]));
      expect(incompleteAssessmentDiagnostic(assessment)).toMatchObject({ summary: expect.stringContaining(expected), values: [] });
    });

    it("distinguishes missing dataset, conflicting records, invalid calculation and missing depth", () => {
      const cases = [
        [calculatorContext([poleRecord()], {}), "PEC data for this pole material"],
        [calculatorContext([poleRecord()], { timber: [pecRecord(), pecRecord({ "valid-calc": false })] }), "conflicting"],
        [calculatorContext([poleRecord()], { timber: [pecRecord({ "valid-calc": false })] }), "not marked as a valid"],
        [calculatorContext([poleRecord()], { timber: [pecRecord({ "required-embedment-depth-sustained-pe": null })] }), "required depth"],
      ] as const;
      for (const [context, expected] of cases) {
        expect(incompleteAssessmentDiagnostic(assessExcavation(answers, calculatorInput, context))?.summary).toContain(expected);
      }
    });

    it("reports only selected on-site values and ignores stored alternatives", () => {
      const pole = poleRecord({ "sap-pole-length": null, "sap-pole-asset-details-sap-ultimate-strength": null });
      const context = calculatorContext([pole], { timber: [pecRecord({ criticality: 2 })] });
      const assessment = assessExcavation(answers, calculatorInput, context);
      const diagnostic = incompleteAssessmentDiagnostic(assessment);
      expect(diagnostic?.summary).toContain("combination");
      expect(diagnostic?.values).toContainEqual({ label: "Pole length", value: "12 m (on-site)" });
      expect(diagnostic?.values).toContainEqual({ label: "Ultimate tip load", value: "48 kN (on-site)" });
      expect(JSON.stringify(diagnostic)).not.toContain("neara");
    });

    it("handles weather-only failures and generic errors without exposing exception details", () => {
      const weather = { ...answers, "acceptable-weather": false };
      const assessment = assessExcavation(weather, calculatorInput, calculatorContext([poleRecord({ "soil-type": null })]));
      expect(incompleteAssessmentDiagnostic(assessment)?.summary).toContain("no soil code");
      const fallback = assessExcavation(answers, calculatorInput, calculatorContext());
      if (fallback.status !== "assessed") throw new Error("Expected assessed result");
      expect(incompleteAssessmentDiagnostic({ ...fallback, calculator: calculationFailure("unexpected-error") }))
        .toMatchObject({ summary: "The calculator could not complete the assessment.", values: [] });
      expect(incompleteAssessmentDiagnostic(fallback)).toBeNull();
      expect(incompleteAssessmentDiagnostic(assessExcavation(answers, null, calculatorContext()))
        ?.summary).toBe("Review a pole measurement.");
    });
  });

  it("maps a fully eligible assessment to the proceed state", () => {
    const assessment = assessExcavation(createDefaultAssessmentAnswers(), calculatorInput, calculatorContext());
    const outcome = mapAssessmentOutcome(assessment);
    expect(outcome).toMatchObject({
      kind: "proceed",
      tone: "success",
      copy: { title: "Excavation can proceed" },
      assessment: { soilCode: "ad" },
    });
  });

  it("maps a weather-only failure to a weather restriction when embedment passes", () => {
    const answers = { ...createDefaultAssessmentAnswers(), "acceptable-weather": false };
    const assessment = assessExcavation(answers, calculatorInput, calculatorContext());
    expect(mapAssessmentOutcome(assessment)).toMatchObject({
      kind: "weather-restricted",
      tone: "warning",
      copy: { title: "Suitable weather required" },
    });
  });

  it("prioritizes calculated ineligibility over a weather restriction", () => {
    const answers = { ...createDefaultAssessmentAnswers(), "acceptable-weather": false };
    const assessment = assessExcavation(answers, { ...calculatorInput, onSiteEmbedmentDepthM: 2.35 }, calculatorContext());
    expect(mapAssessmentOutcome(assessment)).toMatchObject({
      kind: "consult-ausgrid",
      tone: "warning",
      assessment: {
        comparison: [
          { label: "Measured embedment", value: "2.35 m" },
          { label: "Required before excavating", value: "2.4 m" },
          { label: "Embedment margin", value: "-0.05 m" },
        ],
      },
    });
  });

  it("maps a failed screening answer to consultation and offers reassessment if corrected", () => {
    const answers = { ...createDefaultAssessmentAnswers(), "pole-not-condemned": false };
    expect(mapAssessmentOutcome(assessExcavation(answers, calculatorInput, calculatorContext()))).toMatchObject({
      kind: "consult-ausgrid",
      copy: { title: "Please consult Ausgrid", guidance: expect.stringMatching(/correct.*reassess/i) },
      reasons: [expect.stringContaining("condemned")],
    });
  });

  it("maps calculator failures to distinct action states", () => {
    const answers = createDefaultAssessmentAnswers();
    const tooLong = calculatorContext([poleRecord({ "sap-pole-length": 18 })]);
    const noMatch = calculatorContext([poleRecord({ "sap-pole-length": 13 })]);
    expect(mapAssessmentOutcome(assessExcavation(answers, { ...calculatorInput, onSitePoleLengthM: null }, tooLong)).kind).toBe("consult-ausgrid");
    expect(mapAssessmentOutcome(assessExcavation(answers, null, calculatorContext())).kind).toBe("input-error");
    expect(mapAssessmentOutcome(assessExcavation(answers, { ...calculatorInput, onSitePoleLengthM: null }, noMatch)).kind).toBe("consult-ausgrid");
  });

  it("does not describe insufficient embedment as a prohibition on excavation", () => {
    const assessment = assessExcavation(
      createDefaultAssessmentAnswers(),
      { ...calculatorInput, onSiteEmbedmentDepthM: 2.35 },
      calculatorContext(),
    );
    expect(mapAssessmentOutcome(assessment)).toMatchObject({
      kind: "consult-ausgrid",
      copy: { title: "Please consult Ausgrid", description: expect.stringMatching(/support structures/i) },
      reasons: expect.arrayContaining([expect.stringMatching(/at least 2.4 m is required/i)]),
    });
    expect(JSON.stringify(mapAssessmentOutcome(assessment))).not.toMatch(/do not excavate|do not proceed/i);
  });
});
