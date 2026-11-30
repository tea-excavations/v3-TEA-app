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
});

describe("flowchart pole measurements", () => {
  test("uses timber species and measured circumference/height, then rounds calculated values to PEC options", () => {
    const result = derivePoleMeasurements({
      material: "timber", poleDisc: null, tipHeightAboveGroundM: 10, circumferenceMm: 900, speciesKey: "sg", poleYear: 1985,
    }, contextFor("wood", [11, 12], [14, 16]), speciesLookup());

    expect(result).toMatchObject({
      status: "ok",
      value: {
        poleLengthM: 12, tipHeightAboveGroundM: 10, embedmentDepthM: 2,
        ultimateStrengthKn: 14, workingStrengthKn: 3.5, calculatedUltimateStrengthKn: expect.closeTo(14.76, 1),
        lengthMethod: "inferred", strengthMethod: "ns220-formula", speciesKey: "SG", stressGrade: "S2",
        poleYear: 1985,
      },
    });
  });

  test("uses S2 when timber species is absent and rounds an exact length tie down", () => {
    const result = derivePoleMeasurements({
      material: "timber", poleDisc: null, tipHeightAboveGroundM: 9.75, circumferenceMm: 900,
    }, contextFor("wood", [11, 12], [14, 16]), speciesLookup());

    expect(result).toMatchObject({
      status: "ok",
      value: {
        poleLengthM: 11, embedmentDepthM: 1.25, ultimateStrengthKn: 14,
        stressGrade: "S2", speciesKey: null,
      },
    });
  });

  test("uses pole-disc length and strength and converts working strength to ultimate", () => {
    const result = derivePoleMeasurements({
      material: "steel", tipHeightAboveGroundM: 10, poleYear: 1990,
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
      material: "timber", tipHeightAboveGroundM: 10, circumferenceMm: 900, speciesKey: "GI",
      poleDisc: { lengthM: 12, strengthKn: null },
    }, contextFor("wood", [12], [16, 20]), speciesLookup());

    expect(result).toMatchObject({
      status: "ok",
      value: {
        poleLengthM: 12, embedmentDepthM: 2, ultimateStrengthKn: 16,
        strengthMethod: "ns220-formula", stressGrade: "S1", speciesKey: "GI",
      },
    });
  });

  test("preserves the calculated strength and minimum PEC option when no rounded strength is usable", () => {
    const result = derivePoleMeasurements({
      material: "timber", poleDisc: null, tipHeightAboveGroundM: 10, circumferenceMm: 500,
    }, contextFor("wood", [12], [16, 24]), speciesLookup());

    expect(result).toMatchObject({
      status: "failed",
      failure: {
        code: "no-usable-pole-strength",
        poleStrengthDiagnostics: {
          calculatedUltimateStrengthKn: expect.closeTo(2.53, 2),
          roundedUltimateStrengthKn: null,
          minimumAvailableStrengthKn: 16,
        },
      },
    });
  });

  test("fails closed for unknown species and invalid measurement values", () => {
    const context = contextFor("wood", [12], [16]);
    expect(derivePoleMeasurements({
      material: "timber", poleDisc: null, tipHeightAboveGroundM: 10, circumferenceMm: 900, speciesKey: "unknown",
    }, context, speciesLookup())).toMatchObject({ status: "failed", failure: { code: "unknown-pole-species" } });
    expect(derivePoleMeasurements({
      material: "timber", poleDisc: null, tipHeightAboveGroundM: 0, circumferenceMm: 900,
    }, context, speciesLookup())).toMatchObject({ status: "failed", failure: { code: "invalid-input", field: "tipHeightAboveGroundM" } });
    expect(derivePoleMeasurements({
      material: "timber", poleDisc: null, tipHeightAboveGroundM: 10, circumferenceMm: 0,
    }, context, speciesLookup())).toMatchObject({ status: "failed", failure: { code: "invalid-input", field: "circumferenceMm" } });
  });

  test("returns an explicit future-support error for non-timber poles without usable disc strength", () => {
    const context = contextFor("steel", [12], [16]);
    for (const poleDisc of [null, { lengthM: 12, strengthKn: null }]) {
      const result = derivePoleMeasurements({ material: "steel", poleDisc, tipHeightAboveGroundM: 10 }, context, speciesLookup());
      expect(result).toMatchObject({
        status: "failed",
        failure: { code: "pole-formula-not-supported", message: expect.stringMatching(/not yet implemented.*future/i) },
      });
    }
  });

  test("rejects disc values outside available PEC options and requires circumference for formula strength", () => {
    const context = contextFor("wood", [12], [16]);
    expect(derivePoleMeasurements({
      material: "timber", tipHeightAboveGroundM: 10,
      poleDisc: { lengthM: 12, strengthKn: 3, strengthBasis: "working" },
    }, context, speciesLookup())).toMatchObject({ status: "failed", failure: { code: "invalid-input", field: "poleDisc.strengthKn" } });
    expect(derivePoleMeasurements({
      material: "timber", tipHeightAboveGroundM: 10, poleDisc: null,
    }, context, speciesLookup())).toMatchObject({ status: "failed", failure: { code: "invalid-input", field: "circumferenceMm" } });
  });
});
