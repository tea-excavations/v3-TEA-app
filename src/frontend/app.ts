import { loadCalculatorContext, type LoadedCalculatorContext } from "./data-loader.js";
import { buildBatchAssessmentReport, type CompletedBatch } from "./batch-assessment-report.js";
import { createBatchController } from "./batch-controller.js";
import { createHelpPopovers } from "./help-popover.js";
import type { PoleSnapshot } from "./batch-form.js";
import { browserDraftStorage, createDraftStore } from "./draft-storage.js";
import { validateReportContact, type ReportContactField, type ReportContactInput } from "./assessment-report.js";

function element<T extends HTMLElement>(id: string, type: { new(): T }): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`Missing or invalid page element: ${id}`);
  return found;
}

const form = element("assessment-form", HTMLFormElement);
const titlePage = element("title-page", HTMLElement);
const titleHeading = element("title-heading", HTMLHeadingElement);
const assessmentPage = element("assessment-page", HTMLElement);
const assessmentHeading = element("assessment-page-heading", HTMLHeadingElement);
const safetyPage = element("safety-page", HTMLElement);
const safetyHeading = element("safety-heading", HTMLHeadingElement);
const safetyChecks = Array.from(element("safety-list", HTMLUListElement).querySelectorAll<HTMLInputElement>("input[type=checkbox]"));
const safetyContinue = element("safety-continue", HTMLButtonElement);
const safetyBack = element("safety-back", HTMLButtonElement);
const disclaimerAccepted = element("disclaimer-accepted", HTMLInputElement);
const startAssessment = element("start-assessment", HTMLButtonElement);
const disclaimerDialog = element("disclaimer-dialog", HTMLDialogElement);
const openDisclaimer = element("open-disclaimer", HTMLButtonElement);
const disclaimerHint = element("disclaimer-hint", HTMLParagraphElement);
const serviceHome = element("service-home", HTMLButtonElement);
const batchMode = element("batch-mode", HTMLDivElement);
const batchResults = element("batch-results", HTMLElement);
const calculate = element("calculate", HTMLButtonElement);
const dataStatus = element("data-status", HTMLParagraphElement);
const retry = element("retry", HTMLButtonElement);
const errorMessage = element("form-error", HTMLParagraphElement);
const reportContractorName = element("report-contractor-name", HTMLInputElement);
const reportCompanyName = element("report-company-name", HTMLInputElement);
const reportContactEmail = element("report-contact-email", HTMLInputElement);
const reportContactPhone = element("report-contact-phone", HTMLInputElement);
const reportError = element("report-error", HTMLParagraphElement);
const reportStatus = element("report-status", HTMLParagraphElement);
const downloadReportButton = element("download-report", HTMLButtonElement);
const batchReport = element("batch-report", HTMLElement);
const reportContactInputs: Record<ReportContactField, HTMLInputElement> = {
  contractorName: reportContractorName,
  companyName: reportCompanyName,
  email: reportContactEmail,
  phone: reportContactPhone,
};

let context: LoadedCalculatorContext | undefined;
let completedAssessment: { readonly result: CompletedBatch; readonly snapshots: readonly PoleSnapshot[] } | null = null;
function readContact(): ReportContactInput {
  return {
    contractorName: reportContractorName.value, companyName: reportCompanyName.value,
    email: reportContactEmail.value, phone: reportContactPhone.value,
  };
}
let reportRequestVersion = 0;
const help = createHelpPopovers();
const drafts = createDraftStore(browserDraftStorage());
let draftsRestored = false;

const leaveDurationMs = 200;
let pageTransitioning = false;

function showPage(page: HTMLElement, heading: HTMLHeadingElement, hide: HTMLElement): void {
  if (pageTransitioning) return;
  pageTransitioning = true;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  hide.classList.add("screen-transition", "screen-leaving");
  window.setTimeout(() => {
    hide.hidden = true;
    hide.classList.remove("screen-leaving");
    page.classList.add("screen-transition", "screen-entering");
    page.hidden = false;
    window.scrollTo(0, 0);
    void page.offsetWidth;
    page.classList.remove("screen-entering");
    heading.focus({ preventScroll: true });
    pageTransitioning = false;
  }, reducedMotion ? 0 : leaveDurationMs);
}

openDisclaimer.addEventListener("click", () => {
  disclaimerDialog.showModal();
  disclaimerDialog.querySelector<HTMLElement>(".dialog-body")?.scrollTo(0, 0);
  disclaimerAccepted.disabled = false;
  disclaimerHint.hidden = true;
});
for (const id of ["close-disclaimer", "close-disclaimer-footer"]) {
  element(id, HTMLButtonElement).addEventListener("click", () => disclaimerDialog.close());
}
disclaimerDialog.addEventListener("click", (event) => {
  if (event.target === disclaimerDialog) disclaimerDialog.close();
});
disclaimerDialog.addEventListener("close", () => openDisclaimer.focus());
disclaimerAccepted.addEventListener("change", () => {
  startAssessment.disabled = !disclaimerAccepted.checked;
});
startAssessment.addEventListener("click", () => {
  if (!disclaimerAccepted.checked) return;
  showPage(safetyPage, safetyHeading, titlePage);
});
function updateSafetyContinue(): void {
  safetyContinue.disabled = !safetyChecks.every((check) => check.checked);
}
function resetSafetyChecks(): void {
  for (const check of safetyChecks) check.checked = false;
  updateSafetyContinue();
}
for (const check of safetyChecks) check.addEventListener("change", updateSafetyContinue);
safetyContinue.addEventListener("click", () => {
  if (safetyChecks.every((check) => check.checked)) showPage(assessmentPage, assessmentHeading, safetyPage);
});
safetyBack.addEventListener("click", () => {
  resetSafetyChecks();
  showPage(titlePage, titleHeading, safetyPage);
});
serviceHome.addEventListener("click", (event) => {
  event.preventDefault();
  if (!titlePage.hidden) return;
  resetSafetyChecks();
  showPage(titlePage, titleHeading, safetyPage.hidden ? assessmentPage : safetyPage);
});

