import { expect, test, type Page, type Route } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { assessmentQuestions, batchAssessmentPolicy, pecDatasetFiles, poleMaterials } from "../src/index.js";
import { pecRecord, poleRecord } from "../tests/fixtures/calculator.js";

const pageErrors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/data/*.json", async (route) => {
    const filename = new URL(route.request().url()).pathname.split("/").pop();
    if (filename === "poles.json") {
      const poles = Array.from({ length: batchAssessmentPolicy.maximumPoles + 1 }, (_, index) =>
        poleRecord({ "pole-number": String(index).padStart(6, "0") }));
      poles.push(poleRecord({ "pole-number": "07" }), poleRecord({ "pole-number": "900001", "type-material": "concrete", "sap-pole-length": 14 }));
      await route.fulfill({ json: poles });
      return;
    }
    if (filename === "species-map.json") {
      await route.fulfill({ json: [{ key: "TEST", description: "Test species", "stress-grade": "S1", source: "fixture", "fb-mpa": 100 }] });
      return;
    }
    const material = poleMaterials.find((value) => pecDatasetFiles[value] === filename);
    if (!material) throw new Error(`Unexpected dataset request: ${filename}`);
    await route.fulfill({ json: [pecRecord({ "pole-type": material, length: material === "concrete" ? 14 : 12 })] });
  });
  await page.goto("/");
  await expect(page.locator("#data-status")).toContainText("Ready:");
});
test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page)).toEqual([]);
});

async function multiple(page: Page): Promise<void> {
  await page.locator(".mode-options label").filter({ hasText: "Multiple poles" }).click();
  await expect(page.locator("#batch-mode")).toBeVisible();
  await expect(page.locator("#single-mode")).toBeHidden();
}
async function single(page: Page): Promise<void> {
  await page.locator(".mode-options label").filter({ hasText: "Single pole" }).click();
}
async function add(page: Page, pole: string): Promise<void> {
  await page.locator("#batch-pole-number").fill(pole);
  await page.locator("#batch-pole-number").press("Enter");
}
function question(page: Page, id: string) {
  return page.locator(`.batch-question[data-question-id="${id}"]`);
}
async function measurements(page: Page, pole: string, depth = "2.4", length = "12", strength = "48"): Promise<void> {
  await page.getByRole("group", { name: `Pole ${pole}: Pole disc?` }).getByText("Yes", { exact: true }).click();
  await page.getByLabel(`Pole ${pole}: Tip height above ground (m)`, { exact: true }).fill(String(Number(length) - Number(depth)));
  await page.getByLabel(`Pole ${pole}: Pole length on disc (m)`, { exact: true }).selectOption(length);
  await page.getByLabel(`Pole ${pole}: Pole disc strength (kN)`, { exact: true }).selectOption(strength);
  await page.getByLabel(`Pole ${pole}: Occurrence (required)`, { exact: true }).selectOption("Generally");
  await page.getByLabel(`Pole ${pole}: Criticality (required)`, { exact: true }).selectOption("3");
}
async function singleMeasurements(page: Page, tip = "9.6", length = "12", strength = "48"): Promise<void> {
  await page.getByRole("group", { name: "Pole disc present?" }).getByText("Yes", { exact: true }).click();
  await page.locator("#tip-height").fill(tip);
  await page.locator("#pole-disc-length").selectOption(length);
  await page.locator("#pole-disc-strength").selectOption(strength);
}
async function calculateBatch(page: Page): Promise<void> {
  await page.locator("#batch-confirmation").check();
  await page.getByRole("button", { name: "Calculate all", exact: true }).click();
  await expect(page.locator("#batch-results")).toBeVisible();
}
async function loadDiagnosticPoles(page: Page): Promise<void> {
  await page.route("**/data/poles.json", async (route) => {
    await route.fulfill({ json: [
      poleRecord({ "pole-number": "000000", "sap-pole-length": 13 }),
      poleRecord({ "pole-number": "000001", "soil-type": null }),
      poleRecord({ "pole-number": "000002" }),
    ] });
  });
  await page.route("**/data/pec-timber.json", async (route) => {
    await route.fulfill({ json: [
      pecRecord({ length: 12, "ultimate-tip-load": 48 }),
      pecRecord({ length: 13, "ultimate-tip-load": 32 }),
    ] });
  });
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Ready:");
}
async function assessDiagnosticSingle(page: Page): Promise<void> {
  await page.locator("#pole-number").fill("000000");
  await page.locator("#pole-number").press("Enter");
  await singleMeasurements(page, "9.6", "12", "32");
  await page.locator("#criticality").selectOption("3");
  await page.locator("#confirmation").check();
  await page.locator("#calculate").click();
}

test("measurement fields stay visible, disable when inactive, and show paired disc strengths", async ({ page }) => {
  await page.locator("#pole-number").fill("000000");
  await page.locator("#pole-number").press("Enter");

  const discLength = page.locator("#pole-disc-length");
  const discStrength = page.locator("#pole-disc-strength");
  const circumference = page.locator("#circumference");
  const species = page.locator("#species");
  await expect(page.getByRole("group", { name: "Pole disc present?" }).getByLabel("No", { exact: true })).toBeChecked();
  await expect(discStrength.locator("option").first()).toHaveText("No pole strength on disc");
  await expect(species.locator("option").first()).toHaveText("No species info");
  await expect(discLength).toBeVisible();
  await expect(discLength).toBeDisabled();
  await expect(discLength.locator("option")).toHaveText(["12"]);
  await expect(discLength).toHaveValue("");
  await expect(discStrength).toBeVisible();
  await expect(discStrength).toBeDisabled();
  await expect(circumference).toBeVisible();
  await expect(circumference).toBeEnabled();
  await expect(species).toBeVisible();
  await expect(species).toBeEnabled();

  await page.getByRole("group", { name: "Pole disc present?" }).getByText("Yes", { exact: true }).click();
  await expect(discLength).toBeEnabled();
  await expect(discStrength.locator("option")).toHaveText([
    "No pole strength on disc", "48 kN ultimate (12 kN working)",
  ]);
  await discStrength.selectOption("48");
  await expect(circumference).toBeDisabled();
  await expect(species).toBeDisabled();
  await page.getByRole("group", { name: "Pole disc present?" }).getByText("No", { exact: true }).click();
  await expect(discLength).toBeDisabled();
  await expect(discStrength).toBeDisabled();
  await expect(circumference).toBeEnabled();

  await multiple(page);
  await add(page, "000000");
  const batchDisc = page.getByLabel("Pole 000000: Pole length on disc (m)", { exact: true });
  const batchStrength = page.getByLabel("Pole 000000: Pole disc strength (kN)", { exact: true });
  const batchCircumference = page.getByLabel("Pole 000000: Circumference at ground (mm)", { exact: true });
  await expect(page.getByRole("group", { name: "Pole 000000: Pole disc?" }).getByLabel("No", { exact: true })).toBeChecked();
  await expect(batchDisc).toBeVisible();
  await expect(batchDisc).toBeDisabled();
  await expect(batchDisc.locator("option")).toHaveText(["12"]);
  await expect(batchDisc).toHaveValue("");
  await expect(batchStrength).toBeVisible();
  await expect(batchStrength).toBeDisabled();
  await expect(batchCircumference).toBeEnabled();
  await page.getByRole("group", { name: "Pole 000000: Pole disc?" }).getByText("Yes", { exact: true }).click();
  await expect(batchStrength.locator("option")).toHaveText([
    "No pole strength on disc", "48 kN ultimate (12 kN working)",
  ]);
  await batchStrength.selectOption("48");
  await expect(batchCircumference).toBeDisabled();
  await expect(batchDisc).toBeEnabled();
});

test("below-minimum strength details are available for single and batch assessments", async ({ page }) => {
  await page.locator("#pole-number").fill("000000");
  await page.locator("#pole-number").press("Enter");
  await page.locator("#tip-height").fill("10");
  await page.locator("#circumference").fill("500");
  await page.locator("#confirmation").check();
  await page.locator("#calculate").click();
  await expect(page.locator("#outcome-title")).toHaveText("Please consult Ausgrid");
  const singleHelp = page.getByRole("button", { name: "Help: why this assessment is incomplete" });
  await singleHelp.hover();
  const singleDiagnostic = page.locator("#single-diagnostic-help");
  await expect(singleDiagnostic).toContainText("2.53 kN");
  await expect(singleDiagnostic).toContainText("No available strength at or below 2.53 kN");
  await expect(singleDiagnostic).toContainText("Minimum available PEC strength");
  await expect(singleDiagnostic).toContainText("48 kN");

  await multiple(page);
  await add(page, "000000");
  await page.getByLabel("Pole 000000: Tip height above ground (m)", { exact: true }).fill("10");
  await page.getByLabel("Pole 000000: Circumference at ground (mm)", { exact: true }).fill("500");
  await calculateBatch(page);
  const pole = page.locator('.batch-result[data-pole-number="000000"]');
  await pole.locator(":scope > summary").click();
  await pole.getByRole("button", { name: "Help: why pole 000000 could not be assessed" }).hover();
  const batchDiagnostic = pole.locator("#batch-diagnostic-help-0");
  await expect(batchDiagnostic).toContainText("2.53 kN");
  await expect(batchDiagnostic).toContainText("No available strength at or below 2.53 kN");
  await expect(batchDiagnostic).toContainText("Minimum available PEC strength");
  await expect(batchDiagnostic).toContainText("48 kN");
});

