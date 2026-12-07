import { describe, expect, test } from "vitest";
import { parseSapStrength, resolvePoleInfo } from "../src/core/data/pole-resolution.js";
import { createCalculatorContext } from "../src/core/data/calculator-context.js";
import { normalizeMaterial } from "../src/core/data/materials.js";
import { findPecMatch } from "../src/core/data/pec-lookup.js";
import { calculatorPolicy, type PecLookupKey } from "../src/core/models/calculator.js";
import { calculatorContext, calculatorInput, pecRecord, poleRecord } from "./fixtures/calculator.js";

const lookupKey: PecLookupKey = {
  material: "timber", soilCode: "ad", occurrence: "Generally", lengthM: 12, ultimateTipLoadKn: 48,
  backfill: calculatorPolicy.backfill, criticality: 3, groundSlope: 0, partialExcavationDepthM: 0.6,
};

describe("pole resolution", () => {
  test.each([["wood", "timber"], ["METAL", "steel"], ["Concrete", "concrete"], ["Titan", "titan"], ["Wagners", "wagner"]])("normalizes %s", (raw, material) => {
    expect(normalizeMaterial(raw)).toBe(material);
  });
  test.each(["48 KN", " 48 kN ", "48", "+48kn"])("parses SAP strength %s", (value) => {
    expect(parseSapStrength(value)).toEqual({ status: "ok", value: 48 });
  });
  test.each(["48 N", "48/64 KN", "NaN", "Infinity", "-48 KN", "48 KN extra"])("rejects SAP strength %s", (value) => {
    expect(parseSapStrength(value)).toMatchObject({ status: "failed", failure: { code: "invalid-strength-source" } });
  });
  test("prioritises disc measurements independently and retains raw SAP values", () => {
    expect(resolvePoleInfo(poleRecord(), { ...calculatorInput, onSitePoleLengthM: 15, onSitePoleStrengthKn: 16 })).toMatchObject({
      status: "ok", value: { resolvedPoleLengthM: 15, resolvedPoleStrengthKn: 16, lengthSource: "on-site", strengthSource: "on-site", sapPoleLengthM: 12, sapPoleStrengthText: "48 KN" },
    });
    expect(resolvePoleInfo(poleRecord(), { ...calculatorInput, onSitePoleLengthM: 15, onSitePoleStrengthKn: null })).toMatchObject({
      status: "failed", failure: { code: "no-usable-pole-strength" },
    });
  });
  test.each([null, 0])("does not use stored sources when explicit values are %s", (value) => {
    expect(resolvePoleInfo(poleRecord(), { ...calculatorInput, onSitePoleLengthM: value, onSitePoleStrengthKn: value })).toMatchObject({
      status: "failed", failure: { code: "no-usable-pole-length" },
    });
  });
  test.each([null, 0])("retains stored SAP length %s but does not resolve from it", (value) => {
    expect(resolvePoleInfo(poleRecord({ "sap-pole-length": value }), calculatorInput)).toMatchObject({ status: "ok", value: { lengthSource: "on-site" } });
    expect(resolvePoleInfo(poleRecord({ "sap-pole-length": value }), { ...calculatorInput, onSitePoleLengthM: null }))
      .toMatchObject({ status: "failed", failure: { code: "no-usable-pole-length" } });
  });
  test.each([null, "0 KN"])("retains stored SAP strength %s but does not resolve from it", (value) => {
    expect(resolvePoleInfo(poleRecord({ "sap-pole-asset-details-sap-ultimate-strength": value }), calculatorInput)).toMatchObject({ status: "ok", value: { strengthSource: "on-site" } });
    expect(resolvePoleInfo(poleRecord({ "sap-pole-asset-details-sap-ultimate-strength": value }), { ...calculatorInput, onSitePoleStrengthKn: 0 }))
      .toMatchObject({ status: "failed", failure: { code: "no-usable-pole-strength" } });
  });
  test("fails for missing, invalid or physically inconsistent sources", () => {
    expect(resolvePoleInfo(poleRecord({ "sap-pole-length": 0, "model-pole-length": null }), { ...calculatorInput, onSitePoleLengthM: 0 })).toMatchObject({ status: "failed", failure: { code: "no-usable-pole-length" } });
    expect(resolvePoleInfo(poleRecord({ "sap-pole-length": -1 }), { ...calculatorInput, onSitePoleLengthM: null })).toMatchObject({ status: "failed", failure: { code: "no-usable-pole-length" } });
    expect(resolvePoleInfo(poleRecord({ "sap-pole-asset-details-sap-ultimate-strength": null, "neara-ultimate-strength": null }), { ...calculatorInput, onSitePoleStrengthKn: null })).toMatchObject({ status: "failed", failure: { code: "no-usable-pole-strength" } });
    expect(resolvePoleInfo(poleRecord({ "sap-pole-length": 2 }), { ...calculatorInput, onSitePoleLengthM: null })).toMatchObject({ status: "failed", failure: { code: "no-usable-pole-length" } });
    expect(resolvePoleInfo(poleRecord({ "sap-pole-length": 2 }), { ...calculatorInput, onSitePoleLengthM: 2 })).toMatchObject({ status: "failed", failure: { code: "invalid-input" } });
    expect(resolvePoleInfo(poleRecord({ "sap-pole-length": -1, "sap-pole-asset-details-sap-ultimate-strength": "invalid" }), calculatorInput))
      .toMatchObject({ status: "ok", value: { lengthSource: "on-site", strengthSource: "on-site" } });
  });
  test("does not reinterpret unsupported material or missing soil", () => {
    expect(resolvePoleInfo(poleRecord({ "type-material": "unknown" }), calculatorInput)).toMatchObject({ status: "failed", failure: { code: "unsupported-material" } });
    expect(resolvePoleInfo(poleRecord({ "soil-type": null }), calculatorInput)).toMatchObject({ status: "failed", failure: { code: "missing-soil-code" } });
  });
});

