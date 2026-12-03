import { describe, expect, test } from "vitest";
import { assessRisk, validateAssessmentInput } from "../src/index.js";

const input = { poleNumber: "000123", poleLengthM: 12, measuredEmbedmentDepthM: 2 };

describe("risk assessment foundation", () => {
	test("does not claim an engineering assessment without rules", () => {
		expect(assessRisk(input)).toEqual({ status: "not-assessed", reason: "engineering-rules-not-configured" });
	});
	test.each([0, -1, NaN, Infinity])("rejects invalid pole length %s", (poleLengthM) => {
		expect(assessRisk({ ...input, poleLengthM }).status).toBe("invalid-input");
	});
	test("rejects missing identifiers and impossible embedment", () => {
		expect(validateAssessmentInput({ ...input, poleNumber: " ", measuredEmbedmentDepthM: 12 }).map((issue) => issue.field))
			.toEqual(["poleNumber", "measuredEmbedmentDepthM"]);
	});
});