test("measurement guides are available in both modes and the pole register fits without horizontal scrolling", async ({ page }) => {
  const expectedGuides = [
    ["How to measure tip height from ground", "https://checkmyheight.com/tree-height/"],
    ["Manual measuring guide", "https://sensazioni.org/utility-pole-height-measurement-guide"],
  ] as const;
  async function expectGuides(id: string): Promise<void> {
    const guides = page.locator(id);
    await expect(guides.getByRole("heading", { name: "Measurement guides" })).toBeVisible();
    await expect(guides).toContainText("Help before you enter");
    const discGuide = guides.locator(".measurement-guide").filter({ hasText: "How to read a pole disc" });
    await expect(discGuide).toContainText("Strength, length and species");
    await expect(discGuide).toContainText("Coming soon");
    await expect(discGuide.getByRole("link")).toHaveCount(0);
    await expect(guides).toContainText("Every pole · metres to 2 decimal places");
    for (const [name, href] of expectedGuides) {
      const link = guides.getByRole("link", { name });
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute("href", href);
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
    const cards = await guides.locator(".measurement-guide").evaluateAll((elements) => elements.map((element) => {
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, top: element.getBoundingClientRect().top };
    }));
    expect(cards.map((card) => card.background)).toEqual(["rgb(255, 255, 255)", "rgb(255, 255, 255)"]);
    expect(Math.abs(cards[0]!.top - cards[1]!.top)).toBeLessThanOrEqual(1);
  }
  await expectGuides("#measurement-guides-single");

  await multiple(page);
  await expectGuides("#measurement-guides-batch");
  await add(page, "000000");
  const headers = page.locator(".pole-register thead th");
  expect(await headers.allTextContents()).not.toContain("Criteria");
  await expect(headers.nth(4)).toHaveText("Pole Disc Strength (kN): Ultimate (Working)");
  await expect(headers.last()).toHaveText("Remove?");
  await expect(page.locator(".register-scroll")).toHaveJSProperty("scrollWidth", await page.locator(".register-scroll").evaluate((element) => element.clientWidth));
  const remove = page.getByRole("button", { name: "Remove pole 000000", exact: true });
  await expect(remove).toHaveText("×");
  const poleCell = page.locator('.pole-register tbody th[scope="row"]');
  for (const width of [1440, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    if (width > 900) {
      await expect(poleCell).toHaveCSS("text-align", "center");
      await expect(poleCell).toHaveCSS("vertical-align", "middle");
      for (const header of await headers.all()) {
        await expect(header).toHaveCSS("text-align", "center");
        await expect(header).toHaveCSS("vertical-align", "middle");
      }
    } else {
      await expect(poleCell).toHaveCSS("text-align", "left");
    }
    const dimensions = await page.locator(".register-scroll").evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }));
    expect(dimensions.scrollWidth, `${width}px register should not overflow`).toBeLessThanOrEqual(dimensions.clientWidth);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  }
});

test("removing a pole keeps the page position and uses a compact grey circular button", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await multiple(page);
  for (const pole of ["000000", "000001", "000002", "000003"]) await add(page, pole);
  const remove = page.getByRole("button", { name: "Remove pole 000002", exact: true });
  const style = await remove.evaluate((element) => {
    const computed = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    return { radius: computed.borderRadius, width: box.width, height: box.height, color: computed.color };
  });
  expect(style.width).toBeLessThanOrEqual(32);
  expect(style.width).toBe(style.height);
  expect(parseFloat(style.radius)).toBeGreaterThanOrEqual(style.width / 2);
  const [red, green, blue] = style.color.match(/\d+/g)!.map(Number);
  expect(Math.max(red!, green!, blue!) - Math.min(red!, green!, blue!)).toBeLessThanOrEqual(40);

  await remove.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 40));
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(0);
  await remove.click();
  await expect(page.locator("#register-rows tr")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Remove pole 000003", exact: true })).toBeFocused();
  expect(Math.abs(await page.evaluate(() => window.scrollY) - before)).toBeLessThanOrEqual(2);
});

test("result message leads neutral detail sections in both modes", async ({ page }) => {
  await page.locator("#pole-number").fill("000000");
  await page.locator("#pole-number").press("Enter");
  await singleMeasurements(page);
  await page.locator("#criticality").selectOption("3");
  await page.locator("#confirmation").check();
  await page.locator("#calculate").click();
  const sections = page.locator("#outcome-facts details");
  await expect(sections.locator("summary")).toHaveText(["Site Measurements", "Pole Details", "Site Details", "Site Comparison", "Screening Answers for this pole"]);
  await expect(page.locator("#outcome-guidance")).not.toContainText("Safety guidance");
  const sectionHeaders = await sections.evaluateAll((elements) => elements.map((element) => {
    const style = getComputedStyle(element.querySelector("summary")!);
    return { background: style.backgroundColor, radius: style.borderRadius };
  }));
  expect(sectionHeaders.map((header) => header.background)).toEqual(Array(5).fill("rgb(248, 250, 252)"));
  expect(sectionHeaders.map((header) => header.radius)).toEqual(Array(5).fill("7px"));
  await expect(await sections.evaluateAll((elements) => elements.map((element) => getComputedStyle(element).backgroundColor)))
    .toEqual(Array(5).fill("rgb(255, 255, 255)"));
  const topGap = await page.locator("#results .outcome-content").evaluate((content) => {
    const firstPanel = content.querySelector("#outcome-panel");
    if (!firstPanel) throw new Error("Missing outcome panel.");
    return firstPanel.getBoundingClientRect().top - content.getBoundingClientRect().top;
  });
  expect(topGap).toBe(16);
  await expect(page.locator("#outcome-title")).toHaveText("Excavation can proceed");
  await expect(page.locator("#outcome-guidance")).toContainText("This screening result is not final approval or permission to excavate.");
  await expect(page.locator("#outcome-guidance")).toContainText("⚠");
  await expect(page.locator("#soil-code")).toHaveCount(0);
  const outcomeOrder = await page.locator("#outcome-panel").evaluate((panel) => [...panel.children].map((child) => child.id));
  expect(outcomeOrder.indexOf("outcome-title")).toBeLessThan(outcomeOrder.indexOf("outcome-guidance"));
  expect(outcomeOrder.indexOf("outcome-guidance")).toBeLessThan(outcomeOrder.indexOf("outcome-assessment"));
  for (const open of await sections.evaluateAll((elements) => elements.map((element) => (element as HTMLDetailsElement).open))) {
    expect(open).toBe(false);
  }
  await expect(page.locator("#outcome-facts").getByText("Tip height above ground", { exact: true })).toBeHidden();
  const siteMeasurements = sections.filter({ hasText: "Site Measurements" });
  await siteMeasurements.locator("summary").click();
  await expect(page.locator("#outcome-facts").getByText("Tip height above ground", { exact: true })).toBeVisible();
  await expect(siteMeasurements).not.toContainText("Inferred embedment depth");
  await sections.locator("summary").filter({ hasText: "Pole Details" }).click();
  await expect(page.locator("#outcome-facts").getByText("Soil code", { exact: true })).toBeVisible();

  await multiple(page);
  await add(page, "000000");
  await measurements(page, "000000");
  await calculateBatch(page);
  const pole = page.locator('.batch-result[data-pole-number="000000"]');
  await pole.locator("summary").first().click();
  await expect(pole.locator(".batch-result-body > h3").first()).toHaveText("Excavation can proceed");
  const batchSections = pole.locator(".batch-result-body details");
  await expect(batchSections.locator("summary")).toHaveText(["Site Measurements", "Pole Details", "Site Details", "Site Comparison", "Screening Answers for this pole"]);
  const batchHeaders = await batchSections.evaluateAll((elements) => elements.map((element) => {
    const style = getComputedStyle(element.querySelector("summary")!);
    return { background: style.backgroundColor, radius: style.borderRadius };
  }));
  expect(batchHeaders.map((header) => header.background)).toEqual(Array(5).fill("rgb(248, 250, 252)"));
  expect(batchHeaders.map((header) => header.radius)).toEqual(Array(5).fill("7px"));
  await expect(await batchSections.evaluateAll((elements) => elements.map((element) => getComputedStyle(element).backgroundColor)))
    .toEqual(Array(5).fill("rgb(255, 255, 255)"));
  await expect(pole.getByText("Required before excavating", { exact: true })).toBeHidden();
  await batchSections.locator("summary").filter({ hasText: "Site Comparison" }).click();
  await expect(pole.getByText("Required before excavating", { exact: true })).toBeVisible();
  await batchSections.locator("summary").filter({ hasText: "Screening Answers for this pole" }).click();
  await expect(pole.getByText(assessmentQuestions[0]!.text, { exact: true })).toBeVisible();
});

test("entered values survive a refresh without restoring the declaration or contact details", async ({ page }) => {
  await page.locator("#pole-number").fill("000000");
  await page.locator("#pole-number").press("Enter");
  await singleMeasurements(page, "9.65");
  await page.locator("#criticality").selectOption("3");
  await page.locator('input[name="acceptable-weather"][value=false]').locator("..").click();
  await page.locator("#confirmation").check();
  await page.locator("#calculate").click();
  await expect(page.locator("#results")).toBeVisible();
  await page.locator("#report-contractor-name").fill("Not saved");

  await multiple(page);
  await add(page, "000001");
  await add(page, "000002");
  await measurements(page, "000002");
  const group = question(page, "pole-not-condemned");
  await group.getByText("No", { exact: true }).click();
  await group.getByLabel("Pole 000001", { exact: true }).check();
  await group.getByRole("button", { name: "Done" }).click();
  await page.locator("#batch-confirmation").check();

  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await expect(page.locator("#batch-mode")).toBeVisible();
  await expect(page.locator("#register-rows tr")).toHaveCount(2);
  await expect(page.getByLabel("Pole 000002: Tip height above ground (m)", { exact: true })).toHaveValue("9.6");
  await expect(page.getByLabel("Pole 000002: Pole length on disc (m)", { exact: true })).toHaveValue("12");
  await expect(page.getByLabel("Pole 000002: Criticality (required)", { exact: true })).toHaveValue("3");
  await expect(page.getByRole("group", { name: "Pole 000002: Pole disc?" }).getByLabel("Yes", { exact: true })).toBeChecked();
  await expect(group.getByRole("radio", { name: "No", exact: true })).toBeChecked();
  await group.getByRole("button", { name: "Exception poles" }).click();
  await expect(group.getByLabel("Pole 000001", { exact: true })).toBeChecked();
  await expect(page.locator("#batch-confirmation")).not.toBeChecked();
  await expect(page.locator("#batch-results")).toBeHidden();

  await single(page);
  await expect(page.locator("#pole-number")).toHaveValue("000000");
  await expect(page.locator("#pole-status")).toContainText("Selected pole 000000");
  await expect(page.locator("#tip-height")).toHaveValue("9.65");
  await expect(page.locator("#pole-disc-present-yes")).toBeChecked();
  await expect(page.locator("#pole-disc-length")).toHaveValue("12");
  await expect(page.locator("#pole-disc-strength")).toHaveValue("48");
  await expect(page.locator("#criticality")).toHaveValue("3");
  await expect(page.locator('input[name="acceptable-weather"][value=false]')).toBeChecked();
  await expect(page.locator("#confirmation")).not.toBeChecked();
  await expect(page.locator("#report-contractor-name")).toHaveValue("");
  await expect(page.locator("#results")).toBeHidden();

  await page.getByRole("button", { name: "Start over" }).click();
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await expect(page.locator("#single-mode")).toBeVisible();
  await expect(page.locator("#pole-number")).toHaveValue("");
  await expect(page.locator('input[name="acceptable-weather"][value=true]')).toBeChecked();
  await multiple(page);
  await expect(page.locator("#register-rows tr")).toHaveCount(2);
  await expect(page.locator("#register-status")).toHaveClass(/sr-only/);
  await page.getByRole("button", { name: "Start over" }).click();
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await multiple(page);
  await expect(page.locator("#register-rows tr")).toHaveCount(0);
});

