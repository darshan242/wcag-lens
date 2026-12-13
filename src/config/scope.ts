import fg from "fast-glob";
import { stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";

/** Throws unless `p` stays inside `root`; returns the absolute path. */
export function insideRoot(root: string, p: string): string {
  const abs = resolve(root, p);
  const rel = relative(root, abs);
  if (rel.startsWith("..") || isAbsolute(rel))
    throw new Error(`Path "${p}" is outside the project root ${root}`);
  return abs;
}

/**
 * Turns files, folders or globs (relative to root) into a sorted list of files
 * relative to root. No paths means the config's include patterns: the whole codebase.
 */
export async function resolveFiles(
  root: string,
  paths: string[],
  include: string[],
  exclude: string[],
): Promise<string[]> {
  const patterns = paths.length ? [] : include;
  for (const p of paths) {
    const abs = insideRoot(root, p.replace(/[*?{[].*$/, "") || ".");
    if (fg.isDynamicPattern(p)) patterns.push(p);
    else if ((await stat(abs)).isDirectory())
      patterns.push(fg.escapePath(relative(root, abs) || ".") + "/**/*");
    else patterns.push(fg.escapePath(relative(root, abs)));
  }
  const files = await fg(patterns, {
    cwd: root,
    ignore: exclude,
    onlyFiles: true,
  });
  return files.sort();
}
