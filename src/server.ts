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

const server = new McpServer({ name: "a11y-mcp", version: "0.1.0" });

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
