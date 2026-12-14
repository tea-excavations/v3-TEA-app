import type { OutcomeDetail } from "./assessment-outcome.js";
import type { AssessmentDiagnostic } from "./assessment-diagnostics.js";

export function detailSection(title: string, details: readonly OutcomeDetail[], className = "outcome-facts"): HTMLElement {
  const section = document.createElement("details");
  section.className = className;
  const summary = document.createElement("summary");
  summary.textContent = title;
  const list = document.createElement("dl");
  for (const detail of details) {
    const label = document.createElement("dt");
    label.textContent = detail.label;
    const value = document.createElement("dd");
    value.textContent = detail.value;
    list.append(label, value);
  }
  section.append(summary, list);
  return section;
}

const noticeHeadings: readonly [RegExp, string][] = [
  [/^Pole out of scope\.\s+/, "Pole out of scope"],
  [/^Pole length .+ not available in PEC data\.?$/, "Pole size not available in PEC data"],
  [/^The pole must be supported with /, "Support blocks required"],
];

/** Splits a calculator reason into a short headline and detail when it is one of the known scope/data notices. */
export function noticeParts(reason: string): { readonly title: string; readonly detail: string } | null {
  for (const [pattern, title] of noticeHeadings) {
    if (pattern.test(reason)) return { title, detail: reason.replace(/^Pole out of scope\.\s+/, "") };
  }
  return null;
}

export function reasonNotice(title: string, detail: string, extra?: HTMLElement): HTMLElement {
  const section = document.createElement("div");
  section.className = "reason-notice";
  section.setAttribute("role", "note");
  const icon = document.createElement("span");
  icon.className = "reason-notice-icon";
  icon.textContent = "!";
  icon.setAttribute("aria-hidden", "true");
  const copy = document.createElement("div");
  copy.className = "reason-notice-copy";
  const heading = document.createElement("strong");
  heading.textContent = title;
  const paragraph = document.createElement("p");
  paragraph.textContent = detail;
  copy.append(heading, paragraph);
  if (extra) copy.append(extra);
  section.append(icon, copy);
  return section;
}

export function supportBlocksTable(requirement: { readonly blocksRequired: number }): HTMLTableElement {
  const table = document.createElement("table");
  table.className = "support-blocks-table";
  const head = table.createTHead().insertRow();
  const column = document.createElement("th");
  column.scope = "col";
  column.textContent = "Number of blocks required";
  head.append(column);
  table.createTBody().insertRow().insertCell().textContent = String(requirement.blocksRequired);
  return table;
}

export const blockSupportInformation = Object.freeze({
  title: "Mechanical support required",
  text: "The base of the pole is required to be mechanically supported to prevent movement. A concrete block support design is required to be completed and submitted as part of the Ausgrid approvals process.",
});

// The trigger stays hidden until help-popover.ts registers it, so without popover support the panel simply stays visible.
export function blockSupportHelp(id: string): { readonly button: HTMLButtonElement; readonly panel: HTMLElement } {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "help-trigger information-trigger";
  button.dataset.help = id;
  button.setAttribute("aria-label", "Show pole support information");
  button.hidden = true;
  const icon = document.createElement("span");
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = "i";
  button.append(icon);
  const panel = document.createElement("div");
  panel.id = id;
  panel.className = "help-text support-information-help";
  const heading = document.createElement("strong");
  heading.textContent = blockSupportInformation.title;
  const paragraph = document.createElement("p");
  paragraph.textContent = blockSupportInformation.text;
  panel.append(heading, paragraph);
  return { button, panel };
}

export function safetyGuidance(message: string): HTMLElement {
  const section = document.createElement("aside");
  section.className = "outcome-guidance";
  const paragraph = document.createElement("p");
  const warning = document.createElement("span");
  warning.className = "warning-icon";
  warning.textContent = "⚠";
  warning.setAttribute("aria-hidden", "true");
  const copy = document.createElement("span");
  copy.textContent = message;
  paragraph.append(warning, copy);
  section.append(paragraph);
  return section;
}

export function diagnosticSection(diagnostic: AssessmentDiagnostic, id: string, label: string): HTMLElement {
  const section = document.createElement("div");
  section.className = "result-diagnostic";
  const heading = document.createElement("div");
  heading.className = "help-heading";
  const summary = document.createElement("p");
  summary.textContent = diagnostic.summary;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "help-trigger diagnostic-trigger";
  button.dataset.help = id;
  button.setAttribute("aria-label", label);
  button.hidden = true;
  const icon = document.createElement("span");
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = "i";
  button.append(icon);
  heading.append(summary, button);
  const panel = document.createElement("div");
  panel.id = id;
  panel.className = "help-text diagnostic-details";
  const explanation = document.createElement("p");
  explanation.textContent = diagnostic.explanation;
  panel.append(explanation);
  if (diagnostic.values.length) {
    const list = document.createElement("dl");
    for (const value of diagnostic.values) {
      const labelElement = document.createElement("dt");
      labelElement.textContent = value.label;
      const valueElement = document.createElement("dd");
      valueElement.textContent = value.value;
      list.append(labelElement, valueElement);
    }
    panel.append(list);
  }
  section.append(heading, panel);
  return section;
}
