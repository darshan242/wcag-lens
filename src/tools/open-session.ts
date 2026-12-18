import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadConfig } from "../config/index.js";
import { openSession } from "../browser/session.js";

export function registerOpenSession(server: McpServer) {
  server.registerTool(
    "open_session",
    {
      description:
        "Open a browser window with a saved sign-in profile so the user can sign in by hand. After the user says they are signed in, scan_page reuses the sign-in. Never ask the user for passwords.",
      inputSchema: {
        profile: z
          .string()
          .optional()
          .describe(
            "Profile name (letters, digits, - and _); default auth.profile from the config",
          ),
        url: z
          .url()
          .optional()
          .describe(
            "Page to open, usually the site's sign-in page; its host must be in site.allowedHosts",
          ),
        headed: z
          .boolean()
          .optional()
          .describe(
            "Show the window (default true); false only to check a saved sign-in",
          ),
      },
    },
    async ({ profile, url, headed }) => {
      const config = await loadConfig();
      const name = profile ?? config.auth?.profile;
      if (!name)
        throw new Error(
          "Give a profile name, or set auth.profile in wcag-lens.config.json",
        );
      if (url) config.assertAllowedHost(url);
      const session = await openSession(name, url, headed ?? true);
      const next = session.headed
        ? "Ask the user to sign in in the browser window that opened, then tell you when done. Leave the window open; scans reuse it."
        : "Browser opened hidden with the saved profile.";
      return {
        content: [
          { type: "text", text: JSON.stringify({ ...session, next }, null, 2) },
        ],
      };
    },
  );
}
