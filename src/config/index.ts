import { cosmiconfig } from "cosmiconfig";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import { VERSIONS, LEVELS, DEFAULT_STANDARD } from "../standards/index.js";

export const StandardSchema = z.object({
  version: z.enum(VERSIONS),
  level: z.enum(LEVELS),
});

const ConfigSchema = z.object({
  // Project folder, relative to this config file; lets projects/<name>/wcag-lens.config.json point at the app.
  root: z.string().optional(),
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
  ignore: z
    .array(z.object({ rule: z.string(), reason: z.string() }))
    .default([]),
});

export type Config = z.infer<typeof ConfigSchema> & {
  /** Project folder: the config's `root`, else the config's folder, else cwd. File scans stay inside it. */
  root: string;
  /** Rule ids from `ignore`; scans leave these out. */
  ignored: Set<string>;
  assertAllowedHost(url: string): void;
};

const explorer = cosmiconfig("wcag-lens", { searchPlaces: ["wcag-lens.config.json"] });

/**
 * Loads wcag-lens.config.json from $WCAG_LENS_CONFIG, else the nearest one above `from`.
 * No file found means server defaults: WCAG 2.2 AA, localhost only.
 */
export async function loadConfig(from = process.cwd()): Promise<Config> {
  const envPath = process.env.WCAG_LENS_CONFIG;
  const found = envPath
    ? await explorer.load(envPath)
    : await explorer.search(from);
  const parsed = ConfigSchema.safeParse(found?.config ?? {});
  if (!parsed.success)
    throw new Error(
      `Invalid ${found?.filepath ?? "config"}:\n${z.prettifyError(parsed.error)}`,
    );
  const cfg = parsed.data;
  const root = found ? resolve(dirname(found.filepath), cfg.root ?? ".") : from;
  return {
    ...cfg,
    root,
    ignored: new Set(cfg.ignore.map((i) => i.rule)),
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
