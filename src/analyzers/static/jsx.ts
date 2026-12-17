import { parse } from "@babel/parser";
import { ESLint, type Linter } from "eslint";
import jsxA11y from "eslint-plugin-jsx-a11y";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { tagsFor, type Standard } from "../../standards/index.js";
import type { FileFinding, FileResult } from "./html.js";

/**
 * jsx-a11y rule -> [axe-style level tag, success criterion]. Rules not listed
 * (best practices such as no-autofocus, or deprecated ones) are not WCAG
 * failures, so they never run.
 */
export const RULES: Record<string, [tag: string, criterion: string]> = {
  "alt-text": ["wcag2a", "1.1.1"],
  "anchor-has-content": ["wcag2a", "2.4.4"],
  "anchor-is-valid": ["wcag2a", "2.1.1"],
  "aria-activedescendant-has-tabindex": ["wcag2a", "2.1.1"],
  "aria-props": ["wcag2a", "4.1.2"],
  "aria-proptypes": ["wcag2a", "4.1.2"],
  "aria-role": ["wcag2a", "4.1.2"],
  "aria-unsupported-elements": ["wcag2a", "4.1.2"],
  "autocomplete-valid": ["wcag21aa", "1.3.5"],
  "click-events-have-key-events": ["wcag2a", "2.1.1"],
  "control-has-associated-label": ["wcag2a", "4.1.2"],
  "heading-has-content": ["wcag2a", "1.3.1"],
  "html-has-lang": ["wcag2a", "3.1.1"],
  "iframe-has-title": ["wcag2a", "4.1.2"],
  "interactive-supports-focus": ["wcag2a", "2.1.1"],
  "label-has-associated-control": ["wcag2a", "1.3.1"],
  lang: ["wcag2a", "3.1.1"],
  "media-has-caption": ["wcag2a", "1.2.2"],
  "mouse-events-have-key-events": ["wcag2a", "2.1.1"],
  "no-aria-hidden-on-focusable": ["wcag2a", "4.1.2"],
  "no-distracting-elements": ["wcag2a", "2.2.2"],
  "no-interactive-element-to-noninteractive-role": ["wcag2a", "4.1.2"],
  "no-noninteractive-element-interactions": ["wcag2a", "4.1.2"],
  "no-noninteractive-element-to-interactive-role": ["wcag2a", "4.1.2"],
  "no-static-element-interactions": ["wcag2a", "4.1.2"],
  "role-has-required-aria-props": ["wcag2a", "4.1.2"],
  "role-supports-aria-props": ["wcag2a", "4.1.2"],
  scope: ["wcag2a", "1.3.1"],
  "tabindex-no-positive": ["wcag2a", "2.4.3"],
};

/** ESLint parser built on @babel/parser, so .jsx and .tsx need no extra package. */
const babelParser: Linter.Parser = {
  parse(code: string) {
    let file;
    try {
      file = parse(code, {
        sourceType: "module",
        plugins: ["jsx", "typescript", "estree"],
        ranges: true,
        tokens: true,
      });
    } catch (e) {
      // ESLint reads the position from lineNumber/column; Babel puts it in loc.
      const loc = (e as { loc?: { line: number; column: number } }).loc;
      throw Object.assign(e as Error, {
        lineNumber: loc?.line,
        column: (loc?.column ?? 0) + 1,
      });
    }
    // ESLint indexes comments against tokens, so it needs both, in its own shape:
    // Babel lists comments among the tokens, uses objects as token types, and has no range.
    type Raw = { type: string | { label: string }; value?: string; start: number; end: number; loc: unknown };
    const span = (t: Raw) => ({ range: [t.start, t.end], loc: t.loc });
    const isComment = (t: Raw) => t.type === "CommentLine" || t.type === "CommentBlock";
    const raw = (file.tokens ?? []) as Raw[];
    const tokens = raw.filter((t) => !isComment(t)).map((t) => {
      const type = typeof t.type === "string" ? t.type : t.type.label;
      return { type, value: t.value ?? type, ...span(t) };
    });
    const comments = raw.filter(isComment).map((t) => ({
      type: t.type === "CommentLine" ? "Line" : "Block",
      value: t.value ?? "",
      ...span(t),
    }));
    return Object.assign(file.program, { tokens, comments }) as never;
  },
};

export function jsxRulesFor(standard: Standard): Linter.RulesRecord {
  const tags = tagsFor(standard.version, standard.level);
  return Object.fromEntries(
    Object.entries(RULES)
      .filter(([, [tag]]) => tags.includes(tag))
      .map(([id]) => [`jsx-a11y/${id}`, "error"]),
  );
}

/** Lints .jsx/.tsx files (relative to root) with the jsx-a11y rules of the standard. */
export async function scanJsxFiles(
  root: string,
  files: string[],
  standard: Standard,
) {
  if (!files.length)
    return {
      results: [] as FileResult[],
      errors: [] as { file: string; message: string }[],
    };
  const eslint = new ESLint({
    cwd: root,
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ["**/*.jsx", "**/*.tsx"],
        languageOptions: { parser: babelParser },
        plugins: { "jsx-a11y": jsxA11y },
        rules: jsxRulesFor(standard),
      },
    ],
  });

  const results: FileResult[] = [];
  const errors: { file: string; message: string }[] = [];
  for (const r of await eslint.lintFiles(files.map((f) => join(root, f)))) {
    const file = files.find((f) => join(root, f) === r.filePath)!;
    const lines = (await readFile(r.filePath, "utf8")).split("\n");
    const byRule = new Map<string, FileFinding>();
    for (const m of r.messages) {
      // Parse errors, and messages about rules we don't map, such as "rule not found" for an
      // eslint-disable comment naming another plugin's rule (react-hooks/...).
      if (m.fatal || !m.ruleId || !RULES[m.ruleId.replace("jsx-a11y/", "")]) {
        errors.push({ file, message: `${m.line}:${m.column} ${m.message}` });
        continue;
      }
      const id = m.ruleId;
      const [tag, criterion] = RULES[id.replace("jsx-a11y/", "")];
      if (!byRule.has(id))
        byRule.set(id, {
          id,
          impact: null,
          wcag: [tag, "wcag" + criterion.replaceAll(".", "")],
          help: m.message,
          helpUrl: `https://github.com/jsx-eslint/eslint-plugin-jsx-a11y/blob/main/docs/rules/${id.replace("jsx-a11y/", "")}.md`,
          nodes: [],
        });
      byRule.get(id)!.nodes.push({
        line: m.line,
        column: m.column,
        target: [],
        html: lines[m.line - 1].trim(),
      });
    }
    results.push({ file, violations: [...byRule.values()], manualChecks: 0 });
  }
  return { results, errors };
}
