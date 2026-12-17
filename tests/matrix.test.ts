import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { getPage, closeAll } from "../src/browser/session.js";
import { scanRendered } from "../src/analyzers/rendered.js";
import {
  VERSIONS,
  LEVELS,
  tagsFor,
  aaaRules,
  type Version,
  type Level,
} from "../src/standards/index.js";

const fixture = pathToFileURL(
  join(import.meta.dirname, "..", "fixtures", "matrix.html"),
).href;
const axeSource = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

// What each combination must report on fixtures/matrix.html: nothing from a higher level or later version.
const EXPECTED: Record<`${Version} ${Level}`, string[]> = {
  "2.0 A": ["image-alt"],
  "2.0 AA": ["color-contrast", "image-alt"],
  "2.0 AAA": ["color-contrast", "color-contrast-enhanced", "image-alt"],
  "2.1 A": ["image-alt"],
  "2.1 AA": ["autocomplete-valid", "color-contrast", "image-alt"],
  "2.1 AAA": [
    "autocomplete-valid",
    "color-contrast",
    "color-contrast-enhanced",
    "image-alt",
  ],
  "2.2 A": ["image-alt"],
  "2.2 AA": [
    "autocomplete-valid",
    "color-contrast",
    "image-alt",
    "target-size",
  ],
  "2.2 AAA": [
    "autocomplete-valid",
    "color-contrast",
    "color-contrast-enhanced",
    "image-alt",
    "target-size",
  ],
};

const ours: Record<string, string[]> = {};
const direct: Record<string, string[]> = {};

beforeAll(async () => {
  for (const version of VERSIONS)
    for (const level of LEVELS) {
      const key = `${version} ${level}`;
      const page = await getPage();
      await page.goto(fixture);
      ours[key] = (await scanRendered(page, { version, level })).violations
        .map((v) => v.id)
        .sort();

      // Parity: axe-core injected and run by hand, no AxeBuilder, same tags and AAA rules.
      await page.addScriptTag({ content: axeSource });
      direct[key] = await page.evaluate(
        async ([tags, rules]) => {
          const axe = (window as unknown as { axe: { run: Function } }).axe;
          const r = await axe.run(document, {
            runOnly: { type: "tag", values: tags },
            ...(rules && { rules }),
          });
          return (r.violations as { id: string }[]).map((v) => v.id).sort();
        },
        [
          tagsFor(version, level),
          level === "AAA" ? aaaRules() : undefined,
        ] as const,
      );
      await page.close();
    }
}, 120_000);
afterAll(closeAll);

describe("3 versions x 3 levels", () => {
  for (const key of Object.keys(EXPECTED) as (keyof typeof EXPECTED)[]) {
    it(`${key}: reports exactly its own failures, same as axe-core run directly`, () => {
      expect(ours[key]).toEqual(EXPECTED[key]);
      expect(ours[key]).toEqual(direct[key]);
    });
  }
});
