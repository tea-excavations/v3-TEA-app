import { describe, expect, it } from "vitest";
import {
  assessExcavation,
  createDefaultAssessmentAnswers,
  type PoleMeasurementResult,
} from "../src/index.js";
import {
  assessmentInputDetails, buildAssessmentReport,
  validateReportContact,
  type BuildAssessmentReportInput,
  type ReportContact,
  type ReportContactInput,
} from "../src/frontend/assessment-report.js";
import { calculatorContext, calculatorInput, poleRecord } from "./fixtures/calculator.js";

const validContact: ReportContact = {
  contractorName: "Alex Contractor",
  companyName: "Example Civil",
  email: "alex@example.com",
  phone: null,
};

const contactInput: ReportContactInput = {
  contractorName: " Alex Contractor ",
  companyName: " Example Civil ",
  email: " alex@example.com ",
  phone: "",
};
const poleMeasurements: PoleMeasurementResult = {
  material: "timber", poleLengthM: 12, tipHeightAboveGroundM: 9.6, embedmentDepthM: 2.4,
  circumferenceMm: null, ultimateStrengthKn: 16, workingStrengthKn: 4, calculatedUltimateStrengthKn: 16,
  lengthMethod: "pole-disc", strengthMethod: "pole-disc", speciesKey: null, stressGrade: null, poleYear: null,
};

function buildReport(overrides: Partial<BuildAssessmentReportInput> = {}) {
  const answers = createDefaultAssessmentAnswers();
  return buildAssessmentReport({
    contact: validContact,
    answers,
    values: {
      poleNumber: "000123",
      poleDiscPresent: true,
      tipHeightAboveGroundM: "9.6",
      poleDiscLengthM: "12",
      poleDiscStrengthKn: "16",
      circumferenceMm: "",
      speciesKey: "",
      occurrence: "Generally",
      criticality: "3",
    },
    assessment: assessExcavation(answers, calculatorInput, calculatorContext()),
    generatedAt: new Date("2026-01-02T03:04:05.000Z"),
    ...overrides,
  });
}

describe("assessment report contact validation", () => {
  it("trims and returns required contact details while keeping company and phone optional", () => {
    expect(validateReportContact(contactInput)).toEqual({
      status: "valid",
      contact: {
        contractorName: "Alex Contractor",
        companyName: "Example Civil",
        email: "alex@example.com",
        phone: null,
      },
    });
  });

  it("reports missing required fields, invalid email, and overlong optional fields", () => {
    const result = validateReportContact({
      contractorName: "  ",
      companyName: "x".repeat(121),
      email: "not-an-email",
      phone: "x".repeat(41),
    });
    expect(result).toMatchObject({
      status: "invalid",
      errors: [
        { field: "contractorName", message: expect.stringContaining("name") },
        { field: "email", message: expect.stringContaining("email") },
        { field: "companyName", message: expect.stringContaining("120") },
        { field: "phone", message: expect.stringContaining("40") },
      ],
    });
  });
});

