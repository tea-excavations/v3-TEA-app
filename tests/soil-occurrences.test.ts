import { describe, expect, it } from "vitest";
import { getCalculatorOptions } from "../src/index.js";
import {
  availableDefaultOccurrence, availableOccurrenceOptions, poleOccurrences,
} from "../src/frontend/assessment-form.js";
import { addPoleDraft } from "../src/frontend/batch-form.js";
import { calculatorContext, pecRecord, poleRecord } from "./fixtures/calculator.js";

const context = calculatorContext(
  [
    poleRecord({ "pole-number": "BOTH", "soil-type": "ad" }),
    poleRecord({ "pole-number": "DRAIN", "soil-type": "be" }),
    poleRecord({ "pole-number": "OTHER", "soil-type": "zz" }),
    poleRecord({ "pole-number": "UNKNOWN", "soil-type": "nope" }),
    poleRecord({ "pole-number": "NOSOIL", "soil-type": null }),
  ],
  {
    timber: [
      pecRecord({ "soil-code": "ad", occurrence: "Generally" }),
      pecRecord({ "soil-code": "ad", occurrence: "Drainage" }),
      pecRecord({ "soil-code": "be", occurrence: "Drainage" }),
      pecRecord({ "soil-code": "zz", occurrence: "Scattered Outcrops" }),
    ],
  },
);

function occurrencesFor(soilCode: string | null | undefined): readonly string[] {
  const options = getCalculatorOptions(context, "wood", soilCode);
  if (options.status === "failed") throw new Error(options.failure.code);
  return options.value.occurrences;
}

describe("soil-specific occurrence options", () => {
  it("returns only the occurrences the PEC data has for the soil code", () => {
    expect(occurrencesFor("ad")).toEqual(["Drainage", "Generally"]);
    expect(occurrencesFor(" BE ")).toEqual(["Drainage"]);
    expect(occurrencesFor("zz")).toEqual(["Scattered Outcrops"]);
  });

  it("returns no occurrences for unknown or missing soil codes and every occurrence when no soil code is given", () => {
    expect(occurrencesFor("nope")).toEqual([]);
    expect(occurrencesFor(null)).toEqual([]);
    expect(occurrencesFor(undefined)).toEqual(context.occurrences);
  });

  it("offers only allowed occurrences and falls back to Generally when none apply", () => {
    expect(availableOccurrenceOptions(occurrencesFor("ad"))).toEqual(["Drainage", "Generally"]);
    expect(availableOccurrenceOptions(occurrencesFor("be"))).toEqual(["Drainage"]);
    for (const soil of ["zz", "nope", null]) expect(availableOccurrenceOptions(occurrencesFor(soil))).toEqual(["Generally"]);
  });

  it("defaults to Generally only when it is offered for the pole's soil code", () => {
    expect(availableDefaultOccurrence(poleOccurrences(context, "BOTH"))).toBe("Generally");
    expect(availableDefaultOccurrence(poleOccurrences(context, "OTHER"))).toBe("Generally");
    expect(availableDefaultOccurrence(poleOccurrences(context, "UNKNOWN"))).toBe("Generally");
    expect(availableDefaultOccurrence(poleOccurrences(context, "NOSOIL"))).toBe("Generally");
    expect(availableDefaultOccurrence(poleOccurrences(context, "DRAIN"))).toBe("");
    expect(poleOccurrences(context, "MISSING")).toEqual([]);
  });

  it("gives each batch pole a default based on its own soil code", () => {
    const empty = { rows: [], confirmed: false, nextRowId: 1, questions: {} } as unknown as Parameters<typeof addPoleDraft>[0];
    const drain = addPoleDraft(empty, "DRAIN", poleOccurrences(context, "DRAIN"));
    const both = addPoleDraft(empty, "BOTH", poleOccurrences(context, "BOTH"));
    expect(drain.status === "ok" && drain.draft.rows[0]?.values.occurrence).toBe("");
    expect(both.status === "ok" && both.draft.rows[0]?.values.occurrence).toBe("Generally");
  });
});
