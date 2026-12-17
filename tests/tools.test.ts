import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer, type Server } from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerScanPage } from "../src/tools/scan-page.js";
import { closeAll } from "../src/browser/session.js";

// Tests the tool code itself, through a real MCP client: the layer where the signed-out check lives.
const client = new Client({ name: "test", version: "1" });
const env = { HOME: process.env.HOME, A11Y_MCP_CONFIG: process.env.A11Y_MCP_CONFIG };
let site: Server;
let base: string;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "a11y-tools-"));
  writeFileSync(join(dir, "a11y.config.json"), JSON.stringify({ auth: { profile: "tools-test", loginUrl: "/login" } }));
  process.env.A11Y_MCP_CONFIG = join(dir, "a11y.config.json");
  process.env.HOME = dir; // keep the test profile out of the real home folder

  site = createServer((req, res) => {
    if (req.url === "/app") return res.writeHead(302, { Location: "/login" }).end();
    res.writeHead(200, { "content-type": "text/html" }).end('<!doctype html><html lang="en"><title>Sign in</title><main><h1>Sign in</h1></main></html>');
  });
  await new Promise<void>((r) => site.listen(0, "localhost", r));
  base = `http://localhost:${(site.address() as { port: number }).port}`;

  const server = new McpServer({ name: "a11y-mcp", version: "test" });
  registerScanPage(server);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
});

afterAll(async () => {
  await client.close();
  await closeAll();
  site.close();
  process.env.HOME = env.HOME;
  if (env.A11Y_MCP_CONFIG === undefined) delete process.env.A11Y_MCP_CONFIG;
  else process.env.A11Y_MCP_CONFIG = env.A11Y_MCP_CONFIG;
});

describe("scan_page tool", () => {
  it("reports signedOut when the page redirects to the login URL, and saves no scan", async () => {
    const r = await client.callTool({ name: "scan_page", arguments: { url: `${base}/app` } });
    const body = JSON.parse((r.content as { text: string }[])[0].text);
    expect(r.isError).toBe(true);
    expect(body).toMatchObject({ signedOut: true, landedOn: `${base}/login` });
    expect(body.scanId).toBeUndefined();
  }, 30_000);
});
