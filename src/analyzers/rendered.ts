import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "playwright";
import { tagsFor, aaaRules, type Standard } from "../standards/index.js";

export type Finding = {
  id: string;
  impact: string | null;
  wcag: string[];
  help: string;
  helpUrl: string;
  nodes: { target: string[]; html: string }[];
};

export type RenderedResult = {
  kind: "rendered";
  url: string;
  standard: Standard;
  violations: Finding[];
  manualChecks: Finding[];
  passes: number;
};

/** Removes typed values so scan results never carry form data. */
export const stripValues = (html: string) =>
  html.replace(/\svalue="[^"]*"/g, ' value=""');

type AxeItem = Awaited<ReturnType<AxeBuilder["analyze"]>>["violations"][number];
const toFinding = (v: AxeItem): Finding => ({
  id: v.id,
  impact: v.impact ?? null,
  wcag: v.tags.filter((t) => /^wcag\d/.test(t)),
  help: v.help,
  helpUrl: v.helpUrl,
  nodes: v.nodes.map((n) => ({
    target: n.target.map(String),
    html: stripValues(n.html),
  })),
});

/** Runs axe on an already loaded page against the chosen standard. */
export async function scanRendered(
  page: Page,
  standard: Standard,
  scope?: string,
): Promise<RenderedResult> {
  // options() replaces all options, so it must come before withTags() or the tag filter is lost.
  let axe = new AxeBuilder({ page });
  if (standard.level === "AAA") axe = axe.options({ rules: aaaRules() });
  axe = axe.withTags(tagsFor(standard.version, standard.level));
  if (scope) axe = axe.include(scope);
  const r = await axe.analyze();
  return {
    kind: "rendered",
    url: page.url(),
    standard,
    violations: r.violations.map(toFinding),
    manualChecks: r.incomplete.map(toFinding),
    passes: r.passes.length,
  };
}
