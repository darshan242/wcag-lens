import { cosmiconfig } from "cosmiconfig";
import { z } from "zod";
import { VERSIONS, LEVELS, DEFAULT_STANDARD } from "../standards/index.js";

export const StandardSchema = z.object({
  version: z.enum(VERSIONS),
  level: z.enum(LEVELS),
});

const ConfigSchema = z.object({
  standard: StandardSchema.default(DEFAULT_STANDARD),
  scope: z
    .object({
      include: z.array(z.string()).default(["**/*.{html,htm,jsx,tsx}"]),
      exclude: z
        .array(z.string())
        .default(["**/node_modules/**", "**/dist/**"]),
    })
    .prefault({}),
  site: z
    .object({
      allowedHosts: z.array(z.string()).default(["localhost"]),
      routes: z.array(z.string()).default([]),
      waitFor: z.string().optional(),
    })
    .prefault({}),
  auth: z
    .object({
      profile: z.string(),
      // Text in the URL of the sign-in page, e.g. "/login"; a scan redirected there reports signedOut.
      loginUrl: z.string().optional(),
    })
    .optional(),
  adapters: z.array(z.string()).default([]),
  ignore: z
    .array(z.object({ rule: z.string(), reason: z.string() }))
    .default([]),
});

export type Config = z.infer<typeof ConfigSchema> & {
  /** Folder the config was found in (or cwd); file scans stay inside it. */
  root: string;
  assertAllowedHost(url: string): void;
};

const explorer = cosmiconfig("a11y", { searchPlaces: ["a11y.config.json"] });

/**
 * Loads a11y.config.json from $A11Y_MCP_CONFIG, else the nearest one above `from`.
 * No file found means server defaults: WCAG 2.2 AA, localhost only.
 */
export async function loadConfig(from = process.cwd()): Promise<Config> {
  const envPath = process.env.A11Y_MCP_CONFIG;
  const found = envPath
    ? await explorer.load(envPath)
    : await explorer.search(from);
  const parsed = ConfigSchema.safeParse(found?.config ?? {});
  if (!parsed.success)
    throw new Error(
      `Invalid ${found?.filepath ?? "config"}:\n${z.prettifyError(parsed.error)}`,
    );
  const cfg = parsed.data;
  const root = found ? found.filepath.replace(/[\\/][^\\/]+$/, "") : from;
  return {
    ...cfg,
    root,
    assertAllowedHost(url: string) {
      const host = new URL(url).hostname;
      const ok = host === "127.0.0.1" || cfg.site.allowedHosts.includes(host);
      if (!ok)
        throw new Error(
          `Host "${host}" is not in site.allowedHosts (${cfg.site.allowedHosts.join(", ")})`,
        );
    },
  };
}
