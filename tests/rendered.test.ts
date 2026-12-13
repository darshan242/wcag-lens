import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { getPage, closeAll } from "../src/browser/session.js";
import {
  scanRendered,
  type RenderedResult,
} from "../src/analyzers/rendered.js";
import type { Level } from "../src/standards/index.js";

const fixture = pathToFileURL(
  join(import.meta.dirname, "..", "fixtures", "levels.html"),
).href;
const results = {} as Record<Level, RenderedResult>;

beforeAll(async () => {
  for (const level of ["A", "AA", "AAA"] as const) {
    const page = await getPage();
    await page.goto(fixture);
    results[level] = await scanRendered(page, { version: "2.2", level });
    await page.close();
  }
}, 60_000);
afterAll(closeAll);

const ids = (l: Level) => results[l].violations.map((v) => v.id);

describe("rendered scan", () => {
  it("reports only what each level should", () => {
    expect(ids("A")).toEqual(["image-alt"]);
    expect(ids("AA")).toEqual(
      expect.arrayContaining(["image-alt", "color-contrast"]),
    );
    expect(ids("AA")).not.toContain("color-contrast-enhanced");
    expect(ids("AAA")).toContain("color-contrast-enhanced");
  });

  it("strips form values from HTML snippets", () => {
    expect(JSON.stringify(results.AAA)).not.toContain("secret typed text");
  });
});
