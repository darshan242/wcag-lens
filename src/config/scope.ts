import fg from "fast-glob";
import { realpathSync } from "node:fs";
import { stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";

const within = (base: string, target: string) => {
  const rel = relative(base, target);
  return rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel);
};
const realOrNull = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return null; // not created yet
  }
};

/** Throws unless `p` stays inside `root`, also after following symlinks; returns the absolute path. */
export function insideRoot(root: string, p: string): string {
  const abs = resolve(root, p);
  const realRoot = realOrNull(root);
  const realAbs = realOrNull(abs);
  // A symlink inside the root can point outside it, so compare real paths when the file exists.
  if (!within(root, abs) || (realRoot && realAbs && !within(realRoot, realAbs)))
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
    followSymbolicLinks: false,
  });
  // File symlinks are still listed; drop any that point outside the root.
  return files
    .filter((f) => {
      try {
        insideRoot(root, f);
        return true;
      } catch {
        return false;
      }
    })
    .sort();
}
