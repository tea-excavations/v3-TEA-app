import { describe, expect, test } from "vitest";
import { assessPartialExcavation, type Criticality, type PoleMaterial } from "../src/index.js";
import { calculatorContext, calculatorInput, pecRecord, poleRecord } from "./fixtures/calculator.js";

describe("partial excavation calculator", () => {
	test.each<[Criticality, number, boolean]>([[1, 1.6, true], [2, 2.4, true], [3, 3.2, false]])("uses selected criticality %s without borrowing another level", (criticality, threshold, eligible) => {
		const context = calculatorContext([poleRecord()], { timber: [
			pecRecord({ criticality: 1, "required-embedment-depth-sustained-pe": 1 }),
			pecRecord({ criticality: 2, "required-embedment-depth-sustained-pe": 1.8 }),
			pecRecord({ criticality: 3, "required-embedment-depth-sustained-pe": 2.6 }),
		] });
		expect(assessPartialExcavation({ ...calculatorInput, criticality }, context)).toMatchObject({ status: "calculated", calculatorEligible: eligible, lookupKey: { criticality }, requiredDepthBeforeExcavatingM: threshold });
	});
	test("fails when the selected criticality is absent even if another level matches", () => {
		expect(assessPartialExcavation({ ...calculatorInput, criticality: 1 }, calculatorContext())).toMatchObject({ status: "failed", calculatorEligible: false, failure: { code: "no-pec-match" } });
	});
	test.each([[2.3, false], [2.4, true], [2.5, true]])("compares embedment %s at the exact threshold", (depth, eligible) => {
		const result = assessPartialExcavation({ ...calculatorInput, onSiteEmbedmentDepthM: depth }, calculatorContext());
		expect(result).toMatchObject({ status: "calculated", calculatorEligible: eligible, requiredDepthBeforeExcavatingM: 2.4, lookupKey: { backfill: "Cement Stabilised", criticality: 3, groundSlope: 0, partialExcavationDepthM: 0.6 } });
	});
	test("does not round a finer table threshold down to two decimals", () => {
		const context = calculatorContext([poleRecord()], { timber: [pecRecord({ "required-embedment-depth-sustained-pe": 1.755 })] });
		expect(assessPartialExcavation({ ...calculatorInput, onSiteEmbedmentDepthM: 2.35 }, context)).toMatchObject({ status: "calculated", calculatorEligible: false, requiredDepthBeforeExcavatingExactM: "2.355", embedmentMarginExactM: "-0.005" });
		expect(assessPartialExcavation({ ...calculatorInput, onSiteEmbedmentDepthM: 2.36 }, context)).toMatchObject({ status: "calculated", calculatorEligible: true });
	});
	test("passes at an exact two-decimal threshold", () => {
		const context = calculatorContext([poleRecord()], { timber: [pecRecord({ "required-embedment-depth-sustained-pe": 1.75 })] });
		expect(assessPartialExcavation({ ...calculatorInput, onSiteEmbedmentDepthM: 2.35 }, context)).toMatchObject({ status: "calculated", calculatorEligible: true, requiredDepthBeforeExcavatingExactM: "2.35", embedmentMarginExactM: "0" });
	});
	test("rejects an explicitly supplied pole length above 17 m before PEC lookup", () => {
		const context = calculatorContext([poleRecord({ "sap-pole-length": 18 })], {});
		expect(assessPartialExcavation({ ...calculatorInput, onSitePoleLengthM: 18 }, context)).toEqual({
			status: "failed", calculatorEligible: false,
			failure: { code: "pole-length-exceeds-limit", message: "Pole out of scope. Poles >17m can not be assessed with the TEA tool. Please download and send to Ausgrid for assistance on unsupported excavation." },
		});
	});
	test("reports the PEC strength ceiling when the pole strength is above every PEC value", () => {
		expect(assessPartialExcavation({ ...calculatorInput, onSitePoleStrengthKn: 64 }, calculatorContext())).toMatchObject({
			status: "failed",
			failure: { code: "pole-out-of-scope", message: "Pole out of scope. Poles >48kN can not be assessed with the TEA tool. Please download and send to Ausgrid for assistance on unsupported excavation." },
		});
	});
	test("steps up to the next kN available for the same length when the entered pair is missing", () => {
		expect(assessPartialExcavation({ ...calculatorInput, onSitePoleStrengthKn: 24 }, calculatorContext())).toMatchObject({
			status: "calculated",
			lookupKey: { lengthM: 12, ultimateTipLoadKn: 48 },
			requestedLookup: { lengthM: 12, ultimateTipLoadKn: 24 },
		});
	});
	test("climbs to a longer pole without going below the entered kN", () => {
		const context = calculatorContext([poleRecord()], { timber: [
			pecRecord({ length: 12, "ultimate-tip-load": 16 }),
			pecRecord({ length: 13, "ultimate-tip-load": 24 }),
			pecRecord({ length: 14, "ultimate-tip-load": 32, "required-embedment-depth-sustained-pe": 2.2 }),
		] });
		expect(assessPartialExcavation({ ...calculatorInput, onSitePoleStrengthKn: 32 }, context)).toMatchObject({
			status: "calculated",
			lookupKey: { lengthM: 14, ultimateTipLoadKn: 32 },
			requestedLookup: { lengthM: 12, ultimateTipLoadKn: 32 },
			requiredEmbedmentDepthSustainedPeM: 2.2,
		});
		expect(assessPartialExcavation({ ...calculatorInput, onSitePoleStrengthKn: 24 }, context)).toMatchObject({
			lookupKey: { lengthM: 13, ultimateTipLoadKn: 24 },
		});
	});
	test("picks the lowest kN at the first longer length that has one, skipping gaps and other criticalities", () => {
		const context = calculatorContext([poleRecord()], { timber: [
			pecRecord({ length: 12, "ultimate-tip-load": 16 }),
			pecRecord({ length: 13, "ultimate-tip-load": 48, criticality: 1 }),
			pecRecord({ length: 14, "ultimate-tip-load": 24 }),
			pecRecord({ length: 15, "ultimate-tip-load": 48, "required-embedment-depth-sustained-pe": 2.5 }),
			pecRecord({ length: 15, "ultimate-tip-load": 32, "required-embedment-depth-sustained-pe": 2.3 }),
		] });
		expect(assessPartialExcavation({ ...calculatorInput, onSitePoleStrengthKn: 32 }, context)).toMatchObject({
			status: "calculated",
			lookupKey: { lengthM: 15, ultimateTipLoadKn: 32 },
			requestedLookup: { lengthM: 12, ultimateTipLoadKn: 32 },
			requiredEmbedmentDepthSustainedPeM: 2.3,
		});
	});
	test("prefers a higher kN at the same length over a longer pole", () => {
		const context = calculatorContext([poleRecord()], { timber: [
			pecRecord({ length: 12, "ultimate-tip-load": 48 }),
			pecRecord({ length: 13, "ultimate-tip-load": 32 }),
		] });
		expect(assessPartialExcavation({ ...calculatorInput, onSitePoleStrengthKn: 32 }, context)).toMatchObject({
			lookupKey: { lengthM: 12, ultimateTipLoadKn: 48 },
		});
	});
	test("does not climb past 17 m", () => {
		const context = calculatorContext([poleRecord()], { timber: [
			pecRecord({ length: 12, "ultimate-tip-load": 16 }),
			pecRecord({ length: 18, "ultimate-tip-load": 32 }),
		] });
		expect(assessPartialExcavation({ ...calculatorInput, onSitePoleStrengthKn: 32 }, context)).toMatchObject({
			status: "failed",
			failure: { code: "no-pec-match" },
		});
	});
	test("does not report a substitution when the entered pair matches exactly", () => {
		expect(assessPartialExcavation(calculatorInput, calculatorContext())).not.toHaveProperty("requestedLookup");
	});
	test("allows an explicitly supplied pole length of exactly 17 m to continue through the PEC assessment", () => {
		const context = calculatorContext([poleRecord({ "sap-pole-length": 17 })], {
			timber: [pecRecord({ length: 17 })],
		});
		expect(assessPartialExcavation({ ...calculatorInput, onSitePoleLengthM: 17 }, context)).toMatchObject({
			status: "calculated", calculatorEligible: true, pole: { resolvedPoleLengthM: 17, lengthSource: "on-site" },
		});
	});
	test("applies the length limit to the prioritised disc value rather than the stored SAP length", () => {
		const context = calculatorContext([poleRecord({ "sap-pole-length": 18 })]);
		expect(assessPartialExcavation(calculatorInput, context)).toMatchObject({
			status: "calculated", pole: { resolvedPoleLengthM: 12, lengthSource: "on-site" },
		});
		expect(assessPartialExcavation({ ...calculatorInput, onSitePoleLengthM: 18 }, calculatorContext()))
			.toMatchObject({ status: "failed", failure: { code: "pole-length-exceeds-limit" } });
	});
	test("avoids floating-point addition errors at equality", () => {
		const context = calculatorContext([poleRecord()], { timber: [pecRecord({ "required-embedment-depth-sustained-pe": 0.1 })] });
		expect(assessPartialExcavation({ ...calculatorInput, onSiteEmbedmentDepthM: 0.7 }, context)).toMatchObject({ status: "calculated", calculatorEligible: true, embedmentMarginM: 0, requiredDepthBeforeExcavatingExactM: "0.7" });
	});
	test.each<[PoleMaterial, string]>([["timber", "wood"], ["concrete", "Concrete"], ["steel", "metal"], ["titan", "Titan"], ["wagner", "Wagners"]])("selects %s material using %s", (material, alias) => {
		const context = calculatorContext([poleRecord({ "type-material": alias })], { [material]: [pecRecord({ "pole-type": alias })] });
		expect(assessPartialExcavation(calculatorInput, context)).toMatchObject({ status: "calculated", pole: { material } });
	});
	test.each([false, null])("fails closed for valid-calc=%s", (value) => {
		const context = calculatorContext([poleRecord()], { timber: [pecRecord({ "valid-calc": value })] });
		expect(assessPartialExcavation(calculatorInput, context)).toMatchObject({ status: "failed", calculatorEligible: false, failure: { code: "invalid-pec-calculation" } });
	});
	test.each([null, -1])("fails closed for required PE depth %s", (value) => {
		const context = calculatorContext([poleRecord()], { timber: [pecRecord({ "required-embedment-depth-sustained-pe": value })] });
		expect(assessPartialExcavation(calculatorInput, context)).toMatchObject({ status: "failed", calculatorEligible: false, failure: { code: "invalid-required-depth" } });
	});
	test("allows nonnegative zero depth only when valid-calc is true", () => {
		const context = calculatorContext([poleRecord()], { timber: [pecRecord({ "required-embedment-depth-sustained-pe": 0 })] });
		expect(assessPartialExcavation({ ...calculatorInput, onSiteEmbedmentDepthM: 0.6 }, context)).toMatchObject({ status: "calculated", calculatorEligible: true, requiredDepthBeforeExcavatingM: 0.6 });
	});
	test("returns clean errors for unavailable poles, datasets and invalid selections", () => {
		expect(assessPartialExcavation({ ...calculatorInput, poleNumber: "missing" }, calculatorContext())).toMatchObject({ status: "failed", failure: { code: "pole-not-found" } });
		expect(assessPartialExcavation(calculatorInput, calculatorContext([poleRecord()], {}))).toMatchObject({ status: "failed", failure: { code: "missing-pec-dataset" } });
		expect(assessPartialExcavation({ ...calculatorInput, occurrence: "invented" }, calculatorContext())).toMatchObject({ status: "failed", failure: { code: "invalid-input", field: "occurrence" } });
		expect(assessPartialExcavation({ ...calculatorInput, onSitePoleLengthM: 12.1 }, calculatorContext())).toMatchObject({ status: "failed", failure: { code: "invalid-input", field: "onSitePoleLengthM" } });
	});
	test("does not use stored SAP length to invent an exact-match candidate", () => {
		const context = calculatorContext([poleRecord({ "sap-pole-length": 13 })], {
			timber: [pecRecord({ length: 13, criticality: 2 })],
		});
		expect(assessPartialExcavation({ ...calculatorInput, onSitePoleLengthM: null }, context)).toMatchObject({ status: "failed", calculatorEligible: false, failure: { code: "no-usable-pole-length" } });
		expect(assessPartialExcavation({ ...calculatorInput, onSitePoleLengthM: 13 }, context)).toMatchObject({ status: "failed", calculatorEligible: false, failure: { code: "no-pec-match" } });
	});
	test("uses supplied disc values over SAP for the lookup and does not fall back on a mismatch", () => {
		const context = calculatorContext([poleRecord()], { timber: [
			pecRecord(), pecRecord({ length: 15, "ultimate-tip-load": 16, "required-embedment-depth-sustained-pe": 2.5 }),
		] });
		expect(assessPartialExcavation({ ...calculatorInput, onSitePoleLengthM: 15, onSitePoleStrengthKn: 16 }, context))
			.toMatchObject({ status: "calculated", calculatorEligible: false, pole: { lengthSource: "on-site", strengthSource: "on-site" }, lookupKey: { lengthM: 15, ultimateTipLoadKn: 16 } });
		expect(assessPartialExcavation({ ...calculatorInput, onSitePoleLengthM: 15, onSitePoleStrengthKn: 48 }, context))
			.toMatchObject({ status: "failed", failure: { code: "pole-out-of-scope", message: expect.stringContaining("Poles >16kN") } });
	});
	test("collapses identical matches but never selects a favorable conflicting row", () => {
		const identical = calculatorContext([poleRecord()], { timber: [pecRecord(), pecRecord()] });
		expect(assessPartialExcavation(calculatorInput, identical)).toMatchObject({ status: "calculated", matchedRowCount: 2 });
		const conflicting = calculatorContext([poleRecord()], { timber: [pecRecord(), pecRecord({ "required-embedment-depth-sustained-pe": 3 })] });
		expect(assessPartialExcavation(calculatorInput, conflicting)).toMatchObject({ status: "failed", calculatorEligible: false, failure: { code: "ambiguous-pec-match" } });
	});
	test("resolves both on-site fallbacks in an integrated lookup", () => {
		const context = calculatorContext([poleRecord({ "sap-pole-length": 0, "sap-pole-asset-details-sap-ultimate-strength": "0 KN" })]);
		expect(assessPartialExcavation(calculatorInput, context)).toMatchObject({ status: "calculated", pole: { lengthSource: "on-site", strengthSource: "on-site" } });
	});
	test("does not resolve length or strength from Neara when SAP and disc values are absent", () => {
		const context = calculatorContext([poleRecord({ "sap-pole-length": null, "sap-pole-asset-details-sap-ultimate-strength": null })], { timber: [pecRecord({ length: 11, "ultimate-tip-load": 32 })] });
		expect(assessPartialExcavation({ ...calculatorInput, onSitePoleLengthM: null, onSitePoleStrengthKn: null }, context)).toMatchObject({ status: "failed", failure: { code: "no-usable-pole-length" } });
	});
	test("does not silently skip malformed SAP strength or substitute unknown soil", () => {
		expect(assessPartialExcavation({ ...calculatorInput, onSitePoleStrengthKn: null }, calculatorContext([poleRecord({ "sap-pole-asset-details-sap-ultimate-strength": "48 N" })]))).toMatchObject({ status: "failed", failure: { code: "no-usable-pole-strength" } });
		expect(assessPartialExcavation(calculatorInput, calculatorContext([poleRecord({ "soil-type": "unknown" })]))).toMatchObject({ status: "failed", failure: { code: "unknown-soil-code" } });
	});
	test("contains unexpected errors at the public boundary without exposing internals", () => {
		const context = calculatorContext();
		const brokenContext = { ...context, poles: { get: () => { throw new Error("private source record"); } } } as unknown as typeof context;
		const result = assessPartialExcavation(calculatorInput, brokenContext);
		expect(result).toEqual({ status: "failed", calculatorEligible: false, failure: { code: "unexpected-error", message: "Unable to complete this assessment with the available information. Consult Ausgrid or Mains Design." } });
	});
});
