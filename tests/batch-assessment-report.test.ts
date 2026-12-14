import { describe, expect, it } from "vitest";
import {
  assessExcavationBatch, batchAssessmentPolicy, calculationFailure,
  createDefaultAssessmentAnswers, type PoleMeasurementResult,
} from "../src/index.js";
import { buildBatchAssessmentReport } from "../src/frontend/batch-assessment-report.js";
import type { PoleSnapshot } from "../src/frontend/batch-form.js";
import { batchAssessmentReportFilename, createBatchAssessmentPdf } from "../src/frontend/pdf-report.js";
import { calculatorContext, calculatorInput, poleRecord } from "./fixtures/calculator.js";

const contact = { contractorName: "Batch Contractor", companyName: null, email: "batch@example.test", phone: null };
const measurements: PoleMeasurementResult = {
  material: "timber", poleLengthM: 12, lengthAboveGroundM: 9.6, embedmentDepthM: 2.4,
  circumferenceMm: null, ultimateStrengthKn: 48, workingStrengthKn: 12, calculatedUltimateStrengthKn: 48,
  lengthMethod: "pole-disc", strengthMethod: "pole-disc", speciesKey: null, stressGrade: null, poleYear: null,
};
function snapshots(count = 6): PoleSnapshot[] {
  return Array.from({ length: count }, (_, index) => {
    const poleNumber = String(index).padStart(6, "0");
    const answers = createDefaultAssessmentAnswers();
    if (index === 1) answers["acceptable-weather"] = false;
    if (index === 2) answers["pole-not-condemned"] = false;
    return {
      id: `row-${index}`, poleNumber, answers,
      values: {
        poleNumber, poleDiscPresent: true, lengthAboveGroundM: index === 3 ? "9.7" : index === 4 ? "" : "9.6",
        poleDiscLengthM: "12", poleDiscStrengthKn: "48",
        circumferenceMm: "", speciesKey: "",
        occurrence: "Generally", criticality: "3",
      },
      measurements: index === 4 ? null : measurements,
    };
  });
}
function completed(rows: readonly PoleSnapshot[]) {
  const context = calculatorContext([...new Set(rows.map((row) => row.poleNumber))].map((poleNumber, index) =>
    poleRecord({ "pole-number": poleNumber, "soil-type": index === 5 ? null : "ad" })));
  const result = assessExcavationBatch(rows.map((row, index) => index === 4
    ? { answers: row.answers, poleNumber: row.poleNumber, measurementFailure: calculationFailure("invalid-input", "lengthAboveGroundM") }
    : {
      answers: row.answers,
      calculatorInput: {
        ...calculatorInput, poleNumber: row.poleNumber,
        onSiteEmbedmentDepthM: index === 3 ? 2.3 : calculatorInput.onSiteEmbedmentDepthM,
      },
    }), context);
  if (result.status !== "completed") throw new Error("Expected completed batch fixture.");
  return result;
}
function report(rows = snapshots()) {
  return buildBatchAssessmentReport({ result: completed(rows), snapshots: rows, contact, generatedAt: new Date("2026-01-02T03:04:05Z") });
}

