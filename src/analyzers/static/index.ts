import { getPage } from "../../browser/session.js";
import type { Standard } from "../../standards/index.js";
import { scanHtmlFile, type FileResult } from "./html.js";
import { scanJsxFiles } from "./jsx.js";

export const HTML = /\.html?$/i;
export const JSX = /\.[jt]sx$/i;

/** Static scan of source files (relative to root): HTML in the browser, JSX/TSX with ESLint. */
export async function scanSourceFiles(
  root: string,
  files: string[],
  standard: Standard,
) {
  const results: FileResult[] = [];
  for (const file of files.filter((f) => HTML.test(f))) {
    const page = await getPage();
    try {
      results.push(await scanHtmlFile(page, root, file, standard));
    } finally {
      await page.close();
    }
  }
  const jsx = await scanJsxFiles(
    root,
    files.filter((f) => JSX.test(f)),
    standard,
  );
  results.push(...jsx.results);
  return { results, errors: jsx.errors };
}
