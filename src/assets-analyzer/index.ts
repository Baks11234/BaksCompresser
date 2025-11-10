import { statSync, readFileSync } from 'fs';
import { extname, basename } from 'path';
import { AssetInfo, AssetType, CompressionStrategy } from '../types/index.js';
import { sha256 } from '../utils/crypto.js';
import { logger } from '../utils/logger.js';

const MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.tga': 'image/tga',
  '.bmp': 'image/bmp',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.mp4': 'video/mp4',
  '.avi': 'video/avi',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.txt': 'text/plain',
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.css': 'text/css',
  '.obj': 'model/obj',
  '.fbx': 'model/fbx',
  '.gltf': 'model/gltf',
  '.glsl': 'text/x-glsl',
  '.hlsl': 'text/x-hlsl',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.zip': 'application/zip',
  '.pak': 'application/octet-stream',
  '.exe': 'application/x-msdownload',
  '.dll': 'application/x-msdownload',
};

export function analyzeAsset(filePath: string): AssetInfo {
  const stats = statSync(filePath);
  const ext = extname(filePath).toLowerCase();
  const fileName = basename(filePath).toLowerCase();

  // Determine asset type
  const type = determineAssetType(ext, fileName, stats.size);

  // Read file for checksum (limit size for large files)
  let checksum: string;
  try {
    const data = readFileSync(filePath);
    checksum = sha256(data);
  } catch (error) {
    logger.warn(`Could not read file for checksum: ${filePath}`);
    checksum = '';
  }

  const mimeType = MIME_TYPES[ext] || 'application/octet-stream';
  const recommendedStrategy = getCompressionStrategy(type, ext, stats.size);
  const estimatedGain = estimateCompressionGain(type, ext, stats.size);

  return {
    path: filePath,
    type,
    size: stats.size,
    mimeType,
    checksum,
    recommendedStrategy,
    estimatedGain,
  };
}

function determineAssetType(ext: string, fileName: string, size: number): AssetType {
  // Executables
  if (['.exe', '.dll', '.so', '.dylib', '.bin'].includes(ext)) {
    return 'executable';
  }

  // Images
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.tga', '.bmp', '.tiff'].includes(ext)) {
    return 'image';
  }

  // Audio
  if (['.wav', '.mp3', '.ogg', '.opus', '.flac', '.aac'].includes(ext)) {
    return 'audio';
  }

  // Video
  if (['.mp4', '.avi', '.mkv', '.webm', '.mov'].includes(ext)) {
    return 'video';
  }

  // 3D Models
  if (['.obj', '.fbx', '.gltf', '.glb', '.dae', '.3ds'].includes(ext)) {
    return 'model3d';
  }

  // Shaders
  if (['.glsl', '.hlsl', '.vert', '.frag', '.shader'].includes(ext)) {
    return 'shader';
  }

  // Fonts
  if (['.ttf', '.otf', '.woff', '.woff2'].includes(ext)) {
    return 'font';
  }

  // Archives
  if (['.zip', '.rar', '.7z', '.tar', '.gz', '.pak'].includes(ext)) {
    return 'archive';
  }

  // Text files
  if (['.txt', '.json', '.xml', '.csv', '.md', '.log'].includes(ext)) {
    return 'text';
  }

  // Code files
  if (['.js', '.ts', '.html', '.css', '.py', '.cpp', '.c', '.h', '.java'].includes(ext)) {
    return 'text';
  }

  // Binary by default
  return 'binary';
}

function getCompressionStrategy(
  type: AssetType,
  ext: string,
  size: number
): CompressionStrategy {
  const strategy: CompressionStrategy = {};

  switch (type) {
    case 'image':
      if (['.png', '.bmp', '.tga'].includes(ext)) {
        strategy.preprocessing = ['convert', 'quantize'];
        strategy.format = 'avif'; // or webp
        strategy.lossy = true;
        strategy.quality = 85;
      } else if (['.jpg', '.jpeg'].includes(ext)) {
        strategy.preprocessing = ['recompress'];
        strategy.format = 'avif';
        strategy.lossy = true;
        strategy.quality = 90;
      }
      break;

    case 'audio':
      // For audio files, always use deduplication and recompression
      if (ext === '.wav') {
        strategy.preprocessing = ['convert', 'deduplicate'];
        strategy.format = 'opus';
        strategy.lossy = true;
        strategy.quality = 80;
      } else if (['.mp3', '.ogg', '.flac', '.aac'].includes(ext)) {
        strategy.preprocessing = ['deduplicate', 'recompress'];
        strategy.format = 'opus';
        strategy.lossy = true;
        strategy.quality = 85;
      } else {
        // For other audio formats, at least deduplicate
        strategy.preprocessing = ['deduplicate'];
      }
      break;
    
    case 'video':
      // For video files, use deduplication (video files are already compressed)
      strategy.preprocessing = ['deduplicate'];
      strategy.lossy = false; // Don't re-encode video (too slow and quality loss)
      break;

    case 'text':
      strategy.preprocessing = ['minify', 'tokenize', 'deduplicate'];
      strategy.lossy = false;
      break;

    case 'model3d':
      strategy.preprocessing = ['quantize', 'deduplicate'];
      strategy.lossy = false;
      break;

    case 'binary':
    case 'executable':
      strategy.preprocessing = ['deduplicate'];
      strategy.lossy = false;
      break;

    default:
      strategy.preprocessing = ['deduplicate'];
      strategy.lossy = false;
  }

  return strategy;
}

function estimateCompressionGain(type: AssetType, ext: string, size: number): number {
  // Returns estimated compression ratio (0-1, where 1 = 100% compression)
  
  switch (type) {
    case 'text':
      return 0.6 - 0.8; // 60-80% compression expected
    
    case 'image':
      if (['.png', '.bmp', '.tga'].includes(ext)) {
        return 0.7 - 0.9; // High for uncompressed
      } else if (['.jpg', '.jpeg'].includes(ext)) {
        return 0.2 - 0.4; // Lower for already compressed
      }
      return 0.5 - 0.7;
    
    case 'audio':
      if (ext === '.wav') {
        return 0.8 - 0.95; // Very high for uncompressed
      }
      return 0.3 - 0.5; // Lower for compressed
    
    case 'model3d':
      return 0.5 - 0.7;
    
    case 'binary':
    case 'executable':
      return 0.1 - 0.3; // Low for binaries
    
    case 'video':
      return 0.1 - 0.2; // Very low for video
    
    default:
      return 0.3 - 0.5;
  }
}

export function analyzeDirectory(dirPath: string): AssetInfo[] {
  // This would recursively scan directory
  // For now, placeholder
  return [];
}

