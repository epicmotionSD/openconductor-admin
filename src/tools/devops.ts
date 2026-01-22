/**
 * DevOps Tools - Vercel integration for Next.js frontend deployments
 */

import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CONFIG, isServiceConfigured } from '../config.js';

// Schema definitions
const ListDeploymentsInputSchema = z.object({
  project: z.enum(['registry', 'docs', 'all']).default('all'),
  limit: z.number().int().min(1).max(50).default(10),
  state: z.enum(['READY', 'ERROR', 'BUILDING', 'QUEUED', 'CANCELED', 'all']).default('all'),
}).strict();

const GetDeploymentInputSchema = z.object({
  deploymentId: z.string().describe('Deployment ID or URL'),
}).strict();

const TriggerDeployInputSchema = z.object({
  project: z.enum(['registry', 'docs']),
  target: z.enum(['production', 'preview']).default('preview'),
}).strict();

interface VercelResponse {
  deployments?: unknown[];
  error?: { message: string };
  [key: string]: unknown;
}

/**
 * Make Vercel API request
 */
async function vercelRequest(endpoint: string, method = 'GET', body?: unknown): Promise<VercelResponse> {
  if (!isServiceConfigured('vercel')) {
    throw new Error('Vercel not configured. Set VERCEL_TOKEN environment variable.');
  }

  const teamParam = CONFIG.vercel.teamId ? `?teamId=${CONFIG.vercel.teamId}` : '';
  const separator = teamParam ? '&' : '?';
  
  const response = await fetch(`https://api.vercel.com${endpoint}${teamParam}`, {
    method,
    headers: {
      'Authorization': `Bearer ${CONFIG.vercel.token}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  return response.json() as Promise<VercelResponse>;
}

/**
 * Register DevOps/Vercel tools
 */
export function registerDevOpsTools(server: McpServer): void {

  // List deployments
  server.registerTool(
    'empire_devops_deployments',
    {
      title: 'List Deployments',
      description: `List recent Vercel deployments for OpenConductor projects.

Projects:
- registry: Main openconductor.ai site
- docs: Documentation site

Args:
  - project: Filter by project
  - limit: Max results
  - state: Filter by deployment state

Returns: List of deployments with status`,
      inputSchema: ListDeploymentsInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      }
    },
    async (params: z.infer<typeof ListDeploymentsInputSchema>) => {
      try {
        const projects = params.project === 'all' 
          ? Object.values(CONFIG.vercel.projects)
          : [CONFIG.vercel.projects[params.project]];

        const allDeployments: Array<{
          uid: string;
          name: string;
          state: string;
          url: string;
          created: number;
          target?: string;
        }> = [];

        for (const projectName of projects) {
          let endpoint = `/v6/deployments?projectId=${projectName}&limit=${params.limit}`;
          if (params.state !== 'all') {
            endpoint += `&state=${params.state}`;
          }
          
          const result = await vercelRequest(endpoint);
          if (result.deployments) {
            allDeployments.push(...(result.deployments as typeof allDeployments));
          }
        }

        if (allDeployments.length === 0) {
          return {
            content: [{ type: 'text', text: 'No deployments found' }]
          };
        }

        const formatted = allDeployments
          .sort((a, b) => b.created - a.created)
          .slice(0, params.limit)
          .map(d => {
            const date = new Date(d.created).toLocaleString();
            const stateEmoji = {
              'READY': '✅',
              'ERROR': '❌',
              'BUILDING': '🔨',
              'QUEUED': '⏳',
              'CANCELED': '🚫',
            }[d.state] || '❓';
            return `${stateEmoji} **${d.name}** (${d.target || 'preview'})\n   ${d.state} - ${date}\n   https://${d.url}`;
          })
          .join('\n\n');

        return {
          content: [{
            type: 'text',
            text: `# 🚀 Vercel Deployments\n\n${formatted}`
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

  // Get deployment details
  server.registerTool(
    'empire_devops_deployment',
    {
      title: 'Get Deployment',
      description: `Get detailed info about a specific deployment.

Args:
  - deploymentId: Deployment ID or URL

Returns: Full deployment details including build logs`,
      inputSchema: GetDeploymentInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      }
    },
    async (params: z.infer<typeof GetDeploymentInputSchema>) => {
      try {
        const result = await vercelRequest(`/v13/deployments/${params.deploymentId}`);

        if (result.error) {
          return {
            content: [{ type: 'text', text: `Error: ${result.error.message}` }],
            isError: true
          };
        }

        const d = result as {
          uid: string;
          name: string;
          state: string;
          url: string;
          created: number;
          ready?: number;
          target?: string;
          meta?: { githubCommitMessage?: string; githubCommitRef?: string };
          buildingAt?: number;
        };

        const duration = d.ready && d.buildingAt 
          ? `${((d.ready - d.buildingAt) / 1000).toFixed(1)}s`
          : 'N/A';

        return {
          content: [{
            type: 'text',
            text: `# Deployment: ${d.name}

**ID:** ${d.uid}
**State:** ${d.state}
**Target:** ${d.target || 'preview'}
**URL:** https://${d.url}
**Created:** ${new Date(d.created).toLocaleString()}
**Build Duration:** ${duration}

## Git Info
**Branch:** ${d.meta?.githubCommitRef || 'N/A'}
**Commit:** ${d.meta?.githubCommitMessage || 'N/A'}`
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

  // Trigger deployment
  server.registerTool(
    'empire_devops_deploy',
    {
      title: 'Trigger Deployment',
      description: `Trigger a new deployment via deploy hook.

⚠️ This will start a new build and deployment.

Args:
  - project: Project to deploy
  - target: production or preview

Returns: Deployment initiation status`,
      inputSchema: TriggerDeployInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      }
    },
    async (params: z.infer<typeof TriggerDeployInputSchema>) => {
      try {
        // Create deployment via API
        const projectName = CONFIG.vercel.projects[params.project];
        
        const result = await vercelRequest('/v13/deployments', 'POST', {
          name: projectName,
          target: params.target,
          gitSource: {
            type: 'github',
            repoId: CONFIG.github.repos[params.project === 'registry' ? 'cli' : 'cli'],
            ref: params.target === 'production' ? 'main' : 'develop',
          },
        });

        if (result.error) {
          return {
            content: [{ type: 'text', text: `Error: ${result.error.message}` }],
            isError: true
          };
        }

        const d = result as { uid: string; url: string };

        return {
          content: [{
            type: 'text',
            text: `# 🚀 Deployment Triggered

**Project:** ${projectName}
**Target:** ${params.target}
**Deployment ID:** ${d.uid}

Deployment is now building. Use \`empire_devops_deployment\` to check status.`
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

  // Get project domains
  server.registerTool(
    'empire_devops_domains',
    {
      title: 'List Domains',
      description: `List domains configured for OpenConductor projects.

Returns: All domains with verification status`,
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
        const allDomains: Array<{
          name: string;
          verified: boolean;
          projectId: string;
        }> = [];

        for (const [key, projectName] of Object.entries(CONFIG.vercel.projects)) {
          const result = await vercelRequest(`/v9/projects/${projectName}/domains`);
          if (result.domains) {
            for (const domain of result.domains as typeof allDomains) {
              allDomains.push({ ...domain, projectId: key });
            }
          }
        }

        const formatted = allDomains.map(d => 
          `- ${d.verified ? '✅' : '❌'} **${d.name}** (${d.projectId})`
        ).join('\n');

        return {
          content: [{
            type: 'text',
            text: `# 🌐 Configured Domains\n\n${formatted || 'No domains found'}`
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

  // Environment variables
  server.registerTool(
    'empire_devops_env',
    {
      title: 'List Environment Variables',
      description: `List environment variables for a project (names only, not values).

Args:
  - project: Project to check

Returns: List of env var names by target`,
      inputSchema: z.object({
        project: z.enum(['registry', 'docs']),
      }).strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      }
    },
    async (params: { project: 'registry' | 'docs' }) => {
      try {
        const projectName = CONFIG.vercel.projects[params.project];
        const result = await vercelRequest(`/v9/projects/${projectName}/env`);

        if (!result.envs) {
          return {
            content: [{ type: 'text', text: 'No environment variables found' }]
          };
        }

        const envs = result.envs as Array<{
          key: string;
          target: string[];
          type: string;
        }>;

        const byTarget: Record<string, string[]> = {
          production: [],
          preview: [],
          development: [],
        };

        for (const env of envs) {
          for (const target of env.target) {
            if (byTarget[target]) {
              byTarget[target].push(`${env.key} (${env.type})`);
            }
          }
        }

        const formatted = Object.entries(byTarget)
          .filter(([_, vars]) => vars.length > 0)
          .map(([target, vars]) => `## ${target}\n${vars.map(v => `- ${v}`).join('\n')}`)
          .join('\n\n');

        return {
          content: [{
            type: 'text',
            text: `# 🔐 Environment Variables: ${projectName}\n\n${formatted}`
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
