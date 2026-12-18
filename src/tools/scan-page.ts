import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadConfig, StandardSchema } from "../config/index.js";
import { saveScan } from "../scans/store.js";
import { visit } from "../browser/visit.js";
import { scanRendered } from "../analyzers/rendered.js";

export function registerScanPage(server: McpServer) {
  server.registerTool(
    "scan_page",
    {
      description:
        "Rendered scan of one URL or app route against the chosen WCAG version and level (default from wcag-lens.config.json, else 2.2 AA)",
      inputSchema: {
        url: z
          .url()
          .describe("Page to scan; its host must be in site.allowedHosts"),
        waitFor: z
          .string()
          .optional()
          .describe("CSS selector to wait for before scanning"),
        scope: z
          .string()
          .optional()
          .describe("CSS selector; scan only inside it"),
        standard: StandardSchema.optional(),
      },
    },
    async ({ url, waitFor, scope, standard }) => {
      const config = await loadConfig();
      const std = standard ?? config.standard;

      const { page, signedOut } = await visit(config, url, waitFor);
      try {
        if (signedOut)
          return {
            content: [{ type: "text", text: JSON.stringify(signedOut, null, 2) }],
            isError: true,
          };
        const scan = await scanRendered(page, std, scope);
        const result = { ...scan, violations: scan.violations.filter((v) => !config.ignored.has(v.id)) };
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
      } finally {
        await page.close();
      }
    },
  );
}
