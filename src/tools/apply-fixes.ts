import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadConfig } from "../config/index.js";
import { loadPlan } from "../scans/store.js";
import { applyPlan, type Plan } from "../fixes/plan.js";
import { scanSourceFiles } from "../analyzers/static/index.js";

export function registerApplyFixes(server: McpServer) {
  server.registerTool(
    "apply_fixes",
    {
      description:
        "Apply only the fixes the user approved from a review_fixes plan, then rescan the changed files. Refuses, writing nothing, if a file changed since the review, lies outside the project, or has uncommitted git changes.",
      inputSchema: {
        planId: z.string().describe("planId from review_fixes"),
        approve: z
          .union([z.array(z.number().int().positive()), z.literal("all")])
          .describe('Fix numbers the user approved, or "all"'),
        overrides: z
          .record(z.string(), z.string())
          .optional()
          .describe(
            'Wording by fix number, replacing the reviewed text, e.g. {"2": "Company logo"}',
          ),
      },
    },
    async ({ planId, approve, overrides }) => {
      const config = await loadConfig();
      const plan = await loadPlan<Plan>(config.root, planId);
      if (plan.root !== config.root)
        throw new Error(
          `Plan ${planId} was made for ${plan.root}, not ${config.root}`,
        );
      const { applied, files } = await applyPlan(plan, approve, overrides);

      // Rescan the touched files; a fix worked if its rule no longer fires on that line.
      const { results } = await scanSourceFiles(
        config.root,
        files,
        plan.standard,
      );
      const stillFails = (i: (typeof applied)[number]) =>
        results.some(
          (r) =>
            r.file === i.file &&
            r.violations.some(
              (v) =>
                v.id === i.ruleId && v.nodes.some((n) => n.line === i.line),
            ),
        );
      const summary = (i: (typeof applied)[number]) => ({
        number: i.number,
        ruleId: i.ruleId,
        where: `${i.file}:${i.line}`,
        [i.attr]: i.value,
      });
      const result = {
        planId,
        changedFiles: files,
        fixed: applied.filter((i) => !stillFails(i)).map(summary),
        stillFailing: applied.filter(stillFails).map(summary),
        undo: `git checkout -- ${files.join(" ")}`,
      };
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      };
    },
  );
}
