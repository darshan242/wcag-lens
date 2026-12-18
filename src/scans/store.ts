import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { join } from "node:path";

const ID = /^\d{8}-\d{6}-[0-9a-f]{6}$/;

const dirOf = (root: string, folder: string) => join(root, ".wcag-lens", folder);

async function save(
  root: string,
  folder: string,
  idKey: string,
  data: object,
): Promise<string> {
  const dir = dirOf(root, folder);
  await mkdir(dir, { recursive: true });
  // Scans hold page HTML; keep them out of the scanned project's git even if its .gitignore misses them.
  await writeFile(join(root, ".wcag-lens", ".gitignore"), "*\n");
  const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const id = `${stamp.slice(0, 8)}-${stamp.slice(8)}-${randomBytes(3).toString("hex")}`;
  await writeFile(
    join(dir, `${id}.json`),
    JSON.stringify(
      { ...data, [idKey]: id, savedAt: new Date().toISOString() },
      null,
      2,
    ),
  );
  return id;
}

/** The id format check stops paths like ../../x being read. */
async function load<T>(
  root: string,
  folder: string,
  label: string,
  id: string,
): Promise<T> {
  if (!ID.test(id)) throw new Error(`Invalid ${label} "${id}"`);
  try {
    return JSON.parse(
      await readFile(join(dirOf(root, folder), `${id}.json`), "utf8"),
    );
  } catch {
    throw new Error(
      `No saved ${folder.slice(0, -1)} "${id}" in ${dirOf(root, folder)}`,
    );
  }
}

/** Saves a scan result under <root>/.wcag-lens/scans/ and returns its id, e.g. 20261217-094512-a1b2c3. */
export const saveScan = (root: string, result: object) =>
  save(root, "scans", "scanId", result);
export const loadScan = <T = Record<string, unknown>>(
  root: string,
  id: string,
) => load<T>(root, "scans", "scanId", id);

/** Fix plans from review_fixes, under <root>/.wcag-lens/plans/. */
export const savePlan = (root: string, plan: object) =>
  save(root, "plans", "planId", plan);
export const loadPlan = <T = Record<string, unknown>>(
  root: string,
  id: string,
) => load<T>(root, "plans", "planId", id);
