import {
  assessmentQuestions, batchAssessmentPolicy, criticalityOptions, findPole, getCalculatorOptions,
  type AssessmentQuestionId,
} from "../index.js";
import type { LoadedCalculatorContext } from "./data-loader.js";
import {
  addPoleDraft, assessBatchForm, batchQuestionHelp, batchQuestionText, createBatchDraft, removePoleDraft,
  setQuestionAnswer, setQuestionException,
  type BatchDraft, type PoleSnapshot,
} from "./batch-form.js";
import type { CompletedBatch } from "./batch-assessment-report.js";
import { createPoleAutocomplete } from "./pole-autocomplete.js";
import { renderBatchResults } from "./batch-results.js";
import {
  availableDefaultOccurrence, availableOccurrenceOptions, defaultOccurrence, poleOccurrences, poleStrengthOptions, type FormValues,
} from "./assessment-form.js";
import { checkPoleList, poleAvailability, type PasteEntry } from "./batch-paste.js";
import { restoreBatchDraft } from "./draft-storage.js";

interface BatchControllerOptions {
  readonly root: HTMLDivElement;
  readonly results: HTMLElement;
  readonly context: () => LoadedCalculatorContext | undefined;
  readonly invalidate: () => void;
  readonly showError: (message: string) => void;
  readonly registerHelp: (root: ParentNode) => void;
  readonly saveDraft: (draft: BatchDraft) => void;
}

