export type CompressionProfile = 'lossless' | 'balanced' | 'aggressive';

export interface CompressionOptions {
  profile: CompressionProfile;
  outputPath: string;
  quality?: {
    image?: number; // 0-100
    audio?: number; // 0-100
  };
  enableDeduplication?: boolean;
  enablePerceptual?: boolean;
  scanAntivirus?: boolean;
}

export interface AssetInfo {
  path: string;
  type: AssetType;
  size: number;
  mimeType?: string;
  checksum: string; // SHA256
  recommendedStrategy?: CompressionStrategy;
  estimatedGain?: number; // 0-1
}

export type AssetType =
  | 'binary'
  | 'text'
  | 'image'
  | 'audio'
  | 'video'
  | 'model3d'
  | 'shader'
  | 'font'
  | 'archive'
  | 'executable'
  | 'unknown';

export interface CompressionStrategy {
  preprocessing?: string[];
  format?: string;
  quality?: number;
  lossy?: boolean;
}

export interface Manifest {
  version: string;
  created: string;
  profile: CompressionProfile;
  assets: AssetEntry[];
  metadata: {
    totalFiles: number;
    totalSize: number;
    compressedSize: number;
    compressionRatio: number;
  };
}

export interface AssetEntry {
  path: string;
  type: AssetType;
  originalSize: number;
  compressedSize: number;
  chunkIds: number[];
  checksum: string;
  quality?: QualityParams;
  transform?: TransformInfo;
  useOriginalData?: boolean; // If true, chunks contain original uncompressed data
  compressionMethod?: 'brotli' | 'gzip' | 'none'; // Compression method used
}

export interface QualityParams {
  image?: { format: string; quality: number };
  audio?: { codec: string; bitrate: number };
}

export interface TransformInfo {
  type: string;
  params: Record<string, any>;
}

export interface Chunk {
  id: number;
  compressedSize: number;
  uncompressedSize: number;
  checksum: string;
  data: Uint8Array;
}

export interface CompressionResult {
  outputPath: string;
  originalSize: number;
  compressedSize: number;
  ratio: number;
  time: number;
  manifest: Manifest;
}

export interface DecompressionResult {
  outputPath: string;
  filesExtracted: number;
  totalSize: number;
  time: number;
  integrityVerified: boolean;
  executablesDetected: number;
}

export interface BenchmarkResult {
  tool: string;
  profile?: CompressionProfile;
  originalSize: number;
  compressedSize: number;
  ratio: number;
  compressionTime: number;
  decompressionTime: number;
  memoryPeak: number;
}

