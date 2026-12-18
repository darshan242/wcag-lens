import rules from "./rules.json" with { type: "json" };

/** Stands in for wording the user must give; apply_fixes never writes it. */
export const PLACEHOLDER = "TODO: describe";

type Rule = {
  type?: "code-only" | "visible-css";
  category?: string;
  impact?: string;
  how: string;
  attr?: string;
  value?: string;
};
const RULES = rules as unknown as Record<string, Rule>;
export const ruleFor = (ruleId: string): Rule | undefined => RULES[ruleId];

type Node = {
  target: string[];
  html: string;
  line?: number | null;
  column?: number | null;
};
type Violation = { id: string; help: string; wcag: string[]; nodes: Node[] };
type SavedScan = {
  scanId: string;
  kind: string;
  url?: string;
  violations?: Violation[];
  files?: { file: string; violations: Violation[] }[];
};

/** One numbered violation instance; numbers follow the saved scan's order, so they stay stable. */
export type Item = Node & {
  number: number;
  ruleId: string;
  help: string;
  wcag: string[];
  file?: string;
  url?: string;
};

export function flatten(scan: SavedScan): Item[] {
  const groups = scan.files ?? [
    { file: undefined, violations: scan.violations ?? [] },
  ];
  const out: Item[] = [];
  for (const g of groups)
    for (const v of g.violations)
      for (const n of v.nodes)
        out.push({
          ...n,
          number: out.length + 1,
          ruleId: v.id,
          help: v.help,
          wcag: v.wcag,
          file: g.file,
          url: scan.url,
        });
  return out;
}

/** Adds `attr="value"` to the element's start tag at the start of `html`; null if not possible. */
export function addAttribute(
  html: string,
  attr: string,
  value: string,
): string | null {
  const m = /^<([\w.:-]+)/.exec(html);
  if (
    !m ||
    new RegExp(`\\s${attr}=`, "i").test(
      html.slice(0, html.indexOf(">") + 1 || undefined),
    )
  )
    return null;
  return `${m[0]} ${attr}="${value.replaceAll('"', "&quot;")}"${html.slice(m[0].length)}`;
}

/** Classifies one violation and proposes the smallest fix. */
export function suggest(item: Item, text?: string) {
  const rule = RULES[item.ruleId];
  const type = rule?.type ?? "code-only";
  const needsText = rule?.value === "TEXT";
  const value = needsText ? (text ?? PLACEHOLDER) : rule?.value;
  const after =
    rule?.attr && value !== undefined
      ? addAttribute(item.html, rule.attr, value)
      : null;
  const hasSource = item.file !== undefined && item.line != null;
  return {
    number: item.number,
    ruleId: item.ruleId,
    wcag: item.wcag,
    where: item.file
      ? `${item.file}:${item.line ?? "?"}:${item.column ?? "?"}`
      : `${item.url} ${item.target.join(" > ")}`,
    type,
    ...(rule?.category && { category: rule.category }),
    designImpact: rule?.impact ?? "None",
    how: rule?.how ?? item.help,
    before: item.html,
    after,
    needsText: needsText && after !== null && text === undefined,
    // Only code-only fixes with a source line and a ready patch can be applied (visible CSS waits for Phase 2).
    autoFixable: type === "code-only" && hasSource && after !== null,
    ...(!hasSource && {
      note: "Found by a rendered scan: no source location, so this stays a suggestion.",
    }),
  };
}