describe("assessment report snapshot", () => {
  it("does not include the new screen-only lookup explanation in the PDF report model", () => {
    const answers = createDefaultAssessmentAnswers();
    const assessment = assessExcavation(answers, { ...calculatorInput, onSitePoleLengthM: null }, calculatorContext([poleRecord({ "sap-pole-length": 13 })]));
    const report = buildReport({ assessment });
    expect(report.outcome.reasons).toEqual(["Unable to complete this assessment with the available information. Please consult Ausgrid or Mains Design."]);
    expect(JSON.stringify(report)).not.toContain("No PEC record matches this combination");
  });

  it("includes the full screening, declaration, contact, inputs, outcome, and calculated details", () => {
    const report = buildReport();
    expect(report.generatedAt).toBe("2026-01-02T03:04:05.000Z");
    expect(report.contact).toEqual(validContact);
    expect(report.confirmation).toBe("Confirmed");
    expect(report.screeningAnswers).toHaveLength(10);
    expect(report.screeningAnswers.every(({ answer }) => answer === "Yes")).toBe(true);
    expect(report.assessmentInputs).toContainEqual({ label: "Pole number entered", value: "000123" });
    expect(report.outcome).toMatchObject({ copy: { title: "Excavation can proceed" }, reasons: [] });
    expect(report.calculatedSections).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: "Pole and soil details" }),
      expect.objectContaining({ title: "Site details" }),
      expect.objectContaining({ title: "Site comparison" }),
    ]));
    expect(report.disclaimers.join(" ")).toContain("does not send or submit it to Ausgrid");
  });

  it("includes the field measurements and derived ultimate/working strengths in the report", () => {
    const report = buildReport({ measurements: poleMeasurements });
    expect(report.assessmentInputs).toContainEqual({ label: "Tip height above ground entered", value: "9.6" });
    expect(report.assessmentInputs).toContainEqual({
      label: "Pole disc strength entered", value: "16 kN ultimate (4 kN working)",
    });
    expect(report.calculatedSections).toContainEqual(expect.objectContaining({
      title: "Derived pole measurements",
      details: expect.arrayContaining([
        { label: "Inferred embedment depth", value: "2.4 m" },
        { label: "Ultimate pole strength (working strength)", value: "16 kN (4 kN working)" },
      ]),
    }));
  });

  it("does not report disabled pole-disc/formula values as active inputs", () => {
    const details = assessmentInputDetails({
      poleNumber: "000123", poleDiscPresent: false, tipHeightAboveGroundM: "9.6",
      poleDiscLengthM: "12", poleDiscStrengthKn: "16", circumferenceMm: "900",
      speciesKey: "TEST", occurrence: "Generally", criticality: "2",
    });
    expect(details).toContainEqual({ label: "Pole disc length entered", value: "Not provided" });
    expect(details).toContainEqual({ label: "Pole disc strength entered", value: "Not provided" });
    expect(details).toContainEqual({ label: "Circumference entered", value: "900 mm" });
    expect(details).toContainEqual({ label: "Species entered", value: "TEST" });
  });

  it("preserves blocked screening reasons and still creates a report without calculator details", () => {
    const answers = { ...createDefaultAssessmentAnswers(), "pole-not-condemned": false };
    const report = buildReport({
      answers,
      assessment: assessExcavation(answers, null, calculatorContext()),
    });
    expect(report.outcome.copy.title).toBe("Please consult Ausgrid");
    expect(report.outcome.reasons.join(" ")).toContain("condemned");
    expect(report.calculatedSections).toEqual([]);
  });

  it("preserves weather-only restrictions and calculator detail in the report", () => {
    const answers = { ...createDefaultAssessmentAnswers(), "acceptable-weather": false };
    const report = buildReport({
      answers,
      assessment: assessExcavation(answers, calculatorInput, calculatorContext()),
    });
    expect(report.outcome.copy.title).toBe("Suitable weather required");
    expect(report.calculatedSections).toHaveLength(3);
    expect(report.outcome.reasons.join(" ")).toContain("weather");
  });

  it("reports calculated ineligibility and unable-to-assess failures accurately", () => {
    const answers = createDefaultAssessmentAnswers();
    const ineligible = buildReport({
      assessment: assessExcavation(answers, { ...calculatorInput, onSiteEmbedmentDepthM: 2.35 }, calculatorContext()),
    });
    const unavailable = buildReport({
      assessment: assessExcavation(answers, { ...calculatorInput, onSitePoleLengthM: null }, calculatorContext([poleRecord({ "sap-pole-length": 13 })])),
    });
    expect(ineligible.outcome.copy.title).toBe("Please consult Ausgrid");
    expect(ineligible.outcome.reasons.join(" ")).toContain("at least 2.4 m is required");
    expect(unavailable.outcome.copy.title).toBe("Please consult Ausgrid");
    expect(unavailable.calculatedSections).toEqual([]);
  });
});
