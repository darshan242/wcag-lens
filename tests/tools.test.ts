import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer, type Server } from "node:http";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerScanPage } from "../src/tools/scan-page.js";
import { registerScanFiles } from "../src/tools/scan-files.js";
import { registerCheckContrast } from "../src/tools/check-contrast.js";
import { closeAll } from "../src/browser/session.js";

// Tests the tool code itself, through a real MCP client: the layer where the signed-out check lives.
const client = new Client({ name: "test", version: "1" });
const env = { HOME: process.env.HOME, WCAG_LENS_CONFIG: process.env.WCAG_LENS_CONFIG };
let site: Server;
let base: string;
let port: number;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "a11y-tools-"));
  // The project lives in app/, next to the config: tests the config's root setting.
  mkdirSync(join(dir, "app"));
  writeFileSync(
    join(dir, "app", "index.html"),
    '<!doctype html><html lang="en"><head><title>App</title></head><body><main><h1>App</h1><img src="a.png"><p style="color:#999">Grey</p></main></body></html>',
  );
  writeFileSync(
    join(dir, "wcag-lens.config.json"),
    JSON.stringify({
      root: "app",
      auth: { profile: "tools-test", loginUrl: "/login" },
      ignore: [{ rule: "color-contrast", reason: "design review pending" }],
    }),
  );
  process.env.WCAG_LENS_CONFIG = join(dir, "wcag-lens.config.json");
  process.env.HOME = dir; // keep the test profile out of the real home folder

  site = createServer((req, res) => {
    if (req.url === "/app") return res.writeHead(302, { Location: "/login" }).end();
    if (req.url === "/away") return res.writeHead(302, { Location: `http://127.0.0.2:${port}/elsewhere` }).end();
    if (req.url === "/poll") {
      // Polls forever, so the network never goes idle.
      const html = '<!doctype html><html lang="en"><title>Live</title><main><h1>Live</h1></main><script>setInterval(() => fetch("/ping"), 200)</script></html>';
      return res.writeHead(200, { "content-type": "text/html" }).end(html);
    }
    res.writeHead(200, { "content-type": "text/html" }).end('<!doctype html><html lang="en"><title>Sign in</title><main><h1>Sign in</h1></main></html>');
  });
  // All interfaces, so 127.0.0.2 (a host that is not allowed) reaches it too.
  await new Promise<void>((r) => site.listen(0, "0.0.0.0", r));
  port = (site.address() as { port: number }).port;
  base = `http://localhost:${port}`;

  const server = new McpServer({ name: "wcag-lens", version: "test" });
  registerScanPage(server);
  registerScanFiles(server);
  registerCheckContrast(server);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
});

afterAll(async () => {
  await client.close();
  await closeAll();
  site.close();
  process.env.HOME = env.HOME;
  if (env.WCAG_LENS_CONFIG === undefined) delete process.env.WCAG_LENS_CONFIG;
  else process.env.WCAG_LENS_CONFIG = env.WCAG_LENS_CONFIG;
});

describe("scan_page tool", () => {
  it("reports signedOut when the page redirects to the login URL, and saves no scan", async () => {
    const r = await client.callTool({ name: "scan_page", arguments: { url: `${base}/app` } });
    const body = JSON.parse((r.content as { text: string }[])[0].text);
    expect(r.isError).toBe(true);
    expect(body).toMatchObject({ signedOut: true, landedOn: `${base}/login` });
    expect(body.scanId).toBeUndefined();
  }, 30_000);

  it("scans pages whose network never goes quiet", async () => {
    const r = await client.callTool({ name: "scan_page", arguments: { url: `${base}/poll` } });
    expect(r.isError).toBeFalsy();
  }, 15_000);

  it("refuses a page that a redirect moved to a host that is not allowed", async () => {
    const r = await client.callTool({ name: "scan_page", arguments: { url: `${base}/away` } });
    expect(r.isError).toBe(true);
    expect((r.content as { text: string }[])[0].text).toMatch(/127\.0\.0\.2" is not in site.allowedHosts/);
  }, 30_000);
});

describe("scan_files tool", () => {
  it("scans the config's root, leaves out ignored rules and returns a scanId", async () => {
    const r = await client.callTool({ name: "scan_files", arguments: {} });
    const body = JSON.parse((r.content as { text: string }[])[0].text);
    expect(body.scanId).toMatch(/^\d{8}-\d{6}-[0-9a-f]{6}$/);
    expect(body.root).toMatch(/[\\/]app$/);
    const ids = body.files.flatMap((f: { violations: { id: string }[] }) => f.violations.map((v) => v.id));
    expect(ids).toContain("image-alt");
    expect(ids).not.toContain("color-contrast");
  }, 30_000);
});

describe("check_contrast tool", () => {
  it("reports signedOut instead of measuring the login page", async () => {
    const r = await client.callTool({ name: "check_contrast", arguments: { url: `${base}/app`, selector: "h1" } });
    expect(r.isError).toBe(true);
    expect(JSON.parse((r.content as { text: string }[])[0].text)).toMatchObject({ signedOut: true });
  }, 30_000);
});