test("saved drafts appear while data is loading, then are validated before use", async ({ page }) => {
  await page.locator("#pole-number").fill("000000");
  await page.locator("#pole-number").press("Enter");
  await singleMeasurements(page, "9.65");
  await multiple(page);
  await add(page, "000001");
  await measurements(page, "000001");

  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const slowData = async (route: Route): Promise<void> => { await gate; await route.fallback(); };
  await page.route("**/data/poles.json", slowData);
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("#batch-mode")).toBeVisible();
    await expect(page.locator("#register-rows")).toContainText("000001");
    await expect(page.getByLabel("Pole 000001: Tip height above ground (m)", { exact: true })).toHaveValue("9.6");
    await expect(page.getByLabel("Pole 000001: Pole length on disc (m)", { exact: true })).toHaveValue("12");
    await expect(page.locator("#register-status")).toContainText("validat");
    await expect(page.getByLabel("Pole 000001: Tip height above ground (m)", { exact: true })).toBeDisabled();
    await expect(page.locator("#calculate")).toBeDisabled();
    await single(page);
    await expect(page.locator("#pole-number")).toHaveValue("000000");
    await expect(page.locator("#tip-height")).toHaveValue("9.65");
    await expect(page.locator("#pole-disc-length")).toHaveValue("12");
    await expect(page.locator("#pole-status")).toContainText("validat");
    await expect(page.locator("#tip-height")).toBeDisabled();
    await page.locator('input[name="acceptable-weather"][value=false]').locator("..").click();
  } finally {
    release();
  }
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await expect(page.locator("#pole-disc-length")).toHaveValue("12");
  await expect(page.locator("#tip-height")).toBeEnabled();
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await expect(page.locator('input[name="acceptable-weather"][value=false]')).toBeChecked();
  await multiple(page);
  await expect(page.getByLabel("Pole 000001: Tip height above ground (m)", { exact: true })).toHaveValue("9.6");
  await expect(page.getByLabel("Pole 000001: Tip height above ground (m)", { exact: true })).toBeEnabled();
  await page.unroute("**/data/poles.json", slowData);
});

test("saved details remain visible if data loading fails and restore on retry", async ({ page }) => {
  await page.locator("#pole-number").fill("000000");
  await page.locator("#pole-number").press("Enter");
  await singleMeasurements(page, "9.65");
  await multiple(page);
  await add(page, "000001");
  await measurements(page, "000001");
  const fail = async (route: Route): Promise<void> => { await route.fulfill({ status: 503, body: "Synthetic data failure" }); };
  await page.route("**/data/poles.json", fail);
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Data loading failed:");
  await expect(page.getByLabel("Pole 000001: Tip height above ground (m)", { exact: true })).toHaveValue("9.6");
  await expect(page.getByLabel("Pole 000001: Tip height above ground (m)", { exact: true })).toBeDisabled();
  await single(page);
  await expect(page.locator("#tip-height")).toHaveValue("9.65");
  await expect(page.locator("#tip-height")).toBeDisabled();
  await page.unroute("**/data/poles.json", fail);
  await page.locator("#retry").click();
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await expect(page.locator("#tip-height")).toHaveValue("9.65");
  await expect(page.locator("#tip-height")).toBeEnabled();
  await multiple(page);
  await expect(page.getByLabel("Pole 000001: Tip height above ground (m)", { exact: true })).toHaveValue("9.6");
});

test("saved poles missing from refreshed data are dropped with an accessible nonvisual notice", async ({ page }) => {
  await multiple(page);
  await add(page, "000001");
  await add(page, "000002");
  await page.route("**/data/poles.json", async (route) => {
    await route.fulfill({ json: [poleRecord({ "pole-number": "000002" })] });
  });
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await expect(page.locator("#register-rows tr")).toHaveCount(1);
  await expect(page.locator("#register-status")).toContainText("000001");
  await expect(page.locator("#register-status")).toHaveClass(/sr-only/);
});

test("pole register removes redundant text and uses compact paste and mobile layouts", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await multiple(page);
  const search = page.locator("#batch-pole-number");
  await expect(search).toHaveAttribute("placeholder", "e.g. FF48002");
  await expect(page.locator("#pole-number")).toHaveAttribute("placeholder", "e.g. FF48002");
  for (const id of ["batch-pole-help", "batch-pole-status", "register-status", "batch-measurement-help"]) {
    await expect(page.locator(`#${id}`)).toBeHidden();
  }
  await expect(page.getByRole("button", { name: "Help: Find a pole to add", exact: true })).toBeVisible();
  const caption = page.locator(".pole-register caption");
  await expect(caption).toContainText("Pole information");
  await expect(caption.locator("#register-count")).toHaveText("0 of 50 poles");
  await expect(caption.getByRole("button", { name: "Help: Pole information", exact: true })).toBeVisible();
  expect((await page.locator(".pole-register thead th").allTextContents()).join("")).not.toContain("*");

  await page.locator("#batch-paste summary").click();
  await expect(page.locator("#batch-paste-help")).toBeHidden();
  await expect(page.locator("#batch-paste").getByText(/A match means/)).toBeHidden();
  await expect(page.getByRole("button", { name: "Help: Pole numbers", exact: true })).toBeVisible();
  const textarea = page.locator("#batch-paste-input");
  await textarea.fill("000001\n000002");
  await page.locator("#batch-paste-check").click();
  const textBox = await textarea.boundingBox();
  const reviewBox = await page.locator("#batch-paste-review").boundingBox();
  if (!textBox || !reviewBox) throw new Error("Missing paste layout.");
  expect(textBox.width).toBeLessThanOrEqual(300);
  expect(reviewBox.x).toBeGreaterThan(textBox.x + textBox.width);
  expect(Math.abs(reviewBox.y - textBox.y)).toBeLessThanOrEqual(80);
  await page.getByRole("button", { name: "Add 2 ready poles" }).click();
  await expect(caption.locator("#register-count")).toHaveText("2 of 50 poles");

  await page.setViewportSize({ width: 390, height: 900 });
  const header = page.locator('#register-rows th[scope="row"]').first();
  const row = page.locator("#register-rows tr").first();
  const [headerBox, rowBox] = [await header.boundingBox(), await row.boundingBox()];
  if (!headerBox || !rowBox) throw new Error("Missing mobile card.");
  expect(headerBox.width).toBeGreaterThanOrEqual(rowBox.width - 30);
  expect(headerBox.height).toBeLessThanOrEqual(40);
});

test("incomplete results explain the confirmed issue and actual lookup values in both modes", async ({ page }) => {
  await loadDiagnosticPoles(page);
  await assessDiagnosticSingle(page);
  await expect(page.locator("#outcome-title")).toHaveText("Please consult Ausgrid");
  await expect(page.locator("#outcome-diagnostic")).toContainText("No PEC record matches this combination of values.");
  await expect(page.locator("#outcome-guidance")).toContainText("Do not treat an incomplete assessment as a pass");
  const singleHelp = page.getByRole("button", { name: "Help: why this assessment is incomplete" });
  const singlePanel = page.locator("#single-diagnostic-help");
  await singleHelp.hover();
  await expect(singlePanel).toBeVisible();
  await expect(singlePanel).toContainText("12 m (on-site)");
  await expect(singlePanel).toContainText("32 kN (on-site)");
  await expect(singlePanel).toContainText("does not identify any single value");
  await page.keyboard.press("Escape");
  await expect(singlePanel).toBeHidden();
  await singleHelp.focus();
  await expect(singlePanel).toBeVisible();
  await page.locator("#tip-height").fill("9.65");
  await expect(singlePanel).toHaveCount(0);
  await multiple(page);
  await add(page, "000000");
  await add(page, "000001");
  await measurements(page, "000000", "2.4", "12", "32");
  await measurements(page, "000001", "2.4", "12", "32");
  await calculateBatch(page);
  const noMatch = page.locator('.batch-result[data-pole-number="000000"]');
  const missingSoil = page.locator('.batch-result[data-pole-number="000001"]');
  await noMatch.locator(":scope > summary").click();
  await missingSoil.locator(":scope > summary").click();
  await expect(noMatch).toContainText("No PEC record matches this combination of values.");
  await expect(missingSoil).toContainText("The pole record has no soil code.");
  const matchHelp = noMatch.getByRole("button", { name: "Help: why pole 000000 could not be assessed" });
  const soilHelp = missingSoil.getByRole("button", { name: "Help: why pole 000001 could not be assessed" });
  await matchHelp.click();
  await expect(page.locator("#batch-diagnostic-help-0")).toContainText("12 m (on-site)");
  await soilHelp.click();
  await expect(page.locator("#batch-diagnostic-help-0")).toBeHidden();
  await expect(page.locator("#batch-diagnostic-help-1")).toBeVisible();
  await expect(page.locator("#batch-diagnostic-help-1")).not.toContainText("Pole length");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 320, height: 900 });
  await matchHelp.click();
  const box = await page.locator("#batch-diagnostic-help-0").boundingBox();
  if (!box) throw new Error("Missing diagnostic panel.");
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  expect(box.y + box.height).toBeLessThanOrEqual(900);
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.locator("#batch-diagnostic-help-0")).toHaveCount(0);
});

test("incomplete details remain available without native popovers", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(HTMLElement.prototype, "showPopover", { value: undefined, configurable: true });
  });
  await loadDiagnosticPoles(page);
  await assessDiagnosticSingle(page);
  await expect(page.locator("#single-diagnostic-help")).toBeVisible();
  await expect(page.locator("#single-diagnostic-help")).toContainText("12 m (on-site)");
  await expect(page.locator('[data-help="single-diagnostic-help"]')).toBeHidden();
  await multiple(page);
  await add(page, "000001");
  await measurements(page, "000001");
  await calculateBatch(page);
  await page.locator('.batch-result[data-pole-number="000001"] > summary').click();
  await expect(page.locator("#batch-diagnostic-help-0")).toBeVisible();
  await expect(page.locator("#batch-diagnostic-help-0")).toContainText("soil code");
});

