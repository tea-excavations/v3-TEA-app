import { batchAssessmentPolicy, findPole, getCalculatorOptions, poleKey, type CalculatorContext, type PoleRecord } from "../index.js";
import type { BatchDraft } from "./batch-form.js";

export type PoleAvailability =
  | { readonly status: "ok"; readonly record: PoleRecord }
  | { readonly status: "not-found"; readonly message: string }
  | { readonly status: "unavailable"; readonly message: string; readonly record: PoleRecord };

export function poleAvailability(context: CalculatorContext, number: string): PoleAvailability {
  const record = findPole(context.poles, number);
  if (!record) return { status: "not-found", message: "Not found. Check the pole number." };
  const available = getCalculatorOptions(context, record["type-material"]);
  if (available.status === "failed") {
    return { status: "unavailable", message: `${available.failure.code}. ${available.failure.message}`, record };
  }
  return { status: "ok", record };
}

export interface PasteEntry {
  readonly line: number;
  readonly number: string;
  readonly status: "ready" | "not-found" | "unavailable" | "registered" | "duplicate" | "columns" | "limit";
  readonly message: string;
  readonly record?: PoleRecord;
}

export function checkPoleList(text: string, draft: BatchDraft, context: CalculatorContext): readonly PasteEntry[] {
  const entries: PasteEntry[] = [];
  const seen = new Set<string>();
  const registered = new Set(draft.rows.map((row) => poleKey(row.poleNumber)));
  const remaining = batchAssessmentPolicy.maximumPoles - draft.rows.length;
  let ready = 0;
  for (const [index, raw] of text.split(/\r\n|\n|\r/).entries()) {
    const number = raw.trim();
    if (!number) continue;
    const line = index + 1;
    if (raw.includes("\t")) {
      entries.push({ line, number, status: "columns", message: "Multiple columns detected. Copy one column only." });
      continue;
    }
    const key = poleKey(number);
    if (seen.has(key)) {
      entries.push({ line, number, status: "duplicate", message: "Duplicate in pasted list." });
      continue;
    }
    seen.add(key);
    if (registered.has(key)) {
      entries.push({ line, number, status: "registered", message: "Already in the register." });
      continue;
    }
    const availability = poleAvailability(context, number);
    if (availability.status !== "ok") {
      entries.push({ line, number, status: availability.status, message: availability.message,
        ...(availability.status === "unavailable" ? { record: availability.record } : {}) });
      continue;
    }
    const canonical = availability.record["pole-number"];
    if (ready >= remaining) {
      entries.push({ line, number: canonical, status: "limit", message: `Beyond the ${batchAssessmentPolicy.maximumPoles}-pole report limit.`, record: availability.record });
      continue;
    }
    ready += 1;
    entries.push({ line, number: canonical, status: "ready", message: "Ready to add.", record: availability.record });
  }
  return entries;
}
