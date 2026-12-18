import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openSession, getPage, closeAll } from "../src/browser/session.js";

const realHome = process.env.HOME;
let home: string;

// Profiles go to $HOME/.wcag-lens/profiles; point HOME at a temp folder so tests never touch the real one.
beforeAll(() => {
  home = mkdtempSync(join(tmpdir(), "a11y-home-"));
  process.env.HOME = home;
});
afterAll(async () => {
  await closeAll();
  process.env.HOME = realHome;
});

describe("sign-in sessions", () => {
  it("rejects profile names that could be paths", async () => {
    await expect(openSession("../evil", undefined, false)).rejects.toThrow(
      /Invalid profile name/,
    );
  });

  it("stores the profile in the home folder and shares its cookies with scans", async () => {
    const s = await openSession("test-profile", undefined, false);
    expect(s.profileDir).toBe(
      join(home, ".wcag-lens", "profiles", "test-profile"),
    );
    expect(existsSync(s.profileDir)).toBe(true);

    // A sign-in made in the session window is a cookie in the profile...
    const page = await getPage("test-profile");
    const expires = Math.floor(Date.now() / 1000) + 3600; // Chromium drops cookies without an expiry on close
    await page
      .context()
      .addCookies([
        { name: "sid", value: "1", url: "http://localhost/", expires },
      ]);
    await page.close();

    // ...which survives closing the browser, because it is saved on disk.
    await closeAll();
    const later = await getPage("test-profile");
    expect(
      (await later.context().cookies("http://localhost/")).map((c) => c.name),
    ).toContain("sid");
  }, 30_000);

  it("closes each page's context and shares one browser between parallel calls", async () => {
    await closeAll();
    const [a, b] = await Promise.all([getPage(), getPage()]);
    const browser = a.context().browser()!;
    expect(b.context().browser()).toBe(browser);
    await a.close();
    await b.close();
    await new Promise((r) => setTimeout(r, 100)); // context.close() runs after the page's close event
    expect(browser.contexts()).toHaveLength(0);
  }, 30_000);

  it("waits for a running profile scan before reopening the profile's browser", async () => {
    await closeAll();
    const scan = await getPage("wait-profile");
    await scan.setContent("<main><h1>Scanning</h1></main>");
    let opened = false;
    const open = openSession("wait-profile", undefined, false).then((s) => ((opened = true), s));

    await new Promise((r) => setTimeout(r, 500));
    expect(opened).toBe(false); // still waiting for the scan
    expect(await scan.textContent("h1")).toBe("Scanning"); // and the scan's page still works

    await scan.close(); // the scan finishes
    await open;
    expect(opened).toBe(true);
  }, 30_000);
});