test("shared help supports hover, focus and dismissal without submitting the form", async ({ page }) => {
  await expect(page.locator(".notice")).toHaveText("All requests require submission to Ausgrid and approval to authorise excavation.");
  const trigger = page.getByRole("button", { name: "Help: Assessment mode", exact: true });
  const panel = page.locator("#mode-help");
  await expect(panel).toBeHidden();
  await trigger.hover();
  await expect(panel).toBeVisible();
  await panel.hover();
  await expect(panel).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(panel).toBeHidden();
  await trigger.hover();
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await page.mouse.move(0, 0);
  await trigger.focus();
  await expect(panel).toBeVisible();
  await trigger.press("Escape");
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.press("Enter");
  await expect(panel).toBeVisible();
  await trigger.press("Tab");
  await expect(panel).toBeHidden();
  await trigger.focus();
  await expect(panel).toBeVisible();
  await trigger.press("Enter");
  await expect(panel).toBeVisible();
  await trigger.press("Enter");
  await expect(panel).toBeHidden();
  await trigger.click();
  await expect(panel).toBeVisible();
  await page.locator("h1").click();
  await expect(panel).toBeHidden();
  await trigger.click();
  await expect(panel).toBeVisible();
  await page.evaluate(() => window.scrollBy(0, 120));
  await expect(panel).toBeHidden();
  await expect(page.locator("#form-error")).toBeHidden();
  await expect(page.locator("#confirmation")).not.toBeChecked();
});

test("help fits the viewport in both modes and essential guidance stays visible", async ({ page }, testInfo) => {
  const modeHelp = page.getByRole("button", { name: "Help: Assessment mode", exact: true });
  const dataHelp = page.getByRole("button", { name: "Help: Data status", exact: true });
  for (const mode of ["single", "multiple"] as const) {
    if (mode === "multiple") await multiple(page);
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [trigger, id] of [[modeHelp, "mode-help"], [dataHelp, "data-help"]] as const) {
        await trigger.click();
        const panel = page.locator(`#${id}`);
        await expect(panel).toBeVisible();
        const box = await panel.boundingBox();
        if (!box) throw new Error("Missing help panel.");
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.y + box.height).toBeLessThanOrEqual(900);
        if (id === "data-help" && (width === 390 || width === 1440)) {
          await page.screenshot({ path: testInfo.outputPath(`help-${mode}-${width}.png`) });
        }
        await page.keyboard.press("Escape");
      }
      expect(await modeHelp.evaluate((button) => getComputedStyle(button).fontSize))
        .toBe(await dataHelp.evaluate((button) => getComputedStyle(button).fontSize));
      expect(await page.locator("#mode-help").evaluate((panel) => getComputedStyle(panel).fontSize))
        .toBe(await page.locator("#data-help").evaluate((panel) => getComputedStyle(panel).fontSize));
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
    }
    for (const id of mode === "single" ? ["pole-help"] : ["batch-pole-help", "batch-measurement-help"]) {
      await expect(page.locator(`#${id}`)).toBeHidden();
      await page.locator(`button[data-help="${id}"]`).click();
      await expect(page.locator(`#${id}`)).toBeVisible();
      await page.keyboard.press("Escape");
    }
    if (mode === "single") await expect(page.locator("#measurement-help")).toBeVisible();
    await expect(page.locator("#data-status")).toContainText("Ready:");
  }
  await page.getByRole("button", { name: "Help: Conditions for all poles", exact: true }).click();
  await expect(page.locator("#batch-criteria-help")).toBeVisible();
  await single(page);
  await expect(page.locator("#batch-criteria-help")).toBeHidden();
  await page.getByRole("button", { name: "Help: Measurements and options", exact: true }).click();
  await expect(page.locator("#measurements-help")).toBeVisible();
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.locator("#measurements-help")).toBeHidden();
});

test("explanatory text remains available without native popover support", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(HTMLElement.prototype, "showPopover", { value: undefined, configurable: true });
  });
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await expect(page.locator("#mode-help")).toBeVisible();
  await expect(page.locator("#mode-help")).toContainText("Each mode keeps its own draft");
  await expect(page.locator('[data-help="mode-help"]')).toBeHidden();
  await multiple(page);
  await expect(page.locator("#batch-criteria-help")).toBeVisible();
});

test.describe("touch help", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 900 } });
  test("a first tap opens help, a second closes it, and outside taps dismiss it", async ({ page }) => {
    const trigger = page.getByRole("button", { name: "Help: Assessment mode", exact: true });
    const panel = page.locator("#mode-help");
    await trigger.tap();
    await expect(panel).toBeVisible();
    await trigger.tap();
    await expect(panel).toBeHidden();
    await trigger.tap();
    await expect(panel).toBeVisible();
    await page.locator("h1").tap();
    await expect(panel).toBeHidden();
    await expect(page.locator("#form-error")).toBeHidden();
  });
  test("incomplete assessment details open and close on tap", async ({ page }) => {
    await loadDiagnosticPoles(page);
    await assessDiagnosticSingle(page);
    const trigger = page.getByRole("button", { name: "Help: why this assessment is incomplete" });
    const panel = page.locator("#single-diagnostic-help");
    await trigger.tap();
    await expect(panel).toBeVisible();
    await trigger.tap();
    await expect(panel).toBeHidden();
  });
});

test("single-pole autocomplete, validation and a genuine PDF download still work", async ({ page }) => {
  await expect(page.getByRole("radio", { name: "Single pole", exact: true })).toBeChecked();
  const input = page.locator("#pole-number");
  await input.fill("000");
  await expect(page.locator("#pole-matches [role=option]")).toHaveCount(20);
  await page.getByRole("button", { name: "More matches", exact: true }).click();
  await expect(page.locator("#pole-matches [role=option]").first()).toHaveText("000020");
  await input.press("ArrowDown");
  await input.press("Enter");
  await expect(input).toHaveValue("000020");
  await expect(page.locator("#tip-height")).toBeFocused();
  await input.fill("07");
  await input.press("Enter");
  await expect(page.locator("#pole-status")).toContainText("Selected pole 07.");
  await singleMeasurements(page);
  await page.locator("#occurrence").selectOption("Generally");
  await page.locator("#criticality").selectOption("3");
  await page.locator("#calculate").click();
  await expect(page.locator("#form-error")).toContainText("Confirm");
  await page.locator("#confirmation").check();
  await page.locator("#calculate").click();
  await expect(page.locator("#outcome-title")).toHaveText("Excavation can proceed");
  await page.getByRole("checkbox", { name: "Voltage test before contact" }).check();
  await expect(page.locator("#outcome-title")).toHaveText("Excavation can proceed");
  await page.locator("#report-contractor-name").fill("Synthetic Contractor");
  await page.locator("#report-company-name").fill("Example Civil");
  await page.locator("#report-contact-email").fill("contractor@example.test");
  const downloadPromise = page.waitForEvent("download");
  await page.locator("#download-report").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^TEA Results Example Civil \d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.pdf$/);
  const path = await download.path();
  if (!path) throw new Error("PDF download has no local path.");
  expect((await readFile(path)).subarray(0, 5).toString()).toBe("%PDF-");
});

test("pole disc measurements are used and stored SAP values are never fallbacks", async ({ page }) => {
  await page.route("**/data/poles.json", async (route) => {
    await route.fulfill({ json: [poleRecord({ "pole-number": "000000", "sap-pole-length": 13 })] });
  });
  await page.route("**/data/pec-timber.json", async (route) => {
    await route.fulfill({ json: [
      pecRecord({ length: 13, "ultimate-tip-load": 48 }),
      pecRecord({ length: 12, "ultimate-tip-load": 32 }),
    ] });
  });
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await page.locator("#pole-number").fill("000000");
  await page.locator("#pole-number").press("Enter");
  await singleMeasurements(page, "9.6", "12", "32");
  await page.locator("#criticality").selectOption("3");
  await page.locator("#confirmation").check();
  await page.locator("#calculate").click();
  await expect(page.locator("#outcome-facts")).toContainText("12 m (pole disc)");
  await expect(page.locator("#outcome-facts")).toContainText("32 kN (8 kN working)");
  await page.getByRole("group", { name: "Pole disc present?" }).getByText("No", { exact: true }).click();
  await page.locator("#calculate").click();
  await expect(page.locator("#outcome-title")).toHaveText("Review the information");
  await page.getByRole("button", { name: "Help: why this assessment is incomplete" }).click();
  await expect(page.locator("#single-diagnostic-help")).toContainText("Circumference at ground level");
  await multiple(page);
  await add(page, "000000");
  await measurements(page, "000000", "2.4", "12", "32");
  await calculateBatch(page);
  const pole = page.locator('.batch-result[data-pole-number="000000"]');
  await pole.locator(":scope > summary").click();
  await expect(pole).toContainText("12 m (pole disc)");
  await expect(pole).toContainText("32 kN (8 kN working)");
});

