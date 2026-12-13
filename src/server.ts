#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

const server = new McpServer({ name: "a11y-mcp", version: "0.1.0" });

// Tools are registered here in later checkpoints.

await server.connect(new StdioServerTransport());
