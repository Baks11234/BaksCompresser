import { statSync, readdirSync } from 'fs';
import { join } from 'path';

export function getDirectorySize(dirPath: string): number {
  let totalSize = 0;
  
  try {
    const entries = readdirSync(dirPath);
    
    for (const entry of entries) {
      const fullPath = join(dirPath, entry);
      const stats = statSync(fullPath);
      
      if (stats.isDirectory()) {
        totalSize += getDirectorySize(fullPath);
      } else {
        totalSize += stats.size;
      }
    }
  } catch (error) {
    // Ignore errors
  }
  
  return totalSize;
}

export function isExecutable(filePath: string): boolean {
  const executableExts = ['.exe', '.dll', '.so', '.dylib', '.bin', '.app'];
  const ext = filePath.toLowerCase().substring(filePath.lastIndexOf('.'));
  return executableExts.includes(ext);
}

