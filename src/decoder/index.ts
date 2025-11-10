import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join, dirname, basename, normalize } from 'path';
import { DecompressionResult, Manifest, Chunk } from '../types/index.js';
import { sha256, verifyChecksum } from '../utils/crypto.js';
import { logger } from '../utils/logger.js';

export class BAKSDecoder {
  private manifest: Manifest | null = null;
  private chunks: Map<number, Chunk> = new Map();
  private dictionary: any = null;
  private executablesDetected: number = 0;

  async decompress(inputPath: string, outputPath: string, requireConsent: boolean = true): Promise<DecompressionResult> {
    const startTime = Date.now();
    logger.info(`Starting decompression: ${inputPath} -> ${outputPath}`);

    // Read BAKS2 file - check if it's compressed
    let fileContent: string;
    const fileBuffer = readFileSync(inputPath);
    
    // Try to parse as JSON first (uncompressed)
    try {
      fileContent = fileBuffer.toString('utf-8');
      JSON.parse(fileContent);
      // If parsing succeeds, it's uncompressed JSON
    } catch {
      // If parsing fails, try to decompress
      try {
        const { brotliDecompressSync } = await import('zlib');
        const decompressed = brotliDecompressSync(fileBuffer);
        fileContent = decompressed.toString('utf-8');
        logger.debug('Input file was compressed, decompressed successfully');
      } catch (decompressError) {
        // If decompression fails, try as regular JSON again
        fileContent = fileBuffer.toString('utf-8');
      }
    }
    
    const baks2Data = JSON.parse(fileContent);

    // Handle both old and new format
    if (baks2Data.m) {
      if (typeof baks2Data.m === 'string') {
        // Check if it's compressed (Base64) or uncompressed JSON
        try {
          // Try to parse as JSON first (uncompressed)
          this.manifest = JSON.parse(baks2Data.m);
        } catch {
          // If parsing fails, it's Base64 compressed
          const { gunzipSync } = await import('zlib');
          const manifestBytes = Buffer.from(baks2Data.m, 'base64');
          const manifestJson = gunzipSync(manifestBytes).toString('utf-8');
          this.manifest = JSON.parse(manifestJson);
        }
      } else {
        // Old format: object manifest
        this.manifest = baks2Data.m;
      }
    } else if (baks2Data.manifest) {
      // Very old format: uncompressed manifest
      this.manifest = baks2Data.manifest;
    } else {
      throw new Error('Manifest not found in BAKS2 file');
    }

    // Reconstruct chunks (handle both old and new format)
    const chunks = baks2Data.c || baks2Data.chunks || [];
    
    if (chunks.length === 0) {
      logger.warn('No chunks found in BAKS2 file');
    } else {
      logger.debug(`Found ${chunks.length} chunks in BAKS2 file`);
    }
    
    chunks.forEach((chunkData: any, index: number) => {
      // Handle both Base64 string and array formats (for backward compatibility)
      let chunkDataBytes: Uint8Array;
      const dataField = chunkData.d || chunkData.data; // Support shortened key 'd'
      
      if (!dataField) {
        logger.error(`Chunk ${index} has no data field`);
        return;
      }
      
      if (typeof dataField === 'string') {
        // Base64 encoded
        try {
          chunkDataBytes = new Uint8Array(Buffer.from(dataField, 'base64'));
        } catch (e) {
          logger.error(`Failed to decode Base64 for chunk ${index}: ${e}`);
          return;
        }
      } else if (Array.isArray(dataField)) {
        // Array format (old format)
        chunkDataBytes = new Uint8Array(dataField);
      } else {
        logger.error(`Chunk ${index} has invalid data format`);
        return;
      }
      
      const chunkId = chunkData.i !== undefined ? chunkData.i : (chunkData.id !== undefined ? chunkData.id : index);
      const chunkSize = chunkData.s !== undefined ? chunkData.s : (chunkData.size !== undefined ? chunkData.size : chunkDataBytes.length);
      const chunkChecksum = chunkData.h || chunkData.checksum;
      
      const chunk: Chunk = {
        id: chunkId,
        compressedSize: chunkSize,
        uncompressedSize: chunkSize, // Would be stored in real format
        checksum: chunkChecksum,
        data: chunkDataBytes,
      };
      
      this.chunks.set(chunk.id, chunk);
      logger.debug(`Loaded chunk ${chunk.id}: ${chunkDataBytes.length} bytes`);
    });
    
    logger.debug(`Total chunks loaded: ${this.chunks.size}`);

    if (!this.manifest) {
      throw new Error('Manifest is missing');
    }

    // Check for executables
    this.executablesDetected = this.manifest.assets.filter(a => 
      a.type === 'executable' || a.path.match(/\.(exe|dll|so|dylib|bin)$/i)
    ).length;

    if (this.executablesDetected > 0 && requireConsent) {
      logger.warn(`⚠️  WARNING: ${this.executablesDetected} executable files detected`);
      logger.warn('Files will be extracted but NOT auto-executed. Please scan before running.');
    }

    // Create output directory
    mkdirSync(outputPath, { recursive: true });

    // Decompress assets
    let filesExtracted = 0;
    let totalSize = 0;
    let integrityVerified = true;

    for (const asset of this.manifest.assets) {
      try {
        const restored = await this.decompressAsset(asset);
        
        // Always use only the filename, never the full path
        // This prevents creating folders instead of files
        let fileName = asset.path;
        
        // Extract filename from any path format
        if (fileName.includes('\\') || fileName.includes('/')) {
          // Contains path separators - extract just the filename
          fileName = basename(fileName);
        }
        
        // Remove any leading slashes, backslashes, dots, or colons
        fileName = fileName.replace(/^[\/\\\.:]+/, '');
        
        // If fileName is empty or suspicious, use a default name
        if (!fileName || fileName.length === 0 || fileName === '.' || fileName === '..') {
          fileName = `extracted_file_${filesExtracted + 1}`;
          logger.warn(`Invalid filename in manifest, using default: ${fileName}`);
        }
        
        // Ensure we have a valid file path (not a directory)
        const filePath = join(outputPath, fileName);
        
        // Log for debugging
        logger.debug(`Extracting: ${asset.path} -> ${filePath}`);
        
        // Create parent directory if needed (only if different from outputPath)
        const fileDir = dirname(filePath);
        const normalizedOutput = normalize(outputPath);
        const normalizedFileDir = normalize(fileDir);
        
        if (normalizedFileDir !== normalizedOutput) {
          mkdirSync(fileDir, { recursive: true });
        }
        
        // Ensure we're writing a file, not creating a directory
        // Check if restored has content
        if (!restored || restored.length === 0) {
          logger.warn(`No data to write for ${asset.path}, skipping`);
          continue;
        }
        
        // Ensure filePath doesn't end with a separator (which would create a directory)
        const finalPath = filePath.replace(/[\/\\]+$/, '');
        
        // Write the file
        writeFileSync(finalPath, restored);
        
        logger.debug(`Successfully wrote file: ${finalPath} (${restored.length} bytes)`);

        // Verify checksum
        const restoredChecksum = sha256(restored);
        if (restoredChecksum !== asset.checksum && this.manifest.profile === 'lossless') {
          logger.error(`Checksum mismatch for ${asset.path}`);
          integrityVerified = false;
        }

        filesExtracted++;
        totalSize += restored.length;
      } catch (error) {
        logger.error(`Failed to decompress ${asset.path}: ${error}`);
        integrityVerified = false;
      }
    }

    const endTime = Date.now();

    logger.info(`Decompression complete: ${filesExtracted} files, ${((endTime - startTime) / 1000).toFixed(2)}s`);

    return {
      outputPath,
      filesExtracted,
      totalSize,
      time: (endTime - startTime) / 1000,
      integrityVerified,
      executablesDetected: this.executablesDetected,
    };
  }

