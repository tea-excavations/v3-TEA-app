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
  // Refreshing returns to the title page, so existing refresh flows re-enter the assessment.
  const reload = page.reload.bind(page);
  page.reload = async (options) => {
    const response = await reload(options);
    await enterAssessment(page);
    return response;
  };
  await page.goto("/");
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await enterAssessment(page);
});
test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page)).toEqual([]);
});

async function enterAssessment(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Read full disclaimer" }).click();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByLabel("I have read and accept the disclaimer.").check();
  await page.getByRole("button", { name: /^Start/ }).click();
  await expect(page.locator("#safety-page")).toBeVisible();
  const acknowledgements = page.locator("#safety-page").getByRole("checkbox");
  for (let index = 0; index < 3; index += 1) await acknowledgements.nth(index).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator("#assessment-page")).toBeVisible();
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
  await page.getByLabel(`Pole ${pole}: Length of Pole Above Ground (m)`, { exact: true }).fill(String(Number(length) - Number(depth)));
  await page.getByLabel(`Pole ${pole}: Pole length on disc (m)`, { exact: true }).selectOption(length);
  await page.getByLabel(`Pole ${pole}: Pole disc strength (kN)`, { exact: true }).selectOption(strength);
  await page.getByLabel(`Pole ${pole}: Occurrence (required)`, { exact: true }).selectOption("Generally");
  await page.getByLabel(`Pole ${pole}: Criticality (required)`, { exact: true }).selectOption("3");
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
      pecRecord({ length: 12, "ultimate-tip-load": 16 }),
      pecRecord({ length: 13, "ultimate-tip-load": 48, criticality: 1 }),
    ] });
  });
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Ready:");
}

