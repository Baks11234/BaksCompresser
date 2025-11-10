import { createHash } from 'crypto';
import { readFileSync } from 'fs';

export function sha256(data: Buffer | Uint8Array | string): string {
  const hash = createHash('sha256');
  if (typeof data === 'string') {
    hash.update(data);
  } else {
    hash.update(data);
  }
  return hash.digest('hex');
}

export function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    try {
      const data = readFileSync(filePath);
      resolve(sha256(data));
    } catch (error) {
      reject(error);
    }
  });
}

export function verifyChecksum(data: Buffer | Uint8Array, expected: string): boolean {
  return sha256(data) === expected;
}