const batch = createBatchController({
  root: batchMode, results: batchResults, context: () => context,
  invalidate: clearResult, showError, registerHelp: help.register,
  saveDraft: (draft) => { if (draftsRestored) drafts.saveMultiple(draft); },
});

function restoreDrafts(): void {
  if (draftsRestored || !context) return;
  draftsRestored = true;
  const multiple = drafts.loadMultiple();
  if (multiple) batch.restore(multiple);
}

function clearResult(): void {
  help.dismiss();
  reportRequestVersion += 1;
  completedAssessment = null;
  batchReport.hidden = true;
  batchResults.hidden = true;
  batchResults.replaceChildren();
  errorMessage.hidden = true;
  errorMessage.textContent = "";
  reportError.hidden = true;
  reportError.textContent = "";
  reportStatus.textContent = "";
  for (const input of Object.values(reportContactInputs)) input.removeAttribute("aria-invalid");
}

function showError(message: string): void {
  errorMessage.textContent = message;
  errorMessage.hidden = false;
  errorMessage.focus();
}

async function loadData(): Promise<void> {
  context = undefined;
  calculate.disabled = true;
  batch.setEnabled(false);
  retry.hidden = true;
  dataStatus.classList.remove("error");
  if (!draftsRestored) {
    const multiple = drafts.loadMultiple();
    if (multiple) batch.preview(multiple);
  }
  const started = performance.now();
  try {
    context = await loadCalculatorContext((message) => { dataStatus.textContent = message; });
    dataStatus.textContent = `Ready: ${context.poles.size.toLocaleString()} poles and ${context.pec.size} PEC datasets loaded in ${((performance.now() - started) / 1000).toFixed(1)} seconds.`;
    calculate.disabled = false;
    batch.setEnabled(true);
    restoreDrafts();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Calculator data loading failed:", error);
    dataStatus.textContent = `Data loading failed: ${message}`;
    dataStatus.classList.add("error");
    retry.hidden = false;
  }
}

for (const input of Object.values(reportContactInputs)) {
  const clearReportFeedback = (): void => {
    reportRequestVersion += 1;
    for (const contactInput of Object.values(reportContactInputs)) contactInput.removeAttribute("aria-invalid");
    reportError.hidden = true;
    reportError.textContent = "";
    reportStatus.textContent = "";
  };
  input.addEventListener("input", clearReportFeedback);
  input.addEventListener("change", clearReportFeedback);
}
form.addEventListener("submit", (event) => {
  event.preventDefault();
  clearResult();
  if (!context) { showError("Wait for all datasets to load before calculating."); return; }
  const completed = batch.calculate();
  if (completed) {
    completedAssessment = completed;
    batchReport.hidden = false;
  }
});
downloadReportButton.addEventListener("click", async () => {
  const requestVersion = ++reportRequestVersion;
  const assessmentSnapshot = completedAssessment;
  reportError.hidden = true;
  reportError.textContent = "";
  reportStatus.textContent = "";
  if (!assessmentSnapshot) {
    reportError.textContent = "Complete an assessment before downloading a report.";
    reportError.hidden = false;
    reportError.focus();
    return;
  }

  const contact = readContact();
  const validatedContact = validateReportContact(contact);
  if (validatedContact.status === "invalid") {
    for (const error of validatedContact.errors) reportContactInputs[error.field].setAttribute("aria-invalid", "true");
    reportError.textContent = validatedContact.errors.map((error) => error.message).join("\n");
    reportError.hidden = false;
    reportError.focus();
    reportContactInputs[validatedContact.errors[0]!.field].focus();
    return;
  }

  try {
    const data = buildBatchAssessmentReport({ ...assessmentSnapshot, contact: validatedContact.contact });
    const pdf = await import("./pdf-report.js");
    if (requestVersion !== reportRequestVersion || completedAssessment !== assessmentSnapshot) return;
    pdf.downloadBatchAssessmentPdf(data);
    const emailAction = document.createElement("strong");
    emailAction.textContent = "Email it to connections.technical.enquiries@Ausgrid.com.au.";
    reportStatus.replaceChildren(
      "PDF download requested. This report has not been sent to Ausgrid. ",
      emailAction,
    );
  } catch (error) {
    console.error("Assessment report generation failed:", error);
    if (requestVersion !== reportRequestVersion || completedAssessment !== assessmentSnapshot) return;
    reportError.textContent = "The PDF could not be generated. Try again; if the problem continues, contact the project team.";
    reportError.hidden = false;
    reportError.focus();
  }
});
form.addEventListener("reset", (event) => {
  event.preventDefault();
  help.dismiss();
  for (const input of Object.values(reportContactInputs)) input.value = "";
  batch.reset();
  drafts.clear();
});
retry.addEventListener("click", () => { void loadData(); });
void loadData();
