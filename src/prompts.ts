import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadConfig } from "./config/index.js";
import {
  criteriaIn,
  LEVELS,
  VERSIONS,
  type Standard,
} from "./standards/index.js";

const user = (text: string) => ({
  messages: [
    { role: "user" as const, content: { type: "text" as const, text } },
  ],
});

async function standardFrom(
  version?: string,
  level?: string,
): Promise<Standard> {
  const config = await loadConfig();
  return {
    version: (version ?? config.standard.version) as Standard["version"],
    level: (level ?? config.standard.level) as Standard["level"],
  };
}

const scanStep = (scope: string | undefined, std: Standard) =>
  scope && /^https?:\/\//.test(scope)
    ? `Call scan_page with url "${scope}" and standard ${JSON.stringify(std)}. If it reports signedOut, call open_session, ask me to sign in, then scan again.`
    : `Call scan_files with ${scope ? `paths ${JSON.stringify(scope.split(",").map((s) => s.trim()))}` : "no paths (the whole codebase)"} and standard ${JSON.stringify(std)}.`;

export function registerPrompts(server: McpServer) {
  server.registerPrompt(
    "audit",
    {
      description:
        "Accessibility audit of files, a folder, the codebase or a URL against a WCAG version and level, ending with the manual checks",
      argsSchema: {
        scope: z
          .string()
          .optional()
          .describe(
            "A URL, or comma-separated files/folders/globs; empty means the whole codebase",
          ),
        version: z.enum(VERSIONS).optional(),
        level: z.enum(LEVELS).optional(),
      },
    },
    async ({ scope, version, level }) => {
      const std = await standardFrom(version, level);
      const manual = criteriaIn(std.version, std.level).filter(
        (c) => !c.automated,
      );
      return user(
        [
          `Audit this project's accessibility against WCAG ${std.version} level ${std.level}.`,
          `1. ${scanStep(scope, std)}`,
          "2. Call suggest_fix with the scanId. Group the results into code-only fixes and visible CSS changes that need design sign-off.",
          "3. Report: the number of violations by WCAG criterion, the worst problems first, and for each the file and line or page element.",
          `4. End with this manual-check list: automated rules cannot test these ${manual.length} criteria, so a person must:`,
          ...manual.map((c) => `   - ${c.id} ${c.title} (${c.level})`),
          "Say plainly that a clean automated scan is not WCAG conformance. Do not change any file.",
        ].join("\n"),
      );
    },
  );

  server.registerPrompt(
    "fix",
    {
      description:
        "Scan source files, show the numbered fixes with diffs, and apply only the ones the user approves",
      argsSchema: {
        paths: z
          .string()
          .optional()
          .describe(
            "Comma-separated files/folders/globs; empty means the whole codebase",
          ),
        version: z.enum(VERSIONS).optional(),
        level: z.enum(LEVELS).optional(),
      },
    },
    async ({ paths, version, level }) => {
      const std = await standardFrom(version, level);
      return user(
        [
          `Fix accessibility problems in this project's source against WCAG ${std.version} level ${std.level}.`,
          `1. ${scanStep(paths, std)}`,
          "2. Call review_fixes with the scanId. Where a fix needs text (needsText), propose wording that fits the element and pass it in texts by fix number, then call review_fixes again so the diffs show the real text.",
          "3. Show me every numbered fix with its diff, and list the notFixable items with their reasons.",
          '4. STOP and wait for my answer. Do not call apply_fixes until I reply with the numbers I approve (or "all") and any wording changes.',
          "5. Call apply_fixes with exactly the numbers I approved and my wording changes as overrides.",
          "6. Report fixed and stillFailing, and the command to undo.",
        ].join("\n"),
      );
    },
  );
}
