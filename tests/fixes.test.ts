import { describe, it, expect, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scanSourceFiles } from "../src/analyzers/static/index.js";
import { buildPlan, applyPlan } from "../src/fixes/plan.js";
import { closeAll } from "../src/browser/session.js";
import type { Standard } from "../src/standards/index.js";

afterAll(closeAll);

const standard: Standard = { version: "2.2", level: "AA" };
const HTML = `<!doctype html>
<html lang="en">
  <head><title>Fix me</title></head>
  <body>
    <main>
      <h1>Fix me</h1>
      <img src="logo.png">
      <p style="color:#999">Low contrast</p>
    </main>
  </body>
</html>
`;
const TSX = `export const Card = ({ src }: { src: string }) => (
  <main>
    <img src={src} />
  </main>
);
`;

/** A committed git repo with one HTML and one TSX file, plus a saved-scan-shaped object for it. */
async function project(git = true) {
  const root = mkdtempSync(join(tmpdir(), "a11y-fix-"));
  writeFileSync(join(root, "index.html"), HTML);
  writeFileSync(join(root, "Card.tsx"), TSX);
  if (git) {
    const run = (...a: string[]) =>
      execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...a], {
        cwd: root,
      });
    run("init", "-q");
    run("add", ".");
    run("commit", "-qm", "init");
  }
  const { results } = await scanSourceFiles(
    root,
    ["index.html", "Card.tsx"],
    standard,
  );
  const scan = {
    scanId: "20260101-000000-abcdef",
    kind: "static",
    standard,
    files: results.filter((f) => f.violations.length),
  };
  return { root, scan };
}

const read = (root: string, f: string) => readFileSync(join(root, f), "utf8");
const numberOf = (
  plan: Awaited<ReturnType<typeof buildPlan>>,
  ruleId: string,
) => plan.items.find((i) => i.ruleId === ruleId)!.number;

describe("review then apply", () => {
  it("lists code-only fixes with diffs of the real source, and explains the rest", async () => {
    const { root, scan } = await project();
    const plan = await buildPlan(root, scan);
    expect(plan.items.map((i) => i.ruleId).sort()).toEqual([
      "image-alt",
      "jsx-a11y/alt-text",
    ]);
    expect(plan.items.find((i) => i.ruleId === "image-alt")).toMatchObject({
      needsText: true,
      diff: '--- index.html:7\n- <img src="logo.png">\n+ <img alt="TODO: describe" src="logo.png">',
    });
    expect(plan.notFixable).toEqual([
      expect.objectContaining({
        ruleId: "color-contrast",
        reason: expect.stringMatching(/design sign-off/),
      }),
    ]);
  }, 30_000);

  it("applies only approved fixes with the approved text, then the rescan is clean for them", async () => {
    const { root, scan } = await project();
    const plan = await buildPlan(root, scan, {});
    const img = numberOf(plan, "image-alt");
    const { applied } = await applyPlan(plan, [img], { [img]: "Company logo" });

    expect(applied).toHaveLength(1);
    expect(read(root, "index.html")).toContain(
      '<img alt="Company logo" src="logo.png">',
    );
    expect(read(root, "Card.tsx")).toBe(TSX); // not approved, not touched

    const { results } = await scanSourceFiles(root, ["index.html"], standard);
    expect(results[0].violations.map((v) => v.id)).not.toContain("image-alt");
  }, 30_000);

  it("uses text given at review time, so approving the item approves the text", async () => {
    const { root, scan } = await project();
    const first = await buildPlan(root, scan);
    const n = numberOf(first, "jsx-a11y/alt-text");
    const plan = await buildPlan(root, scan, { [n]: "Product photo" });
    expect(plan.items.find((i) => i.number === n)).toMatchObject({
      needsText: false,
      value: "Product photo",
    });
    await applyPlan(plan, [n]);
    expect(read(root, "Card.tsx")).toContain(
      '<img alt="Product photo" src={src} />',
    );
  }, 30_000);
});

describe("refusals write nothing", () => {
  it("refuses placeholder text and unknown numbers", async () => {
    const { root, scan } = await project();
    const plan = await buildPlan(root, scan);
    await expect(applyPlan(plan, "all")).rejects.toThrow(/Give the text/);
    await expect(applyPlan(plan, [99])).rejects.toThrow(/Not in this plan: 99/);
    expect(read(root, "index.html")).toBe(HTML);
  }, 30_000);

  it("refuses when a file changed since the review", async () => {
    const { root, scan } = await project();
    const plan = await buildPlan(root, scan);
    writeFileSync(
      join(root, "index.html"),
      HTML.replace("Fix me</h1>", "Changed</h1>"),
    );
    const n = numberOf(plan, "image-alt");
    await expect(applyPlan(plan, [n], { [n]: "Logo" })).rejects.toThrow(
      /changed since the review/,
    );
  }, 30_000);

  it("refuses files with uncommitted git changes, and folders without git", async () => {
    const { root, scan } = await project();
    const plan = await buildPlan(root, scan);
    const n = numberOf(plan, "jsx-a11y/alt-text");
    // Same content, so the hash still matches, but git sees an unstaged mode change.
    execFileSync("chmod", ["+x", join(root, "Card.tsx")]);
    await expect(applyPlan(plan, [n], { [n]: "Photo" })).rejects.toThrow(
      /Uncommitted git changes in Card.tsx/,
    );
    expect(read(root, "Card.tsx")).toBe(TSX);

    const bare = await project(false);
    const p2 = await buildPlan(bare.root, bare.scan);
    const m = numberOf(p2, "image-alt");
    await expect(applyPlan(p2, [m], { [m]: "Logo" })).rejects.toThrow(
      /git status failed in .*not a git repository/,
    );
  }, 30_000);
});
