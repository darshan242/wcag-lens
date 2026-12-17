import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { join } from "node:path";

const ID = /^\d{8}-\d{6}-[0-9a-f]{6}$/;

const scansDir = (root: string) => join(root, ".a11y-mcp", "scans");

/** Saves a scan result under <root>/.a11y-mcp/scans/ and returns its id, e.g. 20261217-094512-a1b2c3. */
export async function saveScan(root: string, result: object): Promise<string> {
  const dir = scansDir(root);
  await mkdir(dir, { recursive: true });
  // Scans hold page HTML; keep them out of the scanned project's git even if its .gitignore misses them.
  await writeFile(join(root, ".a11y-mcp", ".gitignore"), "*\n");
  const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const id = `${stamp.slice(0, 8)}-${stamp.slice(8)}-${randomBytes(3).toString("hex")}`;
  await writeFile(
    join(dir, `${id}.json`),
    JSON.stringify(
      { scanId: id, savedAt: new Date().toISOString(), ...result },
      null,
      2,
    ),
  );
  return id;
}

/** Reads a saved scan; the id format check stops paths like ../../x being read. */
export async function loadScan<T = Record<string, unknown>>(
  root: string,
  id: string,
): Promise<T> {
  if (!ID.test(id)) throw new Error(`Invalid scanId "${id}"`);
  try {
    return JSON.parse(
      await readFile(join(scansDir(root), `${id}.json`), "utf8"),
    );
  } catch {
    throw new Error(`No saved scan "${id}" in ${scansDir(root)}`);
  }
}