describe("prepared PEC data", () => {
  test("matches normalized soil and collapses agreeing decision fields", () => {
    const context = calculatorContext([poleRecord()], { timber: [pecRecord(), pecRecord({ "soil-code": " AD ".trim(), "required-embedment-depth-ultimate": 99 })] });
    expect(findPecMatch(context.pec.get("timber")!, { ...lookupKey, soilCode: " AD " })).toMatchObject({ status: "ok", value: { matchedRowCount: 2, conflicting: false } });
  });
  test.each([{ "valid-calc": false }, { "required-embedment-depth-sustained-pe": 3 }])("rejects conflicting decision fields %s", (change) => {
    const context = calculatorContext([poleRecord()], { timber: [pecRecord(), pecRecord(change)] });
    expect(findPecMatch(context.pec.get("timber")!, lookupKey)).toMatchObject({ status: "failed", failure: { code: "ambiguous-pec-match" } });
  });
  test("returns typed missing-soil and missing-match failures", () => {
    const dataset = calculatorContext().pec.get("timber")!;
    expect(findPecMatch(dataset, { ...lookupKey, soilCode: "unknown" })).toMatchObject({ status: "failed", failure: { code: "unknown-soil-code" } });
    expect(findPecMatch(dataset, { ...lookupKey, lengthM: 12.1 })).toMatchObject({ status: "failed", failure: { code: "no-pec-match" } });
  });
  test.each([{ backfill: "Concrete" }, { criticality: 2 }, { "ground-slope": 1 }, { "partial-excavation-depth": 0.5 }])("does not borrow another PEC scenario %s", (change) => {
    const dataset = calculatorContext([poleRecord()], { timber: [pecRecord(change)] }).pec.get("timber")!;
    expect(findPecMatch(dataset, lookupKey)).toMatchObject({ status: "failed", failure: { code: "no-pec-match" } });
  });
  test.each([0, 4, -1, 1.5, null])("does not index unsupported PEC criticality %s", (criticality) => {
    const context = createCalculatorContext([poleRecord()], { timber: [pecRecord({ criticality })] });
    expect(context.status).toBe("ok");
    if (context.status !== "ok") throw new Error("Expected schema-valid PEC data.");
    const dataset = context.value.pec.get("timber");
    if (!dataset) throw new Error("Expected a timber dataset.");
    expect(findPecMatch(dataset, lookupKey)).toMatchObject({ status: "failed", failure: { code: "no-pec-match" } });
  });
  test.each(["2", undefined, NaN, Infinity])("rejects schema-invalid PEC criticality %s", (criticality) => {
    expect(createCalculatorContext([poleRecord()], {
      timber: [{ ...pecRecord(), criticality }],
    })).toMatchObject({ status: "failed", failure: { code: "invalid-dataset" } });
  });
  test("derives options independently of fixed calculator filters", () => {
    const dataset = calculatorContext([poleRecord()], { timber: [pecRecord(), pecRecord({ length: 15, "ultimate-tip-load": 16, backfill: "Concrete" })] }).pec.get("timber")!;
    expect(dataset.lengthsM).toEqual([12, 14, 15, 15.5, 17, 18.5, 20, 21.5, 23]);
    expect(dataset.strengthsKn).toEqual([16, 24, 32, 48, 64, 100]);
  });
  test("handles invalid external data without propagating schema errors", () => {
    for (const [poles, datasets] of [[null, {}], [[poleRecord()], { timber: null }], [[poleRecord(), poleRecord()], {}], [[poleRecord()], { timber: [pecRecord({ "pole-type": "Steel" })] }], [[poleRecord()], { timber: [{ secret: "private" }] }]]) {
      expect(createCalculatorContext(poles, datasets)).toMatchObject({ status: "failed", calculatorEligible: false, failure: { code: "invalid-dataset" } });
    }
  });
});