import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadConfig } from "../config/index.js";
import { loadScan, savePlan } from "../scans/store.js";
import { buildPlan, type Plan } from "../fixes/plan.js";

export function registerReviewFixes(server: McpServer) {
  server.registerTool(
    "review_fixes",
    {
      description:
        "Turn a saved scan_files scan into a numbered list of code-only fixes, each with its exact diff, for the user to approve. Writes no source file. Show the list to the user and wait for their approval before calling apply_fixes.",
      inputSchema: {
        scanId: z.string().describe("scanId from scan_files"),
        texts: z
          .record(z.string(), z.string())
          .optional()
          .describe(
            'Proposed wording by fix number, e.g. {"2": "Company logo"}; shown in the diff so approving the item approves the text',
          ),
      },
    },
    async ({ scanId, texts }) => {
      const config = await loadConfig();
      const scan = await loadScan<
        Parameters<typeof buildPlan>[1] & { kind: string }
      >(config.root, scanId);
      if (scan.kind !== "static")
        throw new Error(
          "Only scan_files results can be fixed: rendered scans have no source location",
        );
      const plan: Plan = await buildPlan(config.root, scan, texts);
      const planId = await savePlan(config.root, plan);
      const { hashes, root, ...shown } = plan;
      const next = plan.items.length
        ? "Show these diffs to the user. Call apply_fixes only with the numbers they approve; items with needsText need their wording in overrides."
        : "Nothing can be fixed automatically; see notFixable.";
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ planId, ...shown, next }, null, 2),
          },
        ],
      };
    },
  );
}
