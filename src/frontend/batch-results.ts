import { assessmentQuestions, type BatchAssessmentResult } from "../index.js";
import { outcomeLabels, outcomeOrder } from "./batch-assessment-report.js";
import { mapAssessmentOutcome } from "./assessment-outcome.js";
import { blockSupportDiagramHelp, detailSection, diagnosticSection, noticeParts, reasonNotice, safetyGuidance, supportBlocksTable } from "./outcome-details.js";
import { incompleteAssessmentDiagnostic } from "./assessment-diagnostics.js";
import type { PoleSnapshot } from "./batch-form.js";
import { poleDetailsWithMeasurements, siteMeasurementDetails } from "./assessment-form.js";

function text<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, value: string): HTMLElementTagNameMap[Tag] {
  const element = document.createElement(tag);
  element.textContent = value;
  return element;
}

export function renderBatchResults(container: HTMLElement, result: Extract<BatchAssessmentResult, { status: "completed" }>, snapshots: readonly PoleSnapshot[]): void {
  const content = document.createElement("div");
  content.className = "outcome-content";
  content.append(text("h2", "Multiple-pole screening summary"));
  const summary = document.createElement("dl");
  summary.className = "batch-summary";
  const addTile = (label: string, count: number): void => {
    const tile = document.createElement("div");
    tile.className = "summary-tile";
    tile.append(text("dt", label), text("dd", String(count)));
    summary.append(tile);
  };
  addTile("Total poles", result.summary.total);
  for (const outcome of outcomeOrder) addTile(outcomeLabels[outcome], result.summary.counts[outcome]);
  content.append(summary);
  const percentage = document.createElement("p");
  percentage.append(text("strong", `${result.summary.criteriaMetPercentage}% of poles passed the checks (${result.summary.counts["criteria-met"]} of ${result.summary.total}).`));
  const approval = text("span", "Ausgrid approval is still required before excavation.");
  approval.className = "field-help";
  percentage.append(approval);
  percentage.className = "batch-percentage";
  content.append(percentage);
  for (const entry of result.entries) {
    const snapshot = snapshots[entry.inputIndex];
    if (!snapshot) throw new Error("Batch result does not match the submitted pole snapshot.");
    const details = document.createElement("details");
    details.className = "batch-result";
    details.dataset.outcome = entry.outcome;
    details.dataset.poleNumber = snapshot.poleNumber;
    details.append(text("summary", `Pole ${snapshot.poleNumber} - ${outcomeLabels[entry.outcome]}`));
    const body = document.createElement("div");
    body.className = "batch-result-body";
    if (entry.status === "invalid-request") {
      for (const issue of entry.issues) body.append(text("p", issue.message));
    } else {
      const view = mapAssessmentOutcome(entry.assessment);
      const notices: HTMLElement[] = [];
      const plainReasons = document.createElement("ul");
      for (const reason of view.reasons) {
        const notice = noticeParts(reason);
        if (notice) {
          const supported = view.supportRequirement && notice.title === "Support blocks required";
          notices.push(reasonNotice(notice.title, notice.detail, supported ? supportBlocksTable(view.supportRequirement) : undefined));
        } else plainReasons.append(text("li", reason));
      }
      // A notice already explains the outcome, so the generic description is only needed when other reasons are listed.
      if (view.supportRequirement) {
        const help = blockSupportDiagramHelp(`support-diagram-help-${entry.inputIndex}`);
        const heading = document.createElement("div");
        heading.className = "help-heading";
        heading.append(text("h3", view.copy.title), help.button);
        body.append(heading, help.panel);
      } else body.append(text("h3", view.copy.title));
      // The support notice already states what is required, so the generic description is skipped for it too.
      if (!view.supportRequirement && (!notices.length || plainReasons.childElementCount)) body.append(text("p", view.copy.description));
      body.append(...notices);
      const diagnostic = incompleteAssessmentDiagnostic(entry.assessment);
      if (diagnostic) body.append(diagnosticSection(diagnostic, `batch-diagnostic-help-${entry.inputIndex}`, `Help: why pole ${snapshot.poleNumber} could not be assessed`));
      if (plainReasons.childElementCount) body.append(plainReasons);
      if (view.copy.guidance) body.append(safetyGuidance(view.copy.guidance));
      const measurements = siteMeasurementDetails(snapshot.values);
      if (measurements.length) body.append(detailSection("Site Measurements", measurements));
      if (view.assessment) {
        body.append(
          detailSection("Pole Details", poleDetailsWithMeasurements(view.assessment.poleDetails, snapshot.measurements)),
          detailSection("Site Details", view.assessment.siteDetails),
          detailSection("Site Comparison", view.assessment.comparison),
        );
      }
    }
    body.append(detailSection("Screening Answers for this pole", assessmentQuestions.map((question) => ({
      label: question.text,
      value: snapshot.answers[question.id] ? "Yes" : "No",
    }))));
    details.append(body);
    content.append(details);
  }
  const disclaimer = text("p", "Pre-screening only, not engineering approval. Every request requires Ausgrid review and approval. Do not begin work based solely on these results.");
  disclaimer.className = "result-disclaimer";
  content.append(disclaimer);
  container.replaceChildren(content);
  container.hidden = false;
  container.focus();
}
