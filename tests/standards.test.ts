import { describe, it, expect } from "vitest";
import {
  tagsFor,
  rulesFor,
  aaaRules,
  criteriaFor,
} from "../src/standards/index.js";

describe("standards engine", () => {
  it("builds tags for every version and level up to the chosen ones", () => {
    expect(tagsFor("2.0", "A")).toEqual(["wcag2a"]);
    expect(tagsFor("2.1", "AA")).toEqual([
      "wcag2a",
      "wcag2aa",
      "wcag21a",
      "wcag21aa",
    ]);
    expect(tagsFor("2.2", "AAA")).toHaveLength(9);
  });

  it("never selects 4.1.1 Parsing rules", () => {
    const ids = rulesFor("2.2", "AAA").map((r) => r.ruleId);
    expect(ids).not.toContain("duplicate-id");
  });

  it("adds rules as the level rises", () => {
    const ids = (l: "A" | "AA" | "AAA") =>
      rulesFor("2.2", l).map((r) => r.ruleId);
    expect(ids("A")).not.toContain("color-contrast");
    expect(ids("AA")).toContain("color-contrast");
    expect(ids("AAA")).toContain("color-contrast-enhanced");
  });

  it("lists AAA rules to switch on", () => {
    expect(aaaRules()).toHaveProperty("color-contrast-enhanced");
  });

  it("maps rules to success criteria", () => {
    expect(criteriaFor("2.0", "AA")).toContain("1.4.3");
    expect(criteriaFor("2.0", "A")).not.toContain("1.4.3");
  });
});
