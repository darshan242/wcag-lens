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
  join(homedir(), ".wcag-lens", "profiles", profile);

// Promises, not results: two tool calls at once must share one launch, not start two browsers.
let browser: Promise<Browser> | undefined;
const contexts = new Map<string, Promise<BrowserContext>>();
// Pages that scans opened in each profile's browser; reopening it must not kill them.
const scanPages = new Map<string, Set<Page>>();
const SCAN_WAIT_MS = 60_000;

/** Resolves once the profile's running scans have closed their pages; throws after SCAN_WAIT_MS. */
async function scansFinished(profile: string) {
  const pages = [...(scanPages.get(profile) ?? [])];
  if (!pages.length) return;
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`A scan is still running with profile "${profile}"; try again when it finishes.`)),
      SCAN_WAIT_MS,
    );
  });
  try {
    await Promise.race([
      Promise.all(pages.map((p) => new Promise((r) => p.once("close", r)))),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function launchProfile(
  profile: string,
  headed: boolean,
): Promise<BrowserContext> {
  if (!/^[\w-]+$/.test(profile))
    throw new Error(`Invalid profile name "${profile}"`);
  const previous = contexts.get(profile);
  let closedPrevious = false;
  const launching = (async () => {
    // New scans wait for `launching`; scans already running get to finish first.
    await scansFinished(profile);
    // One browser per profile folder: Chromium locks it, so close a running one first.
    closedPrevious = true;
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
  launching.catch(() => {
    if (contexts.get(profile) !== launching) return;
    // Gave up before closing the old browser: it still works, so keep using it.
    if (previous && !closedPrevious) contexts.set(profile, previous);
    else contexts.delete(profile);
  });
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
  const page = await ctx.newPage();
  const pages = scanPages.get(profile) ?? new Set<Page>();
  scanPages.set(profile, pages.add(page));
  page.once("close", () => pages.delete(page));
  return page;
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
