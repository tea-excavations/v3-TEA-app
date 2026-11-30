import { afterEach, describe, expect, it, vi } from "vitest";
import { pecDatasetFiles, poleMaterials } from "../src/index.js";
import { loadCalculatorContext } from "../src/frontend/data-loader.js";
import { pecRecord, poleRecord } from "./fixtures/calculator.js";

const speciesMap = [{
  key: "TEST", description: "Test species", "stress-grade": "S1" as const, source: "fixture", "fb-mpa": 100,
}];

function dataFor(filename: string): unknown {
  if (filename === "poles.json") return [poleRecord()];
  if (filename === "species-map.json") return speciesMap;
  const material = poleMaterials.find((value) => pecDatasetFiles[value] === filename);
  if (!material) throw new Error(`Unexpected dataset: ${filename}`);
  return [pecRecord({ "pole-type": material, length: material === "concrete" ? 14 : 12 })];
}

function installDataFetch(): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (input: unknown) => {
    const filename = new URL(String(input), "http://localhost").pathname.split("/").pop() ?? "";
    return new Response(JSON.stringify(dataFor(filename)), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("frontend data loader", () => {
  it("loads and validates the species map with pole and PEC data", async () => {
    const fetchMock = installDataFetch();
    const report = vi.fn();

    const loaded = await loadCalculatorContext(report);

    expect(loaded.speciesLookup.get("TEST")).toMatchObject({ key: "TEST", "stress-grade": "S1", "fb-mpa": 100 });
    expect(fetchMock.mock.calls.some(([input]) => String(input).endsWith("species-map.json"))).toBe(true);
    expect(report).toHaveBeenCalledWith(expect.stringContaining("species-map.json"));
    expect(loaded.pec.size).toBe(poleMaterials.length);
  });

  it("fails explicitly when the species-map dataset is invalid", async () => {
    installDataFetch();
    vi.stubGlobal("fetch", vi.fn(async (input: unknown) => {
      const filename = new URL(String(input), "http://localhost").pathname.split("/").pop() ?? "";
      return new Response(JSON.stringify(filename === "species-map.json" ? [] : dataFor(filename)), { status: 200 });
    }));

    await expect(loadCalculatorContext(() => undefined)).rejects.toThrow("species-map.json: invalid-dataset");
  });

  it("explains when a missing species-map asset returns the app HTML page", async () => {
    installDataFetch();
    vi.stubGlobal("fetch", vi.fn(async (input: unknown) => {
      const filename = new URL(String(input), "http://localhost").pathname.split("/").pop() ?? "";
      return filename === "species-map.json"
        ? new Response("<!doctype html><html></html>", { status: 200, headers: { "content-type": "text/html" } })
        : new Response(JSON.stringify(dataFor(filename)), { status: 200 });
    }));

    await expect(loadCalculatorContext(() => undefined)).rejects.toThrow(
      "species-map.json: server returned HTML instead of JSON. Run npm.cmd run build:data and ensure public/data is included in the deployment.",
    );
  });
});
