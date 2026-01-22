/**
 * Safety Tools - Sentry integration for SDK stability monitoring
 */

import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CONFIG, isServiceConfigured } from '../config.js';

// Schema definitions
const GetIssuesInputSchema = z.object({
  project: z.enum(['sdk', 'registry', 'all']).default('all'),
  status: z.enum(['unresolved', 'resolved', 'ignored', 'all']).default('unresolved'),
  limit: z.number().int().min(1).max(100).default(20),
}).strict();

const GetErrorInputSchema = z.object({
  issueId: z.string().describe('Sentry issue ID'),
}).strict();

interface SentryResponse {
  data?: unknown;
  detail?: string;
  [key: string]: unknown;
}

/**
 * Make Sentry API request
 */
async function sentryRequest(endpoint: string, method = 'GET'): Promise<unknown> {
  if (!isServiceConfigured('sentry')) {
    throw new Error('Sentry not configured. Set SENTRY_AUTH_TOKEN environment variable.');
  }

  const response = await fetch(`https://sentry.io/api/0${endpoint}`, {
    method,
    headers: {
      'Authorization': `Bearer ${CONFIG.sentry.authToken}`,
      'Content-Type': 'application/json',
    },
  });

  return response.json();
}

/**
 * Register safety/Sentry tools
 */
