#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerListStandards } from "./tools/list-standards.js";
import { registerScanPage } from "./tools/scan-page.js";
import { registerScanFiles } from "./tools/scan-files.js";
import { registerCheckContrast } from "./tools/check-contrast.js";
import { registerExplainRule } from "./tools/explain-rule.js";
import { registerOpenSession } from "./tools/open-session.js";
import { registerSuggestFix } from "./tools/suggest-fix.js";
import { registerReviewFixes } from "./tools/review-fixes.js";
import { registerApplyFixes } from "./tools/apply-fixes.js";
import { registerPrompts } from "./prompts.js";
import { closeAll } from "./browser/session.js";

const server = new McpServer({ name: "wcag-lens", version: "0.1.0" });

registerListStandards(server);
registerScanPage(server);
registerScanFiles(server);
registerCheckContrast(server);
registerExplainRule(server);
registerOpenSession(server);
registerSuggestFix(server);
registerReviewFixes(server);
registerApplyFixes(server);
registerPrompts(server);

await server.connect(new StdioServerTransport());

// An open browser keeps Node alive: without this, every client restart leaves a server and Chromium behind.
const shutdown = () => void closeAll().finally(() => process.exit(0));
process.stdin.on("close", shutdown);
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
