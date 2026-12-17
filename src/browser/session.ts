import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "playwright";
import { homedir } from "node:os";
import { join } from "node:path";

// Sign-in profiles live in the user's home folder, never in the repo.
const profileDir = (profile: string) =>
  join(homedir(), ".a11y-mcp", "profiles", profile);

let browser: Browser | undefined;
const contexts = new Map<string, { ctx: BrowserContext; headed: boolean }>();

async function launchProfile(profile: string, headed: boolean) {
  if (!/^[\w-]+$/.test(profile))
    throw new Error(`Invalid profile name "${profile}"`);
  // One browser per profile folder: Chromium locks it, so close a running one first.
  await contexts.get(profile)?.ctx.close();
  const ctx = await chromium.launchPersistentContext(profileDir(profile), {
    headless: !headed,
  });
  ctx.on(
    "close",
    () => contexts.get(profile)?.ctx === ctx && contexts.delete(profile),
  );
  contexts.set(profile, { ctx, headed });
  return ctx;
}

/** A fresh page; with a profile, it reuses that profile's saved sign-in (and an open session's window). */
export async function getPage(profile?: string): Promise<Page> {
  if (!profile) {
    browser ??= await chromium.launch();
    return (await browser.newContext()).newPage();
  }
  const ctx =
    contexts.get(profile)?.ctx ?? (await launchProfile(profile, false));
  return ctx.newPage();
}

/**
 * Opens the profile's browser, visible by default, at `url` so the user can sign in by hand.
 * Cookies are saved in the profile folder, so later scans reuse the sign-in.
 */
export async function openSession(
  profile: string,
  url: string | undefined,
  headed = true,
) {
  const ctx = await launchProfile(profile, headed);
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  if (url) await page.goto(url);
  return {
    sessionId: profile,
    headed,
    profileDir: profileDir(profile),
    url: page.url(),
  };
}

export async function closeAll() {
  await Promise.all([...contexts.values()].map((c) => c.ctx.close()));
  contexts.clear();
  await browser?.close();
  browser = undefined;
}
