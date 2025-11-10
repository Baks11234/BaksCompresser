import { readdirSync, statSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join, dirname, basename } from 'path';
import { CompressionOptions, CompressionResult, Manifest, AssetEntry, Chunk } from '../types/index.js';
import { analyzeAsset } from '../assets-analyzer/index.js';
import { preprocessAsset } from '../preprocessing/index.js';
import { sha256 } from '../utils/crypto.js';
import { logger } from '../utils/logger.js';

export class BAKSEncoder {
  private options: CompressionOptions;
  private chunks: Chunk[] = [];
  private chunkIdCounter: number = 0;
  private assets: AssetEntry[] = [];
  private chunkMap: Map<string, number> = new Map(); // For chunk deduplication (checksum -> chunkId)

  constructor(options: CompressionOptions) {
    this.options = options;
  }

  async compress(inputPath: string): Promise<CompressionResult> {
    const startTime = Date.now();
    logger.info(`Starting compression: ${inputPath} -> ${this.options.outputPath}`);

    // Analyze input
    const assetInfos = await this.analyzeInput(inputPath);
    logger.info(`Analyzed ${assetInfos.length} assets`);

    if (assetInfos.length === 0) {
      throw new Error('No files found to compress');
    }

    // Determine base path for resolving relative paths
    const stats = statSync(inputPath);
    const basePath = stats.isDirectory() ? inputPath : dirname(inputPath);

    // Process each asset
    for (const asset of assetInfos) {
      logger.debug(`Processing: ${asset.path}`);
      
      // Resolve full path for preprocessing
      // If asset.path is already absolute or is a single file, use it directly
      const isAbsolute = asset.path.includes(':') || asset.path.startsWith('/');
      const fullPath = isAbsolute || !stats.isDirectory() 
        ? asset.path 
        : join(basePath, asset.path);
      const assetWithFullPath = { ...asset, path: fullPath };
      
      const strategy = asset.recommendedStrategy || {};
      const preprocessed = await preprocessAsset(assetWithFullPath, strategy, this.options.profile);

      // Use zlib (gzip) compression instead of ANS for better compression
      // zlib is much more efficient and works well for all file sizes
      const { gzipSync } = await import('zlib');
      const { promisify } = await import('util');
      
      let encoded: Uint8Array;
      let finalCompressedSize: number;
      let useOriginalData = false;
      let compressionMethod: 'brotli' | 'gzip' | 'none' = 'brotli';
      
      try {
        // Try Brotli first (better compression than gzip)
        let compressed: Buffer;
        try {
          const zlib = await import('zlib');
          const { constants } = zlib;
          
          // Special handling for audio/video files - use larger window and different mode
          const isAudioOrVideo = asset.type === 'audio' || asset.type === 'video';
          const lgwin = 24; // Maximum window for all files
          const mode = isAudioOrVideo ? constants.BROTLI_MODE_GENERIC : constants.BROTLI_MODE_TEXT;
          
          // For audio/video, try multiple compression attempts with different settings
          let bestCompressed = zlib.brotliCompressSync(preprocessed.data, {
            params: {
              [constants.BROTLI_PARAM_QUALITY]: 11, // Maximum quality (0-11)
              [constants.BROTLI_PARAM_SIZE_HINT]: preprocessed.data.length,
              [constants.BROTLI_PARAM_LGWIN]: lgwin,
              [constants.BROTLI_PARAM_MODE]: mode,
            }
          });
          
          // For audio/video, try with different modes to find best compression
          if (isAudioOrVideo) {
            // Try with font mode (sometimes better for binary data)
            try {
              const fontCompressed = zlib.brotliCompressSync(preprocessed.data, {
                params: {
                  [constants.BROTLI_PARAM_QUALITY]: 11,
                  [constants.BROTLI_PARAM_SIZE_HINT]: preprocessed.data.length,
                  [constants.BROTLI_PARAM_LGWIN]: lgwin,
                  [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_FONT,
                }
              });
              if (fontCompressed.length < bestCompressed.length) {
                bestCompressed = fontCompressed;
                logger.debug('Font mode gave better compression for audio/video');
              }
            } catch (e) {
              // Ignore
            }
            
            // Try with text mode as well (sometimes works better)
            try {
              const textCompressed = zlib.brotliCompressSync(preprocessed.data, {
                params: {
                  [constants.BROTLI_PARAM_QUALITY]: 11,
                  [constants.BROTLI_PARAM_SIZE_HINT]: preprocessed.data.length,
                  [constants.BROTLI_PARAM_LGWIN]: lgwin,
                  [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
                }
              });
              if (textCompressed.length < bestCompressed.length) {
                bestCompressed = textCompressed;
                logger.debug('Text mode gave better compression for audio/video');
              }
            } catch (e) {
              // Ignore
            }
          }
          
          compressed = bestCompressed;
        } catch (brotliError) {
          // Fallback to gzip with maximum compression
          compressionMethod = 'gzip';
          const isAudioOrVideo = asset.type === 'audio' || asset.type === 'video';
          compressed = gzipSync(preprocessed.data, { 
            level: 9, // Maximum compression
            windowBits: 15, // Maximum window size
            memLevel: 9, // Maximum memory usage
            strategy: isAudioOrVideo ? require('zlib').constants.Z_DEFAULT_STRATEGY : require('zlib').constants.Z_DEFAULT_STRATEGY,
          });
        }
        
        encoded = new Uint8Array(compressed);
        finalCompressedSize = encoded.length;
        
        // For audio/video files (already compressed), accept smaller reductions
        // For small files, require more reduction due to format overhead
        // For larger files, 10% is acceptable
        const fileSize = preprocessed.data.length;
        const isAudioOrVideo = asset.type === 'audio' || asset.type === 'video';
        
        // For already-compressed formats (MP3, MP4, etc.), accept even 0.1% reduction
        // For uncompressed formats, require more
        let minReduction: number;
        if (isAudioOrVideo) {
          // Audio/video files are usually already compressed - accept ANY reduction, even 0.1%
          // This is because MP3/MP4 are already compressed, so any additional compression is valuable
          minReduction = 0.001; // Accept even 0.1% reduction for audio/video
        } else if (fileSize < 5000) {
          minReduction = 0.25;
        } else if (fileSize < 20000) {
          minReduction = 0.15;
        } else {
          minReduction = 0.1;
        }
        
        const compressionRatio = finalCompressedSize / preprocessed.data.length;
        
        if (compressionRatio >= (1 - minReduction)) {
          // Compression didn't help enough, use original
          logger.debug(`Compression ratio ${(compressionRatio * 100).toFixed(2)}% not good enough (need ${((1 - minReduction) * 100).toFixed(0)}%+ reduction), using original data`);
          encoded = new Uint8Array(preprocessed.data);
          finalCompressedSize = preprocessed.data.length;
          useOriginalData = true;
        } else {
          logger.debug(`Compression successful: ${preprocessed.data.length} -> ${finalCompressedSize} (${((1 - compressionRatio) * 100).toFixed(2)}% reduction)`);
        }
      } catch (error) {
        logger.warn(`Compression failed, using original data: ${error}`);
        encoded = new Uint8Array(preprocessed.data);
        finalCompressedSize = preprocessed.data.length;
        useOriginalData = true;
      }
      
      const finalData = encoded;

      // Create chunks (use larger chunks for audio/video)
      const chunkIds = await this.createChunks(finalData, preprocessed.data.length, asset.type);

      // Extract filename or relative path for manifest
      // If path is absolute, use just the filename
      // If path is relative, keep it as is
      let relativePath = asset.path;
      if (asset.path.includes(':') || asset.path.startsWith('/')) {
        // Absolute path - extract just the filename
        relativePath = basename(asset.path);
      }

      // Create asset entry (use relative path for manifest)
      const assetEntry: AssetEntry = {
        path: relativePath, // Use filename or relative path
        type: asset.type,
        originalSize: asset.size,
        compressedSize: finalCompressedSize,
        chunkIds,
        checksum: asset.checksum,
        transform: preprocessed.transform,
        useOriginalData: useOriginalData, // Flag to indicate we're using original data
        compressionMethod: useOriginalData ? 'none' : compressionMethod, // Store compression method
      };

      this.assets.push(assetEntry);
    }

    // Build manifest
    const manifest = this.buildManifest(assetInfos);

    // Write BAKS2 file
    const compressedSize = await this.writeBAKS2File(manifest);

    const endTime = Date.now();
    const originalSize = assetInfos.reduce((sum, a) => sum + a.size, 0);
    
    // Check if final file would be larger than original - if so, warn
    if (compressedSize >= originalSize && originalSize < 50000) {
      logger.warn(`Final compressed size (${compressedSize}) >= original (${originalSize}). Compression overhead too high for this file size.`);
      // For very small files, this is expected, but we still save it
    }
    
    if (originalSize === 0) {
      throw new Error('Cannot compress empty files or directory');
    }
    
    const ratio = originalSize > 0 ? (1 - (compressedSize / originalSize)) : 0;

    logger.info(`Compression complete: ${(ratio * 100).toFixed(2)}% ratio, ${((endTime - startTime) / 1000).toFixed(2)}s`);

    return {
      outputPath: this.options.outputPath,
      originalSize,
      compressedSize,
      ratio: Math.max(0, Math.min(1, ratio)), // Clamp between 0 and 1
      time: (endTime - startTime) / 1000,
      manifest,
    };
  }

  private async analyzeInput(inputPath: string): Promise<any[]> {
    const assets: any[] = [];
    const stats = statSync(inputPath);

    if (stats.isFile()) {
      assets.push(analyzeAsset(inputPath));
    } else if (stats.isDirectory()) {
      this.analyzeDirectory(inputPath, '', assets);
    }

    return assets;
  }

  private analyzeDirectory(dirPath: string, relativePath: string, assets: any[]): void {
    const entries = readdirSync(dirPath);

    for (const entry of entries) {
      const fullPath = join(dirPath, entry);
      const relPath = join(relativePath, entry);
      const stats = statSync(fullPath);

      if (stats.isDirectory()) {
        this.analyzeDirectory(fullPath, relPath, assets);
      } else {
        try {
          const asset = analyzeAsset(fullPath);
          asset.path = relPath; // Use relative path
          assets.push(asset);
        } catch (error) {
          logger.warn(`Failed to analyze ${fullPath}: ${error}`);
        }
      }
    }
  }

  private async createChunks(data: Uint8Array, originalSize: number, assetType?: string): Promise<number[]> {
    // Use larger chunks for audio/video files for better compression
    // Larger chunks = better compression ratio but more memory usage
    const isAudioOrVideo = assetType === 'audio' || assetType === 'video';
    // For audio/video, use even larger chunks (8MB) for maximum compression
    // For very large files, use the entire file as one chunk if possible
    let chunkSize: number;
    if (isAudioOrVideo) {
      // For audio/video, use 8MB chunks or entire file if smaller than 16MB
      chunkSize = data.length < 16 * 1024 * 1024 ? data.length : 8 * 1024 * 1024;
    } else {
      chunkSize = 1024 * 1024; // 1MB for others
    }
    const chunkIds: number[] = [];

    for (let i = 0; i < data.length; i += chunkSize) {
      const chunkData = data.slice(i, i + chunkSize);
      const chunkChecksum = sha256(chunkData);
      
      // Check if we already have this chunk (deduplication)
      const existingChunkId = this.chunkMap.get(chunkChecksum);
      if (existingChunkId !== undefined) {
        // Reuse existing chunk
        chunkIds.push(existingChunkId);
        logger.debug(`Reusing chunk ${existingChunkId} (deduplication)`);
        continue;
      }
      
      // Create new chunk
      const chunk: Chunk = {
        id: this.chunkIdCounter++,
        compressedSize: chunkData.length,
        uncompressedSize: Math.min(chunkSize, originalSize - i),
        checksum: chunkChecksum,
        data: chunkData,
      };

      this.chunks.push(chunk);
      this.chunkMap.set(chunkChecksum, chunk.id);
      chunkIds.push(chunk.id);
    }

    return chunkIds;
  }

  private buildManifest(assetInfos: any[]): Manifest {
    const totalSize = assetInfos.reduce((sum, a) => sum + a.size, 0);
    const compressedSize = this.chunks.reduce((sum, c) => sum + c.compressedSize, 0);

    return {
      version: '2.0.0',
      created: new Date().toISOString(),
      profile: this.options.profile,
      assets: this.assets,
      metadata: {
        totalFiles: assetInfos.length,
        totalSize,
        compressedSize,
        compressionRatio: 1 - (compressedSize / totalSize),
      },
    };
  }

  private async writeBAKS2File(manifest: Manifest): Promise<number> {
    // Create output directory if needed
    const outputDir = dirname(this.options.outputPath);
    if (outputDir) {
      mkdirSync(outputDir, { recursive: true });
    }

    // Calculate total compressed data size
    const totalCompressedDataSize = this.chunks.reduce((sum, c) => sum + c.compressedSize, 0);
    const originalSize = manifest.metadata.totalSize;
    
    // For very small files, check if we should use uncompressed manifest to reduce overhead
    const manifestJson = JSON.stringify(manifest);
    const manifestSize = manifestJson.length;
    
    // If manifest is small, don't compress it (overhead of compression > benefit)
    let manifestData: string;
    if (manifestSize < 500) {
      // Small manifest - use uncompressed
      manifestData = manifestJson;
    } else {
      // Compress larger manifest
      const { gzipSync } = await import('zlib');
      const compressedManifest = gzipSync(manifestJson, { level: 9 });
      manifestData = Buffer.from(compressedManifest).toString('base64');
    }
    
    // Use Base64 encoding and shortened keys to reduce JSON size significantly
    const baks2Data = {
      h: { // Shortened keys to save space
        m: 'BAK2',
        v: '2.0.0',
        p: this.options.profile,
      },
      m: manifestData, // Manifest (compressed or uncompressed based on size)
      c: this.chunks.map(c => ({
        i: c.id, // Shortened keys
        s: c.compressedSize,
        h: c.checksum,
        d: Buffer.from(c.data).toString('base64'), // Use Base64 instead of array
      })),
    };

    // Write as compact JSON (no indentation to save space)
    const jsonData = JSON.stringify(baks2Data);
    
    // Try to compress the entire output file for additional compression
    // This is especially effective for files with repetitive patterns
    try {
      const { brotliCompressSync } = await import('zlib');
      const { constants } = await import('zlib');
      
      // Try multiple compression modes to find the best one
      const jsonBytes = Buffer.byteLength(jsonData, 'utf-8');
      let bestCompressed = brotliCompressSync(jsonData, {
        params: {
          [constants.BROTLI_PARAM_QUALITY]: 11,
          [constants.BROTLI_PARAM_SIZE_HINT]: jsonBytes,
          [constants.BROTLI_PARAM_LGWIN]: 24,
          [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
        }
      });
      
      // Try generic mode
      try {
        const genericCompressed = brotliCompressSync(jsonData, {
          params: {
            [constants.BROTLI_PARAM_QUALITY]: 11,
            [constants.BROTLI_PARAM_SIZE_HINT]: jsonBytes,
            [constants.BROTLI_PARAM_LGWIN]: 24,
            [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_GENERIC,
          }
        });
        if (genericCompressed.length < bestCompressed.length) {
          bestCompressed = genericCompressed;
        }
      } catch (e) {
        // Ignore
      }
      
      // Only use compressed output if it's actually smaller
      if (bestCompressed.length < jsonBytes) {
        writeFileSync(this.options.outputPath, bestCompressed);
        logger.debug(`Output file compressed: ${jsonBytes} -> ${bestCompressed.length} bytes (${((1 - bestCompressed.length / jsonBytes) * 100).toFixed(2)}% reduction)`);
        return bestCompressed.length;
      }
    } catch (compressError) {
      logger.debug(`Could not compress output file, using uncompressed: ${compressError}`);
    }
    
    // Fallback to uncompressed JSON
    writeFileSync(this.options.outputPath, jsonData, 'utf-8');
    return Buffer.byteLength(jsonData, 'utf-8');
  }
}