describe("batch report snapshots", () => {
  it("preserves all five backend categories, exact details, shared counts and only per-pole exception references", () => {
    const rows = snapshots();
    const result = completed(rows);
    const data = buildBatchAssessmentReport({ result, snapshots: rows, contact });
    expect(data.summary).toEqual(result.summary);
    expect(data.poles.map((pole) => pole.outcome)).toEqual([
      "criteria-met", "weather-restricted", "criteria-not-met", "support-required", "invalid-input", "unable-to-assess",
    ]);
    expect(data.screeningAnswers).toHaveLength(10);
    expect(data.screeningAnswers[1]).toMatchObject({ reference: "Q2", yes: 5, no: 1 });
    expect(data.poles[1]?.exceptions).toEqual(["Q2: No"]);
    expect(data.poles[2]?.exceptions).toEqual(["Q10: No"]);
    expect(data.poles[0]?.exceptions).toEqual([]);
    expect(data.poles[0]?.calculatedSections.flatMap((section) => section.details)).toContainEqual({
      label: "Required before excavating", value: "2.4 m",
    });
    expect(data.poles[0]?.calculatedSections).toContainEqual(expect.objectContaining({
      title: "Derived pole measurements",
      details: expect.arrayContaining([
        { label: "Ultimate pole strength (working strength)", value: "48 kN (12 kN working)" },
      ]),
    }));
    expect(data.poles[3]?.reasons.join(" ")).toContain("at least 2.4 m");
    expect(data.poles[3]?.reasons.slice(0, 2)).toEqual([
      "The pole must be supported with the following number of blocks before excavation. The blocks must be > 2 tonnes.",
      "Number of blocks required: 2",
    ]);
    expect(data.disclaimers.join(" ")).toContain("Support required: the pole must be supported");
    expect(data.poles[4]?.reasons).toEqual([
      "Unable to complete this assessment with the available information. Consult Ausgrid or Mains Design.",
    ]);
    expect(data.poles[5]?.reasons.length).toBeGreaterThan(0);
    expect(data.poles[5]?.reasons).toEqual(["Unable to complete this assessment with the available information. Consult Ausgrid or Mains Design."]);
    expect(JSON.stringify(data.poles[5])).not.toContain("The pole record has no soil code");
    expect(data.disclaimers.join(" ").toLowerCase()).not.toContain("do not excavate");
    expect(data.disclaimers.join(" ")).toContain("consult Ausgrid");
    expect(data.poles.flatMap((pole) => pole.calculatedSections.flatMap((section) => section.details)).some(({ label }) => label === "Ground slope")).toBe(false);
    rows[0] = { ...rows[0]!, values: { ...rows[0]!.values, lengthAboveGroundM: "99" } };
    expect(data.poles[0]?.assessmentInputs.find(({ label }) => label === "Length of Pole Above Ground entered")?.value).toBe("9.6");
    expect(data.summary).not.toBe(result.summary);
  });

  it("retains invalid-request entries rather than silently dropping them", () => {
    const rows = snapshots(2);
    rows[1] = { ...rows[1]!, poleNumber: rows[0]!.poleNumber };
    const data = report(rows);
    expect(data.poles).toHaveLength(2);
    expect(data.poles.every((pole) => pole.outcome === "invalid-input" && pole.reasons.length > 0)).toBe(true);
  });

  it("rejects missing, reordered or mismatched snapshots explicitly", () => {
    const rows = snapshots();
    const result = completed(rows);
    for (const invalid of [rows.slice(1), [...rows].reverse(), rows.map((row) => ({ ...row, poleNumber: "different" }))]) {
      expect(() => buildBatchAssessmentReport({ result, snapshots: invalid, contact })).toThrow(/match/);
    }
  });

  it("represents all-Yes and all-No answers without changing backend summary arithmetic", () => {
    const rows = snapshots(2).map((row) => ({ ...row, answers: { ...createDefaultAssessmentAnswers(), "pole-not-condemned": false } }));
    const data = report(rows);
    expect(data.screeningAnswers[0]).toMatchObject({ yes: 2, no: 0 });
    expect(data.screeningAnswers[9]).toMatchObject({ yes: 0, no: 2 });
    expect(data.summary.criteriaMetPercentage).toBe(0);
  });
});