test("title page requires opening the full disclaimer before Start and header returns home", async ({ page }) => {
  await page.goto("/");
  const checkbox = page.getByLabel("I have read and accept the disclaimer.");
  const start = page.getByRole("button", { name: /^Start/ });
  const dialog = page.locator("#disclaimer-dialog");
  const link = page.getByRole("button", { name: "Read full disclaimer" });
  await expect(page.locator("#title-page")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Temporary Excavation Assessment" })).toBeVisible();
  await expect(page.locator(".disclaimer-label")).toHaveText("Prototype / Beta");
  await expect(page.locator(".title-footer")).toContainText("Third-party excavation services");
  await expect(dialog).toBeHidden();
  await expect(checkbox).toBeDisabled();
  await expect(page.locator("#disclaimer-hint")).toBeVisible();
  await expect(start).toBeDisabled();

  await link.click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("maximum depth of 600 mm");
  await expect(dialog).toContainText("does not constitute approval of the proposed works by Ausgrid");
  await expect(dialog).toContainText("Stop work and either escalate to Ausgrid");
  await expect(dialog.getByRole("listitem")).toHaveText([
    "Works may proceed", "Works may proceed subject to additional controls", "Further engineering assessment is required",
  ]);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(link).toBeFocused();
  await expect(checkbox).toBeEnabled();
  await expect(page.locator("#disclaimer-hint")).toBeHidden();
  await expect(start).toBeDisabled();

  await link.click();
  await page.getByRole("button", { name: "Close full disclaimer" }).click();
  await expect(dialog).toBeHidden();
  await link.click();
  await page.mouse.click(5, 5);
  await expect(dialog).toBeHidden();

  await checkbox.check();
  await expect(start).toBeEnabled();
  await start.click();
  await expect(page.locator("#safety-page")).toBeVisible();
  await expect(page.locator("#assessment-page")).toBeHidden();
  await expect(page.getByRole("heading", { name: "Safety check" })).toBeFocused();
  const acknowledgements = page.locator("#safety-page").getByRole("checkbox");
  const proceed = page.getByRole("button", { name: "Continue" });
  await expect(acknowledgements).toHaveCount(3);
  await expect(proceed).toBeDisabled();
  await acknowledgements.nth(0).check();
  await acknowledgements.nth(1).check();
  await expect(proceed).toBeDisabled();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.locator("#title-page")).toBeVisible();
  await start.click();
  await expect(page.locator("#safety-page")).toBeVisible();
  for (let index = 0; index < 3; index += 1) await expect(acknowledgements.nth(index)).not.toBeChecked();
  for (let index = 0; index < 3; index += 1) await acknowledgements.nth(index).check();
  await expect(proceed).toBeEnabled();
  await expect(page.locator("#safety-hint")).toBeVisible();
  await proceed.click();
  await expect(page.locator("#assessment-page")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Temporary excavation assessment" })).toBeFocused();

  await page.getByRole("button", { name: "Excavation services home" }).click();
  await expect(page.locator("#title-page")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Temporary Excavation Assessment" })).toBeFocused();
});

test("measurement fields stay visible, disable when inactive, and show paired disc strengths", async ({ page }) => {
  await add(page, "000000");
  const discLength = page.getByLabel("Pole 000000: Pole length on disc (m)", { exact: true });
  const discStrength = page.getByLabel("Pole 000000: Pole disc strength (kN)", { exact: true });
  const circumference = page.getByLabel("Pole 000000: Circumference at ground (mm)", { exact: true });
  const species = page.getByLabel("Pole 000000: Pole species (optional)", { exact: true });
  await expect(page.getByRole("group", { name: "Pole 000000: Pole disc?" }).getByLabel("No", { exact: true })).toBeChecked();
  await expect(discStrength.locator("option").first()).toHaveText("No pole strength on disc");
  await expect(species.locator("option").first()).toHaveText("No species (100MPa)");
  await expect(species.locator("option")).toHaveText(["No species (100MPa)", "TEST - Test species", "S1 = 100MPa", "S2 = 80MPa"]);
  await expect(discLength).toBeVisible();
  await expect(discLength).toBeDisabled();
  await expect(discLength.locator("option")).toHaveText(["12", "14", "15.5", "17", "18.5", "20", "21.5", "23"]);
  await expect(discLength).toHaveValue("");
  await expect(discStrength).toBeVisible();
  await expect(discStrength).toBeDisabled();
  await expect(circumference).toBeEnabled();
  await expect(species).toBeEnabled();

  await page.getByRole("group", { name: "Pole 000000: Pole disc?" }).getByText("Yes", { exact: true }).click();
  await expect(discLength).toBeEnabled();
  await expect(discStrength.locator("option")).toHaveText([
    "No pole strength on disc", "24 kN ultimate (6 kN working)", "32 kN ultimate (8 kN working)", "48 kN ultimate (12 kN working)", "64 kN ultimate (16 kN working)", ">80 kN",
  ]);
  await discStrength.selectOption("48");
  await expect(circumference).toBeDisabled();
  await expect(species).toBeDisabled();
  await page.getByRole("group", { name: "Pole 000000: Pole disc?" }).getByText("No", { exact: true }).click();
  await expect(discLength).toBeDisabled();
  await expect(discStrength).toBeDisabled();
  await expect(circumference).toBeEnabled();
  await expect(species).toBeEnabled();
});

test("formula strength below the lowest PEC option rounds up to it", async ({ page }) => {
  await add(page, "000000");
  await page.getByLabel("Pole 000000: Length of Pole Above Ground (m)", { exact: true }).fill("9.6");
  await page.getByLabel("Pole 000000: Circumference at ground (mm)", { exact: true }).fill("500");
  await page.getByLabel("Pole 000000: Criticality (required)", { exact: true }).selectOption("3");
  await calculateBatch(page);
  const pole = page.locator('.batch-result[data-pole-number="000000"]');
  await pole.locator(":scope > summary").click();
  await expect(pole.getByRole("button", { name: "Help: why pole 000000 could not be assessed" })).toHaveCount(0);
  await expect(pole).toContainText("Excavation can proceed");
  await expect(pole).toContainText("Calculated strength before PEC rounding");
  await expect(pole).toContainText("3.30 kN");
  await expect(pole).toContainText("Rounded PEC strength used");
  await expect(pole).toContainText("48 kN");
});

test("measurement guides are visible and the pole register fits without horizontal scrolling", async ({ page }) => {
  const expectedGuides = [
    ["How to measure length of pole above ground", "https://checkmyheight.com/tree-height/"],
    ["Manual measuring guide", "https://sensazioni.org/utility-pole-height-measurement-guide"],
  ] as const;
  async function expectGuides(id: string): Promise<void> {
    const guides = page.locator(id);
    await expect(guides.getByRole("heading", { name: "Measurement guides" })).toBeVisible();
    await expect(guides).toContainText("Help before you enter");
    const discGuide = guides.locator(".measurement-guide").filter({ hasText: "How to read a pole disc" });
    await expect(discGuide).toContainText("Strength, length and species");
    await expect(discGuide).not.toContainText("Coming soon");
    const discLink = discGuide.getByRole("link", { name: "How to read a pole disc" });
    await expect(discLink).toHaveAttribute("href", "https://aopt-p-001.sitecorecontenthub.cloud/api/public/content/66f06ffabe0e479ebbec8273dd51d36e#page=35");
    await expect(discLink).toHaveAttribute("target", "_blank");
    await expect(discLink).toHaveAttribute("rel", "noopener noreferrer");
    await expect(discGuide.getByRole("link", { name: "NS145 library page" })).toHaveAttribute("href", "https://www.ausgrid.com.au/asp-and-contractors/technical-document-library/ns145");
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

test("result message leads neutral detail sections with guidance shown first", async ({ page }) => {
  await add(page, "000000");
  await measurements(page, "000000");
  await calculateBatch(page);
  const pole = page.locator('.batch-result[data-pole-number="000000"]');
  await pole.locator("summary").first().click();
  await expect(pole.locator(".batch-result-body > h3").first()).toHaveText("Excavation can proceed");
  const guidance = pole.locator(".batch-result-body > .outcome-guidance");
  await expect(guidance).toContainText("This screening result is not final approval or permission to excavate.");
  await expect(guidance).toContainText("⚠");
  const order = await pole.locator(".batch-result-body").evaluate((body) => [...body.children].map((child) => child.tagName));
  expect(order.indexOf("H3")).toBeLessThan(order.indexOf("ASIDE"));
  expect(order.indexOf("ASIDE")).toBeLessThan(order.indexOf("DETAILS"));
  const batchSections = pole.locator(".batch-result-body details");
  await expect(batchSections.locator("summary")).toHaveText(["Site Measurements", "Pole Details", "Site Details", "Site Comparison", "Screening Answers for this pole"]);
  for (const open of await batchSections.evaluateAll((elements) => elements.map((element) => (element as HTMLDetailsElement).open))) {
    expect(open).toBe(false);
  }
  const batchHeaders = await batchSections.evaluateAll((elements) => elements.map((element) => {
    const style = getComputedStyle(element.querySelector("summary")!);
    return { background: style.backgroundColor, radius: style.borderRadius };
  }));
  expect(batchHeaders.map((header) => header.background)).toEqual(Array(5).fill("rgb(248, 250, 252)"));
  expect(batchHeaders.map((header) => header.radius)).toEqual(Array(5).fill("7px"));
  await expect(await batchSections.evaluateAll((elements) => elements.map((element) => getComputedStyle(element).backgroundColor)))
    .toEqual(Array(5).fill("rgb(255, 255, 255)"));
  await expect(pole.getByText("Length of Pole Above Ground", { exact: true })).toBeHidden();
  await batchSections.locator("summary").filter({ hasText: "Site Measurements" }).click();
  await expect(pole.getByText("Length of Pole Above Ground", { exact: true })).toBeVisible();
  await expect(pole.getByText("Required before excavating", { exact: true })).toBeHidden();
  await batchSections.locator("summary").filter({ hasText: "Site Comparison" }).click();
  await expect(pole.getByText("Required before excavating", { exact: true })).toBeVisible();
  await batchSections.locator("summary").filter({ hasText: "Screening Answers for this pole" }).click();
  await expect(pole.getByText(assessmentQuestions[0]!.text, { exact: true })).toBeVisible();
});

test("entered values survive a refresh without restoring the declaration or contact details", async ({ page }) => {
  await add(page, "000001");
  await add(page, "000002");
  await measurements(page, "000002");
  const group = question(page, "pole-not-condemned");
  await group.getByText("No", { exact: true }).click();
  await group.getByLabel("Pole 000001", { exact: true }).check();
  await group.getByRole("button", { name: "Done" }).click();
  await calculateBatch(page);
  await page.locator("#report-contractor-name").fill("Not saved");

  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await expect(page.locator("#batch-mode")).toBeVisible();
  await expect(page.locator("#register-rows tr")).toHaveCount(2);
  await expect(page.getByLabel("Pole 000002: Length of Pole Above Ground (m)", { exact: true })).toHaveValue("9.6");
  await expect(page.getByLabel("Pole 000002: Pole length on disc (m)", { exact: true })).toHaveValue("12");
  await expect(page.getByLabel("Pole 000002: Criticality (required)", { exact: true })).toHaveValue("3");
  await expect(page.getByRole("group", { name: "Pole 000002: Pole disc?" }).getByLabel("Yes", { exact: true })).toBeChecked();
  await expect(group.getByRole("radio", { name: "No", exact: true })).toBeChecked();
  await group.getByRole("button", { name: "Exception poles" }).click();
  await expect(group.getByLabel("Pole 000001", { exact: true })).toBeChecked();
  await expect(page.locator("#batch-confirmation")).not.toBeChecked();
  await expect(page.locator("#batch-results")).toBeHidden();
  await expect(page.locator("#report-contractor-name")).toHaveValue("");

  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.locator("#register-rows tr")).toHaveCount(0);
  await expect(page.locator("#batch-confirmation")).toBeDisabled();
  await expect(page.locator("#report-contractor-name")).toHaveValue("");
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await expect(page.locator("#register-rows tr")).toHaveCount(0);
});

test("saved drafts appear while data is loading, then are validated before use", async ({ page }) => {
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
    await expect(page.getByLabel("Pole 000001: Length of Pole Above Ground (m)", { exact: true })).toHaveValue("9.6");
    await expect(page.getByLabel("Pole 000001: Pole length on disc (m)", { exact: true })).toHaveValue("12");
    await expect(page.locator("#register-status")).toContainText("validat");
    await expect(page.getByLabel("Pole 000001: Length of Pole Above Ground (m)", { exact: true })).toBeDisabled();
    await expect(page.locator("#calculate")).toBeDisabled();
  } finally {
    release();
  }
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await expect(page.getByLabel("Pole 000001: Length of Pole Above Ground (m)", { exact: true })).toHaveValue("9.6");
  await expect(page.getByLabel("Pole 000001: Length of Pole Above Ground (m)", { exact: true })).toBeEnabled();
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await expect(page.getByLabel("Pole 000001: Length of Pole Above Ground (m)", { exact: true })).toHaveValue("9.6");
  await expect(page.getByLabel("Pole 000001: Length of Pole Above Ground (m)", { exact: true })).toBeEnabled();
  await page.unroute("**/data/poles.json", slowData);
});

test("saved details remain visible if data loading fails and restore on retry", async ({ page }) => {
  await add(page, "000001");
  await measurements(page, "000001");
  const fail = async (route: Route): Promise<void> => { await route.fulfill({ status: 503, body: "Synthetic data failure" }); };
  await page.route("**/data/poles.json", fail);
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Data loading failed:");
  await expect(page.getByLabel("Pole 000001: Length of Pole Above Ground (m)", { exact: true })).toHaveValue("9.6");
  await expect(page.getByLabel("Pole 000001: Length of Pole Above Ground (m)", { exact: true })).toBeDisabled();
  await page.unroute("**/data/poles.json", fail);
  await page.locator("#retry").click();
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await expect(page.getByLabel("Pole 000001: Length of Pole Above Ground (m)", { exact: true })).toHaveValue("9.6");
  await expect(page.getByLabel("Pole 000001: Length of Pole Above Ground (m)", { exact: true })).toBeEnabled();
});

test("saved poles missing from refreshed data are dropped with an accessible nonvisual notice", async ({ page }) => {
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
  const search = page.locator("#batch-pole-number");
  await expect(search).toHaveAttribute("placeholder", "e.g. FF48002");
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

test("incomplete results explain the confirmed issue and actual lookup values", async ({ page }) => {
  await loadDiagnosticPoles(page);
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
  await expect(noMatch).toContainText("The pole must be supported with the following number of blocks before excavation. The blocks must be > 2 tonnes.");
  await expect(noMatch).toContainText("Pole support required");
  await expect(noMatch).not.toContainText("Do not treat an incomplete assessment as a pass");
  const matchHelp = noMatch.getByRole("button", { name: "Help: why pole 000000 could not be assessed" });
  const soilHelp = missingSoil.getByRole("button", { name: "Help: why pole 000001 could not be assessed" });
  await matchHelp.click();
  await expect(page.locator("#batch-diagnostic-help-0")).toContainText("12 m (on-site)");
  await expect(page.locator("#batch-diagnostic-help-0")).toContainText("32 kN (on-site)");
  await expect(page.locator("#batch-diagnostic-help-0")).toContainText("does not identify any single value");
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

test("support-required poles state the block count and show support information from an info button", async ({ page }, testInfo) => {
  await loadDiagnosticPoles(page);
  await add(page, "000000");
  await measurements(page, "000000", "2.4", "12", "32");
  await add(page, "000002");
  await measurements(page, "000002", "2.3", "12", "16");
  await calculateBatch(page);
  const result = page.locator('.batch-result[data-pole-number="000000"]');
  await expect(result).toHaveAttribute("data-outcome", "support-required");
  await expect(result.locator(":scope > summary")).toContainText("Support required");
  await expect(page.locator("#batch-results .summary-tile").filter({ has: page.getByText("Support required", { exact: true }) }).locator("dd")).toHaveText("2");
  const shortEmbedment = page.locator('.batch-result[data-pole-number="000002"]');
  await expect(shortEmbedment).toHaveAttribute("data-outcome", "support-required");
  await shortEmbedment.locator(":scope > summary").click();
  await expect(shortEmbedment).toContainText("Measured embedment is 2.3 m");
  await expect(shortEmbedment).not.toContainText("The number of blocks required is shown below");
  await result.locator(":scope > summary").click();
  await expect(result).toContainText("The pole must be supported with the following number of blocks before excavation. The blocks must be > 2 tonnes.");
  await expect(result).not.toContainText("The number of blocks required is shown below");
  await expect(result).not.toContainText("Engineering approval remains required");
  await expect(result.locator(".reason-notice strong").first()).toHaveText("Support blocks required");
  const blocks = result.getByRole("table");
  await expect(blocks.getByRole("columnheader")).toHaveText("Number of blocks required");
  await expect(blocks.getByRole("cell")).toHaveText("2");
  await result.screenshot({ path: testInfo.outputPath("support-result.png") });
  const title = result.locator(".help-heading", { has: page.getByRole("heading", { name: "Pole support required" }) });
  const trigger = title.getByRole("button", { name: "Show pole support information" });
  const panel = page.locator("#support-information-help-0");
  await expect(trigger).toHaveText("i");
  await expect(panel).toBeHidden();
  await trigger.hover();
  await expect(panel).toBeVisible();
  await expect(panel.locator("strong")).toHaveText("Mechanical support required");
  await expect(panel).toContainText("The base of the pole is required to be mechanically supported to prevent movement. A concrete block support design is required to be completed and submitted as part of the Ausgrid approvals process.");
  await expect(panel.locator("img")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("support-information-hover.png") });
  await page.mouse.move(0, 0);
  await expect(panel).toBeHidden();
  await trigger.focus();
  await page.keyboard.press("Tab");
  await trigger.press("Enter");
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
});

test("incomplete details remain available without native popovers", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(HTMLElement.prototype, "showPopover", { value: undefined, configurable: true });
  });
  await loadDiagnosticPoles(page);
  await add(page, "000001");
  await measurements(page, "000001");
  await calculateBatch(page);
  await page.locator('.batch-result[data-pole-number="000001"] > summary').click();
  await expect(page.locator("#batch-diagnostic-help-0")).toBeVisible();
  await expect(page.locator("#batch-diagnostic-help-0")).toContainText("soil code");
  await expect(page.locator('[data-help="batch-diagnostic-help-0"]')).toBeHidden();
});

test("shared help supports hover, focus and dismissal without submitting the form", async ({ page }) => {
  await expect(page.locator(".notice")).toHaveText("All requests require submission to Ausgrid and approval to authorise excavation.");
  const trigger = page.getByRole("button", { name: "Help: Pole register", exact: true });
  const panel = page.locator("#register-help");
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
  await page.locator("#assessment-page-heading").click();
  await expect(panel).toBeHidden();
  await trigger.click();
  await expect(panel).toBeVisible();
  await page.evaluate(() => window.scrollBy(0, 120));
  await expect(panel).toBeHidden();
  await expect(page.locator("#form-error")).toBeHidden();
  await expect(page.locator("#batch-confirmation")).not.toBeChecked();
});

test("help fits the viewport across breakpoints and essential guidance stays visible", async ({ page }, testInfo) => {
  const dataHelp = page.getByRole("button", { name: "Help: Data status", exact: true });
  const registerHelp = page.getByRole("button", { name: "Help: Pole register", exact: true });
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [trigger, id] of [[dataHelp, "data-help"], [registerHelp, "register-help"]] as const) {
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
        await page.screenshot({ path: testInfo.outputPath(`help-${width}.png`) });
      }
      await page.keyboard.press("Escape");
    }
    expect(await dataHelp.evaluate((button) => getComputedStyle(button).fontSize))
      .toBe(await registerHelp.evaluate((button) => getComputedStyle(button).fontSize));
    expect(await page.locator("#data-help").evaluate((panel) => getComputedStyle(panel).fontSize))
      .toBe(await page.locator("#register-help").evaluate((panel) => getComputedStyle(panel).fontSize));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  }
  for (const id of ["batch-pole-help", "batch-measurement-help"]) {
    await expect(page.locator(`#${id}`)).toBeHidden();
    await page.locator(`button[data-help="${id}"]`).click();
    await expect(page.locator(`#${id}`)).toBeVisible();
    await page.keyboard.press("Escape");
  }
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await page.getByRole("button", { name: "Help: Conditions for all poles", exact: true }).click();
  await expect(page.locator("#batch-criteria-help")).toBeVisible();
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.locator("#batch-criteria-help")).toBeHidden();
});

