import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadConfig, StandardSchema } from "../config/index.js";
import { resolveFiles } from "../config/scope.js";
import { getPage } from "../browser/session.js";
import { scanHtmlFile, type FileResult } from "../analyzers/static/html.js";
import { scanJsxFiles } from "../analyzers/static/jsx.js";
import { saveScan } from "../scans/store.js";

const HTML = /\.html?$/i;
const JSX = /\.[jt]sx$/i;

export function registerScanFiles(server: McpServer) {
  server.registerTool(
    "scan_files",
    {
      description:
        "Static scan of source files: one file, a folder, globs or (no paths) the whole codebase, against the chosen WCAG version and level.Supports HTML, JSX and TSX.",
      inputSchema: {
        paths: z
          .array(z.string())
          .optional()
          .describe(
            "Files, folders or globs relative to the project root; empty means the config's scope.include",
          ),
        exclude: z
          .array(z.string())
          .optional()
          .describe("Extra globs to skip, added to the config's scope.exclude"),
        standard: StandardSchema.optional(),
      },
    },
    async ({ paths = [], exclude = [], standard }) => {
      const config = await loadConfig();
      const std = standard ?? config.standard;
      const files = await resolveFiles(
        config.root,
        paths,
        config.scope.include,
        [...config.scope.exclude, ...exclude],
      );

      const results: FileResult[] = [];
      for (const file of files.filter((f) => HTML.test(f))) {
        const page = await getPage();
        try {
          results.push(await scanHtmlFile(page, config.root, file, std));
        } finally {
          await page.close();
        }
      }
      const jsx = await scanJsxFiles(
        config.root,
        files.filter((f) => JSX.test(f)),
        std,
      );
      results.push(...jsx.results);

      const result = {
        kind: "static",
        root: config.root,
        standard: std,
        scanned: results.length,
        violationCount: results.reduce(
          (n, f) => n + f.violations.reduce((m, v) => m + v.nodes.length, 0),
          0,
        ),
        files: results.filter((f) => f.violations.length),
        errors: jsx.errors,
        skipped: files.filter((f) => !HTML.test(f) && !JSX.test(f)),
      };
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              { scanId: await saveScan(config.root, result), ...result },
              null,
              2,
            ),
          },
        ],
      };
    },
  );
}
