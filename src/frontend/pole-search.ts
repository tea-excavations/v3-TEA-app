import { findPole, poleKey, searchPoleNumbers, type CalculatorContext, type Outcome, type PoleSearchPage } from "../index.js";

export function searchAvailablePoleNumbers(
  context: CalculatorContext, value: string, excluded: ReadonlySet<string>, offset: number,
): Outcome<PoleSearchPage> {
  const first = searchPoleNumbers(context, value, { offset, limit: 20 });
  if (first.status === "failed" || !excluded.size) return first;
  const prefix = poleKey(value);
  const exact = findPole(context.poles, value)?.["pole-number"];
  const excludedMatches = [...excluded].filter((number) =>
    findPole(context.poles, number) !== undefined
    && (exact !== undefined ? number === exact : prefix.length >= 3 && poleKey(number).startsWith(prefix)));
  const totalMatches = first.value.totalMatches - excludedMatches.length;
  const poleNumbers: string[] = [];
  let page = first.value;
  let cursor = offset;
  let lastScanned: string | undefined;
  while (true) {
    for (const number of page.poleNumbers) {
      cursor += 1;
      lastScanned = number;
      if (!excluded.has(number)) poleNumbers.push(number);
      if (poleNumbers.length === 20) break;
    }
    if (poleNumbers.length === 20 || page.nextOffset === null) break;
    const next = searchPoleNumbers(context, value, { offset: cursor, limit: 20 });
    if (next.status === "failed") return next;
    page = next.value;
  }
  // Keep the index cursor separate from the number of visible, unregistered matches.
  const last = lastScanned;
  const consumed = last === undefined ? totalMatches : cursor - excludedMatches.filter((number) => number <= last).length;
  return { status: "ok", value: { poleNumbers, totalMatches, nextOffset: consumed < totalMatches ? cursor : null } };
}