test("the significant loads question has a help popover listing the load and clearance conditions", async ({ page }) => {
  const group = question(page, "no-significant-loads");
  const trigger = group.getByRole("button", { name: /^Help: question \d+ details$/ });
  const panel = page.locator("#batch-question-help-no-significant-loads");
  await expect(panel).toBeHidden();
  await trigger.hover();
  await expect(panel).toBeVisible();
  await expect(panel.locator("li")).toHaveCount(3);
  await expect(panel).toContainText("Sustained loads:");
  await expect(panel).toContainText("Eccentric loads:");
  await expect(panel).toContainText("water crossings, railways, RMS roads");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(question(page, "acceptable-weather").locator("button.help-trigger")).toHaveCount(0);
});

test("the condemned pole question has a help popover with an example photo", async ({ page }) => {
  const trigger = question(page, "pole-not-condemned").getByRole("button", { name: /^Help: question \d+ details$/ });
  const panel = page.locator("#batch-question-help-pole-not-condemned");
  await expect(panel).toBeHidden();
  await trigger.hover();
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Condemned Pole Example");
  await expect(panel).toContainText("Example of condemned pole, can also be orange tape with black crosses.");
  const image = panel.getByRole("img");
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  const box = await panel.boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
});

test("the excavation zones diagram loads in the guidance sidebar", async ({ page }) => {
  const diagram = page.locator(".pole-illustration img");
  await expect(diagram).toBeVisible();
  await expect.poll(() => diagram.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
});

test("explanatory text remains available without native popover support", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(HTMLElement.prototype, "showPopover", { value: undefined, configurable: true });
  });
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await expect(page.locator("#register-help")).toBeVisible();
  await expect(page.locator("#register-help")).toContainText("Select a suggestion to add a pole immediately");
  await expect(page.locator('[data-help="register-help"]')).toBeHidden();
  await expect(page.locator("#batch-criteria-help")).toBeVisible();
});

