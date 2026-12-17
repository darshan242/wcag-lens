import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { scanJsxFiles, jsxRulesFor } from "../src/analyzers/static/jsx.js";

const root = join(import.meta.dirname, "..", "fixtures", "site");
const lineOf = (file: string, text: string) =>
  readFileSync(join(root, file), "utf8")
    .split("\n")
    .findIndex((l) => l.includes(text)) + 1;

describe("JSX/TSX scan", () => {
  it("runs only the rules of the chosen version and level", () => {
    expect(jsxRulesFor({ version: "2.0", level: "AA" })).not.toHaveProperty(
      "jsx-a11y/autocomplete-valid",
    );
    expect(jsxRulesFor({ version: "2.1", level: "AA" })).toHaveProperty(
      "jsx-a11y/autocomplete-valid",
    );
    expect(jsxRulesFor({ version: "2.1", level: "A" })).not.toHaveProperty(
      "jsx-a11y/autocomplete-valid",
    );
  });

  it("reports TSX violations with line and WCAG criterion", async () => {
    const file = "components/Card.tsx";
    const { results } = await scanJsxFiles(root, [file], {
      version: "2.2",
      level: "AA",
    });
    const byId = Object.fromEntries(
      results[0].violations.map((v) => [v.id, v]),
    );
    expect(byId["jsx-a11y/alt-text"].nodes[0]).toMatchObject({
      line: lineOf(file, "<img"),
      html: "<img src={src} />",
    });
    expect(byId["jsx-a11y/alt-text"].wcag).toEqual(["wcag2a", "wcag111"]);
    expect(byId["jsx-a11y/autocomplete-valid"].nodes[0].line).toBe(
      lineOf(file, "autoComplete"),
    );
    expect(byId).toHaveProperty("jsx-a11y/click-events-have-key-events");
  });

  it("reports files it cannot parse instead of failing the scan", async () => {
    const { results, errors } = await scanJsxFiles(
      root,
      ["components/Broken.jsx"],
      { version: "2.2", level: "AA" },
    );
    expect(results[0].violations).toEqual([]);
    expect(errors[0]).toMatchObject({
      file: "components/Broken.jsx",
      message: expect.stringMatching(/^1:\d+ Parsing error/),
    });
  });

  it("does not crash on comments, including eslint-disable for other plugins' rules", async () => {
    const file = "components/WithDisable.tsx";
    const { results, errors } = await scanJsxFiles(root, [file], { version: "2.2", level: "AA" });
    expect(results[0].violations.map((v) => v.id)).toEqual(["jsx-a11y/alt-text"]);
    expect(errors).toEqual([expect.objectContaining({ file, message: expect.stringMatching(/react-hooks\/exhaustive-deps/) })]);
  });
});