test("new poles default occurrence and criticality while allowing independent edits", async ({ page }) => {
  await page.route("**/data/pec-*.json", async (route) => {
    const filename = new URL(route.request().url()).pathname.split("/").pop();
    const material = poleMaterials.find((value) => pecDatasetFiles[value] === filename);
    if (!material) throw new Error(`Unexpected dataset request: ${filename}`);
    const length = material === "concrete" ? 14 : 12;
    await route.fulfill({ json: [
      pecRecord({ "pole-type": material, length, occurrence: "Generally", criticality: 2 }),
      pecRecord({ "pole-type": material, length, occurrence: "Drainage", criticality: 3 }),
      pecRecord({ "pole-type": material, length, occurrence: "Crests & Upper Slopes", criticality: 3 }),
      pecRecord({ "pole-type": material, length, occurrence: "Occasionally", criticality: 3 }),
    ] });
  });
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await page.locator("#pole-number").fill("000000");
  await page.locator("#pole-number").press("Enter");
  await expect(page.locator("#occurrence")).toHaveValue("Generally");
  expect(await page.locator("#occurrence option").evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value)))
    .toEqual(["Crests & Upper Slopes", "Drainage", "Generally"]);
  await expect(page.locator("#criticality")).toHaveValue("2");
  expect(await page.locator("#criticality option").evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value)))
    .toEqual(["1", "2", "3"]);
  await singleMeasurements(page);
  await page.locator("#confirmation").check();
  await page.locator("#calculate").click();
  await expect(page.locator("#outcome-title")).toHaveText("Excavation can proceed");
  await page.locator("#occurrence").selectOption("Drainage");
  await page.locator("#criticality").selectOption("3");
  await expect(page.locator("#results")).toBeHidden();
  await multiple(page);
  await add(page, "000000");
  const firstOccurrence = page.getByLabel("Pole 000000: Occurrence (required)", { exact: true });
  const firstCriticality = page.getByLabel("Pole 000000: Criticality (required)", { exact: true });
  await expect(firstOccurrence).toHaveValue("Generally");
  expect(await firstOccurrence.locator("option").evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value)))
    .toEqual(["Crests & Upper Slopes", "Drainage", "Generally"]);
  await expect(firstCriticality).toHaveValue("2");
  expect(await firstCriticality.locator("option").evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value)))
    .toEqual(["1", "2", "3"]);
  await firstOccurrence.selectOption("Drainage");
  await firstCriticality.selectOption("3");
  await page.locator("#batch-paste summary").click();
  await page.locator("#batch-paste-input").fill("000001\n000002");
  await page.locator("#batch-paste-check").click();
  await page.getByRole("button", { name: "Add 2 ready poles" }).click();
  await expect(firstOccurrence).toHaveValue("Drainage");
  await expect(firstCriticality).toHaveValue("3");
  for (const pole of ["000001", "000002"]) {
    await expect(page.getByLabel(`Pole ${pole}: Occurrence (required)`, { exact: true })).toHaveValue("Generally");
    await expect(page.getByLabel(`Pole ${pole}: Criticality (required)`, { exact: true })).toHaveValue("2");
  }
  await single(page);
  await expect(page.locator("#occurrence")).toHaveValue("Drainage");
  await expect(page.locator("#criticality")).toHaveValue("3");
  await page.locator("#pole-number").fill("000001");
  await page.locator("#pole-number").press("Enter");
  await expect(page.locator("#occurrence")).toHaveValue("Generally");
  await expect(page.locator("#criticality")).toHaveValue("2");

  await page.evaluate(() => {
    for (const [key, multiple] of [["excavation-assessment:single-draft", false], ["excavation-assessment:multiple-draft", true]] as const) {
      const saved = JSON.parse(localStorage.getItem(key)!);
      const values = multiple ? saved.draft.rows[0].values : saved.draft.values;
      values.occurrence = "Occasionally";
      values.criticality = "7";
      values.poleDiscLengthM = "999";
      localStorage.setItem(key, JSON.stringify(saved));
    }
  });
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await expect(page.locator("#occurrence")).toHaveValue("");
  await expect(page.locator("#criticality")).toHaveValue("");
  await expect(page.locator("#pole-disc-length")).toHaveValue("");
  await expect(page.locator("#pole-status")).toContainText("Saved occurrence is no longer available");
  await expect(page.locator("#pole-status")).toContainText("Saved criticality is no longer available");
  await expect(page.locator("#pole-status")).toContainText("Saved pole length is no longer available");
  await page.locator("#occurrence").selectOption("Drainage");
  await page.locator("#criticality").selectOption("3");
  await expect(page.locator("#occurrence")).toHaveValue("Drainage");
  await expect(page.locator("#criticality")).toHaveValue("3");
  await multiple(page);
  await expect(page.getByLabel("Pole 000000: Occurrence (required)", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Pole 000000: Criticality (required)", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Pole 000000: Pole length on disc (m)", { exact: true })).toHaveValue("");
  await expect(page.locator("#register-status")).toContainText("Saved occurrence is no longer available for pole 000000");
  await expect(page.locator("#register-status")).toContainText("Saved criticality is no longer available for pole 000000");
  await expect(page.locator("#register-status")).toContainText("Saved pole length is no longer available for pole 000000");
  await page.getByLabel("Pole 000000: Occurrence (required)", { exact: true }).selectOption("Drainage");
  await page.getByLabel("Pole 000000: Criticality (required)", { exact: true }).selectOption("3");
  await expect(page.getByLabel("Pole 000000: Occurrence (required)", { exact: true })).toHaveValue("Drainage");
  await expect(page.getByLabel("Pole 000000: Criticality (required)", { exact: true })).toHaveValue("3");
});

test("the browser icon uses the lightning bolt", async ({ page }) => {
  const icon = page.locator('link[rel="icon"]');
  await expect(icon).toHaveAttribute("type", "image/svg+xml");
  const href = await icon.getAttribute("href");
  if (!href) throw new Error("Missing browser icon URL.");
  const response = await page.request.get(href);
  expect(response.ok()).toBe(true);
  expect(await response.text()).toContain("<path");
});

test("no-disc timber form infers length and strength from height, circumference and species", async ({ page }) => {
  await page.route("**/data/pec-*.json", async (route) => {
    const filename = new URL(route.request().url()).pathname.split("/").pop();
    const material = poleMaterials.find((value) => pecDatasetFiles[value] === filename);
    if (!material) throw new Error(`Unexpected dataset request: ${filename}`);
    const length = material === "concrete" ? 14 : 12;
    await route.fulfill({ json: [14, 16, 20].map((strength) => pecRecord({
      "pole-type": material, length, "ultimate-tip-load": strength, occurrence: "Generally", criticality: 2,
    })) });
  });
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await page.locator("#pole-number").fill("000000");
  await page.locator("#pole-number").press("Enter");
  await page.locator("#tip-height").fill("9.6");
  await page.locator("#circumference").fill("900");
  await page.locator("#species").selectOption("TEST");
  await page.locator("#confirmation").check();
  await page.locator("#calculate").click();
  await expect(page.locator("#outcome-title")).toHaveText("Excavation can proceed");
  await expect(page.locator("#outcome-facts")).toContainText("12 m (estimated from tip height)");
  await expect(page.locator("#outcome-facts")).toContainText("2.4 m");
  await expect(page.locator("#outcome-facts")).toContainText("16 kN (4 kN working)");
  await expect(page.locator("#outcome-facts")).toContainText("NS220 timber formula (f'b S1)");
  await expect(page.locator("#outcome-facts")).toContainText("Calculated strength before PEC rounding");
  await expect(page.locator("#outcome-facts")).toContainText("19.24 kN");
  await expect(page.locator("#outcome-facts")).toContainText("Rounded PEC strength used");
  await expect(page.locator("#outcome-facts")).toContainText("16 kN");
});

