import { describe, it, expect } from "vitest";
import { criteriaIn, CRITERIA } from "../src/standards/index.js";
import { explainRule } from "../src/tools/explain-rule.js";

describe("criteria data", () => {
  it("has the right number of criteria per version and level", () => {
    expect(CRITERIA).toHaveLength(87);
    expect(criteriaIn("2.0", "AAA")).toHaveLength(61);
    expect(criteriaIn("2.1", "AA")).toHaveLength(50);
    expect(criteriaIn("2.2", "AA")).toHaveLength(55); // 4.1.1 removed, 6 new A/AA criteria added
    expect(criteriaIn("2.2", "AAA")).toHaveLength(86);
  });

  it("drops 4.1.1 Parsing from 2.2 only", () => {
    expect(criteriaIn("2.1", "A").map((c) => c.id)).toContain("4.1.1");
    expect(criteriaIn("2.2", "A").map((c) => c.id)).not.toContain("4.1.1");
  });

  it("marks criteria axe tests automatically", () => {
    const byId = Object.fromEntries(
      criteriaIn("2.2", "AA").map((c) => [c.id, c]),
    );
    expect(byId["1.4.3"].automated).toBe(true);
    expect(byId["1.2.4"].automated).toBe(false); // live captions need a person
  });
});

describe("explain_rule", () => {
  it("explains an axe rule with its criteria", () => {
    const r = explainRule("image-alt", "2.2");
    expect(r.criteria).toEqual([
      expect.objectContaining({ id: "1.1.1", level: "A", inVersion: true }),
    ]);
    expect(r.helpUrl).toMatch(/^https:\/\//);
  });

  it("explains a jsx-a11y rule", () => {
    expect(explainRule("jsx-a11y/alt-text", "2.2").criteria[0].id).toBe(
      "1.1.1",
    );
  });

  it("says when a rule is not part of the chosen version", () => {
    expect(explainRule("target-size", "2.0").note).toMatch(
      /Not part of WCAG 2.0/,
    );
    expect(explainRule("target-size", "2.2").note).toBeUndefined();
  });

  it("rejects unknown rules", () => {
    expect(() => explainRule("nope", "2.2")).toThrow(/Unknown rule/);
  });
});
