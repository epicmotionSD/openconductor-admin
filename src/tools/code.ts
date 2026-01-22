/**
 * Code Tools - GitHub integration for issues and monorepo management
 */

import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CONFIG, isServiceConfigured } from '../config.js';

// Schema definitions
const ListIssuesInputSchema = z.object({
  repo: z.enum(['cli', 'telemetry', 'sdk', 'all']).default('all'),
  state: z.enum(['open', 'closed', 'all']).default('open'),
  labels: z.array(z.string()).optional(),
  limit: z.number().int().min(1).max(100).default(20),
}).strict();

const CreateIssueInputSchema = z.object({
  repo: z.enum(['cli', 'telemetry', 'sdk']),
  title: z.string().min(5),
  body: z.string(),
  labels: z.array(z.string()).default([]),
}).strict();

const GetPRsInputSchema = z.object({
  repo: z.enum(['cli', 'telemetry', 'sdk', 'all']).default('all'),
  state: z.enum(['open', 'closed', 'all']).default('open'),
  limit: z.number().int().min(1).max(50).default(10),
}).strict();

const GetCommitsInputSchema = z.object({
  repo: z.enum(['cli', 'telemetry', 'sdk']),
  branch: z.string().default('main'),
  limit: z.number().int().min(1).max(50).default(10),
}).strict();

interface GitHubResponse {
  data?: unknown;
  message?: string;
  [key: string]: unknown;
}

/**
 * Make GitHub API request
 */
