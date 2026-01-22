/**
 * Feature Management Tools - Track features, roadmap, and upgrades
 */

import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { FEATURES_FILE, ROADMAP_FILE, CHANGELOG_FILE, PROJECTS, type ProjectKey } from '../constants.js';
import { readJsonFile, writeJsonFile } from '../services/file-service.js';

// Types
interface Feature {
  id: string;
  title: string;
  description: string;
  project: string;
  status: 'planned' | 'in-progress' | 'completed' | 'shipped';
  priority: 'low' | 'medium' | 'high' | 'critical';
  createdAt: string;
  updatedAt: string;
  tags: string[];
  notes: string[];
}

interface RoadmapItem {
  id: string;
  quarter: string;
  title: string;
  description: string;
  features: string[];
  status: 'upcoming' | 'active' | 'completed';
}

interface ChangelogEntry {
  version: string;
  date: string;
  project: string;
  changes: Array<{ type: 'added' | 'changed' | 'fixed' | 'removed'; description: string }>;
}

// Schema definitions
const AddFeatureInputSchema = z.object({
  title: z.string().min(3).describe('Feature title'),
  description: z.string().describe('Detailed description'),
  project: z.enum(['cli', 'telemetry', 'sdk']).describe('Target project'),
  priority: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
  tags: z.array(z.string()).default([]).describe('Tags for categorization'),
}).strict();

const UpdateFeatureInputSchema = z.object({
  id: z.string().describe('Feature ID to update'),
  status: z.enum(['planned', 'in-progress', 'completed', 'shipped']).optional(),
  priority: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  note: z.string().optional().describe('Add a note to the feature'),
}).strict();

const ListFeaturesInputSchema = z.object({
  project: z.enum(['cli', 'telemetry', 'sdk', 'all']).default('all'),
  status: z.enum(['planned', 'in-progress', 'completed', 'shipped', 'all']).default('all'),
  priority: z.enum(['low', 'medium', 'high', 'critical', 'all']).default('all'),
}).strict();

const AddRoadmapInputSchema = z.object({
  quarter: z.string().describe('Quarter (e.g., "2025-Q1")'),
  title: z.string().describe('Milestone title'),
  description: z.string().describe('Milestone description'),
  featureIds: z.array(z.string()).default([]).describe('Feature IDs to include'),
}).strict();

const AddChangelogInputSchema = z.object({
  project: z.enum(['cli', 'telemetry', 'sdk']).describe('Project'),
  version: z.string().describe('Version number (e.g., "1.2.0")'),
  changes: z.array(z.object({
    type: z.enum(['added', 'changed', 'fixed', 'removed']),
    description: z.string(),
  })).describe('List of changes'),
}).strict();

// Helper to generate ID
function generateId(): string {
  return `feat_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 7)}`;
}

/**
 * Register feature management tools
 */
