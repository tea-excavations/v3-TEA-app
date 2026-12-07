import type { PoleMaterial } from "../models/calculator.js";

export interface RealLifePoleOptions {
  readonly lengthsM: readonly number[];
  readonly strengthsKn: readonly number[];
}

// Discrete real-life lengths and strengths merged into each PEC dataset's option lists.
// Selection logic is unchanged; these values only extend what can be chosen and validated.
export const realLifePoleOptions: Readonly<Record<PoleMaterial, RealLifePoleOptions>> = Object.freeze({
  timber: { lengthsM: [14, 15.5, 17, 18.5, 20, 21.5, 23], strengthsKn: [24, 32, 48, 64, 100] },
  concrete: { lengthsM: [17, 18.5, 20, 21.5, 23, 24, 26, 28, 30, 32, 34, 36, 38], strengthsKn: [16, 24, 32, 40, 60, 80] },
  steel: {
    lengthsM: [18.5, 20, 21.5, 22, 23, 24, 24.5, 26, 28, 30, 32, 34],
    strengthsKn: [24, 40, 60, 80, 100, 120, 140, 160, 180, 200],
  },
  titan: { lengthsM: [18.5, 20, 21.5], strengthsKn: [16, 24] },
  wagner: { lengthsM: [], strengthsKn: [] },
});

// Strengths above this are shown as one dropdown entry, submitted as the representative value.
export const poleStrengthDisplayCapKn = 80;
export const poleStrengthCapRepresentativeKn = 100;
