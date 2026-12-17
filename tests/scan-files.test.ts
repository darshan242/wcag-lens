import { describe, it, expect, afterAll } from "vitest";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { getPage, closeAll } from "../src/browser/session.js";
import { markSource, scanHtmlFile } from "../src/analyzers/static/html.js";
import { resolveFiles, insideRoot } from "../src/config/scope.js";
import { scanSourceFiles } from "../src/analyzers/static/index.js";

const root = join(import.meta.dirname, "..", "fixtures", "site");
afterAll(closeAll);

/** Line and column (1-based) where `text` first appears in a fixture file. */
function locate(file: string, text: string) {
  const lines = readFileSync(join(root, file), "utf8").split("\n");
  const i = lines.findIndex((l) => l.includes(text));
  return { line: i + 1, column: lines[i].indexOf(text) + 1 };
}
async function scan(file: string) {
  const page = await getPage();
  try {
    return await scanHtmlFile(page, root, file, {
      version: "2.2",
      level: "AA",
    });
  } finally {
    await page.close();
  }
}

describe("scope", () => {
  it("resolves a file, a folder, a glob and the whole root", async () => {
    expect(await resolveFiles(root, ["index.html"], [], [])).toEqual([
      "index.html",
    ]);
    expect(await resolveFiles(root, ["pages"], [], [])).toEqual([
      "pages/form.html",
      "pages/notes.txt",
    ]);
    expect(await resolveFiles(root, ["**/*.html"], [], [])).toEqual([
      "index.html",
      "pages/form.html",
    ]);
    expect(await resolveFiles(root, [], ["**/*.html"], ["pages/**"])).toEqual([
      "index.html",
    ]);
  });

  it("refuses paths outside the root", async () => {
    expect(() => insideRoot(root, "../levels.html")).toThrow(
      /outside the project root/,
    );
    await expect(resolveFiles(root, ["../**/*.html"], [], [])).rejects.toThrow(
      /outside/,
    );
  });
});

describe("HTML file scan", () => {
  it("marks start tags with their source line and column", () => {
    expect(markSource("<p>\n  <img src=x>\n</p>")).toContain(
      '<img data-a11y-loc="2:3" src=x>',
    );
  });

  it("reports violations with source lines, using the file's own CSS", async () => {
    const r = await scan("index.html");
    const byId = Object.fromEntries(
      r.violations.map((v) => [v.id, v.nodes[0]]),
    );
    expect(byId["image-alt"]).toMatchObject({
      ...locate("index.html", "<img"),
      html: '<img src="logo.png">',
    });
    expect(byId["color-contrast"]).toMatchObject({
      line: locate("index.html", '<p class="faint"').line,
    });
  }, 30_000);

  it("strips form values and markers from snippets", async () => {
    const r = await scan("pages/form.html");
    const label = r.violations.find((v) => v.id === "label")!;
    expect(label.nodes[0]).toMatchObject(locate("pages/form.html", "<input"));
    expect(JSON.stringify(r)).not.toMatch(/person@example|data-a11y-loc/);
  }, 30_000);

  it("reports a file that cannot load and still scans the others", async () => {
    const { results, errors } = await scanSourceFiles(root, ["missing.html", "index.html"], { version: "2.2", level: "AA" });
    expect(errors).toEqual([{ file: "missing.html", message: "Could not load missing.html (HTTP 404)" }]);
    expect(results.map((r) => r.file)).toEqual(["index.html"]);
  }, 30_000);
});