test.describe("touch help", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 900 } });
  test("a first tap opens help, a second closes it, and outside taps dismiss it", async ({ page }) => {
    const trigger = page.getByRole("button", { name: "Help: Pole register", exact: true });
    const panel = page.locator("#register-help");
    await trigger.tap();
    await expect(panel).toBeVisible();
    await trigger.tap();
    await expect(panel).toBeHidden();
    await trigger.tap();
    await expect(panel).toBeVisible();
    await page.locator("#assessment-page-heading").tap();
    await expect(panel).toBeHidden();
    await expect(page.locator("#form-error")).toBeHidden();
  });
  test("incomplete assessment details open and close on tap", async ({ page }) => {
    await loadDiagnosticPoles(page);
    await add(page, "000001");
    await measurements(page, "000001");
    await calculateBatch(page);
    await page.locator('.batch-result[data-pole-number="000001"] > summary').click();
    const trigger = page.getByRole("button", { name: "Help: why pole 000001 could not be assessed" });
    const panel = page.locator("#batch-diagnostic-help-0");
    await trigger.tap();
    await expect(panel).toBeVisible();
    await trigger.tap();
    await expect(panel).toBeHidden();
  });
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

  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("excavation-assessment:multiple-draft")!);
    const values = saved.draft.rows[0].values;
    values.occurrence = "Occasionally";
    values.criticality = "7";
    values.poleDiscLengthM = "999";
    localStorage.setItem("excavation-assessment:multiple-draft", JSON.stringify(saved));
  });
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Ready:");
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
  await add(page, "000000");
  await page.getByLabel("Pole 000000: Length of Pole Above Ground (m)", { exact: true }).fill("9.6");
  await page.getByLabel("Pole 000000: Circumference at ground (mm)", { exact: true }).fill("900");
  await page.getByLabel("Pole 000000: Pole species (optional)", { exact: true }).selectOption("TEST");
  await calculateBatch(page);
  const pole = page.locator('.batch-result[data-pole-number="000000"]');
  await pole.locator(":scope > summary").click();
  await expect(pole).toContainText("Excavation can proceed");
  await expect(pole).toContainText("12 m (estimated from length of pole above ground)");
  await expect(pole).toContainText("2.4 m");
  await expect(pole).toContainText("20 kN (5 kN working)");
  await expect(pole).toContainText("NS220 timber formula (f'b S1)");
  await expect(pole).toContainText("Calculated strength before PEC rounding");
  await expect(pole).toContainText("19.24 kN");
  await expect(pole).toContainText("Rounded PEC strength used");
  await expect(pole).toContainText("20 kN");
});