export function createBatchController(options: BatchControllerOptions) {
  const { root } = options;
  function element<T extends HTMLElement>(id: string, type: { new(): T }): T {
    const found = root.querySelector(`#${id}`);
    if (!(found instanceof type)) throw new Error(`Missing batch element: ${id}`);
    return found;
  }
  const input = element("batch-pole-number", HTMLInputElement);
  const status = element("batch-pole-status", HTMLParagraphElement);
  const more = element("batch-more-poles", HTMLButtonElement);
  const count = element("register-count", HTMLSpanElement);
  const registerStatus = element("register-status", HTMLParagraphElement);
  const rows = element("register-rows", HTMLTableSectionElement);
  const registerFields = element("batch-register-fields", HTMLFieldSetElement);
  const pasteSection = element("batch-paste", HTMLDetailsElement);
  const pasteInput = element("batch-paste-input", HTMLTextAreaElement);
  const pasteCheck = element("batch-paste-check", HTMLButtonElement);
  const pasteStatus = element("batch-paste-status", HTMLParagraphElement);
  const pasteReview = element("batch-paste-review", HTMLUListElement);
  const pasteAdd = element("batch-paste-add", HTMLButtonElement);
  const questionnaire = element("batch-questionnaire", HTMLFieldSetElement);
  const questionContainer = element("batch-questions", HTMLDivElement);
  const confirmation = element("batch-confirmation", HTMLInputElement);
  let draft = createBatchDraft();
  let enabled = false;
  let pastePreview: { readonly entries: readonly PasteEntry[]; readonly context: LoadedCalculatorContext } | undefined;
  const questionViews = new Map<AssessmentQuestionId, {
    yes: HTMLInputElement; no: HTMLInputElement; button: HTMLButtonElement; panel: HTMLDivElement;
    list: HTMLDivElement; announcement: HTMLParagraphElement; error: HTMLParagraphElement;
  }>();

  const autocomplete = createPoleAutocomplete({
    input, status, matches: element("batch-pole-matches", HTMLUListElement), more,
    context: options.context, onError: options.showError,
    excludedPoleNumbers: () => new Set(draft.rows.map((row) => row.poleNumber)),
    onInput: () => { status.textContent = ""; },
    onSelect: addSelectedPole,
  });

  function clearPastePreview(message: string): void {
    pastePreview = undefined;
    pasteReview.replaceChildren();
    pasteStatus.textContent = message;
    pasteAdd.hidden = true;
    pasteAdd.disabled = true;
  }
  function showPasteEntries(entries: readonly PasteEntry[], added = false): void {
    pasteReview.replaceChildren();
    for (const entry of entries) {
      const item = document.createElement("li");
      const details = entry.record
        ? ` (${entry.record["type-material"] ?? "unknown"} / soil ${entry.record["soil-type"] ?? "unavailable"})`
        : "";
      const message = added && entry.status === "ready" ? "Added." : entry.message;
      item.textContent = `Line ${entry.line}: ${entry.number}${details} - ${message}`;
      pasteReview.append(item);
    }
  }
  function checkPaste(): void {
    const context = options.context();
    if (!context) { options.showError("Wait for all datasets to load before checking poles."); return; }
    const entries = checkPoleList(pasteInput.value, draft, context);
    showPasteEntries(entries);
    const ready = entries.filter((entry) => entry.status === "ready").length;
    const issues = entries.length - ready;
    pasteStatus.textContent = entries.length
      ? `${ready} ready to add; ${issues} ${issues === 1 ? "needs" : "need"} attention.`
      : "Enter at least one pole number, one per line.";
    pastePreview = { entries, context };
    pasteAdd.hidden = ready === 0;
    pasteAdd.disabled = ready === 0;
    pasteAdd.textContent = `Add ${ready} ready ${ready === 1 ? "pole" : "poles"}`;
  }
  pasteInput.addEventListener("input", () => { clearPastePreview("List changed. Check it again before adding poles."); });
  pasteCheck.addEventListener("click", checkPaste);
  pasteAdd.addEventListener("click", () => {
    const context = options.context();
    if (!pastePreview || !context || context !== pastePreview.context) {
      clearPastePreview("The data changed. Check the list again before adding poles.");
      return;
    }
    const entries = pastePreview.entries;
    const ready = entries.filter((entry) => entry.status === "ready").map((entry) => entry.number);
    const currentReady = checkPoleList(pasteInput.value, draft, context).filter((entry) => entry.status === "ready").map((entry) => entry.number);
    if (ready.length !== currentReady.length || ready.some((number, index) => number !== currentReady[index])) {
      clearPastePreview("The register changed. Check the list again before adding poles.");
      return;
    }
    if (!ready.length) { clearPastePreview("No poles are ready to add. Check the list again."); return; }
    let updated = draft;
    for (const number of ready) {
      const result = addPoleDraft(updated, number, poleOccurrences(context, number));
      if (result.status === "error") { options.showError(result.message); clearPastePreview("Check the list again before adding poles."); return; }
      updated = result.draft;
    }
    draft = updated;
    pastePreview = undefined;
    showPasteEntries(entries, true);
    pasteStatus.textContent = `Added ${ready.length} ${ready.length === 1 ? "pole" : "poles"}. ${entries.length - ready.length} entries were not added.`;
    pasteAdd.hidden = true;
    pasteAdd.disabled = true;
    pasteSection.open = false;
    renderRows();
    updateQuestions(true);
    invalidate();
    autocomplete.refresh();
    const notAdded = entries.length - ready.length;
    const withoutDefault = ready.filter((number) => !availableDefaultOccurrence(poleOccurrences(context, number))).length;
    announce(`Added ${ready.length} ${ready.length === 1 ? "pole" : "poles"}.${notAdded ? ` ${notAdded} ${notAdded === 1 ? "entry was" : "entries were"} not added; open the pasted list to review ${notAdded === 1 ? "it" : "them"}.` : ""} Review conditions and confirm all exception selections again before calculating.${withoutDefault ? ` Default occurrence ${defaultOccurrence} is unavailable for ${withoutDefault} ${withoutDefault === 1 ? "pole" : "poles"}; choose an occurrence for ${withoutDefault === 1 ? "it" : "each"}.` : ""}`, notAdded > 0 || withoutDefault > 0);
  });

  function announce(message: string, notice: boolean): void {
    registerStatus.textContent = message;
    registerStatus.classList.toggle("sr-only", !notice);
  }
  function updateSearchAvailability(): void {
    const wasDisabled = input.disabled;
    const atLimit = draft.rows.length >= batchAssessmentPolicy.maximumPoles;
    input.disabled = atLimit;
    more.disabled = atLimit;
    if (atLimit) {
      autocomplete.dismiss();
      status.textContent = `${batchAssessmentPolicy.maximumPoles}-pole limit reached. Remove a pole to add another.`;
    } else if (wasDisabled) status.textContent = "";
  }
  function invalidate(): void {
    confirmation.checked = draft.confirmed;
    options.results.hidden = true;
    options.results.replaceChildren();
    options.invalidate();
    options.saveDraft(draft);
  }
  function updateQuestions(rebuildLists = false): void {
    for (const question of assessmentQuestions) {
      const view = questionViews.get(question.id);
      if (!view) throw new Error(`Missing question controls: ${question.id}`);
      const answer = draft.questions[question.id];
      view.yes.checked = answer.kind === "all-meet";
      view.no.checked = answer.kind === "exceptions";
      view.announcement.textContent = answer.kind === "all-meet" ? "Yes for all poles."
        : answer.poleIds.length ? `No for ${answer.poleIds.length} selected poles.` : "Select poles that do not meet this condition.";
      view.error.hidden = true;
      if (rebuildLists) {
        view.list.replaceChildren();
        for (const row of draft.rows) {
          const label = document.createElement("label");
          const checkbox = document.createElement("input");
          checkbox.type = "checkbox";
          checkbox.id = `batch-${question.id}-${row.id}`;
          checkbox.dataset.rowId = row.id;
          checkbox.setAttribute("aria-describedby", view.error.id);
          const text = document.createElement("span");
          text.textContent = `Pole ${row.poleNumber}`;
          checkbox.addEventListener("change", () => {
            draft = setQuestionException(draft, question.id, row.id, checkbox.checked);
            updateQuestions();
            invalidate();
          });
          label.append(checkbox, text);
          view.list.append(label);
        }
      }
      for (const checkbox of view.list.querySelectorAll<HTMLInputElement>("input")) {
        checkbox.checked = answer.kind === "exceptions" && answer.poleIds.includes(checkbox.dataset.rowId ?? "");
      }
    }
    confirmation.checked = draft.confirmed;
  }
  function expand(id: AssessmentQuestionId, open: boolean): boolean {
    const view = questionViews.get(id);
    if (!view) throw new Error(`Missing question: ${id}`);
    const answer = draft.questions[id];
    if (!open && answer.kind === "exceptions" && !answer.poleIds.length) {
      view.error.textContent = "Select at least one pole that does not meet this condition, or choose Yes.";
      view.error.hidden = false;
      view.panel.hidden = false;
      view.button.setAttribute("aria-expanded", "true");
      view.button.textContent = "\u25b4";
      view.list.querySelector("input")?.focus();
      return false;
    }
    view.panel.hidden = !open;
    view.button.setAttribute("aria-expanded", String(open));
    view.button.textContent = open ? "\u25b4" : "\u25be";
    return true;
  }
  function buildQuestions(): void {
    questionContainer.replaceChildren();
    questionViews.clear();
    for (const [index, question] of assessmentQuestions.entries()) {
      const group = document.createElement("fieldset");
      group.className = "question batch-question";
      group.dataset.questionId = question.id;
      const legend = document.createElement("legend");
      const number = document.createElement("span");
      number.className = "question-number";
      number.setAttribute("aria-hidden", "true");
      number.textContent = String(index + 1).padStart(2, "0");
      const text = document.createElement("span");
      text.textContent = batchQuestionText[question.id];
      legend.append(number, text);
      const questionHelp = batchQuestionHelp[question.id];
      if (questionHelp) {
        const helpButton = document.createElement("button");
        helpButton.type = "button";
        helpButton.className = "help-trigger";
        helpButton.dataset.help = `batch-question-help-${question.id}`;
        helpButton.setAttribute("aria-label", `Help: question ${index + 1} details`);
        helpButton.hidden = true;
        const icon = document.createElement("span");
        icon.setAttribute("aria-hidden", "true");
        icon.textContent = "?";
        helpButton.append(icon);
        legend.append(helpButton);
        const helpPanel = document.createElement("div");
        helpPanel.id = `batch-question-help-${question.id}`;
        helpPanel.className = "help-text question-help";
        if (questionHelp.heading) {
          const heading = document.createElement("p");
          heading.className = "question-help-heading";
          const strong = document.createElement("strong");
          strong.textContent = questionHelp.heading;
          heading.append(strong);
          helpPanel.append(heading);
        }
        if (questionHelp.text) {
          const intro = document.createElement("p");
          intro.textContent = questionHelp.text;
          helpPanel.append(intro);
        }
        if (questionHelp.list) {
          const helpList = document.createElement("ol");
          for (const item of questionHelp.list) {
            const li = document.createElement("li");
            if (item.term) {
              const term = document.createElement("strong");
              term.textContent = item.term;
              li.append(term, " ");
            }
            li.append(item.text);
            helpList.append(li);
          }
          helpPanel.append(helpList);
        }
        if (questionHelp.image) {
          const picture = document.createElement("img");
          picture.src = questionHelp.image.src;
          picture.alt = questionHelp.image.alt;
          picture.width = 1024;
          picture.height = 768;
          helpPanel.append(picture);
        }
        group.append(helpPanel);
      }
      const controls = document.createElement("div");
      controls.className = "batch-question-controls";
      const radios = document.createElement("div");
      radios.className = "question-options";
      const yes = document.createElement("input");
      const no = document.createElement("input");
      for (const [radio, value] of [[yes, true], [no, false]] as const) {
        const label = document.createElement("label");
        radio.type = "radio";
        radio.name = `batch-${question.id}`;
        radio.value = String(value);
        const caption = document.createElement("span");
        caption.textContent = value ? "Yes" : "No";
        radio.addEventListener("change", () => {
          draft = setQuestionAnswer(draft, question.id, value);
          updateQuestions();
          expand(question.id, !value);
          invalidate();
        });
        radio.addEventListener("click", () => {
          if (value && draft.questions[question.id].kind === "all-meet") expand(question.id, false);
        });
        label.append(radio, caption);
        radios.append(label);
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = "disclosure-button";
      button.textContent = "\u25be";
      button.setAttribute("aria-label", `Exception poles for question ${index + 1}`);
      button.setAttribute("aria-expanded", "false");
      const panel = document.createElement("div");
      panel.id = `batch-panel-${question.id}`;
      panel.className = "exception-panel";
      panel.hidden = true;
      button.setAttribute("aria-controls", panel.id);
      button.addEventListener("click", () => { expand(question.id, panel.hidden === true); });
      const announcement = document.createElement("p");
      announcement.className = "sr-only";
      announcement.setAttribute("role", "status");
      const prompt = document.createElement("p");
      prompt.textContent = "Which poles do not meet this condition?";
      const list = document.createElement("div");
      list.className = "exception-options";
      const error = document.createElement("p");
      error.id = `batch-question-error-${question.id}`;
      error.className = "exception-error";
      error.setAttribute("role", "alert");
      error.hidden = true;
      const done = document.createElement("button");
      done.type = "button";
      done.className = "secondary-button";
      done.textContent = "Done";
      done.addEventListener("click", () => { if (expand(question.id, false)) button.focus(); });
      panel.append(prompt, list, error, done);
      controls.append(radios, button);
      group.append(legend, controls, announcement, panel);
      questionContainer.append(group);
      questionViews.set(question.id, { yes, no, button, panel, list, announcement, error });
    }
    options.registerHelp(questionContainer);
  }

  function renderRows(): void {
    const context = options.context();
    rows.replaceChildren();
    for (const row of draft.rows) {
      const record = context ? findPole(context.poles, row.poleNumber) : undefined;
      if (context && !record) throw new Error("Registered pole is missing from the loaded data.");
      const available = context && record ? getCalculatorOptions(context, record["type-material"], record["soil-type"]) : null;
      if (available?.status === "failed") throw new Error(available.failure.message);
      const tr = document.createElement("tr");
      tr.dataset.rowId = row.id;
      const identity = document.createElement("th");
      identity.scope = "row";
      identity.textContent = row.poleNumber;
      const subtitle = document.createElement("small");
      subtitle.textContent = record
        ? `${record["type-material"] ?? "unknown"} / soil ${record["soil-type"] ?? "unavailable"}`
        : "Awaiting data validation";
      identity.append(subtitle);
      tr.append(identity);
      function field(
        key: keyof Omit<FormValues, "poleNumber">, label: string,
        values?: readonly (number | string | { value: string; label: string })[],
        placeholder: string | null = "Choose", disabled = false,
      ): void {
        const td = document.createElement("td");
        td.dataset.label = label;
        td.dataset.field = key;
        const control = key === "poleDiscPresent" ? document.createElement("fieldset")
          : !values ? document.createElement("input") : document.createElement("select");
        control.setAttribute("aria-label", `Pole ${row.poleNumber}: ${label}`);
        control.setAttribute("aria-describedby", "batch-measurement-help");
        control.disabled = disabled;
        if (control instanceof HTMLFieldSetElement) {
          control.className = "question-options disc-toggle";
          const legend = document.createElement("legend");
          legend.className = "sr-only";
          legend.textContent = `Pole ${row.poleNumber}: ${label}`;
          control.append(legend);
          for (const [value, text] of [["no", "No"], ["yes", "Yes"]] as const) {
            const option = document.createElement("label");
            const radio = document.createElement("input");
            radio.type = "radio";
            radio.name = `pole-disc-${row.id}`;
            radio.value = value;
            radio.checked = row.values.poleDiscPresent === (value === "yes");
            const caption = document.createElement("span");
            caption.textContent = text;
            option.append(radio, caption);
            control.append(option);
          }
        } else if (control instanceof HTMLSelectElement && values) {
          if (placeholder !== null) control.add(new Option(placeholder, ""));
          for (const item of values) {
            const value = typeof item === "object" ? item.value : String(item);
            const text = typeof item === "object" ? item.label : String(item);
            control.add(new Option(text, value));
          }
        } else if (control instanceof HTMLInputElement) {
          control.type = "text";
          control.inputMode = "decimal";
          control.placeholder = key === "lengthAboveGroundM" ? "e.g. 10.2"
            : key === "poleDiscStrengthKn" ? "e.g. 16" : key === "circumferenceMm" ? "e.g. 900" : "";
        }
        if (control instanceof HTMLSelectElement || control instanceof HTMLInputElement) {
          control.value = String(row.values[key]);
        }
        const update = (): void => {
          const value = control instanceof HTMLFieldSetElement
            ? control.querySelector<HTMLInputElement>("input:checked")?.value === "yes"
            : control instanceof HTMLInputElement && control.type === "checkbox" ? control.checked : control.value;
          draft = {
            ...draft,
            rows: draft.rows.map((item) => item.id === row.id
              ? { ...item, values: { ...item.values, [key]: value } }
              : item),
          };
          const current = draft.rows.find((item) => item.id === row.id);
          if (current) {
            const disc = current.values.poleDiscPresent;
            const needsFormula = !disc || !current.values.poleDiscStrengthKn.trim();
            const disabled: Readonly<Record<string, boolean>> = {
              poleDiscLengthM: !disc,
              poleDiscStrengthKn: !disc,
              circumferenceMm: !needsFormula,
              speciesKey: !needsFormula,
            };
            for (const [fieldName, isDisabled] of Object.entries(disabled)) {
              const control = tr.querySelector<HTMLInputElement | HTMLSelectElement>(
                `[data-field="${fieldName}"] input, [data-field="${fieldName}"] select`,
              );
              if (control) control.disabled = isDisabled;
            }
          }
          invalidate();
        };
        control.addEventListener("input", update);
        control.addEventListener("change", update);
        td.append(control);
        tr.append(td);
      }
      const needsFormula = !row.values.poleDiscPresent || !row.values.poleDiscStrengthKn.trim();
      const species = context ? [...context.speciesLookup.values()].map((item) => ({
        value: item.key, label: item.mapped ? `${item.key} - ${item.description}` : item.description,
      })) : row.values.speciesKey ? [{ value: row.values.speciesKey, label: row.values.speciesKey }] : [];
      const lengths = available?.status === "ok" ? available.value.lengthsM
        : row.values.poleDiscLengthM ? [row.values.poleDiscLengthM] : [];
      const strengths = available?.status === "ok" ? poleStrengthOptions(available.value.strengthsKn)
        : row.values.poleDiscStrengthKn ? [{ value: row.values.poleDiscStrengthKn, label: row.values.poleDiscStrengthKn }] : [];
      const occurrences = available?.status === "ok" ? available.value.occurrences : [row.values.occurrence];
      field("poleDiscPresent", "Pole disc?");
      field("lengthAboveGroundM", "Length of Pole Above Ground (m)");
      field("poleDiscLengthM", "Pole length on disc (m)", lengths, null, !row.values.poleDiscPresent);
      field("poleDiscStrengthKn", "Pole disc strength (kN)", strengths, "No pole strength on disc", !row.values.poleDiscPresent);
      field("circumferenceMm", "Circumference at ground (mm)", undefined, "Choose", !needsFormula);
      field("speciesKey", "Pole species (optional)", species, "No species (100MPa)", !needsFormula);
      field("occurrence", "Occurrence (required)", availableOccurrenceOptions(occurrences), null);
      field("criticality", "Criticality (required)", criticalityOptions, null);
      const action = document.createElement("td");
      action.dataset.label = "Remove?";
      action.dataset.field = "action";
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove-pole";
      remove.textContent = "\u00d7";
      remove.setAttribute("aria-label", `Remove pole ${row.poleNumber}`);
      remove.title = `Remove pole ${row.poleNumber}`;
      remove.addEventListener("click", () => {
        const resetQuestions = assessmentQuestions.filter((question) => {
          const answer = draft.questions[question.id];
          return answer.kind === "exceptions" && answer.poleIds.length === 1 && answer.poleIds[0] === row.id;
        }).length;
        const removedIndex = draft.rows.findIndex((item) => item.id === row.id);
        draft = removePoleDraft(draft, row.id);
        if (pastePreview) clearPastePreview("The register changed. Check the list again before adding poles.");
        renderRows();
        updateQuestions(true);
        invalidate();
        announce(`Removed pole ${row.poleNumber}. ${resetQuestions ? `${resetQuestions} question(s) returned to Yes because their last exception was removed. ` : ""}Review all remaining poles again.`, resetQuestions > 0);
        autocomplete.refresh();
        const buttons = rows.querySelectorAll<HTMLButtonElement>(".remove-pole");
        const next = buttons[removedIndex] ?? buttons[removedIndex - 1];
        (next ?? input).focus({ preventScroll: true });
      });
      action.append(remove);
      tr.append(action);
      rows.append(tr);
    }
    count.textContent = `${draft.rows.length} of ${batchAssessmentPolicy.maximumPoles} poles`;
    questionnaire.disabled = !enabled || draft.rows.length === 0;
    updateSearchAvailability();
  }
  function addSelectedPole(number: string): void {
    const context = options.context();
    if (!context) { options.showError("Pole data is not available. Try again when data has loaded."); return; }
    const available = poleAvailability(context, number);
    if (available.status === "not-found") { options.showError("Pole not found. Search again."); return; }
    if (available.status === "unavailable") {
      status.textContent = `Pole ${number}: ${available.message}`;
      return;
    }
    const occurrences = poleOccurrences(context, number);
    const result = addPoleDraft(draft, number, occurrences);
    if (result.status === "error") { options.showError(result.message); return; }
    draft = result.draft;
    if (pastePreview) clearPastePreview("The register changed. Check the list again before adding poles.");
    input.value = "";
    status.textContent = "";
    renderRows();
    updateQuestions(true);
    invalidate();
    announce(`Added pole ${number}. Review conditions for this pole and confirm all exception selections again before calculating.${availableDefaultOccurrence(occurrences) ? "" : ` Default occurrence ${defaultOccurrence} is unavailable; choose an occurrence.`}`, !availableDefaultOccurrence(occurrences));
    if (!input.disabled) input.focus();
    else rows.lastElementChild?.querySelector<HTMLSelectElement>("select")?.focus();
  }
  confirmation.addEventListener("change", () => {
    draft = { ...draft, confirmed: confirmation.checked };
    invalidate();
  });
  buildQuestions();
  updateQuestions();
  renderRows();
  return {
    dismiss: autocomplete.dismiss,
    preview(saved: BatchDraft): void {
      draft = saved;
      renderRows();
      updateQuestions(true);
      announce("Saved draft shown while data loads; values will be validated before calculation.", true);
    },
    setEnabled(value: boolean): void {
      enabled = value;
      registerFields.disabled = !enabled;
      questionnaire.disabled = !enabled || draft.rows.length === 0;
      updateSearchAvailability();
    },
    reset(): void {
      autocomplete.dismiss();
      draft = createBatchDraft();
      input.value = "";
      pasteInput.value = "";
      pasteSection.open = false;
      clearPastePreview("");
      status.textContent = "";
      announce("", false);
      buildQuestions();
      renderRows();
      updateQuestions(true);
      invalidate();
    },
    restore(saved: BatchDraft): void {
      const context = options.context();
      if (!context) return;
      const speciesKeys = [...context.speciesLookup.values()].map((item) => item.key);
      const restored = restoreBatchDraft(saved, (poleNumber) => {
        const record = findPole(context.poles, poleNumber);
        const available = record ? getCalculatorOptions(context, record["type-material"], record["soil-type"]) : null;
        return available?.status === "ok" ? { ...available.value, speciesKeys } : null;
      });
      draft = restored.draft;
      renderRows();
      updateQuestions(true);
      options.saveDraft(draft);
      const removed = restored.removedPoleNumbers;
      const missingWarnings = ([
        ["occurrence", "occurrence"], ["criticality", "criticality"], ["poleDiscLengthM", "pole length"],
        ["poleDiscStrengthKn", "pole disc strength"], ["speciesKey", "pole species"],
      ] as const).flatMap(([field, label]) => {
        const missing = draft.rows.filter((row) =>
          !row.values[field] && saved.rows.some((previous) => previous.id === row.id && previous.values[field]));
        return missing.length ? [` Saved ${label} is no longer available for ${missing.length === 1 ? "pole" : "poles"} ${missing.map((row) => row.poleNumber).join(", ")}; review the selection.`] : [];
      });
      announce(`${draft.rows.length ? `Restored ${draft.rows.length} saved ${draft.rows.length === 1 ? "pole" : "poles"}. Tick the review declaration again before calculating.` : ""}${removed.length ? ` Saved ${removed.length === 1 ? "pole" : "poles"} ${removed.join(", ")} ${removed.length === 1 ? "is" : "are"} no longer available in the loaded data and ${removed.length === 1 ? "was" : "were"} removed.` : ""}${missingWarnings.join("")}`, missingWarnings.length > 0);
    },
    calculate(): { result: CompletedBatch; snapshots: readonly PoleSnapshot[] } | undefined {
      const context = options.context();
      if (!context) { options.showError("Wait for all datasets to load before calculating."); return; }
      const outcome = assessBatchForm(draft, context, context.speciesLookup);
      if (outcome.status === "error") {
        options.showError(outcome.message);
        if (outcome.questionId) {
          expand(outcome.questionId, true);
          const view = questionViews.get(outcome.questionId);
          if (view) {
            view.error.textContent = outcome.message;
            view.error.hidden = false;
            view.list.querySelector("input")?.focus();
          }
        } else if (outcome.target === "confirmation") confirmation.focus();
        else input.focus();
        return;
      }
      if (outcome.result.status === "invalid-batch") {
        options.showError(outcome.result.issues.map((issue) => issue.message).join("\n"));
        return;
      }
      renderBatchResults(options.results, outcome.result, outcome.snapshots);
      options.registerHelp(options.results);
      return { result: outcome.result, snapshots: outcome.snapshots };
    },
  };
}
