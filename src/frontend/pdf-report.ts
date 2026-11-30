import { jsPDF } from "jspdf";
import type { AssessmentReport } from "./assessment-report.js";
import { outcomeLabels, type BatchAssessmentReport } from "./batch-assessment-report.js";

const pageMarginMm = 18;
const bodyFontSize = 9;
const lineHeightMm = 4.7;

type PdfColor = readonly [red: number, green: number, blue: number];
type PoleTheme = { readonly accent: PdfColor; readonly background: PdfColor };

const poleThemes: readonly PoleTheme[] = [
  { accent: [22, 133, 151], background: [232, 245, 247] },
  { accent: [154, 170, 165], background: [240, 244, 242] },
];

const toneColors: Record<"success" | "warning" | "danger" | "neutral", PdfColor> = {
  success: [33, 115, 70],
  warning: [122, 90, 0],
  danger: [181, 47, 53],
  neutral: [0, 102, 217],
} as const;

const toneBackgrounds: Record<keyof typeof toneColors, PdfColor> = {
  success: [239, 248, 242],
  warning: [255, 248, 232],
  danger: [255, 242, 242],
  neutral: [243, 247, 252],
};

const batchTones: Record<BatchAssessmentReport["poles"][number]["outcome"], keyof typeof toneColors> = {
  "criteria-met": "success",
  "weather-restricted": "warning",
  "criteria-not-met": "danger",
  "unable-to-assess": "warning",
  "invalid-input": "neutral",
};

