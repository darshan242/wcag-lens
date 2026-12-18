import { describe, it, expect, afterAll } from "vitest";
import { join } from "node:path";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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

  it("never follows symlinks out of the root, and allows names that start with two dots", async () => {
    const outside = mkdtempSync(join(tmpdir(), "a11y-outside-"));
    writeFileSync(join(outside, "secret.html"), "<p>outside</p>");
    const proj = mkdtempSync(join(tmpdir(), "a11y-links-"));
    writeFileSync(join(proj, "page.html"), "<p>inside</p>");
    symlinkSync(outside, join(proj, "linked-dir"));
    symlinkSync(join(outside, "secret.html"), join(proj, "linked.html"));

    expect(await resolveFiles(proj, [], ["**/*.html"], [])).toEqual(["page.html"]);
    expect(() => insideRoot(proj, "linked.html")).toThrow(/outside the project root/);
    expect(insideRoot(proj, "..notes.html")).toBe(join(proj, "..notes.html"));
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
      '<img data-wcag-lens-loc="2:3" src=x>',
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
    expect(JSON.stringify(r)).not.toMatch(/person@example|data-wcag-lens-loc/);
  }, 30_000);

  it("reports a file that cannot load and still scans the others", async () => {
    const { results, errors } = await scanSourceFiles(root, ["missing.html", "index.html"], { version: "2.2", level: "AA" });
    expect(errors).toEqual([{ file: "missing.html", message: "Could not load missing.html (HTTP 404)" }]);
    expect(results.map((r) => r.file)).toEqual(["index.html"]);
  }, 30_000);

  it("loads root-relative CSS from the page's web root folder", async () => {
    const proj = mkdtempSync(join(tmpdir(), "a11y-public-"));
    mkdirSync(join(proj, "public", "blog"), { recursive: true });
    writeFileSync(join(proj, "public", "site.css"), ".faint { color: #999; background: #fff; }");
    writeFileSync(
      join(proj, "public", "blog", "post.html"),
      '<!doctype html><html lang="en"><head><title>Post</title><link rel="stylesheet" href="/site.css"></head><body><main><h1>Post</h1><p class="faint">Grey</p></main></body></html>',
    );
    const { results } = await scanSourceFiles(proj, ["public/blog/post.html"], { version: "2.2", level: "AA" });
    expect(results[0].violations.map((v) => v.id)).toContain("color-contrast");
  }, 30_000);

  it("scans files whose names contain # or ?", async () => {
    const proj = mkdtempSync(join(tmpdir(), "a11y-names-"));
    writeFileSync(join(proj, "a#b?.html"), '<!doctype html><html lang="en"><title>x</title><main><img src="x.png"></main></html>');
    const { results, errors } = await scanSourceFiles(proj, ["a#b?.html"], { version: "2.2", level: "AA" });
    expect(errors).toEqual([]);
    expect(results[0].violations.map((v) => v.id)).toContain("image-alt");
  }, 30_000);
});
