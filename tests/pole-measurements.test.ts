import { describe, expect, test } from "vitest";
import { createPoleSpeciesLookup, derivePoleMeasurements } from "../src/index.js";
import { calculatorContext, pecRecord, poleRecord } from "./fixtures/calculator.js";

const speciesRecords = [
  { key: "GI", description: "GI Ironbark, grey", "stress-grade": "S1", source: "A1-161311", "fb-mpa": 100 },
  { key: "SG", description: "SG Gum, spotted", "stress-grade": "S2", source: "A1-161311", "fb-mpa": 80 },
];

function speciesLookup() {
  const result = createPoleSpeciesLookup(speciesRecords);
  if (result.status === "failed") throw new Error(`Invalid species fixture: ${result.failure.code}`);
  return result.value;
}

function contextFor(material: string, lengths: number[], strengths: number[]) {
  const records = lengths.flatMap((length) => strengths.map((strength) => pecRecord({
    "pole-type": material, length, "ultimate-tip-load": strength,
  })));
  const datasets = material === "wood" ? { timber: records } : { steel: records };
  return calculatorContext([poleRecord({ "type-material": material })], datasets);
}

describe("pole species lookup", () => {
  test("normalizes species keys and rejects duplicate or malformed records", () => {
    expect(createPoleSpeciesLookup(speciesRecords)).toMatchObject({ status: "ok" });
    expect(createPoleSpeciesLookup([speciesRecords[0], { ...speciesRecords[0], key: "gi" }]))
      .toMatchObject({ status: "failed", failure: { code: "invalid-dataset" } });
    expect(createPoleSpeciesLookup([{ ...speciesRecords[0], "stress-grade": "S3" }]))
      .toMatchObject({ status: "failed", failure: { code: "invalid-dataset" } });
  });

  test("adds concrete S1 (100MPa) and S2 (80MPa) grade options flagged as not species-mapped", () => {
    const lookup = speciesLookup();
    expect(lookup.get("S1")).toMatchObject({
      key: "S1", description: "S1 = 100MPa", "stress-grade": "S1", "fb-mpa": 100, mapped: false,
    });
    expect(lookup.get("S2")).toMatchObject({
      key: "S2", description: "S2 = 80MPa", "stress-grade": "S2", "fb-mpa": 80, mapped: false,
    });
    expect(lookup.get("GI")).toMatchObject({ mapped: true });
    expect(lookup.get("SG")).toMatchObject({ mapped: true });
  });

  test("rejects dataset species keys that collide with a concrete grade option", () => {
    expect(createPoleSpeciesLookup([{ ...speciesRecords[0], key: "s1" }]))
      .toMatchObject({ status: "failed", failure: { code: "invalid-dataset" } });
  });
});

