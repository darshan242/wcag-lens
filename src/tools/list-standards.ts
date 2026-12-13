import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  VERSIONS,
  LEVELS,
  tagsFor,
  rulesFor,
  criteriaFor,
} from "../standards/index.js";

export function registerListStandards(server: McpServer) {
  server.registerTool(
    "list_standards",
    {
      description:
        "List supported WCAG versions and levels, with the axe tags, rule count and success criteria each combination checks automatically",
      inputSchema: {},
    },
    async () => {
      const combos = VERSIONS.flatMap((version) =>
        LEVELS.map((level) => ({
          version,
          level,
          tags: tagsFor(version, level),
          ruleCount: rulesFor(version, level).length,
          criteria: criteriaFor(version, level),
        })),
      );
      return {
        content: [{ type: "text", text: JSON.stringify(combos, null, 2) }],
      };
    },
  );
}
