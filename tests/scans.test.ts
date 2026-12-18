import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { saveScan, loadScan } from "../src/scans/store.js";

describe("scan store", () => {
  const root = mkdtempSync(join(tmpdir(), "a11y-scans-"));

  it("saves a scan and loads it back by id", async () => {
    const id = await saveScan(root, { kind: "static", files: [] });
    expect(id).toMatch(/^\d{8}-\d{6}-[0-9a-f]{6}$/);
    expect(await loadScan(root, id)).toMatchObject({
      scanId: id,
      kind: "static",
      files: [],
    });
  });

  it("keeps saved scans out of git", async () => {
    await saveScan(root, {});
    expect(readFileSync(join(root, ".wcag-lens", ".gitignore"), "utf8")).toBe(
      "*\n",
    );
  });

  it("rejects ids that could escape the scans folder, and unknown ids", async () => {
    await expect(loadScan(root, "../../etc/passwd")).rejects.toThrow(
      /Invalid scanId/,
    );
    await expect(loadScan(root, "20000101-000000-abcdef")).rejects.toThrow(
      /No saved scan/,
    );
  });
});
