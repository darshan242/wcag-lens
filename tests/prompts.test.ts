import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerPrompts } from "../src/prompts.js";

const client = new Client({ name: "test", version: "1" });

beforeAll(async () => {
  const server = new McpServer({ name: "wcag-lens", version: "test" });
  registerPrompts(server);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
});
afterAll(() => client.close());

const text = async (name: string, args: Record<string, string>) => {
  const r = await client.getPrompt({ name, arguments: args });
  return (r.messages[0].content as { text: string }).text;
};

describe("prompts", () => {
  it("audit picks scan_page for a URL and ends with the manual checks for the level", async () => {
    const t = await text("audit", {
      scope: "http://localhost:3000/",
      version: "2.1",
      level: "AA",
    });
    expect(t).toContain('Call scan_page with url "http://localhost:3000/"');
    expect(t).toMatch(/1\.2\.4 Captions \(Live\) \(AA\)/);
    expect(t).not.toMatch(/Contrast \(Enhanced\)/); // AAA criterion, not asked for
  });

  it("audit picks scan_files for paths", async () => {
    expect(
      await text("audit", {
        scope: "src, pages/*.html",
        version: "2.2",
        level: "A",
      }),
    ).toContain('paths ["src","pages/*.html"]');
  });

  it("fix waits for the user's approval before apply_fixes", async () => {
    const t = await text("fix", { version: "2.2", level: "AA" });
    expect(t.indexOf("STOP and wait")).toBeGreaterThan(-1);
    expect(t.indexOf("STOP and wait")).toBeLessThan(
      t.indexOf("5. Call apply_fixes"),
    );
  });
});