  private async decompressAsset(asset: any): Promise<Buffer> {
    // Reconstruct chunks
    logger.debug(`Decompressing asset: ${asset.path}, chunkIds: ${JSON.stringify(asset.chunkIds)}`);
    logger.debug(`Available chunk IDs: ${Array.from(this.chunks.keys()).join(', ')}`);
    
    const chunkData: Uint8Array[] = [];
    for (const chunkId of asset.chunkIds) {
      const chunk = this.chunks.get(chunkId);
      if (!chunk) {
        logger.error(`Chunk ${chunkId} not found. Available chunks: ${Array.from(this.chunks.keys()).join(', ')}`);
        throw new Error(`Chunk ${chunkId} not found`);
      }

      // Verify chunk checksum
      if (!verifyChecksum(chunk.data, chunk.checksum)) {
        throw new Error(`Chunk ${chunkId} checksum verification failed`);
      }

      chunkData.push(chunk.data);
    }

    // Concatenate chunks
    const totalLength = chunkData.reduce((sum, chunk) => sum + chunk.length, 0);
    const encoded = new Uint8Array(totalLength);
    let offset = 0;
    chunkData.forEach(chunk => {
      encoded.set(chunk, offset);
      offset += chunk.length;
    });

    // If data was stored uncompressed (compression didn't help), return it directly
    if (asset.useOriginalData || asset.compressionMethod === 'none') {
      logger.debug(`Asset ${asset.path} was stored uncompressed, returning original data`);
      return Buffer.from(encoded);
    }

    // Decompress using the method specified in asset
    const compressionMethod = asset.compressionMethod || 'brotli';
    
    try {
      if (compressionMethod === 'brotli') {
        const { brotliDecompressSync } = await import('zlib');
        const decompressed = brotliDecompressSync(Buffer.from(encoded));
        return decompressed;
      } else if (compressionMethod === 'gzip') {
        const { gunzipSync } = await import('zlib');
        const decompressed = gunzipSync(Buffer.from(encoded));
        return decompressed;
      } else {
        // No compression
        return Buffer.from(encoded);
      }
    } catch (error) {
      logger.error(`Decompression failed for ${asset.path}: ${error}`);
      throw new Error(`Failed to decompress asset: ${error}`);
    }
  }

  getManifest(): Manifest | null {
    return this.manifest;
  }
}