async function githubRequest(
  endpoint: string, 
  method = 'GET', 
  body?: unknown
): Promise<unknown> {
  if (!isServiceConfigured('github')) {
    throw new Error('GitHub not configured. Set GITHUB_TOKEN environment variable.');
  }

  const response = await fetch(`https://api.github.com${endpoint}`, {
    method,
    headers: {
      'Authorization': `Bearer ${CONFIG.github.token}`,
      'Accept': 'application/vnd.github.v3+json',
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  return response.json();
}

/**
 * Get repo full name
 */
function getRepoPath(repo: keyof typeof CONFIG.github.repos): string {
  return `${CONFIG.github.owner}/${CONFIG.github.repos[repo]}`;
}

/**
 * Register code/GitHub tools
 */
export function registerCodeTools(server: McpServer): void {

  // List issues
  server.registerTool(
    'empire_code_issues',
    {
      title: 'List GitHub Issues',
      description: `List issues across OpenConductor repositories.

Repos:
- cli: Main CLI and registry
- telemetry: Backend infrastructure
- sdk: MCP SDK

Args:
  - repo: Filter by repo or 'all'
  - state: open, closed, or all
  - labels: Filter by labels
  - limit: Max results

Returns: List of issues with details`,
      inputSchema: ListIssuesInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      }
    },
    async (params: z.infer<typeof ListIssuesInputSchema>) => {
      try {
        const repos = params.repo === 'all'
          ? Object.keys(CONFIG.github.repos) as Array<keyof typeof CONFIG.github.repos>
          : [params.repo as keyof typeof CONFIG.github.repos];

        const allIssues: Array<{
          number: number;
          title: string;
          state: string;
          html_url: string;
          created_at: string;
          labels: Array<{ name: string }>;
          repo: string;
        }> = [];

        for (const repo of repos) {
          const repoPath = getRepoPath(repo);
          let endpoint = `/repos/${repoPath}/issues?state=${params.state}&per_page=${params.limit}`;
          
          if (params.labels?.length) {
            endpoint += `&labels=${params.labels.join(',')}`;
          }

          const issues = await githubRequest(endpoint) as typeof allIssues;
          
          if (Array.isArray(issues)) {
            for (const issue of issues) {
              // Filter out PRs (they come in issues endpoint)
              if (!issue.html_url.includes('/pull/')) {
                allIssues.push({ ...issue, repo });
              }
            }
          }
        }

        if (allIssues.length === 0) {
          return {
            content: [{ type: 'text', text: 'No issues found' }]
          };
        }

        const formatted = allIssues
          .slice(0, params.limit)
          .map(i => {
            const labels = i.labels.map(l => `\`${l.name}\``).join(' ');
            const date = new Date(i.created_at).toLocaleDateString();
            return `- **#${i.number}** [${i.repo}] ${i.title}\n  ${i.state} | ${date} | ${labels || 'no labels'}\n  ${i.html_url}`;
          })
          .join('\n\n');

        return {
          content: [{
            type: 'text',
            text: `# 📋 GitHub Issues\n\n**Total:** ${allIssues.length}\n\n${formatted}`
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

  // Create issue
  server.registerTool(
    'empire_code_create_issue',
    {
      title: 'Create GitHub Issue',
      description: `Create a new issue in an OpenConductor repository.

Args:
  - repo: Target repository
  - title: Issue title
  - body: Issue body (markdown)
  - labels: Array of label names

Returns: Created issue details`,
      inputSchema: CreateIssueInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      }
    },
    async (params: z.infer<typeof CreateIssueInputSchema>) => {
      try {
        const repoPath = getRepoPath(params.repo);
        
        const result = await githubRequest(`/repos/${repoPath}/issues`, 'POST', {
          title: params.title,
          body: params.body,
          labels: params.labels,
        }) as { number: number; html_url: string; message?: string };

        if (result.message) {
          return {
            content: [{ type: 'text', text: `Error: ${result.message}` }],
            isError: true
          };
        }

        return {
          content: [{
            type: 'text',
            text: `# ✅ Issue Created

**Repo:** ${params.repo}
**Number:** #${result.number}
**Title:** ${params.title}
**URL:** ${result.html_url}`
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

  // List PRs
  server.registerTool(
    'empire_code_prs',
    {
      title: 'List Pull Requests',
      description: `List pull requests across repositories.

Args:
  - repo: Filter by repo or 'all'
  - state: open, closed, or all
  - limit: Max results

Returns: List of PRs with status`,
      inputSchema: GetPRsInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      }
    },
    async (params: z.infer<typeof GetPRsInputSchema>) => {
      try {
        const repos = params.repo === 'all'
          ? Object.keys(CONFIG.github.repos) as Array<keyof typeof CONFIG.github.repos>
          : [params.repo as keyof typeof CONFIG.github.repos];

        const allPRs: Array<{
          number: number;
          title: string;
          state: string;
          html_url: string;
          created_at: string;
          user: { login: string };
          head: { ref: string };
          base: { ref: string };
          repo: string;
          draft: boolean;
          merged_at?: string;
        }> = [];

        for (const repo of repos) {
          const repoPath = getRepoPath(repo);
          const prs = await githubRequest(
            `/repos/${repoPath}/pulls?state=${params.state}&per_page=${params.limit}`
          ) as typeof allPRs;
          
          if (Array.isArray(prs)) {
            for (const pr of prs) {
              allPRs.push({ ...pr, repo });
            }
          }
        }

        if (allPRs.length === 0) {
          return {
            content: [{ type: 'text', text: 'No pull requests found' }]
          };
        }

        const formatted = allPRs
          .slice(0, params.limit)
          .map(pr => {
            const status = pr.draft ? '📝 Draft' : pr.merged_at ? '✅ Merged' : pr.state === 'open' ? '🟢 Open' : '🔴 Closed';
            const date = new Date(pr.created_at).toLocaleDateString();
            return `- **#${pr.number}** [${pr.repo}] ${pr.title}\n  ${status} | ${pr.user.login} | ${date}\n  ${pr.head.ref} → ${pr.base.ref}\n  ${pr.html_url}`;
          })
          .join('\n\n');

        return {
          content: [{
            type: 'text',
            text: `# 🔀 Pull Requests\n\n**Total:** ${allPRs.length}\n\n${formatted}`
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

  // Get recent commits
  server.registerTool(
    'empire_code_commits',
    {
      title: 'Recent Commits',
      description: `Get recent commits for a repository.

Args:
  - repo: Repository to check
  - branch: Branch name (default: main)
  - limit: Max commits

Returns: List of recent commits`,
      inputSchema: GetCommitsInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      }
    },
    async (params: z.infer<typeof GetCommitsInputSchema>) => {
      try {
        const repoPath = getRepoPath(params.repo);
        const commits = await githubRequest(
          `/repos/${repoPath}/commits?sha=${params.branch}&per_page=${params.limit}`
        ) as Array<{
          sha: string;
          commit: {
            message: string;
            author: { name: string; date: string };
          };
          html_url: string;
        }>;

        if (!Array.isArray(commits) || commits.length === 0) {
          return {
            content: [{ type: 'text', text: 'No commits found' }]
          };
        }

        const formatted = commits.map(c => {
          const date = new Date(c.commit.author.date).toLocaleString();
          const message = c.commit.message.split('\n')[0].substring(0, 70);
          return `- \`${c.sha.substring(0, 7)}\` ${message}\n  ${c.commit.author.name} | ${date}`;
        }).join('\n\n');

        return {
          content: [{
            type: 'text',
            text: `# 📝 Recent Commits: ${params.repo}/${params.branch}\n\n${formatted}`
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

  // Repository stats
  server.registerTool(
    'empire_code_stats',
    {
      title: 'Repository Stats',
      description: `Get statistics for all OpenConductor repositories.

Returns: Stars, forks, issues, and activity`,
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
        const stats: Array<{
          name: string;
          stars: number;
          forks: number;
          open_issues: number;
          watchers: number;
          pushed_at: string;
        }> = [];

        for (const [key, repoName] of Object.entries(CONFIG.github.repos)) {
          const repo = await githubRequest(
            `/repos/${CONFIG.github.owner}/${repoName}`
          ) as {
            stargazers_count: number;
            forks_count: number;
            open_issues_count: number;
            watchers_count: number;
            pushed_at: string;
          };

          stats.push({
            name: key,
            stars: repo.stargazers_count || 0,
            forks: repo.forks_count || 0,
            open_issues: repo.open_issues_count || 0,
            watchers: repo.watchers_count || 0,
            pushed_at: repo.pushed_at,
          });
        }

        const totalStars = stats.reduce((sum, s) => sum + s.stars, 0);
        const totalIssues = stats.reduce((sum, s) => sum + s.open_issues, 0);

        const formatted = stats.map(s => {
          const lastPush = new Date(s.pushed_at).toLocaleDateString();
          return `## ${s.name}
- ⭐ Stars: ${s.stars}
- 🍴 Forks: ${s.forks}
- 📋 Open Issues: ${s.open_issues}
- 👀 Watchers: ${s.watchers}
- 📅 Last Push: ${lastPush}`;
        }).join('\n\n');

        return {
          content: [{
            type: 'text',
            text: `# 📊 OpenConductor Repository Stats

**Total Stars:** ${totalStars} ⭐
**Total Open Issues:** ${totalIssues}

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
}
