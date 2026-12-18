import MagicString from "magic-string";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { insideRoot } from "../config/scope.js";
import type { Standard } from "../standards/index.js";
import { PLACEHOLDER, flatten, ruleFor, suggest } from "./suggest.js";

export type PlanItem = {
  number: number;
  ruleId: string;
  file: string;
  line: number;
  column: number;
  attr: string;
  value: string;
  needsText: boolean;
  diff: string;
};
export type Plan = {
  planId?: string;
  scanId: string;
  root: string;
  standard: Standard;
  items: PlanItem[];
  notFixable: {
    number: number;
    ruleId: string;
    where: string;
    reason: string;
  }[];
  hashes: Record<string, string>;
};

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const attrText = (attr: string, value: string) =>
  ` ${attr}="${value.replaceAll('"', "&quot;")}"`;

/** Offset just after `<tagName` of the start tag at line:column (1-based), or null if no tag starts there. */
function insertPoint(
  text: string,
  line: number,
  column: number,
): number | null {
  const lines = text.split("\n");
  if (line > lines.length) return null;
  const offset =
    lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0) + column - 1;
  const m = /^<[\w.:-]+/.exec(text.slice(offset, offset + 200));
  return m ? offset + m[0].length : null;
}

/** Turns a saved static scan into numbered, ready-to-apply attribute fixes on the real source. */
export async function buildPlan(
  root: string,
  scan: Parameters<typeof flatten>[0] & { standard: Standard },
  texts: Record<string, string> = {},
): Promise<Plan> {
  const plan: Plan = {
    scanId: scan.scanId,
    root,
    standard: scan.standard,
    items: [],
    notFixable: [],
    hashes: {},
  };
  const sources = new Map<string, string>();
  const seen = new Map<string, number>();

  for (const item of flatten(scan)) {
    const text = texts[item.number];
    const s = suggest(item, text);
    const skip = (reason: string) =>
      plan.notFixable.push({
        number: item.number,
        ruleId: item.ruleId,
        where: s.where,
        reason,
      });
    if (!s.autoFixable) {
      skip(
        s.type === "visible-css"
          ? "Visible CSS change: needs design sign-off (Phase 2)"
          : (s.note ?? `No automatic patch: ${s.how}`),
      );
      continue;
    }
    const file = item.file!;
    if (!sources.has(file)) {
      const src = await readFile(insideRoot(root, file), "utf8");
      sources.set(file, src);
      plan.hashes[file] = sha(src);
    }
    const src = sources.get(file)!;
    const at = insertPoint(src, item.line!, item.column!);
    if (at === null) {
      skip("Source changed since the scan: rescan first");
      continue;
    }
    const rule = ruleFor(item.ruleId)!;
    const key = `${file}:${at}:${rule.attr}`;
    if (seen.has(key)) {
      skip(`Same change as fix #${seen.get(key)}`);
      continue;
    }
    seen.set(key, item.number);

    const needsText = rule.value === "TEXT" && text === undefined;
    const value = rule.value === "TEXT" ? (text ?? PLACEHOLDER) : rule.value!;
    const lineStart = src.lastIndexOf("\n", at - 1) + 1;
    const lineEnd =
      src.indexOf("\n", at) === -1 ? src.length : src.indexOf("\n", at);
    const before = src.slice(lineStart, lineEnd).trimEnd();
    const after = (
      src.slice(lineStart, at) +
      attrText(rule.attr!, value) +
      src.slice(at, lineEnd)
    ).trimEnd();
    plan.items.push({
      number: item.number,
      ruleId: item.ruleId,
      file,
      line: item.line!,
      column: item.column!,
      attr: rule.attr!,
      value,
      needsText,
      diff: `--- ${file}:${item.line}\n- ${before.trim()}\n+ ${after.trim()}`,
    });
  }
  return plan;
}

/** Files that git shows as changed or untracked; throws if git cannot tell (e.g. not a git repository). */
async function dirtyFiles(root: string, files: string[]): Promise<string[]> {
  try {
    const { stdout } = await promisify(execFile)(
      "git",
      ["status", "--porcelain", "--", ...files],
      { cwd: root },
    );
    return stdout
      .split("\n")
      .filter(Boolean)
      .map((l) => l.slice(3));
  } catch (e) {
    // Keep git's reason: "not a git repository", git not installed, "dubious ownership", ...
    const reason = ((e as { stderr?: string }).stderr || (e as Error).message).trim();
    throw new Error(
      `git status failed in ${root}: ${reason}. Fixes are only applied where git can undo them`,
    );
  }
}

/**
 * Applies the approved items of a plan. Every check runs before any file is written, so a
 * refusal writes nothing: unknown numbers, missing text, files changed since the review,
 * files outside the root, or files with uncommitted git changes.
 */
export async function applyPlan(
  plan: Plan,
  approve: number[] | "all",
  overrides: Record<string, string> = {},
) {
  const valid = new Set(plan.items.map((i) => i.number));
  const unknown = approve === "all" ? [] : approve.filter((n) => !valid.has(n));
  if (unknown.length)
    throw new Error(
      `Not in this plan: ${unknown.join(", ")}. Fixable numbers are ${[...valid].join(", ") || "none"}`,
    );
  const chosen = plan.items.filter(
    (i) => approve === "all" || approve.includes(i.number),
  );
  if (!chosen.length) throw new Error("Nothing approved");

  const missing = chosen.filter(
    (i) => i.needsText && !overrides[i.number]?.trim(),
  );
  if (missing.length)
    throw new Error(
      `Give the text for ${missing.map((i) => `#${i.number} (${i.attr})`).join(", ")} in overrides; "${PLACEHOLDER}" is never written`,
    );

  const files = [...new Set(chosen.map((i) => i.file))];
  const sources = new Map<string, string>();
  for (const file of files) {
    const src = await readFile(insideRoot(plan.root, file), "utf8");
    if (sha(src) !== plan.hashes[file])
      throw new Error(
        `${file} changed since the review: run review_fixes again`,
      );
    sources.set(file, src);
  }
  const dirty = await dirtyFiles(plan.root, files);
  if (dirty.length)
    throw new Error(
      `Uncommitted git changes in ${dirty.join(", ")}: commit or stash them first, so the fixes can be undone with git`,
    );

  const applied = chosen.map((i) => ({
    ...i,
    value: overrides[i.number]?.trim() || i.value,
  }));
  for (const file of files) {
    const src = sources.get(file)!;
    const out = new MagicString(src);
    for (const i of applied.filter((a) => a.file === file))
      out.appendLeft(
        insertPoint(src, i.line, i.column)!,
        attrText(i.attr, i.value),
      );
    await writeFile(insideRoot(plan.root, file), out.toString());
  }
  return { applied, files };
}
