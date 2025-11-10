#!/usr/bin/env node
/**
 * Detect file type from BAKS manifest
 * Returns: 'audio', 'video', 'text', or 'default'
 */

const fs = require('fs');
const zlib = require('zlib');

function detectBaksType(baksFilePath) {
  try {
    const fileBuffer = fs.readFileSync(baksFilePath);
    let fileContent;
    
    // Try to parse as JSON first
    try {
      fileContent = fileBuffer.toString('utf-8');
      JSON.parse(fileContent);
    } catch {
      // If parsing fails, try to decompress
      try {
        const decompressed = zlib.brotliDecompressSync(fileBuffer);
        fileContent = decompressed.toString('utf-8');
      } catch {
        fileContent = fileBuffer.toString('utf-8');
      }
    }
    
    const baks2Data = JSON.parse(fileContent);
    
    // Extract manifest
    let manifest;
    if (baks2Data.m) {
      if (typeof baks2Data.m === 'string') {
        try {
          manifest = JSON.parse(baks2Data.m);
        } catch {
          const manifestBytes = Buffer.from(baks2Data.m, 'base64');
          const manifestJson = zlib.gunzipSync(manifestBytes).toString('utf-8');
          manifest = JSON.parse(manifestJson);
        }
      } else {
        manifest = baks2Data.m;
      }
    } else if (baks2Data.manifest) {
      manifest = baks2Data.manifest;
    } else {
      return 'default';
    }
    
    // Check assets for type
    if (manifest.assets && manifest.assets.length > 0) {
      // Debug: log first asset info (commented out for production)
      // console.error('First asset:', JSON.stringify(manifest.assets[0], null, 2));
      
      const firstAsset = manifest.assets[0];
      const assetType = firstAsset.type;
      
      // Direct type check (most common case)
      if (assetType === 'audio') {
        return 'audio';
      } else if (assetType === 'video') {
        return 'video';
      } else if (assetType === 'text') {
        return 'text';
      } else if (assetType === 'executable') {
        return 'executable';
      }
      
      // Check all assets to find the most common type
      const types = manifest.assets.map(a => a && a.type ? a.type : 'unknown').filter(t => t !== 'unknown');
      
      if (types.length === 0) {
        return 'default';
      }
      
      const audioCount = types.filter(t => t === 'audio').length;
      const videoCount = types.filter(t => t === 'video').length;
      const textCount = types.filter(t => t === 'text').length;
      
      // Return the most common type
      if (audioCount > 0 && audioCount >= videoCount && audioCount >= textCount) {
        return 'audio';
      } else if (videoCount > 0 && videoCount >= textCount) {
        return 'video';
      } else if (textCount > 0) {
        return 'text';
      }
      
      // If no match, try to infer from path extension
      if (firstAsset.path) {
        const pathLower = firstAsset.path.toLowerCase();
        if (pathLower.match(/\.(exe|dll|bat|cmd|com|scr|msi)$/)) {
          return 'executable';
        } else if (pathLower.match(/\.(mp3|wav|ogg|opus|flac|aac|m4a)$/)) {
          return 'audio';
        } else if (pathLower.match(/\.(mp4|avi|mkv|webm|mov|wmv|flv)$/)) {
          return 'video';
        } else if (pathLower.match(/\.(txt|py|js|ts|html|css|json|xml|md|log)$/)) {
          return 'text';
        }
      }
    }
    
    return 'default';
  } catch (error) {
    return 'default';
  }
}

// CLI usage
if (require.main === module) {
  const baksFile = process.argv[2];
  if (!baksFile) {
    console.log('default');
    process.exit(0);
  }
  
  const type = detectBaksType(baksFile);
  console.log(type);
}

module.exports = { detectBaksType };

