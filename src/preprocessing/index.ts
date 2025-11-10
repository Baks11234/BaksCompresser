import { readFileSync, writeFileSync } from 'fs';
import { AssetInfo, CompressionStrategy, CompressionProfile } from '../types/index.js';
import { logger } from '../utils/logger.js';

export interface PreprocessingResult {
  data: Buffer;
  transform: {
    type: string;
    params: Record<string, any>;
  };
  originalSize: number;
  processedSize: number;
}

export async function preprocessAsset(
  asset: AssetInfo,
  strategy: CompressionStrategy,
  profile: CompressionProfile
): Promise<PreprocessingResult> {
  const originalData = readFileSync(asset.path);
  let processedData = originalData;
  const transforms: string[] = [];

  // Apply preprocessing steps
  if (strategy.preprocessing) {
    for (const step of strategy.preprocessing) {
      switch (step) {
        case 'minify':
          if (asset.type === 'text') {
            processedData = Buffer.from(await minify(processedData, asset));
            transforms.push('minify');
          }
          break;

        case 'tokenize':
          if (asset.type === 'text') {
            // Tokenization happens later in pipeline
            transforms.push('tokenize');
          }
          break;

        case 'deduplicate':
          // Global deduplication happens at chunk level
          transforms.push('deduplicate');
          break;

        case 'convert':
          if (asset.type === 'image') {
            processedData = Buffer.from(await convertImage(processedData, strategy, profile));
            transforms.push('convert');
          } else if (asset.type === 'audio') {
            processedData = Buffer.from(await convertAudio(processedData, strategy, profile));
            transforms.push('convert');
          }
          break;

        case 'quantize':
          if (asset.type === 'image') {
            processedData = Buffer.from(await quantizeImage(processedData, strategy, profile));
            transforms.push('quantize');
          }
          break;

        case 'recompress':
          // Recompression with better settings
          transforms.push('recompress');
          break;
      }
    }
  }

  return {
    data: processedData,
    transform: {
      type: transforms.join('+'),
      params: {
        strategy: strategy.format || 'none',
        quality: strategy.quality || 100,
      },
    },
    originalSize: originalData.length,
    processedSize: processedData.length,
  };
}

async function minify(data: Buffer, asset: AssetInfo): Promise<Uint8Array> {
  // Simple minification - remove comments, whitespace
  // In production, use proper minifiers
  const text = data.toString('utf-8');
  
  // Basic minification
  let minified = text
    .replace(/\/\*[\s\S]*?\*\//g, '') // Remove block comments
    .replace(/\/\/.*$/gm, '') // Remove line comments
    .replace(/\s+/g, ' ') // Collapse whitespace
    .trim();

  return new Uint8Array(Buffer.from(minified, 'utf-8'));
}

async function convertImage(
  data: Buffer,
  strategy: CompressionStrategy,
  profile: CompressionProfile
): Promise<Uint8Array> {
  // Image conversion using sharp
  try {
    const sharp = await import('sharp');
    const image = sharp.default(Buffer.from(data));

    const quality = strategy.quality || (profile === 'aggressive' ? 70 : profile === 'balanced' ? 85 : 100);
    const format = strategy.format || 'avif';

    let converted = image;

    if (format === 'avif') {
      converted = image.avif({ quality, lossless: profile === 'lossless' });
    } else if (format === 'webp') {
      converted = image.webp({ quality, lossless: profile === 'lossless' });
    } else if (format === 'heif') {
      converted = image.heif({ quality, lossless: profile === 'lossless' });
    }

    const buffer = await converted.toBuffer();
    return new Uint8Array(buffer);
  } catch (error) {
    logger.warn(`Image conversion failed, using original: ${error}`);
    return new Uint8Array(data);
  }
}

async function convertAudio(
  data: Buffer,
  strategy: CompressionStrategy,
  profile: CompressionProfile
): Promise<Uint8Array> {
  // Audio conversion would use ffmpeg
  // For now, return original (requires ffmpeg setup)
  logger.warn('Audio conversion not fully implemented, requires ffmpeg');
  return new Uint8Array(data);
}

async function quantizeImage(
  data: Buffer,
  strategy: CompressionStrategy,
  profile: CompressionProfile
): Promise<Uint8Array> {
  // Color quantization for images
  // In production, use proper quantization
  return new Uint8Array(data);
}

export async function deduplicateBlocks(blocks: Buffer[]): Promise<Map<string, number>> {
  // Content-addressable storage: map content hash to chunk ID
  const contentMap = new Map<string, number>();
  const seen = new Map<string, number>();

  const { createHash } = await import('crypto');
  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index];
    const hash = createHash('sha256').update(block).digest('hex');
    if (seen.has(hash)) {
      contentMap.set(hash, seen.get(hash)!);
    } else {
      seen.set(hash, index);
      contentMap.set(hash, index);
    }
  }

  return contentMap;
}

