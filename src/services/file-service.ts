/**
 * File Service - Handles all file operations for the empire
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import { glob } from 'glob';
import { CHARACTER_LIMIT, MAX_FILE_SIZE } from '../constants.js';

export interface FileInfo {
  path: string;
  name: string;
  size: number;
  modified: Date;
  isDirectory: boolean;
}

export interface SearchResult {
  file: string;
  line: number;
  content: string;
  match: string;
}

/**
 * Read a file with size limits
 */
export async function readFile(filePath: string): Promise<string> {
  try {
    const stats = await fs.stat(filePath);
    if (stats.size > MAX_FILE_SIZE) {
      const content = await fs.readFile(filePath, 'utf-8');
      return content.substring(0, CHARACTER_LIMIT) + 
        `\n\n[TRUNCATED: File is ${stats.size} bytes, showing first ${CHARACTER_LIMIT} characters]`;
    }
    return await fs.readFile(filePath, 'utf-8');
  } catch (error) {
    throw new Error(`Failed to read file ${filePath}: ${(error as Error).message}`);
  }
}

/**
 * Write content to a file
 */
export async function writeFile(filePath: string, content: string): Promise<void> {
  try {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, content, 'utf-8');
  } catch (error) {
    throw new Error(`Failed to write file ${filePath}: ${(error as Error).message}`);
  }
}

/**
 * Append content to a file
 */
export async function appendFile(filePath: string, content: string): Promise<void> {
  try {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.appendFile(filePath, content, 'utf-8');
  } catch (error) {
    throw new Error(`Failed to append to file ${filePath}: ${(error as Error).message}`);
  }
}

/**
 * Check if file exists
 */
export async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * List files in a directory
 */
export async function listFiles(dirPath: string, pattern = '**/*'): Promise<FileInfo[]> {
  try {
    const files = await glob(pattern, { cwd: dirPath, absolute: true });
    const results: FileInfo[] = [];
    
    for (const file of files) {
      try {
        const stats = await fs.stat(file);
        results.push({
          path: file,
          name: path.basename(file),
          size: stats.size,
          modified: stats.mtime,
          isDirectory: stats.isDirectory(),
        });
      } catch {
        // Skip files we can't stat
      }
    }
    return results;
  } catch (error) {
    throw new Error(`Failed to list files in ${dirPath}: ${(error as Error).message}`);
  }
}

/**
 * Search for text in files
 */
export async function searchInFiles(
  dirPath: string, 
  searchTerm: string, 
  pattern = '**/*.{ts,js,md,json}'
): Promise<SearchResult[]> {
  const results: SearchResult[] = [];
  const files = await glob(pattern, { cwd: dirPath, absolute: true });
  const regex = new RegExp(searchTerm, 'gi');
  
  for (const file of files.slice(0, 100)) { // Limit to 100 files
    try {
      const content = await fs.readFile(file, 'utf-8');
      const lines = content.split('\n');
      
      lines.forEach((line: string, index: number) => {
        const matches = line.match(regex);
        if (matches) {
          results.push({
            file: file,
            line: index + 1,
            content: line.trim().substring(0, 200),
            match: matches[0],
          });
        }
      });
    } catch {
      // Skip files we can't read
    }
  }
  
  return results.slice(0, 50); // Limit results
}

/**
 * Read JSON file with type safety
 */
export async function readJsonFile<T>(filePath: string, defaultValue: T): Promise<T> {
  try {
    const content = await readFile(filePath);
    return JSON.parse(content) as T;
  } catch {
    return defaultValue;
  }
}

/**
 * Write JSON file with formatting
 */
export async function writeJsonFile<T>(filePath: string, data: T): Promise<void> {
  await writeFile(filePath, JSON.stringify(data, null, 2));
}

/**
 * Get package.json info from a project
 */
export async function getPackageInfo(projectPath: string): Promise<Record<string, unknown> | null> {
  const packagePath = path.join(projectPath, 'package.json');
  try {
    return await readJsonFile<Record<string, unknown>>(packagePath, {});
  } catch {
    return null;
  }
}
