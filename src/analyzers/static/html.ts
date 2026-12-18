import MagicString from "magic-string";
import { parse } from "parse5";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Page } from "playwright";
import { insideRoot } from "../../config/scope.js";
import { scanRendered, type Finding } from "../rendered.js";
import type { Standard } from "../../standards/index.js";

const LOC_ATTR = "data-wcag-lens-loc";
// Fake origin so relative CSS, scripts and images load from disk.
const ORIGIN = "http://wcag-lens-files.local";

export type FileFinding = Omit<Finding, "nodes"> & {
  nodes: {
    line: number | null;
    column: number | null;
    target: string[];
    html: string;
  }[];
};
export type FileResult = {
  file: string;
  violations: FileFinding[];
  manualChecks: number;
};

type Node = {
  tagName?: string;
  childNodes?: Node[];
  content?: Node;
  sourceCodeLocation?: {
    startTag?: { startLine: number; startCol: number; startOffset: number };
  };
};

/** Adds data-wcag-lens-loc="line:col" to every start tag written in the source. */
export function markSource(html: string): string {
  const out = new MagicString(html);
  const walk = (n: Node) => {
    const tag = n.sourceCodeLocation?.startTag;
    if (n.tagName && tag) {
      out.appendLeft(
        tag.startOffset + 1 + n.tagName.length,
        ` ${LOC_ATTR}="${tag.startLine}:${tag.startCol}"`,
      );
    }
    n.childNodes?.forEach(walk);
    if (n.content) walk(n.content);
  };
  walk(parse(html, { sourceCodeLocationInfo: true }) as Node);
  return out.toString();
}

const unmark = (html: string) =>
  html.replace(new RegExp(` ${LOC_ATTR}="\\d+:\\d+"`, "g"), "");

/**
 * Where a requested path lives: under the root, else (for "/site.css" in public/blog/post.html,
 * whose web root is public/) in the page's folder or the nearest folder above it.
 */
function findAsset(root: string, file: string, path: string): string | null {
  const tryPath = (p: string) => {
    try {
      const abs = insideRoot(root, p);
      return existsSync(abs) ? abs : null;
    } catch {
      return null;
    }
  };
  const direct = tryPath(path);
  if (direct) return direct;
  for (let dir = dirname(file); dir !== "."; dir = dirname(dir)) {
    const found = tryPath(join(dir, path));
    if (found) return found;
  }
  return null;
}

/** Serves files under root at ORIGIN; the scanned HTML file gets location markers. */
async function serveRoot(page: Page, root: string, file: string) {
  await page.route(`${ORIGIN}/**`, async (route) => {
    const path = decodeURIComponent(
      new URL(route.request().url()).pathname,
    ).slice(1);
    let abs: string;
    try {
      abs = insideRoot(root, path);
    } catch {
      return route.fulfill({ status: 403 });
    }
    if (path === file) {
      // A throw here would be unhandled inside Playwright and crash the server: answer 404 instead.
      const body = await readFile(abs, "utf8").catch(() => null);
      if (body === null) return route.fulfill({ status: 404 });
      return route.fulfill({ contentType: "text/html", body: markSource(body) });
    }
    const asset = findAsset(root, file, path);
    if (!asset) return route.fulfill({ status: 404 });
    return route
      .fulfill({ path: asset })
      .catch(() => route.fulfill({ status: 404 }));
  });
}

/** Loads one HTML file into the browser from disk and scans it with axe, with source lines. */
export async function scanHtmlFile(
  page: Page,
  root: string,
  file: string,
  standard: Standard,
): Promise<FileResult> {
  await serveRoot(page, root, file);
  const res = await page.goto(`${ORIGIN}/${file.split("/").map(encodeURIComponent).join("/")}`, {
    waitUntil: "load",
  });
  // Never scan an error page: it would look like a clean file.
  if (!res?.ok()) throw new Error(`Could not load ${file} (HTTP ${res?.status()})`);
  const r = await scanRendered(page, standard);

  const withLoc = async (f: Finding): Promise<FileFinding> => ({
    ...f,
    nodes: await Promise.all(
      f.nodes.map(async (n) => {
        // Elements inside iframes or shadow roots have multi-part targets; no source line for them.
        const loc =
          n.target.length === 1
            ? await page.evaluate(
                ([sel, attr]) =>
                  document.querySelector(sel)?.getAttribute(attr) ?? null,
                [n.target[0], LOC_ATTR] as const,
              )
            : null;
        const [line, column] = loc ? loc.split(":").map(Number) : [null, null];
        return { line, column, target: n.target, html: unmark(n.html) };
      }),
    ),
  });

  return {
    file,
    violations: await Promise.all(r.violations.map(withLoc)),
    manualChecks: r.manualChecks.length,
  };
}
