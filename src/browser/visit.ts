import type { Page } from "playwright";
import type { Config } from "../config/index.js";
import { getPage } from "./session.js";

export type SignedOut = { signedOut: true; url: string; landedOn: string; next: string };

/**
 * Opens `url` with the config's sign-in profile, ready to scan: allowed hosts checked before and
 * after redirects, signed-out detected, waitFor awaited. The caller closes the page.
 */
export async function visit(
  config: Config,
  url: string,
  waitFor?: string,
): Promise<{ page: Page; signedOut?: SignedOut }> {
  config.assertAllowedHost(url);
  const page = await getPage(config.auth?.profile);
  try {
    // "load", not "networkidle": pages that poll or send analytics never go quiet. waitFor covers late content.
    await page.goto(url, { waitUntil: "load" });
    // Checked after goto: only then does page.url() show where a redirect landed.
    const loginUrl = config.auth?.loginUrl;
    if (loginUrl && page.url().includes(loginUrl)) {
      const next = "Call open_session and ask the user to sign in, then try again.";
      return { page, signedOut: { signedOut: true, url, landedOn: page.url(), next } };
    }
    // A redirect can leave the allowed hosts (e.g. to a single-sign-on provider): never scan that page.
    config.assertAllowedHost(page.url());
    const wait = waitFor ?? config.site.waitFor;
    if (wait) await page.waitForSelector(wait);
    return { page };
  } catch (e) {
    await page.close();
    throw e;
  }
}