describe("flowchart pole measurements", () => {
  test("uses timber species and measured circumference/height, then rounds calculated values to PEC options", () => {
    const result = derivePoleMeasurements({
      material: "timber", poleDisc: null, lengthAboveGroundM: 10, circumferenceMm: 900, speciesKey: "sg", poleYear: 1985,
    }, contextFor("wood", [11, 12], [14, 16]), speciesLookup());

    expect(result).toMatchObject({
      status: "ok",
      value: {
        poleLengthM: 12, lengthAboveGroundM: 10, embedmentDepthM: 2,
        ultimateStrengthKn: 16, workingStrengthKn: 4, calculatedUltimateStrengthKn: expect.closeTo(14.76, 1),
        lengthMethod: "inferred", strengthMethod: "ns220-formula", speciesKey: "SG", stressGrade: "S2",
        poleYear: 1985,
      },
    });
  });

  test("uses S1 (100MPa) when timber species is absent and rounds an exact length tie down", () => {
    const result = derivePoleMeasurements({
      material: "timber", poleDisc: null, lengthAboveGroundM: 9.75, circumferenceMm: 900,
    }, contextFor("wood", [11, 12], [14, 16, 20]), speciesLookup());

    expect(result).toMatchObject({
      status: "ok",
      value: {
        poleLengthM: 11, embedmentDepthM: 1.25, ultimateStrengthKn: 20,
        stressGrade: "S1", speciesKey: null,
      },
    });
  });

  test.each([["S1", 20, 100], ["S2", 16, 80]])("treats concrete grade option %s as %i kN / %i MPa", (key, strength) => {
    const result = derivePoleMeasurements({
      material: "timber", poleDisc: null, lengthAboveGroundM: 9.75, circumferenceMm: 900, speciesKey: key.toLowerCase(),
    }, contextFor("wood", [11, 12], [14, 16, 20]), speciesLookup());

    expect(result).toMatchObject({
      status: "ok",
      value: { ultimateStrengthKn: strength, stressGrade: key, speciesKey: key },
    });
  });

  test("uses pole-disc length and strength and converts working strength to ultimate", () => {
    const result = derivePoleMeasurements({
      material: "steel", lengthAboveGroundM: 10, poleYear: 1990,
      poleDisc: { lengthM: 12, strengthKn: 4, strengthBasis: "working" },
    }, contextFor("steel", [12], [16]), speciesLookup());

    expect(result).toMatchObject({
      status: "ok",
      value: {
        poleLengthM: 12, embedmentDepthM: 2, ultimateStrengthKn: 16, workingStrengthKn: 4,
        calculatedUltimateStrengthKn: 16, lengthMethod: "pole-disc", strengthMethod: "pole-disc", poleYear: 1990,
      },
    });
  });

  test("derives timber disc strength from species when the disc has no kN value", () => {
    const result = derivePoleMeasurements({
      material: "timber", lengthAboveGroundM: 10, circumferenceMm: 900, speciesKey: "GI",
      poleDisc: { lengthM: 12, strengthKn: null },
    }, contextFor("wood", [12], [16, 20]), speciesLookup());

    expect(result).toMatchObject({
      status: "ok",
      value: {
        poleLengthM: 12, embedmentDepthM: 2, ultimateStrengthKn: 20,
        strengthMethod: "ns220-formula", stressGrade: "S1", speciesKey: "GI",
      },
    });
  });

  test("rounds calculated strength up to the lowest PEC option when it is below every option", () => {
    const result = derivePoleMeasurements({
      material: "timber", poleDisc: null, lengthAboveGroundM: 10, circumferenceMm: 500,
    }, contextFor("wood", [12], [16, 24]), speciesLookup());

    expect(result).toMatchObject({
      status: "ok",
      value: { ultimateStrengthKn: 16, calculatedUltimateStrengthKn: expect.closeTo(3.17, 2) },
    });
  });

  test("rounds up within 90-100% of a PEC option and otherwise rounds down", () => {
    const context = contextFor("wood", [12], [10, 14, 16, 24]);
    const derive = (circumferenceMm: number) => derivePoleMeasurements({
      material: "timber", poleDisc: null, lengthAboveGroundM: 10, circumferenceMm,
    }, context, speciesLookup());
    expect(derive(840)).toMatchObject({ status: "ok", value: { calculatedUltimateStrengthKn: expect.closeTo(15.0, 1), ultimateStrengthKn: 16 } });
    expect(derive(780)).toMatchObject({ status: "ok", value: { calculatedUltimateStrengthKn: expect.closeTo(12.0, 1), ultimateStrengthKn: 10 } });
    expect(derive(1500)).toMatchObject({ status: "ok", value: { ultimateStrengthKn: 24 } });
  });

  test("goes up to the next kN available for the length when the length and kN pair is missing", () => {
    const records = [
      ...[100, 140].map((strength) => pecRecord({ length: 10, "ultimate-tip-load": strength })),
      ...[24, 48].map((strength) => pecRecord({ length: 11, "ultimate-tip-load": strength })),
    ];
    const context = calculatorContext([poleRecord()], { timber: records });
    const derive = (circumferenceMm: number) => derivePoleMeasurements({
      material: "timber", poleDisc: null, lengthAboveGroundM: 8.5, circumferenceMm,
    }, context, speciesLookup());
    expect(derive(450)).toMatchObject({ status: "ok", value: { poleLengthM: 10, ultimateStrengthKn: 100 } });
  });

  test("is unavailable when no higher kN exists for the length, and out of scope when the estimated length exceeds the maximum", () => {
    const context = contextFor("wood", [12, 17], [16, 24]);
    expect(derivePoleMeasurements({
      material: "timber", poleDisc: null, lengthAboveGroundM: 10, circumferenceMm: 1500,
    }, calculatorContext([poleRecord()], { timber: [
      pecRecord({ length: 12, "ultimate-tip-load": 16 }), pecRecord({ length: 11, "ultimate-tip-load": 24 }),
    ] }), speciesLookup())).toMatchObject({
      status: "failed",
      failure: { code: "no-pec-match", message: "Pole length 12 (m) and strength 24 (kN) not available in PEC data." },
    });
    expect(derivePoleMeasurements({
      material: "timber", poleDisc: null, lengthAboveGroundM: 10, circumferenceMm: 1500,
    }, calculatorContext([poleRecord()], { timber: [
      pecRecord({ length: 12, "ultimate-tip-load": 16 }), pecRecord({ length: 11, "ultimate-tip-load": 24 }),
    ] }), speciesLookup())).toMatchObject({
      failure: { poleStrengthDiagnostics: { roundedUltimateStrengthKn: 24, minimumAvailableStrengthKn: 16 } },
    });
    expect(derivePoleMeasurements({
      material: "timber", poleDisc: null, lengthAboveGroundM: 16, circumferenceMm: 900,
    }, context, speciesLookup())).toMatchObject({ status: "failed", failure: { code: "pole-out-of-scope" } });
  });

  test("rejects a pole-disc length above the maximum and keeps formula lengths to PEC-backed values", () => {
    const context = contextFor("wood", [12, 15], [16, 24]);
    expect(derivePoleMeasurements({
      material: "timber", poleDisc: { lengthM: 18.5, strengthKn: 24, strengthBasis: "ultimate" }, lengthAboveGroundM: 10, circumferenceMm: null,
    }, context, speciesLookup())).toMatchObject({ status: "failed", failure: { code: "pole-out-of-scope" } });
    expect(derivePoleMeasurements({
      material: "timber", poleDisc: null, lengthAboveGroundM: 11.5, circumferenceMm: 1500,
    }, context, speciesLookup())).toMatchObject({ status: "ok", value: { poleLengthM: 12 } });
  });

  test("fails closed for unknown species and invalid measurement values", () => {
    const context = contextFor("wood", [12], [16]);
    expect(derivePoleMeasurements({
      material: "timber", poleDisc: null, lengthAboveGroundM: 10, circumferenceMm: 900, speciesKey: "unknown",
    }, context, speciesLookup())).toMatchObject({ status: "failed", failure: { code: "unknown-pole-species" } });
    expect(derivePoleMeasurements({
      material: "timber", poleDisc: null, lengthAboveGroundM: 0, circumferenceMm: 900,
    }, context, speciesLookup())).toMatchObject({ status: "failed", failure: { code: "invalid-input", field: "lengthAboveGroundM" } });
    expect(derivePoleMeasurements({
      material: "timber", poleDisc: null, lengthAboveGroundM: 10, circumferenceMm: 0,
    }, context, speciesLookup())).toMatchObject({ status: "failed", failure: { code: "invalid-input", field: "circumferenceMm" } });
  });

  test("returns an explicit future-support error for non-timber poles without usable disc strength", () => {
    const context = contextFor("steel", [12], [16]);
    for (const poleDisc of [null, { lengthM: 12, strengthKn: null }]) {
      const result = derivePoleMeasurements({ material: "steel", poleDisc, lengthAboveGroundM: 10 }, context, speciesLookup());
      expect(result).toMatchObject({
        status: "failed",
        failure: { code: "pole-formula-not-supported", message: expect.stringMatching(/not yet implemented.*future/i) },
      });
    }
  });

  test("rejects disc values outside available PEC options and requires circumference for formula strength", () => {
    const context = contextFor("wood", [12], [16]);
    expect(derivePoleMeasurements({
      material: "timber", lengthAboveGroundM: 10,
      poleDisc: { lengthM: 12, strengthKn: 3, strengthBasis: "working" },
    }, context, speciesLookup())).toMatchObject({ status: "failed", failure: { code: "invalid-input", field: "poleDisc.strengthKn" } });
    expect(derivePoleMeasurements({
      material: "timber", lengthAboveGroundM: 10, poleDisc: null,
    }, context, speciesLookup())).toMatchObject({ status: "failed", failure: { code: "invalid-input", field: "circumferenceMm" } });
  });
});
