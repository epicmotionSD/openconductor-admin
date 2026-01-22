/**
 * Backend Tools - Supabase integration for Telemetry data & Edge Functions
 */

import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CONFIG, isServiceConfigured } from '../config.js';

// Schema definitions
const QueryTelemetryInputSchema = z.object({
  table: z.enum(['telemetry_events', 'api_keys', 'organizations', 'usage_stats']),
  limit: z.number().int().min(1).max(1000).default(100),
  filters: z.record(z.string()).optional(),
}).strict();

const GetEdgeFunctionsInputSchema = z.object({
  functionName: z.string().optional(),
}).strict();

const InvokeEdgeFunctionInputSchema = z.object({
  functionName: z.string(),
  payload: z.record(z.unknown()).optional(),
}).strict();

interface SupabaseResponse {
  data?: unknown;
  error?: { message: string };
}

/**
 * Make Supabase REST API request
 */
async function supabaseRequest(
  endpoint: string, 
  method = 'GET', 
  body?: unknown,
  useServiceKey = true
): Promise<SupabaseResponse> {
  if (!isServiceConfigured('supabase')) {
    throw new Error('Supabase not configured. Set SUPABASE_SERVICE_KEY environment variable.');
  }

  const key = useServiceKey ? CONFIG.supabase.serviceKey : CONFIG.supabase.anonKey;
  
  const response = await fetch(`${CONFIG.supabase.url}${endpoint}`, {
    method,
    headers: {
      'apikey': key,
      'Authorization': `Bearer ${key}`,
      'Content-Type': 'application/json',
      'Prefer': 'return=representation',
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await response.json();
  
  if (!response.ok) {
    return { error: { message: (data as { message?: string }).message || 'Request failed' } };
  }
  
  return { data };
}

/**
 * Register backend/Supabase tools
 */
export function registerBackendTools(server: McpServer): void {

  // Query telemetry data
  server.registerTool(
    'empire_backend_query',
    {
      title: 'Query Telemetry Data',
      description: `Query telemetry data from Supabase.

Tables available:
- telemetry_events: SDK usage events
- api_keys: Registered API keys
- organizations: Customer organizations
- usage_stats: Aggregated usage statistics

Args:
  - table: Table to query
  - limit: Max rows (default 100)
  - filters: Column filters as key-value pairs

Returns: Query results`,
      inputSchema: QueryTelemetryInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      }
    },
    async (params: z.infer<typeof QueryTelemetryInputSchema>) => {
      try {
        let endpoint = `/rest/v1/${params.table}?limit=${params.limit}`;
        
        // Add filters
        if (params.filters) {
          for (const [key, value] of Object.entries(params.filters)) {
            endpoint += `&${key}=eq.${encodeURIComponent(value)}`;
          }
        }
        
        // Order by created_at desc if available
        endpoint += '&order=created_at.desc';
        
        const result = await supabaseRequest(endpoint);
        
        if (result.error) {
          return {
            content: [{ type: 'text', text: `Error: ${result.error.message}` }],
            isError: true
          };
        }

        const data = result.data as unknown[];
        const count = data?.length || 0;
        
        // Format as table for small results
        if (count <= 10 && count > 0) {
          const sample = data[0] as Record<string, unknown>;
          const columns = Object.keys(sample).slice(0, 6);
          const header = `| ${columns.join(' | ')} |`;
          const separator = `| ${columns.map(() => '---').join(' | ')} |`;
          const rows = data.map(row => {
            const r = row as Record<string, unknown>;
            return `| ${columns.map(c => String(r[c] ?? '').substring(0, 30)).join(' | ')} |`;
          }).join('\n');
          
          return {
            content: [{
              type: 'text',
              text: `# Query Results: ${params.table}\n\n**Count:** ${count}\n\n${header}\n${separator}\n${rows}`
            }]
          };
        }

        return {
          content: [{
            type: 'text',
            text: `# Query Results: ${params.table}\n\n**Count:** ${count}\n\n\`\`\`json\n${JSON.stringify(data?.slice(0, 5), null, 2)}\n\`\`\`\n\n${count > 5 ? `...and ${count - 5} more rows` : ''}`
          }]
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${(error as Error).message}` }],
          isError: true
        };
      }
    }
  );

  // Get telemetry stats
  server.registerTool(
    'empire_backend_stats',
    {
      title: 'Telemetry Stats',
      description: `Get aggregated telemetry statistics.

Returns: Event counts, active keys, top servers`,
      inputSchema: z.object({}).strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      }
    },
    async () => {
      try {
        // Get counts from different tables
        const [events, keys, orgs] = await Promise.all([
          supabaseRequest('/rest/v1/telemetry_events?select=count', 'GET'),
          supabaseRequest('/rest/v1/api_keys?select=count', 'GET'),
          supabaseRequest('/rest/v1/organizations?select=count', 'GET'),
        ]);

        // Get recent events
        const recentEvents = await supabaseRequest(
          '/rest/v1/telemetry_events?select=event_type,server_name&limit=100&order=created_at.desc'
        );

        // Count by event type
        const eventTypes: Record<string, number> = {};
        const serverNames: Record<string, number> = {};
        
        for (const event of (recentEvents.data as Array<{ event_type?: string; server_name?: string }>) || []) {
          if (event.event_type) {
            eventTypes[event.event_type] = (eventTypes[event.event_type] || 0) + 1;
          }
          if (event.server_name) {
            serverNames[event.server_name] = (serverNames[event.server_name] || 0) + 1;
          }
        }

        const topServers = Object.entries(serverNames)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10)
          .map(([name, count]) => `- ${name}: ${count}`)
          .join('\n');

        const eventBreakdown = Object.entries(eventTypes)
          .sort((a, b) => b[1] - a[1])
          .map(([type, count]) => `- ${type}: ${count}`)
          .join('\n');

        return {
          content: [{
            type: 'text',
            text: `# 📊 Telemetry Statistics

## Totals
- **Total Events:** ${(events.data as Array<{ count: number }>)?.[0]?.count || 'N/A'}
- **API Keys:** ${(keys.data as Array<{ count: number }>)?.[0]?.count || 'N/A'}
- **Organizations:** ${(orgs.data as Array<{ count: number }>)?.[0]?.count || 'N/A'}

## Recent Event Types (last 100)
${eventBreakdown || 'No events'}

## Top Servers (by events)
${topServers || 'No server data'}`
          }]
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${(error as Error).message}` }],
          isError: true
        };
      }
    }
  );

  // List Edge Functions
  server.registerTool(
    'empire_backend_functions',
    {
      title: 'List Edge Functions',
      description: `List deployed Supabase Edge Functions.

Args:
  - functionName: Optional specific function to get details

Returns: List of functions with status`,
      inputSchema: GetEdgeFunctionsInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      }
    },
    async (params: z.infer<typeof GetEdgeFunctionsInputSchema>) => {
      try {
        // Note: Supabase Management API requires different auth
        // For now, return known functions from the telemetry project
        const knownFunctions = [
          { name: 'telemetry-ingest', description: 'Ingests SDK telemetry events', status: 'active' },
          { name: 'stripe-webhook', description: 'Handles Stripe billing webhooks', status: 'active' },
          { name: 'provision-key', description: 'Provisions new API keys', status: 'active' },
          { name: 'usage-aggregator', description: 'Aggregates usage stats (cron)', status: 'active' },
        ];

        if (params.functionName) {
          const fn = knownFunctions.find(f => f.name === params.functionName);
          if (!fn) {
            return {
              content: [{ type: 'text', text: `Function not found: ${params.functionName}` }],
              isError: true
            };
          }
          return {
            content: [{
              type: 'text',
              text: `# Edge Function: ${fn.name}\n\n**Status:** ${fn.status}\n**Description:** ${fn.description}\n\n**Endpoint:** ${CONFIG.supabase.url}/functions/v1/${fn.name}`
            }]
          };
        }

        const formatted = knownFunctions.map(f => 
          `- **${f.name}** (${f.status}) - ${f.description}`
        ).join('\n');

        return {
          content: [{
            type: 'text',
            text: `# Supabase Edge Functions\n\n${formatted}\n\n**Base URL:** ${CONFIG.supabase.url}/functions/v1/`
          }]
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${(error as Error).message}` }],
          isError: true
        };
      }
    }
  );

  // Invoke Edge Function
  server.registerTool(
    'empire_backend_invoke',
    {
      title: 'Invoke Edge Function',
      description: `Invoke a Supabase Edge Function.

⚠️ Use with caution - this executes the function.

Args:
  - functionName: Function to invoke
  - payload: Optional JSON payload

Returns: Function response`,
      inputSchema: InvokeEdgeFunctionInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      }
    },
    async (params: z.infer<typeof InvokeEdgeFunctionInputSchema>) => {
      try {
        const response = await fetch(
          `${CONFIG.supabase.url}/functions/v1/${params.functionName}`,
          {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${CONFIG.supabase.anonKey || CONFIG.supabase.serviceKey}`,
              'Content-Type': 'application/json',
            },
            body: params.payload ? JSON.stringify(params.payload) : undefined,
          }
        );

        const data = await response.json();

        return {
          content: [{
            type: 'text',
            text: `# Function Response: ${params.functionName}\n\n**Status:** ${response.status}\n\n\`\`\`json\n${JSON.stringify(data, null, 2)}\n\`\`\``
          }]
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${(error as Error).message}` }],
          isError: true
        };
      }
    }
  );
}