function createReportLayout() {
  const document = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = document.internal.pageSize.getWidth();
  const pageHeight = document.internal.pageSize.getHeight();
  const contentWidth = pageWidth - pageMarginMm * 2;
  const bottomLimit = pageHeight - pageMarginMm;
  let cursorY = pageMarginMm + 5;

  function addPageIfNeeded(heightMm: number): void {
    if (cursorY + heightMm > bottomLimit) {
      document.addPage();
      cursorY = pageMarginMm;
    }
  }

  function addWrappedText(text: string, indentMm = 0): void {
    const availableWidth = contentWidth - indentMm;
    const lines = document.splitTextToSize(text, availableWidth);
    for (const line of lines) {
      addPageIfNeeded(lineHeightMm);
      document.text(line, pageMarginMm + indentMm, cursorY);
      cursorY += lineHeightMm;
    }
  }

  function addSection(title: string, topSpacingMm = 4): void {
    addPageIfNeeded(39);
    cursorY += topSpacingMm;
    document.setFont("helvetica", "bold");
    document.setFontSize(10);
    const lines: string[] = document.splitTextToSize(title, contentWidth - 8);
    let offset = 0;
    while (offset < lines.length) {
      addPageIfNeeded(10);
      const count = Math.min(lines.length - offset, Math.max(1, Math.floor((bottomLimit - cursorY - 5) / 5)));
      const height = 5 + count * 5;
      document.setFillColor(248, 250, 252);
      document.setDrawColor(220, 227, 234);
      document.roundedRect(pageMarginMm, cursorY, contentWidth, height, 2.5, 2.5, "FD");
      document.setFont("helvetica", "bold");
      document.setFontSize(10);
      document.setTextColor(24, 43, 61);
      lines.slice(offset, offset + count).forEach((line, index) =>
        document.text(line, pageMarginMm + 4, cursorY + 6.6 + index * 5));
      cursorY += height + 5;
      offset += count;
    }
    document.setFontSize(bodyFontSize);
  }

  function addFields(fields: readonly { readonly label: string; readonly value: string }[]): void {
    const labelWidth = contentWidth * 0.46;
    for (const { label, value } of fields) {
      document.setFontSize(bodyFontSize);
      document.setFont("helvetica", "normal");
      const labels: string[] = document.splitTextToSize(label, labelWidth - 8);
      document.setFont("helvetica", "bold");
      const values: string[] = document.splitTextToSize(value || "Not provided", contentWidth - labelWidth - 8);
      const lineCount = Math.max(labels.length, values.length);
      let offset = 0;
      while (offset < lineCount) {
        addPageIfNeeded(lineHeightMm + 4);
        const capacity = Math.max(1, Math.floor((bottomLimit - cursorY - 3) / lineHeightMm));
        const count = Math.min(capacity, lineCount - offset);
        const rowHeight = count * lineHeightMm + 3;
        document.setFontSize(bodyFontSize);
        document.setFont("helvetica", "normal");
        document.setTextColor(89, 107, 124);
        labels.slice(offset, offset + count).forEach((line, index) =>
          document.text(line, pageMarginMm + 4, cursorY + 4.5 + index * lineHeightMm));
        document.setFont("helvetica", "bold");
        document.setTextColor(24, 43, 61);
        values.slice(offset, offset + count).forEach((line, index) =>
          document.text(line, pageMarginMm + labelWidth, cursorY + 4.5 + index * lineHeightMm));
        cursorY += rowHeight;
        document.setDrawColor(235, 239, 243);
        document.line(pageMarginMm + 4, cursorY, pageWidth - pageMarginMm - 4, cursorY);
        offset += count;
      }
    }
    cursorY += 2;
  }

  function addOutcome(outcome: AssessmentReport["outcome"]): void {
    const lines: { text: string; size: number; bold: boolean; color: PdfColor }[] = [];
    const addLines = (text: string, size: number, bold: boolean, color: PdfColor): void => {
      document.setFont("helvetica", bold ? "bold" : "normal");
      document.setFontSize(size);
      const wrapped: string[] = document.splitTextToSize(text, contentWidth - 14);
      lines.push(...wrapped.map((line) => ({ text: line, size, bold, color })));
    };
    addLines(outcome.copy.category, 8, true, toneColors[outcome.tone]);
    addLines(outcome.copy.title, 14, true, toneColors[outcome.tone]);
    addLines(outcome.copy.description, bodyFontSize, false, [49, 67, 83]);
    outcome.reasons.forEach((reason) => addLines(`Reason: ${reason}`, bodyFontSize, false, [24, 43, 61]));
    let offset = 0;
    while (offset < lines.length) {
      addPageIfNeeded(lineHeightMm + 8);
      const capacity = Math.max(1, Math.floor((bottomLimit - cursorY - 6) / 6));
      const chunk = lines.slice(offset, offset + capacity);
      const height = chunk.length * 6 + 6;
      document.setFillColor(...toneBackgrounds[outcome.tone]);
      document.roundedRect(pageMarginMm, cursorY, contentWidth, height, 2, 2, "F");
      document.setFillColor(...toneColors[outcome.tone]);
      document.rect(pageMarginMm, cursorY, 1.5, height, "F");
      chunk.forEach((line, index) => {
        document.setFont("helvetica", line.bold ? "bold" : "normal");
        document.setFontSize(line.size);
        document.setTextColor(...line.color);
        document.text(line.text, pageMarginMm + 5, cursorY + 5 + index * 6);
      });
      cursorY += height + 3;
      offset += chunk.length;
    }
  }

  function addPoleSummary(report: BatchAssessmentReport): void {
    const widths = [25, 40, contentWidth - 65] as const;
    const xs = [pageMarginMm, pageMarginMm + widths[0], pageMarginMm + widths[0] + widths[1]];
    const headerHeight = 9;
    const padding = 3;
    const tableLineHeight = 4.5;

    function header(): void {
      addPageIfNeeded(headerHeight + tableLineHeight + 5);
      document.setFillColor(232, 239, 246);
      document.rect(pageMarginMm, cursorY, contentWidth, headerHeight, "F");
      document.setFont("helvetica", "bold");
      document.setFontSize(8);
      document.setTextColor(24, 43, 61);
      ["Pole", "Result", "Reasons / screening exceptions"].forEach((label, index) =>
        document.text(label, xs[index]! + padding, cursorY + 6));
      cursorY += headerHeight;
    }

    header();
    report.poles.forEach((pole, rowIndex) => {
      const exceptions = pole.exceptions.map((exception) => {
        const reference = exception.split(":")[0];
        const question = report.screeningAnswers.find((answer) => answer.reference === reference);
        return question ? `${exception} - ${question.question}` : exception;
      });
      const explanations = [...exceptions, ...pole.reasons];
      const reason = explanations.length ? explanations.join("; ") :
        pole.outcome === "criteria-met" ? "No screening exceptions or assessment reasons." : "No reason recorded; see pole details.";
      document.setFontSize(8.5);
      const texts = [pole.poleNumber, outcomeLabels[pole.outcome], reason];
      const columns = texts.map((text, index) => {
        document.setFont("helvetica", index === 1 ? "bold" : "normal");
        return document.splitTextToSize(text, widths[index]! - padding * 2) as string[];
      });
      const lineCount = Math.max(...columns.map((column) => column.length));
      let offset = 0;
      while (offset < lineCount) {
        const remainingCapacity = Math.floor((bottomLimit - cursorY - 4) / tableLineHeight);
        const pageCapacity = Math.floor((bottomLimit - pageMarginMm - headerHeight - 4) / tableLineHeight);
        if (remainingCapacity < 1 || (offset === 0 && lineCount <= pageCapacity && lineCount > remainingCapacity)) {
          document.addPage();
          cursorY = pageMarginMm;
          header();
        }
        const capacity = Math.max(1, Math.floor((bottomLimit - cursorY - 4) / tableLineHeight));
        const count = Math.min(capacity, lineCount - offset);
        const height = count * tableLineHeight + 4;
        const rowColor: PdfColor = rowIndex % 2 === 0 ? [250, 252, 254] : [255, 255, 255];
        document.setFillColor(...rowColor);
        document.setDrawColor(220, 227, 234);
        document.rect(pageMarginMm, cursorY, contentWidth, height, "FD");
        columns.forEach((column, index) => {
          document.setFont("helvetica", index === 1 ? "bold" : "normal");
          document.setFontSize(8.5);
          document.setTextColor(...(index === 1 ? toneColors[batchTones[pole.outcome]] : [24, 43, 61] as const));
          const visibleLines = offset > 0 && index < 2 && column.length === 1
            ? column : column.slice(offset, offset + count);
          visibleLines.forEach((line, lineIndex) =>
            document.text(line, xs[index]! + padding, cursorY + 5 + lineIndex * tableLineHeight));
        });
        cursorY += height;
        offset += count;
      }
    });
    cursorY += 3;
  }

  function addAnswers(answers: readonly { reference: string; value: string; tone?: keyof typeof toneColors }[]): void {
    const columns = 5;
    const gap = 3;
    const tileWidth = (contentWidth - gap * (columns - 1)) / columns;
    const tileHeight = 14;
    const rows = Math.ceil(answers.length / columns);
    addPageIfNeeded(19 + Math.min(rows, 2) * (tileHeight + gap));
    addSection("Risk Assessment Answers");
    for (let index = 0; index < answers.length; index += columns) {
      addPageIfNeeded(tileHeight + gap);
      answers.slice(index, index + columns).forEach((answer, column) => {
        const x = pageMarginMm + column * (tileWidth + gap);
        document.setFillColor(248, 250, 252);
        document.setDrawColor(220, 227, 234);
        document.roundedRect(x, cursorY, tileWidth, tileHeight, 2, 2, "FD");
        document.setFont("helvetica", "bold");
        document.setFontSize(9);
        document.setTextColor(24, 43, 61);
        document.text(answer.reference, x + 3, cursorY + 5.2);
        document.setFont("helvetica", "normal");
        document.setFontSize(8);
        document.setTextColor(...(answer.tone ? toneColors[answer.tone] : [49, 67, 83] as const));
        document.text(answer.value, x + 3, cursorY + 10.5);
      });
      cursorY += tileHeight + gap;
    }
  }

  function addPoleCard(
    title: string,
    index: number,
    groups: readonly { title: string; details: readonly { label: string; value: string }[] }[],
    resultTone: keyof typeof toneColors,
  ): void {
    const theme = poleThemes[index % poleThemes.length]!;
    const halfWidth = contentWidth / 2;
    const labelWidth = 39;
    const rowLineHeight = 4.1;
    const ribbonOpacity = document.GState({ opacity: 0.8 });
    let cardTop = 0;
    let commands: Array<() => void> = [];

    function finishCard(): void {
      const height = cursorY - cardTop;
      document.saveGraphicsState();
      document.roundedRect(pageMarginMm, cardTop, contentWidth, height, 2.5, 2.5, null);
      document.clip();
      document.discardPath();
      commands.forEach((command) => command());
      document.saveGraphicsState();
      document.setGState(ribbonOpacity);
      document.setFillColor(...theme.accent);
      document.roundedRect(pageMarginMm, cardTop, 1.5, height, 0.75, 0.75, "F");
      document.restoreGraphicsState();
      document.restoreGraphicsState();
      document.setDrawColor(220, 227, 234);
      document.roundedRect(pageMarginMm, cardTop, contentWidth, height, 2.5, 2.5, "S");
      commands = [];
    }

    function beginCard(heading: string): void {
      addPageIfNeeded(30);
      cursorY += 2;
      cardTop = cursorY;
      document.setFont("helvetica", "bold");
      document.setFontSize(10);
      const lines: string[] = document.splitTextToSize(heading, contentWidth - 8);
      let offset = 0;
      while (offset < lines.length) {
        if (cursorY + 10 > bottomLimit) {
          finishCard();
          document.addPage();
          cursorY = pageMarginMm;
          cardTop = cursorY;
        }
        const count = Math.min(lines.length - offset, Math.max(1, Math.floor((bottomLimit - cursorY - 5) / 5)));
        const height = 5 + count * 5;
        const top = cursorY;
        const visibleLines = lines.slice(offset, offset + count);
        commands.push(() => {
          document.setFillColor(...theme.background);
          document.rect(pageMarginMm, top, contentWidth, height, "F");
          document.setFont("helvetica", "bold");
          document.setFontSize(10);
          document.setTextColor(24, 43, 61);
          visibleLines.forEach((line, lineIndex) =>
            document.text(line, pageMarginMm + 4, top + 6.6 + lineIndex * 5));
        });
        cursorY += height;
        offset += count;
      }
    }

    function continuePole(): void {
      finishCard();
      document.addPage();
      cursorY = pageMarginMm;
      beginCard(`${title} (continued)`);
    }

    function groupHeading(groupTitle: string): void {
      if (cursorY + 15 > bottomLimit) continuePole();
      const top = cursorY;
      commands.push(() => {
        document.setFillColor(...theme.background);
        document.rect(pageMarginMm, top, contentWidth, 6.5, "F");
        document.setFont("helvetica", "bold");
        document.setFontSize(8.5);
        document.setTextColor(24, 43, 61);
        document.text(groupTitle, pageMarginMm + 3, top + 4.8);
      });
      cursorY += 6.5;
    }

    beginCard(title);
    for (const group of groups) {
      groupHeading(group.title);
      for (let index = 0; index < group.details.length; index += 2) {
        const fields = group.details.slice(index, index + 2);
        document.setFontSize(8.5);
        const columns = fields.map(({ label, value }) => {
          document.setFont("helvetica", "normal");
          const labels: string[] = document.splitTextToSize(label, labelWidth - 4);
          document.setFont("helvetica", "bold");
          const values: string[] = document.splitTextToSize(value || "Not provided", halfWidth - labelWidth - 4);
          return { labels, values };
        });
        const lineCount = Math.max(...columns.map(({ labels, values }) => Math.max(labels.length, values.length)));
        let offset = 0;
        while (offset < lineCount) {
          if (cursorY + rowLineHeight + 2 > bottomLimit) {
            continuePole();
            groupHeading(`${group.title} (continued)`);
          }
          let capacity = Math.max(1, Math.floor((bottomLimit - cursorY - 2) / rowLineHeight));
          const freshPageCapacity = Math.floor((bottomLimit - pageMarginMm - 35) / rowLineHeight);
          if (offset === 0 && lineCount > capacity && lineCount <= freshPageCapacity) {
            continuePole();
            groupHeading(`${group.title} (continued)`);
            capacity = Math.max(1, Math.floor((bottomLimit - cursorY - 2) / rowLineHeight));
          }
          const count = Math.min(capacity, lineCount - offset);
          const height = count * rowLineHeight + 2;
          const top = cursorY;
          const rowOffset = offset;
          commands.push(() => {
            document.setFillColor(250, 252, 254);
            document.rect(pageMarginMm, top, contentWidth, height, "F");
            document.setDrawColor(235, 239, 243);
            document.line(pageMarginMm, top + height, pageWidth - pageMarginMm, top + height);
            columns.forEach(({ labels, values }, column) => {
              const x = pageMarginMm + column * halfWidth;
              document.setFont("helvetica", "normal");
              document.setFontSize(8.5);
              document.setTextColor(89, 107, 124);
              const visibleLabels = rowOffset > 0 && labels.length === 1 && rowOffset < values.length
                ? labels : labels.slice(rowOffset, rowOffset + count);
              visibleLabels.forEach((line, lineIndex) =>
                document.text(line, x + 2.5, top + 4 + lineIndex * rowLineHeight));
              document.setFont("helvetica", "bold");
              document.setTextColor(...(group.title === "Result" && column === 0
                ? toneColors[resultTone] : [24, 43, 61] as const));
              values.slice(rowOffset, rowOffset + count).forEach((line, lineIndex) =>
                document.text(line, x + labelWidth, top + 4 + lineIndex * rowLineHeight));
            });
          });
          cursorY += height;
          offset += count;
        }
      }
    }
    finishCard();
    cursorY += 4;
  }

  function addTitle(title: string, generatedAt: string, spacingAfterMm = 3): void {
    document.setFont("helvetica", "bold");
    document.setFontSize(18);
    document.setTextColor(24, 43, 61);
    const titleLines: string[] = document.splitTextToSize(title, contentWidth);
    for (const line of titleLines) {
      document.text(line, pageMarginMm, cursorY);
      cursorY += 8;
    }
    document.setFont("helvetica", "normal");
    document.setFontSize(bodyFontSize);
    document.setTextColor(89, 107, 124);
    addWrappedText(`Generated: ${generatedAt}`);
    cursorY += 2;
    document.setFont("helvetica", "bold");
    document.setTextColor(0, 102, 112);
    addWrappedText("Please email this report to Ausgrid and await for acceptance response.");
    cursorY += spacingAfterMm;
  }

  function finish(): jsPDF {
    const pageCount = document.getNumberOfPages();
    const ribbonOpacity = document.GState({ opacity: 0.8 });
    for (let page = 1; page <= pageCount; page += 1) {
      document.setPage(page);
      document.saveGraphicsState();
      document.setGState(ribbonOpacity);
      document.setFillColor(0, 79, 101);
      document.rect(0, 0, pageWidth, 4, "F");
      document.restoreGraphicsState();
      document.setFont("helvetica", "normal");
      document.setFontSize(8);
      document.setTextColor(89, 107, 124);
      document.text(`Page ${page} of ${pageCount}`, pageWidth - pageMarginMm, pageHeight - 8, { align: "right" });
    }
    return document;
  }
  function startNewPage(): void {
    document.addPage();
    cursorY = pageMarginMm;
  }
  return { document, addTitle, addSection, addFields, addWrappedText, addPoleSummary, addAnswers, addPoleCard, addOutcome, startNewPage, finish };
}

