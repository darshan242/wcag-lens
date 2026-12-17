import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadConfig } from "../config/index.js";
import { getPage } from "../browser/session.js";
import { contrastOfColors, contrastOnPage } from "../analyzers/contrast.js";

export function registerCheckContrast(server: McpServer) {
  server.registerTool(
    "check_contrast",
    {
      description:
        "Measure text contrast against WCAG AA (4.5:1, large 3:1) or AAA (7:1, large 4.5:1). Give fg + bg colours, or url + selector to measure real elements on a page.",
      inputSchema: {
        fg: z.string().optional().describe("Text colour, any CSS colour"),
        bg: z
          .string()
          .optional()
          .describe("Background colour, any opaque CSS colour"),
        large: z
          .boolean()
          .optional()
          .describe("Large text (18pt, or 14pt bold); colour mode only"),
        url: z
          .url()
          .optional()
          .describe("Page to measure; its host must be in site.allowedHosts"),
        selector: z
          .string()
          .optional()
          .describe("CSS selector of the text to measure on the page"),
        level: z
          .enum(["AA", "AAA"])
          .optional()
          .describe("Default: AAA if the config's level is AAA, else AA"),
      },
    },
    async ({ fg, bg, large, url, selector, level }) => {
      const config = await loadConfig();
      const lvl = level ?? (config.standard.level === "AAA" ? "AAA" : "AA");
      let result;
      if (fg && bg) {
        result = contrastOfColors(fg, bg, lvl, large);
      } else if (url && selector) {
        config.assertAllowedHost(url);
        const page = await getPage(config.auth?.profile);
        try {
          await page.goto(url, { waitUntil: "load" });
          config.assertAllowedHost(page.url()); // a redirect can leave the allowed hosts
          result = await contrastOnPage(page, selector, lvl);
        } finally {
          await page.close();
        }
      } else {
        throw new Error("Give fg and bg, or url and selector");
      }
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      };
    },
  );
}
