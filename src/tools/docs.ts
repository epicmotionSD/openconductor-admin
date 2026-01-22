/**
 * Documentation Tools - Read, search, and update docs across the empire
 */

import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { PROJECTS, type ProjectKey } from '../constants.js';
import { readFile, searchInFiles, listFiles, writeFile, appendFile } from '../services/file-service.js';
import * as path from 'path';

// Schema definitions
const ProjectSchema = z.enum(['cli', 'telemetry', 'sdk', 'all']).describe('Project to operate on');

const ReadDocsInputSchema = z.object({
  project: ProjectSchema,
  file: z.string().optional().describe('Specific file path relative to project (e.g., "docs/API.md")'),
}).strict();

const SearchDocsInputSchema = z.object({
  query: z.string().min(2).describe('Search term to find in documentation'),
  project: ProjectSchema.default('all'),
  filePattern: z.string().default('**/*.{md,txt}').describe('Glob pattern for files to search'),
}).strict();

const ListDocsInputSchema = z.object({
  project: ProjectSchema,
  pattern: z.string().default('**/*.md').describe('Glob pattern for files'),
}).strict();

const UpdateDocsInputSchema = z.object({
  project: z.enum(['cli', 'telemetry', 'sdk']).describe('Project to update'),
  file: z.string().describe('File path relative to project'),
  content: z.string().describe('New content to write'),
  append: z.boolean().default(false).describe('Append instead of overwrite'),
}).strict();

/**
 * Register documentation tools with the MCP server
 */
export function registerDocsTools(server: McpServer): void {
  
  // Read project README or specific doc file
  server.registerTool(
    'empire_read_docs',
    {
      title: 'Read Documentation',
      description: `Read documentation from OpenConductor projects.
      
Projects available:
- cli: Main CLI and registry (openconductor.ai)
- telemetry: Backend telemetry and billing (api.openconductor.ai)
- sdk: MCP SDK for building servers (@openconductor/mcp-sdk)
- all: Overview of all projects

Args:
  - project: Which project to read from
  - file: Optional specific file path (defaults to README.md)

Returns: File content as markdown text`,
      inputSchema: ReadDocsInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      }
    },
    async (params: z.infer<typeof ReadDocsInputSchema>) => {
      try {
        if (params.project === 'all') {
          // Return overview of all projects
          const overview = Object.entries(PROJECTS).map(([key, proj]) => 
            `## ${proj.name}\n**Path:** ${proj.path}\n**Description:** ${proj.description}\n`
          ).join('\n');
          
          return {
            content: [{ type: 'text', text: `# OpenConductor Empire Overview\n\n${overview}` }]
          };
        }
        
        const project = PROJECTS[params.project as ProjectKey];
        const filePath = params.file 
          ? path.join(project.path, params.file)
          : project.readme;
        
        const content = await readFile(filePath);
        
        return {
          content: [{ 
            type: 'text', 
            text: `# ${project.name} - ${params.file || 'README.md'}\n\n${content}` 
          }]
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error reading docs: ${(error as Error).message}` }],
          isError: true
        };
      }
    }
  );

  // Search across documentation
  server.registerTool(
    'empire_search_docs',
    {
      title: 'Search Documentation',
      description: `Search for text across all OpenConductor documentation.

Args:
  - query: Search term (min 2 characters)
  - project: Limit to specific project or 'all' (default)
  - filePattern: Glob pattern for files (default: **/*.{md,txt})

Returns: List of matching files with line numbers and context`,
      inputSchema: SearchDocsInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      }
    },
    async (params: z.infer<typeof SearchDocsInputSchema>) => {
      try {
        const projectsToSearch = params.project === 'all' 
          ? Object.keys(PROJECTS) as ProjectKey[]
          : [params.project as ProjectKey];
        
        const allResults: Array<{ project: string; file: string; line: number; content: string }> = [];
        
        for (const projectKey of projectsToSearch) {
          const project = PROJECTS[projectKey];
          const results = await searchInFiles(project.path, params.query, params.filePattern);
          
          for (const result of results) {
            allResults.push({
              project: project.name,
              file: result.file.replace(project.path, ''),
              line: result.line,
              content: result.content,
            });
          }
        }
        
        if (allResults.length === 0) {
          return {
            content: [{ type: 'text', text: `No matches found for "${params.query}"` }]
          };
        }
        
        const formatted = allResults.map(r => 
          `**${r.project}** - ${r.file}:${r.line}\n\`\`\`\n${r.content}\n\`\`\``
        ).join('\n\n');
        
        return {
          content: [{ 
            type: 'text', 
            text: `# Search Results for "${params.query}"\n\nFound ${allResults.length} matches:\n\n${formatted}` 
          }]
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error searching: ${(error as Error).message}` }],
          isError: true
        };
      }
    }
  );

  // List documentation files
  server.registerTool(
    'empire_list_docs',
    {
      title: 'List Documentation Files',
      description: `List all documentation files in a project.

Args:
  - project: Which project to list
  - pattern: Glob pattern (default: **/*.md)

Returns: List of files with paths and sizes`,
      inputSchema: ListDocsInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      }
    },
    async (params: z.infer<typeof ListDocsInputSchema>) => {
      try {
        const projectsToList = params.project === 'all'
          ? Object.keys(PROJECTS) as ProjectKey[]
          : [params.project as ProjectKey];
        
        const allFiles: Array<{ project: string; path: string; size: number }> = [];
        
        for (const projectKey of projectsToList) {
          const project = PROJECTS[projectKey];
          const files = await listFiles(project.path, params.pattern);
          
          for (const file of files) {
            if (!file.isDirectory) {
              allFiles.push({
                project: project.name,
                path: file.path.replace(project.path, ''),
                size: file.size,
              });
            }
          }
        }
        
        const formatted = allFiles.map(f => 
          `- **${f.project}**: ${f.path} (${(f.size / 1024).toFixed(1)}KB)`
        ).join('\n');
        
        return {
          content: [{ 
            type: 'text', 
            text: `# Documentation Files\n\nFound ${allFiles.length} files:\n\n${formatted}` 
          }]
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error listing files: ${(error as Error).message}` }],
          isError: true
        };
      }
    }
  );

  // Update documentation
  server.registerTool(
    'empire_update_docs',
    {
      title: 'Update Documentation',
      description: `Create or update documentation files.

Args:
  - project: Target project (cli, telemetry, or sdk)
  - file: File path relative to project root
  - content: Content to write
  - append: If true, append instead of overwrite

Returns: Confirmation of the update`,
      inputSchema: UpdateDocsInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      }
    },
    async (params: z.infer<typeof UpdateDocsInputSchema>) => {
      try {
        const project = PROJECTS[params.project as ProjectKey];
        const filePath = path.join(project.path, params.file);
        
        if (params.append) {
          await appendFile(filePath, '\n' + params.content);
        } else {
          await writeFile(filePath, params.content);
        }
        
        return {
          content: [{ 
            type: 'text', 
            text: `✅ Successfully ${params.append ? 'appended to' : 'updated'} ${params.file} in ${project.name}` 
          }]
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error updating docs: ${(error as Error).message}` }],
          isError: true
        };
      }
    }
  );
}
