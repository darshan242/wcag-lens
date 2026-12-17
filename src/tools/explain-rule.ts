import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createRequire } from "node:module";
import type axeCore from "axe-core";
import jsxA11y from "eslint-plugin-jsx-a11y";
import { z } from "zod";
import {
  CRITERIA,
  LEVELS,
  VERSIONS,
  criteriaIn,
  inVersion,
  type Level,
  type Version,
} from "../standards/index.js";
import { RULES as JSX_RULES } from "../analyzers/static/jsx.js";

const axe = createRequire(import.meta.url)("axe-core") as typeof axeCore;

/** Plain-words explanation of an axe or jsx-a11y rule, with the criteria it tests in `version`. */
export function explainRule(ruleId: string, version: Version) {
  let summary: string, help: string, helpUrl: string, ids: string[];
  const jsxId = ruleId.replace(/^jsx-a11y\//, "");
  const axeRule = axe.getRules().find((r) => r.ruleId === ruleId);
  if (axeRule) {
    summary = axeRule.description;
    help = axeRule.help;
    helpUrl = axeRule.helpUrl;
    ids = axeRule.tags.flatMap(
      (t) => (/^wcag(\d)(\d)(\d+)$/.exec(t) ?? []).slice(1, 4).join(".") || [],
    );
  } else if (JSX_RULES[jsxId]) {
    summary = jsxA11y.rules[jsxId].meta.docs.description;
    help = summary;
    helpUrl = `https://github.com/jsx-eslint/eslint-plugin-jsx-a11y/blob/main/docs/rules/${jsxId}.md`;
    ids = [JSX_RULES[jsxId][1]];
  } else {
    throw new Error(
      `Unknown rule "${ruleId}". Use an axe rule id (e.g. image-alt) or jsx-a11y/<rule>.`,
    );
  }
  const criteria = CRITERIA.filter((c) => ids.includes(c.id)).map((c) => ({
    id: c.id,
    title: c.title,
    level: c.level,
    url: c.url,
    inVersion: inVersion(c, version),
  }));
  const note = !criteria.length
    ? "Best practice only: not a WCAG failure."
    : criteria.every((c) => !c.inVersion)
      ? `Not part of WCAG ${version}: its criteria were added later or removed.`
      : undefined;
  return {
    ruleId,
    version,
    summary,
    help,
    helpUrl,
    criteria,
    ...(note && { note }),
  };
}

export function registerExplainRule(server: McpServer) {
  server.registerTool(
    "explain_rule",
    {
      description:
        "Explain an axe or jsx-a11y rule in plain words: what it checks, the WCAG criteria it maps to, and a link",
      inputSchema: {
        ruleId: z
          .string()
          .describe(
            'Rule id from a scan, e.g. "image-alt" or "jsx-a11y/alt-text"',
          ),
        version: z
          .enum(VERSIONS)
          .optional()
          .describe("WCAG version; default 2.2"),
      },
    },
    async ({ ruleId, version }) => ({
      content: [
        {
          type: "text",
          text: JSON.stringify(explainRule(ruleId, version ?? "2.2"), null, 2),
        },
      ],
    }),
  );

  server.registerResource(
    "wcag-criteria",
    new ResourceTemplate("wcag://{version}/{level}", {
      list: async () => ({
        resources: VERSIONS.flatMap((v) =>
          LEVELS.map((l) => ({
            uri: `wcag://${v}/${l}`,
            name: `WCAG ${v} ${l} criteria`,
            mimeType: "application/json",
          })),
        ),
      }),
    }),
    {
      description:
        "Success criteria a WCAG version and level require, each marked if tested automatically",
      mimeType: "application/json",
    },
    async (uri, { version, level }) => {
      if (
        !VERSIONS.includes(version as Version) ||
        !LEVELS.includes(level as Level)
      )
        throw new Error(
          `Unknown standard ${uri.href}; use wcag://{2.0|2.1|2.2}/{A|AA|AAA}`,
        );
      const list = criteriaIn(version as Version, level as Level);
      const text = JSON.stringify(
        {
          version,
          level,
          total: list.length,
          automated: list.filter((c) => c.automated).length,
          criteria: list,
        },
        null,
        2,
      );
      return {
        contents: [{ uri: uri.href, mimeType: "application/json", text }],
      };
    },
  );
}
