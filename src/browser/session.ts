import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "playwright";
import { homedir } from "node:os";
import { join } from "node:path";

// Sign-in profiles live in the user's home folder, never in the repo.
const PROFILES_DIR = join(homedir(), ".a11y-mcp", "profiles");

let browser: Browser | undefined;
const contexts = new Map<string, BrowserContext>();

/** A fresh page; with a profile, it reuses that profile's saved sign-in. */
export async function getPage(profile?: string): Promise<Page> {
  if (!profile) {
    browser ??= await chromium.launch();
    return (await browser.newContext()).newPage();
  }
  if (!/^[\w-]+$/.test(profile))
    throw new Error(`Invalid profile name "${profile}"`);
  let ctx = contexts.get(profile);
  if (!ctx) {
    ctx = await chromium.launchPersistentContext(join(PROFILES_DIR, profile), {
      headless: true,
    });
    contexts.set(profile, ctx);
  }
  return ctx.newPage();
}

export async function closeAll() {
  await Promise.all([...contexts.values()].map((c) => c.close()));
  contexts.clear();
  await browser?.close();
  browser = undefined;
}