export function registerFeatureTools(server: McpServer): void {

  // Add a new feature
  server.registerTool(
    'empire_add_feature',
    {
      title: 'Add Feature',
      description: `Add a new feature to the OpenConductor roadmap.

Args:
  - title: Feature title (min 3 chars)
  - description: Detailed description
  - project: Target project (cli, telemetry, sdk)
  - priority: low, medium, high, or critical (default: medium)
  - tags: Array of tags for categorization

Returns: The created feature with its ID`,
      inputSchema: AddFeatureInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      }
    },
    async (params: z.infer<typeof AddFeatureInputSchema>) => {
      try {
        const features = await readJsonFile<Feature[]>(FEATURES_FILE, []);
        
        const newFeature: Feature = {
          id: generateId(),
          title: params.title,
          description: params.description,
          project: params.project,
          status: 'planned',
          priority: params.priority,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          tags: params.tags,
          notes: [],
        };
        
        features.push(newFeature);
        await writeJsonFile(FEATURES_FILE, features);
        
        return {
          content: [{ 
            type: 'text', 
            text: `✅ Feature created!\n\n**ID:** ${newFeature.id}\n**Title:** ${newFeature.title}\n**Project:** ${PROJECTS[params.project as ProjectKey].name}\n**Priority:** ${newFeature.priority}\n**Status:** ${newFeature.status}` 
          }]
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error adding feature: ${(error as Error).message}` }],
          isError: true
        };
      }
    }
  );

  // Update feature status
  server.registerTool(
    'empire_update_feature',
    {
      title: 'Update Feature',
      description: `Update an existing feature's status, priority, or add notes.

Args:
  - id: Feature ID to update
  - status: New status (optional)
  - priority: New priority (optional)
  - note: Add a note (optional)

Returns: Updated feature details`,
      inputSchema: UpdateFeatureInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      }
    },
    async (params: z.infer<typeof UpdateFeatureInputSchema>) => {
      try {
        const features = await readJsonFile<Feature[]>(FEATURES_FILE, []);
        const featureIndex = features.findIndex(f => f.id === params.id);
        
        if (featureIndex === -1) {
          return {
            content: [{ type: 'text', text: `Feature not found: ${params.id}` }],
            isError: true
          };
        }
        
        const feature = features[featureIndex];
        
        if (params.status) feature.status = params.status;
        if (params.priority) feature.priority = params.priority;
        if (params.note) feature.notes.push(`[${new Date().toISOString()}] ${params.note}`);
        feature.updatedAt = new Date().toISOString();
        
        await writeJsonFile(FEATURES_FILE, features);
        
        return {
          content: [{ 
            type: 'text', 
            text: `✅ Feature updated!\n\n**ID:** ${feature.id}\n**Title:** ${feature.title}\n**Status:** ${feature.status}\n**Priority:** ${feature.priority}\n**Notes:** ${feature.notes.length}` 
          }]
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error updating feature: ${(error as Error).message}` }],
          isError: true
        };
      }
    }
  );

  // List features
  server.registerTool(
    'empire_list_features',
    {
      title: 'List Features',
      description: `List features with optional filtering.

Args:
  - project: Filter by project (default: all)
  - status: Filter by status (default: all)
  - priority: Filter by priority (default: all)

Returns: Formatted list of features`,
      inputSchema: ListFeaturesInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      }
    },
    async (params: z.infer<typeof ListFeaturesInputSchema>) => {
      try {
        const features = await readJsonFile<Feature[]>(FEATURES_FILE, []);
        
        let filtered = features;
        if (params.project !== 'all') {
          filtered = filtered.filter(f => f.project === params.project);
        }
        if (params.status !== 'all') {
          filtered = filtered.filter(f => f.status === params.status);
        }
        if (params.priority !== 'all') {
          filtered = filtered.filter(f => f.priority === params.priority);
        }
        
        if (filtered.length === 0) {
          return {
            content: [{ type: 'text', text: 'No features found matching the criteria.' }]
          };
        }
        
        // Group by project
        const grouped = filtered.reduce((acc, f) => {
          const key = f.project;
          if (!acc[key]) acc[key] = [];
          acc[key].push(f);
          return acc;
        }, {} as Record<string, Feature[]>);
        
        const formatted = Object.entries(grouped).map(([project, feats]) => {
          const projectName = PROJECTS[project as ProjectKey]?.name || project;
          const list = feats.map(f => 
            `  - [${f.status.toUpperCase()}] **${f.title}** (${f.priority}) - ${f.id}`
          ).join('\n');
          return `## ${projectName}\n${list}`;
        }).join('\n\n');
        
        return {
          content: [{ 
            type: 'text', 
            text: `# OpenConductor Features\n\nTotal: ${filtered.length} features\n\n${formatted}` 
          }]
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error listing features: ${(error as Error).message}` }],
          isError: true
        };
      }
    }
  );

  // Get feature details
  server.registerTool(
    'empire_get_feature',
    {
      title: 'Get Feature Details',
      description: `Get detailed information about a specific feature.

Args:
  - id: Feature ID

Returns: Full feature details including notes`,
      inputSchema: z.object({ id: z.string() }).strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      }
    },
    async (params: { id: string }) => {
      try {
        const features = await readJsonFile<Feature[]>(FEATURES_FILE, []);
        const feature = features.find(f => f.id === params.id);
        
        if (!feature) {
          return {
            content: [{ type: 'text', text: `Feature not found: ${params.id}` }],
            isError: true
          };
        }
        
        const projectName = PROJECTS[feature.project as ProjectKey]?.name || feature.project;
        const notes = feature.notes.length > 0 
          ? feature.notes.map(n => `- ${n}`).join('\n')
          : 'No notes yet.';
        
        return {
          content: [{ 
            type: 'text', 
            text: `# ${feature.title}

**ID:** ${feature.id}
**Project:** ${projectName}
**Status:** ${feature.status}
**Priority:** ${feature.priority}
**Tags:** ${feature.tags.join(', ') || 'None'}
**Created:** ${feature.createdAt}
**Updated:** ${feature.updatedAt}

## Description
${feature.description}

## Notes
${notes}` 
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

  // Add roadmap milestone
  server.registerTool(
    'empire_add_roadmap',
    {
      title: 'Add Roadmap Milestone',
      description: `Add a milestone to the roadmap.

Args:
  - quarter: Quarter string (e.g., "2025-Q1")
  - title: Milestone title
  - description: Description
  - featureIds: Array of feature IDs to include

Returns: Created roadmap item`,
      inputSchema: AddRoadmapInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      }
    },
    async (params: z.infer<typeof AddRoadmapInputSchema>) => {
      try {
        const roadmap = await readJsonFile<RoadmapItem[]>(ROADMAP_FILE, []);
        
        const newItem: RoadmapItem = {
          id: `rm_${Date.now().toString(36)}`,
          quarter: params.quarter,
          title: params.title,
          description: params.description,
          features: params.featureIds,
          status: 'upcoming',
        };
        
        roadmap.push(newItem);
        await writeJsonFile(ROADMAP_FILE, roadmap);
        
        return {
          content: [{ 
            type: 'text', 
            text: `✅ Roadmap milestone created!\n\n**ID:** ${newItem.id}\n**Quarter:** ${newItem.quarter}\n**Title:** ${newItem.title}` 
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

  // View roadmap
  server.registerTool(
    'empire_view_roadmap',
    {
      title: 'View Roadmap',
      description: `View the full OpenConductor roadmap.

Returns: All roadmap milestones organized by quarter`,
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
        const roadmap = await readJsonFile<RoadmapItem[]>(ROADMAP_FILE, []);
        const features = await readJsonFile<Feature[]>(FEATURES_FILE, []);
        
        if (roadmap.length === 0) {
          return {
            content: [{ type: 'text', text: '# Roadmap\n\nNo milestones defined yet. Use empire_add_roadmap to add one!' }]
          };
        }
        
        const formatted = roadmap.map(item => {
          const featureList = item.features.map(fId => {
            const feat = features.find(f => f.id === fId);
            return feat ? `  - ${feat.title} (${feat.status})` : `  - ${fId} (not found)`;
          }).join('\n');
          
          return `## ${item.quarter}: ${item.title}
**Status:** ${item.status}
${item.description}

**Features:**
${featureList || '  No features linked'}`;
        }).join('\n\n---\n\n');
        
        return {
          content: [{ type: 'text', text: `# OpenConductor Roadmap\n\n${formatted}` }]
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${(error as Error).message}` }],
          isError: true
        };
      }
    }
  );

  // Add changelog entry
  server.registerTool(
    'empire_add_changelog',
    {
      title: 'Add Changelog Entry',
      description: `Add a changelog entry for a release.

Args:
  - project: Target project
  - version: Version number (e.g., "1.2.0")
  - changes: Array of { type, description }

Returns: Confirmation`,
      inputSchema: AddChangelogInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      }
    },
    async (params: z.infer<typeof AddChangelogInputSchema>) => {
      try {
        const changelog = await readJsonFile<ChangelogEntry[]>(CHANGELOG_FILE, []);
        
        const entry: ChangelogEntry = {
          version: params.version,
          date: new Date().toISOString().split('T')[0],
          project: params.project,
          changes: params.changes,
        };
        
        changelog.unshift(entry); // Add to beginning
        await writeJsonFile(CHANGELOG_FILE, changelog);
        
        const projectName = PROJECTS[params.project as ProjectKey]?.name || params.project;
        
        return {
          content: [{ 
            type: 'text', 
            text: `✅ Changelog entry added!\n\n**Project:** ${projectName}\n**Version:** ${params.version}\n**Changes:** ${params.changes.length}` 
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

  // View changelog
  server.registerTool(
    'empire_view_changelog',
    {
      title: 'View Changelog',
      description: `View recent changelog entries.

Args:
  - project: Filter by project (optional)
  - limit: Max entries to show (default: 10)

Returns: Recent changelog entries`,
      inputSchema: z.object({
        project: z.enum(['cli', 'telemetry', 'sdk', 'all']).default('all'),
        limit: z.number().int().min(1).max(50).default(10),
      }).strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      }
    },
    async (params: { project: string; limit: number }) => {
      try {
        let changelog = await readJsonFile<ChangelogEntry[]>(CHANGELOG_FILE, []);
        
        if (params.project !== 'all') {
          changelog = changelog.filter(e => e.project === params.project);
        }
        
        changelog = changelog.slice(0, params.limit);
        
        if (changelog.length === 0) {
          return {
            content: [{ type: 'text', text: '# Changelog\n\nNo entries yet. Use empire_add_changelog to add one!' }]
          };
        }
        
        const formatted = changelog.map(entry => {
          const projectName = PROJECTS[entry.project as ProjectKey]?.name || entry.project;
          const changes = entry.changes.map(c => `- **${c.type}:** ${c.description}`).join('\n');
          return `## ${projectName} v${entry.version} (${entry.date})\n${changes}`;
        }).join('\n\n---\n\n');
        
        return {
          content: [{ type: 'text', text: `# OpenConductor Changelog\n\n${formatted}` }]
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
