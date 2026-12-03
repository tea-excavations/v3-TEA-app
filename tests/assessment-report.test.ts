import { describe, expect, it } from "vitest";
import {
  assessmentInputDetails,
  validateReportContact,
  type ReportContactInput,
} from "../src/frontend/assessment-report.js";

const contactInput: ReportContactInput = {
  contractorName: " Alex Contractor ",
  companyName: " Example Civil ",
  email: " alex@example.com ",
  phone: "",
};

describe("assessment report contact validation", () => {
  it("trims and returns required contact details while keeping company and phone optional", () => {
    expect(validateReportContact(contactInput)).toEqual({
      status: "valid",
      contact: {
        contractorName: "Alex Contractor",
        companyName: "Example Civil",
        email: "alex@example.com",
        phone: null,
      },
    });
  });

  it("reports missing required fields, invalid email, and overlong optional fields", () => {
    const result = validateReportContact({
      contractorName: "  ",
      companyName: "x".repeat(121),
      email: "not-an-email",
      phone: "x".repeat(41),
    });
    expect(result).toMatchObject({
      status: "invalid",
      errors: [
        { field: "contractorName", message: expect.stringContaining("name") },
        { field: "email", message: expect.stringContaining("email") },
        { field: "companyName", message: expect.stringContaining("120") },
        { field: "phone", message: expect.stringContaining("40") },
      ],
    });
  });
});

describe("assessment input details", () => {
  it("does not report disabled pole-disc/formula values as active inputs", () => {
    const details = assessmentInputDetails({
      poleNumber: "000123", poleDiscPresent: false, tipHeightAboveGroundM: "9.6",
      poleDiscLengthM: "12", poleDiscStrengthKn: "16", circumferenceMm: "900",
      speciesKey: "TEST", occurrence: "Generally", criticality: "2",
    });
    expect(details).toContainEqual({ label: "Pole disc length entered", value: "Not provided" });
    expect(details).toContainEqual({ label: "Pole disc strength entered", value: "Not provided" });
    expect(details).toContainEqual({ label: "Circumference entered", value: "900 mm" });
    expect(details).toContainEqual({ label: "Species entered", value: "TEST" });
  });
});
