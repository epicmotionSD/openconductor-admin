/**
 * Status Tools - Project status, versions, and health checks
 */

import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { PROJECTS, type ProjectKey, SERVER_NAME, SERVER_VERSION } from '../constants.js';
import { getPackageInfo, fileExists, listFiles } from '../services/file-service.js';
import { exec } from 'child_process';
import { promisify } from 'util';
import * as path from 'path';

const execAsync = promisify(exec);

// Schema definitions
const ProjectStatusInputSchema = z.object({
  project: z.enum(['cli', 'telemetry', 'sdk', 'all']).describe('Project to check'),
}).strict();

const RunCommandInputSchema = z.object({
  project: z.enum(['cli', 'telemetry', 'sdk']).describe('Project context'),
  command: z.string().describe('Command to run (e.g., "npm run build")'),
  cwd: z.string().optional().describe('Optional subdirectory within project'),
}).strict();

/**
 * Register status and health tools
 */
export function registerStatusTools(server: McpServer): void {

  // Get empire overview
  server.registerTool(
    'empire_status',
    {
      title: 'Empire Status',
      description: `Get the current status of the OpenConductor empire.

Returns: Overview of all projects including versions, paths, and health status`,
      inputSchema: z.object({}).strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      }
    },
    async () => {
      try {
        const statuses = [];
        
        for (const [key, project] of Object.entries(PROJECTS)) {
          const packageInfo = await getPackageInfo(project.path);
          const hasReadme = await fileExists(project.readme);
          
          statuses.push({
            key,
            name: project.name,
            path: project.path,
            version: (packageInfo?.version as string) || 'N/A',
            hasReadme,
            npm: 'npm' in project ? (project as { npm: string }).npm : undefined,
          });
        }
        
        const formatted = statuses.map(s => 
          `## ${s.name}
- **Path:** \`${s.path}\`
- **Version:** ${s.version}
- **README:** ${s.hasReadme ? '✅' : '❌'}
${s.npm ? `- **npm:** ${s.npm}` : ''}`
        ).join('\n\n');
        
        return {
          content: [{ 
            type: 'text', 
            text: `# OpenConductor Empire Status

**MCP Server:** ${SERVER_NAME} v${SERVER_VERSION}
**Timestamp:** ${new Date().toISOString()}

${formatted}

---
Use \`empire_project_status\` for detailed project info.` 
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

  // Get detailed project status
  server.registerTool(
    'empire_project_status',
    {
      title: 'Project Status',
      description: `Get detailed status for a specific project.

Args:
  - project: Which project to check (cli, telemetry, sdk, or all)

Returns: Detailed project info including dependencies, scripts, and file counts`,
      inputSchema: ProjectStatusInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      }
    },
    async (params: z.infer<typeof ProjectStatusInputSchema>) => {
      try {
        const projectsToCheck = params.project === 'all'
          ? Object.keys(PROJECTS) as ProjectKey[]
          : [params.project as ProjectKey];
        
        const results = [];
        
        for (const projectKey of projectsToCheck) {
          const project = PROJECTS[projectKey];
          const packageInfo = await getPackageInfo(project.path);
          
          // Count files
          const tsFiles = await listFiles(project.path, '**/*.ts');
          const jsFiles = await listFiles(project.path, '**/*.js');
          const mdFiles = await listFiles(project.path, '**/*.md');
          
          // Get scripts
          const scripts = packageInfo?.scripts as Record<string, string> || {};
          const scriptList = Object.keys(scripts).slice(0, 10).join(', ') || 'None';
          
          // Get dependencies count
          const deps = Object.keys(packageInfo?.dependencies || {}).length;
          const devDeps = Object.keys(packageInfo?.devDependencies || {}).length;
          
          results.push({
            name: project.name,
            description: project.description,
            path: project.path,
            version: (packageInfo?.version as string) || 'N/A',
            tsFiles: tsFiles.filter(f => !f.isDirectory).length,
            jsFiles: jsFiles.filter(f => !f.isDirectory).length,
            mdFiles: mdFiles.filter(f => !f.isDirectory).length,
            scripts: scriptList,
            dependencies: deps,
            devDependencies: devDeps,
          });
        }
        
        const formatted = results.map(r => 
          `## ${r.name}

**Description:** ${r.description}
**Version:** ${r.version}
**Path:** \`${r.path}\`

### File Counts
- TypeScript: ${r.tsFiles}
- JavaScript: ${r.jsFiles}
- Markdown: ${r.mdFiles}

### Dependencies
- Runtime: ${r.dependencies}
- Dev: ${r.devDependencies}

### Available Scripts
${r.scripts}`
        ).join('\n\n---\n\n');
        
        return {
          content: [{ type: 'text', text: `# Project Status\n\n${formatted}` }]
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${(error as Error).message}` }],
          isError: true
        };
      }
    }
  );

  // Check git status
  server.registerTool(
    'empire_git_status',
    {
      title: 'Git Status',
      description: `Check git status for projects.

Args:
  - project: Which project (cli, telemetry, sdk, or all)

Returns: Git branch and uncommitted changes`,
      inputSchema: ProjectStatusInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      }
    },
    async (params: z.infer<typeof ProjectStatusInputSchema>) => {
      try {
        const projectsToCheck = params.project === 'all'
          ? Object.keys(PROJECTS) as ProjectKey[]
          : [params.project as ProjectKey];
        
        const results = [];
        
        for (const projectKey of projectsToCheck) {
          const project = PROJECTS[projectKey];
          
          try {
            const { stdout: branch } = await execAsync('git branch --show-current', { cwd: project.path });
            const { stdout: status } = await execAsync('git status --porcelain', { cwd: project.path });
            const { stdout: lastCommit } = await execAsync('git log -1 --oneline', { cwd: project.path });
            
            const changes = status.trim().split('\n').filter((l: string) => l.length > 0);
            
            results.push({
              name: project.name,
              branch: branch.trim(),
              lastCommit: lastCommit.trim(),
              uncommittedChanges: changes.length,
              status: changes.length > 0 ? 'dirty' : 'clean',
            });
          } catch {
            results.push({
              name: project.name,
              branch: 'N/A',
              lastCommit: 'N/A',
              uncommittedChanges: 0,
              status: 'not a git repo',
            });
          }
        }
        
        const formatted = results.map(r => 
          `## ${r.name}
- **Branch:** ${r.branch}
- **Last Commit:** ${r.lastCommit}
- **Uncommitted Changes:** ${r.uncommittedChanges}
- **Status:** ${r.status === 'clean' ? '✅ Clean' : r.status === 'dirty' ? '⚠️ Has changes' : '❓ ' + r.status}`
        ).join('\n\n');
        
        return {
          content: [{ type: 'text', text: `# Git Status\n\n${formatted}` }]
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${(error as Error).message}` }],
          isError: true
        };
      }
    }
  );

  // Run npm/shell command
  server.registerTool(
    'empire_run_command',
    {
      title: 'Run Command',
      description: `Run a shell command in a project directory.

⚠️ Use with caution - commands are executed directly.

Common commands:
- npm run build
- npm test
- npm run lint
- git pull

Args:
  - project: Project context
  - command: Command to run
  - cwd: Optional subdirectory

Returns: Command output`,
      inputSchema: RunCommandInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      }
    },
    async (params: z.infer<typeof RunCommandInputSchema>) => {
      try {
        const project = PROJECTS[params.project as ProjectKey];
        const workDir = params.cwd 
          ? path.join(project.path, params.cwd)
          : project.path;
        
        // Block dangerous commands
        const dangerous = ['rm -rf', 'del /f', 'format', ':(){', 'fork bomb'];
        const cmdLower = params.command.toLowerCase();
        if (dangerous.some(d => cmdLower.includes(d))) {
          return {
            content: [{ type: 'text', text: '❌ Command blocked for safety reasons.' }],
            isError: true
          };
        }
        
        const { stdout, stderr } = await execAsync(params.command, { 
          cwd: workDir,
          timeout: 120000, // 2 minute timeout
          maxBuffer: 1024 * 1024, // 1MB buffer
        });
        
        const output = (stdout + stderr).trim();
        const truncated = output.length > 5000 
          ? output.substring(0, 5000) + '\n...[truncated]'
          : output;
        
        return {
          content: [{ 
            type: 'text', 
            text: `# Command Output

**Project:** ${project.name}
**Command:** \`${params.command}\`
**Directory:** \`${workDir}\`

\`\`\`
${truncated || '(no output)'}
\`\`\`` 
          }]
        };
      } catch (error) {
        const err = error as { message: string; stdout?: string; stderr?: string };
        return {
          content: [{ 
            type: 'text', 
            text: `❌ Command failed:\n\n${err.message}\n\n${err.stderr || ''}` 
          }],
          isError: true
        };
      }
    }
  );

  // npm scripts helper
  server.registerTool(
    'empire_npm_scripts',
    {
      title: 'List npm Scripts',
      description: `List available npm scripts for a project.

Args:
  - project: Which project

Returns: All available npm scripts with descriptions`,
      inputSchema: z.object({
        project: z.enum(['cli', 'telemetry', 'sdk']).describe('Project'),
      }).strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      }
    },
    async (params: { project: string }) => {
      try {
        const project = PROJECTS[params.project as ProjectKey];
        const packageInfo = await getPackageInfo(project.path);
        
        const scripts = packageInfo?.scripts as Record<string, string> || {};
        
        if (Object.keys(scripts).length === 0) {
          return {
            content: [{ type: 'text', text: `No npm scripts found in ${project.name}` }]
          };
        }
        
        const formatted = Object.entries(scripts)
          .map(([name, cmd]) => `- **${name}:** \`${cmd}\``)
          .join('\n');
        
        return {
          content: [{ 
            type: 'text', 
            text: `# npm Scripts - ${project.name}

**Path:** \`${project.path}\`

${formatted}

---
Run with: \`empire_run_command\` using "npm run <script>"` 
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
