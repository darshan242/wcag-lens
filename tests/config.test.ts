import { describe, it, expect, afterEach } from "vitest";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../src/config/index.js";

const fixtures = join(import.meta.dirname, "fixtures");

describe("loadConfig", () => {
  afterEach(() => delete process.env.WCAG_LENS_CONFIG);

  it("falls back to server defaults when no config exists", async () => {
    const cfg = await loadConfig(mkdtempSync(join(tmpdir(), "a11y-")));
    expect(cfg.standard).toEqual({ version: "2.2", level: "AA" });
    expect(cfg.site.allowedHosts).toEqual(["localhost"]);
    expect(() => cfg.assertAllowedHost("http://localhost:3000/")).not.toThrow();
    expect(() => cfg.assertAllowedHost("https://example.com/")).toThrow(
      /not in site.allowedHosts/,
    );
  });

  it("reads a project config and fills the rest with defaults", async () => {
    const cfg = await loadConfig(join(fixtures, "config"));
    expect(cfg.standard).toEqual({ version: "2.1", level: "AAA" });
    expect(cfg.root).toBe(join(fixtures, "config"));
    expect(cfg.scope.exclude).toContain("**/node_modules/**");
    expect(() =>
      cfg.assertAllowedHost("https://dev.example.test/app"),
    ).not.toThrow();
    expect(() => cfg.assertAllowedHost("http://localhost/")).toThrow();
  });

  it("uses WCAG_LENS_CONFIG when set", async () => {
    process.env.WCAG_LENS_CONFIG = join(fixtures, "config", "wcag-lens.config.json");
    const cfg = await loadConfig(tmpdir());
    expect(cfg.standard.level).toBe("AAA");
  });

  it("rejects an invalid config with a readable error", async () => {
    await expect(loadConfig(join(fixtures, "config-bad"))).rejects.toThrow(
      /Invalid .*wcag-lens.config.json/,
    );
  });

  it("resolves root relative to the config file and lists ignored rules", async () => {
    const repo = mkdtempSync(join(tmpdir(), "a11y-root-"));
    const projectDir = join(repo, "projects", "demo");
    mkdirSync(projectDir, { recursive: true });
    writeFileSync(
      join(projectDir, "wcag-lens.config.json"),
      JSON.stringify({ root: "../..", ignore: [{ rule: "region", reason: "third-party widget" }] }),
    );
    process.env.WCAG_LENS_CONFIG = join(projectDir, "wcag-lens.config.json");
    const cfg = await loadConfig(tmpdir());
    expect(cfg.root).toBe(repo);
    expect(cfg.ignored.has("region")).toBe(true);
  });
});
