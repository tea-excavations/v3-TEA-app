import { describe, expect, test } from "vitest";
import { getCalculatorOptions, searchPoleNumbers } from "../src/index.js";
import { calculatorContext, pecRecord, poleRecord } from "./fixtures/calculator.js";

const context = calculatorContext(["000123", "000124", "000125", "ABC123", "AB", "ABC", "XYZ123"].map((key) => poleRecord({ "pole-number": key })), {
  timber: [pecRecord(), pecRecord({ length: 15, "ultimate-tip-load": 16, backfill: "Concrete" })],
  steel: [pecRecord({ "pole-type": "Steel", length: 11, occurrence: "River Flats" })],
});

describe("future UI data helpers", () => {
  test("returns material-specific numeric options and global occurrences", () => {
    expect(getCalculatorOptions(context, "wood")).toEqual({ status: "ok", value: { lengthsM: [12, 14, 15, 15.5, 17, 18.5, 20, 21.5, 23], strengthsKn: [16, 24, 32, 48, 64, 100], occurrences: ["Generally", "River Flats"], criticalities: [1, 2, 3] } });
    expect(getCalculatorOptions(context, "metal")).toMatchObject({ status: "ok", value: { lengthsM: [11, 18.5, 20, 21.5, 22, 23, 24, 24.5, 26, 28, 30, 32, 34] } });
  });
  test("returns clean errors for unsupported or unavailable material", () => {
    expect(getCalculatorOptions(context, "unknown")).toMatchObject({ status: "failed", failure: { code: "unsupported-material" } });
    expect(getCalculatorOptions(context, 123)).toMatchObject({ status: "failed", failure: { code: "unsupported-material" } });
    expect(getCalculatorOptions(context, null)).toMatchObject({ status: "failed", failure: { code: "unsupported-material" } });
    expect(getCalculatorOptions(context, "titan")).toMatchObject({ status: "failed", failure: { code: "missing-pec-dataset" } });
  });
  test("pages all prefix matches while preserving leading zeros", () => {
    expect(searchPoleNumbers(context, " 000 ", { limit: 2 })).toEqual({ status: "ok", value: { poleNumbers: ["000123", "000124"], totalMatches: 3, nextOffset: 2 } });
    expect(searchPoleNumbers(context, "000", { limit: 2, offset: 2 })).toEqual({ status: "ok", value: { poleNumbers: ["000125"], totalMatches: 3, nextOffset: null } });
    expect(searchPoleNumbers(context, "000", { offset: 99 })).toMatchObject({ status: "ok", value: { poleNumbers: [], totalMatches: 3, nextOffset: null } });
  });
  test("an exact pole number wins over longer prefix matches, including short IDs", () => {
    expect(searchPoleNumbers(context, "ABC")).toEqual({ status: "ok", value: { poleNumbers: ["ABC"], totalMatches: 1, nextOffset: null } });
    expect(searchPoleNumbers(context, "AB")).toMatchObject({ status: "ok", value: { poleNumbers: ["AB"], totalMatches: 1 } });
    expect(searchPoleNumbers(context, "000123")).toMatchObject({ status: "ok", value: { poleNumbers: ["000123"] } });
  });
  test("matches pole numbers regardless of letter case and returns the stored spelling", () => {
    const mixed = calculatorContext(["Hinted 2e2a18e6566c", "HV30515"].map((key) => poleRecord({ "pole-number": key })));
    expect(searchPoleNumbers(mixed, "hv3051")).toMatchObject({ status: "ok", value: { poleNumbers: ["HV30515"], totalMatches: 1 } });
    expect(searchPoleNumbers(mixed, "hinted 2E2a")).toMatchObject({ status: "ok", value: { poleNumbers: ["Hinted 2e2a18e6566c"], totalMatches: 1 } });
    expect(searchPoleNumbers(mixed, "hv30515")).toMatchObject({ status: "ok", value: { poleNumbers: ["HV30515"], totalMatches: 1 } });
    expect(searchPoleNumbers(context, "abc123")).toMatchObject({ status: "ok", value: { poleNumbers: ["ABC123"], totalMatches: 1 } });
  });
  test("ignores hyphens typed in a pole number", () => {
    const contractor = calculatorContext(["SY10915", "SY10916", "SY20500"].map((key) => poleRecord({ "pole-number": key })));
    expect(searchPoleNumbers(contractor, "sy-10915")).toMatchObject({ status: "ok", value: { poleNumbers: ["SY10915"], totalMatches: 1 } });
    expect(searchPoleNumbers(contractor, "SY-109")).toMatchObject({ status: "ok", value: { poleNumbers: ["SY10915", "SY10916"], totalMatches: 2 } });
    expect(searchPoleNumbers(contractor, "SY-")).toMatchObject({ status: "ok", value: { poleNumbers: [], totalMatches: 0 } });
  });
  test("returns no suggestions for unknown or short prefixes", () => {
    expect(searchPoleNumbers(context, "ZZZ")).toMatchObject({ status: "ok", value: { poleNumbers: [], totalMatches: 0 } });
    expect(searchPoleNumbers(context, "00")).toMatchObject({ status: "ok", value: { poleNumbers: [], totalMatches: 0 } });
    expect(searchPoleNumbers(context, "00", { minimumPrefixLength: 2 })).toMatchObject({ status: "ok", value: { totalMatches: 3 } });
  });
  test("validates pagination and search input", () => {
    expect(searchPoleNumbers(context, 123).status).toBe("failed");
    for (const options of [{ limit: 0 }, { limit: 201 }, { offset: -1 }, { offset: NaN }, { minimumPrefixLength: 0 }]) {
      expect(searchPoleNumbers(context, "000", options).status).toBe("failed");
    }
  });
});