function contactFields(contact: AssessmentReport["contact"]) {
  return [
    { label: "Contractor name", value: contact.contractorName },
    { label: "Company", value: contact.companyName ?? "Not provided" },
    { label: "Contact email", value: contact.email },
    { label: "Contact phone", value: contact.phone ?? "Not provided" },
  ];
}

export function createAssessmentPdf(report: AssessmentReport): jsPDF {
  const { addTitle, addSection, addFields, addAnswers, addPoleCard, addOutcome, startNewPage, finish } = createReportLayout();
  addTitle("TEA Assessment Outcome Report", report.generatedAt, 0);
  addSection("Contractor contact", 1);
  addFields(contactFields(report.contact));
  addSection("Assessment summary");
  addOutcome(report.outcome);
  addAnswers(report.screeningAnswers.map(({ answer }, index) => ({
    reference: `Q${index + 1}`, value: answer, tone: answer === "Yes" ? "success" : "danger",
  })));
  startNewPage();
  const poleNumber = report.assessmentInputs.find(({ label }) => label === "Pole number entered")?.value || "assessment";
  addPoleCard(`Pole: ${poleNumber}`, 0, [
    { title: "Result", details: [{ label: "Outcome", value: report.outcome.copy.title }] },
    { title: "Assessment inputs", details: report.assessmentInputs },
    ...report.calculatedSections,
  ], report.outcome.tone);
  return finish();
}

