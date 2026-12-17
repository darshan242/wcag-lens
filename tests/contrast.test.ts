import { describe, it, expect, afterAll } from "vitest";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { contrastOfColors, contrastOnPage } from "../src/analyzers/contrast.js";
import { getPage, closeAll } from "../src/browser/session.js";

afterAll(closeAll);

describe("contrast of two colours", () => {
  it("applies AA and AAA thresholds, for normal and large text", () => {
    expect(contrastOfColors("#666", "#fff", "AA")).toMatchObject({
      ratio: 5.74,
      required: 4.5,
      pass: true,
    });
    expect(contrastOfColors("#666", "#fff", "AAA")).toMatchObject({
      required: 7,
      pass: false,
    });
    expect(contrastOfColors("#666", "#fff", "AAA", true)).toMatchObject({
      required: 4.5,
      pass: true,
    });
  });

  it("never rounds a failing ratio up to a pass", () => {
    // #777 on white is 4.478:1; rounding to one decimal would wrongly show 4.5
    expect(contrastOfColors("#777", "white", "AA")).toMatchObject({
      ratio: 4.47,
      pass: false,
    });
  });

  it("blends a see-through text colour onto the background", () => {
    const r = contrastOfColors("rgba(0,0,0,0.5)", "#fff", "AA");
    expect(r.fg).toBe("#808080");
    expect(r.ratio).toBeLessThan(4.5);
  });

  it("rejects bad or see-through background colours", () => {
    expect(() => contrastOfColors("nope", "#fff", "AA")).toThrow(
      /Not a CSS colour/,
    );
    expect(() =>
      contrastOfColors("#000", "rgba(255,255,255,0.5)", "AA"),
    ).toThrow(/see-through/);
  });
});

describe("contrast on a page", () => {
  it("measures real elements with their computed colours", async () => {
    const page = await getPage();
    await page.goto(
      pathToFileURL(join(import.meta.dirname, "..", "fixtures", "levels.html"))
        .href,
    );
    const aa = await contrastOnPage(page, "p", "AA");
    const aaa = await contrastOnPage(page, "p", "AAA");
    await page.close();
    expect(aa.elements.map((e) => e.status).sort()).toEqual(["fail", "pass"]);
    expect(aaa.elements.map((e) => e.status)).toEqual(["fail", "fail"]);
    expect(aa.elements.find((e) => e.status === "fail")).toMatchObject({
      fg: "#777777",
      bg: "#ffffff",
      ratio: 4.47,
      required: 4.5,
    });
    expect(aaa.elements.every((e) => e.required === 7)).toBe(true);
  }, 30_000);
});