test("missing default occurrence is visible and produces an incomplete result until selected", async ({ page }) => {
  await page.route("**/data/pec-*.json", async (route) => {
    const filename = new URL(route.request().url()).pathname.split("/").pop();
    const material = poleMaterials.find((value) => pecDatasetFiles[value] === filename);
    if (!material) throw new Error(`Unexpected dataset request: ${filename}`);
    await route.fulfill({ json: [pecRecord({ "pole-type": material, length: material === "concrete" ? 14 : 12, occurrence: "Drainage", criticality: 2 })] });
  });
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Ready:");
  await add(page, "000000");
  await expect(page.getByLabel("Pole 000000: Occurrence (required)", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Pole 000000: Criticality (required)", { exact: true })).toHaveValue("2");
  await expect(page.locator("#register-status")).toContainText("Generally is unavailable");
  await page.getByRole("group", { name: "Pole 000000: Pole disc?" }).getByText("Yes", { exact: true }).click();
  await page.getByLabel("Pole 000000: Length of Pole Above Ground (m)", { exact: true }).fill("9.6");
  await page.getByLabel("Pole 000000: Pole length on disc (m)", { exact: true }).selectOption("12");
  await page.getByLabel("Pole 000000: Pole disc strength (kN)", { exact: true }).selectOption("48");
  await calculateBatch(page);
  const pole = page.locator('.batch-result[data-pole-number="000000"]');
  await expect(pole).toContainText("Review the information");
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

test("shared questions synchronize exceptions, disclosures and the report-wide review", async ({ page }) => {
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
});

test("clicking a suggestion adds it immediately, hides registered poles and restores removed poles", async ({ page }) => {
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
  await expect(page.getByLabel("Pole 000000: Length of Pole Above Ground (m)", { exact: true })).toHaveValue("9.6");
  await group.getByRole("button", { name: "Exception poles" }).click();
  await expect(group.getByLabel("Pole 000000", { exact: true })).toBeChecked();
  await expect(group.getByLabel("Pole 000001", { exact: true })).not.toBeChecked();
  await expect(page.locator("#batch-paste-status")).toContainText("Added 2 poles. 4 entries were not added.");
  await expect(page.locator("#batch-paste-review")).toContainText("Line 3: 1 - Not found");
  await expect(input).toHaveValue("000001\n000002\n1\n000001\n000000\n000003\tother");
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(input).toHaveValue("");
  await expect(disclosure).not.toHaveAttribute("open", "");
});

test("pasted list requires a fresh check and respects remaining capacity", async ({ page }) => {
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
  for (const [label, expected] of [["Total poles", "5"], ["Criteria met", "1"], ["Weather restricted", "1"], ["Criteria not met", "1"], ["Support required", "1"], ["Invalid input", "1"], ["Unable to assess", "0"]]) {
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
  await page.getByLabel("Pole 000000: Length of Pole Above Ground (m)", { exact: true }).fill("bad");
  await expect(results).toBeHidden();
  await expect(page.locator("#batch-report")).toBeHidden();
  await expect(page.locator("#batch-confirmation")).toBeChecked();
  await page.locator("#calculate").click();
  await expect(results.locator(".batch-percentage")).toContainText("0%");
  const invalid = results.locator('[data-pole-number="000000"]');
  await invalid.locator(":scope > summary").click();
  await invalid.getByRole("button", { name: "Help: why pole 000000 could not be assessed" }).click();
  await expect(invalid).toContainText("Length of Pole Above Ground");
  await page.getByRole("button", { name: "Remove pole 000000", exact: true }).click();
  await expect(results).toBeHidden();
  await expect(page.locator("#batch-confirmation")).not.toBeChecked();
  await calculateBatch(page);
  await expect(results.locator(".batch-result").first()).toHaveAttribute("data-pole-number", "000001");
});

test("register additions/removals preserve other exceptions and material-specific fields", async ({ page }) => {
  await add(page, "000000");
  await add(page, "900001");
  await expect(page.getByLabel("Pole 000000: Pole length on disc (m)", { exact: true }).locator("option")).toHaveText(["12", "14", "15.5", "17", "18.5", "20", "21.5", "23"]);
  await expect(page.getByLabel("Pole 900001: Pole length on disc (m)", { exact: true }).locator("option")).toHaveText(["14", "17", "18.5", "20", "21.5", "23", "24", "26", "28", "30", "32", "34", "36", "38"]);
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

for (const action of ["measurement", "contact", "reset"] as const) {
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
    if (action === "reset") await page.getByRole("button", { name: "Start over", exact: true }).click();
    release();
    await page.waitForFunction(() => document.body.dataset.pdfModuleLoaded === "yes");
    await expect(page.locator("body")).not.toHaveAttribute("data-pdf-calls");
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
      await expect(scroll.locator('td[data-field="lengthAboveGroundM"]').first())
        .toHaveAttribute("data-label", "Length of Pole Above Ground (m)");
    }
    else if (width <= 900) expect(await scroll.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    const beforeBox = await page.locator("#before-card").boundingBox();
    const questionBox = await page.locator("#batch-question-column").boundingBox();
    const actionsBox = await page.locator("#form-actions").boundingBox();
    const aboutBox = await page.locator("#scope-card").boundingBox();
    const dataBox = await page.locator("#data-card").boundingBox();
    if (!beforeBox || !questionBox || !actionsBox || !aboutBox || !dataBox) throw new Error("Missing responsive layout region.");
    if (width <= 900) expect(actionsBox.y + actionsBox.height).toBeLessThanOrEqual(beforeBox.y + 1);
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

test("question text is vertically centered with controls", async ({ page }) => {
  await add(page, "000000");
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const positions = await page.locator("#batch-mode .question").evaluateAll((groups) => groups.map((group) => {
      const text = group.querySelector("legend > span:nth-child(2)");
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
});

test("multiple-pole guidance stacks all three cards beside the questions with a full-width register", async ({ page }, testInfo) => {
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
  expect(Math.abs(actionsBox.x - questionBox.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(actionsBox.x + actionsBox.width - (questionBox.x + questionBox.width))).toBeLessThanOrEqual(1);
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
  expect(phoneActions.y + phoneActions.height).toBeLessThanOrEqual(phoneBefore.y + 1);
  expect(phoneData.y).toBeGreaterThanOrEqual(phoneBefore.y + phoneBefore.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("questionnaire-sidebar-mobile.png"), fullPage: true });
});

test("TEA Process checkboxes can be toggled", async ({ page }) => {
  const checklist = page.locator("#before-card");
  const boxes = checklist.getByRole("checkbox");
  await expect(boxes).toHaveCount(4);
  await expect(checklist.getByRole("checkbox", { name: "Enter Information and Send to Ausgrid" })).not.toBeChecked();
  await boxes.nth(0).check();
  await boxes.nth(1).focus();
  await page.keyboard.press("Space");
  await expect(boxes.nth(1)).toBeChecked();
  await boxes.nth(0).uncheck();
  await expect(boxes.nth(0)).not.toBeChecked();
  await expect(boxes.nth(1)).toBeChecked();
});

test("returning home from the assessment clears the safety acknowledgements, and keyboard toggles them", async ({ page }) => {
  await page.getByRole("button", { name: "Excavation services home" }).click();
  await expect(page.locator("#title-page")).toBeVisible();
  await page.getByRole("button", { name: /^Start/ }).click();
  const safety = page.locator("#safety-page");
  await expect(safety).toBeVisible();
  const boxes = safety.getByRole("checkbox");
  await expect(safety.getByRole("checkbox", { name: "Voltage test before contact" })).not.toBeChecked();
  const rects = await page.evaluate(() => {
    const rect = (selector: string) => { const { y, height } = document.querySelector(selector)!.getBoundingClientRect(); return { y, height }; };
    return { item: rect("#safety-page .safety-item"), box: rect("#safety-page .safety-item input") };
  });
  expect(Math.abs((rects.item.y + rects.item.height / 2) - (rects.box.y + rects.box.height / 2))).toBeLessThanOrEqual(1);
  await boxes.nth(0).focus();
  await page.keyboard.press("Space");
  await expect(boxes.nth(0)).toBeChecked();
  await expect(boxes.nth(1)).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
  await page.getByRole("button", { name: "Excavation services home" }).click();
  await expect(page.locator("#title-page")).toBeVisible();
  await page.getByRole("button", { name: /^Start/ }).click();
  await expect(boxes.nth(0)).not.toBeChecked();
});

test("data failures disable the batch workflow and Retry restores it", async ({ page }) => {
  const fail = async (route: Route): Promise<void> => { await route.fulfill({ status: 503, body: "Synthetic data failure" }); };
  await page.route("**/data/poles.json", fail);
  await page.reload();
  await expect(page.locator("#data-status")).toContainText("Data loading failed:");
  await expect(page.locator("#calculate")).toBeDisabled();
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
