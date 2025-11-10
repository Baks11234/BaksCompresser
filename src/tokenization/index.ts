import { logger } from '../utils/logger.js';

export interface Token {
  id: number;
  data: Uint8Array;
  frequency: number;
}

export interface TokenDictionary {
  tokens: Token[];
  tokenMap: Map<string, number>; // content hash -> token ID
  nextId: number;
}

export class AdaptiveTokenizer {
  private dictionary: TokenDictionary;
  private minFrequency: number = 2;
  private maxTokens: number = 65536; // 16-bit token IDs

  constructor() {
    this.dictionary = {
      tokens: [],
      tokenMap: new Map(),
      nextId: 0,
    };
  }

  async buildDictionary(data: Buffer | Uint8Array, blockSize: number = 1024): Promise<void> {
    // BPE-like tokenization
    // Split data into blocks and find frequent patterns

    if (data.length === 0) {
      logger.warn('Empty data provided to buildDictionary');
      return;
    }

    const blocks: Uint8Array[] = [];
    for (let i = 0; i < data.length; i += blockSize) {
      const block = new Uint8Array(data.slice(i, Math.min(i + blockSize, data.length)));
      blocks.push(block);
    }

    // Count block frequencies
    const blockFreq = new Map<string, number>();
    const blockHashes = new Map<string, Uint8Array>(); // hash -> block
    
    for (const block of blocks) {
      const hash = await this.hashBlock(block);
      blockHashes.set(hash, block);
      blockFreq.set(hash, (blockFreq.get(hash) || 0) + 1);
    }

    // For small files or files with unique blocks, create tokens for all blocks
    // For larger files, only create tokens for frequent blocks
    const totalBlocks = blocks.length;
    const shouldCreateAllTokens = totalBlocks < 10 || totalBlocks === blockFreq.size;

    // Create tokens
    for (const [hash, freq] of blockFreq.entries()) {
      // Create token if: frequent enough OR file is small/all blocks unique
      const shouldCreate = shouldCreateAllTokens || freq >= this.minFrequency;
      
      if (shouldCreate && this.dictionary.tokens.length < this.maxTokens) {
        const block = blockHashes.get(hash);
        if (block) {
          const token: Token = {
            id: this.dictionary.nextId++,
            data: block,
            frequency: freq,
          };
          this.dictionary.tokens.push(token);
          this.dictionary.tokenMap.set(hash, token.id);
        }
      }
    }

    // Sort by frequency (most frequent first)
    this.dictionary.tokens.sort((a, b) => b.frequency - a.frequency);

    logger.debug(`Built dictionary with ${this.dictionary.tokens.length} tokens from ${totalBlocks} blocks`);
  }

  async tokenize(data: Buffer | Uint8Array): Promise<number[]> {
    // Convert data to token IDs
    const tokens: number[] = [];
    const blockSize = 1024;

    for (let i = 0; i < data.length; i += blockSize) {
      const block = new Uint8Array(data.slice(i, i + blockSize));
      const hash = await this.hashBlock(block);
      const tokenId = this.dictionary.tokenMap.get(hash);

      if (tokenId !== undefined) {
        tokens.push(tokenId);
      } else {
        // Literal block (not in dictionary)
        tokens.push(-1); // Special marker for literal
        // In full implementation, would encode literal data
      }
    }

    return tokens;
  }

  detokenize(tokens: number[]): Uint8Array {
    // Reconstruct data from token IDs
    const chunks: Uint8Array[] = [];

    tokens.forEach(tokenId => {
      if (tokenId === -1) {
        // Literal block (would be stored separately)
        logger.warn('Literal block in detokenize - not fully implemented');
      } else {
        const token = this.dictionary.tokens.find(t => t.id === tokenId);
        if (token) {
          chunks.push(token.data);
        }
      }
    });

    // Concatenate chunks
    const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const result = new Uint8Array(totalLength);
    let offset = 0;
    chunks.forEach(chunk => {
      result.set(chunk, offset);
      offset += chunk.length;
    });

    return result;
  }

  getDictionary(): TokenDictionary {
    return this.dictionary;
  }

  setDictionary(dictionary: TokenDictionary): void {
    this.dictionary = dictionary;
  }

  private async hashBlock(block: Uint8Array): Promise<string> {
    // Simple hash for block identification
    const { createHash } = await import('crypto');
    return createHash('sha256').update(block).digest('hex').substring(0, 16);
  }
}

