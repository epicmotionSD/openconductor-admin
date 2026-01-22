#!/usr/bin/env node
// Load environment variables from .env FIRST (before any other imports)
import 'dotenv/config';

/**
 * OpenConductor Empire MCP Server
 * 
 * A comprehensive command center for managing the OpenConductor ecosystem:
 * 
 * PROJECTS:
 * - CLI: The npm for AI Agent Tools (@openconductor/cli)
 * - Telemetry: Backend infrastructure (api.openconductor.ai)
 * - SDK: MCP Server SDK (@openconductor/mcp-sdk)
 * 
 * INTEGRATIONS:
 * - Billing: Stripe MCP for Registry MRR & provisioning
 * - Backend: Supabase for Telemetry data & Edge Functions
 * - DevOps: Vercel for Next.js frontend deployments
 * - Code: GitHub for issues and monorepo management
 * - Safety: Sentry for SDK stability monitoring
 * 
 * @author Sonnier Ventures
 * @version 2.0.0
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { SERVER_NAME, SERVER_VERSION, PROJECTS } from './constants.js';
import { getServiceStatus } from './config.js';

// Tool registrations
import { registerDocsTools } from './tools/docs.js';
import { registerFeatureTools } from './tools/features.js';
import { registerStatusTools } from './tools/status.js';
import { registerBillingTools } from './tools/billing.js';
import { registerBackendTools } from './tools/backend.js';
import { registerDevOpsTools } from './tools/devops.js';
import { registerCodeTools } from './tools/code.js';
import { registerSafetyTools } from './tools/safety.js';

// Initialize MCP Server
const server = new McpServer({
  name: SERVER_NAME,
  version: SERVER_VERSION,
});

// Register all tool groups
registerDocsTools(server);      // Documentation management
registerFeatureTools(server);   // Feature & roadmap tracking
registerStatusTools(server);    // Project status & commands

// Integration tools
registerBillingTools(server);   // Stripe - MRR & subscriptions
registerBackendTools(server);   // Supabase - Telemetry & Edge Functions
registerDevOpsTools(server);    // Vercel - Deployments & domains
registerCodeTools(server);      // GitHub - Issues & PRs
registerSafetyTools(server);    // Sentry - Error monitoring

// Run the server
async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  
  console.error(`\n🏰 ${SERVER_NAME} v${SERVER_VERSION}`);
  console.error(`📦 Managing ${Object.keys(PROJECTS).length} projects`);
  
  // Log service status
  const services = getServiceStatus();
  const configuredCount = Object.values(services).filter(s => s.configured).length;
  console.error(`🔌 ${configuredCount}/${Object.keys(services).length} integrations configured`);
  
  await server.connect(transport);
  
  console.error('✅ Server connected via stdio transport\n');
}

main().catch((error) => {
  console.error('❌ Server error:', error);
  process.exit(1);
});