describe("batch PDF layout", () => {
  it("summarises each pole, its result and understandable screening exceptions before the detailed sections", () => {
    const data = report();
    const contents = createBatchAssessmentPdf(data).output();
    const summaryStart = contents.indexOf("(Pole results)");
    const detailStart = contents.indexOf("(Risk Assessment Answers)");
    expect(summaryStart).toBeGreaterThan(-1);
    expect(summaryStart).toBeLessThan(detailStart);
    const table = contents.slice(summaryStart, detailStart);
    expect(table).toContain("(Pole)");
    expect(table).toContain("(Result)");
    expect(table).toContain("(Reasons / screening exceptions)");
    for (const pole of data.poles) {
      expect(table).toContain(`(${pole.poleNumber})`);
    }
    expect(table).toContain("Q2: No");
    expect(table).toContain("Q10: No");
    expect(table).toContain("weather");
    expect(table).toContain("at least 2.4 m");
    expect(table).toContain("Unable to complete this assessment");
    expect(table).toContain("No screening exceptions or assessment reasons.");
  });

  it("continues an oversized summary reason across pages without losing its ending", () => {
    const data = report(snapshots(1));
    const pdf = createBatchAssessmentPdf({
      ...data,
      poles: [{ ...data.poles[0]!, outcome: "invalid-input", reasons: [`${"Long reason ".repeat(1200)}END-OF-SUMMARY-REASON`] }],
    });
    const contents = pdf.output();
    expect(contents.match(/\(Reasons \/ screening exceptions\)/g)!.length).toBeGreaterThan(1);
    const table = contents.slice(contents.indexOf("(Pole results)"), contents.indexOf("(Risk Assessment Answers)"));
    expect(table).toContain("END-OF-SUMMARY-REASON");
    expect(table.match(/\(000000\)/g)!.length).toBeGreaterThan(1);
    expect(table).not.toContain("No screening exceptions or assessment reasons.");
  });

  it("does not describe an unexplained non-passing result as having no issues", () => {
    const data = report(snapshots(1));
    const contents = createBatchAssessmentPdf({
      ...data,
      poles: [{ ...data.poles[0]!, outcome: "invalid-input", reasons: [], exceptions: [] }],
    }).output();
    const table = contents.slice(contents.indexOf("(Pole results)"), contents.indexOf("(Risk Assessment Answers)"));
    expect(table).toContain("No reason recorded; see pole details.");
    expect(table).not.toContain("No screening exceptions or assessment reasons.");
  });

  it("puts contractor details first and keeps only the percentage in the assessment summary", () => {
    const data = report();
    const contents = createBatchAssessmentPdf(data).output();
    expect(contents).toContain("%PDF-");
    expect(contents).toContain("TEA Assessment Outcome Report");
    expect(contents).toContain("Email this report to connections.technical.enquiries@Ausgrid.com.au and await acceptance response.");
    expect(contents).not.toContain("PRE-SCREENING ONLY - Ausgrid review and approval required before excavation.");
    expect(contents.indexOf("(Contractor contact)")).toBeLessThan(contents.indexOf("(Assessment summary)"));
    const summary = contents.slice(contents.indexOf("(Assessment summary)"), contents.indexOf("(Pole results)"));
    expect(summary).toContain(`${data.summary.criteriaMetPercentage}% of poles passed the checks`);
    expect(summary).not.toContain("(Total poles)");
    expect(summary).not.toContain("(Criteria met)");
    expect(summary).not.toContain("(Criteria not met)");
    expect(contents.match(/\(Contractor contact\)/g)).toHaveLength(1);
    expect(contents).not.toContain("(Assessment confirmation)");
    expect(contents).not.toContain("The user confirmed that they reviewed all ten");
    expect(contents).not.toContain("(Important information)");
    expect(contents).not.toContain("does not send or submit it to Ausgrid");
    expect(contents).not.toContain("(Shared calculation settings)");
    expect(contents).not.toContain("(Backfill)");
    expect(contents).not.toContain("(Shared screening answers)");
    expect(contents.match(/\(Risk Assessment Answers\)/g)).toHaveLength(1);
    expect(contents).toContain("Yes 5 / No 1");
    expect(contents).toContain("No screening exceptions.");
    expect(contents).toContain("Q2: No");
    let previous = -1;
    data.poles.forEach((pole, index) => {
      const position = contents.indexOf(`(Pole ${index + 1} of 6: ${pole.poleNumber})`);
      expect(position).toBeGreaterThan(previous);
      previous = position;
    });
    expect(batchAssessmentReportFilename(data)).toBe("TEA Results No company 2026-01-02T03-04-05-000Z.pdf");
    expect(batchAssessmentReportFilename({ ...data, contact: { ...data.contact, companyName: '  A/B: "Civil"  ' } }))
      .toBe("TEA Results A B Civil 2026-01-02T03-04-05-000Z.pdf");
  });

  it("keeps contractor contact close to the email instruction and uses the updated header colors", () => {
    const pdf = createBatchAssessmentPdf(report(snapshots(1)));
    const contents = pdf.output();
    const email = contents.match(/0\. 0\.4 0\.439 rg\n[\d.]+ ([\d.]+) Td\n\(Email this report to connections\.technical\.enquiries@Ausgrid\.com\.au and await acceptance response\.\) Tj/);
    const contactHeading = contents.match(/[\d.]+ ([\d.]+) Td\n\(Contractor contact\) Tj/);
    expect(email).not.toBeNull();
    expect(contactHeading).not.toBeNull();
    const gapMm = (Number(email![1]) - Number(contactHeading![1])) * 25.4 / 72;
    expect(gapMm).toBeGreaterThan(7);
    expect(gapMm).toBeLessThan(14);
    const pages = contents.split("endstream").filter((stream) => /Page \d+ of \d+/.test(stream));
    expect(pages).toHaveLength(pdf.getNumberOfPages());
    for (const page of pages) {
      const ribbon = page.match(/q\n\/(GS\d+) gs\n0\. 0\.31 0\.4 rg\n0\. [\d.]+ [\d.]+ -[\d.]+ re\nf\nQ/);
      expect(ribbon).not.toBeNull();
      const reference = contents.match(new RegExp(`/${ribbon![1]} (\\d+) 0 R`));
      expect(reference).not.toBeNull();
      expect(contents).toMatch(new RegExp(`${reference![1]} 0 obj\\n<<\\n/ca 0\\.8\\n>>`));
    }
  });

  it("alternates pole ribbons and repeats the same colour on continuation pages", () => {
    const data = report(snapshots(3));
    const contents = createBatchAssessmentPdf({
      ...data,
      poles: data.poles.map((pole, index) => index === 0 ? {
        ...pole,
        assessmentInputs: [{ label: "Long input", value: "long input ".repeat(1200) }],
      } : pole),
    }).output();
    const ribbonFor = (heading: string): string | undefined => {
      const page = contents.split("endstream").find((stream) => stream.includes(heading));
      expect(page).toBeDefined();
      const position = page!.indexOf(heading);
      expect(position).toBeGreaterThan(-1);
      return page!.slice(position).match(/\/GS\d+ gs\n([\d.]+ [\d.]+ [\d.]+ rg)/)?.[1];
    };
    const first = ribbonFor("(Pole 1 of 3: 000000)");
    const continued = ribbonFor("(Pole 1 of 3: 000000 \\(continued\\))");
    const second = ribbonFor("(Pole 2 of 3: 000001)");
    const third = ribbonFor("(Pole 3 of 3: 000002)");
    expect(first).toBeDefined();
    expect(first).toBe(continued);
    expect(second).toBeDefined();
    expect(first).not.toBe(second);
    expect(third).toBe(first);
  });

  it("starts pole details on a new page after the overview", () => {
    const contents = createBatchAssessmentPdf(report(snapshots(1))).output();
    const pages = contents.split("endstream");
    const answersPage = pages.findIndex((page) => page.includes("(Risk Assessment Answers)"));
    const polePage = pages.findIndex((page) => page.includes("(Pole 1 of 1: 000000)"));
    expect(answersPage).toBeGreaterThanOrEqual(0);
    expect(polePage).toBe(answersPage + 1);
    expect(pages[0]).not.toContain("(Pole 1 of 1: 000000)");
  });

  it("joins pole rows inside a rounded card with one 80%-opacity ribbon per page", () => {
    const data = report(snapshots(1));
    const pdf = createBatchAssessmentPdf({
      ...data,
      poles: [{
        ...data.poles[0]!,
        assessmentInputs: [{ label: "Long input", value: `${"long input ".repeat(1200)}END-OF-LONG-INPUT` }],
      }],
    });
    const pages = pdf.output().split("endstream").filter((page) => page.includes("(Pole 1 of 1: 000000"));
    expect(pages.length).toBeGreaterThan(1);
    expect(pdf.output()).toMatch(/\/ca 0\.8\b/);
    for (const page of pages) {
      const start = page.indexOf("(Pole 1 of 1: 000000");
      const before = page.slice(0, start);
      expect(before).toMatch(/ c\n[\s\S]*W\nn\n/);
      const headerOffset = page.slice(start).search(/q\n\/GS\d+ gs\n0\. 0\.31 0\.4 rg/);
      expect(headerOffset).toBeGreaterThan(-1);
      const ribbon = page.slice(start, start + headerOffset).match(/\/GS\d+ gs/g);
      expect(ribbon).toHaveLength(1);
      const card = page.slice(before.lastIndexOf("W\nn\n"), page.indexOf(ribbon![0], start));
      const fills = [...card.matchAll(/([\d.]+) [\d.]+ ([\d.]+) -[\d.]+ re\nf/g)];
      expect(fills.length).toBeGreaterThan(1);
      for (const fill of fills) {
        expect(Number(fill[1])).toBeCloseTo(18 * 72 / 25.4, 2);
        expect(Number(fill[2])).toBeCloseTo(174 * 72 / 25.4, 2);
      }
    }
  });

  it("shows question references and yes/no counts in a horizontal grid without repeating question text", () => {
    const data = report();
    const contents = createBatchAssessmentPdf(data).output();
    const grid = contents.slice(contents.indexOf("(Risk Assessment Answers)"), contents.indexOf("(Pole 1 of 6: 000000)"));
    for (const answer of data.screeningAnswers) {
      expect(grid.includes(`(${answer.reference})`)).toBe(true);
      expect(grid.includes(answer.question)).toBe(false);
    }
    expect(grid).toContain("(Yes 6 / No 0)");
    expect(grid).toContain("(Yes 5 / No 1)");
    const position = (reference: string): [number, number] => {
      const match = grid.match(new RegExp(`([\\d.]+) ([\\d.]+) Td\\n\\(${reference}\\) Tj`));
      expect(match).not.toBeNull();
      return [Number(match![1]), Number(match![2])];
    };
    const [x1, y1] = position("Q1");
    const [x2, y2] = position("Q2");
    const [, y6] = position("Q6");
    expect(x2).toBeGreaterThan(x1);
    expect(y2).toBe(y1);
    expect(y6).toBeLessThan(y1);
  });

  it("keeps a ten-pole report compact without dropping per-pole inputs or calculated details", () => {
    const data = report(snapshots(10));
    const pdf = createBatchAssessmentPdf(data);
    const contents = pdf.output();
    expect(pdf.getNumberOfPages()).toBeLessThanOrEqual(8);
    expect(contents).toContain("(Pole 10 of 10: 000009)");
    expect(contents).toContain("(Pole disc strength entered)");
    expect(contents).toContain("(Required before)");
    expect(contents).toContain("(excavating)");
    expect(contents).toContain("(Derived pole measurements)");
    expect(contents).toContain("(Site comparison)");
  });

  it("keeps oversized input values and their paired values identifiable across pages", () => {
    const data = report(snapshots(1));
    const contents = createBatchAssessmentPdf({
      ...data,
      poles: [{
        ...data.poles[0]!,
        assessmentInputs: [
          { label: "Long input", value: `${"long input ".repeat(1200)}END-OF-LONG-INPUT` },
          { label: "Paired input", value: "PAIRED-VALUE" },
          { label: "Following input", value: "FOLLOWING-VALUE" },
        ],
      }],
    }).output();
    expect(contents).toContain("END-OF-LONG-INPUT");
    expect(contents).toContain("PAIRED-VALUE");
    expect(contents).toContain("FOLLOWING-VALUE");
    expect(contents.match(/Pole 1 of 1: 000000/g)!.length).toBeGreaterThan(1);
    expect(contents).toContain("Assessment inputs \\(continued\\)");
  });

  it("keeps ordinary wrapped field labels with their values at page breaks", () => {
    const data = report(snapshots(1));
    const fields = Array.from({ length: 80 }, (_, index) => ({
      label: `${`Field ${index} with a long label `.repeat(index % 4 + 1)}END-OF-LABEL-${index}`,
      value: `FIELD-VALUE-${index}`,
    }));
    const pdf = createBatchAssessmentPdf({
      ...data,
      poles: [{ ...data.poles[0]!, assessmentInputs: fields }],
    });
    const pages = pdf.output().split("endstream");
    for (let index = 0; index < fields.length; index += 1) {
      const labelPage = pages.findIndex((page) => page.includes(`END-OF-LABEL-${index})`));
      const valuePage = pages.findIndex((page) => page.includes(`FIELD-VALUE-${index})`));
      expect(labelPage, `label ${index}`).toBeGreaterThan(-1);
      expect(valuePage, `value ${index}`).toBe(labelPage);
    }
  });

  it("keeps all text inside page bounds for 50 poles and oversized retained invalid values", () => {
    const rows = snapshots(batchAssessmentPolicy.maximumPoles);
    rows[4] = { ...rows[4]!, values: { ...rows[4]!.values, lengthAboveGroundM: `${"invalid ".repeat(1500)}END-OF-LONG-INPUT` } };
    const pdf = createBatchAssessmentPdf(report(rows));
    const contents = pdf.output();
    expect(pdf.getNumberOfPages()).toBeGreaterThan(2);
    expect(contents).toContain("(Pole 50 of 50: 000049)");
    expect(contents).toContain("END-OF-LONG-INPUT");
    const positions = [...contents.matchAll(/([-\d.]+) ([-\d.]+) Td\n\((.*?)\) Tj/g)];
    expect(positions.length).toBeGreaterThan(500);
    for (const [, , y, text] of positions) {
      if (text?.startsWith("Page ")) continue;
      const baselineMm = Number(y) * 25.4 / 72;
      expect(baselineMm).toBeGreaterThanOrEqual(17.9);
      expect(baselineMm).toBeLessThanOrEqual(279.1);
    }
    expect(contents).toContain(`Page ${pdf.getNumberOfPages()} of ${pdf.getNumberOfPages()}`);
  });

  it("flows short blocked-pole sections continuously rather than starting each on a new page", () => {
    const rows = snapshots(10).map((row) => ({
      ...row, answers: { ...createDefaultAssessmentAnswers(), "pole-not-condemned": false },
    }));
    const contents = createBatchAssessmentPdf(report(rows)).output();
    const pageStreams = contents.split("endstream");
    expect(pageStreams.some((stream) => (stream.match(/\(Pole \d+ of 10:/g) ?? []).length > 1)).toBe(true);
    expect(contents).toContain("Yes 0 / No 10");
  });
});
