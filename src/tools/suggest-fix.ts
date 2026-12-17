import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadConfig } from "../config/index.js";
import { loadScan } from "../scans/store.js";
import { flatten, suggest } from "../fixes/suggest.js";

export function registerSuggestFix(server: McpServer) {
  server.registerTool(
    "suggest_fix",
    {
      description:
        "Classify violations from a saved scan as code-only or visible CSS and propose the smallest fix for each. Writes nothing; use review_fixes to apply.",
      inputSchema: {
        scanId: z
          .string()
          .describe("scanId returned by scan_page or scan_files"),
        number: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("One violation by its number; omit for all"),
      },
    },
    async ({ scanId, number }) => {
      const config = await loadConfig();
      const items = flatten(await loadScan(config.root, scanId));
      const picked =
        number === undefined ? items : items.filter((i) => i.number === number);
      if (!picked.length)
        throw new Error(
          `Scan ${scanId} has no violation number ${number} (it has ${items.length})`,
        );
      const fixes = picked.map((i) => suggest(i));
      const summary = {
        scanId,
        total: fixes.length,
        codeOnly: fixes.filter((f) => f.type === "code-only").length,
        visibleCss: fixes.filter((f) => f.type === "visible-css").length,
        autoFixable: fixes.filter((f) => f.autoFixable).length,
      };
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ ...summary, fixes }, null, 2),
          },
        ],
      };
    },
  );
}
