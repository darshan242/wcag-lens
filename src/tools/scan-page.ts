import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadConfig, StandardSchema } from "../config/index.js";
import { saveScan } from "../scans/store.js";
import { getPage } from "../browser/session.js";
import { scanRendered } from "../analyzers/rendered.js";

export function registerScanPage(server: McpServer) {
  server.registerTool(
    "scan_page",
    {
      description:
        "Rendered scan of one URL or app route against the chosen WCAG version and level (default from a11y.config.json, else 2.2 AA)",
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
      config.assertAllowedHost(url);
      const std = standard ?? config.standard;

      const page = await getPage(config.auth?.profile);
      try {
        // "load", not "networkidle": pages that poll or send analytics never go quiet. waitFor covers late content.
        await page.goto(url, { waitUntil: "load" });
        // Checked after goto: only then does page.url() show where a redirect landed.
        const loginUrl = config.auth?.loginUrl;
        if (loginUrl && page.url().includes(loginUrl)) {
          const signedOut = {
            signedOut: true,
            url,
            landedOn: page.url(),
            next: "Call open_session and ask the user to sign in, then scan again.",
          };
          return {
            content: [{ type: "text", text: JSON.stringify(signedOut, null, 2) }],
            isError: true,
          };
        }
        // A redirect can leave the allowed hosts (e.g. to a single-sign-on provider): never scan that page.
        config.assertAllowedHost(page.url());
        const wait = waitFor ?? config.site.waitFor;
        if (wait) await page.waitForSelector(wait);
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
