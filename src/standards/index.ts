import { createRequire } from "node:module";
import type axeCore from "axe-core";

// axe-core is CommonJS; createRequire loads it without a DOM.
const axe = createRequire(import.meta.url)("axe-core") as typeof axeCore;

export const VERSIONS = ["2.0", "2.1", "2.2"] as const;
export const LEVELS = ["A", "AA", "AAA"] as const;
export type Version = (typeof VERSIONS)[number];
export type Level = (typeof LEVELS)[number];
export type Standard = { version: Version; level: Level };

export const DEFAULT_STANDARD: Standard = { version: "2.2", level: "AA" };

const TAG_PREFIX: Record<Version, string> = {
  "2.0": "wcag2",
  "2.1": "wcag21",
  "2.2": "wcag22",
};

/** axe tags for every version and level up to the chosen ones. */
export function tagsFor(version: Version, level: Level): string[] {
  const vs = VERSIONS.slice(0, VERSIONS.indexOf(version) + 1);
  const ls = LEVELS.slice(0, LEVELS.indexOf(level) + 1);
  return vs.flatMap((v) => ls.map((l) => TAG_PREFIX[v] + l.toLowerCase()));
}

/** axe rules that run for a standard. Rules tagged "-obsolete" (4.1.1 Parsing) never match. */
export function rulesFor(version: Version, level: Level) {
  return axe.getRules(tagsFor(version, level));
}

/** AAA rules axe ships switched off; pass to axe options when level is AAA. */
export function aaaRules(): Record<string, { enabled: true }> {
  const ids = axe
    .getRules(["wcag2aaa", "wcag21aaa", "wcag22aaa"])
    .map((r) => r.ruleId);
  return Object.fromEntries(ids.map((id) => [id, { enabled: true as const }]));
}

/** Success criteria numbers (e.g. "1.4.3") covered by a standard's rules. */
export function criteriaFor(version: Version, level: Level): string[] {
  const set = new Set<string>();
  for (const r of rulesFor(version, level))
    for (const t of r.tags) {
      const m = /^wcag(\d)(\d)(\d+)$/.exec(t);
      if (m) set.add(`${m[1]}.${m[2]}.${m[3]}`);
    }
  return [...set].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );
}