test("missing default occurrence is visible and requires a selection in both modes", async ({ page }) => {
  await page.route("**/data/pec-*.json", async (route) => {
    const filename = new URL(route.request().url()).pathname.split("/").pop();
    const material = poleMaterials.find((value) => pecDatasetFiles[value] === filename);
    if (!material) throw new Error(`Unexpected dataset request: ${filename}`);
    await route.fulfill({ json: [pecRecord({ "pole-type": material, length: material === "concrete" ? 14 : 12, occurrence: "Drainage", criticality: 2 })] });
  });
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await page.locator("#pole-number").fill("000000");
  await page.locator("#pole-number").press("Enter");
  await expect(page.locator("#occurrence")).toHaveValue("");
  await expect(page.locator("#criticality")).toHaveValue("2");
  await expect(page.locator("#pole-status")).toContainText("Generally is unavailable");
  await singleMeasurements(page);
  await page.locator("#confirmation").check();
  await page.locator("#calculate").click();
  await expect(page.locator("#form-error")).toContainText("occurrence");
  await page.locator("#occurrence").selectOption("Drainage");
  await expect(page.locator("#occurrence")).toHaveValue("Drainage");
  await multiple(page);
  await add(page, "000000");
  await expect(page.getByLabel("Pole 000000: Occurrence (required)", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Pole 000000: Criticality (required)", { exact: true })).toHaveValue("2");
  await expect(page.locator("#register-status")).toContainText("Generally is unavailable");
  await page.getByLabel("Pole 000000: Occurrence (required)", { exact: true }).selectOption("Drainage");
  await expect(page.getByLabel("Pole 000000: Occurrence (required)", { exact: true })).toHaveValue("Drainage");
  await page.locator("#batch-paste summary").click();
  await page.locator("#batch-paste-input").fill("000001");
  await page.locator("#batch-paste-check").click();
  await page.getByRole("button", { name: "Add 1 ready pole" }).click();
  await expect(page.getByLabel("Pole 000001: Occurrence (required)", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Pole 000001: Criticality (required)", { exact: true })).toHaveValue("2");
  await expect(page.locator("#register-status")).toContainText("Generally is unavailable");
});

test("modes retain separate drafts, invalidate results and reset only the active mode", async ({ page }) => {
  await page.locator("#pole-number").fill("000000");
  await page.locator("#pole-number").press("Enter");
  await singleMeasurements(page, "9.65");
  await page.locator('input[name="pole-not-condemned"][value=false]').locator("..").click();
  await page.locator("#confirmation").check();
  await page.locator("#calculate").click();
  await expect(page.locator("#results")).toBeVisible();
  await page.locator("#report-contractor-name").fill("Keep this draft");
  await multiple(page);
  await expect(page.locator("#results")).toBeHidden();
  await add(page, "000001");
  await measurements(page, "000001");
  await calculateBatch(page);
  await single(page);
  await expect(page.locator("#batch-results")).toBeHidden();
  await expect(page.locator("#tip-height")).toHaveValue("9.65");
  await expect(page.locator("#confirmation")).toBeChecked();
  await expect(page.locator("#report-contractor-name")).toHaveValue("Keep this draft");
  await expect(page.locator('input[name="pole-not-condemned"][value=false]')).toBeChecked();
  await expect(page.locator("#results")).toBeHidden();
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.locator("#pole-number")).toHaveValue("");
  await multiple(page);
  await expect(page.locator("#register-rows tr")).toHaveCount(1);
  await expect(page.getByLabel("Pole 000001: Tip height above ground (m)", { exact: true })).toHaveValue("9.6");
  await expect(page.locator("#batch-confirmation")).toBeChecked();
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.locator("#register-rows tr")).toHaveCount(0);
  await expect(page.locator("#batch-confirmation")).toBeDisabled();
});

test("shared questions synchronize exceptions, disclosures and the report-wide review", async ({ page }) => {
  await multiple(page);
  await add(page, "000000");
  await add(page, "000001");
  const weather = question(page, "acceptable-weather");
  await weather.getByText("No", { exact: true }).click();
  await expect(weather.locator(".exception-panel")).toBeVisible();
  await weather.getByRole("button", { name: "Done" }).click();
  await expect(weather.getByRole("alert")).toContainText("Select at least one");
  await page.locator("#batch-confirmation").check();
  await page.locator("#calculate").click();
  await expect(page.locator("#batch-results")).toBeHidden();
  await expect(weather.getByLabel("Pole 000000", { exact: true })).toBeFocused();
  await weather.getByLabel("Pole 000000", { exact: true }).check();
  await weather.getByLabel("Pole 000001", { exact: true }).check();
  await expect(page.locator("#batch-confirmation")).not.toBeChecked();
  await weather.getByRole("button", { name: "Done" }).click();
  await expect(weather.locator(".exception-panel")).toBeHidden();
  await page.locator("#batch-confirmation").check();
  await weather.getByRole("button", { name: "Exception poles" }).click();
  await expect(weather.getByLabel("Pole 000000", { exact: true })).toBeChecked();
  await expect(page.locator("#batch-confirmation")).toBeChecked();
  await weather.getByLabel("Pole 000000", { exact: true }).uncheck();
  await weather.getByLabel("Pole 000001", { exact: true }).uncheck();
  await expect(weather.getByRole("radio", { name: "Yes", exact: true })).toBeChecked();
  await weather.getByLabel("Pole 000001", { exact: true }).check();
  await expect(weather.getByRole("radio", { name: "No", exact: true })).toBeChecked();
  await weather.getByText("Yes", { exact: true }).click();
  await expect(weather.getByLabel("Pole 000001", { exact: true })).not.toBeChecked();
  await expect(question(page, "pole-not-condemned").getByRole("radio", { name: "Yes", exact: true })).toBeChecked();
  await single(page);
  await expect(page.locator('input[name="acceptable-weather"][value=true]')).toBeChecked();
});

test("clicking a suggestion adds it immediately, hides registered poles and restores removed poles", async ({ page }) => {
  await multiple(page);
  const search = page.locator("#batch-pole-number");
  const suggestions = page.locator("#batch-pole-matches");
  await search.fill("000");
  await suggestions.getByRole("option", { name: "000000", exact: true }).click();
  await expect(page.locator("#register-rows tr")).toHaveCount(1);
  await expect(search).toHaveValue("");
  await expect(page.getByRole("button", { name: "Add pole", exact: true })).toHaveCount(0);
  await search.fill("000");
  await expect(suggestions.getByRole("option")).toHaveCount(20);
  await expect(suggestions.getByRole("option", { name: "000000", exact: true })).toHaveCount(0);
  await expect(suggestions.getByRole("option").first()).toHaveText("000001");
  await page.locator("#batch-more-poles").click();
  await expect(suggestions.getByRole("option").first()).toHaveText("000021");
  await expect(page.locator("#batch-pole-status")).toContainText("Showing 21-40");
  await page.getByRole("button", { name: "Remove pole 000000", exact: true }).click();
  await suggestions.getByRole("option", { name: "000000", exact: true }).click();
  await expect(page.locator("#register-rows tr")).toHaveCount(1);
  await expect(page.locator("#form-error")).toBeHidden();
});

test("pasted pole review adds only ready entries and preserves existing assessment data", async ({ page }) => {
  await multiple(page);
  await add(page, "000000");
  await measurements(page, "000000");
  const group = question(page, "pole-not-condemned");
  await group.getByText("No", { exact: true }).click();
  await group.getByLabel("Pole 000000", { exact: true }).check();
  await group.getByRole("button", { name: "Done" }).click();
  await calculateBatch(page);
  const disclosure = page.locator("#batch-paste");
  await disclosure.locator("summary").focus();
  await page.keyboard.press("Enter");
  const input = page.locator("#batch-paste-input");
  await input.fill("1");
  await page.locator("#batch-paste-check").click();
  await expect(page.locator("#batch-paste-add")).toBeHidden();
  await expect(page.locator("#batch-results")).toBeVisible();
  await expect(page.locator("#batch-confirmation")).toBeChecked();
  await input.fill("000001\n000002\n1\n000001\n000000\n000003\tother");
  await page.locator("#batch-paste-check").click();
  await expect(page.locator("#batch-results")).toBeVisible();
  await expect(page.locator("#batch-confirmation")).toBeChecked();
  await expect(page.locator("#batch-paste-status")).toContainText("2 ready to add; 4 need attention");
  await expect(page.locator("#batch-paste-review")).toContainText("Line 3: 1 - Not found");
  await expect(page.locator("#batch-paste-review")).toContainText("Duplicate in pasted list");
  await expect(page.locator("#batch-paste-review")).toContainText("Already in the register");
  await expect(page.locator("#batch-paste-review")).toContainText("Multiple columns detected");
  await page.getByRole("button", { name: "Add 2 ready poles" }).click();
  await expect(page.locator("#register-rows tr")).toHaveCount(3);
  await expect(disclosure).not.toHaveAttribute("open", "");
  await expect(page.locator("#register-status")).toContainText("4 entries were not added");
  await expect(page.locator("#batch-results")).toBeHidden();
  await expect(page.locator("#batch-confirmation")).not.toBeChecked();
  await expect(page.getByLabel("Pole 000000: Tip height above ground (m)", { exact: true })).toHaveValue("9.6");
  await group.getByRole("button", { name: "Exception poles" }).click();
  await expect(group.getByLabel("Pole 000000", { exact: true })).toBeChecked();
  await expect(group.getByLabel("Pole 000001", { exact: true })).not.toBeChecked();
  await expect(page.locator("#batch-paste-status")).toContainText("Added 2 poles. 4 entries were not added.");
  await expect(page.locator("#batch-paste-review")).toContainText("Line 3: 1 - Not found");
  await single(page);
  await multiple(page);
  await expect(input).toHaveValue("000001\n000002\n1\n000001\n000000\n000003\tother");
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(input).toHaveValue("");
  await expect(disclosure).not.toHaveAttribute("open", "");
});

test("pasted list requires a fresh check and respects remaining capacity", async ({ page }) => {
  await multiple(page);
  await page.locator("#batch-paste summary").click();
  const input = page.locator("#batch-paste-input");
  await input.fill("000001\n000002");
  await page.locator("#batch-paste-check").click();
  await input.fill("000001");
  await expect(page.locator("#batch-paste-add")).toBeHidden();
  await page.locator("#batch-paste-check").click();
  await add(page, "000000");
  await expect(page.locator("#batch-paste-status")).toContainText("register changed");
  await expect(page.locator("#batch-paste-add")).toBeHidden();
  await input.fill(Array.from({ length: 48 }, (_, index) => String(index + 1).padStart(6, "0")).join("\n"));
  await page.locator("#batch-paste-check").click();
  await page.getByRole("button", { name: "Add 48 ready poles" }).click();
  await expect(page.locator("#batch-paste")).not.toHaveAttribute("open", "");
  await page.locator("#batch-paste summary").click();
  await input.fill("000049\n000050");
  await page.locator("#batch-paste-check").click();
  await expect(page.locator("#batch-paste-status")).toContainText("1 ready to add; 1 needs attention");
  await expect(page.locator("#batch-paste-review")).toContainText("Beyond the 50-pole report limit");
  await page.getByRole("button", { name: "Add 1 ready pole" }).click();
  await expect(page.locator("#register-rows tr")).toHaveCount(50);
  await expect(page.locator("#batch-pole-number")).toBeDisabled();
  await page.setViewportSize({ width: 320, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test("Yes collapses the exception panel even when Yes was already selected", async ({ page }) => {
  await multiple(page);
  await add(page, "000000");
  const group = question(page, "acceptable-weather");
  await group.getByText("No", { exact: true }).click();
  await group.getByText("Yes", { exact: true }).click();
  await expect(group.locator(".exception-panel")).toBeHidden();
  await group.getByRole("button", { name: "Exception poles" }).click();
  await group.getByLabel("Pole 000000", { exact: true }).check();
  await group.getByText("Yes", { exact: true }).click();
  await expect(group.locator(".exception-panel")).toBeHidden();
  await group.getByRole("button", { name: "Exception poles" }).click();
  await expect(group.getByLabel("Pole 000000", { exact: true })).not.toBeChecked();
  await group.getByText("Yes", { exact: true }).click();
  await expect(group.locator(".exception-panel")).toBeHidden();
  await expect(group.locator(".exception-count")).toHaveCount(0);
});

test("mixed outcomes use all poles in the summary, retain individual answers and clear on edits", async ({ page }, testInfo) => {
  await multiple(page);
  for (let index = 0; index < 5; index += 1) {
    const pole = String(index).padStart(6, "0");
    await add(page, pole);
    if (index !== 3) await measurements(page, pole, index === 4 ? "2.3" : "2.4");
  }
  for (const [id, pole] of [["acceptable-weather", "000001"], ["pole-not-condemned", "000002"]]) {
    const group = question(page, id!);
    await group.getByText("No", { exact: true }).click();
    await group.getByLabel(`Pole ${pole}`, { exact: true }).check();
    await group.getByRole("button", { name: "Done" }).click();
  }
  await calculateBatch(page);
  const results = page.locator("#batch-results");
  await expect(results.locator(".batch-percentage strong")).toHaveText("20% of poles passed the checks (1 of 5).");
  await expect(results.locator(".batch-percentage .field-help")).toHaveText("Ausgrid approval is still required before excavation.");
  for (const [label, expected] of [["Total poles", "5"], ["Criteria met", "1"], ["Weather restricted", "1"], ["Criteria not met", "2"], ["Invalid input", "1"], ["Unable to assess", "0"]]) {
    await expect(results.locator(".summary-tile").filter({ has: page.getByText(label!, { exact: true }) }).locator("dd")).toHaveText(expected!);
  }
  const weatherResult = results.locator('[data-pole-number="000001"]');
  await weatherResult.locator(":scope > summary").click();
  await expect(weatherResult).toContainText("Suitable weather required");
  const answers = weatherResult.locator(".batch-result-body details")
    .filter({ hasText: "Screening Answers for this pole" });
  await answers.locator(":scope > summary").click();
  await expect(answers.locator("dd").filter({ hasText: "No" })).toHaveCount(1);
  await expect(page.locator("#batch-report #download-report")).toBeVisible();
  await page.locator("#download-report").click();
  await expect(page.locator("#report-error")).toContainText("contractor");
  await expect(results).toBeVisible();
  await page.locator("#report-contractor-name").fill("Batch Contractor");
  await page.locator("#report-contact-email").fill("batch@example.test");
  const downloaded = page.waitForEvent("download");
  await page.locator("#download-report").click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toMatch(/^TEA Results No company \d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.pdf$/);
  const path = await download.path();
  if (!path) throw new Error("Missing batch PDF download.");
  const pdf = await readFile(path);
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(pdf.toString()).toContain("Pole 5 of 5: 000004");
  await page.screenshot({ path: testInfo.outputPath("mixed-results-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("mixed-results-mobile.png"), fullPage: true });
  await page.getByLabel("Pole 000000: Tip height above ground (m)", { exact: true }).fill("bad");
  await expect(results).toBeHidden();
  await expect(page.locator("#batch-report")).toBeHidden();
  await expect(page.locator("#batch-confirmation")).toBeChecked();
  await page.locator("#calculate").click();
  await expect(results.locator(".batch-percentage")).toContainText("0%");
  const invalid = results.locator('[data-pole-number="000000"]');
  await invalid.locator(":scope > summary").click();
  await invalid.getByRole("button", { name: "Help: why pole 000000 could not be assessed" }).click();
  await expect(invalid).toContainText("Tip height above ground");
  await page.getByRole("button", { name: "Remove pole 000000", exact: true }).click();
  await expect(results).toBeHidden();
  await expect(page.locator("#batch-confirmation")).not.toBeChecked();
  await calculateBatch(page);
  await expect(results.locator(".batch-result").first()).toHaveAttribute("data-pole-number", "000001");
});

test("register additions/removals preserve other exceptions and material-specific fields", async ({ page }) => {
  await multiple(page);
  await add(page, "000000");
  await add(page, "900001");
  await expect(page.getByLabel("Pole 000000: Pole length on disc (m)", { exact: true }).locator("option")).toHaveText(["Choose", "12"]);
  await expect(page.getByLabel("Pole 900001: Pole length on disc (m)", { exact: true }).locator("option")).toHaveText(["Choose", "14"]);
  const group = question(page, "pole-not-condemned");
  await group.getByText("No", { exact: true }).click();
  await group.getByLabel("Pole 000000", { exact: true }).check();
  await page.locator("#batch-confirmation").check();
  await add(page, "000001");
  await expect(page.locator("#batch-confirmation")).not.toBeChecked();
  await expect(group.getByLabel("Pole 000000", { exact: true })).toBeChecked();
  await expect(group.getByLabel("Pole 000001", { exact: true })).not.toBeChecked();
  await page.getByRole("button", { name: "Remove pole 000000", exact: true }).click();
  await expect(group.getByRole("radio", { name: "Yes", exact: true })).toBeChecked();
  await expect(page.locator("#register-status")).toContainText("returned to Yes");
  await add(page, "000000");
  await expect(group.getByLabel("Pole 000000", { exact: true })).not.toBeChecked();
});

test("registered poles stay out of search and the row limit prevents further additions", async ({ page }) => {
  test.setTimeout(120_000);
  await multiple(page);
  await page.locator("#calculate").click();
  await expect(page.locator("#form-error")).toContainText("Add at least one");
  await page.locator("#batch-pole-number").fill("000");
  await expect(page.locator("#batch-pole-matches [role=option]")).toHaveCount(20);
  await page.locator("#batch-pole-number").press("Escape");
  await expect(page.locator("#batch-pole-matches")).toBeHidden();
  await page.locator("#batch-pole-number").press("ArrowDown");
  await page.locator("#batch-pole-number").press("Enter");
  await expect(page.locator("#register-rows tr")).toHaveCount(1);
  await add(page, "000000");
  await expect(page.locator("#batch-pole-status")).toContainText("No available matching poles");
  await expect(page.locator("#form-error")).toBeHidden();
  await expect(page.locator("#register-rows tr")).toHaveCount(1);
  for (let index = 1; index < batchAssessmentPolicy.maximumPoles; index += 1) await add(page, String(index).padStart(6, "0"));
  await expect(page.locator("#register-count")).toHaveText(`${batchAssessmentPolicy.maximumPoles} of ${batchAssessmentPolicy.maximumPoles} poles`);
  await expect(page.locator("#batch-pole-number")).toBeDisabled();
  await expect(page.locator("#batch-pole-status")).toContainText("limit reached");
  await expect(page.locator("#register-rows tr")).toHaveCount(batchAssessmentPolicy.maximumPoles);
  await page.getByRole("button", { name: "Remove pole 000000", exact: true }).click();
  await expect(page.locator("#batch-pole-number")).toBeEnabled();
  await add(page, "000000");
  await expect(page.locator("#register-rows tr")).toHaveCount(batchAssessmentPolicy.maximumPoles);
});

test("switching modes cancels an in-flight PDF without preventing a later single-pole report", async ({ page }) => {
  let release: () => void = () => { throw new Error("PDF route has not started."); };
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/pdf-report.ts", async (route) => {
    await blocked;
    await route.fulfill({
      contentType: "application/javascript",
      body: 'document.body.dataset.pdfModuleLoaded = "yes"; export function downloadAssessmentPdf() { document.body.dataset.pdfCalls = String(Number(document.body.dataset.pdfCalls ?? 0) + 1); }',
    });
  });
  await page.locator('input[name="pole-not-condemned"][value=false]').locator("..").click();
  await page.locator("#confirmation").check();
  await page.locator("#calculate").click();
  await page.locator("#report-contractor-name").fill("Synthetic Contractor");
  await page.locator("#report-contact-email").fill("contractor@example.test");
  const requested = page.waitForRequest("**/pdf-report.ts");
  await page.locator("#download-report").click();
  await requested;
  await multiple(page);
  release();
  await page.waitForFunction(() => document.body.dataset.pdfModuleLoaded === "yes");
  await expect(page.locator("body")).not.toHaveAttribute("data-pdf-calls");
  await single(page);
  await page.locator("#calculate").click();
  await page.locator("#download-report").click();
  await expect(page.locator("body")).toHaveAttribute("data-pdf-calls", "1");
});

test("report contacts keep separate mode drafts and Start over clears only the active contacts", async ({ page }) => {
  await page.locator('input[name="pole-not-condemned"][value=false]').locator("..").click();
  await page.locator("#confirmation").check();
  await page.locator("#calculate").click();
  await page.locator("#report-contractor-name").fill("Single draft");
  await multiple(page);
  await add(page, "000000");
  await measurements(page, "000000");
  await calculateBatch(page);
  await expect(page.locator("#report-contractor-name")).toHaveValue("");
  await page.locator("#report-contractor-name").fill("Batch draft");
  await single(page);
  await page.locator("#calculate").click();
  await expect(page.locator("#report-contractor-name")).toHaveValue("Single draft");
  await multiple(page);
  await calculateBatch(page);
  await expect(page.locator("#report-contractor-name")).toHaveValue("Batch draft");
  await page.getByRole("button", { name: "Start over", exact: true }).click();
  await add(page, "000000");
  await measurements(page, "000000");
  await calculateBatch(page);
  await expect(page.locator("#report-contractor-name")).toHaveValue("");
  await single(page);
  await page.locator("#calculate").click();
  await expect(page.locator("#report-contractor-name")).toHaveValue("Single draft");
});

for (const action of ["measurement", "contact", "mode", "reset"] as const) {
  test(`batch PDF pending import is cancelled by ${action} changes and can be retried`, async ({ page }) => {
    let release = (): void => { throw new Error("Missing pending PDF import."); };
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/pdf-report.ts", async (route) => {
      await blocked;
      await route.fulfill({
        contentType: "application/javascript",
        body: 'document.body.dataset.pdfModuleLoaded = "yes"; export function downloadBatchAssessmentPdf() { document.body.dataset.pdfCalls = String(Number(document.body.dataset.pdfCalls ?? 0) + 1); }',
      });
    });
    await multiple(page);
    await add(page, "000000");
    await measurements(page, "000000");
    await calculateBatch(page);
    await page.locator("#report-contractor-name").fill("Batch draft");
    await page.locator("#report-contact-email").fill("batch@example.test");
    const requested = page.waitForRequest("**/pdf-report.ts");
    await page.locator("#download-report").click();
    await requested;
    if (action === "measurement") await measurements(page, "000000", "2.5");
    if (action === "contact") await page.locator("#report-contractor-name").fill("Changed contact");
    if (action === "mode") await single(page);
    if (action === "reset") await page.getByRole("button", { name: "Start over", exact: true }).click();
    release();
    await page.waitForFunction(() => document.body.dataset.pdfModuleLoaded === "yes");
    await expect(page.locator("body")).not.toHaveAttribute("data-pdf-calls");
    if (action === "mode") await multiple(page);
    if (action === "reset") {
      await add(page, "000000");
      await measurements(page, "000000");
    }
    if (action !== "contact") await calculateBatch(page);
    await page.locator("#report-contractor-name").fill("Final contact");
    await page.locator("#report-contact-email").fill("batch@example.test");
    await page.locator("#download-report").click();
    await expect(page.locator("body")).toHaveAttribute("data-pdf-calls", "1");
  });
}

test("register and expanded questions fit phones, tablets and desktop without page overflow", async ({ page }, testInfo) => {
  await multiple(page);
  await add(page, "000000");
  await add(page, "000001");
  await measurements(page, "000000");
  const group = question(page, assessmentQuestions[0]!.id);
  await group.getByText("No", { exact: true }).click();
  await group.getByLabel("Pole 000001", { exact: true }).check();
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
    const scroll = page.locator(".register-scroll");
    await expect(scroll).toBeVisible();
    if (width <= 560) {
      expect(await scroll.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
      expect(await scroll.locator("tbody tr").first().evaluate((element) => getComputedStyle(element).display)).toBe("grid");
      await expect(scroll.locator('td[data-field="tipHeightAboveGroundM"]').first())
        .toHaveAttribute("data-label", "Tip height above ground (m)");
    }
    else if (width <= 900) expect(await scroll.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    const beforeBox = await page.locator("#before-card").boundingBox();
    const questionBox = await page.locator("#batch-question-column").boundingBox();
    const actionsBox = await page.locator("#form-actions").boundingBox();
    const aboutBox = await page.locator("#scope-card").boundingBox();
    const dataBox = await page.locator("#data-card").boundingBox();
    if (!beforeBox || !questionBox || !actionsBox || !aboutBox || !dataBox) throw new Error("Missing responsive layout region.");
    if (width <= 900) expect(beforeBox.y).toBeGreaterThanOrEqual(actionsBox.y + actionsBox.height);
    else {
      expect(beforeBox.x).toBeGreaterThan(questionBox.x + questionBox.width);
      expect(Math.abs(beforeBox.y - questionBox.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(aboutBox.y + aboutBox.height - questionBox.y - questionBox.height)).toBeLessThanOrEqual(1);
    }
    expect(aboutBox.x).toBeGreaterThanOrEqual(0);
    expect(aboutBox.x + aboutBox.width).toBeLessThanOrEqual(width);
    expect(aboutBox.y).toBeGreaterThanOrEqual(dataBox.y + dataBox.height);
    expect(Math.abs(aboutBox.x - dataBox.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(aboutBox.width - dataBox.width)).toBeLessThanOrEqual(1);
    await group.getByRole("button", { name: "Done" }).focus();
    await page.keyboard.press("Enter");
    await expect(group.locator(".exception-panel")).toBeHidden();
    await group.getByRole("button", { name: "Exception poles" }).focus();
    await page.keyboard.press("Enter");
    await expect(group.getByLabel("Pole 000001", { exact: true })).toBeChecked();
    await page.screenshot({ path: testInfo.outputPath(`register-${width}.png`), fullPage: true });
  }
});

test("About panel stays under Data status in single mode and aligns with multiple questions", async ({ page }) => {
  for (const mode of ["single", "multiple"] as const) {
    if (mode === "multiple") {
      await multiple(page);
      await add(page, "000000");
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    const aboutBox = await page.locator("#scope-card").boundingBox();
    if (!aboutBox) throw new Error("Missing About panel.");
    if (mode === "single") {
      const dataBox = await page.locator("#data-card").boundingBox();
      if (!dataBox) throw new Error("Missing Data status panel.");
      expect(aboutBox.y).toBeGreaterThanOrEqual(dataBox.y + dataBox.height);
      expect(Math.abs(aboutBox.x - dataBox.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(aboutBox.width - dataBox.width)).toBeLessThanOrEqual(1);
    } else {
      const questionBox = await page.locator("#batch-question-column").boundingBox();
      if (!questionBox) throw new Error("Missing multiple-pole questions.");
      const bottomDifference = Math.abs(aboutBox.y + aboutBox.height - questionBox.y - questionBox.height);
      expect(bottomDifference, `multiple About/question bottom-edge difference: ${bottomDifference}px`).toBeLessThanOrEqual(1);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
    expect(await page.locator("#scope-card").isVisible()).toBe(true);
  }
});

test("question text is vertically centered with controls in both modes", async ({ page }) => {
  for (const mode of ["single", "multiple"] as const) {
    if (mode === "multiple") {
      await multiple(page);
      await add(page, "000000");
    }
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const positions = await page.locator(`#${mode === "single" ? "single" : "batch"}-mode .question`).evaluateAll((groups) => groups.map((group) => {
        const text = group.querySelector("legend > span:last-child");
        const number = group.querySelector(".question-number");
        const controls = group.querySelector(".batch-question-controls, .question-options");
        if (!text || !number || !controls) throw new Error("Missing question layout elements.");
        const textBox = text.getBoundingClientRect();
        const numberBox = number.getBoundingClientRect();
        const controlsBox = controls.getBoundingClientRect();
        return {
          textCenter: textBox.y + textBox.height / 2,
          numberCenter: numberBox.y + numberBox.height / 2,
          controlsCenter: controlsBox.y + controlsBox.height / 2,
          textBottom: textBox.bottom,
          controlsTop: controlsBox.top,
        };
      }));
      expect(positions).toHaveLength(10);
      for (const position of positions) {
        expect(Math.abs(position.textCenter - position.numberCenter)).toBeLessThanOrEqual(1);
        if (width > 560) expect(Math.abs(position.textCenter - position.controlsCenter)).toBeLessThanOrEqual(1);
        else expect(position.controlsTop).toBeGreaterThanOrEqual(position.textBottom);
      }
    }
  }
});

test("multiple-pole guidance stacks all three cards beside the questions with a full-width register", async ({ page }, testInfo) => {
  await multiple(page);
  await add(page, "000000");
  await measurements(page, "000000");
  const questionnaire = page.locator("#batch-questionnaire");
  const questionCard = page.locator("#batch-question-column");
  const before = page.locator('[aria-labelledby="before-heading"]');
  const data = page.locator('[aria-labelledby="data-heading"]');
  const about = page.locator('[aria-labelledby="scope-heading"]');
  const register = page.locator(".register-scroll");
  const actions = page.locator(".form-footer");
  const boxes = await Promise.all([questionnaire, before, data, about, register, actions, questionCard].map((locator) => locator.boundingBox()));
  const [questionBox, beforeBox, dataBox, aboutBox, registerBox, actionsBox, cardBox] = boxes;
  if (!questionBox || !beforeBox || !dataBox || !aboutBox || !registerBox || !actionsBox || !cardBox) throw new Error("Missing layout region.");
  expect(beforeBox.x).toBeGreaterThan(cardBox.x + cardBox.width);
  expect(Math.abs(beforeBox.y - cardBox.y)).toBeLessThanOrEqual(1);
  expect(dataBox.y).toBeGreaterThanOrEqual(beforeBox.y + beforeBox.height);
  expect(Math.abs(registerBox.x - questionBox.x)).toBeLessThanOrEqual(1);
  const registerCard = await page.locator("#batch-register-fields").boundingBox();
  if (!registerCard) throw new Error("Missing register card.");
  expect(Math.abs(registerCard.x + registerCard.width - beforeBox.x - beforeBox.width)).toBeLessThanOrEqual(1);
  expect(cardBox.y).toBeGreaterThan(registerCard.y + registerCard.height);
  const gutter = await page.locator(".batch-question-layout").evaluate((layout) => {
    let surface: Element | null = layout;
    while (surface) {
      const color = getComputedStyle(surface).backgroundColor;
      if (color !== "rgba(0, 0, 0, 0)" && color !== "transparent") {
        return { color, pageColor: getComputedStyle(document.documentElement).backgroundColor };
      }
      surface = surface.parentElement;
    }
    throw new Error("No background behind the guidance gutter.");
  });
  expect(gutter.color).toBe(gutter.pageColor);
  expect(actionsBox.y).toBeGreaterThanOrEqual(questionBox.y + questionBox.height);
  expect(actionsBox.x + actionsBox.width).toBeLessThanOrEqual(questionBox.x + questionBox.width + 1);
  expect(aboutBox.y).toBeGreaterThanOrEqual(dataBox.y + dataBox.height);
  expect(Math.abs(aboutBox.x - dataBox.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(aboutBox.width - dataBox.width)).toBeLessThanOrEqual(1);
  await expect(page.locator("#batch-guidance > section")).toHaveCount(3);
  await calculateBatch(page);
  const resultsBox = await page.locator("#batch-results").boundingBox();
  const completedAboutBox = await about.boundingBox();
  if (!resultsBox || !completedAboutBox) throw new Error("Missing result layout.");
  expect(resultsBox.y).toBeGreaterThanOrEqual(completedAboutBox.y + completedAboutBox.height);
  await page.screenshot({ path: testInfo.outputPath("questionnaire-sidebar-desktop.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 900 });
  const phoneActions = await actions.boundingBox();
  const phoneBefore = await before.boundingBox();
  const phoneData = await data.boundingBox();
  if (!phoneActions || !phoneBefore || !phoneData) throw new Error("Missing phone layout.");
  expect(phoneBefore.y).toBeGreaterThanOrEqual(phoneActions.y + phoneActions.height);
  expect(phoneData.y).toBeGreaterThanOrEqual(phoneBefore.y + phoneBefore.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("questionnaire-sidebar-mobile.png"), fullPage: true });
});

test("switching modes restores the original single-pole guidance and action layout", async ({ page }) => {
  const before = page.locator('[aria-labelledby="before-heading"]');
  const about = page.locator('[aria-labelledby="scope-heading"]');
  const originalBefore = await before.boundingBox();
  const originalAbout = await about.boundingBox();
  const originalActions = await page.locator(".form-footer").boundingBox();
  for (let iteration = 0; iteration < 3; iteration += 1) {
    await multiple(page);
    await single(page);
    expect(await before.boundingBox()).toEqual(originalBefore);
    expect(await about.boundingBox()).toEqual(originalAbout);
    expect(await page.locator(".form-footer").boundingBox()).toEqual(originalActions);
    await expect(page.locator("#data-status")).toHaveCount(1);
    await expect(page.locator("#retry")).toHaveCount(1);
    await expect(page.locator("#scope-heading")).toHaveCount(1);
    await expect(page.locator(".sidebar .scope-card")).toBeVisible();
  }
});

test("TEA Process checkboxes can be toggled and stay checked when switching modes", async ({ page }) => {
  const checklist = page.locator("#before-card");
  const boxes = checklist.getByRole("checkbox");
  await expect(boxes).toHaveCount(4);
  await expect(checklist.getByRole("checkbox", { name: "Enter Information and Send to Ausgrid" })).not.toBeChecked();
  await boxes.nth(0).check();
  await boxes.nth(1).focus();
  await page.keyboard.press("Space");
  await expect(boxes.nth(1)).toBeChecked();
  await multiple(page);
  await expect(boxes.nth(0)).toBeChecked();
  await expect(boxes.nth(1)).toBeChecked();
  await boxes.nth(0).uncheck();
  await single(page);
  await expect(boxes.nth(0)).not.toBeChecked();
  await expect(boxes.nth(1)).toBeChecked();
});

test("data failures disable both workflows and Retry restores the multiple-pole controls", async ({ page }) => {
  const fail = async (route: Route): Promise<void> => { await route.fulfill({ status: 503, body: "Synthetic data failure" }); };
  await page.route("**/data/poles.json", fail);
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Data loading failed:");
  await expect(page.locator("#calculate")).toBeDisabled();
  await multiple(page);
  await expect(page.locator("#batch-pole-number")).toBeDisabled();
  await expect(page.locator("#batch-paste-input")).toBeDisabled();
  await expect(page.locator("#batch-paste-check")).toBeDisabled();
  await expect(page.locator("#batch-confirmation")).toBeDisabled();
  await expect(page.locator("#retry")).toBeEnabled();
  await page.getByRole("button", { name: "Help: Data status", exact: true }).click();
  await expect(page.locator("#data-help")).toBeVisible();
  await page.unroute("**/data/poles.json", fail);
  const pendingRequests: Route[] = [];
  await page.route("**/data/poles.json", (route) => { pendingRequests.push(route); });
  await page.getByRole("button", { name: "Retry loading data" }).click();
  await expect(page.locator("#data-help")).toBeHidden();
  await expect.poll(() => pendingRequests.length).toBe(1);
  const [pending] = pendingRequests;
  if (!pending) throw new Error("Missing held data request.");
  try {
    await expect(page.locator("#batch-pole-number")).toBeDisabled();
    await expect(page.locator("#batch-confirmation")).toBeDisabled();
    await expect(page.locator("#calculate")).toBeDisabled();
    await single(page);
    await expect(page.locator("#pole-number")).toBeDisabled();
    await multiple(page);
    await expect(page.locator("#batch-pole-number")).toBeDisabled();
    await expect(page.locator("#form-error")).toBeHidden();
  } finally {
    await pending.fallback();
  }
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await expect(page.locator("#batch-pole-number")).toBeEnabled();
  await expect(page.locator("#batch-paste-input")).toBeEnabled();
  await expect(page.locator("#batch-paste-check")).toBeEnabled();
  await expect(page.locator("#batch-confirmation")).toBeDisabled();
  await add(page, "000000");
  await expect(page.locator("#register-rows tr")).toHaveCount(1);
  await expect(page.locator("#batch-confirmation")).toBeEnabled();
});
