import type { CalculatorContext } from "../index.js";
import { findPole } from "../index.js";
import { searchAvailablePoleNumbers } from "./pole-search.js";

interface AutocompleteOptions {
  readonly input: HTMLInputElement;
  readonly matches: HTMLUListElement;
  readonly more: HTMLButtonElement;
  readonly status: HTMLElement;
  readonly context: () => CalculatorContext | undefined;
  readonly onInput: () => void;
  readonly onSelect: (number: string) => void;
  readonly onError: (message: string) => void;
  readonly excludedPoleNumbers?: () => ReadonlySet<string>;
}

export function createPoleAutocomplete(options: AutocompleteOptions): { dismiss: () => void; refresh: () => void } {
  const { input, matches, more, status } = options;
  let nextOffset: number | null = null;
  let activeIndex = -1;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let displayedCount = 0;
  const noMatchesMessage = options.excludedPoleNumbers
    ? "No available matching poles. Poles already in the register are hidden."
    : "No matching pole numbers. Check the number or try another prefix.";
  function dismiss(): void {
    if (timer !== null || !matches.hidden) status.textContent = "Suggestions dismissed. Continue typing or press Arrow Down to search.";
    if (timer !== null) clearTimeout(timer);
    timer = null;
    matches.hidden = true;
    more.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    activeIndex = -1;
  }
  function searchable(): boolean {
    const query = input.value.trim();
    return Boolean(options.context() && (query.length >= 3 || resolvedPole() !== undefined));
  }
  function resolvedPole(): string | undefined {
    const context = options.context();
    return context ? findPole(context.poles, input.value)?.["pole-number"] : undefined;
  }
  function select(number: string): void {
    if (options.excludedPoleNumbers?.().has(number)) { search(0); return; }
    dismiss();
    input.value = number;
    options.onSelect(number);
  }
  function search(offset: number): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const context = options.context();
    if (!context) return;
    const page = searchAvailablePoleNumbers(context, input.value.trim(), options.excludedPoleNumbers?.() ?? new Set(), offset);
    if (page.status === "failed") { options.onError(`${page.failure.code}: ${page.failure.message}`); return; }
    matches.replaceChildren();
    for (const number of page.value.poleNumbers) {
      const option = document.createElement("li");
      option.id = `${matches.id}-option-${matches.childElementCount}`;
      option.dataset.poleNumber = number;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", "false");
      option.textContent = number;
      option.addEventListener("click", () => select(number));
      matches.append(option);
    }
    activeIndex = -1;
    input.removeAttribute("aria-activedescendant");
    matches.hidden = page.value.poleNumbers.length === 0;
    input.setAttribute("aria-expanded", String(!matches.hidden));
    nextOffset = page.value.nextOffset;
    more.hidden = nextOffset === null;
    if (offset === 0) displayedCount = 0;
    status.textContent = page.value.totalMatches === 0
      ? noMatchesMessage
      : `${page.value.totalMatches} matches. Showing ${displayedCount + 1}-${displayedCount + page.value.poleNumbers.length}. Select a pole below.`;
    displayedCount += page.value.poleNumbers.length;
  }
  more.addEventListener("click", () => { if (nextOffset !== null) search(nextOffset); });
  input.addEventListener("input", () => {
    dismiss();
    options.onInput();
    if (!searchable()) {
      if (input.value.trim()) status.textContent = "Type at least three characters to see prefix suggestions.";
      return;
    }
    status.textContent = "Searching pole numbers...";
    timer = setTimeout(() => { timer = null; search(0); }, 180);
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { event.preventDefault(); dismiss(); return; }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (matches.hidden && searchable()) search(0);
      const children = Array.from(matches.children);
      if (matches.hidden || !children.length) return;
      const direction = event.key === "ArrowDown" ? 1 : -1;
      activeIndex = activeIndex < 0 ? (direction > 0 ? 0 : children.length - 1) : (activeIndex + direction + children.length) % children.length;
      children.forEach((child, index) => child.setAttribute("aria-selected", String(index === activeIndex)));
      const active = children[activeIndex];
      if (active) {
        input.setAttribute("aria-activedescendant", active.id);
        active.scrollIntoView({ block: "nearest" });
      }
      return;
    }
    if (event.key !== "Enter") return;
    event.preventDefault();
    const active = matches.hidden ? undefined : matches.children[activeIndex];
    const exact = resolvedPole();
    if (active instanceof HTMLElement && active.dataset.poleNumber) select(active.dataset.poleNumber);
    else if (exact !== undefined && !options.excludedPoleNumbers?.().has(exact)) select(exact);
    else {
      if (matches.hidden && searchable()) search(0);
      status.textContent = !matches.hidden ? "Choose a pole number from the suggestions."
        : input.value.trim().length < 3 && exact === undefined
          ? "Enter an exact pole number or at least three characters to see prefix suggestions." : noMatchesMessage;
    }
  });
  return { dismiss, refresh: () => { if (searchable()) search(0); else dismiss(); } };
}
