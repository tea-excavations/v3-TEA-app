import { describe, expect, it } from "vitest";
import { assessExcavation, createDefaultAssessmentAnswers } from "../src/index.js";
import { buildAssessmentReport, type AssessmentReport } from "../src/frontend/assessment-report.js";
import { assessmentReportFilename, createAssessmentPdf } from "../src/frontend/pdf-report.js";
import { calculatorContext, calculatorInput } from "./fixtures/calculator.js";

function report(): AssessmentReport {
  const answers = createDefaultAssessmentAnswers();
  return buildAssessmentReport({
    contact: {
      contractorName: "Alex Contractor",
      companyName: "Example Civil",
      email: "alex@example.com",
      phone: "0400 000 000",
    },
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
  });
}

describe("assessment PDF generation", () => {
  it("creates a downloadable PDF with selectable report text and a safe filename", () => {
    const data = report();
    const pdf = createAssessmentPdf(data);
    const blob = pdf.output("blob");
    const contents = pdf.output();

    expect(blob.type).toBe("application/pdf");
    expect(blob.size).toBeGreaterThan(1_000);
    expect(contents).toContain("TEA Assessment Outcome Report");
    expect(contents).toContain("Please email this report to Ausgrid and await for acceptance response.");
    expect(contents).not.toContain("PRE-SCREENING ONLY - Ausgrid review and approval required before excavation.");
    expect(contents).toContain("Alex Contractor");
    expect(contents).not.toContain("(Report information) Tj");
    expect(contents).not.toContain("(Confirmation) Tj");
    expect(contents).not.toContain("(Note 1) Tj");
    expect(contents).not.toContain("not send or submit it to");
    expect(contents.indexOf("(Contractor contact)")).toBeLessThan(contents.indexOf("(Assessment summary)"));
    expect(contents.indexOf(`(${data.outcome.copy.title})`)).toBeLessThan(contents.indexOf("(Assessment inputs)"));
    expect(contents).toContain(`(${data.outcome.copy.category})`);
    const pages = contents.split("endstream");
    const answersPage = pages.findIndex((page) => page.includes("(Risk Assessment Answers)"));
    const polePage = pages.findIndex((page) => page.includes("(Pole: 000123)"));
    expect(answersPage).toBeGreaterThanOrEqual(0);
    expect(polePage).toBe(answersPage + 1);
    expect(pages[polePage]).toMatch(/ c\n[\s\S]*W\nn\n/);
    expect(pages[polePage]).toMatch(/\/GS\d+ gs\n0\.09 0\.52 0\.59 rg/);
    for (const section of data.calculatedSections) expect(contents).toContain(`(${section.title}) Tj`);
    expect(assessmentReportFilename(data)).toBe("TEA Results Example Civil 2026-01-02T03-04-05-000Z.pdf");
  });

  it("uses a safe company name and a timestamp in PDF filenames", () => {
    const data = report();
    const unsafe = { ...data.contact, companyName: '  A/B: "Civil"  ' };
    expect(assessmentReportFilename({ ...data, contact: unsafe })).toBe("TEA Results A B Civil 2026-01-02T03-04-05-000Z.pdf");
    for (const companyName of [null, "", "/:*?"]) {
      expect(assessmentReportFilename({ ...data, contact: { ...data.contact, companyName } }))
        .toBe("TEA Results No company 2026-01-02T03-04-05-000Z.pdf");
    }
  });

  it("uses a translucent ocean-blue page ribbon and blue-green email instruction", () => {
    const pdf = createAssessmentPdf(report());
    const contents = pdf.output();
    const pages = contents.split("endstream").filter((stream) => /Page \d+ of \d+/.test(stream));
    expect(pages).toHaveLength(pdf.getNumberOfPages());
    for (const page of pages) {
      const ribbon = page.match(/q\n\/(GS\d+) gs\n0\. 0\.31 0\.4 rg\n0\. [\d.]+ [\d.]+ -[\d.]+ re\nf\nQ/);
      expect(ribbon).not.toBeNull();
      const reference = contents.match(new RegExp(`/${ribbon![1]} (\\d+) 0 R`));
      expect(reference).not.toBeNull();
      expect(contents).toMatch(new RegExp(`${reference![1]} 0 obj\\n<<\\n/ca 0\\.8\\n>>`));
    }
    expect(contents).toMatch(/0\. 0\.4 0\.439 rg\n[\d. ]+ Td\n\(Please email this report to Ausgrid and await for acceptance response\.\) Tj/);
  });

  it("shows each screening answer as a question reference in a compact grid", () => {
    const data = report();
    const pdf = createAssessmentPdf({
      ...data,
      screeningAnswers: [
        { question: "Will the excavation be open for less than 2 days?", answer: "Yes" },
        { question: "Are the weather conditions acceptable?", answer: "No" },
      ],
    });
    const contents = pdf.output();

    expect(contents).toContain("(Risk Assessment Answers) Tj");
    expect(contents).toContain("(Q1) Tj");
    expect(contents).toContain("(Q2) Tj");
    expect(contents).toContain("(Yes) Tj");
    expect(contents).toContain("(No) Tj");
    expect(contents).not.toContain("(Will the excavation be open for less than 2 days?) Tj");
    expect(contents).not.toContain("(Are the weather conditions acceptable?) Tj");
    expect(contents).toContain("0.129 0.451 0.275 rg");
    expect(contents).toContain("0.71 0.184 0.208 rg");
  });

  it("retains outcome reasons without safety guidance and wraps long details across pages", () => {
    const data = report();
    const longReport = {
      ...data,
      outcome: { ...data.outcome, reasons: ["Example failure reason"], copy: { ...data.outcome.copy, guidance: "Example safety guidance" } },
      assessmentInputs: [{ label: "Long input", value: `${"Additional report detail ".repeat(1200)}END-OF-LONG-INPUT` }],
    };
    const pdf = createAssessmentPdf(longReport);
    const contents = pdf.output();
    expect(pdf.getNumberOfPages()).toBeGreaterThan(1);
    expect(contents).toContain("Example failure reason");
    expect(contents).not.toContain("Example safety guidance");
    expect(contents).not.toContain("Safety guidance:");
    expect(contents).toContain("END-OF-LONG-INPUT");
    expect(contents).toContain("Pole: assessment \\(continued\\)");
  });
});