export function registerSafetyTools(server: McpServer): void {

  // Get error issues
  server.registerTool(
    'empire_safety_issues',
    {
      title: 'Get Sentry Issues',
      description: `Get error issues from Sentry for SDK stability monitoring.

Projects:
- sdk: MCP SDK errors
- registry: Registry platform errors

Args:
  - project: Filter by project
  - status: unresolved, resolved, ignored, or all
  - limit: Max results

Returns: List of error issues with frequency`,
      inputSchema: GetIssuesInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      }
    },
    async (params: z.infer<typeof GetIssuesInputSchema>) => {
      try {
        const projects = params.project === 'all'
          ? Object.values(CONFIG.sentry.projects)
          : [CONFIG.sentry.projects[params.project as keyof typeof CONFIG.sentry.projects]];

        const allIssues: Array<{
          id: string;
          title: string;
          culprit: string;
          count: string;
          userCount: number;
          firstSeen: string;
          lastSeen: string;
          status: string;
          project: { slug: string };
          permalink: string;
        }> = [];

        for (const project of projects) {
          let endpoint = `/projects/${CONFIG.sentry.org}/${project}/issues/?per_page=${params.limit}`;
          
          if (params.status !== 'all') {
            endpoint += `&query=is:${params.status}`;
          }

          const issues = await sentryRequest(endpoint) as typeof allIssues;
          
          if (Array.isArray(issues)) {
            allIssues.push(...issues);
          }
        }

        if (allIssues.length === 0) {
          return {
            content: [{
              type: 'text',
              text: '# 🛡️ Sentry Issues\n\n✅ No issues found! The empire is stable.'
            }]
          };
        }

        // Sort by count (most frequent first)
        allIssues.sort((a, b) => parseInt(b.count) - parseInt(a.count));

        const formatted = allIssues
          .slice(0, params.limit)
          .map(i => {
            const lastSeen = new Date(i.lastSeen).toLocaleString();
            const emoji = i.status === 'unresolved' ? '🔴' : i.status === 'resolved' ? '✅' : '🟡';
            return `${emoji} **${i.title}**
   ${i.project.slug} | ${i.count} events | ${i.userCount} users
   Last: ${lastSeen}
   \`${i.culprit}\`
   ${i.permalink}`;
          })
          .join('\n\n');

        const unresolvedCount = allIssues.filter(i => i.status === 'unresolved').length;

        return {
          content: [{
            type: 'text',
            text: `# 🛡️ Sentry Issues

**Total:** ${allIssues.length}
**Unresolved:** ${unresolvedCount}

${formatted}`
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

  // Get error details
  server.registerTool(
    'empire_safety_error',
    {
      title: 'Get Error Details',
      description: `Get detailed information about a specific Sentry issue.

Args:
  - issueId: Sentry issue ID

Returns: Full error details with stack trace`,
      inputSchema: GetErrorInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      }
    },
    async (params: z.infer<typeof GetErrorInputSchema>) => {
      try {
        const issue = await sentryRequest(`/issues/${params.issueId}/`) as {
          id: string;
          title: string;
          culprit: string;
          count: string;
          userCount: number;
          firstSeen: string;
          lastSeen: string;
          status: string;
          type: string;
          metadata: { type?: string; value?: string };
          permalink: string;
          detail?: string;
        };

        if (issue.detail) {
          return {
            content: [{ type: 'text', text: `Error: ${issue.detail}` }],
            isError: true
          };
        }

        // Get latest event
        const events = await sentryRequest(`/issues/${params.issueId}/events/latest/`) as {
          eventID: string;
          context?: Record<string, unknown>;
          tags?: Array<{ key: string; value: string }>;
          entries?: Array<{
            type: string;
            data?: {
              values?: Array<{
                type: string;
                value: string;
                stacktrace?: {
                  frames?: Array<{
                    filename: string;
                    function: string;
                    lineNo: number;
                  }>;
                };
              }>;
            };
          }>;
        };

        // Extract stack trace if available
        let stackTrace = 'No stack trace available';
        const exception = events.entries?.find(e => e.type === 'exception');
        if (exception?.data?.values?.[0]?.stacktrace?.frames) {
          const frames = exception.data.values[0].stacktrace.frames.slice(-5);
          stackTrace = frames.map(f => 
            `  at ${f.function || 'anonymous'} (${f.filename}:${f.lineNo})`
          ).join('\n');
        }

        // Format tags
        const tags = events.tags?.slice(0, 10).map(t => `- ${t.key}: ${t.value}`).join('\n') || 'No tags';

        return {
          content: [{
            type: 'text',
            text: `# 🔍 Error Details

**Issue:** ${issue.title}
**ID:** ${issue.id}
**Type:** ${issue.type}
**Status:** ${issue.status}

## Stats
- **Events:** ${issue.count}
- **Users Affected:** ${issue.userCount}
- **First Seen:** ${new Date(issue.firstSeen).toLocaleString()}
- **Last Seen:** ${new Date(issue.lastSeen).toLocaleString()}

## Error
\`${issue.metadata?.type || 'Error'}: ${issue.metadata?.value || issue.title}\`

## Stack Trace (last 5 frames)
\`\`\`
${stackTrace}
\`\`\`

## Tags
${tags}

**Link:** ${issue.permalink}`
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

  // Get stability overview
  server.registerTool(
    'empire_safety_overview',
    {
      title: 'Stability Overview',
      description: `Get overall stability metrics for the OpenConductor ecosystem.

Returns: Error rates, crash-free rates, and trends`,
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
        const projectStats: Array<{
          project: string;
          unresolved: number;
          resolved: number;
          ignored: number;
        }> = [];

        for (const [key, project] of Object.entries(CONFIG.sentry.projects)) {
          // Get issue counts by status
          const unresolved = await sentryRequest(
            `/projects/${CONFIG.sentry.org}/${project}/issues/?query=is:unresolved&per_page=1`
          );
          const resolved = await sentryRequest(
            `/projects/${CONFIG.sentry.org}/${project}/issues/?query=is:resolved&per_page=1`
          );

          projectStats.push({
            project: key,
            unresolved: Array.isArray(unresolved) ? unresolved.length : 0,
            resolved: Array.isArray(resolved) ? resolved.length : 0,
            ignored: 0,
          });
        }

        const totalUnresolved = projectStats.reduce((sum, p) => sum + p.unresolved, 0);
        const totalResolved = projectStats.reduce((sum, p) => sum + p.resolved, 0);

        const healthScore = totalUnresolved === 0 ? 100 : 
          Math.round((totalResolved / (totalResolved + totalUnresolved)) * 100);

        const healthEmoji = healthScore >= 90 ? '🟢' : healthScore >= 70 ? '🟡' : '🔴';

        const formatted = projectStats.map(p => 
          `## ${p.project}
- 🔴 Unresolved: ${p.unresolved}
- ✅ Resolved: ${p.resolved}`
        ).join('\n\n');

        return {
          content: [{
            type: 'text',
            text: `# 🛡️ OpenConductor Stability Overview

${healthEmoji} **Health Score:** ${healthScore}%

**Total Unresolved Issues:** ${totalUnresolved}
**Total Resolved Issues:** ${totalResolved}

${formatted}

---
Use \`empire_safety_issues\` for detailed issue list.`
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

  // Resolve issue
  server.registerTool(
    'empire_safety_resolve',
    {
      title: 'Resolve Issue',
      description: `Mark a Sentry issue as resolved.

Args:
  - issueId: Issue ID to resolve

Returns: Confirmation`,
      inputSchema: z.object({
        issueId: z.string(),
      }).strict(),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      }
    },
    async (params: { issueId: string }) => {
      try {
        // Note: This would need PUT method support
        const response = await fetch(`https://sentry.io/api/0/issues/${params.issueId}/`, {
          method: 'PUT',
          headers: {
            'Authorization': `Bearer ${CONFIG.sentry.authToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ status: 'resolved' }),
        });

        if (!response.ok) {
          const error = await response.json() as { detail?: string };
          return {
            content: [{ type: 'text', text: `Error: ${error.detail || 'Failed to resolve'}` }],
            isError: true
          };
        }

        return {
          content: [{
            type: 'text',
            text: `# ✅ Issue Resolved\n\nIssue ${params.issueId} has been marked as resolved.`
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
