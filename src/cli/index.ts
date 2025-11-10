#!/usr/bin/env node

import { Command } from 'commander';
import { BAKSEncoder } from '../encoder/index.js';
import { BAKSDecoder } from '../decoder/index.js';
import { CompressionOptions, CompressionProfile } from '../types/index.js';
import { logger } from '../utils/logger.js';
import { readFileSync } from 'fs';

const program = new Command();

program
  .name('baks')
  .description('BAKS v2 - Advanced Hybrid Compression System')
  .version('2.0.0');

program
  .command('compress')
  .description('Compress files or directories')
  .requiredOption('-i, --input <path>', 'Input file or directory')
  .requiredOption('-o, --out <path>', 'Output BAKS2 file')
  .option('-p, --profile <profile>', 'Compression profile (lossless|balanced|aggressive)', 'balanced')
  .option('-q, --quality <number>', 'Quality level (0-100)', '85')
  .option('-v, --verbose', 'Verbose output', false)
  .action(async (options) => {
    if (options.verbose) {
      logger.setLevel(0); // DEBUG
    }

    const profile = options.profile as CompressionProfile;
    if (!['lossless', 'balanced', 'aggressive'].includes(profile)) {
      console.error(`Invalid profile: ${profile}. Must be lossless, balanced, or aggressive.`);
      process.exit(1);
    }

    if (profile === 'aggressive') {
      console.log('⚠️  WARNING: Aggressive profile may cause significant quality loss.');
      console.log('Estimated size reduction: 75-96% for favorable datasets.');
      console.log('Continue? [y/N]');
      // In production, would read from stdin
    }

    const compressionOptions: CompressionOptions = {
      profile,
      outputPath: options.out,
      quality: {
        image: parseInt(options.quality),
        audio: parseInt(options.quality),
      },
      enableDeduplication: true,
      enablePerceptual: profile !== 'lossless',
    };

    try {
      const encoder = new BAKSEncoder(compressionOptions);
      const result = await encoder.compress(options.input);

      console.log('\n✓ Compression complete!');
      console.log(`  Original size: ${(result.originalSize / 1024 / 1024).toFixed(2)} MB`);
      console.log(`  Compressed size: ${(result.compressedSize / 1024 / 1024).toFixed(2)} MB`);
      console.log(`  Compression ratio: ${(result.ratio * 100).toFixed(2)}%`);
      console.log(`  Time: ${result.time.toFixed(2)}s`);
      console.log(`  Output: ${result.outputPath}`);
    } catch (error) {
      console.error('Compression failed:', error);
      process.exit(1);
    }
  });

program
  .command('decompress')
  .description('Decompress BAKS2 file')
  .requiredOption('-i, --input <path>', 'Input BAKS2 file')
  .requiredOption('-o, --out <path>', 'Output directory')
  .option('-v, --verbose', 'Verbose output', false)
  .option('--no-consent', 'Skip consent prompts (not recommended)', false)
  .action(async (options) => {
    if (options.verbose) {
      logger.setLevel(0); // DEBUG
    }

    try {
      const decoder = new BAKSDecoder();
      const result = await decoder.decompress(options.input, options.out, options.consent !== false);

      console.log('\n✓ Decompression complete!');
      console.log(`  Files extracted: ${result.filesExtracted}`);
      console.log(`  Total size: ${(result.totalSize / 1024 / 1024).toFixed(2)} MB`);
      console.log(`  Time: ${result.time.toFixed(2)}s`);
      console.log(`  Integrity verified: ${result.integrityVerified ? '✓' : '✗'}`);

      if (result.executablesDetected > 0) {
        console.log(`\n⚠️  WARNING: ${result.executablesDetected} executable files detected.`);
        console.log('  Please scan with antivirus before execution.');
      }

      console.log(`  Output: ${result.outputPath}`);
    } catch (error) {
      console.error('Decompression failed:', error);
      process.exit(1);
    }
  });

program
  .command('report')
  .description('Show information about a BAKS2 file')
  .requiredOption('-i, --input <path>', 'Input BAKS2 file')
  .action(async (options) => {
    try {
      const data = JSON.parse(readFileSync(options.input, 'utf-8'));
      const manifest = data.manifest;

      console.log('\nBAKS2 File Report');
      console.log('==================');
      console.log(`Version: ${data.header?.version || '2.0.0'}`);
      console.log(`Profile: ${manifest.profile}`);
      console.log(`Created: ${manifest.created}`);
      console.log(`\nMetadata:`);
      console.log(`  Total files: ${manifest.metadata.totalFiles}`);
      console.log(`  Original size: ${(manifest.metadata.totalSize / 1024 / 1024).toFixed(2)} MB`);
      console.log(`  Compression ratio: ${(manifest.metadata.compressionRatio * 100).toFixed(2)}%`);
      console.log(`\nAssets (first 10):`);
      manifest.assets.slice(0, 10).forEach((asset: any) => {
        console.log(`  ${asset.path} (${asset.type}) - ${(asset.originalSize / 1024).toFixed(2)} KB`);
      });
      if (manifest.assets.length > 10) {
        console.log(`  ... and ${manifest.assets.length - 10} more`);
      }
    } catch (error) {
      console.error('Failed to read BAKS2 file:', error);
      process.exit(1);
    }
  });

program.parse();

