/**
 * OpenConductor Admin MCP Server Constants
 * Central configuration for all project paths and settings
 * 
 * CUSTOMIZE: Update the PROJECTS object with your own project paths
 */

import * as path from 'path';
import * as os from 'os';

// Base paths
const HOME_DIR = os.homedir();
const DATA_DIR = process.env.ADMIN_DATA_DIR || path.join(__dirname, '..', 'data');

/**
 * CUSTOMIZE: Define your projects here
 * Each project needs at minimum: name, shortName, description, path
 */
export const PROJECTS = {
  // Example project 1 - CLI/Frontend
  cli: {
    name: process.env.PROJECT_CLI_NAME || 'My CLI',
    shortName: 'cli',
    description: process.env.PROJECT_CLI_DESC || 'Main CLI application',
    path: process.env.PROJECT_CLI_PATH || path.join(HOME_DIR, 'projects', 'my-cli'),
    readme: process.env.PROJECT_CLI_PATH 
      ? path.join(process.env.PROJECT_CLI_PATH, 'README.md')
      : path.join(HOME_DIR, 'projects', 'my-cli', 'README.md'),
    docsDir: process.env.PROJECT_CLI_PATH
      ? path.join(process.env.PROJECT_CLI_PATH, 'docs')
      : path.join(HOME_DIR, 'projects', 'my-cli', 'docs'),
    github: process.env.PROJECT_CLI_GITHUB || '',
    npm: process.env.PROJECT_CLI_NPM || '',
  },
  // Example project 2 - Backend/API
  backend: {
    name: process.env.PROJECT_BACKEND_NAME || 'My Backend',
    shortName: 'backend',
    description: process.env.PROJECT_BACKEND_DESC || 'Backend API service',
    path: process.env.PROJECT_BACKEND_PATH || path.join(HOME_DIR, 'projects', 'my-backend'),
    readme: process.env.PROJECT_BACKEND_PATH
      ? path.join(process.env.PROJECT_BACKEND_PATH, 'README.md')
      : path.join(HOME_DIR, 'projects', 'my-backend', 'README.md'),
    endpoint: process.env.PROJECT_BACKEND_ENDPOINT || '',
  },
  // Example project 3 - SDK/Library
  sdk: {
    name: process.env.PROJECT_SDK_NAME || 'My SDK',
    shortName: 'sdk',
    description: process.env.PROJECT_SDK_DESC || 'SDK for developers',
    path: process.env.PROJECT_SDK_PATH || path.join(HOME_DIR, 'projects', 'my-sdk'),
    readme: process.env.PROJECT_SDK_PATH
      ? path.join(process.env.PROJECT_SDK_PATH, 'README.md')
      : path.join(HOME_DIR, 'projects', 'my-sdk', 'README.md'),
    npm: process.env.PROJECT_SDK_NPM || '',
  },
} as const;

export type ProjectKey = keyof typeof PROJECTS;

// Data storage paths (relative to this server)
export const FEATURES_FILE = path.join(DATA_DIR, 'features.json');
export const ROADMAP_FILE = path.join(DATA_DIR, 'roadmap.json');
export const CHANGELOG_FILE = path.join(DATA_DIR, 'changelog.json');

// Response limits
export const CHARACTER_LIMIT = 50000;
export const MAX_FILE_SIZE = 100000;

// Version info
export const SERVER_NAME = 'openconductor-admin';
export const SERVER_VERSION = '1.0.0';
