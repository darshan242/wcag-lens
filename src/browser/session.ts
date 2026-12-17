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

// Promises, not results: two tool calls at once must share one launch, not start two browsers.
let browser: Promise<Browser> | undefined;
const contexts = new Map<string, Promise<BrowserContext>>();

async function launchProfile(
  profile: string,
  headed: boolean,
): Promise<BrowserContext> {
  if (!/^[\w-]+$/.test(profile))
    throw new Error(`Invalid profile name "${profile}"`);
  const previous = contexts.get(profile);
  const launching = (async () => {
    // One browser per profile folder: Chromium locks it, so close a running one first.
    await (await previous?.catch(() => undefined))?.close();
    const ctx = await chromium.launchPersistentContext(profileDir(profile), {
      headless: !headed,
    });
    ctx.on(
      "close",
      () => contexts.get(profile) === launching && contexts.delete(profile),
    );
    return ctx;
  })();
  contexts.set(profile, launching);
  launching.catch(
    () => contexts.get(profile) === launching && contexts.delete(profile),
  );
  return launching;
}

/** A fresh page; with a profile, it reuses that profile's saved sign-in (and an open session's window). */
export async function getPage(profile?: string): Promise<Page> {
  if (!profile) {
    browser ??= chromium.launch().catch((e) => {
      browser = undefined; // let the next call retry
      throw e;
    });
    const ctx = await (await browser).newContext();
    const page = await ctx.newPage();
    // Closing a page does not close its context; without this, every scan leaks one.
    page.once("close", () => ctx.close().catch(() => undefined)); // may already be closed by closeAll()
    return page;
  }
  const ctx = await (contexts.get(profile) ?? launchProfile(profile, false));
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
  const open = [...contexts.values()];
  contexts.clear();
  await Promise.all(
    open.map((c) => c.then((ctx) => ctx.close()).catch(() => undefined)),
  );
  const b = browser;
  browser = undefined;
  await (await b?.catch(() => undefined))?.close();
}
