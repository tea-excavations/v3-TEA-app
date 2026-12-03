import { describe, expect, it } from "vitest";
import { searchAvailablePoleNumbers } from "../src/frontend/pole-search.js";
import { calculatorContext, poleRecord } from "./fixtures/calculator.js";

const numbers = Array.from({ length: 60 }, (_, index) => String(index).padStart(6, "0"));
const context = calculatorContext(numbers.map((number) => poleRecord({ "pole-number": number })));

describe("available pole suggestions", () => {
  it("fills pages after skipping registered poles without omissions or repeated suggestions", () => {
    const excluded = new Set(numbers.slice(0, 25));
    const first = searchAvailablePoleNumbers(context, "000", excluded, 0);
    expect(first).toEqual({ status: "ok", value: { poleNumbers: numbers.slice(25, 45), totalMatches: 35, nextOffset: 45 } });
    const second = searchAvailablePoleNumbers(context, "000", excluded, 45);
    expect(second).toEqual({ status: "ok", value: { poleNumbers: numbers.slice(45), totalMatches: 35, nextOffset: null } });
  });

  it("does not offer an empty next page when only excluded matches remain", () => {
    const result = searchAvailablePoleNumbers(context, "000", new Set(numbers.slice(20)), 0);
    expect(result).toEqual({ status: "ok", value: { poleNumbers: numbers.slice(0, 20), totalMatches: 20, nextOffset: null } });
  });

  it("hides an exact registered pole, restores it after removal and preserves leading zeros", () => {
    expect(searchAvailablePoleNumbers(context, "000000", new Set(["000000"]), 0)).toEqual({
      status: "ok", value: { poleNumbers: [], totalMatches: 0, nextOffset: null },
    });
    expect(searchAvailablePoleNumbers(context, "000000", new Set(), 0)).toMatchObject({
      status: "ok", value: { poleNumbers: ["000000"], totalMatches: 1 },
    });
  });

  it("counts only excluded poles matching the current search", () => {
    const result = searchAvailablePoleNumbers(context, "00001", new Set(["000000", "000010"]), 0);
    expect(result).toMatchObject({
      status: "ok", value: { poleNumbers: numbers.slice(11, 20), totalMatches: 9, nextOffset: null },
    });
  });

  it("handles all matching poles being registered without an empty More matches page", () => {
    expect(searchAvailablePoleNumbers(context, "00001", new Set(numbers.slice(10, 20)), 0)).toEqual({
      status: "ok", value: { poleNumbers: [], totalMatches: 0, nextOffset: null },
    });
  });
});
