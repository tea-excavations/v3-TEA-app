import type { PoleMaterial } from "../models/calculator.js";

export const poleMaterials: readonly PoleMaterial[] = Object.freeze(["timber", "concrete", "steel", "titan", "wagner"]);
export const pecDatasetFiles: Readonly<Record<PoleMaterial, string>> = Object.freeze({
  timber: "pec-timber.json", concrete: "pec-concrete.json", steel: "pec-steel.json",
  titan: "pec-titan.json", wagner: "pec-wagner.json",
});

const materialAliases: Readonly<Record<string, PoleMaterial>> = Object.freeze({
  timber: "timber", wood: "timber", concrete: "concrete", steel: "steel", metal: "steel",
  titan: "titan", wagner: "wagner", wagners: "wagner",
});

export function normalizeMaterial(value: unknown): PoleMaterial | undefined {
  const key = typeof value === "string" ? value.trim().toLowerCase() : undefined;
  return key && Object.hasOwn(materialAliases, key) ? materialAliases[key] : undefined;
}