export function createBatchAssessmentPdf(report: BatchAssessmentReport): jsPDF {
  const { document, addTitle, addSection, addFields, addWrappedText, addPoleSummary, addAnswers, addPoleCard, startNewPage, finish } = createReportLayout();
  addTitle("TEA Assessment Outcome Report", report.generatedAt, 0);
  addSection("Contractor contact", 1);
  addFields(contactFields(report.contact));
  addSection("Assessment summary");
  document.setFont("helvetica", "bold");
  document.setFontSize(11);
  document.setTextColor(24, 43, 61);
  addWrappedText(`${report.summary.criteriaMetPercentage}% of poles passed the checks (${report.summary.counts["criteria-met"]} of ${report.summary.total}).`);
  addSection("Pole results");
  addPoleSummary(report);
  addAnswers(report.screeningAnswers.map((answer) => ({
    reference: answer.reference, value: `Yes ${answer.yes} / No ${answer.no}`,
  })));
  if (report.poles.length) startNewPage();
  report.poles.forEach((pole, index) => addPoleCard(`Pole ${index + 1} of ${report.poles.length}: ${pole.poleNumber}`, index, [
    {
      title: "Result",
      details: [
        { label: "Outcome", value: outcomeLabels[pole.outcome] },
        { label: "Screening exceptions", value: pole.exceptions.length ? pole.exceptions.join("; ") : "No screening exceptions." },
      ],
    },
    { title: "Assessment inputs", details: pole.assessmentInputs },
    ...pole.calculatedSections,
  ], batchTones[pole.outcome]));
  return finish();
}

function reportFilename(report: Pick<AssessmentReport, "contact" | "generatedAt">): string {
  const company = report.contact.companyName?.replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim() || "No company";
  const timestamp = report.generatedAt.replace(/[:.]/g, "-");
  return `TEA Results ${company} ${timestamp}.pdf`;
}

export function batchAssessmentReportFilename(report: BatchAssessmentReport): string {
  return reportFilename(report);
}

export function downloadBatchAssessmentPdf(report: BatchAssessmentReport): void {
  createBatchAssessmentPdf(report).save(batchAssessmentReportFilename(report));
}

export function assessmentReportFilename(report: AssessmentReport): string {
  return reportFilename(report);
}

export function downloadAssessmentPdf(report: AssessmentReport): void {
  createAssessmentPdf(report).save(assessmentReportFilename(report));
}
